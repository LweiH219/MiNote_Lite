import { app, nativeTheme, Notification } from 'electron'
import { existsSync, mkdirSync, promises as fsPromises, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import {
  AddTodoPayload,
  AppSnapshot,
  AuthState,
  NoteFolder,
  NoteItem,
  RemindRepeatType,
  SaveNotePayload,
  SyncStatus,
  TodoItem,
  TodoReminderInput,
  WidgetSettings
} from '@shared/types'
import { MiCloudAuthManager } from './authManager'
import { CloudNoteSummary, CloudTodoParsed, MiCloudApiClient } from './apiClient'
import { serializePlainToMiNoteXml } from './xmlParser'

interface PersistedData {
  todos: TodoItem[]
  deletedCloudTodos: Array<{ cloudId: string; eTag: string }>
  todoOrders: string[]
  todoOrderDirty: boolean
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

function computeNextRemindOccurrence(remindTs: number, repeat: RemindRepeatType): number {
  if (!repeat || remindTs <= 0) return 0
  const now = Date.now()
  const base = new Date(remindTs)
  const cursor = new Date(Math.max(remindTs, now))
  cursor.setHours(base.getHours(), base.getMinutes(), 0, 0)

  const advanceOnce = (d: Date): void => {
    if (repeat === 1) {
      d.setDate(d.getDate() + 1)
    } else if (repeat === 2) {
      d.setDate(d.getDate() + 7)
    } else if (repeat === 3) {
      do {
        d.setDate(d.getDate() + 1)
      } while (d.getDay() === 0 || d.getDay() === 6)
    } else if (repeat === 7) {
      const targetDay = base.getDate()
      d.setDate(1)
      d.setMonth(d.getMonth() + 1)
      const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
      d.setDate(Math.min(targetDay, maxDay))
    } else if (repeat === 8) {
      const targetDay = base.getDate()
      const targetMonth = base.getMonth()
      d.setDate(1)
      d.setFullYear(d.getFullYear() + 1)
      d.setMonth(targetMonth)
      const maxDay = new Date(d.getFullYear(), targetMonth + 1, 0).getDate()
      d.setDate(Math.min(targetDay, maxDay))
    }
  }

  while (cursor.getTime() <= Math.max(remindTs, now)) {
    advanceOnce(cursor)
  }
  return cursor.getTime()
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
        subTodos: [
          { content: '支持子待办分步拆解与勾选联动', isFinish: false },
          { content: '支持定时提醒与周期重复同步', isFinish: false }
        ],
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
          '轻量级小米云服务桌面插件：\n- 顶部水滴图标可无级调节亚克力磨砂浓度与深浅色\n- 登录小米账号后，待办事项、子待办、提醒与云笔记均与手机端双向同步',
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
  private reminderTimer: NodeJS.Timeout | null = null
  private debounceSyncTimer: NodeJS.Timeout | null = null
  private diskSaveTimer: NodeJS.Timeout | null = null
  private firedReminderKeys = new Set<string>()
  private syncingInFlight = false
  private todoOrderRevision = 0
  private listeners = new Set<(snapshot: AppSnapshot) => void>()

  constructor(
    private authManager: MiCloudAuthManager,
    private apiClient: MiCloudApiClient,
    private onReminderActivate?: () => void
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
        const normalizedTodos: TodoItem[] = Array.isArray(raw.todos)
          ? raw.todos.map((t) => ({
              ...t,
              cloudId: t.cloudId !== undefined ? String(t.cloudId) : undefined,
              eTag: t.eTag !== undefined ? String(t.eTag) : undefined,
              syncId: t.syncId !== undefined ? String(t.syncId) : undefined
            }))
          : []
        const normalizedDeletedTodos = Array.isArray(raw.deletedCloudTodos)
          ? raw.deletedCloudTodos.map((d) => ({
              cloudId: String(d.cloudId),
              eTag: String(d.eTag)
            }))
          : []
        const normalizedOrders = Array.isArray(raw.todoOrders)
          ? raw.todoOrders.map((x) => String(x)).filter(Boolean)
          : []

        return {
          todos: normalizedTodos,
          deletedCloudTodos: normalizedDeletedTodos,
          todoOrders: normalizedOrders,
          todoOrderDirty:
            Boolean(raw.todoOrderDirty) ||
            normalizedTodos.some((todo) => todo.manualSortOrder !== undefined),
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
      todoOrderDirty: false,
      notes: seed.notes,
      deletedCloudNotes: [],
      folders: [],
      settings: { ...DEFAULT_SETTINGS },
      baseOrigin: 'https://i.mi.com',
      lastSyncAt: null
    }
  }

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
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer)
      this.reminderTimer = null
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
      (this.data.todoOrderDirty ? 1 : 0) +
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
    const orderIndex = new Map<string, number>()
    this.data.todoOrders.forEach((syncId, idx) => orderIndex.set(syncId, idx))

    const unfinished = items.filter((t) => !t.done)
    const finished = items.filter((t) => t.done)

    unfinished.sort((a, b) => {
      if (a.manualSortOrder !== undefined && b.manualSortOrder !== undefined) {
        return a.manualSortOrder - b.manualSortOrder
      }
      if (a.manualSortOrder !== undefined) return 1
      if (b.manualSortOrder !== undefined) return -1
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
      ({ rawEntity: _rawEntity, manualSortOrder: _manualSortOrder, ...lightTodo }) => lightTodo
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
    // 预标记启动前已过期的历史提醒，避免冷启动时弹出陈旧通知
    const startupNow = Date.now()
    for (const t of this.data.todos) {
      if (t.remindTime && t.remindTime < startupNow - 60_000) {
        this.firedReminderKeys.add(`${t.id}_${t.remindTime}`)
      }
    }

    await this.authManager.persistExistingSessionCookies()
    this.auth = await this.authManager.getAuthState()
    if (this.auth.loggedIn || (await this.authManager.getAuthTokens()).hasPassToken) {
      void this.syncNow({ silent: false })
    }
    this.restartPollingTimer()
    this.startReminderTimer()
    nativeTheme.on('updated', () => this.emitChange())
  }

  /**
   * 纯内存轻量级提醒到点检查（每 15 秒扫描一次本地数组，零网络与渲染开销）
   */
  private startReminderTimer(): void {
    if (this.reminderTimer) clearInterval(this.reminderTimer)
    this.reminderTimer = setInterval(() => {
      if (!Notification.isSupported()) return
      const now = Date.now()
      for (const item of this.data.todos) {
        if (item.done || !item.remindTime) continue
        if (now >= item.remindTime && now - item.remindTime <= 10 * 60_000) {
          const key = `${item.id}_${item.remindTime}`
          if (this.firedReminderKeys.has(key)) continue
          this.firedReminderKeys.add(key)

          const subCount = item.subTodos?.filter((s) => !s.isFinish).length ?? 0
          const bodyText =
            subCount > 0 ? `${item.text}（还有 ${subCount} 个子项未完成）` : item.text

          const notif = new Notification({
            title: '小米云待办提醒',
            body: bodyText
          })
          notif.on('click', () => {
            this.onReminderActivate?.()
          })
          notif.show()
        }
      }
    }, 15_000)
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

  // ==================== 待办、子待办与提醒操作 ====================

  addTodo(payload: string | AddTodoPayload, tagArg?: string): AppSnapshot {
    const normalized: AddTodoPayload =
      typeof payload === 'string' ? { text: payload, tag: tagArg } : payload

    const trimmed = normalized.text.trim()
    if (!trimmed) return this.getSnapshot()

    const now = Date.now()
    const maxSort = this.data.todos.reduce((m, t) => Math.max(m, t.customSortId ?? 0), 0)
    const cleanSubs =
      normalized.subTodos
        ?.map((s) => ({ content: s.content.trim(), isFinish: Boolean(s.isFinish) }))
        .filter((s) => s.content.length > 0) || undefined

    const hasRemind = Boolean(normalized.remindTime && normalized.remindTime > 0)
    const hasActiveManualOrder = this.data.todos.some(
      (t) => !t.done && t.manualSortOrder !== undefined
    )
    if (hasActiveManualOrder) {
      for (const t of this.data.todos) {
        if (!t.done && t.manualSortOrder !== undefined) {
          t.manualSortOrder += 1
        }
      }
    }

    this.data.todos.unshift({
      id: `local_todo_${now}_${Math.random().toString(36).slice(2, 7)}`,
      text: trimmed,
      subTodos: cleanSubs && cleanSubs.length > 0 ? cleanSubs : undefined,
      done: false,
      remindTime: hasRemind ? normalized.remindTime : undefined,
      remindRepeatType: hasRemind ? (normalized.remindRepeatType ?? 0) : 0,
      tag: normalized.tag?.trim() || undefined,
      customSortId: maxSort + 1048576,
      manualSortOrder: hasActiveManualOrder ? 0 : undefined,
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
    if (!target) return this.getSnapshot()

    const wasDone = target.done
    const nextDone = !wasDone
    const now = Date.now()
    target.done = nextDone
    target.updatedAt = now

    // 主待办与全部子待办完成态双向联动（对齐小米官方待办协议逻辑）
    if (target.subTodos && target.subTodos.length > 0) {
      target.subTodos = target.subTodos.map((s) => ({ ...s, isFinish: nextDone }))
    }

    // 若该待办配置了周期性重复提醒，在勾选完成时自动滚动生成下一周期的待办实例
    if (!wasDone && nextDone && target.remindTime && target.remindRepeatType) {
      const nextTs = computeNextRemindOccurrence(target.remindTime, target.remindRepeatType)
      if (nextTs > 0) {
        const maxSort = this.data.todos.reduce((m, t) => Math.max(m, t.customSortId ?? 0), 0)
        this.data.todos.unshift({
          id: `local_todo_${now}_${Math.random().toString(36).slice(2, 7)}`,
          text: target.text,
          subTodos: target.subTodos?.map((s) => ({ content: s.content, isFinish: false })),
          done: false,
          remindTime: nextTs,
          remindRepeatType: target.remindRepeatType,
          tag: target.tag,
          customSortId: maxSort + 1048576,
          dirty: true,
          createdAt: now,
          updatedAt: now
        })
      }
      target.remindRepeatType = 0
    }

    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
    return this.getSnapshot()
  }

  reorderTodos(ids: string[]): AppSnapshot {
    const pending = this.data.todos.filter((todo) => !todo.done)
    const pendingIds = new Set(pending.map((todo) => todo.id))
    if (
      !Array.isArray(ids) ||
      ids.length !== pending.length ||
      new Set(ids).size !== pending.length ||
      ids.some((id) => typeof id !== 'string' || !pendingIds.has(id))
    ) {
      return this.getSnapshot()
    }

    const todosById = new Map(pending.map((todo) => [todo.id, todo]))
    const nextOrders: string[] = []
    ids.forEach((id, index) => {
      const todo = todosById.get(id)
      if (todo) {
        todo.manualSortOrder = index
        const syncKey = todo.syncId || todo.cloudId
        if (syncKey) nextOrders.push(syncKey)
      }
    })
    if (nextOrders.length > 0) {
      this.data.todoOrders = nextOrders
    }

    this.data.todoOrderDirty = true
    this.todoOrderRevision++
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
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

  setTodoReminder(id: string, reminder: TodoReminderInput): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === id)
    if (!target) return this.getSnapshot()

    if (reminder.remindTime && reminder.remindTime > 0) {
      target.remindTime = reminder.remindTime
      target.remindRepeatType = reminder.remindRepeatType ?? 0
      this.firedReminderKeys.delete(`${target.id}_${target.remindTime}`)
    } else {
      target.remindTime = undefined
      target.remindRepeatType = 0
    }

    target.updatedAt = Date.now()
    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
    return this.getSnapshot()
  }

  addSubTodo(todoId: string, content: string): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === todoId)
    const trimmed = content.trim()
    if (!target || !trimmed) return this.getSnapshot()

    const subs = target.subTodos ? [...target.subTodos] : []
    subs.push({ content: trimmed, isFinish: false })
    target.subTodos = subs
    if (target.done) {
      target.done = false
    }
    target.updatedAt = Date.now()
    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
    return this.getSnapshot()
  }

  toggleSubTodo(todoId: string, subIndex: number): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === todoId)
    if (!target?.subTodos || !target.subTodos[subIndex]) return this.getSnapshot()

    const subs = target.subTodos.map((s, idx) =>
      idx === subIndex ? { ...s, isFinish: !s.isFinish } : s
    )
    target.subTodos = subs
    const allFinished = subs.length > 0 && subs.every((s) => s.isFinish)
    if (allFinished !== target.done) {
      target.done = allFinished
    }
    target.updatedAt = Date.now()
    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
    return this.getSnapshot()
  }

  updateSubTodo(todoId: string, subIndex: number, content: string): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === todoId)
    const trimmed = content.trim()
    if (!target?.subTodos || !target.subTodos[subIndex] || !trimmed) return this.getSnapshot()

    target.subTodos = target.subTodos.map((s, idx) =>
      idx === subIndex ? { ...s, content: trimmed } : s
    )
    target.updatedAt = Date.now()
    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(450)
    return this.getSnapshot()
  }

  deleteSubTodo(todoId: string, subIndex: number): AppSnapshot {
    const target = this.data.todos.find((t) => t.id === todoId)
    if (!target?.subTodos || !target.subTodos[subIndex]) return this.getSnapshot()

    const nextSubs = target.subTodos.filter((_, idx) => idx !== subIndex)
    target.subTodos = nextSubs.length > 0 ? nextSubs : undefined
    if (nextSubs.length > 0) {
      target.done = nextSubs.every((s) => s.isFinish)
    }
    target.updatedAt = Date.now()
    if (!target.id.startsWith('seed_')) {
      target.dirty = true
    }
    this.saveToDisk()
    this.emitChange()
    this.scheduleDebouncedCloudSync(350)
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

  // ==================== 笔记操作 ====================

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

  async ensureNoteDetail(id: string): Promise<AppSnapshot> {
    const target = this.data.notes.find((n) => n.id === id)
    if (!target || !target.cloudId || target.dirty || target.rawXml) {
      return this.getSnapshot()
    }
    try {
      const detail = await this.apiClient.fetchNoteDetail(target.cloudId)
      if (!target.dirty) {
        target.title = detail.title
        target.content = detail.content
        target.rawXml = detail.rawXml
        target.snippet = detail.snippet
        target.hasRichMedia = detail.hasRichMedia
        target.cloudTag = detail.tag
        this.saveToDisk()
        this.emitChange()
      }
    } catch {
      // Keep cached snippet when offline
    }
    return this.getSnapshot()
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

  private areTodosUnchanged(cloudItems: CloudTodoParsed[], orders: string[]): boolean {
    if (cloudItems.length !== this.data.todos.length) return false
    if (orders.length !== this.data.todoOrders.length) return false
    for (let i = 0; i < orders.length; i++) {
      if (orders[i] !== this.data.todoOrders[i]) return false
    }
    const localByCloudId = new Map<string, TodoItem>()
    for (const t of this.data.todos) {
      if (t.cloudId === undefined || t.dirty) return false
      localByCloudId.set(t.cloudId, t)
    }
    for (const c of cloudItems) {
      const loc = localByCloudId.get(c.cloudId)
      if (
        !loc ||
        loc.eTag !== c.eTag ||
        loc.done !== c.done ||
        loc.text !== c.text ||
        loc.remindTime !== c.remindTime ||
        (loc.remindRepeatType ?? 0) !== (c.remindRepeatType ?? 0) ||
        JSON.stringify(loc.subTodos || []) !== JSON.stringify(c.subTodos || [])
      ) {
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
      let maxEntityId = cloudTodoData.items.reduce((m, x) => {
        const rawId = Number(x.rawEntity?.id ?? 0)
        return Number.isFinite(rawId) && rawId > 0 && rawId < 1_000_000_000 ? Math.max(m, rawId) : m
      }, cloudTodoData.items.length)
      let maxSortId = cloudTodoData.items.reduce((m, x) => Math.max(m, x.customSortId), 0)

      const cloudById = new Map<string, CloudTodoParsed>()
      const cloudBySyncId = new Map<string, CloudTodoParsed>()
      for (const c of cloudTodoData.items) {
        cloudById.set(c.cloudId, c)
        cloudBySyncId.set(c.syncId, c)
      }

      const hadSeedTodos = this.data.todos.some((t) => t.id.startsWith('seed_'))
      if (hadSeedTodos) {
        this.data.todos = this.data.todos.filter((t) => !t.id.startsWith('seed_'))
        dataMutated = true
      }

      let pushedAnyTodo = false
      for (const localTodo of this.data.todos) {
        if (!localTodo.dirty) continue
        const pushVersionTs = localTodo.updatedAt

        let matchedCloud: CloudTodoParsed | undefined
        if (localTodo.cloudId) {
          matchedCloud = cloudById.get(localTodo.cloudId)
          if (!matchedCloud) {
            const rawSyncId =
              localTodo.rawEntity?.syncId !== undefined
                ? String(localTodo.rawEntity.syncId)
                : undefined
            matchedCloud =
              (rawSyncId ? cloudBySyncId.get(rawSyncId) : undefined) ||
              cloudTodoData.items.find((c) => Number(c.cloudId) === Number(localTodo.cloudId))
          }
        }

        if (!localTodo.cloudId || !matchedCloud) {
          maxEntityId += 1
          maxSortId += 1048576
          const created = await this.apiClient.createTodoRecord({
            text: localTodo.text,
            done: localTodo.done,
            subTodos: localTodo.subTodos,
            remindTime: localTodo.remindTime,
            remindRepeatType: localTodo.remindRepeatType,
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
          if (localTodo.updatedAt === pushVersionTs) {
            localTodo.dirty = false
          }
          pushedAnyTodo = true
        } else {
          localTodo.cloudId = matchedCloud.cloudId
          localTodo.id = `cloud_todo_${matchedCloud.cloudId}`
          localTodo.eTag = matchedCloud.eTag
          localTodo.syncId = matchedCloud.syncId
          localTodo.rawEntity = {
            ...matchedCloud.rawEntity,
            ...(localTodo.rawEntity || {}),
            syncId: matchedCloud.syncId
          }

          const updated = await this.apiClient.updateTodoRecord(localTodo)
          if (updated) {
            localTodo.eTag = updated.eTag
            localTodo.syncId = updated.syncId
            localTodo.rawEntity = updated.rawEntity
          }
          if (localTodo.updatedAt === pushVersionTs) {
            localTodo.dirty = false
          }
          pushedAnyTodo = true
        }
      }

      if (pushedAnyTodo) {
        cloudTodoData = await this.apiClient.fetchTodoRecords()
        dataMutated = true
      }

      if (pushedAnyTodo || !this.areTodosUnchanged(cloudTodoData.items, cloudTodoData.orders)) {
        this.data.todoOrders = cloudTodoData.orders
        const existingTagByCloudId = new Map<string, string | undefined>()
        const existingManualSortByCloudId = new Map<string, number | undefined>()
        const stillDirtyByCloudId = new Map<string, TodoItem>()
        const stillDirtyUnpushed: TodoItem[] = []
        for (const t of this.data.todos) {
          if (t.cloudId !== undefined && t.tag) {
            existingTagByCloudId.set(t.cloudId, t.tag)
          }
          if (t.cloudId !== undefined && t.manualSortOrder !== undefined) {
            existingManualSortByCloudId.set(t.cloudId, t.manualSortOrder)
          }
          if (t.dirty) {
            if (t.cloudId) stillDirtyByCloudId.set(t.cloudId, t)
            else stillDirtyUnpushed.push(t)
          }
        }

        const mergedCloudTodos: TodoItem[] = cloudTodoData.items.map((c) => {
          const pendingLocal = stillDirtyByCloudId.get(c.cloudId)
          if (pendingLocal) {
            return {
              ...pendingLocal,
              eTag: c.eTag,
              syncId: c.syncId,
              rawEntity: c.rawEntity
            }
          }
          return {
            id: `cloud_todo_${c.cloudId}`,
            cloudId: c.cloudId,
            eTag: c.eTag,
            syncId: c.syncId,
            customSortId: c.customSortId,
            text: c.text,
            subTodos: c.subTodos,
            done: c.done,
            remindTime: c.remindTime,
            remindRepeatType: c.remindRepeatType,
            rawEntity: c.rawEntity,
            tag: existingTagByCloudId.get(c.cloudId),
            manualSortOrder: existingManualSortByCloudId.get(c.cloudId),
            dirty: false,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt
          }
        })

        this.data.todos = [...stillDirtyUnpushed, ...mergedCloudTodos]
        dataMutated = true
      }

      if (this.data.todoOrderDirty) {
        const hasUnpushedPendingTodo = this.data.todos.some(
          (todo) => !todo.done && !todo.syncId && !todo.cloudId
        )
        if (!hasUnpushedPendingTodo) {
          const orderRevision = this.todoOrderRevision
          const orderedPending = this.sortTodosForDisplay(this.data.todos).filter(
            (todo) => !todo.done
          )
          // 严格保留每条记录在云端原始的 syncId 类型（2024 前历史记录为 number，新记录为 17 位 string），确保与网页端/手机端 Set 比对完全一致
          const rawOrdersPayload = orderedPending
            .map((todo) => {
              const rawSync = todo.rawEntity?.syncId
              if (rawSync !== undefined && rawSync !== null && rawSync !== '') {
                return rawSync as string | number
              }
              return todo.syncId || todo.cloudId
            })
            .filter((id): id is string | number => id !== undefined && id !== '')

          const savedOrders = await this.apiClient.updateTodoOrders(
            rawOrdersPayload,
            cloudTodoData.sortETag,
            cloudTodoData.sortRecordETag
          )
          this.data.todoOrders = savedOrders
          if (this.todoOrderRevision === orderRevision) {
            this.data.todoOrderDirty = false
            this.data.todos = this.data.todos.map((todo) => ({
              ...todo,
              manualSortOrder: undefined
            }))
          }
          dataMutated = true
        }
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
      if (this.auth.loggedIn && !this.auth.needsVerify && this.syncStatus.status === 'synced' && this.countPending() > 0) {
        this.scheduleDebouncedCloudSync(300)
      }
    }

    return this.getSnapshot()
  }
}
