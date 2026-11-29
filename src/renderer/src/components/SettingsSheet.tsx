import React, { useState } from 'react'
import {
  ArrowLeft,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  Info,
  LogOut,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  User
} from 'lucide-react'
import { PROJECT_META } from '@shared/projectMeta'
import { useAppStore } from '../store/useAppStore'
import { CHANGELOG_ENTRIES } from '../constants/changelog'

export const SettingsSheet: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const showSettings = useAppStore((s) => s.showSettings)
  const setShowSettings = useAppStore((s) => s.setShowSettings)
  const loginLoading = useAppStore((s) => s.loginLoading)
  const openLogin = useAppStore((s) => s.openLogin)
  const logout = useAppStore((s) => s.logout)
  const syncNow = useAppStore((s) => s.syncNow)
  const openOfficialCloud = useAppStore((s) => s.openOfficialCloud)
  const checkForUpdates = useAppStore((s) => s.checkForUpdates)
  const openExternalUrl = useAppStore((s) => s.openExternalUrl)
  const updateSettings = useAppStore((s) => s.updateSettings)

  const [showChangelog, setShowChangelog] = useState(true)
  const [hasManualChecked, setHasManualChecked] = useState(false)

  if (!snapshot || !showSettings) return null
  const { appVersion, auth, sync, settings, resolvedDark, update } = snapshot

  const cardBg = resolvedDark
    ? 'bg-white/[0.045] border-white/[0.06]'
    : 'bg-white/65 border-black/[0.05]'

  const isCheckingUpdate = update?.status === 'checking'

  const handleManualCheckUpdate = async (): Promise<void> => {
    setHasManualChecked(true)
    await checkForUpdates()
  }

  return (
    <div
      className={`no-drag animate-slide-up absolute inset-0 z-30 flex flex-col p-3.5 backdrop-blur-2xl ${
        resolvedDark ? 'bg-[#191B22]/94 text-slate-100' : 'bg-[#F8F9FB]/94 text-[#19191B]'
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
        <span className="text-xs font-semibold">同步与桌面设置</span>
      </div>

      <div className="flex-1 overflow-y-auto hyper-scroll pt-3 pb-2 space-y-3 pr-0.5 text-xs">
        {/* 小米账号同步卡片 */}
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

        {/* 桌面插件交互配置 */}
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
            <span>拖拽至屏幕外边缘自动隐藏</span>
            <input
              type="checkbox"
              checked={settings.autoEdgeSnap}
              onChange={(e) => void updateSettings({ autoEdgeSnap: e.target.checked })}
              className="accent-mi-orange cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span>开机自动启动并常驻系统托盘</span>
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
              <option value={60}>每 1 分钟</option>
              <option value={120}>每 2 分钟</option>
              <option value={300}>每 5 分钟</option>
            </select>
          </div>
        </div>

        {/* 全局热键配置 */}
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

        {/* 关于软件、版本更新检测与开源信息 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold opacity-90">
              <Info className="w-3.5 h-3.5 text-mi-orange" />
              <span>关于软件</span>
              <span className="px-1.5 py-0.5 rounded-md bg-mi-orange/15 text-mi-orange font-mono text-[10px] font-semibold">
                v{appVersion}
              </span>
            </div>

            <button
              type="button"
              disabled={isCheckingUpdate}
              onClick={() => void handleManualCheckUpdate()}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition cursor-pointer disabled:opacity-60 ${
                update?.hasUpdate
                  ? 'border-mi-orange/40 bg-mi-orange/15 text-mi-orange'
                  : 'border-current/15 hover:bg-current/5 opacity-85 hover:opacity-100'
              }`}
            >
              <RefreshCw className={`w-3 h-3 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              <span>{isCheckingUpdate ? '正在检查...' : '检查更新'}</span>
            </button>
          </div>

          {/* 版本更新检测结果提示条 */}
          {update?.hasUpdate && update.latestVersion && (
            <div className="p-2.5 rounded-xl bg-mi-orange/12 border border-mi-orange/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-mi-orange font-semibold text-[11px]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>发现新版本 v{update.latestVersion}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void openExternalUrl(update.downloadUrl || update.releaseUrl)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mi-orange hover:bg-mi-orangeHover text-white text-[11px] font-medium transition cursor-pointer shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>前往下载</span>
                </button>
              </div>
              <div className="text-[10px] opacity-75 leading-snug">
                GitHub Releases 已发布新版本安装包，点击「前往下载」即可获取最新安装向导或便携版。
              </div>
            </div>
          )}

          {hasManualChecked && update?.status === 'up-to-date' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>当前已是最新版本（v{appVersion}）</span>
            </div>
          )}

          {hasManualChecked && update?.status === 'error' && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-[11px]">
              <span className="truncate">连接 GitHub 受限，可手动查看发布页</span>
              <button
                type="button"
                onClick={() => void openExternalUrl(PROJECT_META.releasesUrl)}
                className="underline shrink-0 cursor-pointer"
              >
                打开网页
              </button>
            </div>
          )}

          <div className="text-[11px] opacity-75 leading-relaxed space-y-1.5">
            <div className="font-medium opacity-95">
              {PROJECT_META.displayName} · {PROJECT_META.name}
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <span className="flex items-center gap-1 opacity-75">
                <User className="w-3 h-3 text-mi-orange" />
                <span>软件作者</span>
              </span>
              <button
                type="button"
                onClick={() => void openExternalUrl(PROJECT_META.authorUrl)}
                className="font-medium hover:text-mi-orange transition flex items-center gap-1 cursor-pointer"
              >
                <span>{PROJECT_META.author}</span>
                <span className="opacity-55 font-mono text-[10px]">@{PROJECT_META.authorHandle}</span>
                <ExternalLink className="w-2.5 h-2.5 opacity-60" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 opacity-75">
                <Scale className="w-3 h-3 text-mi-orange" />
                <span>开源协议</span>
              </span>
              <button
                type="button"
                onClick={() => void openExternalUrl(PROJECT_META.licenseUrl)}
                className="font-mono text-[11px] hover:text-mi-orange transition flex items-center gap-1 cursor-pointer"
              >
                <span>{PROJECT_META.license}</span>
                <ExternalLink className="w-2.5 h-2.5 opacity-60" />
              </button>
            </div>
          </div>

          {/* GitHub 开源仓库快捷入口 */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.repoUrl)}
              className="flex items-center justify-center gap-1 py-1.5 rounded-xl border border-current/15 hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              <span>GitHub 仓库</span>
            </button>
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.releasesUrl)}
              className="flex items-center justify-center gap-1 py-1.5 rounded-xl border border-current/15 hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>版本发布</span>
            </button>
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.issuesUrl)}
              className="flex items-center justify-center gap-1 py-1.5 rounded-xl border border-current/15 hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <Bug className="w-3 h-3" />
              <span>反馈建议</span>
            </button>
          </div>

          <div className="text-[10px] opacity-50 leading-normal">
            第三方开源软件（MIT 协议），与小米官方无隶属关系；账号数据仅保存在本地并直连小米云官方接口。
          </div>

          {/* 更新日志折叠面板 */}
          <div className="pt-1.5 border-t border-current/10">
            <button
              onClick={() => setShowChangelog(!showChangelog)}
              className="w-full flex items-center justify-between text-[11px] font-medium opacity-80 hover:opacity-100 transition cursor-pointer"
            >
              <span>更新日志</span>
              {showChangelog ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            {showChangelog && (
              <div className="mt-2 space-y-2.5 pl-2 border-l border-mi-orange/30">
                {CHANGELOG_ENTRIES.map((item, idx) => (
                  <div key={item.version} className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          idx === 0 ? 'text-mi-orange' : 'opacity-85'
                        }`}
                      >
                        v{item.version}
                      </span>
                      <span className="text-[10px] opacity-45">{item.date}</span>
                    </div>
                    <ul className="space-y-0.5 text-[11px] opacity-70 leading-snug">
                      {item.highlights.map((line, i) => (
                        <li key={i}>• {line}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
