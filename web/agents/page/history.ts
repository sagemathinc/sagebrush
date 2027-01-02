// The Agents page's next UI: what the person opens, noted for the History tab of the bookmarks (global/history.ts
// keeps it): the chat shown and the file beside it, once each has been looked at for five seconds, in a
// tab in sight. What an agent opened counts once the person does something in it. Written at once, so a page that is
// loaded again or closed right after has it, and the person's other browsers have it then; what couldn't be is tried again
// a minute later, every ten minutes, and as the tab is left. It can be turned off in a browser: nothing is noted there then.
import type { Artifact } from "../../workspace/agent-chat/events";
import { browserName } from "../../workspace/browser-name";
import { isNewHostChat } from "../../workspace/hostlink/sign-out";
import type { Seen } from "../global/history";
import type { Thing } from "../global/marks";
import { chatThing } from "./bookmark-button";
import { fileThing, fileTo } from "./bookmark-files";
import { globalNow, onProjects } from "./global";
import { fileBehind, fileMode, overPlace, paneOf } from "./home";
import { hooks } from "./hooks";
import { current } from "./session";
import { openArtifact } from "./state";
import { uiNext } from "./ui-flag";

const LOOKED_MS = 5000, EACH_MS = 1000, SOON_MS = 60_000, WRITE_MS = 10 * 60_000, OFF = "sb-history-off";
/** Told as a line of this page's is new. */
export const onHistory = new Set<() => void>();
// (one setting for all this browser's tabs: read as it's asked for. `off` where a browser keeps nothing)
let off = false;
export const historyOff = () => { try { return localStorage.getItem(OFF) === "1" || off; } catch { return off; } };
export function setHistoryOff(on: boolean) {
  off = false;
  try { if (on) localStorage.setItem(OFF, "1"); else localStorage.removeItem(OFF); } catch { off = on; }
}
const tell = () => { for (const f of [...onHistory]) f(); };
/** What was opened and couldn't be kept, in words for the History tab; "": all of it is. (`whose`: counted on as the copy is
 *  let go of: what was said of one account's things isn't the next one's to read) */
let trouble = "", whose = 0;
/** …of the last one that isn't listed: its words, which it is, and whether they were given out. They stay until then, whatever
 *  is listed meanwhile */
let unkept = { text: "", key: "", said: false };
const allKept = () => { unkept = { text: "", key: "", said: false }; };
export const historyTrouble = () => { if (trouble) return trouble; if (unkept.text) unkept.said = true; return unkept.text; };
const hist = () => globalNow()?.historyOf(browserName()) ?? null;
export const historyNow = (): Seen[] | null => hist()?.all() ?? null;
/** One thing taken out of it, on every device; null: all of it. Null, or why it wasn't. */
export async function forget(to: string | null): Promise<string | null> {
  const h = hist(), why = h ? await (to === null ? h.clear() : h.remove(to)) : "nobody is signed in";
  if (to === null && !why) allKept();
  return why;
}

/** the files the person opened, or did something in, by their tabs */
const theirs = new Set<string>();
type Looked = { key: string; since: number; noted: boolean };
let chat: Looked = { key: "", since: 0, noted: true }, file: Looked = { ...chat }, wrote = 0, /** when the last was noted that couldn't be written; 0: none */ noted = 0;
/** One of the two places looked at: noted once it has been the same for long enough; and again if it's looked at on another day. */
function look(was: Looked, key: string, thing: () => Thing | null): Looked {
  const now = Date.now();
  if (key !== was.key) return { key, since: now, noted: !key };
  if (was.noted || now - was.since < LOOKED_MS) return was.noted && key && new Date(now).toDateString() !== new Date(was.since).toDateString() ? { key, since: now, noted: false } : was;
  const t = thing(), h = hist();
  if (!t || !h) return was;
  const why = h.saw(t);
  if (why) unkept = { text: `“${t.title ?? "Something you opened"}” isn't listed here: ${why}.`, key, said: false };
  else if (unkept.said || unkept.key === key) allKept();
  write();
  tell();
  return { ...was, noted: true };
}
function tick() {
  if (document.visibilityState !== "visible" || !globalNow()) { chat = { key: "", since: 0, noted: true }; file = { ...chat }; return; }
  // (what was opened before that is still written, and what was removed taken out)
  if ((noted && Date.now() - noted > SOON_MS) || Date.now() - wrote > WRITE_MS) write();
  if (historyOff()) { chat = { key: "", since: 0, noted: true }; file = { ...chat }; return; }
  // (over the board or the bookmarks nothing else is looked at; a task's view lies over its chat, and is that chat's)
  const over = !!overPlace(), t = current(), pane = paneOf(), a: Artifact | undefined = over || fileBehind() ? undefined : pane.artifacts.find((x) => x.id === openArtifact);
  chat = look(chat, over || fileMode || !t.entries.length || isNewHostChat(t.id) ? "" : t.id, () => chatThing(t));
  const at = a?.path && theirs.has(a.id) ? fileTo(a.location, a.path) : null;
  file = look(file, at ?? "", () => fileThing(a!.location, a!.path!));
}
function write() {
  const h = hist();
  if (!h) return;
  wrote = Date.now(); noted = 0;
  if (!h.waits()) return;
  const now = whose;
  void h.flush().then((why) => { if (now !== whose) return; if (why) noted ||= Date.now(); const was = trouble; trouble = why ? `What you opened lately isn't kept yet: ${why}.` : ""; if (trouble !== was) tell(); }, () => {});
}

if (typeof window !== "undefined" && uiNext()) {
  hooks.fileOpened.push((_, id) => { theirs.add(id); });
  for (const t of ["pointerdown", "keydown"]) document.addEventListener(t, (e) => { if (openArtifact && (e.target as Element | null)?.closest?.("#artifacts .pane-body, #artifacts .tab.on")) theirs.add(openArtifact); }, { capture: true, passive: true });
  wrote = Date.now();
  setInterval(tick, EACH_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") write(); });
  addEventListener("pagehide", write);
  onProjects.add((p) => { if (!p) { whose++; trouble = ""; allKept(); noted = 0; chat = { key: "", since: 0, noted: true }; file = { ...chat }; } tell(); });
  window.addEventListener("storage", (e) => { if (e.key === OFF || e.key === null) tell(); });
}
