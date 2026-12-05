export type WindowMode = 'widget' | 'mini' | 'edge'
export type DockSide = 'none' | 'left' | 'right' | 'top'
export type ThemePreference = 'system' | 'light' | 'dark'
export type RemindRepeatType = 0 | 1 | 2 | 3 | 7 | 8

export interface SubTodoItem {
  content: string
  isFinish: boolean
}

export interface TodoReminderInput {
  remindTime: number | null
  remindRepeatType?: RemindRepeatType
}

export interface AddTodoPayload {
  text: string
  tag?: string
  remindTime?: number
  remindRepeatType?: RemindRepeatType
  subTodos?: SubTodoItem[]
}

export interface TodoItem {
  id: string
  cloudId?: string
  eTag?: string
  syncId?: string
  customSortId?: number
  manualSortOrder?: number
  text: string
  subTodos?: SubTodoItem[]
  done: boolean
  remindTime?: number
  remindRepeatType?: RemindRepeatType
  rawEntity?: Record<string, unknown>
  tag?: string
  dirty?: boolean
  createdAt: number
  updatedAt: number
}

export interface NoteFolder {
  id: string
  subject: string
}

export interface NoteItem {
  id: string
  cloudId?: string
  cloudTag?: string
  folderId: string
  title: string
  content: string
  rawXml?: string
  snippet: string
  colorId: number
  pinned?: boolean
  hasRichMedia?: boolean
  dirty?: boolean
  deleted?: boolean
  createdAt: number
  updatedAt: number
}

export interface SyncStatus {
  status: 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
  lastSyncAt: number | null
  pendingCount: number
  message?: string
}

export interface AuthState {
  loggedIn: boolean
  needsVerify?: boolean
  userId: string | null
  baseOrigin: string
}

export interface WidgetSettings {
  pinned: boolean
  opacity: number
  smartHoverOpaque: boolean
  theme: ThemePreference
  autoEdgeSnap: boolean
  autoStart: boolean
  syncIntervalSec: number
  shortcutToggleWidget: string
  shortcutQuickCapture: string
  mode: WindowMode
  dockSide: DockSide
}

export interface EdgeTuckPayload {
  tucked: boolean
  cooldownMs?: number
}

export interface UpdateInfo {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'up-to-date'
    | 'downloading'
    | 'downloaded'
    | 'error'
  currentVersion: string
  latestVersion: string | null
  hasUpdate: boolean
  isPortable?: boolean
  downloadPercent?: number | null
  bytesPerSecond?: number | null
  transferredBytes?: number | null
  totalBytes?: number | null
  releaseUrl: string
  downloadUrl: string | null
  publishedAt: string | null
  releaseNotes: string | null
  checkedAt: number | null
  errorMessage?: string
}

export interface AppSnapshot {
  appVersion: string
  edgeTucked?: boolean
  update?: UpdateInfo
  todos: TodoItem[]
  notes: NoteItem[]
  folders: NoteFolder[]
  auth: AuthState
  sync: SyncStatus
  settings: WidgetSettings
  resolvedDark: boolean
}

export interface SaveNotePayload {
  id?: string
  title: string
  content: string
  folderId?: string
  pinned?: boolean
}

export interface MiNoteBridgeAPI {
  getSnapshot: () => Promise<AppSnapshot>
  onStateChanged: (callback: (snapshot: AppSnapshot) => void) => () => void
  onEdgeTuckChanged: (callback: (payload: EdgeTuckPayload) => void) => () => void

  addTodo: (payload: string | AddTodoPayload, tag?: string) => Promise<AppSnapshot>
  toggleTodo: (id: string) => Promise<AppSnapshot>
  reorderTodos: (ids: string[]) => Promise<AppSnapshot>
  updateTodo: (id: string, text: string) => Promise<AppSnapshot>
  setTodoReminder: (id: string, reminder: TodoReminderInput) => Promise<AppSnapshot>
  addSubTodo: (todoId: string, content: string) => Promise<AppSnapshot>
  toggleSubTodo: (todoId: string, subIndex: number) => Promise<AppSnapshot>
  updateSubTodo: (todoId: string, subIndex: number, content: string) => Promise<AppSnapshot>
  deleteSubTodo: (todoId: string, subIndex: number) => Promise<AppSnapshot>
  deleteTodo: (id: string) => Promise<AppSnapshot>
  clearCompletedTodos: () => Promise<AppSnapshot>

  saveNote: (payload: SaveNotePayload) => Promise<{ snapshot: AppSnapshot; saved: NoteItem }>
  ensureNoteDetail: (id: string) => Promise<AppSnapshot>
  deleteNote: (id: string) => Promise<AppSnapshot>
  togglePinNote: (id: string) => Promise<AppSnapshot>

  openLogin: () => Promise<AppSnapshot>
  logout: () => Promise<AppSnapshot>
  syncNow: () => Promise<AppSnapshot>
  openOfficialCloud: (noteId?: string) => Promise<void>
  checkForUpdates: () => Promise<UpdateInfo>
  startUpdateDownload: () => Promise<UpdateInfo>
  quitAndInstallUpdate: () => Promise<void>
  openExternalUrl: (url: string) => Promise<void>

  updateSettings: (partial: Partial<WidgetSettings>) => Promise<AppSnapshot>
  setMode: (mode: WindowMode, dockSide?: DockSide) => Promise<AppSnapshot>
  setEdgePeek: (open: boolean) => Promise<void>
  edgeDragStart: () => Promise<void>
  edgeDragMove: (dx: number, dy: number) => void
  edgeDragEnd: (dx: number, dy: number) => Promise<void>
  hideMainWindow: () => Promise<void>
  hideQuickCapture: () => Promise<void>
}
