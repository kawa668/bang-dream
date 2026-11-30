import type { BrowserWindow } from 'electron'
import { RendererRecoveryPolicy } from './rendererRecovery'
import { isTrustedRendererUrl } from './security/trustedRenderer'

export interface OutputWindowWiringOptions {
  rendererEntryUrl: string
  devRendererUrl?: string
  isQuitting: () => boolean
  onInteractionReset: (win: BrowserWindow) => void
  onClosed: (win: BrowserWindow) => void
  onRecoveryExhausted: (win: BrowserWindow) => void
}

export function wireOutputWindow(
  win: BrowserWindow,
  options: OutputWindowWiringOptions
): void {
  options.onInteractionReset(win)
  const recovery = new RendererRecoveryPolicy(
    () => {
      if (options.isQuitting() || win.isDestroyed()) return
      win.webContents.reload()
    },
    {
      onExhausted: () => {
        if (options.isQuitting() || win.isDestroyed()) return
        options.onRecoveryExhausted(win)
      }
    }
  )
  const guardNavigation = (event: Electron.Event, url: string): void => {
    if (!isTrustedRendererUrl(
      url,
      options.rendererEntryUrl,
      options.devRendererUrl
    )) {
      event.preventDefault()
    }
  }

  win.webContents.on('will-navigate', guardNavigation)
  win.webContents.on('will-redirect', guardNavigation)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('did-finish-load', () => {
    recovery.handleLoaded()
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    options.onInteractionReset(win)
    if (options.isQuitting() || win.isDestroyed() || details.reason === 'clean-exit') {
      return
    }
    recovery.handleGone()
  })
  win.on('closed', () => {
    recovery.dispose()
    options.onInteractionReset(win)
    options.onClosed(win)
  })
}
