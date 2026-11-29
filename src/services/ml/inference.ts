import * as ort from 'onnxruntime-node';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import sharp from 'sharp';
import { logEvent } from '../utils/logger';

export interface DetectionResult {
  bbox: [number, number, number, number]; // x, y, w, h
  confidence: number;
}

function getModelPath(modelPath: string): string {
  if (path.isAbsolute(modelPath) && fs.existsSync(modelPath)) return modelPath;
  // In a packaged build the model is copied to resources/models (extraResources).
  // onnxruntime-node must read it from the real filesystem, not from inside
  // app.asar, so the resources path takes priority there.
  const packagedPath = path.join(process.resourcesPath ?? '', 'models', path.basename(modelPath));
  if (app.isPackaged && fs.existsSync(packagedPath)) return packagedPath;
  const candidates = [
    path.resolve(modelPath),
    path.join(app.getAppPath(), 'src', modelPath),
    path.join(app.getAppPath(), modelPath),
    path.join(process.resourcesPath ?? '', modelPath),
    path.join(app.getPath('exe'), '..', modelPath),
  ];
  return candidates.find(p => fs.existsSync(p)) ?? modelPath;
}

export class InferenceEngine {
  private session: ort.InferenceSession | null = null;
  private inputName = '';
  private readonly inputSize: number;
  private readonly confidenceThreshold: number;
  private readonly nmsIouThreshold: number;
  private inferenceTimes: number[] = [];

  constructor(
    private readonly modelPath: string,
    inputSize = 640,
    confidenceThreshold = 0.5,
    nmsIouThreshold = 0.45
  ) {
    this.inputSize = inputSize;
    this.confidenceThreshold = confidenceThreshold;
    this.nmsIouThreshold = nmsIouThreshold;
  }

  async init(): Promise<void> {
    const resolved = getModelPath(this.modelPath);
    if (!fs.existsSync(resolved)) throw new Error(`Model not found: ${resolved}`);
    logEvent('main', `[ML] Загрузка модели: ${resolved}`);

    const opts: ort.InferenceSession.SessionOptions = {
      executionProviders: ['dml', 'cpu'],
      graphOptimizationLevel: 'all',
    };

    this.session = await ort.InferenceSession.create(resolved, opts);
    this.inputName = this.session.inputNames[0];
  }

  async detect(rgb: Buffer, width: number, height: number): Promise<DetectionResult | null> {
    if (!this.session) throw new Error('Session not initialized');

    const { data: resized, scale, padW, padH } = await this.letterbox(rgb, width, height);

    const float32 = new Float32Array(3 * this.inputSize * this.inputSize);
    for (let i = 0; i < this.inputSize * this.inputSize; i++) {
      float32[i] = resized[i * 3] / 255;                   // R
      float32[this.inputSize * this.inputSize + i] = resized[i * 3 + 1] / 255; // G
      float32[2 * this.inputSize * this.inputSize + i] = resized[i * 3 + 2] / 255; // B
    }

    const tensor = new ort.Tensor('float32', float32, [1, 3, this.inputSize, this.inputSize]);
    const t0 = Date.now();
    const output = await this.session.run({ [this.inputName]: tensor });
    this.inferenceTimes.push(Date.now() - t0);

    const preds = output[this.session.outputNames[0]].data as Float32Array;
    return this.postprocess(preds, height, width, scale, padW, padH);
  }

  private async letterbox(rgb: Buffer, w: number, h: number): Promise<{ data: Buffer; scale: number; padW: number; padH: number }> {
    const scale = Math.min(this.inputSize / h, this.inputSize / w);
    const newH = Math.round(h * scale);
    const newW = Math.round(w * scale);
    const padH = Math.floor((this.inputSize - newH) / 2);
    const padW = Math.floor((this.inputSize - newW) / 2);

    // rgb is a raw 3-channel buffer (no PNG encode/decode round-trip).
    const data = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } })
      .resize(newW, newH)
      .extend({ top: padH, bottom: this.inputSize - newH - padH, left: padW, right: this.inputSize - newW - padW, background: { r: 114, g: 114, b: 114 } })
      .raw()
      .toBuffer();

    return { data, scale, padW, padH };
  }

  private postprocess(
    preds: Float32Array,
    origH: number,
    origW: number,
    scale: number,
    padW: number,
    padH: number
  ): DetectionResult | null {
    // YOLOv8 output: [1, 5, 8400] -> [5, 8400]
    const numPreds = preds.length / 5;
    const boxes: [number, number, number, number][] = [];
    const scores: number[] = [];

    for (let i = 0; i < numPreds; i++) {
      const conf = preds[4 * numPreds + i];
      if (conf < this.confidenceThreshold) continue;
      boxes.push([preds[i], preds[numPreds + i], preds[2 * numPreds + i], preds[3 * numPreds + i]]);
      scores.push(conf);
    }

    if (!boxes.length) return null;

    const keep = this.nms(boxes, scores);
    if (!keep.length) return null;

    const bestIdx = keep.reduce((a, b) => scores[a] > scores[b] ? a : b);
    const [cx, cy, bw, bh] = boxes[bestIdx];

    const x = Math.max(0, Math.round((cx - bw / 2 - padW) / scale));
    const y = Math.max(0, Math.round((cy - bh / 2 - padH) / scale));
    const w = Math.round(bw / scale);
    const h = Math.round(bh / scale);

    if (w <= 0 || h <= 0) return null;
    return { bbox: [x, y, w, h], confidence: scores[bestIdx] };
  }

  private nms(boxes: [number, number, number, number][], scores: number[]): number[] {
    const sorted = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
    const keep: number[] = [];

    const used = new Set<number>();
    for (const i of sorted) {
      if (used.has(i)) continue;
      keep.push(i);
      for (const j of sorted) {
        if (i !== j && !used.has(j) && this.iou(boxes[i], boxes[j]) > this.nmsIouThreshold) {
          used.add(j);
        }
      }
    }
    return keep;
  }

  private iou(a: [number, number, number, number], b: [number, number, number, number]): number {
    const ax1 = a[0] - a[2] / 2, ay1 = a[1] - a[3] / 2, ax2 = a[0] + a[2] / 2, ay2 = a[1] + a[3] / 2;
    const bx1 = b[0] - b[2] / 2, by1 = b[1] - b[3] / 2, bx2 = b[0] + b[2] / 2, by2 = b[1] + b[3] / 2;
    const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
    const iy = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
    const inter = ix * iy;
    const union = a[2] * a[3] + b[2] * b[3] - inter;
    return inter / (union + 1e-6);
  }

  getStats() {
    if (!this.inferenceTimes.length) return { count: 0, avgMs: 0, minMs: 0, maxMs: 0 };
    const avg = this.inferenceTimes.reduce((a, b) => a + b, 0) / this.inferenceTimes.length;
    return { count: this.inferenceTimes.length, avgMs: avg, minMs: Math.min(...this.inferenceTimes), maxMs: Math.max(...this.inferenceTimes) };
  }
}
