// The Agents page: the memory and the board that all of the person's agents share, on every host and in this page (the next
// UI only; host/docs/global.md). The code and this browser's copy are a file of their own (/agents/global.js), fetched once
// it's known whose this browser is. Here: that, its hosts and My files; what the windows ask it (as one more host,
// "Every host"); and what the agents in this page are given of it.
import { knowOwner } from "../../workspace/account";
import type { FrameCall, ToolResult, ToolSchema } from "../../workspace/agent-frame-host";
import type { Folder } from "../../workspace/global-folder";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { CHAT_MEMORY_OFF, HOSTS_FORGOTTEN, ownerSettled } from "../../workspace/hostlink/sign-out";
import type { GlobalPart } from "../global/index";
import { type HostLink, linkOf, onOurs, ourHosts } from "./host-live";
import { GLOBAL_INSTRUCTION, GLOBAL_NAMES, GLOBAL_TOOLS } from "./global-tools";
import { uiNext } from "./ui-flag";

let part: GlobalPart | null = null, opening: Promise<GlobalPart | null> | null = null, failed = "";
const watched = new Map<HostLink, () => void>();

// ---- one more host for the windows: every host
export const GLOBAL = "global";
const record = { id: GLOBAL, name: "Every host" } as HostRecord;
const link: HostLink = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, dropped: false };
const BOARD = new Set(["post", "claim", "done", "decide"]);
/** Something of the copy changed: the board's threads one by one, anything else all of it. */
function news(ids: string[]) {
  const l = ids.map((id) => part?.copy.get(id)?.rec);
  if (!l.length || l.some((r) => !r || !BOARD.has(r.kind))) return changed();
  for (const thread of new Set(l.map((r) => r!.of))) for (const f of [...link.notify]) { try { f("board.changed", { thread }); } catch (e) { console.warn("global:", e); } }
}
const changed = () => { link.gen++; for (const f of [...link.state]) { try { f(); } catch (e) { console.warn("global:", e); } } };
/** The person's hosts, and this one first. */
export const withGlobal = {
  hosts: (): HostRecord[] | null => (uiNext() ? [record, ...(ourHosts() ?? [])] : ourHosts()),
  link: (r: HostRecord): HostLink => (r.id === GLOBAL ? link : linkOf(r)),
  open: async (r: HostRecord, open: (r: HostRecord) => Promise<boolean>) => (r.id === GLOBAL ? !!(await globalPart()) : open(r)),
};
/** Whether a host's note is one the page has itself (so it's shown once, as every host's). */
export const heldHere = (n: { id: string; scope: string }) => n.scope === GLOBAL && !!part?.notes.get(n.id);

/** …and a host's thread. */
export const threadHere = (t: { id: string; scope?: string }) => t.scope === GLOBAL && !!part?.board.get(t.id);

/** This browser's copy, opened once it's known whose it is; null when it can't be. */
export function globalPart(): Promise<GlobalPart | null> {
  if (part) return Promise.resolve(part);
  if (!uiNext()) return Promise.resolve(null);
  return (opening ??= (async () => {
    // (the last person here may have been somebody else: nothing of theirs is read. hostlink/sign-out.ts)
    for (let i = 0; !ownerSettled(); i++) { await knowOwner(i > 0); if (!ownerSettled()) await new Promise((r) => setTimeout(r, Math.min(15_000, 500 * 2 ** i))); }
    const m = (await import(new URL("./global.js", import.meta.url).href)) as typeof import("../global/index");
    const p = await m.openGlobal();
    part = p; failed = ""; link.down = undefined;
    link.client = { call: p.call } as unknown as HostLink["client"];
    p.copy.onChange(news);
    changed(); meet();
    return p;
  })().catch((e) => { failed = String((e as Error)?.message ?? e); link.down = failed; opening = null; console.warn("global:", e); changed(); return null; }));
}
/** The hosts there are, each given what it lacks as it connects. */
function meet() {
  if (!part) return;
  const now = new Set((ourHosts() ?? []).map(linkOf));
  for (const [l, off] of watched) if (!now.has(l) || l.dropped) { off(); watched.delete(l); }
  for (const l of now) {
    if (watched.has(l)) continue;
    let gen = -1;
    const id = l.record.id;
    const state = () => { const c = l.client; if (!c) part?.carry.left(id); else if (l.gen !== gen) { gen = l.gen; void part?.carry.met({ id, call: (m, p) => c.call(m, p, 30_000) }); } };
    const notify = (method: string) => { if (method === "global.new") part?.carry.news(id); };
    l.state.add(state); l.notify.add(notify);
    watched.set(l, () => { l.state.delete(state); l.notify.delete(notify); part?.carry.left(id); });
    state();
  }
}
/** Signed out, here or in another tab: nothing of it stays on the page (its database goes with the hosts'). */
function forget() {
  const was = part;
  part = null; opening = null; link.client = null; link.down = "signed out";
  for (const off of watched.values()) off();
  watched.clear();
  was?.stop();
  changed();
}
if (typeof window !== "undefined" && uiNext()) {
  window.addEventListener(HOSTS_FORGOTTEN, () => { forget(); setTimeout(() => void globalPart(), 1500); });
  window.addEventListener(HOSTS_CHANGED, meet);
  onOurs.add(meet);
  setTimeout(() => void globalPart(), 1000);
}

// ---- My files
/** This browser's copy, if it's open. */
export const globalNow = () => part;
/** Its files there (workspace/global-folder.ts), from this browser's copy. */
export const globalFolder: Folder = {
  list: async () => (await need()).folder.list(),
  read: async (n) => (await need()).folder.read(n),
  write: async (n, b) => (await need()).folder.write(n, b),
  remove: async (n) => (await need()).folder.remove(n),
  watch: (f) => { let off = () => {}, over = false; void globalPart().then((p) => { if (p && !over) off = p.folder.watch(f); }); return () => { over = true; off(); }; },
};
async function need(): Promise<GlobalPart> { const p = await Promise.race([globalPart(), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]); if (!p) throw new Error(failed || "it isn't open yet"); return p; }
/** What was written in this browser that is in no host and not in My files. */
export const unsentGlobal = () => part?.folder.unsent() ?? 0;

// ---- the agents in this page
/** Whether a chat's agent has the memory and the board (it does, unless the person turned it off for that chat). */
export function chatMemory(chat: string): boolean { try { return !(JSON.parse(localStorage.getItem(CHAT_MEMORY_OFF) ?? "[]") as string[]).includes(chat); } catch { return true; } }
/** Turned on or off for one chat, from its next message on (its tools at once). */
export function setChatMemory(chat: string, on: boolean): void {
  try {
    const l = (JSON.parse(localStorage.getItem(CHAT_MEMORY_OFF) ?? "[]") as string[]).filter((x) => x !== chat);
    localStorage.setItem(CHAT_MEMORY_OFF, JSON.stringify(on ? l : [...l, chat].slice(-500)));
  } catch {}
  part?.tools.forget(chat);
}
export const globalTools = (): ToolSchema[] => (uiNext() ? GLOBAL_TOOLS : []);
export const globalInstruction = () => (uiNext() ? ` ${GLOBAL_INSTRUCTION}` : "");
export const isGlobalTool = (name: string) => GLOBAL_NAMES.has(name);
/** An agent's call: the chat is the page's word (the frame host's), whatever its arguments say. */
export async function globalCall(c: Pick<FrameCall, "chat" | "name" | "args">): Promise<ToolResult> {
  const say = (text: string, isError = false): ToolResult => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });
  if (!chatMemory(c.chat)) return say("The person turned memory and the board off for this chat.", true);
  const p = await globalPart();
  if (!p) return say(`The person's memory can't be opened in this browser now${failed ? ` (${failed})` : ""}.`, true);
  try { const r = await p.tools.call(c.chat, c.name, c.args); return say(r.text, r.isError); } catch (e) { return say(String((e as Error)?.message ?? e), true); }
}
/** What goes to the agent after a message of the person's: "" when there's nothing new, it's off, or it takes too long. */
export function globalContext(chat: string, message: string): Promise<string> {
  if (!uiNext() || !chatMemory(chat)) return Promise.resolve("");
  let late = false;
  return Promise.race([
    globalPart().then((p) => (p && !late ? p.tools.forMessage(chat, message) : "")).catch(() => ""),
    new Promise<string>((r) => setTimeout(() => { late = true; r(""); }, 3000)),
  ]);
}
/** The message reached the agent, or didn't. */
export const globalGiven = (chat: string, ok: boolean) => part?.tools.started(chat, ok);
/** The chat's agent starts afresh. */
export const globalForget = (chat: string) => part?.tools.forget(chat);
