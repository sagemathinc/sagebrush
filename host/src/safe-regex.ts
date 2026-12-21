// (from the sb-host prototype, tag landing-spec-2026-12-20 = ce8d52e, src/safe-regex.ts; unchanged below this line)
// The regexes agents give the host's watches (a PR's comment_regex and log_regex, a file's regex, a repo's title_regex),
// matched in linear time: they run on the host's one thread over text other people write, so a backtracking engine
// (JS's RegExp) could be made to take seconds or forever by one pattern and one line. This compiles a restricted,
// JS-compatible syntax to an NFA and runs it as a Pike VM (all threads in step; each (state, position) visited once), so
// a test costs at most O(line length × program size): at most 2,000 × 500 steps here.
// Supported, with JS's meaning (no flags): literals; . (not a line break); [...] and [^...] with ranges and \d \w \s
// \D \W \S inside; \d \D \w \W \s \S \b \B; \t \n \r \f \v \0 \xHH \uHHHH; escaped punctuation; ^ and $ (the line's
// start and end); groups ( ), (?: ), (?<name> ) (a name as JS allows one, once; otherwise ignored); | ; * + ? {n} {n,} {n,m} (m at most 1000), and
// their lazy forms (only whether a line matches is asked, so lazy and greedy agree). A { that isn't a quantifier is a
// literal, as in JS.
// Refused: backreferences (\1, \k<name>), lookahead and lookbehind ((?= (?! (?<= (?<!), \p{...}, \c, any other escaped
// letter, a quantifier with nothing to repeat, and a pattern whose program would pass 500 steps (e.g. (a{100}){100}).
export type SafeRegex = { source: string; test(s: string): boolean };
type R<T> = { ok: true; value: T } | { ok: false; why: string };

type Pred = (c: number) => boolean;
type Node =
  | { t: "char"; p: Pred }
  | { t: "assert"; k: "^" | "$" | "b" | "B" }
  | { t: "cat"; xs: Node[] }
  | { t: "alt"; xs: Node[] }
  | { t: "rep"; x: Node; min: number; max: number }; // max -1: no limit

const MAX_PROG = 500, MAX_COUNT = 1000, MAX_WORK = 20_000;
const isDigit: Pred = (c) => c >= 48 && c <= 57;
const isWord: Pred = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
// (JS's \s: whitespace and line terminators)
const isSpace: Pred = (c) => c === 9 || c === 10 || c === 11 || c === 12 || c === 13 || c === 32 || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;
const isLineEnd: Pred = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const not = (p: Pred): Pred => (c) => !p(c);
// (a one-character predicate keeps its code, for class ranges like [\x41-\u00ff])
const eq = (x: number): Pred & { code: number } => Object.assign((c: number) => c === x, { code: x });

class Fail extends Error {}
function parse(src: string): Node {
  let i = 0;
  const names = new Set<string>();
  const fail = (why: string): never => { throw new Fail(why); };
  const peek = () => src[i];
  const hex = (n: number) => { const h = src.slice(i, i + n); if (!new RegExp(`^[0-9a-fA-F]{${n}}$`).test(h)) fail("a bad \\x or \\u escape"); i += n; return parseInt(h, 16); };
  /** An escape after its backslash: a predicate, or an assertion (outside a class). */
  function escape(inClass: boolean): Pred | { assert: "b" | "B" } {
    const c = src[i++];
    if (c === undefined) fail("a pattern can't end with \\");
    switch (c) {
      case "d": return isDigit; case "D": return not(isDigit);
      case "w": return isWord; case "W": return not(isWord);
      case "s": return isSpace; case "S": return not(isSpace);
      case "t": return eq(9); case "n": return eq(10); case "r": return eq(13); case "f": return eq(12); case "v": return eq(11);
      case "0": if (/[0-9]/.test(peek() ?? "")) fail("octal escapes aren't supported"); return eq(0);
      case "x": return eq(hex(2));
      case "u": return eq(hex(4));
      case "b": return inClass ? eq(8) : { assert: "b" };
      case "B": if (inClass) fail("\\B in a class isn't supported"); return { assert: "B" };
    }
    if (/[1-9]/.test(c)) fail("backreferences (\\1) aren't supported");
    if (c === "k") fail("backreferences (\\k<name>) aren't supported");
    if (/[A-Za-z]/.test(c)) fail(`\\${c} isn't supported`);
    return eq(c.charCodeAt(0));
  }
  function klass(): Node {
    const neg = peek() === "^"; if (neg) i++;
    const parts: Pred[] = [];
    let first = true;
    while (true) {
      if (i >= src.length) fail("an unclosed [");
      if (src[i] === "]" && !first) { i++; break; }
      if (src[i] === "]" && first) { i++; break; } // ([] matches nothing in JS; [^] anything)
      first = false;
      const atom = (): { p: Pred; code?: number } => {
        if (src[i] === "\\") { i++; const e = escape(true) as Pred & { code?: number }; return { p: e, code: e.code }; }
        const code = src.charCodeAt(i++); return { p: eq(code), code };
      };
      const a = atom();
      if (src[i] === "-" && src[i + 1] !== undefined && src[i + 1] !== "]") {
        i++;
        const b = atom();
        if (a.code === undefined || b.code === undefined) { parts.push(a.p, eq(45), b.p); continue; }
        if (b.code < a.code) fail("a class range out of order");
        const lo = a.code, hi = b.code; parts.push((c) => c >= lo && c <= hi);
      } else parts.push(a.p);
    }
    const any: Pred = (c) => parts.some((p) => p(c));
    return { t: "char", p: neg ? not(any) : any };
  }
  function atom(): Node | null {
    const c = peek();
    if (c === undefined || c === "|" || c === ")") return null;
    i++;
    if (c === "(") {
      if (src.startsWith("?:", i)) i += 2;
      else if (src.startsWith("?<", i) && !src.startsWith("?<=", i) && !src.startsWith("?<!", i)) { const end = src.indexOf(">", i); const name = end < 0 ? "" : src.slice(i + 2, end); if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name)) fail("a bad group name"); if (names.has(name)) fail("a group name used twice"); names.add(name); i = end + 1; }
      else if (src[i] === "?") fail("lookahead and lookbehind aren't supported");
      const x = alt();
      if (src[i] !== ")") fail("an unclosed (");
      i++;
      return x;
    }
    if (c === "[") return klass();
    if (c === ".") return { t: "char", p: not(isLineEnd) };
    if (c === "^") return { t: "assert", k: "^" };
    if (c === "$") return { t: "assert", k: "$" };
    if (c === "\\") { const e = escape(false); return typeof e === "function" ? { t: "char", p: e } : { t: "assert", k: e.assert }; }
    if (c === "*" || c === "+" || c === "?") fail("a quantifier with nothing to repeat");
    if (c === "{" && /^\d+(,\d*)?\}/.test(src.slice(i))) fail("a quantifier with nothing to repeat");
    return { t: "char", p: eq(c.charCodeAt(0)) };
  }
  function quantified(): Node | null {
    const a = atom();
    if (!a) return null;
    const c = peek();
    let min: number, max: number;
    if (c === "*") { min = 0; max = -1; i++; }
    else if (c === "+") { min = 1; max = -1; i++; }
    else if (c === "?") { min = 0; max = 1; i++; }
    else if (c === "{" && /^\{(\d+)(,(\d*))?\}/.test(src.slice(i))) {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i))!;
      min = Number(m[1]); max = m[2] === undefined ? min : m[3] === "" ? -1 : Number(m[3]);
      if (min > MAX_COUNT || max > MAX_COUNT) fail(`a count is at most ${MAX_COUNT}`);
      if (max !== -1 && max < min) fail("a count out of order");
      i += m[0].length;
    } else return a; // (a { that isn't a count is a literal, as JS has it)
    if (peek() === "?") i++; // (lazy: the same answer to "does it match")
    if (a.t === "assert") fail("a quantifier on an anchor isn't supported");
    // (one quantifier an atom, as JS: a** and a{2}{3} are errors there)
    if (peek() === "*" || peek() === "+" || peek() === "?" || (peek() === "{" && /^\{\d+(,\d*)?\}/.test(src.slice(i)))) fail("a quantifier with nothing to repeat");
    return { t: "rep", x: a, min, max };
  }
  function cat(): Node { const xs: Node[] = []; let q; while ((q = quantified())) xs.push(q); return { t: "cat", xs }; }
  function alt(): Node { const xs = [cat()]; while (peek() === "|") { i++; xs.push(cat()); } return xs.length === 1 ? xs[0] : { t: "alt", xs }; }
  const n = alt();
  if (i < src.length) fail(src[i] === ")" ? "an unmatched )" : "unexpected input");
  return n;
}

// ---- the program: char (a predicate, then next), split (two ways), jmp, assert, match
type Ins = { op: 0; p: Pred; next: number } | { op: 1; a: number; b: number } | { op: 2; to: number } | { op: 3; k: string; next: number } | { op: 4 };
function compile(n: Node): Ins[] {
  const prog: Ins[] = [];
  const emit = (x: Ins) => { if (prog.length >= MAX_PROG) throw new Fail(`the pattern is too big (more than ${MAX_PROG} steps)`); prog.push(x); return prog.length - 1; };
  // (each node's code ends by falling through to the next instruction; jumps are patched)
  // (and a bound on the compiler's own work: repetitions of a part that emits nothing, (){1000}, cost steps here
  //  without adding to the program)
  let work = 0;
  const gen = (n: Node): void => {
    if (++work > MAX_WORK) throw new Fail(`the pattern is too big (more than ${MAX_WORK} steps to compile)`);
    switch (n.t) {
      case "char": emit({ op: 0, p: n.p, next: prog.length + 1 }); return;
      case "assert": emit({ op: 3, k: n.k, next: prog.length + 1 }); return;
      case "cat": for (const x of n.xs) gen(x); return;
      case "alt": {
        const ends: number[] = [];
        for (let k = 0; k < n.xs.length; k++) {
          if (k < n.xs.length - 1) {
            const s = emit({ op: 1, a: prog.length + 1, b: -1 });
            gen(n.xs[k]);
            ends.push(emit({ op: 2, to: -1 }));
            (prog[s] as { b: number }).b = prog.length;
          } else gen(n.xs[k]);
        }
        for (const e of ends) (prog[e] as { to: number }).to = prog.length;
        return;
      }
      case "rep": {
        for (let k = 0; k < n.min; k++) gen(n.x);
        if (n.max === -1) {
          const s = emit({ op: 1, a: prog.length + 1, b: -1 });
          gen(n.x);
          emit({ op: 2, to: s });
          (prog[s] as { b: number }).b = prog.length;
        } else {
          const outs: number[] = [];
          for (let k = n.min; k < n.max; k++) { outs.push(emit({ op: 1, a: prog.length + 1, b: -1 })); gen(n.x); }
          for (const s of outs) (prog[s] as { b: number }).b = prog.length;
        }
        return;
      }
    }
  };
  gen(n);
  emit({ op: 4 });
  return prog;
}

function run(prog: Ins[], s: string): boolean {
  const N = prog.length, n = s.length;
  const mark = new Int32Array(N).fill(-1);
  let cur = new Int32Array(N), nxt = new Int32Array(N), cn = 0, nn = 0;
  const stack = new Int32Array(N * 2 + 2);
  const word = (k: number) => k >= 0 && k < n && isWord(s.charCodeAt(k));
  /** Threads from pc at position pos into list (deduplicated by mark = pos); true if one reaches the match. */
  const add = (list: Int32Array, len: number, pc: number, pos: number): [boolean, number] => {
    let sp = 0; stack[sp++] = pc;
    while (sp) {
      const at = stack[--sp];
      if (mark[at] === pos) continue;
      mark[at] = pos;
      const x = prog[at];
      switch (x.op) {
        case 0: list[len++] = at; break;
        case 1: stack[sp++] = x.b; stack[sp++] = x.a; break;
        case 2: stack[sp++] = x.to; break;
        case 3: {
          const ok = x.k === "^" ? pos === 0 : x.k === "$" ? pos === n : (word(pos - 1) !== word(pos)) === (x.k === "b");
          if (ok) stack[sp++] = x.next;
          break;
        }
        case 4: return [true, len];
      }
    }
    return [false, len];
  };
  for (let pos = 0; ; pos++) {
    // (unanchored: a new thread from the start at every position)
    let r = add(cur, cn, 0, pos); if (r[0]) return true; cn = r[1];
    if (pos === n || cn === 0) { if (pos === n) return false; continue; }
    const c = s.charCodeAt(pos);
    nn = 0;
    for (let k = 0; k < cn; k++) {
      const x = prog[cur[k]] as { p: Pred; next: number };
      if (x.p(c)) { r = add(nxt, nn, x.next, pos + 1); if (r[0]) return true; nn = r[1]; }
    }
    const t = cur; cur = nxt; nxt = t; cn = nn;
  }
}

/** A pattern compiled to the linear-time matcher, or why not. */
export function safeRegex(src: string): R<SafeRegex> {
  try {
    const prog = compile(parse(src));
    return { ok: true, value: { source: src, test: (s: string) => run(prog, s) } };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, why: e.message };
    return { ok: false, why: "it doesn't compile" };
  }
}
