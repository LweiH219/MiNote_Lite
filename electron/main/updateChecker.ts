import { app, net } from 'electron'
import { spawn } from 'child_process'
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'fs'
import { dirname, join } from 'path'
import electronUpdater, {
  type ProgressInfo,
  type UpdateInfo as UpdaterReleaseInfo
} from 'electron-updater'
import { PROJECT_META } from '@shared/projectMeta'
import { UpdateInfo } from '@shared/types'

const { autoUpdater } = electronUpdater

interface GithubReleaseAsset {
  name?: string
  browser_download_url?: string
  size?: number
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
  private checkInflight: Promise<UpdateInfo> | null = null
  private downloadInflight: Promise<UpdateInfo> | null = null
  private listeners = new Set<() => void>()

  private readonly portableExePath: string | null
  private readonly canUseNsisUpdater: boolean
  private nsisUpdateReadyToDownload = false
  private downloadedMode: 'none' | 'nsis' | 'direct-setup' | 'portable' = 'none'
  private downloadedFilePath: string | null = null
  private portableDownloadUrl: string | null = null
  private setupDownloadUrl: string | null = null
  private lastProgressEmitAt = 0

  constructor() {
    this.portableExePath = process.env.PORTABLE_EXECUTABLE_FILE || null
    this.canUseNsisUpdater = app.isPackaged && !this.portableExePath

    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      latestVersion: null,
      hasUpdate: false,
      isPortable: Boolean(this.portableExePath),
      downloadPercent: null,
      bytesPerSecond: null,
      transferredBytes: null,
      totalBytes: null,
      releaseUrl: PROJECT_META.releasesUrl,
      downloadUrl: null,
      publishedAt: null,
      releaseNotes: null,
      checkedAt: null
    }

    if (this.canUseNsisUpdater) {
      this.setupAutoUpdaterListeners()
    }
  }

  private setupAutoUpdaterListeners(): void {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.allowDowngrade = false

    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      const now = Date.now()
      const pct = Math.min(100, Math.max(0, Math.round(progress.percent)))
      if (pct < 100 && now - this.lastProgressEmitAt < 100) return
      this.lastProgressEmitAt = now

      this.state = {
        ...this.state,
        status: 'downloading',
        downloadPercent: pct,
        bytesPerSecond: Math.round(progress.bytesPerSecond),
        transferredBytes: progress.transferred,
        totalBytes: progress.total,
        errorMessage: undefined
      }
      this.emit()
    })

    autoUpdater.on('update-downloaded', (info: UpdaterReleaseInfo) => {
      this.downloadedMode = 'nsis'
      this.state = {
        ...this.state,
        status: 'downloaded',
        latestVersion: info.version ? normalizeVersion(info.version) : this.state.latestVersion,
        hasUpdate: true,
        downloadPercent: 100,
        errorMessage: undefined
      }
      this.emit()
    })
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
    if (this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.getState()
    }
    if (this.checkInflight) return this.checkInflight

    const silent = options?.silent ?? false
    if (!silent) {
      this.state = {
        ...this.state,
        status: 'checking',
        errorMessage: undefined
      }
      this.emit()
    }

    this.checkInflight = this.performCheck(silent).finally(() => {
      this.checkInflight = null
    })
    return this.checkInflight
  }

  private async performCheck(silent: boolean): Promise<UpdateInfo> {
    const currentVersion = app.getVersion()
    this.nsisUpdateReadyToDownload = false

    // 1. 安装版优先走 electron-updater 读取 latest.yml（天然支持 .blockmap 二进制差分块增量下载）
    if (this.canUseNsisUpdater) {
      try {
        const result = await autoUpdater.checkForUpdates()
        const remoteVer = result?.updateInfo?.version
          ? normalizeVersion(result.updateInfo.version)
          : null
        if (remoteVer) {
          const hasUpdate = compareSemver(remoteVer, currentVersion) > 0
          this.nsisUpdateReadyToDownload = hasUpdate
          const notes =
            typeof result?.updateInfo?.releaseNotes === 'string'
              ? result.updateInfo.releaseNotes
              : null
          this.state = {
            ...this.state,
            status: hasUpdate ? 'available' : 'up-to-date',
            currentVersion,
            latestVersion: remoteVer,
            hasUpdate,
            downloadPercent: null,
            bytesPerSecond: null,
            transferredBytes: null,
            totalBytes: null,
            releaseUrl: `${PROJECT_META.releasesUrl}/tag/v${remoteVer}`,
            downloadUrl: `${PROJECT_META.releasesUrl}/tag/v${remoteVer}`,
            publishedAt: result?.updateInfo?.releaseDate || null,
            releaseNotes: notes,
            checkedAt: Date.now(),
            errorMessage: undefined
          }
          if (!silent || hasUpdate) {
            this.emit()
          }
          return this.getState()
        }
      } catch {
        // 若云端旧版 Release 尚未附带 latest.yml，无缝降级到 GitHub Releases API 检测并走流式下载兜底
      }
    }

    // 2. 便携版、开发态或无 latest.yml 场景：查询 GitHub Releases API 获取资产直链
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
      const portableAsset = release.assets?.find(
        (a) => a.name && /Portable.*\.exe$/i.test(a.name) && a.browser_download_url
      )

      this.setupDownloadUrl = setupAsset?.browser_download_url || null
      this.portableDownloadUrl = portableAsset?.browser_download_url || null

      const preferredAssetUrl = this.portableExePath
        ? this.portableDownloadUrl || this.setupDownloadUrl
        : this.setupDownloadUrl || this.portableDownloadUrl

      this.state = {
        ...this.state,
        status: hasUpdate ? 'available' : 'up-to-date',
        currentVersion,
        latestVersion,
        hasUpdate,
        downloadPercent: null,
        bytesPerSecond: null,
        transferredBytes: null,
        totalBytes: null,
        releaseUrl: release.html_url || PROJECT_META.releasesUrl,
        downloadUrl: preferredAssetUrl || release.html_url || PROJECT_META.releasesUrl,
        publishedAt: release.published_at || null,
        releaseNotes: release.body?.trim() || null,
        checkedAt: Date.now(),
        errorMessage: undefined
      }
      if (!silent || hasUpdate) {
        this.emit()
      }
      return this.getState()
    } catch {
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
          ...this.state,
          status: hasUpdate ? 'available' : 'up-to-date',
          currentVersion,
          latestVersion,
          hasUpdate,
          releaseUrl: PROJECT_META.releasesUrl,
          downloadUrl: PROJECT_META.releasesUrl,
          publishedAt: null,
          releaseNotes: null,
          checkedAt: Date.now(),
          errorMessage: undefined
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

  /**
   * 在应用内直接启动增量/流式下载更新包（无需打开浏览器）
   */
  async startDownload(): Promise<UpdateInfo> {
    if (this.state.status === 'downloaded') return this.getState()
    if (this.downloadInflight) return this.downloadInflight

    if (!this.state.hasUpdate) {
      await this.check({ silent: false })
      if (!this.state.hasUpdate) return this.getState()
    }

    this.downloadInflight = this.performDownload().finally(() => {
      this.downloadInflight = null
    })
    return this.downloadInflight
  }

  private async performDownload(): Promise<UpdateInfo> {
    this.state = {
      ...this.state,
      status: 'downloading',
      downloadPercent: 0,
      bytesPerSecond: 0,
      transferredBytes: 0,
      totalBytes: null,
      errorMessage: undefined
    }
    this.emit()

    // 优先使用 electron-updater 执行基于 .blockmap 的差分块增量下载
    if (this.canUseNsisUpdater && this.nsisUpdateReadyToDownload) {
      try {
        await autoUpdater.downloadUpdate()
        if (this.state.status !== 'downloaded') {
          this.downloadedMode = 'nsis'
          this.state = {
            ...this.state,
            status: 'downloaded',
            downloadPercent: 100
          }
          this.emit()
        }
        return this.getState()
      } catch {
        // 若差分通道网络异常，自动回退到应用内直链流式下载
      }
    }

    // 确保已拿到 GitHub Release 安装包直链
    if (!this.setupDownloadUrl && !this.portableDownloadUrl) {
      try {
        const release = await fetchJsonWithTimeout<GithubReleaseResponse>(
          PROJECT_META.apiLatestRelease
        )
        const setupAsset = release.assets?.find(
          (a) => a.name && /Setup.*\.exe$/i.test(a.name) && a.browser_download_url
        )
        const portableAsset = release.assets?.find(
          (a) => a.name && /Portable.*\.exe$/i.test(a.name) && a.browser_download_url
        )
        this.setupDownloadUrl = setupAsset?.browser_download_url || null
        this.portableDownloadUrl = portableAsset?.browser_download_url || null
      } catch {
        // handled below if still missing
      }
    }

    const usePortable = Boolean(this.portableExePath && this.portableDownloadUrl)
    const targetUrl = usePortable
      ? this.portableDownloadUrl
      : this.setupDownloadUrl || this.portableDownloadUrl

    if (!targetUrl) {
      this.state = {
        ...this.state,
        status: 'error',
        errorMessage: '新版本正在云端构建中，请稍后再试'
      }
      this.emit()
      return this.getState()
    }

    const ver = this.state.latestVersion || 'latest'
    const destPath = usePortable
      ? `${this.portableExePath!}.update`
      : join(app.getPath('temp'), 'minote-lite-updater', `MiNote-Lite-Setup-${ver}.exe`)

    try {
      const destDir = dirname(destPath)
      if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true })
      if (existsSync(destPath)) {
        try {
          unlinkSync(destPath)
        } catch {
          // ignore
        }
      }

      const res = await net.fetch(targetUrl, {
        headers: {
          'User-Agent': `MiNote-Lite/${app.getVersion()}`
        }
      })
      if (!res.ok || !res.body) {
        throw new Error(`下载失败 (HTTP ${res.status})`)
      }

      const totalBytes = Number(res.headers.get('content-length') || 0) || null
      const fileStream = createWriteStream(destPath)
      const reader = res.body.getReader()

      let transferred = 0
      const startedAt = Date.now()
      let lastTick = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength > 0) {
          transferred += value.byteLength
          await new Promise<void>((resolve, reject) => {
            fileStream.write(Buffer.from(value), (err) => (err ? reject(err) : resolve()))
          })

          const now = Date.now()
          if (now - lastTick >= 120) {
            lastTick = now
            const elapsedSec = Math.max(0.2, (now - startedAt) / 1000)
            const speed = Math.round(transferred / elapsedSec)
            const pct = totalBytes
              ? Math.min(99, Math.round((transferred / totalBytes) * 100))
              : null
            this.state = {
              ...this.state,
              status: 'downloading',
              downloadPercent: pct,
              bytesPerSecond: speed,
              transferredBytes: transferred,
              totalBytes
            }
            this.emit()
          }
        }
      }

      await new Promise<void>((resolve, reject) => {
        fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()))
      })

      this.downloadedFilePath = destPath
      this.downloadedMode = usePortable ? 'portable' : 'direct-setup'
      this.state = {
        ...this.state,
        status: 'downloaded',
        downloadPercent: 100,
        transferredBytes: transferred,
        totalBytes: totalBytes ?? transferred,
        errorMessage: undefined
      }
      this.emit()
      return this.getState()
    } catch (err) {
      this.state = {
        ...this.state,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '更新包下载中断，请点击重试'
      }
      this.emit()
      return this.getState()
    }
  }

  /**
   * 退出当前实例并静默覆盖安装更新后自动重启应用
   */
  quitAndInstall(prepareForQuit: () => void): void {
    if (this.state.status !== 'downloaded') return

    prepareForQuit()

    if (this.downloadedMode === 'nsis') {
      setImmediate(() => {
        autoUpdater.quitAndInstall(true, true)
      })
      return
    }

    if (this.downloadedMode === 'portable' && this.portableExePath && this.downloadedFilePath) {
      const targetExe = this.portableExePath
      const stagedExe = this.downloadedFilePath
      const cmdLine = `ping 127.0.0.1 -n 3 >nul & move /Y "${stagedExe}" "${targetExe}" >nul & start "" "${targetExe}"`
      const child = spawn('cmd.exe', ['/c', cmdLine], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore'
      })
      child.unref()
      app.quit()
      return
    }

    if (this.downloadedMode === 'direct-setup' && this.downloadedFilePath) {
      const setupExe = this.downloadedFilePath
      const currentExe = process.execPath
      const defaultInstalledExe = join(
        process.env.LOCALAPPDATA || '',
        'Programs',
        'minote-lite',
        'MiNote Lite.exe'
      )
      // 静默执行 NSIS /S 升级，完成后自动拉起新版程序
      const cmdLine = `"${setupExe}" /S & (if exist "${defaultInstalledExe}" (start "" "${defaultInstalledExe}") else (start "" "${currentExe}"))`
      const child = spawn('cmd.exe', ['/c', cmdLine], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore'
      })
      child.unref()
      app.quit()
    }
  }
}
