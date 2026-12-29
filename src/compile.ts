// Compile and run Python modules.

import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync, readdirSync, realpathSync, rmSync, statSync } from "fs";
import { join, posix, sep, resolve as resolvePath, dirname } from "path";
import { runInThisContext, Script } from "vm";
import { createHash } from "crypto";
import { homedir } from "os";
import { initParser, parse, PySyntaxError } from "./parse";
import { rawTree, CO_FUTURE_BARRY_AS_BDFL } from "./frontend";
import { astValue } from "./ast-tree";
import { TokState, decodeBytes } from "../pyparse/src/lexer";
import * as TK from "../pyparse/src/tokens.gen";
import { PyScanner } from "./py-scan";
import { analyze, closureNames, Scope, SyntaxErr } from "./scope";
import { Emitter, Compiled, cleanDoc } from "./emit";
import { encodeLineMap, expandLineMap } from "./linemap";
import { R, ENTRY_FILE, ENTRY_NAME, frameState, type ScriptInfo, stacksAreText } from "./runtime/index";
import { cwdPath, isBuiltinModule, isConfined, libraryModuleRan, oserr as fsOSError } from "./runtime/modules";
import { dictDelete, StrLayout, callObj, getattr, isinstance, toPyExc } from "./runtime/object";
import type { ParseWarning } from "../pyparse/src/index";
import { admitIndex, checkChunk, gradingExcluded, PkgsetError, type ChunkRef, type SetPlan, type SrcChunk, type PreChunk } from "./pkgset";
import { INTR, INTR_GRADING, atomicPoll } from "./runtime/interrupt";
import { listingEpoch } from "./runtime/listing-epoch";
import { classCellReport, endsWithSemicolon } from "./magic-syntax";
import { sha256Hex } from "./runtime/sha256";
import { rememberNumpy } from "./jit/dispatch";
import "./jit/matlab-dispatch";
import "./tokenizer";
import { keep } from "./jit/auto";
import { auto } from "./jit/state";
import { intDigits } from "./runtime/format";
import { readSource } from "./runtime/source-coding";

const builtinNames = new Set(Object.keys(R.builtins));

// compile(..., "single"): expression statements outside functions and
// classes display their value, as at the interactive prompt. Sage code
// calls its own hook, which sage_all sets (Sage's display: matrices side by
// side, dicts sorted), so that it changes no Python cell's display, in this
// session or another (the runtime's default passes the value on to
// __pyjs_displayhook__)
function displayExprs(body: any[], hook: string): void {
  for (const st of body) {
    if (st.k === "Expr" && !st.silent) st.value = { k: "Call", line: st.line, func: { k: "Name", line: st.line, id: hook }, args: [st.value], keywords: [] };
    for (const key of ["body", "orelse", "finalbody"]) if (Array.isArray(st[key]) && st.k !== "FunctionDef" && st.k !== "ClassDef") displayExprs(st[key], hook);
    if (st.k === "Try") for (const h of st.handlers) displayExprs(h.body, hook);
  }
}

// A notebook cell (mode "cell"): like Jupyter, only a final expression
// statement displays its value, and not when the cell ends with ; (IPython's
// rule: its last token, past comments and blank lines, is ;)
function displayLast(body: any[], src: string, opts: CompileOptions, hook: string): void {
  const st = body[body.length - 1];
  if (st !== undefined && st.k === "Expr" && !endsWithSemicolon(src, !!opts.sage)) displayExprs([st], hook);
}


export interface CompileOptions {
  /** Sage syntax: `^` is `**`, `^^` is xor, int/int is an exact Rational. */
  sage?: boolean;
  /** the source is a file's: Sage reads V.<a,b> = K^2 there, not in a cell */
  file?: boolean;
  /** changes the parsed tree (CPython's AST) before compiling it */
  transform?: (tree: any) => void;
  /** a %%time or %%timeit cell's: the number of its lines before its body (magic-syntax.ts cellMagicBodyStart) */
  cellMagicBody?: number;
  /** compile()'s optimize, its or its caller's __future__ features, and PyCF_ALLOW_TOP_LEVEL_AWAIT (frontend.ts parse) */
  optimize?: number;
  future?: number;
  topAwait?: boolean;
  /** compile()'s PyCF_DONT_IMPLY_DEDENT: single mode's source must end its own blocks */
  noImpliedDedent?: boolean;
  /** the source is an expression's (exec of a code object compiled to eval): a string there is no docstring */
  expression?: boolean;
  /** functions with loops may be compiled without a marker (src/jit/auto.ts) */
  auto?: boolean;
  /** its functions know their script: a person's code, whose cells define a name again and again */
  stamped?: boolean;
  /** a module of the library or of a package (src/emit.ts Emitter) */
  library?: boolean;
  /** told the parser's SyntaxWarnings (syntaxWarnings: warnings.warn_explicit's), as they are found */
  warn?: (w: ParseWarning) => void;
}

/** CPython's SyntaxWarnings of compiling `filename`'s source (an invalid escape sequence in a literal):
 *  warnings.warn_explicit's, at the line, with no module or registry, as CPython's compiler warns; one a warnings
 *  filter turns into an error is the SyntaxError CPython raises in its place, at the escape. */
function syntaxWarnings(filename: string): (w: ParseWarning) => void {
  return (w) => {
    try {
      // (a `warnings` module of the program's own, without warn_explicit, or none: CPython's compiler warns through
      // its C _warnings even so, by its default filters, which show a SyntaxWarning)
      let warn: any = null;
      try {
        warn = getattr(R.importModule("warnings"), "warn_explicit", null);
      } catch (e) {
        if (!isinstance(toPyExc(e), R.T.ImportError)) throw e;
      }
      if (warn === null) {
        callObj(getattr(getattr(R.importModule("sys"), "stderr"), "write"), [`${filename}:${w.lineno}: SyntaxWarning: ${w.msg}\n`]);
        return;
      }
      callObj(warn, [w.msg, R.T.SyntaxWarning, filename, w.lineno]);
    } catch (e) {
      if (isinstance(toPyExc(e), R.T.SyntaxWarning)) throw new PySyntaxError(w.errorMsg, filename, w.lineno, w.text, w.offset, w.lineno, w.end_offset);
      throw e;
    }
  };
}

export function compile(source: string, filename: string, moduleName: string, evalMode = false, single: boolean | "cell" = false, opts: CompileOptions = {}): Compiled {
  const mod = parse(source, filename, evalMode ? "eval" : "exec", single === true ? { ...opts, interactive: true } : opts);
  const hook = opts.sage ? "__pyjs_sage_displayhook__" : "__pyjs_displayhook__";
  if (single === "cell") displayLast(mod.body, source, opts, hook);
  else if (single) displayExprs(mod.body, hook);
  else if (mod.doc !== undefined && !evalMode && !opts.library && !opts.expression) {
    // (a module's docstring is its __doc__, set where it stands, as CPython's compiler has it. Not the library's own
    // files', whose texts are about this implementation)
    const [st] = mod.body;
    if (st?.k === "Expr" && st.value.k === "Const" && st.value.value.t === "str") {
      const value: typeof st.value = { ...st.value, value: { t: "str", v: cleanDoc(st.value.value.v) } };
      mod.body[0] = { k: "Assign", doc: true, line: st.line, targets: [{ k: "Name", line: st.line, id: "__doc__" }], value };
    }
  }
  try {
    const poll = recording !== null ? "portable" : atomicPoll ? "atomic" : "plain";
    return new Emitter(analyze(mod), builtinNames, moduleName, opts.auto, opts.stamped, opts.library, poll).module(mod.body, evalMode, mod.future);
  } catch (e) {
    if (e instanceof SyntaxErr) throw new PySyntaxError(e.msg, filename, e.line, mod.lines[e.line - 1] ?? "");
    throw e;
  }
}

/** A notebook cell's syntax error that says only that its input stopped too soon (IPython 9 on CPython 3.14 compiles a
 * cell with incomplete input allowed): CPython's _IncompleteInputError, "incomplete input".  The cell is incomplete
 * when one of the shortest ways to go on makes it valid Python, or ends inside a line continued by its backslash: the brackets left open closed, a triple-quoted string
 * ended, a block given its body (`pass`), a decorator given its `def`, a `try` its `finally`, a line continued after
 * its backslash.  Code wrong in itself (`x = 1 +`,
 * `x = (1 2`, `@`) stays the cell's own error.  Reported on the cell's last line (one line break dropped, as IPython
 * reads a cell) one past its end in code points, an unterminated string at its start.  Null for any other error. */
export function incompleteCell(e: PySyntaxError, src: string, opts: CompileOptions = {}): PySyntaxError | null {
  const norm = src.replace(/\r\n?/g, "\n");
  const body = norm.replace(/\n$/, "");
  const parses = (s: string) => {
    try {
      parse(s + "\n", "<incomplete>", "exec", opts);
      return true;
    } catch {
      return false;
    }
  };
  // (the cell as IPython reads it, without its last line break: IPython adds one only to a cell that doesn't end in
  //  LF, where the session adds one to every cell; a cell ending in a bare CR (`print(1) \` then LF CR) keeps it)
  const ipy = /\n\n$/.test(src) ? body.replace(/\n$/, "") : body;
  // (a cell that parses is complete: its error is the compiler's, `return` outside a function say, and stays; read
  //  as IPython reads it: `print(1) \` and a line break isn't)
  if (parses(ipy)) return null;
  const lines = body.replace(/\n$/, "").split("\n");
  const lastText = [...lines].reverse().find((l) => l.trim() !== "") ?? "";
  const indent = (l: string) => /^[ \t]*/.exec(l)![0];
  const closers = openBrackets(body);
  const tries: string[] = [];
  const triple = /^unterminated triple-quoted (f-|t-)?string literal/.test(e.msg);
  if (triple) {
    for (const q of ["\'\'\'", '"""']) tries.push(body + q + closers);
    // (the string, from where it starts, as a plain value: a prefix this parser doesn't close (t\'\'\') still tells
    //  an unfinished string from code wrong before it)
    const ls = body.split("\n"), at = e.lineno - 1, col = [...(ls[at] ?? "")].slice(0, Math.max(0, (e.offset ?? 1) - 1)).join("");
    if (at >= 0 && at < ls.length) tries.push([...ls.slice(0, at), col + "0"].join("\n") + openBrackets([...ls.slice(0, at), col].join("\n")));
  }
  // (a line ended by a backslash goes on at the next one: the cell's own last line break dropped too, as IPython
  //  reads `x = 1 + \` typed with a line break after it)
  const cont = /\\$/.test(ipy) ? ipy : null;
  // (so does a single-quoted string, `s = 'abc\`, as CPython's tokenizer reads it; an f- or t-string so left stays
  //  CPython's SyntaxError)
  const single = /^unterminated string literal/.test(e.msg) && cont !== null;
  let continued = false;
  if (cont !== null) {
    const at = body.split("\n")[e.lineno - 1] ?? "";
    const q = single ? /^[A-Za-z]*(['"])/.exec([...at].slice(Math.max(0, (e.offset ?? 1) - 1)).join("")) : null;
    // (CPython's tokenizer meets the input's end inside the continued line, so the input is incomplete when the parser
    //  took everything before it, whatever it still lacks (`if True \`, `def f(x='a\`): the line ended there, the
    //  string closed and the brackets left open closed, the parser stops only past the continued line)
    const b = cont + "\n" + (q ? q[1] : ""), n = cont.split("\n").length;
    try {
      parse(b + openBrackets(b) + "\n", "<incomplete>", "exec", opts);
      continued = true;
    } catch (x) {
      continued = x instanceof PySyntaxError && x.lineno > n;
    }
  }
  if (closers) {
    // (a bracket left open may also be missing its last value, a header after it its body: `x = (1 +`, `def f(x=`,
    //  `class A(B`, `from m import (` its name; a value is never supplied with nothing open, so `x = 1 +` stays the
    //  cell's own error.  On a line of its own, as a line break inside brackets is only a space: the last line may end
    //  in a comment, `x = (1  # c`, or a backslash, `x = (1 + \`, that the same line would put it in or after)
    const ind = indent(lastText);
    for (const more of ["", " 0", " _"]) {
      const c = openBrackets(body + "\n" + more);
      tries.push(body + "\n" + more + c, body + "\n" + more + c + ":\n" + ind + "    pass");
    }
  }
  // (an f-string's replacement field left open, `x = f"{1 +`, perhaps ending in a comment, `x = f"{1 +  # c}"`: the
  //  field ended on a line of its own, as CPython 3.12+ reads one; the brackets around the f-string, `print(f"{1 +`,
  //  closed after it, as the body leaves them: openBrackets reads no further than a one-quote string's line)
  const fq = /[fFtT][rR]?(["'])[^"'\n]*\{[^}"'\n#]*(?:#[^\n]*)?$/.exec(lastText);
  if (fq) for (const more of ["", " 0"]) tries.push(body + "\n" + more + "}" + fq[1] + openBrackets(body));
  if (cont !== null) for (const more of ["0", "+0", ".real"]) tries.push(cont + "\n" + more);
  if (!closers && !triple) {
    const ind = indent(lastText);
    tries.push(body + "\n" + ind + "    pass", body + "\n" + ind + "def _f(): pass", body + "\n" + ind + "    case _: pass");
    // (only a try whose block goes on to the cell's end, every later line of code indented past it, may be the one
    //  left without its handler: a cell of many finished try blocks isn't reparsed for each)
    const code = (l: string) => l.trim() !== "" && !/^\s*#/.test(l);
    let deepest = Infinity;
    const open: string[] = [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!code(l)) continue;
      const w = indent(l).length;
      if (w < deepest) {
        if (/^[ \t]*try\s*:\s*(#[^\n]*)?$/.test(l)) open.push(l);
        deepest = w;
      }
      if (w === 0) break;
    }
    for (const l of open) tries.push(body + "\n" + indent(l) + "finally:\n" + indent(l) + "    pass", body + "\n" + ind + "    pass\n" + indent(l) + "finally:\n" + indent(l) + "    pass");
  }
  if (!continued && !tries.some(parses)) return null;
  const cp = (s: string) => [...s].length;
  if ((triple || single) && e.lineno >= 1) {
    const line = norm.split("\n")[e.lineno - 1] ?? "";
    return new PySyntaxError("incomplete input", e.filename, e.lineno, line + "\n", e.offset ?? 1, e.lineno, -1, "_IncompleteInputError");
  }
  const lineno = lines.length;
  const text = lines[lineno - 1];
  return new PySyntaxError("incomplete input", e.filename, lineno, text + "\n", cp(text) + 1, lineno, -1, "_IncompleteInputError");
}

/** A %%time or %%timeit cell's incomplete input reported on the line of its body, the magic's own code, as IPython
 * reports it (the body's leading blank lines dropped, as IPython reads it). */
function inCellMagicBody(e: PySyntaxError | null, opts: CompileOptions): PySyntaxError | null {
  const start = opts.cellMagicBody;
  if (e === null || start === undefined || e.lineno <= start) return e;
  const lineno = e.lineno - start;
  return new PySyntaxError(e.msg, e.filename, lineno, e.text, e.offset, lineno, e.end_offset, e.type);
}

/** The brackets a source leaves open, as the text that closes them (strings, their fields and comments skipped). */
function openBrackets(src: string): string {
  const stack: string[] = [], scan = new PyScanner();
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  for (let i = 0; i < src.length;) {
    const c = src[i];
    i = scan.step(src, i);
    if (scan.token !== "bracket" || scan.stack.length > 1) continue;
    if (pairs[c]) stack.push(pairs[c]);
    else if (stack.pop() !== c) return "";
  }
  return stack.reverse().join("");
}

function syntaxError(e: PySyntaxError): any {
  const cls = (R.T as any)[e.type] ?? R.T.SyntaxError;
  // (CPython's args: (msg, (filename, lineno, offset, text, end_lineno, end_offset)))
  const none = (v: any) => (v === undefined ? null : v);
  return cls(e.msg, R.tuple([none(e.filename), none(e.lineno), none(e.offset), none(e.text), none(e.end_lineno), none(e.end_offset)]));
}

// A per-user cache of compiled library modules (and V8's code cache for
// them), for bundled builds: their build id names the compiler, so a new
// build never reads an older build's output.  --sage imports most of the
// library, and compiling its 2.9 MB of Python took about 1.5 s at every start.
// Best effort: an unwritable or sandboxed home just compiles as before.  Node
// only: the browser worker bundles the same build id but has no disk.
const BUILD_ID: string | undefined = process.versions?.node ? (globalThis as any).__SAGEBRUSH_BUILD_ID__ : undefined;
let cacheRoot: string | null | undefined;
function compileCacheDir(): string | null {
  if (cacheRoot !== undefined) return cacheRoot;
  cacheRoot = null;
  // (none while confined, `notebook run --confine`: a module cache the program could write would be run again)
  if (!BUILD_ID || process.env.SAGEBRUSH_NO_COMPILE_CACHE || isConfined()) return null;
  try {
    const base = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
    const parent = join(base, "sagebrush");
    const dir = join(parent, "pyjs-" + BUILD_ID);
    if (!existsSync(dir)) {
      // one level at a time: Node's recursive mkdir never returns under
      // some paths (/proc), and a cache must not hang the program
      for (const d of [base, parent, dir]) {
        if (!existsSync(d)) mkdirSync(d);
      }
      // older builds' caches (about 15 MB each) are not read again
      for (const f of readdirSync(parent)) {
        if (f.startsWith("pyjs-") && f !== "pyjs-" + BUILD_ID) {
          try {
            rmSync(join(parent, f), { recursive: true, force: true });
          } catch {}
        }
      }
    }
    cacheRoot = dir;
  } catch {
    cacheRoot = null;
  }
  return cacheRoot;
}

function writeAtomic(path: string, data: string | Uint8Array): void {
  try {
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  } catch {}
}

// Library modules compiled when the site was built (the browser's worker
// fetches them: web/worker.ts, made by web/build.ts with
// SAGEBRUSH_PRECOMPILE_OUT): Sage mode's start compiled 2 MB of Python, more
// than a second, at every page load.  An entry is used only for the library
// file it was made from: by the build that made it (whose id covers the
// compiler and the library), for its mode and module, at its exact path in
// the library, whose source is the library's own (the embedded copy,
// __PYJS_LIB__).  (The worker checks each chunk's SHA-256 before installing
// it: web/lib-lazy.ts; design/security.md, SEC-8D6-1, PRE-8D6-2.)
interface Precompiled { build: string; modules: Record<string, Compiled & { path: string }> }
const precompiledKey = (name: string, sage: boolean) => (sage ? "sage|" : "py|") + name;
// (a file in the library: its path in it, or null)
function libPath(filename: string): string | null {
  const dir = libDir();
  return filename.startsWith(dir + "/") ? filename.slice(dir.length + 1) : null;
}
// (a library file's path in lib/, with a Windows source build's backslashes too: for the module loader's own checks)
export function libRelPath(filename: string, dir: string = libDir()): string | null {
  // (backslashes are separators only in a Windows path, a drive letter's or a UNC share's; on POSIX one is a
  // character of a name, and an application directory holding one must not pass for lib/)
  const win = /^([A-Za-z]:\\|\\\\)/.test(dir);
  const f = win ? filename.replace(/\\/g, "/") : filename, d = win ? dir.replace(/\\/g, "/") : dir;
  return f.startsWith(d + "/") ? f.slice(d.length + 1) : null;
}
// (a module's path for precompiled code: a library file's path in lib/, or
// a mounted package file's "pkg:<dir>/<path>" (its checked bytes); else null)
function precompiledPath(filename: string): string | null {
  const key = pkgKeys.get(filename);
  if (key !== undefined) return "pkg:" + key;
  // (an optional package's file: "opt:<package id>:<path in the package>",
  // for scripts/optional-packages.mjs pre, which records them apart)
  const o = optKeys.get(filename);
  return o !== undefined ? "opt:" + o.id + ":" + o.path : libPath(filename);
}
function precompiled(source: string, filename: string, name: string, sage: boolean): Compiled | null {
  // (an optional package's file: only its own set's precompiled code, from
  // its own store, never the core's table, src/pkgset.ts; plan §4.1)
  if (optKeys.has(filename)) {
    if (mounted.get(filename) !== source) return null;
    const e = optPre.get(filename + (sage ? "\0sage" : "\0py"));
    if (e === undefined || e.module !== name) return null;
    const lineMap = expandLineMap(e.lineMap, e.code);
    return lineMap === null ? null : { code: e.code, lineMap };
  }
  const g = globalThis as any;
  const p: Precompiled | undefined = g.__SAGEBRUSH_PRECOMPILED__;
  if (p === undefined || p === null || typeof p !== "object" || p.build !== g.__SAGEBRUSH_BUILD_ID__ || typeof p.modules !== "object" || p.modules === null) return null;
  // (a library file's own source, or a package file's checked bytes)
  const rel = precompiledPath(filename), lib = g.__PYJS_LIB__;
  if (rel === null) return null;
  if (rel.startsWith("pkg:")) {
    if (mounted.get(filename) !== source) return null;
  } else if (lib === undefined || !Object.hasOwn(lib, rel) || lib[rel] !== source) return null;
  const key = precompiledKey(name, sage);
  const m = Object.hasOwn(p.modules, key) ? p.modules[key] : undefined;
  if (m === undefined || m === null || typeof m !== "object" || m.path !== rel || typeof m.code !== "string") return null;
  // (stored run-length encoded, src/linemap.ts: malformed runs refuse the entry)
  const lineMap = expandLineMap(m.lineMap, m.code);
  return lineMap === null ? null : { code: m.code, lineMap };
}
// (the library modules recorded without their docstrings: the path prefixes web/build.ts lists in
// SAGEBRUSH_PRECOMPILE_NODOC, comma-separated, each a front end whose functions' __doc__ nothing reads; their sources
// keep the docstrings, and a module compiled at run time has them)
const NO_DOCSTRINGS = (process.env?.SAGEBRUSH_PRECOMPILE_NODOC ?? "").split(",").filter((p) => p !== "");
const strippedDocs = (rel: string) => NO_DOCSTRINGS.some((p) => rel.startsWith(p));
/** Removes the docstrings from CPython's tree: each class and function body's becomes a pass in its place (so the
 * body keeps its shape and no later string literal becomes the docstring), and a module's is removed (so a following
 * `from __future__` import stays first; a library module's docstring isn't compiled into the code in any case). */
export function stripDocstrings(node: any): void {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) stripDocstrings(n);
    return;
  }
  const t = node._type;
  if ((t === "Module" || t === "FunctionDef" || t === "AsyncFunctionDef" || t === "ClassDef") && Array.isArray(node.body)) {
    const first = node.body[0];
    if (first?._type === "Expr" && first.value?._type === "Constant" && typeof first.value.value === "string") {
      if (t === "Module") node.body.shift();
      else node.body[0] = { _type: "Pass", lineno: first.lineno, col_offset: first.col_offset, end_lineno: first.end_lineno, end_col_offset: first.end_col_offset };
    }
  }
  for (const k of Object.keys(node)) if (k !== "_type") stripDocstrings(node[k]);
}
// (making them: every library module compiled in this process, written at exit)
const recording: Record<string, Compiled & { path: string }> | null = process.versions?.node && process.env.SAGEBRUSH_PRECOMPILE_OUT ? {} : null;
if (recording !== null) {
  process.on("exit", () => {
    // (a build step's recording, written with raw fs: never by a confined run)
    if (isConfined()) return;
    const out = process.env.SAGEBRUSH_PRECOMPILE_OUT!;
    let prev: Precompiled | null = null;
    try { prev = JSON.parse(readFileSync(out, "utf8")); } catch {}
    const build = (globalThis as any).__SAGEBRUSH_BUILD_ID__;
    const modules = prev !== null && prev.build === build ? { ...prev.modules, ...recording } : recording;
    writeFileSync(out, JSON.stringify({ build, modules }));
  });
}

const DIGEST_BYTES = 32;
// A check of a function compiled without a marker found a wrong result: the report stays on this machine.
if (process.versions?.node) keep.report = (text) => {
  if (isConfined()) return "_njit.report() shows it";
  let dir = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  for (const d of ["", "sagebrush", "jit-reports"]) {
    dir = join(dir, d);
    if (!existsSync(dir)) mkdirSync(dir);
  }
  const file = join(dir, `${createHash("sha256").update(text).digest("hex").slice(0, 16)}.txt`);
  writeAtomic(file, text);
  return `the report is in ${file}`;
};
R.jitProblem = (line: string) => {
  try { callObj(getattr(getattr(R.importModule("sys"), "stderr"), "write"), [line + "\n"]); } catch {}
};

// (R.sourceSeen: the CLI loads what a program names, before it runs; src/cli.ts)
/** Whether its functions may be compiled without a marker: the setting now, or one it can make itself (R.hot decides). */
const watching = (source: string) => (R.sourceSeen?.(source), auto.on) || /compile_loops|_njit/.test(source);

/** A module's source: its text, or, for a file of the embedded library, what reads it (sourceOnUse). */
type Source = string | (() => string);
const textOf = (source: Source): string => (typeof source === "string" ? source : source());

// The compiled module, from the cache when there.
function compileCached(given: Source, filename: string, name: string, sage: boolean, jsName: string): { compiled: Compiled; script: Script } {
  // (a file of the embedded library with a cache: the build id in the folder's name hashes the library's every file, so
  // the file's name is its key, and with its code there its source is never read, nor its blob unpacked,
  // src/lib-embed.ts)
  const kept = typeof given === "function" && recording === null && compileCacheDir() !== null;
  let source = kept ? "" : textOf(given);
  const pre = kept ? null : precompiled(source, filename, name, sage);
  if (pre !== null) return { compiled: pre, script: new Script(pre.code, { filename: jsName }) };
  if (recording !== null && precompiledPath(filename) !== null) {
    const compiled = compile(source, filename, name, false, false, strippedDocs(precompiledPath(filename)!) ? { sage, file: true, library: true, transform: stripDocstrings } : { sage, file: true, library: true });
    recording[precompiledKey(name, sage)] = { code: compiled.code, lineMap: encodeLineMap(compiled.lineMap) as any, path: precompiledPath(filename)! };
    return { compiled, script: new Script(compiled.code, { filename: jsName }) };
  }
  // (a package's module too, by its checked bytes, which the key covers)
  const library = libRelPath(filename) !== null || mounted.has(filename);
  const dir = library ? compileCacheDir() : null;
  if (dir !== null) {
    const key = createHash("sha256").update(name + "\0" + (sage ? "1" : "0") + "\0" + (kept ? "lib\0" + filename : source)).digest("hex").slice(0, 32);
    const jsonPath = join(dir, key + ".json");
    const v8Path = join(dir, key + ".v8");
    // an entry is used only when whole: its code's hash recorded beside it
    // (a file holding {} was accepted, and the module failed to load: the
    // review's CACHE2-F1)
    const sum = (code: string) => createHash("sha256").update(code).digest("hex");
    let compiled: Compiled | null = null;
    try {
      const c = JSON.parse(readFileSync(jsonPath, "utf8"));
      const lineMap = typeof c?.code === "string" && c.sum === sum(c.code) ? expandLineMap(c.lineMap, c.code) : null;
      if (lineMap !== null) compiled = { code: c.code, lineMap };
    } catch {}
    if (compiled === null) {
      if (kept) source = textOf(given);
      compiled = compile(source, filename, name, false, false, { sage, file: true, library: true, warn: syntaxWarnings(filename) });
      writeAtomic(jsonPath, JSON.stringify({ code: compiled.code, lineMap: encodeLineMap(compiled.lineMap), sum: sum(compiled.code) }));
    }
    // V8's data is checked against the SHA-256 written before it: V8 checks its version, flags and source length but
    // no sum of the bytes (its release builds), and runs a damaged file's bytecode. One flipped bit was a segmentation
    // fault at every start, for as long as the file stayed there.
    const digest = (data: Uint8Array) => createHash("sha256").update(data).digest();
    let cachedData: Buffer | undefined;
    try {
      const file = readFileSync(v8Path);
      const data = file.subarray(DIGEST_BYTES);
      if (file.length > DIGEST_BYTES && digest(data).equals(file.subarray(0, DIGEST_BYTES))) cachedData = data;
    } catch {}
    const script = new Script(compiled.code, { filename: jsName, cachedData });
    if (cachedData === undefined || (script as any).cachedDataRejected) {
      try {
        const data = script.createCachedData();
        writeAtomic(v8Path, Buffer.concat([digest(data), data]));
      } catch {}
    }
    return { compiled, script };
  }
  const compiled = compile(source, filename, name, false, false, { sage, file: true, auto: !library && watching(source), stamped: true, library, warn: syntaxWarnings(filename) });
  return { compiled, script: new Script(compiled.code, { filename: jsName }) };
}

// The name of a module's compiled script.  In the browser it becomes a
// `//# sourceURL=` comment after the code (web/shims/vm.ts), and Python
// controls the file name (through sys.path), so everything but plain path
// characters is percent-encoded: a line terminator in a file name must never
// end the comment and inject JavaScript (design/security.md).  Tracebacks
// show the real file name, from R.scripts.
export function scriptName(path: string): string {
  return "py:" + path.replace(/[^\w/.~:@+,=-]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
}

// The entry marker every Python execution runs inside: it counts the
// executions running, for sys._getframe's proof that a stack is complete
// (src/runtime/index.ts).  Built from text, in a script of its own, so that
// its name and script survive bundling and minification.
const pyEntry: (code: any, g: any, R: any, state: typeof frameState, info: ScriptInfo) => any = runInThisContext(
  `(function ${ENTRY_NAME}(code, g, R, state, info) { state.entryDepth++; try { return code(g, R, info); } finally { state.entryDepth--; } })`,
  { filename: ENTRY_FILE },
);

// Execute `source` as module `name`, registering it in sys.modules first.
// (`made`: told the new module object before any of its code runs, so
// whatever its code does with it, aliases included, even if it then raises,
// the module is already known as what it is: execFile's optional-set tag)
let moduleRuns = 0;
// (the Sage layer's modules, whose own calls are the plain ones: src/runtime/object.ts sageLayer)
const SAGE_LAYER = /^(_?sage(_\w+)?|_padic|_parents|_special|_figures|_erh)\.py$/;
// (keys: the sys.modules names it is kept under, `name` unless given; pkg: its __package__, which relative imports read,
// when that isn't its name's: the library's own sagebrush package, libraryPackage; `-m`'s __main__, runpy's)
export function execModule(source: Source, filename: string, name: string, isPackage = false, sage = filename.endsWith(".sage"), made?: (m: any) => void, keys: string[] = [name], pkg?: string, m: any = R.newModule(name)): any {
  made?.(m);
  m.__file__ = filename;
  m.__package__ = pkg ?? (isPackage ? name : name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : "");
  if (isPackage) m.__path__ = [dirname(filename)];
  m.__builtins__ = R.builtins;
  for (const k of keys) R.dictSet(R.sysModules, k, m);
  // (a file run again, by reload or imported under a second name, is a
  // script of its own: the first run's functions keep their own globals)
  let jsName = scriptName(resolvePath(filename));
  if (R.scripts.has(jsName)) jsName += `%run${++moduleRuns}`;
  let compiled: Compiled;
  let script: Script;
  try {
    ({ compiled, script } = compileCached(source, filename, name, sage, jsName));
  } catch (e) {
    // (a module that doesn't compile leaves sys.modules too, as one whose exec raised: else the next import
    // returns the empty module instead of raising the SyntaxError again)
    for (const k of keys) dictDelete(R.sysModules, k);
    if (e instanceof PySyntaxError) throw syntaxError(e);
    throw e;
  }
  // (its lines: read when a traceback, a warning or the loop compiler asks for them)
  let lines: string[] | undefined;
  const info: ScriptInfo = { filename, get lines() { return (lines ??= textOf(source).split(/\r\n|\r|\n/)); }, lineMap: compiled.lineMap, code: stacksAreText() ? compiled.code : undefined, globals: new WeakRef(m), sage, module: true, get library() { return libRelPath(filename); }, stamped: compiled.stamped, future: compiled.future ?? 0 };
  R.scripts.set(jsName, info);
  const fn = script.runInThisContext();
  try {
    if (sage) R.loader.exec("import _sage_lazy as _sage_lazy_; _sage_lazy_.session(globals()); del _sage_lazy_\n", m, "exec", "<sage>");
    pyEntry(fn, m, SAGE_LAYER.test(libRelPath(filename) ?? "") ? R.plainRuntime : R, frameState, info);
  } catch (e) {
    for (const k of keys) dictDelete(R.sysModules, k);
    throw e;
  }
  libraryModuleRan(m, libRelPath(filename));
  if (name === "numpy" || name === "numpy.random" || name === "numpy.linalg") rememberNumpy(m, libRelPath(filename));
  // (the module the import gives is what sys.modules holds once the code has run, as CPython's _load_unlocked: a
  // module that replaced its own entry, the lazy-module idiom, is imported as its replacement)
  // (under the key it was registered as: the library's own modules are registered under their private name first)
  const now = R.sysModules.$m.get(keys[0]);
  return now !== undefined && now !== null ? now : m;
}

// %autoreload's check of a module's classes (lib/_pyjs_magic.py): JSON of
// {name: may the class be updated} for its top-level classes, or null if the
// source does not parse
R.builtins.__pyjs_class_cells__ = (src: any) => JSON.stringify(classCellReport(String(src)));
// lib/_pyjs_magic.py: a %time or %timeit statement whose input stops too soon raises _IncompleteInputError on its own
// line, as a cell's does (incompleteCell) and as IPython's magics do; None for any other code, which compile() checks
// (an unterminated triple-quoted string too: IPython's magics report it as a SyntaxError)
R.builtins.__pyjs_check_incomplete__ = (src: any, filename: any) => {
  const s = String(src), f = String(filename);
  try {
    parse(s, f, "exec");
  } catch (e) {
    const inc = e instanceof PySyntaxError && !/^unterminated triple-quoted/.test(e.msg) ? incompleteCell(e, s) : null;
    if (inc !== null) throw syntaxError(inc);
  }
  return null;
};

// compile(src, filename, "single"), as CPython's: one interactive statement,
// that is one logical line (statements joined by ;) or one compound
// statement; else the SyntaxError where the first one ends (the REPL, the
// console and doctests, which run "single" too, take several)
const COMPOUND = new Set(["If", "While", "For", "FunctionDef", "ClassDef", "Try", "With", "Match"]);
const CLAUSES = new Set(["else", "elif", "except", "finally"]);
// (the tokenizer's view: where the first statement's logical line, or its
// block, ends, `end` the index of its NEWLINE or DEDENT in `toks`, -1 if it
// doesn't; continued lines, strings and comments as CPython's tokenizer has
// them, CORR-606-1)
function firstStatementEnd(src: string, opts: CompileOptions): { toks: any[]; end: number } {
  const tok = new TokState(src.endsWith("\n") ? src : src + "\n", { sage: opts.sage });
  const toks: any[] = [];
  for (;;) {
    const raw: any = { type: 0, start: -1, end: -1, level: 0, lineno: 0, col_offset: -1, end_lineno: 0, end_col_offset: -1, metadata: null };
    const t = tok.get(raw);
    toks.push({ t, ...raw, text: raw.start >= 0 ? decodeBytes(tok.buf, raw.start, raw.end) : "" });
    if (t === TK.ENDMARKER || t < 0 || toks.length > src.length + 16) break;
  }
  // (the next token that begins something: past NL and DEDENT)
  const nextText = (i: number) => {
    for (let j = i + 1; j < toks.length; j++) if (toks[j].t !== TK.DEDENT && toks[j].t !== TK.NL) return toks[j].text;
    return undefined;
  };
  let depth = 0, end = -1, first = -1;
  for (let i = 0; i < toks.length && end < 0; i++) {
    const t = toks[i].t;
    // (the first token of the logical line)
    if (first < 0 && t !== TK.NL && t !== TK.INDENT && t !== TK.DEDENT) first = i;
    if (t === TK.INDENT) depth++;
    else if (t === TK.DEDENT) {
      // (back at the top level, unless a clause of the same statement follows)
      if (--depth === 0 && !CLAUSES.has(nextText(i))) end = i;
    } else if (t === TK.NEWLINE) {
      // (a logical line at the top level ends the statement unless a block,
      // or a clause of the same statement (an inline if's else), follows,
      // or it is a decorator, CORR-50F-2)
      if (depth === 0 && toks[i + 1]?.t !== TK.INDENT && toks[first]?.text !== "@" && !CLAUSES.has(nextText(i))) end = i;
      first = -1;
    }
  }
  return { toks, end };
}

function checkSingle(src: string, filename: string, opts: CompileOptions): void {
  const body: any[] = parse(src, filename, "exec", opts).body;
  if (body.length < 2) return;
  const { toks, end } = firstStatementEnd(src, opts);
  if (end < 0) return;
  const second = toks.slice(end + 1).find((x) => x.t !== TK.NL && x.t !== TK.DEDENT && x.t !== TK.NEWLINE);
  if (second === undefined || second.t === TK.ENDMARKER || second.t < 0) return;
  const lines = src.split("\n");
  const withNewline = (n: number) => lines[n - 1] + (n < lines.length ? "\n" : "");
  if (COMPOUND.has(body[0].k)) {
    // (after a compound statement: "invalid syntax" at the next one's first token)
    throw new PySyntaxError("invalid syntax", filename, second.lineno, withNewline(second.lineno), second.col_offset + 1, second.lineno, second.end_col_offset + 1);
  }
  // (a simple statement: at the NEWLINE that ends its logical line, which
  // begins at a trailing comment)
  const nl = toks[end];
  throw new PySyntaxError("multiple statements found while compiling a single statement", filename, nl.lineno, withNewline(nl.lineno), nl.col_offset + 1, nl.lineno, nl.end_col_offset + 1);
}

// exec/eval/compile: compile `src` and run it with `ns` as its globals.
let execCounter = 0;
// (opts.warned: the source of a code object, whose SyntaxWarnings compile() gave when it made it)
R.loader.exec = (src: string, ns: any, mode: string, filename: string, opts: CompileOptions & { warned?: boolean } = {}) => {
  const evalMode = mode === "eval" || mode === "check-eval";
  const { warned, ...copts } = opts;
  let compiled: Compiled;
  // (compile()'s "single" mode: CPython's parser stops at the first statement, so a second one's literals aren't
  // warned of: the warnings are held until checkSingle has found where the first statement ends)
  const held: ParseWarning[] | null = mode === "check-single" && !warned ? [] : null;
  // (those before the place the first statement's error is reported at)
  const release = (line: number, offset: number) => {
    const warn = syntaxWarnings(filename);
    for (const w of held!.splice(0)) if (w.lineno < line || (w.lineno === line && w.offset < offset)) warn(w);
  };
  try {
    compiled = compile(src, filename, "__main__", evalMode, mode === "cell" ? "cell" : mode === "single" || mode === "check-single", warned ? { ...copts, auto: watching(src), stamped: true } : { ...copts, auto: watching(src), stamped: true, warn: held !== null ? (w) => held.push(w) : syntaxWarnings(filename) });
    // (a cell typed with a line break after its last backslash, `print(1) \` and a line break, is read as IPython reads
    //  it, its line break not doubled: the continued line never ends, and the cell is incomplete input)
    //  (only a cell whose own last character is LF: one ending in CR, LF CR say, is a line break the session's LF
    //  completes, as IPython's added LF does)
    if (mode === "cell" && /\\\r?\n\n$/.test(src)) parse(src.slice(0, -1), filename, "exec", copts);
    if (mode === "check-single") checkSingle(src, filename, copts);
    // (single mode's own grammar says whether the source ends its blocks; the compiler reads it as exec's.
    //  Sage code, whose syntax that grammar doesn't have, is left to checkSingle)
    if (mode === "check-single" && !copts.sage) rawTree(src, filename, "single", undefined, 0, undefined, ((copts.future ?? 0) & CO_FUTURE_BARRY_AS_BDFL) !== 0, copts.noImpliedDedent);
    if (held !== null) release(Infinity, 0);
  } catch (err) {
    let e = err;
    // (the first statement's warnings, before its error; one made an error is the error)
    if (held !== null && held.length > 0) {
      try {
        if (e instanceof PySyntaxError) {
          // (an error past the first statement's end is a later statement's, which CPython's parser never reads:
          // only the first statement's warnings, those before its end)
          const { toks, end } = firstStatementEnd(src, copts);
          const stop = end < 0 ? null : toks[end];
          if (stop !== null && (e.lineno > stop.lineno || (e.lineno === stop.lineno && (e.offset ?? Infinity) > stop.col_offset + 1))) release(stop.lineno, stop.col_offset + 1);
          else release(e.lineno, e.offset ?? Infinity);
        } else release(Infinity, 0);
      } catch (w) {
        e = w;
      }
    }
    if (e instanceof PySyntaxError && e.type === "NotImplementedError") throw R.raiseExc(R.T.NotImplementedError(e.msg));
    if (e instanceof PySyntaxError) throw syntaxError((mode === "cell" && inCellMagicBody(incompleteCell(e, src, copts), copts)) || e);
    throw e;
  }
  if (mode === "check" || mode === "check-eval" || mode === "check-single") return compiled.future ?? 0;
  const jsName = `py:<exec-${++execCounter}>`; // no spaces: it may become a //# sourceURL
  const info: ScriptInfo = { filename, lines: src.split(/\r\n|\r|\n/), lineMap: compiled.lineMap, code: stacksAreText() ? compiled.code : undefined, globals: new WeakRef(ns), sage: copts.sage, stamped: true, optimize: copts.optimize, future: compiled.future ?? 0 };
  R.scripts.set(jsName, info);
  return pyEntry(runInThisContext(compiled.code, { filename: jsName }), ns, R, frameState, info);
};

// (parsed once for a script, and looked up once for a line: only a call of exec or eval by another name asks)
const scopesOf = new WeakMap<object, { top: Scope | null; names: Map<string, Set<string>> }>();
R.loader.localNames = (script, line, inClass): Set<string> | null => {
  let known = scopesOf.get(script);
  if (known === undefined) {
    let top: Scope | null = null;
    // (the text of an exec, a module or a cell; or eval's, which may be an expression over several lines)
    for (const mode of ["exec", "eval"] as const) {
      try {
        top = analyze(parse(script.lines.join("\n"), "", mode, { sage: script.sage, future: script.future }));
        break;
      } catch {}
    }
    scopesOf.set(script, (known = { top, names: new Map() }));
  }
  if (known.top === null) return null;
  const key = `${inClass}${line}`;
  let names = known.names.get(key);
  if (names !== undefined) return names;
  known.names.set(key, (names = new Set()));
  const visit = (s: Scope) => {
    for (const [node, c] of s.children) {
      if ((node as { line?: number }).line === line && (c.kind === "class") === inClass) {
        for (const set of [c.bound, c.params, c.iterVars]) for (const n of set) if (!c.globals.has(n)) names.add(n);
        // (an enclosing function's name only where the code here uses it, CPython's free variable)
        if (!inClass) for (const n of closureNames(c).frees) names.add(n);
      }
      visit(c);
    }
  };
  visit(known.top);
  return names;
};

// importlib.resources over the files Sagebrush carries (lib/importlib/resources): a file of the embedded library or of
// a mounted package, by its virtual path, its text, or null; a virtual directory's entries, or null if none is there
R.loader.resource = (p: string): string | null => {
  if (!isVirtual(p)) return null;
  const m = mounted.get(p);
  if (m !== undefined) return m;
  if (embedded !== undefined && p.startsWith(LIB_VIRTUAL + "/")) {
    const rel = p.slice(LIB_VIRTUAL.length + 1);
    if (Object.hasOwn(embedded, rel)) return fileRead(p);
  }
  return null;
};
R.loader.resourceNames = (dir: string): string[] | null => {
  if (!isVirtual(dir)) return null;
  const pre = dir.endsWith("/") ? dir : dir + "/";
  const names = new Set<string>();
  for (const k of mounted.keys()) if (k.startsWith(pre)) names.add(k.slice(pre.length).split("/")[0]);
  if (embedded !== undefined && pre.startsWith(LIB_VIRTUAL + "/")) {
    const rel = pre.slice(LIB_VIRTUAL.length + 1);
    for (const k of Object.keys(embedded)) if (k.startsWith(rel)) names.add(k.slice(rel.length).split("/")[0]);
  }
  return names.size ? [...names].sort() : null;
};

// CPython's AST of `src` as Python values (lib/ast.py's literal_eval), or its SyntaxError
R.loader.astTree = (src: string, filename: string, mode: "exec" | "eval" | "single" | "func_type", featureVersion?: number, barry = false, noImpliedDedent = false) => {
  try {
    return astValue(rawTree(src, filename, mode, syntaxWarnings(filename), intDigits.max, featureVersion, barry, noImpliedDedent));
  } catch (e) {
    if (e instanceof PySyntaxError) throw syntaxError(e);
    throw e;
  }
};

// The pure-Python library (../lib) can be embedded in a single-file build:
// the bundler defines globalThis.__PYJS_LIB__ (relative path -> source),
// served under the virtual directory LIB_VIRTUAL.
export const LIB_VIRTUAL = "/$pyjs/lib";
// Paths under the virtual root (the embedded library, the bundled and optional packages' mounts) are POSIX paths on
// every system; only a real file's path is the system's (path.win32 on Windows, whose join would turn
// "/$pyjs/lib" + "fractions.py" into "\$pyjs\lib\fractions.py", a file no lookup finds).
const VIRTUAL_ROOT = "/$pyjs";
const isVirtual = (p: string) => p === VIRTUAL_ROOT || p.startsWith(VIRTUAL_ROOT + "/");
/** `base` joined with `parts`: POSIX for a virtual path, the system's join for a real one. */
export function pathJoin(base: string, ...parts: string[]): string {
  return isVirtual(base) ? posix.join(base, ...parts) : join(base, ...parts);
}
// (whether path `p` is in directory `base`, either separator: a mounted package's folder may be a real one)
const within = (p: string, base: string) => p.startsWith(base + "/") || (sep !== "/" && p.startsWith(base + sep));
const embedded: Record<string, string> | undefined = (globalThis as any).__PYJS_LIB__;
// A sandboxed runtime may refuse to look at a path: then it is not there.
const safeExists = (p: string) => {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
};
// (a module's file or a package's __init__.py is a file, as CPython's finder takes it: a directory of the name is not)
const safeIsFile = (p: string) => {
  try {
    return !statSync(p).isDirectory();
  } catch {
    return false;
  }
};
// (a file's presence is a property of its own: in the browser's worker,
// reading one fetches its part of the library, web/lib-lazy.ts)
const fileExists = (p: string) => {
  // (a mounted package's directory holds exactly its checked files)
  if (mountedBases.length && mountedBases.some((b) => within(p, b))) return mounted.has(p);
  // (a relative path, from a relative sys.path entry, against os.chdir's
  // directory: a worker thread's is virtual, modules.ts)
  return embedded !== undefined && p.startsWith(LIB_VIRTUAL + "/") ? Object.hasOwn(embedded, p.slice(LIB_VIRTUAL.length + 1)) : safeIsFile(cwdPath(p));
};
// A directory of the user's files, as a namespace package's portion (PEP 420): never the embedded library's nor a
// mounted package's, which hold only their checked files
const dirExists = (p: string) => {
  if (mountedBases.some((b) => p === b || within(p, b))) return false;
  if (embedded !== undefined && (p === LIB_VIRTUAL || p.startsWith(LIB_VIRTUAL + "/"))) return false;
  // (only a directory can be listed: a file, or nothing, throws)
  try {
    readdirSync(cwdPath(p));
    return true;
  } catch {
    return false;
  }
};
// CPython's FileFinder: a directory of the user's files is listed once and its listing kept while the directory's
// mtime, importlib.invalidate_caches()'s generation and the listing epoch (runtime/listing-epoch.ts) stay the same.
// Only an absence is taken from it: a directory listing neither `leaf` nor `leaf.py` is passed over, and one listing
// either is searched as before, so a user's module still shadows the library's.  (In a Terminal command each probe
// of the workspace is a request to the page: one stat of the directory replaces a stat, a stat and a listing.)
const listings = new Map<string, { mtime: number; gen: number; epoch: number; names: Set<string> }>();
// The entries of sys.path or a package's __path__ that are str, a subclass's by its value, as CPython's path finder
// takes them; any other is passed over
function pathDirs(list: any): string[] {
  const dirs: string[] = [];
  for (const e of R.toArray(list)) {
    if (typeof e === "string") dirs.push(e);
    else if (e instanceof StrLayout) dirs.push(e.$v);
  }
  return dirs;
}
function absentFrom(d: string, leaf: string): boolean {
  if (mountedBases.some((b) => d === b || d.startsWith(b + "/"))) return false;
  if (embedded !== undefined && (d === LIB_VIRTUAL || d.startsWith(LIB_VIRTUAL + "/"))) return false;
  const at = resolvePath(process.cwd(), cwdPath(d || "."));
  let mtime: number;
  try {
    const st = statSync(at);
    if (!st.isDirectory()) return true;
    mtime = st.mtimeMs;
  } catch {
    // (not there, or a sandboxed runtime refusing to look: as safeExists, nothing to find)
    return true;
  }
  let c = listings.get(at);
  if (c === undefined || c.mtime !== mtime || c.gen !== R.importEpoch.n || c.epoch !== listingEpoch.n) {
    let names: string[];
    try {
      names = readdirSync(at);
    } catch {
      return false;
    }
    c = { mtime, gen: R.importEpoch.n, epoch: listingEpoch.n, names: new Set(names) };
    listings.set(at, c);
  }
  return !c.names.has(leaf) && !c.names.has(leaf + ".py");
}
const fileRead = (p: string) => {
  const checked = mounted.get(p);
  if (checked !== undefined) return checked;
  if (embedded === undefined || !p.startsWith(LIB_VIRTUAL + "/")) {
    // (a file there that can't be read, a shared file whose bytes are not the ones shared say: the OSError open()
    // raises on it, as CPython's loader does, not an internal error)
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(cwdPath(p));
    } catch (e) {
      return fsOSError(e, p);
    }
    // (in the codec a coding declaration names, PEP 263, else UTF-8; a Buffer in Node, a plain Uint8Array from the
    // browser's fs, web/shims/fs.ts, so never decoded with Buffer's toString)
    return readSource(bytes, p, "string");
  }
  try {
    return embedded[p.slice(LIB_VIRTUAL.length + 1)];
  } catch (e: any) {
    // (the browser's worker: a part of the library it could not fetch,
    // web/lib-lazy.ts, whose message says which and why: an ImportError,
    // not an internal error)
    throw (R.T as any).ImportError(String(e?.message ?? e));
  }
};
// A module's source to run it from: the CLI's embedded library's is read only when used (compileCached, execModule); any
// other file's text, now (the browser's library too, whose missing part is an ImportError here, before the module is
// registered).
const sourceOnUse = (p: string): Source => (BUILD_ID !== undefined && embedded !== undefined && !mounted.has(p) && p.startsWith(LIB_VIRTUAL + "/") ? () => fileRead(p) : fileRead(p));
export function libDir(): string {
  return embedded !== undefined ? LIB_VIRTUAL : resolvePath(__dirname, "../../lib");
}

// Import search: directories in sys.path, `name.py` or `name/__init__.py`; failing those anywhere (and in the
// registry's and optional packages), a namespace package (PEP 420) of every directory `name` found on the way.
// The library's own package, sagebrush (lib/sagebrush/), which the library imports by a private name,
// _sagebrush_lib (`from _sagebrush_lib._engine import call`): that name is bound here to the library's files, before
// any search, so a user's sagebrush.py or sagebrush/ folder never stands in for it, whatever sys.path holds.  Each file
// is one module object: named "sagebrush[.x]" (its reprs, pickles and tracebacks as ever), its __package__ the private
// name (so its relative imports stay the library's), kept in sys.modules under the private name, and under the public
// one too unless that would hide a user's own sagebrush.  A user's import that finds the library's file gets that same
// object (scripts/library-imports check: the library never imports the public name).
export const LIB_PACKAGE = "_sagebrush_lib";
const PUBLIC_PACKAGE = "sagebrush";
const libraryModules: Map<string, any> = new Map(); // "" or ".x" -> the library's module
function libraryPackageDir(): string {
  return pathJoin(libDir(), PUBLIC_PACKAGE);
}
// (`name`, a public import, found `file`: is that the library's own sagebrush?)
function isLibraryPackageFile(name: string, file: string): boolean {
  if (name !== PUBLIC_PACKAGE && !name.startsWith(PUBLIC_PACKAGE + ".")) return false;
  const dir = libraryPackageDir();
  return file === pathJoin(dir, "__init__.py") || file.startsWith(dir + "/") || file.startsWith(dir + "\\");
}
// (whether the public name may name the library's module: nothing holds it yet, and a user's import would find the
// library's file anyway, no sagebrush of theirs first on sys.path; for a submodule, the package there is the library's)
function publicNameFree(rest: string): boolean {
  const pub = PUBLIC_PACKAGE + rest;
  if (R.sysModules.$m.get(pub) !== undefined) return false;
  if (rest !== "") return R.sysModules.$m.get(PUBLIC_PACKAGE) === libraryModules.get("");
  const lib = libDir();
  for (const d of pathDirs(R.importModule("sys").path)) {
    if (d === lib) return true;
    if (fileExists(pathJoin(d, PUBLIC_PACKAGE, "__init__.py")) || fileExists(pathJoin(d, PUBLIC_PACKAGE + ".py")) || dirExists(pathJoin(d, PUBLIC_PACKAGE))) return false;
  }
  return true;
}
// The library's module sagebrush<rest> ("" or ".x.y"), loaded once; `also`: the public name a user's import asked by
function libraryPackage(rest: string, also: string | null): any {
  let m = libraryModules.get(rest);
  if (m === undefined && rest !== "") {
    // (its package first, which may import it)
    R.importModule(LIB_PACKAGE + rest.slice(0, rest.lastIndexOf(".")));
    m = libraryModules.get(rest);
  }
  if (m === undefined) {
    const at = pathJoin(libraryPackageDir(), ...rest.split(".").filter(Boolean));
    const init = pathJoin(at, "__init__.py"), isPackage = fileExists(init);
    const file = isPackage ? init : at + ".py";
    if (!isPackage && !fileExists(file)) return null;
    const keys = [LIB_PACKAGE + rest];
    if (also !== null) keys.push(also);
    else if (publicNameFree(rest)) keys.push(PUBLIC_PACKAGE + rest);
    const pkg = isPackage ? LIB_PACKAGE + rest : LIB_PACKAGE + rest.slice(0, rest.lastIndexOf("."));
    try {
      // (its submodules imported by the private name too, `from . import x` and `from _sagebrush_lib import x`)
      const made = (m: any) => {
        libraryModules.set(rest, m);
        Object.defineProperty(m, R.IMPORT_NAME, { value: LIB_PACKAGE + rest, enumerable: false });
      };
      return execModule(sourceOnUse(file), file, PUBLIC_PACKAGE + rest, isPackage, false, made, keys, pkg);
    } catch (e) {
      // (one that raised is gone from sys.modules, execModule, and from here: the next import runs it again)
      libraryModules.delete(rest);
      throw e;
    }
  }
  // (already loaded: kept under the name asked for too)
  R.dictSet(R.sysModules, also ?? LIB_PACKAGE + rest, m);
  return m;
}
// Which entries of sys.path an import skips. The library's files and the packages Sagebrush carries import by name
// too, and a file of the person's folder may have such a name: json.py, or gmpy2.py, which mpmath only tries.
// - Outside plain Python (loader.plain) an import of theirs never searches that folder, the program's or the current
//   one; the person's own imports do.
// - A private module of the library (_magma, _memguard) that the library or the runtime asks for is the library's,
//   in every mode.
const isOurs = (from: any): boolean => {
  const file = from?.__file__;
  return typeof file === "string" && (isVirtual(file) || file.startsWith(libDir() + "/") || file.startsWith(packagesDir() + "/"));
};
const real = (d: string): string => {
  const at = resolvePath(process.cwd(), cwdPath(d || "."));
  try {
    return realpathSync(at);
  } catch {
    return at;
  }
};
function searched(name: string, dirs: string[], from: any): string[] {
  const ours = isOurs(from), lib = libDir();
  if ((ours || from === undefined) && name.startsWith("_") && dirs.includes(lib) && (fileExists(pathJoin(lib, name + ".py")) || fileExists(pathJoin(lib, name, "__init__.py")))) return [lib];
  if (!ours || R.loader.plain) return dirs;
  const out = [real("."), ...(R.loader.folder === null ? [] : [real(R.loader.folder)])];
  return dirs.filter((d) => isVirtual(d) || d === lib || !out.includes(real(d)));
}
R.loader.load = (name: string, from?: any) => {
  // (the library's own package by its private name: bound to the library's files, never looked for on sys.path)
  if (name === LIB_PACKAGE || name.startsWith(LIB_PACKAGE + ".")) return libraryPackage(name.slice(LIB_PACKAGE.length), null);
  const at = findOnPath(name, from);
  if ("file" in at) {
    if (at.carried !== undefined) return execFile(at.carried, at.file, name, at.isPackage);
    // (`import sagebrush` that finds the library's own file: the one module object the library has, libraryPackage)
    return isLibraryPackageFile(name, at.file) ? libraryPackage(name.slice(PUBLIC_PACKAGE.length), name) : execPathFile(at.dir, at.file, name, at.isPackage);
  }
  // (not on sys.path: a package's, if the registry names one for it; then
  // this session's optional package set's)
  const found = packageModule(name, false) ?? optionalModule(name, false);
  if (found !== null) return execFile(found[0], found[1], name, /[\\/]__init__\.py$/.test(found[1]));
  return at.portions.length ? namespacePackage(name, at.portions) : null;
};
// Module `name`'s file on sys.path (a submodule's: its parent's __path__), or the portions of a namespace package of
// the name (none: it isn't there)
// (carried: the text of a registry package's, found with the library's files; from: whose import it is, loader.load)
function findOnPath(name: string, from: any): { dir: string; file: string; isPackage: boolean; carried?: Source } | { portions: string[] } {
  const parts = name.split(".");
  let dirs: string[];
  if (parts.length > 1) {
    const parentName = parts.slice(0, -1).join(".");
    const parent = R.sysModules.$m.get(parentName);
    // (a module without __path__ is not a package: no submodules, from
    // anywhere, and CPython's message; the correctness review's HOLD on 40c6b962)
    if (parent !== undefined && parent !== null && parent.__path__ === undefined) {
      const e = R.T.ModuleNotFoundError(`No module named '${name}'; '${parentName}' is not a package`);
      e.name = name;
      throw e;
    }
    if (parent?.$ns) nsRefresh(parent);
    dirs = parent?.__path__ ? pathDirs(parent.__path__) : [];
  } else dirs = searched(name, pathDirs(R.importModule("sys").path), from);
  const leaf = parts[parts.length - 1];
  const portions: string[] = [];
  for (const d of dirs) {
    const absent = absentFrom(d, leaf);
    const pkg = pathJoin(d, leaf, "__init__.py");
    const isPackage = !absent && fileExists(pkg);
    // A negative listing skips both probes. A package wins over a sibling .py.
    if (R.loader.search && !isVirtual(d)) R.loader.search(resolvePath(process.cwd(), cwdPath(pathJoin(d, leaf))), isPackage);
    // (outside plain Python the packages Sagebrush carries come with the library's files, before the program's folder)
    const carried = !R.loader.plain && parts.length === 1 && d === libDir() ? packageModule(name, false) : null;
    if (carried !== null) return { dir: d, file: carried[1], isPackage: /[\\/]__init__\.py$/.test(carried[1]), carried: carried[0] };
    if (absent) continue;
    if (isPackage) return { dir: d, file: pkg, isPackage: true };
    const file = pathJoin(d, leaf + ".py");
    if (fileExists(file)) return { dir: d, file, isPackage: false };
    // (absolute, as CPython's: a relative sys.path entry against the current directory)
    if (dirExists(pathJoin(d, leaf))) portions.push(resolvePath(cwdPath(pathJoin(d, leaf))));
  }
  return { portions };
}
// Where importing `name` would find it, for importlib.util.find_spec, in load's order and with nothing of it run: its
// file (null for a namespace package) and, for a package, its __path__ (null for a module); null if it isn't there.
// (a package of the registry, or of the session's set, is mounted, as its first import would; the name is the program's,
// so null for whose import it is, as importlib.import_module's)
R.loader.locate = (name: string): { file: string | null; path: string[] | null } | null => {
  const at = findOnPath(name, null);
  if ("file" in at) return { file: at.file, path: at.isPackage ? [dirname(at.file)] : null };
  const found = packageModule(name, false) ?? optionalModule(name, false);
  if (found !== null) return { file: found[1], path: /[\\/]__init__\.py$/.test(found[1]) ? [dirname(found[1])] : null };
  return at.portions.length ? { file: null, path: at.portions } : null;
};
// A module file a sys.path search found: read once, offered to R.loader.admit (which may refuse it before any of
// it runs: the notebook's import rule, web/worker.ts) with the very text that then runs.
function execPathFile(dir: string, file: string, name: string, isPackage: boolean): any {
  const text = sourceOnUse(file);
  if (R.loader.admit && !isVirtual(dir) && !mounted.has(file)) R.loader.admit(name, resolvePath(process.cwd(), cwdPath(file)), textOf(text));
  return execFile(text, file, name, isPackage);
}
// The portions of namespace package `leaf` in `dirs`, or null if a module or package of the name is there
function nsPortions(dirs: string[], leaf: string): string[] | null {
  const portions: string[] = [];
  for (const d of dirs) {
    if (fileExists(pathJoin(d, leaf, "__init__.py")) || fileExists(pathJoin(d, leaf + ".py"))) return null;
    // (absolute, as CPython's: a relative sys.path entry against the current directory)
    if (dirExists(pathJoin(d, leaf))) portions.push(resolvePath(cwdPath(pathJoin(d, leaf))));
  }
  return portions;
}
// A namespace package: no code of its own, its __path__ the directories found (CPython's __file__ None)
function namespacePackage(name: string, portions: string[]): any {
  const m = R.newModule(name);
  m.__file__ = null;
  m.__package__ = name;
  m.__path__ = portions;
  // (what its portions are recomputed from: the parent's path or sys.path, as last seen, and the list it fills)
  const st = { parent: name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : null, leaf: name.slice(name.lastIndexOf(".") + 1), path: portions, last: [] as string[], epoch: R.importEpoch.n };
  st.last = nsParentDirs(st);
  m.$ns = st;
  R.dictSet(R.sysModules, name, m);
  return m;
}
function nsParentDirs(st: { parent: string | null }): string[] {
  if (st.parent === null) return pathDirs(R.importModule("sys").path);
  const p = R.sysModules.$m.get(st.parent);
  if (p?.$ns) nsRefresh(p);
  return p?.__path__ ? pathDirs(p.__path__) : [];
}
// A namespace package's __path__ follows its parent's path (sys.path at the top), as CPython's _NamespacePath does:
// before a submodule is searched for, if that path has changed since last seen (or importlib.invalidate_caches() has
// been called since), its portions are recomputed in the
// path's order, into the same list; kept as they are if a module or package of the name has appeared there since or
// none is left; and not at all once the package's __path__ has been replaced by another object (CPython's then a list)
function nsRefresh(m: any): void {
  const st = m.$ns;
  if (m.__path__ !== st.path) return;
  const dirs = nsParentDirs(st);
  if (st.epoch === R.importEpoch.n && dirs.length === st.last.length && dirs.every((d, i) => d === st.last[i])) return;
  st.last = dirs;
  st.epoch = R.importEpoch.n;
  const now = nsPortions(dirs, st.leaf);
  if (now !== null && now.length) st.path.splice(0, st.path.length, ...now);
}
R.loader.nsPath = (m: any) => {
  if (m?.$ns) nsRefresh(m);
  return m.__path__;
};
// Every module the loader runs from a file goes through here.  A file of the
// optional set (optKeys, by its mounted path, whatever name or sys.path entry
// found it) is refused before any of it runs while a grading allowance is armed
// (the correctness review's Q7 residual on #628: its directory on sys.path, a fresh name); else
// the module made from it is remembered as the set's, by identity, as soon as
// it is made, for R.loader.graded's check when an import finds it in
// sys.modules under any name.
function execFile(text: Source, file: string, name: string, isPackage: boolean): any {
  const k = optKeys.get(file);
  if (k === undefined) return execModule(text, file, name, isPackage);
  gradedFile(k.id, name);
  // (tagged as it is made, before its code runs: a module that puts itself in sys.modules under another name and
  // then raises is still the set's, the correctness review's partial-alias case on #628 r5)
  return execModule(text, file, name, isPackage, file.endsWith(".sage"), (m) => {
    if (m !== null && typeof m === "object") optModules.set(m, k.id);
  });
}
// (refuseGraded when a grading allowance is armed: package `id`'s file, asked for as `name`)
function gradedFile(id: string, name: string): void {
  if (Atomics.load(INTR, 0) & INTR_GRADING) refuseGraded(id, name);
}
// A module of the optional set that sys.modules already holds, imported again
// while a grading allowance is armed: refused as a first import is
// (mountOptional), whatever name it is imported by (the hardening review's Q7 ruling on #628).
R.loader.graded = (name: string, m: any) => {
  if (m === null || typeof m !== "object") return;
  const id = optModules.get(m);
  if (id !== undefined) refuseGraded(id, name);
};

// Packages (packages/<name>/sagebrush.json; scripts/packages.mjs): modules
// kept outside lib/, each file pinned by its SHA-256 in the build's registry
// (packages/registry.json, which the CLI bundle and the browser's worker
// carry: __SAGEBRUSH_PACKAGES__ {registry, files}).  An import that sys.path
// does not satisfy looks its full dotted name up in the registry; the
// package's files are read once, each checked against its pin, and imported
// from those same bytes.  sys.path is searched first, so a user's own file of
// the same name comes first, as it does over lib/: moving a module from lib/
// to a package changes no import's result (outside plain Python a package comes
// right after lib/, R.loader.load).  The files come from the
// directory SAGEBRUSH_PACKAGES, else the bundle's own copies, else the
// repository's packages/.
export const PKG_VIRTUAL = "/$pyjs/packages";
type PackageEntry = { dir: string; root: string; manifest_sha256: string; files: Record<string, string>; pypi?: { known?: unknown[] } };
type Registry = { format: number; modules: Record<string, string>; packages: Record<string, PackageEntry> };
const embeddedPackages: { registry: Registry; files: Record<string, string> } | undefined = (globalThis as any).__SAGEBRUSH_PACKAGES__;
let registry: Registry | null | undefined;
function packageRegistry(): Registry | null {
  if (registry !== undefined) return registry;
  let r: Registry | null = null;
  if (embeddedPackages !== undefined) r = embeddedPackages.registry;
  else {
    try {
      r = JSON.parse(readFileSync(resolvePath(__dirname, "../../packages/registry.json"), "utf8"));
    } catch {}
  }
  return (registry = r);
}
function packagesDir(): string {
  // (a host's package folder, read with raw fs: never while confined; the bundle's own copies then)
  const env = isConfined() ? undefined : process.env.SAGEBRUSH_PACKAGES;
  if (env) return resolvePath(env);
  return embeddedPackages !== undefined ? PKG_VIRTUAL : resolvePath(__dirname, "../../packages");
}
// (checked files by path, and each mounted package's directory)
const mounted = new Map<string, string>();
const mountedBases: string[] = [];
const mountedRoots = new Map<string, string>();
// (the repository path of a mounted file, for the catalog's source links,
// and its package path "<dir>/<path>", for precompiled code)
const repoPaths = new Map<string, string>();
const pkgKeys = new Map<string, string>();
const packageName = (id: string) => id.slice(0, id.lastIndexOf("@"));
// A package's file: its bytes and text, or null if it isn't there
function readPackageFile(dir: string, pkg: PackageEntry, path: string): { bytes: Uint8Array; text: string } | null {
  if (dir === PKG_VIRTUAL) {
    const files = embeddedPackages!.files, key = pkg.dir + "/" + path;
    if (!Object.hasOwn(files, key)) return null;
    let text: string;
    try {
      text = files[key];
    } catch (e: any) {
      // (the browser's worker: a chunk it could not fetch, web/lib-lazy.ts)
      throw (R.T as any).ImportError(String(e?.message ?? e));
    }
    return { bytes: new TextEncoder().encode(text), text };
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(join(dir, pkg.dir, path));
  } catch {
    return null;
  }
  return { bytes, text: bytes.toString("utf8") };
}
// Mount package `id` (once): every file read and checked before any of it
// runs.  Its Python root, as a directory.
function mountPackage(id: string, name: string): string {
  const done = mountedRoots.get(id);
  if (done !== undefined) return done;
  const pkg = packageRegistry()!.packages[id];
  if (!pkg) throw (R.T as any).ImportError(`the registry names ${id} for '${name}' but has no entry for it`);
  const dir = packagesDir(), base = pathJoin(dir, pkg.dir);
  const got = new Map<string, { text: string; path: string }>();
  // (in the browser's worker the pins come with the package's chunk, fetched now: web/lib-lazy.ts)
  let pins: Record<string, string>;
  try {
    pins = pkg.files;
  } catch (e: any) {
    throw (R.T as any).ImportError(String(e?.message ?? e));
  }
  for (const path of Object.keys(pins).sort()) {
    const f = readPackageFile(dir, pkg, path);
    if (f === null) {
      const e = R.T.ModuleNotFoundError(`No module named '${name}' (it is in ${packageName(id)}, which is not installed here)`);
      e.name = name;
      throw e;
    }
    if (sha256Hex(f.bytes) !== pins[path]) throw (R.T as any).ImportError(`${packageName(id)}: ${path} is not the file this build pinned`);
    // (its modules, and its data files: what open() reads beside them, src/runtime/modules.ts's carried)
    got.set(pathJoin(base, path), { text: f.text, path });
  }
  for (const [p, { text, path }] of got) {
    mounted.set(p, text);
    repoPaths.set(p, "packages/" + pkg.dir + "/" + path);
    pkgKeys.set(p, pkg.dir + "/" + path);
  }
  mountedBases.push(base);
  const root = pathJoin(base, pkg.root);
  mountedRoots.set(id, root);
  return root;
}
// The [source, filename] of module `name` from a package (with `main`, a
// package's __main__ instead of its __init__), or null if no package has it
function packageModule(name: string, main: boolean): [string, string] | null {
  const reg = packageRegistry();
  if (reg === null || !Object.hasOwn(reg.modules, name)) return null;
  // (a submodule only of a package, as CPython has it: a parent that is a
  // module without __path__, a user's parent.py say, has no submodules, and
  // a package's never attaches to it; an empty __path__ is a package's)
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    const parent = R.sysModules.$m.get(name.slice(0, dot));
    if (parent === undefined || parent === null || parent.__path__ === undefined) return null;
  }
  const id = reg.modules[name];
  const at = pathJoin(mountPackage(id, name), ...name.split("."));
  for (const p of [pathJoin(at, main ? "__main__.py" : "__init__.py"), at + ".py"]) {
    const text = mounted.get(p);
    if (text !== undefined) return [text, p];
  }
  throw (R.T as any).ImportError(`${packageName(id)} has no file for module '${name}'`);
}
/** The top-level module names the registry's packages provide. */
export function packageModuleNames(): string[] {
  const reg = packageRegistry();
  return reg === null ? [] : Object.keys(reg.modules).filter((m) => !m.includes("."));
}
// The __main__ modules `-m` ran (src/cli.ts execModuleAsMain): CPython gives those a spec, so importlib.resources.files()
// resolves them to their directory, where a script's __main__ (no spec) raises. Kept here, not in the module's own
// mutable globals, which a script may set as it likes (PEP 366's __package__).
const ranByDashM = new WeakSet<object>();
export function markRunByDashM(m: object): void {
  ranByDashM.add(m);
}
R.builtins.__pyjs_run_by_m__ = (m: any) => m !== null && typeof m === "object" && ranByDashM.has(m);
// (the catalog's source links, lib/_catalog.py: JSON of a mounted file's
// path in the repository and its text, or null)
R.builtins.__pyjs_package_file__ = (p: any) => {
  const rel = repoPaths.get(String(p));
  return rel === undefined ? null : JSON.stringify([rel, mounted.get(String(p))]);
};
// (the registry as JSON, or null: the curated PyPI packages' search entries,
// lib/_python_docsearch.py)
R.builtins.__pyjs_package_registry__ = () => {
  const reg = packageRegistry();
  return reg === null ? null : JSON.stringify(reg);
};
// (one package's known differences from CPython as JSON: apart, since a browser's registry has them in the package's own
// chunk, web/lib-lazy.ts, fetched when they are asked for)
R.builtins.__pyjs_package_known__ = (id: any) => {
  const packages = packageRegistry()?.packages ?? {};
  return JSON.stringify((Object.hasOwn(packages, String(id)) ? packages[String(id)].pypi?.known : undefined) ?? []);
};
// (the active optional set's distributions as JSON, {name: version}, or null without a set: importlib.metadata.version
// answers for them, lib/importlib/metadata)
R.builtins.__pyjs_optional_distributions__ = () => {
  if (optional === null) return null;
  const out: Record<string, string> = {};
  for (const p of optional.plan.packages.values()) if (p.distribution !== null) out[p.distribution.name] = p.distribution.version;
  return JSON.stringify(out);
};
/** Tests only: replace the registry (null: none). */
export function setPackageRegistry(r: Registry | null): void {
  registry = r;
}

// `python -m name`: the source of module `name` (a package runs its
// __main__), found as an import would, without importing it.
export function findModuleSource(name: string): [string, string] | null {
  const sys = R.importModule("sys");
  const parts = name.split(".");
  let dirs: string[] = pathDirs(sys.path);
  if (parts.length > 1) {
    const parent = R.importModule(parts.slice(0, -1).join("."));
    dirs = parent?.__path__ ? pathDirs(parent.__path__) : [];
  }
  const leaf = parts[parts.length - 1];
  let found: [string, string] | null = null;
  for (const d of dirs) {
    const main = pathJoin(d, leaf, "__main__.py");
    const file = pathJoin(d, leaf + ".py");
    if (fileExists(main)) found = [fileRead(main), main];
    else if (fileExists(file)) found = [fileRead(file), file];
    if (found !== null) break;
  }
  found ??= packageModule(name, true) ?? optionalModule(name, true);
  // (an optional set's file, however found, is refused as an import is while grading is armed: execFile)
  const k = found === null ? undefined : optKeys.get(found[1]);
  if (k !== undefined) gradedFile(k.id, name);
  return found;
}

// Optional packages (optional/<name>/; src/pkgset.ts; plan-modular-packages-r4):
// a runtime has at most one package set, the one its document pins.  The host
// admits the set's index (installPackageSet) and supplies a function that
// returns a chunk's bytes; a module is looked up only after sys.path, the
// library and the bundled registry.  A package's dependencies are mounted
// first; each chunk and file is checked (src/pkgset.ts checkChunk) before any
// of the package is mounted, at /$pyjs/optional/<set>/<dir>/, apart from
// every other mount.  Its precompiled code, if the set has it for this build,
// is kept in its own store and used only for its own files.
export const OPT_VIRTUAL = "/$pyjs/optional";
export type ChunkFetch = (ref: ChunkRef, what: string) => Uint8Array;
let optional: { plan: SetPlan; fetch: ChunkFetch } | null = null;
const optKeys = new Map<string, { id: string; path: string }>(); // mounted file -> its package and path in it
const optPre = new Map<string, { module: string; code: string; lineMap: unknown[] }>(); // file + "\0py"/"\0sage"
const optMounted = new Map<string, string>(); // package id -> its Python root
const optModules = new WeakMap<object, string>(); // a module object the set's files made -> its package id
// The set's first use, said once: the first time any of its packages is
// mounted (an import, not the index's install), for the page to pin the set
// in the notebook then (web/index.html, plan-modular-packages-r4 §4.4 as
// amended Nov 4: pinned at first use of the set, to the same S that import used).
let onUse: ((S: string) => void) | null = null;
let useSaid = false;
/** Called once with the set's id, the first time one of its packages is mounted (web/worker.ts). */
export function onOptionalUse(f: (S: string) => void): void {
  onUse = f;
}
/** This core's build id, as optional sets' precompiled code and costs are keyed (an unbundled build has none: 0s, which no set uses). */
export function coreBuildId(): string {
  const b = (globalThis as any).__SAGEBRUSH_BUILD_ID__;
  return typeof b === "string" && /^[0-9a-f]{16}$/.test(b) ? b : "0".repeat(16);
}
// (the names a set may not take: the library's modules, builtin modules and
// the bundled packages', and their directories; plan §4.1 rule 4)
export function reservedNames() {
  const reg = packageRegistry();
  const lib = libDir();
  return {
    isCoreModule(name: string) {
      if (isBuiltinModule(name)) return true;
      if (reg !== null && Object.hasOwn(reg.modules, name)) return true;
      const rel = name.split(".").join("/");
      return fileExists(pathJoin(lib, rel + ".py")) || fileExists(pathJoin(lib, rel, "__init__.py"));
    },
    bundledDirs: new Set(reg === null ? [] : Object.values(reg.packages).map((p) => p.dir)),
  };
}
/**
 * Admit package set `S` from its index's bytes and use it for this runtime;
 * `fetch` returns a chunk's bytes (the host's: a cache, a fetch, the grader
 * child's modules).  Once per runtime: the same set again is a no-op, another
 * one is refused (plan §4.1, §4.4).  Throws a PkgsetError, having changed nothing.
 */
export function installPackageSet(S: string, index: Uint8Array, fetch: ChunkFetch): SetPlan {
  if (optional !== null) {
    if (optional.plan.S === S) return optional.plan;
    throw new PkgsetError(`this session uses package set ${optional.plan.S.slice(0, 12)}; reopen it to use ${S.slice(0, 12)}`);
  }
  const plan = admitIndex(S, index, coreBuildId(), reservedNames());
  optional = { plan, fetch };
  return plan;
}
/** The top-level module names this runtime's optional package set provides (none without one). */
export function optionalModuleNames(): string[] {
  return optional === null ? [] : [...optional.plan.modules.keys()].filter((m) => !m.includes("."));
}
/** This runtime's package set id, or null. */
export function packageSetId(): string | null {
  return optional === null ? null : optional.plan.S;
}
// The optional packages (optional/<name>/sagebrush.json), by the top-level module each provides, for the hint after
// an import no loader satisfied (#3719).  Written here, not read from optional/, which is no input of the core's
// build; test/optional-hint.test.ts keeps it in step with the manifests.
const OPTIONAL_PACKAGES: ReadonlyMap<string, string> = new Map([
  ["PIL", "@sagebrush/pil"],
  ["numba", "@sagebrush/numba"],
  ["pandas", "@sagebrush/pandas"],
  ["sklearn", "@sagebrush/sklearn"],
  ["sklearn_datasets", "@sagebrush/sklearn-datasets"],
  ["torch", "@sagebrush/torch"],
]);
/**
 * The hint after a ModuleNotFoundError for `name` (its exception's .name), when `name` is the top-level module of an
 * optional package this runtime's package set doesn't provide: which package it is, and `how` to load it (the
 * host's own words).  A line ending in "\n", or null.  (.name is set only where no loader found the module, so a
 * user's own module of the name still wins; a dotted name, a missing submodule, has no hint.)
 */
export function optionalPackageHint(name: unknown, how: string): string | null {
  if (typeof name !== "string") return null;
  const pkg = OPTIONAL_PACKAGES.get(name);
  if (pkg === undefined || (optional !== null && optional.plan.modules.has(name))) return null;
  const why = optional === null ? "no package set is loaded" : `the package set in use (${optional.plan.S.slice(0, 12)}) does not include it`;
  return `'${name}' is in Sagebrush's optional package ${pkg}, and ${why}: ${how}.\n`;
}
// An ImportError for `name` if package `id` or any of its dependencies is one
// no grade may use yet (src/pkgset.ts gradingExcluded); the caller has seen
// that a grading allowance is armed.
function refuseGraded(id: string, name: string): void {
  for (const dep of optional!.plan.closure.get(id)!) {
    const why = gradingExcluded(dep);
    if (why === null) continue;
    const err = (R.T as any).ImportError(`No module named '${name}' in a graded run: ${dep} is ${why}`);
    err.name = name;
    throw err;
  }
}
// Mount package `id` and its dependencies (each once): all of a package's
// chunks are fetched and checked before any of it is mounted.
function mountOptional(id: string, name: string): string {
  const { plan, fetch } = optional!;
  // (a package no grade may use yet, while a grading allowance is armed: refused, mounted or not; src/pkgset.ts)
  if (Atomics.load(INTR, 0) & INTR_GRADING) refuseGraded(id, name);
  const done = optMounted.get(id);
  if (done !== undefined) return done;
  for (const dep of plan.closure.get(id)!) {
    if (optMounted.has(dep)) continue;
    const p = plan.packages.get(dep)!;
    const build = coreBuildId();
    let src: SrcChunk, pre: PreChunk | null = null;
    try {
      src = checkChunk(plan, dep, "src", build, fetch(p.src, `${dep} (source)`)) as SrcChunk;
      if (p.pre[build]) pre = checkChunk(plan, dep, "pre", build, fetch(p.pre[build], `${dep} (precompiled)`)) as PreChunk;
    } catch (e: any) {
      const err = (R.T as any).ImportError(`No module named '${name}' could be loaded: ${String(e?.message ?? e)}`);
      err.name = name;
      throw err;
    }
    const base = pathJoin(OPT_VIRTUAL, plan.S, p.dir);
    for (const [path, text] of src.files) {
      const f = pathJoin(base, path);
      mounted.set(f, text);
      optKeys.set(f, { id: dep, path });
    }
    if (pre !== null) for (const e of pre.entries) optPre.set(pathJoin(base, e.path) + (e.sage ? "\0sage" : "\0py"), { module: e.module, code: e.code, lineMap: e.lineMap });
    mountedBases.push(base);
    optMounted.set(dep, pathJoin(base, p.root));
  }
  if (!useSaid) {
    useSaid = true;
    onUse?.(plan.S);
  }
  return optMounted.get(id)!;
}
// The [source, filename] of module `name` from this runtime's optional set, or null
function optionalModule(name: string, main: boolean): [string, string] | null {
  if (optional === null || !optional.plan.modules.has(name)) return null;
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    const parent = R.sysModules.$m.get(name.slice(0, dot));
    if (parent === undefined || parent === null || parent.__path__ === undefined) return null;
  }
  const id = optional.plan.modules.get(name)!;
  const at = pathJoin(mountOptional(id, name), ...name.split("."));
  for (const p of [pathJoin(at, main ? "__main__.py" : "__init__.py"), at + ".py"]) {
    const text = mounted.get(p);
    if (text !== undefined) return [text, p];
  }
  throw (R.T as any).ImportError(`${id} has no file for module '${name}'`);
}
/**
 * Mount the packages that provide `modules` (and their dependencies) now,
 * without importing them: the grader's Dynamic Worker child calls this at its
 * top level, so every chunk is checked and mounted in its startup, where
 * code may be generated (plan §4.5), whichever cell first imports them.
 * The ids mounted, dependencies first.
 */
export function premountPackages(modules: string[]): string[] {
  if (optional === null) return [];
  const ids: string[] = [];
  for (const name of modules) {
    const id = optional.plan.modules.get(name);
    if (id === undefined) continue;
    mountOptional(id, name);
    for (const d of optional.plan.closure.get(id)!) if (!ids.includes(d)) ids.push(d);
  }
  return ids;
}
/** A chunk reader over bytes the host already has (the grader's child: its {json}/{data} modules), by SHA-256. */
export function chunksFrom(entries: Iterable<[string, Uint8Array]>): ChunkFetch {
  const m = new Map(entries);
  return (ref) => {
    const b = m.get(ref.sha256);
    if (b === undefined) throw new PkgsetError(`chunk ${ref.sha256.slice(0, 12)} was not given to this runtime`);
    return b;
  };
}
/** Tests only: forget this runtime's package set (a real runtime never does: a new set means a new runtime). */
export function resetPackageSetForTests(): void {
  for (const [f] of optKeys) mounted.delete(f);
  for (let i = mountedBases.length - 1; i >= 0; i--) if (mountedBases[i].startsWith(OPT_VIRTUAL + "/")) mountedBases.splice(i, 1);
  optKeys.clear();
  optPre.clear();
  optMounted.clear();
  optional = null;
}

export { initParser, R };
