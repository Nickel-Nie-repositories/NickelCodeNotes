# NickelCodeNotes 代码 IR 规范（工作稿）

> 状态：工作稿 v0.1（2026-12-16）。
> 适用范围：`src/ncnote/code/` 的代码分析后端。
> 关联文档：[代码分析架构](./code-architecture.md)。
>
> 本文把总体框架视为稳定约定，节点清单和字段说明按当前讨论整理，后续实现时可以调整。
> `Unknown*` / `LocalSyntax` 用来保证未建模的语言语法不会丢失；它们不表示共享层已经理解该语法。

## 1. 简介

这套 IR 服务于便签的代码分析功能：

- 引用列表 `ref[]`；
- 变量追踪（引用、赋值、参数、返回值、调用点）；
- 函数流程图、控制流图；
- 类图、继承/实现关系；
- 调用路径、日志点路径、表提取；
- 符号查找和后续语言扩展。

它**不是**执行 IR，不生成机器码，也不负责完整类型检查。它要保留的是：

- 源码里的名字、结构和位置；
- 声明与绑定、读写、调用、控制流等信息；
- 对后续分析有用的语言机制；
- 对无法完全解析的构造保留足够的原始结构。

## 2. 总体框架

### 2.1 两个层次

```text
源文本
  → 词法 / 语法 AST（引擎具体实现，可替换）
  → Source IR（源码保真 IR）
  → Normalized IR（归一化语义 IR）
  → 派生分析模型 / 图
  → 便签功能
```

- **Source IR**：第一层，尽量保留源码写法和语言机制，供源码定位、展示、名称解析和归一化使用。本文主要逐节点定义这一层。
- **Normalized IR**：第二层，把各语言机制按语义统一，例如属性访问变成 getter/setter 调用、扩展方法变成带 receiver 的调用、模式匹配拆成测试与条件绑定。它的节点表目前仍在细化，本文只固定框架和必须承载的语义。
- 由 Normalized IR 继续派生的 CFG、调用图、类图、def-use、SSA 等，不属于 IR 节点树，不能反过来作为 Source IR 的字段。
- 语言明确、但本版暂不提升为共享节点的构造，也先放在 `Unknown*` + `LocalSyntax` 中；`localKind` 保留“已知的语言局部语法”信息。本版暂不单独定义 `Extension*` 节点族，后续需要区分“完全未知”和“语言扩展”时再拆。

### 2.2 无环树形节点

- 每个节点都有 `kind`（节点类型名）、`id`、`span`，以及本节点定义的字段。
- 节点字段中的数组和对象是**拥有关系**，形成单向树：
  - 只有父指向子；
  - 不存 `parent`、子到父的指针；
  - 不存反向索引（`symbol.references`、`callers`、`predecessors` 等）；
  - 实现层需要的索引（父节点、符号到引用、调用者、图的前驱等）由独立的 Index/缓存服务按需构建。
- 非拥有关系（如归一化节点的 `origin` 指回 Source IR 节点、符号候选 ID、解析目标）是引用，不作为子节点递归，也不算树边。`ToString` 不沿着这些引用递归。
- `id` 在一次 IR 快照中唯一，供引用/索引使用；不保证跨编辑稳定。
- 结构必须无环；如果某个构造在原始语法里跨多个位置共享同一个节点，调用方应在 lowering 时复制/展开，而不是引入环或 `parent`。

### 2.3 `ToString`

每个节点都实现 `ToString`（TypeScript 中通常实现为 `toString()`）。它是**显示视图**，不是序列化格式，也不是可重新解析的源码。

约定：

- 基本形式为 `Kind(field=value, ...)`。
- 类型名、名字和字符串加引号；列表用 `[...]`；节点递归打印。
- 声明类节点可以把主名字放在第一个位置，例如 `FuncDecl("settleInvoice", params=[...], returns=[...], body=...)`；参数节点可写 `Param("invoice", ...)`。
- `TypeName` 的简单路径在显示时可简写为 `TypeName("Invoice")`，等价于结构上的 `TypeName(path=[Name("Invoice")])`；字段定义仍以 `path` 为准。
- `Name` 在需要强调节点类型时可显示为 `Name("x")`，在简写位置可显示为 `"x"`；两种显示对应同一个 `Name` 节点。
- 可选字段、空列表、默认值通常省略；`id`、`span`、`origin`、注解、原始修饰符等元信息可以省略。实际节点里的字段仍然保留。
- 局部语法 `LocalSyntax` 由所属语言提供自己的 `ToString`，可能显示它自己的节点结构；共享层不解释其结构。
- `ToString` 不读取派生索引或反向关系，不能因为环境不同而产生不同结果。
- 本文示例中的省略号 `...` 表示“省略了与本条无关的子树”，不是节点字段。

示例：

```text
FuncDecl("settleInvoice", params=[Param("invoice", type=TypeName("Invoice"))], returns=[TypeName("Receipt")], body=Block([...]))
```

ToString 允许换行显示以便阅读，但换行和缩进不是节点结构。

### 2.4 名字、一次出现与字段

- `Name` 是一个标识符/名字类 token 的**唯一出现节点**，除公共字段外只携带 `text`；标签、占位符、限定名段、生命周期名等名字类 token 也用它。
- 名字在声明名位置是绑定出现，在表达式位置是引用出现，在成员位置是成员名，在类型位置可能是类型名或类型参数；角色由父字段和语义层决定。
- 不要为同一个 token 建立多个名字节点。例如 `const {a} = obj` 里的 `a` 是简洁属性模式：键和绑定来自同一个 token，应使用一个 `Name("a")` 加 `shorthand`/局部模式标记，而不是同时建两个 `Name`。
- 简单名字直接用 `Name`；需要结构化绑定/匹配时使用字段类型 `LocalPattern`。`Name` 与 `LocalPattern` 不能重复表达同一个名字。
- 大部分节点字段按“字段名对应源码角色”组织，例如 `initializer`、`body`、`condition`、`then`、`else`、`callee`、`args`。

### 2.5 源码形式与归一化形式的边界

- **Source IR 保存原始形式**：原始算符文本、原始修饰符列表、`sourceKind`（语言实际关键字/形式）、局部语法。
- **Normalized IR 保存语义结果**：规范算符/控制类别、作用域解析结果、合成访问器、合成实体、条件绑定等。
- 语言层从 AST 到 Source IR 只做**语法映射**，不在这一步决定“某个赋值是否首次绑定”“某个同名 token 是常量还是新绑定”。这些属于归一化/绑定解析阶段，由语言作用域规则处理。
- 第一层的 `modifiers` 等字段保留原始文本；归一化层再解析其语义。`global`、`nonlocal` 这类作用域指令在第一层保留为源码语法，在归一化层的 BindingModel 中改变绑定目标；它们不应变成运行的普通语句。
- 正则表达式、字符串等是值层面的表达式/字面量，不是这里的结构化 Pattern。

### 2.6 类型表达式与局部 Pattern

- **类型表达式**是独立的 `TypeExpr` 节点族，不复用 value `Expr` 的节点和优先级表。它们可以共用解析器基础设施（例如 Pratt 内核、Name、Span），但 node kind 和 operator 表分开。类型节点在 3.5 节逐项定义。
- **Pattern** 是语言局部语法，不是公共 IR 节点族。`LocalPattern` 的结构由语言定义；简单名字用共享的 `Name`。它出现于：
  - 声明/赋值目标的绑定字段；
  - 参数、`for` 绑定、`catch` 参数；
  - `if let` / `while let` 等等待模式匹配的条件；
  - `match` / `switch` / `when` 的 case；
  - 类型测试中的绑定部分。
- Pattern 最终产生什么，由语言层的 lowering 负责：绑定/定义、解构提取、值/类型/字段/构造器测试、守卫和条件分支。共享层不尝试理解所有语言的 Pattern 语法。

### 2.7 原始算符、类型算符与归一化

- Source IR 的 `UnaryExpr` / `BinaryExpr` / `TypeOperator` 保存原始 `operator` 文本和形态，不根据 token 猜语义。
- 同一个 token 在不同 domain（value/type）或不同位置可能是不同操作；先由节点种类、元数、语言和上下文区分，仍然无法确定的由后续解析保留候选。
- Normalized IR 可以把确定的同义算符归一成共同名称（例如幂运算、位异或、Union、Intersection），同时保留 `origin` 和原始形态供展示。
- 仅因为两个语言的写法相似就统一语义是不允许的；映射属于语言层 lowering。

## 3. Source IR 节点

每个节点都继承公共字段：`kind`（节点类型名）、`id`、`span`。下面只列节点自己的字段。
`Decl`、`Stmt`、`Expr`、`TypeExpr` 是节点联合类型，文档中的“示例”只展示与本条相关的字段；省略号表示省略了与本条无关的子树。

### 3.1 公共节点与辅助节点

#### `SourceFile`

文件根节点，表示一个源文件里的顶层内容。

- `languageId: string`：调用方使用的语言 id（如 `typescript`、`csharp`）。
- `items: (Decl | Stmt)[]`：按源码顺序排列的顶层声明/语句；脚本和模块都允许。

```ts
import { Invoice } from "./invoice";

export function total(invoice: Invoice): number {
  return invoice.total;
}
```

```text
SourceFile(languageId="typescript", items=[
  ImportDecl(sourceKind="import", specifier="./invoice", bindings=[
    ImportBinding(local=Name("Invoice"), form="named")
  ]),
  FuncDecl("total", role=function, modifiers=["export"],
    params=[Param("invoice", type=TypeName("Invoice"))],
    returns=[TypeName("number")],
    body=Block([ReturnStmt(values=[
      MemberExpr(object=Name("invoice"), property=Name("total"), operator=".")
    ])]))
])
```

#### `Name`

一个标识符/名字类 token 的唯一出现节点。

- `text: string`：原始拼写。关键字、软关键字、Unicode 转义、`$`/`_`、sigil（如 `$x`、`@x`、`#x`）都原样保留。

```ts
const invoiceTotal = invoice.total;
```

```text
ValueDecl(
  binding=Name("invoiceTotal"),
  initializer=MemberExpr(
    object=Name("invoice"),
    property=Name("total"),
    operator="."
  )
)
```

`invoiceTotal`、`invoice`、`total` 是三个不同的源 token；如果是 `const { invoiceId } = request`，`invoiceId` 的键和绑定来自同一个 token，必须只有一个 `Name("invoiceId")`（由 `shorthand`/局部模式标记表达），不能写两个名字节点。名字是引用、声明、成员名还是类型名，由所在字段判断，不由 `Name` 节点自己判断。

#### `LocalSyntax`（局部语法接口）

语言私有的语法节点，不进入共享 `Node` 联合类型；`LocalPattern` 是它的一种用途。

- `language: string`
- `localKind: string`：语言自己的节点类型名（如 `ObjectBindingPattern`、`MappingPattern`、`IdentifierPattern`）。
- 其余字段由语言模块定义。
- 可以嵌入共享的 `Name`、`Expr`、`TypeExpr`（例如守卫表达式、类型引用、标识符）；所有标识符应遵守“一个 token 一个名字”的约定。
- 必须有自己的 `ToString`；共享层不读取其内部字段，只通过语言提供的 visitor/lowering 使用它。

```ts
const { invoiceId, total = 0 } = request;
```

```text
ValueDecl(
  binding=LocalPattern(typescript, ObjectBindingPattern(...)),
  initializer=Name("request")
)
```

上面的 `LocalPattern` 形状只是展示；它属于 TypeScript 的局部语法，不是公共 Pattern 节点。共享层只知道这里有一个局部模式，后续由 TypeScript 的 pattern lowering 把 `invoiceId`、`total` 变成定义，并处理默认值 `0`。

#### `PatternCondition`

把“值 + 局部模式”的条件显式表示出来；模式结构仍是 `LocalPattern`。

- `pattern: LocalSyntax`：局部模式（简写为 `LocalPattern`）。
- `value: Expr`：被测试/解构的值。
- `sourceKind?: string`：原语法形式（如 `if let`、`case`、`guard let`）。

```rust
if let Some(entry) = ledger.next_entry() {
    post(entry);
}
```

```text
IfStmt(
  condition=PatternCondition(
    pattern=LocalPattern(rust, Some(IdentifierPattern("entry"))),
    value=CallExpr(callee=MemberExpr(object=Name("ledger"), property=Name("next_entry"), operator="."), args=[])
  ),
  then=Block([...])
)
```

#### `Annotation`

注解、装饰器或特性标记。Python 的装饰器（decorator）、C# 的特性（attribute）、Java 的注解（annotation）在 Source IR 中都通过 `Annotation` 表示，原写法类别保留在 `sourceKind` 中。

- `expression: Expr | LocalSyntax`：承载标注名字和实参的表达式形式（如 `@retry(attempts=3)` 或 `[Obsolete("...")]` 的名字与实参）；不能自然表达成表达式的语言语法用 `LocalSyntax`。这里的 `CallExpr` 只是语法承载，不代表标注被作为普通函数调用执行。
- `sourceKind?: string`：原写法标识（如 `decorator`、`attribute`、`annotation`）。

Python 装饰器：

```python
@retry(attempts=3)
def post_invoice(invoice: Invoice) -> Receipt:
    return ledger.post(invoice)
```

```text
FuncDecl("post_invoice", role=function,
  params=[Param("invoice", type=TypeName("Invoice"))],
  returns=[TypeName("Receipt")],
  body=Block([ReturnStmt(values=[
    CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("post"), operator="."),
      args=[CallArg(value=Name("invoice"))]
    )
  ])]),
  annotations=[
    Annotation(sourceKind="decorator", expression=CallExpr(
      callee=Name("retry"),
      args=[CallArg(name=Name("attempts"), value=Literal(literalKind="number", text="3"))]
    ))
  ]
)
```

C# 特性：

```csharp
[Obsolete("Use PostAsync instead.")]
public Receipt Post(Invoice invoice) {
    return ledger.Append(invoice);
}
```

```text
FuncDecl("Post", role=method, modifiers=["public"],
  params=[Param("invoice", type=TypeName("Invoice"))],
  returns=[TypeName("Receipt")],
  body=Block([ReturnStmt(values=[
    CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("Append"), operator="."),
      args=[CallArg(value=Name("invoice"))]
    )
  ])]),
  annotations=[
    Annotation(sourceKind="attribute", expression=CallExpr(
      callee=Name("Obsolete"),
      args=[CallArg(value=Literal(literalKind="string", text="\"Use PostAsync instead.\""))]
    ))
  ]
)
```

装饰器、特性、注解在 Source IR 中都不执行，也不假设其效果；引用/调用图可以记录其中的名字和表达式。`FuncDecl` 以及其他声明节点都持有 `annotations` 字段，用于放置这些 `Annotation` 节点。

#### `Param`

函数、方法、函数类型、记录组件的参数。

- `binding?: Name | LocalPattern`：参数名或解构模式；匿名/无名参数可以为空。
- `type?: TypeExpr`：类型注解。
- `default?: Expr`：默认值表达式（若默认值属于参数声明的一部分）。
- `variadic?: boolean`：是否可变参数（`...`、`params`、vararg 等）。
- `label?: Name`：**额外**的外部参数标签 token（例如 Swift 的 `_` 或单独写出的外部标签）；当标签和绑定名使用同一个 token 时省略，由语言 lowering 按语言规则得到。
- `modifiers?: string[]`：`ref`/`out`/`in`/`inout`/`borrow` 等原始参数修饰符；不在此处做语义归一。
- `annotations?: Annotation[]`

```swift
func retry(_ operation: () -> Bool, attempts: Int = 3) -> Bool {
    attempts > 0 && operation()
}
```

```text
Param(label=Name("_"), binding=Name("operation"),
  type=TypeFunction(params=[], returns=[TypeName("Bool")]))
Param("attempts", type=TypeName("Int"), default=Literal(literalKind="number", text="3"))
```

`attempts: Int` 的外部标签和内部名共用一个源 token，因此没有单独的 `label` 节点；`_ operation` 的 `_` 是另一个 token，所以保留为 `label`。

#### `TypeParam`

类型参数、const 参数、生命周期参数。以 Rust 为例：

- `T: Payload` 是**类型参数**，记录为 `TypeParam(name=Name("T"), bounds=[TypeName("Payload")])`。
- `const N: usize` 是 **const 泛型参数**：`N` 是编译期值，类型为 `usize`；记录为 `TypeParam(name=Name("N"), isConst=true, type=TypeName("usize"))`。它的使用位置（如数组长度）保留同名的 `Name("N")` 引用，按 const 泛型作用域解析，不是运行期变量。
- `'a` 是**生命周期参数（lifetime parameter）**，不是“周期”参数，也不是运行期值或普通类型。它表示一次借用的有效范围/作用域，用于 Rust 的借用检查；例如 `&'a [u8]` 中的 `'a` 约束这个引用/切片能存活多久。记录为 `TypeParam(name=Name("'a"), isLifetime=true)`。

字段：

- `name: Name`：参数名。
- `variance?: string`：源码中的变型标记（如 `in`、`out`、`+`、`-`）；Source IR 保留原文。
- `bounds?: TypeExpr[]`：`extends`/`T : X`/`where` 等内容中的约束。
- `default?: TypeExpr`：默认类型。
- `isConst?: boolean`：是否是 const 泛型参数。
- `isLifetime?: boolean`：是否是生命周期参数。
- `type?: TypeExpr`：const 参数的值的类型（如 `usize`）。
- `modifiers?: string[]`：`reified` 等原始修饰。

`&'a [u8]` 和 `[T; N]` 都由 `TypeOperator` 表示：前者用 `lifetime` 字段记录 `'a`，后者用 `length` 字段记录 const 长度 `N`。

```rust
fn decode<'a, T: Payload, const N: usize>(
    input: &'a [u8],
) -> Result<[T; N], DecodeError> {
    return Err(DecodeError::Unsupported);
}
```

```text
FuncDecl("decode", role=function,
  typeParams=[
    TypeParam(name=Name("'a"), isLifetime=true),
    TypeParam(name=Name("T"), bounds=[TypeName("Payload")]),
    TypeParam(name=Name("N"), isConst=true, type=TypeName("usize"))
  ],
  params=[
    Param(
      binding=Name("input"),
      type=TypeOperator(
        operator="&",
        form="prefix",
        lifetime=Name("'a"),
        operands=[
          TypeOperator(
            operator="[]",
            form="postfix",
            operands=[TypeName("u8")]
          )
        ]
      )
    )
  ],
  returns=[
    TypeName("Result", typeArguments=[
      TypeOperator(
        operator="[]",
        form="postfix",
        operands=[TypeName("T")],
        length=Name("N")
      ),
      TypeName("DecodeError")
    ])
  ],
  body=Block([ReturnStmt(values=[
    CallExpr(
      callee=Name("Err"),
      args=[CallArg(value=MemberExpr(
        object=Name("DecodeError"),
        property=Name("Unsupported"),
        operator="::"
      ))]
    )
  ])]))
```

联动记录方式：

- `typeParams` 中的三个 `TypeParam` 是声明。
- `'a` 的使用出现在 `input` 类型的 `TypeOperator.lifetime=Name("'a")` 中。
- `T` 的使用出现在返回类型里数组元素 `operands=[TypeName("T")]` 中。
- `N` 的使用出现在返回类型里数组长度的 `length=Name("N")` 中；它属于值表达式（const 语义），不是 `TypeName`。
- 这些都是不同的源 `Name` 出现；Source IR 不存指向 `TypeParam` 的直接指针，归一化/绑定解析阶段按函数签名的类型参数作用域关联到对应声明。这样 IR 仍是无环树，且每个名字出现都有 span。

生命周期不是普通类型，所以放在 `TypeOperator.lifetime` 里，不要写成 `TypeName("'a")`；`T` 是普通类型参数引用，写在 `TypeName("T")` 中；`N` 是 const 参数引用，放在类型里的值表达式字段 `length` 中。

#### `Heritage`

类型声明中的继承/实现/混入关系项。

- `relation: string`：源码关系写法，例如 `extends`、`implements`、C# 的 `:`、`with`；Source IR 不强行归一，留给后续解析。
- `target: TypeExpr`：目标类型。
- `modifiers?: string[]`：关系项的附加修饰（如 C++ 继承中的 `public`/`virtual`，如果语法将其单独写在关系项中）。

```ts
class InvoiceProcessor extends BaseProcessor implements IInvoiceProcessor {
}
```

```text
TypeDecl("InvoiceProcessor", typeKind=class, bases=[
  Heritage(relation="extends", target=TypeName("BaseProcessor")),
  Heritage(relation="implements", target=TypeName("IInvoiceProcessor"))
])
```

#### `ImportBinding`

导入声明里的一个绑定。名字去重规则同样适用。

- `local?: Name`：本地绑定名；副作用导入等可以为空。
- `imported?: Name`：源码中单独写出的被导入名（仅当有 `as`/别名且是另一个 token 时）；如果导入名和本地名是同一个 token，或语言用默认/命名空间规则补齐，则不重复建 `imported`。
- `form: string`：导入形式（`named`、`default`、`namespace`、`side-effect` 等）；Source IR 不做语义归一。
- `sourceKind?: string`：语言特有写法（例如 `type`、`using` 别名）。

```python
from billing.ledger import post_invoice as settle_invoice
```

```text
ImportDecl(sourceKind="import", specifier="billing.ledger",
  bindings=[ImportBinding(imported=Name("post_invoice"), local=Name("settle_invoice"), form="named")])
```

`from billing.ledger import post_invoice` 则只有 `local=Name("post_invoice")`，不再建一个同名的 `imported`。

#### `ExportBinding`

导出/再导出声明里的一个绑定。

- `local: Name`：本地名或被再导出的源名字。
- `exported?: Name`：显式 `as` 后的导出名；省略时导出名就是 `local`。
- `form: string`：`named`、`default`、`all` 等。

```ts
export { settleInvoice as settle } from "./billing";
```

```text
ExportDecl(sourceKind="export", specifier="./billing", bindings=[
  ExportBinding(local=Name("settleInvoice"), exported=Name("settle"), form="named")
])
```

`export { settleInvoice }` 只有一个同名 token，`exported` 省略。

#### `CallArg`

调用/构造的实参。

- `value: Expr`：实参表达式；展开参数用 `SpreadExpr` 作为 `value`。
- `name?: Name`：具名/关键字参数标签；仅当标签是源码中的另一个 token。
- `mode?: string`：参数位置上的修饰（如 `ref`、`out`、`inout`、`&`）。
- `sourceKind?: string`：原始写法。

```csharp
ledger.Post(invoice, retry: true, cancellation: token);
```

```text
CallExpr(callee=MemberExpr(object=Name("ledger"), property=Name("Post"), operator="."), args=[
  CallArg(value=Name("invoice")),
  CallArg(name=Name("retry"), value=Literal(literalKind="boolean", text="true")),
  CallArg(name=Name("cancellation"), value=Name("token"))
])
```

#### `ObjectProperty`

对象/记录/表字面量里的一个属性项（展开项由 `SpreadExpr` 表示，不属于本节点）。

- `key?: Name | Expr`：键；在简洁属性（、shorthand）中可省略，由 `value` 中的名字同时承担键和值。
- `value: Expr`：值表达式；getter/setter/method 的值可用 `LambdaExpr` 等函数值表达式。
- `form: string`：`property`、`method`、`getter`、`setter`、`shorthand` 等。
- `shorthand?: boolean`：是否简洁属性写法。
- `computed?: boolean`：键是否为计算表达式。
- `sourceKind?: string`

```ts
const payload = {
  invoiceId,
  total: computeTotal(invoice),
  ...metadata
};
```

```text
ObjectLiteral(entries=[
  ObjectProperty(form="shorthand", shorthand=true, value=Name("invoiceId")),
  ObjectProperty(form="property", key=Name("total"),
    value=CallExpr(callee=Name("computeTotal"), args=[CallArg(value=Name("invoice"))])),
  SpreadExpr(expression=Name("metadata"))
])
```

#### `Case`

`DecisionStmt` 中的一个分支项。模式是局部语法，不在此处展开。

- `labels?: Expr[]`：多个值标签（例如 `case OPEN: case RETRYING:` 共享同一段 body）。
- `pattern?: LocalPattern`：匹配模式（有模式语法的语言）。
- `condition?: Expr`：无 subject 的条件分支（例如某些 `when`/`case` 形式）。
- `isDefault?: boolean`：是否是默认分支（`default`/语言默认分支）；默认分支通常没有 `labels`/`pattern`。
- `guard?: Expr`：分支守卫（`when`/`where`/`if` guard）。
- `body: Block | Expr`：分支体；表达式 switch/match 的 arm 可以是表达式。
- `fallthrough?: boolean`：源码显式写出的 fallthrough 标记；隐式 fallthrough 由后续控制流分析推导。
- `sourceKind?: string`

```c
switch (invoice.state) {
  case OPEN:
  case RETRYING:
    post_invoice(invoice);
    break;
  default:
    skip_invoice(invoice);
}
```

```text
DecisionStmt(subject=MemberExpr(object=Name("invoice"), property=Name("state"), operator="."), cases=[
  Case(labels=[Name("OPEN"), Name("RETRYING")], body=Block([...])),
  Case(isDefault=true, body=Block([...])),
])
```

`OPEN` 和 `RETRYING` 是已有常量的引用，不是绑定模式；带模式匹配的语言在 `pattern` 字段放 `LocalPattern`，守卫放在 `guard`，不要塞进模式内部。

#### `CatchClause`

异常处理的捕获子句。

- `binding?: Name | LocalPattern`：捕获变量/模式。
- `types?: TypeExpr[]`：捕获的异常类型；多类型捕获用数组。
- `guard?: Expr`：过滤条件（如 C# `when`）。
- `body: Block`
- `sourceKind?: string`

```csharp
try {
    post_invoice(invoice);
}
catch (IOException ex) when (ex.HResult == 32) {
    retry(invoice);
}
```

```text
TryStmt(body=Block([...]), catches=[
  CatchClause(
    binding=Name("ex"),
    types=[TypeName("IOException")],
    guard=BinaryExpr(operator="==",
      left=MemberExpr(object=Name("ex"), property=Name("HResult"), operator="."),
      right=Literal(literalKind="number", text="32")),
    body=Block([...]))
])
```

#### `TypeMember`

对象类型字面量中的成员（属性、方法、索引签名等）。

- `name?: Name | Expr`：成员名；索引签名/调用签名可不填或放本地语法。
- `form: string`：`property`、`method`、`index`、`call`、`construct` 等。
- `type?: TypeExpr`：属性类型。
- `params?: Param[]`：方法/签名的参数。
- `returns?: TypeExpr[]`：方法/签名的返回类型。
- `optional?: boolean`：`?` 可选成员。
- `readonly?: boolean`：只读成员。
- `modifiers?: string[]`、`annotations?: Annotation[]`、`sourceKind?: string`

```ts
type AccountView = {
  readonly id: string;
  total(currency?: string): number;
};
```

```text
TypeObject(members=[
  TypeMember(form="property", name=Name("id"), type=TypeName("string"), readonly=true),
  TypeMember(form="method", name=Name("total"),
    params=[Param("currency", type=TypeName("string"))],
    returns=[TypeName("number")])
])
```

#### `TypeTupleElement`

元组类型的元素。

- `label?: Name`：元素标签。
- `type: TypeExpr`
- `optional?: boolean`
- `variadic?: boolean`：rest/可变元素（如 `...T`、`[T, ...U]`）。
- `sourceKind?: string`

```ts
type LineTuple = [invoiceId: string, total?: number];
```

```text
TypeTuple(elements=[
  TypeTupleElement(label=Name("invoiceId"), type=TypeName("string")),
  TypeTupleElement(label=Name("total"), type=TypeName("number"), optional=true)
])
```

### 3.2 声明 Decl

#### `NamespaceDecl`

命名空间、模块、包等容器声明。

- `name?: Name[]`：限定名的各段；匿名 namespace 可省略。
- `body?: (Decl | Stmt)[]`：容器内的声明/语句，保持源码顺序；文件级 package/namespace 可以为空。
- `modifiers?: string[]`：原始修饰（如 `inline`、`export`）。
- `sourceKind?: string`：原关键字/形式（`namespace`、`module`、`package`、`library` 等）。

```cpp
namespace billing::autopay {
    struct Cap { int retries; };
}
```

```text
NamespaceDecl(name=[Name("billing"), Name("autopay")], body=[
  TypeDecl("Cap", typeKind=struct, members=[
    ValueDecl(binding=Name("retries"), type=TypeName("int"))
  ])
])
```

Java/Kotlin 的 `package`、C# 的文件级 `namespace` 可以有无 body 的 `NamespaceDecl`；Python/JS 的文件模块由 `SourceFile` 表示，不强行造 `NamespaceDecl`。

#### `TypeDecl`

类、接口、结构体、联合、枚举、trait、record、mixin、type alias 等类型级声明。

- `name?: Name`：类型名；匿名类型可省略。
- `typeKind: string`：归一前的类型类别，如 `class`、`interface`、`struct`、`union`、`enum`、`trait`、`record`、`mixin`、`object`、`actor`、`typeAlias`、`annotation`、`unknown`。
- `sourceKind?: string`：语言原始关键字/形式（`data class`、`protocol`、`enum class` 等）。
- `typeParams?: TypeParam[]`
- `bases?: Heritage[]`：继承/实现/混入等关系项。
- `members?: (Decl | TypeMember)[]`：成员声明；接口/对象类型里的纯类型成员用 `TypeMember`，运行时的字段/方法用 `Decl`。
- `aliasType?: TypeExpr`：类型别名的目标。
- `params?: Param[]`：主构造器/record component 参数（如 Kotlin 主构造、Java record、C# record 的位置参数）。
- `modifiers?: string[]`
- `annotations?: Annotation[]`

```ts
interface InvoiceView extends InvoiceBase {
  readonly id: string;
  total: number;
}
```

```text
TypeDecl("InvoiceView", typeKind=interface, sourceKind="interface",
  bases=[Heritage(relation="extends", target=TypeName("InvoiceBase"))],
  members=[
    TypeMember(form="property", name=Name("id"), type=TypeName("string"), readonly=true),
    TypeMember(form="property", name=Name("total"), type=TypeName("number"))
  ])
```

`partial`/`sealed`/`abstract`/`final` 等先保留在 `modifiers`，归一化层再解释。Swift `extension`、Rust `impl` 这类“给已有类型添加成员或实现”的容器用 `TypeContributionDecl`，不要伪装成新的类型名声明。

#### `FuncDecl`

函数、方法、构造、析构、运算符和访问器声明。

- `name?: Name`：名字；构造器/匿名访问器可以省略或使用语言约定。
- `role: string`：`function`、`method`、`constructor`、`destructor`、`operator`、`accessor`、`initializer`、`unknown`。
- `receiver?: Param`：语法上有独立 receiver 的参数（如 Go 方法接收者）；普通参数仍放 `params`。
- `typeParams?: TypeParam[]`
- `params: Param[]`
- `returns: TypeExpr[]`：返回类型列表；无返回类型时为空；多值返回用多个元素。
- `throws?: TypeExpr[]`：声明中列出的异常/错误类型（如果有）。
- `body?: Block | Expr`：省略表示只有声明/签名；表达式体（箭头函数式函数体）用 `Expr`。
- `modifiers?: string[]`：原始修饰（`async`、`static`、`public`、`override` 等）。
- `annotations?: Annotation[]`

```python
def settle_invoice(invoice: Invoice, retries: int = 3) -> Receipt:
    return ledger.post(invoice, attempts=retries)
```

```text
FuncDecl("settle_invoice", role=function,
  params=[
    Param("invoice", type=TypeName("Invoice")),
    Param("retries", type=TypeName("int"), default=Literal(literalKind="number", text="3"))
  ],
  returns=[TypeName("Receipt")],
  body=Block([ReturnStmt(values=[
    CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("post"), operator="."),
      args=[
        CallArg(value=Name("invoice")),
        CallArg(name=Name("attempts"), value=Name("retries"))
      ]
    )
  ])]))
```

Java 没有顶层自由函数，只有方法；Python 的 `def`、Go 的 `func`、C/C++ 函数等在此统一为 `FuncDecl`，用 `role` 和所在容器区分。C# 的扩展方法、Kotlin 的扩展函数在 Source IR 中首先表现为带额外 receiver 信息的 `FuncDecl`；具体如何表示可按语言层约定放在 `receiver`/局部语法中，归一化层再处理。

#### `ValueDecl`

变量、常量、字段等值声明。

- `binding: Name | LocalPattern`：简单名字或局部解构模式。
- `type?: TypeExpr`
- `initializer?: Expr`
- `modifiers?: string[]`：`const`、`let`、`static`、`readonly`、`final`、`global` 等原始修饰（`global` 若作为语句出现则按语言语法处理，不强行塞入这里）。
- `annotations?: Annotation[]`
- `sourceKind?: string`

```ts
const pendingInvoices = await fetchPendingInvoices(tenant);
```

```text
ValueDecl(
  binding=Name("pendingInvoices"),
  modifiers=["const"],
  initializer=AwaitExpr(expression=CallExpr(
    callee=Name("fetchPendingInvoices"),
    args=[CallArg(value=Name("tenant"))]
  ))
)
```

`const { invoiceId, total = 0 } = request` 的 `binding` 是一个 `LocalPattern`。没有显式声明语法的语言（例如 Python 的 `x = 1`）通常不产生 `ValueDecl`，而是 `AssignExpr`；是否“首次绑定”留给归一化层的作用域解析。

#### `PropertyDecl`

具有属性语法的声明（C#、Kotlin、Swift、JS/TS getter/setter、PHP property hooks 等）。

- `name: Name | Expr`：属性名；计算属性名可用 `Expr`。
- `type?: TypeExpr`
- `getter?: FuncDecl`：getter 访问器；`role=accessor`。
- `setter?: FuncDecl`：setter 访问器；`role=accessor`。
- `initializer?: Expr`：属性初始化表达式（如果源码把初始化和属性写在一起）。
- `modifiers?: string[]`、`annotations?: Annotation[]`、`sourceKind?: string`

```csharp
public decimal Total { get; private set; }
```

```text
PropertyDecl("Total", type=TypeName("decimal"), modifiers=["public"],
  getter=FuncDecl(role=accessor),
  setter=FuncDecl(role=accessor, modifiers=["private"]))
```

`get;`/`set;` 没有 body，`getter`/`setter` 的 `body` 省略。Python 的 `@property` 在 Source IR 中通常是带 `Annotation` 的 `FuncDecl`；Ruby 的 `attr_accessor` 是调用。归一化层可以把它们提升为统一的属性访问语义，但 Source IR 保留原写法。

#### `EventDecl`

事件成员声明。

- `name: Name`
- `type?: TypeExpr`
- `adder?: FuncDecl`：自定义 add 访问器。
- `remover?: FuncDecl`：自定义 remove 访问器。
- `modifiers?: string[]`、`annotations?: Annotation[]`、`sourceKind?: string`

```csharp
public event EventHandler<InvoicePosted> Posted;
```

```text
EventDecl("Posted",
  type=TypeName("EventHandler", typeArguments=[TypeName("InvoicePosted")]),
  modifiers=["public"])
```

其他语言通常通过接口、回调或库 API 表达事件，没有 `event` 声明语法，不强行产生 `EventDecl`。

#### `EnumMemberDecl`

枚举成员。

- `name: Name`
- `value?: Expr`：背靠的值/指定值。
- `args?: Expr[]`：枚举常量后面的构造实参（如 Java/PHP 风格）。
- `params?: Param[]`：关联数据/payload 的参数（如 Swift associated value、Rust variant 字段）。
- `members?: Decl[]`：成员自己的 class body（如 Java 枚举常量类体）。
- `modifiers?: string[]`、`annotations?: Annotation[]`、`sourceKind?: string`

```swift
enum SyncState {
    case idle
    case retrying(attempt: Int)
}
```

```text
TypeDecl("SyncState", typeKind=enum, sourceKind="enum", members=[
  EnumMemberDecl("idle"),
  EnumMemberDecl("retrying", params=[Param("attempt", type=TypeName("Int"))])
])
```

`retrying` 的 `attempt: Int` 是关联数据声明，不是调用实参；Java 的 `RED(255)` 这类显式构造实参则放在 `args`。C# 的底层值、TS 的 initializer 放 `value`。

#### `ImportDecl`

导入、包含、require 等导入语法。

- `sourceKind: string`：原始形式（`import`、`include`、`using`、`require`、`#include`、`use` 等）。
- `specifier?: string`：模块/路径的原始文本（例如 `./invoice`、`<vector>`、`billing.ledger`）；如果需要引用表达式，使用语言局部语法扩展此字段。
- `bindings?: ImportBinding[]`：导入绑定。
- `modifiers?: string[]`：例如 TypeScript 的 `type`、C# 的 `global` 等原始修饰。

```cpp
#include <vector>
```

```text
ImportDecl(sourceKind="#include", specifier="<vector>")
```

Python 的 `from billing.ledger import post_invoice as settle_invoice` 在 `bindings` 中包含 `ImportBinding(imported=Name("post_invoice"), local=Name("settle_invoice"), form="named")`。C++ `using namespace`/`using` 声明、PHP `require` 等先按语言层映射到 `ImportDecl` 或局部语法，具体语义在归一化层决定。

#### `ExportDecl`

独立的导出/再导出声明（声明上的 `export` 仍可作为声明修饰符）。

- `sourceKind?: string`：原始形式。
- `form?: string`：如 `named`、`default`、`all`、`reexport`。
- `bindings?: ExportBinding[]`
- `specifier?: string`：再导出的来源模块。
- `modifiers?: string[]`

```ts
export * from "./billing";
```

```text
ExportDecl(sourceKind="export", form="all", specifier="./billing")
```

`export { settleInvoice as settle } from "./billing"` 的 `bindings` 使用 `ExportBinding(local=Name("settleInvoice"), exported=Name("settle"), form="named")`。`export function total(...)` 这种声明上的导出，优先保留为 `FuncDecl` 的 `modifiers`，避免同一语法既建 `ExportDecl` 又建 `FuncDecl`。

#### `DirectiveDecl`

宏定义、预处理指令、条件编译等指令性声明。它的内容是语言相关语法，不强行套用普通表达式。

- `directive: string`：原始指令关键字，如 `#define`、`#if`、`macro_rules!`、`#region`。
- `name?: Name`：宏名、定义名等（如果有）。
- `parameters?: LocalSyntax`：函数式宏的参数列表等局部语法。
- `body?: LocalSyntax`：宏体/指令参数的原始语法。
- `sourceKind?: string`：语言相关原始形式。

```c
#define RETRY_LIMIT 3
```

```text
DirectiveDecl(directive="#define", name=Name("RETRY_LIMIT"),
  body=LocalSyntax(c, ...))
```

指令里的 token 不按普通 C 表达式强行解析；需要宏展开时由语言层决定是否提供展开。

#### `TypeContributionDecl`

给已有类型添加成员或实现接口/trait 的容器声明。

- `sourceKind: string`：`extension`、`impl`、`traitImpl` 等原始形式。
- `target: TypeExpr`：被扩展/实现的类型。
- `conformances?: Heritage[]`：扩展/实现声明中的接口、trait、协议关系；语言特有的关系写法保留在 `relation` 中。
- `members: Decl[]`：新增成员。
- `modifiers?: string[]`、`annotations?: Annotation[]`

```swift
extension Invoice: Validatable {
    func validate() -> Bool {
        total >= 0
    }
}
```

```text
TypeContributionDecl(sourceKind="extension",
  target=TypeName("Invoice"),
  conformances=[Heritage(relation=":", target=TypeName("Validatable"))],
  members=[FuncDecl("validate", role=method, returns=[TypeName("Bool")], body=Block([...]))])
```

Rust 的 `impl Invoice { ... }` 和 `impl Validatable for Invoice { ... }` 分别映射为 `sourceKind="impl"` 的同类容器，`conformances` 中记录 trait 关系。Swift extension/Rust impl 不创建新的类型身份，归一化层负责得到“有效成员集合”，而不是把它们擦成全局函数。

#### `UnknownDecl`

当前 Source IR 没有建模的声明。必须保留局部语法，不能静默丢弃。

- `syntax: LocalSyntax`：语言自己的声明语法树。

```cpp
template<>
struct Formatter<Invoice> { /* ... */ };
```

```text
UnknownDecl(syntax=LocalSyntax(cpp, TemplateSpecialization(...)))
```

这是兜底节点，不代表 C++ 模板特化永远不被建模；如果后续功能需要它，优先扩展相应的核心节点或语言局部 lowering。

### 3.3 语句 Stmt

#### `Block`

语句块。

- `statements: Statement[]`：源码顺序的语句；声明语句也用 `DeclStmt` 表示。
- `sourceKind?: string`：块语法形式（花括号、缩进、`begin/end`、`do/end` 等）；不写也不影响语义。

```c
{
    int retries = 0;
    ledger_flush(&ledger);
}
```

```text
Block(statements=[
  DeclStmt(declarations=[
    ValueDecl(binding=Name("retries"), type=TypeName("int"), initializer=Literal(literalKind="number", text="0"))
  ]),
  ExprStmt(expression=CallExpr(callee=Name("ledger_flush"), args=[
    CallArg(value=UnaryExpr(operator="&", position="prefix", operand=Name("ledger")))
  ]))
])
```

Python 的缩进 suite、Ruby `begin ... end`、Lua 的 `do ... end` 同样归一为 `Block`；`sourceKind` 只保留原写法。

#### `DeclStmt`

语句位置上的声明（局部变量、局部类型、局部函数等）。

- `declarations: Decl[]`：一个语句里的一个或多个声明；C 的多声明符 `int a = 1, b = 2;` 用两个 `ValueDecl`。

```c
int retries = 0, limit = 3;
```

```text
DeclStmt(declarations=[
  ValueDecl(binding=Name("retries"), type=TypeName("int"), initializer=Literal(literalKind="number", text="0")),
  ValueDecl(binding=Name("limit"), type=TypeName("int"), initializer=Literal(literalKind="number", text="3"))
])
```

`const { invoiceId, total } = request;` 是一个 `DeclStmt` 里的一个 `ValueDecl`，其 `binding` 是 `LocalPattern`。没有显式声明语法的 Python/Ruby 赋值仍使用赋值表达式/语句，不强制改写成 `DeclStmt`。

#### `ExprStmt`

表达式语句（丢弃表达式的值）。

- `expression: Expr`
- `tail?: boolean`：在表达式上下文使用的块里，这个表达式语句的值就是块/分支的值（例如 Rust 块尾表达式、Kotlin if 分支最后表达式）；普通丢弃值的表达式语句省略或为 false。它只标记源码中的值位置，不负责推导最终结果值。

```ts
metrics.record("invoice.posted", invoice.id);
```

```text
ExprStmt(expression=CallExpr(
  callee=MemberExpr(object=Name("metrics"), property=Name("record"), operator="."),
  args=[
    CallArg(value=Literal(literalKind="string", text="\"invoice.posted\"")),
    CallArg(value=MemberExpr(object=Name("invoice"), property=Name("id"), operator="."))
  ]
))
```

#### `IfStmt`

条件语句。

- `init?: Statement`：条件前的初始化语句（Go `if init; cond`、C++/C 的 init statement）。
- `condition: Expr | PatternCondition`：条件表达式，或带 `LocalPattern` 的条件。
- `then: Statement`：真分支；通常是 `Block`，但保留语言允许的单个语句形式。
- `else?: Statement`：假分支，可以是 `Block` 或另一个 `IfStmt`。
- `sourceKind?: string`：`if`、`unless` 等原形式。

```go
if err := validate(invoice); err != nil {
    return err
}
```

```text
IfStmt(
  init=DeclStmt(declarations=[
    ValueDecl(binding=Name("err"), initializer=CallExpr(callee=Name("validate"), args=[
      CallArg(value=Name("invoice"))
    ]), sourceKind=":=")
  ]),
  condition=BinaryExpr(operator="!=", left=Name("err"), right=Literal(literalKind="null", text="nil")),
  then=Block([ReturnStmt(values=[Name("err")])])
)
```

`if let` 与 `else if`：

```rust
if let Some(entry) = ledger.next_entry() {
    post(entry);
} else if ledger.is_drained() {
    finish();
} else {
    retry();
}
```

```text
IfStmt(
  condition=PatternCondition(
    pattern=LocalPattern(rust, Some(IdentifierPattern("entry"))),
    value=CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("next_entry"), operator="."),
      args=[]
    )
  ),
  then=Block([ExprStmt(expression=CallExpr(
    callee=Name("post"),
    args=[CallArg(value=Name("entry"))]
  ))]),
  else=IfStmt(
    condition=CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("is_drained"), operator="."),
      args=[]
    ),
    then=Block([ExprStmt(expression=CallExpr(
      callee=Name("finish"),
      args=[]
    ))]),
    else=Block([ExprStmt(expression=CallExpr(
      callee=Name("retry"),
      args=[]
    ))])
  )
)
```

三元/Python 条件表达式不是 `IfStmt`，见 `ConditionalExpr`。

#### `LoopStmt`

循环语句。语言关键字只放在 `sourceKind`，字段按语义填充。

- `sourceKind: string`：`for`、`for-in`、`for-of`、`foreach`、`while`、`do-while`、`repeat-until`、`loop` 等原始形式。
- `init?: Statement`：循环初始化语句/声明。
- `condition?: Expr | PatternCondition`：循环条件；条件在循环体前还是后由 `conditionPosition` 决定。
- `conditionPosition?: 'before' | 'after'`：`while` 为 `before`，`do-while`/`repeat-until` 为 `after`。
- `update?: Statement`：每轮更新语句（C 风格 `for`）。
- `binding?: Name | LocalPattern`：foreach/for-in 的迭代变量或解构模式。
- `iterable?: Expr`：被遍历的表达式。
- `body: Block`
- `else?: Block`：循环正常结束后的分支（Python/Ruby `for ... else` 等）。
- `modifiers?: string[]`：原始循环修饰（如 JS `for await` 的 `await`、C# 的 `await` 等）。

for-in/foreach 式（含循环 `else`）：

```python
for invoice_id, amount in receivables:
    post_if_positive(invoice_id, amount)
else:
    log_no_receivables()
```

```text
LoopStmt(sourceKind="for",
  binding=LocalPattern(python, TupleTarget(...)),
  iterable=Name("receivables"),
  body=Block([...]),
  else=Block([...]))
```

C 风格 `for`：

```c
for (int attempt = 0; attempt < max_attempts; attempt++) {
    if (retryable(attempt)) {
        settle_invoice(invoice);
        break;
    }
}
```

```text
LoopStmt(sourceKind="for",
  init=DeclStmt(declarations=[
    ValueDecl(
      binding=Name("attempt"),
      type=TypeName("int"),
      initializer=Literal(literalKind="number", text="0")
    )
  ]),
  condition=BinaryExpr(
    operator="<",
    left=Name("attempt"),
    right=Name("max_attempts")
  ),
  conditionPosition="before",
  update=ExprStmt(expression=UnaryExpr(
    operator="++",
    position="postfix",
    operand=Name("attempt")
  )),
  body=Block([
    IfStmt(
      condition=CallExpr(
        callee=Name("retryable"),
        args=[CallArg(value=Name("attempt"))]
      ),
      then=Block([
        ExprStmt(expression=CallExpr(
          callee=Name("settle_invoice"),
          args=[CallArg(value=Name("invoice"))]
        )),
        BreakStmt()
      ])
    )
  ]))
```

循环标签放在外层 `LabeledStmt`，循环内的 `break`/`continue` 通过 `label` 引用它。

#### `DecisionStmt`

多分支决策：`switch`、`match`、`when` 等按 case 组织的语句。

- `subject?: Expr`：被分支的值；无 subject 的条件分支可以为空。
- `cases: Case[]`：按源码顺序的分支项。
- `sourceKind?: string`：原关键字/形式（`switch`、`match`、`when`、`select?` 等；`select` 若不能归入决策，应保持局部语法）。

```python
match ledger.next_entry():
    case Some(entry) if entry.amount > limit:
        post(entry)
    case Some(entry):
        queue(entry)
    case None:
        finish()
```

```text
DecisionStmt(subject=CallExpr(
    callee=MemberExpr(object=Name("ledger"), property=Name("next_entry"), operator="."),
    args=[]),
  cases=[
    Case(pattern=LocalPattern(python, ClassPattern("Some", [Name("entry")])),
      guard=BinaryExpr(operator=">", left=MemberExpr(...), right=Name("limit")),
      body=Block([...])),
    Case(pattern=LocalPattern(python, ClassPattern("Some", [Name("entry")])), body=Block([...])),
    Case(pattern=LocalPattern(python, ClassPattern("None", [])), body=Block([...]))
  ])
```

模式结构是 Python 局部语法；`guard` 是普通表达式，不在模式内部。`match`/`when`/`switch` 作为值使用时，由 `ControlExpr` 包住对应的 `DecisionStmt`。

#### `TryStmt`

异常处理区域。

- `body: Block`
- `catches: CatchClause[]`
- `finally?: Block`
- `else?: Block`：正常结束分支（Python try/else、Ruby else 等）。
- `resources?: Statement[]`：try-with-resources 的资源声明/表达式（若语言支持）。
- `sourceKind?: string`

```java
try (var ledger = openLedger()) {
    ledger.post(invoice);
} catch (IOException | PostingException e) {
    retry(invoice);
} finally {
    metrics.record("post.attempt");
}
```

```text
TryStmt(
  body=Block([...]),
  resources=[
    DeclStmt(declarations=[
      ValueDecl(binding=Name("ledger"), initializer=CallExpr(callee=Name("openLedger"), args=[]))
    ])
  ],
  catches=[
    CatchClause(
      binding=Name("e"),
      types=[TypeName("IOException"), TypeName("PostingException")],
      body=Block([...]))
  ],
  finally=Block([...])
)
```

`try` 作为表达式（Kotlin/Scala/Ruby/Swift 等）用 `ControlExpr` 包住 `TryStmt`；`finally`/`else`/resources 的收尾行为由归一化层显式建模，不能丢掉。

#### `ReturnStmt`

返回值。

- `values: Expr[]`：返回表达式列表；无返回值为空；Go/Lua 多返回值用多个元素。
- `label?: Name`：语言支持的带标签返回（如 Kotlin `return@label`）中的标签名。
- `sourceKind?: string`：原形式（`return`、生成器内的 `return` 等）。

```go
return total, nil
```

```text
ReturnStmt(values=[Name("total"), Literal(literalKind="null", text="nil")])
```

函数体为表达式（Rust/Kotlin/Scala 的块尾表达式）不使用 `ReturnStmt` 伪造 return；由 `LambdaExpr`/`FuncDecl` 的表达式体或归一化控制节点表达。

#### `ThrowStmt`

抛出异常/错误。

- `value?: Expr`：被抛出的值；重抛（C# `throw;`）时可为空。
- `cause?: Expr`：显式原因（Python `raise ... from ...`；其他语言若语法提供则记录）。
- `sourceKind?: string`

```python
raise SettlementError(invoice.id) from cause
```

```text
ThrowStmt(
  value=CallExpr(callee=Name("SettlementError"), args=[
    CallArg(value=MemberExpr(object=Name("invoice"), property=Name("id"), operator="."))
  ]),
  cause=Name("cause")
)
```

`throw` 出现在表达式位置（C++/PHP/Kotlin/Scala/Dart 等）时使用 `ThrowExpr`；语句和表达式的转换由语言层处理。

#### `BreakStmt`

- `label?: Name`：跳出的标签。
- `level?: number`：跳出的嵌套层数（如 PHP `break 2`）。
- `value?: Expr`：带值 break（如 Rust 的 `break 'label value`）。
- `sourceKind?: string`

```rust
break 'settle retries;
```

```text
BreakStmt(label=Name("'settle"), value=Name("retries"))
```

#### `ContinueStmt`

- `label?: Name`
- `level?: number`
- `sourceKind?: string`

```php
continue 2;
```

```text
ContinueStmt(level=2)
```

Ruby 的 `next`（作为循环/块继续）在 Source IR 中用 `ContinueStmt` 并保留 `sourceKind="next"`；Lua/Scala 没有 `continue` 时不要硬造语句。

#### `GotoStmt`

- `target?: Name`：普通 label 目标。
- `targetKind?: string`：`label`、`case`、`default` 等原始形式（如 C# `goto case`/`goto default`）。
- `caseValue?: Expr`：`goto case` 的目标常量。
- `sourceKind?: string`

```csharp
goto case 2;
```

```text
GotoStmt(targetKind="case", caseValue=Literal(literalKind="number", text="2"))
```

#### `LabeledStmt`

标签包装。循环/块/语句的标签统一由它包裹，避免各语言把 label 塞进不同的节点。

- `label: Name`
- `body: Statement`
- `sourceKind?: string`

```js
retry: for (const invoice of pendingInvoices) {
    post(invoice);
}
```

```text
LabeledStmt(label=Name("retry"), body=LoopStmt(sourceKind="for-of",
  binding=Name("invoice"),
  iterable=Name("pendingInvoices"),
  body=Block([...])))
```

Kotlin 的表达式标签、Rust 的表达式/块标签如果不适合包 `Statement`，在 Source IR 中保留为语言的局部语法或 `UnknownStmt`，待归一化层处理。

#### `EmptyStmt`

空语句。

- `sourceKind?: string`：`pass`、`;` 等。

```python
if dry_run:
    pass
```

```text
IfStmt(condition=Name("dry_run"), then=Block([EmptyStmt(sourceKind="pass")]))
```

#### `UnknownStmt`

Source IR 尚未给出共享节点、但语言语法明确的语句；保留局部语法。

- `syntax: LocalSyntax`

```python
def reset_retries():
    global retry_budget
    retry_budget = 0
```

```text
FuncDecl("reset_retries", role=function, body=Block([
  UnknownStmt(syntax=LocalSyntax(python, GlobalDirective([Name("retry_budget")]))),
  ExprStmt(expression=AssignExpr(target=Name("retry_budget"),
    operator="=", value=Literal(literalKind="number", text="0")))
]))
```

这里的 `global` 在归一化层被作用域解析消费：`retry_budget` 的绑定目标指向模块作用域，而不是函数局部。Source IR 只保留这条语句的局部语法。

### 3.4 表达式 Expr

`Name` 在表达式位置就是名字表达式；不再为它建 `NameExpr` 包装节点。成员名、类型名等也复用 `Name`，角色由父字段和语义决定。

表达式示例（同时包含名字、成员访问、调用、二元运算和条件表达式）：

```ts
const approved = user.canApprove(invoice) && invoice.total <= user.approvalLimit
  ? invoice
  : fallbackApprover;
```

```text
ValueDecl(
  binding=Name("approved"),
  initializer=ConditionalExpr(
    condition=BinaryExpr(
      operator="&&",
      left=CallExpr(
        callee=MemberExpr(object=Name("user"), property=Name("canApprove"), operator="."),
        args=[CallArg(value=Name("invoice"))]
      ),
      right=BinaryExpr(
        operator="<=",
        left=MemberExpr(object=Name("invoice"), property=Name("total"), operator="."),
        right=MemberExpr(object=Name("user"), property=Name("approvalLimit"), operator=".")
      )
    ),
    then=Name("invoice"),
    else=Name("fallbackApprover")
  )
)
```

#### `ThisExpr`

当前接收者/对象。

- `qualifier?: Name | TypeExpr`：限定形式，如 `Outer.this`、`this@label`、C++/Scala 的限定；简单 `this`/`self` 可省略。
- `sourceKind?: string`：`this`、`self` 等原形式。

```csharp
return this.retryDelay(now);
```

```text
ReturnStmt(values=[
  CallExpr(
    callee=MemberExpr(object=ThisExpr(), property=Name("retryDelay"), operator="."),
    args=[CallArg(value=Name("now"))]
  )
])
```

Kotlin 的 `this@InvoiceService`、Java 的 `Outer.this`、Rust 的 `self`、Go 的接收者变量名、Lua 方法里的隐式 `self`，都映射为 `ThisExpr`（或语言约定的局部形式）；其中 `self` 参数名不是自动当作普通局部变量。

#### `SuperExpr`

基类/父接口调用。

- `qualifier?: Name | TypeExpr`：限定父类型（Kotlin `super<BaseLedger>`、Scala `super[Mixin]`、Java `Interface.super` 等）。
- `sourceKind?: string`：`super`、`base`、`parent` 等原形式。

```kotlin
return super<BaseLedger>.flush()
```

```text
ReturnStmt(values=[
  CallExpr(
    callee=MemberExpr(
      object=SuperExpr(qualifier=TypeName("BaseLedger")),
      property=Name("flush"),
      operator="."
    ),
    args=[]
  )
])
```

#### `Literal`

数值、字符串、字符、布尔、null、正则、symbol、bigint 等字面量。

- `literalKind: string`：源码字面量类别，如 `number`、`string`、`char`、`boolean`、`null`、`regex`、`symbol`、`bigint`、`other`。
- `text: string`：原始字面量文本（包含引号、前缀、后缀、进制/分隔符等原始写法）。
- `value?: string | number | boolean | null`：能可靠解析时的简单值；复杂字面量可省略，后续归一化处理。
- `sourceKind?: string`

```js
const isRetryable = /^5\d\d$/.test(response.statusLine);
```

```text
ValueDecl(
  binding=Name("isRetryable"),
  initializer=CallExpr(
    callee=MemberExpr(
      object=Literal(literalKind="regex", text="/^5\\d\\d$/"),
      property=Name("test"),
      operator="."
    ),
    args=[CallArg(value=MemberExpr(object=Name("response"), property=Name("statusLine"), operator="."))]
  )
)
```

#### `TemplateString`

带插值的字符串模板。

- `quasis: string[]`：模板的文本片段；片段按源码原文保存（转义保留在原文本中，解码由后续处理）。
- `expressions: Expr[]`：插值表达式，按源码顺序；通常 `quasis.length === expressions.length + 1`，语言特例由语言规则处理。
- `tag?: Expr`：带标签的模板（如 JS tagged template）里的标签表达式；无标签省略。
- `sourceKind?: string`：反引号模板、f-string、interpolated string、字符串模板等。

```kotlin
val label = "Invoice ${invoice.id} is ${invoice.state.wireName}"
```

```text
ValueDecl(
  binding=Name("label"),
  initializer=TemplateString(
    quasis=["Invoice ", " is ", ""],
    expressions=[
      MemberExpr(object=Name("invoice"), property=Name("id"), operator="."),
      MemberExpr(
        object=MemberExpr(object=Name("invoice"), property=Name("state"), operator="."),
        property=Name("wireName"),
        operator="."
      )
    ]
  )
)
```

#### `MemberExpr`

成员访问。

- `object: Expr`：接收者/容器。
- `property: Name`：成员名 token。
- `operator: string`：原始访问写法，如 `.`、`->`、`::`、`?.`、`&.`、`:`（Lua 方法）等。
- `optional?: boolean`：是否可选访问（`?.`/`?->` 等）；具体由语言 lowering 设置。
- `sourceKind?: string`

```ruby
invoice&.customer&.billing_email
```

```text
MemberExpr(
  object=MemberExpr(
    object=Name("invoice"),
    property=Name("customer"),
    operator="&.",
    optional=true
  ),
  property=Name("billing_email"),
  operator="&.",
  optional=true
)
```

#### `CallExpr`

函数/方法/构造器调用的语法节点；调用目标的解析在后续阶段。

- `callee: Expr`：被调用表达式（通常是 `Name`/`MemberExpr`，也可以是任意结果表达式）。
- `typeArguments?: TypeExpr[]`：显式类型实参（C++/C#/Java/TS/Rust/Scala/Go 等）。
- `args: CallArg[]`：实参列表。
- `optional?: boolean`：可选调用/空安全调用。
- `sourceKind?: string`

```cpp
auto receipt = decode<LedgerEntry>(payload, strict);
```

```text
ValueDecl(
  binding=Name("receipt"),
  initializer=CallExpr(
    callee=Name("decode"),
    typeArguments=[TypeName("LedgerEntry")],
    args=[
      CallArg(value=Name("payload")),
      CallArg(value=Name("strict"))
    ]
  )
)
```

#### `NewExpr`

显式构造/实例化表达式。

- `target?: Expr | TypeExpr`：被构造的类型或构造器表达式；目标类型推断/匿名对象可省略。
- `typeArguments?: TypeExpr[]`
- `args: CallArg[]`
- `initializer?: Expr | LocalSyntax`：对象/集合初始化器、匿名类体等额外语法；无则省略。
- `sourceKind?: string`

```js
const client = new LedgerClient({ endpoint: url, retries: 3 });
```

```text
ValueDecl(
  binding=Name("client"),
  initializer=NewExpr(
    target=Name("LedgerClient"),
    args=[CallArg(value=ObjectLiteral(entries=[
      ObjectProperty(form="property", key=Name("endpoint"), value=Name("url")),
      ObjectProperty(form="property", key=Name("retries"), value=Literal(literalKind="number", text="3"))
    ]))]
  )
)
```

#### `IndexExpr`

下标/切片访问。

- `object: Expr`
- `index?: Expr`：单个下标表达式。
- `slice?: LocalSyntax`：切片/范围/多维等更复杂下标语法；由语言局部语法保留，后续归一化。
- `sourceKind?: string`

```python
batch = invoices[offset:offset + page_size]
```

```text
IndexExpr(
  object=Name("invoices"),
  slice=LocalSyntax(python, Slice(
    start=Name("offset"),
    stop=BinaryExpr(operator="+", left=Name("offset"), right=Name("page_size"))
  ))
)
```

`index` 与 `slice` 至少有一个；不要把 `index` 塞成字符串或正则。

#### `UnaryExpr`

一元运算（前缀/后缀）。

- `operator: string`：原始算符/关键字。
- `position: 'prefix' | 'postfix'`：操作符位置。
- `operand: Expr`
- `sourceKind?: string`

```csharp
if (!ledger.HasPending(invoice)) {
    retry(invoice);
}
```

```text
IfStmt(
  condition=UnaryExpr(
    operator="!",
    position="prefix",
    operand=CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("HasPending"), operator="."),
      args=[CallArg(value=Name("invoice"))]
    )
  ),
  then=Block([...])
)
```

#### `BinaryExpr`

二元运算。

- `operator: string`：原始算符文本；多 token 算符（`not in`、`is not` 等）保留原文本或原 token 序列。
- `left: Expr`
- `right: Expr`
- `sourceKind?: string`

```go
if retries < maxRetries && circuit.Open() {
```

```text
BinaryExpr(
  operator="&&",
  left=BinaryExpr(operator="<", left=Name("retries"), right=Name("maxRetries")),
  right=CallExpr(
    callee=MemberExpr(object=Name("circuit"), property=Name("Open"), operator="."),
    args=[]
  )
)
```

解析树已经表达优先级/结合性；这里不重复存 precedence。相同 token 在不同语言中可能含义不同，语义归一在下一层完成。

#### `AssignExpr`

赋值表达式/赋值语法节点（语言若把赋值作为语句，也仍可由 `ExprStmt` 包住，或由语言定义语句节点；绑定/写入语义在归一化层解析）。

- `target: Expr | LocalPattern`：普通 lvalue 表达式或解构目标。
- `operator: string`：原始赋值算符（`=`、`+=`、`??=` 等）。
- `value: Expr`
- `sourceKind?: string`

```js
settings.retryLimit ??= defaultRetryLimit;
```

```text
AssignExpr(
  target=MemberExpr(object=Name("settings"), property=Name("retryLimit"), operator="."),
  operator="??=",
  value=Name("defaultRetryLimit")
)
```

`a, b = f()` 一类的目标可以是 `LocalPattern`；`x = 1` 在 Python/Ruby 里仍是赋值，不在 Source IR 阶段强行决定它是不是局部声明。

#### `ConditionalExpr`

表达式形态的条件选择（三元、Python 条件表达式等）。

- `condition: Expr`
- `then: Expr`
- `else: Expr`
- `sourceKind?: string`

```python
label = "urgent" if invoice.priority > 3 else "normal"
```

```text
ValueDecl(
  binding=Name("label"),
  initializer=ConditionalExpr(
    condition=BinaryExpr(
      operator=">",
      left=MemberExpr(object=Name("invoice"), property=Name("priority"), operator="."),
      right=Literal(literalKind="number", text="3")
    ),
    then=Literal(literalKind="string", text="\"urgent\""),
    else=Literal(literalKind="string", text="\"normal\"")
  )
)
```

`if`/`match`/`switch`/`try` 作为值表达式（Kotlin/Rust/Scala/Swift/C# 等）用 `ControlExpr` 包住对应控制语句；不要把它们都塞进 `ConditionalExpr`。

#### `ControlExpr`

把结构化控制语句用作表达式（值产生）的包装。控制语句通常是 `IfStmt`、`DecisionStmt`、`TryStmt` 或 `Block`；分支中作为块结果的值由 `ExprStmt.tail=true` 标记。

- `control: Statement`
- `sourceKind?: string`

```kotlin
val payload = if (invoice.total > approvalLimit) {
    requireApproval(invoice)
} else {
    autoApprove(invoice)
}
```

```text
ValueDecl(
  binding=Name("payload"),
  initializer=ControlExpr(
    control=IfStmt(
      condition=BinaryExpr(
        operator=">",
        left=MemberExpr(object=Name("invoice"), property=Name("total"), operator="."),
        right=Name("approvalLimit")
      ),
      then=Block([ExprStmt(
        expression=CallExpr(callee=Name("requireApproval"), args=[CallArg(value=Name("invoice"))]),
        tail=true
      )]),
      else=Block([ExprStmt(
        expression=CallExpr(callee=Name("autoApprove"), args=[CallArg(value=Name("invoice"))]),
        tail=true
      )])
    )
  )
)
```

`throw` 作为表达式见 `ThrowExpr`；它不属于 `ConditionalExpr`。

#### `ThrowExpr`

抛出作为表达式使用（C++、PHP、Kotlin、Scala、Dart 等）。

- `value?: Expr`
- `cause?: Expr`
- `sourceKind?: string`

```php
$handler = $fallbackHandler ?? throw new MissingHandlerException($channel);
```

```text
BinaryExpr(
  operator="??",
  left=Name("fallbackHandler"),
  right=ThrowExpr(
    value=NewExpr(
      target=Name("MissingHandlerException"),
      args=[CallArg(value=Name("channel"))]
    )
  )
)
```

#### `CastExpr`

显式类型转换。

- `expression: Expr`
- `type: TypeExpr`
- `form: string`：原转换形式（如 `as`、`as?`、C 风格、`static_cast`、函数式构造等）。
- `sourceKind?: string`

```swift
let posted = payload as? PostedInvoice
```

```text
ValueDecl(
  binding=Name("posted"),
  initializer=CastExpr(
    expression=Name("payload"),
    type=TypeName("PostedInvoice"),
    form="as?"
  )
)
```

#### `TypeTestExpr`

类型测试，可带模式绑定。

- `expression: Expr`
- `target: TypeExpr | Expr | LocalPattern`：类型测试目标；简单类型测试用 `TypeExpr`，`instanceof C` 这种右侧为构造器表达式时用 `Expr`，带绑定的模式用 `LocalPattern`。
- `negated?: boolean`
- `sourceKind?: string`

```java
if (payload instanceof InvoiceBatch batch) {
    process(batch);
}
```

```text
IfStmt(
  condition=TypeTestExpr(
    expression=Name("payload"),
    target=LocalPattern(java, TypePattern(
      type=TypeName("InvoiceBatch"),
      binding=Name("batch")
    ))
  ),
  then=Block([...])
)
```

#### `AwaitExpr`

等待表达式。

- `expression: Expr`
- `sourceKind?: string`：`await`、`co_await`、后缀 `.await` 等原形式。

```dart
final summary = await ledger.summarize(invoice);
```

```text
ValueDecl(
  binding=Name("summary"),
  initializer=AwaitExpr(
    expression=CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("summarize"), operator="."),
      args=[CallArg(value=Name("invoice"))]
    )
  )
)
```

#### `YieldExpr`

生成器 yield 语法；`mode` 只记录源码中的生成器相关形态，最终语义分类在后面的归一化阶段完成。

- `mode: string`：`yield`、`from`、`return`、`break`、`block`、`other` 等。
- `value?: Expr`：被发出/委托/返回的值。
- `sourceKind?: string`：`yield`、`yield*`、`yield from`、`yield return` 等原始写法。

```python
def relay_retries(invoice, remaining):
    yield from retry_steps(invoice, remaining)
```

```text
FuncDecl("relay_retries", role=function,
  params=[Param("invoice"), Param("remaining")],
  body=Block([ExprStmt(expression=YieldExpr(
    mode="from",
    value=CallExpr(callee=Name("retry_steps"), args=[
      CallArg(value=Name("invoice")),
      CallArg(value=Name("remaining"))
    ])
  ))]))
```

#### `LambdaExpr`

匿名的函数/闭包/块参数。

- `params: Param[]`
- `typeParams?: TypeParam[]`
- `returns?: TypeExpr[]`
- `body: Block | Expr`：块体或表达式体。
- `captures?: LocalSyntax`：捕获列表/捕获模式（C++ capture、Rust move、PHP use、Swift capture list 等）的局部语法。
- `modifiers?: string[]`：`async`、`generator`、`move`、`suspend` 等原始修饰。
- `annotations?: Annotation[]`
- `sourceKind?: string`

```kotlin
invoiceLines.filter { line -> line.amount > approvalLimit }
```

```text
CallExpr(
  callee=MemberExpr(object=Name("invoiceLines"), property=Name("filter"), operator="."),
  args=[CallArg(value=LambdaExpr(
    params=[Param("line")],
    body=Block([ExprStmt(
      expression=BinaryExpr(
        operator=">",
        left=MemberExpr(object=Name("line"), property=Name("amount"), operator="."),
        right=Name("approvalLimit")
      ),
      tail=true
    )])
  ))]
)
```

`filter { ... }` 这种 trailing lambda 在 Source IR 中是调用实参；实参的源码形态可以由 `CallArg` 的位置/局部语法表达。整段 `() => ...` 的表达式体用 `body=Expr`；块体用 `Block`。

#### `ArrayLiteral`

数组/列表/切片字面量。

- `items: (Expr | null)[]`：数组项；`null` 表示语言确实支持的省略/空洞；展开项用 `SpreadExpr`。
- `type?: TypeExpr`：带显式类型的复合字面量（如 Go 的 `[]T{...}`，某些语言的目标类型初始化）。
- `sourceKind?: string`

```ts
const retryTargets = [primaryTarget, ...backupTargets];
```

```text
ValueDecl(
  binding=Name("retryTargets"),
  initializer=ArrayLiteral(items=[
    Name("primaryTarget"),
    SpreadExpr(expression=Name("backupTargets"))
  ])
)
```

#### `ObjectLiteral`

对象/记录/表/映射字面量。

- `entries: (ObjectProperty | SpreadExpr)[]`
- `type?: TypeExpr`：带类型/构造器信息的对象字面量（如 Go `T{...}`、Rust `S { ... }` 等由具体语言决定是否填入）。
- `sourceKind?: string`

```lua
local ledger = {
    name = "billing",
    retries = 3,
    open = true
}
```

```text
ValueDecl(
  binding=Name("ledger"),
  initializer=ObjectLiteral(entries=[
    ObjectProperty(form="property", key=Name("name"), value=Literal(literalKind="string", text="\"billing\"")),
    ObjectProperty(form="property", key=Name("retries"), value=Literal(literalKind="number", text="3")),
    ObjectProperty(form="property", key=Name("open"), value=Literal(literalKind="boolean", text="true"))
  ])
)
```

PHP/Lua 的数组/表语法同时承载列表和映射；Source IR 先按字面量语法保留，归一化层再区分数组/映射。JavaScript/Python 的对象/字典同理不能只凭节点种类判断语义。

#### `SpreadExpr`

数组/对象/调用参数里的展开或解包表达式。

- `expression: Expr`
- `sourceKind?: string`：`...`、`*`、`**`、`&block` 等原写作法（如果该写法在上下文中作为一个整体表达式保留）。

```python
dispatcher.dispatch(invoice, *retry_delays, **headers)
```

```text
ExprStmt(
  expression=CallExpr(
    callee=MemberExpr(object=Name("dispatcher"), property=Name("dispatch"), operator="."),
    args=[
      CallArg(value=Name("invoice")),
      CallArg(value=SpreadExpr(expression=Name("retry_delays"), sourceKind="*")),
      CallArg(value=SpreadExpr(expression=Name("headers"), sourceKind="**"))
    ]
  )
)
```

#### `UnknownExpr`

表达式层未建模、但语言明确的局部语法。共享层只把它当不透明表达式，不做猜测。

- `syntax: LocalSyntax`

```js
const base = new URL("./invoices", import.meta.url);
```

```text
ValueDecl(
  binding=Name("base"),
  initializer=NewExpr(
    target=Name("URL"),
    args=[
      CallArg(value=Literal(literalKind="string", text="\"./invoices\"")),
      CallArg(value=MemberExpr(
        object=UnknownExpr(syntax=LocalSyntax(js, MetaProperty("import.meta"))),
        property=Name("url"),
        operator="."
      ))
    ]
  )
)
```

`import.meta`、JSX、语言特有的宏调用表达式等，在没有提升为共享节点前都走 `UnknownExpr`；`LocalSyntax.localKind` 说明它其实是哪一种已知语法。

### 3.5 类型表达式 TypeExpr

类型表达式是独立于 value `Expr` 的节点族，只能出现在字段声明为 `TypeExpr` 的位置（类型参数、参数/返回类型、`TypeOperator` 的操作数、`CastExpr.type` 等）。它共用 `Name`/span 基础设施，但使用自己的 kind、算符表和优先级规则。

#### `TypeName`

命名的类型引用。

- `path: Name[]`：限定名的各段；简单类型只有一个 `Name`。分隔符保留在源码间隔/语言局部语法中，不复制名字。
- `typeArguments?: TypeExpr[]`：显式类型实参。
- `sourceKind?: string`

`TypeName` 不区分具体命名类型和类型参数引用；签名/类型声明作用域内的同名类型参数引用，由后续绑定解析关联到对应的 `TypeParam`。生命周期不是普通类型，不写成 `TypeName` 引用；它出现在 `TypeOperator.lifetime` 等引用类型语法中（见 `TypeParam`）。

```rust
type RetryResult = Result<Vec<Invoice>, ParseError>;
```

```text
TypeDecl("RetryResult", typeKind=typeAlias, aliasType=
  TypeName(path=[Name("Result")], typeArguments=[
    TypeName(path=[Name("Vec")], typeArguments=[TypeName(path=[Name("Invoice")])]),
    TypeName(path=[Name("ParseError")])
  ])
)
```

#### `TypeOperator`

类型层的普通一元/二元/后缀运算符；原始算符保留在 `operator`，不做跨语言归一。Rust 的引用和定长数组也复用这个节点。

- `operator: string`：原始算符/关键字（`|`、`&`、`[]`、`?`、`keyof`、`readonly`、`unique`、`*` 等）。
- `form: 'prefix' | 'infix' | 'postfix'`：操作符位置。
- `operands: TypeExpr[]`：操作数，按源码顺序；前缀/后缀一个，二元两个。
- `lifetime?: Name`：可选生命周期标注（如 Rust `&'a T` 的 `'a`）。这是生命周期的名字出现，属于 `Name`，不是普通类型引用；后续按作用域解析到 `TypeParam`。
- `length?: Expr`：固定长度数组/类型构造的 const 长度（如 Rust `[T; N]` 的 `N`）；这是类型位置里的值表达式，不是 `TypeExpr`。
- `sourceKind?: string`

```ts
type ReadonlyLines = readonly InvoiceLine[];
```

```text
TypeDecl("ReadonlyLines", typeKind=typeAlias, aliasType=
  TypeOperator(
    operator="readonly",
    form="prefix",
    operands=[
      TypeOperator(
        operator="[]",
        form="postfix",
        operands=[TypeName(path=[Name("InvoiceLine")])]
      )
    ]
  )
)
```

Rust 类型片段（完整 `FuncDecl` 见 `TypeParam`）：

```rust
&'a [u8]
[T; N]
```

```text
TypeOperator(
  operator="&",
  form="prefix",
  lifetime=Name("'a"),
  operands=[
    TypeOperator(
      operator="[]",
      form="postfix",
      operands=[TypeName("u8")]
    )
  ]
)
TypeOperator(
  operator="[]",
  form="postfix",
  operands=[TypeName("T")],
  length=Name("N")
)
```

同一个 `operator` 在不同语言/上下文可以有不同语义（例如 `*` 是 C++ 指针类型还是 Kotlin 星投影，`|` 是联合还是其他），由语言类型层按节点和上下文处理；真正的归一化在后续层。

`lifetime`、`length` 是可选语法字段，只用于支持相应语法的类型运算符；它们是子节点，不是指向声明节点的指针，不会破坏无环树约束。当前 `TypeName.typeArguments` 仍然是 `TypeExpr[]`；如果以后要表达 `Cow<'a, str>`、`Foo<N>` 这种把生命周期或 const 参数放在具名类型实参里的语法，需要再扩展类型实参的表示形式（见第 6 节开放项）。

#### `TypeLiteral`

字面量类型。

- `literal: Literal`：共享的字面量节点；字面量文本和 span 只保存一份。

```ts
type InvoiceStatus = "open" | "settled";
```

```text
TypeDecl("InvoiceStatus", typeKind=typeAlias, aliasType=
  TypeOperator(operator="|", form="infix", operands=[
    TypeLiteral(literal=Literal(literalKind="string", text="\"open\"")),
    TypeLiteral(literal=Literal(literalKind="string", text="\"settled\""))
  ])
)
```

#### `TypeFunction`

函数类型（值函数的类型，不是函数声明）。

- `typeParams?: TypeParam[]`
- `params: Param[]`
- `returns: TypeExpr[]`
- `receiver?: TypeExpr`：接收者函数类型（如 Kotlin `Invoice.() -> Unit`）。
- `modifiers?: string[]`：`suspend`、`async` 等原始类型修饰。
- `sourceKind?: string`

```ts
type RetryHandler = (invoice: Invoice, attempt: number) => Promise<Receipt>;
```

```text
TypeDecl("RetryHandler", typeKind=typeAlias, aliasType=
  TypeFunction(
    params=[
      Param("invoice", type=TypeName(path=[Name("Invoice")])),
      Param("attempt", type=TypeName(path=[Name("number")]))
    ],
    returns=[TypeName(path=[Name("Promise")], typeArguments=[
      TypeName(path=[Name("Receipt")])
    ])]
  )
)
```

C 的函数指针声明符、Go 的 `func(...)`、Rust 的 `fn(...)` 也构造 `TypeFunction`；函数名/括号分组属于声明符语法，不改变类型节点结构。

#### `TypeTuple`

元组类型。

- `elements: TypeTupleElement[]`

```ts
type SettlementResult = [receipt: Receipt, retriesLeft: number];
```

```text
TypeDecl("SettlementResult", typeKind=typeAlias, aliasType=
  TypeTuple(elements=[
    TypeTupleElement(label=Name("receipt"), type=TypeName(path=[Name("Receipt")])),
    TypeTupleElement(label=Name("retriesLeft"), type=TypeName(path=[Name("number")]))
  ])
)
```

#### `TypeObject`

匿名对象/结构类型。

- `members: TypeMember[]`

```ts
type RetryPolicyView = {
  retry: boolean;
  nextDelay(attempt: number): number;
};
```

```text
TypeDecl("RetryPolicyView", typeKind=typeAlias, aliasType=
  TypeObject(members=[
    TypeMember(form="property", name=Name("retry"), type=TypeName(path=[Name("boolean")])),
    TypeMember(form="method", name=Name("nextDelay"),
      params=[Param("attempt", type=TypeName(path=[Name("number")]))],
      returns=[TypeName(path=[Name("number")])])
  ])
)
```

具名的类型成员声明（如 TypeScript interface 的成员）放在 `TypeDecl.members` 的 `TypeMember` 中；匿名对象字面量类型放在本节点。

#### `TypeConditional`

条件类型（例如 TypeScript 的 `T extends U ? X : Y`）。

- `check: TypeExpr`：被检查的类型。
- `extendsType: TypeExpr`：约束/测试类型。
- `trueType: TypeExpr`
- `falseType: TypeExpr`
- `inferParams?: TypeParam[]`：由 `infer` 引入、在 true 分支有效的类型参数；span/作用域由语言 lowering 维持。
- `sourceKind?: string`

```ts
type Unwrap<T> = T extends Promise<infer U> ? U : T;
```

```text
TypeDecl("Unwrap", typeKind=typeAlias, typeParams=[TypeParam("T")], aliasType=
  TypeConditional(
    check=TypeName(path=[Name("T")]),
    extendsType=TypeName(path=[Name("Promise")], typeArguments=[TypeName(path=[Name("U")])]),
    trueType=TypeName(path=[Name("U")]),
    falseType=TypeName(path=[Name("T")]),
    inferParams=[TypeParam("U")]
  )
)
```

`extendsType` 中的 `U` 在这个局部表示中未绑定到具体声明；`inferParams` 保留由 `infer` 引入的绑定及其作用域。若后续实现不需要类型层求值，也应保留这种结构，不能压成普通表达式。

#### `TypeMapped`

映射类型。

- `parameter: Name`：绑定变量，如 `K`。
- `sourceType: TypeExpr`：迭代/键的来源类型（如 `keyof T`）。
- `valueType: TypeExpr`：映射后的值类型。
- `optionalModifier?: string`：`+`、`-`、缺省等原始可选修饰。
- `readonlyModifier?: string`：`+`、`-`、缺省等原始只读修饰。
- `nameType?: TypeExpr`：`as` 重映射后的键类型；没有则省略。
- `sourceKind?: string`

```ts
type FlagMap<T> = {
  [K in keyof T]: boolean;
};
```

```text
TypeDecl("FlagMap", typeKind=typeAlias, typeParams=[TypeParam("T")], aliasType=
  TypeMapped(
    parameter=Name("K"),
    sourceType=TypeOperator(operator="keyof", form="prefix", operands=[
      TypeName(path=[Name("T")])
    ]),
    valueType=TypeName(path=[Name("boolean")])
  )
)
```

#### `TypeQuery`

类型位置的值查询（例如 TypeScript 的 `typeof value`）。

- `keyword: string`：原始关键字/运算符（当前典型为 `typeof`）。
- `operand: Expr`：被查询的值表达式（`Name`、`MemberExpr` 等）。
- `sourceKind?: string`

```ts
type InvoiceKey = keyof typeof defaultInvoice;
```

```text
TypeDecl("InvoiceKey", typeKind=typeAlias, aliasType=
  TypeOperator(operator="keyof", form="prefix", operands=[
    TypeQuery(keyword="typeof", operand=Name("defaultInvoice"))
  ])
)
```

`typeof` 在值位置是一元表达式，在类型位置是类型查询；两者属于不同 domain，节点也不同。

#### `TypePredicate`

返回类型谓词（如 TypeScript 的 `invoice is SettledInvoice`）。

- `parameter: Name`：被测试的参数名。
- `type: TypeExpr`：目标类型。
- `asserts?: boolean`：是否为 `asserts x is T`。
- `sourceKind?: string`

```ts
function isSettled(invoice: Invoice): invoice is SettledInvoice {
    return invoice.settled;
}
```

```text
FuncDecl("isSettled", role=function,
  params=[Param("invoice", type=TypeName(path=[Name("Invoice")]))],
  returns=[TypePredicate(parameter=Name("invoice"), type=TypeName(path=[Name("SettledInvoice")]))],
  body=Block([...]))
```

#### `UnknownType`

类型层未建模、但语法明确的局部类型语法。

- `syntax: LocalSyntax`

```cpp
decltype(auto) value = compute();
```

```text
ValueDecl(
  binding=Name("value"),
  type=UnknownType(syntax=LocalSyntax(cpp, DecltypeAuto())),
  initializer=CallExpr(callee=Name("compute"), args=[])
)
```

## 4. 归一化层框架（Normalized IR）

> 本节的逐节点字段表仍在细化中。下面先固定归一化层必须满足的语义、树形约束和下降边界。本文用 `Definition`、`Write`、`Call`、`Test`、`Decision`、`YieldEffect`、`SyntheticEntity` 等词描述归一化结果，它们是语义名，**尚不是已经冻结的节点字段表**。后续实现时，每个最终归一化节点仍遵守 `kind`/`id`/`span`、树形、`origin` 和 `ToString` 规则。

### 4.1 来源和树形不变量

- 每个归一化节点都有 `origin: SourceNodeId | SourceNodeId[]`，指向它由哪些 Source IR 节点下降而来；纯合成节点可以只有 `synthetic=true`，但仍应尽可能挂到源节点/源范围。
- 新增实体（合成函数、合成类型、隐藏变量等）用 `synthetic` 标记，并保存捕获/可见性信息；不要让合成名字无条件出现在用户可见的引用列表中。
- 归一化层的子字段同样是拥有关系，形成无环树。`origin` 是跨层非拥有引用，不是树边；仍不存 `parent`、反向引用和反向索引。
- 归一化节点同样实现 `ToString`；默认省略的元信息包括 `origin`、`synthetic` 和 ID/span。
- 无法安全归一化的语法必须保留 Source IR 的 `Unknown*`/局部语法，并标记不确定性；不能为了“干净”而丢掉源码信息。

### 4.2 绑定、定义与写入

- Source IR 保留名字出现；归一化层用绑定/作用域规则决定每次出现是定义、读取、写入，还是参数/捕获/成员。
- 归一化结果至少需要能表达：定义（含初始化器、初始化类别、所在作用域/所有者）、赋值/更新、参数绑定、闭包捕获、以及名字到候选绑定的关联。
- **声明和初始化不默认拆成两个无语义关系的事件**：使用带可选初始化器的定义，并保留初始化形式（C++ 构造初始化、赋值初始化等差别）。源码中显式的声明语法继续保留。
- 局部/全局/成员/捕获是作用域或所有者信息，不必各自造一个同名语法节点。Python 的 `global`/`nonlocal` 这类指令在 Source IR 保留原语句，在归一化层只改变绑定目标，不产生运行时普通语句。
- 多重赋值和 destructuring 先让右侧整体求值一次，再按并行目标执行定义/写入；不能把 `a, b = b, a` 或 `{x, y} = getPair()` 朴素地拆成顺序读写。C# `out`、Go 多返回值等由语言层表达并行结果。

### 4.3 属性、扩展与调用

- 具有属性语法的语言可在 Source IR 保留 `PropertyDecl`；归一化结果为属性访问语义。读属性转 getter 调用，写属性转 setter 调用；只读、可见性、自动属性等语义以语义标记保留。Source IR 的 `PropertyDecl` 和 getter/setter 仍用于类图、文档和原代码定位。
- Python `@property`、Ruby `attr_accessor` 这类语法可以在语言层归一为相同的属性/访问器语义，但必须保留原始 `FuncDecl`/调用和注解的来源。
- 扩展方法、扩展属性、trait/impl 成员和 mixin 贡献的成员：`Call`/成员解析能表达接收者；扩展不自带新的类型身份。`TypeContributionDecl` 保留源码容器，归一化层贡献“有效成员”与实现/继承关系。
- 调用节点至少应能区分普通函数、方法、构造、getter/setter、运算符/索引调用、扩展/接收者调用，以及动态分派/解析候选；候选集或解析目标可以放在派生索引中，不能把其中某一候选当作用户代码的硬事实。
- 不把 `Math.pow` 一类普通函数调用自动改写成幂运算；只有语言定义的运算符映射才做语义算符归一。

### 4.4 模式、决策和结构化控制

- Pattern 仍是局部语法；归一化层得到的是测试、条件定义/绑定和分支，而不是共享 Pattern 节点树。
- `switch`/`match`/`when` 按能力统一，不按语言关键字统一：`Decision` 可以有无 subject 的条件测试，case 测试分值/条件/类型/模式等能力，支持 guard、fallthrough、穷尽性和结果值。`if/else` 链仍是条件控制；`try` 和 `select` 不强行变成 `Decision`。
- 值位置的控制流表达式与语句位置的控制流共享结构化控制节点，用结果位置表达值；不为了“表达式”再造一套 `goto`，也不把 `throw` 塞进 `ConditionalExpr`。
- `&&`、`||`、`??`、`?.`、模式测试等有短路/延迟求值语义的构造，归一化时必须保留条件和求值顺序；CFG 从结构化控制派生，反转索引不在节点里。
- 异常处理保留 try/catch/finally/else、过滤器与资源清理顺序；throw/return/break/continue 是 abrupt 行为，不伪装成普通表达式结果。

### 4.5 `yield` 与 `await`

`yield` 按所在函数和语义分类，不能只看关键字：

- 生成器的值产出/挂起；
- 委托产出（`yield*`、`yield from`）；
- 生成器结束/返回（生成器内 `return` 或 `yield break`）；
- Ruby `yield` 是调用隐式 block，不是生成器的 `yield`；
- Java switch 的 `yield` 是 switch 表达式的结果；
- Scala comprehension 的 `yield` 是 comprehension 结果；
- Kotlin/Lua 的 `yield` 是库调用。

`await` 是独立的等待语义，不与 `yield` 合并。

### 4.6 匿名实体和合成节点

- 匿名的函数/类/对象在需要做引用、调用图或图分析时可以提升成合成实体；保存原始 span、`origin`、捕获/自由变量、可见性/生命周期等。
- 合成实体要有稳定 ID 和明确的所有者；类型/调用图分析需要时，合成名字只在内部使用，用户可见 `ref[]` 不暴露合成名字，除非该语义本来就是用户可引用的。
- 不要看到对象字面量就一律提升成类/实体；按语言语义和功能需求决定。对象字面量首先属于其表达式位置。

### 4.7 修饰符、注解、类型与算符

- Source IR 保留原始修饰符和注解；归一化层解析为语义标记。未知修饰、无法确认的作用域/可见性/静态性保留原文和不确定性。
- 注解/装饰器/特性不是“已执行”的代码；它们可以参与解析和展示，但自动执行语义不能被隐含。`static` 等修饰的含义取决于所在声明/类型以及语言；不能做全局 token 映射。
- 类型层继续使用独立的 `TypeExpr` 语义；算符归一按 domain 进行。同一个 token（如 `^`、`*`、`|`、`?`）在不同语言/类型/value 上下文不能统一猜测；可确认时归一，无法确认时保留候选/原形。
- 类型中可归一的部分（例如联合/交集、可空、数组、函数、条件/映射等）保留来源，方便后续类型分析和显示。

### 4.8 派生模型与索引

- `parent`、符号到引用、调用者、被调用者、CFG 前驱/后继、子类型列表、def-use、SSA 等都不是 IR 节点字段，也不在树里存反向指针。
- 它们在需要时由 Source IR / Normalized IR 构建成独立的派生模型/索引；可以按快照版本缓存，也可以惰性构建。ParentIndex、Symbol/ReferenceModel、BindingModel、CFG、CallGraph、ClassGraph、DefUse 等都属于这一类。
- 节点的结构字段才是树边；归一化节点的 `origin`、解析候选、符号 ID、跨文件引用等都是非拥有引用。`ToString` 只打印结构字段，不依赖派生索引。
- 派生模型可以包含图结构和反向关系；这些图不属于“IR 树”，不能因为派生图有环就认为 IR 有环。分析结果中的“不确定/候选/多目标”也留在派生结果或明确标记中，不用 IR 字段伪装成唯一事实。

## 5. 特殊语法与“下降兼容”示例

“下降兼容”指：一种语言特有的语法，在 Source IR 里可以保留原形，但进入共享分析时必须说明如何下降。结果分三类：

1. **可完整下降**：能确定地变成归一化语义，来源保留；
2. **部分下降**：能确定控制/测试框架，但局部语法、解析或宏展开仍有不确定性；
3. **不下降但可追踪**：只保留 Source IR/局部语法和 span，不猜测语义。

以下例子不是新增的公共节点，而是展示 Source IR 与归一化结果的边界。

### 5.1 Python `nonlocal`：作用域指令

```python
def make_retrier():
    pending = 0
    def retry(invoice):
        nonlocal pending
        pending += 1
        return pending
    return retry
```

Source IR 片段：

```text
FuncDecl("make_retrier", role=function, body=Block([
  ValueDecl(binding=Name("pending"), initializer=Literal(literalKind="number", text="0")),
  FuncDecl("retry", role=function, params=[Param("invoice")], body=Block([
    UnknownStmt(syntax=LocalSyntax(python, NonlocalDirective([Name("pending")]))),
    ExprStmt(expression=AssignExpr(
      target=Name("pending"), operator="+=",
      value=Literal(literalKind="number", text="1")
    )),
    ReturnStmt(values=[Name("pending")])
  ])),
  ReturnStmt(values=[Name("retry")])
]))
```

归一化结果：

- `nonlocal` 语句**不产生普通运行时节点**；它作为作用域指令的来源被保留。
- `retry` 中的 `pending` 写入和读取都绑定到 `make_retrier` 的局部定义；`retry` 捕获这个绑定，捕获关系可用于变量追踪和闭包展示。
- 这个绑定结果不在 Source IR 中预先决定；Source IR 保留 `UnknownStmt`，由归一化阶段的绑定解析得到。

### 5.2 JavaScript 解构声明与解构赋值

```js
const { amount, currency: code } = invoice;
({ amount, currency: code } = refund);
```

Source IR 片段：

```text
DeclStmt(declarations=[
  ValueDecl(
    binding=LocalPattern(js, ObjectBindingPattern(...)),
    initializer=Name("invoice")
  )
])
ExprStmt(expression=AssignExpr(
  target=LocalPattern(js, ObjectAssignmentPattern(...)),
  operator="=",
  value=Name("refund")
))
```

归一化结果：

- 声明：右侧 `invoice` **只求值一次**；然后产生 `amount`、`code` 两个定义，分别对应读取对象字段 `amount`、`currency`。模式里的默认值、剩余属性和省略属性按语言规定的顺序处理。
- 赋值：右侧 `refund` **只求值一次**；然后对已有绑定 `amount`、`code` 写入，不创建同名新定义。是否为隐式全局、是否报错由语言绑定规则决定。
- 源码中 `currency: code` 的两个名字、`{ amount }` 里的一个名字都各自是源 token；模式结构由 JS 局部语法处理。归一化结果只保留测试/提取和定义/写入及其来源。

### 5.3 C# 表达式体属性

```csharp
// inside RetryPolicy
public bool IsRetryable => RetryCount < MaxRetries;
```

Source IR 片段：

```text
PropertyDecl("IsRetryable",
  getter=FuncDecl(role=accessor,
    body=BinaryExpr(operator="<",
      left=MemberExpr(object=ThisExpr(), property=Name("RetryCount"), operator="."),
      right=MemberExpr(object=ThisExpr(), property=Name("MaxRetries"), operator=".")
    )
  )
)
```

归一化结果：

- 属性读 `policy.IsRetryable` 下降为 getter 调用，保留接收者 `policy` 和来源 `MemberExpr`/属性声明；属性写如果没有 setter 则没有写入入口，语言错误由语言层处理。
- 属性元数据（可见性、只读、是否有 getter/setter、源码 `PropertyDecl`）仍用于类图和展示；若 getter 内部读取 `RetryCount`、`MaxRetries`，它们继续按成员访问解析，不能假定这些名字是普通字段。
- Python 的 `@property` 在 Source IR 里通常是 `FuncDecl + Annotation`；归一化层可产生相同的属性读取语义，但保留原函数和注解来源。Ruby `attr_accessor` 是调用；归一化层只有在语言规则允许时才把它当成属性声明。

### 5.4 Rust `match`：模式、守卫和表达式结果

```rust
let receipt = match ledger.next_entry() {
    Some(entry) if entry.amount > limit => post(entry),
    Some(entry) => queue(entry),
    None => Receipt::empty(),
};
```

Source IR 片段：

```text
ValueDecl(binding=Name("receipt"), initializer=
  ControlExpr(control=DecisionStmt(
    sourceKind="match",
    subject=CallExpr(
      callee=MemberExpr(object=Name("ledger"), property=Name("next_entry"), operator="."),
      args=[]
    ),
    cases=[
      Case(
        pattern=LocalPattern(rust, TupleStructPattern("Some", [Name("entry")])),
        guard=BinaryExpr(operator=">",
          left=MemberExpr(object=Name("entry"), property=Name("amount"), operator="."),
          right=Name("limit")),
        body=CallExpr(callee=Name("post"), args=[CallArg(value=Name("entry"))])
      ),
      Case(pattern=LocalPattern(rust, TupleStructPattern("Some", [Name("entry")])),
        body=CallExpr(callee=Name("queue"), args=[CallArg(value=Name("entry"))])),
      Case(pattern=LocalPattern(rust, TupleStructPattern("None", [])),
        body=CallExpr(callee=MemberExpr(object=Name("Receipt"), property=Name("empty"), operator="::"), args=[]))
    ]
  ))
)
```

归一化结果：

- 按源码顺序执行 case 测试。`Some(entry)` 下降为 “匹配 Some + 在成功时定义 `entry`” 的条件测试，不留下共享 Pattern 节点；不同 arm 的 `entry` 是不同源 token，也就是不同的条件定义。
- 守卫在对应模式绑定成功之后、该 arm 的 body 之前执行；守卫失败时继续尝试后面的 case。
- `match` 是值位置的控制表达式；结果最终流入 `receipt`，控制保持结构化，CFG（来自 case 顺序、失败继续、return/throw 等）由后续分析派生。
- 穷尽性检查依赖类型信息和语言规则；未知部分标记不确定，不猜成默认分支。`None` 分支在 Source IR 中使用局部模式，不能因为字面像标识符就当作普通 Name 引用。

### 5.5 Rust `impl` / Swift `extension`：已有类型上的成员贡献

```rust
impl Validatable for Invoice {
    fn validate(&self) -> bool {
        self.total >= 0
    }
}
```

Source IR 片段：

```text
TypeContributionDecl(sourceKind="impl",
  target=TypeName("Invoice"),
  conformances=[Heritage(relation="for", target=TypeName("Validatable"))],
  members=[FuncDecl("validate", role=method,
    receiver=Param("self"),
    returns=[TypeName("bool")],
    body=Block([...]))]
)
```

归一化结果：

- `Invoice` 不产生新的类型身份；`validate` 被加入 `Invoice` 的有效成员集合（或同时归入接口 `Validatable` 的实现成员），关系记录为“实现 Validatable”。
- 形状相似的 Swift `extension Invoice { ... }` 也保留为 `TypeContributionDecl`，`sourceKind="extension"`；其协议关系来自扩展声明中的 `:` 关系。Kotlin/C# 的扩展函数/方法不在 Source IR 里伪装成目标类型的成员声明，而是带 receiver 的函数声明，归一化时将属性访问/调用下降为带接收者的调用。
- 如果后续做类图、调用图或继承分析，贡献成员的来源容器和 span 仍可追溯；这是“显式贡献”，不是把成员擦成全局函数。

### 5.6 C 宏定义：无法安全展开时保留为局部语法

```c
#define RETRY_IF(cond, attempt) \
    do { if (cond) retry(attempt); } while (0)
```

Source IR 片段：

```text
DirectiveDecl(directive="#define", name=Name("RETRY_IF"),
  parameters=LocalSyntax(c, MacroParameters([Name("cond"), Name("attempt")])),
  body=LocalSyntax(c, ...))
```

归一化结果：

- 默认把宏定义保留为 `DirectiveDecl` 和不透明的局部语法；不把参数当普通定义，不把宏体里的 `retry(attempt)` 直接算成某个调用点的调用，也不按 C 的普通语法去执行 `do/while` 结构。
- 使用位置的宏调用保留为 `UnknownExpr`/局部语法并带 span。若语言层提供宏展开规则，展开结果可以作为合成节点加入归一化 IR；这些节点必须标 `synthetic=true` 并保留到宏定义和调用位置的 `origin`。没有可靠展开规则时，相关功能应展示不确定性，而不是猜测。
- 同理，预处理条件、include 路径和宏拼接等不能凭 token 结构猜测；`ImportDecl`/`DirectiveDecl` 保留原语法，归一化层按语言能力决定是否继续。

## 6. 文档状态与开放项

本文是工作稿（v0.1）。以下框架按当前讨论视为稳定约定：

- 两层结构：Source IR 保真，Normalized IR 负责语义统一；
- 无环树形节点、无 parent/反向索引；
- 一个源 token 一个名字节点；
- 所有节点有 `ToString`，且 `ToString` 只是显示视图；
- 类型表达式独立于值表达式；
- Pattern 是局部语法，不是共享 IR 节点族；
- 归一化节点有 `origin`/`synthetic`，派生图独立于 IR。

节点清单和字段仍会随实现调整。当前明确的开放项：

- Normalized IR 的最终逐节点字段表；本文只固定了它的语义边界和关键结果。
- 各语言局部语法的细节；本版用 `LocalSyntax`/`Unknown*` 保留。
- 尚未提升为共享节点的语言特性：如 with/using/defer/select、复杂 lambda 捕获、宏/模板展开、更多类型层特殊语法等。它们目前走局部语法，后续按需求决定是否增加共享节点。
- 修饰符、类型算符、`yield`/`await`/异常等语义标记的具体归一化节点命名与字段。
- `TypeName.typeArguments` 目前是 `TypeExpr[]`；如果以后需要把生命周期或 const 参数作为具名类型的实参（如 `Cow<'a, str>`、`Foo<N>`），需要扩展统一的类型实参表示。当前 `TypeOperator.lifetime`/`length` 只覆盖 `&'a T`、`[T; N]` 这类引用/定长数组语法。
- 表达式位置的 `return`/`break`/`continue` 等 abrupt 形式：目前优先用语句或局部语法表达，是否提升为独立 `Expr` 节点待实现时确认。
- ToString 的省略策略和稳定格式（只要求可读、稳定、非序列化）。

实现任何节点/字段变更时，应同时更新本文对应条目和示例；如果某个能力需要依赖尚未建模的语法，优先保留 Source IR 的局部语法并明确标记不确定性，而不是在共享层猜测。
