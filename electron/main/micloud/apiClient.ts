import { BrowserWindow } from 'electron'
import { CHROME_USER_AGENT, MICLOUD_PARTITION, MiCloudAuthManager } from './authManager'
import { NoteFolder, RemindRepeatType, SubTodoItem, TodoItem } from '@shared/types'
import { parseExtraInfo, parseMiNoteXmlToPlain } from './xmlParser'

export interface CloudNoteSummary {
  id: string
  tag: string
  folderId: string
  colorId: number
  title: string
  snippet: string
  createDate: number
  modifyDate: number
  extraInfoRaw?: string
}

export interface CloudNoteDetail extends CloudNoteSummary {
  content: string
  rawXml: string
  hasRichMedia: boolean
}

export interface CloudTodoParsed {
  cloudId: string
  eTag: string
  syncId: string
  customSortId: number
  text: string
  subTodos?: SubTodoItem[]
  done: boolean
  remindTime?: number
  remindRepeatType?: RemindRepeatType
  rawEntity: Record<string, any>
  createdAt: number
  updatedAt: number
}

export class MiCloudApiClient {
  private bridgeWin: BrowserWindow | null = null
  private bridgeReadyPromise: Promise<'ready' | 'verify_needed' | 'failed'> | null = null
  private bridgeIdleTimer: NodeJS.Timeout | null = null

  constructor(private authManager: MiCloudAuthManager) {}

  private scheduleBridgeDestroy(delayMs = 2500): void {
    if (this.bridgeIdleTimer) {
      clearTimeout(this.bridgeIdleTimer)
    }
    this.bridgeIdleTimer = setTimeout(() => {
      this.bridgeIdleTimer = null
      this.destroyBridge()
    }, delayMs)
  }

  /**
   * 临时唤醒隐藏的官方 H5 桥接窗口完成 SSO 换票或密钥袋解密，用完自动销毁以释放渲染进程内存与 CPU
   */
  async ensureBridgeReady(keepAliveMs = 2500): Promise<'ready' | 'verify_needed' | 'failed'> {
    const tokens = await this.authManager.getAuthTokens()
    if (!tokens.loggedIn) return 'failed'

    if (this.bridgeWin && !this.bridgeWin.isDestroyed()) {
      const currentUrl = this.bridgeWin.webContents.getURL()
      if (currentUrl.includes('i.mi.com/note') && !currentUrl.includes('account.xiaomi.com')) {
        this.scheduleBridgeDestroy(keepAliveMs)
        return 'ready'
      }
    }

    if (this.bridgeReadyPromise) return this.bridgeReadyPromise

    this.bridgeReadyPromise = new Promise<'ready' | 'verify_needed' | 'failed'>((resolve) => {
      if (!this.bridgeWin || this.bridgeWin.isDestroyed()) {
        this.bridgeWin = new BrowserWindow({
          width: 800,
          height: 560,
          show: false,
          skipTaskbar: true,
          webPreferences: {
            partition: MICLOUD_PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: true,
            images: false,
            spellcheck: false
          }
        })
        this.bridgeWin.webContents.setUserAgent(CHROME_USER_AGENT)
        this.bridgeWin.on('closed', () => {
          this.bridgeWin = null
        })
      }

      let settled = false
      const settle = async (result: 'ready' | 'verify_needed' | 'failed'): Promise<void> => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        this.bridgeReadyPromise = null
        if (result === 'ready') {
          this.authManager.setNeedsVerify(false)
          await this.authManager.persistExistingSessionCookies()
          this.scheduleBridgeDestroy(keepAliveMs)
        } else {
          if (result === 'verify_needed') {
            this.authManager.setNeedsVerify(true)
          }
          // 验证受阻或超时时立即销毁隐藏窗口，杜绝后台残留脚本空转耗电
          this.destroyBridge()
        }
        resolve(result)
      }

      const timeout = setTimeout(() => {
        const cur = this.bridgeWin?.webContents.getURL() || ''
        if (cur.includes('verifyPhone') || cur.includes('authStart')) {
          void settle('verify_needed')
        } else {
          void settle('failed')
        }
      }, 10000)

      const inspectUrl = (urlStr: string): void => {
        if (urlStr.includes('verifyPhone') || urlStr.includes('identity/authStart')) {
          void settle('verify_needed')
          return
        }
        try {
          const parsed = new URL(urlStr)
          if (parsed.hostname.endsWith('i.mi.com') && !parsed.hostname.includes('account')) {
            this.authManager.setBaseOrigin(parsed.origin)
            if (parsed.pathname.startsWith('/note')) {
              // 留出 1200ms 观察是否被 /common/check 重定向到二次验证
              setTimeout(() => {
                if (settled || !this.bridgeWin || this.bridgeWin.isDestroyed()) return
                const latestUrl = this.bridgeWin.webContents.getURL()
                if (latestUrl.includes('verifyPhone') || latestUrl.includes('authStart')) {
                  void settle('verify_needed')
                } else if (latestUrl.includes('i.mi.com/note')) {
                  void settle('ready')
                }
              }, 1200)
            }
          }
        } catch {
          // ignore
        }
      }

      this.bridgeWin.webContents.on('did-navigate', (_e, url) => inspectUrl(url))
      this.bridgeWin.webContents.on('did-finish-load', () => {
        if (this.bridgeWin && !this.bridgeWin.isDestroyed()) {
          inspectUrl(this.bridgeWin.webContents.getURL())
        }
      })

      this.bridgeWin.loadURL(`${this.authManager.getBaseOrigin()}/note/h5#/`).catch(() => {})
    })

    return this.bridgeReadyPromise
  }

  destroyBridge(): void {
    if (this.bridgeIdleTimer) {
      clearTimeout(this.bridgeIdleTimer)
      this.bridgeIdleTimer = null
    }
    if (this.bridgeWin && !this.bridgeWin.isDestroyed()) {
      this.bridgeWin.destroy()
    }
    this.bridgeWin = null
  }

  private async requestJson<T = any>(
    path: string,
    options: { method?: 'GET' | 'POST'; form?: Record<string, string> } = {}
  ): Promise<T> {
    let tokens = await this.authManager.getAuthTokens()
    if (!tokens.loggedIn) {
      throw new Error('AUTH_EXPIRED')
    }

    // 若仅有持久化的 passToken 而无 serviceToken，先通过隐藏桥接静默走一次 SSO 换票
    if (!tokens.serviceToken || (!tokens.phToken && options.method === 'POST')) {
      const bridgeState = await this.ensureBridgeReady()
      if (bridgeState === 'verify_needed') {
        throw new Error('NEED_SECOND_VERIFY')
      }
      tokens = await this.authManager.getAuthTokens()
    }

    if (!tokens.serviceToken) {
      throw new Error('AUTH_EXPIRED')
    }

    const ses = this.authManager.getSession()
    const method = options.method || 'GET'

    const doFetch = async (activeTokens: typeof tokens): Promise<Response> => {
      const headers: Record<string, string> = {
        Accept: 'application/json, text/plain, */*',
        Referer: `${activeTokens.baseOrigin}/note/h5`,
        Origin: activeTokens.baseOrigin,
        'User-Agent': CHROME_USER_AGENT
      }

      let body: string | undefined
      if (method === 'POST') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
        const params = new URLSearchParams()
        if (options.form) {
          for (const [k, v] of Object.entries(options.form)) {
            params.set(k, v)
          }
        }
        params.set('serviceToken', activeTokens.serviceToken!)
        if (activeTokens.phToken) {
          params.set('i.mi.com_ph', activeTokens.phToken)
        }
        body = params.toString()
      }

      return ses.fetch(`${activeTokens.baseOrigin}${path}`, {
        method,
        headers,
        body,
        credentials: 'include'
      })
    }

    let res = await doFetch(tokens)

    if (res.status === 401 || res.status === 403) {
      // 检查是否返回了二次手机安全验证标记
      try {
        const errBody: any = await res.clone().json()
        if (errBody?.isSecondValidation) {
          this.authManager.setNeedsVerify(true)
          throw new Error('NEED_SECOND_VERIFY')
        }
      } catch (e: any) {
        if (String(e?.message) === 'NEED_SECOND_VERIFY') throw e
      }

      const bridgeState = await this.ensureBridgeReady()
      if (bridgeState === 'verify_needed') {
        throw new Error('NEED_SECOND_VERIFY')
      }
      if (bridgeState === 'ready') {
        const retryTokens = await this.authManager.getAuthTokens()
        if (retryTokens.serviceToken) {
          res = await doFetch(retryTokens)
        }
      }
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error('AUTH_EXPIRED')
    }

    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`)
    }

    const data: any = await res.json()
    // 处理小米云 308 跨区域重定向 (如重定向至 cn.i.mi.com / sgp.i.mi.com)
    if (data && data.code === 308 && data.data?.redirectUrl) {
      const m = String(data.data.redirectUrl).match(/^https?:\/\/([^/]+)/)
      if (m?.[1]) {
        this.authManager.setBaseOrigin(`https://${m[1]}`)
        const updatedTokens = await this.authManager.getAuthTokens()
        const redirectedRes = await doFetch(updatedTokens)
        if (redirectedRes.ok) {
          return (await redirectedRes.json()) as T
        }
      }
    }

    if (data && typeof data.code === 'number' && data.code !== 0) {
      throw new Error(`MI_API_CODE_${data.code}`)
    }

    this.authManager.setNeedsVerify(false)
    return data as T
  }

  // ==================== 小米云官方待办 API (/todo/v1/user/records) ====================

  private parseCloudTodoRecord(rawRecord: any): CloudTodoParsed | null {
    if (!rawRecord || rawRecord.id === 0 || String(rawRecord.id) === '0') return null
    if (rawRecord.status && rawRecord.status !== 'normal') return null
    if (rawRecord.type && rawRecord.type !== 'entity') return null

    const entity = rawRecord.contentJson?.entity || rawRecord.contentJson
    if (!entity) return null

    let text = String(entity.plainText || entity.content || '').trim()
    let subTodos: SubTodoItem[] | undefined

    // listType === 1 表示包含子任务的复合待办 JSON
    if (Number(entity.listType) === 1 && typeof entity.content === 'string') {
      try {
        const complex = JSON.parse(entity.content)
        if (complex && typeof complex.title === 'string') {
          text = complex.title.trim() || text
        }
        if (Array.isArray(complex?.subTodoEntities) && complex.subTodoEntities.length > 0) {
          subTodos = complex.subTodoEntities.map((s: any) => ({
            content: String(s.content || ''),
            isFinish: Boolean(s.isFinish)
          }))
        }
      } catch {
        // ignore malformed JSON
      }
    } else if (Number(entity.inputType) === 1 && entity.audioFileName) {
      // 去除语音前缀标签
      text = text.replace(new RegExp(`^<sound\\s+fileid=["']${entity.audioFileName}["']\\s*/>\\s*`, 'i'), '').trim()
    }

    if (!text && (!subTodos || subTodos.length === 0)) return null

    const cloudId = String(rawRecord.id ?? '').trim()
    if (!cloudId || cloudId === '0') return null

    const now = Date.now()
    const hasRemind = Number(entity.remindTime) > 0 && Number(entity.remindType ?? 2) !== 0
    const assets = Array.isArray(rawRecord.contentJson?.assets)
      ? rawRecord.contentJson.assets
      : Array.isArray(entity.assets)
        ? entity.assets
        : []

    return {
      cloudId,
      eTag: String(rawRecord.eTag ?? '0'),
      syncId: String(entity.syncId ?? cloudId),
      customSortId: Number(entity.customSortId ?? 0),
      text: text || '语音/子任务待办',
      subTodos,
      done: Number(entity.isFinish) === 1,
      remindTime: hasRemind ? Number(entity.remindTime) : undefined,
      remindRepeatType: hasRemind
        ? (Number(entity.remindRepeatType || 0) as RemindRepeatType)
        : 0,
      rawEntity: { ...entity, assets },
      createdAt: Number(entity.createTime || now),
      updatedAt: Number(entity.lastModifiedTime || entity.createTime || now)
    }
  }

  async fetchTodoRecords(): Promise<{
    items: CloudTodoParsed[]
    orders: string[]
    sortETag: string | number
    sortRecordETag: string | number
  }> {
    const allRawRecords: any[] = []
    let syncToken: any = undefined
    let hasMore = true
    let guard = 0

    while (hasMore && guard < 10) {
      guard++
      const ts = Date.now()
      const syncQuery =
        syncToken !== undefined ? `&syncToken=${encodeURIComponent(JSON.stringify(syncToken))}` : ''
      const resp = await this.requestJson<any>(
        `/todo/v1/user/records?ts=${ts}&limit=200${syncQuery}`
      )
      const data = resp?.data !== undefined ? resp.data : resp || {}
      const batch: any[] = Array.isArray(data.records) ? data.records : []
      allRawRecords.push(...batch)
      hasMore = Boolean(data.hasMore)
      syncToken = data.syncToken
      if (syncToken === undefined) break
    }

    // 若发现账号启用了端到端密钥袋加密 (encryptInfo)，通过官方 H5 桥接窗口直接调用内置解密方法并在完成后立即回收窗口
    const hasEncrypted = allRawRecords.some((r) => Boolean(r?.contentJson?.entity?.encryptInfo))
    if (hasEncrypted) {
      const bridgeState = await this.ensureBridgeReady(5000)
      if (bridgeState === 'ready' && this.bridgeWin && !this.bridgeWin.isDestroyed()) {
        try {
          const decryptedRes = await this.bridgeWin.webContents.executeJavaScript(
            `window.getAllRecords ? window.getAllRecords() : null`
          )
          if (decryptedRes && Array.isArray(decryptedRes.records)) {
            allRawRecords.length = 0
            allRawRecords.push(...decryptedRes.records)
          }
        } catch {
          // fallback to raw
        } finally {
          this.scheduleBridgeDestroy(1000)
        }
      }
    }

    // 拉取排序记录 (id = 0)
    let orders: string[] = []
    let sortETag: string | number = 0
    let sortRecordETag: string | number = 0
    try {
      const sortResp = await this.requestJson<any>(`/todo/v1/user/records/0?ts=${Date.now()}`)
      const sortPayload = sortResp?.data !== undefined ? sortResp.data : sortResp
      const rawRecordZero = sortPayload?.record
      const sortRecord = rawRecordZero?.contentJson?.sort ?? rawRecordZero?.contentJson
      const rawOrders = sortRecord?.orders
      if (Array.isArray(rawOrders)) {
        orders = rawOrders.map((x: any) => String(x ?? '').trim()).filter(Boolean)
      }
      if (sortRecord?.eTag !== undefined && sortRecord?.eTag !== null && sortRecord?.eTag !== '') {
        sortETag = sortRecord.eTag
      }
      if (
        rawRecordZero?.eTag !== undefined &&
        rawRecordZero?.eTag !== null &&
        rawRecordZero?.eTag !== ''
      ) {
        sortRecordETag = rawRecordZero.eTag
      }
    } catch {
      // 部分新账号尚未生成 sort=0 记录，忽略即可
    }

    const parsedItems: CloudTodoParsed[] = []
    for (const r of allRawRecords) {
      const parsed = this.parseCloudTodoRecord(r)
      if (parsed) parsedItems.push(parsed)
    }

    return { items: parsedItems, orders, sortETag, sortRecordETag }
  }

  async updateTodoOrders(
    orders: Array<string | number>,
    sortETag: string | number,
    previousRecordETag: string | number = 0
  ): Promise<string[]> {
    const sendSortUpdate = async (
      innerETag: string | number,
      prevOuterETag: string | number
    ): Promise<any> => {
      const record = {
        type: 'sort',
        id: 0,
        eTag: prevOuterETag,
        contentJson: {
          eTag: innerETag,
          orders
        }
      }

      return this.requestJson<any>('/todo/v1/user/records/0/update', {
        method: 'POST',
        form: {
          previousETag: String(prevOuterETag),
          record: JSON.stringify(record)
        }
      })
    }

    let resp = await sendSortUpdate(sortETag ?? 0, 0)
    let respPayload = resp?.data !== undefined ? resp.data : resp || {}

    if (respPayload?.conflictType === 'eTag' && respPayload?.conflictRecord) {
      const conflictRec = respPayload.conflictRecord
      const retryOuterETag = conflictRec.eTag ?? previousRecordETag ?? 0
      const retryInnerETag =
        conflictRec.contentJson?.sort?.eTag ??
        conflictRec.contentJson?.eTag ??
        conflictRec.eTag ??
        sortETag ??
        0
      resp = await sendSortUpdate(retryInnerETag, retryOuterETag)
      respPayload = resp?.data !== undefined ? resp.data : resp || {}
    }

    const savedOrders = respPayload?.record?.contentJson?.sort?.orders
    if (Array.isArray(savedOrders)) {
      return savedOrders.map((x: any) => String(x ?? '').trim()).filter(Boolean)
    }
    return orders.map((x) => String(x))
  }

  async createTodoRecord(params: {
    text: string
    done: boolean
    subTodos?: SubTodoItem[]
    remindTime?: number
    remindRepeatType?: RemindRepeatType
    createdAt?: number
    nextId: number
    nextSortId: number
  }): Promise<CloudTodoParsed> {
    let attemptId = Math.max(1, params.nextId)
    const hasSubs = Boolean(params.subTodos && params.subTodos.length > 0)
    const cleanSubs = (params.subTodos || []).map((s) => ({
      content: s.content,
      isFinish: params.done ? true : Boolean(s.isFinish)
    }))
    const contentField = hasSubs
      ? JSON.stringify({
          title: params.text,
          isExpand: true,
          subTodoEntities: cleanSubs
        })
      : params.text
    const plainTextField = hasSubs
      ? [params.text, ...cleanSubs.map((s) => s.content)].join('\n')
      : params.text

    const hasRemind = Boolean(params.remindTime && params.remindTime > 0)
    const rTime = hasRemind ? Number(params.remindTime) : 0
    const rRepeat = hasRemind && !params.done ? (params.remindRepeatType ?? 0) : 0

    for (let attempt = 0; attempt < 3; attempt++) {
      const now = Date.now()
      const createdTs = params.createdAt || now
      const recordPayload = {
        type: 'entity',
        contentJson: {
          listType: hasSubs ? 1 : 0,
          content: contentField,
          plainText: plainTextField,
          isFinish: params.done ? 1 : 0,
          markFinishTime: params.done ? now : 0,
          remindType: hasRemind ? 2 : 0,
          remindRepeatType: rRepeat,
          remindTime: rTime,
          firstRemindTime: rTime,
          audioFileField: '',
          audioFileName: '',
          audioFileSize: 0,
          createTime: createdTs,
          lastModifiedTime: now,
          inputType: 0,
          id: attemptId,
          customSortId: params.nextSortId,
          expireTime: rTime,
          hideType: 0,
          folderId: 0,
          colorLabel: 0,
          source: 0,
          localStatus: 0,
          serverStatus: 0,
          is_finish: false,
          assets: []
        }
      }

      const resp = await this.requestJson<any>('/todo/v1/user/records', {
        method: 'POST',
        form: {
          record: JSON.stringify(recordPayload)
        }
      })

      const data = resp?.data !== undefined ? resp.data : resp || {}
      if (data.conflictType === 'uniqueKey') {
        attemptId += Math.floor(Math.random() * 5) + 1
        continue
      }

      const createdRecord = data.record
      const parsed = this.parseCloudTodoRecord(createdRecord)
      if (parsed) return parsed

      const fallbackCloudId = String(createdRecord?.id ?? attemptId)
      return {
        cloudId: fallbackCloudId,
        eTag: String(createdRecord?.eTag ?? '1'),
        syncId: String(createdRecord?.contentJson?.entity?.syncId ?? fallbackCloudId),
        customSortId: params.nextSortId,
        text: params.text,
        subTodos: hasSubs ? cleanSubs : undefined,
        done: params.done,
        remindTime: hasRemind ? rTime : undefined,
        remindRepeatType: rRepeat as RemindRepeatType,
        rawEntity: recordPayload.contentJson,
        createdAt: createdTs,
        updatedAt: now
      }
    }

    throw new Error('CREATE_TODO_CONFLICT')
  }

  async updateTodoRecord(item: TodoItem): Promise<CloudTodoParsed | null> {
    if (!item.cloudId) return null
    const cloudId = String(item.cloudId)
    const now = Date.now()
    const base = item.rawEntity ? { ...item.rawEntity } : {}
    delete base.encryptInfo
    delete base.complex
    delete base.contentSHA1

    const hasSubs = Boolean(item.subTodos && item.subTodos.length > 0)
    const listType = hasSubs ? 1 : 0
    let content = item.text
    let plainText = item.text

    if (hasSubs && item.subTodos) {
      const updatedSubs = item.subTodos.map((s) => ({
        content: s.content,
        isFinish: Boolean(s.isFinish)
      }))
      content = JSON.stringify({
        title: item.text,
        isExpand: true,
        subTodoEntities: updatedSubs
      })
      plainText = [item.text, ...updatedSubs.map((s) => s.content)].join('\n')
    }

    const hasRemind = Boolean(item.remindTime && item.remindTime > 0)
    const rTime = hasRemind ? Number(item.remindTime) : 0
    const prevFirstTs = Number(base.firstRemindTime || 0)
    const firstRemindTime = hasRemind ? (prevFirstTs > 0 ? prevFirstTs : rTime) : 0
    const remindRepeatType = hasRemind ? (item.done ? 0 : (item.remindRepeatType ?? 0)) : 0

    const updatedContentJson = {
      audioFileField: '',
      audioFileName: '',
      audioFileSize: 0,
      createTime: item.createdAt || now,
      inputType: 0,
      id: base.id ?? 0,
      customSortId: item.customSortId ?? 1048576,
      hideType: 0,
      folderId: 0,
      colorLabel: 0,
      source: 0,
      localStatus: 0,
      serverStatus: 0,
      is_finish: false,
      assets: [],
      ...base,
      listType,
      content,
      plainText,
      remindType: hasRemind ? 2 : 0,
      remindRepeatType,
      remindTime: rTime,
      firstRemindTime,
      expireTime: rTime,
      isFinish: item.done ? 1 : 0,
      markFinishTime: item.done ? now : 0,
      lastModifiedTime: now
    }

    const sendWithETag = async (eTagToUse: string): Promise<any> => {
      const recordWrapper = {
        id: cloudId,
        eTag: eTagToUse,
        type: 'entity',
        contentJson: updatedContentJson
      }
      return this.requestJson<any>(`/todo/v1/user/records/${encodeURIComponent(cloudId)}/update`, {
        method: 'POST',
        form: {
          previousETag: eTagToUse,
          record: JSON.stringify(recordWrapper)
        }
      })
    }

    let resp = await sendWithETag(String(item.eTag ?? '0'))
    let respPayload = resp?.data !== undefined ? resp.data : resp || {}
    if (respPayload?.conflictType === 'eTag' && respPayload?.conflictRecord?.eTag !== undefined) {
      resp = await sendWithETag(String(respPayload.conflictRecord.eTag))
      respPayload = resp?.data !== undefined ? resp.data : resp || {}
    }

    const updatedRecord = respPayload?.record
    return updatedRecord ? this.parseCloudTodoRecord(updatedRecord) : null
  }

  async deleteTodoRecord(cloudId: string, eTag: string): Promise<void> {
    await this.requestJson<any>(`/todo/v1/user/records/${encodeURIComponent(String(cloudId))}/delete`, {
      method: 'POST',
      form: {
        prevETag: String(eTag)
      }
    })
  }

  // ==================== 小米云官方笔记 API (/note/...) ====================

  async fetchFullPage(): Promise<{
    entries: CloudNoteSummary[]
    folders: NoteFolder[]
    syncTag: string
  }> {
    const ts = Date.now()
    const resp = await this.requestJson<any>(`/note/full/page/?ts=${ts}&limit=200`)
    const rawData = resp?.data || {}
    const rawFolders: any[] = Array.isArray(rawData.folders) ? rawData.folders : []
    const rawEntries: any[] = Array.isArray(rawData.entries) ? rawData.entries : []

    const folders: NoteFolder[] = rawFolders
      .filter((f) => !f.deleted)
      .map((f) => ({
        id: String(f.id),
        subject: String(f.subject || '未命名文件夹')
      }))

    const entries: CloudNoteSummary[] = rawEntries
      .filter((e) => !e.deleted)
      .map((e) => {
        const { title } = parseExtraInfo(e.extraInfo)
        return {
          id: String(e.id),
          tag: String(e.tag || e.id),
          folderId: String(e.folderId ?? '0'),
          colorId: Number(e.colorId ?? 0),
          title: title || '',
          snippet: String(e.snippet || '').trim(),
          createDate: Number(e.createDate || ts),
          modifyDate: Number(e.modifyDate || ts),
          extraInfoRaw: typeof e.extraInfo === 'string' ? e.extraInfo : undefined
        }
      })

    return {
      entries,
      folders,
      syncTag: String(rawData.syncTag || '')
    }
  }

  async fetchNoteDetail(noteId: string): Promise<CloudNoteDetail> {
    const ts = Date.now()
    const resp = await this.requestJson<any>(`/note/note/${encodeURIComponent(noteId)}/?ts=${ts}`)
    const entry = resp?.data?.entry
    if (!entry) {
      throw new Error(`NOTE_NOT_FOUND_${noteId}`)
    }
    const extraInfoRaw = typeof entry.extraInfo === 'string' ? entry.extraInfo : undefined
    const { title } = parseExtraInfo(extraInfoRaw)
    const rawXml = String(entry.content || '')
    const parsed = parseMiNoteXmlToPlain(rawXml, extraInfoRaw)

    return {
      id: String(entry.id),
      tag: String(entry.tag || entry.id),
      folderId: String(entry.folderId ?? '0'),
      colorId: Number(entry.colorId ?? 0),
      title: title || parsed.content.split('\n')[0]?.slice(0, 28) || '无标题笔记',
      snippet: parsed.snippet || String(entry.snippet || ''),
      content: parsed.content,
      rawXml,
      hasRichMedia: parsed.hasRichMedia,
      createDate: Number(entry.createDate || ts),
      modifyDate: Number(entry.modifyDate || ts),
      extraInfoRaw
    }
  }

  async createNote(params: {
    title: string
    rawXml: string
    folderId?: string
    colorId?: number
  }): Promise<{ id: string; tag: string; modifyDate: number }> {
    const entryPayload = {
      folderId: params.folderId && params.folderId !== '0' ? params.folderId : 0,
      colorId: params.colorId ?? 0,
      content: params.rawXml,
      extraInfo: JSON.stringify({ title: params.title })
    }

    const resp = await this.requestJson<any>('/note/note', {
      method: 'POST',
      form: {
        entry: JSON.stringify(entryPayload)
      }
    })

    const created = resp?.data?.entry || {}
    return {
      id: String(created.id),
      tag: String(created.tag || created.id),
      modifyDate: Number(created.modifyDate || Date.now())
    }
  }

  async updateNote(params: {
    id: string
    tag: string
    title: string
    rawXml: string
    folderId?: string
    colorId?: number
  }): Promise<{ id: string; tag: string; modifyDate: number }> {
    const sendUpdate = async (tagToUse: string): Promise<any> => {
      const entryPayload = {
        id: params.id,
        tag: tagToUse,
        folderId: params.folderId && params.folderId !== '0' ? params.folderId : 0,
        colorId: params.colorId ?? 0,
        content: params.rawXml,
        extraInfo: JSON.stringify({ title: params.title })
      }
      return this.requestJson<any>(`/note/note/${encodeURIComponent(params.id)}`, {
        method: 'POST',
        form: {
          entry: JSON.stringify(entryPayload)
        }
      })
    }

    try {
      const resp = await sendUpdate(params.tag)
      const updated = resp?.data?.entry || {}
      return {
        id: String(updated.id || params.id),
        tag: String(updated.tag || params.tag),
        modifyDate: Number(updated.modifyDate || Date.now())
      }
    } catch {
      const latest = await this.fetchNoteDetail(params.id)
      const resp = await sendUpdate(latest.tag)
      const updated = resp?.data?.entry || {}
      return {
        id: String(updated.id || params.id),
        tag: String(updated.tag || latest.tag),
        modifyDate: Number(updated.modifyDate || Date.now())
      }
    }
  }

  async deleteNote(id: string, tag: string): Promise<void> {
    await this.requestJson<any>(`/note/full/${encodeURIComponent(id)}/delete`, {
      method: 'POST',
      form: {
        tag,
        purge: 'false'
      }
    })
  }
}
