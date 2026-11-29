import { contextBridge, ipcRenderer } from 'electron';

export interface RegionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const regionAPI = {
  submit: (rect: RegionRect) => ipcRenderer.send('region:selected', rect),
  cancel: () => ipcRenderer.send('region:cancelled'),
};

contextBridge.exposeInMainWorld('regionAPI', regionAPI);

declare global {
  interface Window {
    regionAPI: typeof regionAPI;
  }
}
