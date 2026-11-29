import sharp from 'sharp';

export type Region = [number, number, number, number]; // x, y, w, h

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

// PoE item frame purple, RGB bounds. Python FallbackDetector uses BGR
// [150,80,180]-[220,130,255], i.e. R 180-255, G 80-130, B 150-220.
const R_MIN = 180;
const R_MAX = 255;
const G_MIN = 80;
const G_MAX = 130;
const B_MIN = 150;
const B_MAX = 220;

const MAX_WORK_SIZE = 960;
const MIN_AREA = 500;
const MAX_AREA = 100000;
const MIN_SIDE = 30;
const MIN_ASPECT = 0.3;
const MAX_ASPECT = 3.0;

interface Component {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Color-based fallback detector. Finds the largest purple item frame on the
 * screenshot, mirroring the Python FallbackDetector without OpenCV: a
 * connected-component pass replaces findContours.
 */
export async function detectPurpleItem(
  rgb: Buffer,
  width: number,
  height: number,
  region?: Region | null
): Promise<BBox | null> {
  if (width <= 0 || height <= 0) return null;

  const scale = Math.min(1, MAX_WORK_SIZE / Math.max(width, height));
  const workW = Math.max(1, Math.round(width * scale));
  const workH = Math.max(1, Math.round(height * scale));

  let raw: Buffer;
  try {
    raw = await sharp(rgb, { raw: { width, height, channels: 3 } })
      .resize(workW, workH, { fit: 'fill' })
      .raw()
      .toBuffer();
  } catch {
    return null;
  }

  const n = workW * workH;
  if (raw.length < n * 3) return null;

  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = raw[i * 3];
    const g = raw[i * 3 + 1];
    const b = raw[i * 3 + 2];
    if (r >= R_MIN && r <= R_MAX && g >= G_MIN && g <= G_MAX && b >= B_MIN && b <= B_MAX) {
      mask[i] = 1;
    }
  }

  const labels = new Int32Array(n);
  const parent: number[] = [0];
  let next = 1;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    while (parent[x] !== root) {
      const nx = parent[x];
      parent[x] = root;
      x = nx;
    }
    return root;
  };

  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      const i = y * workW + x;
      if (!mask[i]) continue;
      const left = x > 0 ? labels[i - 1] : 0;
      const up = y > 0 ? labels[i - workW] : 0;
      if (left && up) {
        labels[i] = Math.min(left, up);
        union(left, up);
      } else if (left || up) {
        labels[i] = left || up;
      } else {
        labels[i] = next;
        parent[next] = next;
        next++;
      }
    }
  }

  const components = new Map<number, Component>();
  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      const label = labels[y * workW + x];
      if (!label) continue;
      const root = find(label);
      let c = components.get(root);
      if (!c) {
        c = { minX: x, minY: y, maxX: x, maxY: y };
        components.set(root, c);
      }
      if (x < c.minX) c.minX = x;
      if (y < c.minY) c.minY = y;
      if (x > c.maxX) c.maxX = x;
      if (y > c.maxY) c.maxY = y;
    }
  }

  const inv = 1 / scale;
  let best: BBox | null = null;
  let bestArea = 0;

  for (const c of components.values()) {
    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    const area = bw * bh;
    if (area <= MIN_AREA || area >= MAX_AREA) continue;
    if (bw < MIN_SIDE || bh < MIN_SIDE) continue;
    const aspect = bh > 0 ? bw / bh : 0;
    if (aspect <= MIN_ASPECT || aspect >= MAX_ASPECT) continue;
    if (area <= bestArea) continue;

    const x = Math.round(c.minX * inv);
    const y = Math.round(c.minY * inv);
    const w = Math.round(bw * inv);
    const h = Math.round(bh * inv);

    if (region) {
      const [rx, ry, rw, rh] = region;
      if (!(x < rx + rw && x + w > rx && y < ry + rh && y + h > ry)) continue;
    }

    bestArea = area;
    best = { x, y, w, h };
  }

  return best;
}
