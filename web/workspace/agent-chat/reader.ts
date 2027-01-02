// The chat's Turns view (the reader; William, Dec 19: "a per turn view of agent threads. That's what I use 99% of the
// time in cocalc. It ensures I don't miss messages and keeps things more manageable"): beside the continuous chat, a
// toggle in the chat's header ("Turns" / "Chat"), remembered per chat. Off by default (William, Dec 20: "very unfamiliar
// to most AI users"); "Open chats in Turns" (the list's header) makes it this browser's default for chats not set.
//   - the list: one compact row per item (reader-model.ts: a turn, with the message that started it): who started it,
//     the start message's first line, the reply's first sentence, its time, how long it ran and its tokens, its state
//     (running, needs you, error) and unread (bold, a dot). New items at the bottom; the list scrolls (only the rows in
//     view are drawn, so a chat of thousands of turns stays fast); "N unread" goes to the first unread one; Mark all
//     read; "High only". The agent's subject (a turn's turn_meta) is the row's title; its priority shows: high (a
//     marker, and counted: "3 unread, 1 high"; "N unread" and u go to unread high ones first), low (muted). A turn that
//     waits for the person (an open permission prompt) is always high. No archive (William, Dec 20: "I basically use
//     read/unread as my signal for what I need to read, and also star things I need to come back to");
//     On a phone a row is its subject over the whole width, on up to two lines (a shorter one: what started it, or the
//     reply, on the second), and a small line: who started it if it wasn't the agent, when, how long; the head is one
//     row, with "⋯" for all but the unread ones;
//   - an item opened: that turn in full, drawn by the page's own log (the same nodes as the continuous chat: tool rows,
//     steers, artifacts, approval cards), with a bar above it: back to the list (Esc), the previous and next item
//     (↑/↓ or k/j), Star, Mark unread. Opening marks it read; it stays read while it is shown (a tab in front);
//   - keys, where nothing else takes them (never in the composer or a dialog): j/↓ and k/↑ move, Enter or o opens, Esc
//     back to the list, u the next unread (high first), m mark unread, s star;
//   - the composer stays below. A message sent from the newest item, or from the list, opens its item. Sent from an older one,
//     that one stays as it is, at its place (for whoever goes through the turns one by one, answering as they go);
//     a button over the composer says where the answer comes ("Answering in turn 173"), goes there, and from there back. It fades
//     away by itself; the bar's "1 unread" then leads there;
// Its state (watermark, opened, unread marks, starred, the view) is the chat's own (thread.reader): kept with the chat,
// so it survives reloads, and merged across tabs with it (thread-merge.ts). The open item is this tab's.
// In CoCalc's reader's spirit (cocalc-ai src/packages/frontend/chat/reader-view.tsx, © 2026 Sagemath, Inc., MS-RSL,
// William Stein's own code); plain DOM, in the page's look.
import { undelivered } from "./view";
import { errorLine, type Thread, type UserEntry } from "./events";
import { messageKey } from "./preface";
import {
  entryKey, findItem, isMarkedUnread, isRead, isStarred, allUnreadHere, itemDuration, itemMeta, itemPriority, itemState, itemTokens, markAllRead, markRead, markUnread, needsYou, origin,
  originLabel, readerItems, replyLine, setStarred, startLine, viewOf, type Entry, type ReaderItem, type ReaderState,
} from "./reader-model";

/** how long the button over the composer stays in sight, and its fading, in ms */
const GO_MS = 8000, FADE_MS = 400;

export interface ReaderDeps {
  /** where the Turns | Chat toggle goes (the header's slot for the chat's own tools) */
  slot: HTMLElement;
  /** the chat shown in the main area, or null (a task's view: no reader there) */
  thread(): Thread | null;
  /** whether the chat is in view, not something else in its place (the person's files, in Home) */
  shown?(): boolean;
  /** keep the chats (the change to `thread.reader`) */
  save(): void;
  /** the chat has more before what's here of it: what loads some of that, or all; null: it's all here */
  before?(t: Thread): ((all: boolean) => Promise<void>) | null;
  /** draw the chat's log again (the page's renderThread, which asks paint() what to show) */
  redraw(): void;
  /** the log is about to show an item just opened, or the whole chat, from where this puts it */
  going?(): void;
}

const ROW = 56;
/** A phone: a row there is the turn's subject over the whole width, on up to two lines, and under it when it was */
const PHONE = "(max-width: 480px)";
/** This browser's default view for a chat not set either way (localStorage; off unless the person turned it on). */
export const TURNS_DEFAULT_KEY = "sagebrush-agents-turns-default";
const turnsDefault = () => { try { return localStorage.getItem(TURNS_DEFAULT_KEY) === "1"; } catch { return false; } };
const view = (t: Thread) => viewOf(t, turnsDefault());
const OVERSCAN = 8;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
/** a time, short: today's by the clock, else the day */
export function when(ms: number) {
  if (!ms) return "";
  const d = new Date(ms), t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ""}`;
}
function dur(ms: number) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}
const tok = (n: number) => (n < 1000 ? `${n}` : n < 10_000 ? `${(n / 1000).toFixed(1)}k` : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`);
/** What came of an item, one line: its reply's first sentence, else how it stands (an error in the words the chat's own
 *  view says it in: a sign-in reason in the page's words, never the agent's text). */
export function replyOrState(it: ReaderItem): string {
  const reply = replyLine(it), state = itemState(it), error = it.turns.at(-1)?.error;
  if (reply) return reply;
  return state === "running" ? "Working…" : state === "away" ? "Not connected: connect to see how it went" : state === "waiting" ? "Waiting for its turn" : state === "unsent" ? "Not sent: open it to send it" : state === "rejected" ? undelivered(it.start!) : error ? errorLine(error.code, error.message, true) : state === "interrupted" ? "Interrupted" : "";
}
const STATE_WORDS: Record<string, string> = { running: "running", away: "not connected", error: "error", interrupted: "interrupted", waiting: "waiting", unsent: "not sent", rejected: "not delivered" };

const CSS = `
  .rd-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; flex: none; }
  .rd-toggle[hidden] { display: none; }
  .top .rd-toggle button { border: 0; border-radius: 0; background: var(--card); font: inherit; font-size: 12.5px; padding: 3px 10px; cursor: pointer; color: var(--muted); display: inline-flex; align-items: center; gap: 5px; }
  .top .rd-toggle button + button { border-left: 1px solid var(--line); }
  .top .rd-toggle button[aria-pressed="true"] { background: var(--side); color: var(--ink); font-weight: 600; }
  .rd-toggle .rd-n { font-size: 11px; background: var(--accent); color: light-dark(#fff, #10140f); border-radius: 8px; padding: 0 3px; box-sizing: border-box; text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
  /* (as wide as the most it says, in whatever font: its room is there from the first) */
  .rd-toggle .rd-n:not([hidden]) { display: inline-block; } .rd-toggle .rd-n::before { content: "99+"; display: block; height: 0; overflow: hidden; visibility: hidden; }
  .rd-toggle .rd-n[hidden] { display: none; }
  body.reader-list #log { display: none !important; }
  #reader-list[hidden], #reader-bar[hidden] { display: none !important; }
  body.task-shown #reader-list, body.task-shown #reader-bar { display: none !important; }
  #reader-list { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 0 16px 8px; outline: none; }
  #reader-list .rl-before { max-width: 1120px; margin: 0 auto; padding: 8px 2px; font-size: 13px; color: var(--muted); }
  #reader-list .rl-before[hidden] { display: none; }
  #reader-list .rl-before button { font: inherit; font-size: 12.5px; padding: 2px 10px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; cursor: pointer; color: var(--ink); }
  #reader-list .rl-before button:disabled { color: var(--muted); cursor: progress; }
  #reader-list .rl-head { position: sticky; top: 0; z-index: 2; background: var(--bg); display: flex; align-items: center; gap: 8px; max-width: 1120px; margin: 0 auto; padding: 10px 2px 8px; font-size: 13px; color: var(--muted); border-bottom: 1px solid var(--line); }
  #reader-list .rl-head .grow { flex: 1; }
  #reader-list .rl-head button { font: inherit; font-size: 12.5px; padding: 2px 10px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; cursor: pointer; color: var(--ink); }
  #reader-list .rl-head button:disabled { color: var(--muted); cursor: default; opacity: .7; }
  #reader-list .rl-head button.rl-unread:not(:disabled) { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  #reader-list .rl-head label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; user-select: none; }
  #reader-list .rl-body { position: relative; max-width: 1120px; margin: 0 auto; }
  #reader-list .rl-row { position: absolute; left: 0; right: 0; height: var(--rl-row, ${ROW}px); box-sizing: border-box; display: flex; align-items: center; gap: 10px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line); cursor: pointer; border-left: 3px solid transparent; }
  #reader-list .rl-row:hover { background: light-dark(#f3f1ea, #262926); }
  #reader-list .rl-row.sel { background: light-dark(#ece9e0, #2a2d2b); }
  #reader-list:focus-visible .rl-row.sel { outline: 2px solid var(--accent2); outline-offset: -2px; }
  #reader-list .rl-row.needs { border-left-color: var(--accent); }
  #reader-list .rl-row.low .rl-start, #reader-list .rl-row.low .rl-who { color: var(--muted); }
  #reader-list .rl-row.low .rl-reply { opacity: .8; }
  #reader-list .rl-row.low:not(.unread) .rl-start { font-weight: 400; }
  #reader-list .rl-row.high .rl-dot { width: 10px; height: 10px; }
  #reader-list .rl-head .rl-high { flex: none; display: inline-flex; align-items: center; gap: 4px; }
  #reader-list .rl-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  #reader-list .rl-row.unread .rl-dot { background: var(--accent); }
  /* (the number the open turn has above it: Turn 3 of 9) */
  #reader-list .rl-num { flex: none; text-align: right; font-size: 11.5px; font-variant-numeric: tabular-nums; color: var(--muted); margin-right: -4px; }
  #reader-list .rl-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  #reader-list .rl-l1, #reader-list .rl-l2 { display: flex; gap: 7px; align-items: baseline; min-width: 0; white-space: nowrap; }
  #reader-list .rl-who { flex: none; font-size: 12px; color: var(--muted); min-width: 0; }
  #reader-list .rl-start { overflow: hidden; text-overflow: ellipsis; font-size: 14px; color: var(--ink); }
  #reader-list .rl-row.unread .rl-start { font-weight: 650; }
  #reader-list .rl-reply { overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; color: var(--muted); }
  #reader-list .rl-row.unread .rl-reply { color: var(--ink); }
  #reader-list .rl-chip { flex: none; font-size: 11px; border-radius: 8px; padding: 0 6px; border: 1px solid var(--line); color: var(--muted); }
  #reader-list .rl-chip.needs { border-color: light-dark(#e5b567, #714f0d); color: light-dark(#8a4b08, #da9f70); background: light-dark(#fff8ea, #222522); font-weight: 600; }
  #reader-list .rl-chip.error { border-color: light-dark(#e2b9b0, #654a44); color: var(--bad); }
  #reader-list .rl-chip.running { border-color: light-dark(#b9d7b5, #3c5039); color: var(--ok); }
  #reader-list .rl-chip.high, #reader-bar .rl-chip.high { border-color: light-dark(#e2a08c, #825345); color: light-dark(#a3361c, #f08d74); background: light-dark(#fff2ec, #2e231e); font-weight: 650; }
  #reader-list .rl-chip.low, #reader-bar .rl-chip.low { color: var(--muted); }
  #reader-list .rl-meta { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12px; color: var(--muted); }
  @media (max-width: 280px) { #reader-list .rl-stats { display: none; } #reader-list .rl-row { gap: 6px; } }
  #reader-list .rl-row.unread .rl-time { color: var(--ink); font-weight: 600; }
  #reader-list .rl-star { flex: none; border: 0; background: none; font-size: 15px; color: light-dark(#c9c5b8, #7d817e); cursor: pointer; padding: 2px 4px; border-radius: 6px; }
  #reader-list .rl-star.on { color: light-dark(#d19a00, #a47800); }
  #reader-list .rl-star:hover { background: light-dark(rgba(0,0,0,.06), rgba(255,255,255,.081)); }
  #reader-list .rl-none { max-width: 1120px; margin: 40px auto; text-align: center; color: var(--muted); font-size: 14px; }
  #reader-list .rl-rest { display: contents; } #reader-list .rl-menu { display: none; }
  @media ${PHONE} {
    #reader-list { padding: 0 0 8px; }
    #reader-list .rl-head { flex-wrap: nowrap; padding: 2px 4px 2px 12px; }
    #reader-list .rl-head .rl-count { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #reader-list .rl-head button { flex: none; min-height: 36px; font-size: 13px; } #reader-list .rl-head .rl-unread { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #reader-list .rl-head .rl-menu { display: block; min-width: 44px; min-height: 44px; border-color: transparent; background: none; font-weight: 600; }
    #reader-list .rl-head .rl-rest { display: none; position: absolute; top: 100%; right: 4px; max-width: calc(100% - 8px); box-sizing: border-box; flex-direction: column; align-items: stretch; padding: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); box-shadow: 0 4px 18px #0003; }
    #reader-list .rl-head.open .rl-rest { display: flex; }
    #reader-list .rl-head .rl-rest > * { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 12px; border: 0; background: none; font-size: 15px; color: var(--ink); text-align: left; white-space: normal; }
    #reader-list .rl-before { padding-inline: 12px; }
    #reader-list .rl-row { display: block; padding: 7px 12px 0 9px; }
    #reader-list .rl-text { height: calc(100% - var(--rl-foot)); overflow: hidden; }
    #reader-list .rl-row .rl-start { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--rl-lines, 2); overflow-wrap: anywhere; font-size: 15px; line-height: 1.34; }
    #reader-list .rl-row .rl-reply { display: block; font-size: 13.5px; line-height: 1.34; white-space: nowrap; }
    #reader-list .rl-row .rl-dot { display: inline-block; margin-right: 6px; vertical-align: 1px; }
    #reader-list .rl-foot { display: flex; align-items: center; gap: 6px; height: var(--rl-foot); box-sizing: border-box; padding-right: 40px; overflow: hidden; white-space: nowrap; font-size: 12.5px; color: var(--muted); }
    #reader-list .rl-row .rl-time { overflow: hidden; text-overflow: ellipsis; }
    #reader-list .rl-row .rl-star { position: absolute; right: 0; bottom: 0; width: 44px; height: 44px; padding: 10px 0 0; font-size: 18px; }
  }
  #reader-bar { flex: none; display: flex; align-items: center; gap: 6px; padding: 6px max(16px, calc((100% - 860px) / 2)); border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted); white-space: nowrap; container: sb-rbar / inline-size; font-variant-numeric: tabular-nums; }
  /* (one line, whatever is in it: the words of its buttons go first, then "low", then the buttons the list has too) */
  #reader-bar > * { flex: none; } #reader-bar .rb-pos { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; } #reader-bar .rb-state { flex: 0 1000 auto; min-width: 0; overflow: hidden; }
  #reader-bar .rb-i { display: none; }
  @container sb-rbar (max-width: 560px) {
    #reader-bar .rb-i { display: inline; } #reader-bar .rb-w { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    #reader-bar .rl-chip.low { display: none; }
  }
  @container sb-rbar (max-width: 330px) { #reader-bar .rb-star, #reader-bar .rb-t { display: none; } }
  /* (the narrowest: less room between them and in them; Mark unread stays, a finger has no other way to it) */
  @container sb-rbar (max-width: 230px) { #reader-bar .rb-state { display: none; } #reader-bar > * { margin-right: -3px; } #reader-bar > button { padding-inline: 5px; } }
  body.reader-item #log:focus { outline: none; }
  body.reader-item #log-tools { display: none !important; }
  #reader-bar button { font: inherit; font-size: 12.5px; padding: 2px 9px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; cursor: pointer; color: var(--ink); }
  #reader-bar button:disabled { color: var(--muted); cursor: default; opacity: .6; }
  #reader-bar .rb-back { font-weight: 600; }
  #reader-bar .grow { flex: 1 0 0; }
  #reader-bar .rb-star.on { color: light-dark(#d19a00, #a47800); }
  #reader-bar .rb-unreadn:not([hidden]) { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  #reader-bar [hidden] { display: none; }
  #reader-bar .rl-chip { font-size: 11px; border-radius: 8px; padding: 0 6px; border: 1px solid var(--line); }
  #reader-bar .rl-chip.needs { border-color: light-dark(#e5b567, #714f0d); color: light-dark(#8a4b08, #da9f70); background: light-dark(#fff8ea, #222522); font-weight: 600; }
  #reader-bar .rl-chip.error { border-color: light-dark(#e2b9b0, #654a44); color: var(--bad); }
  #reader-bar .rl-chip.running { border-color: light-dark(#b9d7b5, #3c5039); color: var(--ok); }
  #turn-go { position: absolute; left: 50%; bottom: 6px; transform: translateX(-50%); max-width: calc(100% - 24px); min-height: 34px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 14px; font: inherit; font-size: 13px; border: 1px solid light-dark(#d5d1c4, #444744); border-radius: 17px; background: var(--card); color: var(--ink); box-shadow: 0 1px 6px #0002; cursor: pointer; z-index: 2; }
  #turn-go[hidden], #turn-go[data-go="there"]:not([hidden]) + #to-end { display: none; }
  #turn-go:hover { background: light-dark(#e8e5db, #2c302d); } #turn-go:focus-visible { outline: 2px solid var(--accent2); outline-offset: 1px; }
  #turn-go[data-go="back"]:has(+ #to-end:not([hidden])) { bottom: 46px; }
  #turn-go { transition: opacity .4s; } #turn-go.fades { opacity: 0; } @media (prefers-reduced-motion: reduce) { #turn-go { transition: none; } }
  @media (pointer: coarse) { #turn-go { min-height: 44px; border-radius: 22px; } #turn-go[data-go="back"]:has(+ #to-end:not([hidden])) { bottom: 56px; } }
`;

export function mountReader(d: ReaderDeps) {
  if (!document.getElementById("sb-reader-css")) document.head.append(el("style", { id: "sb-reader-css", textContent: CSS }));
  const log = document.getElementById("log")!;
  // (the toggle, in the header's slot)
  const toggle = el("span", { className: "rd-toggle", hidden: true });
  toggle.setAttribute("role", "group");
  toggle.setAttribute("aria-label", "How this chat is shown");
  const bTurns = el("button", { type: "button", title: "One row per turn, unread ones in bold: open one to read it (j/k to move, Esc back)" }, "Turns", el("span", { className: "rd-n", hidden: true }));
  const bLog = el("button", { type: "button", title: "The whole chat, one message after another" }, "Chat");
  bTurns.dataset.view = "turns"; bLog.dataset.view = "log";
  toggle.append(bTurns, bLog);
  d.slot.append(toggle);
  // (the open item's bar, above the log; the list, in the log's place)
  const bar = el("div", { id: "reader-bar", hidden: true });
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "This turn");
  bar.innerHTML = `<button type="button" class="rb-back" title="Back to the list (Esc)">←<span class="rb-w"> Turns</span></button><button type="button" class="rb-prev" title="The previous turn (↑ or k)" aria-label="Previous turn">↑</button><button type="button" class="rb-next" title="The next turn (↓ or j)" aria-label="Next turn">↓</button><span class="rb-pos"></span><span class="rb-state"></span><span class="grow"></span><button type="button" class="rb-unreadn" hidden title="The next unread turn (u)"></button><button type="button" class="rb-star" title="Star it (s)"><span class="rb-s">☆</span><span class="rb-w"> Star</span></button><button type="button" class="rb-mark" title="Mark it unread and go back to the list (m)"><span class="rb-i" aria-hidden="true"><svg viewBox="0 0 16 16" width="15" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" style="vertical-align: -2px"><path d="M1.8 3.5h12.4v9H1.8zM1.8 4l6.2 5 6.2-5"/></svg></span><span class="rb-w">Mark unread</span></button>`;
  log.before(bar);
  const list = el("div", { id: "reader-list", hidden: true, tabIndex: 0 });
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Turns");
  list.innerHTML = `<div class="rl-head"><span class="rl-count"></span><button type="button" class="rl-unread" title="Go to the first unread turn (u)"></button><span class="grow"></span><span class="rl-rest"><button type="button" class="rl-allread">Mark all read</button><label class="rl-high" title="Only the turns the agent marked high, and those that need you"><input type="checkbox" class="rl-hi"> High only</label><label title="In this browser, open every chat you haven't set either way in the Turns view"><input type="checkbox" class="rl-dflt"> Open chats in Turns</label></span><button type="button" class="rl-menu" aria-label="More" aria-expanded="false">⋯</button></div><div class="rl-before" hidden><span role="status"></span> <button type="button" class="rl-more">Load more</button> <button type="button" class="rl-all">Load all</button></div><div class="rl-body"></div><div class="rl-none" hidden>No high-priority turns. <button type="button" class="rl-showall">Show all</button></div>`;
  log.after(list);
  // (over the composer, where the button to the chat's end is, which goes to the same turn: one of the two)
  const go = el("button", { type: "button", id: "turn-go", hidden: true });
  document.getElementById("to-end")?.before(go);
  const body = list.querySelector<HTMLElement>(".rl-body")!, head = list.querySelector<HTMLElement>(".rl-head")!, menuB = list.querySelector<HTMLButtonElement>(".rl-menu")!;
  const phone = matchMedia(PHONE);
  /** how high a row is: on a phone as its text makes it, which the person may have set larger */
  let rowH = ROW;
  /** the list stands at its newest row: it stays there as the keyboard comes and goes */
  let ends = false;

  // (this tab's: the item open in each chat, the row selected in each list, whether only high ones are shown)
  const opened = new Map<string, string>();
  const selected = new Map<string, string>();
  let highOnly = false;
  /** the messages being sent, each till it's in the chat (a host's comes a moment later): its words, the chat's messages before
   *  it, what was open, and whether its item is opened then */
  let sending: { chat: string; text: string; had: Set<string>; open: string | undefined; follow: boolean }[] = [];
  /** the messages sent from an older item, by chat; and the item gone to from there, with where the person was */
  const sentFrom = new Map<string, string[]>(), camefrom = new Map<string, { at: string; id: string; top: number }>();
  /** how many were sent from an older item, by chat; and how long each such button has been in sight, in ms */
  const sentNo = new Map<string, number>(), spent = new Map<string, number>();
  let goKey = "", goOver = false, goClock = 0;
  // (what the last paint drew, for the keys and the buttons)
  let cur: { t: Thread; items: ReaderItem[]; vis: ReaderItem[]; open: ReaderItem | null } | null = null;
  let listOf = "", rowsSig = "", pendingScroll: "top" | "end" | number | null = null, listScroll: "end" | "sel" | null = null;

  const stateOf = (t: Thread): ReaderState => t.reader ?? {};
  function setState(t: Thread, st: ReaderState) {
    if (JSON.stringify(st) === JSON.stringify(t.reader ?? {})) return;
    if (Object.keys(st).length) t.reader = st; else delete t.reader;
    d.save();
  }
  const isHigh = (it: ReaderItem) => itemPriority(it) === "high";

  /** The item now holding what was open (an item's id may change as it grows: a steer taken into a turn). */
  function find(items: ReaderItem[], id: string): ReaderItem | null {
    const byId = items.find((it) => it.id === id);
    if (byId) return byId;
    return items.find((it) => it.entries.some((e) => entryKey(e) === id)) ?? null;
  }

  /** Called by the page's renderThread: what its log shows now. null: the whole chat (the reader is off); otherwise
   *  the open item's entries, or none (the list is shown instead). */
  function paint(): Entry[] | null {
    const t = d.thread();
    toggle.hidden = !t;
    const active = !!t && view(t) === "turns" && t.entries.length > 0;
    if (t) { bTurns.setAttribute("aria-pressed", String(view(t) === "turns")); bLog.setAttribute("aria-pressed", String(view(t) !== "turns")); }
    if (!t || !active) {
      document.body.classList.remove("reader-list", "reader-item");
      bar.hidden = true; list.hidden = true; go.hidden = true; cur = null;
      // (the Turns button says how many are unread, from the continuous chat too: in a chat that has been read in
      //  Turns (one that never was has no read state: nothing to count against))
      const st = t ? stateOf(t) : {};
      if (t && st.w !== undefined) { const items = readerItems(t); const un = items.filter((it) => !isRead(it, st)); countBadge(un.length, un.filter(isHigh).length, ofPart(t, items, st)); }
      else countBadge(0, 0, "");
      return null;
    }
    const items = readerItems(t);
    let st = stateOf(t);
    // (a chat in the Turns view for the first time: what's there was seen in the chat, so it starts read; what comes
    //  from now on is unread until opened)
    if (st.w === undefined && !st.o && !st.u) { st = markAllRead(items, st); setState(t, st); }
    st = arrived(t, items, st);
    const openId = opened.get(t.id);
    let open = openId ? find(items, openId) : null;
    if (openId && !open) opened.delete(t.id);
    if (open && open.id !== openId) opened.set(t.id, open.id);
    // (open, in view, and this tab in front: read, and kept read as it grows)
    if (open && !document.hidden && d.shown?.() !== false && (st.o?.[open.id] !== open.stamp || isMarkedUnread(open, st))) { st = markRead(items, open, st, part(t)); setState(t, st); }
    const vis = highOnly ? items.filter((it) => it === open || isHigh(it)) : items;
    cur = { t, items, vis, open };
    const unread = items.filter((it) => !isRead(it, st)), high = unread.filter(isHigh).length;
    countBadge(unread.length, high, ofPart(t, items, st));
    if (open) {
      document.body.classList.remove("reader-list");
      document.body.classList.add("reader-item");
      list.hidden = true; bar.hidden = false;
      drawBar(open, st);
      if (pendingScroll !== null) { const how = pendingScroll; pendingScroll = null; queueMicrotask(() => { log.scrollTop = how === "top" ? 0 : how === "end" ? log.scrollHeight : how; }); }
      return open.entries;
    }
    document.body.classList.remove("reader-item");
    document.body.classList.add("reader-list");
    bar.hidden = true; list.hidden = false; go.hidden = true;
    drawList(t, vis, st, unread, high);
    return [];
  }

  /** A message sent just now is in the chat (and not one from elsewhere): its item opened, or noted while the person stays
   *  where they read. It's told by its words and by not having been there before, for the reader isn't given the id it was
   *  sent with: the very same words, sent at the same moment on another page, can be taken for it. */
  function arrived(t: Thread, items: ReaderItem[], st: ReaderState): ReaderState {
    for (const s of sending.filter((x) => x.chat === t.id)) {
      const u = t.entries.find((e): e is UserEntry => e.kind === "user" && !e.marker && !e.theirs && e.text.trim() === s.text && !s.had.has(messageKey(e.id)));
      const it = u && items.find((x) => x.entries.includes(u));
      if (!u || !it) continue;
      sending = sending.filter((x) => x !== s);
      for (const x of sending) x.had.add(messageKey(u.id));
      if (s.follow) {
        // (not once the person has gone elsewhere meanwhile)
        if (opened.get(t.id) === s.open) { opened.set(t.id, it.id); selected.set(t.id, it.id); pendingScroll = "end"; }
        continue;
      }
      sentFrom.set(t.id, [...(sentFrom.get(t.id) ?? []), entryKey(u)].slice(-50));
      sentNo.set(t.id, (sentNo.get(t.id) ?? 0) + 1);
      // (their own words, with no answer yet, are nothing unread)
      if (!it.turns.length) { st = markRead(items, it, st, part(t)); setState(t, st); }
    }
    return st;
  }
  const numberOf = (it: ReaderItem) => (cur!.vis.indexOf(it) + 1) || cur!.items.indexOf(it) + 1;
  /** Where the answer to what was sent from an older item comes, or further on came and isn't read yet: the one that runs first. */
  function answering(st: ReaderState): ReaderItem | null {
    const { t, items, open } = cur!, keys = sentFrom.get(t.id);
    if (!keys || !open) return null;
    const busy = (it: ReaderItem) => ["running", "waiting", "away", "unsent"].includes(itemState(it));
    const at = items.indexOf(open), its: ReaderItem[] = [], left: string[] = [];
    for (const k of keys) {
      const it = find(items, k);
      // (read, and nothing more to come: no longer looked for)
      if (it && !busy(it) && isRead(it, st)) continue;
      left.push(k);
      if (it && it !== open && (busy(it) || items.indexOf(it) > at)) its.push(it);
    }
    if (left.length < keys.length) sentFrom.set(t.id, left);
    return its.find((it) => itemState(it) === "running") ?? its.at(-1) ?? null;
  }
  /** Where the person was before that button took them to the item open now. */
  function wasAt() {
    const { t, items, open } = cur!, f = camefrom.get(t.id), it = f && open && find(items, f.at) === open ? find(items, f.id) : null;
    return f && it ? { it, top: f.top } : null;
  }
  /** Whether the button names a turn now. It fades away after GO_MS in sight, and comes for the next message sent (the way
   *  back: when the turn's end is reached). One that needs the person stays. */
  function drawGo(to: ReaderItem | null): boolean {
    const b = wasAt(), it = b?.it ?? to, id = cur!.t.id;
    const key = !it ? "" : b ? `back ${id} ${camefrom.get(id)!.at}` : needsYou(it) ? "" : `there ${id} ${sentNo.get(id)}`;
    const gone = !!key && (spent.get(key) ?? 0) >= GO_MS + FADE_MS;
    if (key !== goKey) { goKey = key; goOver = false; go.classList.toggle("fades", !gone && (spent.get(key) ?? 0) >= GO_MS); }
    go.hidden = !it || gone;
    if (!it || gone) return false;
    if (key && !goClock) { let at = performance.now(); goClock = window.setInterval(() => { const now = performance.now(); goTick(Math.min(now - at, 1000)); at = now; }, 200); }
    const s = itemState(it), at = part(cur!.t) ? "a later turn" : `turn ${numberOf(it)}`, At = at[0].toUpperCase() + at.slice(1);
    go.dataset.go = b ? "back" : "there";
    const words = b ? (part(cur!.t) ? "Back to that turn" : `Back to ${at}`) : needsYou(it) ? `${At} needs you` : s === "running" ? `Answering in ${at}` : s === "waiting" ? `Waiting in ${at}` : s === "done" ? `Answered in ${at}` : `${At}: ${STATE_WORDS[s] ?? "sent"}`;
    if (go.textContent !== words) go.textContent = words;
    return true;
  }
  /** The button's time in sight: not while the page is in the background, nor while the pointer or the keyboard is on it. */
  function goTick(ms: number) {
    if (go.hidden || !goKey || !cur?.open) { clearInterval(goClock); goClock = 0; return; }
    if (document.hidden) return;
    let n = spent.get(goKey) ?? 0;
    if (goOver || go.matches(":focus-visible")) n = Math.min(n, GO_MS - 2000); else n += ms;
    spent.set(goKey, n);
    go.classList.toggle("fades", n >= GO_MS);
    // (the bar's count of unread ones has its turn too, from now on)
    if (n >= GO_MS + FADE_MS) drawBar(cur.open, stateOf(cur.t));
  }

  /** Only its latest turns are here. */
  const part = (t: Thread) => !!d.before?.(t);
  /** What a count of unread ones is of, in words, where those before these may have some, too; "": of the whole chat. */
  const ofPart = (t: Thread, items: ReaderItem[], st: ReaderState) => (part(t) && !allUnreadHere(items, st) ? ` in the latest ${items.length === 1 ? "turn" : `${items.length} turns`}` : "");
  function countBadge(n: number, high: number, of: string) {
    const b = bTurns.querySelector<HTMLElement>(".rd-n")!;
    b.hidden = !n;
    b.textContent = n > 99 ? "99+" : high ? `${n}!` : String(n);
    bTurns.title = n ? `One row per turn: ${unreadWords(n, high)}${of}` : "One row per turn, unread ones in bold: open one to read it (j/k to move, Esc back)";
  }
  const unreadWords = (n: number, high: number) => (n ? `${n} unread${high ? `, ${high} high` : ""}` : "No unread");

  /** Its chips: needs you (always high), else "high", its state; "low" only in the bar (a low row is muted). */
  function chip(it: ReaderItem, inBar = false): string {
    if (needsYou(it)) return `<span class="rl-chip needs">needs you</span>`;
    const s = itemState(it);
    const w = STATE_WORDS[s], p = itemPriority(it);
    return (p === "high" ? `<span class="rl-chip high">high</span>` : "") + (w ? `<span class="rl-chip ${s === "running" ? "running" : s === "error" || s === "rejected" ? "error" : ""}">${w}</span>` : "") + (p === "low" && inBar ? `<span class="rl-chip low">low</span>` : "");
  }

  function drawBar(it: ReaderItem, st: ReaderState) {
    const vis = cur!.vis, k = vis.indexOf(it);
    (bar.querySelector(".rb-pos") as HTMLElement).innerHTML = `<span class="rb-t">Turn </span>${k + 1} of ${part(cur!.t) ? `<span class="rb-t">the </span>latest ` : ""}${vis.length}`;
    (bar.querySelector(".rb-state") as HTMLElement).innerHTML = chip(it, true);
    (bar.querySelector(".rb-prev") as HTMLButtonElement).disabled = k <= 0;
    (bar.querySelector(".rb-next") as HTMLButtonElement).disabled = k >= vis.length - 1;
    const star = bar.querySelector<HTMLButtonElement>(".rb-star")!, on = isStarred(it, st);
    star.classList.toggle("on", on);
    star.innerHTML = `<span class="rb-s">${on ? "★" : "☆"}</span><span class="rb-w"> ${on ? "Starred" : "Star"}</span>`;
    star.setAttribute("aria-pressed", String(on));
    const un = bar.querySelector<HTMLButtonElement>(".rb-unreadn")!;
    const to = answering(st);
    const named = drawGo(to);
    // (the one that button names is said there)
    const others = vis.filter((x) => x !== it && !(named && x === to) && !isRead(x, st)), oh = others.filter(isHigh).length;
    un.hidden = !others.length;
    un.innerHTML = `${others.length}<span class="rb-w">${unreadWords(others.length, oh).slice(String(others.length).length)}${ofPart(cur!.t, cur!.items, st)}</span>`;
  }

  function drawList(t: Thread, vis: ReaderItem[], st: ReaderState, unread: ReaderItem[], high: number) {
    const first = listOf !== t.id;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < rowH;
    if (first) { listOf = t.id; rowsSig = ""; listScroll = selected.has(t.id) ? "sel" : "end"; }
    const more = d.before?.(t) ?? null, bf = list.querySelector<HTMLElement>(".rl-before")!;
    bf.hidden = !more;
    if (more) {
      bf.querySelector("span")!.textContent = loading.has(t.id) ? "Loading earlier turns…" : "Earlier turns aren't loaded.";
      for (const b of bf.querySelectorAll("button")) b.disabled = loading.has(t.id);
    }
    (list.querySelector(".rl-count") as HTMLElement).textContent = `${more ? "Latest " : ""}${vis.length} turn${vis.length === 1 ? "" : "s"}`;
    const of = ofPart(t, cur!.items, st);
    (list.querySelector(".rl-count") as HTMLElement).hidden = !!of && !highOnly;
    // (those in the list: with High only, no others)
    const ub = list.querySelector<HTMLButtonElement>(".rl-unread")!, here = highOnly ? high : unread.length;
    ub.textContent = unreadWords(here, high) + of;
    ub.title = high ? "Go to the first unread high-priority turn (u)" : "Go to the first unread turn (u)";
    ub.disabled = !here;
    (list.querySelector(".rl-allread") as HTMLButtonElement).disabled = !unread.length;
    (list.querySelector(".rl-hi") as HTMLInputElement).checked = highOnly;
    (list.querySelector(".rl-dflt") as HTMLInputElement).checked = turnsDefault();
    menuB.textContent = highOnly ? "High ⋯" : "⋯";
    menuB.setAttribute("aria-label", highOnly ? "More (High only is on)" : "More");
    (list.querySelector(".rl-none") as HTMLElement).hidden = vis.length > 0;
    const was = rowH, at = (list.scrollTop - rowsTop()) / was;
    rowH = measured();
    list.style.setProperty("--rl-row", `${rowH}px`);
    const h = vis.length * rowH;
    if (body.style.height !== `${h}px`) body.style.height = `${h}px`;
    // (the window turned, or made narrow: the row that was at the top stays there)
    if (rowH !== was && !first && at > 0) list.scrollTop = rowsTop() + at * rowH;
    const toEnd = listScroll === "end" || (!first && atEnd && !listScroll);
    if (toEnd) { list.scrollTop = list.scrollHeight; listScroll = null; }
    else if (listScroll === "sel") { const k = vis.findIndex((it) => it.id === selected.get(t.id)); listScroll = null; if (k >= 0) scrollRow(k); else list.scrollTop = list.scrollHeight; }
    if (list.clientHeight || toEnd) ends = toEnd || nearEnd();
    rows(t, vis, st);
  }
  const nearEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight < rowH / 2;
  /** A phone's row: nothing stands before the subject, and the star's room is beside the small line alone. */
  const phoneRow = (o: { title: string; second: string; unread: boolean; foot: string; star: string }) =>
    `<div class="rl-text"><div class="rl-start">${o.unread ? `<span class="rl-dot" role="img" aria-label="unread"></span>` : ""}${o.title}</div><div class="rl-reply">${o.second}</div></div><div class="rl-foot">${o.foot}</div>${o.star}`;
  function measured(): number {
    if (!phone.matches) return ROW;
    const row = el("div", { className: "rl-row unread" });
    row.style.cssText = "height: auto; visibility: hidden; --rl-foot: auto";
    row.innerHTML = phoneRow({ title: "x<br>x", second: "", unread: true, foot: `<span class="rl-chip high">high</span><span class="rl-time">x</span>`, star: "" });
    list.append(row);
    const foot = Math.max(30, (row.querySelector(".rl-foot") as HTMLElement).offsetHeight + 4), two = (row.querySelector(".rl-start") as HTMLElement).getBoundingClientRect().height;
    row.remove();
    // (not drawn just now, behind something else: as it was)
    if (!two) return rowH;
    // (large type: a third line, for about as many words)
    const lines = two > 48 ? 3 : 2;
    list.style.setProperty("--rl-lines", String(lines));
    list.style.setProperty("--rl-foot", `${foot}px`);
    return Math.ceil(7 + (two / 2) * lines + foot + 1);
  }
  /** the chats whose earlier turns are on their way */
  const loading = new Set<string>();
  for (const [cls, all] of [[".rl-more", false], [".rl-all", true]] as const) list.querySelector<HTMLButtonElement>(cls)!.onclick = () => {
    const t = cur?.t, more = t && d.before?.(t), end = list.scrollHeight - list.scrollTop;
    if (!t || !more || loading.has(t.id)) return;
    loading.add(t.id);
    redraw();
    // (the rows in view stay where they are)
    void more(all).finally(() => { loading.delete(t.id); redraw(); if (cur?.t.id === t.id && !cur.open) { list.scrollTop = list.scrollHeight - end; redraw(); } });
  };
  /** Where the rows begin in what the list scrolls. */
  const rowsTop = () => body.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientTop + list.scrollTop;
  function scrollRow(k: number) {
    const head = (list.querySelector(".rl-head") as HTMLElement).offsetHeight;
    const top = rowsTop() + k * rowH, bot = top + rowH;
    if (top - head < list.scrollTop) list.scrollTop = top - head - 4;
    else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight + 4;
  }
  /** The rows in view (and a few around them): only those are in the page. Every word in them is the chat's text,
   *  escaped; the classes are from fixed sets. */
  function rows(t: Thread, vis: ReaderItem[], st: ReaderState) {
    const top = Math.max(0, list.scrollTop - rowsTop());
    const a = Math.max(0, Math.floor(top / rowH) - OVERSCAN), b = Math.min(vis.length, Math.ceil((top + (list.clientHeight || 800)) / rowH) + OVERSCAN);
    // (numbered from the chat's first turn, and not at all while that isn't here)
    const sel = selected.get(t.id), counted = !part(t);
    const now = Date.now();
    const html: string[] = [];
    for (let k = a; k < b; k++) {
      const it = vis[k];
      const read = isRead(it, st), needs = needsYou(it), star = isStarred(it, st), pri = itemPriority(it), subject = itemMeta(it).subject;
      const o = origin(it), reply = replyOrState(it);
      const ms = itemDuration(it, now), n = itemTokens(it);
      const stats = [it.turns.length ? dur(ms) : "", n ? `${tok(n)} tokens` : ""].filter(Boolean).join(" · ");
      const startT = startLine(it) || (o === "agent" ? "On its own" : "");
      // (the agent's subject: the row's title, what started it under it, or the error it ended with, having said nothing;
      //  without one, what started it, and the reply)
      const title = subject || startT, second = subject && (itemState(it) !== "error" || replyLine(it)) ? startT : reply;
      const row = `<div class="rl-row${read ? "" : " unread"}${it.id === sel ? " sel" : ""}${needs ? " needs" : ""} ${pri}" role="option" aria-selected="${it.id === sel}" data-k="${k}" data-id="${esc(it.id)}" style="top:${k * rowH}px">`;
      const starB = `<button type="button" class="rl-star${star ? " on" : ""}" tabindex="-1" aria-pressed="${star}" title="${star ? "Unstar" : "Star"} (s)">${star ? "★" : "☆"}</button>`;
      if (phone.matches) {
        // (who started it only where it wasn't the agent; the tokens are in the turn itself)
        const asked = startLine(it), name = subject || asked || reply, under = subject ? (itemState(it) !== "error" || replyLine(it) ? asked : "") || reply : reply;
        const at = [o === "agent" ? "" : originLabel(it), when(it.time), it.turns.length ? dur(ms) : ""].filter(Boolean).join(" · ");
        html.push(row + phoneRow({ title: esc(name), second: under === name ? "" : esc(under), unread: !read, foot: `${chip(it)}<span class="rl-time" title="${esc(it.time ? new Date(it.time).toLocaleString() : "")}">${esc(at)}</span>`, star: starB }) + `</div>`);
        continue;
      }
      html.push(row +
        `<span class="rl-num" style="min-width:${String(vis.length).length}ch">${counted ? k + 1 : ""}</span>` +
        `<span class="rl-dot"${read ? "" : ` aria-label="unread"`}></span>` +
        `<div class="rl-main"><div class="rl-l1"><span class="rl-who k-${o}">${esc(originLabel(it))}</span><span class="rl-start${subject ? " subj" : ""}">${esc(title)}</span></div>` +
        `<div class="rl-l2">${chip(it)}<span class="rl-reply">${esc(second)}</span></div></div>` +
        `<div class="rl-meta"><span class="rl-time" title="${esc(it.time ? new Date(it.time).toLocaleString() : "")}">${esc(when(it.time))}</span><span class="rl-stats">${esc(stats)}</span></div>` +
        starB + `</div>`);
    }
    const sig = `${a}:${b}:${html.join("")}`;
    if (sig === rowsSig) return;
    rowsSig = sig;
    body.innerHTML = html.join("");
  }

  // ---- acts
  function redraw() { rowsSig = ""; d.redraw(); }
  /** An item opened, its log scrolled to its top or end (`how` null: left where it is, for the caller to scroll). */
  function openItem(it: ReaderItem | undefined, how: "top" | "end" | number | null = "top", focus = true) {
    if (!it || !cur) return;
    menu(false);
    camefrom.delete(cur.t.id);
    opened.set(cur.t.id, it.id);
    selected.set(cur.t.id, it.id);
    pendingScroll = how;
    d.going?.();
    redraw();
    if (focus) { if (!log.hasAttribute("tabindex")) log.tabIndex = -1; log.focus({ preventScroll: true }); }
  }
  function back(focus = true) {
    if (!cur) return;
    const id = opened.get(cur.t.id);
    opened.delete(cur.t.id);
    if (id) selected.set(cur.t.id, id);
    listOf = ""; // (scrolled to the row just read)
    redraw();
    if (focus) list.focus({ preventScroll: true });
  }
  function step(dir: 1 | -1) {
    if (!cur) return;
    const vis = cur.vis;
    if (cur.open) { const k = findItem(vis, vis.indexOf(cur.open), dir); if (k !== undefined) openItem(vis[k]); return; }
    const sel = selected.get(cur.t.id), at = vis.findIndex((it) => it.id === sel);
    const k = at < 0 ? (dir === 1 ? 0 : vis.length - 1) : findItem(vis, at, dir);
    if (k === undefined || !vis[k]) return;
    selected.set(cur.t.id, vis[k].id);
    rowsSig = "";
    scrollRow(k);
    rows(cur.t, vis, stateOf(cur.t));
    // (the keys are the list's from here, wherever the focus was (the Turns button just pressed): Enter opens the row)
    list.focus({ preventScroll: true });
  }
  function nextUnread() {
    if (!cur) return;
    const st = stateOf(cur.t), vis = cur.vis;
    const unread = (it: ReaderItem) => !isRead(it, st) && it !== cur!.open, high = (it: ReaderItem) => unread(it) && isHigh(it);
    const from = cur.open ? vis.indexOf(cur.open) : -1;
    // (an unread high one first, then any unread one: each after the open one, then from the top)
    const k = findItem(vis, from, 1, high) ?? findItem(vis, -1, 1, high) ?? findItem(vis, from, 1, unread) ?? findItem(vis, -1, 1, unread);
    if (k !== undefined) openItem(vis[k]);
  }
  function firstUnread() {
    if (!cur) return;
    const st = stateOf(cur.t);
    // (the first unread high one, else the first unread one)
    let k = cur.vis.findIndex((it) => !isRead(it, st) && isHigh(it));
    if (k < 0) k = cur.vis.findIndex((it) => !isRead(it, st));
    if (k < 0) return;
    selected.set(cur.t.id, cur.vis[k].id);
    rowsSig = "";
    scrollRow(k);
    rows(cur.t, cur.vis, st);
    list.focus({ preventScroll: true });
  }
  function act(what: "unread" | "star", it: ReaderItem | null = cur?.open ?? null) {
    if (!cur || !it) return;
    const t = cur.t, st = stateOf(t);
    if (what === "star") { setState(t, setStarred(it, !isStarred(it, st), st)); redraw(); return; }
    setState(t, markUnread(it, st));
    if (cur.open === it) back(); else redraw();
  }
  function setView(v: "turns" | "log") {
    const t = d.thread();
    if (!t) return;
    const st = stateOf(t);
    if (view(t) === v && st.v === v) return;
    setState(t, { ...st, v });
    listOf = ""; rowsSig = "";
    d.going?.();
    d.redraw();
    if (v === "log") queueMicrotask(() => { log.scrollTop = log.scrollHeight; });
  }

  // (pressed with the mouse or a finger, the keyboard stays where it was)
  go.addEventListener("mousedown", (e) => e.preventDefault());
  // (moved over it, not only there as it came under the pointer)
  go.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") goOver = true; });
  go.addEventListener("pointerleave", () => { goOver = false; });
  // (the end of the turn gone to is reached: the way back once more)
  let goEnd = true;
  log.addEventListener("scroll", () => {
    const end = log.scrollHeight - log.clientHeight - log.scrollTop < 40, came = end && !goEnd;
    goEnd = end;
    if (came && cur?.open && wasAt() && goKey) { spent.delete(goKey); go.classList.remove("fades"); drawBar(cur.open, stateOf(cur.t)); }
  }, { passive: true });
  go.onclick = () => {
    goOver = false;
    if (!cur?.open) return;
    const { t, open } = cur, b = wasAt(), focus = document.activeElement === go;
    if (b) return openItem(b.it, b.top, focus);
    const it = answering(stateOf(t)), top = log.scrollTop;
    if (!it) return;
    if (!cur.vis.includes(it)) highOnly = false;
    openItem(it, "end", focus);
    camefrom.set(t.id, { at: it.id, id: open.id, top });
    spent.delete(`back ${t.id} ${it.id}`);
    drawGo(null);
  };
  bTurns.onclick = () => setView("turns");
  bLog.onclick = () => setView("log");
  bar.querySelector<HTMLButtonElement>(".rb-back")!.onclick = () => back();
  bar.querySelector<HTMLButtonElement>(".rb-prev")!.onclick = () => step(-1);
  bar.querySelector<HTMLButtonElement>(".rb-next")!.onclick = () => step(1);
  bar.querySelector<HTMLButtonElement>(".rb-star")!.onclick = () => act("star");
  bar.querySelector<HTMLButtonElement>(".rb-mark")!.onclick = () => act("unread");
  bar.querySelector<HTMLButtonElement>(".rb-unreadn")!.onclick = () => nextUnread();
  list.querySelector<HTMLButtonElement>(".rl-unread")!.onclick = () => firstUnread();
  list.querySelector<HTMLButtonElement>(".rl-allread")!.onclick = () => { if (!cur) return; setState(cur.t, markAllRead(cur.items, stateOf(cur.t))); redraw(); };
  list.querySelector<HTMLInputElement>(".rl-hi")!.onchange = (e) => { highOnly = (e.target as HTMLInputElement).checked; listOf = ""; redraw(); };
  list.querySelector<HTMLInputElement>(".rl-dflt")!.onchange = (e) => {
    try { if ((e.target as HTMLInputElement).checked) localStorage.setItem(TURNS_DEFAULT_KEY, "1"); else localStorage.removeItem(TURNS_DEFAULT_KEY); } catch {}
  };
  // (a phone's menu in the list's head, with what stands beside the unread ones on a computer)
  const menu = (on: boolean) => { head.classList.toggle("open", on); menuB.setAttribute("aria-expanded", String(on)); };
  menuB.onclick = () => menu(!head.classList.contains("open"));
  // (a press beside it shuts it, and opens no turn)
  let shuts = false;
  document.addEventListener("pointerdown", (e) => { shuts = head.classList.contains("open") && !(e.target as Element).closest?.(".rl-rest, .rl-menu"); if (shuts) menu(false); }, true);
  head.addEventListener("click", (e) => { if ((e.target as Element).closest(".rl-allread")) menu(false); });
  head.addEventListener("change", () => menu(false));
  head.addEventListener("keydown", (e) => { if (e.key === "Escape" && head.classList.contains("open")) { e.preventDefault(); e.stopPropagation(); menu(false); menuB.focus(); } });
  phone.addEventListener("change", () => { menu(false); if (cur && !cur.open) redraw(); });
  list.querySelector<HTMLButtonElement>(".rl-showall")!.onclick = () => { highOnly = false; listOf = ""; redraw(); };
  body.addEventListener("click", (e) => {
    if (shuts) { shuts = false; return; }
    const row = (e.target as Element).closest<HTMLElement>(".rl-row");
    if (!row || !cur) return;
    const it = cur.vis[Number(row.dataset.k)];
    if (!it) return;
    if ((e.target as Element).closest(".rl-star")) { e.stopPropagation(); act("star", it); return; }
    openItem(it);
  });
  let scrollFrame = 0;
  // (on a phone: the keyboard, or the list come into sight after it was drawn behind something else)
  new ResizeObserver(() => {
    if (!cur || cur.open || !phone.matches || !list.clientHeight) return;
    const end = ends;
    if (measured() !== rowH) redraw();
    if (end) list.scrollTop = list.scrollHeight;
  }).observe(list);
  list.addEventListener("scroll", () => {
    ends = nearEnd();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (cur && !cur.open) rows(cur.t, cur.vis, stateOf(cur.t)); });
  }, { passive: true });
  // (shown again: what's open is read now)
  document.addEventListener("visibilitychange", () => { if (!document.hidden && cur?.open) d.redraw(); });

  // ---- keys: only where nothing else takes them
  document.addEventListener("keydown", (e) => {
    if (!cur || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && target !== document.body && !target.closest("#reader-list, #reader-bar, #log, .top")) return;
    if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], dialog, .composer, #artifacts, details > summary:focus")) return;
    if (document.querySelector("dialog[open], .tmenu")) return;
    const open = !!cur.open;
    let done = true;
    switch (e.key) {
      case "j": case "ArrowDown": step(1); break;
      case "k": case "ArrowUp": step(-1); break;
      case "Enter": case "o":
        // (Enter on a button or a link is that button's; o is no button's key)
        if (open || (e.key === "Enter" && target && target.closest("button:not(.rl-star), a"))) { done = false; break; }
        { const sel = selected.get(cur.t.id); const it = cur.vis.find((x) => x.id === sel); if (it) openItem(it); else done = false; }
        break;
      case "Escape": if (open) back(); else done = false; break;
      case "u": nextUnread(); break;
      case "m": if (open) act("unread"); else done = false; break;
      case "s": if (open) act("star"); else { const it = cur.vis.find((x) => x.id === selected.get(cur!.t.id)); if (it) act("star", it); else done = false; } break;
      default: done = false;
    }
    if (done) { e.preventDefault(); e.stopPropagation(); }
  });

  return {
    paint,
    /** Whether a chat is read in the Turns view. */
    turns: (t: Thread) => view(t) === "turns",
    /** The person sends a message from the composer: what the chat had before it, and what they read. null: it wasn't taken. */
    sending(text: string | null) {
      if (text === null) { sending.pop(); return; }
      const t = d.thread();
      if (!t || !text || view(t) !== "turns") return void sending.push({ chat: "", text: "", had: new Set(), open: undefined, follow: true });
      const items = readerItems(t), open = opened.get(t.id), it = open ? find(items, open) : null;
      // (the same words again: those from before didn't go)
      sending = [...sending.filter((x) => x.chat && (x.chat !== t.id || x.text !== text)), { chat: t.id, text, open, follow: !it || it === items.at(-1), had: new Set(t.entries.filter((e) => e.kind === "user").map((e) => messageKey(e.id))) }];
    },
    /** …and has sent it. True: they stay where they read, an older item, so the page isn't scrolled. */
    sent(): boolean {
      const t = d.thread(), s = sending.at(-1);
      if (!t || s?.chat !== t.id) return false;
      arrived(t, readerItems(t), stateOf(t));
      return !s.follow;
    },
    /** In the Turns view, the item holding an entry (a message's id or a turn's turn_id) opened, so the page draws it
     *  (find in the chat going to a hit, which it then scrolls to itself); without moving focus. False: the reader is off, or no item holds it. */
    reveal(entry: string): boolean {
      if (!cur) return false;
      const it = cur.items.find((x) => x.entries.some((e) => (e.kind === "turn" ? e.turn_id : e.id) === entry));
      if (!it || it === cur.open) return false;
      if (!cur.vis.includes(it)) highOnly = false;
      openItem(it, null, false);
      return true;
    },
    /** Tests: the open item's id in the chat shown, or null. */
    openId: () => { const t = d.thread(); return t ? opened.get(t.id) ?? null : null; },
  };
}
