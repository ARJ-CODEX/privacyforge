'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('privacyForge', {
  reportExitState: state => { ipcRenderer.invoke('back-law:state', state).catch(() => {}); },
  audit: () => ipcRenderer.invoke('pf:audit'),
  plan: (scanId, ids) => ipcRenderer.invoke('pf:plan', { scanId, ids }),
  execute: planId => ipcRenderer.invoke('pf:execute', { planId }),
  autostart: () => ipcRenderer.invoke('pf:autostart'),
  autostartToggle: (file, enabled) => ipcRenderer.invoke('pf:autostart-toggle', { file, enabled }),
  permissions: () => ipcRenderer.invoke('pf:permissions'),
  settings: () => ipcRenderer.invoke('pf:settings'),
  metadataPick: () => ipcRenderer.invoke('pf:metadata-pick'),
  metadataStrip: token => ipcRenderer.invoke('pf:metadata-strip', { token }),
  entitlement: () => ipcRenderer.invoke('pf:entitlement'),
  openHome: () => ipcRenderer.invoke('pf:open-home'),
});
