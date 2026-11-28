import React from 'react'
import { ArrowLeft, Cloud, ExternalLink, LogOut, RefreshCw, ShieldCheck } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

export const SettingsSheet: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const showSettings = useAppStore((s) => s.showSettings)
  const setShowSettings = useAppStore((s) => s.setShowSettings)
  const loginLoading = useAppStore((s) => s.loginLoading)
  const openLogin = useAppStore((s) => s.openLogin)
  const logout = useAppStore((s) => s.logout)
  const syncNow = useAppStore((s) => s.syncNow)
  const openOfficialCloud = useAppStore((s) => s.openOfficialCloud)
  const updateSettings = useAppStore((s) => s.updateSettings)

  if (!snapshot || !showSettings) return null
  const { appVersion, auth, sync, settings, resolvedDark } = snapshot

  const cardBg = resolvedDark
    ? 'bg-white/[0.045] border-white/[0.06]'
    : 'bg-white/65 border-black/[0.05]'

  return (
    <div
      className={`no-drag animate-slide-up absolute inset-0 z-30 flex flex-col p-3.5 backdrop-blur-2xl ${
        resolvedDark ? 'bg-[#191B22]/92 text-slate-100' : 'bg-[#F8F9FB]/92 text-[#19191B]'
      }`}
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-current/10 shrink-0">
        <button
          onClick={() => setShowSettings(false)}
          className="flex items-center gap-1 text-xs font-medium text-mi-orange hover:opacity-80 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回挂件</span>
        </button>
        <span className="text-xs font-semibold">小米云同步与桌面设置</span>
      </div>

      <div className="flex-1 overflow-y-auto hyper-scroll pt-3 space-y-3 pr-0.5 text-xs">
        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-mi-orange text-white font-bold text-xs flex items-center justify-center shadow-sm">
                MI
              </div>
              <div>
                <div className="font-semibold">
                  {auth.loggedIn
                    ? `小米账号 (${auth.userId || '已登录'})`
                    : auth.needsVerify
                      ? `需完成安全验证 (${auth.userId || ''})`
                      : '未连接小米账号'}
                </div>
                <div className="text-[11px] opacity-60">
                  {auth.loggedIn
                    ? sync.lastSyncAt
                      ? `上次同步：${new Date(sync.lastSyncAt).toLocaleTimeString()}`
                      : '云会话已就绪'
                    : auth.needsVerify
                      ? '完成验证后自动保存 14 天信任凭证'
                      : '扫码连接 i.mi.com 同步手机待办与笔记'}
                </div>
              </div>
            </div>
            <Cloud className={`w-4 h-4 ${auth.loggedIn ? 'text-mi-orange' : 'opacity-40'}`} />
          </div>

          {!auth.loggedIn ? (
            <div className="space-y-2">
              <button
                disabled={loginLoading}
                onClick={() => void openLogin()}
                className="w-full py-2 rounded-xl bg-mi-orange hover:bg-mi-orangeHover disabled:opacity-60 text-white font-medium transition cursor-pointer"
              >
                {loginLoading
                  ? '正在等待官方窗口确认...'
                  : auth.needsVerify
                    ? '打开小米安全验证窗口'
                    : '连接小米账号（手机扫码免密）'}
              </button>
              <div className="flex items-center gap-1 text-[11px] opacity-60">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>独立隔离会话登录，自动保存长效信任凭证</span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                onClick={() => void syncNow()}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl bg-mi-orange text-white font-medium hover:bg-mi-orangeHover transition cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${sync.status === 'syncing' ? 'animate-spin' : ''}`} />
                <span>立即同步</span>
              </button>
              <button
                onClick={() => void openOfficialCloud()}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl border border-current/15 hover:bg-current/5 transition cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>原版网页</span>
              </button>
              <button
                onClick={() => void logout()}
                className="flex items-center justify-center gap-1 py-1.5 rounded-xl border border-red-500/30 text-red-500 hover:bg-red-500/10 transition cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                <span>退出</span>
              </button>
            </div>
          )}
        </div>

        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="font-semibold opacity-90">桌面插件交互</div>

          <label className="flex items-center justify-between cursor-pointer">
            <span>窗口始终置顶 (Always on Top)</span>
            <input
              type="checkbox"
              checked={settings.pinned}
              onChange={(e) => void updateSettings({ pinned: e.target.checked })}
              className="accent-mi-orange cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span>拖拽至屏幕左/右/上边缘自动隐藏</span>
            <input
              type="checkbox"
              checked={settings.autoEdgeSnap}
              onChange={(e) => void updateSettings({ autoEdgeSnap: e.target.checked })}
              className="accent-mi-orange cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span>开机自动启动并静默常驻托盘</span>
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(e) => void updateSettings({ autoStart: e.target.checked })}
              className="accent-mi-orange cursor-pointer"
            />
          </label>

          <div className="flex items-center justify-between pt-0.5">
            <span>后台静默同步频率</span>
            <select
              value={settings.syncIntervalSec}
              onChange={(e) => void updateSettings({ syncIntervalSec: Number(e.target.value) })}
              className={`px-2 py-1 rounded-lg border text-xs outline-none cursor-pointer ${
                resolvedDark ? 'bg-slate-800 border-white/15' : 'bg-white border-slate-300'
              }`}
            >
              <option value={30}>每 30 秒</option>
              <option value={45}>每 45 秒</option>
              <option value={120}>每 2 分钟</option>
              <option value={300}>每 5 分钟</option>
            </select>
          </div>
        </div>

        <div className={`p-3 rounded-2xl border space-y-2 ${cardBg}`}>
          <div className="font-semibold opacity-90">全局热键</div>
          <div className="flex items-center justify-between">
            <span className="opacity-80">显示 / 隐藏桌面挂件</span>
            <input
              type="text"
              value={settings.shortcutToggleWidget}
              onChange={(e) => void updateSettings({ shortcutToggleWidget: e.target.value.trim() })}
              className="w-24 text-center font-mono text-[11px] px-2 py-1 rounded-lg border border-current/15 bg-transparent outline-none focus:border-mi-orange"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="opacity-80">全局呼出极速随手记</span>
            <input
              type="text"
              value={settings.shortcutQuickCapture}
              onChange={(e) => void updateSettings({ shortcutQuickCapture: e.target.value.trim() })}
              className="w-24 text-center font-mono text-[11px] px-2 py-1 rounded-lg border border-current/15 bg-transparent outline-none focus:border-mi-orange"
            />
          </div>
        </div>

        <div className="pt-1 pb-2 text-center text-[11px] opacity-45 font-mono">
          MiNote Lite v{appVersion}
        </div>
      </div>
    </div>
  )
}
