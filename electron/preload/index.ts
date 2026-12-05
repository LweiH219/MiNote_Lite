import { contextBridge, ipcRenderer } from 'electron'
import {
  AddTodoPayload,
  AppSnapshot,
  DockSide,
  EdgeTuckPayload,
  MiNoteBridgeAPI,
  SaveNotePayload,
  TodoReminderInput,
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

  addTodo: (payload: string | AddTodoPayload, tag?: string) =>
    ipcRenderer.invoke('todo:add', payload, tag),
  toggleTodo: (id: string) => ipcRenderer.invoke('todo:toggle', id),
  reorderTodos: (ids: string[]) => ipcRenderer.invoke('todo:reorder', ids),
  updateTodo: (id: string, text: string) => ipcRenderer.invoke('todo:update', id, text),
  setTodoReminder: (id: string, reminder: TodoReminderInput) =>
    ipcRenderer.invoke('todo:set-reminder', id, reminder),
  addSubTodo: (todoId: string, content: string) =>
    ipcRenderer.invoke('todo:add-sub', todoId, content),
  toggleSubTodo: (todoId: string, subIndex: number) =>
    ipcRenderer.invoke('todo:toggle-sub', todoId, subIndex),
  updateSubTodo: (todoId: string, subIndex: number, content: string) =>
    ipcRenderer.invoke('todo:update-sub', todoId, subIndex, content),
  deleteSubTodo: (todoId: string, subIndex: number) =>
    ipcRenderer.invoke('todo:delete-sub', todoId, subIndex),
  deleteTodo: (id: string) => ipcRenderer.invoke('todo:delete', id),
  clearCompletedTodos: () => ipcRenderer.invoke('todo:clear-completed'),

  saveNote: (payload: SaveNotePayload) => ipcRenderer.invoke('note:save', payload),
  ensureNoteDetail: (id: string) => ipcRenderer.invoke('note:ensure-detail', id),
  deleteNote: (id: string) => ipcRenderer.invoke('note:delete', id),
  togglePinNote: (id: string) => ipcRenderer.invoke('note:toggle-pin', id),

  openLogin: () => ipcRenderer.invoke('cloud:open-login'),
  logout: () => ipcRenderer.invoke('cloud:logout'),
  syncNow: () => ipcRenderer.invoke('cloud:sync-now'),
  openOfficialCloud: (noteId?: string) => ipcRenderer.invoke('cloud:open-official', noteId),
  checkForUpdates: () => ipcRenderer.invoke('app:check-update'),
  startUpdateDownload: () => ipcRenderer.invoke('app:download-update'),
  quitAndInstallUpdate: () => ipcRenderer.invoke('app:install-update'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:open-external', url),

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
