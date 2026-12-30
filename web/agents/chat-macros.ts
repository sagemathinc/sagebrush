// Math macros for chat replies (William, Dec 20 2026: a model discussing a paper wrote its macros, \Sha, \QQ, \ord,
// \LL, and the chat's KaTeX showed them as red errors; "If it knew and we provided a way to define them for chat
// output, maybe that would be helpful").
//
// Two layers, both plain KaTeX macros (no new syntax):
//   - BUILTIN_MACROS: the common number-theory, algebra and analysis shorthands, in every chat. None is a KaTeX
//     built-in (test-chat-macros.mjs checks that), so they only ever fill a gap.
//   - a chat's own: macros DEFINED IN THE CHAT, by the person or the agent, in a message's math ($\newcommand{\LL}{...}$,
//     \renewcommand, \providecommand, \DeclareMathOperator, \def, \gdef): they apply to the chat's math. William,
//     Dec 20: "I think macros in chat should be unrelated to macros in papers. But chat should be able to define macros
//     so they work there." So a paper's macros are never learned by reading it. They're taken from the chat's own
//     messages each time it's typeset, so they're kept exactly as long as the messages are (a reload too), and a later
//     definition also renders an earlier use in the same reply. parseDefinitions() is a careful parser: plain
//     expansions only, capped in count and length; anything that defines, reads, writes or changes catcodes is refused,
//     and so is a macro that names itself or writes one argument out many times. A chat can't redefine a command KaTeX
//     itself has (\le, \frac: its math must mean what it says), and a formula that would still expand past a bound
//     (expandedSize) is shown as a short note, not typeset: one message can never make every later formula freeze the
//     page. A message's math is found by the Markdown renderer's own reading, and each message is read once.

import { render as markdown } from "../markdown";
import type { Thread, UserEntry } from "../workspace/agent-chat/events";

const bb = (l: string) => `\\mathbb{${l}}`;
const op = (t: string) => `\\operatorname{${t}}`;

export const BUILTIN_MACROS: Readonly<Record<string, string>> = Object.freeze({
  // (blackboard bold: the number systems and the usual fields and spaces; \AA is KaTeX's Ångström, so not here)
  "\\QQ": bb("Q"), "\\ZZ": bb("Z"), "\\RR": bb("R"), "\\CC": bb("C"), "\\NN": bb("N"), "\\FF": bb("F"),
  "\\PP": bb("P"), "\\HH": bb("H"), "\\KK": bb("K"), "\\Qbar": "\\overline{\\mathbb{Q}}",
  // (Ш, the Tate-Shafarevich group: the Cyrillic letter, which KaTeX sets from the text font)
  "\\Sha": "\\mathord{\\text{Ш}}",
  // (operators, upright, as \DeclareMathOperator would make them)
  "\\ord": op("ord"), "\\rank": op("rank"), "\\rk": op("rk"), "\\Gal": op("Gal"), "\\Hom": op("Hom"), "\\End": op("End"),
  "\\Aut": op("Aut"), "\\Tr": op("Tr"), "\\Norm": op("N"), "\\disc": op("disc"), "\\Res": op("Res"), "\\Sel": op("Sel"),
  "\\Frob": op("Frob"), "\\Spec": op("Spec"), "\\Pic": op("Pic"), "\\Br": op("Br"), "\\lcm": op("lcm"), "\\sgn": op("sgn"),
  "\\GL": op("GL"), "\\SL": op("SL"), "\\PGL": op("PGL"), "\\PSL": op("PSL"), "\\Sym": op("Sym"), "\\Stab": op("Stab"),
  "\\Ind": op("Ind"), "\\coker": op("coker"), "\\Ext": op("Ext"), "\\Tor": op("Tor"), "\\Ann": op("Ann"), "\\Supp": op("Supp"),
  "\\Cl": op("Cl"), "\\Div": op("Div"), "\\Jac": op("Jac"), "\\Frac": op("Frac"), "\\Mat": op("Mat"), "\\vol": op("vol"),
  "\\id": op("id"),
  "\\eps": "\\varepsilon",
});

/** The most a chat keeps, and the most one macro may be; `uses`: the most times one argument (#n) may appear in a body;
 *  `attempts`: the most definitions read from one span (refused or not), so a span of a thousand unfinished
 *  `\def\a{` costs no more than a short one; `tokens`, `steps`: the most a formula may expand to, and the expansions it
 *  may take, with the chat's macros (expandedSize below). */
export const LIMITS = { macros: 300, name: 40, body: 600, textBytes: 2 << 20, uses: 3, attempts: 1200, tokens: 20000, steps: 1000 };

// (what a body may never contain: defining, reading, writing, catcodes and the like; KaTeX would refuse most of them
//  anyway, and trust: false covers the HTML ones, but a refused macro is better than a red one)
const FORBIDDEN = /\\(?:def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|DeclareMathOperator|input|include|includeonly|usepackage|csname|endcsname|expandafter|noexpand|catcode|makeatletter|makeatother|write|immediate|openin|openout|read|href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|special|global|long|outer)(?![A-Za-z])/;

/** For each "{" in s, where its matching "}" is (-1: none). One pass, so finding a group is O(1) however many unfinished
 *  `\def\a{` the text holds (a backslash escapes the next character, as in group()). */
function braceMatches(s: string): Int32Array {
  const m = new Int32Array(s.length).fill(-1), open: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92 /* \ */) { i++; continue; }
    if (c === 123 /* { */) open.push(i);
    else if (c === 125 /* } */) { const o = open.pop(); if (o !== undefined) m[o] = i; }
  }
  return m;
}
/** The balanced {...} group starting at s[i] (which must be "{"): its inside and the index after it, or null. */
function group(s: string, i: number, br: Int32Array): { body: string; end: number } | null {
  if (s[i] !== "{") return null;
  const j = br[i];
  return j < 0 ? null : { body: s.slice(i + 1, j), end: j + 1 };
}
const skipWs = (s: string, i: number) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };
// (sticky patterns, read at an index: never a slice of the rest of the text, which made each attempt cost the text's
//  length)
const CS_AT = /\\([A-Za-z]+)/y, PARAMS_AT = /((?:#[1-9])*)\s*\{/y, ARGS_AT = /\[\s*([0-9])\s*\]/y;
const at = (re: RegExp, s: string, i: number) => { re.lastIndex = i; return re.exec(s); };
/** A control-sequence name at s[i] ("\name", letters only), or one in braces ("{\name}"). */
function nameAt(s: string, i: number, br: Int32Array): { name: string; end: number } | null {
  i = skipWs(s, i);
  if (s[i] === "{") { const g = group(s, i, br); if (!g || g.body.length > LIMITS.name + 8) return null; const m = /^\s*\\([A-Za-z]+)\s*$/.exec(g.body); return m ? { name: m[1], end: g.end } : null; }
  const m = at(CS_AT, s, i);
  return m ? { name: m[1], end: i + m[0].length } : null;
}
/** Is s[i] (a backslash) a command's own, not the second half of "\\" (a line break)? An odd run of backslashes
 *  before it means it's escaped. */
function unescaped(s: string, i: number): boolean {
  let n = 0;
  while (i - n - 1 >= 0 && s[i - n - 1] === "\\") n++;
  return n % 2 === 0;
}
/** `s` with its TeX comments (an unescaped % to the end of its line) blanked, each character a space: KaTeX reads no
 *  definition in a comment (`\def\foo{1}%\def\foo{2}`: \foo is 1), and the indices stay those of `s`. Linear. */
function uncommented(s: string): string {
  if (!s.includes("%")) return s;
  let out = "", at = 0;
  for (let i = s.indexOf("%"); i >= 0; i = s.indexOf("%", i + 1)) {
    if (i < at || !unescaped(s, i)) continue;
    let j = s.indexOf("\n", i);
    if (j < 0) j = s.length;
    out += s.slice(at, i) + " ".repeat(j - i);
    at = i = j;
  }
  return out + s.slice(at);
}
/** How many arguments KaTeX gives a macro whose expansion is the string `body`: #1, #2, ... while each is there (it
 *  reads no declared count). */
const katexArgs = (body: string) => { let n = 0; const b = body.replace(/##/g, ""); while (b.includes(`#${n + 1}`)) n++; return n; };

/** A definition read: its name, its expansion and whether it's a \providecommand (which defines only a name not yet
 *  defined: in the chat so far, or one of ours). */
export type Def = { name: string; body: string; provide: boolean };
export interface Extracted { macros: Record<string, string>; defs: Def[]; refused: { name: string; why: string }[]; spans: [number, number][] }

/** The macro definitions in a piece of TeX (a math span): \newcommand, \renewcommand, \providecommand (with [n]
 *  arguments, no optional default), \def and \gdef (with #1..#n in order) and \DeclareMathOperator(*). `spans`: where each
 *  kept definition is in `s` (the math rendered without them: it already applies them as macros). Linear in `s`. */
export function parseDefinitions(s: string): Extracted {
  const out: Record<string, string> = {}, defs: Def[] = [], refused: Extracted["refused"] = [], spans: [number, number][] = [];
  if (s.length > LIMITS.textBytes) s = s.slice(0, LIMITS.textBytes);
  s = uncommented(s);
  const br = braceMatches(s);
  const re = /\\(newcommand|renewcommand|providecommand|DeclareMathOperator|gdef|def)(\*?)/g;
  let m: RegExpExecArray | null, attempts = 0, kept = 0;
  while ((m = re.exec(s))) {
    if (++attempts > LIMITS.attempts || kept >= LIMITS.macros) { refused.push({ name: "…", why: `more than ${kept >= LIMITS.macros ? `${LIMITS.macros} macros` : `${LIMITS.attempts} definitions`}` }); break; }
    if (!unescaped(s, m.index)) continue; // (\\def: a line break, then "def")
    const kind = m[1] === "gdef" ? "def" : m[1], star = m[2] === "*";
    let i = m.index + m[0].length;
    if (/[A-Za-z@]/.test(s[i] ?? "")) continue; // (\defaultfoo, \newcommandx: another command)
    const nm = nameAt(s, i, br);
    if (!nm) continue;
    i = nm.end;
    let args = 0;
    if (kind === "def") {
      // (\def\x#1#2{...}: the parameters must be #1..#n, in order, and nothing else)
      const pm = at(PARAMS_AT, s, i);
      if (!pm) { refused.push({ name: `\\${nm.name}`, why: "a \\def with a delimited parameter text" }); continue; }
      const ps = pm[1].match(/#[1-9]/g) ?? [];
      if (ps.some((p, k) => p !== `#${k + 1}`)) { refused.push({ name: `\\${nm.name}`, why: "parameters out of order" }); continue; }
      args = ps.length; i += pm[1].length; i = skipWs(s, i);
    } else if (kind !== "DeclareMathOperator") {
      i = skipWs(s, i);
      const am = at(ARGS_AT, s, i);
      if (am) { args = Number(am[1]); i += am[0].length; i = skipWs(s, i); }
      if (s[i] === "[") { refused.push({ name: `\\${nm.name}`, why: "an optional argument (KaTeX's macros have none)" }); continue; }
    } else i = skipWs(s, i);
    const g = group(s, i, br);
    if (!g) continue;
    re.lastIndex = g.end;
    const name = `\\${nm.name}`;
    if (nm.name.length > LIMITS.name) { refused.push({ name, why: "a name too long" }); continue; }
    if (g.body.length > LIMITS.body + 64) { refused.push({ name, why: `a body over ${LIMITS.body} characters` }); continue; }
    const body = g.body.trim();
    if (body.length > LIMITS.body) { refused.push({ name, why: `a body over ${LIMITS.body} characters` }); continue; }
    if (FORBIDDEN.test(body)) { refused.push({ name, why: "it defines, reads or writes (only plain expansions are kept)" }); continue; }
    if (new RegExp(`\\\\${nm.name}(?![A-Za-z])`).test(body)) { refused.push({ name, why: "it uses itself" }); continue; }
    const uses = [...body.matchAll(/#([0-9])/g)].map((x) => Number(x[1]));
    if (uses.some((n) => n < 1 || n > args)) { refused.push({ name, why: "a #n beyond its arguments" }); continue; }
    // (an argument written out many times multiplies whatever it's given, and nested uses multiply again: a few hundred
    //  copies, used twice, is a formula of millions of symbols that freezes the page; a few uses cover real notation)
    if (uses.length) { const per = new Map<number, number>(); for (const n of uses) per.set(n, (per.get(n) ?? 0) + 1); if ([...per.values()].some((c) => c > LIMITS.uses)) { refused.push({ name, why: `an argument used more than ${LIMITS.uses} times` }); continue; } }
    let x = body;
    if (kind === "DeclareMathOperator") {
      if (/[\\{}]/.test(body.replace(/\\[,;: !]|\\text\{[^{}]*\}|\\mathrm\{[^{}]*\}|\\operatorname/g, ""))) { refused.push({ name, why: "an operator name with commands in it" }); continue; }
      x = `\\operatorname${star ? "*" : ""}{${body}}`;
    } else if (katexArgs(body) < args) {
      // (KaTeX counts a string macro's arguments by the #n in it: \newcommand{\first}[2]{#1} would take one, leaving
      //  the second argument in the formula; its declared arguments read and the unused ones dropped, as LaTeX does)
      x = `\\@firstoftwo{${body}}{${Array.from({ length: args }, (_, k) => `#${k + 1}`).join("")}}`;
    }
    const provide = kind === "providecommand";
    defs.push({ name, body: x, provide });
    if (!(provide && name in out)) { delete out[name]; out[name] = x; }
    kept = Object.keys(out).length;
    spans.push([m.index, g.end]);
  }
  return { macros: out, defs, refused, spans };
}

const CHARS: Record<string, string> = { lt: "<", gt: ">", quot: '"', amp: "&" };
/** The math of a chat message's Markdown: what its renderer (web/markdown.ts) draws as math, by the renderer's own
 *  reading, so what is code, a price, a list or a quote is what the person sees. */
export function mathSpans(text: string): string[] {
  // (no closing delimiter, no math: a text of unclosed openers alone is never read)
  if (!/\\[\])]/.test(text) && text.indexOf("$") === text.lastIndexOf("$")) return [];
  // (as page/render.ts's md draws a message)
  const html = markdown(text, { texParens: true, remote: "click" });
  return [...html.matchAll(/<(?:span|div) class="math(?: display)?" data-tex="([^"]*)">/g)].map((m) => m[1].replace(/&(lt|gt|quot|amp);/g, (_, c: string) => CHARS[c]));
}

// (each message's own definitions, kept as it's read once: a chat's macros are asked for at each formula drawn, so a
//  message is parsed once, not at every redraw. Only the messages of the last chat asked for: a reply that streams is a
//  longer text each time, and each shorter one kept would hold the whole reply again)
let memo = new Map<string, Map<string, Def> | null>();
/** A message's definitions, in order, one a name: the last one that isn't a \providecommand, else its first
 *  \providecommand (which defines it only if the chat hasn't yet). */
function definitionsOf(text: string): Map<string, Def> | null {
  let v: Map<string, Def> | null = null;
  // (most messages define nothing: a cheap test first)
  if (/\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator|g?def)(?![A-Za-z])/.test(text)) {
    const all = new Map<string, Def>();
    for (const span of mathSpans(text)) for (const d of parseDefinitions(span).defs) { if (d.provide && all.has(d.name)) continue; all.delete(d.name); all.set(d.name, d); }
    v = all.size ? all : null;
  }
  return v;
}

/** A chat's own macros: the definitions in its messages' math, in order (a later one wins), capped; one whose use
 *  expands past the limits (expandedSize) is left out. `builtin(name)`: true for a command KaTeX itself defines (\le,
 *  \frac, ...): a chat can't redefine those, so the math a person sees means what it says. */
export function macrosOfTexts(texts: Iterable<string>, builtin?: (name: string) => boolean): Record<string, string> {
  const all: Record<string, string> = {}, read: typeof memo = new Map();
  for (const text of texts) {
    let d = read.get(text) ?? memo.get(text);
    if (d === undefined) d = definitionsOf(text);
    read.set(text, d);
    if (d) for (const [k, v] of d) { if (v.provide && (k in all || k in BUILTIN_MACROS || builtin?.(k))) continue; delete all[k]; all[k] = v.body; }
  }
  memo = read;
  let names = Object.keys(all);
  if (names.length > LIMITS.macros) names = names.slice(-LIMITS.macros);
  if (builtin) names = names.filter((k) => !builtin(k));
  const kept = Object.fromEntries(names.map((k) => [k, all[k]]));
  // (each macro, used with one-symbol arguments, must expand within the limits with all the others)
  const withAll = { ...BUILTIN_MACROS, ...kept };
  for (const k of names) {
    const n = Math.max(0, ...[...kept[k].matchAll(/#([1-9])/g)].map((x) => Number(x[1])));
    if (expandedSize(k + "{x}".repeat(n), withAll) === Infinity) { delete kept[k]; delete withAll[k]; }
  }
  return kept;
}
/** Every macro a chat's math may use: the built-in ones, then the chat's own (`texts`: its messages, the person's and
 *  the agent's), a chat's own definition winning over a built-in of ours (never over one of KaTeX's: `builtin`). */
export function chatMacros(texts?: Iterable<string> | null, builtin?: (name: string) => boolean): Record<string, string> {
  return { ...BUILTIN_MACROS, ...(texts ? macrosOfTexts(texts, builtin) : {}) };
}

/** About how many symbols `tex` becomes with `macros` expanded, as KaTeX expands them (a macro's arguments: one token
 *  or a {group}; its count: the highest #n in its body); Infinity past LIMITS.tokens symbols or LIMITS.steps
 *  expansions. A formula past it isn't typeset (it would freeze the page). Bounded work: at most `tokens` held at once. */
export function expandedSize(tex: string, macros: Record<string, string>): number {
  // (KaTeX reads @ as a letter in a command's name)
  const toks = (s: string) => s.match(/\\[A-Za-z@]+|\\[^A-Za-z@]|#[1-9]|[^\s]/g) ?? [];
  const bodies = new Map<string, { toks: string[]; n: number }>();
  const bodyOf = (name: string) => {
    let b = bodies.get(name);
    if (!b) { const t = toks(macros[name]); b = { toks: t, n: Math.max(0, ...t.filter((x) => /^#[1-9]$/.test(x)).map((x) => Number(x[1]))) }; bodies.set(name, b); }
    return b;
  };
  // (the input, as a stack: its next token is the last)
  const input = toks(tex).reverse();
  let out = 0, steps = 0;
  const arg = (): string[] => {
    const t = input.pop();
    if (t === undefined) return [];
    if (t !== "{") return [t];
    const got: string[] = [];
    for (let depth = 1; input.length;) {
      const x = input.pop()!;
      if (x === "{") depth++;
      else if (x === "}" && --depth === 0) break;
      got.push(x);
    }
    return got;
  };
  while (input.length) {
    const t = input.pop()!;
    if (t === "\\@firstoftwo") {
      // (KaTeX's: its first argument, the second dropped; a macro's unused declared arguments, above)
      if (++steps > LIMITS.steps) return Infinity;
      const a = arg(); arg();
      for (let k = a.length - 1; k >= 0; k--) input.push(a[k]);
    } else if (Object.hasOwn(macros, t)) {
      if (++steps > LIMITS.steps) return Infinity;
      const { toks: body, n } = bodyOf(t);
      const args: string[][] = [];
      for (let k = 0; k < n; k++) args.push(arg());
      const exp: string[] = [];
      for (const x of body) {
        if (/^#[1-9]$/.test(x)) { for (const y of args[Number(x[1]) - 1] ?? []) exp.push(y); }
        else exp.push(x);
        if (exp.length + input.length + out > LIMITS.tokens) return Infinity;
      }
      for (let k = exp.length - 1; k >= 0; k--) input.push(exp[k]);
    } else if (++out > LIMITS.tokens) return Infinity;
  }
  return out;
}
/** A chat's formula as it's typeset: its definitions out (withoutDefinitions), or, when it expands past the limits with
 *  the chat's macros, a short note in its place. */
export function chatTex(tex: string, macros: Record<string, string>): string {
  const t = withoutDefinitions(tex);
  return expandedSize(t, macros) === Infinity ? "\\text{(this formula is too large to show)}" : t;
}
/** A math span as it renders in a chat: its kept definitions taken out (they apply through the chat's macros, and
 *  KaTeX's own \newcommand would refuse to define what the macros already have). A span that only defines renders as
 *  nothing. */
export function withoutDefinitions(tex: string): string {
  if (!/\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator|g?def)(?![A-Za-z])/.test(tex)) return tex;
  const { spans } = parseDefinitions(tex);
  let out = "", at = 0;
  // (what was on either side stays apart, as KaTeX reads it: a command's name ends where the definition began
  //  (\sin\def\o{a}x is \sin x), and a \def, unlike a \newcommand, is something there, so what follows it (a script, a
  //  row's [size]) doesn't go to what came before: \relax in its place)
  const join = (next: string) => {
    if (!next.trim()) { out += next; return; }
    // (a command there may stand for a script; one that must come first in its row stays first)
    if (gap && out.trim() && /^\s*(?:[\^_'[]|\\(?!(?:hline|hdashline|end)(?![A-Za-z@]))[A-Za-z@])/.test(next)) out += "\\relax ";
    else if (/\\[A-Za-z@]+$/.test(out) && /^[A-Za-z@]/.test(next)) out += " ";
    out += next;
    gap = false;
  };
  let gap = false;
  for (const [a, b] of spans) { join(tex.slice(at, a)); gap ||= /^\\g?def/.test(tex.slice(a, a + 5)); at = b; }
  join(tex.slice(at));
  return out;
}

/** A chat's messages' text, in the order they're shown: the person's and its agents' replies, a message steered into a
 *  turn in its place there (as page/render.ts draws it), not again on its own. */
export function chatTexts(thread: Thread): string[] {
  const users = new Map<string, UserEntry>();
  for (const e of thread.entries) if (e.kind === "user") users.set(e.id, e);
  const inline = new Set<string>();
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer") inline.add(p.id);
  const out: string[] = [];
  for (const e of thread.entries) {
    if (e.kind === "user") { if (!inline.has(e.id)) out.push(e.text); }
    else for (const p of e.parts) {
      if (p.kind === "message") out.push(p.text);
      else if (p.kind === "steer") { const u = users.get(p.id); if (u) out.push(u.text); }
    }
  }
  return out;
}

/** The page's math module (web/math.ts), loaded when there's math. */
export interface MathModule {
  typeset(el: Element, o?: { macros?: Record<string, string>; tex?: (s: string) => string; /** shown once every font they're set in is there */ still?: boolean }): void;
  defines?(name: string): boolean;
  /** its stylesheet and fonts are there */
  ready?(): Promise<void>;
}
// (each chat's macros as last typeset; when they change, by a definition that comes, changes or goes, the whole chat is
//  typeset again, so an earlier use renders too (William, Dec 20: "chat should be able to define macros so they work
//  there") and none is left as it no longer is)
const typesetWith = new Map<string, string>();
/** What finds the messages with definitions in a chat, by their words (hostAgents.defines). */
export const DEFINES = ["newcommand", "providecommand", "DeclareMathOperator", "\\def", "\\gdef"];
/** The math under `el`, a part of `thread` just drawn, typeset with the chat's macros; `log`: the chat's whole view, while
 *  it's the one shown. An `el` without math counts too once the chat has some: it may be a reply whose definition was
 *  revised away. `before`: the texts with definitions of what comes before `thread`, where only its end is here. */
export async function typesetChat(load: () => Promise<MathModule>, el: Element, thread: Thread, log: () => Element | null, before: () => string[] = () => []): Promise<void> {
  if (!el.querySelector(".math[data-tex]") && !typesetWith.has(thread.id)) return;
  const m = await load();
  // (a chat's macros never redefine KaTeX's own commands; a formula too large with them is a note, not typeset)
  const macros = chatMacros([...before(), ...chatTexts(thread)], typeof m.defines === "function" ? m.defines : undefined);
  const tex = (s: string) => chatTex(s, macros);
  m.typeset(el, { macros, tex });
  const key = JSON.stringify(macros), was = typesetWith.get(thread.id);
  typesetWith.set(thread.id, key);
  const all = log();
  if (was !== undefined && was !== key && all && all !== el) m.typeset(all, { macros, tex });
}
