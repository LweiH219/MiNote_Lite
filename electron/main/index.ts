import { app, ipcMain, powerMonitor, shell } from 'electron'
import { join } from 'path'
import {
  AddTodoPayload,
  AppSnapshot,
  DockSide,
  SaveNotePayload,
  TodoReminderInput,
  WidgetSettings,
  WindowMode
} from '@shared/types'
import { MiCloudAuthManager } from './micloud/authManager'
import { MiCloudApiClient } from './micloud/apiClient'
import { SyncEngine } from './micloud/syncEngine'
import { WindowManager } from './windowManager'
import { QuickCaptureManager } from './quickCapture'
import { TrayManager } from './tray'
import { UpdateChecker } from './updateChecker'

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

app.setAppUserModelId('com.minote.lite.widget')
app.setPath('userData', join(app.getPath('appData'), 'minote-lite'))

let authManager: MiCloudAuthManager
let apiClient: MiCloudApiClient
let syncEngine: SyncEngine
let windowManager: WindowManager
let quickCapture: QuickCaptureManager
let trayManager: TrayManager
let updateChecker: UpdateChecker
let startupUpdateTimer: NodeJS.Timeout | null = null

function openSafeHttpsUrl(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol === 'https:') {
      void shell.openExternal(parsed.toString())
    }
  } catch {
    // ignore malformed URLs
  }
}

function buildSnapshot(): AppSnapshot {
  return {
    ...syncEngine.getSnapshot(),
    edgeTucked: windowManager?.isEdgeTucked() ?? false,
    update: updateChecker?.getState()
  }
}

function broadcastSnapshot(): void {
  const snap = buildSnapshot()
  const mainWin = windowManager?.getMainWindow()
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('state:changed', snap)
  }
  const quickWin = quickCapture?.getWindow()
  if (quickWin && !quickWin.isDestroyed() && quickWin.isVisible()) {
    quickWin.webContents.send('state:changed', snap)
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-snapshot', () => buildSnapshot())
  ipcMain.handle('app:check-update', () => updateChecker.check({ silent: false }))
  ipcMain.handle('app:download-update', () => updateChecker.startDownload())
  ipcMain.handle('app:install-update', () => {
    updateChecker.quitAndInstall(() => {
      windowManager?.setQuitting(true)
      syncEngine?.flushToDiskSync()
    })
  })
  ipcMain.handle('app:open-external', (_e, url: string) => {
    openSafeHttpsUrl(url)
  })

  ipcMain.handle('todo:add', (_e, payload: string | AddTodoPayload, tag?: string) =>
    syncEngine.addTodo(payload, tag)
  )
  ipcMain.handle('todo:toggle', (_e, id: string) => syncEngine.toggleTodo(id))
  ipcMain.handle('todo:reorder', (_e, ids: string[]) => syncEngine.reorderTodos(ids))
  ipcMain.handle('todo:update', (_e, id: string, text: string) => syncEngine.updateTodo(id, text))
  ipcMain.handle('todo:set-reminder', (_e, id: string, reminder: TodoReminderInput) =>
    syncEngine.setTodoReminder(id, reminder)
  )
  ipcMain.handle('todo:add-sub', (_e, todoId: string, content: string) =>
    syncEngine.addSubTodo(todoId, content)
  )
  ipcMain.handle('todo:toggle-sub', (_e, todoId: string, subIndex: number) =>
    syncEngine.toggleSubTodo(todoId, subIndex)
  )
  ipcMain.handle('todo:update-sub', (_e, todoId: string, subIndex: number, content: string) =>
    syncEngine.updateSubTodo(todoId, subIndex, content)
  )
  ipcMain.handle('todo:delete-sub', (_e, todoId: string, subIndex: number) =>
    syncEngine.deleteSubTodo(todoId, subIndex)
  )
  ipcMain.handle('todo:delete', (_e, id: string) => syncEngine.deleteTodo(id))
  ipcMain.handle('todo:clear-completed', () => syncEngine.clearCompletedTodos())

  ipcMain.handle('note:save', (_e, payload: SaveNotePayload) => syncEngine.saveNote(payload))
  ipcMain.handle('note:ensure-detail', (_e, id: string) => syncEngine.ensureNoteDetail(id))
  ipcMain.handle('note:delete', (_e, id: string) => syncEngine.deleteNote(id))
  ipcMain.handle('note:toggle-pin', (_e, id: string) => syncEngine.togglePinNote(id))

  ipcMain.handle('cloud:open-login', async () => {
    await authManager.openInteractiveLogin(() => {
      void syncEngine.refreshAuthAndSync()
    })
    return syncEngine.refreshAuthAndSync()
  })

  ipcMain.handle('cloud:logout', () => syncEngine.logout())
  ipcMain.handle('cloud:sync-now', () => syncEngine.syncNow({ silent: false }))
  ipcMain.handle('cloud:open-official', (_e, noteId?: string) => {
    authManager.openOfficialCloudWindow(noteId)
  })

  ipcMain.handle('settings:update', (_e, partial: Partial<WidgetSettings>) => {
    const snap = syncEngine.updateSettings(partial)
    if (partial.pinned !== undefined) {
      windowManager.applyPinState()
    }
    if (partial.autoStart !== undefined && app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: partial.autoStart,
        args: ['--autostart']
      })
    }
    if (partial.syncIntervalSec !== undefined) {
      syncEngine.restartPollingTimer(false)
    }
    if (
      partial.shortcutToggleWidget !== undefined ||
      partial.shortcutQuickCapture !== undefined
    ) {
      quickCapture.registerShortcuts()
    }
    return snap
  })

  ipcMain.handle('window:set-mode', (_e, mode: WindowMode, dockSide?: DockSide) => {
    windowManager.setMode(mode, dockSide)
    return syncEngine.getSnapshot()
  })

  ipcMain.handle('window:set-edge-peek', (_e, open: boolean) => {
    windowManager.setEdgePeek(open)
  })

  ipcMain.handle('edge:drag-start', () => {
    windowManager.beginEdgePointerDrag()
  })

  ipcMain.on('edge:drag-move', (_e, dx: number, dy: number) => {
    windowManager.moveEdgePointerDrag(dx, dy)
  })

  ipcMain.handle('edge:drag-end', (_e, dx: number, dy: number) => {
    windowManager.endEdgePointerDrag(dx, dy)
  })

  ipcMain.handle('window:hide-main', () => {
    windowManager.getMainWindow()?.hide()
    syncEngine.restartPollingTimer(true)
  })

  ipcMain.handle('window:hide-quick', () => {
    quickCapture.hide()
  })
}

app.whenReady().then(async () => {
  const preloadPath = join(__dirname, '../preload/index.js')
  const rendererEntry = process.env['ELECTRON_RENDERER_URL']
    ? { url: process.env['ELECTRON_RENDERER_URL'] }
    : { file: join(__dirname, '../renderer/index.html') }

  authManager = new MiCloudAuthManager()
  apiClient = new MiCloudApiClient(authManager)
  updateChecker = new UpdateChecker()
  syncEngine = new SyncEngine(authManager, apiClient, () => {
    windowManager?.showMain()
  })

  windowManager = new WindowManager(syncEngine, preloadPath, rendererEntry)
  quickCapture = new QuickCaptureManager(syncEngine, windowManager, preloadPath, rendererEntry)
  trayManager = new TrayManager(
    syncEngine,
    windowManager,
    quickCapture,
    updateChecker,
    () => {
      authManager.openOfficialCloudWindow()
    },
    (url) => {
      openSafeHttpsUrl(url)
    }
  )

  syncEngine.onChange(() => broadcastSnapshot())
  updateChecker.onChange(() => {
    broadcastSnapshot()
    trayManager?.rebuildMenu()
  })
  registerIpcHandlers()

  const startHidden = process.argv.includes('--autostart') && syncEngine.getSettings().mode === 'edge'
  windowManager.createMainWindow(startHidden)
  quickCapture.registerShortcuts()
  trayManager.init()

  await syncEngine.initialize()

  startupUpdateTimer = setTimeout(() => {
    startupUpdateTimer = null
    void updateChecker.check({ silent: true })
  }, 8000)

  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: syncEngine.getSettings().autoStart,
      args: ['--autostart']
    })
  }

  powerMonitor.on('resume', () => {
    void syncEngine.syncNow({ silent: true })
  })

  app.on('second-instance', () => {
    windowManager.showMain()
  })
})

app.on('before-quit', () => {
  if (startupUpdateTimer) {
    clearTimeout(startupUpdateTimer)
    startupUpdateTimer = null
  }
  windowManager?.setQuitting(true)
  syncEngine?.flushToDiskSync()
  windowManager?.dispose()
  quickCapture?.dispose()
  trayManager?.dispose()
  apiClient?.destroyBridge()
})

app.on('window-all-closed', () => {
  // Keep application resident in the system tray until explicit quit
})
