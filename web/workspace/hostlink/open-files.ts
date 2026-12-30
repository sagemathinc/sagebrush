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
/** The chat's files as these say (copies: a chat's own are changed where they are). */
export function filesBy(t: Files, marks: readonly FileMark[]): Files {
  const own = new Map(marks.filter((f) => f.a && f.s !== "gone").map((f) => [keyOf(f), { ...f, a: { ...f.a! } }]));
  const artifacts = t.artifacts.flatMap((a) => { if (a.turn_id) return [a]; const k = keyOf({ id: a.id, a }), f = own.get(k); own.delete(k); return f ? [f.a] : []; });
  const closed = marks.filter((f) => f.s === "shut").map((f) => f.id);
  return { artifacts: [...artifacts, ...[...own.values()].map((f) => f.a)], closed: closed.length ? closed : undefined };
}
/** What a tab that has just taken these in knows. */
export const openBy = (marks: readonly FileMark[], written: boolean): Open => ({ seen: new Map(marks.map((f) => [f.id, f])), ...(written ? { kept: JSON.stringify(marks) } : {}) });
/** A change of the chat's files where they are, by `change` (a file moved, or deleted: its tab closed): each goes on with
 *  what's said of it, under its new name and id, as old as it was. null: it changed nothing. */
export function marksMoved(t: Files, marks: readonly FileMark[], change: () => boolean, now: number): FileMark[] | null {
  const was = new Map(t.artifacts.map((a) => [a.id, a])), had = marks.map((m) => ({ m, art: m.s === "gone" ? undefined : was.get(m.id) }));
  if (!change()) return null;
  const closed = shut(t), there = new Set(t.artifacts), out: FileMark[] = [], moved: FileMark[] = [], known = new Set<string>();
  // (a tab that hasn't heard of it still has the old name: older than this)
  const old = (m: FileMark) => { if (m.a) out.push({ ...m, id: `gone ${keyOf(m)}`, s: "gone", at: m.at + 1 }); };
  for (const { m, art } of had) {
    if (!art) { out.push(m); if (m.s === "shut") known.add(m.id); continue; }
    if (!there.has(art)) { old(m); continue; } // (the other of two tabs, by now of one file)
    const s = closed.has(art.id) ? "shut" : "open", is: FileMark = { id: art.id, s, at: s === m.s ? m.at : now, ...(m.a ? { a: { ...art } } : {}) };
    known.add(is.id);
    if (keyOf(is) === keyOf(m)) out.push(is); else { old(m); moved.push(is); }
  }
  for (const id of closed) if (!known.has(id)) out.push({ id, s: "shut", at: now });
  // (what was said before of a file of its new name is past)
  for (const m of moved) out.push({ ...m, at: Math.max(m.at, ...out.filter((x) => keyOf(x) === keyOf(m)).map((x) => x.at + 1)) });
  return merge(out, []);
}
/** The same where only the marks are at hand (what a page that went had left). */
export function movedIn(marks: readonly FileMark[], f: (t: Thread) => boolean, now: number): FileMark[] | null {
  const t = { id: "", title: "", entries: [], ...filesBy({ artifacts: [] }, marks) } as unknown as Thread;
  return marksMoved(t, marks, () => f(t), now);
}
