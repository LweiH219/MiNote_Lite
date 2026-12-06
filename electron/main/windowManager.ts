import { app, BrowserWindow, Display, screen, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { release } from 'os'
import { dirname, join } from 'path'
import { DockSide, EdgeTuckPayload, WindowMode } from '@shared/types'
import { SyncEngine } from './micloud/syncEngine'

interface SavedBounds {
  x?: number
  y?: number
  edgeX?: number
  edgeY?: number
  width: number
  height: number
  dockDisplayId?: number
}

interface DragOriginState {
  startWinBounds: Electron.Rectangle
  wasTucked: boolean
  dockSide: DockSide
  display: Display
  detachedLive: boolean
}

const DEFAULT_WIDGET_WIDTH = 352
const DEFAULT_WIDGET_HEIGHT = 500
const MIN_WIDGET_WIDTH = 276
const MIN_WIDGET_HEIGHT = 360
const MINI_WIDTH = 304
const MINI_HEIGHT = 56
const PEEK_STRIP_PX = 7
const EDGE_CAPSULE_HEIGHT = 76
const EDGE_TOP_CAPSULE_WIDTH = 140
const GLIDE_DURATION_MS = 150
const WM_ENTERSIZEMOVE = 0x0231
const WM_EXITSIZEMOVE = 0x0232

export function isWin11AcrylicSupported(): boolean {
  if (process.platform !== 'win32') return false
  const build = Number(release().split('.')[2] || 0)
  return build >= 22000
}

export class WindowManager {
  private mainWin: BrowserWindow | null = null
  private boundsPath: string
  private widgetBounds: SavedBounds
  private isProgrammaticMove = false
  private isQuitting = false

  private isTucked = false
  private isNativeSizeMove = false
  private minOpenUntil = 0
  private glideTimer: NodeJS.Timeout | null = null
  private retuckRetryTimer: NodeJS.Timeout | null = null
  private pointerDrag: DragOriginState | null = null

  constructor(
    private syncEngine: SyncEngine,
    private preloadPath: string,
    private rendererEntry: { url?: string; file?: string }
  ) {
    this.boundsPath = join(app.getPath('userData'), 'window-bounds.json')
    this.widgetBounds = this.loadBounds()
  }

  setQuitting(val: boolean): void {
    this.isQuitting = val
  }

  isEdgeTucked(): boolean {
    return this.isTucked
  }

  getMainWindow(): BrowserWindow | null {
    return this.mainWin
  }

  private loadBounds(): SavedBounds {
    try {
      if (existsSync(this.boundsPath)) {
        const parsed = JSON.parse(readFileSync(this.boundsPath, 'utf-8')) as Partial<SavedBounds>
        return {
          x: typeof parsed.x === 'number' ? parsed.x : undefined,
          y: typeof parsed.y === 'number' ? parsed.y : undefined,
          edgeX: typeof parsed.edgeX === 'number' ? parsed.edgeX : undefined,
          edgeY: typeof parsed.edgeY === 'number' ? parsed.edgeY : undefined,
          width: Math.max(
            MIN_WIDGET_WIDTH,
            Math.min(760, Number(parsed.width) || DEFAULT_WIDGET_WIDTH)
          ),
          height: Math.max(
            MIN_WIDGET_HEIGHT,
            Math.min(900, Number(parsed.height) || DEFAULT_WIDGET_HEIGHT)
          ),
          dockDisplayId: typeof parsed.dockDisplayId === 'number' ? parsed.dockDisplayId : undefined
        }
      }
    } catch {
      // Fallback to default geometry
    }
    return { width: DEFAULT_WIDGET_WIDTH, height: DEFAULT_WIDGET_HEIGHT }
  }

  private saveBounds(): void {
    try {
      const dir = dirname(this.boundsPath)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(this.boundsPath, JSON.stringify(this.widgetBounds, null, 2), 'utf-8')
    } catch {
      // Ignore transient disk write error
    }
  }

  private clearRetuckRetry(): void {
    if (this.retuckRetryTimer) {
      clearTimeout(this.retuckRetryTimer)
      this.retuckRetryTimer = null
    }
  }

  /**
   * 统一强化无任务栏图标与高优先级置顶属性，修复 Win32 修改窗口样式后重置 WS_EX_TOOLWINDOW 与 Topmost 的问题
   */
  enforceWindowTraits(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.mainWin.setSkipTaskbar(true)
    this.applyPinState()
  }

  private isOuterScreenEdge(target: Display, side: 'left' | 'right' | 'top'): boolean {
    const all = screen.getAllDisplays()
    const tb = target.bounds

    for (const other of all) {
      if (other.id === target.id) continue
      const ob = other.bounds
      const verticalOverlap =
        Math.min(tb.y + tb.height, ob.y + ob.height) - Math.max(tb.y, ob.y) > 40
      const horizontalOverlap =
        Math.min(tb.x + tb.width, ob.x + ob.width) - Math.max(tb.x, ob.x) > 40

      if (side === 'left' && verticalOverlap && Math.abs(ob.x + ob.width - tb.x) <= 16) {
        return false
      }
      if (side === 'right' && verticalOverlap && Math.abs(ob.x - (tb.x + tb.width)) <= 16) {
        return false
      }
      if (side === 'top' && horizontalOverlap && Math.abs(ob.y + ob.height - tb.y) <= 16) {
        return false
      }
    }
    return true
  }

  private getDockDisplay(): Display {
    const all = screen.getAllDisplays()
    if (this.widgetBounds.dockDisplayId !== undefined) {
      const matched = all.find((d) => d.id === this.widgetBounds.dockDisplayId)
      if (matched) return matched
    }
    if (this.mainWin && !this.mainWin.isDestroyed()) {
      return screen.getDisplayMatching(this.mainWin.getBounds())
    }
    return screen.getPrimaryDisplay()
  }

  private sendEdgeTuckState(tucked: boolean, cooldownMs = 0): void {
    this.isTucked = tucked
    if (!tucked) {
      this.minOpenUntil = Date.now() + 240
    }
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const payload: EdgeTuckPayload = { tucked, cooldownMs }
    this.mainWin.webContents.send('edge:tuck-changed', payload)
  }

  private cancelGlide(): void {
    if (this.glideTimer) {
      clearInterval(this.glideTimer)
      this.glideTimer = null
    }
  }

  private glideMainTo(
    targetX: number,
    targetY: number,
    durationMs = GLIDE_DURATION_MS,
    onComplete?: () => void
  ): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.cancelGlide()

    const startBounds = this.mainWin.getBounds()
    const startX = startBounds.x
    const startY = startBounds.y
    const w = startBounds.width
    const h = startBounds.height

    if (durationMs <= 0 || (Math.abs(targetX - startX) <= 1 && Math.abs(targetY - startY) <= 1)) {
      this.isProgrammaticMove = true
      this.mainWin.setBounds({
        x: Math.round(targetX),
        y: Math.round(targetY),
        width: w,
        height: h
      })
      onComplete?.()
      setTimeout(() => {
        this.isProgrammaticMove = false
      }, 45)
      return
    }

    const startedAt = Date.now()
    this.isProgrammaticMove = true

    this.glideTimer = setInterval(() => {
      if (!this.mainWin || this.mainWin.isDestroyed()) {
        this.cancelGlide()
        this.isProgrammaticMove = false
        return
      }
      const elapsed = Date.now() - startedAt
      const progress = Math.min(1, elapsed / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)

      const curX = Math.round(startX + (targetX - startX) * eased)
      const curY = Math.round(startY + (targetY - startY) * eased)
      this.mainWin.setBounds({ x: curX, y: curY, width: w, height: h })

      if (progress >= 1) {
        this.cancelGlide()
        onComplete?.()
        setTimeout(() => {
          this.isProgrammaticMove = false
        }, 55)
      }
    }, 16)
  }

  private setMainSizeAndPosition(
    bounds: { x: number; y: number; width: number; height: number },
    minSize: { w: number; h: number },
    allowResize: boolean
  ): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.cancelGlide()
    this.isProgrammaticMove = true
    this.mainWin.setResizable(true)
    this.mainWin.setMinimumSize(minSize.w, minSize.h)
    this.mainWin.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height)
    })
    if (!allowResize) {
      this.mainWin.setResizable(false)
    }
    this.enforceWindowTraits()
    setTimeout(() => {
      this.isProgrammaticMove = false
    }, 100)
  }

  createMainWindow(startHidden = false): BrowserWindow {
    const primaryWorkArea = screen.getPrimaryDisplay().workArea
    const initialX =
      this.widgetBounds.x ??
      primaryWorkArea.x + primaryWorkArea.width - this.widgetBounds.width - 36
    const initialY = this.widgetBounds.y ?? primaryWorkArea.y + 52

    const settings = this.syncEngine.getSettings()
    const useNativeAcrylic = isWin11AcrylicSupported()

    this.mainWin = new BrowserWindow({
      x: initialX,
      y: initialY,
      width: this.widgetBounds.width,
      height: this.widgetBounds.height,
      minWidth: MIN_WIDGET_WIDTH,
      minHeight: MIN_WIDGET_HEIGHT,
      frame: false,
      transparent: !useNativeAcrylic,
      backgroundMaterial: useNativeAcrylic ? 'acrylic' : undefined,
      backgroundColor: '#00000000',
      hasShadow: true,
      maximizable: false,
      fullscreenable: false,
      resizable: settings.mode === 'widget',
      skipTaskbar: true,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false
      }
    })

    this.enforceWindowTraits()

    if (process.platform === 'win32') {
      this.mainWin.hookWindowMessage(WM_ENTERSIZEMOVE, () => {
        this.isNativeSizeMove = true
        this.clearRetuckRetry()
      })
      this.mainWin.hookWindowMessage(WM_EXITSIZEMOVE, () => {
        this.isNativeSizeMove = false
        if (!this.isProgrammaticMove) {
          this.handleFreeWidgetDragEnd()
        }
      })
    } else {
      this.mainWin.on('moved', () => {
        if (!this.isProgrammaticMove) {
          this.handleFreeWidgetDragEnd()
        }
      })
    }

    this.mainWin.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        void shell.openExternal(url)
      }
      return { action: 'deny' }
    })

    this.mainWin.on('ready-to-show', () => {
      if (!this.mainWin) return
      const curSettings = this.syncEngine.getSettings()
      if (curSettings.mode === 'edge') {
        this.applyEdgeDockPosition(curSettings.dockSide, true, 0, false)
        if (!startHidden) this.mainWin.show()
      } else if (curSettings.mode === 'mini') {
        this.applyMiniGeometry()
        if (!startHidden) this.mainWin.show()
      } else if (!startHidden) {
        this.mainWin.show()
      }
      this.enforceWindowTraits()
    })

    this.mainWin.on('resized', () => {
      if (!this.mainWin || this.isProgrammaticMove) return
      const curSettings = this.syncEngine.getSettings()
      if (curSettings.mode === 'widget' || (curSettings.mode === 'edge' && !this.isTucked)) {
        const b = this.mainWin.getBounds()
        this.widgetBounds.width = Math.max(MIN_WIDGET_WIDTH, b.width)
        this.widgetBounds.height = Math.max(MIN_WIDGET_HEIGHT, b.height)
        this.saveBounds()
      }
    })

    this.mainWin.on('close', (e) => {
      if (!this.isQuitting) {
        e.preventDefault()
        this.cancelGlide()
        this.clearRetuckRetry()
        this.mainWin?.hide()
        this.syncEngine.restartPollingTimer(true)
      }
    })

    this.mainWin.on('show', () => {
      this.enforceWindowTraits()
      this.syncEngine.restartPollingTimer(false)
    })

    this.mainWin.on('focus', () => {
      this.enforceWindowTraits()
    })

    this.mainWin.on('blur', () => {
      this.enforceWindowTraits()
    })

    if (this.rendererEntry.url) {
      void this.mainWin.loadURL(this.rendererEntry.url)
    } else if (this.rendererEntry.file) {
      void this.mainWin.loadFile(this.rendererEntry.file)
    }

    return this.mainWin
  }

  private handleFreeWidgetDragEnd(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const curSettings = this.syncEngine.getSettings()

    if (curSettings.mode === 'edge' && !this.isTucked) {
      const b = this.mainWin.getBounds()
      const display = this.getDockDisplay()
      const wa = display.workArea
      const w = Math.max(MIN_WIDGET_WIDTH, b.width)
      const h = Math.max(MIN_WIDGET_HEIGHT, b.height)
      let alignedX = b.x
      let alignedY = b.y

      if (curSettings.dockSide === 'right') {
        alignedX = wa.x + wa.width - w
        alignedY = Math.max(wa.y + 12, Math.min(b.y, wa.y + wa.height - h - 12))
        this.widgetBounds.y = alignedY
        this.widgetBounds.edgeY = alignedY + Math.round((h - EDGE_CAPSULE_HEIGHT) / 2)
      } else if (curSettings.dockSide === 'left') {
        alignedX = wa.x
        alignedY = Math.max(wa.y + 12, Math.min(b.y, wa.y + wa.height - h - 12))
        this.widgetBounds.y = alignedY
        this.widgetBounds.edgeY = alignedY + Math.round((h - EDGE_CAPSULE_HEIGHT) / 2)
      } else if (curSettings.dockSide === 'top') {
        alignedX = Math.max(wa.x + 12, Math.min(b.x, wa.x + wa.width - w - 12))
        alignedY = wa.y
        this.widgetBounds.x = alignedX
        this.widgetBounds.edgeX = alignedX + Math.round((w - EDGE_TOP_CAPSULE_WIDTH) / 2)
      }

      this.widgetBounds.width = w
      this.widgetBounds.height = h
      this.saveBounds()

      if (alignedX !== b.x || alignedY !== b.y || w !== b.width || h !== b.height) {
        this.isProgrammaticMove = true
        this.mainWin.setBounds({ x: Math.round(alignedX), y: Math.round(alignedY), width: w, height: h })
        setTimeout(() => {
          this.isProgrammaticMove = false
        }, 50)
      }
      this.enforceWindowTraits()
      return
    }

    if (curSettings.mode !== 'widget') return

    const b = this.mainWin.getBounds()
    const display = screen.getDisplayMatching(b)
    const wa = display.workArea

    this.widgetBounds = {
      ...this.widgetBounds,
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      dockDisplayId: display.id
    }
    this.saveBounds()

    if (!curSettings.autoEdgeSnap) return

    const snapThreshold = 14
    if (b.x <= wa.x + snapThreshold && this.isOuterScreenEdge(display, 'left')) {
      this.widgetBounds.edgeY = b.y + Math.round((b.height - EDGE_CAPSULE_HEIGHT) / 2)
      this.setMode('edge', 'left')
    } else if (
      b.x + b.width >= wa.x + wa.width - snapThreshold &&
      this.isOuterScreenEdge(display, 'right')
    ) {
      this.widgetBounds.edgeY = b.y + Math.round((b.height - EDGE_CAPSULE_HEIGHT) / 2)
      this.setMode('edge', 'right')
    } else if (b.y <= wa.y + snapThreshold && this.isOuterScreenEdge(display, 'top')) {
      this.widgetBounds.edgeX = b.x + Math.round((b.width - EDGE_TOP_CAPSULE_WIDTH) / 2)
      this.setMode('edge', 'top')
    }
  }

  applyPinState(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    const shouldPin = settings.pinned || settings.mode === 'edge' || settings.mode === 'mini'
    if (shouldPin) {
      this.mainWin.setAlwaysOnTop(true, 'screen-saver')
    } else {
      this.mainWin.setAlwaysOnTop(false, 'normal')
    }
  }

  toggleVisibility(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    if (settings.mode === 'edge') {
      if (!this.mainWin.isVisible()) {
        this.mainWin.show()
        this.enforceWindowTraits()
      }
      this.setEdgePeek(this.isTucked)
      return
    }

    if (this.mainWin.isVisible()) {
      this.mainWin.hide()
      this.syncEngine.restartPollingTimer(true)
    } else {
      this.mainWin.show()
      this.mainWin.focus()
      this.enforceWindowTraits()
      this.syncEngine.restartPollingTimer(false)
    }
  }

  showMain(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    if (settings.mode === 'edge') {
      this.setMode('widget', 'none')
      return
    }
    this.mainWin.show()
    this.mainWin.focus()
    this.enforceWindowTraits()
  }

  setMode(mode: WindowMode, dockSide?: DockSide): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const prev = this.syncEngine.getSettings()
    this.clearRetuckRetry()

    if (prev.mode === 'widget') {
      const b = this.mainWin.getBounds()
      const disp = screen.getDisplayMatching(b)
      this.widgetBounds = {
        ...this.widgetBounds,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        dockDisplayId: disp.id
      }
      this.saveBounds()
    }

    if (mode === 'widget') {
      this.cancelGlide()
      this.sendEdgeTuckState(false, 0)
      this.syncEngine.updateSettings({ mode: 'widget', dockSide: 'none' })
      this.applyWidgetGeometry()
      this.mainWin.show()
      this.mainWin.focus()
      this.enforceWindowTraits()
      return
    }

    if (mode === 'mini') {
      this.cancelGlide()
      this.sendEdgeTuckState(false, 0)
      this.syncEngine.updateSettings({ mode: 'mini', dockSide: 'none' })
      this.applyMiniGeometry()
      this.mainWin.show()
      this.enforceWindowTraits()
      return
    }

    if (mode === 'edge') {
      const display = this.getDockDisplay()
      this.widgetBounds.dockDisplayId = display.id
      let resolvedDock: DockSide = dockSide && dockSide !== 'none' ? dockSide : 'right'

      if (
        (resolvedDock === 'right' || resolvedDock === 'left' || resolvedDock === 'top') &&
        !this.isOuterScreenEdge(display, resolvedDock)
      ) {
        if (this.isOuterScreenEdge(display, 'right')) resolvedDock = 'right'
        else if (this.isOuterScreenEdge(display, 'left')) resolvedDock = 'left'
        else resolvedDock = 'top'
      }

      const fullW = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
      const fullH = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)

      if (this.widgetBounds.edgeY === undefined && this.widgetBounds.y !== undefined) {
        this.widgetBounds.edgeY =
          this.widgetBounds.y + Math.round((fullH - EDGE_CAPSULE_HEIGHT) / 2)
      }
      if (this.widgetBounds.edgeX === undefined && this.widgetBounds.x !== undefined) {
        this.widgetBounds.edgeX =
          this.widgetBounds.x + Math.round((fullW - EDGE_TOP_CAPSULE_WIDTH) / 2)
      }

      if (prev.mode === 'mini') {
        const cur = this.mainWin.getBounds()
        this.setMainSizeAndPosition(
          { x: cur.x, y: cur.y, width: fullW, height: fullH },
          { w: EDGE_TOP_CAPSULE_WIDTH, h: EDGE_CAPSULE_HEIGHT },
          false
        )
      } else {
        this.mainWin.setResizable(false)
      }

      this.saveBounds()
      this.syncEngine.updateSettings({ mode: 'edge', dockSide: resolvedDock })
      this.enforceWindowTraits()
      if (!this.mainWin.isVisible()) {
        this.mainWin.show()
        this.enforceWindowTraits()
      }
      this.applyEdgeDockPosition(resolvedDock, true, 420, true)
    }
  }

  private isCursorOnResizeBorderHalo(): boolean {
    if (!this.mainWin || this.mainWin.isDestroyed()) return false
    try {
      const pt = screen.getCursorScreenPoint()
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false
      if (Math.abs(pt.x) > 100_000 || Math.abs(pt.y) > 100_000) return false
      const b = this.mainWin.getBounds()
      const halo = 8
      return (
        pt.x >= b.x - halo &&
        pt.x <= b.x + b.width + halo &&
        pt.y >= b.y - halo &&
        pt.y <= b.y + b.height + halo
      )
    } catch {
      return false
    }
  }

  setEdgePeek(open: boolean): void {
    const settings = this.syncEngine.getSettings()
    if (settings.mode !== 'edge' || this.pointerDrag) return

    if (open) {
      this.clearRetuckRetry()
      if (!this.isTucked) return
      this.applyEdgeDockPosition(settings.dockSide, false, 0, true)
      return
    }

    if (this.isTucked) {
      this.clearRetuckRetry()
      return
    }

    // 若用户正在拖拽窗口边框缩放或指针正悬停在窗口缩放边缘上，暂缓收回
    if (this.isNativeSizeMove || this.isCursorOnResizeBorderHalo()) {
      this.clearRetuckRetry()
      this.retuckRetryTimer = setTimeout(() => {
        this.retuckRetryTimer = null
        this.setEdgePeek(false)
      }, 240)
      return
    }

    const now = Date.now()
    if (now < this.minOpenUntil) {
      this.clearRetuckRetry()
      this.retuckRetryTimer = setTimeout(() => {
        this.retuckRetryTimer = null
        this.setEdgePeek(false)
      }, this.minOpenUntil - now + 25)
      return
    }

    this.applyEdgeDockPosition(settings.dockSide, true, 0, true)
  }

  private getFullWidgetDimensions(): { w: number; h: number } {
    return {
      w: Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH),
      h: Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    }
  }

  private computeEdgeGeometries(
    display: Display,
    dockSide: DockSide
  ): {
    capsule: Electron.Rectangle
    openPanel: Electron.Rectangle
    slideHiddenPanel: Electron.Rectangle
  } {
    const wa = display.workArea
    const { w: fullW, h: fullH } = this.getFullWidgetDimensions()

    if (dockSide === 'top') {
      const defaultEdgeX =
        (this.widgetBounds.x ?? wa.x + wa.width - fullW - 48) +
        Math.round((fullW - EDGE_TOP_CAPSULE_WIDTH) / 2)
      const capX = Math.max(
        wa.x + 12,
        Math.min(this.widgetBounds.edgeX ?? defaultEdgeX, wa.x + wa.width - EDGE_TOP_CAPSULE_WIDTH - 12)
      )
      const openX = Math.max(
        wa.x + 12,
        Math.min(
          capX - Math.round((fullW - EDGE_TOP_CAPSULE_WIDTH) / 2),
          wa.x + wa.width - fullW - 12
        )
      )
      return {
        capsule: {
          x: Math.round(capX),
          y: Math.round(wa.y - EDGE_CAPSULE_HEIGHT + PEEK_STRIP_PX),
          width: EDGE_TOP_CAPSULE_WIDTH,
          height: EDGE_CAPSULE_HEIGHT
        },
        openPanel: {
          x: Math.round(openX),
          y: Math.round(wa.y),
          width: fullW,
          height: fullH
        },
        slideHiddenPanel: {
          x: Math.round(openX),
          y: Math.round(wa.y - fullH + PEEK_STRIP_PX),
          width: fullW,
          height: fullH
        }
      }
    }

    const defaultEdgeY =
      (this.widgetBounds.y ?? wa.y + 64) + Math.round((fullH - EDGE_CAPSULE_HEIGHT) / 2)
    const capY = Math.max(
      wa.y + 12,
      Math.min(this.widgetBounds.edgeY ?? defaultEdgeY, wa.y + wa.height - EDGE_CAPSULE_HEIGHT - 12)
    )
    const openY = Math.max(
      wa.y + 12,
      Math.min(
        capY - Math.round((fullH - EDGE_CAPSULE_HEIGHT) / 2),
        wa.y + wa.height - fullH - 12
      )
    )

    const tuckedX =
      dockSide === 'left' ? wa.x - fullW + PEEK_STRIP_PX : wa.x + wa.width - PEEK_STRIP_PX
    const openX = dockSide === 'left' ? wa.x : wa.x + wa.width - fullW

    return {
      capsule: {
        x: Math.round(tuckedX),
        y: Math.round(capY),
        width: fullW,
        height: EDGE_CAPSULE_HEIGHT
      },
      openPanel: {
        x: Math.round(openX),
        y: Math.round(openY),
        width: fullW,
        height: fullH
      },
      slideHiddenPanel: {
        x: Math.round(tuckedX),
        y: Math.round(openY),
        width: fullW,
        height: fullH
      }
    }
  }

  private applyCompactCapsuleBounds(capsule: Electron.Rectangle, dockSide: DockSide): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.isProgrammaticMove = true
    this.mainWin.setResizable(true)
    if (dockSide === 'top') {
      const display = this.getDockDisplay()
      const wa = display.workArea
      const capX = Math.max(
        wa.x + 12,
        Math.min(
          this.widgetBounds.edgeX ?? capsule.x,
          wa.x + wa.width - EDGE_TOP_CAPSULE_WIDTH - 12
        )
      )
      this.mainWin.setMinimumSize(EDGE_TOP_CAPSULE_WIDTH, EDGE_CAPSULE_HEIGHT)
      this.mainWin.setBounds({
        x: Math.round(capX),
        y: capsule.y,
        width: EDGE_TOP_CAPSULE_WIDTH,
        height: EDGE_CAPSULE_HEIGHT
      })
    } else {
      this.mainWin.setMinimumSize(MIN_WIDGET_WIDTH, EDGE_CAPSULE_HEIGHT)
      this.mainWin.setBounds(capsule)
    }
    this.mainWin.setResizable(false)
    this.enforceWindowTraits()
    setTimeout(() => {
      this.isProgrammaticMove = false
    }, 50)
  }

  private applyEdgeDockPosition(
    dockSide: DockSide,
    tucked: boolean,
    cooldownMs: number,
    animate: boolean
  ): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const display = this.getDockDisplay()
    const { capsule, openPanel, slideHiddenPanel } = this.computeEdgeGeometries(display, dockSide)

    if (!tucked) {
      // 展开态开启原生窗口缩放边框（允许在贴边展开时自由调节宽高），滑入屏幕后保持对齐
      this.isProgrammaticMove = true
      this.mainWin.setResizable(true)
      this.mainWin.setMinimumSize(MIN_WIDGET_WIDTH, MIN_WIDGET_HEIGHT)
      this.mainWin.setBounds(animate ? slideHiddenPanel : openPanel)
      this.enforceWindowTraits()

      this.sendEdgeTuckState(false, cooldownMs)
      if (animate) {
        this.glideMainTo(openPanel.x, openPanel.y, GLIDE_DURATION_MS)
      } else {
        setTimeout(() => {
          this.isProgrammaticMove = false
        }, 50)
      }
      return
    }

    // 收回至屏幕边缘：先锁定缩放边框并平滑滑出屏幕，动画结束瞬间在屏外收敛为 76px 短胶囊
    this.mainWin.setResizable(false)
    this.enforceWindowTraits()
    this.sendEdgeTuckState(true, cooldownMs)
    if (animate) {
      this.glideMainTo(slideHiddenPanel.x, slideHiddenPanel.y, GLIDE_DURATION_MS, () => {
        if (this.isTucked && !this.pointerDrag) {
          this.applyCompactCapsuleBounds(capsule, dockSide)
        }
      })
    } else {
      this.cancelGlide()
      this.applyCompactCapsuleBounds(capsule, dockSide)
    }
  }

  // ==================== W3C PointerCapture 边缘胶囊与贴边顶栏丝滑拖拽 ====================

  beginEdgePointerDrag(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    if (settings.mode !== 'edge') return

    this.cancelGlide()
    this.clearRetuckRetry()
    this.pointerDrag = {
      startWinBounds: this.mainWin.getBounds(),
      wasTucked: this.isTucked,
      dockSide: settings.dockSide,
      display: this.getDockDisplay(),
      detachedLive: false
    }
  }

  moveEdgePointerDrag(dx: number, dy: number): void {
    if (!this.mainWin || this.mainWin.isDestroyed() || !this.pointerDrag) return
    const { startWinBounds, wasTucked, dockSide, display } = this.pointerDrag
    const wa = display.workArea
    const { w: fullW, h: fullH } = this.getFullWidgetDimensions()
    const detachThreshold = 34

    const pulledInward =
      (dockSide === 'right' && dx < -detachThreshold) ||
      (dockSide === 'left' && dx > detachThreshold) ||
      (dockSide === 'top' && dy > detachThreshold)

    if (pulledInward || this.pointerDrag.detachedLive) {
      if (!this.pointerDrag.detachedLive) {
        this.pointerDrag.detachedLive = true
        this.mainWin.setResizable(true)
        this.mainWin.setMinimumSize(MIN_WIDGET_WIDTH, MIN_WIDGET_HEIGHT)
        this.mainWin.setResizable(false)
        this.enforceWindowTraits()
        this.sendEdgeTuckState(false, 0)
      }

      let freeX = startWinBounds.x + dx
      let freeY = startWinBounds.y + dy
      if (wasTucked) {
        if (dockSide === 'right') {
          freeX = wa.x + wa.width - fullW + (dx + detachThreshold)
          freeY = startWinBounds.y - Math.round((fullH - startWinBounds.height) / 2) + dy
        } else if (dockSide === 'left') {
          freeX = wa.x + (dx - detachThreshold)
          freeY = startWinBounds.y - Math.round((fullH - startWinBounds.height) / 2) + dy
        } else if (dockSide === 'top') {
          freeX = startWinBounds.x - Math.round((fullW - startWinBounds.width) / 2) + dx
          freeY = wa.y + (dy - detachThreshold)
        }
      }

      this.isProgrammaticMove = true
      this.mainWin.setBounds({
        x: Math.round(freeX),
        y: Math.round(freeY),
        width: fullW,
        height: fullH
      })
      return
    }

    // 沿当前停靠边缘丝滑上下/左右滑动调整位置（收起态支持沿整个屏幕高度自由移动）
    const curW = startWinBounds.width
    const curH = startWinBounds.height
    this.isProgrammaticMove = true
    if (dockSide === 'top') {
      const nextX = Math.max(
        wa.x + 12,
        Math.min(startWinBounds.x + dx, wa.x + wa.width - curW - 12)
      )
      if (wasTucked) {
        this.widgetBounds.edgeX = nextX
      } else {
        this.widgetBounds.x = nextX
        this.widgetBounds.edgeX = nextX + Math.round((fullW - EDGE_TOP_CAPSULE_WIDTH) / 2)
      }
      this.mainWin.setBounds({
        x: Math.round(nextX),
        y: startWinBounds.y,
        width: curW,
        height: curH
      })
    } else {
      const nextY = Math.max(
        wa.y + 12,
        Math.min(startWinBounds.y + dy, wa.y + wa.height - curH - 12)
      )
      if (wasTucked) {
        this.widgetBounds.edgeY = nextY
      } else {
        this.widgetBounds.y = nextY
        this.widgetBounds.edgeY = nextY + Math.round((fullH - EDGE_CAPSULE_HEIGHT) / 2)
      }
      this.mainWin.setBounds({
        x: startWinBounds.x,
        y: Math.round(nextY),
        width: curW,
        height: curH
      })
    }
  }

  endEdgePointerDrag(dx: number, dy: number): void {
    if (!this.mainWin || this.mainWin.isDestroyed() || !this.pointerDrag) return
    const drag = this.pointerDrag
    this.pointerDrag = null
    setTimeout(() => {
      this.isProgrammaticMove = false
    }, 60)

    const movedDist = Math.hypot(dx, dy)

    if (drag.wasTucked && movedDist < 5) {
      this.applyEdgeDockPosition(drag.dockSide, false, 0, true)
      return
    }

    if (drag.detachedLive) {
      const finalBounds = this.mainWin.getBounds()
      const curDisp = screen.getDisplayMatching(finalBounds)
      const wa = curDisp.workArea
      const safeX = Math.max(
        wa.x + 24,
        Math.min(finalBounds.x, wa.x + wa.width - finalBounds.width - 24)
      )
      const safeY = Math.max(
        wa.y + 24,
        Math.min(finalBounds.y, wa.y + wa.height - finalBounds.height - 24)
      )
      this.widgetBounds = {
        ...this.widgetBounds,
        x: safeX,
        y: safeY,
        width: finalBounds.width,
        height: finalBounds.height,
        dockDisplayId: curDisp.id
      }
      this.saveBounds()
      this.sendEdgeTuckState(false, 0)
      this.mainWin.setResizable(true)
      this.syncEngine.updateSettings({ mode: 'widget', dockSide: 'none' })
      this.enforceWindowTraits()
      this.glideMainTo(safeX, safeY, 90)
      return
    }

    this.saveBounds()
  }

  private applyWidgetGeometry(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const display = this.getDockDisplay()
    const wa = display.workArea

    const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
    const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    let x = this.widgetBounds.x ?? wa.x + wa.width - w - 36
    let y = this.widgetBounds.y ?? wa.y + 52
    x = Math.max(wa.x + 28, Math.min(x, wa.x + wa.width - w - 28))
    y = Math.max(wa.y + 28, Math.min(y, wa.y + wa.height - h - 28))

    this.widgetBounds = {
      ...this.widgetBounds,
      x,
      y,
      width: w,
      height: h,
      dockDisplayId: display.id
    }
    this.saveBounds()
    this.setMainSizeAndPosition(
      { x, y, width: w, height: h },
      { w: MIN_WIDGET_WIDTH, h: MIN_WIDGET_HEIGHT },
      true
    )
  }

  private applyMiniGeometry(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const curBounds = this.mainWin.getBounds()
    const display = screen.getDisplayMatching(curBounds)
    const wa = display.workArea
    const x = Math.max(wa.x + 16, Math.min(curBounds.x, wa.x + wa.width - MINI_WIDTH - 16))
    const y = Math.max(wa.y + 16, Math.min(curBounds.y, wa.y + wa.height - MINI_HEIGHT - 16))
    this.setMainSizeAndPosition(
      { x, y, width: MINI_WIDTH, height: MINI_HEIGHT },
      { w: MINI_WIDTH, h: MINI_HEIGHT },
      false
    )
  }

  dispose(): void {
    this.cancelGlide()
    this.clearRetuckRetry()
  }
}
