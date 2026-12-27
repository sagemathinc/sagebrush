// The Agents page (web/agents/page.ts): drawing the chat.
import { render as markdown } from "../../markdown";
import { keepRemotePictures, loadRemotePicture } from "../../safe-html";
import { colorBlock } from "../code-color";
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { userNode as viewUserNode, turnNode as viewTurnNode, type Unsent } from "../../workspace/agent-chat/view";
import { untilLetGo } from "../../workspace/agent-chat/held-key";
import { renderComposerState } from "../../workspace/agent-chat/composer";
import { addressEnd } from "../../workspace/address-text";
import { entryUrl } from "../../workspace/entry-url";
import { turnMarkdown, userMarkdown } from "../../workspace/agent-chat/transcript";
import { goneHere, renderConn } from "./connection";
import { $, toast } from "./dom";
import { showDraft } from "./drafts";
import { chatHeld } from "./first-paint";
import { renderHeader } from "./header";
import { fileOpened, hooks } from "./hooks";
import { renderArtifacts } from "./pane";
import { atEnd, keepPlace, letGo, watchSize } from "./read-place";
import { answer } from "./send";
import { agentName, current, isRunning, queues, session } from "./session";
import { renderSidebar } from "./sidebar";
import { mdWanted } from "./md-composer";
import * as pictures from "./pictures";
import type { Shown } from "./pictures";
import { LINUX_PROTO, editor, hostAgents, pageAgent, setOpenArtifact, workspace } from "./state";
import { revealEntry } from "./search-turns";
import { uiNext } from "./ui-flag";
import { chatMacros, chatTex, chatTexts, typesetChat, type MathModule } from "../chat-macros";
import { retryTurn, retryableOf } from "./chat-polish";

// ---------------------------------------------------------------------------
// Rendering

let frame = 0;
export function schedule() {
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    renderAll();
  });
}

let mathModule: Promise<MathModule> | null = null;
/** The formulas' script: once it's there, what's drawn is typeset before the next frame. */
export const loadMath = () => (mathModule ??= (import(new URL("../sagebrush-math.js", import.meta.url).href) as Promise<MathModule>).then((m) => (mathHere = m)));
let mathHere: MathModule | null = null;
/** Math under el, typeset. `thread` (the next UI): a chat's own math, with the built-in macros and the ones defined in
 *  the chat's messages (chat-macros.ts), a definition itself rendering as nothing. */
export function typeset(el: Element, thread?: Thread) {
  if (thread && uiNext()) {
    typesetChat(loadMath, el, thread, () => (thread.id === current().id ? document.getElementById("log") : null)).catch(() => {});
    return;
  }
  if (!el.querySelector(".math[data-tex]")) return;
  // (at once if it's there: what's below has its place then)
  if (mathHere) return void mathHere.typeset(el);
  loadMath().then((m) => m.typeset(el)).catch(() => {});
}

let boxKey: string | null = null;
/** Math in the message box (`box`), typeset as it will be in the chat once sent: with the chat's macros and the ones the
 *  draft defines itself. `el`: the formula just drawn; null: the draft or the chat is another now. The box's other
 *  formulas are typeset again when what's defined has changed. */
export function typesetBox(box: () => Element | null, el: Element | null, draft: () => string) {
  if (!(el ?? box())?.querySelector(".math[data-tex]")) return;
  mathModule ??= import(new URL("../sagebrush-math.js", import.meta.url).href);
  mathModule.then((m) => {
    const macros = chatMacros([...chatTexts(current()), draft()], typeof m.defines === "function" ? m.defines : undefined);
    const key = JSON.stringify(macros), all = key !== boxKey && box();
    boxKey = key;
    if (all || el) m.typeset(all || el!, { macros, tex: (s) => chatTex(s, macros) });
    if (all && el && !all.contains(el)) m.typeset(el, { macros, tex: (s) => chatTex(s, macros) });
  }).catch(() => {});
}

// (a message's code blocks in colour, up to CODE_COLOR_MAX characters each: a longer one, re-rendered as it streams,
//  stays plain)
const CODE_COLOR_MAX = 64 * 1024;
export function md(src: string, o: { /** line breaks kept as written */ lines?: boolean; picture?: (src: string) => Shown | null } = {}): string {
  return markdown(src, { texParens: true, lines: !!o.lines, remote: "click", ...(uiNext() ? { verbatim: addressEnd } : {}), ...(o.picture ? { picture: o.picture } : {}), highlight: (code, lang) => (code.length <= CODE_COLOR_MAX ? colorBlock(code, lang) : null) });
}
/** …and a person's message, its lines as they wrote them. */
export const mdMine = (src: string) => md(src, { lines: true });
/** …one that's sent: with the pictures they attached, too. */
const said = (src: string) => md(src, { lines: true, ...(mdWanted() ? { picture: pictures.shown } : {}) });

/** A turn asks something still: whether it can be answered in this tab may change as another tab opens or goes. */
const asks = (t: Turn) => !t.outcome && !t.away && Object.values(t.attention).some((a) => a.state === "open");

// (a picture of another site in it is a button: a click loads it, wherever on the page it's drawn)
if (typeof document !== "undefined") document.addEventListener("click", loadRemotePicture, true);

let headerFor = "";
export function renderAll() {
  renderSidebar();
  renderThread();
  renderArtifacts();
  renderComposer();
  // (the prototype, and a page with its own agents (the next UI): each chat its own agent, so the header says the shown
  //  chat's. With the page's own agents: redrawn when the chat shown or its agent changes, not on each streamed piece
  //  of an answer, as a redraw replaces the popover's buttons and the settings line, and a click pressed on one while a
  //  redraw comes would be lost; what else changes the header draws it itself)
  if (LINUX_PROTO) renderHeader();
  else if (pageAgent) {
    const id = current().id, k = `${id}\n${pageAgent.label(id) ?? ""}`;
    if (k !== headerFor) { headerFor = k; renderHeader(); }
  }
}


// What's in the DOM, by entry, so a streaming turn re-renders alone.
const rendered = new Map<string, { node: HTMLElement; key: string }>();
let renderedThread = "", renderedPart = false;
/** The nodes of the chat drawn, by entry (its order is the chat's only by their place in the page), and which chat that is. */
export const renderedEntries = (): Map<string, HTMLElement> => new Map([...rendered].map(([k, r]) => [k, r.node] as const).sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)));
export const drawnChat = () => renderedThread;
/** Whether what's drawn of it is a part of the chat, far back (page/host-past.ts), in place of its live end. */
export const drawnPart = () => renderedPart;
/** The node drawn for an entry of the chat shown (a person's message by its id, a turn by its turn_id), if it's drawn. */
export const renderedNode = (id: string): HTMLElement | null => (renderedThread === current().id ? rendered.get(id)?.node ?? null : null);

/** The thread the log shows: the chat's, or what an addition draws in its place. */
export function drawnThread(): Thread {
  const t = current();
  for (const f of hooks.threadInstead) { const x = f(t); if (x) return x; }
  return t;
}

export function renderThread() {
  // (as the page starts: the first paint's stays until the chat can be drawn in one go)
  if (chatHeld()) return;
  const thread = drawnThread(), instead = thread !== current();
  const log = $("#log");
  const pressed = renderedThread === thread.id ? pressedOf() : null;
  // (another chat, or a part of this one in place of its live end, or that end again: each has its own place)
  if (renderedThread !== thread.id || renderedPart !== instead) keepPlace();
  if (renderedPart !== instead) letGo();
  renderedPart = instead;
  if (renderedThread !== thread.id) {
    for (const r of rendered.values()) r.node.remove();
    rendered.clear();
    renderedThread = thread.id;
  }
  $("#empty").hidden = thread.entries.length > 0;
  // (an addition's: a part of the chat, so nothing over it speaks of the whole)
  $("#log-tools").hidden = instead || thread.entries.length === 0;
  // (#1792: everything the chat has made, to open again, even with the pane closed)
  $("#all-arts-chat").hidden = !thread.artifacts.length;
  const nearEnd = !instead && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const seen = new Set<string>();
  let prev: HTMLElement | null = null;
  // (a steer shown inside the turn it went into isn't shown again on its own; that turn redraws when its tag changes)
  const inline = new Map<string, UserEntry>();
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer") { const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === p.id); if (u) inline.set(u.id, u); }
  // (what an addition shows instead of the whole chat: the Turns view's open turn, or nothing under its list)
  let shown: (UserEntry | Turn)[] | null = null;
  for (const f of hooks.threadEntries) if ((shown = f(thread))) break;
  const end = thread.entries.at(-1);
  later = end && shown?.length && !shown.includes(end) ? (end.kind === "turn" ? end.turn_id : end.id) : "";
  for (const entry of shown ?? thread.entries) {
    if (entry.kind === "user" && inline.has(entry.id)) continue;
    const eid = entry.kind === "user" ? entry.id : entry.turn_id;
    seen.add(eid);
    const steers = entry.kind === "turn" ? entry.parts.filter((p) => p.kind === "steer").map((p) => { const u = inline.get((p as { id: string }).id); return u ? `${u.receipt ?? ""}|${!!u.settled}` : ""; }) : [];
    // (the next UI: the Working line's live figures redraw the turn too; the classic one draws no model getting ready, so
    //  one never redraws it)
    const key = entry.kind === "user" ? `${entry.mode}|${entry.receipt ?? ""}|${!!entry.settled}|${!!entry.unsent}|${entry.unsent_why ?? ""}|${!!entry.steers}|${entry.doubt ? (hostAgents?.doubt(thread.id, entry.id)?.again ? 2 : 1) : 0}|${entry.mode === "queued" ? JSON.stringify([session.waitsFor(thread, entry), session.sendsTo(thread, entry), goneHere(thread), isRunning(thread)]) : ""}` : JSON.stringify([uiNext() ? entry.parts : entry.parts.filter((p) => p.kind !== "prep"), entry.tools, entry.attention, entry.state, entry.error, !!entry.away, asks(entry) && session.inOtherTab(thread, entry), steers, ...(uiNext() ? [entry.live ?? null, entry.usage ?? null, !!entry.retried, entry.outcome === "error" || entry.outcome === "interrupted" ? JSON.stringify(retryableOf(thread, entry)) : "", entry.cut ?? null, entry.outcome ? !!hostAgents?.dontGoOn(thread.id, entry) : false] : [])]);
    let r = rendered.get(eid), made = false;
    if (!r || r.key !== key) {
      made = true;
      // (its pictures from this browser's files or its host's: one not read yet is drawn once it is)
      const node = pictures.drawing(thread.id, eid, () => (entry.kind === "user" ? userNode(entry) : turnNode(thread, entry)), () => {
        const x = rendered.get(eid);
        if (x && renderedThread === thread.id && current().id === thread.id) { x.key = ""; renderThread(); }
      });
      for (const f of hooks.entryNode) f(node, thread, entry);
      if (r) { keepRemotePictures(r.node, node); r.node.replaceWith(node); }
      r = { node, key };
      rendered.set(eid, r);
    }
    // (each in its place: just after the entry before it, the first just after the log's own head; a node kept from
    //  before is moved there if it isn't. The Turns view draws one turn at a time in this log, so what it held (a later
    //  turn) can't be relied on to be where the chat puts it)
    const after: Element = prev ?? $("#empty");
    if (after.nextElementSibling !== r.node) after.after(r.node);
    if (made) { typeset(r.node, thread); watchSize(r.node); }
    prev = r.node;
  }
  let gone = false;
  for (const [k, r] of rendered) if (!seen.has(k)) (r.node.remove(), rendered.delete(k), (gone = true));
  // (the next UI: a message that went may have held the chat's definitions)
  if (gone && uiNext()) typeset(log, thread);
  // (nor is one of the chat's not shown now, in the Turns view, drawn: whether its definitions changed is asked anyway)
  else if (shown && uiNext()) typeset(document.createElement("i"), thread);
  if (nearEnd) scrollToEnd(false);
  // (what the chat holds, not what is drawn of it: the Turns view draws a turn at a time, and nothing came by that)
  const now = furthest(thread);
  toEnd(endOf === thread.id && now !== endAt);
  endOf = thread.id; endAt = now;
  for (const f of hooks.threadRender) f(thread);
  if (pressed && !pressed.button.isConnected) focusNext(pressed);
}

/** The button of a waiting message (Send, Remove) that has the focus, by its place in the message's row and the message. */
function pressedOf() {
  const button = document.activeElement, row = button?.closest<HTMLElement>("#log .user .att-actions");
  if (!button || !row) return null;
  const id = [...rendered].find(([, r]) => r.node.contains(row))?.[0];
  if (id === undefined) return null;
  const after = [...rendered].filter(([, r]) => button.compareDocumentPosition(r.node) & Node.DOCUMENT_POSITION_FOLLOWING).map(([k]) => k);
  return { button, ids: [id, ...after], at: [...row.children].indexOf(button) };
}
/** The focus after that button is gone with what it did: the same button of that message, if it still waits, else of the
 *  next one that does (never a turn's question, whose buttons look the same); with none, the message box. */
function focusNext({ ids, at }: { ids: string[]; at: number }) {
  // (that key, held down still, would send a draft in the message box)
  untilLetGo();
  const row = ids.map((x) => rendered.get(x)?.node.querySelector(".user .att-actions")).find((x) => x?.children.length);
  if (row) ((row.children[at] ?? row.children[0]) as HTMLElement).focus();
  else editor.focus();
}

/** The button over the message box back to the chat's end: there while the end is out of view, with a dot once
 *  something was added or changed (`came`) since the person left it. */
let endOf = "", endAt = "";
let later = ""; // (in the Turns view, at a turn that isn't the last: the chat's last entry, not drawn here)
const furthest = (t: Thread) => { const e = t.entries.at(-1); return JSON.stringify([t.applied_seq, t.entries.length, e?.kind === "turn" ? [e.state, e.parts.length, Object.keys(e.tools).length, (e.parts.at(-1) as { text?: string } | undefined)?.text?.length] : 0]); };
function toEnd(came = false) {
  const log = $("#log"), b = $("#to-end"), away = !!later || log.scrollHeight - log.scrollTop - log.clientHeight > 30;
  if (b.hidden === away) b.hidden = !away;
  b.classList.toggle("new", away && (came || (endOf === renderedThread && b.classList.contains("new"))));
  const say = b.classList.contains("new") ? "To the latest message (there is something new)" : "To the latest message";
  if (b.title !== say) { b.title = say; b.setAttribute("aria-label", say); }
}
export function mountToEnd() {
  const log = $("#log"), b = $("#to-end");
  log.addEventListener("scroll", () => toEnd(), { passive: true });
  new ResizeObserver(() => toEnd()).observe(log);
  // (a part of a message opened or shut, a picture come: the end moved, without a scroll)
  for (const t of ["toggle", "load"]) log.addEventListener(t, () => toEnd(), true);
  // (pressed with the mouse or a finger, the keyboard stays where it was; pressed by a key, it goes to the message box)
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.onclick = () => {
    if (later) revealEntry(later);
    const log = $("#log"), go = () => { scrollToEnd(true); toEnd(); return log.scrollTop; };
    // (the key held down still isn't the message box's; and the box, written in, may take more room: to the end again,
    //  unless the person has scrolled meanwhile)
    if (document.activeElement === b) {
      untilLetGo(); editor.focus();
      let at = go();
      const again = () => { if (log.scrollTop >= at) at = go(); };
      requestAnimationFrame(() => { again(); requestAnimationFrame(again); });
    }
    go();
  };
}

export function scrollToEnd(force: boolean) {
  const log = $("#log");
  if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 200) log.scrollTop = log.scrollHeight;
  if (force) atEnd();
}

/** What the person can do with a message of the chat shown that the page won't send by itself. */
function unsentOf(e: UserEntry): Unsent {
  if (e.doubt) return { doubt: hostAgents?.doubt(current().id, e.id) };
  if (e.mode !== "queued") return {};
  const t = current(), gone = (e.unsent || e.to?.here) && !isRunning(t) ? goneHere(t) : null, w = session.waitsFor(t, e), may = e.unsent || w?.free;
  if (gone) return { gone, remove: () => session.removeUnsent(t, e.id) };
  return { waitsFor: w?.agent, to: session.sendsTo(t, e), ...(may ? { send: () => void session.sendUnsent(t, e.id), remove: () => session.removeUnsent(t, e.id) } : {}) };
}
function userNode(e: UserEntry): HTMLElement {
  return e.marker ? viewUserNode(e, said) : withCopy(viewUserNode(e, said, unsentOf(e)), () => userMarkdown(e));
}

function turnNode(thread: Thread, turn: Turn): HTMLElement {
  const node = viewTurnNode(thread, turn, {
    answer: (att, approve, turnId, instance) => answer(thread, att, approve, turnId, instance),
    inOtherTab: (t) => session.inOtherTab(thread, t),
    openArtifact: (id) => {
      // (one of a part of the chat far back: a file the person opened beside the chat, till the chat has it itself)
      const a = thread !== current() ? thread.artifacts.find((x) => x.id === id) : undefined, now = current();
      if (a && !now.artifacts.some((x) => x.id === id)) now.artifacts.push({ ...a, turn_id: "" });
      setOpenArtifact(id); fileOpened(thread, id); renderArtifacts(); },
    // (the person's own words within it: their lines, and the pictures they attached. An agent's show none of these)
    md: (s: string) => md(s), said,
    ...(hostAgents?.label(thread.id) ? { place: `on ${hostAgents.label(thread.id)!.host}` } : {}),
    ...(hostAgents ? { dontGoOn: (t: Turn) => hostAgents!.dontGoOn(thread.id, t) } : {}),
    ...(uiNext() ? { next: true, retryable: (t: Turn) => retryableOf(thread, t), retry: (t: Turn, other: boolean) => void retryTurn(thread, t, other) } : {}),
  });
  // (a steer shown inside the turn keeps its own Copy, as it had as a message of its own)
  for (const el of node.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")) {
    const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === el.dataset.steer);
    if (u) withCopy(el, () => userMarkdown(u));
  }
  return withCopy(node, async () => turnMarkdown(thread, turn, { agent: agentName(), link: await fileLinks(thread) }));
}

// Copy, as Markdown (decided Nov 19 2026): one message (its Copy, shown on hover), or the whole chat (the header's Copy
// chat), the files the agent wrote as links to them on this site
function withCopy(node: HTMLElement, text: () => string | Promise<string>): HTMLElement {
  const b = document.createElement("button");
  b.className = "copy-msg";
  b.type = "button";
  b.textContent = "Copy";
  b.title = "Copy this message as Markdown";
  b.onclick = () => void copyText(text);
  node.append(b);
  return node;
}
export function copyText(text: () => string | Promise<string>, done = "Copied") {
  return Promise.resolve().then(text).then((t) => navigator.clipboard.writeText(t)).then(() => toast(done), () => toast("Couldn't copy"));
}
/** The files the chat's agent wrote: their addresses on this site, where the workspace has them. */
export async function fileLinks(thread: Thread): Promise<(path: string) => string | null> {
  const ws = workspace, links = new Map<string, string>();
  if (ws) for (const a of thread.artifacts) if (a.path && !a.location && !links.has(a.path)) {
    const e = await ws.stat(a.path).catch(() => null);
    const url = e && entryUrl(e);
    if (url) links.set(a.path, new URL(url, location.href).href);
  }
  return (path) => links.get(path) ?? null;
}

export function renderComposer() {
  showDraft();
  renderComposerState(isRunning(current()), queues.get(current().id)?.length ?? 0, session.isAway(current()), session.canSteer(current()));
  renderConn();
}

