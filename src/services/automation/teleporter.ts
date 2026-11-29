import WebSocket from 'ws';
import { logEvent } from '../utils/logger';
import { state, TeleportData } from '../state/global-state';
import { AppSettings } from '../utils/config';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sampleRandomDelay(settings: AppSettings): number {
  const min = Math.max(0, settings.randomDelayMin);
  const max = Math.max(min, settings.randomDelayMax);
  const mean = (min + max) / 2;
  const sigma = Math.max(1, (max - min) / 4);
  return Math.round(clamp(mean + gaussianRandom() * sigma, min, max));
}

function sendCmd(ws: WebSocket, id: number, method: string, params: Record<string, unknown>): void {
  ws.send(JSON.stringify({ id, method, params }));
}

export async function jsFetchWhisper(
  ws: WebSocket,
  token: string,
  dataId: string,
  queryId: string,
  origin: string,
  referer: string,
  tabId: string,
  settings: AppSettings,
  cmdId: number
): Promise<void> {
  if (settings.randomDelayEnabled) {
    const delayMs = sampleRandomDelay(settings);
    logEvent(tabId, `[DELAY] Случайная задержка перед whisper: ${delayMs}мс`);
    await sleep(delayMs);
  }

  if (Date.now() < state.pauseUntil) {
    logEvent(tabId, `[SKIP] Пропуск ${dataId} — пауза`);
    return;
  }

  const apiPath = state.selectedGame === 'poe2' ? '/api/trade2/whisper' : '/api/trade/whisper';
  const jsCode = `
    fetch("${origin}${apiPath}", {
      method: "POST",
      headers: {"Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest"},
      body: JSON.stringify({"token": "${token}", "item": "${dataId}", "query": "${queryId}", "realm": "${state.selectedGame}"})
    }).then(r => r.json()).then(data => console.log("Whisper response:", JSON.stringify(data))).catch(e => console.error("Teleport error:", e));
  `;

  state.lastTeleportData = { ws, token, dataId, queryId, origin, referer, sentAt: Date.now() };
  sendCmd(ws, cmdId, 'Runtime.evaluate', { expression: jsCode, userGesture: true });
}

export async function jsTeleportAnyway(
  ws: WebSocket,
  token: string,
  dataId: string,
  queryId: string,
  origin: string,
  referer: string,
  tabId: string,
  settings: AppSettings
): Promise<void> {
  if (Date.now() < state.pauseUntil) return;

  state.teleportAnywayActive = true;
  const apiPath = state.selectedGame === 'poe2' ? '/api/trade2/whisper' : '/api/trade/whisper';
  const jsCode = `
    fetch("${origin}${apiPath}", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "Origin": "${origin}",
        "Referer": "${referer}"
      },
      body: JSON.stringify({"token": "${token}", "continue": true}),
      mode: "cors",
      credentials: "include"
    }).then(r => r.json()).then(data => console.log("Teleport Anyway response:", JSON.stringify(data))).catch(e => console.error("Teleport Anyway error:", e));
  `;

  ws.send(JSON.stringify({ id: 998, method: 'Runtime.evaluate', params: { expression: jsCode, userGesture: true } }));
}

export function delayedTeleportAnyway(data: TeleportData, settings: AppSettings): void {
  if (Date.now() < state.pauseUntil) return;

  setTimeout(async () => {
    try {
      await jsTeleportAnyway(
        data.ws as WebSocket,
        data.token,
        data.dataId,
        data.queryId,
        data.origin,
        data.referer,
        'main',
        settings
      );
    } catch (e) {
      logEvent('main', `[ERR] Teleport Anyway: ${e}`);
    }
  }, settings.teleportAnywayDelay);
}
