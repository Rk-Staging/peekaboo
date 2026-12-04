import type { AttachmentKind, EnvironmentInfo, NetworkEntry, ConsoleEntry, Severity, Shape } from '../shared/types'

const DB_NAME = 'peekaboo'
// v2 adds the `outbox` store. The upgrade only creates what is missing, so v1 reports, media and drafts stay as they are.
const DB_VERSION = 2

/** A report waiting to be sent to a tracker. Holds no token. Used from milestone 2.2. */
export type OutboxRow = {
  id: string
  createdAt: number
  provider: string
  connectionId: string
  reportId: string
  attempt: number
  nextAttemptAt: number
  lastError?: string
  includeImages?: boolean
  includeVideo?: boolean
}

export type MediaRow = {
  id: string
  name: string
  mime: string
  blob: Blob
}

export type DraftAttachment = {
  id: string
  kind: AttachmentKind
  name: string
  mime: string
  createdAt: number
  shapes: Shape[]
  /** Set after a crop: the marks of the uncropped image. Its pixels live in media row `originalMediaId(id)`. */
  original?: { shapes: Shape[] }
}

export const originalMediaId = (id: string) => `${id}:orig`

export type DraftRow = {
  tabId: number
  title: string
  titleDirty: boolean
  steps: string
  stepsDirty: boolean
  expected: string
  actual: string
  actualDirty: boolean
  severity: Severity
  attachments: DraftAttachment[]
  updatedAt: number
  templateId?: string
  customFields?: Record<string, string>
}

export type ReportAttachment = {
  id: string
  kind: AttachmentKind
  name: string
  mime: string
}

export type ReportRow = {
  id: string
  createdAt: number
  title: string
  severity: Severity
  steps: string
  expected: string
  actual: string
  url: string
  environment: EnvironmentInfo | null
  console: ConsoleEntry[]
  network: NetworkEntry[]
  attachments: ReportAttachment[]
  templateId?: string
  customFields?: Record<string, string>
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'))
  })
}

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('reports')) db.createObjectStore('reports', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'tabId' })
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const db = request.result
        // Let a newer version upgrade: close when another page asks to.
        db.onversionchange = () => {
          db.close()
          databasePromise = null
        }
        resolve(db)
      }
      request.onblocked = () => undefined
      request.onerror = () => {
        databasePromise = null
        reject(request.error)
      }
    })
  }
  return databasePromise
}

async function store(name: 'reports' | 'media' | 'drafts' | 'outbox', mode: IDBTransactionMode) {
  const db = await openDatabase()
  const transaction = db.transaction(name, mode)
  return { transaction, objectStore: transaction.objectStore(name) }
}

export async function putMedia(row: MediaRow): Promise<void> {
  const { transaction, objectStore } = await store('media', 'readwrite')
  objectStore.put(row)
  await transactionDone(transaction)
}

export async function getMedia(id: string): Promise<MediaRow | null> {
  const { transaction, objectStore } = await store('media', 'readonly')
  const row = await requestToPromise(objectStore.get(id) as IDBRequest<MediaRow | undefined>)
  await transactionDone(transaction)
  return row ?? null
}

export async function deleteMedia(id: string): Promise<void> {
  const { transaction, objectStore } = await store('media', 'readwrite')
  objectStore.delete(id)
  objectStore.delete(originalMediaId(id)) // the pre-crop copy, if any
  await transactionDone(transaction)
}

export async function saveDraft(draft: DraftRow): Promise<void> {
  const { transaction, objectStore } = await store('drafts', 'readwrite')
  objectStore.put(draft)
  await transactionDone(transaction)
}

export async function getDraft(tabId: number): Promise<DraftRow | null> {
  const { transaction, objectStore } = await store('drafts', 'readonly')
  const row = await requestToPromise(objectStore.get(tabId) as IDBRequest<DraftRow | undefined>)
  await transactionDone(transaction)
  return row ?? null
}

export async function deleteDraft(tabId: number): Promise<void> {
  const { transaction, objectStore } = await store('drafts', 'readwrite')
  objectStore.delete(tabId)
  await transactionDone(transaction)
}

export async function saveReport(report: ReportRow): Promise<void> {
  const { transaction, objectStore } = await store('reports', 'readwrite')
  objectStore.put(report)
  await transactionDone(transaction)
}

export async function listReports(): Promise<ReportRow[]> {
  const { transaction, objectStore } = await store('reports', 'readonly')
  const rows = await requestToPromise(objectStore.getAll() as IDBRequest<ReportRow[]>)
  await transactionDone(transaction)
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function getReport(id: string): Promise<ReportRow | null> {
  const { transaction, objectStore } = await store('reports', 'readonly')
  const row = await requestToPromise(objectStore.get(id) as IDBRequest<ReportRow | undefined>)
  await transactionDone(transaction)
  return row ?? null
}

export async function deleteReport(id: string): Promise<void> {
  const report = await getReport(id)
  if (report) {
    for (const attachment of report.attachments) {
      await deleteMedia(attachment.id)
    }
  }
  const { transaction, objectStore } = await store('reports', 'readwrite')
  objectStore.delete(id)
  await transactionDone(transaction)
}

export async function pruneOldDrafts(maxAgeMs = 14 * 24 * 60 * 60 * 1000): Promise<void> {
  const { transaction, objectStore } = await store('drafts', 'readonly')
  const drafts = await requestToPromise(objectStore.getAll() as IDBRequest<DraftRow[]>)
  await transactionDone(transaction)
  const cutoff = Date.now() - maxAgeMs
  for (const draft of drafts) {
    if (draft.updatedAt >= cutoff) continue
    for (const attachment of draft.attachments) await deleteMedia(attachment.id)
    await deleteDraft(draft.tabId)
  }
}

export async function deleteAllReports(): Promise<void> {
  for (const report of await listReports()) await deleteReport(report.id)
}

/** Adds an already-stored media item to a tab's draft (creates the draft if there is none). Used by quick capture. */
export async function addAttachmentToDraft(tabId: number, attachment: DraftAttachment): Promise<void> {
  const draft = (await getDraft(tabId)) ?? {
    tabId,
    title: '',
    titleDirty: false,
    steps: '',
    stepsDirty: false,
    expected: '',
    actual: '',
    actualDirty: false,
    severity: 'medium' as Severity,
    attachments: [],
    updatedAt: Date.now(),
  }
  draft.attachments = [...draft.attachments, attachment]
  draft.updatedAt = Date.now()
  await saveDraft(draft)
}

export async function putOutbox(row: OutboxRow): Promise<void> {
  const { transaction, objectStore } = await store('outbox', 'readwrite')
  objectStore.put(row)
  await transactionDone(transaction)
}

export async function listOutbox(): Promise<OutboxRow[]> {
  const { transaction, objectStore } = await store('outbox', 'readonly')
  const rows = await requestToPromise(objectStore.getAll() as IDBRequest<OutboxRow[]>)
  await transactionDone(transaction)
  return rows.sort((a, b) => a.createdAt - b.createdAt)
}

export async function deleteOutbox(id: string): Promise<void> {
  const { transaction, objectStore } = await store('outbox', 'readwrite')
  objectStore.delete(id)
  await transactionDone(transaction)
}
