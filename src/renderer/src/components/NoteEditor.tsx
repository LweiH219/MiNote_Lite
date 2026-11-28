import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, ListTodo, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

export const NoteEditor: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const editingNoteId = useAppStore((s) => s.editingNoteId)
  const setEditingNoteId = useAppStore((s) => s.setEditingNoteId)
  const saveNote = useAppStore((s) => s.saveNote)
  const deleteNote = useAppStore((s) => s.deleteNote)
  const openOfficialCloud = useAppStore((s) => s.openOfficialCloud)

  const existing =
    editingNoteId && editingNoteId !== 'new'
      ? snapshot?.notes.find((n) => n.id === editingNoteId)
      : undefined

  const [currentId, setCurrentId] = useState<string | undefined>(existing?.id)
  const [title, setTitle] = useState(existing?.title || '')
  const [content, setContent] = useState(existing?.content || '')
  const [dirtyLocal, setDirtyLocal] = useState(false)
  const [saveHint, setSaveHint] = useState('自动同步至小米云')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const timerRef = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    if (!dirtyLocal) return
    if (existing?.hasRichMedia && existing?.cloudId) return

    setSaveHint('正在保存...')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      if (!title.trim() && !content.trim()) return
      const savedId = await saveNote({ id: currentId, title, content })
      setCurrentId(savedId)
      setDirtyLocal(false)
      setSaveHint('已保存')
    }, 650)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [title, content, dirtyLocal])

  if (!snapshot || !editingNoteId) return null
  const { resolvedDark } = snapshot

  const handleBack = async (): Promise<void> => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (dirtyLocal && (title.trim() || content.trim()) && !(existing?.hasRichMedia && existing?.cloudId)) {
      await saveNote({ id: currentId, title, content })
    }
    setEditingNoteId(null)
  }

  const insertCheckboxLine = (): void => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const prefix = content.slice(0, start)
    const suffix = content.slice(el.selectionEnd)
    const needNewline = prefix.length > 0 && !prefix.endsWith('\n') ? '\n' : ''
    const next = `${prefix}${needNewline}- [ ] ${suffix}`
    setContent(next)
    setDirtyLocal(true)
    setTimeout(() => {
      el.focus()
      const pos = prefix.length + needNewline.length + 6
      el.setSelectionRange(pos, pos)
    }, 20)
  }

  return (
    <div
      className={`no-drag animate-slide-up absolute inset-0 z-30 flex flex-col p-3.5 backdrop-blur-2xl ${
        resolvedDark ? 'bg-[#191B22]/92 text-slate-100' : 'bg-[#F8F9FB]/92 text-[#19191B]'
      }`}
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-current/10 shrink-0">
        <button
          onClick={() => void handleBack()}
          className="flex items-center gap-1 text-xs font-medium text-mi-orange hover:opacity-80 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-[11px] opacity-50">{saveHint}</span>
          <button
            onClick={insertCheckboxLine}
            title="插入清单复选框 (- [ ] )"
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 hover:bg-current/10 transition cursor-pointer"
          >
            <ListTodo className="w-3.5 h-3.5" />
          </button>
          {currentId && (
            <button
              onClick={() => void deleteNote(currentId)}
              title="删除此笔记"
              className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:text-red-500 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {existing?.hasRichMedia && existing?.cloudId && (
        <div className="mt-2 px-2.5 py-2 rounded-xl bg-mi-orange/15 text-mi-orange text-[11px] flex items-center justify-between gap-2 shrink-0">
          <span>含图片/语音附件，已启用只读保护防丢失</span>
          <button
            onClick={() => void openOfficialCloud(existing.cloudId)}
            className="flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
          >
            <span>原版打开</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}

      <input
        type="text"
        value={title}
        readOnly={Boolean(existing?.hasRichMedia && existing?.cloudId)}
        onChange={(e) => {
          setTitle(e.target.value)
          setDirtyLocal(true)
        }}
        placeholder="输入标题..."
        className="w-full bg-transparent text-sm font-semibold outline-none pt-2.5 pb-1.5 border-b border-current/10 placeholder:opacity-40"
      />

      <textarea
        ref={textareaRef}
        value={content}
        readOnly={Boolean(existing?.hasRichMedia && existing?.cloudId)}
        onChange={(e) => {
          setContent(e.target.value)
          setDirtyLocal(true)
        }}
        placeholder="记下想法，支持 - [ ] 清单语法与小米手机双向同步..."
        className="flex-1 w-full bg-transparent text-xs leading-relaxed outline-none pt-2.5 resize-none hyper-scroll placeholder:opacity-40"
      />
    </div>
  )
}
