// A file copied from one volume to another, or moved: its earlier versions go along (tt-store.ts). They are put into the new
// volume's own place, and count as there once they were read back from it. The old volume keeps its own, as it does those of
// a file deleted, so nothing is lost where this can't be done now; then it's said which files' versions didn't go.
import { readLogs, type Line, type LogFiles } from "./tt-logs";
import { NotNow, parted, type Kind, type TtFile, type TtPlace } from "./tt-store";

/** What one history may be, unpacked: another volume's may have been changed by programs there. */
const MOST = 256 << 20;
export const CARRY = { /** how long the versions of all of it may take to be read back where they go */ ms: 60_000, /** …and how long what finds those left again may take */ markMs: 10_000 };
/** What a document is, by its file's name. */
export const kindOf = (path: string): Kind => (/\.ipynb$/i.test(path) ? "notebook" : /\.board\.json$/i.test(path) ? "board" : "text");

/** A volume, as files come from it or go to it. */
export type Side = {
  place: TtPlace;
  /** its place's file for a path of the page's; null: it has none (then `own` is all there is, or nothing can go there) */
  file?(path: string, kind: Kind): Promise<TtFile | null>;
  /** a file's versions that are only in this browser, or may be */
  own?(path: string): Promise<Line[]>;
  /** what finds a file's history again, whatever becomes of the file or its name; null: nothing does */
  mark?(path: string, kind: Kind): Promise<string | null>;
  /** …and what there is by that (`own`: instead of the path's) */
  marked?(mark: string): Promise<{ files: LogFiles | null; own?: Line[] }>;
  /** whether a file is there now */
  there?(path: string): Promise<boolean>;
};
/** A file whose versions didn't go along, and may later: `mark`, by which they're found; `until`, the last there was then (what
 *  the file it came from has had since isn't this one's). */
export type Left = { from: string; to: string; kind: Kind; mark: string | null; until: string };
type Got = { lines: Map<string, Line>; kind: Kind; whole: boolean };

/** The versions of each file at `from` put with those of the file at `to`. The files (by `from`) whose versions aren't all known
 *  to be there: none, if all went. `a`, `b`: null where a volume keeps no histories. `later`: told of those that can be tried
 *  again (tt-again.ts). */
export async function carry(a: Side | null, b: Side | null, files: { from: string; to: string }[], ms = CARRY.ms, later?: (l: Left) => void): Promise<string[]> {
  if (!a || !files.length) return [];
  let have = new Set(files.map((f) => f.from));
  if (a.place.which) try { have = new Set(await a.place.which([...have])); } catch (e) {
    // (a host from before histories has none)
    if (!(e instanceof NotNow && e.why === "old")) throw e;
    have = new Set();
  }
  const todo = a.own ? files : files.filter((f) => have.has(f.from)), left = new Set(todo.map((f) => f.from)), seen = new Map<string, Got & { went?: boolean }>();
  let at = 0, late = false;
  const all = Promise.all(Array.from({ length: Math.min(6, todo.length) }, async () => {
    while (at < todo.length && !late) {
      const f = todo[at++];
      try {
        const got: Got & { went?: boolean } = await gather(a, f.from, have.has(f.from));
        seen.set(f.from, got);
        got.went = await give(b, f.to, got);
        if (got.went && got.whole) left.delete(f.from);
      } catch (e) { console.warn("history:", e); }
    }
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((r) => { timer = setTimeout(() => { late = true; r(); }, ms); })]);
  clearTimeout(timer);
  if (later && b) await marks(a, todo.filter((f) => left.has(f.from) && !seen.get(f.from)?.went), have, seen, later);
  return [...left];
}
async function marks(a: Side, l: { from: string; to: string }[], have: Set<string>, seen: Map<string, Got>, later: (l: Left) => void) {
  // (what had no turn: what there is till now)
  const now = Date.now().toString(36).padStart(11, "0") + "~";
  let at = 0, over = false;
  const all = Promise.all(Array.from({ length: Math.min(6, l.length) }, async () => {
    while (at < l.length && !over) {
      const { from, to } = l[at++], got = seen.get(from), kind = got?.kind ?? kindOf(from), mark = have.has(from) ? await a.mark?.(from, kind).catch(() => null) ?? null : null;
      if (!over && (mark !== null || got)) later({ from, to, kind, mark, until: got ? [...got.lines.keys()].reduce((m, id) => (id.slice(2) > m ? id.slice(2) : m), "") : now });
    }
  }));
  await Promise.race([all, new Promise((r) => setTimeout(r, CARRY.markMs))]);
  over = true;
}
/** Once more, for one that was left. True: all there is of it is there now (or there is nothing any more). */
export async function again(a: Side, b: Side, l: Left): Promise<boolean> {
  const it = l.mark !== null && a.marked ? await a.marked(l.mark) : { files: null }, got = await parts(it.files, l.kind);
  for (const x of it.own ?? (await a.own?.(l.from)) ?? []) if (!got.lines.has(x.id)) got.lines.set(x.id, x);
  for (const id of got.lines.keys()) if (id.slice(2) > l.until) got.lines.delete(id);
  return give(b, l.to, got);
}
async function parts(files: LogFiles | null, kind: Kind): Promise<Got> {
  if (!files) return { lines: new Map(), kind, whole: true };
  const { versions, kinds } = parted(await readLogs(files, { unpacked: MOST }));
  // (something there can't be read: what can goes along, and it's said that not all did)
  return { lines: new Map(versions.lines), kind: kinds.length === 1 ? kinds[0] : kind, whole: !versions.damaged.length && !versions.unread.length };
}
async function gather(a: Side, path: string, kept: boolean): Promise<Got> {
  const kind = kindOf(path), from = kept ? (a.file ? await a.file(path, kind) : { path, kind }) : null;
  let files: LogFiles | null = null;
  try { files = from && (await a.place.read(from)); } catch (e) { if (!(e instanceof NotNow && e.why === "old")) throw e; }
  const got = await parts(files, kind);
  for (const l of (await a.own?.(path)) ?? []) if (!got.lines.has(l.id)) got.lines.set(l.id, l);
  return got;
}
/** True: all of them were read back there. */
async function give(b: Side | null, path: string, { lines, kind }: Got): Promise<boolean> {
  if (!lines.size) return true;
  const to = b && (b.file ? await b.file(path, kind) : { path, kind });
  if (!to) return false;
  const there = await b!.place.add(to, [...lines.values()], { all: true });
  return [...lines.keys()].every((id) => there.has(id));
}
