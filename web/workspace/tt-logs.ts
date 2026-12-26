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
// another machine) it writes no more: it takes a new name.
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });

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
  /** this many parts of about one size become one */
  fan: 16,
  /** …up to this size: a part this long is never written again */
  most: 4 * 1024 * 1024,
  /** a text in a line at least this long lies in a file of its own */
  big: 32 * 1024,
  /** a line longer than this isn't sent, nor a long text of one (in characters, each at most 3 bytes) */
  line: 16 * 1024 * 1024,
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

async function through(bytes: Uint8Array, t: { readable: ReadableStream; writable: WritableStream }, limit: number): Promise<{ bytes: Uint8Array; whole: boolean }> {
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
  return { bytes: out, whole };
}
export const pack = async (text: string): Promise<Uint8Array> => (await through(enc.encode(text), new CompressionStream("gzip"), Infinity)).bytes;
/** A packed text, as far as it can be read: `whole` false if it was cut short or changed. */
export async function unpack(bytes: Uint8Array): Promise<{ text: string; whole: boolean }> {
  // (a file cut short gives what came before the cut; what follows its last whole line isn't one)
  const r = await through(bytes, new DecompressionStream("gzip"), TT.unpacked);
  try { return { text: dec.decode(r.bytes), whole: r.whole }; } catch {}
  const nl = r.bytes.lastIndexOf(10);
  try { return { text: dec.decode(r.bytes.subarray(0, nl + 1)), whole: false }; } catch { return { text: "", whole: false }; }
}

/** `x` as JSON with its keys in order: the same for equal values, whoever wrote them. */
export function canon(x: unknown): string {
  return JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v)) ?? "null";
}

// ---- long texts, in files of their own: {"$big": sha256} in their place
const BIG = "$big";
async function lift(x: any, out: Map<string, string>): Promise<any> {
  if (typeof x === "string") {
    if (x.length < TT.big) return x;
    const s = await sha256(x);
    out.set(s, x);
    return { [BIG]: s };
  }
  if (Array.isArray(x)) { const a: any[] = []; for (const y of x) a.push(await lift(y, out)); return a; }
  if (!x || typeof x !== "object") return x;
  const o: any = {};
  // (an object of the document's own with that key is wrapped, so it reads back as it was)
  if (Object.hasOwn(x, BIG)) return { [BIG]: null, of: Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => ["_" + k, await lift(v, out)]))) };
  for (const [k, v] of Object.entries(x)) Object.defineProperty(o, k, { value: await lift(v, out), enumerable: true, writable: true, configurable: true });
  return o;
}
class NoText extends Error {}
function lower(x: any, bigs: Map<string, string>): any {
  if (Array.isArray(x)) return x.map((y) => lower(y, bigs));
  if (!x || typeof x !== "object") return x;
  const o: any = {};
  if (Object.hasOwn(x, BIG)) {
    if (x[BIG] !== null) { const t = bigs.get(x[BIG]); if (t === undefined) throw new NoText(); return t; }
    for (const [k, v] of Object.entries(x.of ?? {})) Object.defineProperty(o, k.slice(1), { value: lower(v, bigs), enumerable: true, writable: true, configurable: true });
    return o;
  }
  for (const [k, v] of Object.entries(x)) Object.defineProperty(o, k, { value: lower(v, bigs), enumerable: true, writable: true, configurable: true });
  return o;
}

// ---- reading
export type Read = {
  /** every line there is, once each, by its id */
  lines: Map<string, Line>;
  /** files cut short or changed, by name, and lines whose long text is missing: what is in `lines` may not be all */
  damaged: string[];
};
const textOf = (l: Line) => canon([l.id, l.at]);
/** One part's lines, and whether it is whole. */
async function linesOf(bytes: Uint8Array): Promise<{ lines: Line[]; whole: boolean }> {
  const { text, whole } = await unpack(bytes);
  const out: Line[] = [];
  let ok = whole && (text === "" || text.endsWith("\n"));
  const rows = text.split("\n");
  // (the last row has no line end: cut short, or empty)
  rows.pop();
  for (const row of rows) {
    try {
      const x = JSON.parse(row);
      if (!Array.isArray(x) || x.length !== 2 || typeof x[0] !== "string") throw new Error();
      out.push({ id: x[0], at: x[1] });
    } catch { ok = false; }
  }
  return { lines: out, whole: ok };
}
/** All the logs of one folder together. The same files give the same lines, in any order. */
export async function readLogs(files: LogFiles): Promise<Read> {
  const lines = new Map<string, Line>(), damaged: string[] = [], bigs = new Map<string, string>();
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (!n || !("big" in n)) continue;
    const { text, whole } = await unpack(bytes);
    if (whole && (await sha256(text)) === n.big) bigs.set(n.big, text); else damaged.push(name);
  }
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (!n || "big" in n) continue;
    const { lines: got, whole } = await linesOf(bytes);
    if (!whole) damaged.push(name);
    for (const raw of got) {
      let l: Line;
      try { l = { id: raw.id, at: lower(raw.at, bigs) }; } catch (e) { if (!(e instanceof NoText)) throw e; damaged.push(name + " " + raw.id); continue; }
      // (one id, two texts: two versions of the app may write one step differently. Both say the same; every browser takes
      //  the same one)
      const was = lines.get(l.id);
      if (!was || textOf(l) < textOf(was)) lines.set(l.id, l);
    }
  }
  return { lines, damaged: damaged.sort() };
}
/** The lines of `have` that no log in the drive has. */
export const unsent = (have: Iterable<Line>, drive: ReadonlyMap<string, Line>): Line[] => [...have].filter((l) => !drive.has(l.id));

// ---- writing
export type Plan = {
  write: LogFiles;
  remove: string[];
  /** lines too long for the drive: they stay in this browser */
  tooLong: string[];
};
type Part = { k: number; size: number; name: string; rows?: string[] };
const rowsOf = async (b: Uint8Array) => { const rows = (await unpack(b)).text.split("\n"); rows.pop(); return rows; };
// (a packed text's length, as its file ends with)
const lengthOf = (b: Uint8Array) => (b.length < 18 ? 0 : new DataView(b.buffer, b.byteOffset + b.length - 4, 4).getUint32(0, true));
// (which size a part is of: 0 the smallest)
const levelOf = (size: number) => { let l = 0; for (let s = TT.tail; size >= s * TT.fan && s < TT.most; s *= TT.fan) l++; return l; };

const holdsText = async (b: Uint8Array | undefined, sha: string) => { if (!b) return false; const { text, whole } = await unpack(b); return whole && (await sha256(text)) === sha; };
/** What this browser writes to add `fresh` to its log: the last part again, longer, or a new one; and small parts packed
 *  into larger. `files`: the folder's files as they are in the drive. Only files of `log` are written or removed (and
 *  long texts added, whose names are what they hold). */
export async function addTo(files: LogFiles, log: string, fresh: Line[]): Promise<Plan> {
  const write: LogFiles = new Map(), remove = new Set<string>(), tooLong: string[] = [];
  const parts: Part[] = [];
  for (const [name, bytes] of files) {
    const n = parseName(name);
    if (n && "log" in n && n.log === log) parts.push({ k: n.k, size: lengthOf(bytes), name });
  }
  parts.sort((a, b) => a.k - b.k);
  // (only the last part is unpacked, and those that become one)
  const rows = async (p: Part) => (p.rows ??= await rowsOf(files.get(p.name)!));
  const end = parts.at(-1);
  // (numbers go up by the lines written, and past a part cut short: a number is never used for other lines)
  let next = end ? end.k + Math.max(1, (await rows(end)).length) : 0;
  const dirty = new Set<Part>();
  let last: Part | undefined = parts.at(-1);
  for (const l of fresh) {
    const bigs = new Map<string, string>(), row = JSON.stringify([l.id, await lift(l.at, bigs)]);
    if (row.length > TT.line || [...bigs.values()].some((t) => t.length > TT.line)) { tooLong.push(l.id); continue; }
    // (one there already is only left alone if it's whole)
    for (const [s, t] of bigs) if (!write.has(bigName(s)) && !(await holdsText(files.get(bigName(s)), s))) write.set(bigName(s), await pack(t));
    if (!last || last.size >= TT.tail) { last = { k: next, size: 0, name: partName(log, next), rows: [] }; parts.push(last); }
    last.rows!.push(row);
    last.size += row.length + 1;
    next = Math.max(next + 1, last.k + last.rows!.length);
    dirty.add(last);
  }
  if (!dirty.size) return { write, remove: [], tooLong };
  // (the last `fan` full parts of one size: one part, under the first one's number)
  for (let packed = true; packed; ) {
    packed = false;
    const full = parts.filter((p) => p.size >= TT.tail && p.size < TT.most), at = full.length - TT.fan;
    if (at < 0) break;
    const run = full.slice(at), lv = levelOf(run[TT.fan - 1].size), i = parts.indexOf(run[0]);
    if (run.reduce((x, p) => x + p.size, 0) > 2 * TT.most || run.some((p, j) => levelOf(p.size) !== lv || parts[i + j] !== p)) break;
    const one: Part = { k: run[0].k, size: run.reduce((x, p) => x + p.size, 0), name: run[0].name, rows: [] };
    for (const p of run) one.rows!.push(...(await rows(p)));
    for (const p of run) { dirty.delete(p); if (files.has(p.name)) remove.add(p.name); }
    parts.splice(i, TT.fan, one);
    dirty.add(one);
    packed = true;
  }
  for (const p of dirty) { write.set(p.name, await pack(p.rows!.join("\n") + "\n")); remove.delete(p.name); }
  return { write, remove: [...remove], tooLong };
}

/** Whether `log` in the drive is as this browser left it: `mine`, the SHA-256 of each of its files as this browser last
 *  wrote them. False: something else writes as this browser (its storage was copied), or a file of it was changed or lost:
 *  the browser takes a new name (`newId`) and never writes under this one again. */
export async function stillMine(files: LogFiles, log: string, mine: ReadonlyMap<string, string>): Promise<boolean> {
  const own = [...files].filter(([name]) => { const n = parseName(name); return !!n && "log" in n && n.log === log; });
  if (own.length !== mine.size) return false;
  for (const [name, bytes] of own) if (mine.get(name) !== (await sha256(bytes))) return false;
  return true;
}
