import type { Severity } from '../../shared/types'
import { request } from './client'
import { IntegrationError, type ProviderClient } from './types'

const API = 'https://api.linear.app/graphql'
const PRIORITY: Record<Severity, number> = { critical: 1, high: 2, medium: 3, low: 4 }

type Gql<T> = { data?: T; errors?: { message: string; extensions?: { type?: string; code?: string } }[] }

async function gql<T>(token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const result = await request<Gql<T>>('Linear', API, {
    method: 'POST',
    // Personal API keys go in Authorization as-is (no "Bearer").
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (result?.errors?.length) {
    const first = result.errors[0]
    if (/auth/i.test(`${first.extensions?.type ?? ''} ${first.extensions?.code ?? ''} ${first.message}`)) {
      throw new IntegrationError('auth', 'Linear rejected the API key. Reconnect it in Settings.', 401)
    }
    throw new IntegrationError('invalid', 'Linear refused the request. Check the team id in Settings.')
  }
  if (!result?.data) throw new IntegrationError('invalid', 'Linear sent an empty answer.')
  return result.data
}

/** Linear GraphQL. Files are uploaded first (fileUpload, then PUT), then linked in the issue description. */
export const linear: ProviderClient = {
  label: 'Linear',
  async test(connection) {
    const data = await gql<{ viewer: { id: string; name: string } }>(connection.token, 'query { viewer { id name } }')
    if (!connection.destination.teamId?.trim()) throw new IntegrationError('invalid', 'Enter the Linear team id.')
    return data.viewer.name
  },
  async create(connection, input, progress) {
    const links: string[] = []
    for (let i = 0; i < input.files.length; i += 1) {
      const file = input.files[i]
      progress(`Uploading attachment ${i + 1}/${input.files.length}…`)
      const data = await gql<{ fileUpload: { success: boolean; uploadFile: { uploadUrl: string; assetUrl: string; headers: { key: string; value: string }[] } } }>(
        connection.token,
        'mutation($contentType: String!, $filename: String!, $size: Int!) { fileUpload(contentType: $contentType, filename: $filename, size: $size) { success uploadFile { uploadUrl assetUrl headers { key value } } } }',
        { contentType: file.mime, filename: file.name, size: file.blob.size },
      )
      const upload = data.fileUpload.uploadFile
      const headers: Record<string, string> = { 'Content-Type': file.mime, 'Cache-Control': 'public, max-age=31536000' }
      for (const header of upload.headers) headers[header.key] = header.value
      await request('Linear', upload.uploadUrl, { method: 'PUT', headers, body: file.blob })
      links.push(file.mime.startsWith('image/') ? `![${file.name}](${upload.assetUrl})` : `[${file.name}](${upload.assetUrl})`)
    }
    progress('Creating issue…')
    const description = links.length ? `${input.markdown}\n\n## Evidence\n${links.join('\n')}` : input.markdown
    const data = await gql<{ issueCreate: { success: boolean; issue: { identifier: string; url: string } } }>(
      connection.token,
      'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }',
      { input: { teamId: connection.destination.teamId.trim(), title: input.title.slice(0, 250), description, priority: PRIORITY[input.severity] } },
    )
    if (!data.issueCreate.success) throw new IntegrationError('invalid', 'Linear did not create the issue.')
    return { key: data.issueCreate.issue.identifier, url: data.issueCreate.issue.url }
  },
}
