// TimeTravel in every browser (design/timetravel-logs.md): how histories lie in the person's encrypted drive. Pure code:
// no page, no storage, no network, no patchflow. What the lines say is tt-names.ts's (which file has which history) and
// tt-history.ts's (a history's versions).
//
// One central place per drive, never beside the files and nothing written into them (as git keeps .git). It holds many
// small folders, so that one file's history is found and read without the rest, in a drive with a million of them, and a
// push never writes a folder of thousands again:
//   .sagebrush/history/doc/ab/cd/<history>/     the versions of one file (docFolder)
//   .sagebrush/history/names/{h,p,s}/ab/c/      which history a file has, by history, by path, by contents (tt-names.ts)
//   .sagebrush/history/names/moves/             folders renamed
// and in each of them:
//   <log>.<k>.jsonl.gz    a part of one browser's log: `log` is its own random name, `k` the number of the part's first line
//   <sha256>.big.gz       one long text of a line (a picture), once
//
// A log only grows, and only its own browser writes it, so no two browsers ever write one file. A line has an id, and what
// is read is every log's lines together, once each: the order the logs are read in, a line there twice, and parts packed
// again into larger ones never matter. A browser adds to its own log the lines it has that no log in the drive has
// (`unsent`): what it made, and what was lost there. A log it finds other than it left it (this browser's storage copied to
// another machine) it writes no more: it takes a new name. A damaged part of its own log it writes anew.
//
// A line is [id, what it says, a sum of both], and one that doesn't fit its sum is never read, in whatever part it is.
// What a reader can't read, or doesn't know, it says (`damaged`, `unread`): then the history isn't whole (tt-history.ts).
// (the byte order mark is a character of the text like any other: a cell may begin with one)
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The histories' place in the drive: no file of the person's; never listed, pulled or removed as one. */
export const HISTORY_FOLDER = ".sagebrush/history";

/** One line: its id, which says which line it is wherever it's read, and what it says. */
export type Line = { id: string; at: unknown };
/** The files of one folder of these: name -> bytes. */
export type LogFiles = Map<string, Uint8Array>;

export const TT = {
  /** a log's last part is written again with each push until it is this long (its text, not packed): short, for the
   *  drive keeps what was written before for as long as it keeps older states */
  tail: 16 * 1024,
  /** this many parts of about one size become one; and twice as many of any sizes */
  fan: 16,
  /** …up to this size: a part this long is never written again. Into these only once as much again came after them: a reader
   *  of the last versions alone (tt-snap.ts) never gets one of them for a few lines at its end */
  most: 4 * 1024 * 1024,
  /** a log's numbers go on so much later after a part that was damaged: how many lines it had isn't known, and no number is
   *  used twice, by which a snapshot says what it has */
  jump: 10_000_000,
  /** a text in a line at least this long lies in a file of its own */
  big: 32 * 1024,
  /** a line longer than this isn't sent: all it says, its long texts too, as JSON (in characters, each at most 3 bytes) */
  line: 16 * 1024 * 1024,
  /** nor one with lists and objects nested deeper than this; none is read */
  deep: 200,
  /** a file is unpacked to at most this many bytes, which no part or long text written here reaches; the drive's files are at
   *  most as long */
  unpacked: 64 * 1024 * 1024,
};

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** A random name for a log or a history: 128 bits, so it says nothing and is nobody else's. */
export const newId = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));
export const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{32}$/.test(s);
export const sha256 = async (s: string | Uint8Array): Promise<string> =>
  hex(new Uint8Array(await crypto.subtle.digest("SHA-256", (typeof s === "string" ? enc.encode(s) : s) as BufferSource)));

/** Where a history's versions are. */
export const docFolder = (h: string): string => `${HISTORY_FOLDER}/doc/${h.slice(0, 2)}/${h.slice(2, 4)}/${h}`;
/** The folder and the name of a path of the histories' place; null for a file of the person's, or one that isn't ours. */
export function placeOf(path: string): { folder: string; name: string } | null {
  const i = path.lastIndexOf("/"), folder = path.slice(0, i), name = path.slice(i + 1);
  if (!folder.startsWith(HISTORY_FOLDER + "/") || !parseName(name)) return null;
  const f = folder.slice(HISTORY_FOLDER.length + 1), d = /^doc\/([0-9a-f]{2})\/([0-9a-f]{2})\/([0-9a-f]{32})$/.exec(f);
  return (d ? d[3].startsWith(d[1] + d[2]) : /^names\/(?:[hps]\/[0-9a-f]{2}\/[0-9a-f]|moves)$/.test(f)) ? { folder, name } : null;
}

export const partName = (log: string, k: number) => `${log}.${k}.jsonl.gz`;
export const bigName = (sha: string) => `${sha}.big.gz`;
export function parseName(name: string): { log: string; k: number } | { big: string } | null {
  const p = /^([0-9a-f]{32})\.(0|[1-9][0-9]{0,14})\.jsonl\.gz$/.exec(name);
  if (p) return { log: p[1], k: Number(p[2]) };
  const b = /^([0-9a-f]{64})\.big\.gz$/.exec(name);
  return b ? { big: b[1] } : null;
}

async function through(bytes: Uint8Array, t: { readable: ReadableStream; writable: WritableStream }, limit: number): Promise<{ bytes: Uint8Array; whole: boolean; size: number }> {
  const w = t.writable.getWriter(), got: Uint8Array[] = [];
  const wrote = w.write(bytes as unknown as BufferSource).then(() => w.close()).catch(() => {});
  let n = 0, whole = true;
  const r = t.readable.getReader();
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      n += value.length;
      if (n > limit) { whole = false; await r.cancel().catch(() => {}); break; }
      got.push(value);
    }
  } catch { whole = false; }
  await wrote;
  const out = new Uint8Array(got.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const g of got) { out.set(g, at); at += g.length; }
  return { bytes: out, whole, size: n };
}
export const pack = async (text: string): Promise<Uint8Array> => (await through(enc.encode(text), new CompressionStream("gzip"), Infinity)).bytes;
/** A packed text: null if it was cut short or changed (`raw`: what came out of it all the same;
 *  `size`: how long it was, or more than `limit`, where it stopped). */
export async function unpack(bytes: Uint8Array, limit = TT.unpacked): Promise<{ text: string | null; raw: Uint8Array; size: number }> {
  const r = await through(bytes, new DecompressionStream("gzip"), limit);
  let text: string | null = null;
  if (r.whole) try { text = dec.decode(r.bytes); } catch {}
  return { text, raw: r.bytes, size: r.size };
}

/** `x` as JSON with its keys in order: the same for equal values, whoever wrote them. */
export function canon(x: unknown): string {
  return JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v)) ?? "null";
}

// ---- long texts, in files of their own: {"$big": sha256} in their place
const BIG = "$big";
/** Why a line can't be read or written: it's nested too deep, or in another form. */
class NotALine extends Error {}
class NoText extends Error {}
const deeper = (d: number) => { if (d >= TT.deep) throw new NotALine(); return d + 1; };
async function lift(x: any, out: Map<string, string>, d = 0, only: (sha: string) => boolean = () => true): Promise<any> {
  if (typeof x === "string") {
    // (a text with half a character, as JavaScript allows, has no bytes in UTF-8: it stays in the line, where JSON escapes it)
    if (x.length < TT.big || /\p{Cs}/u.test(x)) return x;
    const s = await sha256(x);
    if (!only(s)) return x;
    out.set(s, x);
    return { [BIG]: s };
  }
  if (!x || typeof x !== "object") return x;
  d = deeper(d);
  if (Array.isArray(x)) { const a: any[] = []; for (const y of x) a.push(await lift(y, out, d, only)); return a; }
  const o: any = {};
  // (an object of the document's own with that key is wrapped, so it reads back as it was)
  if (Object.hasOwn(x, BIG)) return { [BIG]: null, of: Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => ["_" + k, await lift(v, out, deeper(d), only)]))) };
  for (const [k, v] of Object.entries(x)) Object.defineProperty(o, k, { value: await lift(v, out, d, only), enumerable: true, writable: true, configurable: true });
  return o;
}
function lower(x: any, bigs: Map<string, string>, d = 0): any {
  if (!x || typeof x !== "object") return x;
  d = deeper(d);
  if (Array.isArray(x)) return x.map((y) => lower(y, bigs, d));
  const o: any = {};
  if (Object.hasOwn(x, BIG)) {
    if (x[BIG] !== null) { const t = bigs.get(x[BIG]); if (t === undefined) throw new NoText(); return t; }
    for (const [k, v] of Object.entries(x.of ?? {})) Object.defineProperty(o, k.slice(1), { value: lower(v, bigs, d), enumerable: true, writable: true, configurable: true });
    return o;
  }
  for (const [k, v] of Object.entries(x)) Object.defineProperty(o, k, { value: lower(v, bigs, d), enumerable: true, writable: true, configurable: true });
  return o;
}

// ---- reading
export type Read = {
  /** every line there is, once each, by its id */
  lines: Map<string, Line>;
  /** which log has it, by the line's id: the first of them by name */
  from: Map<string, string>;
  /** what was lost: files cut short or changed, by name, and lines whose long text is ("<name> <line>") */
  damaged: string[];
  /** what this app can't read, or doesn't know: files by their name, lines by "<name> <line>". A newer app's, most likely */
  unread: string[];
};
const textOf = (l: Line) => canon([l.id, l.at]);
/** A line as it is written: ["<id>",…,"<sum>"], the sum that of the row without it. */
const rowOf = async (id: string, at: unknown) => { const t = JSON.stringify([id, at]); return `${t.slice(0, -1)},"${(await sha256(t)).slice(0, 16)}"]`; };
const SUM = /^,"([0-9a-f]{16})"\]$/;
const fits = async (row: string) => { const m = SUM.exec(row.slice(-20)); return !!m && (await sha256(row.slice(0, -20) + "]")).startsWith(m[1]); };
/** One part's rows, but for those that aren't as they were written: then, or if it was cut short, `whole` is false. (A row
 *  without a sum is in a form this app doesn't know. It is given all the same, unless the part is cut short or changed.) */
async function rowsOf(bytes: Uint8Array, limit?: number): Promise<{ rows: string[]; whole: boolean; size: number }> {
  const { text, raw, size } = await unpack(bytes, limit);
  const rows: string[] = [];
  // (hardly anything but ends of lines: no log, but something made to take for ever to be read)
  let ends = 0;
  for (let at = -1; (at = raw.indexOf(10, at + 1)) >= 0; ) ends++;
  if (ends > 1000 && ends * 16 > raw.length) return { rows, whole: false, size };
  if (text !== null && (text === "" || text.endsWith("\n"))) {
    const all = text.split("\n").slice(0, -1);
    // (some hundreds at once: one after another takes ten times as long)
    for (let i = 0; i < all.length; i += 500) {
      const some = all.slice(i, i + 500), ok = await Promise.all(some.map((row) => !SUM.test(row.slice(-20)) || fits(row)));
      rows.push(...some.filter((_, j) => ok[j]));
    }
    return { rows, whole: rows.length === all.length, size };
  }
  for (let at = 0, nl; (nl = raw.indexOf(10, at)) >= 0; at = nl + 1) {
    let row = "";
    try { row = dec.decode(raw.subarray(at, nl)); } catch {}
    if (await fits(row)) rows.push(row);
  }
  return { rows, whole: false, size };
}
/** A piece of a log: its rows from number `after.n` on, those before `upTo.n`; `id`: of the last line before that number. (A
 *  line may be there twice, sent again: only its number says which of them is meant.) */
export type Cut = { after?: End; upTo?: End };
export type End = { n: number; id: string };
/** Which of a part's rows those are, the first of them number `k`. One whose rows aren't `whole`, or have another line at that
 *  number, is read from end to end: a line twice is no harm, one left out is. */
const cutTo = (rows: string[], whole: boolean, k: number, { after, upTo }: Cut): [number, number] => {
  const at = (e: End | undefined, none: number, else_: number) => {
    if (!e) return none;
    const i = e.n - k;
    if (i <= 0) return 0;
    return whole && i <= rows.length && rows[i - 1].startsWith(`[${JSON.stringify(e.id)},`) ? i : else_;
  };
  return [at(after, 0, 0), at(upTo, rows.length, rows.length)];
};
/** Parts straddling a snapshot, and long texts named more than once, count just once in an opened history. */
export type Budget = { left: number; counted: Set<string> };
export class TooLong extends Error { constructor() { super("this history is too long to be read here"); } }
const room = (budget: Budget, name: string) => budget.counted.has(name) ? TT.unpacked : Math.min(TT.unpacked, budget.left);
function took(budget: Budget, name: string, size: number) {
  if (budget.counted.has(name)) return;
  if (size > budget.left) throw new TooLong();
  budget.left -= size;
  budget.counted.add(name);
}
async function longText(name: string, sha: string, bytes: Uint8Array, budget: Budget): Promise<string | null> {
  const { text, size } = await unpack(bytes, room(budget, name));
  took(budget, name, size);
  return text !== null && (await sha256(text)) === sha ? text : null;
}
/** All the logs of one folder together. The same files give the same lines, in any order. `unpacked`: the most bytes the
 *  folder's files may be together, unpacked; one longer is an error. `cut`: the logs only a piece of which is meant; `bigs`:
 *  asked for the long texts that are named in these files and aren't among them. */
export async function readLogs(files: LogFiles, o: { unpacked?: number; budget?: Budget; cut?: ReadonlyMap<string, Cut>; bigs?(names: string[]): Promise<LogFiles> } = {}): Promise<Read> {
  const lines = new Map<string, Line>(), from = new Map<string, string>(), damaged = new Map<string, string | null>(), unread: string[] = [], bigs = new Map<string, string>();
  const budget = o.budget ?? { left: o.unpacked ?? Infinity, counted: new Set<string>() };
  const text = async (name: string, sha: string, bytes: Uint8Array) => {
    const text = await longText(name, sha, bytes, budget);
    if (text !== null) bigs.set(sha, text); else damaged.set(name, null);
  };
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (!n) unread.push(name); else if ("big" in n) await text(name, n.big, bytes);
  }
  const parts: { name: string; log: string; rows: [number, string][] }[] = [], asked = new Set<string>();
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (!n || "big" in n) continue;
    const { rows, whole, size } = await rowsOf(bytes, room(budget, name)), [from, to] = cutTo(rows, whole, n.k, o.cut?.get(n.log) ?? {});
    took(budget, name, size);
    if (!whole) damaged.set(name, null);
    const its = rows.map((row, i): [number, string] => [i, row]).slice(from, to);
    parts.push({ name, log: n.log, rows: its });
    if (o.bigs) for (const [, row] of its) for (const s of namedIn(row)) if (!bigs.has(s) && !damaged.has(bigName(s))) asked.add(bigName(s));
  }
  if (asked.size) for (const [name, bytes] of await o.bigs!([...asked])) await text(name, (parseName(name) as { big: string }).big, bytes);
  for (const { name, log: its, rows } of parts) {
    for (const [i, row] of rows) {
      let l: Line, id = "";
      try {
        const x = JSON.parse(row);
        if (!Array.isArray(x) || x.length !== 3 || typeof x[0] !== "string" || !SUM.test(row.slice(-20))) throw new NotALine();
        l = { id: (id = x[0]), at: lower(x[1], bigs) };
      } catch (e) { if (e instanceof NoText) damaged.set(`${name} ${i}`, id); else unread.push(`${name} ${i}`); continue; }
      // (one id, two texts: two versions of the app may write one step differently. Both say the same; every browser takes
      //  the same one)
      const was = lines.get(l.id), log = from.get(l.id);
      if (!log || its < log) from.set(l.id, its);
      if (!was || textOf(l) < textOf(was)) lines.set(l.id, l);
    }
  }
  // (a line that another log has isn't lost)
  return { lines, from, damaged: [...damaged].filter(([, id]) => id === null || !lines.has(id)).map(([name]) => name).sort(), unread: unread.sort() };
}
/** The long texts a row names. */
export const namedIn = (row: string) => [...row.matchAll(/"\$big":"([0-9a-f]{64})"/g)].map((m) => m[1]);
/** The ids of the lines in one part, and the long texts they name; `whole`: false if any of it was lost. */
export async function idsIn(bytes: Uint8Array): Promise<{ ids: Map<string, string[]>; whole: boolean }> {
  const { rows, whole } = await rowsOf(bytes), ids = new Map<string, string[]>();
  for (const row of rows) try { ids.set(JSON.parse(row)[0], namedIn(row)); } catch {}
  return { ids, whole };
}
/** A file of one line, packed, and that line had back from it; null if any of it isn't as it was written. */
export const packOne = async (l: Line): Promise<Uint8Array> => pack((await rowOf(l.id, l.at)) + "\n");
export async function readOne(bytes: Uint8Array, limit?: number): Promise<Line | null> {
  const { rows, whole } = await rowsOf(bytes, limit);
  if (!whole || rows.length !== 1 || !SUM.test(rows[0].slice(-20))) return null;
  try { const x = JSON.parse(rows[0]); return Array.isArray(x) && x.length === 3 && typeof x[0] === "string" ? { id: x[0], at: x[1] } : null; } catch { return null; }
}
/** How many lines a part has, and the last one's id; null if it can't be read whole. */
export async function endOf(bytes: Uint8Array): Promise<{ n: number; id: string } | null> {
  const { rows, whole } = await rowsOf(bytes);
  try { return whole && rows.length ? { n: rows.length, id: JSON.parse(rows.at(-1)!)[0] } : null; } catch { return null; }
}
/** A value with its long texts taken out, those of them that `only` says, and put back (null: one isn't among `bigs`). */
export const lifted = (x: unknown, only: (sha: string) => boolean): Promise<unknown> => lift(x, new Map(), 0, only);
export const lowered = (x: unknown, bigs: Map<string, string>): unknown => { try { return lower(x, bigs); } catch { return null; } };
/** The long texts in these files, by what they're called: only those that are what their name says. */
export async function textsOf(files: LogFiles, budget: Budget = { left: Infinity, counted: new Set() }): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (!n || !("big" in n)) continue;
    const text = await longText(name, n.big, bytes, budget);
    if (text !== null) out.set(n.big, text);
  }
  return out;
}

/** The lines of `have` that no log in the drive has. */
export const unsent = (have: Iterable<Line>, drive: ReadonlyMap<string, Line>): Line[] => [...have].filter((l) => !drive.has(l.id));

// ---- writing
export type Plan = {
  write: LogFiles;
  remove: string[];
  /** lines too long, or nested too deep, for the drive: they stay in this browser */
  tooLong: string[];
};
/** A folder's files by name and (packed) size, each got as it's needed. */
export type Files = { list: { name: string; size: number }[]; get(name: string): Promise<Uint8Array> };
/** `stuck`: it can't be read whole; `cut`: nor could it before; `after`: numbers are missing between it and the part before */
type Part = { k: number; size: number; name: string; rows?: string[]; stuck?: boolean; cut?: boolean; after?: boolean };
// (a packed text's length, as its file ends with)
const lengthOf = (b: Uint8Array) => (b.length < 18 ? 0 : new DataView(b.buffer, b.byteOffset + b.length - 4, 4).getUint32(0, true));
// (which size a part is of: 0 the smallest)
const levelOf = (size: number) => { let l = 0; for (let s = TT.tail; size >= s * TT.fan && s < TT.most; s *= TT.fan) l++; return l; };
const lengthsOf = (rows: string[]) => rows.reduce((n, r) => n + r.length + 1, 0);

const holdsText = async (b: Uint8Array | undefined, sha: string) => { const t = b && (await unpack(b)).text; return typeof t === "string" && (await sha256(t)) === sha; };
/** (about how much text a packed part is, until it's read) */
const TIMES = 4;
/** What this browser writes to add `fresh` to its log: the last part again, longer, or a new one; and small parts packed
 *  into larger. `files`: the folder's files as they are in the drive; only the last parts of the log are asked for. Only files of `log` are written or removed (and
 *  long texts added, whose names are what they hold).
 *  `damaged`: what `readLogs` said of these files. Those of `log` are written anew with the lines still in them, and the
 *  others are in `fresh`, as the drive doesn't have them. So this is only for a browser that keeps every line it wrote
 *  here; one that doesn't gives none: they're left as they are, and are said to be damaged. */
export async function addTo(files: LogFiles | Files, log: string, fresh: Line[], damaged: readonly string[] = []): Promise<Plan> {
  const there = new Map(files instanceof Map ? [...files].map(([name, b]) => [name, lengthOf(b)]) : files.list.map((f) => [f.name, f.size * TIMES]));
  const get = async (name: string) => (!there.has(name) ? undefined : files instanceof Map ? files.get(name) : files.get(name));
  const write: LogFiles = new Map(), remove = new Set<string>(), tooLong: string[] = [], dirty = new Set<Part>();
  const parts: Part[] = [];
  // (only the last part is unpacked, the damaged ones, and those that become one)
  const rows = async (p: Part): Promise<string[]> => {
    if (!p.rows) { const r = await rowsOf((await get(p.name))!); p.rows = r.rows; p.stuck = !r.whole; if (r.whole) p.size = lengthsOf(r.rows); }
    return p.rows;
  };
  let gone = -1;
  for (const [name, size] of there) {
    const n = parseName(name);
    if (!n || !("log" in n) || n.log !== log) continue;
    const p: Part = { k: n.k, size, name };
    if (damaged.includes(name)) {
      p.size = lengthsOf(await rows(p));
      p.stuck = false;
      p.cut = true;
      if (!p.rows!.length) { remove.add(name); gone = Math.max(gone, n.k); continue; }
      dirty.add(p);
    }
    parts.push(p);
  }
  parts.sort((a, b) => a.k - b.k);
  let last = parts.at(-1);
  // (numbers go up by the lines written, and far past a part cut short: a number is never used for other lines)
  let next = last ? last.k + Math.max(1, (await rows(last)).length) + (last.stuck || last.cut ? TT.jump : 0) : 0;
  if (gone >= 0 && gone + TT.jump > next) { next = gone + TT.jump; last = undefined; }
  // (the last parts of about one size, `fan` of them: one part, under the first one's number. A larger one among them would
  //  keep small ones apart for good: twice as many are made one whatever their sizes)
  const packed = async () => {
    for (;;) {
      const to = parts.length - (parts.length && parts.at(-1)!.size < TT.tail ? 1 : 0);
      let run: Part[] = [];
      for (let lv = 0; !run.length && lv <= levelOf(TT.most); lv++) {
        let i = to, most = 0;
        const twice = lv ? TT.fan : 0;
        for (; i > 0 && !(i < to && parts[i].after) && !parts[i - 1].stuck && parts[i - 1].size < TT.most && levelOf(parts[i - 1].size) <= lv; i--) if (levelOf(parts[i - 1].size) === lv) most++;
        if (most >= TT.fan + twice || to - i >= 2 * TT.fan + twice) run = parts.slice(i, to);
      }
      // (no longer than it needs to be never to be written again)
      let n = 0, size = 0;
      while (n < run.length && size < TT.most) size += run[n++].size;
      if (n < 2) return;
      run = run.slice(0, n);
      for (const p of run) await rows(p);
      for (let j = 1; j < run.length; j++) if (run[j - 1].k + run[j - 1].rows!.length !== run[j].k) run[j].after = true;
      // (one can't be read whole, or numbers are missing after it: it stays as it is)
      if (run.some((p, j) => p.stuck || (j && p.after))) continue;
      // (how long they are is known only now)
      for (n = size = 0; n < run.length && size < TT.most; ) size += run[n++].size;
      if (n < 2) continue;
      run = run.slice(0, n);
      const one: Part = { k: run[0].k, size, name: run[0].name, rows: run.flatMap((p) => p.rows!), after: run[0].after };
      for (const p of run) { dirty.delete(p); if (there.has(p.name)) remove.add(p.name); }
      parts.splice(parts.indexOf(run[0]), n, one);
      dirty.add(one);
    }
  };
  for (const l of fresh) {
    const bigs = new Map<string, string>();
    let row: string;
    try {
      const at = await lift(l.at, bigs);
      if (JSON.stringify([l.id, l.at]).length > TT.line) throw new NotALine();
      row = await rowOf(l.id, at);
    } catch (e) { if (!(e instanceof NotALine)) throw e; tooLong.push(l.id); continue; }
    // (one there already is only left alone if it's whole)
    for (const [s, t] of bigs) if (!write.has(bigName(s)) && !(await holdsText(await get(bigName(s)), s))) write.set(bigName(s), await pack(t));
    if (!last || last.stuck || last.cut || last.size >= TT.tail) { last = { k: next, size: 0, name: partName(log, next), rows: [] }; parts.push(last); }
    last.rows!.push(row);
    last.size += row.length + 1;
    next = Math.max(next + 1, last.k + last.rows!.length);
    dirty.add(last);
  }
  if (dirty.size) await packed();
  for (const p of dirty) { write.set(p.name, await pack(p.rows!.join("\n") + "\n")); remove.delete(p.name); }
  return { write, remove: [...remove], tooLong };
}

/** Whether `log` in the drive is as this browser left it: `mine`, the SHA-256 of each of its files as this browser last
 *  wrote them. False: something else writes as this browser (its storage was copied), or a file of it was changed or lost:
 *  the browser takes a new name (`newId`) and never writes under this one again. A file of `damaged` (`readLogs`) is still
 *  its own, for a browser that will write it anew (`addTo`). */
export async function stillMine(files: LogFiles, log: string, mine: ReadonlyMap<string, string>, damaged: readonly string[] = []): Promise<boolean> {
  const own = [...files].filter(([name]) => { const n = parseName(name); return !!n && "log" in n && n.log === log; });
  if (own.length !== mine.size) return false;
  for (const [name, bytes] of own) if (!mine.has(name) || (!damaged.includes(name) && mine.get(name) !== (await sha256(bytes)))) return false;
  return true;
}
