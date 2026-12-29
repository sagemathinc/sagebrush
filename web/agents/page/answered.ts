// The Agents page: the chats whose agent has answered while the person was elsewhere, marked in the list until they are
// opened. Kept in this browser by the chats' ids: 1, its agent works; 2, it's done, and the chat wasn't shown then. So one
// that was still working as the page went is marked too, once its host says that it's over.
import { HOST_ANSWERED } from "../../workspace/hostlink/sign-out";

const MOST = 300;
const read = (): Record<string, number> => { try { const v = JSON.parse(localStorage.getItem(HOST_ANSWERED) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
/** Whether each chat's agent worked as this page last had it. (Only a change is written down: two tabs that hear of it one
 *  after the other don't answer each other.) */
const worked = new Map<string, boolean>();
/** The chats that have an answer the person hasn't seen. `chats`: those known as they are now (a host that isn't connected
 *  says nothing of its own); `shown`: the one the person sees. */
export function answered(chats: readonly { id: string; running: boolean }[], shown: string): Set<string> {
  const was = read(), now = { ...was };
  for (const { id, running } of chats) {
    const before = worked.get(id);
    worked.set(id, running);
    if (running) { if (!before) now[id] = 1; }
    else if (id === shown) delete now[id];
    else if (before || (before === undefined && now[id] === 1)) now[id] = 2;
  }
  if (JSON.stringify(now) !== JSON.stringify(was)) try { localStorage.setItem(HOST_ANSWERED, JSON.stringify(Object.fromEntries(Object.entries(now).slice(-MOST)))); } catch {}
  return new Set(chats.filter((c) => !c.running && now[c.id] === 2).map((c) => c.id));
}
