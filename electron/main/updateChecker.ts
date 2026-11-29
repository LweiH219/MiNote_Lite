import { app, net } from 'electron'
import { PROJECT_META } from '@shared/projectMeta'
import { UpdateInfo } from '@shared/types'

interface GithubReleaseAsset {
  name?: string
  browser_download_url?: string
}

interface GithubReleaseResponse {
  tag_name?: string
  html_url?: string
  body?: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
  assets?: GithubReleaseAsset[]
}

function normalizeVersion(ver: string): string {
  return ver.trim().replace(/^v/i, '')
}

function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0)
  const pb = normalizeVersion(b)
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0
    const db = pb[i] ?? 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `MiNote-Lite/${app.getVersion()}`
      }
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

export class UpdateChecker {
  private state: UpdateInfo
  private inflight: Promise<UpdateInfo> | null = null
  private listeners = new Set<() => void>()

  constructor() {
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: PROJECT_META.releasesUrl,
      downloadUrl: null,
      publishedAt: null,
      releaseNotes: null,
      checkedAt: null
    }
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit(): void {
    for (const cb of this.listeners) cb()
  }

  getState(): UpdateInfo {
    return { ...this.state }
  }

  async check(options?: { silent?: boolean }): Promise<UpdateInfo> {
    if (this.inflight) return this.inflight

    const silent = options?.silent ?? false
    if (!silent) {
      this.state = {
        ...this.state,
        status: 'checking',
        errorMessage: undefined
      }
      this.emit()
    }

    this.inflight = this.performCheck(silent).finally(() => {
      this.inflight = null
    })
    return this.inflight
  }

  private async performCheck(silent: boolean): Promise<UpdateInfo> {
    const currentVersion = app.getVersion()

    try {
      const release = await fetchJsonWithTimeout<GithubReleaseResponse>(
        PROJECT_META.apiLatestRelease
      )
      const latestVersion = release.tag_name ? normalizeVersion(release.tag_name) : null
      if (!latestVersion) {
        throw new Error('Invalid release tag')
      }

      const hasUpdate = compareSemver(latestVersion, currentVersion) > 0
      const setupAsset = release.assets?.find(
        (a) => a.name && /Setup.*\.exe$/i.test(a.name) && a.browser_download_url
      )

      this.state = {
        status: hasUpdate ? 'available' : 'up-to-date',
        currentVersion,
        latestVersion,
        hasUpdate,
        releaseUrl: release.html_url || PROJECT_META.releasesUrl,
        downloadUrl: setupAsset?.browser_download_url || release.html_url || PROJECT_META.releasesUrl,
        publishedAt: release.published_at || null,
        releaseNotes: release.body?.trim() || null,
        checkedAt: Date.now()
      }
      if (!silent || hasUpdate) {
        this.emit()
      }
      return this.getState()
    } catch {
      // 若仓库尚未生成首个 Release 或 API 受限，回退读取主分支 package.json 版本号
      try {
        const pkg = await fetchJsonWithTimeout<{ version?: string }>(
          PROJECT_META.rawPackageJsonUrl
        )
        const latestVersion = pkg.version ? normalizeVersion(pkg.version) : null
        if (!latestVersion) {
          throw new Error('Missing package version')
        }
        const hasUpdate = compareSemver(latestVersion, currentVersion) > 0
        this.state = {
          status: hasUpdate ? 'available' : 'up-to-date',
          currentVersion,
          latestVersion,
          hasUpdate,
          releaseUrl: PROJECT_META.releasesUrl,
          downloadUrl: PROJECT_META.releasesUrl,
          publishedAt: null,
          releaseNotes: null,
          checkedAt: Date.now()
        }
        if (!silent || hasUpdate) {
          this.emit()
        }
        return this.getState()
      } catch (fallbackErr) {
        if (!silent) {
          this.state = {
            ...this.state,
            status: 'error',
            checkedAt: Date.now(),
            errorMessage:
              fallbackErr instanceof Error ? fallbackErr.message : '无法连接至 GitHub'
          }
          this.emit()
        }
        return this.getState()
      }
    }
  }
}
