// A selection kept while the text around it changes: the message box's, while Find has the focus.

export type Range = { a: number; f: number };
/** Where `r`, a selection of `was` from a to f, is once `gone` characters at `at` made way for others and the text is `now`.
 *  What comes where it begins is before it; a caret at the end stays there. If a part of it was changed: a caret after the
 *  change, never words nobody selected. Null: the text isn't that. */
export function movedRange(r: Range, was: string, now: string, at: number, gone: number): Range | null {
  const by = now.length - was.length, end = at + gone, lo = Math.min(r.a, r.f), hi = Math.max(r.a, r.f);
  if (gone + by < 0 || now.slice(0, at) !== was.slice(0, at) || now.slice(end + by) !== was.slice(end)) return null;
  if (hi <= at && (hi < at || lo < hi || (at > 0 && end === was.length))) return r;
  if (lo >= end) return { a: r.a + by, f: r.f + by };
  return { a: end + by, f: end + by };
}
