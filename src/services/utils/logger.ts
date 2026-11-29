import { app, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import { isCategoryEnabled } from './log-categories';

const MAX_SIZE = 1 * 1024 * 1024; // 1MB
let logPath: string | null = null;
let fileLoggingEnabled = false;
let uiLoggingEnabled = true;
let uiLogCategories: string[] = [];

function getLogPath(): string {
  if (!logPath) {
    const logsDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    logPath = path.join(logsDir, 'poe_trader.log');
  }
  return logPath;
}

function rotateIfNeeded(): void {
  try {
    const p = getLogPath();
    if (fs.existsSync(p) && fs.statSync(p).size > MAX_SIZE) {
      fs.renameSync(p, p + '.1');
    }
  } catch { /* ignore */ }
}

export function setFileLogging(enabled: boolean): void {
  fileLoggingEnabled = enabled;
}

export function setUiLogging(categories: string[]): void {
  uiLoggingEnabled = categories.length > 0;
  uiLogCategories = categories;
}

export function logEvent(tabId: string, text: string, coords = ''): void {
  const now = new Date().toLocaleTimeString('ru-RU', { hour12: false });
  const line = coords ? `${now}\t${text}\t${coords}` : `${now}\t${text}`;

  if (fileLoggingEnabled) {
    rotateIfNeeded();
    try {
      fs.appendFileSync(getLogPath(), line + '\n', 'utf-8');
    } catch { /* ignore */ }
  }

  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed() && uiLoggingEnabled && isCategoryEnabled(line, uiLogCategories)) {
    win.webContents.send('log:entry', { tabId, time: now, text, coords });
  }
}
