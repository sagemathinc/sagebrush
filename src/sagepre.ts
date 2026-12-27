// Sage's preparser (sage/repl/preparse.py), for what Python's grammar cannot
// express; `^`, `^^` and exact division are handled by the grammar and the
// runtime instead.  It rewrites source text, line by line where possible so
// that line numbers stay (column offsets may shift), and never inside string
// literals or comments:
//
//   [a..b], [a,b..c], (a..b)   ellipsis_range(a,Ellipsis,b), ellipsis_iter(...)
//   100r, 1.5r                 raw Python literals: 100, 1.5
//   2j, 1e-400j                ComplexNumber(0, '2'), ComplexNumber(0, '1e-400')
//   2jr, 2rj                   a raw Python complex literal: 2j
//   1.5, 2e3                   RealNumber('1.5'), RealNumber('2e3')
//   12.factor()                (12).factor()
//   R.0                        R.gen(0)
//   R.<x,y> = ...              R = ...; (x, y,) = R._first_ngens(2)
//   f(x, y) = expr             __tmp__=var("x,y"); f = symbolic_expression(expr).function(x,y)
//
// An f-string's fields are code (a t-string's too), read as Python 3.12 and later read them: src/py-scan.ts.
import { PyScanner, type PyFrame } from "./py-scan";

/** Code, the source itself or an f-string field's expression, with its strings and comments taken out: each is a
 *  placeholder \0N\0 in the text (a string's prefix stays before it). */
type Code = {
  text: string;
  lits: (string | FString)[];
  /** The quotes of the one-quote f-strings around it, and whether these are two or more, one in a field of another. */
  quotes: string;
  nested: boolean;
};
/** An f-string from its opening quote on: its text as written and its fields' expressions. */
type FString = { parts: (string | Code)[]; quotes: string };

// The f-strings and fields open at once that are read: past 149 f-strings, each with a field and two more in its format
// specs, Python refuses the source ("too many nested f-strings or t-strings")
const PY_MAX_FRAMES = 1000;

/** The source's code, and every field's in the order they open (so an inner one comes after those around it); null
 *  when f-strings are nested past Python's limit. In one pass, whatever the nesting. */
export function readCode(source: string): Code[] | null {
  const scan = new PyScanner();
  const root: Code = { text: "", lits: [], quotes: "", nested: false }, all = [root];
  // (what the text read goes to: a Code, or the f-string that a field's conversion and format spec belong to)
  const into: (Code | FString)[] = [root];
  let at = 0; // (the text before it is placed)
  const place = (i: number) => {
    const t = into[into.length - 1], s = source.slice(at, i);
    if (s) {
      if ("lits" in t) t.text += s;
      else t.parts.push(s);
    }
    at = i;
  };
  const literal = (code: Code, lit: string | FString) => { code.text += `\0${code.lits.push(lit) - 1}\0`; };
  for (let i = 0; i < source.length;) {
    const from = i, t = into[into.length - 1];
    i = scan.step(source, i);
    if (scan.stack.length > PY_MAX_FRAMES) return null;
    if (scan.token === "comment" && "lits" in t) {
      place(from);
      literal(t, source.slice(from, at = i));
    } else if (scan.token === "open") {
      const str = scan.top as PyFrame & { k: "str" };
      if (str.f) {
        place(from);
        // (one in a conversion, x!f"a", which Python refuses, is more of the text around it)
        const f: FString = { parts: "lits" in t ? [] : t.parts, quotes: t.quotes + (str.q.length === 1 ? str.q : "") };
        if ("lits" in t) literal(t, f);
        into.push(f);
      } else {
        const depth = scan.stack.length;
        while (i < source.length && scan.stack.length >= depth) i = scan.step(source, i);
        if ("lits" in t) {
          place(from);
          literal(t, source.slice(from, at = i));
        }
      }
    } else if (scan.token === "field") {
      place(i);
      // (into: the source, an f-string, a field of it, an f-string there, ...)
      const code: Code = { text: "", lits: [], quotes: (t as FString).quotes, nested: into.length > 2 };
      (t as FString).parts.push(code);
      all.push(code);
      into.push(code);
    } else if (scan.token === "conv" || scan.token === "spec" || scan.token === "end") {
      place(from);
      if ("lits" in t) into.pop();
    } else if (scan.token === "close" || scan.token === "broken") {
      place(i);
      into.pop();
    }
  }
  place(source.length);
  return all;
}

// Python's tokenizer refuses brackets nested deeper than this ("too many
// nested parentheses", its MAXLEVEL)
const PY_MAX_NESTING = 200;

/** [a..b] -> (ellipsis_range(a,Ellipsis,b)), (a..b) -> (ellipsis_iter(...)).
 *
 *  Each `..` (not part of `...`, Python's Ellipsis) rewrites the innermost
 *  ( or [ around it, its brackets of any kind counted, if that one is closed
 *  (a { or an unclosed one: the `..` stays).  The `..` are taken left to
 *  right, and one rewrites its whole block, so a later `..` inside it goes
 *  with it; a block rewritten earlier inside a later one is part of the
 *  later one's text.  In one pass: the brackets matched once, the `..`
 *  visited once, each rewritten block's text made once from its own.  (It
 *  rewrote the source and searched again from the start for each `..`, and
 *  scanned across the source for each one's block: (number of `..`) x
 *  (length), minutes for a 1 MiB file.)  Code nested past Python's limit is
 *  left as it is: Python refuses it whatever this does. */
export function parseEllipsis(code: string): string {
  let ix = code.indexOf("..");
  if (ix === -1) return code;
  const n = code.length;
  // each open bracket's matching close (-1: none), and the innermost open
  // bracket at each `..` (a close with nothing open matches nothing)
  const close = new Int32Array(n).fill(-1);
  // (at each `..`'s first dot: its innermost open bracket, plus 1; 0 for none)
  const inner = new Int32Array(n);
  const stack = new Int32Array(PY_MAX_NESTING + 1);
  let depth = 0;
  for (let i = 0; i < n; i++) {
    const c = code.charCodeAt(i);
    if (c === 40 || c === 91 || c === 123) {
      // ( [ {
      if (depth === PY_MAX_NESTING) return code;
      stack[depth++] = i;
    } else if (c === 41 || c === 93 || c === 125) {
      // ) ] }
      if (depth > 0) close[stack[--depth]] = i;
    } else if (c === 46 && code.charCodeAt(i + 1) === 46) inner[i] = depth ? stack[depth - 1] + 1 : 0;
  }
  // the blocks rewritten, by their open bracket: [start, end), as the `..`
  // come, left to right
  const blocks: [number, number][] = [];
  while (ix !== -1) {
    if (code[ix + 2] === "." || code[ix - 1] === ".") {
      // `...` is Python's Ellipsis
      ix = code.indexOf("..", ix + 3);
      continue;
    }
    const s = inner[ix] - 1;
    if (s < 0 || code[s] === "{" || close[s] < 0) {
      ix = code.indexOf("..", ix + 2);
      continue;
    }
    blocks.push([s, close[s] + 1]);
    // (the block's own `..` go with it)
    ix = code.indexOf("..", close[s] + 1);
  }
  if (!blocks.length) return code;
  // innermost first: a block's text is made from its source with the blocks
  // inside it already made
  blocks.sort((a, b) => a[0] - b[0]);
  // (a made block's text, as parts: strings and the made blocks inside it, so a block's text is not copied into each
  // block around it; and whether a block around it would change it: a , , or a ; left in it.  One starts with ( and
  // ends with ), so no .., , , or trailing , runs across its edges)
  type Made = { parts: (string | Made)[]; residue: boolean };
  const made = new Map<number, Made>();
  const flat = (m: Made): string => {
    const out: string[] = [];
    const todo: (string | Made)[] = [m];
    while (todo.length) {
      const p = todo.pop()!;
      if (typeof p === "string") out.push(p);
      else for (let i = p.parts.length - 1; i >= 0; i--) todo.push(p.parts[i]);
    }
    return out.join("");
  };
  const pieces = (lo: number, hi: number, k: number): (string | Made)[] => {
    // [lo, hi) of the source as its own text and the made blocks in it, from blocks[k] on
    const out: (string | Made)[] = [];
    let at = lo;
    for (; k < blocks.length && blocks[k][0] < hi; k++) {
      const [s, e] = blocks[k];
      if (s < at) continue;
      out.push(code.slice(at, s), made.get(s)!);
      at = e;
    }
    out.push(code.slice(at, hi));
    return out;
  };
  const RESIDUE = /,\s*,|;/;
  for (let k = blocks.length - 1; k >= 0; k--) {
    const [s, e] = blocks[k];
    const head = `(ellipsis_${code[s] === "[" ? "range" : "iter"}(`;
    if (k + 1 >= blocks.length || blocks[k + 1][0] >= e) {
      // (no block made inside it, the common case: its own text)
      let args = code.slice(s + 1, e - 1).replace(/\.\./g, ",Ellipsis,").replace(/,\s*,/g, ",").replace(/,\s*$/, "");
      args = args.replace(/;\s*/, ", step=");
      made.set(s, { parts: [head + args + "))"], residue: RESIDUE.test(args) });
      continue;
    }
    const ps = pieces(s + 1, e - 1, k + 1);
    if (ps.some((p) => typeof p !== "string" && p.residue)) {
      // (the rewrite of the whole text, a block inside included, as it was)
      let args = ps.map((p) => (typeof p === "string" ? p : flat(p))).join("").replace(/\.\./g, ",Ellipsis,").replace(/,\s*,/g, ",").replace(/,\s*$/, "");
      args = args.replace(/;\s*/, ", step=");
      made.set(s, { parts: [head + args + "))"], residue: RESIDUE.test(args) });
      continue;
    }
    // (the same rewrite, of the block's own text only: the made blocks in it have nothing it would change)
    const own = ps.map((p) => (typeof p === "string" ? p.replace(/\.\./g, ",Ellipsis,").replace(/,\s*,/g, ",") : p));
    own[own.length - 1] = (own[own.length - 1] as string).replace(/,\s*$/, "");
    for (let i = 0; i < own.length; i += 2) {
      if ((own[i] as string).includes(";")) {
        own[i] = (own[i] as string).replace(/;\s*/, ", step=");
        break;
      }
    }
    // a trailing step=... keeps working: [1..3, step=0.5]
    const residue = own.some((p, i) => (i % 2 === 0 ? RESIDUE.test(p as string) : (p as Made).residue));
    made.set(s, { parts: [head, ...own, "))"], residue });
  }
  return flat({ parts: pieces(0, n, 0), residue: false });
}

// A number not preceded by an identifier character (of any script: xʹ2 is a
// name) or a dot.
const NUM = /(?<![\p{L}\p{N}\p{Mn}_.\0])((?:\d[\d_]*\.(?:\d[\d_]*)?|\.\d[\d_]*|\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)([jJ][rR]|[rR][jJ]|[rRjJ]|)(?![\p{L}\p{N}_])/gu;

// (the frontend reads 3r as +3: to it a Python int is no Integer of Sage's)
let markRaw = false;

/** Numeric literals: raw suffixes, reals as RealNumber, 12.factor(). */
export function preparseNumbers(code: string): string {
  // 12.factor() -> (12).factor(), but not 1.e5, 1.5 or 3.j
  code = code.replace(/(?<![\p{L}\p{N}\p{Mn}_.\0])(\d[\d_]*)\.(?=[A-Za-z_])(?![eE][+-]?\d)(?![jJ][rR]?(?![\p{L}\p{N}_]))/gu, "($1).");
  return code.replace(NUM, (all, num: string, suffix: string, at: number) => {
    if (suffix === "r" || suffix === "R") // a raw Python literal (a case pattern has no unary plus)
      return markRaw && /^\d+$/.test(num) && !/(?:^|[\r\n])[ \t]*case\b[^\r\n]*$/.test(code.slice(0, at)) ? "+" + num : num;
    if (suffix.length === 2) return num + "j"; // 2jr: a raw Python complex
    // (an imaginary literal is Sage's, as its preparser makes it: not a Python complex, which rounds 1e-400j to 0 and
    // 1e400j to infj before Sage sees it)
    // (one whose underscores Python refuses, 1__2j or 1_j, stays: its SyntaxError, as Sage's)
    if (suffix) return /__|^_|_$|_(?!\d)|(?<!\d)_/.test(num) ? all : `ComplexNumber(0, '${num}')`;
    if (/^0[xXoObB]/.test(num)) return all;
    // (a real keeps its underscores, as Sage writes it: f"{1_000.5=}" shows RealNumber('1_000.5'); one whose
    // underscores Python refuses, 1__0.5, stays, for its SyntaxError)
    if (/[.eE]/.test(num)) return /__|^_|_$|_(?!\d)|(?<!\d)_/.test(num) ? all : `RealNumber('${num}')`;
    return num;
  });
}

// (names as Python allows them: letters of any script, e.g. the reactive
// notebook's page-order scoping renames K to Kʹ2)
const GENS = /^(\s*)([\p{L}_][\p{L}\p{N}_]*)\.<\s*([\p{L}_][\p{L}\p{N}_\s,]*)>\s*=\s*(.+?)\s*$/u;
function generators(line: string, lits: Code["lits"]): string {
  // (a comment after the declaration stays after it: P.<t> = QQ[]  # c; it
  // was part of the constructor, which then took no names)
  const hash = commentStart(line, lits);
  const code = hash < 0 ? line : line.slice(0, hash).trimEnd();
  if (!code.includes(".<")) return line;
  // (each statement of the line, as Sage: z = 1; P.<t> = QQ[]; S.<u> = QQ[])
  const parts = statements(code);
  const out = parts.map(generator);
  return out.every((o, i) => o === parts[i]) ? line : out.join(";") + (hash < 0 ? "" : line.slice(hash));
}

function generator(stmt: string): string {
  const m = GENS.exec(stmt);
  if (!m) return stmt;
  const [, indent, name, gens, all] = m;
  const names = gens.split(",").map((g) => g.trim()).filter(Boolean);
  // (the generators' printed names are as written: the reactive notebook's
  // page-order scoping binds aʹ2 to a generator still called a)
  const shown = (n: string) => n.replace(/ʹ\d+$/, "");
  const tuple = `(${names.map((n) => `'${shown(n)}'`).join(", ")},)`;
  let rhs = all.trimEnd();
  if (rhs.endsWith("[[]]")) rhs = rhs.slice(0, -4) + `[[${names.map((n) => `'${shown(n)}'`).join(", ")}]]`;
  else if (rhs.endsWith("[]")) rhs = rhs.slice(0, -2) + `[${tuple}]`;
  else if (rhs.endsWith("()")) rhs = rhs.slice(0, -1) + `names=${tuple})`;
  else if (rhs.endsWith(")")) rhs = rhs.slice(0, -1) + `, names=${tuple})`;
  return `${indent}${name} = ${rhs}; (${names.join(", ")},) = ${name}._first_ngens(${names.length})`;
}

/** A line's statements: split at each ';' outside brackets (its strings and comment are placeholders), in one pass;
 *  joined with ';' they are the line again. */
function statements(s: string): string[] {
  const out: string[] = [];
  let depth = 0, at = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === ";" && depth === 0) {
      out.push(s.slice(at, i));
      at = i + 1;
    }
  }
  out.push(s.slice(at));
  return out;
}

/** The index of a line's comment, the placeholder of a literal starting with '#', or -1. */
function commentStart(s: string, lits: Code["lits"]): number {
  for (const m of s.matchAll(/\0(\d+)\0/g)) {
    const lit = lits[+m[1]];
    if (typeof lit === "string" && lit.startsWith("#")) return m.index;
  }
  return -1;
}

// f(x,y) = expr at the start of a statement (Sage's preparse_calculus).
const CALC = /^(\s*)([\p{L}_][\p{L}\p{N}_]*)\s*\(([^()=]+)\)\s*=(?!=)\s*(.+)$/u;
function calculus(line: string, lits: Code["lits"]): string {
  // (a comment after the definition stays after it: f(x) = x^2  # c)
  const hash = commentStart(line, lits);
  const code = hash < 0 ? line : line.slice(0, hash);
  // (each statement of the line, as Sage: z = 1; f(t) = t^2; g(u) = u)
  const parts = statements(code);
  const out = parts.map(definition);
  return out.every((o, i) => o === parts[i]) ? line : out.join(";") + (hash < 0 ? "" : "  " + line.slice(hash));
}

function definition(stmt: string): string {
  const m = CALC.exec(stmt);
  if (!m) return stmt;
  const [, indent, f, args, expr] = m;
  const vars = args.split(",").map((v) => v.trim());
  if (!vars.every((v) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(v))) return stmt;
  return `${indent}__tmp__=var("${vars.join(",")}"); ${f} = symbolic_expression(${expr.trim()}).function(${vars.join(",")})`;
}

// A name, any Python identifier (\u2163A, a\u00b7in, one with a combining mark), or a closing bracket, then .0 (or .0r,
// .0L and .0l, as Sage)
const GEN = /((?<!\p{ID_Continue})[\p{ID_Start}_]\p{ID_Continue}*|[)\]])\.([0-9]+)(?:[rRlL](?!\p{ID_Continue}))?/gu;
// A keyword is no name: return.5 and x if y else.5 have the number .5, as in Python (Sage 10.10 writes return.gen(5), a
// SyntaxError)
const WORD_NUM = /(?<!\p{ID_Continue})(and|as|assert|await|del|elif|else|for|from|if|import|in|is|lambda|not|or|raise|return|while|with|yield)(?=\.[0-9])/gu;

function expression(code: string): string {
  let L = parseEllipsis(code);
  // R.0 -> R.gen(0), QQ['x'].0, C.0.ideal(), whatever follows: M.0 in M,
  // M.0in M, R.0(3); before the numbers, which would read .0 as a float
  L = L.replace(WORD_NUM, "$1 ").replace(GEN, "$1.gen($2)");
  return preparseNumbers(L);
}

/** The source with each piece of its code, the fields' too, rewritten by f; strings and comments stay (null: f-strings
 *  nested past Python's limit).  k is 0 for the source's own code. */
function rewrite(source: string, f: (c: Code, k: number) => string): string | null {
  const all = readCode(source);
  if (!all) return null;
  // (inner fields first, so each one's text is made once from theirs, without recursion)
  const done = new Map<Code, string>();
  for (let k = all.length - 1; k >= 0; k--) {
    const { lits } = all[k];
    done.set(all[k], f(all[k], k).replace(/\0(\d+)\0/g, (_, n: string) => {
      const lit = lits[+n];
      return typeof lit === "string" ? lit : lit.parts.map((p) => (typeof p === "string" ? p : done.get(p)!)).join("");
    }));
  }
  return done.get(all[0])!;
}

/** The source with f applied to its code, not to its strings and comments (each a placeholder \0N\0 in what f gets). */
export function mapCode(source: string, f: (code: string) => string): string {
  return source.includes("\0") ? source : rewrite(source, (c) => f(c.text)) ?? source;
}

/** The whole preparser, on a module's source (raws: for the frontend, which tells 3r from 3). */
export function preparse(source: string, raws = false): string {
  // (nothing to do without digits, .., R.<x> or f(x) = ...; and a NUL, which Python refuses, is the placeholders')
  if (!/\.\.|\d|\.<|\)\s*=(?!=)/.test(source) || source.includes("\0")) return source;
  return rewrite(source, ({ text, lits, quotes, nested }, k) => {
    markRaw = raws && !k;
    const L = expression(text);
    markRaw = false;
    if (nested) return requote(L, quotes);
    // (a line ends where Python's does, at a carriage return too; the ends are every second piece)
    return k ? L : L.split(/(\r\n|[\r\n])/).map((line, i) => (i % 2 ? line : calculus(generators(line, lits), lits))).join("");
  }) ?? source;
}

/** The strings the preparser added to a field, RealNumber('1.5'), in a quote none of the f-strings around it ends
 *  with, as Sage writes them: the other quote, or str().join(map(chr, [49, 46, 53])) when both are taken. */
function requote(code: string, quotes: string): string {
  if (!quotes.includes("'")) return code;
  if (!quotes.includes('"')) return code.replace(/'/g, '"');
  return code.replace(/'([^']*)'/g, (_, t: string) =>
    `str().join(map(chr, [${[...t].map((ch) => ch.codePointAt(0)).join(", ")}]))`);
}
