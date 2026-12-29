// The files the person has open beside a host's chat, as this browser keeps them (chat-cache.ts). Several tabs may show the
// chat, and the host knows nothing of these files; so each is kept with when it was last opened or closed, by whichever
// tab, and the newest stands, file by file. Kept again, or twice, nothing changes; so it doesn't matter who writes last.
import type { Artifact, Thread } from "../agent-chat/events";

/** `s`: open, closed (its tab is shut, the chat still has it), or let go of; `at`: when it became so; `a`: the file, for one
 *  the person opened. One of a turn's comes with the chat: only whether it's closed is said here. */
export type FileMark = { id: string; s: "open" | "shut" | "gone"; at: number; a?: Artifact };
/** What a tab knows: its own files as it last looked; `kept`: what of them is written; `left`: another page's, taken from
 *  where it left them, not written yet (host-reader.ts). */
export type Open = { seen: Map<string, FileMark>; kept?: string; left?: FileMark[] };
type Files = Pick<Thread, "artifacts" | "closed">;

/** How many are remembered besides those that are there: what was closed, or let go of, long ago is said no more. */
const MAX = 300;
const shut = (t: Files) => new Set(Array.isArray(t.closed) ? t.closed : []);
const keyOf = (f: { id: string; a?: Artifact }) => (f.a?.path ? JSON.stringify([f.a.location ?? "", f.a.path]) : `#${f.id}`);

/** The tab's files now, each with when it became so: what changed since it last looked, now. */
export function marksOf(t: Files, o: Open, now: number): FileMark[] {
  const own = new Map(t.artifacts.filter((a) => !a.turn_id).map((a) => [a.id, a])), closed = shut(t);
  let last = 0;
  for (const f of o.seen.values()) last = Math.max(last, f.at);
  const set = (id: string, s: FileMark["s"], a?: Artifact) => {
    const was = o.seen.get(id);
    o.seen.set(id, { id, s, at: was?.s === s ? was.at : (last = Math.max(now, last + 1)), ...(a ? { a: { ...a } } : {}) });
  };
  // (those gone first: the same file, opened anew under another id, is newer)
  for (const f of [...o.seen.values()]) if (f.a ? !own.has(f.id) : !closed.has(f.id)) set(f.id, f.a ? "gone" : "open", f.a);
  for (const [id, a] of own) set(id, closed.has(id) ? "shut" : "open", a);
  for (const id of closed) if (!own.has(id)) set(id, "shut");
  return merge([...o.seen.values()], []);
}
/** Both, the newest of each file; `a`'s where they're as old. */
export function merge(a: readonly FileMark[], b: readonly FileMark[]): FileMark[] {
  const all = new Map<string, FileMark>();
  for (const f of [...a, ...b]) { const k = keyOf(f), was = all.get(k); if (!was || f.at > was.at) all.set(k, f); }
  const l = [...all.values()], stays = (f: FileMark) => !!f.a && f.s !== "gone", past = l.filter((f) => !stays(f));
  if (past.length <= MAX) return l;
  const old = new Set(past.sort((x, y) => y.at - x.at).slice(MAX));
  return l.filter((f) => !old.has(f));
}
/** What a copy from before they were kept apart says of them, as old as it is. */
export const marksFrom = (t: Files, at: number): FileMark[] => marksOf(t, { seen: new Map() }, at).map((f) => ({ ...f, at }));
/** The chat's files as these say. */
export function filesBy(t: Files, marks: readonly FileMark[]): Files {
  const own = new Map(marks.filter((f) => f.a && f.s !== "gone").map((f) => [keyOf(f), f]));
  const artifacts = t.artifacts.flatMap((a) => { if (a.turn_id) return [a]; const k = keyOf({ id: a.id, a }), f = own.get(k); own.delete(k); return f ? [f.a!] : []; });
  const closed = marks.filter((f) => f.s === "shut").map((f) => f.id);
  return { artifacts: [...artifacts, ...[...own.values()].map((f) => f.a!)], closed: closed.length ? closed : undefined };
}
/** What a tab that has just taken these in knows. */
export const openBy = (marks: readonly FileMark[], written: boolean): Open => ({ seen: new Map(marks.map((f) => [f.id, f])), ...(written ? { kept: JSON.stringify(marks) } : {}) });
/** The files among them that `f` changes in a chat (a file moved); null: none. */
export function movedIn(marks: readonly FileMark[], f: (t: Thread) => boolean): FileMark[] | null {
  const t: Thread = { id: "", title: "", entries: [], artifacts: marks.flatMap((x) => (x.a ? [{ ...x.a }] : [])) } as unknown as Thread, was = t.artifacts.map((a) => a.id);
  if (!f(t)) return null;
  const now = new Map(t.artifacts.map((a, i) => [was[i], a]));
  return marks.map((x) => (x.a && now.has(x.id) ? { ...x, a: now.get(x.id) } : x));
}
