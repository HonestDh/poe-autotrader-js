/* Generates resources/icon.ico from an inline SVG source. */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SIZES = [16, 24, 32, 48, 64, 128, 256];
// Sizes ≤48 use raw BMP (DIB) — Explorer's shell PNG decoder is unreliable for small
// icons (produces horizontal-stripe artifacts); System.Drawing decodes them fine,
// which is why the bug only shows in Explorer/taskbar and not in .NET icon viewers.
const BMP_MAX = 48;

/**
 * Small sizes need a bolder layout: brighter gem, stronger border, no dark
 * bottom facet — a down-scaled detailed gem collapses into mush. Bigger sizes
 * keep the full design.
 */
function svgFor(size) {
  const small = size <= 32;
  const inset = small ? 4 : 8;
  const strokeWidth = small ? 5 : 4;
  const stroke = small ? '#60606e' : '#4a4a55';
  const g1 = small ? '#d9b8ff' : '#c9a3ff';
  const g2 = small ? '#915fde' : '#7b3fd4';
  const gem = 'M128 44 L196 96 L128 208 L60 96 Z';
  const facet1 = 'M128 44 L196 96 L128 96 Z';
  const facet2 = small ? null : 'M128 96 L196 96 L128 208 Z';
  const parts = [
    `<path d="${gem}" fill="url(#gem)"/>`,
    `<path d="${facet1}" fill="#e5d4ff" opacity="0.55"/>`,
  ];
  if (facet2) parts.push(`<path d="${facet2}" fill="#5b2a9e" opacity="0.55"/>`);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b2b33"/>
      <stop offset="1" stop-color="#131318"/>
    </linearGradient>
    <linearGradient id="gem" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${g1}"/>
      <stop offset="1" stop-color="${g2}"/>
    </linearGradient>
  </defs>
  <rect x="${inset}" y="${inset}" width="${256 - inset * 2}" height="${256 - inset * 2}" rx="44" fill="url(#bg)" stroke="${stroke}" stroke-width="${strokeWidth}"/>
  ${parts.join('')}
</svg>`);
}

/**
 * Encode a PNG (RGBA) as a 32-bit DIB — the classic pre-Vista ICO image format
 * Explorer's shell handles most reliably. Windows expects the DIB height to be
 * DOUBLE the image height (XOR bitmap + AND mask); writing single height makes
 * the shell stretch the image vertically and show only its bottom part.
 */
async function encodeBmp(png, size) {
  const { data } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  // XOR bitmap: 32bpp BGRA, bottom-up.
  const rowBytes = size * 4;
  const xor = Buffer.alloc(rowBytes * size);
  for (let y = 0; y < size; y++) {
    const src = y * rowBytes;
    const dst = (size - 1 - y) * rowBytes;
    for (let x = 0; x < size; x++) {
      const s = src + x * 4, d = dst + x * 4;
      xor[d] = data[s + 2];     // B
      xor[d + 1] = data[s + 1]; // G
      xor[d + 2] = data[s];     // R
      xor[d + 3] = data[s + 3]; // A
    }
  }
  // AND mask: 1bpp, rows DWORD-aligned, all zero (alpha carries transparency,
  // so the mask is ignored for 32bpp — it just has to exist at the right size).
  const maskRow = 4 * Math.ceil(size / 32); // ceil(size/8) bytes, rounded to 4
  const mask = Buffer.alloc(maskRow * size);

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);            // biSize
  header.writeInt32LE(size, 4);           // biWidth
  header.writeInt32LE(size * 2, 8);       // biHeight = XOR + AND
  header.writeUInt16LE(1, 12);            // biPlanes
  header.writeUInt16LE(32, 14);           // biBitCount
  header.writeUInt32LE(0, 16);            // biCompression = BI_RGB
  header.writeUInt32LE(xor.length, 20);
  return Buffer.concat([header, xor, mask]);
}

async function main() {
  const outDir = path.join(__dirname, '..', 'resources');
  fs.mkdirSync(outDir, { recursive: true });

  const entries = [];
  for (const size of SIZES) {
    const png = await sharp(svgFor(size)).resize(size, size).png().toBuffer();
    const image = size <= BMP_MAX ? await encodeBmp(png, size) : png;
    entries.push({ size, image });
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = header.length + dir.length;
  entries.forEach((entry, i) => {
    const o = i * 16;
    const dim = entry.size === 256 ? 0 : entry.size;
    dir[o] = dim;
    dir[o + 1] = dim;
    dir[o + 2] = 0;
    dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(entry.image.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += entry.image.length;
  });

  const ico = Buffer.concat([header, dir, ...entries.map(entry => entry.image)]);
  fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
  fs.writeFileSync(path.join(outDir, 'icon.png'), await sharp(svgFor(256)).resize(256, 256).png().toBuffer());
  console.log(`icon.ico written: ${ico.length} bytes, sizes=${SIZES.join(',')}`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
