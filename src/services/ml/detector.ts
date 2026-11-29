import { app, screen as electronScreen } from 'electron';
import sharp from 'sharp';
import { InferenceEngine, DetectionResult } from './inference';
import { detectPurpleItem } from './fallback';
import { logEvent } from '../utils/logger';
import * as path from 'path';
import * as fs from 'fs';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const robot = require('@hurdlegroup/robotjs');

export type Region = [number, number, number, number]; // x, y, w, h

interface Screenshot {
  buffer: Buffer;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

function captureScale(): number {
  try {
    const display = electronScreen.getPrimaryDisplay();
    const physicalWidth = robot.getScreenSize().width;
    return physicalWidth / display.size.width || 1;
  } catch {
    return 1;
  }
}

function bgraToRgb(
  image: Buffer,
  width: number,
  height: number,
  byteWidth: number,
  bytesPerPixel: number
): Buffer {
  if (bytesPerPixel === 3) {
    // Already RGB (some platforms); still honour possible row padding.
    if (byteWidth === width * 3) return image;
    const out = Buffer.allocUnsafe(width * height * 3);
    for (let y = 0; y < height; y++) {
      image.copy(out, y * width * 3, y * byteWidth, y * byteWidth + width * 3);
    }
    return out;
  }

  const out = Buffer.allocUnsafe(width * height * 3);
  for (let y = 0; y < height; y++) {
    const srcRow = y * byteWidth;
    const dstRow = y * width * 3;
    for (let x = 0, s = srcRow, d = dstRow; x < width; x++, s += 4, d += 3) {
      out[d] = image[s + 2];
      out[d + 1] = image[s + 1];
      out[d + 2] = image[s];
    }
  }
  return out;
}

function takeScreenshot(region?: Region | null): Screenshot | null {
  try {
    const scale = captureScale();
    const full = robot.getScreenSize();
    const offsetX = region ? Math.max(0, Math.min(full.width - 1, Math.round(region[0] * scale))) : 0;
    const offsetY = region ? Math.max(0, Math.min(full.height - 1, Math.round(region[1] * scale))) : 0;
    const width = region
      ? Math.max(1, Math.min(full.width - offsetX, Math.round(region[2] * scale)))
      : full.width;
    const height = region
      ? Math.max(1, Math.min(full.height - offsetY, Math.round(region[3] * scale)))
      : full.height;

    // Native region capture: no full-screen grab and no PNG encode/decode.
    const bitmap = robot.screen.capture(offsetX, offsetY, width, height);
    const rgb = bgraToRgb(
      bitmap.image,
      bitmap.width,
      bitmap.height,
      bitmap.byteWidth,
      bitmap.bytesPerPixel || 4
    );
    return { buffer: rgb, width: bitmap.width, height: bitmap.height, offsetX, offsetY };
  } catch (e) {
    logEvent('main', `[ML] Ошибка захвата экрана: ${e}`);
    return null;
  }
}

class MLDetector {
  private engine: InferenceEngine | null = null;
  private useML = false;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  async init(modelPath: string, confidenceThreshold: number): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit(modelPath, confidenceThreshold);
    return this.initPromise;
  }

  private async doInit(modelPath: string, confidenceThreshold: number): Promise<void> {
    try {
      this.engine = new InferenceEngine(modelPath, 640, confidenceThreshold);
      await this.engine.init();
      this.useML = true;
      logEvent('main', '[ML] ONNX модель загружена');
    } catch (e) {
      this.useML = false;
      logEvent('main', `[ML] Ошибка загрузки модели, используется fallback: ${e}`);
    }
    this.initialized = true;
  }

  async detectItem(
    region?: Region | null,
    saveDebug = false,
    allowFallback = false
  ): Promise<[number, number, number, number] | null> {
    const captureStart = Date.now();
    const screen = takeScreenshot(region);
    const captureMs = Date.now() - captureStart;
    if (!screen) {
      logEvent('main', '[ML] Скриншот не получен');
      return null;
    }

    // Diagnostics: dump the last frame when the item was never found.
    if (saveDebug) {
      try {
        const dir = path.join(app.getPath('temp'), 'poe-trader-debug');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, 'screen.png');
        await sharp(screen.buffer, { raw: { width: screen.width, height: screen.height, channels: 3 } })
          .png()
          .toFile(file);
        logEvent('main', `[ML] DEBUG: скриншот ${screen.width}x${screen.height} сохранён в ${file}`);
      } catch (e) {
        logEvent('main', `[ML] DEBUG: не удалось сохранить скриншот: ${e}`);
      }
    }

    let result: DetectionResult | null = null;
    let inferenceMs = 0;

    if (this.useML && this.engine) {
      try {
        const t0 = Date.now();
        result = await this.engine.detect(screen.buffer, screen.width, screen.height);
        inferenceMs = Date.now() - t0;
      } catch (e) {
        logEvent('main', `[ML] Ошибка детекции, fallback: ${e}`);
        result = null;
      }
    }

    // The color fallback used to run on every frame where YOLO found nothing,
    // which doubled the cost of each failed attempt. Only use it when ML is
    // unavailable or when the caller explicitly asks for it (diagnostics).
    let fallbackMs = 0;
    if (!result && (!this.useML || allowFallback)) {
      const t0 = Date.now();
      // The frame is already cropped to the region; pass null so the fallback
      // does not compare crop-relative coords with absolute screen coords.
      result = await this.fallbackDetect(screen.buffer, screen.width, screen.height, null);
      fallbackMs = Date.now() - t0;
    }

    // Update the breakdown on every frame, success or not: the search loop
    // only ever sees null frames, so otherwise [PERF] shows stale values.
    this.lastTimings = { captureMs, inferenceMs, fallbackMs };

    if (!result) return null;

    const [x, y, w, h] = result.bbox;
    const screenBBox: [number, number, number, number] = [
      x + screen.offsetX,
      y + screen.offsetY,
      w,
      h,
    ];
    const [sx, sy, sw, sh] = screenBBox;

    if (region) {
      const scale = captureScale();
      const [rx, ry, rw, rh] = [
        region[0] * scale,
        region[1] * scale,
        region[2] * scale,
        region[3] * scale,
      ];
      if (!(sx < rx + rw && sx + sw > rx && sy < ry + rh && sy + sh > ry)) return null;
    }

    return screenBBox;
  }

  lastTimings: { captureMs: number; inferenceMs: number; fallbackMs: number } = {
    captureMs: 0,
    inferenceMs: 0,
    fallbackMs: 0,
  };

  // Purple color fallback (PoE item frame color)
  private async fallbackDetect(
    pngBuf: Buffer,
    width: number,
    height: number,
    region?: Region | null
  ): Promise<DetectionResult | null> {
    const box = await detectPurpleItem(pngBuf, width, height, region);
    if (!box) return null;
    return { bbox: [box.x, box.y, box.w, box.h], confidence: 0 };
  }

  isUsingML(): boolean { return this.useML; }
  isInitialized(): boolean { return this.initialized; }
}

let _instance: MLDetector | null = null;

export function getMLDetector(): MLDetector {
  if (!_instance) _instance = new MLDetector();
  return _instance;
}

export async function initMLDetector(modelPath: string, confidenceThreshold = 0.5): Promise<void> {
  await getMLDetector().init(modelPath, confidenceThreshold);
}
