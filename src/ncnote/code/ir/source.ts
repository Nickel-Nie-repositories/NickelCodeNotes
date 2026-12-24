/**
 * Core IR：Source IR 的语义 AST 结构。
 *
 * 这是新语法层的输出结构；旧的 `AstNode` 仍保留用于迁移期。
 * 每个节点都有 kind、id、span，子节点字段是拥有关系，不存 parent 或反向索引。
 * Source IR 保存源码形式，不在语法层决定绑定和归一化语义。
 */

export interface SourceSpan {
  /** 相对本次 parse 的 source 的 0-based UTF-16 偏移 */
  start: number;
  end: number;
}

export type SourceNodeId = string;

export interface SourceNodeBase {
  id: SourceNodeId;
  span: SourceSpan;
}

/** 语言私有局部语法；共享层只通过语言提供的 lowering/visitor 使用。 */
export interface LocalSyntax extends SourceNodeBase {
  kind: 'LocalSyntax';
  language: string;
  localKind: string;
  [field: string]: unknown;
}

/** 局部 Pattern 是局部语法的一种用途，不是公共 Pattern 节点族。 */
export type LocalPattern = LocalSyntax;

export interface SourceFile extends SourceNodeBase {
  kind: 'SourceFile';
  languageId: string;
  items: (Decl | Stmt)[];
}

/** 一个标识符/名字类 token 的唯一出现节点。 */
export interface Name extends SourceNodeBase {
  kind: 'Name';
  text: string;
}

export interface PatternCondition extends SourceNodeBase {
  kind: 'PatternCondition';
  pattern: LocalPattern;
  value: Expr;
  sourceKind?: string;
}

export interface Annotation extends SourceNodeBase {
  kind: 'Annotation';
  expression: Expr | LocalSyntax;
  sourceKind?: string;
}

export interface Param extends SourceNodeBase {
  kind: 'Param';
  binding?: Name | LocalPattern;
  type?: TypeExpr;
  default?: Expr;
  variadic?: boolean;
  label?: Name;
  modifiers?: string[];
  annotations?: Annotation[];
}

export interface TypeParam extends SourceNodeBase {
  kind: 'TypeParam';
  name: Name;
  variance?: string;
  bounds?: TypeExpr[];
  default?: TypeExpr;
  isConst?: boolean;
  isLifetime?: boolean;
  type?: TypeExpr;
  modifiers?: string[];
}

export interface Heritage extends SourceNodeBase {
  kind: 'Heritage';
  relation: string;
  target: TypeExpr;
  modifiers?: string[];
}

export interface ImportBinding extends SourceNodeBase {
  kind: 'ImportBinding';
  local?: Name;
  imported?: Name;
  form: string;
  sourceKind?: string;
}

export interface ExportBinding extends SourceNodeBase {
  kind: 'ExportBinding';
  local: Name;
  exported?: Name;
  form: string;
}

export interface CallArg extends SourceNodeBase {
  kind: 'CallArg';
  value: Expr;
  name?: Name;
  mode?: string;
  sourceKind?: string;
}

export interface ObjectProperty extends SourceNodeBase {
  kind: 'ObjectProperty';
  key?: Name | Expr;
  value: Expr;
  form: string;
  shorthand?: boolean;
  computed?: boolean;
  sourceKind?: string;
}

export interface Case extends SourceNodeBase {
  kind: 'Case';
  labels?: Expr[];
  pattern?: LocalPattern;
  condition?: Expr;
  isDefault?: boolean;
  guard?: Expr;
  body: Block | Expr;
  fallthrough?: boolean;
  sourceKind?: string;
}

export interface CatchClause extends SourceNodeBase {
  kind: 'CatchClause';
  binding?: Name | LocalPattern;
  types?: TypeExpr[];
  guard?: Expr;
  body: Block;
  sourceKind?: string;
}

export interface TypeMember extends SourceNodeBase {
  kind: 'TypeMember';
  name?: Name | Expr;
  form: string;
  type?: TypeExpr;
  params?: Param[];
  returns?: TypeExpr[];
  optional?: boolean;
  readonly?: boolean;
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface TypeTupleElement extends SourceNodeBase {
  kind: 'TypeTupleElement';
  label?: Name;
  type: TypeExpr;
  optional?: boolean;
  variadic?: boolean;
  sourceKind?: string;
}

// ---------------------------------------------------------------------------
// 声明 Decl
// ---------------------------------------------------------------------------

export interface NamespaceDecl extends SourceNodeBase {
  kind: 'NamespaceDecl';
  name?: Name[];
  body?: (Decl | Stmt)[];
  modifiers?: string[];
  sourceKind?: string;
}

export interface TypeDecl extends SourceNodeBase {
  kind: 'TypeDecl';
  name?: Name;
  typeKind: string;
  sourceKind?: string;
  typeParams?: TypeParam[];
  bases?: Heritage[];
  members?: (Decl | TypeMember)[];
  aliasType?: TypeExpr;
  params?: Param[];
  modifiers?: string[];
  annotations?: Annotation[];
}

export interface FuncDecl extends SourceNodeBase {
  kind: 'FuncDecl';
  name?: Name;
  role: string;
  receiver?: Param;
  typeParams?: TypeParam[];
  params: Param[];
  returns: TypeExpr[];
  throws?: TypeExpr[];
  body?: Block | Expr;
  modifiers?: string[];
  annotations?: Annotation[];
}

export interface ValueDecl extends SourceNodeBase {
  kind: 'ValueDecl';
  binding: Name | LocalPattern;
  type?: TypeExpr;
  initializer?: Expr;
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface PropertyDecl extends SourceNodeBase {
  kind: 'PropertyDecl';
  name: Name | Expr;
  type?: TypeExpr;
  getter?: FuncDecl;
  setter?: FuncDecl;
  initializer?: Expr;
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface EventDecl extends SourceNodeBase {
  kind: 'EventDecl';
  name: Name;
  type?: TypeExpr;
  adder?: FuncDecl;
  remover?: FuncDecl;
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface EnumMemberDecl extends SourceNodeBase {
  kind: 'EnumMemberDecl';
  name: Name;
  value?: Expr;
  args?: Expr[];
  params?: Param[];
  members?: Decl[];
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface ImportDecl extends SourceNodeBase {
  kind: 'ImportDecl';
  sourceKind: string;
  specifier?: string;
  bindings?: ImportBinding[];
  modifiers?: string[];
}

export interface ExportDecl extends SourceNodeBase {
  kind: 'ExportDecl';
  sourceKind?: string;
  form?: string;
  bindings?: ExportBinding[];
  specifier?: string;
  modifiers?: string[];
}

export interface DirectiveDecl extends SourceNodeBase {
  kind: 'DirectiveDecl';
  directive: string;
  name?: Name;
  parameters?: LocalSyntax;
  body?: LocalSyntax;
  sourceKind?: string;
}

export interface TypeContributionDecl extends SourceNodeBase {
  kind: 'TypeContributionDecl';
  sourceKind: string;
  target: TypeExpr;
  conformances?: Heritage[];
  members: Decl[];
  modifiers?: string[];
  annotations?: Annotation[];
}

export interface UnknownDecl extends SourceNodeBase {
  kind: 'UnknownDecl';
  syntax: LocalSyntax;
}

// ---------------------------------------------------------------------------
// 语句 Stmt
// ---------------------------------------------------------------------------

export interface Block extends SourceNodeBase {
  kind: 'Block';
  statements: Statement[];
  sourceKind?: string;
}

export interface DeclStmt extends SourceNodeBase {
  kind: 'DeclStmt';
  declarations: Decl[];
}

export interface ExprStmt extends SourceNodeBase {
  kind: 'ExprStmt';
  expression: Expr;
  tail?: boolean;
}

export interface IfStmt extends SourceNodeBase {
  kind: 'IfStmt';
  init?: Statement;
  condition: Expr | PatternCondition;
  then: Statement;
  else?: Statement;
  sourceKind?: string;
}

export interface LoopStmt extends SourceNodeBase {
  kind: 'LoopStmt';
  sourceKind: string;
  init?: Statement;
  condition?: Expr | PatternCondition;
  conditionPosition?: 'before' | 'after';
  update?: Statement;
  binding?: Name | LocalPattern;
  iterable?: Expr;
  body: Block;
  else?: Block;
  modifiers?: string[];
}

export interface DecisionStmt extends SourceNodeBase {
  kind: 'DecisionStmt';
  subject?: Expr;
  cases: Case[];
  sourceKind?: string;
}

export interface TryStmt extends SourceNodeBase {
  kind: 'TryStmt';
  body: Block;
  catches: CatchClause[];
  finally?: Block;
  else?: Block;
  resources?: Statement[];
  sourceKind?: string;
}

export interface ReturnStmt extends SourceNodeBase {
  kind: 'ReturnStmt';
  values: Expr[];
  label?: Name;
  sourceKind?: string;
}

export interface ThrowStmt extends SourceNodeBase {
  kind: 'ThrowStmt';
  value?: Expr;
  cause?: Expr;
  sourceKind?: string;
}

export interface BreakStmt extends SourceNodeBase {
  kind: 'BreakStmt';
  label?: Name;
  level?: number;
  value?: Expr;
  sourceKind?: string;
}

export interface ContinueStmt extends SourceNodeBase {
  kind: 'ContinueStmt';
  label?: Name;
  level?: number;
  sourceKind?: string;
}

export interface GotoStmt extends SourceNodeBase {
  kind: 'GotoStmt';
  target?: Name;
  targetKind?: string;
  caseValue?: Expr;
  sourceKind?: string;
}

export interface LabeledStmt extends SourceNodeBase {
  kind: 'LabeledStmt';
  label: Name;
  body: Statement;
  sourceKind?: string;
}

export interface EmptyStmt extends SourceNodeBase {
  kind: 'EmptyStmt';
  sourceKind?: string;
}

export interface UnknownStmt extends SourceNodeBase {
  kind: 'UnknownStmt';
  syntax: LocalSyntax;
}

// ---------------------------------------------------------------------------
// 表达式 Expr
// ---------------------------------------------------------------------------

export interface ThisExpr extends SourceNodeBase {
  kind: 'ThisExpr';
  qualifier?: Name | TypeExpr;
  sourceKind?: string;
}

export interface SuperExpr extends SourceNodeBase {
  kind: 'SuperExpr';
  qualifier?: Name | TypeExpr;
  sourceKind?: string;
}

export interface Literal extends SourceNodeBase {
  kind: 'Literal';
  literalKind: string;
  text: string;
  value?: string | number | boolean | null;
  sourceKind?: string;
}

export interface TemplateString extends SourceNodeBase {
  kind: 'TemplateString';
  quasis: string[];
  expressions: Expr[];
  tag?: Expr;
  sourceKind?: string;
}

export interface MemberExpr extends SourceNodeBase {
  kind: 'MemberExpr';
  object: Expr;
  property: Name;
  operator: string;
  optional?: boolean;
  sourceKind?: string;
}

export interface CallExpr extends SourceNodeBase {
  kind: 'CallExpr';
  callee: Expr;
  typeArguments?: TypeExpr[];
  args: CallArg[];
  optional?: boolean;
  sourceKind?: string;
}

export interface NewExpr extends SourceNodeBase {
  kind: 'NewExpr';
  target?: Expr | TypeExpr;
  typeArguments?: TypeExpr[];
  args: CallArg[];
  initializer?: Expr | LocalSyntax;
  sourceKind?: string;
}

export interface IndexExpr extends SourceNodeBase {
  kind: 'IndexExpr';
  object: Expr;
  index?: Expr;
  slice?: LocalSyntax;
  sourceKind?: string;
}

export interface UnaryExpr extends SourceNodeBase {
  kind: 'UnaryExpr';
  operator: string;
  position: 'prefix' | 'postfix';
  operand: Expr;
  sourceKind?: string;
}

export interface BinaryExpr extends SourceNodeBase {
  kind: 'BinaryExpr';
  operator: string;
  left: Expr;
  right: Expr;
  sourceKind?: string;
}

export interface AssignExpr extends SourceNodeBase {
  kind: 'AssignExpr';
  target: Expr | LocalPattern;
  operator: string;
  value: Expr;
  sourceKind?: string;
}

export interface ConditionalExpr extends SourceNodeBase {
  kind: 'ConditionalExpr';
  condition: Expr;
  then: Expr;
  else: Expr;
  sourceKind?: string;
}

export interface ControlExpr extends SourceNodeBase {
  kind: 'ControlExpr';
  control: Statement;
  sourceKind?: string;
}

export interface ThrowExpr extends SourceNodeBase {
  kind: 'ThrowExpr';
  value?: Expr;
  cause?: Expr;
  sourceKind?: string;
}

export interface CastExpr extends SourceNodeBase {
  kind: 'CastExpr';
  expression: Expr;
  type: TypeExpr;
  form: string;
  sourceKind?: string;
}

export interface TypeTestExpr extends SourceNodeBase {
  kind: 'TypeTestExpr';
  expression: Expr;
  target: TypeExpr | Expr | LocalPattern;
  negated?: boolean;
  sourceKind?: string;
}

export interface AwaitExpr extends SourceNodeBase {
  kind: 'AwaitExpr';
  expression: Expr;
  sourceKind?: string;
}

export interface YieldExpr extends SourceNodeBase {
  kind: 'YieldExpr';
  mode: string;
  value?: Expr;
  sourceKind?: string;
}

export interface LambdaExpr extends SourceNodeBase {
  kind: 'LambdaExpr';
  params: Param[];
  typeParams?: TypeParam[];
  returns?: TypeExpr[];
  body: Block | Expr;
  captures?: LocalSyntax;
  modifiers?: string[];
  annotations?: Annotation[];
  sourceKind?: string;
}

export interface ArrayLiteral extends SourceNodeBase {
  kind: 'ArrayLiteral';
  items: (Expr | null)[];
  type?: TypeExpr;
  sourceKind?: string;
}

export interface ObjectLiteral extends SourceNodeBase {
  kind: 'ObjectLiteral';
  entries: (ObjectProperty | SpreadExpr)[];
  type?: TypeExpr;
  sourceKind?: string;
}

export interface SpreadExpr extends SourceNodeBase {
  kind: 'SpreadExpr';
  expression: Expr;
  sourceKind?: string;
}

export interface UnknownExpr extends SourceNodeBase {
  kind: 'UnknownExpr';
  syntax: LocalSyntax;
}

// ---------------------------------------------------------------------------
// 类型表达式 TypeExpr
// ---------------------------------------------------------------------------

export interface TypeName extends SourceNodeBase {
  kind: 'TypeName';
  path: Name[];
  typeArguments?: TypeExpr[];
  sourceKind?: string;
}

export interface TypeOperator extends SourceNodeBase {
  kind: 'TypeOperator';
  operator: string;
  form: 'prefix' | 'infix' | 'postfix';
  operands: TypeExpr[];
  lifetime?: Name;
  length?: Expr;
  sourceKind?: string;
}

export interface TypeLiteral extends SourceNodeBase {
  kind: 'TypeLiteral';
  literal: Literal;
}

export interface TypeFunction extends SourceNodeBase {
  kind: 'TypeFunction';
  typeParams?: TypeParam[];
  params: Param[];
  returns: TypeExpr[];
  receiver?: TypeExpr;
  modifiers?: string[];
  sourceKind?: string;
}

export interface TypeTuple extends SourceNodeBase {
  kind: 'TypeTuple';
  elements: TypeTupleElement[];
}

export interface TypeObject extends SourceNodeBase {
  kind: 'TypeObject';
  members: TypeMember[];
}

export interface TypeConditional extends SourceNodeBase {
  kind: 'TypeConditional';
  check: TypeExpr;
  extendsType: TypeExpr;
  trueType: TypeExpr;
  falseType: TypeExpr;
  inferParams?: TypeParam[];
  sourceKind?: string;
}

export interface TypeMapped extends SourceNodeBase {
  kind: 'TypeMapped';
  parameter: Name;
  sourceType: TypeExpr;
  valueType: TypeExpr;
  optionalModifier?: string;
  readonlyModifier?: string;
  nameType?: TypeExpr;
  sourceKind?: string;
}

export interface TypeQuery extends SourceNodeBase {
  kind: 'TypeQuery';
  keyword: string;
  operand: Expr;
  sourceKind?: string;
}

export interface TypePredicate extends SourceNodeBase {
  kind: 'TypePredicate';
  parameter: Name;
  type: TypeExpr;
  asserts?: boolean;
  sourceKind?: string;
}

export interface UnknownType extends SourceNodeBase {
  kind: 'UnknownType';
  syntax: LocalSyntax;
}

// ---------------------------------------------------------------------------
// 联合类型
// ---------------------------------------------------------------------------

export type Decl =
  | NamespaceDecl
  | TypeDecl
  | FuncDecl
  | ValueDecl
  | PropertyDecl
  | EventDecl
  | EnumMemberDecl
  | ImportDecl
  | ExportDecl
  | DirectiveDecl
  | TypeContributionDecl
  | UnknownDecl;

export type Stmt =
  | Block
  | DeclStmt
  | ExprStmt
  | IfStmt
  | LoopStmt
  | DecisionStmt
  | TryStmt
  | ReturnStmt
  | ThrowStmt
  | BreakStmt
  | ContinueStmt
  | GotoStmt
  | LabeledStmt
  | EmptyStmt
  | UnknownStmt;

export type Statement = Stmt;

export type Expr =
  | Name
  | ThisExpr
  | SuperExpr
  | Literal
  | TemplateString
  | MemberExpr
  | CallExpr
  | NewExpr
  | IndexExpr
  | UnaryExpr
  | BinaryExpr
  | AssignExpr
  | ConditionalExpr
  | ControlExpr
  | ThrowExpr
  | CastExpr
  | TypeTestExpr
  | AwaitExpr
  | YieldExpr
  | LambdaExpr
  | ArrayLiteral
  | ObjectLiteral
  | SpreadExpr
  | UnknownExpr;

export type TypeExpr =
  | TypeName
  | TypeOperator
  | TypeLiteral
  | TypeFunction
  | TypeTuple
  | TypeObject
  | TypeConditional
  | TypeMapped
  | TypeQuery
  | TypePredicate
  | UnknownType;

/** 共享 Source IR 节点联合类型；LocalSyntax 由语言私有结构承载，不在这里。 */
export type SourceNode =
  | SourceFile
  | Name
  | PatternCondition
  | Annotation
  | Param
  | TypeParam
  | Heritage
  | ImportBinding
  | ExportBinding
  | CallArg
  | ObjectProperty
  | Case
  | CatchClause
  | TypeMember
  | TypeTupleElement
  | Decl
  | Stmt
  | Expr
  | TypeExpr;

export type SourceNodeKind = SourceNode['kind'];

/** 语法层对外的 Source IR 根。 */
export type SourceIR = SourceFile;
