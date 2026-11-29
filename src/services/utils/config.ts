import { ipcMain, app } from 'electron';
import path from 'path';
import fs from 'fs';

export interface AppSettings {
  teleportAnywayEnabled: boolean;
  teleportAnywayDelay: number;
  autotradeEnabled: boolean;
  clickDelay: number;
  searchInterval: number;
  successPauseEnabled: boolean;
  successPauseDuration: number;
  fileLoggingEnabled: boolean;
  logCategories: string[];
  pressF5AfterSuccess: boolean;
  pressF5Delay: number;
  useMLDetector: boolean;
  mlModelPath: string;
  mlConfidenceThreshold: number;
  mlSearchFullScreen: boolean;
  mlMinBoxSize: number;
  mlMaxBoxSize: number;
  mlSaveDebug: boolean;
  searchRegionX: number;
  searchRegionY: number;
  searchRegionW: number;
  searchRegionH: number;
  selectedGame: 'poe' | 'poe2';
  randomDelayEnabled: boolean;
  randomDelayMin: number;
  randomDelayMax: number;
}

const defaults: AppSettings = {
  teleportAnywayEnabled: false,
  teleportAnywayDelay: 150,
  autotradeEnabled: false,
  clickDelay: 10000,
  searchInterval: 20,
  successPauseEnabled: false,
  successPauseDuration: 10000,
  fileLoggingEnabled: false,
  logCategories: ['ok', 'error', 'warning', 'info', 'ml', 'perf', 'click', 'delay', 'latency', 'auto', 'cancel', 'misc'],
  pressF5AfterSuccess: false,
  pressF5Delay: 5000,
  useMLDetector: true,
  mlModelPath: 'models/best.onnx',
  mlConfidenceThreshold: 0.5,
  mlSearchFullScreen: true,
  mlMinBoxSize: 30,
  mlMaxBoxSize: 300,
  mlSaveDebug: false,
  searchRegionX: 0,
  searchRegionY: 0,
  searchRegionW: 0,
  searchRegionH: 0,
  selectedGame: 'poe2',
  randomDelayEnabled: false,
  randomDelayMin: 20,
  randomDelayMax: 200,
};

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), 'poe_settings.json');
}

export function loadSettings(): AppSettings {
  try {
    const data = fs.readFileSync(getSettingsPath(), 'utf-8');
    return { ...defaults, ...JSON.parse(data) };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(settings: AppSettings): void {
  fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2), 'utf-8');
}

export function getSearchRegion(s: AppSettings): [number, number, number, number] | null {
  if (s.searchRegionW === 0 || s.searchRegionH === 0) return null;
  return [s.searchRegionX, s.searchRegionY, s.searchRegionW, s.searchRegionH];
}

export function setSearchRegion(s: AppSettings, x: number, y: number, w: number, h: number): void {
  s.searchRegionX = x;
  s.searchRegionY = y;
  s.searchRegionW = w;
  s.searchRegionH = h;
}

export function clearSearchRegion(s: AppSettings): void {
  s.searchRegionX = 0;
  s.searchRegionY = 0;
  s.searchRegionW = 0;
  s.searchRegionH = 0;
}

export function registerSettingsIpc(): void {
  ipcMain.handle('settings:load', () => loadSettings());
  ipcMain.handle('settings:save', (_, settings: AppSettings) => {
    saveSettings(settings);
    return true;
  });
  ipcMain.handle('settings:set', (_, key: keyof AppSettings, value: unknown) => {
    const current = loadSettings();
    (current as unknown as Record<string, unknown>)[key] = value;
    saveSettings(current);
    return true;
  });
}
