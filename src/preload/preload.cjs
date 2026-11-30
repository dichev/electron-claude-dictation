// Gives the page `window.claudeDictation`, which <mic-button> dictates over, through IPC to ClaudeDictation#serve in the
// main process. CommonJS needing only 'electron', as a sandboxed preload must be
const { contextBridge, ipcRenderer } = require('electron')

const CHANNEL = 'claude-dictation'

contextBridge.exposeInMainWorld('claudeDictation', {
  begin: id => ipcRenderer.send(CHANNEL, 'begin', id),
  hear: (id, audio) => ipcRenderer.send(CHANNEL, 'hear', id, audio),
  end: id => ipcRenderer.send(CHANNEL, 'end', id),
  onSaid: listener => {
    const said = (_, event) => listener(event)
    ipcRenderer.on(CHANNEL, said)
    return () => ipcRenderer.off(CHANNEL, said)
  },
})
