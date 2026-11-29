import fs from 'fs';
import path from 'path';
export { findLiveTabs, LiveTab } from './live-tabs';

export function getWebSocketUrlFromProfile(userDataDir: string): string {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  if (!fs.existsSync(portFile)) {
    throw new Error(`DevToolsActivePort not found in ${userDataDir}`);
  }
  const lines = fs.readFileSync(portFile, 'utf-8').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('DevToolsActivePort invalid format');
  const port = parseInt(lines[0]) || 9222;
  const wsPath = lines[1].startsWith('/') ? lines[1] : '/' + lines[1];
  return `ws://127.0.0.1:${port}${wsPath}`;
}
