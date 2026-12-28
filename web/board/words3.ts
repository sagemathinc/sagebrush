// Two changes of one text merged by its words, finer than its lines (text-overlap.ts): where both write on in one line.

import { lineMerge3 } from "../notebook/text-overlap";

type Hunk = { from: number; to: number; put: string };
const parts = (t: string) => t.match(/\s*\S+|\s+$/g) ?? [];
/** The changes from `a` to `b`, word by word; past the bound one, from the first to the last. */
function hunks(a: string[], b: string[]): Hunk[] {
  let p = 0, s = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const n = a.length - s - p, m = b.length - s - p;
  if (!n && !m) return [];
  if (!n || !m || n * m > 1_000_000) return [{ from: p, to: p + n, put: b.slice(p, p + m).join("") }];
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[p + i] === b[p + j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: Hunk[] = [];
  let i = 0, j = 0, at: [number, number] | null = null;
  const end = () => { if (at) out.push({ from: p + at[0], to: p + i, put: b.slice(p + at[1], p + j).join("") }); at = null; };
  while (i < n || j < m) {
    if (i < n && j < m && a[p + i] === b[p + j]) { end(); i++; j++; continue; }
    at ??= [i, j];
    if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) j++; else i++;
  }
  end();
  return out;
}
const overlap = (x: Hunk[], y: Hunk[], within: boolean) => x.some((h) => y.some((k) => h.from < k.to && k.from < h.to && !(within && k.from === k.to)));
function join(of: string[], x: Hunk[], y: Hunk[]) {
  let out = "", at = 0;
  const all = [...x.map((h) => ({ ...h, b: 0 })), ...y.map((h) => ({ ...h, b: 1 }))].sort((h, k) => h.from - k.from || h.to - k.to || h.b - k.b);
  for (const h of all) { out += of.slice(at, h.from).join("") + h.put; at = Math.max(at, h.to); }
  return out + of.slice(at).join("");
}
/** Two changes of one text, both made, word by word: `a`'s before `b`'s where they put something in at one place; null:
 * they change the same words. (`within`: what `b` puts between words `a` takes out stays.) */
export function words3(base: string, a: string, b: string, within = false): string | null {
  const of = parts(base), x = hunks(of, parts(a)), y = hunks(of, parts(b));
  return overlap(x, y, within) ? null : join(of, x, y);
}
/** Two who both only added to a text: all of it, `a`'s first where they added at one place; null: one changed more.
 * (`known`: `b` may have been made of `a`: what of it is there already isn't added again.) */
export function addedBoth(was: string, a: string, b: string, known = false): string | null {
  // (by lines, the last one's end there too: a line put before it, another after it)
  const r = lineMerge3(was + "\n", a + "\n", b + "\n", { left: 20_000_000 });
  if (was && !known && "text" in r) return r.text.replace(/\n$/, "");
  const of = parts(was), y = hunks(of, parts(b)), x = hunks(of, parts(a)).filter((h) => !known || !y.some((k) => k.from === h.from && k.put.includes(h.put.trim())));
  return of.length && [...x, ...y].every((h) => h.from === h.to) ? join(of, x, y) : null;
}
