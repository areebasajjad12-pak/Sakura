import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');
fs.mkdirSync(buildDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

const clamp = (v, min = 0, max = 255) => Math.max(min, Math.min(max, Math.round(v)));
const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// Signed distance to a single stylized sakura petal centered on (0, -offset) pointing UP
function petalSDF(x, y, scale) {
  const px = x / scale;
  const py = -y / scale; // flip so +py points UP
  // Center the teardrop petal slightly outward
  const cy = py - 0.42;
  // Width envelope widens near the top and pinches at the center
  const widthAtY = 0.255 * Math.sin(Math.max(0, Math.min(1, (py - 0.08) / 0.72)) * Math.PI);
  // Characteristic sakura notch at the very tip
  const tipNotch = py > 0.62 ? 0.095 * Math.exp(-Math.pow(px / 0.085, 2)) : 0;
  const dy = Math.max(0, Math.abs(cy) - 0.22);
  if (py < 0.07 || py > 0.84 - tipNotch) {
    return Math.hypot(Math.max(0, Math.abs(px) - Math.max(0, widthAtY)), Math.max(0.07 - py, py - (0.84 - tipNotch)));
  }
  const dSide = Math.abs(px) - widthAtY;
  return Math.max(dSide, Math.abs(dy) - 0.34);
}

function generateSakuraIcon(size = 256) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const scale = size * 0.44;

  const petalAngles = [0, 1, 2, 3, 4].map((k) => (k * Math.PI * 2) / 5);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);

      // Clean rounded squircle icon container
      const nx = Math.abs(dx) / (size * 0.455);
      const ny = Math.abs(dy) / (size * 0.455);
      const sq = Math.pow(nx, 4.8) + Math.pow(ny, 4.8);
      const idx = (y * size + x) * 4;
      if (sq > 1.0) {
        rgba[idx + 3] = 0;
        continue;
      }
      const edgeA = 1 - smoothstep(0.95, 1.0, sq);

      // Deep ambient indigo-obsidian gradient background
      const grad = y / size;
      let rr = 14 + (1 - grad) * 14;
      let gg = 12 + (1 - grad) * 8;
      let bb = 26 + (1 - grad) * 24;

      // Soft magenta ambient halo behind blossom
      const halo = Math.exp(-Math.pow(r / (size * 0.32), 2));
      rr += halo * 95;
      gg += halo * 22;
      bb += halo * 68;

      // Subtle glowing orbital ring
      const ringDist = Math.abs(r - size * 0.345);
      const ringAlpha = (1 - smoothstep(0, 1.8, ringDist)) * 0.24;
      rr = rr * (1 - ringAlpha) + 244 * ringAlpha;
      gg = gg * (1 - ringAlpha) + 114 * ringAlpha;
      bb = bb * (1 - ringAlpha) + 182 * ringAlpha;

      // Evaluate 5 crisp rotated petals (upright!)
      let minD = 999;
      let bestDistFromCenter = 0;
      for (const ang of petalAngles) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rx = dx * ca + dy * sa;
        const ry = -dx * sa + dy * ca;
        const d = petalSDF(rx, ry, scale);
        if (d < minD) {
          minD = d;
          bestDistFromCenter = r / scale;
        }
      }

      const petalAlpha = 1 - smoothstep(-0.012, 0.014, minD);
      if (petalAlpha > 0) {
        const t = Math.max(0, Math.min(1, bestDistFromCenter / 0.85));
        // Glossy sakura pink gradient: luminous pale blush inside -> vivid rose pink tips
        const pr = 255 - t * 18;
        const pg = 216 - t * 118;
        const pb = 236 - t * 62;
        const sheen = Math.max(0, 1 - Math.abs(minD + 0.04) / 0.06) * 0.25;
        rr = rr * (1 - petalAlpha) + (pr + sheen * 40) * petalAlpha;
        gg = gg * (1 - petalAlpha) + (pg + sheen * 40) * petalAlpha;
        bb = bb * (1 - petalAlpha) + (pb + sheen * 40) * petalAlpha;
      }

      // Crisp inner blossom core
      const coreGlow = Math.exp(-Math.pow(r / (size * 0.08), 2));
      const coreDot = 1 - smoothstep(size * 0.042, size * 0.056, r);
      rr += coreGlow * 55;
      gg += coreGlow * 35;
      bb += coreGlow * 45;
      rr = rr * (1 - coreDot) + 255 * coreDot;
      gg = gg * (1 - coreDot) + 245 * coreDot;
      bb = bb * (1 - coreDot) + 250 * coreDot;

      // Subtle glossy rim stroke around icon edge
      const rim = smoothstep(0.88, 0.96, sq) * (1 - smoothstep(0.96, 1.0, sq));
      rr += rim * 120 * 0.65;
      gg += rim * 70 * 0.65;
      bb += rim * 115 * 0.65;

      rgba[idx] = clamp(rr);
      rgba[idx + 1] = clamp(gg);
      rgba[idx + 2] = clamp(bb);
      rgba[idx + 3] = clamp(edgeA * 255);
    }
  }
  return encodePNG(size, size, rgba);
}

fs.writeFileSync(path.join(buildDir, 'icon.png'), generateSakuraIcon(256));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <defs>
    <radialGradient id="bg" cx="50%" cy="40%" r="65%">
      <stop offset="0%" stop-color="#271636"/>
      <stop offset="100%" stop-color="#090b13"/>
    </radialGradient>
    <radialGradient id="petal" cx="50%" cy="85%" r="85%">
      <stop offset="0%" stop-color="#ffe8f3"/>
      <stop offset="55%" stop-color="#f472b6"/>
      <stop offset="100%" stop-color="#db2777"/>
    </radialGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="56" fill="url(#bg)" stroke="#f472b6" stroke-opacity="0.38" stroke-width="3"/>
  <circle cx="128" cy="128" r="88" stroke="#f472b6" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="6 6"/>
  <g transform="translate(128 128)">
    ${[0, 72, 144, 216, 288]
      .map(
        (deg) =>
          `<path d="M0,-14 C24,-34 30,-74 10,-88 L0,-76 L-10,-88 C-30,-74 -24,-34 0,-14 Z" fill="url(#petal)" transform="rotate(${deg})"/>`
      )
      .join('')}
    <circle r="13" fill="#fff5f9"/>
  </g>
</svg>`;
fs.writeFileSync(path.join(buildDir, 'icon.svg'), svg);
console.log('[generate-icons] Updated build/icon.png and build/icon.svg');
