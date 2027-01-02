// A line of Markdown as plain text, for where it is shown in short (an agent's question in the chat list): without the
// signs around its bold words and its code, by CommonMark's rules for which signs those are. Everything else stays as it
// was written: italics' signs, links, formulas ($…$), a sign with no partner. Two readings of CommonMark aren't
// followed, as they would take away what was meant: a power (x**2, 2**x, (x+1)**n) neither opens nor closes, and a name
// like __init__ keeps its underscores.
// `links`: a link too is its words there, also one cut off before its end (what is open in its words stays in them).
const WORD = /[\p{L}\p{N}_]/u, SPACE = /\s/, PUNCT = /[\p{P}\p{S}]/u, NAME = /^[\p{L}\p{N}_]+$/u;
// (what a power stands on: a digit or a closing bracket, or a variable of one small letter)
const BASE = /(?:[)\]}]|(?:^|[^\p{L}\p{N}_.*])(?:\p{N}[\p{N}.]*|\p{Ll}))$/u;

export function unmarked(s: string, links = false): string {
  // (the runs of backticks, by their length: a code span ends at the next one as long as its own)
  const ends = new Map<number, number[]>();
  for (const m of s.matchAll(/`+/g)) { const l = ends.get(m[0].length); if (l) l.push(m.index); else ends.set(m[0].length, [m.index]); }
  for (const l of ends.values()) l.reverse();
  const out: string[] = [], open: { at: number; sign: string; from: number }[] = [];
  // (how many of each sign are open: the list is only searched for one that is there, and cut where it was found)
  const count: Record<string, number> = { "**": 0, __: 0, "[": 0 };
  const last = (sign: string) => (count[sign] ? open.findLastIndex((o) => o.sign === sign) : -1);
  const push = (sign: string, from: number) => { open.push({ at: out.length, sign, from }); count[sign]++; };
  const cut = (k: number) => { for (const o of open.splice(k)) count[o.sign]--; };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length && /[\\*_`$[\]]/.test(s[i + 1])) { out.push(/[*_`]/.test(s[i + 1]) ? s[i + 1] : s.slice(i, i + 2)); i += 2; continue; }
    if (c === "$") {
      // (a formula, whole: up to the next $, which has no space before it and no digit or letter after it)
      const two = s[i + 1] === "$" ? 2 : 1, from = i + two;
      let j = from;
      while (j < s.length && s[j] !== "$" && s[j] !== "`") j += s[j] === "\\" ? 2 : 1;
      const end = j + two;
      if (j > from && s.slice(j, end) === "$$".slice(0, two) && (two === 2 || (!SPACE.test(s[from]) && !SPACE.test(s[j - 1]) && !WORD.test(s[end] ?? " ")))) { out.push(s.slice(i, end)); i = end; continue; }
      out.push(s.slice(i, from)); i = from;
      continue;
    }
    // (a link's text: what is open in it stays in it)
    if (c === "[") { push("[", i); out.push(c); i++; continue; }
    if (c === "]") {
      const k = s[i + 1] === "(" ? last("[") : -1, o = open[k];
      if (k >= 0) cut(k);
      if (o && links && i > o.from + 1) { out[o.at] = ""; const end = s.indexOf(")", i); i = end < 0 ? s.length : end + 1; continue; }
      out.push(c); i++;
      continue;
    }
    if (c !== "`" && c !== "*" && c !== "_") { let j = i + 1; while (j < s.length && !/[\\`*_$[\]]/.test(s[j])) j++; out.push(s.slice(i, j)); i = j; continue; }
    let n = 1;
    while (s[i + n] === c) n++;
    const to = i + n;
    if (c === "`") {
      const l = ends.get(n) ?? [];
      while (l.length && l.at(-1)! < to) l.pop();
      if (!l.length) { out.push(s.slice(i, to)); i = to; continue; }
      const code = s.slice(to, l.at(-1));
      out.push(code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code) ? code.slice(1, -1) : code);
      i = l.at(-1)! + n;
      continue;
    }
    const sign = s.slice(i, to);
    if (n === 2) {
      const before = [...s.slice(Math.max(0, i - 2), i)].at(-1) ?? " ", after = [...s.slice(to, to + 2)][0] ?? " ";
      const left = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
      const right = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
      const power = c === "*" && (WORD.test(before) && /\p{N}/u.test(after) || /[\p{L}\p{N}_(\-]/u.test(after) && BASE.test(s.slice(Math.max(0, i - 40), i)));
      const opens = left && !power && !WORD.test(before) && (c === "*" || !right || PUNCT.test(before)), closes = right && !power && (c === "*" || !left || PUNCT.test(after));
      const k = closes ? last(sign) : -1;
      if (k >= 0) {
        const o = open[k];
        cut(k);
        if (c === "_" && NAME.test(s.slice(o.from, i))) out.push(sign); else out[o.at] = "";
        i = to;
        continue;
      }
      if (opens) push(sign, to);
    }
    out.push(sign);
    i = to;
  }
  return out.join("");
}
