import { app, nativeTheme } from 'electron'
import { existsSync, mkdirSync, promises as fsPromises, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import {
  AppSnapshot,
  AuthState,
  NoteFolder,
  NoteItem,
  SaveNotePayload,
  SyncStatus,
  TodoItem,
  WidgetSettings
} from '@shared/types'
import { MiCloudAuthManager } from './authManager'
import { CloudNoteSummary, CloudTodoParsed, MiCloudApiClient } from './apiClient'
import { serializePlainToMiNoteXml } from './xmlParser'

interface PersistedData {
  todos: TodoItem[]
  deletedCloudTodos: Array<{ cloudId: number; eTag: number }>
  todoOrders: number[]
  notes: NoteItem[]
  deletedCloudNotes: Array<{ cloudId: string; cloudTag: string }>
  folders: NoteFolder[]
  settings: WidgetSettings
  baseOrigin: string
  lastSyncAt: number | null
}

const DEFAULT_SETTINGS: WidgetSettings = {
  pinned: true,
  opacity: 76,
  smartHoverOpaque: false,
  theme: 'system',
  autoEdgeSnap: true,
  autoStart: false,
  syncIntervalSec: 60,
  shortcutToggleWidget: 'Alt+M',
  shortcutQuickCapture: 'Alt+S',
  mode: 'widget',
  dockSide: 'none'
}

function createSeedData(): Pick<PersistedData, 'todos' | 'notes'> {
  const now = Date.now()
  return {
    todos: [
      {
        id: 'seed_todo_1',
        text: '点击右上角「米ID」扫码登录，同步小米手机待办',
        done: false,
        tag: '引导',
        createdAt: now - 3000,
        updatedAt: now - 3000
      },
      {
        id: 'seed_todo_2',
        text: '按下 Alt + S 随时呼出全局极速随手记',
        done: false,
        tag: '快捷键',
        createdAt: now - 2000,
        updatedAt: now - 2000
      }
    ],
    notes: [
      {
        id: 'seed_note_1',
        folderId: '0',
        title: '欢迎使用 MiNote Lite 桌面便签',
        content:
          '轻量级小米云服务桌面插件：\n- 顶部水滴图标可无级调节亚克力磨砂浓度与深浅色\n- 登录小米账号后，待办事项与云笔记将与手机端双向同步',
        snippet: '轻量级小米云服务桌面插件：顶部水滴图标可无级调节亚克力磨砂浓度...',
        colorId: 0,
        pinned: true,
        dirty: false,
        createdAt: now - 5000,
        updatedAt: now - 5000
      }
    ]
  }
}

export class SyncEngine {
  private storePath: string
  private data: PersistedData
  private auth: AuthState = { loggedIn: false, userId: null, baseOrigin: 'https://i.mi.com' }
  private syncStatus: SyncStatus = { status: 'idle', lastSyncAt: null, pendingCount: 0 }
  private lastNoteSyncTag = ''
  private pollTimer: NodeJS.Timeout | null = null
  private debounceSyncTimer: NodeJS.Timeout | null = null
  private diskSaveTimer: NodeJS.Timeout | null = null
  private syncingInFlight = false
  private listeners = new Set<(snapshot: AppSnapshot) => void>()

  constructor(
    private authManager: MiCloudAuthManager,
    private apiClient: MiCloudApiClient
  ) {
    this.storePath = join(app.getPath('userData'), 'minote-lite-store.json')
    this.data = this.loadFromDisk()
    this.authManager.setBaseOrigin(this.data.baseOrigin)
    this.syncStatus.lastSyncAt = this.data.lastSyncAt
    this.applyNativeThemeSource()
  }

  private loadFromDisk(): PersistedData {
    try {
      if (existsSync(this.storePath)) {
        const raw = JSON.parse(readFileSync(this.storePath, 'utf-8')) as Partial<PersistedData>
        return {
          todos: Array.isArray(raw.todos) ? raw.todos : [],
          deletedCloudTodos: Array.isArray(raw.deletedCloudTodos) ? raw.deletedCloudTodos : [],
          todoOrders: Array.isArray(raw.todoOrders) ? raw.todoOrders : [],
          notes: Array.isArray(raw.notes) ? raw.notes : [],
          deletedCloudNotes: Array.isArray(raw.deletedCloudNotes) ? raw.deletedCloudNotes : [],
          folders: Array.isArray(raw.folders) ? raw.folders : [],
          settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
          baseOrigin: raw.baseOrigin || 'https://i.mi.com',
          lastSyncAt: raw.lastSyncAt || null
        }
      }
    } catch {
      // Fallback to default seed data on corrupted JSON
    }

    const seed = createSeedData()
    return {
      todos: seed.todos,
      deletedCloudTodos: [],
      todoOrders: [],
      notes: seed.notes,
      deletedCloudNotes: [],
      folders: [],
      settings: { ...DEFAULT_SETTINGS },
      baseOrigin: 'https://i.mi.com',
      lastSyncAt: null
    }
  }

  /**
   * 异步防抖落盘：避免同步阻塞主进程事件循环与高频重复序列化
   */
  private saveToDisk(): void {
    if (this.diskSaveTimer) {
      clearTimeout(this.diskSaveTimer)
    }
    this.diskSaveTimer = setTimeout(() => {
      this.diskSaveTimer = null
      void this.writeStoreAsync()
    }, 250)
  }

  private async writeStoreAsync(): Promise<void> {
    try {
      const dir = dirname(this.storePath)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      this.data.baseOrigin = this.authManager.getBaseOrigin()
      await fsPromises.writeFile(this.storePath, JSON.stringify(this.data), 'utf-8')
    } catch {
      // Ignore transient filesystem lock
    }
  }

  flushToDiskSync(): void {
    if (this.diskSaveTimer) {
      clearTimeout(this.diskSaveTimer)
      this.diskSaveTimer = null
    }
    try {
      const dir = dirname(this.storePath)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      this.data.baseOrigin = this.authManager.getBaseOrigin()
      writeFileSync(this.storePath, JSON.stringify(this.data), 'utf-8')
    } catch {
      // Ignore exit write race
    }
  }

  applyNativeThemeSource(): void {
    nativeTheme.themeSource = this.data.settings.theme
  }

  onChange(listener: (snapshot: AppSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private countPending(): number {
    const dirtyNotes = this.data.notes.filter(
      (n) => n.dirty && !n.deleted && !n.id.startsWith('seed_')
    ).length
    const dirtyTodos = this.data.todos.filter(
      (t) => t.dirty && !t.id.startsWith('seed_')
    ).length
    return (
      dirtyNotes +
      dirtyTodos +
      this.data.deletedCloudNotes.length +
      this.data.deletedCloudTodos.length
    )
  }

  private isResolvedDark(): boolean {
    if (this.data.settings.theme === 'dark') return true
    if (this.data.settings.theme === 'light') return false
    return nativeTheme.shouldUseDarkColors
  }

  private sortTodosForDisplay(items: TodoItem[]): TodoItem[] {
    const orderIndex = new Map<number, number>()
    this.data.todoOrders.forEach((syncId, idx) => orderIndex.set(syncId, idx))

    const unfinished = items.filter((t) => !t.done)
    const finished = items.filter((t) => t.done)

    unfinished.sort((a, b) => {
      if (!a.cloudId && b.cloudId) return -1
      if (a.cloudId && !b.cloudId) return 1
      const ia = a.syncId !== undefined ? orderIndex.get(a.syncId) : undefined
      const ib = b.syncId !== undefined ? orderIndex.get(b.syncId) : undefined
      if (ia !== undefined && ib !== undefined) return ia - ib
      if (ia !== undefined && ib === undefined) return 1
      if (ia === undefined && ib !== undefined) return -1
      const sortDiff = (b.customSortId ?? 0) - (a.customSortId ?? 0)
      if (sortDiff !== 0) return sortDiff
      return b.updatedAt - a.updatedAt
    })

    finished.sort((a, b) => b.updatedAt - a.updatedAt)
    return [...unfinished, ...finished]
  }

  /**
   * 生成前端轻量快照：剥离 rawXml 与 rawEntity 等主进程专属同步大字段，大幅减少 IPC 拷贝与前端堆内存占用
   */
  getSnapshot(): AppSnapshot {
    this.syncStatus.pendingCount = this.countPending()
    const visibleNotes = this.data.notes
      .filter((n) => !n.deleted)
      .map(({ rawXml: _rawXml, ...lightNote }) => lightNote)
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
        return b.updatedAt - a.updatedAt
      })

    const lightTodos = this.sortTodosForDisplay(this.data.todos).map(
      ({ rawEntity: _rawEntity, ...lightTodo }) => lightTodo
    )

    return {
      appVersion: app.getVersion(),
      todos: lightTodos,
      notes: visibleNotes,
      folders: this.data.folders,
      auth: { ...this.auth },
      sync: { ...this.syncStatus },
      settings: { ...this.data.settings },
      resolvedDark: this.isResolvedDark()
    }
  }

  emitChange(): void {
    const snap = this.getSnapshot()
    for (const fn of this.listeners) {
      fn(snap)
    }
  }

  async initialize(): Promise<void> {
    await this.authManager.persistExistingSessionCookies()
    this.auth = await this.authManager.getAuthState()
    if (this.auth.loggedIn || (await this.authManager.getAuthTokens()).hasPassToken) {
      void this.syncNow({ silent: false })
    }
    this.restartPollingTimer()
    nativeTheme.on('updated', () => this.emitChange())
  }

  restartPollingTimer(isBackgroundQuiet = false): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    const baseSec = Math.max(30, this.data.settings.syncIntervalSec || 60)
    const intervalMs = (isBackgroundQuiet ? Math.max(baseSec * 3, 180) : baseSec) * 1000
    this.pollTimer = setInterval(() => {
      if (this.auth.loggedIn && !this.auth.needsVerify) {
        void this.syncNow({ silent: true })
      }
    }, intervalMs)
  }

  private scheduleDebouncedCloudSync(delayMs = 500): void {
    if (!this.auth.loggedIn && !this.auth.needsVerify) return
    if (this.debounceSyncTimer) clearTimeout(this.debounceSyncTimer)
    this.debounceSyncTimer = setTimeout(() => {
      void this.syncNow({ silent: true })
    }, delayMs)
  }

  addTodo(text: string, tag?: string): AppSnapshot {
    const trimmed = text.trim()
    if (!trimmed) return this.getSnapshot()
    const now = Date.now()
    const maxSort = this.data.todos.reduce((m, t) => Math.max(m, t.customSortId ?? 0), 0)
    this.data.todos.unshift({
      id: `local_todo_${now}_${Math.random().toString(36).slice(2, 7)}`,
      text: trimmed,
      done: false,
      tag: tag?.trim() || undefined,
      customSortId: maxSort + 1048576,
      dirty: true,
      createdAt: now,
      updatedAt: now
    })
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
    return this.getSnapshot()
  }

  toggleTodo(id: string): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === id)
    if (target) {
      target.done = !target.done
      target.updatedAt = Date.now()
      if (!target.id.startsWith('seed_')) {
        target.dirty = true
      }
      this.saveToDisk()
      this.emitChange()
      this.scheduleDebouncedCloudSync(350)
    }
    return this.getSnapshot()
  }

  updateTodo(id: string, text: string): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === id)
    const trimmed = text.trim()
    if (target && trimmed) {
      target.text = trimmed
      target.updatedAt = Date.now()
      if (!target.id.startsWith('seed_')) {
        target.dirty = true
      }
      this.saveToDisk()
      this.emitChange()
      this.scheduleDebouncedCloudSync(450)
    }
    return this.getSnapshot()
  }

  deleteTodo(id: string): AppSnapshot {
    const idx = this.data.todos.findIndex((t) => t.id === id)
    if (idx !== -1) {
      const target = this.data.todos[idx]
      if (target.cloudId !== undefined && target.eTag !== undefined) {
        this.data.deletedCloudTodos.push({ cloudId: target.cloudId, eTag: target.eTag })
      }
      this.data.todos.splice(idx, 1)
      this.saveToDisk()
      this.emitChange()
      this.scheduleDebouncedCloudSync(300)
    }
    return this.getSnapshot()
  }

  clearCompletedTodos(): AppSnapshot {
    const toRemove = this.data.todos.filter((t) => t.done)
    if (toRemove.length > 0) {
      for (const item of toRemove) {
        if (item.cloudId !== undefined && item.eTag !== undefined) {
          this.data.deletedCloudTodos.push({ cloudId: item.cloudId, eTag: item.eTag })
        }
      }
      this.data.todos = this.data.todos.filter((t) => !t.done)
      this.saveToDisk()
      this.emitChange()
      this.scheduleDebouncedCloudSync(300)
    }
    return this.getSnapshot()
  }

  saveNote(payload: SaveNotePayload): { snapshot: AppSnapshot; saved: NoteItem } {
    const now = Date.now()
    const cleanTitle =
      payload.title.trim() ||
      payload.content.trim().split('\n')[0]?.slice(0, 28) ||
      '无标题笔记'
    const cleanContent = payload.content
    const snippet = cleanContent.replace(/\s+/g, ' ').trim().slice(0, 80)

    let target = payload.id ? this.data.notes.find((n) => n.id === payload.id) : undefined

    if (target) {
      target.title = cleanTitle
      target.content = cleanContent
      target.snippet = snippet
      if (payload.folderId !== undefined) target.folderId = payload.folderId
      if (payload.pinned !== undefined) target.pinned = payload.pinned
      target.updatedAt = now
      target.dirty = true
    } else {
      target = {
        id: `local_${now}_${Math.random().toString(36).slice(2, 7)}`,
        folderId: payload.folderId || '0',
        title: cleanTitle,
        content: cleanContent,
        snippet,
        colorId: 0,
        pinned: payload.pinned ?? false,
        dirty: true,
        createdAt: now,
        updatedAt: now
      }
      this.data.notes.unshift(target)
    }

    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync()
    const { rawXml: _raw, ...lightSaved } = target
    return { snapshot: this.getSnapshot(), saved: lightSaved }
  }

  togglePinNote(id: string): AppSnapshot {
    const target = this.data.notes.find((n) => n.id === id)
    if (target) {
      target.pinned = !target.pinned
      this.saveToDisk()
      this.emitChange()
    }
    return this.getSnapshot()
  }

  deleteNote(id: string): AppSnapshot {
    const idx = this.data.notes.findIndex((n) => n.id === id)
    if (idx !== -1) {
      const target = this.data.notes[idx]
      if (target.cloudId && target.cloudTag) {
        this.data.deletedCloudNotes.push({
          cloudId: target.cloudId,
          cloudTag: target.cloudTag
        })
      }
      this.data.notes.splice(idx, 1)
      this.saveToDisk()
      this.emitChange()
      this.scheduleDebouncedCloudSync(300)
    }
    return this.getSnapshot()
  }

  getSettings(): WidgetSettings {
    return { ...this.data.settings }
  }

  updateSettings(partial: Partial<WidgetSettings>): AppSnapshot {
    this.data.settings = { ...this.data.settings, ...partial }
    if (partial.theme !== undefined) {
      this.applyNativeThemeSource()
    }
    this.saveToDisk()
    this.emitChange()
    return this.getSnapshot()
  }

  async refreshAuthAndSync(): Promise<AppSnapshot> {
    this.auth = await this.authManager.getAuthState()
    if (this.auth.loggedIn) {
      this.data.notes = this.data.notes.filter((n) => !n.id.startsWith('seed_'))
      this.data.todos = this.data.todos.filter((t) => !t.id.startsWith('seed_'))
      await this.syncNow({ silent: false })
    } else {
      this.emitChange()
    }
    return this.getSnapshot()
  }

  async logout(): Promise<AppSnapshot> {
    await this.authManager.logout()
    this.apiClient.destroyBridge()
    this.lastNoteSyncTag = ''
    this.auth = { loggedIn: false, needsVerify: false, userId: null, baseOrigin: 'https://i.mi.com' }
    this.syncStatus = { status: 'idle', lastSyncAt: this.data.lastSyncAt, pendingCount: 0 }
    this.saveToDisk()
    this.emitChange()
    return this.getSnapshot()
  }

  private areTodosUnchanged(cloudItems: CloudTodoParsed[], orders: number[]): boolean {
    if (cloudItems.length !== this.data.todos.length) return false
    if (orders.length !== this.data.todoOrders.length) return false
    for (let i = 0; i < orders.length; i++) {
      if (orders[i] !== this.data.todoOrders[i]) return false
    }
    const localByCloudId = new Map<number, TodoItem>()
    for (const t of this.data.todos) {
      if (t.cloudId === undefined || t.dirty) return false
      localByCloudId.set(t.cloudId, t)
    }
    for (const c of cloudItems) {
      const loc = localByCloudId.get(c.cloudId)
      if (!loc || loc.eTag !== c.eTag || loc.done !== c.done || loc.text !== c.text) {
        return false
      }
    }
    return true
  }

  private areNotesUnchanged(
    cloudEntries: CloudNoteSummary[],
    folders: NoteFolder[],
    syncTag: string
  ): boolean {
    if (syncTag && this.lastNoteSyncTag && syncTag === this.lastNoteSyncTag) {
      return true
    }
    if (cloudEntries.length !== this.data.notes.length) return false
    if (folders.length !== this.data.folders.length) return false
    const localMap = new Map<string, NoteItem>()
    for (const n of this.data.notes) {
      if (!n.cloudId || n.dirty) return false
      localMap.set(n.cloudId, n)
    }
    for (const e of cloudEntries) {
      const loc = localMap.get(e.id)
      if (!loc || loc.cloudTag !== e.tag) return false
    }
    return true
  }

  async syncNow(options: { silent?: boolean } = {}): Promise<AppSnapshot> {
    const tokens = await this.authManager.getAuthTokens()
    if (!tokens.loggedIn) {
      this.auth = { loggedIn: false, needsVerify: false, userId: null, baseOrigin: 'https://i.mi.com' }
      this.syncStatus = {
        status: 'idle',
        lastSyncAt: this.data.lastSyncAt,
        pendingCount: this.countPending(),
        message: '未连接小米云（本地离线模式）'
      }
      this.emitChange()
      return this.getSnapshot()
    }

    if (this.syncingInFlight) return this.getSnapshot()
    this.syncingInFlight = true

    const hasLocalPending = this.countPending() > 0
    const isSilentPoll = Boolean(options.silent) && !hasLocalPending

    // 后台静默定时轮询且无本地待推送修改时，不触发 syncing 状态动画与全窗口重绘
    if (!isSilentPoll) {
      this.syncStatus = {
        status: 'syncing',
        lastSyncAt: this.data.lastSyncAt,
        pendingCount: this.countPending(),
        message: '正在同步小米待办与笔记...'
      }
      this.emitChange()
    }

    try {
      let dataMutated = false

      if (this.data.deletedCloudTodos.length > 0) {
        for (const delTodo of this.data.deletedCloudTodos) {
          try {
            await this.apiClient.deleteTodoRecord(delTodo.cloudId, delTodo.eTag)
          } catch (err: unknown) {
            const m = err instanceof Error ? err.message : String(err)
            if (m.includes('AUTH_EXPIRED') || m.includes('NEED_SECOND_VERIFY')) throw err
          }
        }
        this.data.deletedCloudTodos = []
        dataMutated = true
      }

      let cloudTodoData = await this.apiClient.fetchTodoRecords()
      let maxEntityId = cloudTodoData.items.reduce((m, x) => Math.max(m, x.cloudId), 0)
      let maxSortId = cloudTodoData.items.reduce((m, x) => Math.max(m, x.customSortId), 0)

      const hadSeedTodos = this.data.todos.some((t) => t.id.startsWith('seed_'))
      if (hadSeedTodos) {
        this.data.todos = this.data.todos.filter((t) => !t.id.startsWith('seed_'))
        dataMutated = true
      }

      let pushedAnyTodo = false
      for (const localTodo of this.data.todos) {
        if (!localTodo.dirty) continue
        if (localTodo.cloudId === undefined) {
          maxEntityId += 1
          maxSortId += 1048576
          const created = await this.apiClient.createTodoRecord({
            text: localTodo.text,
            done: localTodo.done,
            createdAt: localTodo.createdAt,
            nextId: maxEntityId,
            nextSortId: maxSortId
          })
          localTodo.cloudId = created.cloudId
          localTodo.id = `cloud_todo_${created.cloudId}`
          localTodo.eTag = created.eTag
          localTodo.syncId = created.syncId
          localTodo.customSortId = created.customSortId
          localTodo.rawEntity = created.rawEntity
          localTodo.dirty = false
          pushedAnyTodo = true
        } else {
          const updated = await this.apiClient.updateTodoRecord(localTodo)
          if (updated) {
            localTodo.eTag = updated.eTag
            localTodo.syncId = updated.syncId
            localTodo.rawEntity = updated.rawEntity
            localTodo.updatedAt = updated.updatedAt
          }
          localTodo.dirty = false
          pushedAnyTodo = true
        }
      }

      if (pushedAnyTodo) {
        cloudTodoData = await this.apiClient.fetchTodoRecords()
        dataMutated = true
      }

      if (pushedAnyTodo || !this.areTodosUnchanged(cloudTodoData.items, cloudTodoData.orders)) {
        this.data.todoOrders = cloudTodoData.orders
        const existingTagByCloudId = new Map<number, string | undefined>()
        for (const t of this.data.todos) {
          if (t.cloudId !== undefined && t.tag) {
            existingTagByCloudId.set(t.cloudId, t.tag)
          }
        }

        this.data.todos = cloudTodoData.items.map((c) => ({
          id: `cloud_todo_${c.cloudId}`,
          cloudId: c.cloudId,
          eTag: c.eTag,
          syncId: c.syncId,
          customSortId: c.customSortId,
          text: c.text,
          subTodos: c.subTodos,
          done: c.done,
          remindTime: c.remindTime,
          rawEntity: c.rawEntity,
          tag: existingTagByCloudId.get(c.cloudId),
          dirty: false,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt
        }))
        dataMutated = true
      }

      if (this.data.deletedCloudNotes.length > 0) {
        for (const delItem of this.data.deletedCloudNotes) {
          try {
            await this.apiClient.deleteNote(delItem.cloudId, delItem.cloudTag)
          } catch (err: unknown) {
            const m = err instanceof Error ? err.message : String(err)
            if (m.includes('AUTH_EXPIRED') || m.includes('NEED_SECOND_VERIFY')) throw err
          }
        }
        this.data.deletedCloudNotes = []
        dataMutated = true
      }

      const hadSeedNotes = this.data.notes.some((n) => n.id.startsWith('seed_'))
      if (hadSeedNotes) {
        this.data.notes = this.data.notes.filter((n) => !n.id.startsWith('seed_'))
        dataMutated = true
      }

      let pushedAnyNote = false
      for (const note of this.data.notes) {
        if (!note.dirty || note.deleted) continue
        if (note.hasRichMedia && note.cloudId) {
          note.dirty = false
          continue
        }
        const rawXml = serializePlainToMiNoteXml(note.content)
        if (!note.cloudId) {
          const created = await this.apiClient.createNote({
            title: note.title,
            rawXml,
            folderId: note.folderId,
            colorId: note.colorId
          })
          note.cloudId = created.id
          note.id = created.id
          note.cloudTag = created.tag
          note.updatedAt = created.modifyDate
          note.dirty = false
          pushedAnyNote = true
        } else {
          const updated = await this.apiClient.updateNote({
            id: note.cloudId,
            tag: note.cloudTag || note.cloudId,
            title: note.title,
            rawXml,
            folderId: note.folderId,
            colorId: note.colorId
          })
          note.cloudTag = updated.tag
          note.updatedAt = updated.modifyDate
          note.dirty = false
          pushedAnyNote = true
        }
      }

      if (pushedAnyNote) {
        dataMutated = true
      }

      const page = await this.apiClient.fetchFullPage()
      if (pushedAnyNote || !this.areNotesUnchanged(page.entries, page.folders, page.syncTag)) {
        this.data.folders = page.folders
        this.lastNoteSyncTag = page.syncTag

        const localMap = new Map<string, NoteItem>()
        for (const n of this.data.notes) {
          if (n.cloudId) localMap.set(n.cloudId, n)
        }

        const nextNotes: NoteItem[] = this.data.notes.filter((n) => !n.cloudId && n.dirty)

        let detailFetchBudget = 40
        for (const summary of page.entries) {
          const existing = localMap.get(summary.id)
          if (existing && existing.dirty) {
            nextNotes.push(existing)
            continue
          }
          if (existing && existing.cloudTag === summary.tag && existing.content !== undefined) {
            nextNotes.push(existing)
            continue
          }

          if (detailFetchBudget > 0) {
            detailFetchBudget--
            try {
              const detail = await this.apiClient.fetchNoteDetail(summary.id)
              nextNotes.push({
                id: detail.id,
                cloudId: detail.id,
                cloudTag: detail.tag,
                folderId: detail.folderId,
                title: detail.title,
                content: detail.content,
                rawXml: detail.rawXml,
                snippet: detail.snippet,
                colorId: detail.colorId,
                pinned: existing?.pinned ?? false,
                hasRichMedia: detail.hasRichMedia,
                dirty: false,
                createdAt: detail.createDate,
                updatedAt: detail.modifyDate
              })
              continue
            } catch {
              // Fall through to summary metadata when individual detail fetch fails
            }
          }

          nextNotes.push({
            id: summary.id,
            cloudId: summary.id,
            cloudTag: summary.tag,
            folderId: summary.folderId,
            title: summary.title || summary.snippet.slice(0, 24) || '无标题笔记',
            content: existing?.content || summary.snippet,
            snippet: summary.snippet,
            colorId: summary.colorId,
            pinned: existing?.pinned ?? false,
            dirty: false,
            createdAt: summary.createDate,
            updatedAt: summary.modifyDate
          })
        }

        this.data.notes = nextNotes
        dataMutated = true
      }

      const prevLoggedIn = this.auth.loggedIn
      this.auth = await this.authManager.getAuthState()
      const now = Date.now()
      this.data.lastSyncAt = now
      const prevStatus = this.syncStatus.status
      this.syncStatus = {
        status: 'synced',
        lastSyncAt: now,
        pendingCount: this.countPending(),
        message: '已与小米云同步'
      }

      // 静默轮询期间若云端与鉴权状态均无任何变化，跳过写盘与 IPC 广播，保持 0% CPU 静默
      if (dataMutated || !isSilentPoll || !prevLoggedIn || prevStatus !== 'synced') {
        this.saveToDisk()
        this.emitChange()
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      this.auth = await this.authManager.getAuthState()
      if (msg.includes('NEED_SECOND_VERIFY')) {
        this.auth.loggedIn = false
        this.auth.needsVerify = true
        this.syncStatus = {
          status: 'error',
          lastSyncAt: this.data.lastSyncAt,
          pendingCount: this.countPending(),
          message: '需完成小米账号安全验证'
        }
      } else if (msg.includes('AUTH_EXPIRED')) {
        this.auth.loggedIn = false
        this.syncStatus = {
          status: 'error',
          lastSyncAt: this.data.lastSyncAt,
          pendingCount: this.countPending(),
          message: '小米云会话已过期，请重新登录'
        }
      } else {
        this.syncStatus = {
          status: 'offline',
          lastSyncAt: this.data.lastSyncAt,
          pendingCount: this.countPending(),
          message: '网络暂不可用，修改已离线安全保存'
        }
      }
      this.saveToDisk()
      this.emitChange()
    } finally {
      this.syncingInFlight = false
    }

    return this.getSnapshot()
  }
}
