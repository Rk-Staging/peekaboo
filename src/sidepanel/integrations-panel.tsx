import { useEffect, useState } from 'preact/hooks'
import { listConnections, removeConnection, saveConnection } from '../lib/integrations/connections'
import { discard, flush, listOutbox } from '../lib/integrations/outbox'
import { cleanBaseUrl, ensurePermission } from '../lib/integrations/permissions'
import { PROVIDERS } from '../lib/integrations/send'
import type { Connection, Provider } from '../lib/integrations/types'
import type { OutboxRow } from '../lib/db'

type FieldSpec = { key: string; label: string; placeholder?: string; secret?: boolean; target: 'token' | 'user' | 'base' | 'dest'; fallback?: string }

/** What each tracker needs. Help text says where the user makes their own token. */
export const PROVIDER_FORMS: Record<Provider, { name: string; help: string; base?: string; fields: FieldSpec[] }> = {
  github: {
    name: 'GitHub Issues',
    help: 'Fine-grained token with Issues: read and write on the repo. Add the "gist" permission to attach screenshots (as a secret gist).',
    base: 'https://api.github.com',
    fields: [
      { key: 'repo', label: 'Repository (owner/name)', placeholder: 'acme/app', target: 'dest' },
      { key: 'token', label: 'Personal access token', secret: true, target: 'token' },
    ],
  },
  jira: {
    name: 'Jira Cloud',
    help: 'Create an API token at id.atlassian.com, Security, API tokens.',
    fields: [
      { key: 'base', label: 'Site address', placeholder: 'https://your-team.atlassian.net', target: 'base' },
      { key: 'user', label: 'Account email', placeholder: 'you@example.com', target: 'user' },
      { key: 'token', label: 'API token', secret: true, target: 'token' },
      { key: 'project', label: 'Project key', placeholder: 'APP', target: 'dest' },
      { key: 'issueType', label: 'Issue type', placeholder: 'Bug', target: 'dest', fallback: 'Bug' },
    ],
  },
  trello: {
    name: 'Trello',
    help: 'Use your own API key and token from trello.com/power-ups/admin. The list id is in the list menu, or add .json to a card URL.',
    base: 'https://api.trello.com',
    fields: [
      { key: 'user', label: 'API key', target: 'user' },
      { key: 'token', label: 'Token', secret: true, target: 'token' },
      { key: 'listId', label: 'List id', target: 'dest' },
    ],
  },
  azure: {
    name: 'Azure DevOps',
    help: 'Personal access token with Work Items: read and write.',
    fields: [
      { key: 'base', label: 'Organization address', placeholder: 'https://dev.azure.com/your-org', target: 'base' },
      { key: 'project', label: 'Project', target: 'dest' },
      { key: 'type', label: 'Work item type', placeholder: 'Bug', target: 'dest', fallback: 'Bug' },
      { key: 'token', label: 'Personal access token', secret: true, target: 'token' },
    ],
  },
  linear: {
    name: 'Linear',
    help: 'Personal API key from Linear, Settings, Security and access. The team id is in the team settings URL or the API explorer.',
    base: 'https://api.linear.app',
    fields: [
      { key: 'teamId', label: 'Team id', target: 'dest' },
      { key: 'token', label: 'API key', secret: true, target: 'token' },
    ],
  },
}

const input = 'w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold'
const small = 'rounded-xl bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-slate-700 disabled:opacity-40'

/** Builds a connection from the form. Throws a safe message when something is missing or not https. */
export function connectionFromForm(provider: Provider, values: Record<string, string>): Connection {
  const form = PROVIDER_FORMS[provider]
  const destination: Record<string, string> = {}
  let token = ''
  let user: string | undefined
  let base = form.base ?? ''
  for (const field of form.fields) {
    const value = (values[field.key] ?? '').trim() || field.fallback || ''
    if (field.target === 'token') token = value
    else if (field.target === 'user') user = value
    else if (field.target === 'base') base = value
    else destination[field.key] = value
  }
  if (!token) throw new Error('Enter the token.')
  return { id: crypto.randomUUID(), provider, baseUrl: cleanBaseUrl(base), displayName: '', token, user, destination, createdAt: Date.now() }
}

export function IntegrationsPanel() {
  const [connections, setConnections] = useState<Connection[]>([])
  const [outbox, setOutbox] = useState<OutboxRow[]>([])
  const [adding, setAdding] = useState<Provider | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    setConnections(await listConnections())
    setOutbox(await listOutbox())
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function connect() {
    if (!adding) return
    setBusy(true)
    setStatus('')
    try {
      const draft = connectionFromForm(adding, values)
      // From this click: Chrome may ask for access to the tracker's address.
      await ensurePermission(adding, draft.baseUrl)
      setStatus('Testing connection…')
      const displayName = await PROVIDERS[adding].test(draft)
      await saveConnection({ ...draft, displayName, lastTestedAt: Date.now() })
      setStatus(`Connected as ${displayName}.`)
      setAdding(null)
      setValues({})
      await refresh()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not connect.')
    } finally {
      setBusy(false)
    }
  }

  async function retest(connection: Connection) {
    setStatus('Testing connection…')
    try {
      const displayName = await PROVIDERS[connection.provider].test(connection)
      await saveConnection({ ...connection, displayName, lastTestedAt: Date.now() })
      setStatus(`${PROVIDER_FORMS[connection.provider].name}: connected as ${displayName}.`)
      await refresh()
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Test failed.')
    }
  }

  async function retry(ids?: string[]) {
    setStatus('Sending waiting reports…')
    const result = await flush({ force: ids })
    setStatus(
      result.sent.length
        ? `Sent ${result.sent.map((item) => item.issue.key).join(', ')}.`
        : result.failed.length
          ? (result.failed[0].lastError ?? 'Still not sent.')
          : 'Nothing was due yet.',
    )
    await refresh()
  }

  return (
    <section className="mt-4" data-testid="connections">
      <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Connections</h3>
      <p className="mt-1 text-[11px] font-semibold leading-relaxed text-slate-500">
        Send a saved report to your own tracker with your own token. The token stays on this device, in this browser, and only goes to that tracker. It is never synced or exported.
      </p>
      <ul className="mt-2 space-y-1">
        {connections.map((connection) => (
          <li key={connection.id} className="rounded-xl border border-slate-200 p-2 text-xs font-bold text-slate-700" data-testid={`connection-${connection.provider}`}>
            <div className="flex items-center justify-between gap-2">
              <span>
                {PROVIDER_FORMS[connection.provider].name}: {connection.displayName}
                <span className="block text-[11px] font-semibold text-slate-400">{Object.values(connection.destination).filter(Boolean).join(' · ') || connection.baseUrl}</span>
              </span>
              <span className="flex gap-1">
                <button type="button" className={small} onClick={() => void retest(connection)}>
                  Test
                </button>
                <button
                  type="button"
                  className={small}
                  data-testid={`disconnect-${connection.provider}`}
                  onClick={() => void removeConnection(connection.id).then(refresh).then(() => setStatus('Disconnected. The token was deleted.'))}
                >
                  Disconnect
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="mt-2 space-y-1 rounded-xl border border-violet-200 bg-violet-50/40 p-2" data-testid="connect-form">
          <p className="text-xs font-extrabold text-slate-800">{PROVIDER_FORMS[adding].name}</p>
          <p className="text-[11px] font-semibold text-slate-500">{PROVIDER_FORMS[adding].help}</p>
          {PROVIDER_FORMS[adding].fields.map((field) => (
            <input
              key={field.key}
              className={input}
              aria-label={field.label}
              data-testid={`connect-${field.key}`}
              type={(field.secret ? 'password' : 'text') as 'text'}
              autoComplete="off"
              spellcheck={false}
              placeholder={field.placeholder ?? field.label}
              value={values[field.key] ?? ''}
              onInput={(event) => setValues((current) => ({ ...current, [field.key]: event.currentTarget.value }))}
            />
          ))}
          <div className="flex gap-1.5">
            <button type="button" data-testid="connect-save" className={small} disabled={busy} onClick={() => void connect()}>
              Test and connect
            </button>
            <button type="button" className={small} onClick={() => { setAdding(null); setValues({}) }}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(Object.keys(PROVIDER_FORMS) as Provider[]).map((provider) => (
            <button key={provider} type="button" className={small} data-testid={`connect-${provider}`} onClick={() => { setAdding(provider); setStatus('') }}>
              Connect {PROVIDER_FORMS[provider].name}
            </button>
          ))}
        </div>
      )}
      {status && (
        <p role="status" data-testid="connections-status" className="mt-2 text-[11px] font-bold text-slate-700">
          {status}
        </p>
      )}
      {outbox.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2" data-testid="outbox">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-amber-900" data-testid="outbox-count">
              {outbox.length} {outbox.length === 1 ? 'report' : 'reports'} waiting
            </p>
            <button type="button" className={small} data-testid="outbox-send-due" onClick={() => void retry()}>
              Send due now
            </button>
          </div>
          <ul className="mt-1 space-y-1">
            {outbox.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-900">
                <span>
                  {PROVIDER_FORMS[row.provider as Provider]?.name ?? row.provider}: {row.lastError}
                </span>
                <span className="flex gap-1">
                  <button type="button" className={small} data-testid="outbox-retry" onClick={() => void retry([row.id])}>
                    Retry
                  </button>
                  <button type="button" className={small} data-testid="outbox-discard" onClick={() => void discard(row.id).then(refresh)}>
                    Discard
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
