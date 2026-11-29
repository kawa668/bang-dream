export interface ShortcutTarget {
  tagName?: string
  isContentEditable?: boolean
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function modelShortcutIndex(
  key: string,
  target: ShortcutTarget | null
): number | null {
  if (target && (target.isContentEditable || EDITABLE_TAGS.has(target.tagName ?? ''))) {
    return null
  }
  const index = ['1', '2', '3', '4'].indexOf(key)
  return index >= 0 ? index : null
}
