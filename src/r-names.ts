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
}

// An opaque cell's kind: "session" changes the session but binds no name a later cell would read (library, set.seed,
// options: it reruns the cells below it, nothing more); "dispatch" defines a method R dispatches to from cells that never
// name it (an S3 method, UseMethod, S4): every later cell may read it; otherwise (absent) it may bind any name (source,
// load, eval): a later cell that names something not bound since may be reading one of them.
export type OpaqueKind = "session" | "dispatch";
export type RAnalysis = { opaque: true; why: string; kind?: OpaqueKind } | { opaque: false; names: RNames };

type Kind = "id" | "str" | "num" | "op" | "nl";
interface Tok {
  kind: Kind;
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

// Hidden state (ours): R's random number generator keeps its state in .Random.seed, which every call that draws a
// random number reads and binds, a package's function included, whose body isn't known.  So a call of anything but
// these base functions, known to draw none, reads and binds RNG (a cell's) or reads it when called (in a function
// body: the calling cell then binds it too; src/notebook-graph.ts).  A session call (options, Sys.setenv, setwd, sink,
// par, set.seed ...) in a function body acts when the function is called: SESSION, read by the calling cell, which
// then counts as opaque.
export const RNG = ".Random.seed";
export const SESSION = ".SessionState";
const NO_RANDOM = new Set([
  "c", "list", "vector", "numeric", "character", "logical", "integer", "double", "complex", "length", "seq", "seq_len",
  "seq_along", "seq.int", "rep", "rep_len", "rev", "sort", "order", "rank", "sum", "prod", "mean", "median", "var", "sd",
  "min", "max", "range", "pmin", "pmax", "abs", "sqrt", "exp", "log", "log2", "log10", "log1p", "expm1", "sin", "cos",
  "tan", "asin", "acos", "atan", "atan2", "round", "signif", "floor", "ceiling", "trunc", "cumsum", "cumprod", "cummax",
  "cummin", "diff", "paste", "paste0", "sprintf", "format", "formatC", "nchar", "substr", "substring", "toupper",
  "tolower", "trimws", "strsplit", "gsub", "sub", "grepl", "grep", "regmatches", "regexpr", "startsWith", "endsWith",
  "print", "cat", "message", "warning", "stop", "stopifnot", "identity", "invisible", "is.na", "is.null", "ifelse",
  "which", "which.max", "which.min", "any", "all", "unique", "duplicated", "table", "tabulate", "names", "colnames",
  "rownames", "dimnames", "dim", "nrow", "ncol", "NROW", "NCOL", "matrix", "array", "t", "cbind", "rbind", "apply",
  "sapply", "lapply", "vapply", "mapply", "Map", "Reduce", "Filter", "Position", "Find", "do.call", "data.frame",
  "head", "tail", "summary", "str", "structure", "class", "inherits", "oldClass", "as.numeric", "as.integer",
  "as.double", "as.character", "as.logical", "as.vector", "as.list", "as.matrix", "as.data.frame", "as.factor",
  "unlist", "setdiff", "union", "intersect", "match", "attr", "attributes", "setNames", "rowSums", "colSums",
  "rowMeans", "colMeans", "is.numeric", "is.character", "is.logical", "is.function", "is.list", "identical",
  "all.equal", "isTRUE", "isFALSE", "xor", "outer", "crossprod", "tcrossprod", "solve", "det", "diag", "factor",
  "levels", "nlevels", "cut", "split", "unsplit", "merge", "tryCatch", "try", "quote", "bquote", "substitute",
  "deparse", "missing", "nargs", "on.exit", "switch", "return", "function", "max.col", "nchar", "rev", "append",
  "mode", "typeof", "storage.mode", "is.element", "Recall", "Negate", "Vectorize", "emptyenv", "seq_len", "toString",
  "noquote", "sQuote", "dQuote", "shQuote", "rowsum", "prettyNum", "chartr", "casefold", "make.names", "make.unique",
  "vapply", "environmentName", "nlevels", "droplevels", "relevel", "rapply", "within", "with", "subset", "transform",
  "aggregate", "tapply", "by", "ave", "rle", "inverse.rle", "embed", "jitter_none", "complete.cases", "na.omit",
  "lm", "glm", "predict", "coef", "residuals", "fitted", "anova", "confint", "plot", "lines", "points", "abline",
  "hist", "barplot", "boxplot", "legend", "text", "title", "axis", "curve",
]);

// get("x") and the like read a name given as a string: a literal one is a ref, any other can't be known
const NAME_READERS = new Set(["get", "get0", "mget", "exists"]);

const NAME_RE = /^(?:[\p{L}][\p{L}\p{N}._]*|\.(?:[\p{L}._][\p{L}\p{N}._]*)?)$/u;
const isName = (s: string) => NAME_RE.test(s) && !RESERVED.has(s);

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
      let j = i + 1, s = "";
      while (j < n && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < n) { s += src[j + 1]; j += 2; } else s += src[j++];
      }
      if (j >= n) return null;
      out.push({ kind: c === "`" ? "id" : "str", text: s });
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
  if (!toks) return { opaque: true, why: "it doesn't tokenize" };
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
        if (o === undefined || t[o].text !== CLOSE[t[k].text]) return { opaque: true, why: "its brackets don't match" };
        match[o] = k;
        match[k] = o;
      }
    }
    if (stack.length) return { opaque: true, why: "its brackets don't match" };
  }
  // function bodies: [start, end] token ranges (a brace body to its brace; another to the end of its line, at its
  // depth: ending early only makes more of the cell top level, which only adds defs)
  const inFn = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const isFn = (t[k].kind === "id" && t[k].text === "function") || (t[k].kind === "op" && t[k].text === "\\");
    if (!isFn) continue;
    let a = k + 1;
    while (a < N && t[a].kind === "nl") a++;
    if (a >= N || t[a].text !== "(" || match[a] < 0) return { opaque: true, why: "a function without its arguments" };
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
  {
    const stack: string[] = [];
    for (let k = 0; k < N; k++) {
      encl[k] = stack.length ? stack[stack.length - 1] : "";
      if (t[k].kind === "op" && OPEN[t[k].text]) stack.push(t[k].text);
      else if (t[k].kind === "op" && CLOSE[t[k].text]) stack.pop();
    }
  }
  const defs = new Set<string>(), refs = new Set<string>(), deleted = new Set<string>(), fnRefs = new Set<string>();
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
        s = s + 2;
        while (s < stop && t[s].kind === "nl") s++;
        stop = match[s - 1] >= 0 ? Math.min(stop, match[s - 1]) : stop;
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
        const p = j - 1;
        if (p >= 0 && t[p].kind === "op" && (t[p].text === "$" || t[p].text === "@" || t[p].text === "::" || t[p].text === ":::")) { j = p - 1; continue; }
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
      if (x.text === ".GlobalEnv") return { opaque: true, why: ".GlobalEnv" };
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
        if (DISPATCH_CALLS.has(name)) return { opaque: true, why: `${name}()`, kind: "dispatch" };
        // (a session call in a function body: it acts when the function is called; the calling cell is opaque then)
        if (SESSION_CALLS.has(name) && inFn[k]) { fnRefs.add(SESSION); continue; }
        // (a call that may draw random numbers: it reads and binds the RNG state)
        if (!NO_RANDOM.has(name) && !OPAQUE_CALLS.has(name) && !NAME_READERS.has(name) && name !== "assign" && name !== "rm" && name !== "remove") {
          if (inFn[k]) fnRefs.add(RNG);
          else { refs.add(RNG); defs.add(RNG); }
        }
        if (OPAQUE_CALLS.has(name)) return { opaque: true, why: `${name}()`, ...(SESSION_CALLS.has(name) ? { kind: "session" as const } : {}) };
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
          if (v === null) return { opaque: true, why: `${name}() with a name that isn't literal` };
          refs.add(v);
        }
        if (name === "assign") {
          if (inFn[k]) return { opaque: true, why: "assign() in a function body" };
          const v = args.length ? lit(args[0]) : null;
          if (v === null || args.length > 2) return { opaque: true, why: "assign() with a name that isn't literal, or into another environment" };
          defs.add(v);
        }
        if (name === "rm" || name === "remove") {
          if (inFn[k]) return { opaque: true, why: "rm() in a function body" };
          for (const r of args) {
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
            return { opaque: true, why: "rm() of names that aren't literal" };
          }
        }
      }
      // obj$method(...): a reference object (R6, an environment) changed in place
      if (called && qualified && !inFn[k]) {
        const s = lhsStart(p);
        const r = s >= 0 ? rootAt(s, p) : null;
        if (r !== null) defs.add(r);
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
      if (isName(x.text)) {
        refs.add(x.text);
        count(mentions, x.text);
        if (inFn[k]) fnRefs.add(x.text);
      }
      continue;
    }
    if (x.kind !== "op") continue;
    if (x.text === ":=") return { opaque: true, why: ":= (changed in place)" };
    const left = x.text === "<-" || x.text === "<<-" || (x.text === "=" && (encl[k] === "" || encl[k] === "{"));
    const right = x.text === "->" || x.text === "->>";
    if (!left && !right) continue;
    const global = x.text === "<<-" || x.text === "->>";
    if (inFn[k]) {
      // (local to the function, unless global: that acts when it is called, from any cell)
      if (global) return { opaque: true, why: `${x.text} in a function body` };
      continue;
    }
    if (left) {
      const s = lhsStart(k);
      const r = s >= 0 ? rootAt(s, k) : null;
      if (r === null) return { opaque: true, why: `an assignment whose target can't be read` };
      // (a function bound to a dotted name may be an S3 method: R dispatches to it from cells that never name it)
      const v = nextTok(k);
      const fnValue = v < N && ((t[v].kind === "id" && t[v].text === "function") || (t[v].kind === "op" && t[v].text === "\\"));
      if (fnValue && /^[^.]+\./.test(r)) return { opaque: true, why: `${r}: a function a method may be dispatched to`, kind: "dispatch" };
      defs.add(r);
      if (s === prevTok(k)) count(plainTargets, r);
    } else {
      const s = nextTok(k);
      const r = s < N ? rootAt(s, N) : null;
      if (r === null) return { opaque: true, why: `an assignment whose target can't be read` };
      defs.add(r);
      if (nextTok(s) >= N || t[nextTok(s)].kind === "nl" || t[nextTok(s)].text === ";") count(plainTargets, r);
    }
  }
  for (const [name, n] of plainTargets) if (mentions.get(name) === n) refs.delete(name);
  return { opaque: false, names: { defs, refs, deleted, fnRefs } };
}
