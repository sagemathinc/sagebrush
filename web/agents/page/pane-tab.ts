import { HOSTS_FORGOTTEN, PANE_TAB } from "../../workspace/hostlink/sign-out";

const MOST = 500;
// The file in front belongs to this browser tab, like the reading position. A reload keeps it.
// Only change the one entry: a host may have been forgotten since the last write.
const shown = new Map<string, string>();
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => shown.clear());
function tabs(): Record<string, string> {
  try { const v = JSON.parse(sessionStorage.getItem(PANE_TAB) ?? "{}"); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch {}
  return {};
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
