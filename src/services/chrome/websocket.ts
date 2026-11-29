import WebSocket from 'ws';
import { logEvent } from '../utils/logger';
import { state } from '../state/global-state';
import { AppSettings, getSearchRegion } from '../utils/config';
import { jsFetchWhisper, delayedTeleportAnyway } from '../automation/teleporter';
import { waitAndClickItem } from '../automation/clicker';
import { loadSettings } from '../utils/config';

const REGEX_FETCH_ID = /\/fetch\/([0-9a-f]{32,})\?/;
const REGEX_LIVE_URL = /(https:\/\/[^/]+\/trade[^/]*\/live\/)(\d+)/;

function createNewUrl(liveUrl: string, wsUrl: string): [string, string] | null {
  const match = REGEX_LIVE_URL.exec(liveUrl);
  if (!match) return null;
  const base = match[1];
  const oldSession = match[2];
  const newSession = String(Number(oldSession) + 1);
  const newLiveUrl = base + newSession;
  const newWsUrl = wsUrl.includes(oldSession) ? wsUrl.replace(oldSession, newSession) : wsUrl;
  return [newWsUrl, newLiveUrl];
}

function shortId(id: string | null | undefined): string {
  return id && id.length > 8 ? id.slice(0, 8) + '...' : (id ?? '');
}

function extractToken(item: Record<string, unknown>): string | null {
  const token = (item?.listing as Record<string, unknown>)?.hideout_token;
  return typeof token === 'string' && token.length > 30 ? token : null;
}

async function sendCmd(
  ws: WebSocket,
  id: number,
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const msg = JSON.stringify({ id, method, params });
    const handler = (data: WebSocket.RawData) => {
      try {
        const parsed = JSON.parse(data.toString());
        if (parsed.id === id) {
          ws.off('message', handler);
          resolve(parsed);
        }
      } catch { /* ignore */ }
    };
    ws.on('message', handler);
    ws.send(msg);
    setTimeout(() => { ws.off('message', handler); resolve({}); }, 5000);
  });
}

export async function monitor(
  tabId: string,
  wsUrl: string,
  liveUrl: string,
  settings: AppSettings
): Promise<void> {
  const MAX_RETRIES = 5;
  let retryCount = 0;
  let currentWsUrl = wsUrl;
  let currentLiveUrl = liveUrl;
  let http500Count = 0;

  while (state.running && retryCount < MAX_RETRIES) {
    try {
      const originMatch = currentLiveUrl.match(/^https:\/\/[^/]+/);
      const origin = originMatch ? originMatch[0] : 'https://pathofexile.com';
      const parts = currentLiveUrl.replace(/\/$/, '').split('/');
      const queryId = parts[parts.length - 2];

      if (!queryId) {
        logEvent(tabId, '[ERR] Не удалось извлечь query_id');
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(currentWsUrl);
        const track: Record<string, unknown> = {};
        let cmdCounter = 2000;
        const nextCmdId = (): number => ++cmdCounter;

        ws.on('open', async () => {
          logEvent(tabId, '[INFO] WebSocket подключен');
          retryCount = 0;
          http500Count = 0;

          await sendCmd(ws, 1, 'Network.enable');
          await sendCmd(ws, 2, 'DOM.enable');
          await sendCmd(ws, 3, 'Runtime.enable');
        });

        // Messages must be processed strictly in order: fetch responses fill
        // pendingClicks before the matching whisper response arrives.
        let messageQueue: Promise<void> = Promise.resolve();
        ws.on('message', (data) => {
          messageQueue = messageQueue.then(async () => {
            try {
              const msg = JSON.parse(data.toString());
              if (msg.id != null) return; // CDP command response, skip

              await handleRequestSent(msg, track);
              await handleFetchResponse(msg, track, ws, tabId, queryId, origin, liveUrl, settings, cmdCounter, (n) => { cmdCounter = n; }, nextCmdId);
              await handleResponseReceived(msg, track, ws, tabId, settings, nextCmdId);
              await handleConsoleLog(msg, tabId, settings);
            } catch (e) {
              logEvent(tabId, `[ERR] message handler: ${e}`);
            }
          });
        });

        ws.on('close', async (code) => {
          const delay = 5000 + http500Count * 2000;
          logEvent(tabId, `[WARN] WebSocket отключен (code=${code}), пауза ${delay / 1000}с, переподключение ${retryCount + 1}/${MAX_RETRIES}...`);
          retryCount++;
          if (code === 1006) {
            http500Count++;
            const created = createNewUrl(currentLiveUrl, currentWsUrl);
            if (created) {
              logEvent(tabId, '[INFO] Пробуем новый URL после закрытия соединения');
              currentWsUrl = created[0];
              currentLiveUrl = created[1];
            }
          }
          await sleep(delay);
          resolve();
        });

        ws.on('error', (err) => {
          logEvent(tabId, `[ERR] WebSocket ошибка: ${err.message}`);
          retryCount++;
          resolve();
        });
      });

      if (state.running && retryCount < MAX_RETRIES) {
        await sleep(5000 + http500Count * 2000);
      }
    } catch (e) {
      const message = String(e).toLowerCase();
      const http500 = message.includes('500')
        || message.includes('internal server error')
        || message.includes('service unavailable')
        || message.includes('too many requests');

      logEvent(tabId, `[ERR] monitor: ${e}`);
      retryCount++;
      if (http500) {
        http500Count++;
        const delay = 5000 * Math.pow(2, Math.min(http500Count, 5));
        logEvent(tabId, `[WARN] HTTP 500/перегрузка, экспоненциальная пауза ${delay / 1000}с, попытка ${retryCount}/${MAX_RETRIES}...`);
        const created = createNewUrl(currentLiveUrl, currentWsUrl);
        if (created) {
          logEvent(tabId, '[INFO] Создан новый URL для обхода проблемы');
          currentWsUrl = created[0];
          currentLiveUrl = created[1];
        }
        await sleep(delay);
      } else {
        await sleep(5000);
      }
    }
  }

  if (retryCount >= MAX_RETRIES) {
    logEvent(tabId, '[ERR] Превышено количество попыток переподключения');
  }
}

async function handleRequestSent(msg: Record<string, unknown>, track: Record<string, unknown>): Promise<void> {
  if (msg.method !== 'Network.requestWillBeSent') return;
  const params = msg.params as Record<string, unknown>;
  const req = params.request as Record<string, unknown>;
  const url = req.url as string;
  const reqId = params.requestId as string;

  if ((url.includes('/api/trade2/whisper') || url.includes('/api/trade/whisper')) && state.teleportAnywayActive) {
    track[reqId] = 'TELEPORT_ANYWAY';
    state.teleportAnywayActive = false;
  } else if (url.includes('/api/trade2/whisper') || url.includes('/api/trade/whisper')) {
    const queue = (track['__pending_whisper__'] as string[]) || [];
    if (queue.length) {
      const dataId = queue.shift()!;
      if (!queue.length) delete track['__pending_whisper__'];
      track[reqId] = ['WHISPER', dataId];
    }
  } else if (url.includes('/api/trade2/fetch/') || url.includes('/api/trade/fetch/')) {
    const m = REGEX_FETCH_ID.exec(url);
    const dataId = m ? m[1] : url.split('/fetch/')[1].split('?')[0];
    track[reqId] = dataId;
  }
}

async function getBody(ws: WebSocket, reqId: string, nextCmdId: () => number): Promise<string | null> {
  const id = nextCmdId();
  const resp = await sendCmd(ws, id, 'Network.getResponseBody', { requestId: reqId });
  const result = resp.result as Record<string, unknown> | undefined;
  if (result?.body) {
    if (result.base64Encoded) {
      return Buffer.from(result.body as string, 'base64').toString('utf-8');
    }
    return result.body as string;
  }
  return null;
}

async function handleFetchResponse(
  msg: Record<string, unknown>,
  track: Record<string, unknown>,
  ws: WebSocket,
  tabId: string,
  queryId: string,
  origin: string,
  referer: string,
  settings: AppSettings,
  cmdCounter: number,
  setCounter: (n: number) => void,
  nextCmdId: () => number
): Promise<void> {
  if (msg.method !== 'Network.responseReceived') return;
  const params = msg.params as Record<string, unknown>;
  const reqId = params.requestId as string;
  const dataType = track[reqId];

  if (!dataType || typeof dataType !== 'string' || dataType === 'TELEPORT_ANYWAY') return;
  if (Array.isArray(dataType)) return;

  // Claim this request id immediately: responseReceived can fire more than
  // once for the same requestId, which would send duplicate whispers.
  delete track[reqId];
  const body = await getBody(ws, reqId, nextCmdId);
  if (!body) return;

  let j: Record<string, unknown>;
  try {
    j = JSON.parse(body);
  } catch (e) {
    logEvent(tabId, `[ERR] JSON parse error: ${e}`);
    return;
  }

  const item = ((j.result as unknown[])?.[0] ?? {}) as Record<string, unknown>;
  const token = extractToken(item);
  const stash = ((item.listing as Record<string, unknown>)?.stash ?? {}) as Record<string, unknown>;
  const x = stash.x as number | null;
  const y = stash.y as number | null;
  const icon = (item.item as Record<string, unknown>)?.icon as string | null;
  const itemW = (item.item as Record<string, unknown>)?.w as number | undefined;
  const itemH = (item.item as Record<string, unknown>)?.h as number | undefined;

  if (!token) { logEvent(tabId, `Токен не найден для ${shortId(dataType)}`); return; }
  if (state.processedTokens.has(dataType)) { logEvent(tabId, `[SKIP] ${shortId(dataType)} — дубликат`); return; }
  state.addProcessedToken(dataType);
  const currentSettings = loadSettings();
  if (!state.running) {
    logEvent(tabId, `[SKIP] ${shortId(dataType)} — программа остановлена`);
    return;
  }

  if (state.successPauseEnabled && Date.now() < state.successPauseUntil) {
    const remaining = ((state.successPauseUntil - Date.now()) / 1000).toFixed(1);
    logEvent(tabId, `[SKIP] ${shortId(dataType)} — пауза (${remaining}с)`);
    return;
  }

  state.resetClickLock();
  state.cancelActiveClick();
  logEvent(tabId, '[AUTOTRADE] Отменена предыдущая задача клика');
  logEvent(tabId, `Teleport → ${shortId(dataType)}`, x != null ? `x:${x}, y:${y}` : '');
  state.pendingClicks.set(dataType, {
    x: x ?? null,
    y: y ?? null,
    icon: icon ?? null,
    itemW: itemW ?? 1,
    itemH: itemH ?? 1,
  });

  if (!track['__pending_whisper__']) track['__pending_whisper__'] = [];
  (track['__pending_whisper__'] as string[]).push(dataType);

  await jsFetchWhisper(ws, token, dataType, queryId, origin, referer, tabId, currentSettings, nextCmdId());
}

async function handleResponseReceived(
  msg: Record<string, unknown>,
  track: Record<string, unknown>,
  ws: WebSocket,
  tabId: string,
  settings: AppSettings,
  nextCmdId: () => number
): Promise<void> {
  if (msg.method !== 'Network.responseReceived') return;
  const params = msg.params as Record<string, unknown>;
  const response = (params.response as Record<string, unknown>);
  const url = response?.url as string;
  if (!url?.includes('/api/trade2/whisper') && !url?.includes('/api/trade/whisper')) return;

  const reqId = params.requestId as string;
  if (track[reqId] === 'TELEPORT_ANYWAY') { delete track[reqId]; return; }

  const tracked = track[reqId];
  delete track[reqId];

  // Only a whisper we actually sent is tracked here. An untracked
  // responseReceived (duplicate/redirect/cached request) must not be guessed
  // against lastTeleportData, or the same result gets handled twice and the
  // log shows duplicate [OK]/[FAIL] lines for a single request.
  if (!Array.isArray(tracked)) return;
  const dataId = tracked[1] as string;
  if (!dataId) return;

  const body = await getBody(ws, reqId, nextCmdId);
  if (!body) return;

  try {
    const data = JSON.parse(body);
    if (data.success) {
      logEvent(tabId, '[OK] Успешный телепорт');
      if (state.lastTeleportData) {
        const latency = (Date.now() - state.lastTeleportData.sentAt) / 1000;
        logEvent(tabId, `[LATENCY] Ответ получен за ${latency.toFixed(2)}с`);
      }
      if (state.successPauseEnabled) {
        state.successPauseUntil = Date.now() + settings.successPauseDuration;
        logEvent(tabId, `[PAUSE] Пауза на ${settings.successPauseDuration / 1000}с`);
      }
      const pending = state.pendingClicks.get(dataId);
      if (pending) {
        state.pendingClicks.delete(dataId);
        waitAndClickItem(pending.x, pending.y, pending.icon, tabId, settings, pending.itemW, pending.itemH)
          .catch(() => {});
      } else {
        // The whisper response can arrive for an item whose fetch entry was
        // already consumed. If exactly one click is queued, use it instead of
        // dropping the teleport silently.
        const onlyKey = state.pendingClicks.size === 1 ? state.pendingClicks.keys().next().value as string : null;
        const fallback = onlyKey ? state.pendingClicks.get(onlyKey) : undefined;
        if (fallback) {
          state.pendingClicks.delete(onlyKey!);
          logEvent(tabId, `[WARN] pending_click по id не найден (${shortId(dataId)}), берём единственную очередь`);
          waitAndClickItem(fallback.x, fallback.y, fallback.icon, tabId, settings, fallback.itemW, fallback.itemH)
            .catch(() => {});
        } else {
          logEvent(tabId, `[WARN] pending_click не найден: ${shortId(dataId)}`);
        }
      }
    } else {
      logEvent(tabId, '[FAIL] Неудачный телепорт');
      if (state.teleportAnywayEnabled && state.lastTeleportData) {
        delayedTeleportAnyway(state.lastTeleportData, settings);
      } else {
        state.pendingClicks.delete(dataId);
      }
    }
  } catch (e) {
    logEvent(tabId, `[ERR] handleResponseReceived: ${e}`);
  }
}

async function handleConsoleLog(msg: Record<string, unknown>, tabId: string, settings: AppSettings): Promise<void> {
  if (msg.method !== 'Runtime.consoleAPICalled') return;
  const params = msg.params as Record<string, unknown>;
  const args = (params.args as Record<string, unknown>[]) ?? [];
  if (args.length < 2) return;

  const firstArg = args[0].value as string;
  if (typeof firstArg !== 'string' || !firstArg.includes('Teleport Anyway response:')) return;

  const secondArg = args[1];
  const responseData: Record<string, unknown> =
    secondArg.type === 'string'
      ? JSON.parse(secondArg.value as string)
      : (secondArg.value as Record<string, unknown>) ?? {};

  if (responseData.error) {
    const error = responseData.error as Record<string, unknown>;
    const code = error.code as number;
    const message = error.message as string;

    if (code === 3) {
      logEvent(tabId, `[RATE LIMIT] ${message}`);
      const match = /(\d+) seconds/.exec(message);
      if (match) {
        state.pauseUntil = Date.now() + parseInt(match[1]) * 1000;
        logEvent(tabId, `[PAUSE] Пауза на ${match[1]}с`);
      }
      state.cancelActiveClick();
      logEvent(tabId, '[AUTOTRADE] Задача клика отменена (rate limit)');
    } else if (code === 7) {
      logEvent(tabId, `[WARN] TP Anyway временно недоступен: ${message}`);
    } else {
      logEvent(tabId, `[ERR] TP Anyway ошибка ${code}: ${message}`);
      state.cancelActiveClick();
      logEvent(tabId, '[AUTOTRADE] Задача клика отменена (ошибка TP Anyway)');
    }
    return;
  }

  const dataId = state.lastTeleportData?.dataId ?? null;
  if (responseData.success) {
    logEvent(tabId, '[OK] Teleport Anyway успешен');
    if (state.lastTeleportData) {
      const latency = (Date.now() - state.lastTeleportData.sentAt) / 1000;
      logEvent(tabId, `[LATENCY] ${latency.toFixed(2)}с`);
    }
    if (dataId) {
      const pending = state.pendingClicks.get(dataId);
      if (pending) {
        state.pendingClicks.delete(dataId);
        waitAndClickItem(pending.x, pending.y, pending.icon, tabId, settings, pending.itemW, pending.itemH)
          .catch(() => {});
      }
    }
  } else {
    logEvent(tabId, '[FAIL] Teleport Anyway неудачен');
    if (dataId) state.pendingClicks.delete(dataId);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
