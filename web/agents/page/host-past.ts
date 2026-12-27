// A chat on a host, far back (the next UI): a result of Search chats, or a match of find in this chat, that this browser
// hasn't loaded opens with only the events around it, and scrolling on loads more, up and down. It's a view of its own,
// drawn in place of the chat's live end, which it never touches: that goes on as it was (host-agents.ts), or, in a chat
// never opened here, isn't loaded at all until the person goes there. Messages that arrive meanwhile, the agent's
// questions and whether it's working are the live chat's as ever; a message the person sends, "Jump to latest", and
// scrolling to the end lead back to it.
//   - A view is one stretch of the host's log without a gap (chat.events), made into a thread again whenever it grows
//     (hostlink/host-chats.ts foldEvents). What's on the screen stays where it is as more comes above or below it.
//   - Jump to latest goes back to the live chat; so does scrolling to its end, with all that was read on the way.
// Nor is the live chat read whole: only its end is, as it's opened (hostlink/host-chats.ts catchUp), and what's before
// that a piece at a time as the person scrolls up to it, a screen or so ahead of them. All of it comes only where they ask
// for that. What's on the screen stays where it is here too.
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { newThread } from "../../workspace/agent-chat/events";
import { eventsUpTo, fillIn, foldEvents, isEvent, leftAround, nextPiece, why, type AgentKind, type LogEvent } from "../../workspace/hostlink/host-chats";
import type { Reply } from "../../workspace/hostlink/host-client";
import type { SearchOptions } from "../../workspace/agent-chat/search";
import type { FarHit, WholeChat } from "../chat-search-ui";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { drawnChat, drawnThread, drawTurnAnew, isAbove, renderAll, renderThread, renderedNode, scrollToEnd } from "./render";
import { leftAt } from "./read-place";
import { state } from "./session";
import { uiNext } from "./ui-flag";

/** the events around a result, before it and from it on, in bytes; and how many more at a time, in bytes and events */
const BEFORE = 30_000, AFTER = 50_000, MORE = 60_000, MOST = 400;
/** the most read for a result, to the end of the words it's in, in characters of the events: a long answer that came a
 *  few letters at a time has thousands of them, and all of it is needed to mark the match in it */
const RESULT_MAX = 16_000_000;
/** So many screens are read ahead of the person, once they've come within one of what isn't here. */
const SCREENS = 3;
/** The pieces as they're read for one direction: larger, the more of them it takes (a long turn's tools are megabytes in a
 *  few closed rows); `far`: a person came near the edge, and it's read those screens ahead. */
class Pieces {
  bytes = MORE; far = false; private row = 0;
  /** whether one is needed, with so much here ahead of them */
  need(px: number, screen: number, person: boolean) {
    const near = Math.max(1000, screen);
    if (px < near) this.far ||= person;
    if (px < (this.far ? SCREENS * near : near)) return true;
    this.far = false; this.row = 0;
    return false;
  }
  came(ms: number) { if (++this.row > 1 || ms > 2500) this.bytes = nextPiece(this.bytes, ms); }
}
const sizeOf = (events: LogEvent[]) => events.reduce((n, e) => n + JSON.stringify(e.params).length, 0);
/** A chat opened shows at least this long, however few screens it is (up to so many events). */
const RECENT = 3_600_000, RECENT_MAX = 4000, RECENT_BYTES = 300_000;
/** at the end of the log's box, or as good as */
const END = 80;
const INTERNAL = -32603;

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
  /** …the event before the first that's here (0: from its beginning), and its events since, if it's a part */
  part(chat: string): { from: number; events: readonly LogEvent[] } | null;
  /** …the events of what's here */
  events(chat: string): { from: number; events: readonly LogEvent[] } | null;
  /** …and as it's drawn (a long chat is kept as that alone, without its events) */
  thread(chat: string): Thread | null;
  /** more of it, before that, about so many bytes: null once it's here, else why not */
  earlier(chat: string, bytes: number): Promise<string | null>;
  /** whether its host leaves out what tools were given and gave; and what was, of one event: here from now on (the event), or why not */
  brief(chat: string): boolean;
  fill(chat: string, seq: number): Promise<LogEvent | string>;
  /** a view that reaches the chat's end: the live chat is here from there on */
  take(chat: string, blank: Thread, from: number, events: LogEvent[]): void;
  /** whether it's been begun to load */
  begun(chat: string): boolean;
  /** it loaded: into `blank` where it's not begun */
  load(chat: string, blank: Thread): Promise<void>;
  /** the person's messages on their way to it */
  sending(chat: string): UserEntry[];
}

/** `from`: the event before the first; `to`: the last; `last`: the log's last, as far as is known. `blank`: what the page
 *  has for the chat meanwhile, if it was never opened here. `latest`: on the way back to the live chat. */
type View = { chat: string; events: LogEvent[]; from: number; to: number; last: number; thread: Thread; blank: Thread; latest: boolean; busy: { up?: true; down?: true }; up: Pieces; down: Pieces; /** all it began with is here */ filled?: true; failed: { at: number; why: string } | null };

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

  /** The log's events after `after`, about so many bytes of them; or why not. */
  async function read(chat: string, after: number, bytes: number): Promise<{ events: LogEvent[]; last: number } | string> {
    for (let max = Math.min(2000, Math.max(MOST, Math.ceil(bytes / 300))); ; ) {
      const r = await g.call(chat, "chat.events", { conversation: chat, after, max, bytes, brief: true });
      // (too big for the connection: fewer at a time)
      if (r.error?.code === INTERNAL && max > 1) { max = Math.max(1, Math.floor(max / 8)); continue; }
      const res = r.result as { events?: unknown[]; last?: number } | undefined, events: LogEvent[] = [];
      if (!Array.isArray(res?.events)) return why(r);
      for (const e of res.events) if (isEvent(e) && e.seq === after + events.length + 1) events.push(e);
      return { events, last: Math.max(Number.isSafeInteger(res.last) ? res.last! : 0, after + events.length) };
    }
  }
  const upTo = (chat: string, to: number, bytes: number) => eventsUpTo((m, p) => g.call(chat, m, p), chat, to, bytes);
  const fold = (v: Pick<View, "chat" | "events" | "to" | "last">): Thread => {
    const a = g.about(v.chat), t = foldEvents(v.chat, a?.title ?? "", a?.agent ?? "claude", v.events, v.to >= v.last);
    g.place(v.chat, t);
    return t;
  };
  const viewOf = (chat: string, after: number, r: { events: LogEvent[]; last: number }): View => {
    const v = { chat, events: r.events, from: after, to: after + r.events.length, last: Math.max(r.last, lastOf(chat)) };
    return { ...v, thread: fold(v), blank: newThread(chat, g.about(chat)?.title ?? ""), latest: false, busy: {}, up: new Pieces(), down: new Pieces(), failed: null };
  };
  /** The events around one, with all of what begins there. */
  const around = async (chat: string, seq: number): Promise<View | string> => {
    const [up, r] = await Promise.all([seq > 1 ? upTo(chat, seq - 1, BEFORE) : { from: 0, events: [] }, read(chat, seq - 1, AFTER)]);
    if (typeof up === "string") return up;
    if (typeof r === "string") return r;
    if (!r.events.length) return "it isn't there any more";
    let after = up.from;
    r.events = [...up.events, ...r.events];
    let size = sizeOf(r.events);
    // (words after a steer: from their message's beginning, however far above)
    while (size < RESULT_MAX && after > 0 && after + r.events.length >= seq && !begun(r.events, seq)) {
      const m = await upTo(chat, after, Math.min(1_000_000, Math.max(MORE, size)));
      if (typeof m === "string") return m;
      r.events = [...m.events, ...r.events]; after = m.from;
      size += sizeOf(m.events);
    }
    for (; size < RESULT_MAX && after + r.events.length < r.last && !ended(r.events, seq); ) {
      // (more at a time the longer it is)
      const m = await read(chat, after + r.events.length, Math.min(1_000_000, Math.max(MORE, size)));
      if (typeof m === "string") return m;
      if (!m.events.length) break;
      for (const e of m.events) r.events.push(e);
      size += sizeOf(m.events); r.last = Math.max(r.last, m.last);
    }
    return viewOf(chat, after, r);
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
  /** Draws the log again (`f`): the first thing in view that's still there is as far down as it was. */
  function still(f: () => void) {
    const box = log(), { top, bottom } = box.getBoundingClientRect(), was: { entry: string; part?: string; y: number }[] = [], cut: typeof was = [], from = shown()?.from ?? g.part(state.current)?.from;
    for (const [i, e] of drawnThread().entries.entries()) {
      const n = renderedNode(idOf(e)), r = n?.getBoundingClientRect();
      if (!n || !r?.height || r.bottom <= top + 1) continue;
      if (r.top >= bottom || was.length > 40) break;
      if (e.kind === "turn") {
        const keys = partKeys(e);
        // (not one in a closed row: where that is says nothing of what's seen)
        for (const p of n.querySelectorAll<HTMLElement>("[data-part]")) { const q = p.getBoundingClientRect(); if (q.height && p.checkVisibility?.() !== false && q.bottom > top + 1 && q.top < bottom) was.push({ entry: e.turn_id, part: keys[Number(p.dataset.part)], y: q.top }); }
      }
      // (a turn by its top only where that's in view; and only for want of better the first one here, where that begins in
      //  the middle of it: what's missing of it comes there)
      if (e.kind === "user" || r.top >= top) (!i && e.kind === "turn" && from ? cut : was).push({ entry: idOf(e), y: r.top });
    }
    const at = box.scrollTop;
    f();
    const turns = new Map(drawnThread().entries.flatMap((e) => (e.kind === "turn" ? [[e.turn_id, partKeys(e)] as const] : [])));
    for (const a of [...was, ...cut]) {
      const n = renderedNode(a.entry), el = a.part === undefined ? n : n?.querySelector<HTMLElement>(`[data-part="${turns.get(a.entry)?.indexOf(a.part) ?? -1}"]`), r = el?.checkVisibility?.() === false ? undefined : el?.getBoundingClientRect();
      if (r?.height) { box.scrollTop += r.top - a.y; return; }
    }
    box.scrollTop = at;
  }

  /** More above or below, as the edge comes near. */
  async function more(v: View, way: "up" | "down") {
    v.busy[way] = true;
    note();
    const { from } = v, { bytes } = v[way], t0 = performance.now(), u = way === "up" ? await upTo(v.chat, from, bytes) : null;
    const r = u ? (typeof u === "string" ? u : { ...u, last: 0 }) : await read(v.chat, v.to, bytes);
    v[way].came(performance.now() - t0);
    delete v.busy[way];
    // (gone meanwhile, or at the chat's end now)
    if (view !== v || v.from !== from) return;
    // (nor asked for without end where the host has less than it said)
    if (typeof r === "string" || (way === "down" && !r.events.length && v.to < v.last)) {
      v.failed = { at: Date.now(), why: typeof r === "string" ? r : "the host has less than it said" };
      note();
      setTimeout(look, 3000);
      return;
    }
    v.failed = null;
    if (way === "up") { v.events = [...r.events, ...v.events]; v.from -= r.events.length; }
    // (what came by itself meanwhile is there already)
    else { v.events.push(...r.events.filter((e) => e.seq > v.to)); v.to = v.from + v.events.length; v.last = Math.max(v.last, r.last); }
    const t = fold(v);
    if (shown() !== v) { v.thread = t; return; }
    still(() => { v.thread = t; renderThread(); });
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
    const below = box.scrollHeight - box.scrollTop - box.clientHeight;
    const over = v.from > 0 && v.up.need(box.scrollTop, box.clientHeight, !!v.filled), under = v.to < v.last && v.down.need(below, box.clientHeight, !!v.filled);
    if (over && !v.busy.up) void more(v, "up");
    if (under && !v.busy.down) void more(v, "down");
    if (!over && !under) v.filled = true;
    // (at the chat's end: the live chat again, once it's here)
    if (below < END && v.to >= v.last && !v.latest && !stays(v.chat)) goLive(v);
  }

  // ---- the live chat, of which only the end is here
  let rising = "", pieces = { chat: "", up: new Pieces() }, stuck: { chat: string; at: number; why: string } | null = null;
  const nearEnd = () => { const box = log(); return box.scrollHeight - box.scrollTop - box.clientHeight < END; };
  /** Whether what was said lately isn't all here yet. */
  const lately = (chat: string) => { const p = g.part(chat); return !!p?.events.length && g.brief(chat) && p.events.length < RECENT_MAX && p.events[0].t > Date.now() - RECENT; };
  /** The next piece before what's here of it, as the person comes near that. */
  function up() {
    const chat = state.current, box = log();
    if (pieces.chat !== chat) pieces = { chat, up: new Pieces() };
    const its = pieces.up;
    if (rising || !g.part(chat) || drawnChat() !== chat || (!its.need(box.scrollTop, box.clientHeight, !nearEnd()) && !lately(chat)) || (stuck?.chat === chat && Date.now() - stuck.at < 2500)) return;
    // (what's here is still being drawn)
    const first = drawnThread().entries[0];
    if (first && isAbove(idOf(first))) return;
    rising = chat;
    const t0 = performance.now();
    void g.earlier(chat, lately(chat) ? Math.max(RECENT_BYTES, its.bytes) : its.bytes).then((no) => { its.came(performance.now() - t0); stuck = no === null ? null : { chat, at: Date.now(), why: no }; }).finally(() => { rising = ""; if (stuck) setTimeout(look, 2600); look(); });
  }
  /** What's before it put there (`f`), and drawn. */
  function put(chat: string, f: () => void) {
    if (state.current !== chat || shown() || drawnChat() !== chat) { f(); return; }
    const end = nearEnd();
    still(() => { f(); renderThread(); atFoot(); });
    if (end) scrollToEnd(true);
  }
  /** What's here of its end may be less than the window: it's at its foot, and stays there as more comes above it. */
  function atFoot() {
    const box = log(), last = box.lastElementChild;
    box.style.paddingTop = "";
    if (shown() || !g.part(state.current) || !last || !box.clientHeight || box.scrollHeight > box.clientHeight) return;
    const s = getComputedStyle(box), by = box.getBoundingClientRect().bottom - parseFloat(s.paddingBottom) - last.getBoundingClientRect().bottom;
    if (by > 0) box.style.paddingTop = `${parseFloat(s.paddingTop) + Math.floor(by)}px`;
  }

  // ---- back to the live chat
  /** The view reaches its end: it's the live chat from here on. */
  function goLive(v: View) {
    g.take(v.chat, v.blank, v.from, v.events);
    void g.load(v.chat, v.blank);
    if (view !== v) return;
    const end = nearEnd();
    still(() => { view = null; renderAll(); });
    if (end) scrollToEnd(true);
  }
  async function latest() {
    const v = shown();
    if (!v) return;
    if (!g.whole(v.chat)) {
      if (v.latest) return;
      v.latest = true;
      button();
      await g.load(v.chat, v.blank);
      if (view !== v) return;
      v.latest = false;
      if (!g.whole(v.chat)) { button(); toast("Couldn't get the latest: not connected", 4000); return; }
    }
    view = null; renderAll(); scrollToEnd(true);
  }

  /** The chat's start, where that isn't here: only what's there, as a view, not all that is between. */
  async function start() {
    const chat = state.current, was = shown(), box = log();
    if (starting) return;
    starting = true;
    const n = await around(chat, 1).finally(() => { starting = false; });
    if (state.current !== chat || shown() !== was) return;
    if (typeof n === "string") { toast(`Couldn't go to the first message: ${n}`, 4000); return; }
    if (was) n.blank = was.blank;
    view = n;
    renderThread();
    box.scrollTop = 0;
  }
  let starting = false;

  /** The button over the log's end while a view is shown, and what's said over its start. */
  function button() {
    const v = shown();
    if (!jump) {
      const s = document.createElement("style");
      s.textContent = `.past-over { position: relative; height: 0; flex: none; z-index: 3; } .past-over[hidden], body.task-shown .past-over { display: none; }
        .past-over > * { position: absolute; left: 50%; transform: translateX(-50%); font: inherit; font-size: 13.5px; border-radius: 999px; background: var(--card, #fff); white-space: nowrap; max-width: calc(100% - 32px); overflow: hidden; text-overflow: ellipsis; box-sizing: border-box; }
        #past-jump button { bottom: 10px; padding: 7px 14px; border: 1px solid var(--line); color: var(--ink); box-shadow: 0 2px 8px rgba(0,0,0,.15); cursor: pointer; }
        #past-jump button:disabled { color: var(--muted); cursor: progress; } #past-jump button:focus-visible { outline: 2px solid var(--accent2); }
        #past-above span { top: 6px; padding: 2px 10px; color: var(--muted); font-size: 12px; }
        body.past-shown .rd-toggle[hidden] { display: inline-flex !important; visibility: hidden; }
        body.past-shown .to-end-at { display: none; }`;
      document.head.append(s);
      const over = (id: string, el: HTMLElement) => { const d = document.createElement("div"); d.id = id; d.className = "past-over"; d.append(el); return d; };
      const b = document.createElement("button");
      b.type = "button"; b.textContent = "↓ Jump to latest";
      b.onclick = () => void latest();
      log().after((jump = over("past-jump", b)));
      const w = document.createElement("span");
      w.setAttribute("role", "status");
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
    const v = shown(), box = log(), at = v ? v.from > 0 && box.scrollTop < 40 : !!g.part(state.current) && drawnChat() === state.current && box.scrollTop < 40 && box.scrollHeight > box.clientHeight;
    above.hidden = !at;
    const no = v ? (v.busy.up ? undefined : v.failed?.why) : rising || stuck?.chat !== state.current ? undefined : stuck.why;
    const t = !at ? "" : no ? `Couldn't load earlier messages: ${no}` : "Loading earlier messages…";
    if (above.firstChild!.textContent !== t) above.firstChild!.textContent = t;
  }

  /** What was left out of a tool's row, there; null, or why not. */
  async function fill(chat: string, seq: number): Promise<string | null> {
    const e = await g.fill(chat, seq);
    if (typeof e === "string") return e;
    if (view?.chat === chat) { const i = view.events.findIndex((x) => x.seq === seq); if (i >= 0) view.events[i] = e; fillIn(view.thread, e); }
    return null;
  }
  /** …of the row that a match is in: all of it, and drawn. False: the match can't be shown. */
  async function filled(chat: string, seq: number, hit?: FarHit): Promise<boolean> {
    const all = shown()?.events ?? g.events(chat)?.events ?? [], its = (shown()?.thread ?? g.thread(chat))?.entries.find((x): x is Turn => x.kind === "turn" && x.turn_id === hit?.entry);
    const left = hit && its && Object.hasOwn(its.tools, hit.key) ? its.tools[hit.key].left : undefined, l = left ? [left.in, left.out].filter((s) => s !== undefined) : leftAround(all, seq);
    if (!l.length) return true;
    const no = (await Promise.all(l.map((s) => fill(chat, s)))).find((x) => x !== null);
    if (state.current !== chat) return false;
    const turn = its?.turn_id ?? all.find((x) => x.seq === seq)?.params.turn_id;
    if (typeof turn === "string") drawTurnAnew(turn);
    if (no) toast(`Couldn't load what that tool gave: ${no}`, 4000);
    return !no;
  }
  /** what its host found last in a chat's tools: which row each is in */
  let found = { chat: "", rows: new Map<number, FarHit>() };
  /** For find in this chat: the whole chat, searched by its host. */
  const whole = (): WholeChat | null => {
    const left = () => !!g.thread(state.current)?.entries.some((x) => x.kind === "turn" && Object.values(x.tools).some((t) => t.left));
    const v = shown() ?? (g.part(state.current) || left() ? { chat: state.current } : null);
    if (!v) return null;
    /** The chat at one of its events. */
    const to = async (seq: number): Promise<boolean> => {
      const now = shown();
      if (v.chat !== state.current) return false;
      if (hereLive(v.chat, seq)) { if (now) { view = null; renderThread(); } return true; }
      if (now && seq > now.from && seq <= now.to && begun(now.events, seq) && (now.to >= now.last || ended(now.events, seq))) return true;
      const n = await around(v.chat, seq);
      if (shown() !== now || v.chat !== state.current) return shown() === null && v.chat === state.current;
      if (typeof n === "string") { toast(`Couldn't go there: ${n}`, 4000); return false; }
      if (now) n.blank = now.blank;
      view = n;
      renderThread();
      return true;
    };
    return {
      at: () => (shown() ?? g.part(v.chat))?.from ?? 0,
      async find(query: string, o: SearchOptions) {
        const r = await g.call(v.chat, "chat.search", { conversation: v.chat, query, matchCase: !!o.matchCase, wholeWord: !!o.wholeWord }), a = r.result as { hits?: unknown; more?: unknown; reading?: unknown; unread?: unknown } | undefined;
        if (!Array.isArray(a?.hits)) return null;
        const hits = a.hits.slice(0, 2000).filter((h) => typeof h?.entry === "string" && Number.isSafeInteger(h.seq) && Number.isSafeInteger(h.n) && h.n > 0 && ["text", "summary", "body"].includes(h.field));
        const l = hits.map((h): FarHit => ({ seq: h.seq, entry: h.entry, field: h.field, key: typeof h.key === "string" ? h.key : "", piece: Number.isSafeInteger(h.piece) ? h.piece : 0, n: h.n }));
        found = { chat: v.chat, rows: new Map(l.filter((h) => h.field !== "text").map((h) => [h.seq, h])) };
        return { hits: l, more: a.more === true || !!a.reading || !!a.unread || hits.some((h) => h.more === true) };
      },
      go: async (seq: number) => (await to(seq)) && (await filled(v.chat, seq, found.chat === v.chat ? found.rows.get(seq) : undefined)),
    };
  };

  // (hosts' chats are in the next UI only: the classic page stays as it was)
  if (uiNext()) {
    hooks.threadInstead.push((t) => { const v = shown(); return v && v.chat === t.id ? drawnOf(v) : null; });
    hooks.threadRender.push(() => { if (view && view.chat !== state.current) view = null; button(); atFoot(); queueMicrotask(look); });
    hooks.toStart.push(() => { const v = shown(); if (stays(state.current) || (v ? !v.from : !g.part(state.current))) return false; void start(); return true; });
    hooks.sent.push(() => void latest());
    hooks.start.push(() => { log().addEventListener("scroll", look, { passive: true }); addEventListener("resize", look); });
  }

  /** Whether the live chat has one of its events, and what begins there to its end. */
  const hereLive = (chat: string, seq: number) => { const p = g.part(chat); return g.whole(chat) && (!p || (seq > p.from && begun(p.events as LogEvent[], seq))); };

  return {
    /** Ready to show a chat at one of its events: with only what's around it, unless the chat is here that far. Shown by
     *  show(), as that chat becomes the one shown. Or why not. */
    async open(chat: string, seq: number): Promise<{ show(): void } | string> {
      const live = { show: () => { if (view?.chat === chat) view = null; } };
      const v = shown();
      if (v?.chat === chat && seq > v.from && seq <= v.to && begun(v.events, seq) && ended(v.events, seq)) return { show: () => { view = v; } };
      const have = await g.have(chat);
      // (0: what's here of the chat has it, or this browser's copy)
      if (!seq) return live;
      if (hereLive(chat, seq) || (have.last >= seq && have.from < seq && !g.part(chat))) return live;
      const n = await around(chat, seq);
      if (typeof n === "string") return n;
      // (that reaches the chat's end: it's the live chat)
      if (n.to >= n.last && !stays(chat)) return { show: () => { if (view?.chat === chat) view = null; g.take(chat, n.blank, n.from, n.events); } };
      return { show() { if (view?.chat === chat) n.blank = view.blank; view = n; setTimeout(look, 300); } };
    },
    /** A chat went from this page. */
    gone(chat: string) { if (view?.chat === chat) view = null; },
    /** What the page has for a chat only looked at far back, never loaded: null for any other. */
    blank: (chat: string): Thread | null => (view?.chat === chat && !g.begun(chat) ? view.blank : null),
    /** the thread shown in place of the chat's, or null */
    thread: (): Thread | null => { const v = shown(); return v ? drawnOf(v) : null; },
    whole, look, put, fill,
    /** Much came in the chat since it was read here, and only its end is here from now on. Where the person is reading
     *  further up in it, that stays in sight, as a view. */
    behind(chat: string) {
      const p = chat !== state.current || shown() || drawnChat() !== chat || nearEnd() || !leftAt(chat) ? null : g.events(chat);
      if (!p) return;
      const v = viewOf(chat, p.from, { events: [...p.events], last: Math.max(p.from + p.events.length + 1, lastOf(chat)) });
      still(() => { view = v; button(); renderThread(); });
    },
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
        const t = fold(v);
        if (shown() !== v) { v.thread = t; return; }
        const box = log(), end = box.scrollHeight - box.scrollTop - box.clientHeight < END;
        still(() => { v.thread = t; renderThread(); });
        if (end) scrollToEnd(true);
      });
    },
    state: () => (view ? { chat: view.chat, from: view.from, to: view.to, last: view.last, latest: view.latest, shown: shown() === view } : null),
  };
}
/** Whether a chat's view stays as its end is reached (the person reads that chat in the Turns view, which would take its
 *  place): till they jump to the latest. */
let stays: (chat: string) => boolean = () => false;
export const setStays = (f: typeof stays) => { stays = f; };
