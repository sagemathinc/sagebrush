// A file copied from one volume to another, or moved: its earlier versions go along (tt-store.ts). They are put into the new
// volume's own place, and count as there once they were read back from it. The old volume keeps its own, as it does those of
// a file deleted, so nothing is lost where this can't be done now; then it's said which files' versions didn't go.
import { readLogs, type Line } from "./tt-logs";
import { NotNow, parted, type Kind, type TtFile, type TtPlace } from "./tt-store";

/** What one history may be, unpacked: another volume's may have been changed by programs there. */
const MOST = 256 << 20;
export const CARRY = { /** how long the versions of all of it may take to be read back where they go */ ms: 60_000 };
/** What a document is, by its file's name. */
export const kindOf = (path: string): Kind => (/\.ipynb$/i.test(path) ? "notebook" : /\.board\.json$/i.test(path) ? "board" : "text");

/** A volume, as files come from it or go to it. */
export type Side = {
  place: TtPlace;
  /** its place's file for a path of the page's; null: it has none (then `own` is all there is, or nothing can go there) */
  file?(path: string, kind: Kind): Promise<TtFile | null>;
  /** a file's versions that are only in this browser, or may be */
  own?(path: string): Promise<Line[]>;
};

/** The versions of each file at `from` put with those of the file at `to`. The files (by `from`) whose versions aren't all known
 *  to be there: none, if all went. `a`, `b`: null where a volume keeps no histories. */
export async function carry(a: Side | null, b: Side | null, files: { from: string; to: string }[], ms = CARRY.ms): Promise<string[]> {
  if (!a || !files.length) return [];
  let have = new Set(files.map((f) => f.from));
  if (a.place.which) try { have = new Set(await a.place.which([...have])); } catch (e) {
    // (a host from before histories has none)
    if (!(e instanceof NotNow && e.why === "old")) throw e;
    have = new Set();
  }
  const todo = a.own ? files : files.filter((f) => have.has(f.from)), left = new Set(todo.map((f) => f.from));
  let at = 0, late = false;
  const all = Promise.all(Array.from({ length: Math.min(6, todo.length) }, async () => {
    while (at < todo.length && !late) {
      const f = todo[at++];
      try { if (await one(a, b, f, have.has(f.from))) left.delete(f.from); } catch (e) { console.warn("history:", e); }
    }
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((r) => { timer = setTimeout(() => { late = true; r(); }, ms); })]);
  clearTimeout(timer);
  return [...left];
}
async function one(a: Side, b: Side | null, f: { from: string; to: string }, kept: boolean): Promise<boolean> {
  const lines = new Map<string, Line>(), its = async (s: Side, path: string, kind: Kind) => (s.file ? s.file(path, kind) : { path, kind });
  let kind = kindOf(f.from), whole = true, files = null;
  const from = kept ? await its(a, f.from, kind) : null;
  try { files = from && (await a.place.read(from)); } catch (e) { if (!(e instanceof NotNow && e.why === "old")) throw e; }
  if (files) {
    const { versions, kinds } = parted(await readLogs(files, { unpacked: MOST }));
    for (const [id, l] of versions.lines) lines.set(id, l);
    // (something there can't be read: what can goes along, and it's said that not all did)
    whole = !versions.damaged.length && !versions.unread.length;
    if (kinds.length === 1) kind = kinds[0];
  }
  for (const l of (await a.own?.(f.from)) ?? []) if (!lines.has(l.id)) lines.set(l.id, l);
  if (!lines.size) return whole;
  const to = b && (await its(b, f.to, kind));
  if (!to) return false;
  const there = await b!.place.add(to, [...lines.values()], { all: true });
  return whole && [...lines.keys()].every((id) => there.has(id));
}
