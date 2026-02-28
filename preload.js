'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  window: {
    minimize:    () => ipcRenderer.invoke('window:minimize'),
    maximize:    () => ipcRenderer.invoke('window:maximize'),
    close:       () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  },
  config: {
    load: ()       => ipcRenderer.invoke('config:load'),
    save: (data)   => ipcRenderer.invoke('config:save', data),
  },
  notification: {
    show: (data)   => ipcRenderer.invoke('notification:show', data),
  },
  link: {
    open: (url)    => ipcRenderer.invoke('link:open', url),
  },
  app: {
    version: ()    => ipcRenderer.invoke('app:version'),
  }
});
