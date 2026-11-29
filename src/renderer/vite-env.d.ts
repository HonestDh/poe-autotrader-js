/// <reference types="vite/client" />

interface ElectronAPI {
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

declare global {
  interface Window {
    electron: ElectronAPI;
  }
}

export {};
