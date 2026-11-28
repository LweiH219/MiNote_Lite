import React, { useState } from 'react'
import { Bell, Check, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

const QUICK_TAGS = ['', '今日', '高优']

function formatRemindTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return timeStr
  return `${d.getMonth() + 1}/${d.getDate()} ${timeStr}`
}

export const TodoView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const addTodo = useAppStore((s) => s.addTodo)
  const toggleTodo = useAppStore((s) => s.toggleTodo)
  const updateTodo = useAppStore((s) => s.updateTodo)
  const deleteTodo = useAppStore((s) => s.deleteTodo)
  const clearCompletedTodos = useAppStore((s) => s.clearCompletedTodos)

  const [inputText, setInputText] = useState('')
  const [selectedTagIdx, setSelectedTagIdx] = useState(0)
  const [showCompleted, setShowCompleted] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')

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
    ? 'bg-white/[0.045] hover:bg-white/[0.08] border-white/[0.055]'
    : 'bg-white/50 hover:bg-white/75 border-black/[0.045] shadow-[0_1px_2px_rgba(0,0,0,0.02)]'

  const handleAdd = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!inputText.trim()) return
    const tag = QUICK_TAGS[selectedTagIdx] || undefined
    const text = inputText
    setInputText('')
    await addTodo(text, tag)
  }

  const commitInlineEdit = async (id: string): Promise<void> => {
    if (editingText.trim()) {
      await updateTodo(id, editingText)
    }
    setEditingId(null)
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 px-3.5 pb-3.5">
      <div className="flex-1 overflow-y-auto hyper-scroll space-y-1.5 pr-0.5">
        {pending.length === 0 && completed.length === 0 ? (
          <div className="h-36 flex flex-col items-center justify-center text-center opacity-50 text-xs space-y-1">
            <span>暂无待办事项</span>
            <span>下方输入回车将直接同步至手机「小米待办」</span>
          </div>
        ) : null}

        {pending.map((item) => (
          <div
            key={item.id}
            className={`group px-3 py-2.5 rounded-xl border transition ${cardSurface}`}
          >
            <div className="flex items-start justify-between gap-2">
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
                  <div className="min-w-0 flex-1 space-y-1">
                    <span
                      onDoubleClick={() => {
                        setEditingId(item.id)
                        setEditingText(item.text)
                      }}
                      title="双击可修改内容"
                      className="text-xs font-medium leading-snug break-words block cursor-text"
                    >
                      {item.text}
                    </span>

                    {/* 展示手机端创建的子待办 */}
                    {item.subTodos && item.subTodos.length > 0 && (
                      <div className="space-y-0.5 pt-0.5 pl-0.5 opacity-70 text-[11px]">
                        {item.subTodos.map((sub, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 truncate">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                sub.isFinish ? 'bg-mi-orange/60' : 'bg-current/40'
                              }`}
                            />
                            <span className={sub.isFinish ? 'line-through opacity-60' : ''}>
                              {sub.content}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {item.remindTime && (
                  <span className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-black/[0.05] dark:bg-white/[0.07] opacity-70">
                    <Bell className="w-2.5 h-2.5 text-mi-orange" />
                    {formatRemindTime(item.remindTime)}
                  </span>
                )}
                {item.tag && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-mi-orange/15 text-mi-orange font-medium">
                    {item.tag}
                  </span>
                )}
                <button
                  onClick={() => void deleteTodo(item.id)}
                  title="删除"
                  className="opacity-0 group-hover:opacity-60 hover:!opacity-100 hover:text-red-500 p-0.5 rounded transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}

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
              completed.map((item) => (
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
                  </div>
                  <button
                    onClick={() => void deleteTodo(item.id)}
                    className="opacity-0 group-hover:opacity-75 hover:text-red-500 p-0.5 rounded transition cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* 底部快速新增待办栏 */}
      <form onSubmit={(e) => void handleAdd(e)} className="mt-2.5 flex items-center gap-1.5 shrink-0">
        <div
          className={`flex-1 flex items-center rounded-xl border px-2.5 py-1.5 transition focus-within:border-mi-orange/65 ${
            resolvedDark
              ? 'bg-black/25 border-white/[0.07]'
              : 'bg-white/60 border-black/[0.06] shadow-[inset_0_1px_2px_rgba(0,0,0,0.02)]'
          }`}
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="新建待办，回车同步至手机..."
            className="flex-1 bg-transparent text-xs outline-none min-w-0 placeholder:opacity-45"
          />
          <button
            type="button"
            onClick={() => setSelectedTagIdx((selectedTagIdx + 1) % QUICK_TAGS.length)}
            title="切换标签"
            className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] transition cursor-pointer shrink-0 ${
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
