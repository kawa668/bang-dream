export function showFatalError(error: unknown): void {
  document.body.innerHTML = ''
  const panel = document.createElement('section')
  panel.className = 'fatal-error'
  const title = document.createElement('h1')
  title.textContent = '应用启动失败'
  const detail = document.createElement('pre')
  detail.textContent = error instanceof Error ? error.message : String(error)
  panel.append(title, detail)
  document.body.appendChild(panel)
}
