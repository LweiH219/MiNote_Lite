import { create } from 'zustand'
import {
  AddTodoPayload,
  AppSnapshot,
  DockSide,
  SaveNotePayload,
  TodoReminderInput,
  UpdateInfo,
  WidgetSettings,
  WindowMode
} from '@shared/types'

interface UIStore {
  snapshot: AppSnapshot | null
  activeTab: 'todo' | 'note'
  searchQuery: string
  selectedFolderId: string
  editingNoteId: string | 'new' | null
  showOpacityPopover: boolean
  showSettings: boolean
  isHovered: boolean
  loginLoading: boolean

  init: () => Promise<void>
  setActiveTab: (tab: 'todo' | 'note') => void
  setSearchQuery: (q: string) => void
  setSelectedFolderId: (id: string) => void
  setEditingNoteId: (id: string | 'new' | null) => void
  setShowOpacityPopover: (v: boolean) => void
  setShowSettings: (v: boolean) => void
  setIsHovered: (v: boolean) => void

  addTodo: (payload: string | AddTodoPayload, tag?: string) => Promise<void>
  toggleTodo: (id: string) => Promise<void>
  reorderTodos: (ids: string[]) => Promise<void>
  updateTodo: (id: string, text: string) => Promise<void>
  setTodoReminder: (id: string, reminder: TodoReminderInput) => Promise<void>
  addSubTodo: (todoId: string, content: string) => Promise<void>
  toggleSubTodo: (todoId: string, subIndex: number) => Promise<void>
  updateSubTodo: (todoId: string, subIndex: number, content: string) => Promise<void>
  deleteSubTodo: (todoId: string, subIndex: number) => Promise<void>
  deleteTodo: (id: string) => Promise<void>
  clearCompletedTodos: () => Promise<void>

  saveNote: (payload: SaveNotePayload) => Promise<string>
  ensureNoteDetail: (id: string) => Promise<void>
  deleteNote: (id: string) => Promise<void>
  togglePinNote: (id: string) => Promise<void>

  openLogin: () => Promise<void>
  logout: () => Promise<void>
  syncNow: () => Promise<void>
  openOfficialCloud: (noteId?: string) => Promise<void>
  checkForUpdates: () => Promise<UpdateInfo>
  startUpdateDownload: () => Promise<UpdateInfo>
  quitAndInstallUpdate: () => Promise<void>
  openExternalUrl: (url: string) => Promise<void>

  updateSettings: (partial: Partial<WidgetSettings>) => Promise<void>
  setMode: (mode: WindowMode, dockSide?: DockSide) => Promise<void>
}

function mergeSnapshot(prev: AppSnapshot | null, next: AppSnapshot): AppSnapshot {
  return {
    ...next,
    edgeTucked: next.edgeTucked ?? prev?.edgeTucked,
    update: next.update ?? prev?.update
  }
}

export const useAppStore = create<UIStore>((set) => ({
  snapshot: null,
  activeTab: 'todo',
  searchQuery: '',
  selectedFolderId: 'all',
  editingNoteId: null,
  showOpacityPopover: false,
  showSettings: false,
  isHovered: true,
  loginLoading: false,

  init: async () => {
    const initial = await window.minote.getSnapshot()
    set({ snapshot: initial })
    window.minote.onStateChanged((next) => {
      set((s) => ({ snapshot: mergeSnapshot(s.snapshot, next) }))
    })
  },

  setActiveTab: (activeTab) => set({ activeTab, showOpacityPopover: false }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSelectedFolderId: (selectedFolderId) => set({ selectedFolderId }),
  setEditingNoteId: (editingNoteId) => set({ editingNoteId, showOpacityPopover: false }),
  setShowOpacityPopover: (showOpacityPopover) => set({ showOpacityPopover }),
  setShowSettings: (showSettings) => set({ showSettings, showOpacityPopover: false }),
  setIsHovered: (isHovered) => set({ isHovered }),

  addTodo: async (payload, tag) => {
    const snap = await window.minote.addTodo(payload, tag)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  toggleTodo: async (id) => {
    const snap = await window.minote.toggleTodo(id)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  reorderTodos: async (ids) => {
    const snap = await window.minote.reorderTodos(ids)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  updateTodo: async (id, text) => {
    const snap = await window.minote.updateTodo(id, text)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  setTodoReminder: async (id, reminder) => {
    const snap = await window.minote.setTodoReminder(id, reminder)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  addSubTodo: async (todoId, content) => {
    const snap = await window.minote.addSubTodo(todoId, content)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  toggleSubTodo: async (todoId, subIndex) => {
    const snap = await window.minote.toggleSubTodo(todoId, subIndex)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  updateSubTodo: async (todoId, subIndex, content) => {
    const snap = await window.minote.updateSubTodo(todoId, subIndex, content)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  deleteSubTodo: async (todoId, subIndex) => {
    const snap = await window.minote.deleteSubTodo(todoId, subIndex)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  deleteTodo: async (id) => {
    const snap = await window.minote.deleteTodo(id)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  clearCompletedTodos: async () => {
    const snap = await window.minote.clearCompletedTodos()
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },

  saveNote: async (payload) => {
    const { snapshot, saved } = await window.minote.saveNote(payload)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snapshot) }))
    return saved.id
  },
  ensureNoteDetail: async (id) => {
    const snap = await window.minote.ensureNoteDetail(id)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  deleteNote: async (id) => {
    const snap = await window.minote.deleteNote(id)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap), editingNoteId: null }))
  },
  togglePinNote: async (id) => {
    const snap = await window.minote.togglePinNote(id)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },

  openLogin: async () => {
    set({ loginLoading: true })
    try {
      const snap = await window.minote.openLogin()
      set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
    } finally {
      set({ loginLoading: false })
    }
  },
  logout: async () => {
    const snap = await window.minote.logout()
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  syncNow: async () => {
    const snap = await window.minote.syncNow()
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  openOfficialCloud: async (noteId) => {
    await window.minote.openOfficialCloud(noteId)
  },
  checkForUpdates: async () => {
    const update = await window.minote.checkForUpdates()
    set((s) => ({
      snapshot: s.snapshot ? { ...s.snapshot, update } : s.snapshot
    }))
    return update
  },
  startUpdateDownload: async () => {
    const update = await window.minote.startUpdateDownload()
    set((s) => ({
      snapshot: s.snapshot ? { ...s.snapshot, update } : s.snapshot
    }))
    return update
  },
  quitAndInstallUpdate: async () => {
    await window.minote.quitAndInstallUpdate()
  },
  openExternalUrl: async (url) => {
    await window.minote.openExternalUrl(url)
  },

  updateSettings: async (partial) => {
    const snap = await window.minote.updateSettings(partial)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap) }))
  },
  setMode: async (mode, dockSide) => {
    const snap = await window.minote.setMode(mode, dockSide)
    set((s) => ({ snapshot: mergeSnapshot(s.snapshot, snap), showOpacityPopover: false }))
  }
}))
