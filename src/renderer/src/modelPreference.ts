import type { OutfitId } from '../../shared/types'

export const MODEL_PREFERENCE_KEY = 'control-panel.model'

interface ModelStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function loadModelPreference(
  storage: ModelStorage | null = safeLocalStorage()
): OutfitId | null {
  if (!storage) return null
  try {
    const value = storage.getItem(MODEL_PREFERENCE_KEY)?.trim()
    return value || null
  } catch {
    return null
  }
}

export function saveModelPreference(
  storage: ModelStorage | null,
  id: OutfitId
): void {
  if (!storage) return
  try {
    storage.setItem(MODEL_PREFERENCE_KEY, id)
  } catch {
    return
  }
}

function safeLocalStorage(): ModelStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
