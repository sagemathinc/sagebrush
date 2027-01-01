import { moveOpened } from "./art-times";
import type { Artifact } from "../../workspace/agent-chat/events";
import type { TreeAddr } from "../../workspace/files-tree";
import { hooks } from "./hooks";
import { HOSTS_FORGOTTEN, PANE_SHUT, PANE_TAB } from "../../workspace/hostlink/sign-out";

const MOST = 500;
// The file in front belongs to this browser tab, like the reading position. A reload keeps it.
// Only change the one entry: a host may have been forgotten since the last write.
const shown = new Map<string, string>();
const pendingTrash = new Set<TreeAddr>();
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => { shown.clear(); own.clear(); pendingTrash.clear(); });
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

// ---- the panel closed by the person (its ✕): it stays closed for that chat, its tabs kept, over another chat shown
// meanwhile, Home and a reload, until the person opens something in it. By chat, this browser's and the hosts': a tab goes
// by what was last done in it, a page loaded by what was last done in any. First-paint.js reads it for the room beside.
const own = new Map<string, boolean>(); // (as this tab last had each)
const all = (): Record<string, 1> => { try { const v = JSON.parse(localStorage.getItem(PANE_SHUT) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
// (no room, or no storage: this tab has it till it's closed)
function write(l: Record<string, 1>) { try { localStorage.setItem(PANE_SHUT, JSON.stringify(Object.fromEntries(Object.entries(l).slice(-MOST)))); } catch {} }
function forget(chat: string) { const l = all(); if (Object.hasOwn(l, chat)) { delete l[chat]; write(l); } }

/** Whether the person closed the panel beside this chat: then nothing but the person opens it. */
export const paneShut = (chat: string): boolean => own.get(chat) ?? Object.hasOwn(all(), chat);
export function shutPane(chat: string) {
  own.set(chat, true);
  const l = all();
  delete l[chat];
  write({ ...l, [chat]: 1 });
}
/** Something is shown in it, or was opened there by the person for when that chat is shown. */
export function openedPane(chat: string, id: string) {
  pickTab(chat, id);
  if (own.get(chat) === false) return;
  own.set(chat, false);
  forget(chat);
}
// (opened by the person, not only drawn again: also where another tab has closed it since)
hooks.fileOpened.push((t) => forget(t.id));
/** The host gave this chat its id, or the chat was deleted. */
export function movePane(chat: string, to?: string) {
  moveOpened(chat, to);
  if (to !== undefined && paneShut(chat)) shutPane(to);
  const id = paneTab(chat);
  if (id !== undefined) {
    if (to !== undefined) pickTab(to, id);
    pickTab(chat);
  }
  own.delete(chat);
  forget(chat);
}
