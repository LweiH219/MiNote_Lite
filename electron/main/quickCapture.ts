import { BrowserWindow, globalShortcut, screen } from 'electron'
import { SyncEngine } from './micloud/syncEngine'
import { isWin11AcrylicSupported, WindowManager } from './windowManager'

export class QuickCaptureManager {
  private quickWin: BrowserWindow | null = null
  private registeredToggle = ''
  private registeredQuick = ''

  constructor(
    private syncEngine: SyncEngine,
    private windowManager: WindowManager,
    private preloadPath: string,
    private rendererEntry: { url?: string; file?: string }
  ) {}

  initWindow(): void {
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
        sandbox: false
      }
    })

    this.quickWin.setAlwaysOnTop(true, 'screen-saver')

    this.quickWin.on('blur', () => {
      if (this.quickWin && this.quickWin.isVisible()) {
        this.quickWin.hide()
      }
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
    if (!this.quickWin || this.quickWin.isDestroyed()) {
      this.initWindow()
    }
    if (!this.quickWin) return

    if (this.quickWin.isVisible()) {
      this.quickWin.hide()
      return
    }

    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    const wa = display.workArea
    const width = 472
    const height = 112
    const x = Math.round(wa.x + (wa.width - width) / 2)
    const y = Math.round(wa.y + wa.height * 0.22)

    this.quickWin.setBounds({ x, y, width, height })
    this.quickWin.show()
    this.quickWin.focus()
    this.quickWin.webContents.send('quick:focus')
  }

  hide(): void {
    if (this.quickWin && !this.quickWin.isDestroyed()) {
      this.quickWin.hide()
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
    globalShortcut.unregisterAll()
    if (this.quickWin && !this.quickWin.isDestroyed()) {
      this.quickWin.destroy()
    }
    this.quickWin = null
  }
}
