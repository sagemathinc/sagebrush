// R cells' names, for the reactive notebook (design: an extra rerun is fine, a missed one is not).
//
// An R notebook runs its cells in one global environment, in the order they are run: a name may be defined in several
// cells (`x <- 1`, then `x <- x + 1`), so R's names are page-ordered, not the single-definer dataflow of Python cells.
// What a cell does to the global environment, as far as it can be known from its text:
//   - defs: the names it binds at its top level (outside function bodies): `<-`, `<<-` and `=` (as a statement, not
//     an argument), `->` and `->>`, the root of a replacement target (`names(x)[2] <- v` binds x), a `for` variable,
//     `assign("name", value)` with a literal name, a `$` method call's object (`obj$add(1)`: a reference object
//     changed in place);
//   - deleted: the names `rm()` / `remove()` removes, given literally;
//   - refs: every name it mentions (over-approximated: every identifier, and every string literal that is a name,
//     for `get("x")`, `do.call("f", ...)`, `sapply(v, "mean")`).
// A cell whose effect can't be read from its text is opaque (src/notebook-graph.ts: it reruns or stales every cell
// below it): a call that changes the environment or the session in ways no name shows (library, require, source,
// attach, load, data, eval, sys.function, environment tricks, set.seed, options, setwd, sink, S4 definitions ...),
// get/exists/mget or assign/rm with a name that isn't literal, `<<-` or assign/rm inside a function body (they act
// when the function is called, from any cell), data.table's `:=`, `.GlobalEnv`, and text that doesn't tokenize.
//
// Clean room: written from the R Language Definition's account of R's tokens and assignment, and checked against R
// as a black box; no R source was read.

export interface RNames {
  defs: Set<string>;
  refs: Set<string>;
  deleted: Set<string>;
  /** the names read inside its function bodies: read when the function is called, from whatever cell calls it */
  fnRefs: Set<string>;
  /** the roots of its replacement targets (`x$a <- v`, `names(x) <- v`): objects changed in place, not rebound */
  mutates: Set<string>;
}

// An opaque cell's kind (failing safe: a cell is precise only when its text shows all it does):
//   "session": changes the session, binds no name a later cell reads (library, set.seed, options): reruns those below it;
//   "dispatch": may define something R reaches from cells that never name it (an S3 method, UseMethod, S4, a backticked
//     or escaped name, a dotted alias): every later cell counts as opaque;
//   "unknown": may read or change any name, in place or not (eval, source, load, attach, <<- or assign in a function
//     body, data.table's :=, environment tricks): the whole page counts as opaque (#12615's rule);
//   absent: opaque, its names shown (a function definition, control flow, a formula, a call of a function not known to
//     be pure, a statement over several lines ...).
export type OpaqueKind = "session" | "dispatch" | "unknown";
// An opaque cell's names, when its text still shows them (a for loop, a function definition, a call of a package's
// function): the graph's read-modify-write rule needs them.  Absent when the text can't show them.
export type RAnalysis = { opaque: true; why: string; kind?: OpaqueKind; names?: RNames } | { opaque: false; names: RNames; literal?: true };
// (literal: every statement binds a name to a literal value, `x <- 5`, `"a" -> s`: the cell calls nothing, not even
// print; the graph keeps only such cells precise below a cell that may have installed code, src/notebook-graph.ts)

type Kind = "id" | "str" | "num" | "op" | "nl";
interface Tok {
  kind: Kind;
  quoted?: boolean; // a backticked name
  esc?: boolean; // a string or name with a backslash escape
  text: string; // an identifier's or a string's value (backticks and quotes removed); an operator as written
}

const RESERVED = new Set([
  "if", "else", "repeat", "while", "function", "for", "next", "break", "in",
  "TRUE", "FALSE", "NULL", "Inf", "NaN", "NA", "NA_integer_", "NA_real_", "NA_character_", "NA_complex_",
]);

// calls whose effect no name shows (anywhere in the cell, function bodies included: called later, they still act)
const OPAQUE_CALLS = new Set([
  "library", "require", "source", "sys.source", "attach", "detach", "load", "data", "eval", "evalq", "eval.parent",
  "sys.function", "sys.call", "sys.frame", "sys.frames", "parent.frame", "parent.env", "environment", "globalenv",
  "as.environment", "topenv", "list2env", "delayedAssign", "makeActiveBinding", "lockBinding", "unlockBinding",
  "ls", "objects", "attachNamespace", "set.seed", "RNGkind", "options", "par", "Sys.setenv", "Sys.setlocale", "setwd",
  "sink", "setGeneric", "setClass", "setMethod", "setValidity", "setRefClass", "setClassUnion", "removeMethod",
  "dyn.load", "library.dynam", "trace", "untrace", "reg.finalizer", "invokeRestart", "Recall",
]);

// (of those: calls that bind no name, and calls that define methods)
const SESSION_CALLS = new Set(["library", "require", "attachNamespace", "set.seed", "RNGkind", "options", "par", "Sys.setenv",
  "Sys.setlocale", "setwd", "sink", "trace", "untrace", "dyn.load", "library.dynam", "reg.finalizer", "ls", "objects"]);
const DISPATCH_CALLS = new Set(["setGeneric", "setClass", "setMethod", "setValidity", "setRefClass", "setClassUnion",
  "removeMethod", "UseMethod", "NextMethod"]);

// Calls a precise cell may make (ours): base functions known to draw no random numbers, to take no function or code
// they call back, to read no name but their arguments, and to change nothing in place.  A call of anything else (a
// package's function, a user's function, a higher-order one such as sapply or do.call, a random one) makes the cell
// opaque.  (Generic ones, such as print, dispatch to S3 methods: a cell defining one is "dispatch", so the cells after
// it are opaque.)
const PURE = new Set([
  "c", "list", "vector", "numeric", "character", "logical", "integer", "double", "complex", "length", "seq", "seq_len",
  "seq_along", "seq.int", "rep", "rep_len", "rev", "sort", "order", "sum", "prod", "mean", "median", "var", "sd",
  "min", "max", "range", "pmin", "pmax", "abs", "sqrt", "exp", "log", "log2", "log10", "log1p", "expm1", "sin", "cos",
  "tan", "asin", "acos", "atan", "atan2", "round", "signif", "floor", "ceiling", "trunc", "cumsum", "cumprod", "cummax",
  "cummin", "diff", "paste", "paste0", "sprintf", "format", "formatC", "nchar", "substr", "substring", "toupper",
  "tolower", "trimws", "strsplit", "gsub", "sub", "grepl", "grep", "regmatches", "regexpr", "startsWith", "endsWith",
  "print", "cat", "message", "warning", "stop", "stopifnot", "identity", "invisible", "is.na", "is.null", "ifelse",
  "which", "which.max", "which.min", "any", "all", "unique", "duplicated", "table", "tabulate", "names", "colnames",
  "rownames", "dimnames", "dim", "nrow", "ncol", "NROW", "NCOL", "matrix", "array", "t", "cbind", "rbind",
  "data.frame", "head", "tail", "summary", "str", "structure", "class", "inherits", "oldClass", "as.numeric",
  "as.integer", "as.double", "as.character", "as.logical", "as.vector", "as.list", "as.matrix", "as.data.frame",
  "as.factor", "unlist", "setdiff", "union", "intersect", "match", "attr", "attributes", "setNames", "rowSums",
  "colSums", "rowMeans", "colMeans", "is.numeric", "is.character", "is.logical", "is.function", "is.list",
  "identical", "all.equal", "isTRUE", "isFALSE", "xor", "crossprod", "tcrossprod", "solve", "det", "diag", "factor",
  "levels", "nlevels", "cut", "split", "unsplit", "merge", "append", "mode", "typeof", "storage.mode", "is.element",
  "toString", "noquote", "sQuote", "dQuote", "shQuote", "rowsum", "prettyNum", "chartr", "casefold", "make.names",
  "make.unique", "droplevels", "relevel", "rle", "inverse.rle", "complete.cases", "na.omit", "emptyenv",
]);
// infix operators a precise cell may use (another %op% is a user's function)
const OK_INFIX = new Set(["%in%", "%%", "%/%", "%o%", "%*%", "%x%"]);
// replacement functions a precise cell may assign through (`names(x) <- v`): base ones, changing their target only
const REPLACERS = new Set(["names", "colnames", "rownames", "dimnames", "dim", "levels", "class", "attr", "attributes", "length", "diag"]);
// control flow: what it binds is conditional, so its cell is opaque
const CONTROL = new Set(["if", "else", "for", "while", "repeat", "break", "next", "function"]);

// get("x") and the like read a name given as a string: a literal one is a ref, any other can't be known
const NAME_READERS = new Set(["get", "get0", "mget", "exists"]);

const NAME_RE = /^(?:[\p{L}][\p{L}\p{N}._]*|\.(?:[\p{L}._][\p{L}\p{N}._]*)?)$/u;
const isName = (s: string) => NAME_RE.test(s) && !RESERVED.has(s);
// (a binding R may reach without its name: a method of a base or group generic (print.foo, format.foo, Ops.foo,
// "+.foo", "[.foo"), a base function shadowed, or a name that isn't syntactic (an operator, "+"))
const GROUP_GENERICS = new Set(["Ops", "Math", "Summary", "Complex", "+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!", "[", "[[", "$", "[<-", "[[<-", "$<-"]);
const reachedUnnamed = (r: string) => {
  if (!NAME_RE.test(r) || RESERVED.has(r)) return true;
  if (PURE.has(r) || REPLACERS.has(r)) return true;
  const dot = r.indexOf(".");
  if (dot <= 0) return false;
  const generic = r.slice(0, dot);
  return PURE.has(generic) || REPLACERS.has(generic) || GROUP_GENERICS.has(generic);
};

// operators, longest first
const OPS = ["<<-", "->>", ":::", "|>", "<-", "->", "<=", ">=", "==", "!=", "&&", "||", "::", ":=",
  "+", "-", "*", "/", "^", "<", ">", "!", "&", "|", "~", "?", ":", "=", "$", "@", ",", ";", "(", ")", "[", "]", "{", "}", "\\"];

/** R's tokens (comments dropped, newlines kept); null if the text doesn't tokenize (an unterminated string, say). */
function tokenize(src: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "\n") { out.push({ kind: "nl", text: "\n" }); i++; continue; }
    if (c === " " || c === "\t" || c === "\r" || c === "\f") { i++; continue; }
    if (c === "#") { while (i < n && src[i] !== "\n") i++; continue; }
    // raw strings: r"(...)", R'[...]', r"---{...}---"
    if ((c === "r" || c === "R") && (src[i + 1] === '"' || src[i + 1] === "'")) {
      const q = src[i + 1];
      let j = i + 2, dashes = 0;
      while (src[j] === "-") { dashes++; j++; }
      const open = src[j], close = open === "(" ? ")" : open === "[" ? "]" : open === "{" ? "}" : null;
      if (close) {
        const end = close + "-".repeat(dashes) + q;
        const k = src.indexOf(end, j + 1);
        if (k < 0) return null;
        out.push({ kind: "str", text: src.slice(j + 1, k) });
        i = k + end.length;
        continue;
      }
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1, s = "", esc = false;
      while (j < n && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < n) { esc = true; s += src[j + 1]; j += 2; } else s += src[j++];
      }
      if (j >= n) return null;
      out.push({ kind: c === "`" ? "id" : "str", text: s, ...(c === "`" ? { quoted: true } : {}), ...(esc ? { esc: true } : {}) });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(?:0[xX][0-9a-fA-F]*(?:\.[0-9a-fA-F]*)?(?:[pP][+-]?[0-9]+)?|[0-9]*\.?[0-9]*(?:[eE][+-]?[0-9]+)?)[Li]?/.exec(src.slice(i))!;
      out.push({ kind: "num", text: m[0] });
      i += Math.max(1, m[0].length);
      continue;
    }
    const id = /^(?:[\p{L}.][\p{L}\p{N}._]*)/u.exec(src.slice(i, i + 256));
    if (id && id[0].length) {
      // (an identifier longer than the window: read on)
      let j = i + id[0].length;
      while (j < n && /[\p{L}\p{N}._]/u.test(src[j])) j++;
      out.push({ kind: "id", text: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === "%") {
      const k = src.indexOf("%", i + 1);
      if (k < 0 || src.slice(i, k).includes("\n")) return null;
      out.push({ kind: "op", text: src.slice(i, k + 1) });
      i = k + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) return null;
    out.push({ kind: "op", text: op });
    i += op.length;
  }
  return out;
}

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const CLOSE: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/** The names an R cell defines, reads and removes, or why they can't be known. */
export function analyzeR(src: string): RAnalysis {
  const toks = tokenize(src);
  if (!toks) return { opaque: true, why: "it doesn't tokenize", kind: "unknown" };
  const t = toks;
  const N = t.length;
  // matching brackets
  const match = new Int32Array(N).fill(-1);
  {
    const stack: number[] = [];
    for (let k = 0; k < N; k++) {
      if (t[k].kind !== "op") continue;
      if (OPEN[t[k].text]) stack.push(k);
      else if (CLOSE[t[k].text]) {
        const o = stack.pop();
        if (o === undefined || t[o].text !== CLOSE[t[k].text]) return { opaque: true, why: "its brackets don't match", kind: "unknown" };
        match[o] = k;
        match[k] = o;
      }
    }
    if (stack.length) return { opaque: true, why: "its brackets don't match", kind: "unknown" };
  }
  // function bodies: [start, end] token ranges (a brace body to its brace; another to the end of its line, at its
  // depth: ending early only makes more of the cell top level, which only adds defs)
  const inFn = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const isFn = (t[k].kind === "id" && t[k].text === "function") || (t[k].kind === "op" && t[k].text === "\\");
    if (!isFn) continue;
    let a = k + 1;
    while (a < N && t[a].kind === "nl") a++;
    if (a >= N || t[a].text !== "(" || match[a] < 0) return { opaque: true, why: "a function without its arguments", kind: "unknown" };
    let b = match[a] + 1;
    while (b < N && t[b].kind === "nl") b++;
    if (b >= N) continue;
    let end: number;
    if (t[b].kind === "op" && t[b].text === "{") end = match[b];
    else {
      end = b;
      let depth = 0;
      for (let j = b; j < N; j++) {
        const x = t[j];
        if (x.kind === "op" && OPEN[x.text]) { j = match[j]; end = j; continue; }
        if (x.kind === "op" && (CLOSE[x.text] || x.text === "," || x.text === ";")) break;
        if (x.kind === "nl" && depth === 0) break;
        end = j;
      }
    }
    for (let j = a; j <= end; j++) inFn[j] = 1;
  }
  // the innermost open bracket at each token ("" at the top)
  const encl: string[] = new Array(N);
  // (a call's parenthesis whose function isn't a bare name: a string ("assign"(...)), or a call's or an index's result
  // (get("f")(...), l[[1]](...)): it may call anything)
  let computedCall = false;
  {
    const stack: string[] = [];
    for (let k = 0; k < N; k++) {
      encl[k] = stack.length ? stack[stack.length - 1] : "";
      if (t[k].kind === "op" && t[k].text === "(") {
        // (a call's parenthesis follows a name, a string, a ")" or a "]"; another groups an expression: `(x = 1)` assigns.
        // A newline ends an expression at the top or in braces, so a "(" starting a line there groups; inside a call's
        // parentheses or an index it doesn't.  A control word's parenthesis (function, if, for, while) is neither)
        const top = stack.length ? stack[stack.length - 1] : "";
        let j = k - 1;
        if (top !== "" && top !== "{") while (j >= 0 && t[j].kind === "nl") j--;
        const control = j >= 0 && t[j].kind === "id" && !t[j].quoted && CONTROL.has(t[j].text);
        const call = j >= 0 && !control && (t[j].kind === "id" || t[j].kind === "str" || (t[j].kind === "op" && (t[j].text === ")" || t[j].text === "]")));
        if (call && t[j].kind !== "id") computedCall = true;
        stack.push(control ? "c(" : call ? "(" : "g(");
      } else if (t[k].kind === "op" && OPEN[t[k].text]) stack.push(t[k].text);
      else if (t[k].kind === "op" && CLOSE[t[k].text]) stack.pop();
    }
  }
  const defs = new Set<string>(), refs = new Set<string>(), deleted = new Set<string>(), fnRefs = new Set<string>(), mutates = new Set<string>();
  // (why the cell is opaque, if it is: every reason, the strongest kind wins)
  const reasons: { why: string; kind: OpaqueKind | "plain" }[] = [];
  const flag = (why: string, kind: OpaqueKind | "plain" = "plain") => { reasons.push({ why, kind }); };
  // (a statement over several lines: a newline inside brackets, or after an operator that wants more)
  for (let k = 0; k < N; k++) {
    if (t[k].kind !== "nl") continue;
    if (encl[k] !== "") { flag("a statement over several lines"); break; }
    let j = k - 1;
    while (j >= 0 && t[j].kind === "nl") j--;
    if (j >= 0 && t[j].kind === "op" && !(t[j].text === ")" || t[j].text === "]" || t[j].text === "}" || t[j].text === ";")) { flag("a statement over several lines"); break; }
  }
  // (a name only ever written as a plain target, `name <- value`, isn't read: counted, to leave it out of refs)
  const mentions = new Map<string, number>(), plainTargets = new Map<string, number>();
  const count = (m: Map<string, number>, name: string) => m.set(name, (m.get(name) ?? 0) + 1);
  const prevTok = (k: number) => { let j = k - 1; while (j >= 0 && t[j].kind === "nl") j--; return j; };
  const nextTok = (k: number) => { let j = k + 1; while (j < N && t[j].kind === "nl") j++; return j; };
  // the root name of a target expression starting at s (a name, `name[...]`, `name$a`, `f(name, ...)` for a
  // replacement function, `pkg::f(name)`); null if there is none
  const rootAt = (s: number, stop: number): string | null => {
    for (let guard = 0; guard < 64; guard++) {
      if (s >= stop) return null;
      const x = t[s];
      if (x.kind !== "id" && x.kind !== "str") return null;
      if (x.kind === "id" && s + 2 < stop && t[s + 1].kind === "op" && (t[s + 1].text === "::" || t[s + 1].text === ":::")) { s += 2; continue; }
      if (x.kind === "id" && s + 1 < stop && t[s + 1].kind === "op" && t[s + 1].text === "(") {
        // a replacement function: its first argument's root
        const open = s + 1;
        s = s + 2;
        while (s < stop && t[s].kind === "nl") s++;
        stop = match[open] >= 0 ? Math.min(stop, match[open]) : stop;
        // (a named first argument, names(x = v): its value's root)
        if (s + 2 < stop && t[s].kind === "id" && t[s + 1].kind === "op" && t[s + 1].text === "=") s = s + 2;
        continue;
      }
      return x.text;
    }
    return null;
  };
  // the start of the postfix expression ending just before operator k (walking left over names, `$`/`@`/`::`
  // selections, calls and indexing)
  const lhsStart = (k: number): number => {
    let j = prevTok(k);
    let s = -1;
    while (j >= 0) {
      const x = t[j];
      if (x.kind === "op" && (x.text === ")" || x.text === "]")) { j = match[j]; s = j; j = j - 1; continue; }
      if (x.kind === "id" || x.kind === "str") {
        s = j;
        const p = prevTok(j);
        if (p >= 0 && t[p].kind === "op" && (t[p].text === "$" || t[p].text === "@" || t[p].text === "::" || t[p].text === ":::")) { j = prevTok(p); continue; }
        break;
      }
      break;
    }
    // (a call or index found first: its head is before it)
    while (s > 0 && t[s].kind === "op" && (t[s].text === "(" || t[s].text === "[")) {
      const p = s - 1;
      if (p >= 0 && (t[p].kind === "id" || (t[p].kind === "op" && (t[p].text === ")" || t[p].text === "]")))) {
        s = t[p].kind === "id" ? p : match[p];
        if (t[s].kind === "id") {
          const q = s - 1;
          if (q >= 0 && t[q].kind === "op" && (t[q].text === "$" || t[q].text === "@" || t[q].text === "::" || t[q].text === ":::")) {
            const r = prevTok(q);
            if (r >= 0 && (t[r].kind === "id" || t[r].kind === "str")) s = r;
          }
        }
      } else break;
    }
    return s;
  };
  for (let k = 0; k < N; k++) {
    const x = t[k];
    if (x.kind === "id") {
      if (x.text === ".GlobalEnv" || x.text === ".AutoloadEnv" || x.text === ".BaseNamespaceEnv") flag(x.text, "unknown");
      if (x.text === ".Last.value") flag(".Last.value");
      if (x.quoted || x.esc) flag(`a backticked or escaped name (${x.text})`, "dispatch");
      if (!x.quoted && CONTROL.has(x.text)) flag(`control flow (${x.text})`);
      if (!RESERVED.has(x.text)) {
        refs.add(x.text);
        count(mentions, x.text);
        if (inFn[k]) fnRefs.add(x.text);
      }
      const nx = nextTok(k);
      const called = nx < N && t[nx].kind === "op" && t[nx].text === "(";
      // (a name selected with $ or @, or a package's, is not a call of the builtin of that name)
      const p = k - 1;
      const qualified = p >= 0 && t[p].kind === "op" && (t[p].text === "$" || t[p].text === "@");
      if (called && !qualified) {
        const name = x.text;
        const pkg = p >= 0 && t[p].kind === "op" && (t[p].text === "::" || t[p].text === ":::");
        if (name === "do.call" || name === "match.fun") flag(`${name}(): a call through a function value`, "unknown");
        if (DISPATCH_CALLS.has(name)) flag(`${name}()`, "dispatch");
        else if (OPAQUE_CALLS.has(name)) flag(`${name}()`, SESSION_CALLS.has(name) ? "session" : name === "data" ? "plain" : "unknown");
        else if (pkg) flag(`a package's function (${name})`);
        else if (!PURE.has(name) && !NAME_READERS.has(name) && name !== "assign" && name !== "rm" && name !== "remove") flag(`a call of ${name}, not known to be pure`);
        const close = match[nx];
        // the call's arguments, split at top-level commas
        const args: [number, number][] = [];
        let a = nx + 1;
        for (let j = nx + 1; j <= close; j++) {
          if (j === close || (t[j].kind === "op" && t[j].text === ",")) { args.push([a, j]); a = j + 1; }
          else if (t[j].kind === "op" && OPEN[t[j].text]) j = match[j]; // (nested brackets: their commas aren't ours)
        }
        const lit = (r: [number, number]) => {
          let s = r[0];
          while (s < r[1] && t[s].kind === "nl") s++;
          let e = r[1] - 1;
          while (e >= s && t[e].kind === "nl") e--;
          return s === e && t[s].kind === "str" ? t[s].text : null;
        };
        if (NAME_READERS.has(name)) {
          const v = args.length ? lit(args[0]) : null;
          if (v === null) flag(`${name}() with a name that isn't literal`);
          else refs.add(v);
        }
        if (name === "assign") {
          const v = args.length ? lit(args[0]) : null;
          if (inFn[k]) flag("assign() in a function body", "unknown");
          else if (v === null || args.length > 2) flag("assign() with a name that isn't literal, or into another environment", "unknown");
          else {
            defs.add(v);
            // (a method, or a base function shadowed, bound by assign(): reached unnamed)
            if (/^[^.]+\./.test(v) || reachedUnnamed(v)) flag(`assign("${v}"): may be a method or shadow a base function`, "dispatch");
          }
        }
        if (name === "rm" || name === "remove") {
          if (inFn[k]) flag("rm() in a function body", "unknown");
          else for (const r of args) {
            let s = r[0];
            while (s < r[1] && t[s].kind === "nl") s++;
            let e = r[1] - 1;
            while (e >= s && t[e].kind === "nl") e--;
            if (s > e) continue;
            if (s === e && (t[s].kind === "id" || t[s].kind === "str")) { deleted.add(t[s].text); continue; }
            // list = "x" or list = c("x", "y")
            if (t[s].kind === "id" && t[s].text === "list" && t[s + 1]?.text === "=") {
              const body = t.slice(s + 2, e + 1).filter((y) => y.kind !== "nl");
              if (body.length === 1 && body[0].kind === "str") { deleted.add(body[0].text); continue; }
              if (body.length >= 3 && body[0].kind === "id" && body[0].text === "c" && body[1].text === "(" && body[body.length - 1].text === ")") {
                const inner = body.slice(2, -1);
                if (inner.every((y, i) => (i % 2 === 0 ? y.kind === "str" : y.kind === "op" && y.text === ","))) {
                  for (let i = 0; i < inner.length; i += 2) deleted.add(inner[i].text);
                  continue;
                }
              }
            }
            flag("rm() of names that aren't literal");
            break;
          }
        }
      }
      // obj$method(...): a reference object (R6, an environment) changed in place
      if (called && qualified) {
        flag(`a method call (${x.text})`);
        const s = lhsStart(p);
        const r = s >= 0 ? rootAt(s, p) : null;
        if (r !== null && !inFn[k]) { defs.add(r); mutates.add(r); }
      }
      // for (name in ...)
      if (x.text === "for" && !inFn[k]) {
        const o = nextTok(k);
        const v = nextTok(o);
        if (o < N && t[o].text === "(" && v < N && t[v].kind === "id") defs.add(t[v].text);
      }
      continue;
    }
    if (x.kind === "str") {
      if (x.esc) flag("an escaped string", "dispatch");
      if (isName(x.text)) {
        refs.add(x.text);
        count(mentions, x.text);
        if (inFn[k]) fnRefs.add(x.text);
      }
      continue;
    }
    if (x.kind !== "op") continue;
    if (x.text === ":=") flag(":= (changed in place)", "unknown");
    if (x.text === "~") flag("a formula");
    if (x.text === "\\" ) flag("a function");
    if (/^%.*%$/.test(x.text) && !OK_INFIX.has(x.text)) flag(`an operator (${x.text})`);
    const left = x.text === "<-" || x.text === "<<-" || (x.text === "=" && (encl[k] === "" || encl[k] === "{" || encl[k] === "g("));
    const right = x.text === "->" || x.text === "->>";
    if (!left && !right) continue;
    const global = x.text === "<<-" || x.text === "->>";
    if (inFn[k]) {
      // (local to the function, unless global: that acts when it is called, from any cell)
      if (global) flag(`${x.text} in a function body`, "unknown");
      continue;
    }
    if (left) {
      const s = lhsStart(k);
      const r = s >= 0 ? rootAt(s, k) : null;
      if (r === null) { flag("an assignment whose target can't be read"); continue; }
      // (a function bound to a dotted name, or a dotted name bound to another name, may be an S3 method: R dispatches
      // to it from cells that never name it)
      const v = nextTok(k);
      const fnValue = v < N && ((t[v].kind === "id" && t[v].text === "function") || (t[v].kind === "op" && t[v].text === "\\"));
      const vEnd = nextTok(v);
      const alias = v < N && t[v].kind === "id" && (vEnd >= N || t[vEnd].kind === "nl" || t[vEnd].text === ";");
      if ((fnValue || alias) && /^[^.]+\./.test(r)) flag(`${r}: a method may be dispatched to it`, "dispatch");
      // (a value other than a literal bound to a name R reaches unnamed (a base generic's method, a base function,
      // an operator): calls of it elsewhere aren't what the analysis takes them for)
      const literal = v < N && (t[v].kind === "num" || t[v].kind === "str" || (t[v].kind === "id" && (t[v].text === "TRUE" || t[v].text === "FALSE" || t[v].text === "NULL"))) && (vEnd >= N || t[vEnd].kind === "nl" || t[vEnd].text === ";");
      if (!literal && reachedUnnamed(r)) flag(`${r}: may be reached unnamed (a method or a base function)`, "dispatch");
      defs.add(r);
      if (s === prevTok(k)) count(plainTargets, r);
      else {
        // (a replacement target: changed in place; only base replacement functions, no named arguments)
        mutates.add(r);
        for (let j = s; j < k; j++) {
          if (t[j].kind === "id" && t[j + 1]?.kind === "op" && t[j + 1].text === "(" && !REPLACERS.has(t[j].text)) { flag(`a replacement function (${t[j].text}<-)`); break; }
          if (t[j].kind === "op" && t[j].text === "=") { flag("a named argument in a replacement target"); break; }
        }
      }
    } else {
      const s = nextTok(k);
      const r = s < N ? rootAt(s, N) : null;
      if (r === null) { flag("an assignment whose target can't be read"); continue; }
      defs.add(r);
      if (/^[^.]+\./.test(r) || reachedUnnamed(r)) flag(`-> ${r}: may be a method or shadow a base function`, "dispatch");
      if (nextTok(s) >= N || t[nextTok(s)].kind === "nl" || t[nextTok(s)].text === ";") count(plainTargets, r);
      else { mutates.add(r); flag("a right assignment into a replacement target"); }
    }
  }
  for (const [name, n] of plainTargets) if (mentions.get(name) === n) refs.delete(name);
  if (computedCall) flag("a call of a function that isn't named (a string, or a call's or an index's result)", "unknown");
  const names = { defs, refs, deleted, fnRefs, mutates };
  if (!reasons.length) {
    // (literal: each statement, between newlines and semicolons, is `name <- literal`, `name = literal` or `literal -> name`)
    const LIT_IDS = new Set(["TRUE", "FALSE", "NULL", "NA", "Inf", "NaN"]);
    const lit = (x: Tok) => x.kind === "num" || (x.kind === "str" && !x.esc) || (x.kind === "id" && !x.quoted && LIT_IDS.has(x.text));
    const name = (x: Tok) => x.kind === "id" && !x.quoted && !x.esc && !LIT_IDS.has(x.text);
    const stmts: Tok[][] = [[]];
    for (const x of t) { if (x.kind === "nl" || (x.kind === "op" && x.text === ";")) stmts.push([]); else stmts[stmts.length - 1].push(x); }
    const literal = stmts.every((st) => st.length === 0 || (st.length === 3 && st[1].kind === "op" &&
      (((st[1].text === "<-" || st[1].text === "=") && name(st[0]) && lit(st[2])) || (st[1].text === "->" && lit(st[0]) && name(st[2])))));
    return literal && stmts.some((st) => st.length) ? { opaque: false, names, literal: true } : { opaque: false, names };
  }
  const rank = (k: OpaqueKind | "plain") => (k === "unknown" ? 3 : k === "dispatch" ? 2 : k === "plain" ? 1 : 0);
  const top = reasons.reduce((a, b) => (rank(b.kind) > rank(a.kind) ? b : a));
  return { opaque: true, why: top.why, ...(top.kind !== "plain" ? { kind: top.kind } : {}), names };
}
