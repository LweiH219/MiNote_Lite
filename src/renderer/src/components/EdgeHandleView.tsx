import React, { useRef } from 'react'
import { DockSide } from '@shared/types'

interface EdgeHandleViewProps {
  dockSide: DockSide
  cooldownUntil: number
  onDragActiveChange: (dragging: boolean) => void
}

export const EdgeHandleView: React.FC<EdgeHandleViewProps> = ({
  dockSide,
  cooldownUntil,
  onDragActiveChange
}) => {
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null)
  const dragOriginRef = useRef<{ startX: number; startY: number } | null>(null)

  const clearHoverTimer = (): void => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  const scheduleHoverOpen = (): void => {
    if (dragOriginRef.current) return
    if (Date.now() < cooldownUntil) return
    if (hoverTimerRef.current) return

    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null
      if (!dragOriginRef.current && Date.now() >= cooldownUntil) {
        void window.minote.setEdgePeek(true)
      }
    }, 180)
  }

  const handlePointerLeave = (): void => {
    clearHoverTimer()
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    clearHoverTimer()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragOriginRef.current = { startX: e.screenX, startY: e.screenY }
    onDragActiveChange(true)
    void window.minote.edgeDragStart()
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (dragOriginRef.current) {
      const dx = e.screenX - dragOriginRef.current.startX
      const dy = e.screenY - dragOriginRef.current.startY
      window.minote.edgeDragMove(dx, dy)
      return
    }
    scheduleHoverOpen()
  }

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragOriginRef.current) return
    const dx = e.screenX - dragOriginRef.current.startX
    const dy = e.screenY - dragOriginRef.current.startY
    dragOriginRef.current = null
    onDragActiveChange(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    void window.minote.edgeDragEnd(dx, dy)
  }

  const stripPositionClass =
    dockSide === 'left'
      ? 'right-0 top-0 bottom-0 w-[7px] flex-col'
      : dockSide === 'top'
        ? 'left-0 right-0 bottom-0 h-[7px] flex-row'
        : 'left-0 top-0 bottom-0 w-[7px] flex-col'

  const pillClass =
    dockSide === 'left'
      ? 'w-[4px] h-12 rounded-l-full'
      : dockSide === 'top'
        ? 'h-[4px] w-14 rounded-t-full'
        : 'w-[4px] h-12 rounded-r-full'

  return (
    <div
      onPointerEnter={scheduleHoverOpen}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointerDrag}
      onPointerCancel={finishPointerDrag}
      title="悬停自动滑出 · 按住可沿边缘拖动或拖出屏幕"
      className={`no-drag absolute z-50 flex items-center justify-center cursor-grab active:cursor-grabbing ${stripPositionClass}`}
    >
      <div
        className={`bg-mi-orange/95 shadow-[0_0_6px_rgba(255,105,0,0.45)] flex items-center justify-center ${pillClass}`}
      >
        <span
          className={`rounded-full bg-white/90 ${
            dockSide === 'top' ? 'w-5 h-[1.5px]' : 'w-[1.5px] h-5'
          }`}
        />
      </div>
    </div>
  )
}
