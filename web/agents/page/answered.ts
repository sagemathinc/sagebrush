// The Agents page: the chats whose agent has answered while the person was elsewhere, marked in the list until they are
// opened. Kept in this browser by the chats' ids, each with its host's ("": this browser's own): 1, its agent works; 2, it's
// done, and the chat wasn't shown then. So one that was still working as the page went is marked too, once its host says that
// it's over. What's kept of a chat goes with it, or with its host.
import { HOST_ANSWERED } from "../../workspace/hostlink/sign-out";

type Kept = Record<string, [1 | 2, string]>;
/** A chat as its host has it. `said`: it's how it is now, not what this browser kept of it (its host is connected, and has
 *  said which chats it has); `noAnswer`: its last turn was stopped by the person, cut off, or failed (the row says that itself). */
export type Told = { id: string; host: string; said: boolean; running: boolean; noAnswer: boolean };
const read = (): Kept => { try { const v = JSON.parse(localStorage.getItem(HOST_ANSWERED) ?? "{}"); return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => Array.isArray(x))) as Kept : {}; } catch { return {}; } };
/** Whether each chat's agent worked as this page last had it. (Only a change is written down: two tabs that hear of it one
 *  after the other don't answer each other.) */
const worked = new Map<string, boolean>();
/** The chats that have an answer the person hasn't seen. `told`: the hosts that have said which chats they have; `current`: the
 *  chat that's chosen, and `seen`, whether its answer is in sight. */
export function answered(chats: readonly Told[], told: ReadonlySet<string>, current: string, seen: (said: boolean) => boolean): Set<string> {
  const was = JSON.stringify(read()), now = JSON.parse(was) as Kept, shown = (id: string, said: boolean) => id === current && seen(said);
  for (const { id, host, said, running, noAnswer } of chats) {
    if (!said) { if (now[id]?.[0] === 2 && shown(id, said)) delete now[id]; continue; }
    const before = worked.get(id);
    worked.set(id, running);
    if (running) { if (!before) now[id] = [1, host]; }
    else if (noAnswer || shown(id, said)) delete now[id];
    else if (before || (before === undefined && now[id]?.[0] === 1)) now[id] = [2, host];
  }
  // (a chat that's gone; of this browser's own, one this page has had)
  const there = new Set(chats.map((c) => c.id));
  for (const [id, [, host]] of Object.entries(now)) if (!there.has(id) && (host ? told.has(host) : worked.has(id))) delete now[id];
  if (JSON.stringify(now) !== was) try { localStorage.setItem(HOST_ANSWERED, JSON.stringify(now)); } catch {}
  return new Set(chats.filter((c) => !c.running && now[c.id]?.[0] === 2).map((c) => c.id));
}
