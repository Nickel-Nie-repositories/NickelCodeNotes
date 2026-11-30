# Change Log

All notable changes to the "NickelCodeNotes" extension will be documented in this file.

## [0.0.1]

### Added

- 接管 `*.ncnote` 文件的自定义编辑器（`CustomTextEditorProvider`）。
- `.ncnote` v1 文件格式：`version` / `camera` / `notes`（`id`、`x`、`y`、`w`、`color`、`text`），带解析容错与默认值补全。
- 画板渲染：点阵平面 + 六种颜色的便签，便签内文本按 `\n` 换行。
- 命令「新建画板」：用 `untitled` 打开并自动填入示例内容。
- 便签外观：图钉风格改为 无 / 胶带 / 图钉 / 活页环 四种；图钉与活页环下移、更贴合纸面；活页环中心用遮罩真的挖穿纸面，能看到背景。
- 便签质感：双层/单层/无阴影、三档倾斜、左右卷边、底部压痕，全部可在外观面板里一边看示例一边调。
- 新增「文字下移」数值设置（滑块，0–40px，走 CSS 变量），并把纸面拆成 `::before` 图层以支持打孔。
- 新增「背景」三层设置：纯色（取色器）、纹理（无 / 颗粒 / 纤维 / 斑驳）、网格（无 / 实线 / 虚线 / 点线 / 点划线 / 双点划线）；网格为 SVG 瓦片，随相机缩放平移，线色按底色自动深浅。
- 背景新增两个尺寸滑块：`background.gridSize`（8–96 世界单位）与 `background.textureSize`（4–64 像素），纹理瓦片按尺寸重新生成。
- 设置项 `nickelCodeNotes.pin.style`、`nickelCodeNotes.pin.position`、`nickelCodeNotes.note.shadow`、`nickelCodeNotes.note.rotation`、`nickelCodeNotes.note.fold`、`nickelCodeNotes.note.press`，说明文字里带 `command:` 跳转链接。
- 「画板外观」面板：上方一张示例便签实时反映当前设置，下方每组设置一行「标签 + 下拉框」；选择后立即写回用户设置并刷新已打开的画板。面板与画板各自维护样式，不共用。
- 错误提示：JSON 语法错误时在画板顶部展示，不弹窗、不崩。
- 相机：空白处拖动平移、滚轮以光标为中心缩放（0.1×~8×）、单击便签平滑聚焦到视口中心、拖动时贴边自动位移（速度随距离衰减），状态条显示当前缩放比例。
- 拖动便签：抓取点改为真实元素（图钉 / 活页环 / 无钉时的一条半透明胶带），热区外扩 6px；拖动中只改页面内的位置，松手时整份文档替换一次提交坐标，一次拖动 = 一个撤销步。
- 编辑弹窗：双击便签打开全屏遮罩弹窗，`提交` / `重置` 两个按钮，点遮罩或按 `Esc` 关闭；单击改为延迟 240ms 聚焦，双击判定由单击逻辑自行维护，不依赖浏览器 `dblclick`；空文本可保存。
- 单测覆盖解析逻辑（12 项），以及激活、命令、清单、外观常量的检查。
