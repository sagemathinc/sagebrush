// One Linux in a browser (@sagebrush, Dec 28 2026): the agents' Linux is in one tab at a time, the one that used it first,
// and goes to another only as the person says "Use it here" there. No tab runs one on a copy of the disk: what an agent did
// there would be gone with the tab.
//
// The tab that has it holds a Web Lock on this origin from the moment its frame is made till the frame is gone, so the
// others know it before a message is sent: there Claude and Codex can't be used now (connection.ts goneHere), the message
// stays in the box, and the words beside Send say why. (The disk itself has a lock of its own on the Linux origin
// (web/cloud/linux/src/frame-client.js), held for as long as that Linux may write to it. This one only spares the person a message that would
// fail; that one is what keeps two from writing.)
//
// "Use it here": the tab that has it is asked over a channel. It says first which agents are at work there, and the person is
// asked before any is stopped. Then its disk is written, its Linux ended, its frame taken away, its lock let go of, and
// this tab takes that. A tab that doesn't answer (a phone's in the background, say), or whose disk can't be written, keeps
// Linux: nothing is ever taken from it, and that is said.
//
// Whose Linux it is is part of the lock's name and of every message: a tab of another account is never asked, or answers.
import { ownerNow } from "../../workspace/hostlink/sign-out";
import { renderConn } from "./connection";
import { toast } from "./dom";
import { renderHeader } from "./header";
import { ran } from "./left";
import { renderComposer } from "./render";
import { linuxClaude, linuxElsewhere, setLinuxElsewhere } from "./state";
import { uiNext } from "./ui-flag";

export const ELSEWHERE = "Linux is open in another tab of this browser.";
const SILENT = "The other tab doesn't answer. Close it, or go to it, then press Use it here again.";
const KEPT = "The other tab couldn't save Linux's disk, so Linux stays there.";
/** How long the other tab may take to say it has heard; then, to write its disk and end its Linux. */
const HEAR_MS = 5000, GIVE_MS = 50_000;
const CHANNEL = "sagebrush-linux-tab";

const whose = () => ownerNow() ?? "";
const lockOf = (of: string) => `sagebrush-linux-tab:${of}`;
type Ask = { ask: string; of: string; what: "who" | "give" | "stop" };
type Said = { to: string; working?: string[]; got?: true; gave?: boolean };
const chan = typeof BroadcastChannel === "undefined" || !uiNext() ? null : new BroadcastChannel(CHANNEL);

let letGo: (() => void) | null = null, mine = "";
/** Whether this tab has it. */
export const hasLinux = () => !!letGo;

/** This tab is to have Linux: whether it does. (Waited for a moment: the tab before may be letting go of it just now.) */
export function claimLinux(): Promise<boolean> {
  if (letGo) return Promise.resolve(true);
  const of = whose();
  return new Promise((resolve) => {
    navigator.locks.request(lockOf(of), { signal: AbortSignal.timeout(1000) }, () => {
      mine = of;
      const held = new Promise<void>((r) => { letGo = r; });
      set(false);
      chan?.postMessage({ changed: of });
      resolve(true);
      return held;
      // (or this tab has it by now, asked for twice at once)
    }).catch(() => { if (letGo) return resolve(true); set(true); resolve(false); });
  });
}
/** Its frame is gone from this tab. */
export function dropLinux() {
  if (!letGo) return;
  letGo(); letGo = null;
  chan?.postMessage({ changed: mine });
}

function drawn() { renderComposer(); renderHeader(); renderConn(); }
let goesOn: () => void = () => {};
/** What waits in this tab's chats goes on (page/linux-may.ts). */
export const onFree = (f: () => void) => { goesOn = f; };
let watching = false;
function set(on: boolean) {
  if (!uiNext()) return;
  // (also when it was so before: it may have gone from one tab to the next, and the watch ended between the two)
  if (on) watch();
  if (linuxElsewhere === on) return;
  setLinuxElsewhere(on);
  if (ran) drawn();
  // (that tab may only be loading again: a moment later)
  if (!on && !letGo) setTimeout(() => { if (!linuxElsewhere) goesOn(); }, 3000);
}
/** Told as the tab that has it lets go of it, however that comes (it was closed, it crashed). */
function watch() {
  if (watching) return;
  watching = true;
  void navigator.locks.request(lockOf(whose()), { mode: "shared" }, () => {}).then(() => { watching = false; return look(); }, () => { watching = false; });
}
/** Whether another tab has it, as it is now. */
export async function look() {
  if (letGo || !uiNext()) return;
  const name = lockOf(whose());
  const held = (await navigator.locks.query().catch(() => null))?.held;
  if (held && !letGo) set(held.some((l) => l.name === name && l.mode === "exclusive"));
}

// ---- the tab that has it
/** The agents at work here, by their short names. */
const atWork = () => [...new Set((linuxClaude?.running?.() ?? []).map((id) => linuxClaude?.agentOf(id)?.short ?? "An agent"))];
let giving = false;
async function heard({ ask, of, what }: Ask) {
  if (!letGo || giving || of !== mine) return;
  const say = (m: Omit<Said, "to">) => chan!.postMessage({ to: ask, ...m });
  const working = atWork();
  // (one that began since the person was asked: said, and nothing ended)
  if (what === "who" || (what === "give" && working.length)) return say({ working });
  say({ got: true });
  // (nothing begins here meanwhile)
  giving = true;
  set(true);
  linuxClaude?.release?.();
  let gave = false;
  try { gave = (await linuxClaude?.leave?.()) ?? true; } catch (e) { console.warn("Linux didn't leave:", e); } finally { giving = false; }
  if (gave) { dropLinux(); toast("Linux is open in another tab now.", 6000); }
  else { set(false); linuxClaude?.release?.(); }
  say({ gave });
}

// ---- the tab that is to have it
const answers = new Map<string, (m: Said) => void>();
/** What the tab that has it says to that (null: nothing, in time). */
function ask(what: Ask["what"]): Promise<Said | null> {
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const end = (m: Said | null) => { clearTimeout(t); answers.delete(id); resolve(m); };
    let t = setTimeout(end, HEAR_MS, null);
    answers.set(id, (m) => { if (!m.got) return end(m); clearTimeout(t); t = setTimeout(end, GIVE_MS, null); });
    chan!.postMessage({ ask: id, of: whose(), what } satisfies Ask);
  });
}
/** Asked of the person, the page behind it: true for yes. */
function sure(text: string, yes: string): Promise<boolean> {
  document.getElementById("lp-tab")?.remove();
  const dlg = Object.assign(document.createElement("dialog"), { id: "lp-tab" }), p = Object.assign(document.createElement("p"), { textContent: text, id: "lp-tab-t" }), form = Object.assign(document.createElement("form"), { method: "dialog" });
  dlg.setAttribute("aria-labelledby", "lp-tab-t");
  form.append(Object.assign(document.createElement("button"), { value: "", textContent: "Cancel" }), Object.assign(document.createElement("button"), { value: "yes", textContent: yes }));
  dlg.append(p, form);
  document.body.append(dlg);
  dlg.showModal();
  return new Promise((r) => dlg.addEventListener("close", () => { r(dlg.returnValue === "yes"); dlg.remove(); }, { once: true }));
}
let busy = false;
/** The person's "Use it here" is under way. */
export const taking = () => busy;
/** "Use it here", pressed: true once this tab has Linux. */
export async function useLinuxHere(): Promise<boolean> {
  if (busy || !chan) return false;
  busy = true;
  drawn();
  let no = "";
  try {
    await look();
    if (linuxElsewhere) {
      let m = await ask("who");
      while (m && m.gave === undefined) {
        const w = m.working ?? [];
        if (w.length && !(await sure(`${w.join(" and ")} ${w.length > 1 ? "are" : "is"} at work in the other tab. Using Linux here stops ${w.length > 1 ? "them" : "it"}, in the middle of what ${w.length > 1 ? "they're" : "it's"} doing.`, "Stop and use it here"))) return false;
        m = await ask(w.length ? "stop" : "give");
      }
      // (it may have been closed meanwhile: then it's free)
      if (!m?.gave) { await look(); if (linuxElsewhere) no = m ? KEPT : SILENT; }
    }
    // (another tab may have been quicker)
    if (!no && !(await claimLinux())) no = ELSEWHERE;
  } finally {
    busy = false;
    drawn();
  }
  if (no) { toast(no, 10_000); return false; }
  goesOn();
  return true;
}
/** Linux's terminal asked for while another tab has it: true if that is so, and the person is asked. */
export function terminalElsewhere(open: () => void): boolean {
  if (!linuxElsewhere) return false;
  void (async () => { if (!busy && (await sure(ELSEWHERE, "Use it here")) && (await useLinuxHere())) open(); })();
  return true;
}

if (chan) {
  chan.onmessage = ({ data: m }) => {
    if (m?.changed !== undefined) { if (m.changed === whose()) void look(); }
    else if (typeof m?.to === "string") answers.get(m.to)?.(m);
    else if (typeof m?.ask === "string") void heard(m);
  };
  // (left for another page, this one may be kept by the browser, its locks and its Linux with it, for nothing: shown again it
  //  loads afresh (page/left.ts). So its Linux goes as it's left, as if the tab were closed)
  window.addEventListener("pagehide", (e) => {
    if (!e.persisted || !letGo) return;
    for (const f of document.querySelectorAll(".lp-panel iframe")) f.remove();
    dropLinux();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void look(); });
  window.addEventListener("focus", () => void look());
  // (known before anything is drawn, mostly)
  void look();
}
