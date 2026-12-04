// Pure helpers for the environment details. Only key NAMES are ever read, never values.

const MAX_KEYS = 100
const MAX_NAME = 80

/** Sorted, unique, trimmed, at most 100 names of 80 characters. */
export function capKeys(keys: string[]): string[] {
  return [...new Set(keys.map((key) => key.slice(0, MAX_NAME)).filter(Boolean))].sort().slice(0, MAX_KEYS)
}

/** Cookie names from a `document.cookie` string ("a=1; b=2"). The values are dropped here. HttpOnly cookies never appear in it. */
export function cookieNames(cookie: string): string[] {
  return capKeys(
    cookie
      .split(';')
      .map((part) => part.split('=')[0].trim())
      .filter(Boolean),
  )
}
