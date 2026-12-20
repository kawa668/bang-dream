export const LEGACY_MODEL_PREFERENCE_KEY = 'control-panel.model'

interface LegacyModelStorage {
  removeItem(key: string): void
}

export function clearLegacyModelPreference(
  storage: LegacyModelStorage | null = safeLocalStorage()
): void {
  if (!storage) return
  try {
    storage.removeItem(LEGACY_MODEL_PREFERENCE_KEY)
  } catch {
    return
  }
}

function safeLocalStorage(): LegacyModelStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
