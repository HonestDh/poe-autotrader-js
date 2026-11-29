import http from 'http';
import { logEvent } from '../utils/logger';

export interface LiveTab {
  wsUrl: string;
  url: string;
  id: string;
}

const CDP_HTTP_ENDPOINTS = ['http://127.0.0.1:9222/json', 'http://localhost:9222/json'];

export function searchPattern(selectedGame: 'poe' | 'poe2'): string {
  return selectedGame === 'poe2' ? '/trade2/search/poe2/' : '/trade/search/';
}

/**
 * Finds Chrome live-search tabs via the CDP HTTP endpoint (port 9222).
 * Python equivalent: chrome/connection.py find_live_tabs().
 */
export async function findLiveTabs(selectedGame: 'poe' | 'poe2'): Promise<LiveTab[]> {
  const pattern = searchPattern(selectedGame);
  for (const endpoint of CDP_HTTP_ENDPOINTS) {
    const data = await fetchJson(endpoint);
    if (data === null) continue;

    let tabs: Array<{ url?: string; webSocketDebuggerUrl?: string; id: string }>;
    try {
      tabs = JSON.parse(data);
    } catch (e) {
      logEvent('main', `[CDP] Не удалось разобрать ответ ${endpoint}: ${e}`);
      continue;
    }
    if (!Array.isArray(tabs)) continue;

    logEvent('main', `[CDP] ${endpoint}: вкладок ${tabs.length}, ищем «${pattern}» + /live`);
    const result: LiveTab[] = tabs
      .filter(t => t.url?.includes(pattern) && t.url.includes('/live') && t.webSocketDebuggerUrl)
      .map(t => ({ wsUrl: t.webSocketDebuggerUrl!, url: t.url!, id: t.id }));

    if (result.length) {
      logEvent('main', `[CDP] Найдено live-вкладок: ${result.length}`);
      return result;
    }
  }
  logEvent('main', '[CDP] Live-вкладки не найдены');
  return [];
}

function fetchJson(endpoint: string): Promise<string | null> {
  return new Promise((resolve) => {
    const req = http.get(endpoint, { timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    });
    req.on('error', (e) => {
      logEvent('main', `[CDP] ${endpoint}: ${e.message}`);
      resolve(null);
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
