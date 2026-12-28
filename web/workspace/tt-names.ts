// Which history each file has (tt-logs.ts, design/timetravel-logs.md): the drive's index path -> history, in the one place
// for histories, as git keeps names in its own place. Nothing is written into the files, and nothing beside them. Pure
// code, for a drive with a million histories: opening a file reads two small pieces of the index, and a folder renamed is
// one line, whatever is in it.
//
// Said of a history: its file's path, with the number of the commit it was said in (and its place in that commit). A
// browser commits only on top of what is there, so these numbers order everything that was ever said, without a clock, and
// what was said last holds, in every browser. A path has one history: the one that came to it last, by its own line or with
// a folder. What this browser has said and not sent yet comes after all (`LATER`), and is numbered when it's sent. A line in
// the drive with a number above the drive's own commit is left out.
//
// - Each piece is a folder of logs: names/h/<bucket of the history> has what is said of it, names/p/<bucket of the path's
//   SHA-256> the same line for who asks by path (which of them holds, the first says), names/s/<bucket of the SHA-256 of
//   the contents> (and names/h too) the histories whose file was found gone, by what it last had, names/moves the folders
//   renamed.
// - Renamed or moved in Sagebrush: one line (as git mv). A folder: one line, and each path said before it is read with it.
// - Moved outside: found by its contents, among the histories whose file is gone alone: when one history and one new file
//   have them. Only the last contents known of a history count, and only those seen where its file is said to be. Anything
//   else isn't guessed: the person links them.
// - A file deleted: its history stays, as one whose file is gone, until the person forgets it. In a drive the commit that takes
//   a file away, or puts another in its place, says so (`Ended`, one line beside the folders renamed): what comes to that path
//   later is another file, with a history of its own, whoever looks. So a history is that of the file that was at a path from
//   one commit to another (`life`); one put back is given its own again. Without that line, a file at the path has it.
import { HISTORY_FOLDER, isId, sha256, type Line } from "./tt-logs";

/** When something was said: the commit's number, the place in it, the log. */
type Said = { at: number; k: number; by: string };
export type Kept = Said & { h: string; path: string; from?: string };
export type Forgotten = Said & { h: string; forgotten: true };
/** Of a history: its file's path (`from`: the history its file was copied from), or that the person forgot it. */
export type Entry = Kept | Forgotten;
/** A folder renamed. */
export type Move = Said & { move: string; to: string };
/** The files that were at these paths are there no more since this commit: deleted, or another file is in their place. `ms`:
 *  when, by the clock of who says it. */
export type Ended = Said & { ended: string[]; ms: number };
type Event = Move | Ended;
/** The history whose file was found gone, by the SHA-256 it last had; `at`: the number of the last commit it was seen in. */
export type Lost = { lost: string; h: string; at: number };
/** The number of what isn't sent yet. */
export const LATER = Number.MAX_SAFE_INTEGER;

const N = `${HISTORY_FOLDER}/names`;
const bucket = (kind: "h" | "p" | "s", hash: string) => `${N}/${kind}/${hash.slice(0, 2)}/${hash[2]}`;
export const MOVES = `${N}/moves`;
export const byHistory = (h: string) => bucket("h", h);
export const byPath = async (path: string) => bucket("p", await sha256(path));
export const bySha = (sha: string) => bucket("s", sha);

/** The lines of one of these folders: from the drive, or kept here. (A folder that can't be read whole is an error, never "no
 *  history": the caller throws.) */
export type Lines = (folder: string) => Promise<Iterable<Line>>;

const lineOf = (x: Entry | Event | Lost): Line =>
  "ended" in x ? { id: `o ${x.at} ${x.k} ${x.by}`, at: x } : "lost" in x ? { id: `l ${x.lost} ${x.h} ${x.at}`, at: x } : "move" in x ? { id: `m ${x.at} ${x.k} ${x.by}`, at: x } : { id: `i ${x.h} ${x.at} ${x.k} ${x.by}`, at: x };
/** Where what is said goes: its line, in each folder it is asked for in. */
export async function placed(x: Entry | Event | Lost): Promise<{ folder: string; line: Line }[]> {
  const line = lineOf(x);
  if ("lost" in x) return [{ folder: bySha(x.lost), line }, { folder: byHistory(x.h), line }];
  if ("move" in x || "ended" in x) return [{ folder: MOVES, line }];
  return [{ folder: byHistory(x.h), line }, ...("path" in x ? [{ folder: await byPath(x.path), line }] : [])];
}
const number = (n: unknown, head: number) => Number.isSafeInteger(n) && (n as number) > 0 && (n as number) <= head;
const said = (e: any, head: number): e is Said => number(e.at, head) && Number.isSafeInteger(e.k) && e.k >= 0 && isId(e.by);
/** Whether a path can have a history: one in the person's drive, written in one way, and not in the histories' own place. */
export function isPath(p: unknown): p is string {
  if (typeof p !== "string" || /[\0\\]/.test(p) || p.split("/").some((s) => s === "" || s === "." || s === "..")) return false;
  const l = p.toLowerCase() + "/", own = HISTORY_FOLDER + "/";
  return !l.startsWith(own) && !own.startsWith(l);
}
/** What a line of the drive says; null if it can't be so, or its number is above the drive's own (`head`). A kind of line this
 *  app doesn't know is an error: it may say that a file has another history. */
function read(l: Line, head: number): Entry | Event | Lost | null {
  if (!/^[ilmo] /.test(l.id)) throw new Error("the index of histories has something in it that this version of the app doesn't know");
  const e = l.at as any;
  if (!e || typeof e !== "object") return null;
  const ok = "lost" in e ? typeof e.lost === "string" && /^[0-9a-f]{64}$/.test(e.lost) && isId(e.h) && number(e.at, head)
    : "ended" in e ? said(e, head) && Array.isArray((e as any).ended) && (e as any).ended.every(isPath) && Number.isFinite((e as any).ms)
    : said(e, head) && ("move" in e ? isPath((e as any).move) && isPath((e as any).to)
    : isId((e as any).h) && ((e as any).from === undefined || isId((e as any).from)) && ((e as any).forgotten === true ? !("path" in e) : isPath((e as any).path)));
  return ok && lineOf(e).id === l.id ? e : null;
}
/** Whether something kept elsewhere is what can be said, with a number up to `head`. */
export const isSaid = (x: unknown, head: number): x is Entry | Move => { const e = x as Entry | Move; return !!e && typeof e === "object" && !("lost" in e) && !("ended" in e) && read(lineOf(e), head) !== null; };
const order = (a: Said, b: Said) => a.at - b.at || a.k - b.k || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0);
const under = (path: string, from: string, to: string) => (path === from ? to : path.startsWith(from + "/") ? to + path.slice(from.length) : null);

/** A history as it is said to be: its last line, where its file is now, and what brought it there: that line, then the
 *  folders renamed since. */
type Held = { e: Entry; path?: string; by: Said[]; /** its file isn't there any more, where it was last */ over?: Ended };
/** Which of two came to a path last. (Moved with one folder: the one that was at the place before last.) */
function later(a: Said[], b: Said[], h: string, other: string): number {
  for (let i = 1; i <= a.length && i <= b.length; i++) { const d = order(a[a.length - i], b[b.length - i]); if (d) return d; }
  return a.length - b.length || (h > other ? 1 : h < other ? -1 : 0);
}

/** The index, read a piece at a time. `lines`: what is in the drive, or kept of it here; `head`: the number of the drive's
 *  commit they are from; `mine`: what this browser said and hasn't sent (LATER). */
export class Names {
  private list?: Promise<Event[]>;
  /** (`until`: only what was said before that) */
  constructor(private readonly lines: Lines, private readonly head: number, private readonly mine: readonly (Entry | Event)[] = [], private readonly until?: Said) {}

  private async said(folder: string): Promise<(Entry | Event | Lost)[]> {
    const all = [...(await this.lines(folder))].map((l) => read(l, this.head)).filter((x) => x !== null), { until } = this;
    return until ? all.filter((x) => ("lost" in x ? x.at < until.at : order(x, until) < 0)) : all;
  }
  private get own() { const { until } = this; return until ? this.mine.filter((x) => order(x, until) < 0) : this.mine; }
  private events(): Promise<Event[]> {
    return (this.list ??= (async () => [...(await this.said(MOVES)), ...this.own].filter((x): x is Event => "move" in x || "ended" in x).sort(order))());
  }
  private async renames(): Promise<Move[]> { return (await this.events()).filter((x) => "move" in x); }
  private async entries(folder: string, of: (e: Entry) => boolean): Promise<Entry[]> {
    return [...(await this.said(folder)), ...this.own].filter((x): x is Entry => "h" in x && !("lost" in x) && of(x));
  }
  private async held(h: string): Promise<Held | undefined> {
    const all = (await this.entries(byHistory(h), (e) => e.h === h)).sort(order), e = all.find((x) => "forgotten" in x) ?? all.at(-1);
    if (!e || !("path" in e)) return e && { e, by: [e] };
    const got: Held = { e, path: e.path, by: [e] };
    for (const m of await this.events()) {
      if (order(m, e) <= 0) continue;
      if ("ended" in m) { if (!m.ended.includes(got.path!)) continue; got.by.push(m); got.over = m; break; }
      const to = under(got.path!, m.move, m.to);
      if (to !== null) { got.path = to; got.by.push(m); }
    }
    return got;
  }
  /** What holds of a history, and its file's path now (`gone`: the last it had). */
  async entry(h: string): Promise<(Kept & { gone?: true }) | Forgotten | undefined> {
    const x = await this.held(h);
    return x && (x.path === undefined ? (x.e as Forgotten) : { ...(x.e as Kept), path: x.path, ...(x.over ? { gone: true as const } : {}) });
  }
  /** The history of the file that was at `path` in the commit `at`, whatever became of it, or was said of the path, since; and
   *  whether that file is known to be there no more (`over`). `was`: of a file that may be gone from there without a word: only
   *  the history the path had in that commit, or the one named. */
  async life(path: string, at: number, was?: { h?: string }): Promise<{ h?: string; over?: Ended }> {
    let p = path, over: Ended | undefined, since: Said | undefined;
    const stays: { name: string; after?: Said; before?: Said }[] = [];
    for (const m of await this.events()) {
      if (m.at <= at) continue;
      if ("move" in m) {
        const to = under(p, m.move, m.to);
        if (to === null) continue;
        stays.push({ name: p, after: since, before: m });
        p = to;
        since = m;
      } else if (m.ended.includes(p)) { over = m; break; }
    }
    const then = at >= this.head && !this.mine.length ? this : new Names(this.lines, Math.min(this.head, at));
    let h = await then.at(path);
    if (!h && then !== this) {
      // Find the first assignment while the file had each name. By the end
      // its history may have moved away and a different file taken its place.
      stays.push({ name: p, after: since, before: over });
      for (const { name, after, before } of stays) {
        const rows = await this.entries(await byPath(name), (x) => "path" in x && x.path === name && x.at > at &&
          (!after || order(after, x) < 0) && (!before || order(x, before) < 0));
        if (rows.length) { h = rows.sort(order)[0].h; break; }
      }
      if (was && h !== was.h) h = undefined;
    }
    // Once we know its history, follow the file's own moves too. The old name may
    // have been given to another file whose deletion says nothing about this one.
    if (h && then !== this) {
      const file = await this.held(h);
      if (file?.path === undefined) h = undefined; // forgotten since
      else over = file.over;
    }
    return { ...(h ? { h } : {}), ...(over ? { over } : {}) };
  }
  /** When a file at `path` was last said to be there no more. */
  async endedAt(path: string): Promise<Ended | undefined> { return (await this.events()).findLast((x): x is Ended => "ended" in x && x.ended.includes(path)); }
  /** The histories said to be of a file at `path` at some time. */
  private async saidOf(path: string): Promise<Set<string>> {
    // (the names it may have been said under: this one, and those the folders above it had)
    const names = new Set([path]), hs = new Set<string>();
    for (const m of (await this.renames()).toReversed()) for (const p of [...names]) { const was = under(p, m.to, m.move); if (was !== null) names.add(was); }
    for (const p of names) for (const e of await this.entries(await byPath(p), (x) => "path" in x && x.path === p)) hs.add(e.h);
    return hs;
  }
  /** The commits in which something was said that may have changed which history the file at `path` has. */
  async when(path: string): Promise<number[]> {
    const at = new Set((await this.events()).map((x) => x.at));
    for (const h of await this.saidOf(path)) for (const e of await this.entries(byHistory(h), (x) => x.h === h)) at.add(e.at);
    return [...at].sort((a, b) => a - b);
  }
  /** Whether a history began with a file at `path`, rather than came there with one. */
  async begunAt(h: string, path: string): Promise<boolean> {
    const e = (await this.entries(byHistory(h), (x) => x.h === h)).sort(order)[0];
    return !!e && "path" in e && e.path === path;
  }
  /** The history of the file at `path`. */
  async at(path: string): Promise<string | undefined> {
    let last: Held | undefined;
    for (const h of await this.saidOf(path)) {
      const x = await this.held(h);
      if (x?.path === path && !x.over && (!last || later(x.by, last.by, h, last.e.h) > 0)) last = x;
    }
    return last?.e.h;
  }
  /** Of the histories whose file was at `path` and is elsewhere by now, the one that left it last, with its file's path now:
   *  for who doesn't know yet that it went, by whatever renames, its own or its folders'. (One whose file ended is nowhere, and
   *  goes with no folder, until it's given a file again.) */
  async was(path: string): Promise<{ h: string; path: string } | undefined> {
    let last: { h: string; path: string; left: Said[] } | undefined;
    for (const h of await this.saidOf(path)) {
      // (where it was, one after another: its own lines, and the folders renamed between them)
      const all: (Entry | Event)[] = [...(await this.entries(byHistory(h), (e) => e.h === h)), ...(await this.events())].sort(order);
      let at: string | null = null, by: Said[] = [], left: Said[] | undefined;
      for (const x of all) {
        if ("forgotten" in x) { at = null; break; }
        const to: string | null = "path" in x ? x.path : at === null ? null : "ended" in x ? (x.ended.includes(at) ? null : at) : under(at, x.move, x.to) ?? at;
        // When several leave with one folder, compare how they got there, just as at() did before the move.
        if (at === path && to !== path) left = [...by, x];
        if ("path" in x) by = [x];
        else if (at !== to) by.push(x);
        at = to;
      }
      if (left && at !== null && at !== path && (!last || later(left, last.left, h, last.h) > 0)) last = { h, path: at, left };
    }
    return last && { h: last.h, path: last.path };
  }
  /** The histories whose file last had these bytes and is gone (`has`: whether a path has a file now). */
  async lost(sha: string, has: (path: string) => boolean): Promise<string[]> {
    const isLost = (x: Entry | Event | Lost): x is Lost => "lost" in x, out: string[] = [];
    for (const h of new Set((await this.said(bySha(sha))).filter(isLost).filter((x) => x.lost === sha).map((x) => x.h))) {
      // (what it was last seen with; two contents seen in one commit say nothing)
      const all = (await this.said(byHistory(h))).filter(isLost).filter((x) => x.h === h), at = all.reduce((n, x) => Math.max(n, x.at), 0);
      if (!at || all.some((x) => x.at === at && x.lost !== sha) || !all.some((x) => x.at === at)) continue;
      // (said to be elsewhere since: what the file there had isn't known)
      const x = await this.held(h);
      if (!x || x.path === undefined || x.over || x.e.at > at) continue;
      if (!has(x.path) || (await this.at(x.path)) !== h) out.push(h);
    }
    return out.sort();
  }
  /** The histories in one of the 4,096 pieces ("000" to "fff"), a page of `sagebrush history list --gone`. */
  async page(b: string): Promise<Entry[]> {
    const hs = new Set((await this.entries(bucket("h", b), (e) => e.h.startsWith(b))).map((e) => e.h));
    return Promise.all([...hs].sort().map(async (h) => (await this.entry(h))!));
  }
}

/** What a sync found gone and new, by contents: which new file is which history's. `added`: files without a history, by
 *  path, each with its SHA-256. One history and one file with the same contents, or nothing. */
export async function foundAgain(names: Names, added: ReadonlyMap<string, string>, has: (path: string) => boolean): Promise<{ h: string; path: string }[]> {
  const by = new Map<string, string[]>(), out: { h: string; path: string }[] = [];
  for (const [p, s] of added) by.set(s, [...(by.get(s) ?? []), p]);
  for (const [s, paths] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (paths.length !== 1) continue;
    const hs = await names.lost(s, has);
    if (hs.length === 1) out.push({ h: hs[0], path: paths[0] });
  }
  return out;
}

// ---- what this browser says, not sent yet: `mine`, in order
const next = (mine: readonly Said[]) => ({ at: LATER, k: mine.length ? Math.max(...mine.map((x) => x.k)) + 1 : 0 });
/** The file at `path` has history `h`: a new one, begun with the file or with the first change to it (`from`: that of the
 *  file it is a copy of); or one it had, when it was renamed or moved, put back from Trash, found again, or linked by the
 *  person. */
export async function give(names: Names, mine: readonly (Entry | Event)[], by: string, h: string, path: string, from?: string): Promise<Kept> {
  if (!isPath(path)) throw new Error("a file with this name can't have a history");
  const e = await names.entry(h);
  if (e && !("path" in e)) throw new Error("this history was forgotten");
  const f = (e as Kept | undefined)?.from ?? from;
  return { ...next(mine), by, h, path, ...(f ? { from: f } : {}) };
}
/** A folder renamed or moved, with all that is in it. */
export function renameFolder(mine: readonly (Entry | Event)[], by: string, move: string, to: string): Move {
  if (!isPath(move) || !isPath(to)) throw new Error("a folder with this name can't have histories");
  return { ...next(mine), by, move, to };
}
/** The files at these paths go, or others come in their place. */
export const end = (mine: readonly (Entry | Event)[], by: string, ended: string[], ms: number): Ended => ({ ...next(mine), by, ended, ms });
/** The person's word that a history goes for good. That it did stays written down, so that a browser that was away deletes
 *  its copy too and never brings it back. */
export const forget = (mine: readonly (Entry | Event)[], by: string, h: string): Forgotten => ({ ...next(mine), by, h, forgotten: true });
/** …as it is sent, by the log of this name, in the commit that will have this number: exactly it, as one above the drive's
 *  own isn't read. A commit planned again is numbered again. */
export const numbered = <T extends Entry | Event>(mine: readonly T[], at: number, by: string): T[] => [...mine].sort(order).map((x, k) => ({ ...x, at, k, by }));
