// A notebook file's numbers that JavaScript's JSON doesn't keep (#2891, finding 3): NaN and the infinities, which
// Python's json writes and JSON.parse refuses; and those past 2^53 that it would write otherwise than they
// are, an integer rounded to a double (9007199254740993 as ...992), a float as an integer (1e+16 as 10000000000000000)
// or one too large for a double (1e400, as null).  Used by every reader and writer of an .ipynb's text
// (web/notebook/ipynb.js, the CoCalc store, the folder mirror, the command line's notebook run).
//
// - parseExact and stringifyExact: such a number read as a string of our own (MARK and its text, the mark random, so
//   that no text of a file is one), and written back as the number.  Only for a text read and written in one place.
// - parseNotebook: a notebook's JSON with ordinary values only (NaN is null, an integer its double), and each such number's
//   text noted beside it, in metadata.sagebrush.numbers of its cell (its attachments' too), its output or the notebook: {its path, a JSON
//   array: its JSON text}.  putNumbers, as the notebook is written, puts back each text whose value is still what it was
//   read as, and takes the note out.

/** What a marked number starts with. */
export const MARK = `sagebrush-number-${Math.random()}${Math.random()}:`;
const MARKED = new RegExp(`"${MARK}([^"]*)"`, "g");
/** Whether a text may hold such a number: most don't, and are read by JSON.parse alone. */
const MAYBE = /NaN|Infinity|\d{16}|\d[eE]\+?\d/;
/** Each number outside the strings (with a colon after it, where it would be a key: refused). */
const TOKEN = /(?:NaN|-?(?:Infinity|\d[-+.\deE]*))[ \n\r\t]*:?/g;

function mark(text: string): string {
  let inside = false;
  return text.split('"').map((s) => {
    if (inside) {
      // (a quote after an odd number of backslashes is in the string)
      let b = s.length;
      while (s[b - 1] === "\\") b--;
      inside = (s.length - b) % 2 > 0;
      return s;
    }
    inside = true;
    return s.replace(TOKEN, (t) => {
      const n = +t, u = t.trim();
      if (Math.abs(n) < 9e15 || JSON.stringify(n) === u) return t;
      // (what isn't a number of JSON's nor Python's, or is a key, is refused here)
      if (/[\d:]/.test(u)) JSON.parse(u);
      return `"${MARK}${u}"`;
    });
  }).join('"');
}
const marked = (text: string): string => (MAYBE.test(text) ? mark(text) : text);
/** JSON.parse, also of NaN and the infinities: each number JSON would not keep a marked string, for stringifyExact. */
export const parseExact = (text: string): any => JSON.parse(marked(text));
/** The numbers parseExact marked, as they were, in a text JSON.stringify wrote. */
export const unmark = (json: string): string => json.replace(MARKED, "$1");
export const stringifyExact = (v: unknown, indent?: number): string => unmark(JSON.stringify(v, null, indent));
/** The number a marked string is, as its file has it; undefined for any other. */
export const numberText = (s: string): string | undefined => (s.startsWith(MARK) ? s.slice(MARK.length) : undefined);
const isMark = (v: unknown): v is string => typeof v === "string" && v.startsWith(MARK);

const object = (v: any): boolean => !!v && typeof v === "object";
/** The value JSON has for a marked number: as JSON writes it, null for one that isn't finite. */
const valueOf = (v: string): number | null => JSON.parse(JSON.stringify(Number(v.slice(MARK.length))));

const plain = (v: any): boolean => object(v) && !Array.isArray(v);

/** At most this many numbers noted one by one, of one output (or of a cell's or a notebook's metadata), in at most so
 * many characters of paths.  With more, the JSON text of each part that holds some is noted, once (of `data` or `metadata` itself, with as
 * many such parts). */
export const NOTES_MAX = 100;
const PATHS_MAX = 10_000;

/** A value, its key, what holds it, and the part it is in (`data`'s or `metadata`'s own item). */
type At = { v: any; k: string; up?: At; top?: At };
/** The note of a `sagebrush` that can't hold notes itself ({}, or no object): its JSON text, for putNumbers to put back. */
const SB = '["metadata","sagebrush"]';
/** `item` without the notes it came in a file with: notes are only ever made by takeNumbers. */
function dropNumbers(item: any): void {
  const old = item.metadata?.sagebrush;
  if (object(old) && Object.hasOwn(old, "numbers")) {
    delete old.numbers;
    if (!Object.keys(old).length) delete item.metadata.sagebrush;
  }
}
/** An nbformat 4 notebook (parseExact's, say) with no notes in it. */
export function dropNotes(nb: any): void {
  for (const x of [nb, ...nb.cells.flatMap((c: any) => [c, ...(Array.isArray(c?.outputs) ? c.outputs : [])])]) if (object(x)) dropNumbers(x);
}
/** `item`'s (an output's, a cell's, the notebook's) marked numbers noted in its metadata, and made ordinary values. */
function takeNumbers(item: any, parts: string[]): void {
  dropNumbers(item);
  const found: At[] = [], todo: At[] = parts.map((k) => ({ v: item[k], k }));
  for (let up; (up = todo.pop());) if (object(up.v)) for (const k of Object.keys(up.v)) {
    const at: At = { v: up.v[k], k, up, top: up.top };
    at.top ??= at;
    if (isMark(at.v)) found.push(at); else if (object(at.v)) todo.push(at);
  }
  // (metadata that isn't nbformat's, a list say: nowhere for a note, and never replaced by one)
  const md = item.metadata, sb = md?.sagebrush;
  if (!found.length || !(md === undefined || plain(md))) return;
  const fits = plain(sb) && Object.keys(sb).length > 0, was = sb === undefined || fits ? {} : { [SB]: stringifyExact(sb) };
  let numbers: Record<string, string> = {}, room = PATHS_MAX;
  for (const f of found.slice(0, NOTES_MAX)) {
    const path: string[] = [];
    for (let at: At | undefined = f; at && room > 0; at = at.up) room -= at.k.length + 1, path.push(at.k);
    if (room > 0) numbers[JSON.stringify(path.reverse())] = f.v.slice(MARK.length);
  }
  if (room <= 0 || found.length > NOTES_MAX) {
    let tops = new Set(found.map((f) => f.top!));
    if (tops.size > NOTES_MAX) tops = new Set(found.map((f) => f.top!.up!));
    numbers = Object.fromEntries([...tops].map((t) => [JSON.stringify(t.up ? [t.up.k, t.k] : [t.k]), stringifyExact(t.v)]));
  }
  for (const { v, k, up } of found) up!.v[k] = valueOf(v);
  item.metadata = { ...md, sagebrush: { ...(fits ? sb : {}), numbers: { ...was, ...numbers } } };
}

/** A notebook's JSON (any nbformat), its numbers that JSON doesn't keep noted beside their values. */
export function parseNotebook(text: string): any {
  const t = marked(text), some = t !== text, j = JSON.parse(t);
  if (!object(j)) return isMark(j) ? valueOf(j) : j;
  // (none: only a file's own `numbers` to take out)
  const take = (item: any, parts: string[]) => takeNumbers(item, some ? parts : []);
  take(j, ["metadata"]);
  for (const c of [j, ...(Array.isArray(j.worksheets) ? j.worksheets : [])].flatMap((w) => (Array.isArray(w?.cells) ? w.cells : []))) {
    if (!object(c)) continue;
    take(c, ["metadata", "attachments"]);
    for (const o of Array.isArray(c.outputs) ? c.outputs : []) if (object(o)) take(o, ["data", "metadata"]);
  }
  // (one anywhere else, where a notebook has no such number: its value alone)
  if (some) values(j);
  return j;
}
/** Each marked number still in `j` made its value. */
function values(j: any): void {
  for (const todo: any[] = [j]; todo.length;) {
    const o = todo.pop();
    for (const k of Object.keys(o)) if (isMark(o[k])) o[k] = valueOf(o[k]); else if (object(o[k])) todo.push(o[k]);
  }
}

/** Each number marked in `want` put at its place in o[k], where that still has the value it was read as (a list of
 * another length has changed: its places aren't the same ones). */
function put(o: any, k: string, want: any): void {
  for (const todo: [any, string, any][] = [[o, k, want]]; todo.length;) {
    const [o, k, want] = todo.pop()!;
    if (!object(o) || !Object.hasOwn(o, k) || !object(want) && !isMark(want)) continue;
    const v = o[k];
    if (isMark(want)) { if (v === valueOf(want)) o[k] = want; }
    else if (Array.isArray(want) ? Array.isArray(v) && v.length === want.length : plain(v)) for (const j of Object.keys(want)) todo.push([v, j, want[j]]);
  }
}
/** `item` as it is written: its notes taken out, and each number they are of marked, for unmark.  A number whose value
 * has changed since, or whose place isn't there, is left as it is now.  `item` itself isn't changed. */
export function putNumbers(item: any, most = NOTES_MAX + 1): any {
  if (item.metadata?.sagebrush?.numbers === undefined) return item;
  const out = structuredClone(item), sb = out.metadata.sagebrush, { numbers } = sb;
  delete sb.numbers;
  if (!Object.keys(sb).length) {
    let was: any;
    try { was = parseExact(numbers[SB]); } catch { /* (none) */ }
    // (in its place among the keys)
    if (was !== undefined && !(plain(was) && Object.keys(was).length)) out.metadata.sagebrush = was; else delete out.metadata.sagebrush;
  }
  // (no more than are ever made: another's could be any number of them)
  for (const path of Object.keys(numbers ?? {}).slice(0, most)) try {
    const ks = JSON.parse(path), last = ks.pop();
    let o = out;
    for (const k of ks) o = Object.hasOwn(o, k) && o[k];
    put(o, last, parseExact(numbers[path]));
  } catch { /* (not a note of ours, or its place isn't there: the value as it is) */ }
  return out;
}

/** A cell's metadata as its file has it, each number noted of it marked and no note left (null: empty, or none): to
 * compare two, whatever attachments' notes are beside it. */
export function exactMetadata(metadata: any): any {
  const md = metadata == null ? null : putNumbers({ metadata }).metadata;
  return plain(md) && !Object.keys(md).length ? null : md;
}
/** A cell's attachments with each number noted of them marked, not to be changed; null for none.  Attachments are
 * compared, merged and put in a cell (withAttachments) so: a number's note is in its cell's metadata, apart from them. */
export function markedAttachments(cell: any): any {
  const a = cell?.attachments && putNumbers({ metadata: cell.metadata, attachments: cell.attachments }).attachments;
  return a && Object.keys(a).length ? a : null;
}
/** ...and a copy of them, for another cell. */
export const exactAttachments = (cell: any): any => structuredClone(markedAttachments(cell));
/** Whether a value may be a number that JSON changed. */
const unsure = (v: unknown): boolean => v === null || typeof v === "number" && Math.abs(v) >= 9e15;
/** A cell's notes of its attachments' numbers alone: what goes with the attachments where its metadata doesn't (the
 * versions of a notebook's history, web/notebook/history.js).  {}: they have none, though a value could be a number's that
 * JSON changed; null: none is needed (or, in a version from before these notes, nothing is known). */
export function attachmentNotes(c: any): Record<string, string> | null {
  const all = c?.metadata?.sagebrush?.numbers;
  const own = plain(all) ? Object.entries(all).filter(([k]) => k.startsWith('["attachments"')) : [];
  if (own.length) return Object.fromEntries(own) as Record<string, string>;
  for (const todo: any[] = [c?.attachments]; todo.length;) {
    const o = todo.pop();
    if (object(o)) for (const v of Object.values(o)) if (unsure(v)) return {}; else if (object(v)) todo.push(v);
  }
  return null;
}
/** The attachments of a cell from such a version, its `numbers` marked.  (Two versions merged can have the notes of both.) */
export const versionAttachments = (c: any): any => putNumbers({ metadata: { sagebrush: { numbers: c.numbers } }, attachments: c.attachments }, 10 * NOTES_MAX).attachments;
/** Such a version's cell record as versions are merged: its attachments with every number in them that JSON may have changed
 * marked, those that are as they were too.  One from a version that says nothing of them: as one of `known` (such records of
 * the same cell, marked) has it, where that is still the value, or it would count as another number than theirs. */
export function mergeRecord(r: any, known: any[] = []): any {
  if (!r?.attachments) return r;
  if (!r.numbers) {
    if (!known.length) return r;
    const out = { ...r, attachments: structuredClone(r.attachments) };
    for (const todo: any[] = [[out.attachments, known.map((c) => c.attachments)]]; todo.length;) {
      const [o, theirs] = todo.pop();
      for (const k of Object.keys(o)) {
        const at = theirs.filter((t: any) => object(t) && Object.hasOwn(t, k)).map((t: any) => t[k]);
        if (object(o[k])) todo.push([o[k], at]);
        else if (unsure(o[k])) o[k] = at.find((v: any) => isMark(v) && JSON.stringify(valueOf(v)) === JSON.stringify(o[k])) ?? o[k];
      }
    }
    return out;
  }
  const { numbers: _, ...c } = r, out = { ...c, attachments: structuredClone(versionAttachments(r)) };
  for (const todo: any[] = [out.attachments]; todo.length;) {
    const o = todo.pop();
    for (const k of Object.keys(o)) if (unsure(o[k])) o[k] = MARK + JSON.stringify(o[k]); else if (object(o[k])) todo.push(o[k]);
  }
  return out;
}
/** ...and what came of it, as a version keeps it: ordinary values, and the notes of those that aren't as they were. */
export function mergedRecord(r: any): any {
  let some = false;
  for (const todo: any[] = [r?.attachments]; todo.length;) {
    const o = todo.pop();
    if (object(o)) for (const k of Object.keys(o)) {
      if (object(o[k])) todo.push(o[k]);
      else if (isMark(o[k])) { some = true; if (JSON.stringify(valueOf(o[k])) === numberText(o[k])) o[k] = valueOf(o[k]); }
    }
  }
  if (!some) return r;
  const c = withAttachments(null, r.attachments);
  return { ...r, attachments: c.attachments, numbers: c.metadata?.sagebrush.numbers ?? {} };
}
/** A cell from such a version, its `numbers` noted in its metadata (`metadata`: the one it has now, if it names none).
 * Of a version that says nothing of them (null), the notes the cell has now stay, each where its value is still that one. */
export function withAttachmentNotes(c: any, metadata: any = null): any {
  if (!c || !("numbers" in c)) return c;
  if (!c.numbers) {
    const { numbers: _, ...cell } = c, now = attachmentNotes({ metadata: "metadata" in c ? c.metadata : metadata });
    if (!now) return cell;
    c = { ...cell, numbers: now };
  }
  const { numbers: _, ...cell } = c;
  const r = withAttachments("metadata" in c ? c.metadata : metadata, versionAttachments(c));
  return { ...cell, ...(r.metadata || "metadata" in c ? { metadata: r.metadata } : {}), attachments: r.attachments };
}

/** A cell's metadata and attachments with `attachments` (exactAttachments') in place of its own: their numbers noted, the
 * metadata's own notes kept.  Neither argument is changed. */
export function withAttachments(metadata: any, attachments: any): { metadata: any; attachments: any } {
  const c = structuredClone({ ...putNumbers({ metadata: metadata ?? undefined }), attachments });
  takeNumbers(c, ["metadata", "attachments"]);
  values(c);
  return { metadata: c.metadata ?? null, attachments: c.attachments ?? null };
}

/** A notebook's document (web/notebook/types.ts's, or nbformat's) with each number noted in it marked, for unmark. */
export const exactNotebook = (doc: any): any => (!doc || !Array.isArray(doc.cells) ? doc : {
  ...putNumbers(doc),
  cells: doc.cells.map((c: any) => (object(c) ? { ...putNumbers(c), ...(Array.isArray(c.outputs) ? { outputs: c.outputs.map((o: any) => (object(o) ? putNumbers(o) : o)) } : {}) } : c)),
});

/** Where a file's own `sagebrush` that can't hold a mark is noted beside one (withMark): its JSON text. */
const REPLACED = "replaced";
/** The value such a note is of, in a list; undefined for a text that is no such note.  An object with keys holds the marks
 * itself, and is never one, but for the object that would be taken for a note (isNote). */
function notedValue(text: unknown): [any] | undefined {
  if (typeof text !== "string") return undefined;
  try { const v = parseExact(text); return !plain(v) || !Object.keys(v).length || isNote(v) ? [v] : undefined; } catch { return undefined; }
}
/** Whether a `sagebrush` with no mark in it is only a note: withMark never leaves one, so it is the file's own. */
const isNote = (sb: any): boolean => Object.keys(sb).every((k) => k === REPLACED || k === "numbers") && !!notedValue(sb[REPLACED]);
/** `metadata` (a cell's or a notebook's) with a mark of Sagebrush's own, `sagebrush[key]`, set to `value`, or (undefined)
 * taken out; null for none left.  A `sagebrush` of the file's that can't hold a mark ("x", 3, null, {}, or an object that
 * is itself like the note) is noted beside it, as its JSON text, and is there again when the last mark goes: as putNumbers
 * puts it back.  `metadata` isn't changed. */
export function withMark(metadata: any, key: string, value: unknown): any {
  const md = { ...(metadata ?? {}) }, has = Object.hasOwn(md, "sagebrush"), old = md.sagebrush;
  if (value === undefined && !(plain(old) && Object.hasOwn(old, key))) return metadata ?? null;
  let sb = plain(old) ? { ...old } : {};
  if (value !== undefined) {
    // (already noted, for numbers beside it: by one of the two notes, never both.  The note there may also be of the numbers
    // in an object that holds the marks itself: left as it is)
    const noted = plain(sb.numbers) ? sb.numbers[SB] : undefined;
    if (notedValue(noted) && !Object.hasOwn(sb, REPLACED)) {
      const { [SB]: _was, ...numbers } = sb.numbers;
      if (Object.keys(numbers).length) sb.numbers = numbers; else delete sb.numbers;
      sb[REPLACED] = noted;
    } else if (isNote(sb)) sb[REPLACED] = JSON.stringify({ [REPLACED]: sb[REPLACED] });
    else if (has && !Object.keys(sb).length) sb[REPLACED] = stringifyExact(old);
    sb[key] = value;
  } else {
    delete sb[key];
    if (isNote(sb)) {
      const { [REPLACED]: text, ...rest } = sb, [own] = notedValue(text)!;
      sb = plain(own) && Object.keys(own).length ? { ...own, ...rest } : { numbers: { ...(plain(rest.numbers) ? rest.numbers : {}), [SB]: text } };
    }
  }
  if (Object.keys(sb).length) md.sagebrush = sb; else delete md.sagebrush;
  return Object.keys(md).length ? md : null;
}
