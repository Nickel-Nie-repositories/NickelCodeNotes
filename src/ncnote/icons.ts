import * as vscode from 'vscode';

import { ICON_NAME_PATTERN, sanitizeIcon, type BoardIcon, type IconPart } from './format';

/**
 * 内置图标：`media/icons/*.svg`，文件名（不含扩展名）就是 `:name:` 里的 name。
 *
 * 这里只负责把 SVG 文本拆成「视图盒 + 子元素」，
 * 真正的白名单化交给 format.ts 的 sanitizeIcon（和文件内嵌图标走同一条校验）。
 */

/** 根节点上可以继承给子元素的样式属性 */
const ROOT_ATTRS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'fill-opacity',
  'opacity',
  'stroke-dasharray',
];

/** 单个图标文件的大小上限 */
const MAX_ICON_BYTES = 32 * 1024;

/**
 * 把一段 SVG 文本规范化成「视图盒 + 几何元素」。
 * 解析失败返回 undefined（调用方跳过这个文件）。
 */
export function normalizeSvg(source: string): BoardIcon | undefined {
  const text = String(source ?? '');
  if (!text.includes('<svg')) {
    return undefined;
  }

  // 根节点：取 viewBox 与可继承的描边/填充属性
  const rootMatch = /<svg\b([^>]*)>/i.exec(text);
  if (!rootMatch) {
    return undefined;
  }

  const rootAttrs = readAttributes(rootMatch[1]);
  const inherited: Record<string, string> = {};
  for (const name of ROOT_ATTRS) {
    if (rootAttrs[name]) {
      inherited[name] = rootAttrs[name];
    }
  }

  const parts: IconPart[] = [];
  const tagPattern = /<([a-z]+)\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(text)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = readAttributes(match[2]);

    // 子元素没写的继承根节点样式
    for (const [name, value] of Object.entries(inherited)) {
      if (attrs[name] === undefined) {
        attrs[name] = value;
      }
    }

    parts.push({ tag, attrs });
  }

  // 交给统一的校验器：白名单元素/属性、viewBox 合法性都由它把关
  return sanitizeIcon({ viewBox: rootAttrs.viewBox || '0 0 24 24', parts });
}

/** 解析一段属性字符串：key="value" 或 key='value' */
function readAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }

  return attrs;
}

/**
 * 读出 `media/icons/` 下所有 SVG，返回 name → 图标。
 * 名字不合规（含数字、空格）的文件会被跳过。
 */
export async function loadIcons(extensionUri: vscode.Uri): Promise<Record<string, BoardIcon>> {
  const dir = vscode.Uri.joinPath(extensionUri, 'media', 'icons');
  const icons: Record<string, BoardIcon> = {};

  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(dir);
  } catch {
    return icons; // 没有目录就当没有图标
  }

  for (const [file, type] of entries) {
    if (type !== vscode.FileType.File || !file.toLowerCase().endsWith('.svg')) {
      continue;
    }

    const name = file.slice(0, -4).toLowerCase();
    if (!ICON_NAME_PATTERN.test(name)) {
      continue;
    }

    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, file));
      if (bytes.byteLength > MAX_ICON_BYTES) {
        continue;
      }
      const icon = normalizeSvg(Buffer.from(bytes).toString('utf8'));
      if (icon) {
        icons[name] = icon;
      }
    } catch {
      // 单个图标读失败不影响其他
    }
  }

  return icons;
}
