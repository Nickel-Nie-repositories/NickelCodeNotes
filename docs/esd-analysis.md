# ESD 方案问题分析

> 状态：分析稿（2026-12-29）。
> 依据：[`esd.md`](./esd.md) 工作稿 v0.1、[`code-ir.md`](./code-ir.md)、[`code-architecture.md`](./code-architecture.md)，
> 以及 `src/ncnote/code/` 当前实现。
> 目的：在补更多 `.grammar`、写 ESD 编译器之前，把会影响 ESD 格式和引擎结构的问题固定下来。
> 这不是对 ESD 方向的否定；方向成立，但“各语言只写一张 ESD”需要拆成几个明确的层次。

## 0. 摘要

1. **ESD 能把语法结构外置，不能把整门语言外置。** 词法、布局、字符串插值、预处理、符号依赖、复杂 lowering、作用域规则仍然需要语言代码。真正减少的是“写递归下降解析器”的成本，不是“新增语言只需一个文件”。
2. **当前最大的空缺不是规则写法，而是匹配语义没有定义。** 选择是否有序、`*` 是否回溯、动作何时执行、左递归是否允许、缓存键是什么，这些决定了同一份 ESD 会被编译成什么行为。必须先写成规范。
3. **token 模型必须二选一。** 现有实现预先构造平衡组树；ESD 写法是 token 级 `"("` / `")"`。这两套模型不能同时作为语法层的基础。ESD 文档已经指出这一点，但它是编译器结构的第一决策，不是实现细节。
4. **ESD 与 SourceIR 的耦合程度要控制。** 大量 SourceIR 节点不是一条规则的一比一映射（C 声明、switch/case、循环体、导入、解构等），这些必须由语言 lowering 完成。ESD 的 `build` 只适合直映分支。
5. **上下文敏感是通用引擎绕不开的。** C 的 typedef/cast、C++ 模板、TS 的 `<`、ASI、Python 缩进、字符串插值、预处理宏，都不是“把规则写细一点”能解决的，必须定义词法/语法/符号之间的协议。
6. **错误恢复和不完整输入是当前 ESD 的最大功能缺口。** 便签场景解析的经常是正在输入中的代码；没有“部分解析/opaque/恢复”原语，任何一条规则失败都可能让整个单元退化成空结果，这比全语言覆盖不足更伤体验。
7. **“十几种语言”的规模意味着不能追求完整文法。** 应明确哪些构造必须结构化、哪些进 `LocalSyntax`/不透明区域；否则工作量会回到为每门语言写一个编译器前端。

---

## 1. ESD 的外置边界

ESD 当前描述：

- 规则与 Pratt 表；
- 捕获、guard；
- 匹配后的建树动作；
- 元描述里的 `language`、`start`、`lexical`。

这已经覆盖了语法的核心部分，但下面这些仍不在 ESD 内，且每一项都会影响“新增语言需要改什么”：

| 能力 | 当前状态 | 影响 |
|---|---|---|
| 词法配置 | `c.grammar` 写 `lexical C_LEX`，引用的是 TypeScript 导出的常量 | ESD 不是唯一描述；`.grammar` 不能独立说明一门语言的 token |
| 布局/换行/缩进 | 由 `tokenizeUnit` 生成 `newline`/`indent`/`dedent`，或由 `[no LineTerminator]` guard 表达 | 两套机制并存，需统一 |
| 字符串插值/raw string/heredoc | 目前 tokenizer 把整个字符串作为一个 token | `TemplateString.expressions` 等无法从 token 得到 |
| 预处理/宏 | C 预处理行没有 token 类别；`c.grammar` 里 `<preprocessor-line>` 当前不存在 | 全文件文法在遇到 `#include` 时直接失败 |
| 符号查询实现 | `[when isTypeName(name)]` 只有文法入口，没有运行时服务 | C/C++ 声明与表达式消歧没有落点 |
| 复杂 lowering | 通过 `@namedAction` 留给语言代码 | 这部分无法由 ESD 校验，且工作量仍按语言计 |
| 作用域/角色/语义 | 语言层已有的 `*.analyze.ts` / roles | ESD 不管，也不需要管，但“新增语言只改 ESD”不成立 |

**判断：** “一张唯一的外置文法描述”应改为“一份语法/运算符描述 + 词法配置 + 少量 parser service + lowering/语义模块”。如果坚持所有东西都进一个文件，那么 ESD 需要同时容纳词法、布局、符号接口和完整 lowering，这会把它变成另一门通用编程语言，代价很高。

另有一个当前实现层面的问题：`boundary.ts` 直接 import 了 `C_LEX`/`CPP_LEX`/`TS_LEX` 并按 languageId 硬编码 profile；`tokenize.ts` 的 `OPERATORS`、`PUNCTUATION` 也是全局共享表。即使语法已经外置，新增语言仍可能需要修改共享目录。这与 `code-architecture.md` 里“新增语言时共享目录只修改注册表”的目标不一致，ESD 之前应先解决语言描述（包括词法/布局 profile）由谁提供的问题。

---

## 2. 匹配语义尚未定义

`esd.md` 定义了 ESD 能写什么，但没有定义：

- `A | B` 是有序选择还是并行选择，失败后是否回溯；
- `A?`、`A*`、`A+` 是否贪婪，是否会为了后面的元素回退；
- 动作在匹配成功时执行，还是在回溯后仍可能丢弃；
- guard 求值失败是否算匹配失败，能否触发回溯；
- `<Expr min=N>` 的精确绑定力语义；
- 左递归是否允许；
- memo 的 key 是什么，语义依赖变化时如何失效；
- Pratt 的 prefix 失败后是否回退到 atom。

这些不是文档细节。以当前 `grammarParser.ts` 为例：

- `choice` 采用有序选择，完整回溯；
- `repeat` 贪婪、不向后续元素回退（`repeat` 匹配到多少就固定消费多少）；
- `sequence` 里重复捕获的同名 `fields` 被后一次覆盖（`mergeFields`）；
- `repeat` 如果自身带 capture，会把整段 `values` 覆盖进字段，而内部捕获字段仍被合并；
- 解析 group 子节点时用同一个 `ctx`、但从 index 0 开始，而 memo key 只有 `rule@index`，没有“当前 node 数组”的身份；
- Pratt 的 prefix 命中但 operand 失败时直接返回 null，没有回退到 atom。

如果 ESD 编译器不先规定这些，那么 `c.grammar` 这样的文本可能在不同实现中产生不同解析结果，或者依赖未写明的求值顺序。

**建议：**

1. 明确采用 PEG 风格的递归下降：有序选择、失败不消费、`*`/`+` 贪婪且不回退、允许 backtracking。把“回退到 atom”写成 Pratt 的显式约定，或引入 `try(...)`/`cut` 原语。
2. 规定“动作只在分支确定成功后执行；回溯时丢弃所有动作结果”；或者规定动作必须可重复计算。两种都可，但要与 SourceIR 节点 id 的分配策略一致。
3. 左递归在 v1 直接禁止，并提供编译期检测；否则就必须实现 seed growing。当前 `compileGrammar` 是“检测到 active 就返回 null”，属于拒绝左递归，需要在 ESD 规范中写清楚。
4. memo key 至少包含：流身份（根 token 数组 / group 子数组 / NodeView 视图）、rule、入口 index、domain/mode、以及影响结果的上下文（如 `detail`、类型视图、符号版本）。更简单的替代是：带符号/视图依赖的区域不缓存。
5. 明确重复捕获的语义：重复中的字段是最后值还是数组；如果希望数组，写 `capture` 的输出规则。建议像 `parsePattern` 的 `repeat` 一样把“整个重复”作为一个值，内部字段不要按同名覆盖。

写编译器前，先把上述语义写成可测试的小内核，比在完整 C/C++ 文法上发现差异便宜得多。

---

## 3. token 流模型：组树还是扁平 token

这是当前最具体的结构冲突。

现状：

- `tokenizeLine` / `tokenizeUnit` 产生扁平 token；
- `buildNodeTree` 把 `(`、`)`、`[`、`]`、`{`、`}` 预先包成 `group` 节点；
- 语法引擎和 Pratt 工作在 `Node[]` 上，`"("` 这类字面量匹配不到 group，group 内还需要递归解析；
- `NodeView` 又允许把 `>>` 拆成多个逻辑 `>`，用于 TS 类型视图；
- 同时 `esd.md` 中的规则是 token 级写法：`"(" expression ")"`、`"{" items:block-item* "}"`。

也就是说，现在至少有三种“节点数组”：

1. 根 token 序列；
2. 每个 group 的 children；
3. NodeView 生成的视图序列。

ESD 必须选定一种作为语法层输入，其他形态只能作为可查询的辅助结构。

**建议：以扁平 token 为主模型，括号匹配作为解析器可查询的索引。** 理由：

- 语言之间括号的角色不完全相同（C 的声明器括号、模板尖括号、Python 的布局、JSX 标签），预分组会把角色提前定死；
- `>>` 拆分、`>=` 等 token 视图已经说明预分组的 token 边界不够；
- 扁平流才能表达“同一个 token 在不同 domain 被重新解释”；
- 错误恢复时可以显式跳到匹配的括号，而不需要先构造一棵可能错误的树。

保留 group 树作为旧 L1/旧分析器的结构没有问题；但新 ESD 编译器不要同时依赖两套。

如果选择保留 group 树，则 ESD 必须改写为组级文法，明确 `group` 是原子还是容器、跨组 token 如何比较（例如 `(T)` 与后面的 `x`），并且不能支持 token 级拆分。这与当前 ESD 的写法不兼容。

---

## 4. 上下文敏感与词法耦合

这一节是“为什么单靠 ESD 规则不够”的核心。

### 4.1 布局

- *C/Java/C#/Rust* 的换行基本不是语法 token，需要 guard 或 ASI；
- *JS/TS/Go* 有自动分号插入，且存在 restricted production；
- *Python* 的 `newline`/`indent`/`dedent` 本身就是正式 token。

当前 `[no LineTerminator]` 只能检查两个 token 之间有没有换行，不能替代 ASI 的“在不能继续时插入分号”。而 `tokenizeUnit` 又已经能生成 `newline`/`indent`/`dedent`。需要决定：

- 是把布局统一成词法层产生的正式 token；
- 还是让解析器在需要时插入虚拟 token；
- 还是把布局规则作为 parser 的一项服务，ESD 规则只声明 guard。

三者不能混用而没有一个权威来源。建议**布局由词法/布局服务产生，ESD 通过 token 或 guard 消费**；ASI 作为语言的布局策略，而不是散落在每条规则里的 `[no LineTerminator]`。

### 4.2 解析器驱动的词法

以下构造无法靠静态 token 正则处理：

- TS/JS 的模板字符串、JSX、正则 `/.../` 与除法；
- Python/C#/C++ 等语言的字符串插值；
- C/C++ 的预处理行、宏、原始字符串；
- Ruby/Perl 的 heredoc；
- Rust/C++ 的 raw string；
- Go 的 raw string。

当前 TypeScript 词法把反引号字符串整体作为一个 `string` token，因此 `TemplateString` 的 `expressions` 无法从 token 流得到；C 的预处理行没有 token 类别，`c.grammar` 的 `preprocessing-directive` 规则当前无法使用。这些都是先于 ESD 的输入能力问题。

**建议：** 给 ESD 编译器预留“外部扫描器 / 词法模式”端口，而不是把所有语言塞进通用 tokenizer。DSL 里可以声明“此 token 类别由 language scanner 提供”，ESD 只引用结果。对于便签分析，允许部分内容退化为 `LocalSyntax` 也是可接受的；但不能声称纯 ESD 能覆盖这些构造。

### 4.3 符号依赖

- C：`typedef` 名、`(T)x`、声明/表达式消歧；
- C++：在 C 的基础上还有模板名、`>>`、依赖名；
- TS/Swift/Java/C#：`<` 是泛型实参还是比较运算，需要推测；
- Rust：生命周期、宏调用、属性。

`[when ...]` 是正确的入口，但 ESD 文档只说了“查询结果有 yes/no/unknown”，没有说明：

- 符号事实由谁、在什么时候建立（当前 parser 层不应该扫符号表）；
- 符号表变化时，已缓存的规则结果如何失效；
- 同一个 token 在某些分支被当作 typedef、在另一些分支不是时，选择与缓存怎样一致；
- `yes`/`no`/`unknown` 分别如何驱动回溯。

**建议：**

- 把符号查询限制为少数 parser service（例如 `isTypeName`），不要把 parser 变成通用语义解析器；
- 对 C/C++ 采用“语言提供的轻量 scope/typedef provider + 必要时两遍解析或局部重解析”，并给 provider 加版本号；在版本变化后清空相关 memo；
- 对 TS/Java/C# 的 `<` 歧义，优先用**语法层的推测解析 + 回退**，不依赖符号表；
- 明确 `unknown` 不能当 `no`；可以产生带“不确定”标记的节点或走保守分支；
- 不要让 actions 一边建树一边写入符号表并试图在回溯时撤销；符号的收集应由确定的 pass 或事务化机制完成，否则与“action 是纯的”冲突。

这一条与 `code-ir.md`“语法层不做绑定解析”的分层存在张力：C 的语法分析实际上必须知道 typedef。需要正式选择一个折中方案（parser service 或两阶段重解析），否则 C/C++ 的 ESD 无法落地。

### 4.4 推测（speculation）

C 的 cast、TS 泛型调用、TS 箭头函数、Java/C# 的泛型、Rust 闭包都需要：

1. 先试一种解释；
2. 失败后完整回退；
3. 再试另一种（例如 `(T)x` 失败后回到 `(expr)`）。

C 当前文档也写了“prefix 命中后失败不会自动回退到 atom，仍待补”。这应该是 ESD 引擎的一等能力，建议以 `try` / `atomic` 或 Pratt 表项的显式 fallback 表达，并且要配套事务化的 cursor/memo/节点 id 处理。

---

## 5. ESD 与 SourceIR 的耦合

### 5.1 `build` 只覆盖直映

ESD 的目标动作包括：

- 一个规则/分支 → 一个 SourceIR 节点；
- `forward` 复用子结果；
- `@namedAction` 处理复杂情况。

但 SourceIR 中大量结构不是“单规则单节点”的：

- C `declaration` 含多个 `init-declarator`，可能产生多个 `FuncDecl`/`ValueDecl`；
- `switch` 的 case/default 与语句需要重组成 `DecisionStmt.cases`；
- 循环体的单语句需要变成 `Block`；
- `typedef`、存储类、限定符要组合成类型和修饰符；
- import/export 的 bindings、解构模式、局部 pattern；
- `FunctionDecl` 的 `role`、`TypeDecl.typeKind`、`sourceKind` 由上下文决定。

这些不能可靠地交给 `build` 的字段映射。**建议把 `build` 限定在“节点种类和字段一一对应”的分支，其余全部走 lowering 代码，并明确语言内部辅助值的类型和检查方式。**

### 5.2 中间表示选择

有两种路线：

- **A. ESD 直接产出 SourceIR。** 优点是少一层；缺点是要在 ESD 编译期知道全部 SourceIR 节点和字段的 schema，动作的每次回溯都可能分配并丢弃 SourceIR 节点，且语法会随 IR 演进而改。
- **B. ESD 产出中性解析树（规则名 + 捕获 + span），再由语言 lowering 产出 SourceIR。** 优点是语法稳定、恢复/部分解析更容易、lowering 可独立测试、动作只处理捕获；缺点是增加一次遍历和一层结构。

当前 ESD 文档里的 `build`/`forward` 是 A 的思路，而 `code-architecture.md` 的已有分层（文法 → AstNode → 语义）更接近 B。建议至少先用 B 做通引擎和试点；如果之后发现某些直映确实值得内联，再把 `build` 作为可选的语法糖加回，而不是让整套 ESD 从一开始就绑定 SourceIR。这个决定应当在写编译器前做出，因为会影响动作类型、IR schema 和测试方式。

### 5.3 IR schema 必须是机器可读的

如果坚持 A，`build` 的字段名、节点种类、数组/可选字段必须能在构建期校验。当前 `ir/source.ts` 只有 TypeScript interface：

- 没有运行时 schema；
- 没有校验器；
- 没有 `ToString` 实现（`code-ir.md` 要求每个节点都有）；
- ESD 里的 `build Name { text: ... }` 目前无法被自动检查。

需要选择：从 TS 类型生成 schema，还是以数据文件为唯一来源再生成 TS 类型。否则 ESD 的“可读可控”会变成“文本看起来对，运行时才发现字段写错”。

### 5.4 动作值模型需要补全

当前 ESD 文档列出捕获名、隐式值、字面量、`text(...)`、数组、组值。实际还缺：

- `span(capture)`：构成节点、拼接多子节点时需要使用子节点 span；
- 多 token 捕获的原始文本：`text(number)` 对单 token 没问题，但复合结构、模板、注释保留需要 `source.slice(span)`；
- 可选值的存在性：区分“未匹配”和“匹配为 null”；
- `LocalSyntax` 的构造：需要语言、localKind、字段以及子节点；
- 错误/不完整节点的标记；
- 空数组、单值/数组的统一规则（`Repeat` 的捕获是数组还是单值，是否自动 flatten）。

还应注意输入来源：`BoundaryUnit.text` 会把注释替换为空格，若要生成 SourceIR 中保真的文本/注释/trivia，解析器需要同时拿到原文或保留 trivia 位置。当前 token 只有 token 文本，没有“token 间空白/注释”的通用表示。

### 5.5 解析单元与 SourceFile 根

`code-ir.md` 的根是 `SourceFile { languageId, items: (Decl|Stmt)[] }`，但 `code-architecture.md` 说解析单位可以是跨行语句/声明，`boundary.ts` 也以语句/块为单位。`esd.md` 只定义了 `start translation-unit`。需要补充：

- 每种入口（statement、declaration、expression、type、文件/单元根）如何声明；
- 单元内部如何识别“这是声明还是语句”；
- 单元解析结果如何合并成 `SourceFile.items`，id/span 如何跨单元唯一；
- 跨单元的作用域和 typedef 如何传递；
- 不完整单元如何生成部分节点。

这直接影响性能与增量解析策略，不是构建完 ESD 再补的细节。

---

## 6. 不完整输入与错误恢复

便签代码经常是半成品：缺 `}`、缺 `;`、正在输入表达式。现有系统为此有：

- `lineIsIncomplete`、`tokenizeUnit`、`boundary` 的块查找；
- 旧 `GrammarPattern` 的 `opaque` 表达式模式；
- `code-ir.md` 的 `Unknown*` + `LocalSyntax`。

但 ESD 没有：

- 错误节点/错误恢复规则；
- 同步集合（sync set）；
- “恢复后继续解析”的策略；
- “这个区域保留为 opaque，但内部仍保留 token/可扫描引用”的定义。

如果没有这些，ESD 的规则匹配一旦失败，就只能在“整个单元失败”和“整段变成无结构文本”之间选，无法满足便签的体验。

**建议：** ESD v1 就设计以下原语，哪怕先由引擎统一实现：

- `recover` / 错误节点：规则失败时跳过到同步 token，并包成 `Unknown*`/`LocalSyntax`；
- `opaque` / `balanced`：一个结构化但不展开的区域，保留原始 token 或内部可解析片段；
- 不完整与非法区分：`incomplete` 是一种结果，不一定是错误；
- 对恢复区域内的引用扫描/子解析机制：至少能保留名字 token，后续语义层还能建立引用。

这项能力比“把 C++ 全语法写出来”更影响可用性。

---

## 7. 文法工程与规模

### 7.1 左递归

当前引擎拒绝左递归。C-like 语言的表达式用 Pratt 解决，但声明器、后缀、语句列表等仍天然有左递归。`c.grammar` 用 `atom suffix*` 改写，这是可行的，但需要：

- 明确规定不支持左递归，或实现 seed growing；
- 编译期检测所有直接/间接左递归并给出源码位置；
- 规定迭代形式中动作/捕获的形状，防止每个文法作者各写各的。

### 7.2 歧义与选择顺序

吊 else、C 声明/表达式、TS `<`、Rust 模式等，都是有歧义的。PEG 有序选择会“选第一个成功的”，错误顺序可能静默改变 AST。建议：

- 编译器给出 ambiguity/无效率/不可达分支的告警（至少基于规则可达性和首 token 集）；
- 把可能失败的顺序敏感规则作为测试重点；
- 对需要“最长匹配”的地方，明确使用有序选择还是显式 `try`。

### 7.3 组合与复用

十几种语言有大量共同结构（C 系的声明、表达式、控制流；脚本语言的语句）。完全复制 ESD 会带来维护负担；过早抽象又会把语言差异藏进“通用规则”。建议：

- 先允许复制/按语言独立，试点稳定后再提取 **纯词汇级** 共享片段（例如 string literal、列表、注释），
- 规则级继承/参数化暂缓，因为它会显著增加编译器语义。

### 7.4 覆盖率与成本控制

需要一张“每个语言必须结构化到什么程度”的表。例如：

- 必须结构化：声明名、类型、函数/方法、调用、成员访问、赋值、控制流、导入/导出；
- 可保留为语法子树：属性、注解、lambda 捕获、模式匹配复杂部分；
- 直接 `LocalSyntax`/不透明：预处理、宏、C++ 模板实例化细节、JSX、查询表达式、语言特有元编程。

否则每门语言的 ESD 都会退化成“写完整编译器”，且永远追不上语言版本。

### 7.5 校验与测试

ESD 编译器至少应检查：

- 未定义规则、重复规则、不可达规则；
- 重复捕获名、重复字段、非法捕获位置；
- nullable 重复（无限循环风险）、空的规则入口；
- Pratt 表引用了不存在的规则、`minBp` 越界/无意义值；
- 入口规则与 PRATT atom 的循环；
- 动作参数名未绑定、`build` 字段不存在或类型不匹配；
- 左递归。

并配：

- ESD 解析器自身的单测；
- 解析单元/错误恢复的黄金样例；
- 与现有 C/C++ 递归下降分析器的 refs 差分测试；
- 截断输入、缺括号、缺分号、坏 token 的语料；
- 性能预算（每单元耗时、memo 内存、全文件索引）。

### 7.6 元格式成本

`.grammar` 目前还没有读取器；`grammarParser.ts` 消费的是旧的 `GrammarDefinition`（`GrammarPattern`），不是 `.grammar` 文本。`grammarTypes.ts` 也还没有 ESD 的 `build`/`forward`/`@action`/`pratt` 类型。ESD 的语法、错误定位、编辑体验（至少行/列和规则名）本身要作为一个小项目做，不能只在 `esd.md` 里定义。

---

## 8. 当前仓库中的具体阻塞点

按“现在就能被验证的事实”列出：

1. **没有 ESD 解析器/编译器。** `grammarParser.ts` 只编译 `GrammarDefinition` 的旧组合子，不支持 `.grammar` 源文件、`build`、`forward`、`@namedAction`、`pratt` 块、`[when]`。
2. **`c.grammar` 不能在当前节点树上执行。** 规则使用 token 级 `"("`，当前 `Node[]` 中括号是 `group` 原子；文档也承认这个表示差异。
3. **`SyntaxFrontend` 与 ESD 链路未接通。** `SyntaxFrontend.parse(source)` 没有实现；C/C++ 仍走 `*.analyze.ts`；TS 入口只做词法和 `incomplete`，不产 refs；`ts.expression.ts` 的表达式解析没有被 `analyzeTypeScriptLine` 使用。
4. **共享代码仍有语言硬编码。** `boundary.ts` 内嵌三份 lexical profile；`tokenize.ts` 的运算符表是全局的，新增运算符需要改共享 tokenizer。
5. **字符串/预处理输入能力不足。** TS 模板字符串整体是一个 token，无法产生 `TemplateString.expressions`；C 预处理行没有 token 类别，`c.grammar` 的 `preprocessing-directive` 不可用。
6. **memo 键不完整。** 当前 key 为 `rule@index`；group 子数组与根 token 数组、类型视图下可能存在同名/同 index 的缓存冲突风险。ESD 若引入符号/视图依赖，还需要版本或“不缓存”区域。
7. **Pratt 能力与 ESD 描述不匹配。** 现有 `pratt.ts` 只有 token 列表 + 代码 hook；没有 ESD 写出的带模式表项、`conditional`/`cast`、隐式 `left`/`right`/`operator`、`<Expr min=N>`、prefix 失败回退。
8. **重复/捕获语义有歧义。** `repeat` 内字段会被覆写，`options`/`capture` 和动作之间的数组/单值规则未统一；这与 ESD 的“组值不自动拍平”需要一起定义。
9. **无错误恢复/诊断。** `parseGrammar` 失败返回 `null`；没有 farthest failure、expected 集、错误节点、同步点；这与便签场景的部分解析目标不匹配。
10. **SourceIR 尚未成为运行时契约。** `ir/source.ts` 只有类型，没有 schema/校验/ToString；`SourceFile` 根与单元解析如何合并尚未定义。

---

## 9. 建议的最小内核与实施顺序

### 第 0 步：先决定的架构问题

1. ESD 是否字面意义上“一个文件一门语言”，还是“一个语法描述 + 语言代码”？
2. token 流用扁平 token（推荐）还是 group 树？
3. ESD 输出 SourceIR（A）还是中性解析树（B，推荐先做），`build` 是否只做直映糖？
4. 左递归：禁止还是实现 seed growing？
5. 解析单位和符号服务：C 的 typedef 用 parser service，还是先解析后重解析？
6. 布局归词法服务、解析器虚拟 token 还是 guard？
7. 错误恢复由通用引擎负责，还是由语言声明恢复点/语言回调？

### 第 1 步：把 ESD 编译器做成最小可用内核

范围只包含：

- 字面量/词法类别/规则引用/序列/选择/捕获/可选/重复；
- 两个表达式入口：值表达式、类型表达式（`minBp` 语义固定）；
- Pratt 的简单表项 + 带模式表项；
- 显式 `try`/回退（至少服务 TS `<`/C cast）；
- 有效值模型：值 + span + 可选性 + 数组；
- 最大失败位置/诊断；
- 一个不完整输入的恢复原语；
- 明确的缓存键/不缓存规则。

先让这份内核在少量手写规则上稳定，不要先写完整 C 文法。

### 第 2 步：用一个垂直试点接通

建议优先用 **TypeScript 的值表达式 + 类型表达式** 做试点，因为 `ts.expression.ts` / `ts.types.ts` 已有手写基线，可以对照 AST/行为；试点只覆盖核心表达式，不要求 JSX、模板插值、复杂类语法。第二个试点再选 **C 声明/语句**，专门验证 typedef guard、C 声明器、`build` 与 lowering 的边界。C 的完整预处理/宏不进入这一步。

### 第 3 步：补语言基础设施

- 布局服务（ASI 或缩进 token 二选一并固定）；
- 外部扫描器/词法模式（插值字符串、预处理器、正则）；
- 单元入口与跨单元作用域；
- C/C++ 的 typedef provider / 重解析策略；
- 错误恢复和部分解析的语料测试。

### 第 4 步：扩展语言与迁移

- 保持旧 C/C++ 分析器和新链路并行，先用差分测试确认 refs 不退化；
- 每种语言先列“必须结构化”的语法清单，再写 ESD；
- 迁移完成后再删旧的 `c.*`/`cpp.*` 分析器和临时规则层。

---

## 10. 需要现在就确认的问题清单

以下问题如果没有答案，ESD 编译器会不断返工：

- [ ] 新增一门语言，究竟允许改哪些文件？ESD 能否引用 TS 常量作为词法配置？
- [ ] 是否接受 `build` 只覆盖部分节点、其他节点全部用 lowering 代码？
- [ ] 是否接受先产出中间解析树？
- [ ] 扁平 token 还是组树？
- [ ] 引入哪些上下文服务？是否允许 parser 依赖符号表？
- [ ] 解析粒度和入口规则是什么？
- [ ] 错误恢复是引擎内置还是语言提供？
- [ ] 前 3 门语言和每门语言必须结构化的最小集合是什么？

这些问题的答案会决定 ESD 的语法、`ParseContext`、IR schema 和试点范围；它们比再增加几条 C 规则更优先。
