const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orchestraDesktop', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  appInfo: () => ipcRenderer.invoke('app-info'),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  onMenu: (fn) => {
    const handler = (_e, cmd) => fn(cmd);
    ipcRenderer.on('menu', handler);
    return () => ipcRenderer.removeListener('menu', handler);
  },
  onDaemonExit: (fn) => {
    const handler = (_e, code) => fn(code);
    ipcRenderer.on('daemon-exit', handler);
    return () => ipcRenderer.removeListener('daemon-exit', handler);
  },
  onDaemonRestarted: (fn) => {
    const handler = () => fn();
    ipcRenderer.on('daemon-restarted', handler);
    return () => ipcRenderer.removeListener('daemon-restarted', handler);
  },
});
