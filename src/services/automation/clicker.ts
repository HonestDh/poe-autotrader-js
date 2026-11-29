import { logEvent } from '../utils/logger';
import { state } from '../state/global-state';
import { AppSettings, getSearchRegion } from '../utils/config';
import { getMLDetector } from '../ml/detector';
import { moveMouse, pressF5 } from './keyboard';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const robot = require('@hurdlegroup/robotjs');

// After a click the item frame should disappear once the game registers the
// pickup. A few short follow-up checks catch the case where the click was sent
// before the game finished rendering, and the frame is still on screen.
const POST_CLICK_CHECKS = 3;
const POST_CLICK_INTERVAL_MS = 200;
const MAX_POST_CLICK_RETRIES = 2;
const POST_CLICK_MIN_OVERLAP = 0.3;

// The frame can be detected a few milliseconds before the game finishes
// rendering the stash. A short pause before the first click makes the click
// land reliably and avoids unnecessary repeat clicks.
const PRE_CLICK_DELAY_MIN_MS = 50;
const PRE_CLICK_DELAY_MAX_MS = 70;

function preClickDelayMs(): number {
  return PRE_CLICK_DELAY_MIN_MS
    + Math.round(Math.random() * (PRE_CLICK_DELAY_MAX_MS - PRE_CLICK_DELAY_MIN_MS));
}

function abortableSleep(ms: number, controller: AbortController): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(), ms);
    controller.signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    }, { once: true });
  });
}

function overlapRatio(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const ix = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  const intersection = ix * iy;
  const smallest = Math.min(a[2] * a[3], b[2] * b[3]);
  return smallest > 0 ? intersection / smallest : 0;
}

function clickWithControl(x: number, y: number): void {
  robot.keyToggle('control', 'down');
  try {
    robot.moveMouse(x, y);
    robot.mouseClick('left');
  } finally {
    robot.keyToggle('control', 'up');
  }
}

async function verifyClickResult(
  clickedBox: [number, number, number, number] | null,
  region: [number, number, number, number] | null,
  detector: ReturnType<typeof getMLDetector>,
  settings: AppSettings,
  tabId: string,
  controller: AbortController,
  signal: AbortSignal
): Promise<void> {
  if (!clickedBox) return;

  let retries = 0;
  for (let check = 1; check <= POST_CLICK_CHECKS; check++) {
    try {
      await abortableSleep(POST_CLICK_INTERVAL_MS, controller);
    } catch {
      return;
    }
    if (!state.running || signal.aborted) return;

    let still: [number, number, number, number] | null = null;
    try {
      still = await detector.detectItem(region, false, false);
    } catch {
      return;
    }

    if (!still) {
      logEvent(tabId, `[CLICK] Рамка исчезла (проверка ${check}/${POST_CLICK_CHECKS})`);
      return;
    }

    const [, , sw, sh] = still;
    if (sw < settings.mlMinBoxSize || sh < settings.mlMinBoxSize) return;
    if (sw > settings.mlMaxBoxSize || sh > settings.mlMaxBoxSize) return;
    // Ignore a different item that merely appeared nearby.
    if (overlapRatio(clickedBox, still) < POST_CLICK_MIN_OVERLAP) return;

    if (retries >= MAX_POST_CLICK_RETRIES) {
      logEvent(tabId, '[CLICK] Рамка всё ещё на экране, повторы исчерпаны');
      return;
    }

    retries++;
    const retryX = still[0] + Math.floor(sw / 2);
    const retryY = still[1] + Math.floor(sh / 2);
    logEvent(tabId, `[CLICK] Рамка ещё видна — повторный клик ${retries}/${MAX_POST_CLICK_RETRIES} (${retryX}, ${retryY})`);
    clickWithControl(retryX, retryY);
    moveMouse(1000, 300);
  }
}

export async function waitAndClickItem(
  x: number | null,
  y: number | null,
  _icon: string | null,
  tabId: string,
  settings: AppSettings,
  itemW = 1,
  itemH = 1
): Promise<boolean> {
  const detector = getMLDetector();
  const region = getSearchRegion(settings);
  const controller = new AbortController();
  state.activeClickCancel = () => controller.abort();
  const signal = controller.signal;

  const detectorType = detector.isUsingML() ? 'YOLO' : 'Fallback';
  logEvent(tabId, `[ML] Поиск предмета на экране (${detectorType})...`);
  if (region) {
    logEvent(tabId, `[ML] Область поиска: (${region[0]}, ${region[1]}) ${region[2]}x${region[3]}`);
  }

  const startTime = Date.now();
  let clickX: number | null = null;
  let clickY: number | null = null;
  let attempts = 0;
  let foundBBox: [number, number, number, number] | null = null;
  let cycleTotalMs = 0;

  while (state.running) {
    if (signal.aborted) {
      logEvent(tabId, '[CANCEL] Поиск предмета отменён');
      return false;
    }

    if (Date.now() - startTime > settings.clickDelay) {
      logEvent(tabId, `[FAIL] Таймаут поиска предмета (${settings.clickDelay / 1000}с)`);
      // Dump the last captured frame so the detection can be inspected.
      try {
        await detector.detectItem(region, true);
      } catch { /* diagnostics only */ }
      return false;
    }

    try {
      const t0 = Date.now();
      // Color fallback is expensive; run it only occasionally so it can
      // still rescue frames the model misses without halving throughput.
      const bbox = await detector.detectItem(region, false, attempts % 10 === 0);
      cycleTotalMs += Date.now() - t0;
      attempts++;

      if (attempts % 20 === 0) {
        const avgMs = Math.round(cycleTotalMs / attempts);
        const per = detector.lastTimings;
        logEvent(tabId, `[PERF] попыток: ${attempts}, средний цикл: ${avgMs}мс (захват ${per.captureMs}мс, ML ${per.inferenceMs}мс, fallback ${per.fallbackMs}мс)`);
      }

      if (bbox) {
        const [bx, by, bw, bh] = bbox;
        foundBBox = bbox;

        if (bw < settings.mlMinBoxSize || bh < settings.mlMinBoxSize) {
          await abortableSleep(settings.searchInterval, controller);
          continue;
        }
        if (bw > settings.mlMaxBoxSize || bh > settings.mlMaxBoxSize) {
          await abortableSleep(settings.searchInterval, controller);
          continue;
        }

        clickX = bx + Math.floor(bw / 2);
        clickY = by + Math.floor(bh / 2);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        logEvent(tabId, `[ML] Предмет найден за ${elapsed}с (${detectorType}, попыток: ${attempts})`);
        break;
      }
    } catch (e) {
      // Same error repeats every cycle; report it once.
      if (attempts === 0) logEvent(tabId, `[WARN] Ошибка детекции: ${e}`);
    }

    await abortableSleep(settings.searchInterval, controller);
  }

  if (!state.running || signal.aborted) return false;

  // Item payload gives stash coordinates and dimensions: use them as
  // a sanity check / fallback before ML detection (Python passes both).
  if (!foundBBox && x !== null && y !== null && clickX === null) {
    clickX = x + Math.floor((itemW * 32) / 2);
    clickY = y + Math.floor((itemH * 32) / 2);
    logEvent(tabId, `[ML] Использованы координаты stash (${clickX}, ${clickY})`);
  }

  if (clickX === null || clickY === null) {
    logEvent(tabId, '[FAIL] Предмет не найден');
    return false;
  }

  if (state.autotradeEnabled && !state.clickLocked) {
    try {
      await abortableSleep(preClickDelayMs(), controller);
      clickWithControl(clickX, clickY);
      logEvent(tabId, `[OK] Клик по (${clickX}, ${clickY})`);
      state.clickLocked = true;

      const hadPause = state.successPauseUntil > 0 || state.pauseUntil > 0;
      state.clearPauses();
      if (hadPause) logEvent(tabId, '[UNPAUSE] Паузы сняты после успешного клика');

      if (state.pressF5AfterSuccess && state.pressF5Delay > 0) {
        setTimeout(() => {
          if (state.running) {
            pressF5();
            logEvent(tabId, `[HO] Нажатие F5 через ${state.pressF5Delay / 1000}с`);
          }
        }, state.pressF5Delay);
      }

      moveMouse(1000, 300);
      await verifyClickResult(foundBBox, region, detector, settings, tabId, controller, signal);
    } catch (e) {
      logEvent(tabId, `[ERR] Ошибка клика: ${e}`);
      robot.keyToggle('control', 'up');
    }
  }

  state.activeClickCancel = null;
  return true;
}
