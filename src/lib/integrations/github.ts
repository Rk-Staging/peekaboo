import { request } from './client'
import { IntegrationError, type ProviderClient } from './types'

const API = 'https://api.github.com'
// shortcut: gists show files up to about 1 MB; a bigger HTML report is left out and the comment says to use the ZIP.
const MAX_GIST_FILE = 900_000

function headers(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  }
}

function repoOf(destination: Record<string, string>): string {
  const repo = (destination.repo ?? '').trim()
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new IntegrationError('invalid', 'Enter the repository as owner/name.')
  return repo
}

/**
 * GitHub Issues. Issue tokens cannot attach files, so the evidence (report.html with inlined screenshots,
 * plus report.md) goes into a SECRET gist and the issue gets a comment with its link. Nothing is committed
 * to the repository. A token without the `gist` scope still creates the issue and says what to add.
 */
export const github: ProviderClient = {
  label: 'GitHub',
  async test(connection) {
    const user = await request<{ login: string }>('GitHub', `${API}/user`, { headers: headers(connection.token) })
    repoOf(connection.destination)
    return user.login
  },
  async create(connection, input, progress) {
    const repo = repoOf(connection.destination)
    progress('Creating issue…')
    const issue = await request<{ number: number; html_url: string }>('GitHub', `${API}/repos/${repo}/issues`, {
      method: 'POST',
      headers: headers(connection.token),
      body: JSON.stringify({ title: input.title, body: input.markdown }),
    })
    const created = { key: `#${issue.number}`, url: issue.html_url }
    if (!input.files.length) return created
    progress('Uploading evidence to a secret gist…')
    const html = await input.html()
    const files: Record<string, { content: string }> = { 'report.md': { content: input.markdown } }
    if (html.length <= MAX_GIST_FILE) files['report.html'] = { content: html }
    let comment: string
    let note: string | undefined
    try {
      const gist = await request<{ html_url: string }>('GitHub', `${API}/gists`, {
        method: 'POST',
        headers: headers(connection.token),
        body: JSON.stringify({ public: false, description: `Peekaboo evidence for ${repo}${created.key}`, files }),
      })
      comment = `Evidence from Peekaboo (secret gist): ${gist.html_url}\n\nDownload \`report.html\` and open it in a browser to see ${input.files.length} attachment(s).${files['report.html'] ? '' : ' The HTML report was too large for a gist; ask the reporter for the ZIP export.'}`
    } catch (error) {
      if (!(error instanceof IntegrationError) || (error.kind !== 'forbidden' && error.kind !== 'notfound' && error.kind !== 'auth')) throw error
      note = 'Issue created, but the token cannot create gists. Add the "gist" permission to attach screenshots.'
      comment = `Peekaboo captured ${input.files.length} attachment(s) that could not be uploaded (the token has no gist scope). Ask the reporter for the ZIP or HTML export.`
    }
    await request('GitHub', `${API}/repos/${repo}/issues/${issue.number}/comments`, {
      method: 'POST',
      headers: headers(connection.token),
      body: JSON.stringify({ body: comment }),
    })
    return { ...created, note }
  },
}
