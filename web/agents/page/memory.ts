// The Agents page (web/agents/page.ts): the memory of the person's computers (the next UI only). A window (memory/view.ts),
// a file fetched when it's first opened: from the sidebar's Memory row, below Board's, from a host's own page (Memory…) and from Remember on one of the person's
// messages in a chat there, or on the part of it they selected. How many notes of agents wait for the person is said on the
// way to it: on that row, beside the computer's name in the chat list, and on its page's button.
import { HOSTS_CHANGED } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY, NOTE_DRAFTS } from "../../workspace/hostlink/sign-out";
import { type Memory, openMemory, waiting } from "../memory/data";
import type { UserEntry } from "../../workspace/agent-chat/events";
import { $, toast } from "./dom";
import { GLOBAL, heldHere, joinedHere, joinedLine, joinedRead, knownHere, goSignIn, onShut, SIGN_IN_SAYS, signInSays, signInWaits, undoJoined, withGlobal } from "./global";
import { ownCode, strangers } from "./global-trust";
import { hooks, type HostButton, saysWaits } from "./hooks";
import { onOurs, openLink } from "./host-live";
import { openUploads } from "./memory-uploads";
import { md, typeset } from "./render";
import { renderSidebar } from "./sidebar";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../memory/view");
type View = import("../memory/view").View;
let view: View | null = null, opening: Promise<View | null> | null = null;

/** what was written signed out and became the account's by itself: said here too, and taken back if they want */
const joinedSaid = (): HTMLElement[] => {
  const j = joinedHere();
  if (!j) return [];
  const p = document.createElement("p"), b = (label: string, run: () => unknown) => Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: label, onclick: () => void run() });
  p.className = "mem-joined";
  p.append(joinedLine(j), " ", b("Undo", undoJoined), " ", b("OK", joinedRead));
  return [p];
};
/** signed out, and an account has notes here: said in the place of "No notes yet" */
let away = false;
const lookAway = () => void signInWaits().then((is) => { if (is !== away) { away = is; view?.changed(); } });
const awaySaid = (): HTMLElement[] => {
  if (!away) return [];
  const p = Object.assign(document.createElement("p"), { className: "mem-signin", textContent: SIGN_IN_SAYS + " " });
  p.append(Object.assign(document.createElement("button"), { type: "button", className: "btn", textContent: "Sign in", onclick: goSignIn }));
  return [p];
};
const uploads = openUploads(() => memory, () => view?.changed());
const memory: Memory = openMemory({ hosts: withGlobal.hosts, link: withGlobal.link, open: (r) => withGlobal.open(r, openLink), changed: () => changed(), shown: () => !!view?.shown(), hide: heldHere, extra: () => [...awaySaid(), ...joinedSaid(), ...strangers(), ...uploads()], foot: ownCode });
/** how many notes wait on each computer (counted as they change: the chat list asks at each word of an answer) */
let counts = new Map<string, number>(), begun = false;
function changed() {
  view?.changed();
  const was = counts;
  counts = new Map(memory.all().map((h) => [h.id, waiting(h)]));
  if (counts.size !== was.size || [...counts].some(([id, n]) => was.get(id) !== n)) {
    renderSidebar();
    const all = [...counts.values()].reduce((a, n) => a + n, 0), b = $("#side-memory .bcount");
    b.textContent = all ? String(all) : ""; b.hidden = !all; b.title = `${all} ${all === 1 ? "note waits" : "notes wait"} for you`;
    // (a computer's page that is open: its button says it too)
    for (const b of document.querySelectorAll<HTMLButtonElement>("dialog.host-page-dlg button[name]")) if (b.name === entry.label) b.textContent = saysWaits(entry, b.value);
  }
}
const entry: HostButton = { label: "Memory…", run: (id) => void openMemoryWindow({ host: id }), waits: (id) => counts.get(id) ?? 0 };
/** The computers' notes, from now on. */
function begin() {
  if (begun) return;
  begun = true;
  const sync = () => memory.sync();
  onOurs.add(sync);
  window.addEventListener(HOSTS_CHANGED, sync);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) sync(); });
  // (signed out, here or in another tab: nothing of it stays on the page, words being typed neither)
  window.addEventListener(HOSTS_FORGOTTEN, () => { view?.gone(); sync(); });
  onShut.add(() => { view?.gone(); sync(); });
  sync();
}
async function load(): Promise<View | null> {
  if (view) return view;
  opening ??= (import(new URL("./memory.js", import.meta.url).href) as Promise<Mod>).then((m) => {
    begin();
    return (view = m.mountMemory({ memory, drafts: NOTE_DRAFTS,
      // (as the board's posts: an agent's Markdown cleaned, no picture fetched by itself, and nothing of a look of its own)
      markdown: (e, text) => { e.innerHTML = md(text); for (const x of e.querySelectorAll("[style]")) x.removeAttribute("style"); typeset(e); },
      typeset: (e) => typeset(e),
    }));
  }, () => { opening = null; return null; });
  return opening;
}
/** how often the computers were forgotten: what was asked for before that isn't shown after */
let forgotten = 0;
export async function openMemoryWindow(where?: Parameters<View["open"]>[0]) {
  const at = forgotten, v = await load();
  // (what was typed in this tab before is the last person's till it's known who is here)
  if (!(await knownHere(!!where)) || (where && at !== forgotten)) return;
  if (v) v.open(where); else toast("This couldn't be loaded. Check your connection, then try again.", 5000);
}

if (typeof window !== "undefined" && uiNext()) {
  window.addEventListener(HOSTS_FORGOTTEN, () => { forgotten++; });
  // (there with no host paired too: this browser has the notes for every agent itself)
  const row = () => { $("#side-memory").hidden = !withGlobal.hosts()?.length; };
  $("#side-memory").onclick = () => { document.body.classList.remove("nav-open"); if (!signInSays(true)) { lookAway(); void openMemoryWindow(); } };
  onOurs.add(row); hooks.start.push(row);
  for (const e of [HOSTS_CHANGED, HOSTS_FORGOTTEN]) window.addEventListener(e, row);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) row(); });
  hooks.hostPanel.push(entry);
  // (a moment after the chats, which come first)
  hooks.start.push(() => { setTimeout(begin, 2000); });
  hooks.entryNode.push((node, thread, e) => {
    const host = GLOBAL;
    if (e.kind === "user") { if (node.matches(".user")) remember(node, host, e); return; }
    // (what they said while a turn ran is shown inside it)
    for (const el of node.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")) {
      const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === el.dataset.steer);
      if (u) remember(el, host, u);
    }
  });
  const remember = (node: HTMLElement, host: string, e: UserEntry) => {
    if (e.marker || e.mode === "note") return;
    const b = Object.assign(document.createElement("button"), { type: "button", className: "copy-msg remember-msg", textContent: "Remember", title: "Keep this, or the part of it you selected, for your agents" });
    const selected = () => { const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : null; return r && node.contains(r.commonAncestorContainer) ? s!.toString().trim() : ""; };
    // (a pointer's press takes the selection away: read before; pressed from the keyboard, it's there still)
    let part: string | null = null;
    b.onpointerdown = () => { part = selected(); };
    b.onclick = (x) => { const text = (x.detail && part !== null ? part : selected()) || e.text; part = null; void openMemoryWindow({ fresh: { host, text } }); };
    node.append(b);
  };
}
