import React, { useEffect, useRef, useState } from 'react'
import { AlertCircle, Search, UserCheck, UserPlus, X } from 'lucide-react'
import { useAppStore } from './store/useAppStore'
import { TitleBar } from './components/TitleBar'
import { TodoView } from './components/TodoView'
import { NoteView } from './components/NoteView'
import { NoteEditor } from './components/NoteEditor'
import { SettingsSheet } from './components/SettingsSheet'
import { MiniPillView } from './components/MiniPillView'
import { EdgeHandleView } from './components/EdgeHandleView'
import { QuickCaptureView } from './components/QuickCaptureView'

export const App: React.FC = () => {
  const viewParam = new URLSearchParams(window.location.search).get('view')
  const isQuickWindow = viewParam === 'quick'

  const snapshot = useAppStore((s) => s.snapshot)
  const init = useAppStore((s) => s.init)
  const activeTab = useAppStore((s) => s.activeTab)
  const setActiveTab = useAppStore((s) => s.setActiveTab)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const setSearchQuery = useAppStore((s) => s.setSearchQuery)
  const editingNoteId = useAppStore((s) => s.editingNoteId)
  const showOpacityPopover = useAppStore((s) => s.showOpacityPopover)
  const showSettings = useAppStore((s) => s.showSettings)
  const isHovered = useAppStore((s) => s.isHovered)
  const setIsHovered = useAppStore((s) => s.setIsHovered)
  const setShowSettings = useAppStore((s) => s.setShowSettings)
  const openLogin = useAppStore((s) => s.openLogin)

  const [showSearch, setShowSearch] = useState(false)
  const [isTucked, setIsTucked] = useState(false)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const isEdgeDraggingRef = useRef(false)
  const closeTimerRef = useRef<NodeJS.Timeout | null>(null)

  const clearCloseTimer = (): void => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  useEffect(() => {
    if (isQuickWindow) return
    void init().then(() => {
      const snap = useAppStore.getState().snapshot
      if (snap?.edgeTucked !== undefined) {
        setIsTucked(snap.edgeTucked)
      }
    })
    const offEdge = window.minote.onEdgeTuckChanged(({ tucked, cooldownMs }) => {
      clearCloseTimer()
      setIsTucked(tucked)
      setCooldownUntil(cooldownMs ? Date.now() + cooldownMs : 0)
    })
    const onWindowBlur = (): void => {
      setIsHovered(false)
      useAppStore.getState().setShowOpacityPopover(false)
      const activeEl = document.activeElement as HTMLElement | null
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'SELECT')) {
        activeEl.blur()
      }
      const st = useAppStore.getState()
      if (
        st.snapshot?.settings.mode === 'edge' &&
        !isEdgeDraggingRef.current &&
        !st.editingNoteId &&
        !st.showSettings
      ) {
        clearCloseTimer()
        closeTimerRef.current = setTimeout(() => {
          if (!isEdgeDraggingRef.current && !document.hasFocus()) {
            void window.minote.setEdgePeek(false)
          }
        }, 180)
      }
    }
    window.addEventListener('blur', onWindowBlur)
    return () => {
      offEdge()
      window.removeEventListener('blur', onWindowBlur)
      clearCloseTimer()
    }
  }, [isQuickWindow])

  if (isQuickWindow) {
    return <QuickCaptureView />
  }

  if (!snapshot) {
    return null
  }

  const { settings, todos, notes, auth, resolvedDark } = snapshot

  if (settings.mode === 'mini') {
    return <MiniPillView />
  }

  const pendingTodosCount = todos.filter((t) => !t.done).length

  const t = Math.max(0, Math.min(1, (settings.opacity - 25) / 75))
  let veilAlpha = resolvedDark ? 0.14 + t * 0.78 : 0.10 + t * 0.82
  if (settings.smartHoverOpaque) {
    veilAlpha = isHovered ? Math.max(veilAlpha, 0.82) : Math.max(0.08, veilAlpha * 0.45)
  }

  const surfaceStyle: React.CSSProperties = {
    backgroundColor: resolvedDark
      ? `rgba(22, 24, 29, ${veilAlpha.toFixed(3)})`
      : `rgba(246, 247, 250, ${veilAlpha.toFixed(3)})`,
    color: resolvedDark ? '#F3F4F6' : '#19191B',
    transition: 'background-color 0.22s ease, color 0.18s ease'
  }

  const handleRootPointerEnter = (): void => {
    setIsHovered(true)
    clearCloseTimer()
  }

  const handleRootPointerLeave = (): void => {
    setIsHovered(false)
    if (settings.mode !== 'edge' || isTucked || isEdgeDraggingRef.current) return

    // 若当前聚焦在空白输入框（如刚按回车提交完待办），自动释放焦点以便移出鼠标即可顺滑缩回
    const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      activeEl.type !== 'datetime-local' &&
      !activeEl.value?.trim()
    ) {
      activeEl.blur()
    }

    clearCloseTimer()
    closeTimerRef.current = setTimeout(() => {
      if (isEdgeDraggingRef.current) return
      const curActive = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
      const curTag = curActive?.tagName
      const hasDraftFocus =
        document.hasFocus() &&
        (curTag === 'SELECT' ||
          (curTag === 'INPUT' && curActive?.type === 'datetime-local') ||
          ((curTag === 'INPUT' || curTag === 'TEXTAREA') && Boolean(curActive?.value?.trim())))

      if (hasDraftFocus || editingNoteId || showOpacityPopover || showSettings) return
      void window.minote.setEdgePeek(false)
    }, 260)
  }

  return (
    <div
      onPointerEnter={handleRootPointerEnter}
      onPointerLeave={handleRootPointerLeave}
      onMouseLeave={handleRootPointerLeave}
      style={surfaceStyle}
      className={`acrylic-grain relative w-full h-full flex flex-col overflow-hidden ${
        resolvedDark ? 'glass-hairline-dark' : 'glass-hairline-light'
      }`}
    >
      {/* 贴边收起态覆盖在屏内 12px 可见边缘上的感应与拖拽胶囊条 */}
      {settings.mode === 'edge' && isTucked && (
        <EdgeHandleView
          dockSide={settings.dockSide}
          cooldownUntil={cooldownUntil}
          onDragActiveChange={(dragging) => {
            isEdgeDraggingRef.current = dragging
            if (dragging) clearCloseTimer()
          }}
        />
      )}

      <div
        className={`relative z-10 flex flex-col w-full h-full min-h-0 transition-opacity duration-150 ${
          settings.mode === 'edge' && isTucked ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <TitleBar
          onEdgeHeaderDragChange={(dragging) => {
            isEdgeDraggingRef.current = dragging
            if (dragging) clearCloseTimer()
          }}
        />

        {auth.needsVerify && (
          <div className="no-drag mx-3.5 mb-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="truncate opacity-90">小米云需完成安全校验以同步待办</span>
            </div>
            <button
              onClick={() => void openLogin()}
              className="px-2 py-0.5 rounded-lg bg-mi-orange text-white text-[11px] font-medium hover:bg-mi-orangeHover shrink-0 cursor-pointer"
            >
              立即验证
            </button>
          </div>
        )}

        <div className="no-drag px-3.5 pb-2.5 space-y-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <div
              className={`flex-1 min-w-0 grid grid-cols-2 p-[3px] rounded-xl ${
                resolvedDark ? 'bg-black/30 border border-white/[0.05]' : 'bg-black/[0.055]'
              }`}
            >
              <button
                onClick={() => setActiveTab('todo')}
                className={`py-1 px-1 rounded-[9px] text-xs whitespace-nowrap truncate transition cursor-pointer ${
                  activeTab === 'todo'
                    ? resolvedDark
                      ? 'bg-white/[0.13] text-white font-semibold shadow-sm'
                      : 'bg-white/95 text-[#19191B] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.07)]'
                    : 'opacity-60 hover:opacity-95 font-medium'
                }`}
              >
                待办 <span className="ml-0.5 opacity-70 font-normal">{pendingTodosCount}</span>
              </button>
              <button
                onClick={() => setActiveTab('note')}
                className={`py-1 px-1 rounded-[9px] text-xs whitespace-nowrap truncate transition cursor-pointer ${
                  activeTab === 'note'
                    ? resolvedDark
                      ? 'bg-white/[0.13] text-white font-semibold shadow-sm'
                      : 'bg-white/95 text-[#19191B] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.07)]'
                    : 'opacity-60 hover:opacity-95 font-medium'
                }`}
              >
                笔记 <span className="ml-0.5 opacity-70 font-normal">{notes.length}</span>
              </button>
            </div>

            <button
              onClick={() => {
                if (showSearch) setSearchQuery('')
                setShowSearch(!showSearch)
              }}
              title="搜索待办与笔记"
              className={`p-1.5 rounded-xl shrink-0 transition cursor-pointer ${
                showSearch
                  ? 'bg-mi-orange/15 text-mi-orange'
                  : resolvedDark
                    ? 'bg-white/[0.05] hover:bg-white/[0.10] opacity-75'
                    : 'bg-black/[0.045] hover:bg-black/[0.08] opacity-75'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => (auth.loggedIn ? setShowSettings(true) : void openLogin())}
              title={
                auth.loggedIn
                  ? `小米账号已登录 (${auth.userId})`
                  : auth.needsVerify
                    ? '点击完成小米云安全验证'
                    : '点击扫码连接小米账号'
              }
              className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                auth.loggedIn
                  ? resolvedDark
                    ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/20'
                    : 'bg-emerald-600/10 text-emerald-700 hover:bg-emerald-600/15'
                  : 'bg-mi-orange/15 text-mi-orange hover:bg-mi-orange hover:text-white'
              }`}
            >
              {auth.loggedIn ? (
                <>
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>已登录</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{auth.needsVerify ? '去验证' : '未登录'}</span>
                </>
              )}
            </button>
          </div>

          {showSearch && (
            <div
              className={`animate-slide-up flex items-center px-2.5 py-1.5 rounded-xl border ${
                resolvedDark
                  ? 'bg-black/25 border-white/[0.08]'
                  : 'bg-white/60 border-black/[0.06]'
              }`}
            >
              <Search className="w-3.5 h-3.5 opacity-45 mr-1.5 shrink-0" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`搜索${activeTab === 'todo' ? '待办事项' : '云笔记'}...`}
                className="flex-1 bg-transparent text-xs outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="opacity-50 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {activeTab === 'todo' ? <TodoView /> : <NoteView />}

        {editingNoteId && <NoteEditor key={editingNoteId} />}
        <SettingsSheet />
      </div>
    </div>
  )
}

export default App
