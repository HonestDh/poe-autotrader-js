import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';

// Types for the API
export interface ElectronAPI {
  getVersion: () => Promise<string>;
  getPath: (name: 'userData' | 'logs' | 'exe') => Promise<string>;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  onMenuAction: (callback: (action: string) => void) => () => void;
  onSettingToggle: (callback: (setting: string, value: boolean) => void) => () => void;
  send: (channel: string, ...args: unknown[]) => void;
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  on: (channel: string, callback: (...args: unknown[]) => void) => () => void;
  launchChrome: () => void;
  openRegionSelector: () => void;
}

// Allowed channels for security
const validSendChannels = [
  'window:minimize',
  'window:maximize',
  'window:close',
  'setting:save',
  'state:set',
  'chrome:get-tabs',
  'chrome:start-monitor',
  'chrome:stop-monitor',
  'ml:init',
  'state:get',
  'settings:load',
  'settings:save',
  'settings:set',
  'app:get-version',
  'app:get-path',
  'app:launch-chrome',
  'region:select',
  'menu:refresh',
];

const validReceiveChannels = [
  'menu:launch-chrome',
  'menu:select-region',
  'menu:pick-f5-delay',
  'menu:pick-ml-threshold',
  'menu:pick-random-delay',
  'menu:pick-log-categories',
  'setting:toggle',
  'setting:changed',
  'log:entry',
  'state:changed',
  'ping:update',
  'connection:status',
];

const electronAPI: ElectronAPI = {
  // App
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getPath: (name) => ipcRenderer.invoke('app:get-path', name),

  launchChrome: () => ipcRenderer.send('app:launch-chrome'),
  openRegionSelector: () => ipcRenderer.send('region:select'),
  
  // Window
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  
  // Events
  onMenuAction: (callback) => {
    const handler = (_: IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('menu:launch-chrome', () => callback('launch-chrome'));
    ipcRenderer.on('menu:select-region', () => callback('select-region'));
    ipcRenderer.on('menu:pick-f5-delay', () => callback('pick-f5-delay'));
    ipcRenderer.on('menu:pick-ml-threshold', () => callback('pick-ml-threshold'));
    ipcRenderer.on('menu:pick-random-delay', () => callback('pick-random-delay'));
    ipcRenderer.on('menu:pick-log-categories', () => callback('pick-log-categories'));
    return () => {
      ipcRenderer.removeAllListeners('menu:launch-chrome');
      ipcRenderer.removeAllListeners('menu:select-region');
      ipcRenderer.removeAllListeners('menu:pick-f5-delay');
      ipcRenderer.removeAllListeners('menu:pick-ml-threshold');
      ipcRenderer.removeAllListeners('menu:pick-random-delay');
      ipcRenderer.removeAllListeners('menu:pick-log-categories');
    };
  },
  
  onSettingToggle: (callback) => {
    const handler = (_: IpcRendererEvent, setting: string, value: boolean) => callback(setting, value);
    ipcRenderer.on('setting:toggle', handler);
    return () => {
      ipcRenderer.removeListener('setting:toggle', handler);
    };
  },
  
  // Custom messaging
  send: (channel, ...args) => {
    if (validSendChannels.includes(channel)) {
      ipcRenderer.send(channel, ...args);
    }
  },
  
  invoke: async (channel, ...args) => {
    if (validSendChannels.includes(channel)) {
      return ipcRenderer.invoke(channel, ...args);
    }
    return null;
  },
  
  on: (channel, callback) => {
    if (validReceiveChannels.includes(channel)) {
      const handler = (_: IpcRendererEvent, ...args: unknown[]) => callback(...args);
      ipcRenderer.on(channel, handler);
      return () => {
        ipcRenderer.removeListener(channel, handler);
      };
    }
    return () => {};
  },
};

contextBridge.exposeInMainWorld('electron', electronAPI);

// Type declaration for renderer
declare global {
  interface Window {
    electron: ElectronAPI;
  }
}
