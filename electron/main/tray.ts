import { app, Menu, nativeImage, Tray } from 'electron'
import { deflateSync } from 'zlib'
import { PROJECT_META } from '@shared/projectMeta'
import { SyncEngine } from './micloud/syncEngine'
import { WindowManager } from './windowManager'
import { QuickCaptureManager } from './quickCapture'
import { UpdateChecker } from './updateChecker'

/**
 * 纯内存生成高清 32x32 澎湃橙圆角托盘 PNG 图标，零外部图片路径依赖
 */
function createHyperOsTrayIcon(): Electron.NativeImage {
  const w = 32
  const h = 32
  const raw = Buffer.alloc(h * (1 + w * 4))

  for (let y = 0; y < h; y++) {
    const rowOffset = y * (1 + w * 4)
    raw[rowOffset] = 0 // PNG Filter: None
    for (let x = 0; x < w; x++) {
      const px = rowOffset + 1 + x * 4
      // 计算圆角超椭圆边界 (中心 15.5, 半径 13.5, 圆角 r=7)
      const dx = Math.max(0, Math.abs(x - 15.5) - 6.5)
      const dy = Math.max(0, Math.abs(y - 15.5) - 6.5)
      const dist = Math.sqrt(dx * dx + dy * dy)

      if (dist > 7.5) {
        raw[px] = 0
        raw[px + 1] = 0
        raw[px + 2] = 0
        raw[px + 3] = 0
        continue
      }

      const edgeAlpha = dist > 6.5 ? Math.round((7.5 - dist) * 255) : 255

      // 绘制内部白色便签横线与对勾符号
      const isLine1 = y >= 10 && y <= 12 && x >= 9 && x <= 22
      const isLine2 = y >= 16 && y <= 18 && x >= 9 && x <= 19
      const isDot = y >= 21 && y <= 23 && x >= 9 && x <= 15

      if (isLine1 || isLine2 || isDot) {
        raw[px] = 255
        raw[px + 1] = 255
        raw[px + 2] = 255
        raw[px + 3] = edgeAlpha
      } else {
        // 小米澎湃橙 #FF6900
        raw[px] = 255
        raw[px + 1] = 105
        raw[px + 2] = 0
        raw[px + 3] = edgeAlpha
      }
    }
  }

  const pngBuffer = encodeRgbaToPng(w, h, raw)
  return nativeImage.createFromBuffer(pngBuffer)
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function encodeRgbaToPng(width: number, height: number, rawScanlines: Buffer): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const idatData = deflateSync(rawScanlines)
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0))
  ])
}

export class TrayManager {
  private tray: Tray | null = null

  constructor(
    private syncEngine: SyncEngine,
    private windowManager: WindowManager,
    private quickCapture: QuickCaptureManager,
    private updateChecker: UpdateChecker,
    private onOpenOfficialCloud: () => void,
    private onOpenExternalUrl: (url: string) => void
  ) {}

  init(): void {
    const icon = createHyperOsTrayIcon()
    this.tray = new Tray(icon)
    this.tray.setToolTip('MiNote Lite · 小米云便签桌面插件')

    this.tray.on('click', () => {
      this.windowManager.toggleVisibility()
    })

    this.rebuildMenu()
    this.syncEngine.onChange(() => this.rebuildMenu())
  }

  rebuildMenu(): void {
    if (!this.tray) return
    const snap = this.syncEngine.getSnapshot()
    const { settings, auth } = snap

    const menu = Menu.buildFromTemplate([
      {
        label: `MiNote Lite (${auth.loggedIn ? '小米云已连接' : '本地离线模式'})`,
        enabled: false
      },
      { type: 'separator' },
      {
        label: `显示 / 隐藏主插件 (${settings.shortcutToggleWidget})`,
        click: () => this.windowManager.toggleVisibility()
      },
      {
        label: `全局极速随手记 (${settings.shortcutQuickCapture})`,
        click: () => this.quickCapture.toggleQuickCapture()
      },
      {
        label: settings.mode === 'mini' ? '展开为标准小组件' : '折叠为迷你悬浮胶囊',
        click: () =>
          this.windowManager.setMode(settings.mode === 'mini' ? 'widget' : 'mini', 'none')
      },
      { type: 'separator' },
      {
        label: '窗口置顶 (Always on Top)',
        type: 'checkbox',
        checked: settings.pinned,
        click: (item) => {
          this.syncEngine.updateSettings({ pinned: item.checked })
          this.windowManager.applyPinState()
        }
      },
      {
        label: '拖拽靠近边缘自动隐藏',
        type: 'checkbox',
        checked: settings.autoEdgeSnap,
        click: (item) => {
          this.syncEngine.updateSettings({ autoEdgeSnap: item.checked })
        }
      },
      {
        label: '开机自动启动',
        type: 'checkbox',
        checked: settings.autoStart,
        click: (item) => {
          this.applyAutoStart(item.checked)
        }
      },
      { type: 'separator' },
      {
        label: auth.loggedIn ? '立即同步小米云' : '扫码登录小米账号...',
        click: () => {
          if (auth.loggedIn) {
            void this.syncEngine.syncNow()
          } else {
            this.windowManager.showMain()
            void this.syncEngine.refreshAuthAndSync()
          }
        }
      },
      {
        label: '打开小米云原版网页视图',
        click: () => {
          this.onOpenOfficialCloud()
        }
      },
      { type: 'separator' },
      {
        label:
          this.updateChecker.getState().status === 'downloaded'
            ? `重启完成新版本安装 (v${this.updateChecker.getState().latestVersion})`
            : this.updateChecker.getState().status === 'downloading'
              ? `正在后台下载更新 (${this.updateChecker.getState().downloadPercent ?? 0}%)`
              : this.updateChecker.getState().hasUpdate
                ? `发现新版本 v${this.updateChecker.getState().latestVersion} (点击在线更新)`
                : '检查版本更新...',
        enabled: this.updateChecker.getState().status !== 'downloading',
        click: () => {
          const updateState = this.updateChecker.getState()
          if (updateState.status === 'downloaded') {
            this.updateChecker.quitAndInstall(() => {
              this.windowManager.setQuitting(true)
              this.syncEngine.flushToDiskSync()
            })
          } else if (updateState.hasUpdate) {
            this.windowManager.showMain()
            void this.updateChecker.startDownload()
          } else {
            this.windowManager.showMain()
            void this.updateChecker.check({ silent: false })
          }
        }
      },
      {
        label: `GitHub 开源主页 (${PROJECT_META.author})`,
        click: () => {
          this.onOpenExternalUrl(PROJECT_META.repoUrl)
        }
      },
      { type: 'separator' },
      {
        label: '退出 MiNote Lite',
        click: () => {
          this.windowManager.setQuitting(true)
          app.quit()
        }
      }
    ])

    this.tray.setContextMenu(menu)
  }

  applyAutoStart(enable: boolean): void {
    this.syncEngine.updateSettings({ autoStart: enable })
    if (app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: enable,
        args: ['--autostart']
      })
    }
  }

  getTray(): Tray | null {
    return this.tray
  }

  dispose(): void {
    if (this.tray) {
      this.tray.destroy()
      this.tray = null
    }
  }
}
