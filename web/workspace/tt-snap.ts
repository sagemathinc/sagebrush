// Snapshots of a history (tt-logs.ts): the document as it was at one state of the logs, so that a history of a hundred thousand
// versions opens with the last snapshot and what was written since (tt-reader.ts), and gets what is before that a step at a time.
// A browser makes one about every 300 versions (tt-sender.ts), as CoCalc's histories do. Pure code, without patchflow.
//
// A snapshot is only ever a shortcut. Every version's line stays in its log, and a history reads the same without its
// snapshots, or with damaged ones: then from the one before, or from the beginning. A file of its own, with a sum, written once
// and never changed:
//   .sagebrush/history/snap/ab/cd/<history>/<lines>.<bytes>.<versions>.<time>.<id>.snap.gz
// Not in the history's own folder: an app that doesn't know them never looks there, and reads the logs, whole. As it holds a
// text too, whatever takes a history's lines away takes this folder first (`foldersOf`).
//
// What a snapshot covers is said by the logs' own numbers: of each log, the lines before one. So a browser's versions that
// come late, however old they are, aren't covered, and are read; and which parts are needed is known from their names alone.
// `lines` and `bytes`, all logs' together, say how much was there: whether another one is due needs no file read either.
import { HISTORY_FOLDER, TT, bigName, docFolder, lifted, lowered, namedIn, packOne, parseName, readOne, textsOf, type Budget, type Cut, type Line, type LogFiles } from "./tt-logs.ts";

export const SNAP = {
  /** one is due after so many lines, and as many (packed) bytes of logs as it has itself: all of them are never more than the logs */
  every: 300,
  /** versions it covers that are named in it, the last ones: another browser may send those it has of them later */
  recent: 600,
  /** the longest one, packed and not, and the longest list of what couldn't be placed (tt-reader.ts) */
  most: 16 * 1024 * 1024, unpacked: 64 * 1024 * 1024, loose: 1024 * 1024,
  /** the most documents in one: more edits side by side than this are read from the snapshot before */
  heads: 16,
};

/** A file of a history as its place lists it; `tag`: another one whenever the file is written again. */
export type Listed = { name: string; size: number; tag: string };
/** A history as its place has it now: what there is, and files of it by name. One of them that isn't there any more, or is
 *  another by now, is `Changed` (tt-store.ts): then it's opened again. */
export type Opened = { parts: Listed[]; snaps: Listed[]; get(names: string[], signal?: AbortSignal): Promise<LogFiles> };

export const snapFolder = (h: string): string => `${HISTORY_FOLDER}/snap/${h.slice(0, 2)}/${h.slice(2, 4)}/${h}`;
/** All that is kept of a history, in the order it's taken away. */
export const foldersOf = (h: string): string[] => [snapFolder(h), docFolder(h)];
export type SnapName = { lines: number; bytes: number; versions: number; time: string; id: string };
export const snapName = (s: SnapName): string => `${s.lines}.${s.bytes}.${s.versions}.${s.time}.${s.id}.snap.gz`;
export function parseSnap(name: string): SnapName | null {
  const m = /^(0|[1-9][0-9]{0,14})\.(0|[1-9][0-9]{0,14})\.(0|[1-9][0-9]{0,14})\.([0-9a-z]{11})\.([0-9a-f]{32})\.snap\.gz$/.exec(name);
  return m && { lines: +m[1], bytes: +m[2], versions: +m[3], time: m[4], id: m[5] };
}
/** Whether a file is the snapshot its name says: what is in it isn't looked at. */
export async function checkSnap(name: string, bytes: Uint8Array, limit = SNAP.unpacked): Promise<boolean> {
  const n = parseSnap(name);
  return !!n && bytes.length <= SNAP.most && (await readOne(bytes, limit))?.id === `s ${n.id}`;
}
/** The snapshots of a folder, the most versions first. Packing parts together can lower both the last part number and the byte count. */
export const newestFirst = (l: readonly Listed[]): (Listed & { is: SnapName })[] =>
  l.flatMap((f) => { const is = parseSnap(f.name); return is ? [{ ...f, is }] : []; }).sort((a, b) => b.is.versions - a.is.versions || b.is.lines - a.is.lines || b.is.bytes - a.is.bytes || (a.name < b.name ? 1 : -1));

/** Of one log, what a snapshot has: the lines before number `n`, the last of them `id`; and its last part then, as it was. */
export type Upto = { n: number; id: string; k: number; tag: string };
/** What is in one. `heads`: the versions nothing was made on yet, and the last one; `env`: as its log `log` has it, without its
 *  steps, and `records` the document at it. */
export type Snap = {
  versions: number;
  through: Record<string, Upto>;
  heads: { env: any; log: string; records: object[]; base?: string | null }[];
  recent: string[];
  /** versions there were whose document couldn't be known, for one they were made on wasn't there (yet); and whole documents
   *  of versions that weren't there */
  loose: Line[];
  who: Record<string, string>;
  kinds: string[];
};
const isUpto = (x: any): x is Upto => Number.isSafeInteger(x?.n) && Number.isSafeInteger(x.k) && x.n > x.k && typeof x.id === "string" && typeof x.tag === "string";
/** What a snapshot's file says; null if it's damaged, or in a form this app doesn't know. `parts`: the history's own files,
 *  whose long texts it may name. */
export async function readSnap(f: Listed, parts: readonly Listed[], get: Opened["get"], budget?: Budget): Promise<Snap | null> {
  const n = parseSnap(f.name), bytes = n && f.size <= SNAP.most ? (await get([f.name])).get(f.name) : undefined, l = bytes && (await readOne(bytes, SNAP.unpacked)), x = l?.at as (Snap & { form?: unknown }) | undefined;
  if (!x || l!.id !== `s ${n!.id}` || x.form !== 1) return null;
  const named = [...new Set(namedIn(JSON.stringify(x.heads)))].map(bigName);
  if (named.some((b) => !parts.some((p) => p.name === b))) return null;
  const s = { ...x, heads: lowered(x.heads, await textsOf(named.length ? await get(named) : new Map(), budget)) } as Snap;
  if (!Number.isSafeInteger(s.versions) || !s.through || !Object.values(s.through).every(isUpto) || !Array.isArray(s.heads) || !Array.isArray(s.recent) || !Array.isArray(s.loose) || !s.who || !Array.isArray(s.kinds)) return null;
  // (a log it has isn't there: the lines it says it has aren't either)
  const logs = new Set(parts.flatMap((p) => { const y = parseName(p.name); return y && "log" in y ? [y.log] : []; }));
  return Object.keys(s.through).every((log) => logs.has(log)) ? s : null;
}
/** …and as a file; null if it's too long. Long texts that are in files of the history's own are only named. */
export async function writeSnap(name: SnapName, s: Snap, parts: readonly Listed[]): Promise<Uint8Array | null> {
  const here = new Set(parts.map((p) => p.name)), l: Line = { id: `s ${name.id}`, at: { form: 1, ...s, heads: await lifted(s.heads, (b) => here.has(bigName(b))) } };
  if (JSON.stringify(l.at).length > TT.line) return null;
  const bytes = await packOne(l);
  return bytes.length <= SNAP.most ? bytes : null;
}

/** A history's logs, by the names of their parts, in order; `next`: the number the next part begins with. */
export function logsOf(parts: readonly Listed[]): Map<string, (Listed & { k: number; next: number })[]> {
  const out = new Map<string, (Listed & { k: number; next: number })[]>();
  for (const p of parts) { const n = parseName(p.name); if (n && "log" in n) out.set(n.log, [...(out.get(n.log) ?? []), { ...p, k: n.k, next: Infinity }]); }
  for (const l of out.values()) { l.sort((a, b) => a.k - b.k); l.forEach((p, i) => { p.next = l[i + 1]?.k ?? Infinity; }); }
  return out;
}
/** How much is in the logs, as far as their names say: what snapshots are counted by. */
export function sizeOf(parts: readonly Listed[]): { lines: number; bytes: number } {
  let lines = 0, bytes = 0;
  for (const l of logsOf(parts).values()) { lines += l.at(-1)!.k; for (const p of l) bytes += p.size; }
  return { lines, bytes };
}
/** Whether another one is due. */
export function isDue(parts: readonly Listed[], snaps: readonly Listed[]): boolean {
  const now = sizeOf(parts), last = newestFirst(snaps)[0];
  return now.lines - (last?.is.lines ?? 0) >= SNAP.every && now.bytes - (last?.is.bytes ?? 0) >= (last?.size ?? 0);
}
/** The files with the lines that `to` has (null: all there are) and `from` doesn't (null: none has them), and which rows of
 *  each log are meant. */
export function between(parts: readonly Listed[], from: Snap | null, to: Snap | null): { names: string[]; cut: Map<string, Cut> } {
  const names: string[] = [], cut = new Map<string, Cut>();
  for (const [log, l] of logsOf(parts)) {
    const a = from?.through[log], b = to?.through[log], last = l.at(-1)!;
    // (the log is as it was then; or it wasn't there yet)
    if (to ? !b || (a && a.n >= b.n) : a && a.tag && a.k === last.k && a.tag === last.tag) continue;
    for (const p of l) if (p.next > (a?.n ?? 0) && (!b || p.k < b.n)) names.push(p.name);
    if (a || b) cut.set(log, { ...(a ? { after: a } : {}), ...(b ? { upTo: b } : {}) });
  }
  return { names, cut };
}
/** Whether all that `a` covers `b` does too: only such are read one after another. */
export const within = (a: Snap, b: Snap): boolean => Object.entries(a.through).every(([log, x]) => (b.through[log]?.n ?? 0) >= x.n);
