// The files the person has open beside a host's chat, in the copy of the chat this browser keeps (chat-cache.ts). Every tab
// writes that copy whole; the host gives back the messages, but only this browser knows of these files. So a tab that writes
// over another's copy takes over what that one opened, closed or opened again since.
import type { Thread } from "../agent-chat/events";

export type Files = Pick<Thread, "artifacts" | "closed">;
/** What a tab knows of a copy: its own files (their ids) and closed ones as it last read or wrote it, and all the copy then
 *  had, another tab's too (`kept`; `turn`: how often files had been moved in the copies by then). */
export type Open = { had: Set<string>; closed: Set<string>; kept?: Files; turn?: number };

const theirs = (t: Files) => t.artifacts.filter((a) => !a.turn_id);
const shut = (t: Files) => new Set(Array.isArray(t.closed) ? t.closed : []);
export const openFiles = (t: Files, turn?: number): Open => ({ had: new Set(theirs(t).map((a) => a.id)), closed: shut(t), kept: { artifacts: theirs(t).map((a) => ({ ...a })), closed: [...shut(t)] }, turn });

/** What to write for a tab that has `mine`, over a copy that has `kept`. A file only `kept` has was opened there, unless it was
 *  here before (`base`): then it was let go here. Likewise for the closed ones. null: nothing to take over. */
export function mergeOpen(mine: Files, kept: Files, base: Open): Files | null {
  const here = theirs(mine), ids = new Set(mine.artifacts.map((a) => a.id)), was = shut(kept), closed = shut(mine);
  const more = theirs(kept).filter((a) => !ids.has(a.id) && !base.had.has(a.id) && !here.some((x) => !!x.path && x.path === a.path && x.location === a.location));
  const all = new Set([...ids, ...more.map((a) => a.id)]);
  let other = more.length > 0;
  for (const id of was) if (!closed.has(id) && !base.closed.has(id) && all.has(id)) { closed.add(id); other = true; }
  for (const id of [...closed]) if (base.closed.has(id) && !was.has(id)) { closed.delete(id); other = true; }
  return other ? { artifacts: [...mine.artifacts, ...more], closed: [...closed] } : null;
}
