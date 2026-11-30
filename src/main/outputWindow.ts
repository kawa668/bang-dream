import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { app, BrowserWindow, screen } from 'electron'
import {
  wireOutputWindow,
  type OutputWindowWiringOptions
} from './outputWindowWiring'

export type CreateOutputWindowOptions = OutputWindowWiringOptions

export function createOutputWindow(options: CreateOutputWindowOptions): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const icon = resolveAppIcon()
  const win = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    transparent: true,
    frame: false,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    alwaysOnTop: true,
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  wireOutputWindow(win, options)
  if (options.devRendererUrl) {
    void win.loadURL(options.devRendererUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

function resolveAppIcon(): string | undefined {
  const name = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const candidates = [
    join(app.getAppPath(), 'resources', name),
    join(__dirname, '../../resources', name)
  ]
  return candidates.find((candidate) => existsSync(candidate))
}
