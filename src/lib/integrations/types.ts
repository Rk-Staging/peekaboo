import type { Severity } from '../../shared/types'

export type Provider = 'github' | 'jira' | 'trello' | 'azure' | 'linear'

/**
 * One tracker the user connected. Lives only in chrome.storage.local (`peekaboo.connections`).
 * Never copied onto a report, an export, a log line or chrome.storage.sync.
 */
export type Connection = {
  id: string
  provider: Provider
  /** https origin (+ path for Azure DevOps org) the API lives on. */
  baseUrl: string
  /** What the tracker calls the account, from Test connection. */
  displayName: string
  token: string
  /** Jira: account email. Trello: the user's API key. */
  user?: string
  /** GitHub `owner/repo`; Jira `project` + `issueType`; Trello `listId`; Azure `project` + `type`; Linear `teamId`. */
  destination: Record<string, string>
  createdAt: number
  lastTestedAt?: number
}

export type IssueFile = { name: string; mime: string; blob: Blob }

export type CreateIssueInput = {
  title: string
  /** Markdown body from the active template. */
  markdown: string
  severity: Severity
  files: IssueFile[]
  /** The self-contained HTML report, for trackers without a file API we can use (GitHub gist). */
  html: () => Promise<string>
}

export type CreatedIssue = {
  key: string
  url: string
  /** Something the user should know, for example a missing gist scope. */
  note?: string
}

export type Progress = (text: string) => void

export type ProviderClient = {
  label: string
  /** Checks the token and returns the account name to show. */
  test: (connection: Connection) => Promise<string>
  create: (connection: Connection, input: CreateIssueInput, progress: Progress) => Promise<CreatedIssue>
}

export type ErrorKind = 'auth' | 'forbidden' | 'notfound' | 'offline' | 'retry' | 'invalid' | 'permission'

/** An error whose message is safe to show (never contains a token). */
export class IntegrationError extends Error {
  constructor(
    public kind: ErrorKind,
    message: string,
    public status = 0,
    public retryAfterMs = 0,
  ) {
    super(message)
    this.name = 'IntegrationError'
  }

  /** Offline, 429 and 5xx can be queued and retried. 401 / 403 / 404 / 400 need the user. */
  get retryable(): boolean {
    return this.kind === 'offline' || this.kind === 'retry'
  }
}
