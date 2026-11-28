import { create } from 'zustand'
import {
  AppSnapshot,
  DockSide,
  SaveNotePayload,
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

  addTodo: (text: string, tag?: string) => Promise<void>
  toggleTodo: (id: string) => Promise<void>
  updateTodo: (id: string, text: string) => Promise<void>
  deleteTodo: (id: string) => Promise<void>
  clearCompletedTodos: () => Promise<void>

  saveNote: (payload: SaveNotePayload) => Promise<string>
  deleteNote: (id: string) => Promise<void>
  togglePinNote: (id: string) => Promise<void>

  openLogin: () => Promise<void>
  logout: () => Promise<void>
  syncNow: () => Promise<void>
  openOfficialCloud: (noteId?: string) => Promise<void>

  updateSettings: (partial: Partial<WidgetSettings>) => Promise<void>
  setMode: (mode: WindowMode, dockSide?: DockSide) => Promise<void>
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
      set({ snapshot: next })
    })
  },

  setActiveTab: (activeTab) => set({ activeTab, showOpacityPopover: false }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSelectedFolderId: (selectedFolderId) => set({ selectedFolderId }),
  setEditingNoteId: (editingNoteId) => set({ editingNoteId, showOpacityPopover: false }),
  setShowOpacityPopover: (showOpacityPopover) => set({ showOpacityPopover }),
  setShowSettings: (showSettings) => set({ showSettings, showOpacityPopover: false }),
  setIsHovered: (isHovered) => set({ isHovered }),

  addTodo: async (text, tag) => {
    const snap = await window.minote.addTodo(text, tag)
    set({ snapshot: snap })
  },
  toggleTodo: async (id) => {
    const snap = await window.minote.toggleTodo(id)
    set({ snapshot: snap })
  },
  updateTodo: async (id, text) => {
    const snap = await window.minote.updateTodo(id, text)
    set({ snapshot: snap })
  },
  deleteTodo: async (id) => {
    const snap = await window.minote.deleteTodo(id)
    set({ snapshot: snap })
  },
  clearCompletedTodos: async () => {
    const snap = await window.minote.clearCompletedTodos()
    set({ snapshot: snap })
  },

  saveNote: async (payload) => {
    const { snapshot, saved } = await window.minote.saveNote(payload)
    set({ snapshot })
    return saved.id
  },
  deleteNote: async (id) => {
    const snap = await window.minote.deleteNote(id)
    set({ snapshot: snap, editingNoteId: null })
  },
  togglePinNote: async (id) => {
    const snap = await window.minote.togglePinNote(id)
    set({ snapshot: snap })
  },

  openLogin: async () => {
    set({ loginLoading: true })
    try {
      const snap = await window.minote.openLogin()
      set({ snapshot: snap })
    } finally {
      set({ loginLoading: false })
    }
  },
  logout: async () => {
    const snap = await window.minote.logout()
    set({ snapshot: snap })
  },
  syncNow: async () => {
    const snap = await window.minote.syncNow()
    set({ snapshot: snap })
  },
  openOfficialCloud: async (noteId) => {
    await window.minote.openOfficialCloud(noteId)
  },

  updateSettings: async (partial) => {
    const snap = await window.minote.updateSettings(partial)
    set({ snapshot: snap })
  },
  setMode: async (mode, dockSide) => {
    const snap = await window.minote.setMode(mode, dockSide)
    set({ snapshot: snap, showOpacityPopover: false })
  }
}))
