import { contextBridge, ipcRenderer } from 'electron'
import {
  AppSnapshot,
  DockSide,
  EdgeTuckPayload,
  MiNoteBridgeAPI,
  SaveNotePayload,
  WidgetSettings,
  WindowMode
} from '@shared/types'

const api: MiNoteBridgeAPI & { onQuickFocus: (cb: () => void) => () => void } = {
  getSnapshot: () => ipcRenderer.invoke('app:get-snapshot'),

  onStateChanged: (callback: (snapshot: AppSnapshot) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: AppSnapshot): void => {
      callback(snapshot)
    }
    ipcRenderer.on('state:changed', handler)
    return () => {
      ipcRenderer.removeListener('state:changed', handler)
    }
  },

  onEdgeTuckChanged: (callback: (payload: EdgeTuckPayload) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: EdgeTuckPayload): void => {
      callback(payload)
    }
    ipcRenderer.on('edge:tuck-changed', handler)
    return () => {
      ipcRenderer.removeListener('edge:tuck-changed', handler)
    }
  },

  onQuickFocus: (cb: () => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('quick:focus', handler)
    return () => ipcRenderer.removeListener('quick:focus', handler)
  },

  addTodo: (text: string, tag?: string) => ipcRenderer.invoke('todo:add', text, tag),
  toggleTodo: (id: string) => ipcRenderer.invoke('todo:toggle', id),
  updateTodo: (id: string, text: string) => ipcRenderer.invoke('todo:update', id, text),
  deleteTodo: (id: string) => ipcRenderer.invoke('todo:delete', id),
  clearCompletedTodos: () => ipcRenderer.invoke('todo:clear-completed'),

  saveNote: (payload: SaveNotePayload) => ipcRenderer.invoke('note:save', payload),
  deleteNote: (id: string) => ipcRenderer.invoke('note:delete', id),
  togglePinNote: (id: string) => ipcRenderer.invoke('note:toggle-pin', id),

  openLogin: () => ipcRenderer.invoke('cloud:open-login'),
  logout: () => ipcRenderer.invoke('cloud:logout'),
  syncNow: () => ipcRenderer.invoke('cloud:sync-now'),
  openOfficialCloud: (noteId?: string) => ipcRenderer.invoke('cloud:open-official', noteId),

  updateSettings: (partial: Partial<WidgetSettings>) =>
    ipcRenderer.invoke('settings:update', partial),
  setMode: (mode: WindowMode, dockSide?: DockSide) =>
    ipcRenderer.invoke('window:set-mode', mode, dockSide),
  setEdgePeek: (open: boolean) => ipcRenderer.invoke('window:set-edge-peek', open),
  edgeDragStart: () => ipcRenderer.invoke('edge:drag-start'),
  edgeDragMove: (dx: number, dy: number) => ipcRenderer.send('edge:drag-move', dx, dy),
  edgeDragEnd: (dx: number, dy: number) => ipcRenderer.invoke('edge:drag-end', dx, dy),
  hideMainWindow: () => ipcRenderer.invoke('window:hide-main'),
  hideQuickCapture: () => ipcRenderer.invoke('window:hide-quick')
}

contextBridge.exposeInMainWorld('minote', api)
