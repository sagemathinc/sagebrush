// A line of Markdown as plain text, for where it is shown in short (an agent's question in the chat list): without the
// signs around its bold words and its code, by CommonMark's rules for which signs those are. Everything else stays as it
// was written: italics' signs, links, formulas, a sign with no partner. Two readings of CommonMark aren't followed, as
// they would take away what was meant: a power (x**2) opens nothing, and a name like __init__ keeps its underscores.
const WORD = /[\p{L}\p{N}_]/u, SPACE = /\s/, PUNCT = /[\p{P}\p{S}]/u;

export function unmarked(s: string): string {
  // (the runs of backticks, by their length: a code span ends at the next one as long as its own)
  const ends = new Map<number, number[]>();
  for (const m of s.matchAll(/`+/g)) { const l = ends.get(m[0].length); if (l) l.push(m.index); else ends.set(m[0].length, [m.index]); }
  for (const l of ends.values()) l.reverse();
  const out: string[] = [], open: { at: number; sign: string; from: number }[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length && /[\\*_`]/.test(s[i + 1])) { out.push(s[i + 1] === "\\" ? "\\\\" : s[i + 1]); i += 2; continue; }
    if (c !== "`" && c !== "*" && c !== "_") { let j = i + 1; while (j < s.length && !/[\\`*_]/.test(s[j])) j++; out.push(s.slice(i, j)); i = j; continue; }
    let n = 1;
    while (s[i + n] === c) n++;
    const to = i + n;
    if (c === "`") {
      const l = ends.get(n) ?? [];
      while (l.length && l.at(-1)! < to) l.pop();
      if (!l.length) { out.push(s.slice(i, to)); i = to; continue; }
      const code = s.slice(to, l.at(-1));
      out.push(/^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code);
      i = l.at(-1)! + n;
      continue;
    }
    const sign = s.slice(i, to);
    if (n === 2) {
      const before = [...s.slice(Math.max(0, i - 2), i)].at(-1) ?? " ", after = [...s.slice(to, to + 2)][0] ?? " ";
      const left = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
      const right = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
      const power = c === "*" && WORD.test(before) && /[\p{N}]/u.test(after);
      const opens = left && !WORD.test(before) && (c === "*" || !right || PUNCT.test(before)), closes = right && !power && (c === "*" || !left || PUNCT.test(after));
      const k = closes ? open.findLastIndex((o) => o.sign === sign) : -1;
      if (k >= 0) {
        const o = open[k];
        open.length = k;
        if (c === "_" && /^\w+$/.test(s.slice(o.from, i))) out.push(sign); else out[o.at] = "";
        i = to;
        continue;
      }
      if (opens) open.push({ at: out.length, sign, from: to });
    }
    out.push(sign);
    i = to;
  }
  return out.join("");
}
