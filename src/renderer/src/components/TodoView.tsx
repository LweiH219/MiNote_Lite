import React, { useEffect, useRef, useState } from 'react'
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  GripVertical,
  ListChecks,
  ListPlus,
  Plus,
  Repeat,
  Trash2,
  X
} from 'lucide-react'
import { RemindRepeatType, TodoItem } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

const QUICK_TAGS = ['', '今日', '高优']

const REPEAT_OPTIONS: Array<{ value: RemindRepeatType; label: string }> = [
  { value: 0, label: '不重复' },
  { value: 1, label: '每天' },
  { value: 3, label: '工作日' },
  { value: 2, label: '每周' },
  { value: 7, label: '每月' },
  { value: 8, label: '每年' }
]

function getRepeatLabel(repeatType?: RemindRepeatType): string {
  if (!repeatType) return ''
  return REPEAT_OPTIONS.find((opt) => opt.value === repeatType)?.label ?? ''
}

function toLocalDateTimeInput(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function buildDefaultRemindTime(): number {
  const d = new Date(Date.now() + 30 * 60_000)
  const mins = d.getMinutes()
  if (mins <= 30) {
    d.setMinutes(30, 0, 0)
  } else {
    d.setHours(d.getHours() + 1, 0, 0, 0)
  }
  return d.getTime()
}

function getReminderPresets(): Array<{ label: string; ts: number }> {
  const now = new Date()

  const oneHourLater = new Date(now.getTime() + 60 * 60_000)
  oneHourLater.setSeconds(0, 0)

  const evening = new Date(now)
  if (now.getHours() < 20) {
    evening.setHours(20, 0, 0, 0)
  } else {
    evening.setDate(evening.getDate() + 1)
    evening.setHours(20, 0, 0, 0)
  }
  const eveningLabel = now.getHours() < 20 ? '今晚 20:00' : '明晚 20:00'

  const tomorrowMorning = new Date(now)
  tomorrowMorning.setDate(tomorrowMorning.getDate() + 1)
  tomorrowMorning.setHours(9, 0, 0, 0)

  const nextMonday = new Date(now)
  const day = nextMonday.getDay()
  const daysUntilMonday = day === 0 ? 1 : 8 - day
  nextMonday.setDate(nextMonday.getDate() + daysUntilMonday)
  nextMonday.setHours(9, 0, 0, 0)

  return [
    { label: '1小时后', ts: oneHourLater.getTime() },
    { label: eveningLabel, ts: evening.getTime() },
    { label: '明天 09:00', ts: tomorrowMorning.getTime() },
    { label: '下周一 09:00', ts: nextMonday.getTime() }
  ]
}

function formatRemindBadge(ts: number, repeatType?: RemindRepeatType): string {
  const d = new Date(ts)
  const now = new Date()
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)

  const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  let datePart: string
  if (d.toDateString() === now.toDateString()) {
    datePart = `今天 ${timeStr}`
  } else if (d.toDateString() === tomorrow.toDateString()) {
    datePart = `明天 ${timeStr}`
  } else if (d.getFullYear() === now.getFullYear()) {
    datePart = `${d.getMonth() + 1}/${d.getDate()} ${timeStr}`
  } else {
    datePart = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${timeStr}`
  }

  const repeatLabel = getRepeatLabel(repeatType)
  return repeatLabel ? `${datePart} · ${repeatLabel}` : datePart
}

export const TodoView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const addTodo = useAppStore((s) => s.addTodo)
  const toggleTodo = useAppStore((s) => s.toggleTodo)
  const reorderTodos = useAppStore((s) => s.reorderTodos)
  const updateTodo = useAppStore((s) => s.updateTodo)
  const setTodoReminder = useAppStore((s) => s.setTodoReminder)
  const addSubTodo = useAppStore((s) => s.addSubTodo)
  const toggleSubTodo = useAppStore((s) => s.toggleSubTodo)
  const updateSubTodo = useAppStore((s) => s.updateSubTodo)
  const deleteSubTodo = useAppStore((s) => s.deleteSubTodo)
  const deleteTodo = useAppStore((s) => s.deleteTodo)
  const clearCompletedTodos = useAppStore((s) => s.clearCompletedTodos)

  const [inputText, setInputText] = useState('')
  const [selectedTagIdx, setSelectedTagIdx] = useState(0)
  const [showCompleted, setShowCompleted] = useState(true)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [previewOrderIds, setPreviewOrderIds] = useState<string[] | null>(null)
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const dragSessionRef = useRef<{
    pointerId: number
    activeId: string
    initialIds: string[]
    currentIds: string[]
    lastClientY: number
    autoScrollRaf: number | null
  } | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')

  const [addingSubForId, setAddingSubForId] = useState<string | null>(null)
  const [subDraftText, setSubDraftText] = useState('')
  const [editingSubKey, setEditingSubKey] = useState<string | null>(null)
  const [editingSubText, setEditingSubText] = useState('')

  const [remindEditorId, setRemindEditorId] = useState<string | null>(null)
  const [draftDateTime, setDraftDateTime] = useState('')
  const [draftRepeat, setDraftRepeat] = useState<RemindRepeatType>(0)

  const [showNewRemindPanel, setShowNewRemindPanel] = useState(false)
  const [newRemindTime, setNewRemindTime] = useState<number | null>(null)
  const [newRemindDateTime, setNewRemindDateTime] = useState('')
  const [newRemindRepeat, setNewRemindRepeat] = useState<RemindRepeatType>(0)

  if (!snapshot) return null
  const { todos, resolvedDark } = snapshot

  const q = searchQuery.trim().toLowerCase()
  const filtered = q
    ? todos.filter(
        (t) =>
          t.text.toLowerCase().includes(q) ||
          (t.tag && t.tag.toLowerCase().includes(q)) ||
          t.subTodos?.some((s) => s.content.toLowerCase().includes(q))
      )
    : todos

  const pending = filtered.filter((t) => !t.done)
  const completed = filtered.filter((t) => t.done)

  const cardSurface = resolvedDark
    ? 'bg-white/[0.045] hover:bg-white/[0.075] border-white/[0.055]'
    : 'bg-white/50 hover:bg-white/75 border-black/[0.045] shadow-[0_1px_2px_rgba(0,0,0,0.02)]'

  const panelSurface = resolvedDark
    ? 'bg-black/30 border-white/[0.08]'
    : 'bg-white/75 border-black/[0.06]'

  const inputControlClass = resolvedDark
    ? 'bg-white/[0.06] border-white/[0.1] text-white [color-scheme:dark]'
    : 'bg-white/80 border-black/[0.08] text-neutral-900 [color-scheme:light]'

  const openItemRemindEditor = (item: TodoItem): void => {
    if (remindEditorId === item.id) {
      setRemindEditorId(null)
      return
    }
    const baseTs =
      item.remindTime && item.remindTime > Date.now()
        ? item.remindTime
        : buildDefaultRemindTime()
    setRemindEditorId(item.id)
    setDraftDateTime(toLocalDateTimeInput(baseTs))
    setDraftRepeat(item.remindRepeatType ?? 0)
  }

  const saveItemCustomRemind = async (id: string): Promise<void> => {
    const parsed = new Date(draftDateTime).getTime()
    if (!Number.isFinite(parsed) || parsed <= 0) return
    setRemindEditorId(null)
    await setTodoReminder(id, { remindTime: parsed, remindRepeatType: draftRepeat })
  }

  const applyItemPresetRemind = async (id: string, ts: number): Promise<void> => {
    setRemindEditorId(null)
    await setTodoReminder(id, { remindTime: ts, remindRepeatType: draftRepeat })
  }

  const clearItemRemind = async (id: string): Promise<void> => {
    setRemindEditorId(null)
    await setTodoReminder(id, { remindTime: null, remindRepeatType: 0 })
  }

  const toggleSubInput = (id: string): void => {
    if (addingSubForId === id) {
      setAddingSubForId(null)
      setSubDraftText('')
    } else {
      setAddingSubForId(id)
      setSubDraftText('')
    }
  }

  const submitNewSubTodo = async (todoId: string): Promise<void> => {
    const trimmed = subDraftText.trim()
    if (!trimmed) {
      setAddingSubForId(null)
      return
    }
    setSubDraftText('')
    await addSubTodo(todoId, trimmed)
  }

  const commitSubEdit = async (todoId: string, subIndex: number): Promise<void> => {
    const trimmed = editingSubText.trim()
    setEditingSubKey(null)
    if (trimmed) {
      await updateSubTodo(todoId, subIndex, trimmed)
    }
  }

  const commitInlineEdit = async (id: string): Promise<void> => {
    if (editingText.trim()) {
      await updateTodo(id, editingText)
    }
    setEditingId(null)
  }

  const stopAutoScroll = (): void => {
    const session = dragSessionRef.current
    if (session?.autoScrollRaf !== null && session?.autoScrollRaf !== undefined) {
      cancelAnimationFrame(session.autoScrollRaf)
      session.autoScrollRaf = null
    }
  }

  useEffect(() => {
    return () => stopAutoScroll()
  }, [])

  useEffect(() => {
    if (!draggingId) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        stopAutoScroll()
        dragSessionRef.current = null
        setDraggingId(null)
        setPreviewOrderIds(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [draggingId])

  const updateDragPosition = (clientY: number): void => {
    const session = dragSessionRef.current
    const container = listScrollRef.current
    if (!session || !container) return

    const cardNodes = container.querySelectorAll<HTMLElement>('[data-todo-id]')
    const otherIds: string[] = []
    let insertIdx = 0

    cardNodes.forEach((node) => {
      const id = node.dataset.todoId
      if (!id || id === session.activeId) return
      const rect = node.getBoundingClientRect()
      if (rect.top + rect.height / 2 < clientY) {
        insertIdx = otherIds.length + 1
      }
      otherIds.push(id)
    })

    const nextIds = [
      ...otherIds.slice(0, insertIdx),
      session.activeId,
      ...otherIds.slice(insertIdx)
    ]

    if (
      nextIds.length === session.currentIds.length &&
      nextIds.some((id, idx) => id !== session.currentIds[idx])
    ) {
      session.currentIds = nextIds
      setPreviewOrderIds(nextIds)
    }
  }

  const runAutoScrollLoop = (): void => {
    const session = dragSessionRef.current
    const container = listScrollRef.current
    if (!session || !container) return

    const rect = container.getBoundingClientRect()
    const edgeZone = 38
    let delta = 0

    if (session.lastClientY < rect.top + edgeZone && container.scrollTop > 0) {
      const ratio = Math.min(1, (rect.top + edgeZone - session.lastClientY) / edgeZone)
      delta = -Math.ceil(2 + ratio * 7)
    } else if (
      session.lastClientY > rect.bottom - edgeZone &&
      container.scrollTop < container.scrollHeight - container.clientHeight
    ) {
      const ratio = Math.min(1, (session.lastClientY - (rect.bottom - edgeZone)) / edgeZone)
      delta = Math.ceil(2 + ratio * 7)
    }

    if (delta !== 0) {
      container.scrollTop += delta
      updateDragPosition(session.lastClientY)
      session.autoScrollRaf = requestAnimationFrame(runAutoScrollLoop)
    } else {
      session.autoScrollRaf = null
    }
  }

  const handleGripPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    todoId: string
  ): void => {
    if (event.button !== 0 || q || pending.length <= 1) return
    event.preventDefault()
    event.stopPropagation()

    setRemindEditorId(null)
    setAddingSubForId(null)
    setEditingId(null)

    event.currentTarget.setPointerCapture(event.pointerId)
    const initialIds = pending.map((t) => t.id)
    dragSessionRef.current = {
      pointerId: event.pointerId,
      activeId: todoId,
      initialIds,
      currentIds: initialIds,
      lastClientY: event.clientY,
      autoScrollRaf: null
    }
    setDraggingId(todoId)
    setPreviewOrderIds(initialIds)
  }

  const handleGripPointerMove = (event: React.PointerEvent<HTMLButtonElement>): void => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    session.lastClientY = event.clientY
    updateDragPosition(event.clientY)
    if (session.autoScrollRaf === null) {
      session.autoScrollRaf = requestAnimationFrame(runAutoScrollLoop)
    }
  }

  const handleGripPointerEnd = async (
    event: React.PointerEvent<HTMLButtonElement>,
    commit: boolean
  ): Promise<void> => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return

    stopAutoScroll()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    const { initialIds, currentIds } = session
    dragSessionRef.current = null
    setDraggingId(null)

    const changed =
      commit &&
      currentIds.length === initialIds.length &&
      currentIds.some((id, idx) => id !== initialIds[idx])

    if (changed) {
      await reorderTodos(currentIds)
    }
    setPreviewOrderIds(null)
  }

  const toggleNewRemindPopover = (): void => {
    if (!showNewRemindPanel) {
      const baseTs = newRemindTime ?? buildDefaultRemindTime()
      setNewRemindDateTime(toLocalDateTimeInput(baseTs))
    }
    setShowNewRemindPanel(!showNewRemindPanel)
  }

  const confirmNewCustomRemind = (): void => {
    const parsed = new Date(newRemindDateTime).getTime()
    if (Number.isFinite(parsed) && parsed > 0) {
      setNewRemindTime(parsed)
    }
    setShowNewRemindPanel(false)
  }

  const handleAdd = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!inputText.trim()) return
    const tag = QUICK_TAGS[selectedTagIdx] || undefined
    const text = inputText
    const remindTime = newRemindTime ?? undefined
    const remindRepeatType = remindTime ? newRemindRepeat : undefined

    setInputText('')
    setNewRemindTime(null)
    setNewRemindRepeat(0)
    setShowNewRemindPanel(false)

    await addTodo({
      text,
      tag,
      remindTime,
      remindRepeatType
    })
  }

  const presets = getReminderPresets()
  const nowTs = Date.now()
  const pendingById = new Map(pending.map((t) => [t.id, t]))
  const displayedPending =
    previewOrderIds && !q
      ? [
          ...previewOrderIds.map((id) => pendingById.get(id)).filter((t): t is TodoItem => Boolean(t)),
          ...pending.filter((t) => !previewOrderIds.includes(t.id))
        ]
      : pending

  return (
    <div className="flex-1 flex flex-col min-h-0 px-3.5 pb-3.5">
      <div
        ref={listScrollRef}
        className={`flex-1 overflow-y-auto hyper-scroll space-y-1.5 pr-0.5 ${
          draggingId ? 'select-none' : ''
        }`}
      >
        {displayedPending.length === 0 && completed.length === 0 ? (
          <div className="h-36 flex flex-col items-center justify-center text-center opacity-50 text-xs space-y-1">
            <span>暂无待办事项</span>
            <span>下方输入回车将直接同步至手机「小米待办」</span>
          </div>
        ) : null}

        {displayedPending.map((item) => {
          const subs = item.subTodos ?? []
          const doneSubCount = subs.filter((s) => s.isFinish).length
          const isOverdue = Boolean(item.remindTime && item.remindTime < nowTs)
          const hasMetaRow = Boolean(item.remindTime || item.tag || subs.length > 0)
          const isDraggingThis = draggingId === item.id

          return (
            <div
              key={item.id}
              data-todo-id={item.id}
              className={`group px-3 py-2.5 rounded-xl border transition-all duration-150 ${cardSurface} ${
                isDraggingThis
                  ? resolvedDark
                    ? 'ring-1 ring-mi-orange/65 bg-[#252833]/95 shadow-lg scale-[1.01] z-10 relative'
                    : 'ring-1 ring-mi-orange/65 bg-white/95 shadow-lg scale-[1.01] z-10 relative'
                  : ''
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    onClick={() => void toggleTodo(item.id)}
                    className="mt-[1px] w-4 h-4 rounded-full border-[1.75px] border-mi-orange/80 hover:border-mi-orange hover:bg-mi-orange/15 flex items-center justify-center shrink-0 transition cursor-pointer"
                    title="标记完成"
                  />
                  {editingId === item.id ? (
                    <input
                      autoFocus
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onBlur={() => void commitInlineEdit(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitInlineEdit(item.id)
                        if (e.key === 'Escape') setEditingId(null)
                      }}
                      className="flex-1 bg-transparent text-xs font-medium outline-none border-b border-mi-orange"
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        setEditingId(item.id)
                        setEditingText(item.text)
                      }}
                      title="双击可修改内容"
                      className="flex-1 min-w-0 text-xs font-medium leading-snug break-words cursor-text"
                    >
                      {item.text}
                    </span>
                  )}
                </div>

                {/* 卡片右上角操作按钮组：窄窗口自动折叠为 2×2 双排紧凑网格以释放单行文字空间，宽窗口展开为单排 */}
                <div className="grid grid-cols-2 min-[390px]:flex items-center gap-0.5 shrink-0 -mr-0.5">
                  {!q && pending.length > 1 && (
                    <button
                      type="button"
                      onPointerDown={(event) => handleGripPointerDown(event, item.id)}
                      onPointerMove={handleGripPointerMove}
                      onPointerUp={(event) => void handleGripPointerEnd(event, true)}
                      onPointerCancel={(event) => void handleGripPointerEnd(event, false)}
                      title="按住上下拖动调整顺序"
                      className={`no-drag p-1 max-[389px]:p-0.5 rounded-md transition touch-none select-none ${
                        isDraggingThis
                          ? 'opacity-100 text-mi-orange bg-mi-orange/15 cursor-grabbing'
                          : 'opacity-0 group-hover:opacity-55 hover:!opacity-100 hover:text-mi-orange cursor-grab active:cursor-grabbing'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openItemRemindEditor(item)}
                    title={item.remindTime ? '修改或清除提醒' : '设置提醒'}
                    className={`p-1 max-[389px]:p-0.5 rounded-md transition cursor-pointer ${
                      remindEditorId === item.id || item.remindTime
                        ? 'text-mi-orange opacity-90 hover:opacity-100 bg-mi-orange/10'
                        : 'opacity-0 group-hover:opacity-55 hover:!opacity-100 hover:text-mi-orange'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSubInput(item.id)}
                    title="添加子待办"
                    className={`p-1 max-[389px]:p-0.5 rounded-md transition cursor-pointer ${
                      addingSubForId === item.id
                        ? 'text-mi-orange opacity-95 bg-mi-orange/10'
                        : 'opacity-0 group-hover:opacity-55 hover:!opacity-100 hover:text-mi-orange'
                    }`}
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteTodo(item.id)}
                    title="删除待办"
                    className="opacity-0 group-hover:opacity-55 hover:!opacity-100 hover:text-red-500 p-1 max-[389px]:p-0.5 rounded-md transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 提醒时间、子待办进度与标签徽章行 */}
              {hasMetaRow && (
                <div className="flex flex-wrap items-center gap-1.5 pl-[26px] mt-1.5">
                  {item.remindTime && (
                    <button
                      type="button"
                      onClick={() => openItemRemindEditor(item)}
                      title="点击修改提醒设置"
                      className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md transition cursor-pointer ${
                        isOverdue
                          ? 'bg-mi-orange/15 text-mi-orange font-medium'
                          : 'bg-black/[0.05] dark:bg-white/[0.08] opacity-80 hover:opacity-100'
                      }`}
                    >
                      <Bell className="w-2.5 h-2.5 text-mi-orange shrink-0" />
                      <span>{formatRemindBadge(item.remindTime, item.remindRepeatType)}</span>
                    </button>
                  )}
                  {subs.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md bg-black/[0.045] dark:bg-white/[0.07] opacity-70">
                      <ListChecks className="w-2.5 h-2.5 shrink-0" />
                      <span>
                        {doneSubCount}/{subs.length}
                      </span>
                    </span>
                  )}
                  {item.tag && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-mi-orange/15 text-mi-orange font-medium">
                      {item.tag}
                    </span>
                  )}
                </div>
              )}

              {/* 子待办交互列表 */}
              {subs.length > 0 && (
                <div className="pl-[26px] mt-2 space-y-1">
                  {subs.map((sub, idx) => {
                    const subKey = `${item.id}:${idx}`
                    const isEditingSub = editingSubKey === subKey
                    return (
                      <div
                        key={subKey}
                        className="group/sub flex items-start gap-2 text-[11px] py-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => void toggleSubTodo(item.id, idx)}
                          title={sub.isFinish ? '标记未完成' : '完成子待办'}
                          className={`mt-[2px] w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer ${
                            sub.isFinish
                              ? 'bg-mi-orange/85 border border-mi-orange/85'
                              : 'border border-current/35 hover:border-mi-orange'
                          }`}
                        >
                          {sub.isFinish && <Check className="w-2 h-2 text-white stroke-[3]" />}
                        </button>

                        {isEditingSub ? (
                          <input
                            autoFocus
                            value={editingSubText}
                            onChange={(e) => setEditingSubText(e.target.value)}
                            onBlur={() => void commitSubEdit(item.id, idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitSubEdit(item.id, idx)
                              if (e.key === 'Escape') setEditingSubKey(null)
                            }}
                            className="flex-1 min-w-0 bg-transparent text-[11px] outline-none border-b border-mi-orange"
                          />
                        ) : (
                          <span
                            onDoubleClick={() => {
                              setEditingSubKey(subKey)
                              setEditingSubText(sub.content)
                            }}
                            title="双击修改子待办"
                            className={`flex-1 min-w-0 leading-snug break-words cursor-text ${
                              sub.isFinish ? 'line-through opacity-50' : 'opacity-85'
                            }`}
                          >
                            {sub.content}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => void deleteSubTodo(item.id, idx)}
                          title="删除子待办"
                          className="opacity-0 group-hover/sub:opacity-55 hover:!opacity-100 hover:text-red-500 p-0.5 rounded transition cursor-pointer shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 行内新增子待办输入框 */}
              {addingSubForId === item.id && (
                <div className="pl-[26px] mt-2 flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-full border border-dashed border-mi-orange/70 shrink-0" />
                  <input
                    autoFocus
                    type="text"
                    value={subDraftText}
                    onChange={(e) => setSubDraftText(e.target.value)}
                    placeholder="添加子待办，回车继续..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void submitNewSubTodo(item.id)
                      }
                      if (e.key === 'Escape') {
                        setAddingSubForId(null)
                        setSubDraftText('')
                      }
                    }}
                    className="flex-1 min-w-0 bg-transparent text-[11px] outline-none border-b border-mi-orange/60 pb-0.5 placeholder:opacity-45"
                  />
                  <button
                    type="button"
                    onClick={() => void submitNewSubTodo(item.id)}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-mi-orange text-white hover:bg-mi-orangeHover transition cursor-pointer shrink-0"
                  >
                    添加
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingSubForId(null)
                      setSubDraftText('')
                    }}
                    className="p-0.5 opacity-50 hover:opacity-100 cursor-pointer shrink-0"
                    title="收起"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* 行内提醒设置面板 */}
              {remindEditorId === item.id && (
                <div className={`mt-2.5 p-2 rounded-lg border space-y-2 ${panelSurface}`}>
                  <div className="grid grid-cols-4 gap-1">
                    {presets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => void applyItemPresetRemind(item.id, preset.ts)}
                        className="text-[10px] py-1 px-1 rounded-md bg-black/[0.045] dark:bg-white/[0.07] hover:bg-mi-orange/15 hover:text-mi-orange transition cursor-pointer truncate"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="datetime-local"
                      value={draftDateTime}
                      onChange={(e) => setDraftDateTime(e.target.value)}
                      className={`flex-1 min-w-[164px] text-[11px] px-1.5 py-1 rounded-md border outline-none focus:border-mi-orange ${inputControlClass}`}
                    />
                    <div className="relative flex items-center shrink-0">
                      <select
                        value={draftRepeat}
                        onChange={(e) =>
                          setDraftRepeat(Number(e.target.value) as RemindRepeatType)
                        }
                        title="重复规则"
                        className={`text-[11px] px-1.5 py-1 rounded-md border outline-none focus:border-mi-orange cursor-pointer whitespace-nowrap ${inputControlClass}`}
                      >
                        {REPEAT_OPTIONS.map((opt) => (
                          <option
                            key={opt.value}
                            value={opt.value}
                            className={
                              resolvedDark
                                ? 'bg-neutral-900 text-white'
                                : 'bg-white text-neutral-900'
                            }
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    {item.remindTime ? (
                      <button
                        type="button"
                        onClick={() => void clearItemRemind(item.id)}
                        className="text-[11px] text-red-500/85 hover:text-red-500 whitespace-nowrap transition cursor-pointer"
                      >
                        清除提醒
                      </button>
                    ) : (
                      <span className="text-[10px] opacity-45 flex items-center gap-1 truncate">
                        <Repeat className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">到点推送桌面通知</span>
                      </span>
                    )}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRemindEditorId(null)}
                        className="text-[11px] px-2 py-0.5 rounded-md opacity-65 hover:opacity-100 whitespace-nowrap transition cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveItemCustomRemind(item.id)}
                        className="text-[11px] px-2.5 py-0.5 rounded-md bg-mi-orange hover:bg-mi-orangeHover text-white font-medium whitespace-nowrap transition cursor-pointer"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {completed.length > 0 && (
          <div className="pt-2 space-y-1.5">
            <div className="flex items-center justify-between px-1 text-[11px] opacity-55">
              <button
                onClick={() => setShowCompleted(!showCompleted)}
                className="flex items-center gap-1 hover:opacity-100 cursor-pointer"
              >
                {showCompleted ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <span>已完成 ({completed.length})</span>
              </button>
              <button
                onClick={() => void clearCompletedTodos()}
                className="hover:text-mi-orange transition cursor-pointer"
              >
                清空已完成
              </button>
            </div>

            {showCompleted &&
              completed.map((item) => {
                const subs = item.subTodos ?? []
                return (
                  <div
                    key={item.id}
                    className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl border opacity-55 transition ${cardSurface}`}
                  >
                    <div
                      onClick={() => void toggleTodo(item.id)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="w-4 h-4 rounded-full bg-mi-orange/90 flex items-center justify-center shrink-0">
                        <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                      </span>
                      <span className="text-xs line-through truncate">{item.text}</span>
                      {subs.length > 0 && (
                        <span className="text-[10px] opacity-65 shrink-0">
                          ({subs.filter((s) => s.isFinish).length}/{subs.length})
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => void deleteTodo(item.id)}
                      className="opacity-0 group-hover:opacity-75 hover:text-red-500 p-0.5 rounded transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )
              })}
          </div>
        )}
      </div>

      {/* 新建待办提醒浮层 */}
      {showNewRemindPanel && (
        <div className={`mt-2 p-2.5 rounded-xl border space-y-2 shrink-0 ${panelSurface}`}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium flex items-center gap-1">
              <Bell className="w-3 h-3 text-mi-orange" />
              新建待办提醒
            </span>
            <button
              type="button"
              onClick={() => setShowNewRemindPanel(false)}
              className="opacity-55 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setNewRemindTime(preset.ts)
                  setNewRemindDateTime(toLocalDateTimeInput(preset.ts))
                  setShowNewRemindPanel(false)
                }}
                className="text-[10px] py-1 px-1 rounded-md bg-black/[0.045] dark:bg-white/[0.07] hover:bg-mi-orange/15 hover:text-mi-orange transition cursor-pointer truncate"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="datetime-local"
              value={newRemindDateTime}
              onChange={(e) => setNewRemindDateTime(e.target.value)}
              className={`flex-1 min-w-[164px] text-[11px] px-1.5 py-1 rounded-md border outline-none focus:border-mi-orange ${inputControlClass}`}
            />
            <select
              value={newRemindRepeat}
              onChange={(e) => setNewRemindRepeat(Number(e.target.value) as RemindRepeatType)}
              className={`text-[11px] px-1.5 py-1 rounded-md border outline-none focus:border-mi-orange cursor-pointer whitespace-nowrap shrink-0 ${inputControlClass}`}
            >
              {REPEAT_OPTIONS.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className={
                    resolvedDark ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-900'
                  }
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-0.5">
            {newRemindTime ? (
              <button
                type="button"
                onClick={() => {
                  setNewRemindTime(null)
                  setNewRemindRepeat(0)
                  setShowNewRemindPanel(false)
                }}
                className="text-[11px] text-red-500/85 hover:text-red-500 transition cursor-pointer"
              >
                清除提醒
              </button>
            ) : (
              <span className="text-[10px] opacity-45">选择上方快捷时间或自定义</span>
            )}
            <button
              type="button"
              onClick={confirmNewCustomRemind}
              className="text-[11px] px-2.5 py-0.5 rounded-md bg-mi-orange hover:bg-mi-orangeHover text-white font-medium transition cursor-pointer"
            >
              确定
            </button>
          </div>
        </div>
      )}

      {/* 底部快速新增待办栏 */}
      <form onSubmit={(e) => void handleAdd(e)} className="mt-2.5 flex items-center gap-1.5 shrink-0">
        <div
          className={`flex-1 flex items-center rounded-xl border px-2.5 py-1.5 transition focus-within:border-mi-orange/65 min-w-0 ${
            resolvedDark
              ? 'bg-black/25 border-white/[0.07]'
              : 'bg-white/60 border-black/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.02)]'
          }`}
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="新建待办，回车同步..."
            className="flex-1 bg-transparent text-xs outline-none min-w-0 placeholder:opacity-45"
          />
          <button
            type="button"
            onClick={toggleNewRemindPopover}
            title={
              newRemindTime
                ? `提醒：${formatRemindBadge(newRemindTime, newRemindRepeat)}`
                : '设置提醒时间'
            }
            className={`ml-1 px-1.5 py-0.5 rounded flex items-center gap-1 text-[10px] whitespace-nowrap transition cursor-pointer shrink-0 ${
              newRemindTime
                ? 'bg-mi-orange/15 text-mi-orange font-medium'
                : 'opacity-45 hover:opacity-85'
            }`}
          >
            <Bell className="w-3 h-3 shrink-0" />
            {newRemindTime && (
              <span className="max-w-[60px] truncate">
                {formatRemindBadge(newRemindTime, newRemindRepeat)}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSelectedTagIdx((selectedTagIdx + 1) % QUICK_TAGS.length)}
            title="切换标签"
            className={`ml-1 px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition cursor-pointer shrink-0 ${
              QUICK_TAGS[selectedTagIdx]
                ? 'bg-mi-orange/15 text-mi-orange font-medium'
                : 'opacity-40 hover:opacity-75'
            }`}
          >
            {QUICK_TAGS[selectedTagIdx] || '#标签'}
          </button>
        </div>
        <button
          type="submit"
          title="添加待办"
          className="p-2 rounded-xl bg-mi-orange hover:bg-mi-orangeHover text-white transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </form>
    </div>
  )
}
