import { BrowserWindow, session, Session } from 'electron'
import { AuthState } from '@shared/types'

export const MICLOUD_PARTITION = 'persist:micloud'
export const CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const PERSISTENT_COOKIE_NAMES = new Set([
  'serviceToken',
  'i.mi.com_slh',
  'i.mi.com_ph',
  'i.mi.com_istrudev',
  'i.mi.com_isvalid_servicetoken',
  'userId',
  'cUserId'
])

export class MiCloudAuthManager {
  private loginWin: BrowserWindow | null = null
  private officialWin: BrowserWindow | null = null
  private baseOrigin = 'https://i.mi.com'
  private cookieListenerInstalled = false
  private needsVerify = false

  constructor(baseOrigin?: string) {
    if (baseOrigin) this.baseOrigin = baseOrigin
  }

  getSession(): Session {
    const ses = session.fromPartition(MICLOUD_PARTITION)
    if (!this.cookieListenerInstalled) {
      this.cookieListenerInstalled = true
      ses.setUserAgent(CHROME_USER_AGENT)
      ses.cookies.on('changed', (_event, cookie, _cause, removed) => {
        if (removed) return
        // 将小米云下发的会话级关键 Cookie 转为 14 天持久化存储，防止重启应用丢失登录态或重复触发手机安全校验
        if (
          cookie.session &&
          PERSISTENT_COOKIE_NAMES.has(cookie.name) &&
          ((cookie.domain ?? '').includes('mi.com') || (cookie.domain ?? '').includes('xiaomi.com'))
        ) {
          const cleanHost = (cookie.domain ?? 'i.mi.com').replace(/^\./, '')
          const url = `https://${cleanHost}${cookie.path || '/'}`
          void ses.cookies
            .set({
              url,
              name: cookie.name,
              value: cookie.value,
              domain: cookie.domain,
              path: cookie.path || '/',
              secure: cookie.secure,
              httpOnly: cookie.httpOnly,
              sameSite: cookie.sameSite,
              expirationDate: Math.floor(Date.now() / 1000) + 14 * 86400
            })
            .catch(() => {})
        }
      })
    }
    return ses
  }

  getBaseOrigin(): string {
    return this.baseOrigin
  }

  setBaseOrigin(origin: string): void {
    if (origin && origin.startsWith('https://')) {
      this.baseOrigin = origin
    }
  }

  setNeedsVerify(val: boolean): void {
    this.needsVerify = val
  }

  async persistExistingSessionCookies(): Promise<void> {
    const ses = this.getSession()
    const cookies = await ses.cookies.get({})
    const exp = Math.floor(Date.now() / 1000) + 14 * 86400
    for (const c of cookies) {
      if (
        c.session &&
        PERSISTENT_COOKIE_NAMES.has(c.name) &&
        ((c.domain ?? '').includes('mi.com') || (c.domain ?? '').includes('xiaomi.com'))
      ) {
        const cleanHost = (c.domain ?? 'i.mi.com').replace(/^\./, '')
        await ses.cookies
          .set({
            url: `https://${cleanHost}${c.path || '/'}`,
            name: c.name,
            value: c.value,
            domain: c.domain,
            path: c.path || '/',
            secure: c.secure,
            httpOnly: c.httpOnly,
            sameSite: c.sameSite,
            expirationDate: exp
          })
          .catch(() => {})
      }
    }
  }

  async getAuthTokens(): Promise<{
    loggedIn: boolean
    hasPassToken: boolean
    needsVerify: boolean
    userId: string | null
    serviceToken: string | null
    phToken: string | null
    baseOrigin: string
  }> {
    const ses = this.getSession()
    const cookies = await ses.cookies.get({})
    const miCookies = cookies.filter(
      (c) => (c.domain ?? '').includes('mi.com') || (c.domain ?? '').includes('xiaomi.com')
    )

    const serviceTokenCookie =
      miCookies.find(
        (c) => c.name === 'serviceToken' && (c.domain ?? '').includes('i.mi.com') && c.value
      ) || miCookies.find((c) => c.name === 'serviceToken' && c.value)

    const passTokenCookie = miCookies.find((c) => c.name === 'passToken' && c.value)

    const userIdCookie =
      miCookies.find((c) => c.name === 'userId' && c.value) ||
      miCookies.find((c) => c.name === 'cUserId' && c.value)

    const phCookie = miCookies.find((c) => c.name === 'i.mi.com_ph' && c.value)

    if (serviceTokenCookie?.domain && serviceTokenCookie.domain.endsWith('i.mi.com')) {
      const cleanHost = serviceTokenCookie.domain.replace(/^\./, '')
      if (cleanHost !== 'i.mi.com' && cleanHost.endsWith('.i.mi.com')) {
        this.baseOrigin = `https://${cleanHost}`
      }
    }

    const loggedIn = Boolean(serviceTokenCookie?.value || passTokenCookie?.value)
    return {
      loggedIn,
      hasPassToken: Boolean(passTokenCookie?.value),
      needsVerify: this.needsVerify,
      userId: userIdCookie?.value || null,
      serviceToken: serviceTokenCookie?.value || null,
      phToken: phCookie?.value || null,
      baseOrigin: this.baseOrigin
    }
  }

  async getAuthState(): Promise<AuthState> {
    const info = await this.getAuthTokens()
    return {
      loggedIn: info.loggedIn && !this.needsVerify,
      needsVerify: this.needsVerify,
      userId: info.userId,
      baseOrigin: info.baseOrigin
    }
  }

  /**
   * 校验当前会话是否真正通过小米云二次安全验证（可正常访问待办与笔记 API）
   */
  private async probeCloudApiReady(): Promise<boolean> {
    try {
      const tokens = await this.getAuthTokens()
      if (!tokens.serviceToken) return false
      const ses = this.getSession()
      const res = await ses.fetch(
        `${tokens.baseOrigin}/todo/v1/user/records?ts=${Date.now()}&limit=1`,
        {
          headers: {
            Accept: 'application/json, text/plain, */*',
            Referer: `${tokens.baseOrigin}/note/h5`,
            'User-Agent': CHROME_USER_AGENT
          },
          credentials: 'include'
        }
      )
      if (!res.ok) return false
      const json: any = await res.json()
      return Boolean(
        json &&
          (json.code === 0 ||
            Array.isArray(json.records) ||
            Array.isArray(json?.data?.records))
      )
    } catch {
      return false
    }
  }

  async openInteractiveLogin(onLoggedIn: (state: AuthState) => void): Promise<AuthState> {
    if (this.loginWin && !this.loginWin.isDestroyed()) {
      this.loginWin.focus()
      return this.getAuthState()
    }

    this.getSession()

    return new Promise((resolve) => {
      let resolved = false
      let probeInFlight = false

      const finish = async (): Promise<void> => {
        if (resolved) return
        resolved = true
        await this.persistExistingSessionCookies()
        const state = await this.getAuthState()
        if (state.loggedIn) {
          onLoggedIn(state)
        }
        resolve(state)
      }

      this.loginWin = new BrowserWindow({
        width: 480,
        height: 660,
        title: '小米云服务安全登录 / 验证 - MiNote Lite',
        autoHideMenuBar: true,
        resizable: true,
        minimizable: false,
        maximizable: false,
        center: true,
        alwaysOnTop: true,
        webPreferences: {
          partition: MICLOUD_PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      })

      this.loginWin.webContents.setUserAgent(CHROME_USER_AGENT)

      const checkReady = async (urlStr: string): Promise<void> => {
        if (probeInFlight || resolved) return
        try {
          const parsed = new URL(urlStr)
          if (parsed.hostname.endsWith('i.mi.com') && !parsed.hostname.includes('account')) {
            this.baseOrigin = parsed.origin
            if (parsed.pathname.startsWith('/note')) {
              probeInFlight = true
              // 等待页面完成 /common/check（若需要二次手机验证会自动跳去 verifyPhone，此时不关窗口）
              await new Promise((r) => setTimeout(r, 1200))
              if (!this.loginWin || this.loginWin.isDestroyed()) {
                probeInFlight = false
                return
              }
              const curUrl = this.loginWin.webContents.getURL()
              if (curUrl.includes('account.xiaomi.com')) {
                probeInFlight = false
                return
              }
              const apiOk = await this.probeCloudApiReady()
              probeInFlight = false
              if (apiOk) {
                this.needsVerify = false
                await this.persistExistingSessionCookies()
                if (this.loginWin && !this.loginWin.isDestroyed()) {
                  this.loginWin.close()
                }
                void finish()
              }
            }
          }
        } catch {
          probeInFlight = false
        }
      }

      this.loginWin.webContents.on('did-navigate', (_e, url) => {
        void checkReady(url)
      })
      this.loginWin.webContents.on('did-navigate-in-page', (_e, url) => {
        void checkReady(url)
      })
      this.loginWin.webContents.on('did-finish-load', () => {
        if (this.loginWin && !this.loginWin.isDestroyed()) {
          void checkReady(this.loginWin.webContents.getURL())
        }
      })

      this.loginWin.on('closed', () => {
        this.loginWin = null
        void finish()
      })

      void this.loginWin.loadURL(`${this.baseOrigin}/note/h5#/`)
    })
  }

  openOfficialCloudWindow(noteId?: string): void {
    const targetUrl = noteId
      ? `${this.baseOrigin}/note/h5#/note/${encodeURIComponent(noteId)}`
      : `${this.baseOrigin}/note/h5#/`

    if (this.officialWin && !this.officialWin.isDestroyed()) {
      void this.officialWin.loadURL(targetUrl)
      this.officialWin.show()
      this.officialWin.focus()
      return
    }

    this.officialWin = new BrowserWindow({
      width: 1040,
      height: 720,
      title: '小米云服务原版视图 - MiNote Lite',
      autoHideMenuBar: true,
      center: true,
      webPreferences: {
        partition: MICLOUD_PARTITION,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    this.officialWin.webContents.setUserAgent(CHROME_USER_AGENT)
    this.officialWin.on('closed', () => {
      this.officialWin = null
    })
    void this.officialWin.loadURL(targetUrl)
  }

  async logout(): Promise<void> {
    const ses = this.getSession()
    await ses.clearStorageData()
    this.needsVerify = false
    this.baseOrigin = 'https://i.mi.com'
  }
}
