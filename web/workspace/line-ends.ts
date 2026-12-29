// A text's line ends ("\n", "\r\n", a lone "\r"), kept through an edit by something that has "\n" only: a textarea, the
// Markdown editors. What wasn't changed keeps each of its ends; a line that's new has the end most of the others have.
import { lineDiff, singleEdit } from "../latex/posmap";

export const lf = (t: string) => t.replace(/\r\n?/g, "\n");

/** A file's text: as the editors show it (text: "\n" line ends, no byte-order mark), and as the file has it (raw, and bom). */
export type Form = { text: string; raw: string; bom: boolean };
/** …of its bytes; null: they aren't text. The one place where a file's bytes become what an editor shows of them. */
export function formOf(b: Uint8Array): Form | null {
  let t: string;
  try { t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
  if (t.includes("\0")) return null; // (a data file whose bytes happen to be valid UTF-8)
  const bom = t.startsWith("\ufeff"), raw = bom ? t.slice(1) : t;
  return { text: lf(raw), raw, bom };
}

/** `text` ("\n" ends), made from `raw` by edits anywhere in it, with `raw`'s own line ends. */
export function withEnds(raw: string, text: string): string {
  if (!raw.includes("\r")) return text;
  const was = lf(raw);
  if (text === was) return raw;
  const ends = raw.match(/\r\n?|\n/g)!, n = (e: string) => ends.filter((x) => x === e).length, crlf = n("\r\n"), cr = n("\r"), nl = n("\n");
  const most = crlf >= cr && crlf >= nl ? "\r\n" : cr > nl ? "\r" : "\n", same = text.replace(/\n/g, most);
  if (Math.max(crlf, cr, nl) === ends.length) return same;
  // (each stretch that's still there with its own ends, the next of them at `i`)
  let out = "", i = 0, p = 0;
  const own = (t: string) => t.replace(/\n/g, () => ends[i++]), lines = (t: string) => t.split("\n").length - 1;
  const { changes, inserted } = lineDiff(was, text, 1000);
  changes.forEach((c, k) => {
    out += own(was.slice(p, c.from));
    const old = was.slice(c.from, c.to), now = inserted[k];
    p = c.to;
    // (as many lines as there were: each is its old one, changed)
    if (lines(old) === lines(now)) { out += own(now); return; }
    const [e] = singleEdit(old, now);
    out += own(old.slice(0, e.from)) + now.slice(e.from, e.from + e.insert).replace(/\n/g, most);
    i += lines(old.slice(e.from, e.to));
    out += own(old.slice(e.to));
  });
  out += own(was.slice(p));
  // (a lone "\r" brought next to a "\n" would read as one end: then one end throughout)
  return lf(out) === text ? out : same;
}
