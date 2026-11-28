import React, { useEffect } from 'react'
import { useAppStore } from '../store/useAppStore'

export const EdgeHandleView: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot)
  const init = useAppStore((s) => s.init)
  const setMode = useAppStore((s) => s.setMode)

  useEffect(() => {
    void init()
  }, [])

  const dock = snapshot?.settings.dockSide || 'right'

  const alignClass =
    dock === 'left'
      ? 'items-center justify-start'
      : dock === 'top'
        ? 'items-start justify-center'
        : 'items-center justify-end'

  const pillShapeClass =
    dock === 'left'
      ? 'w-[6px] h-24 rounded-r-full'
      : dock === 'top'
        ? 'h-[6px] w-24 rounded-b-full'
        : 'w-[6px] h-24 rounded-l-full'

  return (
    <div
      onDoubleClick={() => void setMode('widget', 'none')}
      title="悬停自动展开 · 按住可上下拖动或拖出边缘"
      className={`drag-region w-full h-full flex ${alignClass} bg-transparent`}
    >
      <div
        className={`bg-mi-orange/90 shadow-[0_0_8px_rgba(255,105,0,0.4)] flex items-center justify-center ${pillShapeClass}`}
      >
        <span
          className={`rounded-full bg-white/85 ${
            dock === 'top' ? 'w-8 h-[2px]' : 'w-[2px] h-8'
          }`}
        />
      </div>
    </div>
  )
}
