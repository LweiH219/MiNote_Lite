import React, { useRef } from 'react'
import {
  Droplets,
  Minus,
  Monitor,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RefreshCw,
  Settings,
  Sun,
  X
} from 'lucide-react'
import { useAppStore } from '../store/useAppStore'
import { ThemePreference } from '@shared/types'

interface TitleBarProps {
  onEdgeHeaderDragChange?: (dragging: boolean) => void
}

export const TitleBar: React.FC<TitleBarProps> = ({ onEdgeHeaderDragChange }) => {
  const snapshot = useAppStore((s) => s.snapshot)
  const showOpacityPopover = useAppStore((s) => s.showOpacityPopover)
  const setShowOpacityPopover = useAppStore((s) => s.setShowOpacityPopover)
  const showSettings = useAppStore((s) => s.showSettings)
  const setShowSettings = useAppStore((s) => s.setShowSettings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const setMode = useAppStore((s) => s.setMode)
  const syncNow = useAppStore((s) => s.syncNow)
  const openLogin = useAppStore((s) => s.openLogin)

  const headerDragOrigin = useRef<{ startX: number; startY: number } | null>(null)

  if (!snapshot) return null
  const { settings, sync, auth, resolvedDark } = snapshot
  const isEdgeMode = settings.mode === 'edge'

  const syncDotClass =
    sync.status === 'syncing'
      ? 'bg-mi-orange'
      : auth.needsVerify
        ? 'bg-amber-500'
        : auth.loggedIn
          ? sync.status === 'offline' || sync.status === 'error'
            ? 'bg-amber-500'
            : 'bg-emerald-500'
          : 'bg-slate-400'

  const syncLabel =
    sync.status === 'syncing'
      ? '同步中'
      : auth.needsVerify
        ? '待验证'
        : auth.loggedIn
          ? sync.status === 'offline'
            ? `离线(${sync.pendingCount})`
            : sync.status === 'error'
              ? '点此重试'
              : '已同步'
          : '未登录'

  const btnHover = resolvedDark ? 'hover:bg-white/[0.08]' : 'hover:bg-black/[0.05]'

  const handleSyncPillClick = (): void => {
    if (!auth.loggedIn || auth.needsVerify) {
      void openLogin()
    } else {
      void syncNow()
    }
  }

  // 贴边展开态下使用 PointerCapture 驱动顶栏拖拽，避免 -webkit-app-region: drag 触发非客户区假性 pointerleave
  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!isEdgeMode || e.button !== 0) return
    if ((e.target as HTMLElement).closest('button, input, label, select')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    headerDragOrigin.current = { startX: e.screenX, startY: e.screenY }
    onEdgeHeaderDragChange?.(true)
    void window.minote.edgeDragStart()
  }

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!headerDragOrigin.current) return
    window.minote.edgeDragMove(
      e.screenX - headerDragOrigin.current.startX,
      e.screenY - headerDragOrigin.current.startY
    )
  }

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!headerDragOrigin.current) return
    const dx = e.screenX - headerDragOrigin.current.startX
    const dy = e.screenY - headerDragOrigin.current.startY
    headerDragOrigin.current = null
    onEdgeHeaderDragChange?.(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    void window.minote.edgeDragEnd(dx, dy)
  }

  return (
    <div
      onPointerDown={handleHeaderPointerDown}
      onPointerMove={handleHeaderPointerMove}
      onPointerUp={handleHeaderPointerUp}
      onPointerCancel={handleHeaderPointerUp}
      className={`${
        isEdgeMode ? 'no-drag cursor-grab active:cursor-grabbing' : 'drag-region'
      } relative flex items-center justify-between gap-1.5 px-3 pt-3 pb-2 shrink-0`}
      onDoubleClick={() => void setMode('mini', 'none')}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-2 h-2 rounded-full bg-mi-orange shrink-0" />
        <span className="text-[13px] font-semibold tracking-tight whitespace-nowrap shrink-0">
          小米云便签
        </span>
        <button
          onClick={handleSyncPillClick}
          title={auth.loggedIn ? '点击立即与小米云同步' : '点击扫码登录或完成安全校验'}
          className={`no-drag inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] leading-tight whitespace-nowrap shrink-0 transition cursor-pointer ${
            resolvedDark ? 'bg-white/[0.06] hover:bg-white/[0.12]' : 'bg-black/[0.045] hover:bg-black/[0.08]'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncDotClass}`} />
          <span className="opacity-85 whitespace-nowrap">{syncLabel}</span>
          {sync.status === 'syncing' && (
            <RefreshCw className="w-2.5 h-2.5 animate-spin opacity-75 shrink-0" />
          )}
        </button>
      </div>

      <div className="no-drag grid grid-cols-3 min-[336px]:flex items-center justify-items-center gap-0.5 shrink-0">
        <button
          onClick={() => void updateSettings({ pinned: !settings.pinned })}
          title={settings.pinned ? '已开启窗口置顶 (点击取消)' : '开启窗口置顶 (Always on Top)'}
          className={`p-1 rounded-lg transition cursor-pointer ${
            settings.pinned ? 'bg-mi-orange/15 text-mi-orange' : `opacity-55 hover:opacity-100 ${btnHover}`
          }`}
        >
          <Pin className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setShowOpacityPopover(!showOpacityPopover)}
          title="调节亚克力透光度与外观色彩"
          className={`p-1 rounded-lg transition cursor-pointer ${
            showOpacityPopover ? 'bg-mi-orange/15 text-mi-orange' : `opacity-55 hover:opacity-100 ${btnHover}`
          }`}
        >
          <Droplets className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setShowSettings(!showSettings)}
          title={
            snapshot.update?.hasUpdate
              ? `账号与插件设置（发现新版本 v${snapshot.update.latestVersion}）`
              : '账号与插件设置'
          }
          className={`relative p-1 rounded-lg transition cursor-pointer ${
            showSettings ? 'bg-mi-orange/15 text-mi-orange' : `opacity-55 hover:opacity-100 ${btnHover}`
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          {snapshot.update?.hasUpdate && (
            <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-mi-orange ring-2 ring-current/10" />
          )}
        </button>

        <button
          onClick={() => void setMode('mini', 'none')}
          title="折叠为迷你悬浮胶囊"
          className={`p-1 rounded-lg opacity-55 hover:opacity-100 transition cursor-pointer ${btnHover}`}
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        {isEdgeMode ? (
          <button
            onClick={() => void setMode('widget', 'none')}
            title="取消贴边隐藏，恢复自由悬浮"
            className="p-1 rounded-lg bg-mi-orange/15 text-mi-orange transition cursor-pointer"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            onClick={() => void setMode('edge', 'right')}
            title="吸附至屏幕外边缘自动隐藏"
            className={`p-1 rounded-lg opacity-55 hover:opacity-100 transition cursor-pointer ${btnHover}`}
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          onClick={() => void window.minote.hideMainWindow()}
          title={`隐藏至系统托盘 (${settings.shortcutToggleWidget} 呼出)`}
          className={`p-1 rounded-lg opacity-55 hover:opacity-100 hover:text-red-500 transition cursor-pointer ${btnHover}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {showOpacityPopover && (
        <div
          className={`no-drag animate-slide-up absolute right-3 top-11 z-40 w-64 rounded-2xl p-3.5 shadow-xl border backdrop-blur-2xl space-y-3 ${
            resolvedDark
              ? 'bg-[#1D2027]/95 border-white/10 text-slate-100'
              : 'bg-[#F9FAFC]/95 border-black/[0.08] text-[#19191B]'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">亚克力磨砂浓度</span>
              <span className="font-mono text-mi-orange font-semibold">{settings.opacity}%</span>
            </div>
            <input
              type="range"
              min={25}
              max={100}
              value={settings.opacity}
              onChange={(e) => void updateSettings({ opacity: Number(e.target.value) })}
              className="w-full accent-mi-orange cursor-pointer"
            />
            <div className="flex justify-between text-[10px] opacity-45">
              <span>通透毛玻璃</span>
              <span>温润实色</span>
            </div>
          </div>

          <label className="flex items-center justify-between text-xs cursor-pointer pt-0.5">
            <span className="opacity-80">移出窗口时加强通透感</span>
            <input
              type="checkbox"
              checked={settings.smartHoverOpaque}
              onChange={(e) => void updateSettings({ smartHoverOpaque: e.target.checked })}
              className="accent-mi-orange rounded cursor-pointer"
            />
          </label>

          <div className="pt-1.5 border-t border-current/10 space-y-1.5">
            <span className="text-[11px] opacity-60 block">亚克力材质色调</span>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { key: 'system', label: '跟随', icon: Monitor },
                  { key: 'light', label: '浅色', icon: Sun },
                  { key: 'dark', label: '深色', icon: Moon }
                ] as Array<{ key: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }>
              ).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => void updateSettings({ theme: key })}
                  className={`flex items-center justify-center gap-1 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                    settings.theme === key
                      ? 'bg-mi-orange text-white'
                      : resolvedDark
                        ? 'bg-white/[0.06] hover:bg-white/[0.12]'
                        : 'bg-black/[0.05] hover:bg-black/[0.09]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
