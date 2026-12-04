import type { Provider } from './types'
import { IntegrationError } from './types'

/** Default API hosts, also listed in manifest `optional_host_permissions`. */
export const PROVIDER_HOSTS: Record<Provider, string[]> = {
  github: ['https://api.github.com/*', 'https://uploads.github.com/*'],
  jira: ['https://*.atlassian.net/*'],
  trello: ['https://api.trello.com/*'],
  azure: ['https://dev.azure.com/*', 'https://*.visualstudio.com/*'],
  linear: ['https://api.linear.app/*', 'https://uploads.linear.app/*'],
}

/** Checks a user-typed base URL. Only https is accepted; returns the clean URL without a trailing slash. */
export function cleanBaseUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new IntegrationError('invalid', 'Enter the full address, starting with https://')
  }
  if (url.protocol !== 'https:') throw new IntegrationError('invalid', 'Only https:// addresses are allowed.')
  if (url.username || url.password) throw new IntegrationError('invalid', 'Do not put a user name or password in the address.')
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

/** The origins to ask for: the provider's hosts plus a self-hosted or custom origin the user typed. */
export function originsFor(provider: Provider, baseUrl?: string): string[] {
  const origins = [...PROVIDER_HOSTS[provider]]
  if (baseUrl) {
    const origin = `${new URL(cleanBaseUrl(baseUrl)).origin}/*`
    if (!origins.includes(origin)) origins.push(origin)
  }
  return origins
}

/**
 * Asks Chrome for access to the tracker's hosts. Must run from a click (Connect).
 * Chrome answers at once, without a prompt, when access is already granted.
 */
export async function ensurePermission(provider: Provider, baseUrl?: string): Promise<void> {
  const origins = originsFor(provider, baseUrl)
  let granted = false
  try {
    granted = await chrome.permissions.request({ origins })
  } catch {
    granted = false
  }
  if (!granted) {
    throw new IntegrationError('permission', 'Peekaboo needs permission to reach this tracker. Press Connect again and choose Allow. Nothing was saved.')
  }
}
