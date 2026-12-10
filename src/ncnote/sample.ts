import {
  Board,
  DEFAULT_ROPE_ACCENT,
  DEFAULT_ROPE_COLOR,
  DEFAULT_ROPE_STYLE,
  DEFAULT_ROPE_WIDTH,
  FORMAT_VERSION,
  createNote,
  createPin,
} from './format';

/**
 * 新建画板时写入的示例内容。
 * 文本刻意写成「能读的说明」，这样第一次打开就知道格式怎么长。
 */
export function sampleBoard(): Board {
  const notes = [
    createNote({
      x: 60,
      y: 60,
      w: 260,
      color: 'yellow',
      text: '这是一个 .ncnote 文件\n\n它就是一个 JSON 文本，\n用「重新打开方式 → 文本编辑器」\n可以直接看、直接改。',
    }),
    createNote({
      x: 380,
      y: 60,
      w: 240,
      color: 'pink',
      text: '一个小方块 = 一条便签\n\nx / y 是左上角的世界坐标；\nw 是宽度；\n高度由文字自动撑开。',
    }),
    createNote({
      x: 680,
      y: 90,
      w: 220,
      color: 'blue',
      text: 'color 可选：\nyellow / pink / blue\ngreen / purple / gray',
    }),
    createNote({
      x: 90,
      y: 300,
      w: 260,
      color: 'green',
      text: '现在还只是「只读渲染」：\n不能拖动、不能编辑、\n也没有缩放和平移。\n这些会在后续阶段加。',
    }),
    createNote({
      x: 400,
      y: 320,
      w: 240,
      color: 'purple',
      text: 'camera 记录视角：\nx / y 是视野左上角，\nzoom 是缩放倍率。',
    }),
    createNote({
      x: 700,
      y: 350,
      w: 220,
      color: 'gray',
      text: '改完这个文件保存，\n画板会自动刷新。',
    }),
  ];

  // 一颗独立的裸图钉：不依附任何便签
  const pin = createPin({ x: 620, y: 250 });

  return {
    version: FORMAT_VERSION,
    camera: { x: 0, y: 0, zoom: 1 },
    title: 'NickelCodeNotes 示例板',
    description:
      '一个 .ncnote 就是一份 JSON：便签、连线和视角都记在里面。\n把鼠标移到标题栏上就能看到这段简介。',
    notes,
    pins: [pin],
    // 一条先挂在便签图钉、再挂到裸图钉上的绳子
    ropes: [
      {
        id: 'rope-1',
        from: { kind: 'note', id: notes[1].id },
        to: { kind: 'pin', id: pin.id },
        style: DEFAULT_ROPE_STYLE,
        color: DEFAULT_ROPE_COLOR,
        accent: DEFAULT_ROPE_ACCENT,
        width: DEFAULT_ROPE_WIDTH,
        head: 'none',
        tail: 'none',
      },
    ],
    ink: [],
    // 示例幽灵箭头：灯泡打开时才可见，只连接两张便签
    ghostArrows: [
      {
        id: 'ghost-arrow-1',
        from: notes[0].id,
        to: notes[1].id,
        shape: 'straight',
      },
    ],
    ghostTrees: [{ root: notes[0].id, arrows: ['ghost-arrow-1'] }],
    legend: { collapsed: false, items: [] },
    icons: {},
  };
}
