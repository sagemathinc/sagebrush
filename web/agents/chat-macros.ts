// Math macros for chat replies (William, Dec 20 2026: a model discussing a paper wrote its macros, \Sha, \QQ, \ord,
// \LL, and the chat's KaTeX showed them as red errors; "If it knew and we provided a way to define them for chat
// output, maybe that would be helpful").
//
// Two layers, both plain KaTeX macros (no new syntax, KaTeX's own expansion limit):
//   - BUILTIN_MACROS: the common number-theory, algebra and analysis shorthands, in every chat. None is a KaTeX
//     built-in (test-chat-macros.mjs checks that), so they only ever fill a gap.
//   - a chat's own: macros DEFINED IN THE CHAT, by the person or the agent, in a message's math ($\newcommand{\LL}{...}$,
//     \renewcommand, \providecommand, \DeclareMathOperator, \def, \gdef): they apply to the chat's math. William,
//     Dec 20: "I think macros in chat should be unrelated to macros in papers. But chat should be able to define macros
//     so they work there." So a paper's macros are never learned by reading it. They're taken from the chat's own
//     messages each time it's typeset, so they're kept exactly as long as the messages are (a reload too), and a later
//     definition also renders an earlier use in the same reply. parseDefinitions() is a careful parser: plain
//     expansions only, capped in count and length; anything that defines, reads, writes or changes catcodes is refused,
//     and a macro that names itself is refused (KaTeX's maxExpand bounds the rest).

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

/** The most a chat keeps, and the most one macro may be. */
export const LIMITS = { macros: 300, name: 40, body: 600, textBytes: 2 << 20 };

// (what a body may never contain: defining, reading, writing, catcodes and the like; KaTeX would refuse most of them
//  anyway, and trust: false covers the HTML ones, but a refused macro is better than a red one)
const FORBIDDEN = /\\(?:def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|DeclareMathOperator|input|include|includeonly|usepackage|csname|endcsname|expandafter|noexpand|catcode|makeatletter|makeatother|write|immediate|openin|openout|read|href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|special|global|long|outer)(?![A-Za-z])/;

/** The balanced {...} group starting at s[i] (which must be "{"): its inside and the index after it, or null. */
function group(s: string, i: number): { body: string; end: number } | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return { body: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}
const skipWs = (s: string, i: number) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };
/** A control-sequence name at s[i] ("\name", letters only), or one in braces ("{\name}"). */
function nameAt(s: string, i: number): { name: string; end: number } | null {
  i = skipWs(s, i);
  if (s[i] === "{") { const g = group(s, i); if (!g) return null; const m = /^\s*\\([A-Za-z]+)\s*$/.exec(g.body); return m ? { name: m[1], end: g.end } : null; }
  const m = /^\\([A-Za-z]+)/.exec(s.slice(i));
  return m ? { name: m[1], end: i + m[0].length } : null;
}

export interface Extracted { macros: Record<string, string>; refused: { name: string; why: string }[]; spans: [number, number][] }

/** The macro definitions in a piece of TeX (a math span): \newcommand, \renewcommand, \providecommand (with [n]
 *  arguments, no optional default), \def and \gdef (with #1..#n in order) and \DeclareMathOperator(*). `spans`: where each
 *  kept definition is in `s` (the math rendered without them: it already applies them as macros). */
export function parseDefinitions(s: string): Extracted {
  const out: Record<string, string> = {}, refused: Extracted["refused"] = [], spans: [number, number][] = [];
  if (s.length > LIMITS.textBytes) s = s.slice(0, LIMITS.textBytes);
  const re = /\\(newcommand|renewcommand|providecommand|DeclareMathOperator|gdef|def)(\*?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (Object.keys(out).length >= LIMITS.macros) { refused.push({ name: "…", why: `more than ${LIMITS.macros} macros` }); break; }
    const kind = m[1] === "gdef" ? "def" : m[1], star = m[2] === "*";
    let i = m.index + m[0].length;
    if (/[A-Za-z@]/.test(s[i] ?? "")) continue; // (\defaultfoo, \newcommandx: another command)
    const nm = nameAt(s, i);
    if (!nm) continue;
    i = nm.end;
    let args = 0;
    if (kind === "def") {
      // (\def\x#1#2{...}: the parameters must be #1..#n, in order, and nothing else)
      const pm = /^((?:#[1-9])*)\s*\{/.exec(s.slice(i));
      if (!pm) { refused.push({ name: `\\${nm.name}`, why: "a \\def with a delimited parameter text" }); continue; }
      const ps = pm[1].match(/#[1-9]/g) ?? [];
      if (ps.some((p, k) => p !== `#${k + 1}`)) { refused.push({ name: `\\${nm.name}`, why: "parameters out of order" }); continue; }
      args = ps.length; i += pm[1].length; i = skipWs(s, i);
    } else if (kind !== "DeclareMathOperator") {
      i = skipWs(s, i);
      const am = /^\[\s*([0-9])\s*\]/.exec(s.slice(i));
      if (am) { args = Number(am[1]); i += am[0].length; i = skipWs(s, i); }
      if (s[i] === "[") { refused.push({ name: `\\${nm.name}`, why: "an optional argument (KaTeX's macros have none)" }); continue; }
    } else i = skipWs(s, i);
    const g = group(s, i);
    if (!g) continue;
    re.lastIndex = g.end;
    const name = `\\${nm.name}`, body = g.body.trim();
    if (nm.name.length > LIMITS.name) { refused.push({ name, why: "a name too long" }); continue; }
    if (body.length > LIMITS.body) { refused.push({ name, why: `a body over ${LIMITS.body} characters` }); continue; }
    if (FORBIDDEN.test(body)) { refused.push({ name, why: "it defines, reads or writes (only plain expansions are kept)" }); continue; }
    if (new RegExp(`\\\\${nm.name}(?![A-Za-z])`).test(body)) { refused.push({ name, why: "it uses itself" }); continue; }
    if (/#([0-9])/.test(body) && [...body.matchAll(/#([0-9])/g)].some((x) => Number(x[1]) < 1 || Number(x[1]) > args)) { refused.push({ name, why: "a #n beyond its arguments" }); continue; }
    if (kind === "DeclareMathOperator") {
      if (/[\\{}]/.test(body.replace(/\\[,;: !]|\\text\{[^{}]*\}|\\mathrm\{[^{}]*\}|\\operatorname/g, ""))) { refused.push({ name, why: "an operator name with commands in it" }); continue; }
      out[name] = `\\operatorname${star ? "*" : ""}{${body}}`;
    } else if (!(kind === "providecommand" && name in out)) out[name] = body;
    spans.push([m.index, g.end]);
  }
  return { macros: out, refused, spans };
}

/** The math of a chat message's Markdown: what's inside $…$, $$…$$, \(…\) and \[…\], outside code. */
export function mathSpans(text: string): string[] {
  // (code fences and inline code aren't math)
  const t = text.replace(/```[\s\S]*?(```|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  const out: string[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?!\s)((?:\\.|[^$\\\n])+?)\$/g;
  for (const m of t.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** A chat's own macros: the definitions in its messages' math, in order (a later one wins), capped. */
export function macrosOfTexts(texts: Iterable<string>): Record<string, string> {
  const all: Record<string, string> = {};
  for (const text of texts) {
    // (most messages define nothing: a cheap test first)
    if (!/\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator|g?def)(?![A-Za-z])/.test(text)) continue;
    for (const span of mathSpans(text)) { const { macros } = parseDefinitions(span); for (const [k, v] of Object.entries(macros)) { delete all[k]; all[k] = v; } }
  }
  const names = Object.keys(all);
  return names.length > LIMITS.macros ? Object.fromEntries(names.slice(-LIMITS.macros).map((k) => [k, all[k]])) : all;
}
/** Every macro a chat's math may use: the built-in ones, then the chat's own (`texts`: its messages, the person's and
 *  the agent's), a chat's own definition winning over a built-in. */
export function chatMacros(texts?: Iterable<string> | null): Record<string, string> {
  return { ...BUILTIN_MACROS, ...(texts ? macrosOfTexts(texts) : {}) };
}
/** A math span as it renders in a chat: its kept definitions taken out (they apply through the chat's macros, and
 *  KaTeX's own \newcommand would refuse to define what the macros already have). A span that only defines renders as
 *  nothing. */
export function withoutDefinitions(tex: string): string {
  if (!/\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator|g?def)(?![A-Za-z])/.test(tex)) return tex;
  const { spans } = parseDefinitions(tex);
  let out = "", at = 0;
  for (const [a, b] of spans) { out += tex.slice(at, a); at = b; }
  return out + tex.slice(at);
}
