// The Agents page: the panel beside a chat, closed by the person (its ✕): it stays closed for that chat, its tabs kept,
// over another chat shown meanwhile, Home, and a reload, until something is opened in it. A record by chat, of this
// browser's chats and the hosts': this tab goes by what was last done in it, a new page by what was last done in any. A
// host's chats' go with it, and at a sign-out (sign-out.ts). First-paint.js reads it too, for the room beside the chat.
import { PANE_SHUT } from "../../workspace/hostlink/sign-out";

const MOST = 500;
/** as this tab last had each: closed, or not */
const own = new Map<string, boolean>();
const all = (): Record<string, 1> => { try { const v = JSON.parse(localStorage.getItem(PANE_SHUT) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
// (no room, or no storage: this tab has it till it's closed)
function write(l: Record<string, 1>) { try { localStorage.setItem(PANE_SHUT, JSON.stringify(Object.fromEntries(Object.entries(l).slice(-MOST)))); } catch {} }

/** Whether the person closed the panel beside this chat: then nothing but the person opens it. */
export const paneShut = (chat: string): boolean => own.get(chat) ?? Object.hasOwn(all(), chat);
export function shutPane(chat: string) {
  own.set(chat, true);
  const l = all();
  delete l[chat];
  write({ ...l, [chat]: 1 });
}
/** Something is shown in it, or was opened there by the person for when that chat is shown. */
export function openedPane(chat: string) {
  if (own.get(chat) === false) return;
  own.set(chat, false);
  forget(chat);
}
/** The chat is another id's now (one made on its host), or gone (`to` not given). */
export function movePane(chat: string, to?: string) {
  if (to !== undefined && paneShut(chat)) shutPane(to);
  own.delete(chat);
  forget(chat);
}
function forget(chat: string) { const l = all(); if (Object.hasOwn(l, chat)) { delete l[chat]; write(l); } }
