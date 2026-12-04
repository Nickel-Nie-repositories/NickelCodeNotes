/**
 * `.ncnote` 容器格式（v1）
 *
 * 一个文件由「文本段 + 二进制段」组成：
 *
 *   0   magic     8 字节：N C N O T E 0x00 0x01
 *   8   jsonLen   uint32 LE
 *   12  binLen    uint32 LE
 *   16  binCrc    uint32 LE（二进制段的 CRC32）
 *   20  flags     uint32 LE（保留，现在固定 0）
 *   24  json      UTF-8，普通画板 JSON，图片用 { offset, length } 引用二进制段
 *   24+jsonLen    binary 图片字节依次排列
 *
 * 为什么要这么分：
 * - 文本段是普通 JSON：可以被工具读、被 diff、出错时也能人眼排查；
 * - 图片不再 base64：省 1/3 体积，也避免每次解析都要解码大字符串；
 * - 引用是「偏移 + 长度」，不依赖文件名/哈希，读写都是 O(1)。
 *
 * 兼容：读到不带 magic 的文件按旧版纯 JSON 处理（自动按新格式写回）。
 */

import { createHash } from 'node:crypto';

const MAGIC = new Uint8Array([0x4e, 0x43, 0x4e, 0x4f, 0x54, 0x45, 0x00, 0x01]);
const HEADER_SIZE = 24;

/** 图片内容 → 已写入的引用（同一张图只存一份） */
function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** 图片段在二进制里的位置；文本段里的 image 对象长这样 */
export interface BlobRef {
  offset: number;
  length: number;
}

/** 文本段里图片长什么样（写盘形态） */
interface StoredImage {
  mime?: unknown;
  width?: unknown;
  height?: unknown;
  offset?: unknown;
  length?: unknown;
  full?: StoredImage;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** 标准 CRC32（与 zip/png 一致） */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function hasContainerMagic(bytes: Uint8Array): boolean {
  if (bytes.length < MAGIC.length) {
    return false;
  }
  return MAGIC.every((value, index) => bytes[index] === value);
}

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

function normalizeBase64(value: string): string {
  void 0;
  return value;
}

/**
 * 把磁盘字节解开成「文本段 JSON」，并把二进制段里的图片内联成 base64。
 * 这样上层的 parseBoard / 渲染代码完全不用改。
 */
export function decodeBoardFile(bytes: Uint8Array): { text: string; legacy: boolean } {
  if (!hasContainerMagic(bytes)) {
    return { text: decoder.decode(bytes), legacy: true };
  }
  if (bytes.length < HEADER_SIZE) {
    throw new Error('文件头不完整');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(8, true);
  const binLength = view.getUint32(12, true);
  const jsonEnd = HEADER_SIZE + jsonLength;
  const binEnd = jsonEnd + binLength;
  if (binEnd > bytes.length) {
    throw new Error('文件被截断：段长度超出文件大小');
  }

  const jsonText = decoder.decode(bytes.subarray(HEADER_SIZE, jsonEnd));
  const binary = bytes.subarray(jsonEnd, binEnd);

  let record: unknown;
  try {
    record = JSON.parse(jsonText);
  } catch {
    throw new Error('文本段不是合法 JSON');
  }

  inlineImages(record, binary);
  return { text: `${JSON.stringify(record, null, 2)}\n`, legacy: false };
}

/** 把内存里的 base64 图片重新打包成「文本段 + 二进制段」 */
export function encodeBoardFile(text: string): Uint8Array {
  let record: unknown;
  try {
    record = JSON.parse(text);
  } catch {
    throw new Error('要保存的内容不是合法 JSON');
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  /** 内容哈希 → 引用：多张便签用同一张图时，二进制段里只放一份 */
  const seen = new Map<string, { offset: number; length: number }>();

  const collect = (image: unknown): void => {
    if (!image || typeof image !== 'object') {
      return;
    }
    const value = image as StoredImage & { data?: unknown };
    const full = (value as { full?: unknown }).full;
    // 先处理 full：偏移递增，保证引用与二进制段顺序一致
    if (full) {
      collect(full);
    }
    if (typeof value.data !== 'string' || value.data.length === 0) {
      // 已经是引用（没有内联数据）就原样保留
      return;
    }
    const bytes = Buffer.from(normalizeBase64(value.data), 'base64');
    const key = hashBytes(bytes);
    const known = seen.get(key);
    if (known) {
      value.offset = known.offset;
      value.length = known.length;
    } else {
      chunks.push(bytes);
      value.offset = size;
      value.length = bytes.length;
      seen.set(key, { offset: size, length: bytes.length });
      size += bytes.length;
    }
    delete (value as { data?: unknown }).data;
  };

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    const object = value as Record<string, unknown>;
    if (object.image) {
      collect(object.image);
    }
    for (const key of Object.keys(object)) {
      if (key === 'image') {
        continue;
      }
      const child = object[key];
      if (child && typeof child === 'object') {
        visit(child);
      }
    }
  };

  visit(record);

  const jsonBytes = encoder.encode(`${JSON.stringify(record, null, 2)}\n`);
  const binaryLength = size;
  const total = HEADER_SIZE + jsonBytes.length + binaryLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);

  out.set(MAGIC, 0);
  view.setUint32(8, jsonBytes.length, true);
  view.setUint32(12, binaryLength, true);
  view.setUint32(20, 0, true);
  out.set(jsonBytes, HEADER_SIZE);

  let offset = HEADER_SIZE + jsonBytes.length;
  let crcInput: Uint8Array;
  if (binaryLength > 0) {
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    crcInput = out.subarray(HEADER_SIZE + jsonBytes.length);
    view.setUint32(16, crc32(crcInput), true);
  } else {
    view.setUint32(16, 0, true);
  }

  return out;
}

/** 读取容器里各段的元信息（调试/测试用） */
export function readContainerHeader(bytes: Uint8Array): {
  jsonLength: number;
  binaryLength: number;
  crc: number;
  flags: number;
} | null {
  if (!hasContainerMagic(bytes) || bytes.length < HEADER_SIZE) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    jsonLength: view.getUint32(8, true),
    binaryLength: view.getUint32(12, true),
    crc: view.getUint32(16, true),
    flags: view.getUint32(20, true),
  };
}

/** 把二进制段里的图片塞回 JSON（base64），并去掉偏移字段 */
function inlineImages(record: unknown, binary: Uint8Array): void {
  const inline = (image: unknown): void => {
    if (!image || typeof image !== 'object') {
      return;
    }
    const value = image as StoredImage & { data?: unknown; full?: unknown };
    if (value.full) {
      inline(value.full);
    }
    const offset = typeof value.offset === 'number' ? value.offset : -1;
    const length = typeof value.length === 'number' ? value.length : 0;
    if (offset < 0 || length <= 0) {
      return;
    }
    const slice = binary.subarray(offset, offset + length);
    value.data = Buffer.from(slice).toString('base64');
    delete value.offset;
    delete value.length;
  };

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    const object = value as Record<string, unknown>;
    if (object.image) {
      inline(object.image);
    }
    for (const key of Object.keys(object)) {
      if (key === 'image') {
        continue;
      }
      const child = object[key];
      if (child && typeof child === 'object') {
        visit(child);
      }
    }
  };

  visit(record);
}
