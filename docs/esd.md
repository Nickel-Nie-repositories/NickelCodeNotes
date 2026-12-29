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

这里的尖括号是**token 类别标记**，不是捕获标记、类型参数或动作参数。token 类别必须加尖括号；规则引用和字面量不加：

```text
id:<identifier>    # id 捕获一个 identifier token（原始 token 值）
id:identifier      # id 捕获 identifier 规则的结果（c.grammar 中是一个 Name 节点）
"if"               # 字面量 token
expression         # 规则引用
```

如果裸写 `identifier`，它表示规则引用；如果意图是词法 token 类别，必须写 `<identifier>`，否则会与同名规则混淆。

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

可选捕获可能不存在。下面的 `else-clause` 是一个辅助规则，先消费 `"else"`，再把分支语句 forward 出来；这样 `IfStmt.else` 得到的是一个 Statement，而不是含 `"else"` 和 Statement 的组值：

```text
rule selection-statement ::=
    "if" "(" condition:expression ")" then:statement else:else-clause?
      -> build IfStmt {
           condition: condition,
           then: then,
           else: else
         };

rule else-clause ::= "else" branch:statement -> forward(branch);
```

当 `else` 分支没有出现时，动作字段 `else` 应视为未提供，由 builder 省略该字段，而不是写入 `undefined` 或假节点。

#### 分组捕获

捕获可以包住一个文法组：

```text
else:("else" statement)?
```

这里 `else:` 捕获的是整个组的结果，而不是只捕获 `statement`。语法上这意味着组和捕获可以嵌套，`?` 再包在组外面；语义上它得到一个**组值**（composite value）：

- 组值不是自动拍平的；
- 多元素组值不等于其中任何一个单独的子节点；
- 重复组（如 `rest:("," item)*`）产生的是组值数组；
- `build` 的 SourceIR 字段必须接收匹配的节点，组值的成员不能被自动投影；
- 要把组值变成单个子节点，应增加辅助规则并使用 `forward`，或者交给命名动作解包。

因此上面的 `selection-statement` 不直接捕获 `("else" statement)?`，而是通过 `else-clause` 辅助规则先投影出 Statement。若捕获组需要交给语言动作，动作可以直接消费复合值；但直接用于 `build` 字段时，字段类型必须匹配。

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
    "(" args:argument-expression-list? ")" -> @callExpression(left, args),
    "[" index:expression "]" -> @indexExpression(left, index),
    "." name:identifier -> @memberExpression(left, name, "."),
    "++" -> @postfixUpdate(operator, left);

  prefix 15:
    "+" -> @unaryExpression(operator, right),
    "sizeof" "(" type:type-name ")" -> @sizeofType(type),
    "sizeof" operand:unary-expression -> @sizeofExpression(operand);

  cast 15:
    "(" type:type-name ")" operand:cast-expression -> @castExpression(type, operand);

  infix left 14: "*", "/", "%" -> @binaryExpression(left, operator, right);
  infix right 3: "=", "+=", "-=" -> @assignmentExpression(left, operator, right);

  conditional 4:
    "?" then:expression ":" else:conditional-expression -> @conditionalExpression(left, then, else);

  infix left 2: "," -> @binaryExpression(left, operator, right);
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

表项有两种形态：

- **简单表项**：只写运算符 token，例如 `"+" -> @unaryExpression(operator, right)`。操作数由 Pratt 按绑定力隐式继续解析。
- **带模式表项**：在运算符 token 后面写 grammar pattern，例如 `"(" args:argument-expression-list? ")"`。pattern 中的规则引用和表达式入口由 parser 递归解析，不需要动作调用解析器。

Pratt 给表项提供隐式值：

| 表项 | 隐式值 |
|---|---|
| prefix | `operator`、`right`（右操作数） |
| postfix | `operator`、`left` |
| infix | `operator`、`left`、`right` |
| conditional | `operator`、`left`，以及 pattern 中的分支 |
| cast | pattern 中的 type 和 operand |

这些隐式值可以出现在 `@action(...)` 的动作参数中。带模式表项里的规则引用、表达式入口和模式本身由 parser 解析，动作只接收结果。

**绑定力数值越大，结合越紧。** 表达式入口使用 `minBp` 限制最低绑定力：

```text
rule expression ::= value:<Expr min=1> -> forward(value);
rule assignment-expression ::= value:<Expr min=2> -> forward(value);
rule conditional-expression ::= value:<Expr min=3> -> forward(value);
rule constant-expression ::= value:<Expr min=3> -> forward(value);
```

在 `minBp` 语义下，绑定力不大于 `minBp` 的运算符不在该入口处继续消费。C 的逗号、赋值、条件表达式因此可以用不同入口区分。

### 3.3 表项动作

Pratt 表项由**解析模式**和**语义动作**组成：

- token / pattern 部分说明这个运算符长什么样、后面还有哪些结构；
- `@action(...)` 部分在这些结构已经解析完成后构造 SourceIR 或辅助值。

例如调用不是“让动作去解析参数列表”，而是把参数列表写进表项模式：

```text
"(" args:argument-expression-list? ")" -> @callExpression(left, args)
```

这里 `argument-expression-list` 是规则引用，parser 会像普通语法规则一样递归解析它；`@callExpression` 只拿到已经解析好的 `left` 和 `args`。同样：

```text
"[" index:expression "]" -> @indexExpression(left, index)
"." name:identifier -> @memberExpression(left, name, ".")
"sizeof" "(" type:type-name ")" -> @sizeofType(type)
"sizeof" operand:unary-expression -> @sizeofExpression(operand)
```

`@callExpression`、`@binaryExpression`、`@castExpression` 等是语义动作，不是 parser hook：

- 它们不消费 token；
- 它们不调用 `parseRule`/`parseExpression`；
- 它们不决定是否回溯；
- 它们可以根据已经解析的值进行 lowering、分类或构造节点。

因此，Pratt 表能表达“调用括号”和“分组括号”的区别，但不是靠动作里的解析代码，而是靠表项模式和 Pratt 当前所处的位置。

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

### 3.5 运行时：规则、Pratt 与括号

规则和 Pratt 不是两个各自拿着源码字符串的 parser，而是同一个 `ParseContext` 上的两个递归入口：

```text
ParseContext
  parseRule(rule, nodes, index, ctx)
  parseExpression(nodes, index, minBp, ctx)
  parseType(nodes, index, ctx)
```

关系如下：

- 规则里的表达式入口调用 `parseExpression(..., minBp, ctx)`；
- Pratt 的 atom 可以调用 `parseRule("primary-expression", ..., ctx)` 或其他规则；
- Pratt 表项的 pattern 可以包含规则引用（如 `argument-expression-list`、`expression`、`type-name`），parser 会递归解析这些规则；
- 表项和规则里的动作在结构解析完成后执行，只负责语义构造，不再调用 parser；
- 规则内的参数、数组长度、初始化器等表达式槽又调用 `parseExpression`；
- 所有调用共享 token index、`active`、`memo`、`nextId`、detail、符号/布局服务。

以 `f(g(x))` 为例：

1. 语句规则进入表达式槽，调用 `parseExpression(minBp)`；
2. Pratt atom 调用 `primary-expression`，解析 `f`；
3. Pratt 在 `f` 后面看到 `(`，匹配 **postfix 调用表项**的模式 `"(" args:argument-expression-list? ")"`；
4. parser 用同一上下文递归解析 `argument-expression-list`，其参数入口调用 `parseExpression`；
5. 内层表达式解析 `g`，再看到 `(`，递归匹配同一调用表项；
6. 内层解析完 `x` 和 `)`，执行 `@callExpression`，返回 `CallExpr(g, [x])`；
7. 外层继续，执行 `@callExpression`，构造 `CallExpr(f, [CallExpr(g, [x])])`。

关键是：**括号本身不在 token 层标注“这是调用括号/表达式括号”**。它的角色由当前解析位置决定：

- 当解析器处在 atom/primary 位置时，`(` 是分组表达式，或者（在 C 中）需要先由 type-name guard 判断是否为 cast；
- 当解析器已经有一个左表达式，并处在 Pratt postfix 循环中时，`(` 是调用后缀；
- 在声明器文法里，标识符后面的 `(` 是函数后缀，参数列表属于声明语法，不是调用表达式；
- 在 `int (*f)(int)` 里，括号是声明器分组，仍然属于声明器域。

例如：

```text
f(x)          # f 后面的 "("：调用后缀
(f(x))        # 最外层 "("：表达式/primary 分组；内层 "("：调用后缀
int f(int)    # f 后面的 "("：声明器函数后缀，不是表达式调用
int (*f)(int) # 第一组括号：声明器分组；后面的 "("：函数后缀
```

当前实现还有一个表示层差异：现有 parser 在 tokenizer 之后用 `buildNodeTree` 把括号预先组织成 `group` 节点，而不是让 rule 直接看到 `"("`/`")"` token。Pratt atom 可以把 group 当分组表达式；postfix 看到 group 的 open 为 `(` 时把它当调用参数组。这个转换对 parser 是透明的，但要求 `group` 节点和后续调用动作正确传递 group 内的节点。ESD 使用 token 级的 `"("` 写法时，编译后的前端需要选择一种统一的表示：既可继续使用 group 节点，也可以使用扁平 token 加显式括号匹配，但语法层不能同时依赖两套不同的 token 模型。

C 的 cast 是这个位置规则的特例：`(` 后面既可能是表达式，也可能是 type-name；泛型表达式解析器不能仅凭 `(` 选择分支。它需要一个先尝试 type-name 的 gate；失败后回退到普通分组表达式。当前 Pratt 的 prefix 命中后失败不会自动回退到 atom，因此这一能力仍待补。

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
-> @callExpression(left, args)
```

命名动作用于无法用有限 field 映射表达的语义构造，例如：

- C 声明器和声明说明符的组合；
- C 的声明到 `FuncDecl` / `ValueDecl` / `TypeDecl` 的 lowering；
- C 的 cast、sizeof 的结果节点构造；
- C 的 switch/case 分组；
- 字符串/字符字面量的 `literalKind` 判断；
- LocalSyntax / Unknown 节点的构建。

**命名动作不是 parser hook。** 它不能消费 token，不能调用 `parseRule`/`parseExpression`，也不能通过返回值决定接下来解析什么。调用、下标、sizeof、cast 的后续结构必须写在规则或 Pratt 表项的模式里；命名动作只接收已经解析好的捕获值和隐式操作数值。如果某个语法结构必须靠命名动作主动调用 parser 才能完成，说明 ESD 规则或 Pratt 表项缺少声明，应先把那部分写进文法。

命名动作可以有输入和返回类型；返回结果可以是：

- SourceIR 节点；
- SourceIR 节点数组；
- 语言内部辅助值。

语言内部辅助值只允许被父动作消费；最终根结果必须是 SourceIR。

### 5.3 动作值

首版动作值包括：

- 捕获名：`condition`、`name`、`items` 等；
- Pratt 表项提供的隐式值：`operator`、`left`、`right`；
- 字符串/数字/布尔/null 等字面常量；
- 原始文本：`text(capture)`，例如 `Name.text`、`Literal.text`、`operator`、`sourceKind`；
- 列表：重复捕获产生的数组，以及需要时由语言动作构造的数组；
- 组值：捕获组产生的复合值；可由命名动作消费，但不能自动当作单个 SourceIR 节点使用。

动作不包含任意 TypeScript/JavaScript 表达式、控制流、I/O 或符号查询。复杂业务逻辑放在命名动作代码里，因为它是受控入口，能够进行注册和类型检查。

### 5.4 动作与回溯

- 动作必须是纯的，不应修改外部状态；
- 发生在失败分支上的动作不能留下副作用；
- `ParseContext` 的 `active`、`memo`、`nextId` 由解析器共享；
- 动作中不要读取或修改解析器游标；
- 捕获值已经由当前分支确定后再构造节点。

### 5.5 递归解析和动作的边界

递归解析是隐式的，不需要在动作里指定：

- 规则引用 `RuleName` 会自动递归调用对应规则；
- 表达式入口 `<Expr min=N>` 会自动进入 Pratt；
- Pratt atom、表项 pattern 里的规则引用会自动递归解析；
- 调用参数、下标、条件分支等后续结构写在 pattern 中，parser 会自动调用对应规则；
- 回溯、`minBp`、token index 推进由 parse 引擎负责。

动作只处理已经完成的匹配结果。例如：

```text
"(" args:argument-expression-list? ")" -> @callExpression(left, args)
```

这里 parser 先解析括号内的 `argument-expression-list`，成功后再调用 `@callExpression`。`@callExpression` 不负责读取 `(`、不负责推进到 `)`，也不负责递归解析参数；它只根据 `left` 和 `args` 构造 `CallExpr`。

如果发现需要在 `@namedAction` 里再调用 parser，通常说明解析结构没有写完整。正确做法是把那一部分移回规则或 Pratt 表项 pattern，然后让动作只消费捕获结果。当前 `c.grammar` 中 `@callExpression`、`@indexExpression`、`@memberExpression`、`@conditionalExpression`、`@castExpression`、`@sizeofExpression` 都按这个约定使用；它们不是 parser hook。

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
3. Pratt 表项的模式解析尚未实现：调用/下标/成员尾部、`cast`、`sizeof` 的 type/expression 分支、`conditional`，以及隐式 `left`/`right`/`operator` 捕获都还不在当前 Pratt 实现中；当前实现只有 token 列表和代码 hook；
4. `<Expr min=N>` 表达式入口语法尚未由编译器支持；
5. 规则返回数组、列表展平、SourceIR 数组与辅助值之间的转换尚未定义完整；
6. 命名动作的注册、参数类型和返回类型还没有 schema；
7. C 的声明器 lowering、switch/case 分组、循环单语句体转 `Block`、typedef/cast 消歧仍需要语言层实现；
8. C 的指针/数组限定符、bitfield、K&R 参数、`_Generic`、复合字面量、预处理等仍需要 SourceIR 扩展或 LocalSyntax 兜底。

因此，ESD 是描述文法的作者入口，当前还没有完整的 `.grammar` 解析器/编译器；旧 `GrammarPattern` 的组合子能力仍只可作为实现基础，不能直接当作 ESD 已可执行。
