// The Agents page's next UI: links to messages (workspace/message-link.ts), as an agent or the person writes them in
// Markdown: [my 10:00 message](message:<chat>/<entry>). A chat's Markdown draws one with no address of the web's
// (messageLinkHtml), and here is all it can do:
//   - pointed at, or with the keyboard's focus: who said that message, when, and its first words, as plain text, from
//     what this browser has of the chat (no host is asked for it);
//   - clicked, or Enter: its chat shown and scrolled to it, however far back, and it's marked for a moment; one that
//     isn't there any more is said to be gone. A chat of a host still being read is waited for, until the person does
//     something else. It's a new entry of the tab's history: Back returns to the chat, and the place in it, they were at.
//   - Copy link, beside each message's Copy: its web address, ?chat=<chat>&msg=<entry>. Opened from the address bar, the
//     page goes to that message; in a chat it's a link as above.
// In the classic UI nothing here runs.
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { HOSTS_FORGOTTEN, isHostChat, isNewHostChat } from "../../workspace/hostlink/sign-out";
import { firstWords, messageIn, messageLink, messageUrl, parseMessageLink, type MessageRef } from "../../workspace/message-link";
import { messageAt, saysAt } from "../find-message";
import { $, toast } from "./dom";
import { fileMode, stateOfNew } from "./home";
import { hooks } from "./hooks";
import { copyText, drawnThread, renderedNode, scrollToEnd } from "./render";
import { revealEntry, showChatAt } from "./search-turns";
import { current, state } from "./session";
import { hostAgents } from "./state";
import { uiNext } from "./ui-flag";

const GONE = "That message isn't in its chat any more.", NO_CHAT = "That message is in a chat this browser doesn't have.";
const names = (l: string[]) => (l.length > 2 ? `${l.length} hosts` : l.join(" and "));
/** What to say of a chat this browser doesn't have: a host that can't be reached may have it. */
const noChat = (id: string) => { const { away, old } = (isHostChat(id) && hostAgents?.unheard()) || { away: [], old: [] }; return old.length ? `${names(old)} ${old.length > 1 ? "need" : "needs"} an update. The chat may be there.` : away.length ? `${names(away)} ${away.length > 1 ? "are" : "is"} offline. The chat may be there.` : NO_CHAT; };
/** how long a message is looked for in a chat still being read, and how long a place is kept as what's above it is drawn */
const LOOK_MS = 20_000, HOLD_MS = 1500, MARK_MS = 2200, ARRIVE_MS = 60_000;

type At = NonNullable<ReturnType<typeof messageAt>>;
const idOf = (e: UserEntry | Turn) => (e.kind === "turn" ? e.turn_id : e.id);
const chatOf = (ref: MessageRef) => { const id = ref.chat ?? current().id; return hostAgents?.nowId(id) ?? id; };
/** What this browser has now of a chat, with no host asked. */
const threadOf = (id: string): Thread | null => state.threads.find((t) => t.id === id) ?? hostAgents?.here(id) ?? null;
const timeWords = (t: number) => new Date(t).toLocaleString(undefined, { ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
const agentOf = (t: Thread, e: Turn) => (e.agent ?? hostAgents?.about(t.id)?.agent ?? "Claude").replace(/ in browser$/, "");

// ---- going to one
/** Each time the person is taken somewhere, or takes over: what was still on its way there stops. */
let going = 0;
/** Whether the person has done anything since. */
function acts() {
  const a = { done: false, off() { for (const t of TYPES) removeEventListener(t, on, true); } };
  const TYPES = ["pointerdown", "wheel", "touchmove", "keydown"], on = () => { a.done = true; a.off(); };
  for (const t of TYPES) addEventListener(t, on, { capture: true, passive: true });
  return a;
}
const frame = () => new Promise<void>((r) => { const t = setTimeout(r, 100); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
const shows = (id: string) => state.current === id && !fileMode;

/** The node of an entry of the chat shown; the Turns view opens the turn that holds it. */
const nodeOf = (id: string) => renderedNode(id) ?? (revealEntry(id) ? renderedNode(id) : null);
function elementOf(x: At): HTMLElement | null {
  const n = nodeOf(idOf(x.turn ?? x.entry));
  if (!n) return null;
  if (x.turn) return [...n.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")].find((e) => e.dataset.steer === idOf(x.entry)) ?? n;
  return (x.part !== undefined ? n.querySelector<HTMLElement>(`[data-part="${x.part}"]`) : n.querySelector<HTMLElement>(":scope > .bubble")) || n;
}
/** `el` kept where `y` says (from the log's top) as math and pictures above it are drawn, till the person does anything. */
async function hold(el: () => HTMLElement | null, y: (r: DOMRect, room: number) => number, my: number, mark = false) {
  const log = $("#log"), a = acts(), t0 = Date.now(), chat = state.current;
  let marked: HTMLElement | null = null;
  const off = () => { marked?.classList.remove("msg-here"); marked?.style.removeProperty("animation-delay"); };
  while (my === going && shows(chat) && Date.now() - t0 < (mark ? MARK_MS : HOLD_MS)) {
    const e = el();
    if (e && !a.done && Date.now() - t0 < HOLD_MS) {
      const r = e.getBoundingClientRect(), L = log.getBoundingClientRect(), by = r.top - L.top - y(r, L.height);
      if (Math.abs(by) > 1) log.scrollTop += by;
    }
    // (drawn again meanwhile, by a turn still running: marked again, as far on as it was)
    if (mark && e && e !== marked) { off(); marked = e; e.style.animationDelay = `${t0 - Date.now()}ms`; e.classList.add("msg-here"); }
    await frame();
  }
  off(); a.off();
}
async function land(ref: MessageRef, my: number) {
  // (found again each time: what's drawn of a chat far back grows at its start too)
  const el = () => { const x = messageAt(drawnThread(), ref); return x && elementOf(x); };
  // (what's just been read of the chat is drawn a moment later)
  if (!(await until(() => !!el(), my))) return;
  const at = el()!;
  void hold(el, (r, room) => (r.height < room * 0.6 ? (room - r.height) / 2 : 24), my, true);
  if (!at.hasAttribute("tabindex")) { at.tabIndex = -1; at.style.outline = "none"; }
  at.focus({ preventScroll: true });
}

/** Where the person is in the chat shown: its first entry in view, and how far from the log's top it is. */
type Spot = { chat: string; entry: string; dy: number; end: boolean };
function spotNow(): Spot | null {
  const log = $("#log"), t = drawnThread(), top = log.getBoundingClientRect().top;
  if (fileMode) return null;
  for (const e of t.entries) {
    const r = renderedNode(idOf(e))?.getBoundingClientRect();
    if (r && r.bottom > top) return { chat: t.id, entry: idOf(e), dy: Math.round(r.top - top), end: t === current() && log.scrollHeight - log.scrollTop - log.clientHeight < 4 };
  }
  return null;
}
const stay = (more: object) => history.replaceState({ ...(history.state ?? {}), ...more }, "", location.href);

/** A chat's thread as it's drawn, where it's the one shown: that may be a part of it far back (host-past.ts). */
const drawnOf = (id: string): Thread | null => (shows(id) ? drawnThread() : threadOf(id));
const there = (id: string) => state.threads.some((t) => t.id === id) || !!hostAgents?.has(id);

/** Why a message can't be gone to, as far as this browser knows; null: it may be there. */
export function whyNot(address: string): string | null {
  const ref = parseMessageLink(address), id = ref && chatOf(ref);
  if (!ref || !id) return GONE;
  if (!there(id)) return noChat(id);
  const t = threadOf(id);
  return !(t && messageAt(t, ref)) && (!hostAgents?.has(id) || hostAgents.whole(id)) && !(shows(id) && messageAt(drawnThread(), ref)) ? GONE : null;
}
/** The message an address names, shown. `back`: Back or Forward went to where it was shown (home.ts shows the chat), or the
 *  page opened on it: no entry of the history's own. */
export async function goTo(address: string, back = false) {
  const ref = parseMessageLink(address);
  if (!ref) return;
  const my = ++going, id = chatOf(ref), hosted = !!hostAgents?.has(id), has = (t: Thread | null) => !!t && !!messageAt(t, ref);
  if (!there(id)) { toast(noChat(id), 4000); return; }
  // (all of the chat is here, and it isn't in it: nothing moves)
  if (!has(threadOf(id)) && (!hosted || hostAgents!.whole(id)) && !has(drawnOf(id))) { toast(GONE, 4000); return; }
  if (back && !(await until(() => shows(id), my))) return;
  const spot = back ? null : spotNow(), same = shows(id);
  // (in a host's chat, not among what's drawn of it: with what's around it, if it's far back)
  const at = hosted && !has(drawnOf(id)) ? await looking(() => far(id, ref), my) : null;
  if (my !== going) return;
  if (at === "gone") { toast(GONE, 4000); return; }
  if (!same || at) {
    if (!same && spot) stay({ sbSpot: spot });
    if (!(await showChatAt(id, () => there(id), at)) || my !== going) return;
    if (!same) stay({ sbTo: address });
  }
  if (!has(drawnOf(id)) && !(await look(id, ref, my))) return;
  // (in the same chat, an entry of its own once it's found)
  if (!back && same) { if (spot) stay({ sbSpot: spot }); history.pushState({ ...(stateOfNew() ?? {}), sbTo: address }, "", location.href); }
  await land(ref, my);
}
/** What shows a host's chat at an entry; "gone": it isn't in it; null: its host doesn't say where that is (it's older than this, say), and the
 *  chat is read whole as ever. */
async function far(id: string, ref: Pick<MessageRef, "entry" | "part">): Promise<{ show(): void } | "gone" | null> {
  const has = (t: Thread | null) => !!t && !!messageAt(t, ref);
  // (in what this browser keeps of the chat: that's shown at once, its host reached or not)
  const seq = has(threadOf(id)) || has(await hostAgents!.kept(id)) ? 0 : await hostAgents!.placeOf(id, ref.entry, ref.part).catch(() => null);
  if (seq === "gone") return seq;
  const at = seq === null ? null : await hostAgents!.past.open(id, seq);
  return typeof at === "string" ? null : at;
}
/** What `f` gives, the person told if it takes a while; null, and nothing more comes of it, once they do something else. */
async function looking<T>(f: () => Promise<T | null>, my: number): Promise<T | null> {
  const a = acts(), t = setTimeout(() => { if (my === going) { said = true; toast("Looking for that message…", LOOK_MS); } }, 800);
  let said = false, got: { x: T | null } | undefined;
  void f().then((x) => { got = { x }; }, () => { got = { x: null }; });
  for (const t0 = Date.now(); !got && !a.done && my === going && Date.now() - t0 < LOOK_MS; ) await frame();
  clearTimeout(t); a.off();
  if (said) $("#toast").hidden = true;
  if (a.done && my === going) going++;
  return got?.x ?? null;
}
/** Whether it came, in a host's chat that isn't all here: once that's read. If not, the person is told why, unless they've
 *  gone on. */
async function look(id: string, ref: MessageRef, my: number): Promise<boolean> {
  const has = () => { const t = shows(id) ? drawnThread() : null; return !!t && !!messageAt(t, ref); };
  let why: string | null | undefined;
  void hostAgents!.read(id).then((r) => { why = r; }, () => { why = "its chat couldn't be read."; });
  const got = await looking(async () => { while (!has() && why === undefined && shows(id) && my === going) await frame(); return true; }, my);
  if (my !== going || !shows(id)) return false;
  if (got && has()) return true;
  toast(why === null ? GONE : `Can't find that message: ${why ?? "its chat is still being read."}`, 5000);
  return false;
}
async function until(f: () => boolean, my: number, ms = LOOK_MS): Promise<boolean> {
  const a = acts(), t0 = Date.now();
  try {
    while (my === going && !a.done && Date.now() - t0 < ms) { if (f()) return true; await frame(); }
    return false;
  } finally { a.off(); }
}
/** Back (or Forward) to an entry a link was followed from: the chat as the person had it. */
async function returnTo(s: Spot) {
  const my = ++going;
  if (!(await until(() => shows(s.chat), my))) return;
  // (left at its end, and a part far back shown now: its end again)
  if (hostAgents?.has(s.chat) && (s.end ? hostAgents.past.thread() : !nodeOf(s.entry))) {
    const at = s.end ? await hostAgents.past.open(s.chat, 0) : await far(s.chat, s);
    if (my !== going || !shows(s.chat)) return;
    if (at && typeof at !== "string" && !(await showChatAt(s.chat, () => there(s.chat), at))) return;
  }
  if (!(await until(() => !!nodeOf(s.entry), my))) return;
  if (s.end) scrollToEnd(true);
  else void hold(() => nodeOf(s.entry), () => s.dy, my);
}
/** The page opened on a message's own address: its chat is shown as for any (page.ts, host-agents.ts), once it's known here. */
async function arrive(address: string) {
  const my = ++going, id = chatOf(parseMessageLink(address)!);
  let said = "";
  // (which hosts are asked, and the answer as soon as they've given it; one that's offline may be back)
  const t0 = Date.now(), known = await until(() => {
    if (there(id)) return true;
    const h = isHostChat(id) || isNewHostChat(id) ? hostAgents?.unheard() : { asked: [], away: [], old: [] };
    const now = !h ? "Looking for that chat…" : !h.asked.length ? noChat(id) : Date.now() - t0 < LOOK_MS ? `Looking on ${names(h.asked)}…` : `No answer from ${names(h.asked)} yet.`;
    if (now !== said) toast((said = now), now.endsWith("…") ? ARRIVE_MS : 6000);
    return false;
  }, my, ARRIVE_MS);
  // (what it said is out of date: they've been taken there, or do something else)
  if (said.endsWith("…") && $("#toast").textContent === said) $("#toast").hidden = true;
  if (known) await goTo(address, true);
}
const isSpot = (s: any): s is Spot => !!s && typeof s === "object" && typeof s.chat === "string" && typeof s.entry === "string" && Number.isFinite(s.dy);
function onPop() {
  hidePeek();
  going++;
  const q = new URLSearchParams(location.search), s = history.state?.sbSpot, to = history.state?.sbTo;
  if (q.has("board") || q.has("bookmarks") || q.has("home")) return;
  if (isSpot(s) && s.chat === q.get("chat")) void returnTo(s);
  else if (typeof to === "string") void goTo(to, true);
}

// ---- what it names, beside it
let peek: HTMLElement | null = null, peekOf: HTMLElement | null = null, timer = 0;
/** (a chat as this browser keeps it, the last one read for this) */
let kept: { id: string; t: Promise<Thread | null> } | null = null;
function hidePeek() {
  clearTimeout(timer);
  peekOf?.removeAttribute("aria-describedby");
  peekOf = null;
  if (peek) peek.hidden = true;
}
function card(by: string, when: string, text: string, where: string) {
  const line = (cls: string, ...kids: (Node | string)[]) => { const d = Object.assign(document.createElement("div"), { className: cls }); d.append(...kids); return d; };
  peek!.replaceChildren(
    ...(by ? [line("mp-by", Object.assign(document.createElement("b"), { textContent: by }), ` ${when}`)] : []),
    line("mp-text", text), ...(where ? [line("mp-in", where)] : []));
}
function showPeek(link: HTMLElement) {
  hidePeek();
  const ref = parseMessageLink(link.dataset.message);
  if (!ref) return;
  if (!peek) { peek = Object.assign(document.createElement("div"), { id: "msg-peek", hidden: true }); peek.setAttribute("role", "tooltip"); document.body.append(peek); }
  peekOf = link;
  const id = chatOf(ref), mine = threadOf(id), far = drawnOf(id), here = far && messageAt(far, ref) ? far : mine, hosted = !!hostAgents?.has(id), where = id === state.current ? "" : `in ${here?.title || hostAgents?.about(id)?.title || "another chat"}`;
  const say = (t: Thread | null, all: boolean) => {
    const x = t && messageAt(t, ref);
    if (!t || !x) { card("", "", all ? GONE : hosted ? (id === state.current ? "Click to go to it." : "Click to open its chat there.") : NO_CHAT, here || hosted ? where : ""); return; }
    const e = x.entry, p = e.kind === "turn" && x.part !== undefined ? e.parts[x.part] : undefined, time = p?.kind === "message" ? p.time : undefined;
    card(e.kind === "user" ? (e.marker ? "" : "You") : agentOf(t, e), e.kind === "user" ? timeWords(e.time) : time ? timeWords(time) : `${x.part === undefined ? "" : "in the turn of "}${timeWords(e.started)}`, firstWords(saysAt(x), 200) || "(no words)", where);
  };
  const whole = !hosted || hostAgents!.whole(id), found = !!here && !!messageAt(here, ref);
  say(here, !!here && whole);
  if (!found && hosted && !whole) {
    if (kept?.id !== id) kept = { id, t: hostAgents!.kept(id) };
    void kept.t.then((t) => { if (t && peekOf === link && messageAt(t, ref)) say(t, false); });
  }
  peek.hidden = false;
  link.setAttribute("aria-describedby", "msg-peek");
  placePeek(link);
}
function placePeek(link: HTMLElement) {
  if (!peek) return;
  // (under the link's line it's pointed at on, or over it where there's no room; it moves only as a scroll moves the link)
  const r = link.getClientRects()[0] ?? link.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight;
  peek.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  peek.style.top = `${r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - 6 - h)}px`;
}

const linkAt = (e: Event) => { const l = e.target instanceof Element ? e.target.closest<HTMLElement>(".msg-link[data-message]") : null; return l && !l.closest("#editor, .composer") ? l : null; };

// ---- Copy link
function copyLink(node: HTMLElement, chat: Thread, e: UserEntry | Turn) {
  const b = Object.assign(document.createElement("button"), { type: "button", className: "copy-msg link-msg", textContent: "Copy link", title: "Copy a link to this message" });
  // (words of one of a turn's messages selected: that one. A pointer's press takes the selection away: read before)
  const picked = (): string | undefined => {
    const s = getSelection(), at = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0).startContainer : null, el = at instanceof Element ? at : at?.parentElement;
    const p = e.kind === "turn" && el && node.contains(el) ? el.closest<HTMLElement>("[data-part]") : null, part = p && e.kind === "turn" ? e.parts[Number(p.dataset.part)] : undefined;
    return part?.kind === "message" ? part.id : undefined;
  };
  let part: string | undefined, pressed = false;
  b.onpointerdown = () => { part = picked(); pressed = true; };
  b.onclick = (x) => {
    const of = x.detail && pressed ? part : picked(), id = hostAgents?.nowId(chat.id) ?? chat.id;
    pressed = false;
    if (isNewHostChat(id)) { toast("This chat is still being made. Try again in a moment.", 4000); return; }
    const link = messageLink(id, idOf(e), of);
    if (!link) { toast("This message can't be linked to.", 4000); return; }
    void copyText(() => messageUrl(location.origin + location.pathname, link), "Copied a link to this message");
  };
  const copy = [...node.children].find((c) => c.matches(".copy-msg:not(.remember-msg)"));
  if (copy) copy.after(b); else node.append(b);
}

/** The message the page's address named as it opened (syncPlaceUrl, home.ts, then has the chat alone there). */
const opensAt = typeof location === "undefined" ? null : messageIn(new URLSearchParams(location.search));

if (typeof window !== "undefined" && uiNext()) {
  hooks.entryNode.push((node, thread, e) => {
    if (e.kind === "user") { if (!e.marker && node.matches(".user")) copyLink(node, thread, e); return; }
    copyLink(node, thread, e);
    // (what they said while a turn ran is shown inside it)
    for (const el of node.querySelectorAll<HTMLElement>(".inline-steer[data-steer]")) {
      const u = thread.entries.find((x): x is UserEntry => x.kind === "user" && x.id === el.dataset.steer);
      if (u) copyLink(el, thread, u);
    }
  });
  hooks.threadRender.push(() => { if (peekOf && !peekOf.isConnected) hidePeek(); });
  hooks.start.push(() => {
    document.addEventListener("click", (e) => {
      const l = linkAt(e), s = getSelection();
      // (a press that selected its words is no click)
      if (!l || (s && !s.isCollapsed && s.containsNode(l, true))) return;
      e.preventDefault(); hidePeek(); void goTo(l.dataset.message!);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { hidePeek(); return; }
      const l = e.key === "Enter" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey ? linkAt(e) : null;
      if (!l || e.target !== l) return;
      e.preventDefault(); hidePeek(); void goTo(l.dataset.message!);
    });
    document.addEventListener("pointerover", (e) => {
      const l = e.pointerType === "touch" ? null : linkAt(e);
      if (l === peekOf && l) return;
      if (l) { clearTimeout(timer); timer = window.setTimeout(() => { if (l.isConnected) showPeek(l); }, 200); } else if (!peekOf?.matches(":focus-visible")) hidePeek();
    });
    document.addEventListener("focusin", (e) => { const l = linkAt(e); if (l?.matches(":focus-visible")) showPeek(l); });
    document.addEventListener("focusout", (e) => { if (peekOf && e.target === peekOf) hidePeek(); });
    document.addEventListener("scroll", () => { if (peekOf?.matches(":focus-visible")) placePeek(peekOf); else hidePeek(); }, { capture: true, passive: true });
    addEventListener("popstate", onPop);
    if (opensAt) void arrive(opensAt);
    // (signed out: nothing of the hosts' chats stays on the page)
    addEventListener(HOSTS_FORGOTTEN, () => { kept = null; hidePeek(); peek?.replaceChildren(); });
  });
}
