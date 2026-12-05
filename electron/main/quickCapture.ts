import { BrowserWindow, globalShortcut, screen } from 'electron'
import { SyncEngine } from './micloud/syncEngine'
import { isWin11AcrylicSupported, WindowManager } from './windowManager'

const QUICK_WIN_IDLE_DISPOSE_MS = 180_000

export class QuickCaptureManager {
  private quickWin: BrowserWindow | null = null
  private idleDisposeTimer: NodeJS.Timeout | null = null
  private registeredToggle = ''
  private registeredQuick = ''

  constructor(
    private syncEngine: SyncEngine,
    private windowManager: WindowManager,
    private preloadPath: string,
    private rendererEntry: { url?: string; file?: string }
  ) {}

  private clearIdleTimer(): void {
    if (this.idleDisposeTimer) {
      clearTimeout(this.idleDisposeTimer)
      this.idleDisposeTimer = null
    }
  }

  private scheduleIdleDispose(): void {
    this.clearIdleTimer()
    this.idleDisposeTimer = setTimeout(() => {
      this.idleDisposeTimer = null
      if (this.quickWin && !this.quickWin.isDestroyed() && !this.quickWin.isVisible()) {
        this.quickWin.destroy()
        this.quickWin = null
      }
    }, QUICK_WIN_IDLE_DISPOSE_MS)
  }

  private ensureWindow(onReadyToShow: () => void): void {
    if (this.quickWin && !this.quickWin.isDestroyed()) {
      onReadyToShow()
      return
    }

    const useNativeAcrylic = isWin11AcrylicSupported()
    this.quickWin = new BrowserWindow({
      width: 472,
      height: 112,
      frame: false,
      transparent: !useNativeAcrylic,
      backgroundMaterial: useNativeAcrylic ? 'acrylic' : undefined,
      backgroundColor: '#00000000',
      hasShadow: true,
      maximizable: false,
      fullscreenable: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: true,
        spellcheck: false
      }
    })

    this.quickWin.setAlwaysOnTop(true, 'screen-saver')

    this.quickWin.on('blur', () => {
      if (this.quickWin && this.quickWin.isVisible()) {
        this.hide()
      }
    })

    this.quickWin.on('closed', () => {
      this.quickWin = null
    })

    this.quickWin.once('ready-to-show', () => {
      onReadyToShow()
    })

    if (this.rendererEntry.url) {
      void this.quickWin.loadURL(`${this.rendererEntry.url}?view=quick`)
    } else if (this.rendererEntry.file) {
      void this.quickWin.loadFile(this.rendererEntry.file, { query: { view: 'quick' } })
    }
  }

  getWindow(): BrowserWindow | null {
    return this.quickWin
  }

  toggleQuickCapture(): void {
    if (this.quickWin && !this.quickWin.isDestroyed() && this.quickWin.isVisible()) {
      this.hide()
      return
    }

    this.clearIdleTimer()
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    const wa = display.workArea
    const width = 472
    const height = 112
    const x = Math.round(wa.x + (wa.width - width) / 2)
    const y = Math.round(wa.y + wa.height * 0.22)

    this.ensureWindow(() => {
      if (!this.quickWin || this.quickWin.isDestroyed()) return
      this.quickWin.setBounds({ x, y, width, height })
      this.quickWin.setSkipTaskbar(true)
      this.quickWin.setAlwaysOnTop(true, 'screen-saver')
      this.quickWin.show()
      this.quickWin.setSkipTaskbar(true)
      this.quickWin.focus()
      this.quickWin.webContents.send('quick:focus')
    })
  }

  hide(): void {
    if (this.quickWin && !this.quickWin.isDestroyed()) {
      this.quickWin.hide()
      this.scheduleIdleDispose()
    }
  }

  registerShortcuts(): void {
    const settings = this.syncEngine.getSettings()
    const nextToggle = settings.shortcutToggleWidget || 'Alt+M'
    const nextQuick = settings.shortcutQuickCapture || 'Alt+S'

    if (this.registeredToggle) {
      try {
        globalShortcut.unregister(this.registeredToggle)
      } catch {
        // ignore
      }
    }
    if (this.registeredQuick) {
      try {
        globalShortcut.unregister(this.registeredQuick)
      } catch {
        // ignore
      }
    }

    try {
      if (globalShortcut.register(nextToggle, () => this.windowManager.toggleVisibility())) {
        this.registeredToggle = nextToggle
      }
    } catch {
      // ignore
    }

    try {
      if (globalShortcut.register(nextQuick, () => this.toggleQuickCapture())) {
        this.registeredQuick = nextQuick
      }
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.clearIdleTimer()
    globalShortcut.unregisterAll()
    if (this.quickWin && !this.quickWin.isDestroyed()) {
      this.quickWin.destroy()
    }
    this.quickWin = null
  }
}
