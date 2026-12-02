import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { DEFAULT_APPEARANCE, TEXTURE_ASSETS, boardBackground } from '../ncnote/appearance';

/**
 * PNG 纹理是仓库里的二进制素材，代码只按文件名引用。
 * 这里把「素材契约」钉住：文件存在、尺寸对、能拼出 webview URI。
 */
suite('背景纹理素材', () => {
  const root = vscode.Uri.joinPath(
    vscode.Uri.file(path.dirname(__dirname)),
    '..',
  ).fsPath;

  const texturePath = (file: string): string => path.join(root, 'media', 'textures', file);

  test('素材清单指向 media/textures 下的 png', () => {
    const files = Object.values(TEXTURE_ASSETS);
    assert.ok(files.length >= 2);
    for (const file of files) {
      assert.ok(file.endsWith('.png'), file);
      assert.ok(!file.includes('/') && !file.includes('\\'), `文件名不能带目录：${file}`);
    }
  });

  test('每个素材存在且是正方形 RGBA PNG', () => {
    for (const file of Object.values(TEXTURE_ASSETS)) {
      const full = texturePath(file);
      assert.ok(fs.existsSync(full), `缺少素材：${full}`);

      const bytes = fs.readFileSync(full);
      const signature = bytes.subarray(0, 8).toString('hex');
      assert.strictEqual(signature, '89504e470d0a1a0a', `${file} 不是 PNG`);

      const width = bytes.readUInt32BE(16);
      const height = bytes.readUInt32BE(20);
      assert.strictEqual(width, height, `${file} 不是正方形：${width}x${height}`);
      assert.strictEqual(bytes[24], 8, `${file} 位深应为 8`);
      assert.strictEqual(bytes[25], 6, `${file} 应为 RGBA（色型 6）`);
    }
  });

  test('有素材时拼成 webview URI，没有时退回 SVG', () => {
    const withAsset = boardBackground({ ...DEFAULT_APPEARANCE, bgTexture: 'grain' }, (file) =>
      `vscode-resource:/media/textures/${file}`,
    );
    assert.ok(
      withAsset.image.includes('vscode-resource:/media/textures/grain-256.png'),
      withAsset.image,
    );

    const withoutAsset = boardBackground({ ...DEFAULT_APPEARANCE, bgTexture: 'grain' });
    assert.ok(withoutAsset.image.includes('data:image/svg+xml'), withoutAsset.image);
  });

  test('没有 PNG 素材的纹理继续走 SVG', () => {
    const wood = boardBackground({ ...DEFAULT_APPEARANCE, bgTexture: 'wood' }, (file) => `X/${file}`);
    assert.ok(wood.image.includes('data:image/svg+xml'), wood.image);
    assert.ok(!wood.image.includes('X/'), wood.image);
  });
});
