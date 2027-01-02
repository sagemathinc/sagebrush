// The Agents page (web/agents/page.ts): drawing the chat.
import { render as markdown } from "../../markdown";
import { keepRemotePictures, loadRemotePicture } from "../../safe-html";
import { messageLinkHtml } from "../../workspace/message-link";
import { fileLinkHtml } from "../chips";
import { colorBlock } from "../code-color";
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { answeredSince, userNode as viewUserNode, turnNode as viewTurnNode, type Unsent } from "../../workspace/agent-chat/view";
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
import { agentName, current, interrupt, isRunning, queues, session } from "./session";
import { renderSidebar } from "./sidebar";
import { mdWanted } from "./md-composer";
import * as pictures from "./pictures";
import type { Shown } from "./pictures";
import { LINUX_PROTO, editor, hostAgents, linuxClaude, pageAgent, setOpenArtifact, workspace } from "./state";
import { revealEntry } from "./search-turns";
import { uiNext } from "./ui-flag";
import { chatMacros, chatTex, chatTexts, typesetChat, type MathModule } from "../chat-macros";
import { stoppedHere } from "./stopped";
import { otherKey, refusedNow, retryTurn, retryableOf, type Drawn } from "./chat-polish";
import { mountPhone, phoneTurn, stepTurn, wakeArrows } from "./phone";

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
/** The formulas' script, with their stylesheet and fonts, so that nothing moves once they're drawn: from then on what's
 *  drawn is typeset before the next frame. */
export const loadMath = () => (mathModule ??= (askFonts(), import(new URL("../sagebrush-math.js", import.meta.url).href) as Promise<MathModule>).then(async (m) => { await Promise.race([m.ready?.(), waited]); return (mathHere = m); }));
let enough = () => {};
const waited = new Promise<void>((r) => { enough = r; });
/** …waited for no longer: a chat is drawn in the place of its first paint now (page/first-paint.ts), its formulas with
 *  what has come of them, never their TeX. */
export const mathNow = () => enough();
/** …the stylesheet and the four fonts asked for with the script, not after it (math.ts waits for them; first-paint.js has
 *  asked already for a chat it draws) */
const askFonts = () => document.getElementById("sb-katex") ?? document.head.append(...["", "Main-Regular", "Math-Italic", "Size1-Regular", "Size2-Regular"].map((f) => Object.assign(document.createElement("link"), f ? { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "", href: new URL(`../katex/fonts/KaTeX_${f}.woff2`, import.meta.url).href } : { id: "sb-katex", rel: "stylesheet", href: new URL("../katex/katex.min.css", import.meta.url).href })));
let mathHere: MathModule | null = null;
/** Math under el, typeset. `thread` (the next UI): a chat's own math, with the built-in macros and the ones defined in
 *  the chat's messages (chat-macros.ts), a definition itself rendering as nothing. */
export function typeset(el: Element, thread?: Thread) {
  if (thread && uiNext()) {
    typesetChat(loadMath, el, thread, () => (thread.id === current().id ? document.getElementById("log") : null), () => hostAgents?.defines(thread.id) ?? []).catch(() => {});
    return;
  }
  if (!el.querySelector(".math[data-tex]")) return;
  // (at once if it's there: what's below has its place then)
  if (mathHere) return void mathHere.typeset(el, { still: true });
  loadMath().then((m) => m.typeset(el, { still: true })).catch(() => {});
}

let boxKey: string | null = null, boxLast: [box: () => Element | null, draft: () => string] | null = null;
/** …once more: what the chat defines has come. */
export const typesetBoxAgain = () => { if (boxLast) typesetBox(boxLast[0], null, boxLast[1]); };
/** Math in the message box (`box`), typeset as it will be in the chat once sent: with the chat's macros and the ones the
 *  draft defines itself. `el`: the formula just drawn; null: the draft or the chat is another now. The box's other
 *  formulas are typeset again when what's defined has changed. */
export function typesetBox(box: () => Element | null, el: Element | null, draft: () => string) {
  boxLast = [box, draft];
  if (!(el ?? box())?.querySelector(".math[data-tex]")) return;
  loadMath().then((m) => {
    const macros = chatMacros([...(hostAgents?.defines(current().id) ?? []), ...chatTexts(current()), draft()], typeof m.defines === "function" ? m.defines : undefined);
    const key = JSON.stringify(macros), all = key !== boxKey && box();
    boxKey = key;
    if (all || el) m.typeset(all || el!, { macros, tex: (s) => chatTex(s, macros) });
    if (all && el && !all.contains(el)) m.typeset(el, { macros, tex: (s) => chatTex(s, macros) });
  }).catch(() => {});
}

// (a message's code blocks in colour, up to CODE_COLOR_MAX characters each: a longer one, re-rendered as it streams,
//  stays plain)
const CODE_COLOR_MAX = 64 * 1024;
export function md(src: string, o: { /** line breaks kept as written */ lines?: boolean; /** a link to a message, or to a file: one the page goes to, or opens */ links?: boolean; picture?: (src: string) => Shown | null } = {}): string {
  return markdown(src, { texParens: true, lines: !!o.lines, remote: "click", ...(uiNext() ? { verbatim: addressEnd } : {}), ...(o.links ? { link: (href: string, text: string) => messageLinkHtml(href, text, location.origin + location.pathname) ?? fileLinkHtml(href, text) } : {}), ...(o.picture ? { picture: o.picture } : {}), highlight: (code, lang) => (code.length <= CODE_COLOR_MAX ? colorBlock(code, lang) : null) });
}
/** …and a person's message, its lines as they wrote them. */
export const mdMine = (src: string) => md(src, { lines: true });
/** …one that's sent: with the pictures they attached, too, and links to messages. */
const said = (src: string) => md(src, { lines: true, links: uiNext(), ...(mdWanted() ? { picture: pictures.shown } : {}) });

/** A turn asks something still: whether it can be answered in this tab may change as another tab opens or goes. */
const asks = (t: Turn) => !t.outcome && !t.away && Object.values(t.attention).some((a) => a.state === "open");

// (a picture of another site in it is a button: a click loads it, wherever on the page it's drawn)
if (typeof document !== "undefined") document.addEventListener("click", loadRemotePicture, true);

/** The same for what's said in a chat: a link to a message is one the page goes to (message-links.ts). */
export const chatMd = (src: string): string => md(src, { links: uiNext() });

// (the next UI: a press on a line that opens (a tool's row, steps, a thinking block) or on a button in a turn holds that
//  turn as it's drawn until the press is over: drawn again on each piece of an answer, or as the host says how it ended,
//  what was pressed would be gone or elsewhere by then, and nothing would come of it. As the chat list's rows, page/sidebar.ts.
//  A finger's click comes a little after it's up)
let pressedLine: Element | null = null, turnHeld = false;
if (typeof window !== "undefined" && uiNext()) {
  let by: number | "key" = "key", nth = 0;
  const press = (e: Event, how: typeof by) => { pressedLine = e.target instanceof Element ? e.target.closest("#log summary, #log [data-now], #log .turn button") : null; by = how; nth++; };
  const over = (was = pressedLine) => { if (was && pressedLine === was) pressedLine = null; if (turnHeld && !pressedLine) { turnHeld = false; renderThread(); } };
  // (this press only: the same button may be pressed again by then)
  const up = (ms = 0) => { const was = pressedLine, n = nth; if (was) setTimeout(() => over(n === nth ? was : null), ms); };
  addEventListener("pointerdown", (e) => { if (e.button === 0) press(e, e.pointerId); }, true);
  addEventListener("keydown", (e) => { if (e.key === " ") press(e, "key"); }, true);
  addEventListener("pointerup", (e) => { if (e.pointerId === by) up(e.pointerType === "touch" ? 400 : 0); }, true);
  addEventListener("pointercancel", (e) => { if (e.pointerId === by) up(); }, true);
  addEventListener("keyup", (e) => { if (by === "key" && e.key === " ") up(); }, true);
  addEventListener("click", (e) => {
    const b = pressedLine;
    if (!b || !(e.target instanceof Node) || !b.contains(e.target)) return;
    // (what only opens or folds something does so as it was drawn, and is drawn so after)
    if (!turnHeld || !b.matches("button:not([data-now], .code-more)")) return up();
    // (a button of a turn that's otherwise by now: the turn is drawn, and what counts is the button as it is there. Gone,
    //  or saying something else ("Send it to …" names another model once that was changed elsewhere): nothing is done. The
    //  click itself goes on to the one pressed: a button takes none but the person's own)
    const focus = document.activeElement === b, now = asDrawnNow(b, over);
    if (!now || now.disabled) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (focus) now?.focus({ preventScroll: true });
  }, true);
  addEventListener("blur", () => up()); // (the window's)
}
/** The button of a turn that is `b` once the turn is drawn as it is now (`draw`), if there's one that says the same, for the same. */
function asDrawnNow(b: Element, draw: () => void): HTMLButtonElement | null {
  const says = (x: Element) => JSON.stringify([x.textContent, (x as HTMLButtonElement).disabled, x.getAttribute("title"), x.getAttribute("aria-label"), Object.entries((x as HTMLElement).dataset).sort(), x.closest<HTMLElement>("[data-attention]")?.dataset.attention]);
  const same = (n: Element) => [...n.querySelectorAll("button")].filter((x) => says(x) === mine);
  const mine = says(b), chat = renderedThread, [id, r] = [...rendered].find(([, x]) => x.node.contains(b)) ?? [];
  const was = r ? same(r.node) : [];
  draw();
  const now = id && renderedThread === chat ? same(rendered.get(id)?.node ?? document.createElement("i")) : [];
  // (several that say the same, one of them come or gone: which is which isn't known)
  return now.length === was.length ? now[was.indexOf(b as HTMLButtonElement)] ?? null : null;
}
/** A turn's node in place of the one it was: the focus on a line that opens stays on it, or on the steps it's in now; on
 *  what the last line says, on that; on what opens a long code block, on that block's. */
function replaceTurn(was: HTMLElement, node: HTMLElement) {
  const at = document.activeElement, one = was.contains(at) ? ["[data-now]", "[data-stop-turn]"].find((s) => at!.matches(s)) : undefined, k = at?.matches("summary") && was.contains(at) ? (at.parentElement as HTMLElement).dataset.k : undefined, fold = at?.matches(".code-more") && was.contains(at) ? (at as HTMLElement).dataset.fold : undefined;
  was.replaceWith(node);
  if (fold !== undefined) [...node.querySelectorAll<HTMLElement>(".code-more")].find((b) => b.dataset.fold === fold)?.focus({ preventScroll: true });
  if (one) node.querySelector<HTMLElement>(one)?.focus({ preventScroll: true });
  if (k === undefined || !uiNext()) return;
  const det = [...node.querySelectorAll<HTMLElement>("details[data-k]")].find((d) => d.dataset.k === k);
  (det?.parentElement?.closest("details:not([open])") ?? det)?.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
}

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
const rendered = new Map<string, { node: HTMLElement; key: string; /** an empty box in its place: not drawn yet */ empty?: boolean }>();
let renderedThread = "", renderedPart = false;
/** The nodes of the chat drawn, by entry (its order is the chat's only by their place in the page), and which chat that is. */
export const renderedEntries = (): Map<string, HTMLElement> => new Map([...rendered].filter(([, r]) => !r.empty).map(([k, r]) => [k, r.node] as const).sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)));
export const drawnChat = () => renderedThread;
/** Whether what's drawn of it is a part of the chat, far back (page/host-past.ts), in place of its live end. */
export const drawnPart = () => renderedPart;
/** The node drawn for an entry of the chat shown (a person's message by its id, a turn by its turn_id), if it's drawn. */
export const renderedNode = (id: string): HTMLElement | null => { const r = renderedThread === current().id ? rendered.get(id) : undefined; return r && !r.empty ? r.node : null; };

// (the next UI: a long chat opens with its last messages only, so it's there at once; those before them are drawn while
//  the page has nothing else to do, a few at a time, what's being read staying where it is. Never a gap: what's there is
//  always everything from some message on. `left`: the entries before that, in order.
//  Where many would be drawn at once, as in a chat left far up and shown again there, only those near what's read are. The
//  others hold their place, as an empty box about as high, or as they were before they changed: `due`, drawn in the same
//  way, the nearest first, and at once as they come near what's in view)
const TAIL = 40;
const due = new Set<string>();
/** as many as this are drawn in one go before its last few: some hundredths of a second, and all of what comes after a short
 *  while without a connection */
const AT_ONCE = 150;
let left: (UserEntry | Turn)[] = [], filling = 0, scrolled = 0, put = -1, off = 0;
const idOf = (e: UserEntry | Turn) => (e.kind === "user" ? e.id : e.turn_id);
const isEmpty = (id: string) => renderedThread === current().id && !!rendered.get(id)?.empty;
/** Whether an entry of the chat shown isn't drawn yet, and is above what's in view. */
export const isAbove = (id: string): boolean => renderedThread === current().id && (left.some((e) => idOf(e) === id) || (isEmpty(id) && rendered.get(id)!.node.getBoundingClientRect().bottom <= $("#log").getBoundingClientRect().top));
/** An entry not drawn yet, drawn now, with a few around it; false: it was drawn, or isn't there. */
export function drawAbove(id: string): boolean {
  if (isEmpty(id)) {
    const all = current().entries.map(idOf), i = all.indexOf(id);
    drawDue(all.slice(Math.max(0, i - 10), i + 10));
    return true;
  }
  const k = renderedThread === current().id ? left.findIndex((e) => idOf(e) === id) : -1;
  if (k < 0) return false;
  drawFrom(k - 10);
  return true;
}
/** What's left from entry `from` of it on: the first of them drawn, the others in their places. */
function drawFrom(from: number) { drawMore((n) => n > from, (n) => n > Math.max(0, from) + TAIL); }
/** Draws entries of `left`, the last first, while `on` (given how many are left) says so; those `hold` says only hold
 *  their place for now. */
function drawMore(on: (n: number) => boolean, hold: (n: number) => boolean = () => false) {
  for (const f of hooks.drawsAbove) f();
  const thread = current(), log = $("#log"), first = $("#empty").nextElementSibling, y = first?.getBoundingClientRect().top ?? 0;
  if (renderedThread !== thread.id) { left = []; return; }
  const inline = inlineOf(thread);
  while (left.length && on(left.length)) { const h = hold(left.length), e = left.pop()!; if (h) emptyEntry(e, $("#empty")); else drawEntry(thread, e, inline, $("#empty")); }
  // (the browser keeps it there by itself, but for one that can't, or at the log's very top; to a part of a pixel, which
  //  many times over would be a few: `off`, made up for as it comes to one)
  const by = () => (first?.isConnected ? first.getBoundingClientRect().top - y + off : 0), d = by();
  if (Math.abs(d) > 0.5) log.scrollTop += d;
  off = by();
  put = log.scrollTop;
  for (const f of hooks.drewAbove) f();
  if (!left.length && !due.size) for (const f of hooks.threadRender) f(thread);
}
/** An entry's place, kept till it's drawn: about as high as it will be. */
function emptyEntry(entry: UserEntry | Turn, after: Element): HTMLElement {
  const eid = idOf(entry), node = document.createElement("div"), n = entry.kind === "user" ? entry.text.length : entry.parts.reduce((s, p) => s + ("text" in p && typeof p.text === "string" ? p.text.length : 40), 0);
  node.className = "not-yet"; node.style.height = `${60 + 24 * Math.min(100, Math.ceil(n / 90))}px`;
  rendered.set(eid, { node, key: "", empty: true });
  due.add(eid);
  after.after(node);
  return node;
}
/** Those of `ids` that are due, drawn, while `on` says so; what's being read stays where it is. */
function drawDue(ids: Iterable<string>, on = () => true) {
  const thread = current(), log = $("#log");
  if (renderedThread !== thread.id || renderedPart) return;
  const want = [...ids].filter((id) => due.has(id));
  if (!want.length) return;
  for (const f of hooks.drawsAbove) f();
  const r = log.getBoundingClientRect(), l = entriesDrawn(), f = firstInView(l, r.top);
  // (the first one in view that's drawn already, and isn't drawn anew here; none: the first in view, once it's drawn too)
  let i = f;
  while (i < l.length && l[i].getBoundingClientRect().top < r.bottom && (l[i].classList.contains("not-yet") || want.some((id) => rendered.get(id)?.node === l[i]))) i++;
  const seen = i < l.length && l[i].getBoundingClientRect().top < r.bottom ? l[i] : l[f], anew = want.find((id) => rendered.get(id)?.node === seen);
  const at = () => (anew === undefined ? seen : rendered.get(anew)?.node);
  const y = seen?.getBoundingClientRect().top ?? 0, inline = inlineOf(thread), by = new Map(thread.entries.map((e) => [idOf(e), e]));
  for (const id of want) {
    if (!on()) break;
    due.delete(id);
    const e = by.get(id), before = rendered.get(id)?.node.previousElementSibling;
    if (e && before) drawEntry(thread, e, inline, before);
  }
  const moved = () => { const x = at(); return x?.isConnected ? x.getBoundingClientRect().top - y + off : 0; }, d = moved();
  if (Math.abs(d) > 0.5) log.scrollTop += d;
  off = moved(); // (as in drawMore)
  put = log.scrollTop;
  for (const f of hooks.drewAbove) f();
  if (!left.length && !due.size) for (const f of hooks.threadRender) f(thread);
}
const entriesDrawn = () => { const l = [...$("#log").children]; return l.slice(l.indexOf($("#empty")) + 1); };
/** The first of `l`, in order down the chat, that ends below `top`. */
function firstInView(l: Element[], top: number): number {
  let a = 0, b = l.length;
  while (a < b) { const m = (a + b) >> 1; if (l[m].getBoundingClientRect().bottom > top) b = m; else a = m + 1; }
  return a;
}
/** What's due in view, or within a screen of it, drawn now. */
function drawNear() {
  const log = $("#log");
  // (one drawn may be lower than its box was: more comes into view)
  for (let k = 0; k < 5 && due.size && log.clientHeight; k++) {
    const r = log.getBoundingClientRect(), l = entriesDrawn(), ids = new Map([...due].map((id) => [rendered.get(id)?.node as Element | undefined, id])), near: string[] = [];
    for (let i = firstInView(l, r.top - r.height); i < l.length && l[i].getBoundingClientRect().top < r.bottom + r.height; i++) { const id = ids.get(l[i]); if (id !== undefined) near.push(id); }
    if (!near.length) return;
    drawDue(near);
  }
}
/** What's due, the nearest to what's in view first. */
function dueByNearness(): string[] {
  const l = entriesDrawn(), at = firstInView(l, $("#log").getBoundingClientRect().top), ids = new Map([...due].map((id) => [rendered.get(id)?.node as Element | undefined, id])), out: string[] = [];
  for (let i = 0; i < l.length && out.length < 200; i++) for (const x of i ? [l[at + i], l[at - i]] : [l[at]]) { const id = x && ids.get(x); if (id !== undefined) out.push(id); }
  return out;
}
function fillSoon() {
  if (filling || !(left.length || due.size)) return;
  // (not while something else is in the chat's place, where it can't be kept at what was being read)
  const away = !$("#log").clientHeight, idle = (f: (d?: IdleDeadline) => void) => (!away && typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 500 }) : window.setTimeout(() => f(), away ? 500 : 30));
  filling = idle((d) => {
    filling = 0;
    // (not under a scroll, unless it's about to reach what isn't drawn)
    if ($("#log").clientHeight && (performance.now() - scrolled > 150 || nearTop())) { const t0 = performance.now(), ms = Math.max(8, Math.min(24, d?.timeRemaining() ?? 0)); let one = false; /* (one each time, however slow: so it comes to an end) */ const on = () => !one ? (one = true) : performance.now() - t0 < ms; if (due.size && !(left.length && nearTop())) drawDue(dueByNearness(), on); else drawMore(on); }
    fillSoon();
  });
}
let homing = false;
const nearTop = () => { const log = $("#log"); return log.scrollTop < 2 * log.clientHeight; };
if (typeof window !== "undefined" && uiNext()) {
  hooks.start.push(() => $("#log").addEventListener("scroll", () => {
    // (not one of the page's own, as more is drawn above)
    if (Math.abs($("#log").scrollTop - put) < 1) return;
    off = 0;
    scrolled = performance.now();
    // (on its way to the very start, by the Home key: a height changed on the way would end it short of that)
    if (homing) { if ($("#log").scrollTop < 1) homing = false; return; }
    if (left.length && nearTop()) { const t0 = performance.now(); drawMore(() => performance.now() - t0 < 12); }
    drawNear();
  }, { passive: true }));
  // (to the chat's start: all of it is there first)
  addEventListener("keydown", (e) => {
    homing = false;
    if (!(e.key === "Home" || (e.metaKey && e.key === "ArrowUp")) || (e.target as Element).closest?.("input, textarea, [contenteditable]")) return;
    // (a chat of which only the end is here: its first messages, without what's between)
    if ($("#log").clientHeight && (e.target === document.body || $("#log").contains(e.target as Node)) && hooks.toStart.some((f) => f())) { e.preventDefault(); return; }
    toTop();
  }, true);
}

/** All of what the log shows is there, from its first message on: the first few drawn, the others in their places. */
export function toTop() {
  if (!left.length) return;
  drawFrom(0);
  homing = !!due.size;
  setTimeout(() => { if (homing) { homing = false; drawNear(); } }, 1000);
}

/** The thread the log shows: the chat's, or what an addition draws in its place. */
export function drawnThread(): Thread {
  const t = current();
  for (const f of hooks.threadInstead) { const x = f(t); if (x) return x; }
  return t;
}

/** The steers shown inside the turn they went into: not shown again on their own; that turn redraws when its tag changes. */
function inlineOf(thread: Thread): Map<string, UserEntry> {
  const steers = new Set<string>();
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer") steers.add(p.id);
  return new Map(steers.size ? thread.entries.flatMap((x) => (x.kind === "user" && steers.has(x.id) ? [[x.id, x] as const] : [])) : []);
}
const doubtKey = (d: Unsent["doubt"]) => (d?.going ? 3 : d?.again ? 2 : 1);
// Redraw when Go on disappears on clearing context. JSON alone drops the callback.
const buttonKey = (buttons: unknown) => JSON.stringify(buttons, (_k, v) => (typeof v === "function" ? 1 : v));
/** An entry's node, drawn if it isn't as it is now, and put just after `after`. */
function drawEntry(thread: Thread, entry: UserEntry | Turn, inline: Map<string, UserEntry>, after: Element): HTMLElement {
  const eid = idOf(entry);
  const steers = entry.kind === "turn" ? entry.parts.filter((p) => p.kind === "steer").map((p) => { const u = inline.get((p as { id: string }).id); return u ? `${u.receipt ?? ""}|${!!u.settled}` : ""; }) : [];
  // (the next UI: the Working line's live figures redraw the turn too; the classic one draws no model getting ready, so
  //  one never redraws it)
  const key = entry.kind === "user" ? `${entry.mode}|${entry.receipt_reason === "stopped" ? !!hostAgents?.mayResend(thread.id) : ""}|${entry.receipt ?? ""}|${!!entry.settled}|${!!entry.unsent}|${entry.unsent_why ?? ""}|${!!entry.steers}|${entry.doubt ? doubtKey(hostAgents?.doubt(thread.id, entry.id)) : 0}|${entry.mode === "queued" ? JSON.stringify([session.waitsFor(thread, entry), session.sendsTo(thread, entry), goneHere(thread), isRunning(thread), hostAgents?.waiting(thread.id, entry)?.off ?? null, hostAgents?.goesTo(thread.id) ?? null]) : ""}` : JSON.stringify([!!entry.above, uiNext() ? entry.parts : entry.parts.filter((p) => p.kind !== "prep"), entry.tools, entry.attention, entry.state, entry.error, !!entry.away, asks(entry) && session.inOtherTab(thread, entry), steers, ...(uiNext() ? [!entry.outcome && (hostAgents?.lost(thread.id) ?? null), entry.live ?? null, entry.usage ?? null, !!entry.retried, !!entry.error?.signIn && answeredSince(thread, entry), entry.outcome === "error" || entry.outcome === "interrupted" ? buttonKey(retryableOf(thread, entry)) : "", entry.cut ?? null, entry.outcome && entry.outcome !== "completed" ? buttonKey(endedOf(thread, entry)) : "", entry.outcome ? !!hostAgents?.dontGoOn(thread.id, entry) : false, ofItsKey(thread, entry)] : [])]);
  let r = rendered.get(eid), made = false;
  due.delete(eid);
  const held = !!r && r.key !== key && !!pressedLine && r.node.contains(pressedLine);
  if (held) turnHeld = true;
  if (!r || (r.key !== key && !held)) {
    made = true;
    // (its pictures from this browser's files or its host's: one not read yet is drawn once it is)
    const node = pictures.drawing(thread.id, eid, () => (entry.kind === "user" ? userNode(entry) : turnNode(thread, entry)), () => {
      const x = rendered.get(eid);
      if (x && renderedThread === thread.id && current().id === thread.id) { x.key = ""; renderThread(); }
    });
    for (const f of hooks.entryNode) f(node, thread, entry);
    if (r) { keepRemotePictures(r.node, node); replaceTurn(r.node, node); }
    r = { node, key };
    rendered.set(eid, r);
  }
  // (each in its place: just after the entry before it, the first just after the log's own head; a node kept from
  //  before is moved there if it isn't. The Turns view draws one turn at a time in this log, so what it held (a later
  //  turn) can't be relied on to be where the chat puts it)
  if (after.nextElementSibling !== r.node) after.after(r.node);
  if (made) { typeset(r.node, thread); watchSize(r.node); }
  return r.node;
}

/** One turn drawn again though nothing in it changed: what the person opened of it did. */
/** Whether the turn's model was refused its key, and is the chat's still: another key is offered under it. */
const ofItsKey = (thread: Thread, turn: Turn) => turn.error?.code === "key_refused" && (hostAgents?.has(thread.id) ? !!hostAgents.newKey(thread.id, turn) : refusedNow(thread.id, turn));
export function drawTurnAnew(id: string) { const r = rendered.get(id); if (r) r.key = ""; renderThread(); }
/** The chat's entries drawn again though nothing in them changed: something they're drawn by did (prices that came). */
export const drawAnew = () => { for (const r of rendered.values()) r.key = ""; renderThread(); };

/** A chat with nothing in it here says why, if its messages aren't here yet. */
export function sayUnread() {
  // (its messages just came: they're drawn in a moment, and nothing speaks of an empty chat till then)
  if (drawnThread().entries.length) $("#empty").hidden = true;
  const why = uiNext() && !drawnThread().entries.length ? hostAgents?.unread(current().id) ?? null : null, p = $("#empty-why"), words = why?.words ?? "";
  $("#empty").classList.toggle("unread", !!why);
  p.classList.toggle("soon", !!why?.soon);
  if (p.textContent !== words) p.textContent = words;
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
    left = []; off = 0; due.clear();
    renderedThread = thread.id;
  }
  $("#empty").hidden = thread.entries.length > 0;
  sayUnread();
  // (an addition's: a part of the chat, so nothing over it speaks of the whole)
  $("#log-tools").hidden = instead || thread.entries.length === 0;
  // (#1792: everything the chat has made, to open again, even with the pane closed)
  $("#all-arts-chat").hidden = !thread.artifacts.length;
  const nearEnd = !instead && inEnd(log), sameChat = keptOf === thread.id && !instead, top = log.scrollTop, bottom = top + log.clientHeight;
  if (!sameChat) keepRoom(log, 0);
  keptOf = instead ? "" : thread.id;
  const seen = new Set<string>();
  let prev: HTMLElement | null = null;
  const inline = inlineOf(thread);
  // (what an addition shows instead of the whole chat: the Turns view's open turn, or nothing under its list)
  let shown: (UserEntry | Turn)[] | null = null;
  for (const f of hooks.threadEntries) if ((shown = f(thread))) break;
  apart = !!shown;
  const end = thread.entries.at(-1);
  // On completion the files and thinking get their own rows. Follow a last reply that came with
  // the finish, but never scroll just to make room for those rows.
  // (an error or "Interrupted", with its Retry, is something new: followed to, as ever)
  const finishing = sameChat && nearEnd && end?.kind === "turn" && end.outcome === "completed" ? rendered.get(idOf(end))?.node : null;
  later = end && shown?.length && !shown.includes(end) ? (end.kind === "turn" ? end.turn_id : end.id) : "";
  const all = (shown ?? thread.entries).filter((e) => e.kind !== "user" || !inline.has(e.id));
  // (the first one drawn: as it was, or the chat's last few; a chat a little longer than that is drawn whole)
  let from = 0;
  if (uiNext() && !shown && !instead) {
    from = Math.max(0, all.length - TAIL);
    const was = all.findIndex((e) => rendered.has(idOf(e)));
    if (was >= 0) from = Math.min(from, was);
    if (from <= TAIL && !left.length) from = 0;
  }
  left = all.slice(0, from);
  // (its last few are always drawn; of those before them only so many at once, see `due`)
  let more = uiNext() && !shown && !instead ? AT_ONCE : Infinity;
  for (let i = from; i < all.length; i++) {
    const entry = all[i], id = idOf(entry), r = rendered.get(id), after: Element = prev ?? $("#empty");
    seen.add(id);
    if (more === Infinity || i >= all.length - TAIL) { prev = drawEntry(thread, entry, inline, after); continue; }
    if (more > 0 && !due.has(id)) { prev = drawEntry(thread, entry, inline, after); if (prev !== r?.node) more--; continue; }
    if (!r) { prev = emptyEntry(entry, after); continue; }
    if (after.nextElementSibling !== r.node) after.after(r.node);
    // (whether it changed is found as it's drawn)
    due.add(id);
    prev = r.node;
  }
  let gone = false;
  for (const [k, r] of rendered) if (!seen.has(k)) (r.node.remove(), rendered.delete(k), due.delete(k), (gone = true));
  // (the next UI: a message that went may have held the chat's definitions)
  if (gone && uiNext()) typeset(log, thread);
  // (nor is one of the chat's not shown now, in the Turns view, drawn: whether its definitions changed is asked anyway)
  else if (shown && uiNext()) typeset(document.createElement("i"), thread);
  // (short ones: enough of them for the chat to be read a while)
  if (left.length) { const log = $("#log"); while (left.length && log.scrollHeight < 3 * log.clientHeight) { const n = left.length - TAIL; drawMore((k) => k > n); } }
  // (what was drawn is less high than what was there: the words stay where they are, over the room it had, which what
  //  comes next takes. Not where most of what was in view is gone)
  if (sameChat && uiNext()) {
    const room = Math.ceil(bottom - (log.scrollHeight - kept));
    keepRoom(log, room > 0 && room < log.clientHeight / 2 ? room : 0);
    if (kept && !nearEnd && log.scrollTop < top) log.scrollTop = top;
  }
  if (finishing?.classList.contains("going") && prev && sameReply(finishing, prev)) {
    // A reloaded chat can still be held at the bottom while images and formulas settle.
    // Its resize observer mustn't undo the decision to stay here.
    letGo();
    endTop = { chat: "", top: 0, high: 0 };
  } else if (nearEnd) follow(); // (however much was added at once: a long message, a long part of a reply)
  drawNear();
  // (what the chat holds, not what is drawn of it: the Turns view draws a turn at a time, and nothing came by that)
  const now = furthest(thread);
  toEnd(endOf === thread.id && now !== endAt);
  endOf = thread.id; endAt = now;
  fillSoon();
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
  return { button, ids: [id, ...after], at: [...row.children].indexOf(button), words: button === row ? null : button.textContent };
}
/** The focus after that button is gone with what it did: the same button of that message, if it still waits, else of the
 *  next one that does (never a turn's question, whose buttons look the same); with none, the message box. Never
 *  one that takes a message away, for another one that was pressed (Send again goes while its computer is away, and Take back
 *  stays): then it waits on that message's row, for the next button there. */
function focusNext({ ids, at, words }: { ids: string[]; at: number; words: string | null }) {
  // (that key, held down still, would send a draft in the message box)
  untilLetGo();
  const row = ids.map((x) => rendered.get(x)?.node.querySelector(".user .att-actions")).find((x) => x?.children.length);
  // (by its words first: another button may have come before it)
  if (!row) return editor.focus();
  const b = [...row.children].find((b) => b.textContent === words) ?? row.children[at] ?? row.children[0];
  if (b.textContent === words || !/^(Take back|Remove)$/.test(b.textContent ?? "")) return (b as HTMLElement).focus();
  (row as HTMLElement).tabIndex = -1;
  (row as HTMLElement).focus();
}

function sameReply(before: HTMLElement, after: HTMLElement) {
  const a = before.querySelectorAll(":scope > .msg"), b = after.querySelectorAll(":scope > .msg");
  return a.length === b.length && a[a.length - 1]?.textContent === b[b.length - 1]?.textContent;
}

/** The button over the message box back to the chat's end: there while the end is out of view, with a dot once
 *  something was added or changed (`came`) since the person left it. */
let endOf = "", endAt = "";
let apart = false; // (a turn at a time is shown: the Turns view)
let later = ""; // (in the Turns view, at a turn that isn't the last: the chat's last entry, not drawn here)
const furthest = (t: Thread) => { const e = t.entries.at(-1); return JSON.stringify([t.applied_seq, t.entries.length, e?.kind === "turn" ? [e.state, e.parts.length, Object.keys(e.tools).length, (e.parts.at(-1) as { text?: string } | undefined)?.text?.length] : 0]); };
function toEnd(came = false) {
  const log = $("#log"), b = $("#to-end");
  if (atVery(log, log.scrollHeight - log.scrollTop - log.clientHeight)) noteEnd(log);
  // (on a phone, in an open turn, the two also go to the one before and the one after: page/phone.ts)
  const turn = phoneTurn(), below = log.scrollHeight - log.scrollTop - log.clientHeight > 30, away = turn ? below || turn.next : !!later || below;
  if (b.hidden === away) b.hidden = !away;
  // (the next UI; where a turn at a time is shown, on a phone alone)
  const up = $("#to-start"), off = turn ? !(log.scrollTop > 30 || turn.prev) : !away || !uiNext() || apart || !!later;
  if (up.hidden !== off) up.hidden = off;
  b.classList.toggle("new", away && (came || (endOf === renderedThread && b.classList.contains("new"))));
  const news = b.classList.contains("new") ? " (there is something new)" : "";
  for (const [x, say] of [[b, (turn ? (below ? "To the end of this turn" : "Next turn") : "To the latest message") + news], [up, turn ? (log.scrollTop > 30 ? "To the start of this turn" : "Previous turn") : "To the first message"]] as const) if (x.title !== say) { x.title = say; x.setAttribute("aria-label", say); }
  const at = b.parentElement!, no = document.getElementById("turn-at");
  // (at the turn's end there's room for them under its last line: there they stay)
  at.classList.toggle("stay", !!turn && !below);
  if (no && no.textContent !== (turn?.at ?? "")) no.textContent = turn?.at ?? "";
  if (came && away) wakeArrows();
}
export function mountToEnd() {
  mountPhone(() => toEnd());
  const log = $("#log"), b = $("#to-end");
  log.addEventListener("scroll", () => toEnd(), { passive: true });
  new ResizeObserver(() => toEnd()).observe(log);
  // (a part of a message opened or shut, a picture come: the end moved, without a scroll)
  for (const t of ["toggle", "load"]) log.addEventListener(t, () => toEnd(), true);
  // (pressed with the mouse or a finger, the keyboard stays where it was; pressed by a key, it goes to the message box)
  const up = $("#to-start");
  for (const x of [b, up]) x.addEventListener("mousedown", (e) => e.preventDefault());
  const step = (by: -1 | 1) => { const t = phoneTurn(); if (!t || (by < 0 ? log.scrollTop > 30 : log.scrollHeight - log.scrollTop - log.clientHeight > 30)) return false; stepTurn(by); wakeArrows(); return true; };
  up.onclick = () => { if (step(-1)) return; if (phoneTurn()) { log.scrollTop = 0; return; } if (!hooks.toStart.some((f) => f())) { toTop(); log.scrollTop = 0; } };
  b.onclick = () => {
    if (step(1)) return;
    if (phoneTurn()) { const l = $("#log"); l.scrollTop = l.scrollHeight; return; }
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

/** What may be left under a chat that is at its very end: the browser gives both heights as whole pixels, so with a part of a
 *  pixel in each the end is up to one away by its numbers. */
const ROUNDED = 1.01;
/** how tall the chat was as it was last drawn: what is under it may have grown since */
let tall = 0;
/** The chat is at its end: there, or what's in it has grown since it was put there. Not once the person has scrolled up,
 *  by however little: what they read stays where it is. */
export const inEnd = (log: HTMLElement) => { const under = log.scrollHeight - log.scrollTop - Math.max(log.clientHeight, tall); return atVery(log, under) || (under < 80 && endTop.chat === renderedThread && log.scrollTop >= endTop.top); };
/** how far it was scrolled as it was last at its end, and in which chat */
let endTop = { chat: "", top: 0, high: 0 };
const noteEnd = (log: HTMLElement) => { endTop = { chat: renderedThread, top: log.scrollTop, high: log.scrollHeight }; };
/** Nothing is under it but what the rounding leaves. A pixel that is there because the person scrolled up counts (the chat is as
 *  tall as it was at its end, or taller, and further up than then); one there because the chat got shorter doesn't. */
const atVery = (log: HTMLElement, under: number) => under <= 0.5 || (under <= ROUNDED && !(endTop.chat === renderedThread && log.scrollHeight >= endTop.high && log.scrollTop < endTop.top - 0.5));
/** The room kept under the chat (its --kept), and for which chat. */
let kept = 0, keptOf = "";
function keepRoom(log: HTMLElement, px: number) { if (kept !== px) { kept = px; log.style.setProperty("--kept", `${px}px`); } }
/** A card can arrive between frames. Fit the chat as the card appears, before the next frame's
 *  readers see the new card with the old scroll position. The same rule applies while pressing. */
export let fitLog: () => void = () => {};
/** Whatever changes the room the chat has, a longer message being written or a card that asks: its end stays in view. */
export function keepEnd() {
  if (typeof ResizeObserver === "undefined") return;
  const log = $("#log");
  // (never under a press: one in the chat takes the caret from the message box, whose height then changes. What is pressed
  //  would move away before the release, by this or by the browser's own scroll anchoring, and no click would come of it.
  //  Once released, if the chat is still where it was)
  let down = false, owed: { chat: string; top: number } | null = null;
  log.addEventListener("pointerdown", (e) => { if (e.button) return; down = true; owed = null; log.style.overflowAnchor = "none"; }, true);
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => {
    if (!down) return;
    down = false;
    // (after the click)
    setTimeout(() => {
      if (down) return;
      log.style.overflowAnchor = "";
      if (owed && owed.chat === current().id && Math.abs(owed.top - log.scrollTop) < 1) follow();
      owed = null;
    });
  }, true);
  fitLog = () => {
    const end = tall > 0 && inEnd(log);
    tall = log.clientHeight;
    if (!end || !tall) return;
    if (down) owed = { chat: current().id, top: log.scrollTop };
    else follow();
  };
  new ResizeObserver(fitLog).observe(log);
}
/** The end stays in view. The person didn't go there, so where they read in this chat stays known (read-place.ts): one
 *  just shown is at its end only till it's put where it was left. */
function follow() {
  const log = $("#log");
  log.scrollTop = log.scrollHeight;
  // (known at once, not only once the scroll is told: what comes meanwhile, a pixel of a row or a card, doesn't leave it)
  if (log.clientHeight) noteEnd(log);
}
export function scrollToEnd(force: boolean) {
  const log = $("#log");
  if (force || log.scrollHeight - log.scrollTop - log.clientHeight < 200) log.scrollTop = log.scrollHeight;
  if (force) atEnd();
}

/** What the person can do with a message of the chat shown that the page won't send by itself. */
function unsentOf(e: UserEntry): Unsent {
  if (e.mode === "note" && e.receipt_reason === "stopped" && !e.answers && !e.theirs) {
    const id = current().id;
    return hostAgents?.mayResend(id) ? { resend: () => { if (current().id === id) void hostAgents?.resend(id, e.text); } } : {};
  }
  if (e.doubt) return { doubt: hostAgents?.doubt(current().id, e.id) };
  if (e.mode !== "queued") return {};
  const kept = hostAgents?.waiting(current().id, e);
  if (kept) return { update: kept };
  const t = current(), gone = (e.unsent || e.to?.here) && !isRunning(t) ? goneHere(t) : null, w = session.waitsFor(t, e), may = e.unsent || w?.free;
  if (gone) return { gone, remove: () => session.removeUnsent(t, e.id) };
  return { waitsFor: w?.agent, goesTo: isRunning(t) ? hostAgents?.goesTo(t.id) : undefined, to: session.sendsTo(t, e), ...(may ? { send: () => void session.sendUnsent(t, e.id), remove: () => session.removeUnsent(t, e.id) } : {}) };
}
function userNode(e: UserEntry): HTMLElement {
  return e.marker ? viewUserNode(e, said) : withCopy(viewUserNode(e, said, unsentOf(e)), () => userMarkdown(e));
}

/** what the person can do under a chat's last turn that didn't end well */
const endedOf = (thread: Thread, turn: Turn) => (hostAgents?.has(thread.id) ? hostAgents.ended(thread.id, turn) : thread.entries.findLast((e) => e.kind === "turn") === turn ? stoppedHere(thread) : null);
function turnNode(thread: Thread, turn: Turn): HTMLElement {
  const node = viewTurnNode(thread, turn, {
    answer: (att, approve, turnId, instance) => answer(thread, att, approve, turnId, instance),
    inOtherTab: (t) => session.inOtherTab(thread, t),
    openArtifact: (id) => {
      // (one of a part of the chat far back: a file the person opened beside the chat, till the chat has it itself)
      const a = thread !== current() ? thread.artifacts.find((x) => x.id === id) : undefined, now = current();
      if (a && !now.artifacts.some((x) => x.id === id)) now.artifacts.push({ ...a, turn_id: "" });
      setOpenArtifact(id); fileOpened(thread, id); renderArtifacts(); },
    // An imported answer can show only its own attachments, never other paths the agent wrote.
    md: chatMd, said,
    mdWithFiles: (src, attached) => hostAgents?.has(thread.id)
      ? md(src, { links: uiNext(), picture: (path) => attached.includes(path) ? pictures.shown(path) : null })
      : chatMd(src),
    ...(uiNext() ? { picture: pictures.shown } : {}),
    ...(hostAgents?.label(thread.id) ? { place: `on ${hostAgents.label(thread.id)!.host}` } : {}),
    ...(hostAgents ? { dontGoOn: (t: Turn) => hostAgents!.dontGoOn(thread.id, t) } : {}),
    ended: (t: Turn) => endedOf(thread, t),
    ...(!turn.outcome && hostAgents?.lost(thread.id) ? { lost: hostAgents.lost(thread.id)! } : {}),
    ...(uiNext() ? { next: true, redraw: (t: Turn) => drawTurnAnew(t.turn_id), stop: (t: Turn) => (thread === current() && isRunning(thread) && !session.inOtherTab(thread, t) ? () => interrupt(thread) : null), retryable: (t: Turn) => retryableOf(thread, t), retry: (t: Turn, other: boolean, drawn?: unknown) => void retryTurn(thread, t, other, false, drawn as Drawn | undefined) } : {}),
    ...(linuxClaude && !hostAgents?.has(thread.id) && !session.inOtherTab(thread, turn) ? { linux: { terminal: () => linuxClaude?.openTerminal(), again: (t: Turn) => { if (session.inOtherTab(thread, t)) return; void session.stopThen(thread, () => void retryTurn(thread, t, false, true)); linuxClaude?.giveUp(thread.id); } } } : {}),
    ...(uiNext() && ofItsKey(thread, turn) ? { newKey: (t: Turn) => { if (hostAgents?.has(thread.id)) hostAgents.newKey(thread.id, t)?.(); else if (refusedNow(thread.id, t)) void otherKey(thread); } } : {}),
    ...(hostAgents?.has(thread.id) && hooks.hostSignIn ? { signIn: (t: Turn) => hostAgents!.signIn(thread.id, t.error!.signIn!) } : {}),
  });
  // (a steer shown inside the turn keeps its own Copy, as it had as a message of its own)
  for (const el of node.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")) {
    const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === el.dataset.steer);
    if (u) withCopy(el, () => userMarkdown(u));
  }
  return withCopy(node, async () => {
    const t = await allOf(thread, turn), its = t.entries.find((e): e is Turn => e.kind === "turn" && e.turn_id === turn.turn_id) ?? turn;
    return turnMarkdown(t, its, { agent: agentName(), link: await fileLinks(t) });
  }, () => partHere(thread, turn));
}

// Copy, as Markdown (decided Nov 19 2026): one message (its Copy, shown on hover), or the whole chat (the header's Copy
// chat), the files the agent wrote as links to them on this site
function withCopy(node: HTMLElement, text: () => string | Promise<string>, slow?: () => boolean): HTMLElement {
  const b = document.createElement("button");
  b.className = "copy-msg";
  b.type = "button";
  b.textContent = "Copy";
  b.title = "Copy this message as Markdown";
  b.onclick = () => void copyText(text, undefined, slow?.());
  node.append(b);
  return node;
}
/** Whether only a part of a host's chat is here: the live one's end, or a stretch of it far back; of `turn`, if given, its
 *  beginning or its end may be missing. */
export function partHere(thread: Thread, turn?: Turn): boolean {
  if (!hostAgents?.has(thread.id)) return false;
  const past = hostAgents.here(thread.id) !== thread;
  if (!past && !hostAgents.isPart(thread.id)) return false;
  const its = thread.entries.filter((e) => e.kind === "turn").map((e) => e.turn_id);
  return !turn || its[0] === turn.turn_id || (past && its.at(-1) === turn.turn_id);
}
class NotAll extends Error {}
/** …with what's missing read from its host first. It throws where that can't be: a part is never given for the whole. */
export async function allOf(thread: Thread, turn?: Turn): Promise<Thread> {
  if (!partHere(thread, turn)) return thread;
  const no = await hostAgents!.more(thread.id, turn && { turn: turn.turn_id }), t = hostAgents!.here(thread.id);
  if (no !== null || !t || (turn && !t.entries.some((e) => e.kind === "turn" && e.turn_id === turn.turn_id))) throw new NotAll(`Not copied, for not all of it could be loaded${no === null ? "" : `: ${no}`}`);
  return t;
}
/** `slow`: the text has to be read from a host first, which may take a while. */
export function copyText(text: () => string | Promise<string>, done = "Copied", slow = false) {
  const t = Promise.resolve().then(text);
  if (slow) toast("Loading all of it to copy…", 60_000);
  // (the clipboard is asked for at the click, where it takes a text that comes later: some browsers allow it only then)
  const put = slow && typeof ClipboardItem === "function" && navigator.clipboard?.write
    ? navigator.clipboard.write([new ClipboardItem({ "text/plain": t.then((x) => new Blob([x], { type: "text/plain" })) })])
    : t.then((x) => navigator.clipboard.writeText(x));
  return put.then(() => toast(done), () => t.then(() => toast("Couldn't copy"), (e) => toast(e instanceof NotAll ? e.message : "Couldn't copy", 5000)));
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

