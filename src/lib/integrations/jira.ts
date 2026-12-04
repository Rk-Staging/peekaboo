import type { Severity } from '../../shared/types'
import { basic, request } from './client'
import { IntegrationError, type ProviderClient } from './types'

const PRIORITY: Record<Severity, string> = { critical: 'Highest', high: 'High', medium: 'Medium', low: 'Low' }

/** Atlassian Document Format from Markdown-ish text: one paragraph per non-empty line, headings kept. */
export function toAdf(markdown: string): unknown {
  const content: unknown[] = []
  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) continue
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      content.push({ type: 'heading', attrs: { level: Math.min(heading[1].length, 6) }, content: [{ type: 'text', text: heading[2].slice(0, 2000) }] })
    } else {
      content.push({ type: 'paragraph', content: [{ type: 'text', text: line.slice(0, 4000) }] })
    }
  }
  return { type: 'doc', version: 1, content: content.slice(0, 400) }
}

/** Jira Cloud REST v3, Basic auth with the account email and an API token. */
export const jira: ProviderClient = {
  label: 'Jira',
  async test(connection) {
    if (!connection.user) throw new IntegrationError('invalid', 'Enter the email of the Atlassian account.')
    const me = await request<{ displayName: string }>('Jira', `${connection.baseUrl}/rest/api/3/myself`, {
      headers: { Authorization: basic(connection.user, connection.token), Accept: 'application/json' },
    })
    if (!connection.destination.project?.trim()) throw new IntegrationError('invalid', 'Enter the project key, for example APP.')
    return me.displayName
  },
  async create(connection, input, progress) {
    const auth = basic(connection.user ?? '', connection.token)
    const fields = {
      project: { key: connection.destination.project.trim() },
      summary: input.title.slice(0, 250),
      issuetype: { name: connection.destination.issueType?.trim() || 'Bug' },
      description: toAdf(input.markdown),
    }
    progress('Creating issue…')
    const post = (body: unknown) =>
      request<{ key: string }>('Jira', `${connection.baseUrl}/rest/api/3/issue`, {
        method: 'POST',
        headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    let issue: { key: string }
    try {
      issue = await post({ fields: { ...fields, priority: { name: PRIORITY[input.severity] } } })
    } catch (error) {
      // A project without that priority (or no priority field at all) answers 400: send again without it.
      if (!(error instanceof IntegrationError) || error.status !== 400) throw error
      issue = await post({ fields })
    }
    for (let i = 0; i < input.files.length; i += 1) {
      const file = input.files[i]
      progress(`Uploading ${file.mime.startsWith('video/') ? 'video' : 'screenshot'} ${i + 1}/${input.files.length}…`)
      const form = new FormData()
      form.append('file', file.blob, file.name)
      await request('Jira', `${connection.baseUrl}/rest/api/3/issue/${encodeURIComponent(issue.key)}/attachments`, {
        method: 'POST',
        headers: { Authorization: auth, Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
        body: form,
      })
    }
    return { key: issue.key, url: `${connection.baseUrl}/browse/${issue.key}` }
  },
}
