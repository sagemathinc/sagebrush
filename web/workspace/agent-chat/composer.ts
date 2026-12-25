// The agents page's composer (web/agents): the message editor with its keys, the Send (Queue while a turn runs), Send
// now, Note and Stop buttons, and their labels. What sending does (the queues, interrupting a turn) stays in page.ts, passed in as hooks.
import { BlockEditor } from "../../board/blocks";
import type { UserEntry } from "./events";
import { mountSmartPaste, type SmartPaste } from "./smart-paste";
import { untilLetGo } from "./held-key";

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export interface ComposerHooks {
  submit(mode: UserEntry["mode"]): void;
  stop(): void;
  /** which turn Stop would stop now: a word that is another one once that turn has ended or another chat is shown */
  turn(): string;
  render(src: string): string;
  /** the text being written, highlighted (escaped HTML): Markdown's by default */
  highlight?(src: string): string;
  typeset(el: Element): void;
  /** After typing or a page assignment. The page handles persistence itself for assignments. */
  changed?(value: string, byPage: boolean): void;
  /** the next UI: a block of text pasted offers Markdown, a code block or its language guessed (smart-paste.ts) */
  smartPaste?: boolean;
}

// (whether the thread shown has a turn running, as last rendered: then the primary action steers it where its agent
//  takes steers, and queues otherwise; it never interrupts)
let running = false;
let steer = false;
// (a running turn of an agent that can't be steered: the primary action is Send now, which stops that turn and sends
//  (William, Dec 15: "make 'send now' the default, not 'queue'"); Queue is the menu's other row and Alt+Enter)
let nowFirst = false;
// (Stop's question while it is open, and which turn it is about)
let turnNow = () => "";
let asked: { turn: string; close(): void } | null = null;

/** The editor in #editor (Shift+Enter sends, or while a turn runs steers it (queues where the agent can't be steered);
 *  Alt+Enter queues; Ctrl/Cmd+Enter adds a note) and the buttons' wiring. Only Send now and Stop interrupt the agent.
 *  With `smartPaste`, a block of text pasted into it offers Markdown, a code block or its language guessed. */
export function mountComposer(h: ComposerHooks): BlockEditor {
  let paste: SmartPaste | null = null;
  const primary = () => h.submit(running ? (steer ? "steer" : nowFirst ? "sent" : "queued") : "sent");
  const editor = new BlockEditor("", {
    render: h.render,
    ...(h.highlight ? { highlight: h.highlight } : {}),
    typeset: h.typeset,
    placeholder: "Message Claude…",
    keepEmpty: true,
    onChange: (v) => { keysShown(v); paste?.changed(); h.changed?.(v, false); },
    onKey(e) {
      if (e.key !== "Enter") return false;
      if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) return (e.preventDefault(), primary(), true);
      if (e.altKey) return (e.preventDefault(), h.submit("queued"), true);
      if (e.ctrlKey || e.metaKey) return (e.preventDefault(), h.submit("note"), true);
      return false;
    },
  });
  $("#editor").append(editor.el);
  // (a block pasted: [Markdown] [Code block] [its language], over the composer; Ctrl/Cmd+Shift+V pastes plain, as ever)
  if (h.smartPaste) paste = mountSmartPaste(editor, $("#editor").closest<HTMLElement>(".composer") ?? $("#editor"));
  // (the keys row under the prompt shows once there's something to send, #1806: also when the page sets the text, a
  //  draft brought back or the box cleared after a send)
  const proto = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(editor), "value")!;
  Object.defineProperty(editor, "value", { get: () => proto.get!.call(editor), set: (v: string) => { paste?.dismiss(); proto.set!.call(editor, v); keysShown(v); h.changed?.(v, true); }, configurable: true });
  // (…and words it puts there beside what the person is writing)
  const beside = editor.putBeside;
  editor.putBeside = (v, at) => { if (!editor.field) { editor.value = v; return; } paste?.dismiss(); beside.call(editor, v, at); keysShown(v); h.changed?.(v, true); };
  keysShown(editor.value);
  $("#send").onclick = primary;
  // (beside Steer, the second button queues; beside Queue, it is Send now, which interrupts)
  // (the send mode's menu: Send now or Queue, Note, and the keys; it closes on a choice, Escape or a click outside)
  const menu = $("#send-menu"), mode = $("#send-mode");
  // (the entry the keyboard is on: one that goes as the turn ends, say, leaves it to the first there is)
  let at: HTMLElement | null = null;
  menu.addEventListener("focusin", (e) => { at = e.target as HTMLElement; });
  menu.addEventListener("focusout", (e) => { if (e.relatedTarget) at = null; });
  new MutationObserver(() => { const on = document.activeElement; if (!menu.hidden && at?.hidden && (on === at || on === document.body)) menu.querySelector<HTMLElement>("button:not([hidden])")?.focus(); }).observe(menu, { subtree: true, attributeFilter: ["hidden"] });
  // (closed with the keyboard in it: back on its button)
  const showMenu = (on: boolean) => { if (!on && menu.contains(document.activeElement)) { mode.focus(); untilLetGo(); } if (!on) at = null; menu.hidden = !on; mode.setAttribute("aria-expanded", String(on)); };
  // (opened with a key: its first entry has the focus, and ↑ and ↓ move, as in a chat's ⋯ menu)
  mode.onclick = (e) => { e.stopPropagation(); showMenu(menu.hidden); if (e.detail === 0 && document.activeElement === mode && !menu.hidden) menu.querySelector<HTMLElement>("button:not([hidden])")?.focus(); };
  menu.addEventListener("keydown", (e) => {
    // (the key that opened it, still held down, sends nothing)
    if (e.repeat && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const bs = [...menu.querySelectorAll<HTMLElement>("button:not([hidden])")], i = bs.indexOf(document.activeElement as HTMLElement);
    bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus();
  });
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target as Node)) showMenu(false); });
  // (first, and taken: an Escape that closes the menu doesn't also stop a running turn, as the status's popover does it)
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { e.preventDefault(); showMenu(false); } }, true);
  $("#send-now").onclick = () => { showMenu(false); h.submit(steer || nowFirst ? "queued" : "sent"); };
  $("#note").onclick = () => { showMenu(false); h.submit("note"); };
  $("#send-primary").onclick = () => { showMenu(false); primary(); };
  // (on a touch screen, Stop asks first: a tap meant for something near it, or a phone's stray touch, would end the
  //  turn for good. A mouse click and Escape stop at once)
  turnNow = h.turn;
  $("#stop").onclick = () => (coarse() ? confirmStop(h.stop) : h.stop());
  return editor;
}

/** How long after the question opens its Stop takes no press (ms): a double tap on Stop is still one stray tap. */
export const STOP_CONFIRM_MS = 400;
export const STOP_CONFIRM_TEXT = { ask: "Stop this turn?", stop: "Stop", keep: "Keep going" } as const;
const coarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Stop's question, over the composer: Stop, or Keep going (also a tap anywhere else, or Escape). It is about the turn
 *  running as it opens: it goes once that turn has ended or another chat is shown (renderComposerState), and its Stop
 *  never stops another turn. */
function confirmStop(stop: () => void) {
  asked?.close();
  const anchor = $("#stop"), turn = turnNow();
  const box = document.createElement("div");
  box.className = "stop-confirm";
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-label", STOP_CONFIRM_TEXT.ask);
  const q = document.createElement("span");
  q.textContent = STOP_CONFIRM_TEXT.ask;
  const button = (text: string, act: () => void) => Object.assign(document.createElement("button"), { type: "button", textContent: text, onclick: act });
  // (the focus the question took goes back to the Stop that opened it, unless the person has put it elsewhere)
  const close = () => {
    const had = box.contains(document.activeElement);
    box.remove();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", esc, true);
    asked = null;
    if (had && !anchor.hidden) anchor.focus();
  };
  const outside = (e: Event) => { if (!box.contains(e.target as Node)) close(); };
  // (first, and taken: the Escape that closes the question doesn't also stop the turn)
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  const keep = button(STOP_CONFIRM_TEXT.keep, close);
  const opened = performance.now();
  const yes = button(STOP_CONFIRM_TEXT.stop, () => { if (performance.now() - opened < STOP_CONFIRM_MS) return; close(); if (turnNow() === turn && !anchor.hidden) stop(); });
  yes.className = "danger";
  // (a key held down since before the question, or since its last button, answers nothing)
  box.addEventListener("keydown", (e) => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); });
  box.append(q, keep, yes);
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", esc, true);
  asked = { turn, close };
  $(".composer").append(box);
  keep.focus();
}

/** The buttons for the thread shown: Send; while a turn runs, Steer with Queue and Stop beside it where the agent takes
 *  steers (`canSteer`), else Queue with Send now and Stop; and how many are queued. `away`: the chat's last turn lost
 *  its agent's connection, and a message waits for that turn's end: the primary action queues, with no one to
 *  interrupt or stop (no Send now, no Stop). */
export function renderComposerState(busy: boolean, queued: number, away = false, canSteer = false) {
  running = busy || away;
  steer = busy && canSteer;
  nowFirst = busy && !canSteer && !away;
  $("#send").textContent = steer ? "Steer" : nowFirst ? "Send now" : busy || away ? "Queue" : "Send";
  $("#send-mode").textContent = $("#send").textContent!;
  $("#send").title = steer ? "Send to the running turn: the agent reads it at its next step (Shift+Enter)" : nowFirst ? "Stop the running turn and send this now (Shift+Enter; Alt+Enter queues it instead)" : busy ? "Send after the current turn (Shift+Enter)" : away ? "Send once the agent says how its last turn went (Shift+Enter)" : "Send (Shift+Enter)";
  $("#send-now").hidden = !busy;
  // (the menu's rows: the arrow button's action first, then the other way to send while a turn runs, then Note)
  $("#send-primary-t").textContent = $("#send").textContent!;
  $("#send-primary-d").textContent = steer ? "Send into the running turn: the agent reads it at its next step." : nowFirst ? "Stop the running turn and send this now." : busy ? "Send after the current turn." : away ? "Send once the agent says how its last turn went." : "Ask the agent.";
  $("#send-now-t").textContent = steer || nowFirst ? "Queue" : "Send now";
  $("#send-now-d").textContent = steer || nowFirst ? "Send after the current turn." : "Stop the running turn and send this now.";
  $("#stop").hidden = !busy;
  if (asked && (!busy || asked.turn !== turnNow())) asked.close();
  $("#keys").textContent = steer ? "steer" : nowFirst ? "send now" : busy || away ? "queue" : "send";
  $("#queued").textContent = queued ? `${queued} queued` : "";
}

/** The keys row under the prompt (Shift+Enter send · Alt+Enter queue · Ctrl+Enter note): shown only while the prompt
 *  has text; the buttons' tooltips say the same keys (#1806). */
function keysShown(v: string) {
  document.querySelector(".composer")?.classList.toggle("has-text", v.trim() !== "");
}

/** The chat's Stop, named after the agent (the notebook has a Stop of its own). */
export const stopLabel = (agent: string) => `Stop ${agent}`;
/** The Agents page's next UI (the prototype's): the button says just "Stop", and which agent it stops is in its
 *  tooltip (William, Dec 19: a long model name made it huge). */
export const stopTitle = (agent: string) => `Stop ${agent}`;
