import React, { useEffect, useRef, useState } from 'react'
import { CornerDownLeft, Sparkles } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

export const QuickCaptureView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const init = useAppStore((s) => s.init)
  const addTodo = useAppStore((s) => s.addTodo)
  const saveNote = useAppStore((s) => s.saveNote)

  const [captureType, setCaptureType] = useState<'todo' | 'note'>('todo')
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void init()
    const off = window.minote.onQuickFocus(() => {
      setTimeout(() => inputRef.current?.focus(), 30)
    })
    setTimeout(() => inputRef.current?.focus(), 50)
    return off
  }, [])

  const resolvedDark = snapshot?.resolvedDark ?? false

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const val = text.trim()
    if (!val) return
    setText('')
    if (captureType === 'todo') {
      await addTodo(val, '随手记')
    } else {
      await saveNote({ title: val.slice(0, 24), content: val })
    }
    await window.minote.hideQuickCapture()
  }

  return (
    <div
      style={{
        backgroundColor: resolvedDark ? 'rgba(22, 24, 30, 0.58)' : 'rgba(248, 249, 252, 0.62)',
        color: resolvedDark ? '#F3F4F6' : '#19191B'
      }}
      className={`acrylic-grain w-full h-full px-4 py-3 flex flex-col justify-between overflow-hidden ${
        resolvedDark ? 'glass-hairline-dark' : 'glass-hairline-light'
      }`}
    >
      <div className="relative z-10 drag-region flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-mi-orange" />
          <span className="font-semibold">MiNote 极速随手记</span>
          <span className="text-[11px] opacity-50">(Tab 切换 · Esc 关闭)</span>
        </div>
        <div className="no-drag flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCaptureType('todo')}
            className={`px-2 py-0.5 rounded-md font-medium transition cursor-pointer ${
              captureType === 'todo' ? 'bg-mi-orange text-white' : 'opacity-60 hover:opacity-100'
            }`}
          >
            记待办
          </button>
          <button
            type="button"
            onClick={() => setCaptureType('note')}
            className={`px-2 py-0.5 rounded-md font-medium transition cursor-pointer ${
              captureType === 'note' ? 'bg-mi-orange text-white' : 'opacity-60 hover:opacity-100'
            }`}
          >
            记笔记
          </button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="relative z-10 no-drag flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault()
              setCaptureType((prev) => (prev === 'todo' ? 'note' : 'todo'))
            } else if (e.key === 'Escape') {
              void window.minote.hideQuickCapture()
            }
          }}
          placeholder={
            captureType === 'todo'
              ? '输入待办事项，回车直接同步至手机小米待办...'
              : '输入灵感笔记内容，回车即刻保存...'
          }
          className={`flex-1 px-3 py-2 rounded-xl text-xs outline-none border transition focus:border-mi-orange ${
            resolvedDark ? 'bg-black/25 border-white/10' : 'bg-white/70 border-black/[0.07]'
          }`}
        />
        <button
          type="submit"
          className="px-3.5 py-2 rounded-xl bg-mi-orange hover:bg-mi-orangeHover text-white text-xs font-medium flex items-center gap-1 transition cursor-pointer shrink-0"
        >
          <span>保存</span>
          <CornerDownLeft className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  )
}
