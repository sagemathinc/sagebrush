// Python AST.  Field names follow CPython's `ast` module where practical.
// Every node records the 1-based source line used for tracebacks.

export type Expr =
  // (alt: a reactive notebook's, src/dataflow.ts: read in a class's body, the global's name when the class hasn't bound id)
  // (sage: read in code written in Sage, one of src/frontend.ts SAGE_FORMS)
  | { k: "Name"; line: number; id: string; alt?: string; sage?: true }
  | { k: "Const"; line: number; value: Constant }
  | { k: "FString"; line: number; parts: FPart[] }
  // (sage: which operand's int is one of Sage's Integers, 1 the left, 2 the right, 3 both; sage-invert.ts)
  | { k: "BinOp"; line: number; op: string; left: Expr; right: Expr; sage?: 1 | 2 | 3 }
  | { k: "UnaryOp"; line: number; op: string; operand: Expr }
  | { k: "BoolOp"; line: number; op: "and" | "or"; values: Expr[] }
  | { k: "Compare"; line: number; left: Expr; ops: string[]; comparators: Expr[] }
  | { k: "IfExp"; line: number; test: Expr; body: Expr; orelse: Expr }
  | { k: "Call"; line: number; func: Expr; args: Expr[]; keywords: Keyword[]; future?: number }
  | { k: "Attribute"; line: number; value: Expr; attr: string; sage?: true }
  | { k: "Subscript"; line: number; value: Expr; index: Expr }
  | { k: "Slice"; line: number; lower: Expr | null; upper: Expr | null; step: Expr | null }
  | { k: "List"; line: number; elts: Expr[] }
  | { k: "Tuple"; line: number; elts: Expr[] }
  | { k: "Set"; line: number; elts: Expr[] }
  | { k: "Dict"; line: number; keys: (Expr | null)[]; values: Expr[] }
  | { k: "Comp"; line: number; kind: "list" | "set" | "gen" | "dict"; elt: Expr; value: Expr | null; generators: Comprehension[] }
  | { k: "Lambda"; line: number; args: Params; body: Expr }
  | { k: "Starred"; line: number; value: Expr }
  | { k: "Yield"; line: number; value: Expr | null }
  | { k: "Await"; line: number; value: Expr }
  | { k: "YieldFrom"; line: number; value: Expr }
  | { k: "NamedExpr"; line: number; target: string; value: Expr }
  // a runtime operation the front end lowers to (match's, async for/with's):
  // R.$i[name], called with args, or its value when args is null; no Python
  // name, so no user binding can replace it
  | { k: "Intrinsic"; line: number; name: string; args: Expr[] | null };

export type Constant =
  | { t: "int"; v: bigint }
  | { t: "float"; v: number }
  | { t: "complex"; v: number }
  | { t: "str"; v: string }
  | { t: "bytes"; v: number[] }
  | { t: "bool"; v: boolean }
  | { t: "None" }
  | { t: "Ellipsis" };

export type FPart = string | { expr: Expr; conv: string | null; spec: FPart[] | null; text: string };

export interface Keyword {
  arg: string | null; // null for **mapping
  value: Expr;
}

export interface Comprehension {
  target: Expr;
  iter: Expr;
  ifs: Expr[];
}

export interface Param {
  name: string;
  default: Expr | null;
}

export interface Params {
  posonly: number; // the first `posonly` entries of `args` are positional-only
  args: Param[];
  vararg: string | null;
  kwonly: Param[];
  kwarg: string | null;
}

// (PEP 695) one of a generic's type parameters: T, *Ts or **P, with a bound
// (or a tuple of constraints, a TypeVar's only) and a default, each
// evaluated lazily in an annotation scope of its own (src/scope.ts); a
// TypeVarTuple's default may be starred (*Ts = *tuple[int]): its one item
export interface TypeParam {
  line: number;
  kind: "TypeVar" | "TypeVarTuple" | "ParamSpec";
  name: string; // its __name__, the source's
  bind: string; // the name it binds, mangled in a class
  bound: Expr | null;
  default: Expr | null;
}

export interface ExceptHandler {
  line: number;
  type: Expr | null;
  name: string | null;
  body: Stmt[];
}

export interface Alias {
  name: string; // dotted
  asname: string | null;
  sage?: true; // (imported by another name in code written in Sage, one of src/frontend.ts SAGE_FORMS)
}

export type Stmt =
  | { k: "Expr"; line: number; value: Expr; silent?: boolean }
  | { k: "Assign"; doc?: true; line: number; targets: Expr[]; value: Expr }
  | { k: "AugAssign"; line: number; target: Expr; op: string; value: Expr; sage?: 1 | 2 | 3 }
  // (simple: the target is a name, not in parentheses: only then is the
  // name annotated, and bound in a function by a bare annotation)
  // (stringized: under `from __future__ import annotations`, the annotation
  // a str constant, its source as ast_unparse writes it)
  | { k: "AnnAssign"; line: number; target: Expr; value: Expr | null; simple: boolean; annotation: Expr; stringized?: boolean }
  | { k: "Return"; line: number; value: Expr | null }
  | { k: "If"; line: number; test: Expr; body: Stmt[]; orelse: Stmt[] }
  | { k: "While"; line: number; test: Expr; body: Stmt[]; orelse: Stmt[] }
  | { k: "For"; line: number; target: Expr; iter: Expr; body: Stmt[]; orelse: Stmt[] }
  | { k: "Break"; line: number }
  | { k: "Continue"; line: number }
  | { k: "Pass"; line: number }
  // (annotations: the parameters' and the return's, in CPython's order, by
  // name; evaluated only when the function's __annotate__ is called)
  // (typeParams: PEP 695's [T, ...], made in a scope of their own around the
  // def or class, as CPython's <generic parameters of NAME>)
  | { k: "FunctionDef"; line: number; /** its last line */ end?: number; name: string; args: Params; body: Stmt[]; decorators: Expr[]; isAsync?: boolean; annotations?: [string, Expr][]; typeParams?: TypeParam[] }
  | { k: "ClassDef"; line: number; name: string; bases: Expr[]; keywords: Keyword[]; body: Stmt[]; decorators: Expr[]; nodoc?: boolean; typeParams?: TypeParam[] }
  // `type NAME[T, ...] = value` (PEP 695): a typing.TypeAliasType, its value lazy
  | { k: "TypeAlias"; line: number; name: string; typeParams: TypeParam[]; value: Expr }
  | { k: "Import"; line: number; names: Alias[] }
  | { k: "ImportFrom"; line: number; module: string; level: number; names: Alias[] }
  | { k: "Global"; line: number; names: string[] }
  | { k: "Nonlocal"; line: number; names: string[] }
  | { k: "Raise"; line: number; exc: Expr | null; cause: Expr | null }
  | { k: "Try"; line: number; body: Stmt[]; handlers: ExceptHandler[]; orelse: Stmt[]; finalbody: Stmt[] }
  | { k: "With"; line: number; items: { context: Expr; target: Expr | null }[]; body: Stmt[] }
  | { k: "Assert"; line: number; test: Expr; msg: Expr | null; dropped?: boolean }
  | { k: "Delete"; line: number; targets: Expr[] };

export interface Module {
  body: Stmt[];
  lines: string[]; // source lines, for tracebacks
  /** the __future__ features its code is compiled with: their CO_ flags (src/frontend.ts) */
  future?: number;
  /** its docstring, as compile()'s optimize leaves it (exec mode) */
  doc?: string;
}
