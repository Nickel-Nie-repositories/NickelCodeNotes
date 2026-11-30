# Change Log

All notable changes to the "NickelCodeNotes" extension will be documented in this file.

## [0.0.1]

### Added

- 接管 `*.ncnote` 文件的自定义编辑器（`CustomTextEditorProvider`）。
- `.ncnote` v1 文件格式：`version` / `camera` / `notes`（`id`、`x`、`y`、`w`、`color`、`text`），带解析容错与默认值补全。
- 画板渲染：点阵平面 + 六种颜色的便签，便签内文本按 `\n` 换行。
- 命令「新建画板」：用 `untitled` 打开并自动填入示例内容。
- 错误提示：JSON 语法错误时在画板顶部展示，不弹窗、不崩。
- 单测覆盖解析逻辑（12 项），以及激活与命令注册的冒烟测试。
