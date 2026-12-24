// The Agents page's first paint (the next UI), the page's side of first-paint.js, which has drawn the page from a small
// record before this bundle was there. Two parts:
// - taking over: the chat list, the chat and the header drawn for real in one go in the first one's place, at the same
//   scroll; the words typed meanwhile, their caret, and the last click handed on.
// - the record (FIRST_PAINT_KEY, localStorage): a moment after the page has drawn, and as it's left. The chat list, the
//   header's agent, the part of the open chat on the screen, sizes. Taken from what's drawn, as [element, classes, text],
//   which first-paint.js builds again from lists of its own. Left out, as grey boxes of their size: what tools were given
//   and gave back, commands, requests' details, pictures and formulas; and everything of the person's hosts, of which
//   only the number of rows is kept. Gone at a sign-out, when a host is forgotten and when a chat in it is deleted.
import { FIRST_PAINT_KEY, HOSTS_FORGOTTEN, isHostChat, isNewHostChat } from "../../workspace/hostlink/sign-out";
import { $ } from "./dom";
import { putDraft, showDraft } from "./drafts";
import { fileMode } from "./home";
import { hooks } from "./hooks";
import { over } from "./left";
import { loadMath, renderComposer, renderThread, renderedNode, scrollToEnd } from "./render";
import { current, isRunning, live, state } from "./session";
import { renderSidebar } from "./sidebar";
import { delegateUi, draftOf, editor, hostAgents, linuxClaude, linuxOf, pageAgent } from "./state";
import { uiNext } from "./ui-flag";

/** What first-paint.js leaves on the window. */
type First = {
  next: boolean; list: boolean; log: boolean; head: boolean; math?: Promise<unknown>; over: boolean; composing?: boolean; box?: HTMLTextAreaElement; chat: string;
  /** the words typed, by chat ("": a new one's) */
  words: Map<string, string>;
  /** the last click: a chat of the list, one of the page's buttons, a section's heading, one of Home's */
  asked: { chat?: string; id?: string; section?: string; home?: string } | null;
  send: { chat: string; text: string } | null;
  board?: boolean; hosts: { key: string; n: number; shut: boolean }[]; asks: number | null;
  rows(n: number, shut: boolean): HTMLElement[]; askRows(n: number | null): HTMLElement[];
};
const F: First | null = typeof window === "undefined" ? null : ((window as unknown as { __sbFirst?: First }).__sbFirst ?? null);
const is = (c: string) => document.body.classList.contains(c);

// ---- taking over

/** The hosts' sections as bars, as many rows as they had, while it isn't known whose the hosts are (page/sidebar.ts). */
export const blankHosts = () => (F && is("hosts-ask") ? F.hosts : []);
export const blankRows = (n: number, shut: boolean) => F!.rows(n, shut);
export const blankAsks = () => (F && is("hosts-ask") && F.hosts.length ? F.askRows(F.asks) : []);

/** Board stays in the side panel as it was, while a board isn't read yet (page/board.ts asks). */
export const boardWaits = (unread: boolean) => !!F?.board && (unread || is("hosts-ask"));

let held = !!F?.log; // (the chat of the record is shown, till the page can draw it as it will be)
/** Whether the chat stays as the first paint has it: its formulas' script is on its way (page/render.ts asks). */
export const chatHeld = () => held && taking !== null && !fileMode && state.current === F!.chat;
let taking: Promise<unknown> | null = null;
/** The chat's drawn in the record's place, at the same scroll. */
function takeChat() {
  held = false;
  const log = $("#log"), top = log.getBoundingClientRect().top, end = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const was = [...log.querySelectorAll<HTMLElement>(":scope > .first-was")], at = was.find((n) => n.dataset.was && n.getBoundingClientRect().bottom > top + 1), y = at ? at.getBoundingClientRect().top : 0;
  for (const n of was) n.remove();
  log.removeAttribute("aria-busy");
  renderThread();
  document.body.classList.remove("first-chat");
  const now = !end && at ? renderedNode(at.dataset.was!) : null;
  if (now) log.scrollTop += now.getBoundingClientRect().top - y; else scrollToEnd(true);
}
/** The words typed in the first box, its caret and focus, into the page's own; the click made meanwhile, done. */
function takeBox() {
  const ta = F!.box;
  if (!ta?.isConnected) { F!.over = true; return act(); }
  // (never under an input method's work: its letters are in that box)
  if (F!.composing) { ta.addEventListener("compositionend", () => setTimeout(takeBox), { once: true }); return; }
  F!.over = true;
  const focused = document.activeElement === ta, [a, b] = [ta.selectionStart, ta.selectionEnd], text = ta.value, last = F!.asked;
  for (const [id, words] of F!.words) {
    if (!id) continue;
    if (id === draftOf) { if (words !== editor.value) editor.value = words; }
    putDraft(id, words);
  }
  ta.remove();
  if (focused) {
    editor.focus();
    const f = editor.field;
    // (the box leaves out the blank lines at the ends)
    const off = f instanceof HTMLTextAreaElement ? text.indexOf(f.value) : -1;
    if (f instanceof HTMLTextAreaElement && off >= 0 && !last) f.setSelectionRange(Math.max(0, a - off), Math.max(0, b - off));
  }
  act();
}
function act() {
  const a = F!.asked;
  F!.asked = null;
  if (!a) return;
  const press = (sel: string) => document.querySelector<HTMLElement>(sel)?.click();
  if (a.chat) press(`#threads .thread[data-thread="${CSS.escape(a.chat)}"]`);
  else if (a.section) press(`#${CSS.escape(a.section)} .sec-h`);
  else if (a.home) press(`#home [data-home="${CSS.escape(a.home)}"]`);
  else if (a.id) press(`#${CSS.escape(a.id)}`);
  // (a new chat: what was typed after the click is in its box)
  const words = a.id === "new" ? F!.words.get("") : "";
  if (words) void (async () => { for (let i = 0; i < 40 && current().entries.length; i++) await new Promise((r) => setTimeout(r, 25)); if (current().entries.length || editor.value.trim()) return; showDraft(); editor.value = words; putDraft(current().id, words); editor.focus(); })();
}
let drew = false;
/** The page's first drawing, before anything it waits for (its files, its agents): the chat list and the chat. */
export function firstDraw() {
  if (!F?.next || !uiNext()) {
    // (the classic page after all: nothing of the first paint stays in it)
    if (F) { F.over = true; held = false; F.box?.remove(); for (const n of document.querySelectorAll("#log > .first-was")) n.remove(); }
    return;
  }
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
export const drawnAt = (): "end" | "kept" | null => { if (!drew) return null; const l = $("#log"); return l.scrollHeight - l.scrollTop - l.clientHeight < 80 ? "end" : "kept"; };

/** What the header says of the chat's agent isn't sure yet: the agents of this browser are still being loaded, or the
 *  last one connected again. The header stays as it is (page/header.ts asks), its words the last ones, or a bar. */
let settling = !!F;
export const headerWaits = (sure: boolean, restoring: boolean) => !!F && !sure && (settling || (uiNext() && restoring));
/** What the message box says until then: what it said last, or no name. */
export const firstPlaceholder = () => F?.box?.placeholder || "Message…";
/** The page has started. `offered`: this browser's agents, asked for. */
export async function firstDone(offered: Promise<unknown> | null, settled: () => void) {
  if (held && !taking) takeChat();
  document.body.classList.remove("first-chat");
  if (F?.next && !F.over) takeBox();
  if (F) F.over = true;
  document.body.classList.remove("first");
  if (offered) await offered.catch(() => {});
  settling = false;
  settled();
  // (the room kept for what comes under the box, and the header's: theirs from here on)
  for (const e of [$("#editor"), $(".composer-wrap"), $("main > .top")]) e.style.minHeight = "";
  // (Send pressed before the page was there: sent as it was, by the page's own button)
  const s = F?.send;
  if (s && !over && !fileMode && state.current === s.chat && editor.value.trim() === s.text.trim()) $("#send").click();
  if (F) F.send = null;
  ready = true;
  soon();
}

// ---- the record

type Item = string | [string, string, ...unknown[]];
const TAGS = new Set("DIV SPAN P B STRONG I EM CODE PRE UL OL LI BLOCKQUOTE H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TH TD BR HR DEL S SUP SUB KBD SMALL BUTTON DETAILS SUMMARY".split(" "));
/** What's drawn as a box of its size: pictures and formulas, whatever holds a file's text, a command or a request's
 *  details, and what isn't on first-paint.js's list. */
const BOXES = "img, svg, canvas, video, iframe, input, select, textarea, progress, .math, .spinner, pre.in, pre.out, .diff, .att-body, .att-detail, .att-summary, .att-reason, details.tool > summary > code, details.told, .turn-error";
const SKIP = ".copy-msg, .remember-msg, script, style, [hidden]";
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
  if (n instanceof HTMLTableCellElement) { if (n.colSpan > 1) a.cs = n.colSpan; if (n.rowSpan > 1) a.rs = n.rowSpan; }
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
      host = key.startsWith("host:") ? ["host", key.slice(5), 0, e.querySelector(".tcaret")?.getAttribute("aria-expanded") === "false"] : null;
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
  const end = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  return { items, top, sh: log.scrollHeight, w: log.clientWidth, ...(end || !at ? {} : { at }), ...(math ? { math } : {}) };
}
/** The header's agent as it's drawn, once it's sure: never the scripted demo, or a state that passes. */
function headShape() {
  const who = $("#who"), id = state.current;
  if (!who.querySelector(".conn.on") || !(live() || linuxOf(id) || pageAgent?.label(id))) return null;
  return { name: [...who.childNodes].filter((n) => n.nodeType === 3).map((n) => (n as Text).data).join("").trim(), where: who.querySelector("small")?.textContent ?? "" };
}

let ready = false, stopped = false, timer = 0, wrote = 0, ids: string[] = [];
const drop = () => { ids = []; try { localStorage.removeItem(FIRST_PAINT_KEY); } catch {} };
function write() {
  clearTimeout(timer); timer = 0;
  if (!ready || stopped || !uiNext() || sidebarOff()) return;
  wrote = Date.now();
  try {
    const rows = listShape();
    // (whose the hosts are isn't known yet: the record stays as it was)
    if (!rows) return;
    const id = state.current, theirs = !!hostAgents?.has(id) || isHostChat(id) || isNewHostChat(id), chat = !fileMode && !is("board-on");
    const rec: Record<string, unknown> = { v: 1, w: innerWidth, ...rows, board: !$("#side-board").hidden, listTop: Math.round($("#side-agents .sec-b").scrollTop) };
    if (chat) {
      const h = (e: HTMLElement) => round(e.getBoundingClientRect().height);
      Object.assign(rec, { chat: id, pane: is("has-artifact"), full: is("fullscreen"), topH: h($("main > .top")), wrapH: h($(".composer-wrap")), boxH: h($("#editor")) });
      if (!theirs) {
        rec.head = headShape();
        if (rec.head) rec.ph = document.querySelector<HTMLElement>("#editor [data-placeholder]")?.dataset.placeholder || document.querySelector<HTMLTextAreaElement>("#editor textarea")?.placeholder || "";
        for (const above of [500, 0]) { const log = chatShape(above); rec.log = null; if (!log) break; if (JSON.stringify(log).length <= LOG_MAX) { rec.log = log; break; } }
      }
    }
    let s = JSON.stringify(rec);
    if (s.length > ALL_MAX) s = JSON.stringify({ ...rec, log: null });
    if (s.length > ALL_MAX) return drop();
    localStorage.setItem(FIRST_PAINT_KEY, s);
    ids = state.threads.map((t) => t.id);
  } catch { drop(); }
}
/** The chat list isn't as it's shown at the start: a chat being renamed, a search in its place. */
const sidebarOff = () => !!document.querySelector("#threads input.trename") || $("#threads").hidden;
/** Kept again in a moment: a second after a drawing, every five at most while an answer comes. */
function soon() {
  if (!ready || stopped) return;
  // (a chat of the record's is gone: at once it's in no record any more)
  if (ids.length) { const now = new Set(state.threads.map((t) => t.id)); if (ids.some((x) => !now.has(x))) drop(); }
  if (!timer) timer = window.setTimeout(write, Math.max(1000, wrote + (isRunning(current()) ? 5000 : 1000) - Date.now()));
}
if (F && uiNext()) {
  for (const l of [hooks.threadRender, hooks.sideRender, hooks.headerRender, hooks.paneShown] as (() => void)[][]) l.push(soon);
  // (after page.ts's own, by which the page has kept what it had)
  addEventListener("pagehide", write);
  // (signed out, or somebody else is signed in now, here or in another tab: this page keeps nothing more)
  addEventListener(HOSTS_FORGOTTEN, () => { stopped = true; clearTimeout(timer); drop(); });
}
