# 外置文法描述（ESD）

> 状态：工作稿 v0.1。
> 文件后缀：`.grammar`。
> 示例：[c.grammar](../src/ncnote/code/languages/c.grammar)。

ESD（Externalized Syntax Description，外置文法描述）是语言文法的可读源文件格式。它描述：

- 规则（rule）和终结符/非终结符结构；
- Pratt 表达式的运算符结合力表；
- 规则上的布局 guard 和语义 guard；
- 规则匹配后如何构造 SourceIR 节点。

ESD 不直接执行，也不替代 `GrammarPattern`。它是文法编译器的输入，目标是经过规范化语法 IR 后生成 `ParseContext` 使用的解析函数和动作。文法编译、动作注册、上下文查询和错误恢复都属于实现层；`.grammar` 文件本身只描述语法与有限的建树动作。

ESD 的一个核心约束是：**每条规则都必须以 `rule` 关键字开头**。元描述和 Pratt 表不是规则，不写 `rule`。这样 `.grammar` 文件里的规则行不会和其他项目的文本、宏脚本或普通配置混淆。

---

## 1. 文件结构

一个 `.grammar` 文件由以下部分组成：

```text
grammar <name> { ... }       # 文件元描述
pratt <name> { ... }         # 可选的 Pratt 表，一个或多个
rule <name> ::= ... ;        # 规则
```

注释使用 `#`，从 `#` 到行尾都被忽略。

### 1.1 元描述

文件开头必须有元描述：

```text
grammar c {
  language c;
  version 1;
  start translation-unit;
  lexical C_LEX;
}
```

字段含义：

| 字段 | 含义 |
|---|---|
| `grammar` | 这份文法的名字；用于引用和诊断 |
| `language` | 这份文法服务的语言 id；例如 `c`、`typescript` |
| `version` | 文法描述版本 |
| `start` | 默认入口规则名 |
| `lexical` | 关联的词法配置名；省略时由调用方提供 |

`language` 是必填信息。它只说明文法服务的语言，不代表具体解析器、语义服务或文档级功能。

### 1.2 注释

```text
# C declaration grammar
rule declaration ::= ... ;
```

注释不属于文法，不参与匹配、捕获或动作。

---

## 2. 基本规则

### 2.1 规则格式

一条规则写成：

```text
rule <name> ::= <alternatives> ;
```

其中 `<alternatives>` 是由 `|` 分开的多个分支：

```text
rule primary-expression ::=
    id:identifier -> forward(id)
  | number:<number> -> build Literal { literalKind: "number", text: text(number) }
  | "(" value:expression ")" -> forward(value);
```

规则名下可以有多个分支；每个分支末尾可以写自己的动作。动作按分支选择，不会把不同分支的结果合并到一起。

规则名前必须有 `rule`。规则引用只写规则名本身，不再写 `rule`：

```text
rule expression-statement ::= value:expression ";"
  -> build ExprStmt { expression: value };
```

`value:expression` 中的 `expression` 是对另一条规则的引用。

### 2.2 基本元素

ESD 首版支持这些基本元素：

| 写法 | 含义 |
|---|---|
| `"if"` | 字面量 token；匹配值等于该字符串的 token |
| `<identifier>` | token 类别；由词法配置提供 |
| `<number>`、`<string>` | 常见 token 类别 |
| `RuleName` | 规则引用 |
| `EOF` | 输入结束 |
| `( ... )` | 文法分组，不是源码中的括号 token |
| `A \| B` | 选择 |
| `A B` | 顺序组合 |
| `e:Pattern` | 捕获，`e` 是捕获名 |
| `Pattern?` | 零次或一次 |
| `Pattern*` | 零次或多次 |
| `Pattern+` | 一次或多次 |
| `<Expr min=N>` | Pratt 表达式入口，见第 3 节 |
| `[when ...]` | 语义 guard，见第 4 节 |
| `[no LineTerminator]` | 布局 guard，见第 4 节 |

源码里的括号要匹配源 token，必须写成字面量：

```text
rule paren-expression ::= "(" value:expression ")" ";" -> forward(value);
```

这里第一个 `"("` 和 `")"` 是源 token；外层 `( ... )` 才是 ESD 的分组/分组表达式。二者不要混淆。

### 2.3 捕获和重复

捕获名在动作中作为值使用：

```text
rule identifier ::= id:<identifier>
  -> build Name { text: text(id) };
```

重复捕获的结果是数组：

```text
rule compound-statement ::= "{" items:block-item* "}"
  -> build Block { statements: items };
```

可选捕获可能不存在：

```text
rule selection-statement ::=
    "if" "(" condition:expression ")" then:statement else:("else" statement)?
      -> build IfStmt {
           condition: condition,
           then: then,
           else: else
         };
```

当 `else` 分支没有出现时，动作字段 `else` 应视为未提供，由 builder 省略该字段，而不是写入 `undefined` 或假节点。

首版没有专门的 `sep` 量词。逗号分隔列表目前用显式辅助规则表达：

```text
rule init-declarator-list ::= first:init-declarator rest:("," init-declarator)*
  -> @cInitDeclaratorList(first, rest);
```

后续若增加 `sep`，它应只改变匹配和捕获方式，不改变动作语义。

### 2.4 规则结果

语法层的最终根结果是 SourceIR。规则可以返回：

- 一个 SourceIR 节点；
- 一个 SourceIR 节点数组（用于声明列表、语句列表等）；
- 语言内部的辅助值（例如声明说明符、声明器链、参数列表）。

只有根规则必须最终产出 SourceIR。中间规则可以用辅助值，由父规则完成 lowering。语言内部辅助值的类型和校验由语言模块/文法编译器维护，不能把任意对象当作 SourceIR 节点。

规则可以使用 `forward(value)` 返回子节点，避免把辅助规则误当成新的 AST 节点：

```text
rule block-item ::=
    item:declaration-statement -> forward(item)
  | item:statement -> forward(item);
```

ESD 不再像旧 `GrammarPattern` 那样自动生成一层 `kind: "rule"` 包装节点。规则应通过动作或 `forward` 明确返回结果。

---

## 3. Pratt 表

### 3.1 表的位置和形态

表达式优先级和结合力是文法的一部分，所以放在 `.grammar` 文件中：

```text
pratt Expr {
  atom primary-expression;

  postfix 16:
    "++" -> @postfixUpdate,
    "--" -> @postfixUpdate,
    "(" -> @callExpressionTail,
    "[" -> @indexExpressionTail,
    "." -> @memberExpressionTail,
    "->" -> @memberExpressionTail;

  prefix 15:
    "++" -> @prefixUpdate,
    "--" -> @prefixUpdate,
    "*" -> @unaryExpression,
    "&" -> @unaryExpression;

  infix left 14: "*", "/", "%" -> @binaryExpression;
  infix right 3: "=", "+=", "-=" -> @assignmentExpression;
  infix left 2: "," -> @commaExpression;

  conditional 4: "?" -> @conditionalExpression;
  cast 15 -> @castExpression;
}
```

一个文件可以有多个表（例如值表达式 `Expr` 和类型表达式 `Type`），但表之间要有独立的名称，不能把一个域的运算符混进另一个域。

### 3.2 字段含义

- `atom <rule>`：在 Pratt 的原子位置调用的规则。通常对应 `primary-expression`。
- `prefix <bp>`：前缀运算符。
- `postfix <bp>`：后缀运算符。
- `infix left <bp>`：左结合中缀运算符。
- `infix right <bp>`：右结合中缀运算符。
- `conditional <bp>`：带两个分隔符的条件运算符（如 `?:`）。
- `cast <bp>`：语言自定义的前缀 gate，例如 C 的 `(type-name)expression`。

**绑定力数值越大，结合越紧。** 表达式入口使用 `minBp` 限制最低绑定力：

```text
rule expression ::= value:<Expr min=1> -> forward(value);
rule assignment-expression ::= value:<Expr min=2> -> forward(value);
rule conditional-expression ::= value:<Expr min=3> -> forward(value);
rule constant-expression ::= value:<Expr min=3> -> forward(value);
```

在 `minBp` 语义下，绑定力不大于 `minBp` 的运算符不在该入口处继续消费。C 的逗号、赋值、条件表达式因此可以用不同入口区分。

### 3.3 表项动作

Pratt 表项右侧的 `@action` 是语言动作名。普通二元运算可以统一落到 `@binaryExpression`；调用、下标、成员访问等后缀需要语言动作解析它们的后续结构：

- `@callExpressionTail` 需要解析调用实参列表；
- `@indexExpressionTail` 需要解析下标表达式；
- `@memberExpressionTail` 需要取得成员名；
- `@castExpression` 需要解析 `(type-name)` 后的目标表达式；
- `@sizeofExpression` 需要区分表达式操作数和 `(type-name)`；
- `@conditionalExpression` 需要处理两个分隔符。

因此 Pratt 表不是只存“运算符 token + 优先级”；动作也是表项的一部分。

### 3.4 与 BNF 的分工

ESD 的规则负责：

- 语句、声明、块、声明器、参数等结构；
- 表达式原子的完整形态；
- 调用参数、下标、类型名等子文法；
- 规则的捕获、动作和 guard。

Pratt 表负责：

- 表达式的运算符结合力；
- 前缀/后缀/中缀的链式处理；
- 赋值左右结合、条件表达式、cast 等表达式算法；
- 表达式入口的 `minBp`。

规则中不要重复写表达式优先级链；表达式位置应使用 `<Expr min=N>` 或其他命名入口规则。

---

## 4. Guards

Guard 是放在模式之后、动作之前的零宽约束。它不消费 token，不产 SourceIR 节点，只影响当前分支是否成立。

### 4.1 `[no LineTerminator]`

`[no LineTerminator]` 表示前一个匹配和后一个 token 之间的间隙不能包含换行终止符。它来自 ECMAScript 的 restricted production，例如：

```text
rule return-statement ::= "return" [no LineTerminator] value:expression? ";" -> @cReturnStatement(value);
```

它检查的是**布局间隙**，不是一个普通 token：

- 不消费输入；
- 不创建节点；
- 不需要 tokenizer 输出空格/制表符 token；
- 只依赖 tokenizer 记录的行中断信息。

tokenizer 可以在跳过空白时给 token 标记 `lineBreakBefore`，或者由解析器根据 token 的行范围判断间隙中是否有换行；无论哪种方式，都不需要空白 token。对于 ASI 语言，换行通常不是语法 token，而是 guard 需要的元数据；对于 Python 这类语言，`newline`/`indent`/`dedent` 本身就是正式语法 token，不应改写成 guard。

“完整语句”并不意味着可以删除这个 guard。一个完整函数声明或类声明内部仍然可以有块、成员和嵌套语句；这些内部位置仍可能需要断行限制。边界层返回完整语句并保留换行，但边界层的 ASI 判断是结构性启发式，不是语法验证，不能替代语法层自己的检查。

### 4.2 `[when ...]`

`[when ...]` 是语义/上下文 guard，例如 C 的 typedef 名判定：

```text
rule typedef-name ::= name:identifier [when isTypeName(name)]
  -> build TypeName { path: [name] };
```

它要求在当前位置向抽象符号表查询这个 `name` 是否处于类型名字义下。语法层只看到查询结果；符号表内部：

```text
命中缓存/索引 → 返回结果
未命中 → 其他查询或本地回退 → 返回结果
```

的实现对语法层透明。

建议约定：

- 查询是只读、确定的；
- 一次 parse 内可以缓存；
- 结果至少有 `yes` / `no` / `unknown` 三种含义；
- `unknown` 不能直接当作 `no`，保守分支、保留一般 `Name`/opaque 结构或记录不确定性；
- 查询需要名字和当前位置；
- 符号事实改变后，依赖它的 memo 缓存必须失效；
- guard 不负责建树，动作不负责再次查询符号表。

`[no LineTerminator]` 是布局 guard，`[when ...]` 是上下文 guard；它们都不属于 action。

当前 `ParseContext` 已统一 `parseRule`/`parseExpression`/`parseType` 和共享状态，但还没有正式的 symbol/layout 服务。这两个服务应作为带类型的解析上下文能力加入，而不是在每条规则里自行读表。

---

## 5. Actions

### 5.1 位置

动作写在每个分支末尾：

```text
rule expression-statement ::= value:expression ";"
  -> build ExprStmt { expression: value };
```

不同分支可以有不同动作。动作只在所在分支匹配成功后执行；失败、回溯或 guard 失败时不能留下半成品。

### 5.2 三种动作

#### `build`

构造一个 SourceIR 节点：

```text
-> build Name { text: text(id) }
-> build IfStmt { condition: condition, then: then, else: else }
```

约定：

- `build` 的节点种类必须是 SourceIR 节点种类；
- 字段名必须是该节点的字段；
- 字段值可以来自捕获、常量、`text(...)` 或命名动作的结果；
- `id` 和 `span` 自动生成，动作不手写；
- 没有出现的可选捕获不写入字段；
- 重复捕获产生数组；需要的空数组必须有明确默认或由语言动作构造。

实际实现应尽量对 SourceIR 节点种类和字段做编译期/构建期检查。

#### `forward`

把子结果直接返回，不创建新节点：

```text
rule statement ::= item:compound-statement -> forward(item);
```

适合入口规则、别名规则、分支转发和辅助层。

#### `@namedAction`

调用语言层注册的命名动作：

```text
-> @cDeclaration(specifiers, declarators)
-> @cCallExpressionTail(left, ...)
```

命名动作用于无法用有限 field 映射表达的构造，例如：

- C 声明器和声明说明符的组合；
- C 的声明到 `FuncDecl` / `ValueDecl` / `TypeDecl` 的 lowering；
- C 的 cast、sizeof、switch/case 分组；
- 字符串/字符字面量的 `literalKind` 判断；
- LocalSyntax / Unknown 节点的构建。

命名动作可以有输入和返回类型；返回结果可以是：

- SourceIR 节点；
- SourceIR 节点数组；
- 语言内部辅助值。

语言内部辅助值只允许被父动作消费；最终根结果必须是 SourceIR。

### 5.3 动作值

首版动作值包括：

- 捕获名：`condition`、`name`、`items` 等；
- 字符串/数字/布尔/null 等字面常量；
- 原始文本：`text(capture)`，例如 `Name.text`、`Literal.text`、`operator`、`sourceKind`；
- 列表：重复捕获产生的数组，以及需要时由语言动作构造的数组。

动作不包含任意 TypeScript/JavaScript 表达式、控制流、I/O 或符号查询。复杂业务逻辑放在命名动作代码里，因为它是受控入口，能够进行注册和类型检查。

### 5.4 动作与回溯

- 动作必须是纯的，不应修改外部状态；
- 发生在失败分支上的动作不能留下副作用；
- `ParseContext` 的 `active`、`memo`、`nextId` 由解析器共享；
- 动作中不要读取或修改解析器游标；
- 捕获值已经由当前分支确定后再构造节点。

---

## 6. C 实例和当前边界

[`c.grammar`](../src/ncnote/code/languages/c.grammar) 是当前 ESD 的工作实例，包含：

- 元描述和 Pratt 表；
- C 表达式入口和运算符动作；
- primary expression、调用实参；
- 类型说明、typedef 名、struct/union/enum；
- declarator、pointer、array/function suffix、参数；
- 声明、函数定义、initializer；
- 块、if、switch、循环、return/break/continue/goto；
- 不同层级 SourceIR 的 `build`、`forward` 和命名动作。

它同时暴露了下一阶段需要补的能力：

1. `[when ...]` 的符号查询端口尚未进入运行时；
2. `[no LineTerminator]` 和完整 line-terminator 集还没有接入 tokenizer/parser；当前 ASI 语言的 `newline` token 还需要改成行中断元数据，Python 的 `newline`/`indent`/`dedent` 则保持正式 token；
3. `cast`、`conditional`、调用/下标/成员尾部的表项动作尚未实现；
4. `<Expr min=N>` 表达式入口语法尚未由编译器支持；
5. 规则返回数组、列表展平、SourceIR 数组与辅助值之间的转换尚未定义完整；
6. 命名动作的注册、参数类型和返回类型还没有 schema；
7. C 的声明器 lowering、switch/case 分组、循环单语句体转 `Block`、typedef/cast 消歧仍需要语言层实现；
8. C 的指针/数组限定符、bitfield、K&R 参数、`_Generic`、复合字面量、预处理等仍需要 SourceIR 扩展或 LocalSyntax 兜底。

因此，ESD 是描述文法的作者入口，当前还没有完整的 `.grammar` 解析器/编译器；旧 `GrammarPattern` 的组合子能力仍只可作为实现基础，不能直接当作 ESD 已可执行。
