import type { Artifact } from "../../workspace/agent-chat/events";
import type { TreeAddr } from "../../workspace/files-tree";
import { HOSTS_FORGOTTEN, PANE_TAB } from "../../workspace/hostlink/sign-out";

const MOST = 500;
// The file in front belongs to this browser tab, like the reading position. A reload keeps it.
// Only change the one entry: a host may have been forgotten since the last write.
const shown = new Map<string, string>();
const pendingTrash = new Set<TreeAddr>();
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => { shown.clear(); pendingTrash.clear(); });
function tabs(): Record<string, string> {
  try { const v = JSON.parse(sessionStorage.getItem(PANE_TAB) ?? "{}"); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch {}
  return {};
}
// A file opened from Files may later get an agent's artifact id. Whichever
// way it opened, remember the same place and path. Other cards keep their id.
const address = (place: string, path: string) => place === "browser" ? path : `loc:${place}:${path}`;
export const tabKey = (a: Artifact) => a.path ? address(a.location ?? "browser", a.path) : a.id;

// A row has already disappeared from Files. Skip it on a return to the
// chat, but only close the tab once the move succeeds.
export function trashing(items: TreeAddr[], work: Promise<void>) {
  for (const item of items) pendingTrash.add(item);
  const done = () => { for (const item of items) pendingTrash.delete(item); };
  void work.then(done, done);
}
export function goingToTrash(a: Artifact) {
  if (a.path) for (const { place, path } of pendingTrash) {
    if ((a.location ?? "browser") === place && (a.path === path || a.path.startsWith(path + "/"))) return true;
  }
  return false;
}

export function followChoice(from: TreeAddr, to?: TreeAddr) {
  const was = address(from.place, from.path);
  for (const [chat, key] of new Map([...Object.entries(tabs()), ...shown])) {
    if (typeof key !== "string" || (key !== was && !key.startsWith(was + "/"))) continue;
    pickTab(chat, to && address(to.place, to.path + key.slice(was.length)));
  }
}

export function paneTab(chat: string): string | undefined {
  const id = shown.get(chat) ?? tabs()[chat];
  return typeof id === "string" ? id : undefined;
}
export function pickTab(chat: string, id?: string) {
  if (id !== undefined && shown.get(chat) === id) return;
  const l = tabs();
  delete l[chat];
  if (id === undefined) shown.delete(chat);
  else { shown.set(chat, id); l[chat] = id; }
  try { sessionStorage.setItem(PANE_TAB, JSON.stringify(Object.fromEntries(Object.entries(l).slice(-MOST)))); } catch {}
}

/** The host gave this chat its id, or the chat was deleted. */
export function movePane(chat: string, to?: string) {
  const id = paneTab(chat);
  if (id === undefined) return;
  if (to !== undefined) pickTab(to, id);
  pickTab(chat);
}
