// IPython's leading_empty_lines cleanup of a cell (IPython/core/inputtransformer2.py): the lines before its first
// line that isn't only whitespace, lines as str.splitlines() ends them and whitespace as str.isspace(), are dropped,
// so the cell's line numbers count from that line.  A cell of only whitespace is kept as it is.
// Imports nothing: the page reads it too (web/cocalc/input-journal.js).
const LEADING = /^[\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*[\n\v\f\r\x1c-\x1e\x85\u2028\u2029]/;
const BLANK = /^[\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;

export function dropLeadingLines(src: string): string {
  const m = LEADING.exec(src);
  return m === null || BLANK.test(src) ? src : src.slice(m[0].length);
}

/** How many of the cell's lines, as the editor and the compiler count them (\n, \r\n, \r), dropLeadingLines drops. */
export function leadingLines(src: string): number {
  return (src.slice(0, src.length - dropLeadingLines(src).length).match(/\r\n?|\n/g) ?? []).length;
}
