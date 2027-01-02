// A chat on a host, far back (the next UI): a result of Search chats, or a match of find in this chat, that this browser
// hasn't loaded opens with only the events around it, and scrolling on loads more, up and down. It's a view of its own,
// drawn in place of the chat's live end, which it never touches: that goes on as it was (host-agents.ts), or, in a chat
// never opened here, isn't loaded at all until the person goes there. Messages that arrive meanwhile, the agent's
// questions and whether it's working are the live chat's as ever; a message the person sends, "Jump to latest", and
// scrolling to the end lead back to it.
//   - A view is one stretch of the host's log without a gap (chat.events), made into a thread again whenever it grows
//     (hostlink/host-chats.ts foldEvents). What's on the screen stays where it is as more comes above or below it.
// Nor is the live chat read whole as it's opened: only its end is (hostlink/host-chats.ts catchUp), and what's before that a
// piece at a time as the person comes near it. What's on the screen stays where it is here too, and a line at the top says
// that earlier messages are on their way.
//   - Jump to latest shows the chat's last events at once, also while the rest of a long chat is still being read; then
//     the live chat takes its place.
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { newThread } from "../../workspace/agent-chat/events";
import { foldEvents, isEvent, nextPiece, why, type AgentKind, type LogEvent } from "../../workspace/hostlink/host-chats";
import type { Reply } from "../../workspace/hostlink/host-client";
import type { SearchOptions } from "../../workspace/agent-chat/search";
import type { FarHit, WholeChat } from "../chat-search-ui";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { drawnThread, drawTurnAnew, inEnd, isAbove, renderAll, renderThread, renderedNode, scrollToEnd, toTop } from "./render";
import { holds } from "./read-place";
import { state } from "./session";
import { uiNext } from "./ui-flag";

/** the events around a result, before it and from it on; and how many more at a time */
const BEFORE = 150, AFTER = 250, MORE = 400;
/** the most read for a result, to the end of the words it's in, in characters of the events: a long answer that came a
 *  few letters at a time has thousands of them, and all of it is needed to mark the match in it */
const RESULT_MAX = 16_000_000;
const sizeOf = (events: LogEvent[]) => events.reduce((n, e) => n + JSON.stringify(e.params).length, 0);
/** The pieces a live chat's earlier messages come in, in bytes: larger, the more of them are needed one after the other (a
 *  long turn's steps are megabytes in a few closed rows). */
const PIECE = 60_000;
/** so long after one didn't come, the next is asked for */
const AGAIN = 2500;
/** the button over the start of what's here, while nothing is on its way */
const MORE_UP = "Load earlier messages";
/** at the end of the log's box, or as good as */
const END = 80;
const INTERNAL = -32603;
/** A chat of which more than this isn't here is searched by its host: events, about so many bytes, or things its tools gave. */
const FIND_EVENTS = 10_000, FIND_BYTES = 4_000_000, FIND_LEFT = 400;

export interface PastGlue {
  /** a call to the chat's host, its connection opened first */
  call(chat: string, method: string, params: unknown): Promise<Reply>;
  /** the chat as its host lists it */
  about(chat: string): { title: string; agent: AgentKind; last: number } | null;
  /** its files' places */
  place(chat: string, t: Thread): void;
  /** what's here of the live chat, also in its kept copy: from after which event to which (0, 0: none of it) */
  have(chat: string): Promise<{ from: number; last: number }>;
  /** whether the live chat is here to its end */
  whole(chat: string): boolean;
  /** …the event before the first that's here, and its events since, if that isn't all of it */
  part(chat: string): { from: number; events: readonly LogEvent[] } | null;
  /** more of it before that, about so many bytes: null once it's here, else why not */
  earlier(chat: string, bytes: number): Promise<string | null>;
  /** whether its host is one that can't be asked for a part of it: it's read whole then, by itself */
  older(chat: string): boolean;
  /** …and why that doesn't go on now */
  lacks(chat: string): string | undefined;
  /** whether its host is connected */
  there(chat: string): boolean;
  /** …and as it is here */
  thread(chat: string): Thread | null;
  /** what was left out of an event, put there: null, or why not */
  fill(chat: string, seq: number): Promise<string | null>;
  /** all of the live chat, with all that was left out of it: null once it's here, or why not */
  full(chat: string): Promise<string | null>;
  /** whether it's been begun to load */
  begun(chat: string): boolean;
  /** it loaded: into `blank` where it's not begun */
  load(chat: string, blank: Thread): Promise<void>;
  /** the person's messages on their way to it */
  sending(chat: string): UserEntry[];
}

/** `from`: the event before the first; `to`: the last; `last`: the log's last, as far as is known. `blank`: what the page
 *  has for the chat meanwhile, if it was never opened here. `latest`: on the way back to the live chat. */
type View = { chat: string; events: LogEvent[]; from: number; to: number; last: number; thread: Thread; blank: Thread; latest: boolean; busy: { up?: true; down?: true }; failed: { at: number; why: string } | null };

const of = (e: LogEvent) => (e.method === "turn.event" ? (e.params.event as Record<string, unknown> | undefined) : undefined);
/** Whether the message an event is a part of is here from its beginning: the words after a steer are drawn only then, and
 *  which side of it they're on is known. */
function begun(events: LogEvent[], seq: number): boolean {
  const i = events.findIndex((e) => e.seq === seq), m = i < 0 ? undefined : of(events[i]);
  // (nor is it looked for above its turn's own beginning)
  return m?.type !== "text_delta" || events.slice(0, i).some((e) => { const x = of(e); return (x?.type === "message_revised" && x.message === m.message) || (x?.type === "turn_started" && e.params.turn_id === events[i].params.turn_id); });
}
/** Whether what begins at an event is here to its end: a message's words, a tool call's result. */
function ended(events: LogEvent[], seq: number): boolean {
  const i = events.findIndex((e) => e.seq === seq);
  if (i < 0) return false;
  const b = of(events[i]);
  if (b?.type === "tool_call_started") return events.slice(i + 1).some((e) => { const x = of(e); return (x?.type === "tool_call_finished" && x.call === b.call) || x?.type === "turn_finished"; });
  const z = of(events.at(-1)!);
  // (a message begins with its first words, for a search; or, for a link to it, with the event before them)
  return !((b?.type === "message_revised" || b?.type === "text_delta") && (z === b || (z?.type === "text_delta" && z.message === b.message)));
}

export function hostPast(g: PastGlue) {
  let view: View | null = null, frame = 0;
  let jump: HTMLElement | null = null, above: HTMLElement | null = null;
  const log = () => $("#log");
  const shown = (): View | null => (view && view.chat === state.current ? view : null);
  const lastOf = (chat: string) => g.about(chat)?.last ?? 0;

  /** The log's events after `after`, `n` of them or to its end; or why not. */
  async function read(chat: string, after: number, n: number, brief = false): Promise<{ events: LogEvent[]; last: number } | string> {
    const events: LogEvent[] = [];
    let last = 0, max = 500;
    while (events.length < n) {
      const at = after + events.length, r = await g.call(chat, "chat.events", { conversation: chat, after: at, max: Math.min(max, n - events.length), ...(brief ? { brief } : {}) });
      // (too big for the connection: fewer at a time)
      if (r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
      const res = r.result as { events?: unknown[]; last?: number } | undefined;
      if (!Array.isArray(res?.events)) return why(r);
      if (Number.isSafeInteger(res.last)) last = res.last!;
      const was = events.length;
      for (const e of res.events) if (isEvent(e) && e.seq === after + events.length + 1) events.push(e);
      if (events.length === was) break;
    }
    return { events, last: Math.max(last, after + events.length) };
  }
  const fold = (v: Pick<View, "chat" | "events" | "to" | "last">): Thread => {
    const a = g.about(v.chat), t = foldEvents(v.chat, a?.title ?? "", a?.agent ?? "claude", v.events, v.to >= v.last);
    g.place(v.chat, t);
    return t;
  };
  const viewOf = (chat: string, after: number, r: { events: LogEvent[]; last: number }): View => {
    const v = { chat, events: r.events, from: after, to: after + r.events.length, last: Math.max(r.last, lastOf(chat)) };
    return { ...v, thread: fold(v), blank: newThread(chat, g.about(chat)?.title ?? ""), latest: false, busy: {}, failed: null };
  };
  /** The events around one, with all of what begins there (`brief`: without what tools gave). */
  const around = async (chat: string, seq: number, brief = false): Promise<View | string> => {
    let after = Math.max(0, seq - 1 - BEFORE);
    const r = await read(chat, after, seq - 1 - after + AFTER, brief);
    if (typeof r === "string") return r;
    let size = sizeOf(r.events);
    // (words after a steer: from their message's beginning, however far above)
    while (size < RESULT_MAX && after > 0 && after + r.events.length >= seq && !begun(r.events, seq)) {
      const n = Math.min(after, 4000, Math.max(MORE, r.events.length)), m = await read(chat, after - n, n, brief);
      if (typeof m === "string") return m;
      if (m.events.length !== n) break;
      r.events = [...m.events, ...r.events]; after -= n;
      size += sizeOf(m.events);
    }
    for (; size < RESULT_MAX && after + r.events.length < r.last && !ended(r.events, seq); ) {
      // (more at a time the longer it is)
      const m = await read(chat, after + r.events.length, Math.min(4000, Math.max(MORE, r.events.length)), brief);
      if (typeof m === "string") return m;
      if (!m.events.length) break;
      for (const e of m.events) r.events.push(e);
      size += sizeOf(m.events); r.last = Math.max(r.last, m.last);
    }
    return after + r.events.length >= seq ? viewOf(chat, after, r) : "it isn't there any more";
  };
  /** What the log shows of a view: with the person's messages on their way, at the chat's end. */
  const drawnOf = (v: View): Thread => {
    if (v.to < v.last) return v.thread;
    const its = new Set(v.thread.entries.map((e) => (e.kind === "user" ? e.id : "")));
    const more = g.sending(v.chat).filter((u) => !its.has(u.id));
    return more.length ? { ...v.thread, entries: [...v.thread.entries, ...more] } : v.thread;
  };

  // ---- what's on the screen stays where it is
  const idOf = (e: UserEntry | Turn) => (e.kind === "turn" ? e.turn_id : e.id);
  /** A turn's parts by what they are: their places in it change as more of its beginning comes. */
  const partKeys = (t: Turn) => { const n = new Map<string, number>(); return t.parts.map((p) => { const k = `${p.kind}:${"call" in p ? p.call : "id" in p ? p.id : ""}`, i = n.get(k) ?? 0; n.set(k, i + 1); return `${k}:${i}`; }); };
  type Seen = { entry: string; part?: string; y: number };
  /** What's in view, from the top, and how far down each is; the surest to go by first. */
  function inView(): Seen[] {
    const box = log(), { top, bottom } = box.getBoundingClientRect(), was: Seen[] = [], cut: Seen[] = [], from = shown()?.from ?? g.part(state.current)?.from;
    const { entries } = drawnThread(), first = entries.findIndex((e) => e.kind === "turn");
    for (const [i, e] of entries.entries()) {
      const n = renderedNode(idOf(e)), r = n?.getBoundingClientRect();
      if (!n || !r?.height || r.bottom <= top + 1) continue;
      if (r.top >= bottom || was.length > 40) break;
      if (e.kind === "turn") {
        const keys = partKeys(e);
        for (const p of n.querySelectorAll<HTMLElement>("[data-part]")) { const q = p.getBoundingClientRect(); if (q.height && p.checkVisibility?.() !== false && q.bottom > top + 1 && q.top < bottom) was.push({ entry: e.turn_id, part: keys[Number(p.dataset.part)], y: q.top - top }); }
      }
      // (a turn by its top only where that's in view; and the first one here, with the message over it, only for want of
      //  better, where that begins in the middle of it: what's missing of it comes there, under that message)
      if (e.kind === "user" || r.top >= top) (from && i <= first ? cut : was).push({ entry: idOf(e), y: r.top - top });
    }
    return [...was, ...cut];
  }
  /** How much further down than it was the first of them is that's still there; null: none is. */
  function movedBy(was: Seen[]): number | null {
    const { top } = log().getBoundingClientRect(), entries = drawnThread().entries;
    for (const a of was) {
      const n = renderedNode(a.entry), t = a.part === undefined ? undefined : entries.find((e) => e.kind === "turn" && e.turn_id === a.entry) as Turn | undefined;
      const el = a.part === undefined ? n : n?.querySelector<HTMLElement>(`[data-part="${t ? partKeys(t).indexOf(a.part) : -1}"]`), r = el?.checkVisibility?.() === false ? undefined : el?.getBoundingClientRect();
      if (r?.height) return r.top - top - a.y;
    }
    return null;
  }
  /** Draws the log again (`f`): the first thing in view that's still there is as far down as it was. */
  function still(f: () => void) {
    const box = log(), was = inView(), at = box.scrollTop;
    f();
    const by = movedBy(was);
    if (by === null) box.scrollTop = at; else box.scrollTop += by;
    hold();
  }
  // (an equation or a picture above gets its height after that: what's in view stays then, too. Most browsers see to it
  //  themselves; Safari doesn't)
  let held: { chat: string; was: Seen[]; at: number } | null = null, holding: { sizes: ResizeObserver; nodes: MutationObserver } | null = null, rest = 0;
  function hold() {
    const box = log();
    if (getComputedStyle(box).getPropertyValue("overflow-anchor") === "auto" || typeof ResizeObserver === "undefined") return;
    held = { chat: state.current, was: inView(), at: box.scrollTop };
    if (holding) return;
    const sizes = new ResizeObserver(settle), nodes = new MutationObserver((l) => { for (const m of l) { for (const n of m.removedNodes) if (n instanceof Element) sizes.unobserve(n); for (const n of m.addedNodes) if (n instanceof Element && n.isConnected) sizes.observe(n); } });
    holding = { sizes, nodes };
    nodes.observe(box, { childList: true });
    for (const n of box.children) sizes.observe(n);
    // (where the person has gone since; what they stop at is what's held then)
    //  (far from there already: at once, or what grows meanwhile above what's in view now would move it)
    box.addEventListener("scroll", () => { if (held && Math.abs(box.scrollTop - held.at) > box.clientHeight) hold(); clearTimeout(rest); rest = window.setTimeout(() => { if (held) hold(); }, 100); }, { passive: true });
  }
  function settle() {
    const box = log();
    if (!held || !box.clientHeight) return;
    // (another chat, or its end where the page keeps that in view itself: not where one has only scrolled there)
    if (held.chat !== state.current || (nearEnd() && holds(held.chat))) { held = null; return; }
    // (…nor what it holds where it was left (read-place.ts): put right already, and not once more here)
    const by = holds(held.chat) ? null : movedBy(held.was);
    if (by === null) { hold(); return; }
    const gone = box.scrollTop - held.at;
    if (Math.abs(by + gone) > 0.5) { box.scrollTop += by + gone; held.at = box.scrollTop - gone; byPage(); }
  }

  /** More above or below, as the edge comes near. */
  async function more(v: View, way: "up" | "down") {
    v.busy[way] = true;
    note();
    const { from } = v, after = way === "up" ? Math.max(0, from - MORE) : v.to;
    const r = await read(v.chat, after, way === "up" ? from - after : MORE);
    delete v.busy[way];
    // (gone meanwhile, or at the chat's end now)
    if (view !== v || v.from !== from) return;
    // (nor asked for without end where the host has less than it said)
    if (typeof r === "string" || (way === "up" ? after + r.events.length !== from : after + r.events.length <= v.to && v.to < v.last)) {
      v.failed = { at: Date.now(), why: typeof r === "string" ? r : "that computer has less than it said" };
      note();
      setTimeout(look, 3000);
      return;
    }
    v.failed = null;
    if (way === "up") { v.events = [...r.events, ...v.events]; v.from = after; }
    // (what came by itself meanwhile is there already)
    else { v.events.push(...r.events.filter((e) => e.seq > v.to)); v.to = v.from + v.events.length; v.last = Math.max(v.last, r.last); }
    v.thread = fold(v);
    if (shown() !== v) return;
    still(renderThread);
    look();
  }
  /** Whether more is needed where the log is now. */
  function look() {
    const v = shown(), box = log();
    if (!box.clientHeight) return;
    note();
    if (!v) { up(); return; }
    if (v.failed && Date.now() - v.failed.at < 2500) return;
    v.last = Math.max(v.last, lastOf(v.chat));
    const ahead = Math.max(1000, box.clientHeight), below = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (box.scrollTop < ahead && v.from > 0 && !v.busy.up) void more(v, "up");
    if (below < ahead && v.to < v.last && !v.busy.down) void more(v, "down");
    // (at the chat's end: the live chat again, once it's here)
    if (below < END && v.to >= v.last && !v.latest && !stays(v.chat)) goLive(v);
  }

  // ---- the live chat, of which only the end is here
  // (nothing before what's here is read by itself, but for one piece as the chat is opened, and its newest message to where
  //  that begins: further ones come as the person goes up in it, so many pieces for each move)
  const MOVE = 8;
  let may = { chat: "", n: 1, words: MOVE }, lastAt = { top: 0, high: 0 };
  const mayRead = (chat: string) => (may.chat === chat ? may : (may = { chat, n: 1, words: MOVE }));
  /** Of the chat's newest message only the end is here, and nothing else that was said: it's read to its beginning. */
  const onlyItsEnd = () => { const e = drawnThread().entries.at(-1); return e?.kind === "turn" && !!e.above && e.parts[0]?.kind === "message" && !e.parts.some((p, i) => i && p.kind === "message"); };
  /** The person goes up in what's shown, or tries to where there's nothing more above. */
  function goesUp() { mayRead(state.current).n = MOVE; look(); }
  /** Where the log is now is where the page put it: getting there was no move of the person's. */
  function byPage() { const box = log(); lastAt = { top: box.scrollTop, high: box.scrollHeight }; }
  /** The log was scrolled: up, and not by what's drawn in it having changed its height? */
  function scrolled() {
    const was = lastAt;
    byPage();
    if (lastAt.high === was.high && lastAt.top < was.top - 2) goesUp(); else look();
  }
  let rising = "", piece = { chat: "", bytes: PIECE, row: 0 }, stuck: { chat: string; at: number; why: string } | null = null;
  const nearEnd = () => { const box = log(); return box.scrollHeight - box.scrollTop - box.clientHeight < END; };
  /** The next piece before what's here of it, as the person comes near that. */
  function up() {
    const chat = state.current, box = log(), t = drawnThread();
    if (piece.chat !== chat) piece = { chat, bytes: PIECE, row: 0 };
    // (an older host's comes by itself, all of it)
    if (rising || t.id !== chat || !g.part(chat) || g.older(chat) || (stuck?.chat === chat && Date.now() - stuck.at < AGAIN)) return;
    if (box.scrollTop >= 2 * Math.max(1000, box.clientHeight)) { piece.row = 0; return; }
    // (what's here is still being drawn; or is shown a turn at a time, and not its first)
    if (elsewhere() || (t.entries.length && isAbove(idOf(t.entries[0])))) return;
    const mine = mayRead(chat);
    if (!mine.n && !(mine.words && onlyItsEnd())) return;
    rising = chat;
    const by: "n" | "words" = mine.n ? "n" : "words";
    mine[by]--;
    note();
    const t0 = performance.now();
    void g.earlier(chat, piece.bytes).then((no) => {
      stuck = no === null ? null : { chat, at: Date.now(), why: no };
      if (stuck) mine[by]++;
      if (no === null && piece.chat === chat && (++piece.row > 1 || piece.bytes > PIECE)) piece.bytes = nextPiece(piece.bytes, performance.now() - t0);
    }).finally(() => { rising = ""; if (stuck) setTimeout(look, AGAIN + 100); look(); });
  }
  /** In the Turns view: its first turn here isn't what's shown (that one may begin before what's here). */
  const elsewhere = () => { const e = drawnThread().entries[0]; return stays(state.current) && !(e && renderedNode(idOf(e))); };
  /** What's before it put there (`f`), and drawn. */
  function put(chat: string, f: () => void) {
    if (state.current !== chat || shown() || drawnThread().id !== chat) { f(); return; }
    const end = nearEnd();
    still(() => { f(); renderThread(); atFoot(); });
    if (end) scrollToEnd(true);
  }
  /** What's here of its end may be less than the window: it's at its foot, and stays there as more comes above it. */
  function atFoot() {
    const box = log(), last = box.lastElementChild, top = box.scrollTop;
    if (box.style.paddingTop) box.style.paddingTop = "";
    if (shown() || stays(state.current) || !g.part(state.current) || !last || !box.clientHeight || box.scrollHeight > box.clientHeight) return;
    const s = getComputedStyle(box), by = box.getBoundingClientRect().bottom - parseFloat(s.paddingBottom) - last.getBoundingClientRect().bottom;
    if (by > 0) box.style.paddingTop = `${parseFloat(s.paddingTop) + Math.floor(by)}px`;
    // (measured without that room, it may have been too short to stay where it was)
    if (box.scrollTop !== top) box.scrollTop = top;
    byPage();
  }

  // ---- back to the live chat
  function goLive(v: View) {
    v.latest = true;
    button();
    void g.load(v.chat, v.blank).then(() => {
      if (view !== v) return;
      // (it couldn't be read now: this view stays, and is tried again from where the person is)
      if (!g.whole(v.chat)) { v.latest = false; v.failed = { at: Date.now(), why: "not connected" }; button(); return; }
      if (shown() !== v) { view = null; return; }
      const box = log(), end = box.scrollHeight - box.scrollTop - box.clientHeight < END;
      still(() => { view = null; renderAll(); });
      if (end) scrollToEnd(true);
    });
  }
  async function latest() {
    elseNow();
    const v = shown();
    if (!v) return;
    if (g.whole(v.chat)) { view = null; renderAll(); scrollToEnd(true); return; }
    const going = v.latest;
    v.latest = true;
    button();
    const last = Math.max(v.last, lastOf(v.chat));
    if (v.to < last) {
      const after = Math.max(0, last - MORE), r = await read(v.chat, after, MORE * 4);
      if (view !== v) return;
      if (typeof r === "string") { if (!going) v.latest = false; button(); toast(`Couldn't get the latest: ${r}`, 4000); return; }
      // (what came by itself meanwhile is after these)
      Object.assign(v, { events: r.events, from: after, to: after + r.events.length, last: Math.max(v.last, r.last), failed: null });
      v.thread = fold(v);
    }
    if (shown() === v) { renderThread(); scrollToEnd(true); look(); }
    if (!going && view === v) goLive(v);
  }

  /** The chat whose first messages are on their way; gone somewhere else meanwhile, the person stays there (elseNow). */
  let first: { chat: string; /** not at the chat's very end since */ off: boolean } | null = null;
  const elseNow = () => { if (first) { first = null; $<HTMLButtonElement>("#to-start").disabled = false; } };
  /** Scrolled back to the very end, from however little above it: that's somewhere else too. */
  const back = () => { if (!first) return; if (!inEnd(log())) first.off = true; else if (first.off) elseNow(); };
  /** The chat's first messages, without what's between. */
  async function start() {
    if (first) return;
    const chat = state.current, was = shown(), mine = (first = { chat, off: !inEnd(log()) }), end = nearEnd();
    $<HTMLButtonElement>("#to-start").disabled = true;
    const n = await around(chat, 1);
    back();
    if (first !== mine) return;
    elseNow();
    if (state.current !== chat || shown() !== was || stays(chat) || (!end && nearEnd())) return;
    if (typeof n === "string") { toast(`Couldn't go to the first message: ${n}`, 4000); return; }
    if (was) n.blank = was.blank;
    view = n;
    renderThread(); toTop();
    log().scrollTop = 0;
  }

  /** The button over the log's end while a view is shown, and what's said over its start. */
  function button() {
    const v = shown();
    if (!jump) {
      const s = document.createElement("style");
      s.textContent = `.past-over { position: relative; height: 0; flex: none; z-index: 3; } .past-over[hidden], body.task-shown .past-over { display: none; }
        .past-over > * { position: absolute; left: 50%; transform: translateX(-50%); font: inherit; font-size: 13.5px; border-radius: 999px; background: var(--card, #fff); white-space: nowrap; max-width: calc(100% - 32px); overflow: hidden; text-overflow: ellipsis; box-sizing: border-box; }
        #past-jump button { bottom: 10px; padding: 7px 14px; border: 1px solid var(--line); color: var(--ink); box-shadow: 0 2px 8px rgba(0,0,0,.15); cursor: pointer; }
        #past-jump button:disabled { color: var(--muted); cursor: progress; } #past-jump button:focus-visible { outline: 2px solid var(--accent2); }
        #past-above button { top: 6px; padding: 2px 10px; border: 0; color: var(--ink); font-size: 12px; cursor: pointer; } #past-above button[aria-disabled="true"] { color: var(--muted); cursor: default; }
        @media (pointer: coarse) { #past-above button { min-height: 40px; padding: 2px 16px; } }
        body.past-shown .rd-toggle[hidden] { display: inline-flex !important; visibility: hidden; }
        body.past-shown .to-end-at { display: none; }`;
      document.head.append(s);
      const over = (id: string, el: HTMLElement) => { const d = document.createElement("div"); d.id = id; d.className = "past-over"; d.append(el); return d; };
      const b = document.createElement("button");
      b.type = "button"; b.textContent = "↓ Jump to latest";
      b.onclick = () => void latest();
      log().after((jump = over("past-jump", b)));
      const w = document.createElement("button");
      w.type = "button"; w.append(document.createElement("span")); w.setAttribute("aria-live", "polite");
      w.onclick = () => { if (w.getAttribute("aria-disabled") !== "true") goesUp(); };
      log().before((above = over("past-above", w)));
    }
    jump.hidden = !v;
    document.body.classList.toggle("past-shown", !!v);
    jump.querySelector("button")!.disabled = !!v?.latest;
    note();
  }
  /** At the top of what's loaded, before the chat's start: that there's more, or why it doesn't come. */
  function note() {
    if (!above) return;
    const v = shown(), box = log(), at = box.scrollTop < 40 && (v ? v.from > 0 : !elsewhere() && drawnThread().id === state.current && !!g.part(state.current));
    if (above.hidden === at) above.hidden = !at;
    // (said till it has come, also while it's asked again)
    const no = v ? (v.busy.up ? undefined : v.failed?.why) : g.older(state.current) ? g.lacks(state.current) : stuck?.chat === state.current ? stuck.why : undefined;
    const t = !at ? "" : no ? `Couldn't load earlier messages: ${no}` : v || rising || g.older(state.current) || mayRead(state.current).n ? "Loading earlier messages…" : MORE_UP;
    const b = above.firstChild as HTMLButtonElement, s = b.firstChild!;
    b.setAttribute("aria-disabled", String(t !== MORE_UP));
    if (s.textContent !== t) s.textContent = t;
  }

  /** The words of the message that begins at an event, whole: each part of one a steer split. */
  async function message(chat: string, seq: number): Promise<string[]> {
    const v = await around(chat, seq, true), e = typeof v === "string" ? undefined : v.events.find((x) => x.seq === seq), id = e && String(of(e)?.message ?? e.params.id);
    if (typeof v === "string" || !id) throw new Error(typeof v === "string" ? v : "it isn't there any more");
    return v.thread.entries.flatMap((x) => (x.kind === "user" ? (x.id === id ? [x.text] : []) : x.parts.flatMap((p) => (p.kind === "message" && p.id === id ? [p.text] : []))));
  }

  /** The row a match is in, whose input or output isn't here: that put there, and drawn. False: it can't be shown. */
  async function filled(chat: string, hit: Pick<FarHit, "entry" | "field" | "key"> | undefined): Promise<boolean> {
    if (!hit || hit.field === "text" || (state.current === chat && shown())) return true;
    const its = g.thread(chat)?.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === hit.entry), left = its && Object.hasOwn(its.tools, hit.key) ? its.tools[hit.key].left : undefined;
    if (!left) return true;
    const no = (await Promise.all([left.in, left.out].map((s) => (s ? g.fill(chat, s) : null)))).find((x) => x);
    if (state.current !== chat) return false;
    if (no) toast(`Couldn't load what that tool gave: ${no}`, 4000); else if (!shown()) drawTurnAnew(hit.entry);
    return !no;
  }
  /** Whether the live chat has one of its events, and what begins there to its end. */
  const hereLive = (chat: string, seq: number) => { const p = g.part(chat); return g.whole(chat) && (!p || (seq > p.from && begun(p.events as LogEvent[], seq))); };
  /** what its host found last in a chat's tools: which row each is in */
  let found = { chat: "", rows: new Map<number, FarHit>() };
  /** chats whose host didn't search them when asked, or doesn't say where a match is (an older one); and the ones it is to
   *  search, which stays so as more of them is loaded: what a find found goes on being there */
  const unsearched = new Set<string>(), its = new Set<string>();
  /** Whether not all of the live chat's words are here: only its end is, or something a tool gave was left out. */
  const wanting = (chat: string) => !!g.part(chat) || !!g.thread(chat)?.entries.some((x) => x.kind === "turn" && Object.values(x.tools).some((t) => t.left?.in || t.left?.out));
  /** …and so much of it that it isn't loaded for a find: its host searches it. (A smaller one is loaded: then find doesn't
   *  depend on how far its host has read its chats.) */
  const large = (chat: string): boolean => {
    const p = g.part(chat);
    if (!p) return (g.thread(chat)?.entries ?? []).reduce((n, x) => n + (x.kind === "turn" ? Object.values(x.tools).filter((t) => t.left?.in || t.left?.out).length : 0), 0) > FIND_LEFT;
    const some = p.events.slice(-200) as LogEvent[];
    return p.from > FIND_EVENTS || (p.from * sizeOf(some)) / Math.max(1, some.length) > FIND_BYTES;
  };
  const searched = (chat: string) => {
    if (!wanting(chat) || unsearched.has(chat)) return false;
    if (!its.has(chat) && large(chat)) its.add(chat);
    return its.has(chat);
  };
  /** For find in this chat: what loads all of the live chat, where not all of its words are here and its host isn't to search it. */
  const lacking = (): { there(): boolean; load(): Promise<string | null> } | null => {
    const chat = state.current;
    return !shown() && wanting(chat) && !searched(chat) ? { there: () => g.there(chat), load: () => g.full(chat) } : null;
  };
  /** …and the whole chat, searched by its host: one looked at far back, or the live one where not all of its words are here. */
  const whole = (): WholeChat | null => {
    const v: { chat: string } | null = shown() ?? (searched(state.current) ? { chat: state.current } : null);
    if (!v) return null;
    return {
      there: () => g.there(v.chat),
      at: () => (shown() ?? g.part(v.chat))?.from ?? 0,
      async find(query: string, o: SearchOptions) {
        const r = await g.call(v.chat, "chat.search", { conversation: v.chat, query, matchCase: !!o.matchCase, wholeWord: !!o.wholeWord }), a = r.result as { hits?: unknown; wakePieces?: unknown; more?: unknown; reading?: unknown; unread?: unknown } | undefined;
        if (r.error) unsearched.add(v.chat);
        if (!Array.isArray(a?.hits)) return null;
        const hits = a.hits.slice(0, 2000).filter((h) => typeof h?.entry === "string" && Number.isSafeInteger(h.seq) && Number.isSafeInteger(h.n) && h.n > 0 && ["text", "summary", "body"].includes(h.field));
        // (an older host doesn't say where they are)
        if (hits.length < Math.min(a.hits.length, 2000)) { unsearched.add(v.chat); return null; }
        const l = hits.map((h): FarHit => ({ beforeWakes: a.wakePieces !== true, seq: h.seq, entry: h.entry, field: h.field, key: typeof h.key === "string" ? h.key : "", piece: Number.isSafeInteger(h.piece) ? h.piece : 0, n: h.n }));
        found = { chat: v.chat, rows: new Map(l.map((h) => [h.seq, h])) };
        return { hits: l, more: a.more === true || !!a.reading || !!a.unread || hits.some((h) => h.more === true), reading: !!a.reading };
      },
      async go(seq: number) {
        elseNow();
        const now = shown();
        if (v.chat !== state.current) return false;
        // (the live chat has it)
        if (hereLive(v.chat, seq)) { if (now) { view = null; renderThread(); } return filled(v.chat, found.chat === v.chat ? found.rows.get(seq) : undefined); }
        if (now && seq > now.from && seq <= now.to && begun(now.events, seq) && (now.to >= now.last || ended(now.events, seq))) return true;
        const n = await around(v.chat, seq);
        if (shown() !== now) return shown() === null && v.chat === state.current;
        if (typeof n === "string") { toast(`Couldn't go there: ${n}`, 4000); return false; }
        if (now) n.blank = now.blank;
        view = n;
        renderThread();
        return true;
      },
    };
  };

  // (hosts' chats are in the next UI only: the classic page stays as it was)
  if (uiNext()) {
    hooks.threadInstead.push((t) => { const v = shown(); return v && v.chat === t.id ? drawnOf(v) : null; });
    hooks.drawsAbove.push(settle);
    hooks.drewAbove.push(() => { byPage(); hold(); });
    hooks.threadRender.push(() => { if (first && (first.chat !== state.current || stays(first.chat))) elseNow(); if (view && view.chat !== state.current) view = null; if (view || jump || g.part(state.current)) button(); atFoot(); queueMicrotask(look); });
    hooks.toStart.push(() => { const v = shown(); if (stays(state.current) || (v ? !v.from : !g.part(state.current))) return false; void start(); return true; });
    hooks.sent.push(() => void latest());
    hooks.start.push(() => { $("#to-end").addEventListener("click", elseNow); log().addEventListener("scroll", () => { back(); scrolled(); }, { passive: true }); log().addEventListener("wheel", (e) => { if (e.deltaY < 0) goesUp(); }, { passive: true }); log().addEventListener("touchmove", goesUp, { passive: true }); addEventListener("keydown", (e) => { if (["PageUp", "ArrowUp", "Home"].includes(e.key) && (e.target === document.body || log().contains(e.target as Node) || above?.contains(e.target as Node)) && !(e.target as Element).closest("input, textarea, [contenteditable]")) goesUp(); }); addEventListener("resize", look); });
  }

  return {
    /** Ready to show a chat at one of its events: with only what's around it, unless the chat is here that far, or nearly
     *  all of it is. Shown by show(), as that chat becomes the one shown. Or why not. */
    async open(chat: string, seq: number, hit?: Pick<FarHit, "entry" | "field" | "key">): Promise<{ show(): void } | string> {
      elseNow();
      const live = { show: () => { if (view?.chat === chat) view = null; } };
      const v = shown();
      if (v?.chat === chat && seq > v.from && seq <= v.to && begun(v.events, seq) && ended(v.events, seq)) return { show: () => { view = v; } };
      const have = await g.have(chat);
      // (0: it's in what's here, or in what this browser keeps)
      if (!seq || hereLive(chat, seq) || (!g.part(chat) && have.last >= seq && have.from < seq)) { await filled(chat, hit); return live; }
      const n = await around(chat, seq);
      if (typeof n === "string") return n;
      return { show() { if (view?.chat === chat) n.blank = view.blank; view = n; setTimeout(look, 300); } };
    },
    /** A chat went from this page. */
    gone(chat: string) { if (view?.chat === chat) view = null; },
    /** The live chat of one only looked at far back so far: loaded, the view staying as it is. */
    begin: async (chat: string) => { const v = view; if (v?.chat === chat) await g.load(chat, v.blank); },
    /** What the page has for a chat only looked at far back, never loaded: null for any other. */
    blank: (chat: string): Thread | null => (view?.chat === chat && !g.begun(chat) ? view.blank : null),
    /** the thread shown in place of the chat's, or null */
    thread: (): Thread | null => { const v = shown(); return v ? drawnOf(v) : null; },
    whole, lacking, message, look, put, elseNow,
    /** A chat's event, as its host says it. */
    event(e: unknown) {
      const v = view;
      if (!v || !isEvent(e) || e.params.conversation !== v.chat) return;
      v.last = Math.max(v.last, e.seq);
      if (e.seq !== v.to + 1) { if (e.seq > v.to) look(); return; }
      v.events.push(e); v.to = e.seq;
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        const v = view;
        if (!v) return;
        v.thread = fold(v);
        if (shown() !== v) return;
        const box = log(), end = box.scrollHeight - box.scrollTop - box.clientHeight < END;
        still(renderThread);
        if (end) scrollToEnd(true);
      });
    },
    part: (chat: string) => g.part(chat),
    state: () => (view ? { chat: view.chat, from: view.from, to: view.to, last: view.last, latest: view.latest, shown: shown() === view } : null),
  };
}
/** Whether a chat's view stays as its end is reached (the person reads that chat in the Turns view, which would take its
 *  place): till they jump to the latest. */
let stays: (chat: string) => boolean = () => false;
export const setStays = (f: typeof stays) => { stays = f; };
