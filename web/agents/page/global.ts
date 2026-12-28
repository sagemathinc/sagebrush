// The Agents page: the memory and the board that all of the person's agents share, on every host and in this page (the next
// UI only; host/docs/global.md). The code and this browser's copy are a file of their own (/agents/global.js), fetched once
// it's known whose this browser is. Here: that, and its hosts; what the windows ask it (as one more host,
// "Every host"); and what the agents in this page are given of it.
import { knowOwner, readAccount } from "../../workspace/account";
import type { FrameCall, ToolResult, ToolSchema } from "../../workspace/agent-frame-host";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { signInPressed, surelyTheirs, undone } from "../../workspace/hostlink/first-account";
import { CHAT_MEMORY_OFF, COPY_ASK, COPY_TOLD, COPY_WHOSE, copyHidden, copyOf, copySettled, copyWaits, dropCopy, HOSTS_FORGOTTEN, nobodysAgain, ownerNow, ownerSettled } from "../../workspace/hostlink/sign-out";
import { dropSignKey } from "../../workspace/hostlink/sign-key";
import { signInUrl } from "../../share-client/upload";
import { awayFor } from "../../workspace/hostlink/put-away";
import { SIGNED_IN_EVENT, SIGNED_IN_KEY, signedInHere } from "../../workspace/signed-in";
import type { GlobalPart } from "../global/index";
import { type HostLink, linkOf, onOurs, ourHosts } from "./host-live";
import { toast } from "./dom";
import { askWhose, whatIn } from "./global-whose";
import { GLOBAL_INSTRUCTION, GLOBAL_NAMES, GLOBAL_TOOLS } from "./global-tools";
import { uiNext } from "./ui-flag";

let part: GlobalPart | null = null, opening: Promise<GlobalPart | null> | null = null, failed = "", turn = 0;
/** whether the person is being asked whose what's here is, or left that open: then it stays shut till they open a window */
let waits: "" | "asked" | "later" = "";
/** what an agent's call does then, as it can't wait for that */
const onWaits = new Set<() => void>();
const WAITS = "it waits for your answer: whose the notes are that were written in this browser before you signed in";
const SHUT = "this browser keeps notes for who was signed in before: sign in as before, or delete them";
const watched = new Map<HostLink, () => void>();

// ---- one more host for the windows: every host
export const GLOBAL = "global";
const record = { id: GLOBAL, name: "Every host" } as HostRecord;
const link: HostLink = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, tries: 0, since: 0, lost: 0, stopped: false, refused: false, removed: false, letGo: new Set(), quiet: false, missed: false, answers: new Set(), way: null, port: null, direct: null, left: new Set(), dropped: false, skipped: false };
const BOARD = new Set(["post", "claim", "done", "decide"]);
/** The copy, where it may be used now: everything of this page that shows or gives something of it takes it from here, and
 *  the copy's own readers ask once more (global/gate.ts). */
const here = (): GlobalPart | null => (part?.open() ? part : null);
/** …it may not, though there is one: another account is in, say, and this tab hasn't been told yet. */
const shut = () => copyHidden() || (!!part && !part.open());
/** Something of the copy changed: the board's threads one by one, anything else all of it. */
function news(ids: string[]) {
  const p = here(), l = ids.map((id) => p?.copy.get(id)?.rec);
  if (!l.length || l.some((r) => !r || !BOARD.has(r.kind))) return changed();
  for (const thread of new Set(l.map((r) => r!.of))) for (const f of [...link.notify]) { try { f("board.changed", { thread }); } catch (e) { console.warn("global:", e); } }
}
const changed = () => { link.gen++; for (const f of [...link.state]) { try { f(); } catch (e) { console.warn("global:", e); } } };
/** The person's hosts, and this one first. (Nobody signed in: this one is out of sight, and the list isn't waited for.) */
export const withGlobal = {
  hosts: (): HostRecord[] | null => (!uiNext() ? ourHosts() : [...(shut() ? [] : [record]), ...(ourHosts() ?? [])]),
  link: (r: HostRecord): HostLink => (r.id === GLOBAL ? link : linkOf(r)),
  open: async (r: HostRecord, open: (r: HostRecord) => Promise<boolean>) => {
    if (r.id !== GLOBAL) return open(r);
    const at = askedAt();
    await settle();
    const p = await globalPart(true);
    p?.since(at);
    return !!p;
  },
};
/** When what runs now was asked for: the click's own time, or now. (A save that waits here was asked for before the wait.) */
const askedAt = () => globalThis.event?.timeStamp || performance.now();
/** whether nobody was signed in here since it was last known whose the copy is: asked again before it's opened */
let anew = false;
/** Whether a host's note is one the page has itself (so it's shown once, as every host's). */
export const heldHere = (n: { id: string; scope: string }) => n.scope === GLOBAL && !!here()?.notes.get(n.id);

/** …and a host's thread. */
export const threadHere = (t: { id: string; scope?: string }) => t.scope === GLOBAL && !!here()?.board.get(t.id);

/** Once it's known whose what this browser and this tab keep is, the site asked for it if need be: the last person here may
 *  have been somebody else, and nothing of theirs is read or shown till then (hostlink/sign-out.ts). False when it's `over`
 *  before. */
async function known(over: () => boolean): Promise<boolean> {
  for (let i = 0; anew || !ownerSettled(); i++) {
    // (a copy that is no account's by then is nobody's to guard)
    const whose = await knowOwner(anew || i > 0);
    if (over()) return false;
    if (whose === "in" || ownerNow() === null) anew = false;
    if (anew || !ownerSettled()) await new Promise((r) => setTimeout(r, Math.min(15_000, 500 * 2 ** i)));
  }
  return !over();
}
/** Signed out, with something an account has here out of sight. */
export const signInWaits = async (): Promise<boolean> => copyHidden() || (ownerNow() === null && signedInHere() === "" && (await awayFor().catch(() => [])).some(Boolean) && ownerNow() === null);
export const SIGN_IN_SAYS = "Sign in to see your notes. Nothing is lost.";
export const goSignIn = () => { signInPressed(); location.assign(signInUrl(location.pathname + location.search + location.hash)); };
/** …said to who looks for it. True where nothing can be shown. `inside`: what opens says it itself. (What is put away is looked
 *  for meanwhile: it opens at once.) */
export function signInSays(inside = false): boolean {
  const hidden = copyHidden(), say = () => toast(SIGN_IN_SAYS, 8000, { label: "Sign in", run: goSignIn });
  if (hidden) say();
  else if (!inside) void signInWaits().then((is) => { if (is) say(); });
  return hidden;
}
/** Whether it is known. */
export const isKnown = (): boolean => ownerSettled() && !anew && !copyHidden();
/** …for a window or a place that shows what was typed in this tab and not kept, which stays in its storage: false when
 *  nobody is signed in, or what was typed went meanwhile (`mine`: it's opened with words of the person's then). Said, when
 *  that takes a while. */
export async function knownHere(mine = false): Promise<boolean> {
  const says = setTimeout(() => toast("Asking who is signed in here…", 4000), 1500);
  try {
    for (;;) {
      const at = turn;
      if (copyHidden()) return false;
      if (await known(() => turn !== at || copyHidden())) return true;
      if (mine) return false;
    }
  } finally { clearTimeout(says); }
}
/** Told as nobody is signed in any more: the windows and places with the person's words in them go. */
export const onShut = new Set<() => void>();
/** …as something was taken out of it (undoJoined): what shows it is drawn anew. */
export const onUndone = new Set<() => void>();
/** …and as somebody is again. */
export const onBack = new Set<() => void>();

/** This browser's copy, opened once it's known whose it is; null when it can't be. `pressed`: the person opens a window of it,
 *  so what they left open is asked again. */
export function globalPart(pressed = false): Promise<GlobalPart | null> {
  if (copyHidden()) { anew = true; return Promise.resolve(null); }
  if (part?.over()) anewNow();
  if (part) return Promise.resolve(part);
  if (waits === "later" && !pressed && copyWaits()) return Promise.resolve(null);
  if (!uiNext()) return Promise.resolve(null);
  // (signed out as it opens: what was read is the last person's, and is let go)
  const mine = turn, over = () => turn !== mine || copyHidden();
  return (opening ??= (async () => {
    if (!(await known(over))) return null;
    const m = (await import(new URL("./global.js", import.meta.url).href)) as typeof import("../global/index");
    if (over()) return null;
    const p = await theirs(() => m.openGlobal(anewNow), over);
    if (!p || over()) { p?.stop(); return null; }
    // (theirs from the last time they were signed in here. It couldn't be had now: it stays where it is till the next time)
    const id = ownerNow();
    if (!copyWaits()) await p.takeBack(id ?? "").catch((e) => console.warn("global:", e));
    if (over()) { p.stop(); return null; }
    if (p.over()) { p.stop(); throw new Error("another account came in as it was opened"); }
    part = p; failed = ""; again = 1500; link.down = undefined;
    link.client = { call: p.call } as unknown as HostLink["client"];
    p.copy.onChange(news);
    changed(); meet(); void sayJoined();
    // (a change asked for before that was settled came just after)
    void settle();
    return p;
  })().catch((e) => {
    if (over()) return null;
    // (somebody else came in as it was read, say: it's opened again, for whoever is in by then)
    setTimeout(() => { if (failed && !part) void globalPart(); }, again); again = Math.min(2 * again, 60_000);
    failed = String((e as Error)?.message ?? e); link.down = failed; opening = null; console.warn("global:", e); changed(); return null;
  }));
}
/** The copy, once what was written in it while nobody was signed in is the person's or gone; null: they haven't said. */
async function theirs(open: () => Promise<GlobalPart>, over: () => boolean): Promise<GlobalPart | null> {
  for (;;) {
    const p = await open();
    if (over() || !copyWaits()) return p;
    // (another tab may have written something since it was read, or be about to: it's read anew after that)
    let written = true;
    if (!p.writtenHere()) { try { written = await p.written(() => { if (!over()) copySettled(); }); } catch (e) { p.stop(); throw e; } if (over()) return p; }
    if (!written) return p;
    if (!p.writtenHere()) { p.stop(); continue; }
    // (or it's known whose: theirs again once the site says that they're signed in, and shut till then)
    const other = copyOf() !== null, why = other ? SHUT : WAITS, back = other && (await knowOwner()) === "in" && copyOf() === ownerNow();
    if (over()) { p.stop(); return null; }
    if (back) { try { await p.keepAsMine(); } catch (e) { p.stop(); throw e; } copySettled(); return p; }
    if (!other && (await surelyTheirs(await p.begun()))) {
      if (over()) { p.stop(); return null; }
      // (the line that says so first: cut off after it, they're asked)
      try { await p.joined({ ids: p.mineNow(), what: whatIn(p.here()) }); await p.keepAsMine(); } catch (e) { p.stop(); throw e; }
      copySettled(); joinedNow = true;
      return p;
    }
    if (over()) { p.stop(); return null; }
    waits = "asked"; link.down = why; changed();
    for (const f of [...onWaits]) f();
    const said = await askWhose(p.here(), other);
    if (over()) { p.stop(); return null; }
    waits = "";
    if (said === true) { try { await p.keepAsMine(); } catch (e) { p.stop(); throw e; } copySettled(); return p; }
    p.stop();
    if (said === false) {
      if (await dropCopy()) { await dropSignKey(); copySettled(); } else { toast("They couldn't be deleted: close this site's other tabs, then try again.", 6000); await new Promise((r) => setTimeout(r, 1000)); }
    }
    if (said === null) { waits = "later"; opening = null; link.down = why; changed(); return null; }
  }
}
// ---- what was written signed out and became the account's by itself (hostlink/first-account.ts): said, and taken back if they want
/** …and the chats made then (chats-first.ts, which says so itself): how many, whether that was never said, that it's read, taken back. */
export const madeBefore = { chats: async (): Promise<number> => 0, now: (): boolean => false, read: (): void => {}, back: async (): Promise<{ went: number; since: number } | null> => ({ went: 0, since: 0 }) };
let joinedNow = false, joined: { what: string; who: string; only: string } | null = null;
export const joinedHere = () => (here() ? joined : null);
async function sayJoined(): Promise<void> {
  const p = here(), j = await p?.joined().catch(() => null);
  let first = joinedNow;
  joined = null; joinedNow = false;
  const chats = await madeBefore.chats(), its = chats ? `${chats} chat${chats === 1 ? "" : "s"}` : "";
  if (!p || (!j && !its)) return;
  const a = await readAccount(AbortSignal.timeout(10_000));
  if (p !== here()) return;
  joined = { what: !j ? its : !its ? j.what : `${j.what.replace(/ and (?=[^,]*$)/, ", ")} and ${its}`, who: a.state === "in" && a.id === ownerNow() ? a.email || a.name : "",
    // (what no computer of theirs gets, and Cloud doesn't: chats; and with no computer the rest too)
    only: (ourHosts() ?? []).length ? (its ? (chats === 1 ? "The chat is" : "The chats are") : "") : (j ? !its && /^1 [^,]*$/.test(j.what) && !/ and /.test(j.what) : chats === 1) ? "It's" : "They're" };
  changed();
  // (a first sign-in shows the recovery sheet too, before or just after this, and under that it can't be pressed: said once
  //  that's closed, and again if it came over it)
  const covered = () => !!document.querySelector("dialog:modal"), over = async () => { await new Promise((r) => setTimeout(r, 500)); return p !== here() || !joined; };
  if (its && madeBefore.now()) first = true;
  while (first) {
    while (covered()) if (await over()) return;
    toast(joinedLine(joined!), 15_000, { label: "Undo", run: undoJoined });
    for (const end = Date.now() + 15_000; Date.now() < end && !covered(); ) if (await over()) return;
    if (!covered()) return;
  }
}
export const joinedLine = (j: { what: string; who: string; only: string }) => `Made before you signed in, now kept for ${j.who || "your account"} in this browser: ${j.what}.${j.only && ` ${j.only} only here, not in Cloud.`}`;
/** The line has been read. */
export async function joinedRead(): Promise<void> { joined = null; madeBefore.read(); changed(); await here()?.joined(null).catch(() => {}); }
/** What was taken out is on no page that shows it: this tab's, and (told by the one it was done in) another's. */
const anewAll = () => { joined = null; forget(); void globalPart().then(() => tell(onUndone)); };
export async function undoJoined(): Promise<void> {
  const p = here(), j = await p?.joined().catch(() => null), able = !!p && undone(), chats = able ? await madeBefore.back() : null, notes = !able ? null : j ? await nobodysAgain(j.ids, () => here() === p) : { went: 0, stay: 0, since: 0 };
  if (notes) await p!.joined(null).catch(() => {});
  // (what couldn't be is said again as the page loads)
  if (!notes || !chats) return toast("That couldn't be undone now. Try again from the Memory window.", 6000);
  const r = { went: notes.went + chats.went, stay: notes.stay, since: notes.since + chats.since };
  joined = null;
  // (this tab and the others read anew what there is)
  try { const c = new BroadcastChannel("sagebrush-global"); c.postMessage({ went: true, undone: true }); c.close(); } catch {}
  anewAll();
  // (each a note, a thread or a chat)
  const some = (n: number, why: string) => (n ? ` ${n === 1 ? "One stays" : `${n} stay`} in the account: ${why}.` : "");
  toast(`${r.went ? `Out of this account: you'll find ${r.went === 1 ? "it" : "them"} here when nobody is signed in.` : "Nothing was taken out."}${some(r.since, "changed or answered since you signed in")}${some(r.stay, "your computers have it already")}`, 12_000);
}
const toAsk = () => { forget(WAITS); void globalPart(); };
let settling: { of: GlobalPart; run: Promise<void> } | null = null;
/** Somebody has signed in with the copy open here: over once it's known that nothing in it was written before (it stays open),
 *  or it's shut till they say whose that is. What is being saved, here or in another tab, is saved first; then the storage
 *  says, for this page may not have heard of it. Till then no agent and no host is given any of it (partNow, globalNow, carryWith). */
function settle(): Promise<void> {
  const p = part;
  if (!p || !copyWaits()) return Promise.resolve();
  const run = async () => {
    while (part === p && copyWaits()) {
      const is = await p.written(() => { if (part === p) copySettled(); }).catch(() => true);
      if (part === p && is) return toAsk();
    }
    if (part === p) { changed(); void p.carry.flush(); }
  };
  if (settling?.of !== p) settling = { of: p, run: run() };
  return settling.run.finally(() => { if (settling?.of === p) settling = null; });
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
    const state = () => { const c = l.client; if (!c) part?.carry.left(id); else if (l.gen !== gen) { gen = l.gen; carryWith(l); } };
    const notify = (method: string) => { if (method === "global.new") part?.carry.news(id); };
    l.state.add(state); l.notify.add(notify);
    watched.set(l, () => { l.state.delete(state); l.notify.delete(notify); part?.carry.left(id); });
    state();
  }
}
/** Records go both ways with a host that's connected; then, once all it was told of hosts is here, that it works with the
 *  others (global/together.ts). While it isn't settled whose the copy is nothing of it is given: settle has it go on. */
function carryWith(l: HostLink) {
  const c = l.client, p = part, id = l.record.id;
  const give = (m: string) => m === "global.give" && copyWaits();
  if (c && p) void p.carry.met({ id, call: async (m, x, still) => (give(m) ? { error: { code: 0, message: WAITS } } : c.call(m, x, 30_000, () => !give(m) && (still?.() ?? true))) }).then((all) => (part !== p || l.client !== c ? undefined : all ? p.together.met(l.record, paired.delete(id)) : void setTimeout(() => { if (part === p && l.client === c) carryWith(l); }, 60_000))).catch((e) => console.warn("global:", e));
}
/** The person has just paired this browser with a host: a no of before is over. */
const paired = new Set<string>();
export function justPaired(h: HostRecord): void {
  if (!uiNext()) return;
  paired.add(h.id);
  const l = linkOf(h);
  if (watched.has(l)) carryWith(l);
}
/** The person says whether a host works with their others. False: it couldn't be said (the copy here can't be opened, or not soon). */
export async function sayTogether(h: HostRecord, on: boolean): Promise<boolean> {
  try { await (await soon()).together.say(h, on); return true; } catch { return false; }
}
const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<null>((r) => setTimeout(r, 5000, null))]);
const soon = async () => part ?? (await within(globalPart()))!;
/** The person forgets a host: it no longer works with their others, whoever said that it does. Told at once to every host
 *  that's connected, that one too: it may be the only one this browser knows. False: others may still work with it. */
export async function sayApart(h: HostRecord): Promise<boolean> {
  try {
    const p = await soon(), { rec } = await p.together.say(h, false);
    const told = await within(Promise.all(p.carry.peers().map((x) => x.call("global.give", { records: [rec], ages: [0] }).then((a) => a.result?.took?.length > 0 || a.result?.had > 0, () => false))));
    // (…or it goes to the others as they connect)
    return !!told?.includes(true) || (ourHosts() ?? []).length > 1 || !p.together.others(h);
  } catch { return false; }
}
/** Signed out, here or in another tab: nothing of it stays on the page (its database goes with the hosts'). */
function forget(why = "signed out") {
  const was = part;
  turn++;
  part = null; opening = null; waits = ""; link.client = null; link.down = why;
  for (const off of watched.values()) off();
  watched.clear();
  was?.stop();
  changed();
}
/** What is open is another account's, or was while another was in: let go of, and opened for whoever is in now. */
let again = 1500;
function anewNow(): void { if (!part?.over()) return; forget(); setTimeout(() => void globalPart(), 0); }
/** Whether this page has something of the copy, or asks about it. */
export const hasGlobal = (): boolean => waits === "asked" || !!part?.copy.some();
/** Nobody is signed in here any more (page/signed-out.ts, which has every list of the hosts drawn anew next): the copy is
 *  let go of, and whose it is asked anew before it's opened again, also in a page that stays. */
export function shutGlobal(): void {
  anew = true;
  forget();
  tell(onShut);
}
/** …and somebody is again. (The lists wait till it's known whose the hosts are, and are drawn then as ever.) */
export function reopenGlobal(): void { each(); tell(onBack); void globalPart().then(each); }
const tell = (all: Set<() => void>) => { for (const f of [...all]) { try { f(); } catch (e) { console.warn("global:", e); } } };
const each = () => { if (ourHosts() !== null) tell(onOurs); };
if (typeof window !== "undefined" && uiNext()) {
  window.addEventListener(HOSTS_FORGOTTEN, () => { forget(); setTimeout(() => void globalPart(), 1500); });
  window.addEventListener(HOSTS_CHANGED, meet);
  try { new BroadcastChannel("sagebrush-global").onmessage = (e) => { if (e.data?.undone && part) anewAll(); }; } catch {}
  // (somebody has signed in, here or in another tab, with something written here before: shut until they say whose it is)
  const ask = () => { if (!copyWaits() || (!part && copyOf() === null)) return; if (part) void settle(); else toAsk(); };
  window.addEventListener(COPY_ASK, ask);
  window.addEventListener("storage", (e) => { if (e.key !== COPY_WHOSE) return; if (e.newValue !== null) ask(); else if (waits === "later") { waits = ""; void globalPart(); } });
  // (who is signed in has changed, in this tab or another: whether what is open still may be)
  window.addEventListener(SIGNED_IN_EVENT, anewNow);
  window.addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === null) anewNow(); });
  onOurs.add(meet);
  setTimeout(() => void globalPart(), 1000);
}

/** This browser's copy, if it's open, and it's settled whose it is. */
export const globalNow = () => (shut() || copyWaits() ? null : part);

// ---- the agents in this page
/** Whether a chat's agent has the memory and the board (it does, unless the person turned it off for that chat). */
export function chatMemory(chat: string): boolean { try { return !(JSON.parse(localStorage.getItem(CHAT_MEMORY_OFF) ?? "[]") as string[]).includes(chat); } catch { return true; } }
/** Turned on or off for one chat, from its next message on (its tools at once). */
export function setChatMemory(chat: string, on: boolean): void {
  try {
    const l = (JSON.parse(localStorage.getItem(CHAT_MEMORY_OFF) ?? "[]") as string[]).filter((x) => x !== chat);
    localStorage.setItem(CHAT_MEMORY_OFF, JSON.stringify(on ? l : [...l, chat]));
  } catch {}
  part?.tools.forget(chat);
}
export const globalTools = (): ToolSchema[] => (uiNext() && !copyHidden() ? GLOBAL_TOOLS : []);
export const globalInstruction = () => (uiNext() && !copyHidden() ? ` ${GLOBAL_INSTRUCTION}` : "");
export const isGlobalTool = (name: string) => GLOBAL_NAMES.has(name);
/** The copy, or null at once when that waits for the person's word. */
async function partNow(): Promise<GlobalPart | null> {
  await settle();
  if (waits) return null;
  let asked = () => {};
  const wait = new Promise<null>((r) => { asked = () => r(null); });
  onWaits.add(asked);
  try { return await Promise.race([globalPart(), wait]); } finally { onWaits.delete(asked); }
}
/** An agent's call: the chat is the page's word (the frame host's), whatever its arguments say. */
export async function globalCall(c: Pick<FrameCall, "chat" | "name" | "args">): Promise<ToolResult> {
  const say = (text: string, isError = false): ToolResult => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });
  if (!chatMemory(c.chat)) return say("The person turned memory and the board off for this chat.", true);
  if (copyHidden()) return say("Nobody is signed in here now: the person's memory and the board are shut.", true);
  const at = askedAt(), p = await partNow(), unsaid = () => say("The person hasn't said yet whether what was written in this browser before they signed in is theirs. Until then their memory and the board aren't open here.", true);
  if (waits && copyOf() !== null) return say("This browser keeps notes for the person who was signed in before. Until they sign in again, or delete them, memory and the board aren't open here.", true);
  if (waits) return unsaid();
  if (!p) return say(`The person's memory can't be opened in this browser now${failed ? ` (${failed})` : ""}.`, true);
  const now = (text: string, isError?: boolean) => (globalNow() === p ? say(text, isError) : copyWaits() && !copyHidden() ? unsaid() : say("The person signed out.", true));
  try { p.since(at); const r = await p.tools.call(c.chat, c.name, c.args); await settle(); return now(r.text, r.isError); } catch (e) { return now(String((e as Error)?.message ?? e), true); }
}
/** What goes to the agent after a message of the person's: "" when there's nothing new, it's off, or it takes too long. */
export function globalContext(chat: string, message: string): Promise<string> {
  if (!uiNext() || copyHidden() || !chatMemory(chat)) return Promise.resolve("");
  // (nor for the person's answer)
  if (waits) return Promise.resolve("");
  // (it couldn't be opened: tried again, but no message waits for that)
  if (failed && !part) { void globalPart(); return Promise.resolve(""); }
  let late = false;
  return Promise.race([
    partNow().then((p) => { if (!p || late || globalNow() !== p) return ""; const t = p.tools.forMessage(chat, message); gave.set(chat, p); return t; }).catch(() => ""),
    new Promise<string>((r) => setTimeout(() => { late = true; r(""); }, 3000)),
  ]);
}
/** …and whether that may still go to the agent, asked as it's sent: which can be long after, as Linux starts. */
export const globalStill = (chat: string): boolean => !copyWaits() && (gave.get(chat)?.open() ?? false);
const gave = new Map<string, GlobalPart>();
/** The message reached the agent, or didn't. The first time in this browser that one brings the person's decisions, they're
 *  told, and where to turn it off. */
export function globalGiven(chat: string, ok: boolean): void {
  const p = gave.get(chat);
  gave.delete(chat);
  if (!p?.tools.started(chat, ok)) return;
  try { if (localStorage.getItem(COPY_TOLD)) return; localStorage.setItem(COPY_TOLD, "1"); } catch { return; }
  toast("This chat's agent was given your decisions and pinned notes. To turn that off for a chat: +, then What it may use.", 12_000);
}
/** The chat's agent starts afresh. */
export const globalForget = (chat: string) => part?.tools.forget(chat);
