const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('office', {
  call: async (op, payload = {}) => {
    const result = await ipcRenderer.invoke('office:call', op, payload)
    if (!result?.ok) throw new Error(result?.message || 'İşlem tamamlanamadı.')
    return result.value
  },
  onChange: (handler) => {
    const handle = () => handler()
    ipcRenderer.on('office:changed', handle)
    return () => ipcRenderer.removeListener('office:changed', handle)
  },
  onReveal: (handler) => {
    const handle = (_, target) => handler(target)
    ipcRenderer.on('office:reveal', handle)
    return () => ipcRenderer.removeListener('office:reveal', handle)
  },
  onVoiceInterrupted: (handler) => {
    const handle = () => handler()
    ipcRenderer.on('office:interrupt-voice', handle)
    return () => ipcRenderer.removeListener('office:interrupt-voice', handle)
  },
})
