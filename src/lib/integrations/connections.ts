import type { Connection } from './types'

/** Tokens live here and only here. settings.ts refuses to sync this key. */
export const CONNECTIONS_KEY = 'peekaboo.connections'

type Stored = { v: 1; items: Connection[] }

export async function listConnections(): Promise<Connection[]> {
  const raw = (await chrome.storage.local.get(CONNECTIONS_KEY))[CONNECTIONS_KEY] as Stored | undefined
  return Array.isArray(raw?.items) ? raw.items : []
}

export async function getConnection(id: string): Promise<Connection | null> {
  return (await listConnections()).find((item) => item.id === id) ?? null
}

export async function saveConnection(connection: Connection): Promise<void> {
  const items = (await listConnections()).filter((item) => item.id !== connection.id)
  await chrome.storage.local.set({ [CONNECTIONS_KEY]: { v: 1, items: [...items, connection] } satisfies Stored })
}

/** Disconnect: the token is gone from storage at once. */
export async function removeConnection(id: string): Promise<void> {
  const items = (await listConnections()).filter((item) => item.id !== id)
  if (items.length) await chrome.storage.local.set({ [CONNECTIONS_KEY]: { v: 1, items } satisfies Stored })
  else await chrome.storage.local.remove(CONNECTIONS_KEY)
}

/** What the UI may show about a connection: everything except the token. */
export function publicView(connection: Connection): Omit<Connection, 'token'> {
  const { token: _token, ...rest } = connection
  return rest
}
