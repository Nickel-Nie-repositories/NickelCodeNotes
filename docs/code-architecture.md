# 代码分析架构

本文记录 `src/ncnote/code/` 的分层、接口和迁移顺序。语法引擎的具体实现可以更换；
这些边界不随引擎更换而改变。

## 目标与非目标

目标是给便签提供稳定的**引用结构**：

- 声明位置和符号类别；
- 类型引用；
- 调用/构造、成员访问、参数；
- 读/写；
- 导入/导出；
- 所在作用域。

不做完整编译器、类型检查或语法校验。解析不出的区域保留为 `raw`/`opaque` 节点；
语法错误和不完整输入应尽量返回部分 AST，而不是整行返回空结果。

## 分层

```text
源文本（行或逻辑单元）
  → 词法 / token（语言层提供词法配置）
  → 语法前端（引擎可替换）→ 统一 AstNode + 诊断
  → 文档索引 / 作用域（从 AST 建立，缓存）
  → 语义层（角色映射 + 符号解析）→ AnalyzedLineRef
  → 便签功能层（find / VS Code API）
```

约束：

- **解析器不写 refs**，只产出 AST；
- **语义层不操作 token**，只消费 AST 和符号信息；
- **共享代码不按 languageId 分支**；
- **行只是输出时的投影**，解析单位可以是跨行的语句/声明；
- 文档作用域和符号索引来自 AST，不再用正则扫描花括号。

## 已固定的接口

### 统一 AST — `syntax/ast.ts`

`AstNode` 是唯一的语法节点类型，文法、Pratt 和将来的外部引擎都使用它。

- `start` / `end`：相对本次 parse 的 `source` 的 0-based 偏移；
- `children`：按源码顺序的子节点；
- `fields`：命名槽位（如 `callee`、`name`、`body`）；
- `opaque`：未结构化展开的原始区域，仍保留 token 子节点；
- `error`：错误恢复产生的节点；
- `rule`：直接由文法产生的节点保留规则名。

`SyntaxResult` 包含 `root`、`diagnostics`、`incomplete`。解析语法错误不抛异常。

### 引擎无关的语法端口 — `syntax/frontend.ts`

```ts
interface SyntaxFrontend {
  parse(source: string, options?): SyntaxResult;
}
```

语言模块通过这个端口交付 AST。具体背后是自研文法 + Pratt，还是 tree-sitter 等
外部引擎，由语言模块自己决定；语义、文档和功能层不感知。

### 节点视图 — `syntax/nodeView.ts`

有些语法上下文需要把复合 token 当作多个逻辑 token 读取（例如 `A<B<C>>`）。
`NodeView` 提供只读投影和“视图下标 → 原序列下标”映射：

- 不修改原始 token 流；
- 拆分后的 token 保留正确的 span；
- 停在拆分 token 中间时，原 token 视为尚未完整消费；
- 没有独立 Cursor 对象，仍然是 nodes + index 透传。

当前的 TS 类型解析已经改用它，`>>` 不再在解析器里临时伪造 token。

### 文法与 Pratt

`grammarTypes.ts`、`grammarParser.ts`、`pratt.ts` 共用同一个 `AstNode`：

- 文法规则捕获写进 `fields`；
- 同一次 parse 内按 `rule@index` 做 packrat 缓存；
- 左递归仍显式拒绝，并且拒绝结果不写入缓存；
- `index` 是唯一游标参数。

后续引擎基础补充（错误恢复、更多组合子、编译期规则检查）都放在这一层，
但不能出现具体语言的分支。语言特有的消歧 hook 只能产出 AST，不能产出 refs。

## 语言模块的边界

共享层不能出现语言名判断。新增语言的改动应限制在：

```text
languages/<lang>/
  lex.ts         词法配置
  grammar.ts     声明/语句/类型文法（或对应引擎的等价物）
  operators.ts   Pratt 操作符表
  roles.ts       角色映射（数据）
  features.ts    查找功能
  index.ts       adapter 注册
```

共享引擎需要新能力时，应增加适用于所有语言的通用原语并配测试，而不是为某门语言
打补丁。验收标准：新增语言时，共享目录只修改注册表。

## 迁移顺序

1. **引擎基础**（进行中）
   - 已完成：统一 `AstNode`、`SyntaxFrontend` 契约、节点视图、文法/Pratt 共享 AST、
     `fields`、packrat 缓存；
   - 待做：错误恢复与诊断、规则编译期检查、更多组合子。
2. **TypeScript 纵向试点**
   - 用 TS 把 `lex → 文法/Pratt → AST → 角色映射 → refs` 真正接通；
   - 覆盖多行单元和作用域；
   - 期间不新增其他语言。
3. **C / C++ 迁移**
   - 用同一套前端和语义层替换现存的 `c.*`、`cpp.*` 手写分析器；
   - 新旧结果做样例对照，确认没有退化后再删除旧实现；
   - 替换 `scope.ts`、`statement.ts`、`split.ts` 等正则/文本辅助层。
4. **后续语言**
   - 先完成试点和迁移，再按语言模块边界逐个增加。

## 现状说明

- `grammarParser.ts` / `pratt.ts` / `ts.expression.ts` / `ts.types.ts` 尚未接入
  `analyzeTypeScriptLine`；TS 目前只做词法和不完整判断。
- C/C++ 仍沿用 `c.*`、`cpp.*` 的旧分析器，迁移完成前保持可用。
- 旧的 L2 规则层（`local.ts`）只在测试里使用；`pattern.ts`、`pending.ts` 等没有
  生产引用，迁移完成后再删除。
- `semantic.ts` 的 `resolveInfo` 目前没有被 adapter 使用；语义解析在试点阶段接入。
