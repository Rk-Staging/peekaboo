export type QuickAction = 'screenshot' | 'fullpage' | 'record'

/** Maps a manifest command name to a quick-capture action. `_execute_action` (open the panel) is handled by Chrome itself. */
export function commandAction(name: string): QuickAction | null {
  switch (name) {
    case 'peekaboo-screenshot':
      return 'screenshot'
    case 'peekaboo-fullpage':
      return 'fullpage'
    case 'peekaboo-record':
      return 'record'
    default:
      return null
  }
}
