// The Agents page's first paint (the next UI), the page's side of first-paint.js, which has drawn the page from a small
// record before this bundle was there. Two parts:
// - taking over: the chat list, the chat and the header drawn for real in one go in the first one's place, at the same
//   scroll; the words typed meanwhile, their caret, and the last click handed on.
// - the record (FIRST_PAINT_KEY, localStorage): a moment after the page has drawn, and as it's left. The chat list, the
//   header's agent, the part of the open chat on the screen, sizes. Taken from what's drawn, as [element, classes, text],
//   which first-paint.js builds again from lists of its own. Left out, as grey boxes of their size: what tools were given
//   and gave back, commands, requests' details, pictures and formulas; and everything of the person's hosts, of which
//   only the number of rows is kept, and how many files the open chat has. Gone at a sign-out, when a host is forgotten and when a chat in it is deleted.
import { listedCount } from "./art-marks";
import { FIRST_PAINT_KEY, HOSTS_FORGOTTEN, isHostChat, isNewHostChat } from "../../workspace/hostlink/sign-out";
import { $, toast } from "./dom";
import { forNew, newDraft, onHosts, takeNew, typedBefore } from "./drafts";
import { earlyWords } from "./early-words";
import { space3dHere } from "./files";
import { fileBehind, fileMode } from "./home";
import { hooks } from "./hooks";
import { ourHosts } from "./host-live";
import { whenGone } from "./host-state";
import { over } from "./left";
import { lastOpen, renderArtifacts } from "./pane";
import { placeAt, toPlace } from "./read-place";
import { drawAbove, loadMath, mathNow, renderComposer, renderThread, renderedNode, scrollToEnd } from "./render";
import { current, isRunning, live, state } from "./session";
import { renderSidebar } from "./sidebar";
import { delegateUi, draftOf, editor, hostAgents, linuxClaude, linuxOf, openArtifact, pageAgent, setOpenArtifact } from "./state";
import { uiNext } from "./ui-flag";

/** What first-paint.js leaves on the window. */
type First = {
  next: boolean; list: boolean; log: boolean; head: boolean; math?: Promise<unknown>; over: boolean; /** the page has started */ done?: boolean; composing?: boolean; box?: HTMLTextAreaElement; chat: string;
  notebook?: HTMLTextAreaElement;
  /** the scroll it drew the chat's end at (none: it was read further up) */
  end?: number;
  /** the words typed, by chat ("": a new one's) */
  words: Map<string, string>;
  /** the draft each chat had as they were begun */
  from: Map<string, string>;
  /** the last click: a chat of the list, its ⋯, one of the page's buttons, a section's heading, one of Home's */
  asked: { chat?: string; more?: string; id?: string; section?: string; home?: string } | null;
  /** the header's name was clicked last */
  who: boolean;
  /** New chat was clicked, maybe before the last click */
  news?: boolean;
  send: { chat: string; text: string } | null;
  hosts: { key: string; n: number; shut: boolean }[]; asks: number | null;
  rows(n: number, shut: boolean): HTMLElement[]; askRows(n: number | null): HTMLElement[];
};
const F: First | null = typeof window === "undefined" ? null : ((window as unknown as { __sbFirst?: First }).__sbFirst ?? null);
const is = (c: string) => document.body.classList.contains(c);

// ---- taking over

/** The hosts' sections as bars, as many rows as they had, while it isn't known whose the hosts are (page/sidebar.ts). */
export const blankHosts = () => (F && is("hosts-ask") && !is("hosts-out") ? F.hosts : []);
export const blankRows = (n: number, shut: boolean) => F!.rows(n, shut);
export const blankAsks = () => (F && is("hosts-ask") && !is("hosts-out") && F.hosts.length ? F.askRows(F.asks) : []);

/** Board is in the side panel from the start, while a board isn't read yet (page/board.ts asks). */
export const boardWaits = (unread: boolean) => !!F?.next && (unread || is("hosts-ask")) && !is("hosts-out");

let held = !!F?.log; // (the chat of the record is shown, till the page can draw it as it will be)
/** Whether the chat stays as the first paint has it: its formulas' script is on its way (page/render.ts asks). */
export function chatHeld() {
  if (!held || !taking) return false;
  if (!fileMode && state.current === F!.chat) return true;
  // (another chat, or Home, is shown now: the record's goes)
  held = false;
  for (const n of document.querySelectorAll("#log > .first-was")) n.remove();
  $("#log").removeAttribute("aria-busy");
  document.body.classList.remove("first-chat");
  return false;
}
let taking: Promise<unknown> | null = null;
/** At the chat's very end (what's drawn in its place may be a pixel or two taller). */
const atEnd = (l: HTMLElement) => l.scrollHeight - l.scrollTop - l.clientHeight <= 3;
/** Whether the chat was drawn at its end or its place in this tab, and the scroll it then had. */
let ended = false, scrolled = -1;
/** The chat's drawn in the record's place, at the same scroll. */
function takeChat() {
  held = false;
  const log = $("#log"), top = log.getBoundingClientRect().top, end = atEnd(log) || F?.end === log.scrollTop;
  const was = [...log.querySelectorAll<HTMLElement>(":scope > .first-was")], at = was.find((n) => n.dataset.was && n.getBoundingClientRect().bottom > top + 1), y = at ? at.getBoundingClientRect().top : 0;
  for (const n of was) n.remove();
  log.removeAttribute("aria-busy");
  if (F?.math) mathNow();
  renderThread();
  document.body.classList.remove("first-chat");
  if (!end && at) drawAbove(at.dataset.was!);
  const now = !end && at ? renderedNode(at.dataset.was!) : null;
  if (now) placeAt(at!.dataset.was!, y - top);
  // (left further up, and gone to its end since: its end; else where it was read in this tab (read-place.ts), or its end)
  else if (end && was.length && F?.end === undefined) scrollToEnd(true);
  else toPlace(state.current);
  ended = !now; scrolled = log.scrollTop;
}
export const NOT_SENT = "Your message wasn't sent: it's in the box.";
let said = "";
/** Whether the page says now that a message sent as it opened wasn't: nothing said after it may leave that out. */
export const unsentShown = () => !!said && !$("#toast").hidden && $("#toast").textContent === said;
/** Which buttons ask for a new chat: the list's, the header's and Home's (first-paint.js too). */
const isNewButton = (id?: string) => ["new", "new-top", "home-new"].includes(id ?? "");
/** The words typed in the first box, its caret and focus, into the page's own; the click made meanwhile, done. */
function takeBox() {
  const ta = F!.box;
  if (!ta?.isConnected) { F!.over = true; return void act(false); }
  // (never under an input method's work: its letters are in that box)
  if (F!.composing) { ta.addEventListener("compositionend", () => setTimeout(takeBox), { once: true }); return; }
  F!.over = true;
  const focused = document.activeElement === ta, text = ta.value, [a, b] = [ta.selectionStart, ta.selectionEnd];
  caret = { text, a, b };
  const last = F!.asked;
  for (const t of state.threads) known.add(t.id);
  // (the words are the chat's they were typed in, and are sent in no other)
  for (const [id, words] of F!.words) {
    if (inChat(id)) typedBefore(id, words, F!.from.get(id) ?? "");
    // (for a new chat: the one asked for since, else the empty one the page shows in its place)
    else if (!id && F!.news) { if (words.trim()) forNew(fresh = words); }
    else if (words.trim()) {
      newDraft(state.current, words);
      if (!id && !current().entries.length) landed = state.current;
      // (at the address of a chat that's gone another is shown: they're in its box, and only the person sends them)
      else if (F!.send?.chat === id) { F!.send = null; toast(said = id ? `That chat isn't here any more. ${NOT_SENT}` : NOT_SENT, 8000); }
    }
  }
  ta.remove();
  if (focused) { editor.focus(); if (!last?.chat && !isNewButton(last?.id)) place(); }
  void act(focused);
}
/** Whether these words are a chat's that's there: not a new one's, nor of an address that names none. */
const inChat = (id: string) => !!id && ((isHostChat(id) && (ourHosts() === null || onHosts()(id))) || isNewHostChat(id) || !!hostAgents?.has(id) || state.threads.some((t) => t.id === id));
/** Whether the person wrote in the message box before the page was there. */
export const typedFirst = () => !!F?.words.size;
let caret: { text: string; a: number; b: number } | null = null;
/** The caret where it was in the first box, if its words are the ones in the page's. */
function place() {
  const c = caret;
  // (the box leaves out the blank lines at the ends)
  const off = c && editor.value.trim() && c.text.trim() === editor.value.trim() ? c.text.indexOf(editor.value) : -1;
  if (!c || off < 0) return;
  editor.focusAt(c.a - off, c.b - off);
}
/** The words for a new chat asked for, till one is made and shown (with hosts it's asked where first; not made then, they
 *  wait for the next one); the new one they are in now; the chats there were before. */
let fresh = "", landed = "";
const known = new Set<string>(), began = Date.now();
const isNew = (id: string) => (isNewHostChat(id) ? parseInt(id.split("-")[1], 36) >= began : !known.has(id) && !isHostChat(id));
/** The chat made, or an unused one shown in its place, as the person asked for a new one: the words are its own, and no other's. */
let answer = "";
export const takenAsNew = (id: string) => { if (fresh) { answer = id; setTimeout(land); } };
/** It wasn't made: nobody chose where, or it couldn't be shown. The words wait for the next new one, in its box: a Send
 *  pressed before was for this one, so they go from there only as the person sends them. */
export function noneTaken() {
  if (!fresh) return;
  answer = "";
  if (F?.send && !F.send.chat) { F.send = null; toast("Your message wasn't sent: it will be in the box of your next new chat.", 8000); }
}
function land() {
  if (!fresh || over || (answer ? state.current !== answer : !isNew(state.current)) || current().entries.length || draftOf !== state.current) return;
  const words = fresh;
  fresh = ""; landed = state.current;
  newDraft(landed, words);
  place();
  sendEarly();
  soLong();
}
hooks.threadRender.push(() => { if (fresh) setTimeout(land); });
/** Home's button may have been pressed before this script arrived. Keep the same field, selection and input method. */
export function notebookWords() {
  const box = F?.notebook;
  if (F) delete F.notebook;
  return earlyWords("New notebook", box);
}
async function act(focused: boolean) {
  const chat = F!.asked?.chat, who = F!.who;
  // (the name was pressed after it: not done any more once the person presses or types something else)
  let since = false;
  const on = () => { since = true; }, ears = ["pointerdown", "keydown"];
  if (who) for (const t of ears) addEventListener(t, on, true);
  try {
    await askedFor(focused);
    for (let i = 0; i < 120 && who && chat && state.current !== chat && !over && !since; i++) await new Promise((r) => setTimeout(r, 25));
    if (F!.who && who && !over && !since && (!chat || state.current === chat)) $("#who").click();
  } finally { F!.who = false; for (const t of ears) removeEventListener(t, on, true); }
}
async function askedFor(focused: boolean) {
  const a = F!.asked;
  F!.asked = null;
  if (F!.notebook && a?.home !== "notebook") notebookWords().lost();
  const press = (sel: string) => document.querySelector<HTMLElement>(sel)?.click(), row = (id: string) => `#threads .thread[data-thread="${CSS.escape(id)}"]`;
  // (it may ask where: closed with nothing chosen, there's no such chat)
  const pressNew = (sel: string) => { press(sel); const m = document.querySelector<HTMLElement>(".new-menu"); if (m) whenGone(m, () => { if (!m.dataset.chosen) noneTaken(); }); };
  // (New chat, and something else after it: the new one first, if there are words for it)
  if (F!.news && !isNewButton(a?.id) && (fresh || !a?.chat)) {
    pressNew("#new");
    if (a?.chat) {
      for (let i = 0; i < 80 && fresh && !document.querySelector(".new-menu"); i++) await new Promise((r) => setTimeout(r, 25));
      // (it asks on which computer, and another chat was clicked since: it isn't made)
      if (document.querySelector(".new-menu")) press("#new");
      if (over) return;
    }
  }
  if (!a) return;
  if (a.chat) {
    press(row(a.chat));
    // (shown once the one before it is left: the caret then where it was)
    const c = a.chat;
    if (focused) void (async () => { for (let i = 0; i < 120 && draftOf !== c; i++) await new Promise((r) => setTimeout(r, 25)); if (draftOf === c && (document.activeElement === document.body || $("#editor").contains(document.activeElement))) place(); })();
  } else if (a.more) document.querySelector(row(a.more))?.closest(".trow")?.querySelector<HTMLElement>(".thread-more")?.click();
  else if (a.section) press(`#${CSS.escape(a.section)} .sec-h`);
  else if (a.home) press(`#home [data-home="${CSS.escape(a.home)}"]`);
  else if (a.id) (isNewButton(a.id) ? pressNew : press)(`#${CSS.escape(a.id)}`);
}
/** Send pressed before the page was there: the message sent as it was, by the page's own button, once its chat is shown
 *  and its agents are known; given up a few seconds after (its words stay in the box, changed there since, say), and said. */
function sendEarly() {
  const s = F?.send;
  if (!s || settling || (asking && unanswered()) || over || fileMode || state.current !== (inChat(s.chat) ? s.chat : landed) || editor.value.trim() !== s.text.trim()) return;
  F!.send = null;
  $("#send").click();
}
/** Whether the chat shown is one for this browser's own agent, and that isn't connected. */
const unanswered = () => !hostAgents?.remote(current()) && !live() && !pageAgent?.has(current().id) && !linuxOf(current().id);
/** A message sent while it isn't known which agent the page has: it stays in the box and goes once that's known, so no
 *  demo answers it in the agent's place. Whether it waits. */
export function sendWaits(text: string) {
  // (sent now, or waiting anew: an earlier one that waits is this one)
  if (F?.send && state.current === F.send.chat) F.send = null;
  if (!F || !asking || !uiNext() || !text.trim() || !unanswered()) return false;
  F.send = { chat: state.current, text };
  void showWaits();
  return true;
}
/** The Send button turns while a message waits so, once that takes a moment. */
let turning = false;
async function showWaits() {
  if (turning) return;
  turning = true;
  const b = $("#send"), pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const waits = () => asking && !!F?.send && state.current === F.send.chat && editor.value.trim() === F.send.text.trim();
  await pause(400);
  for (; waits(); await pause(100)) b.setAttribute("aria-busy", "true");
  b.removeAttribute("aria-busy");
  turning = false;
}
hooks.threadRender.push(() => { if (F?.send) setTimeout(sendEarly); });
const soLong = () => setTimeout(() => {
  const s = F?.send;
  if (!s || fresh) return;
  F!.send = null;
  if (s.chat && inChat(s.chat) && state.current !== s.chat) toast("Your message wasn't sent: it's in the box of the chat you wrote it in.", 8000);
  else if (editor.value.trim()) toast(NOT_SENT, 8000);
}, 5000);
let drew = false;
/** The page's first drawing, before anything it waits for (its files, its agents): the chat list and the chat. */
export function firstDraw() {
  if (!F?.next || !uiNext()) {
    // (the classic page after all: nothing of the first paint stays in it, its layout neither)
    if (F) { F.over = true; held = false; F.box?.remove(); for (const n of document.querySelectorAll("#log > .first-was")) n.remove(); }
    if (F?.next) {
      document.body.classList.remove("file-main", "home-empty", "board-on", "marks-on", "has-artifact", "fullscreen", "first-chat");
      for (const id of ["side-board", "side-memory", "side-marks"]) $(`#${id}`).hidden = true;
    }
    // (nor a record: where no choice of UI is kept, first-paint.js takes one for the next UI's)
    if (!uiNext()) drop();
    return;
  }
  ids = state.threads.map((t) => t.id); // (those the record may name: one deleted from here on is at once in none)
  const q = new URLSearchParams(location.search);
  // (a chat to be made as the page starts: there's none to draw yet)
  if (q.has("new")) return;
  renderSidebar();
  $("#threads").removeAttribute("aria-busy");
  if (!fileMode) {
    drew = true;
    // (their styles and fonts first-paint.js asked for)
    const formulas = held && F.math && !over ? Promise.all([loadMath(), F.math]).catch(() => {}) : null;
    if (formulas) {
      taking = Promise.race([formulas, new Promise((r) => setTimeout(r, 2000))]).then(() => { taking = null; if (held) takeChat(); });
    } else takeChat();
  }
  renderComposer();
  takeBox();
}
/** Whether the chat is drawn already, at its place: the end of the start leaves its scroll as it is, but at the end. */
export const drawnAt = (): "end" | "kept" | null => { if (!drew) return null; const l = $("#log"); return atEnd(l) || (ended && l.scrollTop === scrolled) ? "end" : "kept"; };

/** What the header says of the chat's agent isn't sure yet: the agents of this browser are still being loaded, or the
 *  last one connected again, or another tab has it. The header stays as it is (page/header.ts asks), its words the last
 *  ones, or a bar. */
let settling = !!F;
/** …and what's sent waits till the last agent has been tried to its end, which can take longer than the header waits. */
let asking = !!F;
export const headerWaits = (sure: boolean, restoring: boolean) => !!F && !sure && (settling || (uiNext() && restoring));
/** What the message box says until then: what it said last, or no name. */
export const firstPlaceholder = () => F?.box?.placeholder || "Message…";
/** The page has started. `offered`: what's asked of its agents (page/connection.ts agentKnown); `tried`: whether the last
 *  one has been tried to its end (agentTried). */
export async function firstDone(offered: Promise<unknown> | null, settled: () => void, tried: Promise<boolean>) {
  if (held && !taking) takeChat();
  document.body.classList.remove("first-chat");
  $("#threads").removeAttribute("aria-busy");
  if (F?.next && !F.over) takeBox();
  if (F) F.over = F.done = true;
  if (F?.next && uiNext() && !fresh) void takeNew(state.current);
  // (.first-head: the header keeps its layout too, till it's known what it says)
  document.body.classList.toggle("first-head", !!F?.next && !!offered && uiNext());
  document.body.classList.remove("first");
  void letPane();
  if (offered) await offered.catch(() => {});
  document.body.classList.remove("first-head");
  settling = false;
  settled();
  // (the room kept for what comes under the box, and the header's: theirs from here on)
  $("#editor").style.minHeight = "";
  letUnder();
  void letTop();
  void sendOnce(tried);
  ready = true;
  soon();
}

/** …under the box of a host's chat once its line is there (it comes with the host's chats, page/host-agents.ts), another
 *  chat is shown, or it doesn't come: the box doesn't go down and up again meanwhile. */
function letUnder() {
  const id = state.current, opts = $("#agent-opts"), go = () => { seen.disconnect(); clearTimeout(late); for (const s of [".composer-wrap", ".composer > .row"]) $(s).style.minHeight = ""; };
  const seen = new MutationObserver(() => { if (!opts.hidden) go(); }), late = setTimeout(go, 5000);
  if (!isHostChat(id) || !opts.hidden) return go();
  seen.observe(opts, { attributes: true, attributeFilter: ["hidden"], childList: true });
  hooks.headerRender.push(() => { if (state.current !== id) go(); });
}

async function sendOnce(tried: Promise<boolean>) {
  sendEarly();
  if (F?.send) void showWaits();
  const known = await tried;
  asking = false;
  if (known) { sendEarly(); soLong(); }
  else if (F?.send && unanswered()) { F.send = null; toast("Your message wasn't sent: it's in the box.", 8000); }
}

/** The header's room, till its host's chat says its model again (known once the host is connected): in a narrow window that
 *  puts its buttons on a second row, and the chat under them would go up and down. */
async function letTop() {
  const id = state.current, waits = () => { const on = state.current === id ? hostAgents?.label(id) : null; return !!on && !on.model && (on.state === "on" || on.words === "connecting…"); };
  for (const t0 = Date.now(); Date.now() - t0 < 3000 && waits(); ) await new Promise((r) => setTimeout(r, 30));
  requestAnimationFrame(() => { $("main > .top").style.minHeight = ""; });
}
/** The pane beside the chat, open as the page was left: it stays, empty, till what's kept of a host's chat (its files too)
 *  has been read, so the chat has its width from the first frame (page/pane.ts asks; `file`: it has one to show). */
let paneWas = !!F?.next && !!F.chat && is("has-artifact");
export function paneHeld(file: boolean) {
  if (file || fileMode || state.current !== F?.chat) paneWas = false;
  return paneWas;
}
/** The header's "☰ Artifacts" stays as it was too, till a host's chat's files are known (page/home.ts asks; this browser's
 *  own chats are all here from the start). */
export const artsHeld = (id: string) => !!F?.next && id === F.chat && isHostChat(id) && (paneWas || !F.done || !!hostAgents?.keptUnread(id));
async function letPane() {
  for (const t0 = Date.now(); paneWas && Date.now() - t0 < 3000 && hostAgents?.keptUnread(state.current); ) await new Promise((r) => setTimeout(r, 30));
  if (!paneWas) return;
  paneWas = false;
  if (openArtifact === null) setOpenArtifact(lastOpen(current()));
  renderArtifacts();
}

// ---- the record

type Item = string | [string, string, ...unknown[]];
const TAGS = new Set("DIV SPAN P B STRONG I EM CODE PRE UL OL LI BLOCKQUOTE H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TH TD BR HR DEL S SUP SUB KBD SMALL BUTTON DETAILS SUMMARY".split(" "));
/** What's drawn as a box of its size: pictures and formulas, whatever holds a file's text, a command or a request's
 *  details, and what isn't on first-paint.js's list. */
const BOXES = "img, svg, canvas, video, iframe, input, select, textarea, progress, .math, .spinner, pre.in, pre.out, .diff, .att-body, .att-detail, .att-summary, .att-reason, details.tool > summary > code, details.told, .turn-error";
// (a message's own Copy and Remember have a line under it: they're in the record, so its place is there)
const SKIP = ":not(.user) > .copy-msg, script, style, [hidden]";
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** (sizes as the browser has them: in 64ths) */
const round = (n: number) => Math.round(n * 64) / 64;
let math = false;
/** An element as the record has it; `from`, `to`: what's seen of the window. What's outside keeps its height alone. */
function shape(n: Node, from: number, to: number): Item | null {
  if (n.nodeType === 3) return (n as Text).data;
  if (!(n instanceof Element) || n.matches(SKIP)) return null;
  const r = n.getBoundingClientRect(), box = n.matches(BOXES) || !TAGS.has(n.tagName) && n.tagName !== "A";
  const cls = n.tagName === "A" ? "first-link" : String(n.getAttribute("class") ?? "");
  if (box) {
    if (!r.width || !r.height) return null;
    if (n.matches(".math[data-tex]")) math = true;
    const block = !/^inline/.test(getComputedStyle(n).display);
    return [block ? "div" : "span", block ? cls : "first-gap", { w: round(r.width), h: round(r.height) }];
  }
  const inline = getComputedStyle(n).display.startsWith("inline");
  if (!inline && r.height && (r.bottom < from || r.top > to)) return [n.tagName.toLowerCase(), cls, { h: round(r.height) }];
  // (a very long block of text: its box alone)
  if (n.tagName === "PRE" && r.height > 3 * (to - from)) return [n.tagName.toLowerCase(), cls, { h: round(r.height) }];
  const a: Record<string, unknown> = {}, kids: Item[] = [];
  for (const k of n.childNodes) { const s = shape(k, from, to); if (s !== null) kids.push(s); }
  // (a line with a box in it may be a pixel taller or lower than what it stands for: its block keeps its height)
  if (!inline && kids.some((k) => Array.isArray(k) && k[1] === "first-gap") && !/^T/.test(n.tagName)) a.h = round(r.height);
  if (n instanceof HTMLDetailsElement && n.open) a.o = true;
  if (n instanceof HTMLOListElement && n.start !== 1) a.s = n.start;
  if (n instanceof HTMLTableCellElement) { if (n.colSpan > 1) a.cs = n.colSpan; if (n.rowSpan > 1) a.rs = n.rowSpan; if (/^(left|center|right)$/.test(n.align)) a.al = n.align; }
  return [n.tagName === "A" ? "span" : n.tagName.toLowerCase(), cls, ...(Object.keys(a).length ? [a] : []), ...kids];
}

const ROWS = 200, LOG_MAX = 44 * 1024, ALL_MAX = 60 * 1024;
/** The chat list: this browser's chats as they're drawn; a host's section, how many rows it has. */
function listShape() {
  const list = $("#threads"), out: unknown[] = [], here = new Set(state.threads.map((t) => t.id));
  let host: unknown[] | null = null, asks: number | null = null, n = 0;
  if (is("hosts-ask")) return null;
  for (const e of list.children) {
    if (++n > ROWS && !e.matches(".thost")) { if (host && e.matches(".trow")) (host[2] as number)++; continue; }
    if (e.matches(".asks-h")) asks = 0;
    else if (e.matches(".asks-row")) asks!++;
    else if (e.matches(".thost")) {
      const key = (e as HTMLElement).dataset.key ?? "";
      host = /^(host|project):/.test(key) ? ["host", key.startsWith("host:") ? key.slice(5) : key, 0, e.querySelector(".tcaret")?.getAttribute("aria-expanded") === "false"] : null;
      out.push(host ?? shape(e, -1e9, 1e9));
    } else if (host) { if (e.matches(".trow")) (host[2] as number)++; } else {
      const id = e.querySelector<HTMLElement>(".thread")?.dataset.thread;
      if (id !== undefined && !here.has(id)) continue;
      const s = shape(e, -1e9, 1e9) as unknown[] | null, b = s?.find((x) => Array.isArray(x) && String(x[1]).split(" ")[0] === "thread") as unknown[] | undefined;
      if (b && id !== undefined) b.splice(2, typeof b[2] === "object" && !Array.isArray(b[2]) ? 1 : 0, { i: id });
      if (s) out.push(s);
    }
  }
  return { list: out, asks };
}
/** The part of the open chat that's on the screen, with a little above it; null: it isn't this browser's, or something
 *  else is in its place (the Turns view's list, a task). */
function chatShape(above: number) {
  const log = $("#log"), r = log.getBoundingClientRect(), id = state.current;
  if (!r.height || is("task-shown") || is("host-opening") || delegateUi?.showing() != null) return null;
  const from = r.top - above, to = r.bottom + 40, items: unknown[] = [];
  let top: number | null = null, at: { i: string; y: number } | null = null;
  math = false;
  const entries = current().entries;
  for (const e of log.children as unknown as HTMLElement[]) {
    if (e.id === "log-tools" || e.id === "empty" || e.hidden) continue;
    const b = e.getBoundingClientRect();
    if (!b.height) continue;
    if (!e.matches(".user, .turn, .marker")) return null;
    if (b.bottom < from || b.top > to) continue;
    const s = shape(e, from, to) as unknown[] | null;
    if (!s) continue;
    const entry = entries.find((x) => renderedNode(x.kind === "user" ? x.id : x.turn_id) === e);
    const i = entry ? (entry.kind === "user" ? entry.id : entry.turn_id) : "";
    // (a turn still running ends with this page, or goes on elsewhere: how it is isn't kept)
    const lines = s.flatMap((x) => (Array.isArray(x) && String(x[1]).split(" ").includes("working") ? [["div", "status", { h: round(e.querySelector(".status.working")!.getBoundingClientRect().height) }]] : [x]));
    lines.splice(2, typeof lines[2] === "object" && !Array.isArray(lines[2]) ? 1 : 0, { h: round(b.height), ...(i ? { i } : {}) });
    items.push(lines);
    top ??= round(b.top - r.top + log.scrollTop);
    if (!at && i && b.bottom > r.top + 1) at = { i, y: round(b.top - r.top) };
  }
  if (top === null || id !== state.current) return null;
  const end = atEnd(log);
  return { items, top, sh: log.scrollHeight, w: log.clientWidth, ...(end || !at ? {} : { at }), ...(math ? { math } : {}) };
}
/** The header's agent as it's drawn, once it's sure: never the scripted demo, or a state that passes. */
function headShape() {
  const who = $("#who"), id = state.current;
  if (!who.querySelector(".conn.on") || !(live() || linuxOf(id) || pageAgent?.label(id))) return null;
  return { name: [...who.childNodes].filter((n) => n.nodeType === 3).map((n) => (n as Text).data).join("").trim(), where: who.querySelector("small")?.textContent ?? "" };
}

let ready = false, stopped = false, /** in the browser's back/forward cache, or shown again from it: a newer page may have kept its own since */ cached = over, timer = 0, wrote = 0, ids: string[] = [];
const drop = () => { ids = []; try { localStorage.removeItem(FIRST_PAINT_KEY); } catch {} };
function write() {
  clearTimeout(timer); timer = 0;
  if (!ready || stopped || !uiNext()) return;
  wrote = Date.now();
  try {
    // (the chat list isn't shown as it will be: it stays as the record has it, and the chat is kept as it's read now)
    const off = sidebarOff(), was = off ? JSON.parse(localStorage.getItem(FIRST_PAINT_KEY) ?? "null") : null, rows = off ? was && { list: was.list, asks: was.asks } : listShape();
    // (whose the hosts are isn't known yet: the record stays as it was; or there's none)
    if (!rows) return;
    const id = state.current, theirs = !!hostAgents?.has(id) || isHostChat(id) || isNewHostChat(id), chat = !fileMode && !is("board-on") && !is("marks-on");
    const rec: Record<string, unknown> = { v: 1, w: innerWidth, ...rows, listTop: off ? was.listTop : Math.round($("#side-agents .sec-b").scrollTop), ...(space3dHere() ? {} : { flat: true }) };
    if (chat) {
      const h = (e: HTMLElement) => round(e.getBoundingClientRect().height);
      Object.assign(rec, { chat: id, pane: is("has-artifact") || (fileBehind() && openArtifact !== null), arts: $("#arts-top").hidden ? 0 : listedCount(current()), full: is("fullscreen"), topH: h($("main > .top")), wrapH: h($(".composer-wrap")), boxH: h($("#editor")), rowH: h($(".composer > .row")) });
      if (!theirs) {
        rec.head = headShape();
        if (rec.head) rec.ph = document.querySelector<HTMLElement>("#editor [data-placeholder]")?.dataset.placeholder || document.querySelector<HTMLTextAreaElement>("#editor textarea")?.placeholder || "";
        for (const above of [500, 0]) { const log = chatShape(above); rec.log = null; if (!log) break; if (bytes(JSON.stringify(log)) <= LOG_MAX) { rec.log = log; break; } }
      }
    }
    let s = JSON.stringify(rec);
    if (bytes(s) > ALL_MAX) s = JSON.stringify({ ...rec, log: null });
    if (bytes(s) > ALL_MAX) return drop();
    localStorage.setItem(FIRST_PAINT_KEY, s);
    ids = state.threads.map((t) => t.id);
  } catch { drop(); }
}
/** The chat list isn't as it's shown at the start: a chat being renamed, a search in its place. */
const sidebarOff = () => !!document.querySelector("#threads input.trename") || $("#threads").hidden;
/** Kept again in a moment: a second after a drawing, every five at most while an answer comes. */
function soon() {
  if (stopped || cached) return;
  // (a chat of the record's is gone: at once it's in no record any more)
  if (ids.length) { const now = new Set(state.threads.map((t) => t.id)); if (ids.some((x) => !now.has(x))) drop(); }
  if (!ready) return;
  if (!timer) timer = window.setTimeout(write, Math.max(1000, wrote + (isRunning(current()) ? 5000 : 1000) - Date.now()));
}
if (F && uiNext()) {
  for (const l of [hooks.threadRender, hooks.sideRender, hooks.headerRender, hooks.paneShown] as (() => void)[][]) l.push(soon);
  // (as it goes, into the cache too; nothing after that)
  addEventListener("pagehide", (e) => { if (!cached) write(); if (e.persisted) cached = true; });
  // (signed out, or somebody else is signed in now, here or in another tab: this page keeps nothing more)
  addEventListener(HOSTS_FORGOTTEN, () => { stopped = true; clearTimeout(timer); drop(); });
}
