import React from 'react'
import { Pin, Plus, Trash2 } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  return `${d.getMonth() + 1}-${d.getDate()}`
}

export const NoteView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const selectedFolderId = useAppStore((s) => s.selectedFolderId)
  const setSelectedFolderId = useAppStore((s) => s.setSelectedFolderId)
  const setEditingNoteId = useAppStore((s) => s.setEditingNoteId)
  const togglePinNote = useAppStore((s) => s.togglePinNote)
  const deleteNote = useAppStore((s) => s.deleteNote)

  if (!snapshot) return null
  const { notes, folders, resolvedDark } = snapshot

  const q = searchQuery.trim().toLowerCase()
  const filtered = notes.filter((n) => {
    if (selectedFolderId !== 'all' && n.folderId !== selectedFolderId) return false
    if (!q) return true
    return n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
  })

  const cardSurface = resolvedDark
    ? 'bg-white/[0.045] hover:bg-white/[0.085] border-white/[0.055]'
    : 'bg-white/50 hover:bg-white/78 border-black/[0.045] shadow-[0_1px_2px_rgba(0,0,0,0.02)]'

  return (
    <div className="flex-1 flex flex-col min-h-0 px-3.5 pb-3.5">
      {folders.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto hyper-scroll pb-2 shrink-0">
          <button
            onClick={() => setSelectedFolderId('all')}
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 transition cursor-pointer ${
              selectedFolderId === 'all'
                ? 'bg-mi-orange text-white'
                : resolvedDark
                  ? 'bg-white/[0.06] opacity-70 hover:opacity-100'
                  : 'bg-black/[0.05] opacity-70 hover:opacity-100'
            }`}
          >
            全部
          </button>
          {folders.map((f) => (
            <button
              key={f.id}
              onClick={() => setSelectedFolderId(f.id)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 transition cursor-pointer ${
                selectedFolderId === f.id
                  ? 'bg-mi-orange text-white'
                  : resolvedDark
                    ? 'bg-white/[0.06] opacity-70 hover:opacity-100'
                    : 'bg-black/[0.05] opacity-70 hover:opacity-100'
              }`}
            >
              {f.subject}
            </button>
          ))}
        </div>
      )}

      <div className="flex-1 overflow-y-auto hyper-scroll space-y-2 pr-0.5">
        {filtered.length === 0 ? (
          <div className="h-36 flex flex-col items-center justify-center text-center opacity-50 text-xs space-y-1">
            <span>暂无匹配的云笔记</span>
            <span>点击下方按钮随手新建一篇</span>
          </div>
        ) : null}

        {filtered.map((note) => (
          <div
            key={note.id}
            onClick={() => setEditingNoteId(note.id)}
            className={`group relative p-3 rounded-xl border transition cursor-pointer space-y-1 ${cardSurface}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {note.pinned && <Pin className="w-3 h-3 text-mi-orange shrink-0" />}
                <span className="text-xs font-semibold truncate">{note.title}</span>
                {note.hasRichMedia && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-mi-orange/15 text-mi-orange shrink-0">
                    富媒体
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[11px] opacity-45 group-hover:hidden">
                  {formatRelativeTime(note.updatedAt)}
                </span>
                <div className="hidden group-hover:flex items-center gap-0.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      void togglePinNote(note.id)
                    }}
                    title={note.pinned ? '取消置顶' : '置顶笔记'}
                    className={`p-1 rounded hover:bg-black/10 transition cursor-pointer ${
                      note.pinned ? 'text-mi-orange' : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      void deleteNote(note.id)
                    }}
                    title="移入云端回收站"
                    className="p-1 rounded opacity-60 hover:opacity-100 hover:text-red-500 transition cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <p className="text-xs opacity-65 line-clamp-2 leading-relaxed whitespace-pre-line">
              {note.snippet || '空笔记'}
            </p>
          </div>
        ))}
      </div>

      <button
        onClick={() => setEditingNoteId('new')}
        className="mt-2.5 w-full py-2 rounded-xl bg-mi-orange hover:bg-mi-orangeHover text-white text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
      >
        <Plus className="w-4 h-4" />
        <span>新建云笔记</span>
      </button>
    </div>
  )
}
