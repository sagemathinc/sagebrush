// A file's text as an agent's read tool gives it: numbered lines, at most READ_LINES lines and READ_BYTES of text a
// call, a long line's start with where it goes on, and how to read on (offset, or a line range in the address). Also a
// minified JSON file pretty-printed, said so. (The host's read tool gives the same form.)
const bytes = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} kB` : `${n} bytes`);

/** The most of a file a read through the page fetches (bytes: the same as an attached file's most, so any file
 *  attached can be read), and what one answer holds: as the host's own read (fstools.ts): at most READ_LINES lines,
 *  READ_BYTES of text (or the `budget` given), LINE_MAX characters a line. */
export const PAGE_READ_MAX = 8_000_000;
const READ_LINES = 2000, READ_BYTES = 256 << 10, LINE_MAX = 2000;

/** JSON text (valid: parsed first) laid out a value a line, one space a level, as JSON.stringify(v, null, 1) would,
 *  but from its own characters: every number, string and escape exactly as the file has them (a parse and stringify
 *  would round an integer past 2^53, 9007199254740993 shown as …992, and rewrite escapes). */
export function reindent(json: string): string {
  let out = "", depth = 0, i = 0;
  const nl = () => "\n" + " ".repeat(depth);
  while (i < json.length) {
    const c = json[i];
    if (c === '"') {
      let j = i + 1;
      while (j < json.length && json[j] !== '"') j += json[j] === "\\" ? 2 : 1;
      out += json.slice(i, j + 1);
      i = j + 1;
    } else if (c === "{" || c === "[") {
      // (an empty object or array stays {} or [])
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j++;
      if (json[j] === (c === "{" ? "}" : "]")) { out += c + json[j]; i = j + 1; continue; }
      depth++; out += c + nl(); i++;
    } else if (c === "}" || c === "]") { depth--; out += nl() + c; i++; }
    else if (c === ",") { out += "," + nl(); i++; }
    else if (c === ":") { out += ": "; i++; }
    else if (/\s/.test(c)) i++;
    else out += json[i++];
  }
  return out;
}

/** JSON text without the space between its values, its own characters otherwise (reindent's other way round). */
export function compact(json: string): string {
  // (string by string: a pattern for a whole one gives up in Bun at some millions of characters)
  let out = "", from = 0;
  for (let i = 0; i < json.length; i++) {
    if (json[i] === '"') { while (++i < json.length && json[i] !== '"') if (json[i] === "\\") i++; }
    else if (/\s/.test(json[i])) { out += json.slice(from, i); from = i + 1; }
  }
  return out + json.slice(from);
}
/** A JSON file's text as formatRead shows it laid out, where it does (a line too long to read) and the file is compact,
 *  so that a change to the view goes back to the file's own form (compact), its other characters as they were; else null. */
export function laidOut(addr: string, text: string): string | null {
  if (!/\.json$/i.test(addr) || !text.split("\n").some((l) => l.length > LINE_MAX)) return null;
  // (a byte order mark is no part of it: read shows none)
  const body = text.replace(/^\ufeff/, "").trimEnd();
  try { JSON.parse(body); } catch { return null; }
  return compact(body) === body ? reindent(body) : null;
}

/** A file's bytes as the agents' read tool answers (the host's fstools.ts read, the same text): its address with the
 *  lines given, then each line numbered; past what one answer holds, where to read on. `addr`: its canonical address,
 *  `a`: the tool's own arguments (offset, limit) or the address's lines; `cut`: the file is longer than `raw`. */
export function formatRead(addr: string, raw: Uint8Array, a: { offset?: unknown; limit?: unknown; lines?: [number, number]; column?: unknown }, cut = false, budget = READ_BYTES): string {
  // (the lines' text one answer holds: at least one whole line of LINE_MAX, so a read always moves on)
  const most = Math.max(LINE_MAX + 200, Math.min(READ_BYTES, budget));
  if (raw.subarray(0, 8192).includes(0)) return `${addr}: a binary file, ${bytes(raw.length)}${cut ? "+" : ""}.`;
  let text = new TextDecoder().decode(raw), view = "";
  // (JSON on lines too long to read (a minified .space.json, say): shown pretty-printed, a value a line, and said so)
  if (/\.json$/i.test(addr.replace(/:\d+(-\d+)?$/, "")) && !cut && text.split("\n").some((l) => l.length > LINE_MAX)) {
    try { JSON.parse(text); text = reindent(text); view = `(${addr} is ${bytes(raw.length)} of JSON on long lines: shown here pretty-printed, a value a line; the line numbers are this view's.)\n`; } catch { /* (not JSON: as it is) */ }
  }
  const all = text.split("\n");
  if (all.length > 1 && all.at(-1) === "") all.pop();
  const off = a.offset as number, lim0 = a.limit as number;
  const from = a.lines?.[0] ?? (Number.isSafeInteger(off) && off > 0 ? off : 1);
  // (one line from a column on: a long line's rest, in rows of LINE_MAX characters)
  const col = a.column as number;
  if (Number.isSafeInteger(col) && col >= 1 && from <= all.length) {
    const line = all[from - 1], end = Math.min(line.length, col - 1 + Math.max(LINE_MAX, most - 200)), rows: string[] = [];
    for (let c = col - 1; c < end; c += LINE_MAX) rows.push(`${String(from).padStart(6)}\t${line.slice(c, Math.min(end, c + LINE_MAX))}`);
    const rest = end < line.length ? `\n(line ${from}: characters ${col}-${end} of ${line.length}; read on with offset ${from} and column ${end + 1})` : `\n(line ${from}: characters ${col}-${line.length} of ${line.length}, its end)`;
    return `${view}${addr}:${from}, from column ${col}\n${rows.join("\n")}${rest}`;
  }
  const lim = a.lines ? a.lines[1] - a.lines[0] + 1 : Number.isSafeInteger(lim0) && lim0 > 0 ? lim0 : READ_LINES;
  const out: string[] = [];
  let n = 0, i = from - 1, long = 0;
  for (; i < all.length && i < from - 1 + lim; i++) {
    // (a line longer than an answer's line: its start, and what's left of it said, with how to read it; never cut silently)
    const t = all[i].length > LINE_MAX ? `${all[i].slice(0, LINE_MAX)} …[line ${i + 1} goes on: ${all[i].length - LINE_MAX} more characters of ${all[i].length}; read with offset ${i + 1} and column ${LINE_MAX + 1}]` : all[i];
    // (never past what one answer holds: the rest is said, with where to read on)
    if (out.length && n + t.length + 8 > most) break;
    if (all[i].length > LINE_MAX) long++;
    out.push(`${String(i + 1).padStart(6)}\t${t}`); n += t.length + 8;
  }
  const to = from - 1 + out.length;
  // (a range of one line is that line: x:4, not x:4-4, as an address writes it)
  const span = (a: number, b: number) => (a === b ? `${a}` : `${a}-${b}`);
  const head = out.length ? `${addr}:${span(from, Math.max(from, to))}` : addr;
  const more = to < all.length ? `\n(lines ${from}-${to} of ${all.length}${cut ? "+" : ""}; read on with offset ${to + 1} or ${addr}:${span(to + 1, Math.min(all.length, to + Math.max(1, out.length)))})` : cut ? `\n(the file goes on past the ${bytes(raw.length)} read here)` : "";
  return `${view}${head}\n${out.join("\n")}${more}${long ? `\n(${long} line${long === 1 ? " was" : "s were"} longer than ${LINE_MAX} characters: each says where it goes on)` : ""}`;
}

/** The line for an agent's standing instructions, about the note. */
