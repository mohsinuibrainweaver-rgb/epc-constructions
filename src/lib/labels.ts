/**
 * A readable label for a stored value that this app version does not know yet.
 *
 * Synced data can outlive the version that created it. If an older or newer
 * client stores (for example) `status.needsReview`, the current client must
 * render something useful instead of passing an undefined translation into
 * the UI and crashing.
 */
export function fallbackLabel(key: unknown): string {
  const raw = String(key ?? '').trim()
  const last = raw.split('.').filter(Boolean).at(-1) ?? raw
  const readable = last
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()

  return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Unknown'
}
