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
  RotateCw,
  Scale,
  ShieldCheck,
  Sparkles,
  User
} from 'lucide-react'
import { PROJECT_META } from '@shared/projectMeta'
import { useAppStore } from '../store/useAppStore'
import { CHANGELOG_ENTRIES } from '../constants/changelog'

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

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
  const startUpdateDownload = useAppStore((s) => s.startUpdateDownload)
  const quitAndInstallUpdate = useAppStore((s) => s.quitAndInstallUpdate)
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
  const isDownloadingUpdate = update?.status === 'downloading'
  const isUpdateDownloaded = update?.status === 'downloaded'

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
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-current/10 shrink-0">
        <button
          onClick={() => setShowSettings(false)}
          className="flex items-center gap-1 text-xs font-medium text-mi-orange hover:opacity-80 whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>返回挂件</span>
        </button>
        <span className="text-xs font-semibold truncate">同步与桌面设置</span>
      </div>

      <div className="flex-1 overflow-y-auto hyper-scroll pt-3 pb-2 space-y-3 pr-0.5 text-xs">
        {/* 小米账号同步卡片 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-mi-orange text-white font-bold text-xs flex items-center justify-center shadow-sm shrink-0">
                MI
              </div>
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  {auth.loggedIn
                    ? `小米账号 (${auth.userId || '已登录'})`
                    : auth.needsVerify
                      ? `需完成安全验证 (${auth.userId || ''})`
                      : '未连接小米账号'}
                </div>
                <div className="text-[11px] opacity-60 truncate">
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
            <Cloud className={`w-4 h-4 shrink-0 ${auth.loggedIn ? 'text-mi-orange' : 'opacity-40'}`} />
          </div>

          {!auth.loggedIn ? (
            <div className="space-y-2">
              <button
                disabled={loginLoading}
                onClick={() => void openLogin()}
                className="w-full py-2 px-2 rounded-xl bg-mi-orange hover:bg-mi-orangeHover disabled:opacity-60 text-white font-medium truncate transition cursor-pointer"
              >
                {loginLoading
                  ? '正在等待官方窗口确认...'
                  : auth.needsVerify
                    ? '打开小米安全验证窗口'
                    : '连接小米账号（手机扫码）'}
              </button>
              <div className="flex items-center gap-1 text-[11px] opacity-60">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">独立隔离会话登录，长效保存信任凭证</span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                onClick={() => void syncNow()}
                className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl bg-mi-orange text-white font-medium whitespace-nowrap hover:bg-mi-orangeHover transition cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 shrink-0 ${sync.status === 'syncing' ? 'animate-spin' : ''}`} />
                <span>同步</span>
              </button>
              <button
                onClick={() => void openOfficialCloud()}
                className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl border border-current/15 whitespace-nowrap hover:bg-current/5 transition cursor-pointer"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span>云网页</span>
              </button>
              <button
                onClick={() => void logout()}
                className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl border border-red-500/30 text-red-500 whitespace-nowrap hover:bg-red-500/10 transition cursor-pointer"
              >
                <LogOut className="w-3 h-3 shrink-0" />
                <span>退出</span>
              </button>
            </div>
          )}
        </div>

        {/* 桌面插件交互配置 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="font-semibold opacity-90">桌面插件交互</div>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="truncate">窗口始终置顶 (Always on Top)</span>
            <input
              type="checkbox"
              checked={settings.pinned}
              onChange={(e) => void updateSettings({ pinned: e.target.checked })}
              className="accent-mi-orange shrink-0 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="truncate">拖拽至屏幕外边缘自动隐藏</span>
            <input
              type="checkbox"
              checked={settings.autoEdgeSnap}
              onChange={(e) => void updateSettings({ autoEdgeSnap: e.target.checked })}
              className="accent-mi-orange shrink-0 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="truncate">开机自动启动并常驻托盘</span>
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(e) => void updateSettings({ autoStart: e.target.checked })}
              className="accent-mi-orange shrink-0 cursor-pointer"
            />
          </label>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="truncate">后台静默同步频率</span>
            <select
              value={settings.syncIntervalSec}
              onChange={(e) => void updateSettings({ syncIntervalSec: Number(e.target.value) })}
              className={`px-2 py-1 rounded-lg border text-xs whitespace-nowrap shrink-0 outline-none cursor-pointer ${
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
          <div className="flex items-center justify-between gap-2">
            <span className="opacity-80 truncate">显示 / 隐藏桌面挂件</span>
            <input
              type="text"
              value={settings.shortcutToggleWidget}
              onChange={(e) => void updateSettings({ shortcutToggleWidget: e.target.value.trim() })}
              className="w-20 text-center font-mono text-[11px] px-1.5 py-1 rounded-lg border border-current/15 bg-transparent shrink-0 outline-none focus:border-mi-orange"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="opacity-80 truncate">全局呼出极速随手记</span>
            <input
              type="text"
              value={settings.shortcutQuickCapture}
              onChange={(e) => void updateSettings({ shortcutQuickCapture: e.target.value.trim() })}
              className="w-20 text-center font-mono text-[11px] px-1.5 py-1 rounded-lg border border-current/15 bg-transparent shrink-0 outline-none focus:border-mi-orange"
            />
          </div>
        </div>

        {/* 关于软件、应用内增量更新与开源信息 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${cardBg}`}>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 font-semibold opacity-90 min-w-0">
              <Info className="w-3.5 h-3.5 text-mi-orange shrink-0" />
              <span className="whitespace-nowrap">关于软件</span>
              <span className="px-1.5 py-0.5 rounded-md bg-mi-orange/15 text-mi-orange font-mono text-[10px] font-semibold whitespace-nowrap shrink-0">
                v{appVersion}
              </span>
            </div>

            {!isDownloadingUpdate && !isUpdateDownloaded && (
              <button
                type="button"
                disabled={isCheckingUpdate}
                onClick={() => void handleManualCheckUpdate()}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-60 ${
                  update?.hasUpdate
                    ? 'border-mi-orange/40 bg-mi-orange/15 text-mi-orange'
                    : 'border-current/15 hover:bg-current/5 opacity-85 hover:opacity-100'
                }`}
              >
                <RefreshCw className={`w-3 h-3 shrink-0 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                <span>{isCheckingUpdate ? '检查中' : '检查更新'}</span>
              </button>
            )}
          </div>

          {/* 发现新版本：应用内一键增量下载 */}
          {update?.status === 'available' && update.latestVersion && (
            <div className="p-2.5 rounded-xl bg-mi-orange/12 border border-mi-orange/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-mi-orange font-semibold text-[11px] min-w-0">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">新版本 v{update.latestVersion}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void startUpdateDownload()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mi-orange hover:bg-mi-orangeHover text-white text-[11px] font-medium whitespace-nowrap transition cursor-pointer"
                  >
                    <Download className="w-3 h-3 shrink-0" />
                    <span>{update.isPortable ? '在线更新' : '增量更新'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(update.releaseUrl)}
                    title="在浏览器查看版本详情"
                    className="p-1 rounded-lg border border-mi-orange/30 text-mi-orange hover:bg-mi-orange/15 transition cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="text-[10px] opacity-75 leading-snug">
                无需打开网页，点击直接拉取差分更新块并静默完成升级。
              </div>
            </div>
          )}

          {/* 应用内下载进度条 */}
          {isDownloadingUpdate && (
            <div className="p-2.5 rounded-xl bg-mi-orange/10 border border-mi-orange/30 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="font-medium text-mi-orange flex items-center gap-1 truncate">
                  <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                  <span className="truncate">正在下载更新 v{update?.latestVersion || ''}...</span>
                </span>
                <span className="font-mono text-[10px] text-mi-orange font-semibold whitespace-nowrap shrink-0">
                  {update?.downloadPercent !== null && update?.downloadPercent !== undefined
                    ? `${update.downloadPercent}%`
                    : '连接中'}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-current/10 overflow-hidden">
                <div
                  className="h-full bg-mi-orange rounded-full transition-all duration-150"
                  style={{ width: `${Math.max(4, update?.downloadPercent ?? 6)}%` }}
                />
              </div>
              {(update?.transferredBytes || update?.bytesPerSecond) ? (
                <div className="flex items-center justify-between text-[10px] opacity-65 font-mono">
                  <span>
                    {formatBytes(update.transferredBytes)}
                    {update.totalBytes ? ` / ${formatBytes(update.totalBytes)}` : ''}
                  </span>
                  {update.bytesPerSecond ? <span>{formatBytes(update.bytesPerSecond)}/s</span> : null}
                </div>
              ) : null}
            </div>
          )}

          {/* 下载完成：一键静默重启安装 */}
          {isUpdateDownloaded && (
            <div className="p-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px] min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">v{update?.latestVersion} 已下载就绪</span>
                </div>
                <button
                  type="button"
                  onClick={() => void quitAndInstallUpdate()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mi-orange hover:bg-mi-orangeHover text-white text-[11px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  <RotateCw className="w-3 h-3 shrink-0" />
                  <span>重启安装</span>
                </button>
              </div>
              <div className="text-[10px] opacity-75 leading-snug">
                点击「重启安装」将自动静默覆盖升级并重新打开软件（退出时也会自动完成升级）。
              </div>
            </div>
          )}

          {hasManualChecked && update?.status === 'up-to-date' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">当前已是最新版本（v{appVersion}）</span>
            </div>
          )}

          {(hasManualChecked || update?.hasUpdate) && update?.status === 'error' && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-[11px]">
              <span className="truncate">{update.errorMessage || '连接更新源受限'}</span>
              <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                {update.hasUpdate && (
                  <button
                    type="button"
                    onClick={() => void startUpdateDownload()}
                    className="underline cursor-pointer"
                  >
                    重试
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void openExternalUrl(PROJECT_META.releasesUrl)}
                  className="underline cursor-pointer"
                >
                  网页下载
                </button>
              </div>
            </div>
          )}

          <div className="text-[11px] opacity-75 leading-relaxed space-y-1.5">
            <div className="font-medium opacity-95 truncate">
              {PROJECT_META.displayName} · {PROJECT_META.name}
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="flex items-center gap-1 opacity-75 whitespace-nowrap">
                <User className="w-3 h-3 text-mi-orange shrink-0" />
                <span>软件作者</span>
              </span>
              <button
                type="button"
                onClick={() => void openExternalUrl(PROJECT_META.authorUrl)}
                className="font-medium hover:text-mi-orange transition flex items-center gap-1 truncate cursor-pointer"
              >
                <span className="whitespace-nowrap">{PROJECT_META.author}</span>
                <span className="opacity-55 font-mono text-[10px] truncate">
                  @{PROJECT_META.authorHandle}
                </span>
                <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 opacity-75 whitespace-nowrap">
                <Scale className="w-3 h-3 text-mi-orange shrink-0" />
                <span>开源协议</span>
              </span>
              <button
                type="button"
                onClick={() => void openExternalUrl(PROJECT_META.licenseUrl)}
                className="font-mono text-[11px] hover:text-mi-orange transition flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <span>{PROJECT_META.license}</span>
                <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
              </button>
            </div>
          </div>

          {/* GitHub 开源仓库快捷入口 */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.repoUrl)}
              className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl border border-current/15 whitespace-nowrap hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span>开源仓库</span>
            </button>
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.releasesUrl)}
              className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl border border-current/15 whitespace-nowrap hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>版本列表</span>
            </button>
            <button
              type="button"
              onClick={() => void openExternalUrl(PROJECT_META.issuesUrl)}
              className="flex items-center justify-center gap-1 py-1.5 px-1 rounded-xl border border-current/15 whitespace-nowrap hover:border-mi-orange/50 hover:text-mi-orange transition text-[11px] cursor-pointer"
            >
              <Bug className="w-3 h-3 shrink-0" />
              <span>问题反馈</span>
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
