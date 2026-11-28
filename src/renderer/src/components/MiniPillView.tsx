import React from 'react'
import { Check, Maximize2 } from 'lucide-react'
import { useAppStore } from '../store/useAppStore'

export const MiniPillView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const toggleTodo = useAppStore((s) => s.toggleTodo)
  const setMode = useAppStore((s) => s.setMode)

  if (!snapshot) return null
  const { todos, settings, resolvedDark, auth } = snapshot
  const pending = todos.filter((t) => !t.done)
  const topTodo = pending[0]
  const t = Math.max(0, Math.min(1, (settings.opacity - 25) / 75))
  const alpha = resolvedDark ? 0.18 + t * 0.72 : 0.14 + t * 0.78

  const surfaceStyle: React.CSSProperties = {
    backgroundColor: resolvedDark ? `rgba(22, 24, 29, ${alpha.toFixed(2)})` : `rgba(246, 247, 250, ${alpha.toFixed(2)})`,
    color: resolvedDark ? '#F3F4F6' : '#19191B'
  }

  return (
    <div
      style={surfaceStyle}
      onDoubleClick={() => void setMode('widget', 'none')}
      className={`acrylic-grain drag-region w-full h-full px-3.5 flex items-center justify-between gap-2.5 overflow-hidden ${
        resolvedDark ? 'glass-hairline-dark' : 'glass-hairline-light'
      }`}
    >
      <button
        onClick={() => topTodo && void toggleTodo(topTodo.id)}
        disabled={!topTodo}
        title={topTodo ? '点击完成当前待办' : '已全部完成'}
        className={`no-drag relative z-10 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition cursor-pointer ${
          topTodo
            ? 'border-mi-orange hover:bg-mi-orange/20'
            : 'bg-emerald-500 border-emerald-500 text-white'
        }`}
      >
        {topTodo ? (
          <span className="w-2 h-2 rounded-full bg-mi-orange" />
        ) : (
          <Check className="w-3 h-3 stroke-[3]" />
        )}
      </button>

      <div className="relative z-10 flex-1 min-w-0">
        <div className="text-xs font-semibold truncate">
          {topTodo ? topTodo.text : '今日待办已全部完成'}
        </div>
        <div className="text-[10px] opacity-60 truncate">
          剩余 {pending.length} 项待办 · {auth.loggedIn ? '小米云同步' : '未验证/离线'}
        </div>
      </div>

      <button
        onClick={() => void setMode('widget', 'none')}
        title="展开完整便签挂件"
        className="no-drag relative z-10 p-1.5 rounded-lg bg-mi-orange/15 text-mi-orange hover:bg-mi-orange hover:text-white transition cursor-pointer shrink-0"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
