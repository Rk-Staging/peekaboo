import { request } from './client'
import { IntegrationError, type ProviderClient } from './types'

const API = 'https://api.trello.com/1'

// Trello auth is the user's own API key + token (no Peekaboo app key is shipped), sent as query parameters.
function auth(key: string, token: string): string {
  return `key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`
}

export const trello: ProviderClient = {
  label: 'Trello',
  async test(connection) {
    if (!connection.user) throw new IntegrationError('invalid', 'Enter your Trello API key.')
    const me = await request<{ fullName?: string; username: string }>('Trello', `${API}/members/me?${auth(connection.user, connection.token)}`)
    if (!connection.destination.listId?.trim()) throw new IntegrationError('invalid', 'Enter the id of the list new cards go to.')
    return me.fullName || me.username
  },
  async create(connection, input, progress) {
    const key = auth(connection.user ?? '', connection.token)
    progress('Creating card…')
    const card = await request<{ id: string; shortUrl: string; idShort?: number }>('Trello', `${API}/cards?${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idList: connection.destination.listId.trim(), name: input.title.slice(0, 500), desc: input.markdown.slice(0, 16000) }),
    })
    for (let i = 0; i < input.files.length; i += 1) {
      const file = input.files[i]
      progress(`Uploading attachment ${i + 1}/${input.files.length}…`)
      const form = new FormData()
      form.append('file', file.blob, file.name)
      form.append('name', file.name)
      await request('Trello', `${API}/cards/${encodeURIComponent(card.id)}/attachments?${key}`, { method: 'POST', body: form })
    }
    return { key: card.idShort ? `#${card.idShort}` : 'card', url: card.shortUrl }
  },
}
