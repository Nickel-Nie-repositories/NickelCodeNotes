// 使用 esbuild 把 src/extension.ts 打包成单个 dist/extension.js。
// 这样 node_modules 不需要随插件发布，启动也更快。
const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  minify: production,
  sourcemap: !production,
  sourcesContent: false,
  logLevel: 'info',
};

async function main() {
  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log('[watch] 正在监听源码变化，按 Ctrl+C 结束。');
    return;
  }

  await esbuild.build(options);
  console.log(production ? '构建完成（production）。' : '构建完成。');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
