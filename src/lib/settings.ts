import type { RecordMode } from './recording'

/**
 * The only module that reads or writes settings.
 *
 * Working copy: chrome.storage.local (the panel and content scripts read it).
 * Mirror: chrome.storage.sync, for the small allow-listed keys below, so settings follow the user
 * across Chrome profiles. Reports, media, drafts, connections and tokens never go to sync.
 * Where both exist, sync wins (Chrome's last-write-wins model; no merge).
 */
export type Settings = {
  v: 1
  recordMode: RecordMode
  recordSeconds: 30 | 60
  /** Opt-in "last N seconds" activity buffer (steps and logs, not video). Off by default. */
  bufferOn: boolean
  bufferSeconds: 15 | 30 | 60
}

export const SETTINGS_KEY = 'settings'
export const TEMPLATES_KEY = 'peekaboo.templates'
export const BANNERS_KEY = 'peekaboo.banners'
export const SYNC_ON_KEY = 'peekaboo.syncOn'
export const SYNC_ERROR_KEY = 'peekaboo.syncError'

/** Keys that may be mirrored to sync. Anything else is refused. */
export const SYNC_KEYS: readonly string[] = [SETTINGS_KEY, TEMPLATES_KEY, BANNERS_KEY]

export const DEFAULT_SETTINGS: Settings = { v: 1, recordMode: 'max', recordSeconds: 60, bufferOn: false, bufferSeconds: 30 }

/** Accepts anything stored (also the V1 shape without `v`) and returns a valid Settings. */
export function normalizeSettings(value: unknown): Settings {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Settings>
  return {
    v: 1,
    recordMode: raw.recordMode === 'rolling' ? 'rolling' : 'max',
    recordSeconds: raw.recordSeconds === 30 ? 30 : 60,
    bufferOn: raw.bufferOn === true,
    bufferSeconds: raw.bufferSeconds === 15 ? 15 : raw.bufferSeconds === 60 ? 60 : 30,
  }
}

// ---- sync guard -------------------------------------------------------------------------------

const SECRET_KEY = /"(token|pat|apiKey|api_key|password|secret|authorization)"\s*:/i
/** Chrome allows about 100 KB in total and 8 KB per item; stay well under both. */
export const SYNC_TOTAL_LIMIT = 80_000
// 2,000 characters stay under the 8 KB item limit even when every character takes 3 bytes in UTF-8.
const CHUNK = 2_000

/** Throws when a value must not be mirrored to sync: a key outside the allow-list, or anything that looks like a secret. */
export function assertSyncSafe(key: string, value: unknown): string {
  if (!SYNC_KEYS.includes(key)) throw new Error(`"${key}" is never synced`)
  const json = JSON.stringify(value)
  if (SECRET_KEY.test(json)) throw new Error(`"${key}" looks like it holds a token or password and is never synced`)
  if (json.length > SYNC_TOTAL_LIMIT) throw new Error('Too much settings data to sync. Remove a template or shorten its body.')
  return json
}

/** Splits JSON into items under Chrome's per-item limit: key#n holds the count, key#0.. hold the pieces. */
export function toChunks(key: string, json: string): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  const count = Math.max(1, Math.ceil(json.length / CHUNK))
  for (let i = 0; i < count; i += 1) out[`${key}#${i}`] = json.slice(i * CHUNK, (i + 1) * CHUNK)
  out[`${key}#n`] = count
  return out
}

export function fromChunks(key: string, all: Record<string, unknown>): unknown {
  const count = all[`${key}#n`]
  if (typeof count !== 'number') return undefined
  let json = ''
  for (let i = 0; i < count; i += 1) {
    const piece = all[`${key}#${i}`]
    if (typeof piece !== 'string') return undefined
    json += piece
  }
  try {
    return JSON.parse(json)
  } catch {
    return undefined
  }
}

// ---- storage ----------------------------------------------------------------------------------

export async function isSyncOn(): Promise<boolean> {
  const stored = await chrome.storage.local.get(SYNC_ON_KEY)
  return stored[SYNC_ON_KEY] !== false
}

export async function setSyncOn(on: boolean): Promise<void> {
  await chrome.storage.local.set({ [SYNC_ON_KEY]: on })
  if (on) await pullFromSync()
}

// Writes run one after another so a fast second change cannot be overwritten by a slow first one.
let queue: Promise<unknown> = Promise.resolve()

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job)
  queue = next.catch(() => undefined)
  return next
}

async function setSyncError(message: string | null): Promise<void> {
  if (message) await chrome.storage.local.set({ [SYNC_ERROR_KEY]: message }).catch(() => undefined)
  else await chrome.storage.local.remove(SYNC_ERROR_KEY).catch(() => undefined)
}

async function mirror(key: string, value: unknown): Promise<void> {
  if (!(await isSyncOn())) return
  try {
    // A refused or oversized value leaves the previous sync payload untouched.
    const json = assertSyncSafe(key, value)
    const old = await chrome.storage.sync.get(null)
    const next = toChunks(key, json)
    await chrome.storage.sync.set(next)
    const stale = Object.keys(old).filter((name) => name.startsWith(`${key}#`) && !(name in next))
    if (stale.length) await chrome.storage.sync.remove(stale)
    await setSyncError(null)
  } catch (error) {
    await setSyncError(error instanceof Error ? error.message : 'Could not sync settings')
  }
}

/** Saves a syncable value locally, then mirrors it to sync. Local never fails because sync did. */
export function saveSynced(key: string, value: unknown): Promise<void> {
  return enqueue(async () => {
    await chrome.storage.local.set({ [key]: value })
    await mirror(key, value)
  })
}

export async function loadLocal<T>(key: string, fallback: T): Promise<T> {
  const stored = await chrome.storage.local.get(key)
  return (stored[key] as T | undefined) ?? fallback
}

/**
 * Brings sync and local together: a value in sync replaces the local copy (sync wins);
 * a value only in local is pushed once. Safe to call often. Does nothing when sync is off or unavailable.
 */
export function pullFromSync(): Promise<void> {
  return enqueue(async () => {
    if (!(await isSyncOn())) return
    try {
      const remote = await chrome.storage.sync.get(null)
      const local = await chrome.storage.local.get(SYNC_KEYS as string[])
      for (const key of SYNC_KEYS) {
        const incoming = fromChunks(key, remote)
        if (incoming !== undefined) {
          if (JSON.stringify(incoming) !== JSON.stringify(local[key])) await chrome.storage.local.set({ [key]: incoming })
        } else if (local[key] !== undefined) {
          await mirror(key, local[key])
        }
      }
    } catch {
      /* sync is unavailable (policy, offline): local keeps working */
    }
  })
}

export async function loadSettings(): Promise<Settings> {
  return normalizeSettings((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY])
}

export function saveSettings(settings: Settings): Promise<void> {
  return saveSynced(SETTINGS_KEY, normalizeSettings(settings))
}

/** Calls back when a local key changes in any extension page (also when sync brings a new value). Returns an unsubscribe function. */
export function onLocalChanged(key: string, callback: (value: unknown) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[key]) callback(changes[key].newValue)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

export function onSettingsChanged(callback: (settings: Settings) => void): () => void {
  return onLocalChanged(SETTINGS_KEY, (value) => callback(normalizeSettings(value)))
}
