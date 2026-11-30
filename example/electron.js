import { app, BrowserWindow, ipcMain, session } from 'electron'
import { ClaudeDictation, preload } from 'electron-claude-dictation'

new ClaudeDictation({ keyterms: () => ['Claude', 'Anthropic'] }).serve(ipcMain)

app.whenReady().then(() => {
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: preload })
  new BrowserWindow({ width: 720, height: 480 }).loadURL(new URL('index.html', import.meta.url).href)
})
app.on('window-all-closed', () => app.quit())
