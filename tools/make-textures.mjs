/*
 * 生成背景纹理 PNG（无依赖，Node 直接跑）：
 *
 *   node tools/make-textures.mjs
 *
 * 产出写到 media/textures/。想换成自己做的图，直接用同名文件覆盖即可，
 * 不必改这个脚本——只要保证：正方形、无缝、透明底、颗粒用 alpha 表达。
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'media', 'textures');

// ---------- 最小 PNG 编码 ----------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- 确定性随机（同一版脚本每次生成同样结果） ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 颗粒：逐像素稀疏点，锐利离散 ----------

function grain(size, seed) {
  const rand = mulberry32(seed);
  const pixels = Buffer.alloc(size * size * 4, 0);

  for (let i = 0; i < size * size; i += 1) {
    const roll = rand();
    let alpha = 0;
    let dark = true;

    if (roll < 0.09) {
      // 暗颗粒
      alpha = 34 + Math.floor(rand() * 52); // 34..85
    } else if (roll < 0.14) {
      // 亮颗粒
      alpha = 26 + Math.floor(rand() * 38); // 26..63
      dark = false;
    } else {
      continue;
    }

    const offset = i * 4;
    pixels[offset] = dark ? 0 : 255;
    pixels[offset + 1] = dark ? 0 : 255;
    pixels[offset + 2] = dark ? 0 : 255;
    pixels[offset + 3] = alpha;
  }

  return pixels;
}

// ---------- 斑点：少量更大的锐利圆点 ----------

function speckle(size, seed) {
  const rand = mulberry32(seed);
  const pixels = Buffer.alloc(size * size * 4, 0);
  const count = Math.round((size * size) / 850);

  const dot = (cx, cy, radius, dark, alpha) => {
    const r2 = radius * radius;
    for (let y = Math.floor(cy - radius) - 1; y <= cy + radius + 1; y += 1) {
      for (let x = Math.floor(cx - radius) - 1; x <= cx + radius + 1; x += 1) {
        if (x < 0 || y < 0 || x >= size || y >= size) {
          continue;
        }
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r2) {
          continue;
        }
        const offset = (y * size + x) * 4;
        // 硬边：只在 alpha 更低时才覆盖，避免叠出硬块
        if (pixels[offset + 3] >= alpha) {
          continue;
        }
        pixels[offset] = dark ? 0 : 255;
        pixels[offset + 1] = dark ? 0 : 255;
        pixels[offset + 2] = dark ? 0 : 255;
        pixels[offset + 3] = alpha;
      }
    }
  };

  for (let i = 0; i < count; i += 1) {
    const dark = rand() < 0.82;
    dot(
      rand() * size,
      rand() * size,
      0.7 + rand() * 1.9,
      dark,
      dark ? 46 + Math.floor(rand() * 54) : 30 + Math.floor(rand() * 34),
    );
  }

  return pixels;
}

// ---------- 输出 ----------

const SIZE = 256;
const files = [
  { name: 'grain-256.png', data: grain(SIZE, 0x5eed) },
  { name: 'speckle-256.png', data: speckle(SIZE, 0xc0ffee) },
];

mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const png = encodePng(SIZE, SIZE, file.data);
  writeFileSync(join(outDir, file.name), png);
  console.log(`${file.name}: ${SIZE}x${SIZE}, ${(png.length / 1024).toFixed(1)} KB`);
}
