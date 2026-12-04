import type { RecordMode } from './recording'

/**
 * Typed settings kept in chrome.storage.local under the same `settings` key V1 used,
 * so nothing a user already chose is lost. Tokens never go here (see PHASE_2_PLAN.md section 0).
 */
export type Settings = {
  v: 1
  recordMode: RecordMode
  recordSeconds: 30 | 60
}

export const SETTINGS_KEY = 'settings'

export const DEFAULT_SETTINGS: Settings = { v: 1, recordMode: 'max', recordSeconds: 60 }

/** Accepts anything stored (also the V1 shape without `v`) and returns a valid Settings. */
export function normalizeSettings(value: unknown): Settings {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Settings>
  return {
    v: 1,
    recordMode: raw.recordMode === 'rolling' ? 'rolling' : 'max',
    recordSeconds: raw.recordSeconds === 30 ? 30 : 60,
  }
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY)
  return normalizeSettings(stored[SETTINGS_KEY])
}

// Writes run one after another so a fast second change cannot be overwritten by a slow first one.
let queue: Promise<unknown> = Promise.resolve()

export function saveSettings(settings: Settings): Promise<void> {
  const next = queue.then(() => chrome.storage.local.set({ [SETTINGS_KEY]: normalizeSettings(settings) }))
  queue = next.catch(() => undefined)
  return next
}

/** Calls back when settings change in any extension page. Returns an unsubscribe function. */
export function onSettingsChanged(callback: (settings: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[SETTINGS_KEY]) callback(normalizeSettings(changes[SETTINGS_KEY].newValue))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
