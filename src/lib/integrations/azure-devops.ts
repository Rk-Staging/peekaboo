import type { Severity } from '../../shared/types'
import { escapeHtml } from '../html-report'
import { basic, request } from './client'
import { IntegrationError, type ProviderClient } from './types'

const VERSION = 'api-version=7.1'
const SEVERITY: Record<Severity, string> = { critical: '1 - Critical', high: '2 - High', medium: '3 - Medium', low: '4 - Low' }

function project(destination: Record<string, string>): string {
  const name = destination.project?.trim()
  if (!name) throw new IntegrationError('invalid', 'Enter the Azure DevOps project name.')
  return encodeURIComponent(name)
}

/** Azure DevOps work items. PAT as Basic auth with an empty user name. `baseUrl` is the org URL. */
export const azureDevOps: ProviderClient = {
  label: 'Azure DevOps',
  async test(connection) {
    const auth = basic('', connection.token)
    await request('Azure DevOps', `${connection.baseUrl}/_apis/projects?${VERSION}&$top=1`, { headers: { Authorization: auth, Accept: 'application/json' } })
    project(connection.destination)
    return new URL(connection.baseUrl).pathname.replace(/^\/+/, '') || new URL(connection.baseUrl).host
  },
  async create(connection, input, progress) {
    const auth = basic('', connection.token)
    const base = `${connection.baseUrl}/${project(connection.destination)}`
    const type = encodeURIComponent(connection.destination.type?.trim() || 'Bug')
    const ops = [
      { op: 'add', path: '/fields/System.Title', value: input.title.slice(0, 255) },
      { op: 'add', path: '/fields/Microsoft.VSTS.TCM.ReproSteps', value: `<pre>${escapeHtml(input.markdown)}</pre>` },
    ]
    progress('Creating work item…')
    const post = (body: unknown) =>
      request<{ id: number; _links?: { html?: { href: string } } }>('Azure DevOps', `${base}/_apis/wit/workitems/$${type}?${VERSION}`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json-patch+json', Accept: 'application/json' },
        body: JSON.stringify(body),
      })
    let item: { id: number; _links?: { html?: { href: string } } }
    try {
      item = await post([...ops, { op: 'add', path: '/fields/Microsoft.VSTS.Common.Severity', value: SEVERITY[input.severity] }])
    } catch (error) {
      // Work item types without a Severity field answer 400: send again without it.
      if (!(error instanceof IntegrationError) || error.status !== 400) throw error
      item = await post(ops)
    }
    for (let i = 0; i < input.files.length; i += 1) {
      const file = input.files[i]
      progress(`Uploading attachment ${i + 1}/${input.files.length}…`)
      const uploaded = await request<{ url: string }>('Azure DevOps', `${base}/_apis/wit/attachments?fileName=${encodeURIComponent(file.name)}&${VERSION}`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
        body: file.blob,
      })
      await request('Azure DevOps', `${connection.baseUrl}/_apis/wit/workitems/${item.id}?${VERSION}`, {
        method: 'PATCH',
        headers: { Authorization: auth, 'Content-Type': 'application/json-patch+json', Accept: 'application/json' },
        body: JSON.stringify([{ op: 'add', path: '/relations/-', value: { rel: 'AttachedFile', url: uploaded.url, attributes: { comment: file.name } } }]),
      })
    }
    return { key: `#${item.id}`, url: item._links?.html?.href ?? `${base}/_workitems/edit/${item.id}` }
  },
}
