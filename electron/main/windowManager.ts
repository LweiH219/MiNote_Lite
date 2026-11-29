import { app, BrowserWindow, Display, screen, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { release } from 'os'
import { dirname, join } from 'path'
import { DockSide, EdgeTuckPayload, WindowMode } from '@shared/types'
import { SyncEngine } from './micloud/syncEngine'

interface SavedBounds {
  x?: number
  y?: number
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
const MIN_WIDGET_WIDTH = 320
const MIN_WIDGET_HEIGHT = 390
const MINI_WIDTH = 304
const MINI_HEIGHT = 56
const PEEK_STRIP_PX = 12
const GLIDE_DURATION_MS = 150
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
  private minOpenUntil = 0
  private glideTimer: NodeJS.Timeout | null = null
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

  /**
   * 判断某块显示器的指定方向是否为真正的桌面外边界（避开双屏拼接缝，防止窗口藏入副屏或触发异构 DPI 震荡）
   */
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
      this.minOpenUntil = Date.now() + 280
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

  /**
   * 单窗口同屏 60fps 缓动平移：全程保持窗口可见，不调用 hide/show 或切换 setResizable，彻底消除 DWM 亚克力重建闪烁
   */
  private glideMainTo(targetX: number, targetY: number, durationMs = GLIDE_DURATION_MS): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.cancelGlide()

    const startBounds = this.mainWin.getBounds()
    const startX = startBounds.x
    const startY = startBounds.y
    const w = startBounds.width
    const h = startBounds.height

    if (Math.abs(targetX - startX) <= 1 && Math.abs(targetY - startY) <= 1) {
      this.isProgrammaticMove = true
      this.mainWin.setBounds({ x: Math.round(targetX), y: Math.round(targetY), width: w, height: h })
      setTimeout(() => {
        this.isProgrammaticMove = false
      }, 40)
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
        setTimeout(() => {
          this.isProgrammaticMove = false
        }, 50)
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

    this.applyPinState()

    if (process.platform === 'win32') {
      this.mainWin.hookWindowMessage(WM_EXITSIZEMOVE, () => {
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
    })

    this.mainWin.on('resized', () => {
      if (!this.mainWin || this.isProgrammaticMove) return
      const curSettings = this.syncEngine.getSettings()
      if (curSettings.mode === 'widget') {
        const b = this.mainWin.getBounds()
        this.widgetBounds.width = b.width
        this.widgetBounds.height = b.height
        this.saveBounds()
      }
    })

    this.mainWin.on('close', (e) => {
      if (!this.isQuitting) {
        e.preventDefault()
        this.cancelGlide()
        this.mainWin?.hide()
        this.syncEngine.restartPollingTimer(true)
      }
    })

    this.mainWin.on('show', () => {
      this.syncEngine.restartPollingTimer(false)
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
    if (curSettings.mode !== 'widget') return

    const b = this.mainWin.getBounds()
    const display = screen.getDisplayMatching(b)
    const wa = display.workArea

    this.widgetBounds = {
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
      this.setMode('edge', 'left')
    } else if (
      b.x + b.width >= wa.x + wa.width - snapThreshold &&
      this.isOuterScreenEdge(display, 'right')
    ) {
      this.setMode('edge', 'right')
    } else if (b.y <= wa.y + snapThreshold && this.isOuterScreenEdge(display, 'top')) {
      this.setMode('edge', 'top')
    }
  }

  applyPinState(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    const shouldPin = settings.pinned || settings.mode === 'edge' || settings.mode === 'mini'
    this.mainWin.setAlwaysOnTop(shouldPin, shouldPin ? 'floating' : 'normal')
  }

  toggleVisibility(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    if (settings.mode === 'edge') {
      if (!this.mainWin.isVisible()) {
        this.mainWin.show()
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
  }

  setMode(mode: WindowMode, dockSide?: DockSide): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const prev = this.syncEngine.getSettings()

    if (prev.mode === 'widget') {
      const b = this.mainWin.getBounds()
      const disp = screen.getDisplayMatching(b)
      this.widgetBounds = {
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
      this.applyPinState()
      return
    }

    if (mode === 'mini') {
      this.cancelGlide()
      this.sendEdgeTuckState(false, 0)
      this.syncEngine.updateSettings({ mode: 'mini', dockSide: 'none' })
      this.applyMiniGeometry()
      this.mainWin.show()
      this.applyPinState()
      return
    }

    if (mode === 'edge') {
      const display = this.getDockDisplay()
      this.widgetBounds.dockDisplayId = display.id
      let resolvedDock: DockSide = dockSide && dockSide !== 'none' ? dockSide : 'right'

      // 若请求停靠的方向是双屏拼接内缝，自动就近切换到当前屏幕真正的外边缘
      if (
        (resolvedDock === 'right' || resolvedDock === 'left' || resolvedDock === 'top') &&
        !this.isOuterScreenEdge(display, resolvedDock)
      ) {
        if (this.isOuterScreenEdge(display, 'right')) resolvedDock = 'right'
        else if (this.isOuterScreenEdge(display, 'left')) resolvedDock = 'left'
        else resolvedDock = 'top'
      }

      if (prev.mode === 'mini') {
        const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
        const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
        const cur = this.mainWin.getBounds()
        this.setMainSizeAndPosition(
          { x: cur.x, y: cur.y, width: w, height: h },
          { w: MIN_WIDGET_WIDTH, h: MIN_WIDGET_HEIGHT },
          false
        )
      } else {
        // 贴边期间固定禁用系统缩放边框，使外露的 12px 胶囊全区域均可干净响应指针悬停与拖拽
        this.mainWin.setResizable(false)
      }

      this.saveBounds()
      this.syncEngine.updateSettings({ mode: 'edge', dockSide: resolvedDock })
      this.applyPinState()
      if (!this.mainWin.isVisible()) {
        this.mainWin.show()
      }
      this.applyEdgeDockPosition(resolvedDock, true, 420, true)
    }
  }

  setEdgePeek(open: boolean): void {
    const settings = this.syncEngine.getSettings()
    if (settings.mode !== 'edge' || this.pointerDrag) return
    if (!open && Date.now() < this.minOpenUntil) return
    if (this.isTucked === !open) return
    this.applyEdgeDockPosition(settings.dockSide, !open, 0, true)
  }

  private computeEdgePosition(
    display: Display,
    dockSide: DockSide,
    tucked: boolean,
    w: number,
    h: number
  ): { x: number; y: number } {
    const wa = display.workArea
    const clampedY = Math.max(
      wa.y + 12,
      Math.min(this.widgetBounds.y ?? wa.y + 64, wa.y + wa.height - h - 12)
    )
    const clampedX = Math.max(
      wa.x + 12,
      Math.min(this.widgetBounds.x ?? wa.x + 64, wa.x + wa.width - w - 12)
    )

    if (dockSide === 'right') {
      return {
        x: tucked ? wa.x + wa.width - PEEK_STRIP_PX : wa.x + wa.width - w,
        y: clampedY
      }
    }
    if (dockSide === 'left') {
      return {
        x: tucked ? wa.x - w + PEEK_STRIP_PX : wa.x,
        y: clampedY
      }
    }
    return {
      x: clampedX,
      y: tucked ? wa.y - h + PEEK_STRIP_PX : wa.y
    }
  }

  private applyEdgeDockPosition(
    dockSide: DockSide,
    tucked: boolean,
    cooldownMs: number,
    animate: boolean
  ): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const display = this.getDockDisplay()
    const cur = this.mainWin.getBounds()
    const pos = this.computeEdgePosition(display, dockSide, tucked, cur.width, cur.height)

    this.sendEdgeTuckState(tucked, cooldownMs)
    if (animate) {
      this.glideMainTo(pos.x, pos.y, GLIDE_DURATION_MS)
    } else {
      this.glideMainTo(pos.x, pos.y, 0)
    }
  }

  // ==================== W3C PointerCapture 边缘胶囊与贴边顶栏丝滑拖拽 ====================

  beginEdgePointerDrag(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const settings = this.syncEngine.getSettings()
    if (settings.mode !== 'edge') return

    this.cancelGlide()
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
    const w = startWinBounds.width
    const h = startWinBounds.height
    const detachThreshold = 34

    // 检测用户是否将胶囊或贴边窗口往屏幕内侧拉出超过阈值
    const pulledInward =
      (dockSide === 'right' && dx < -detachThreshold) ||
      (dockSide === 'left' && dx > detachThreshold) ||
      (dockSide === 'top' && dy > detachThreshold)

    if (pulledInward || this.pointerDrag.detachedLive) {
      if (!this.pointerDrag.detachedLive) {
        this.pointerDrag.detachedLive = true
        this.sendEdgeTuckState(false, 0)
      }

      let freeX = startWinBounds.x + dx
      let freeY = startWinBounds.y + dy
      if (wasTucked) {
        if (dockSide === 'right') {
          freeX = wa.x + wa.width - w + (dx + detachThreshold)
        } else if (dockSide === 'left') {
          freeX = wa.x + (dx - detachThreshold)
        } else if (dockSide === 'top') {
          freeY = wa.y + (dy - detachThreshold)
        }
      }

      this.isProgrammaticMove = true
      this.mainWin.setBounds({
        x: Math.round(freeX),
        y: Math.round(freeY),
        width: w,
        height: h
      })
      return
    }

    // 沿当前停靠边缘丝滑上下/左右滑动调整位置
    this.isProgrammaticMove = true
    if (dockSide === 'top') {
      const nextX = Math.max(wa.x + 12, Math.min(startWinBounds.x + dx, wa.x + wa.width - w - 12))
      this.widgetBounds.x = nextX
      this.mainWin.setBounds({ x: Math.round(nextX), y: startWinBounds.y, width: w, height: h })
    } else {
      const nextY = Math.max(wa.y + 12, Math.min(startWinBounds.y + dy, wa.y + wa.height - h - 12))
      this.widgetBounds.y = nextY
      this.mainWin.setBounds({ x: startWinBounds.x, y: Math.round(nextY), width: w, height: h })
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

    // 轻点边缘胶囊（位移 < 5px）：平滑滑出主挂件
    if (drag.wasTucked && movedDist < 5) {
      this.applyEdgeDockPosition(drag.dockSide, false, 0, true)
      return
    }

    // 已往屏幕内侧拖离边缘：正式解除贴边恢复自由悬浮模式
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
      this.applyPinState()
      this.glideMainTo(safeX, safeY, 90)
      return
    }

    // 沿边缘调整了停靠高度：持久化新高度并保持当前收放状态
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

    this.widgetBounds = { x, y, width: w, height: h, dockDisplayId: display.id }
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
  }
}
