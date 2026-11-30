# NickelCodeNotes

把 `.ncnote` 文件渲染成「侦探线索板」的 VS Code 扩展：一块可以无限平移缩放的平面，
上面散落着便签，便签之间可以用线连起来。

> 当前进度：**阶段 1 —— 文件格式 + 便签渲染（只读）**。
> 还没有平移、缩放、拖动、编辑和连线。

## 试一下

1. 用 VS Code 打开本项目，按 `F5` 启动扩展开发宿主。
2. 在开发宿主里打开仓库中的示例文件：`examples/welcome.ncnote`，应看到 6 张便签散落在点阵平面上。
3. 或者命令面板执行 **NickelCodeNotes: 新建画板**，会打开一个已填好示例内容的新画板。
4. 想直接改内容：右键该文件 → **重新打开方式…** → 文本编辑器，改完保存，画板会自动刷新。

## 文件格式

`.ncnote` 就是 UTF-8 的 JSON 文本：

```jsonc
{
  "version": 1,
  "camera": { "x": 0, "y": 0, "zoom": 1 },
  "notes": [
    { "id": "n1", "x": 60, "y": 60, "w": 260, "color": "yellow", "text": "便签内容\n可以换行" }
  ]
}
```

完整说明（含容错规则、图片存储方案的取舍）见 [docs/ncnote-format.md](docs/ncnote-format.md)。

## 实现要点

| 关注点 | 选择 | 原因 |
| --- | --- | --- |
| 编辑器类型 | `CustomTextEditorProvider`（文本型） | 撤销/重做、脏标记、热退出、diff、搜索全部免费 |
| 渲染方式 | DOM 便签 + 一层 CSS 变换 | 文字排版、输入法、命中检测都由浏览器负责 |
| 数据所有权 | 扩展侧解析校验，页面只渲染 | 页面不理解格式，换渲染方式不动协议 |
| 通信 | `postMessage` + `ready` 握手 | 页面加载完成前发的消息会丢 |

坐标系约定：`screen = world * zoom + camera`，`transform-origin: 0 0`。
平移缩放时**只改世界容器的一个 `transform`**，便签位置和层级一概不动。

## 目录结构

```text
NickelCodeNotes/
├─ .vscode/                 # F5 调试与任务配置
├─ docs/
│  └─ ncnote-format.md      # 文件格式规范
├─ examples/
│  └─ welcome.ncnote        # 示例画板（由 sample.ts 生成，勿手改）
├─ media/
│  ├─ ncnote.js             # 页面逻辑：收到 board → 建 DOM
│  ├─ ncnote.css            # 便签、网格、状态条样式
│  └─ icon*.png             # 占位图标
├─ src/
│  ├─ extension.ts          # 入口：注册编辑器 + 新建画板命令
│  ├─ ncnote/
│  │  ├─ format.ts          # 解析/校验/默认值（不依赖 vscode，可单测）
│  │  ├─ editorProvider.ts  # CustomTextEditorProvider + HTML 外壳
│  │  └─ sample.ts          # 新建画板时的示例内容
│  └─ test/
│     ├─ format.test.ts     # 解析逻辑单测
│     └─ extension.test.ts  # 激活冒烟测试
├─ dist/                    # esbuild 产物（不提交）
└─ out/                     # tsc 产物，仅供测试（不提交）
```

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run compile` | 类型检查 + 打包到 `dist/` |
| `npm run watch` | 监听源码变化持续打包（改完在开发宿主里 `Ctrl+R`） |
| `npm test` | 在真实扩展宿主中运行测试（首次会下载 VS Code） |
| `npm run vsix` | 打包成 `.vsix` |

## 后续阶段

1. **阶段 2**：相机 —— 拖动平移、滚轮缩放、缩放到光标。
2. **阶段 3**：拖动便签并把坐标写回文件（注意撤销粒度：`pointerup` 时提交一次编辑）。
3. **阶段 4**：连线（锚点 + 贝塞尔/正交走线）。
4. **阶段 5**：编辑文本、增删便签、多选。

## License

[MIT](LICENSE)
