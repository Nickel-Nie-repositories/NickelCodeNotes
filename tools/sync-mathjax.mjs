// 把 node_modules 里的 MathJax 复制进 media/，保证扩展运行时不需要 node_modules
// 用法：node tools/sync-mathjax.mjs  （npm run sync-mathjax）
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'mathjax', 'es5', 'tex-svg.js');
const to = join(root, 'media', 'mathjax', 'tex-svg.js');
const licenseFrom = join(root, 'node_modules', 'mathjax', 'LICENSE');
const licenseTo = join(root, 'media', 'mathjax', 'LICENSE');

await mkdir(dirname(to), { recursive: true });
await copyFile(from, to);
await copyFile(licenseFrom, licenseTo);

const { size } = await stat(to);
console.log(`mathjax → media/mathjax/tex-svg.js (${(size / 1024 / 1024).toFixed(2)} MB)`);
