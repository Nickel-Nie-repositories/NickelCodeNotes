import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import {
  APPEARANCE_CONTROLS,
  DEFAULT_APPEARANCE,
  boardBackground,
  isAppearanceKey,
  noteStyleClasses,
  noteStyles,
  noteVars,
  titleStyle,
} from '../ncnote/appearance';

suite('扩展骨架', () => {
  test('扩展能被找到并成功激活', async () => {
    const extension = vscode.extensions.all.find(
      (candidate) => candidate.packageJSON.name === 'nickel-code-notes',
    );
    assert.ok(extension, '没有找到 nickel-code-notes 扩展');

    if (!extension.isActive) {
      await extension.activate();
    }

    assert.equal(extension.isActive, true);
  });

  test('注册了画板相关命令', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of ['nickelCodeNotes.newBoard', 'nickelCodeNotes.openAppearancePanel']) {
      assert.ok(commands.includes(id), `缺少 ${id} 命令`);
    }
  });

  test('声明了 *.ncnote 的自定义编辑器', () => {
    const extension = vscode.extensions.all.find(
      (candidate) => candidate.packageJSON.name === 'nickel-code-notes',
    );
    assert.ok(extension);

    const editors = extension.packageJSON.contributes?.customEditors ?? [];
    const board = editors.find((editor: { viewType: string }) => editor.viewType === 'nickelCodeNotes.board');
    assert.ok(board, '没有声明 nickelCodeNotes.board');
    assert.equal(board.selector[0].filenamePattern, '*.ncnote');
  });
});

suite('外观设置', () => {
  test('设置项顺序稳定', () => {
    assert.deepEqual(
      APPEARANCE_CONTROLS.map((control) => control.key),
      [
        'notePaper',
        'notePin',
        'notePos',
        'noteShadow',
        'noteRotate',
        'notePress',
        'noteFont',
        'noteTextOffset',
        'tablePaper',
        'tablePin',
        'tablePos',
        'tableShadow',
        'tablePress',
        'tableFont',
        'noteTableMaxW',
        'noteTableMaxH',
        'photoPaper',
        'photoPin',
        'photoPos',
        'photoShadow',
        'photoRotate',
        'photoPress',
        'photoFont',
        'notePhotoMaxW',
        'todoPaper',
        'todoPin',
        'todoPos',
        'todoShadow',
        'todoRotate',
        'todoPress',
        'todoFont',
        'annotationPaper',
        'annotationPin',
        'annotationPos',
        'annotationShadow',
        'annotationRotate',
        'annotationPress',
        'annotationFont',
        'shaderPaper',
        'shaderPin',
        'shaderPos',
        'shaderShadow',
        'shaderRotate',
        'shaderPress',
        'shaderFont',
        'motionLevel',
        'bgColor',
        'bgTexture',
        'bgTextureSize',
        'bgGrid',
        'bgGridSize',
        'bgGridWidth',
        'bgGridDepth',
        'titleWidth',
        'titleAlign',
        'titleSize',
        'titleBorder',
        'titleColor',
        'titleMaterial',
        'titleOpacity',
        'titleCollapsed',
        'barePinStyle',
        'ropeStyle',
        'ropeColor',
        'ropeAccent',
        'ropeWidth',
        'ropePhysics',
        'ropeCurve',
        'ropeSag',
        'ropeRough',
        'ropeShadow',
        'ribbonCurve',
        'ribbonSag',
        'ribbonGloss',
        'ribbonTwist',
        'ribbonShadow',
        'chainCurve',
        'chainSag',
        'chainShadow',
        'cableCurve',
        'cableSag',
        'cableGloss',
        'cableShadow',
        'twistedCurve',
        'twistedSag',
        'twistedPitch',
        'twistedShadow',
        'tapeCurve',
        'tapeSag',
        'tapeGloss',
        'tapeShadow',
        'lineCurve',
        'lineSag',
        'lineDash',
        'duoCurve',
        'duoSag',
        'duoPeriod',
        'duoSlant',
        'noteSelectionStyle',
        'noteSelectionColor',
        'noteSelectionWidth',
        'noteSelectionOffset',
        'ropeSelectionStyle',
        'ropeSelectionColor',
        'ropeSelectionWidth',
        'ropeSelectionOffset',
        'pinSelectionStyle',
        'pinSelectionColor',
        'pinSelectionWidth',
        'pinSelectionOffset',
        'tagLength',
        'tagThickness',
        'tagGap',
        'tagAlignLeft',
        'tagAlignRight',
        'tagAlignBottom',
        'tagShape',
      ],
    );
  });

  test('默认值都落在各自允许的范围内', () => {
    for (const control of APPEARANCE_CONTROLS) {
      if (control.kind === 'select') {
        const values = control.options.map((option) => option.value);
        assert.ok(values.includes(control.default), `${control.key} 的默认值不在选项里`);
      } else if (control.kind === 'range') {
        assert.ok(
          control.default >= control.min && control.default <= control.max,
          `${control.key} 的默认值超出区间`,
        );
      } else {
        assert.match(control.default, /^#[0-9a-f]{6}$/i, `${control.key} 的默认值不是颜色`);
      }
      assert.equal(DEFAULT_APPEARANCE[control.key], control.default);
    }
  });

  test('选项值与配置键都不重复', () => {
    const configs = new Set<string>();
    for (const control of APPEARANCE_CONTROLS) {
      assert.ok(!configs.has(control.config), `配置键重复：${control.config}`);
      configs.add(control.config);

      if (control.kind === 'select') {
        const values = control.options.map((option) => option.value);
        assert.equal(new Set(values).size, values.length, `${control.key} 的选项值重复`);
      }
    }
  });

  test('默认外观对应的 class 完整（纸张/图钉按 kind 单独取）', () => {
    const styles = noteStyles(DEFAULT_APPEARANCE);
    assert.deepEqual(styles, {
      text: {
        paper: 'note',
        pin: 'pin',
        pos: 'center',
        shadow: 'double',
        rotate: 'slight',
        press: 'on',
        font: 'board',
      },
      table: {
        paper: 'note',
        pin: 'pin',
        pos: 'center',
        shadow: 'double',
        rotate: 'none',
        press: 'on',
        font: 'board',
      },
      photo: {
        paper: 'photo',
        pin: 'tape',
        pos: 'center',
        shadow: 'double',
        rotate: 'slight',
        press: 'on',
        font: 'board',
      },
      todo: {
        paper: 'note',
        pin: 'pin',
        pos: 'center',
        shadow: 'double',
        rotate: 'slight',
        press: 'on',
        font: 'board',
      },
      annotation: {
        paper: 'note',
        pin: 'pin',
        pos: 'center',
        shadow: 'double',
        rotate: 'slight',
        press: 'on',
        font: 'board',
      },
      shader: {
        paper: 'note',
        pin: 'pin',
        pos: 'center',
        shadow: 'double',
        rotate: 'slight',
        press: 'on',
        font: 'board',
      },
    });

    assert.deepEqual(noteStyleClasses(styles.text), [
      'note--paper-note',
      'note--pin-pin',
      'note--pos-center',
      'note--shadow-double',
      'note--rotate-slight',
      'note--press-on',
      'note--font-board',
    ]);
  });

  test('默认外观对应的 CSS 变量完整', () => {
    assert.deepEqual(noteVars(DEFAULT_APPEARANCE), {
      '--text-offset': '14px',
      '--table-note-max-w': '460px',
      '--table-note-max-h': '380px',
      '--photo-note-max-w': '420px',
      '--tag-w': '88px',
      '--tag-h': '22px',
      '--tag-align-left': 'center',
      '--tag-align-right': 'center',
      '--tag-align-bottom': 'center',
      '--tag-radius': '3px',
      '--note-sel': '#ffd666',
      '--note-sel-soft': 'rgba(255, 214, 102, 0.45)',
      '--rope-sel': '#ffd666',
      '--rope-sel-soft': 'rgba(255, 214, 102, 0.45)',
      '--pin-sel': '#ffd666',
      '--pin-sel-soft': 'rgba(255, 214, 102, 0.45)',
      '--note-sel-width': '2px',
      '--note-sel-offset': '2px',
      '--rope-sel-width': '2px',
      '--rope-sel-offset': '2px',
      '--pin-sel-width': '2px',
      '--pin-sel-offset': '2px',
      '--note-font-body':
        '"Inter", system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
      '--note-font-mono': 'ui-monospace, "Cascadia Code", Consolas, "Sarasa Mono SC", monospace',
    });

    const mono = noteVars({ ...DEFAULT_APPEARANCE, noteFont: 'mono' });
    assert.equal(mono['--note-font-body'], mono['--note-font-mono'], '等宽方案正文也用等宽字体');

    const editor = noteVars({ ...DEFAULT_APPEARANCE, noteFont: 'editor' });
    assert.ok(editor['--note-font-body'].includes('--vscode-font-family'), editor['--note-font-body']);
  });

  test('背景：默认是两层瓦片（网格 + 纹理）', () => {
    const background = boardBackground(DEFAULT_APPEARANCE);
    assert.equal(background.color, '#23262d');
    assert.equal(background.gridCell, 24);
    assert.equal(background.textureSize, 12);
    assert.ok(background.image.includes('svg'), '网格应生成 SVG');
    assert.ok(background.image.includes(', '), '应包含两层');
    assert.ok(background.image.endsWith('none'), '默认纹理为无');
  });

  test('背景：网格尺寸写进瓦片尺寸', () => {
    const small = boardBackground({ ...DEFAULT_APPEARANCE, bgGridSize: 8 });
    const large = boardBackground({ ...DEFAULT_APPEARANCE, bgGridSize: 64 });
    assert.equal(large.gridCell, 64);
    assert.ok(decodeURIComponent(large.image).includes('width="64"'));
    assert.ok(decodeURIComponent(small.image).includes('width="8"'));
  });

  test('背景：纹理尺寸改变颗粒粗细', () => {
    const fine = boardBackground({ ...DEFAULT_APPEARANCE, bgTexture: 'grain', bgTextureSize: 8 });
    const coarse = boardBackground({ ...DEFAULT_APPEARANCE, bgTexture: 'grain', bgTextureSize: 64 });
    assert.ok(fine.image !== coarse.image, '不同尺寸应生成不同瓦片');
    assert.ok(decodeURIComponent(coarse.image).includes('baseFrequency="0.094"'));
  });

  test('背景：关掉网格与纹理时只剩 none', () => {
    const background = boardBackground({ ...DEFAULT_APPEARANCE, bgGrid: 'none', bgTexture: 'none' });
    assert.equal(background.image, 'none, none');
  });

  test('背景：浅色底使用深色网格线', () => {
    const dark = boardBackground({ ...DEFAULT_APPEARANCE, bgColor: '#111111' });
    const light = boardBackground({ ...DEFAULT_APPEARANCE, bgColor: '#f5f5f5' });
    assert.ok(dark.image.includes(encodeURIComponent('rgba(255, 255, 255, 0.21)')));
    assert.ok(light.image.includes(encodeURIComponent('rgba(0, 0, 0, 0.21)')));
  });

  test('背景：网格粗细与深浅可调', () => {
    const thin = decodeURIComponent(
      boardBackground({ ...DEFAULT_APPEARANCE, bgGridWidth: 1 }).image,
    );
    const thick = decodeURIComponent(
      boardBackground({ ...DEFAULT_APPEARANCE, bgGridWidth: 5 }).image,
    );
    assert.ok(thin.includes('stroke-width="1"'), thin);
    assert.ok(thick.includes('stroke-width="5"'), thick);

    const faint = decodeURIComponent(
      boardBackground({ ...DEFAULT_APPEARANCE, bgGridDepth: 0 }).image,
    );
    const heavy = decodeURIComponent(
      boardBackground({ ...DEFAULT_APPEARANCE, bgGridDepth: 100 }).image,
    );
    assert.ok(faint.includes('rgba(255, 255, 255, 0)'), faint);
    assert.ok(heavy.includes('rgba(255, 255, 255, 0.6)'), heavy);
  });

  test('标题样式默认值', () => {
    const title = titleStyle(DEFAULT_APPEARANCE);
    assert.equal(title.width, 320);
    assert.equal(title.align, 'center');
    assert.equal(title.size, 16);
    assert.equal(title.border, 'topBottom');
    assert.equal(title.color, '#9aa0a6');
    assert.equal(title.material, 'metal');
    assert.equal(title.opacity, 0.45);
  });

  test('标题透明度换算成 0..1', () => {
    assert.equal(titleStyle({ ...DEFAULT_APPEARANCE, titleOpacity: 0 }).opacity, 0);
    assert.equal(titleStyle({ ...DEFAULT_APPEARANCE, titleOpacity: 100 }).opacity, 1);
  });

  test('键名白名单', () => {
    assert.equal(isAppearanceKey('notePaper'), true);
    assert.equal(isAppearanceKey('pinStyle'), false);
    assert.equal(isAppearanceKey('bgGrid'), true);
    assert.equal(isAppearanceKey('somethingElse'), false);
    assert.equal(isAppearanceKey(undefined), false);
  });
});
