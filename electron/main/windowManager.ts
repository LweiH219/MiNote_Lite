import { app, BrowserWindow, screen, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { release } from 'os'
import { dirname, join } from 'path'
import { DockSide, WindowMode } from '@shared/types'
import { SyncEngine } from './micloud/syncEngine'

interface SavedBounds {
  x?: number
  y?: number
  width: number
  height: number
}

const DEFAULT_WIDGET_WIDTH = 352
const DEFAULT_WIDGET_HEIGHT = 500
const MIN_WIDGET_WIDTH = 320
const MIN_WIDGET_HEIGHT = 390
const MINI_WIDTH = 304
const MINI_HEIGHT = 56
const EDGE_BAR_THICKNESS = 16
const EDGE_BAR_LENGTH = 116

const WM_ENTERSIZEMOVE = 0x0231
const WM_EXITSIZEMOVE = 0x0232

const POLL_INTERVAL_MS = 60
const HOVER_OPEN_TICKS = 3 // 180ms 悬停驻留后展开，过滤边缘误触
const HOVER_CLOSE_TICKS = 7 // 420ms 移出宽限后收起
const MIN_OPEN_HOLD_MS = 500 // 展开后至少稳定保持 500ms，杜绝临界区闪烁

export function isWin11AcrylicSupported(): boolean {
  if (process.platform !== 'win32') return false
  const build = Number(release().split('.')[2] || 0)
  return build >= 22000
}

export class WindowManager {
  private mainWin: BrowserWindow | null = null
  private edgeBarWin: BrowserWindow | null = null
  private boundsPath: string
  private widgetBounds: SavedBounds
  private isProgrammaticMove = false
  private isQuitting = false
  private interactionLocked = false

  private isEdgePeekOpen = false
  private isMainDragging = false
  private isBarDragging = false
  private waitCursorExitHandle = false
  private minOpenUntil = 0
  private hoverTicks = 0
  private outsideTicks = 0
  private edgePollTimer: NodeJS.Timeout | null = null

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

  setInteractionLock(locked: boolean): void {
    this.interactionLocked = locked
    if (locked) {
      this.outsideTicks = 0
    }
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
          width: Math.max(MIN_WIDGET_WIDTH, Math.min(760, Number(parsed.width) || DEFAULT_WIDGET_WIDTH)),
          height: Math.max(MIN_WIDGET_HEIGHT, Math.min(900, Number(parsed.height) || DEFAULT_WIDGET_HEIGHT))
        }
      }
    } catch {
      // Use defaults on missing or invalid bounds file
    }
    return { width: DEFAULT_WIDGET_WIDTH, height: DEFAULT_WIDGET_HEIGHT }
  }

  private saveBounds(): void {
    try {
      const dir = dirname(this.boundsPath)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(this.boundsPath, JSON.stringify(this.widgetBounds, null, 2), 'utf-8')
    } catch {
      // Ignore transient write error
    }
  }

  private setMainSizeAndPosition(
    bounds: { x: number; y: number; width: number; height: number },
    minSize: { w: number; h: number },
    allowResize: boolean
  ): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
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
    }, 120)
  }

  private setMainPositionOnly(x: number, y: number): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    this.isProgrammaticMove = true
    this.mainWin.setPosition(Math.round(x), Math.round(y))
    setTimeout(() => {
      this.isProgrammaticMove = false
    }, 80)
  }

  private ensureEdgeBarWindow(): BrowserWindow {
    if (this.edgeBarWin && !this.edgeBarWin.isDestroyed()) {
      return this.edgeBarWin
    }

    this.edgeBarWin = new BrowserWindow({
      width: EDGE_BAR_THICKNESS,
      height: EDGE_BAR_LENGTH,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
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

    this.edgeBarWin.setAlwaysOnTop(true, 'screen-saver')

    if (process.platform === 'win32') {
      this.edgeBarWin.hookWindowMessage(WM_ENTERSIZEMOVE, () => {
        this.isBarDragging = true
        this.hoverTicks = 0
      })
      this.edgeBarWin.hookWindowMessage(WM_EXITSIZEMOVE, () => {
        this.isBarDragging = false
        this.handleEdgeBarDragEnd()
      })
    }

    if (this.rendererEntry.url) {
      void this.edgeBarWin.loadURL(`${this.rendererEntry.url}?view=edge-bar`)
    } else if (this.rendererEntry.file) {
      void this.edgeBarWin.loadFile(this.rendererEntry.file, { query: { view: 'edge-bar' } })
    }

    this.edgeBarWin.on('closed', () => {
      this.edgeBarWin = null
    })

    return this.edgeBarWin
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
      resizable: settings.mode !== 'mini',
      skipTaskbar: true,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    this.ensureEdgeBarWindow()
    this.applyPinState()

    if (process.platform === 'win32') {
      this.mainWin.hookWindowMessage(WM_ENTERSIZEMOVE, () => {
        this.isMainDragging = true
        this.outsideTicks = 0
        this.hoverTicks = 0
      })
      this.mainWin.hookWindowMessage(WM_EXITSIZEMOVE, () => {
        this.isMainDragging = false
        this.handleMainDragEnd()
      })
    } else {
      this.mainWin.on('moved', () => {
        if (!this.isProgrammaticMove) {
          this.handleMainDragEnd()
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
        this.enterEdgeTucked(curSettings.dockSide, false)
      } else if (curSettings.mode === 'mini') {
        this.applyMiniGeometry()
        if (!startHidden) this.mainWin.show()
      } else if (!startHidden) {
        this.mainWin.show()
      }
    })

    this.mainWin.on('resized', () => {
      if (!this.mainWin || this.isProgrammaticMove || this.isMainDragging) return
      const curSettings = this.syncEngine.getSettings()
      if (curSettings.mode === 'widget' || curSettings.mode === 'edge') {
        const b = this.mainWin.getBounds()
        this.widgetBounds.width = b.width
        this.widgetBounds.height = b.height
        this.saveBounds()
      }
    })

    this.mainWin.on('close', (e) => {
      if (!this.isQuitting) {
        e.preventDefault()
        this.mainWin?.hide()
        this.edgeBarWin?.hide()
        this.stopEdgePolling()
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

  private handleMainDragEnd(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const curSettings = this.syncEngine.getSettings()
    const b = this.mainWin.getBounds()
    const display = screen.getDisplayMatching(b)
    const wa = display.workArea

    if (curSettings.mode === 'edge') {
      const detachDist = 22
      const detached =
        (curSettings.dockSide === 'right' && b.x < wa.x + wa.width - b.width - detachDist) ||
        (curSettings.dockSide === 'left' && b.x > wa.x + detachDist) ||
        (curSettings.dockSide === 'top' && b.y > wa.y + detachDist)

      if (detached) {
        this.isEdgePeekOpen = false
        this.stopEdgePolling()
        this.edgeBarWin?.hide()
        this.widgetBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
        this.saveBounds()
        this.syncEngine.updateSettings({ mode: 'widget', dockSide: 'none' })
        this.applyPinState()
      } else {
        // 用户沿边缘上下/左右微调了停靠坐标，保持贴边并对齐边缘
        const alignedX =
          curSettings.dockSide === 'right'
            ? wa.x + wa.width - b.width
            : curSettings.dockSide === 'left'
              ? wa.x
              : Math.max(wa.x + 12, Math.min(b.x, wa.x + wa.width - b.width - 12))
        const alignedY =
          curSettings.dockSide === 'top'
            ? wa.y
            : Math.max(wa.y + 12, Math.min(b.y, wa.y + wa.height - b.height - 12))

        this.widgetBounds = { x: alignedX, y: alignedY, width: b.width, height: b.height }
        this.saveBounds()
        this.setMainPositionOnly(alignedX, alignedY)
        this.minOpenUntil = Date.now() + MIN_OPEN_HOLD_MS
      }
      return
    }

    if (curSettings.mode === 'widget') {
      this.widgetBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
      this.saveBounds()

      if (curSettings.autoEdgeSnap) {
        const snapThreshold = 12
        if (b.x <= wa.x + snapThreshold) {
          this.setMode('edge', 'left')
        } else if (b.x + b.width >= wa.x + wa.width - snapThreshold) {
          this.setMode('edge', 'right')
        } else if (b.y <= wa.y + snapThreshold) {
          this.setMode('edge', 'top')
        }
      }
    }
  }

  private handleEdgeBarDragEnd(): void {
    if (!this.edgeBarWin || this.edgeBarWin.isDestroyed() || !this.mainWin) return
    const curSettings = this.syncEngine.getSettings()
    if (curSettings.mode !== 'edge') return

    const barBounds = this.edgeBarWin.getBounds()
    const display = screen.getDisplayMatching(barBounds)
    const wa = display.workArea
    const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
    const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    const detachDist = 26

    const pulledAway =
      (curSettings.dockSide === 'right' &&
        barBounds.x < wa.x + wa.width - EDGE_BAR_THICKNESS - detachDist) ||
      (curSettings.dockSide === 'left' && barBounds.x > wa.x + detachDist) ||
      (curSettings.dockSide === 'top' && barBounds.y > wa.y + detachDist)

    if (pulledAway) {
      // 用户直接将边缘胶囊往屏幕内侧拖出：在当前鼠标位置恢复完整挂件
      const cursor = screen.getCursorScreenPoint()
      const targetX = Math.max(
        wa.x + 28,
        Math.min(Math.round(cursor.x - w / 2), wa.x + wa.width - w - 28)
      )
      const targetY = Math.max(
        wa.y + 28,
        Math.min(Math.round(cursor.y - 24), wa.y + wa.height - h - 28)
      )
      this.widgetBounds = { x: targetX, y: targetY, width: w, height: h }
      this.saveBounds()
      this.setMode('widget', 'none')
      return
    }

    // 用户沿屏幕边缘拖动胶囊以调整停靠位置：吸附回边缘并记录新高度
    if (curSettings.dockSide === 'top') {
      const targetWidgetX = Math.max(
        wa.x + 12,
        Math.min(
          barBounds.x - Math.round((w - EDGE_BAR_LENGTH) / 2),
          wa.x + wa.width - w - 12
        )
      )
      this.widgetBounds.x = targetWidgetX
    } else {
      const targetWidgetY = Math.max(
        wa.y + 12,
        Math.min(
          barBounds.y - Math.round((h - EDGE_BAR_LENGTH) / 2),
          wa.y + wa.height - h - 12
        )
      )
      this.widgetBounds.y = targetWidgetY
    }
    this.saveBounds()
    this.positionEdgeBar(curSettings.dockSide, wa, w, h)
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
      this.setMode('widget', 'none')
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
      this.widgetBounds = { x: b.x, y: b.y, width: b.width, height: b.height }
      this.saveBounds()
    }

    if (mode === 'widget') {
      this.isEdgePeekOpen = false
      this.stopEdgePolling()
      this.edgeBarWin?.hide()
      this.syncEngine.updateSettings({ mode: 'widget', dockSide: 'none' })
      this.applyWidgetGeometry()
      this.mainWin.show()
      this.mainWin.focus()
      this.applyPinState()
      return
    }

    if (mode === 'mini') {
      this.isEdgePeekOpen = false
      this.stopEdgePolling()
      this.edgeBarWin?.hide()
      this.syncEngine.updateSettings({ mode: 'mini', dockSide: 'none' })
      this.applyMiniGeometry()
      this.mainWin.show()
      this.applyPinState()
      return
    }

    if (mode === 'edge') {
      const resolvedDock: DockSide = dockSide && dockSide !== 'none' ? dockSide : 'right'
      // 若从迷你胶囊切入贴边，先恢复主窗口标准宽高以免尺寸错位
      if (prev.mode === 'mini') {
        const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
        const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
        const cur = this.mainWin.getBounds()
        this.setMainSizeAndPosition(
          { x: cur.x, y: cur.y, width: w, height: h },
          { w: MIN_WIDGET_WIDTH, h: MIN_WIDGET_HEIGHT },
          true
        )
      }
      this.syncEngine.updateSettings({ mode: 'edge', dockSide: resolvedDock })
      this.applyPinState()
      this.enterEdgeTucked(resolvedDock, true)
    }
  }

  private applyWidgetGeometry(): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const refBounds = this.mainWin.getBounds()
    const display = screen.getDisplayMatching(refBounds)
    const wa = display.workArea

    const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
    const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    let x = this.widgetBounds.x ?? wa.x + wa.width - w - 36
    let y = this.widgetBounds.y ?? wa.y + 52
    x = Math.max(wa.x + 28, Math.min(x, wa.x + wa.width - w - 28))
    y = Math.max(wa.y + 28, Math.min(y, wa.y + wa.height - h - 28))

    this.widgetBounds = { x, y, width: w, height: h }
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

  private positionEdgeBar(dockSide: DockSide, wa: Electron.Rectangle, w: number, h: number): void {
    const bar = this.ensureEdgeBarWindow()
    if (dockSide === 'top') {
      const centerX =
        (this.widgetBounds.x ?? wa.x + wa.width / 2) + Math.round((w - EDGE_BAR_LENGTH) / 2)
      const x = Math.max(wa.x + 24, Math.min(centerX, wa.x + wa.width - EDGE_BAR_LENGTH - 24))
      bar.setBounds({ x, y: wa.y, width: EDGE_BAR_LENGTH, height: EDGE_BAR_THICKNESS })
    } else {
      const x = dockSide === 'left' ? wa.x : wa.x + wa.width - EDGE_BAR_THICKNESS
      const centerY =
        (this.widgetBounds.y ?? wa.y + 100) + Math.round((h - EDGE_BAR_LENGTH) / 2)
      const y = Math.max(wa.y + 28, Math.min(centerY, wa.y + wa.height - EDGE_BAR_LENGTH - 28))
      bar.setBounds({ x, y, width: EDGE_BAR_THICKNESS, height: EDGE_BAR_LENGTH })
    }
  }

  private enterEdgeTucked(dockSide: DockSide, justDocked: boolean): void {
    if (!this.mainWin || this.mainWin.isDestroyed()) return
    const refRect = {
      x: this.widgetBounds.x ?? this.mainWin.getBounds().x,
      y: this.widgetBounds.y ?? this.mainWin.getBounds().y,
      width: Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH),
      height: Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    }
    const display = screen.getDisplayMatching(refRect)
    const wa = display.workArea

    this.isEdgePeekOpen = false
    this.hoverTicks = 0
    this.outsideTicks = 0
    this.waitCursorExitHandle = justDocked

    this.positionEdgeBar(dockSide, wa, refRect.width, refRect.height)
    const bar = this.ensureEdgeBarWindow()
    bar.showInactive()
    this.mainWin.hide()
    this.startEdgePolling()
  }

  private openEdgePeek(dockSide: DockSide): void {
    if (!this.mainWin || this.mainWin.isDestroyed() || this.isEdgePeekOpen) return
    const w = Math.max(MIN_WIDGET_WIDTH, this.widgetBounds.width || DEFAULT_WIDGET_WIDTH)
    const h = Math.max(MIN_WIDGET_HEIGHT, this.widgetBounds.height || DEFAULT_WIDGET_HEIGHT)
    const refRect = {
      x: this.widgetBounds.x ?? this.mainWin.getBounds().x,
      y: this.widgetBounds.y ?? this.mainWin.getBounds().y,
      width: w,
      height: h
    }
    const display = screen.getDisplayMatching(refRect)
    const wa = display.workArea

    let x = refRect.x
    let y = Math.max(wa.y + 12, Math.min(refRect.y, wa.y + wa.height - h - 12))
    if (dockSide === 'right') {
      x = wa.x + wa.width - w
    } else if (dockSide === 'left') {
      x = wa.x
    } else if (dockSide === 'top') {
      x = Math.max(wa.x + 12, Math.min(refRect.x, wa.x + wa.width - w - 12))
      y = wa.y
    }

    this.isEdgePeekOpen = true
    this.hoverTicks = 0
    this.outsideTicks = 0
    this.minOpenUntil = Date.now() + MIN_OPEN_HOLD_MS

    // 仅平移坐标而不触发 setResizable，避免重建 DWM 亚克力表面造成闪烁；先显示主窗再隐藏细条消除帧间隙
    this.setMainPositionOnly(x, y)
    this.mainWin.showInactive()
    setTimeout(() => {
      if (this.isEdgePeekOpen) {
        this.edgeBarWin?.hide()
      }
    }, 25)
  }

  private isPointInRect(pt: Electron.Point, rect: Electron.Rectangle, pad = 0): boolean {
    return (
      pt.x >= rect.x - pad &&
      pt.x <= rect.x + rect.width + pad &&
      pt.y >= rect.y - pad &&
      pt.y <= rect.y + rect.height + pad
    )
  }

  private startEdgePolling(): void {
    if (this.edgePollTimer) return
    this.edgePollTimer = setInterval(() => {
      const settings = this.syncEngine.getSettings()
      if (settings.mode !== 'edge') {
        this.stopEdgePolling()
        return
      }

      // 拖拽主窗口或拖拽边缘细条期间完全挂起自动收放检测
      if (this.isMainDragging || this.isBarDragging) {
        this.hoverTicks = 0
        this.outsideTicks = 0
        return
      }

      const cursor = screen.getCursorScreenPoint()

      if (!this.isEdgePeekOpen) {
        if (!this.edgeBarWin || this.edgeBarWin.isDestroyed()) return
        const barBounds = this.edgeBarWin.getBounds()

        if (this.waitCursorExitHandle) {
          if (!this.isPointInRect(cursor, barBounds, 20)) {
            this.waitCursorExitHandle = false
          }
          return
        }

        if (this.isPointInRect(cursor, barBounds, 3)) {
          this.hoverTicks += 1
          if (this.hoverTicks >= HOVER_OPEN_TICKS) {
            this.openEdgePeek(settings.dockSide)
          }
        } else {
          this.hoverTicks = 0
        }
      } else {
        if (!this.mainWin || this.mainWin.isDestroyed()) return
        if (Date.now() < this.minOpenUntil || this.interactionLocked) {
          this.outsideTicks = 0
          return
        }

        const winBounds = this.mainWin.getBounds()
        if (this.isPointInRect(cursor, winBounds, 22)) {
          this.outsideTicks = 0
        } else {
          this.outsideTicks += 1
          if (this.outsideTicks >= HOVER_CLOSE_TICKS) {
            this.enterEdgeTucked(settings.dockSide, false)
          }
        }
      }
    }, POLL_INTERVAL_MS)
  }

  private stopEdgePolling(): void {
    if (this.edgePollTimer) {
      clearInterval(this.edgePollTimer)
      this.edgePollTimer = null
    }
    this.hoverTicks = 0
    this.outsideTicks = 0
    this.waitCursorExitHandle = false
  }

  dispose(): void {
    this.stopEdgePolling()
    if (this.edgeBarWin && !this.edgeBarWin.isDestroyed()) {
      this.edgeBarWin.destroy()
    }
    this.edgeBarWin = null
  }
}
