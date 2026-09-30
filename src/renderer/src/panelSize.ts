export interface PanelSize {
  width: number
  height: number
}

export const PANEL_SIZE_STORAGE_KEY = 'control-panel.size'
export const DEFAULT_PANEL_SIZE: PanelSize = {
  width: 420,
  height: 620
}

export interface PanelSizeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function parsePanelSize(value: unknown): PanelSize | null {
  if (typeof value !== 'object' || value === null) return null
  const candidate = value as Record<string, unknown>
  const width = candidate.width
  const height = candidate.height
  if (
    typeof width !== 'number'
    || typeof height !== 'number'
    || !Number.isFinite(width)
    || !Number.isFinite(height)
    || width <= 0
    || height <= 0
  ) {
    return null
  }
  return { width, height }
}

export function getPanelSizeStorage(): PanelSizeStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function loadPanelSize(storage?: PanelSizeStorage | null): PanelSize {
  const resolvedStorage = storage === undefined ? getPanelSizeStorage() : storage
  if (!resolvedStorage) return { ...DEFAULT_PANEL_SIZE }
  try {
    const raw = resolvedStorage.getItem(PANEL_SIZE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PANEL_SIZE }
    return parsePanelSize(JSON.parse(raw)) ?? { ...DEFAULT_PANEL_SIZE }
  } catch {
    return { ...DEFAULT_PANEL_SIZE }
  }
}

export function savePanelSize(
  storage: PanelSizeStorage | null,
  size: PanelSize
): void {
  if (!storage || !parsePanelSize(size)) return
  try {
    storage.setItem(PANEL_SIZE_STORAGE_KEY, JSON.stringify(size))
  } catch {
    return
  }
}
