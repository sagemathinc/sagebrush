// A chat on a host, far back (the next UI): a result of Search chats, or a match of find in this chat, that this browser
// hasn't loaded opens with only the events around it, and scrolling on loads more, up and down. It's a view of its own,
// drawn in place of the chat's live end, which it never touches: that goes on as it was (host-agents.ts), or, in a chat
// never opened here, isn't loaded at all until the person goes there. Messages that arrive meanwhile, the agent's
// questions and whether it's working are the live chat's as ever; a message the person sends, "Jump to latest", and
// scrolling to the end lead back to it.
//   - A view is one stretch of the host's log without a gap (chat.events), made into a thread again whenever it grows
//     (hostlink/host-chats.ts foldEvents). What's on the screen stays where it is as more comes above or below it.
//   - Jump to latest shows the chat's last events at once, also while the rest of a long chat is still being read; then
//     the live chat takes its place.
import type { Thread, Turn, UserEntry } from "../../workspace/agent-chat/events";
import { newThread } from "../../workspace/agent-chat/events";
import { foldEvents, isEvent, why, type AgentKind, type LogEvent } from "../../workspace/hostlink/host-chats";
import type { Reply } from "../../workspace/hostlink/host-client";
import type { SearchOptions } from "../../workspace/agent-chat/search";
import type { FarHit, WholeChat } from "../chat-search-ui";
import { $, toast } from "./dom";
import { hooks } from "./hooks";
import { drawnThread, renderAll, renderThread, renderedNode, scrollToEnd } from "./render";
import { state } from "./session";
import { uiNext } from "./ui-flag";

/** the events around a result, before it and from it on; and how many more at a time */
const BEFORE = 150, AFTER = 250, MORE = 400;
/** the most read for a result, to the end of the words it's in, in characters of the events: a long answer that came a
 *  few letters at a time has thousands of them, and all of it is needed to mark the match in it */
const RESULT_MAX = 16_000_000;
const sizeOf = (events: LogEvent[]) => events.reduce((n, e) => n + JSON.stringify(e.params).length, 0);
/** a chat with no more than this many events still to come is loaded as ever */
const NEAR = 1000;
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
  /** how far the live chat is here: its last event (0: none of it), also in its kept copy */
  have(chat: string): Promise<number>;
  /** whether the live chat is all here */
  whole(chat: string): boolean;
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
  async function read(chat: string, after: number, n: number): Promise<{ events: LogEvent[]; last: number } | string> {
    const events: LogEvent[] = [];
    let last = 0, max = 500;
    while (events.length < n) {
      const at = after + events.length, r = await g.call(chat, "chat.events", { conversation: chat, after: at, max: Math.min(max, n - events.length) });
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
  /** The events around one, with all of what begins there. */
  const around = async (chat: string, seq: number): Promise<View | string> => {
    let after = Math.max(0, seq - 1 - BEFORE);
    const r = await read(chat, after, seq - 1 - after + AFTER);
    if (typeof r === "string") return r;
    let size = sizeOf(r.events);
    // (words after a steer: from their message's beginning, however far above)
    while (size < RESULT_MAX && after > 0 && after + r.events.length >= seq && !begun(r.events, seq)) {
      const n = Math.min(after, 4000, Math.max(MORE, r.events.length)), m = await read(chat, after - n, n);
      if (typeof m === "string") return m;
      if (m.events.length !== n) break;
      r.events = [...m.events, ...r.events]; after -= n;
      size += sizeOf(m.events);
    }
    for (; size < RESULT_MAX && after + r.events.length < r.last && !ended(r.events, seq); ) {
      // (more at a time the longer it is)
      const m = await read(chat, after + r.events.length, Math.min(4000, Math.max(MORE, r.events.length)));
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
  /** Draws the log again (`f`): the first thing in view that's still there is as far down as it was. */
  function still(f: () => void) {
    const box = log(), { top, bottom } = box.getBoundingClientRect(), was: { entry: string; part?: string; y: number }[] = [];
    for (const e of drawnThread().entries) {
      const n = renderedNode(idOf(e)), r = n?.getBoundingClientRect();
      if (!n || !r?.height || r.bottom <= top + 1) continue;
      if (r.top >= bottom || was.length > 40) break;
      if (e.kind === "turn") {
        const keys = partKeys(e);
        for (const p of n.querySelectorAll<HTMLElement>("[data-part]")) { const q = p.getBoundingClientRect(); if (q.height && q.bottom > top + 1 && q.top < bottom) was.push({ entry: e.turn_id, part: keys[Number(p.dataset.part)], y: q.top }); }
      }
      // (a turn by its top only where that's in view: what's missing of it comes there)
      if (e.kind === "user" || r.top >= top) was.push({ entry: idOf(e), y: r.top });
    }
    const at = box.scrollTop;
    f();
    const turns = new Map(drawnThread().entries.flatMap((e) => (e.kind === "turn" ? [[e.turn_id, partKeys(e)] as const] : [])));
    for (const a of was) {
      const n = renderedNode(a.entry), el = a.part === undefined ? n : n?.querySelector<HTMLElement>(`[data-part="${turns.get(a.entry)?.indexOf(a.part) ?? -1}"]`), r = el?.getBoundingClientRect();
      if (r?.height) { box.scrollTop += r.top - a.y; return; }
    }
    box.scrollTop = at;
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
      v.failed = { at: Date.now(), why: typeof r === "string" ? r : "the host has less than it said" };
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
    if (!v || !box.clientHeight) return;
    note();
    if (v.failed && Date.now() - v.failed.at < 2500) return;
    v.last = Math.max(v.last, lastOf(v.chat));
    const ahead = Math.max(1000, box.clientHeight), below = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (box.scrollTop < ahead && v.from > 0 && !v.busy.up) void more(v, "up");
    if (below < ahead && v.to < v.last && !v.busy.down) void more(v, "down");
    // (at the chat's end: the live chat again, once it's here)
    if (below < END && v.to >= v.last && !v.latest && !stays(v.chat)) goLive(v);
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

  /** The button over the log's end while a view is shown, and what's said over its start. */
  function button() {
    const v = shown();
    if (!jump) {
      const s = document.createElement("style");
      s.textContent = `.past-over { position: relative; height: 0; flex: none; z-index: 3; } .past-over[hidden], body.task-shown .past-over { display: none; }
        .past-over > * { position: absolute; left: 50%; transform: translateX(-50%); font: inherit; font-size: 13.5px; border-radius: 999px; background: var(--card, #fff); white-space: nowrap; max-width: calc(100% - 32px); overflow: hidden; text-overflow: ellipsis; box-sizing: border-box; }
        #past-jump button { bottom: calc(10px + var(--off, 0px)); padding: 7px 14px; border: 1px solid var(--line); color: var(--ink); box-shadow: 0 2px 8px rgba(0,0,0,.15); cursor: pointer; }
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
    const v = shown(), at = !!v && v.from > 0 && log().scrollTop < 40;
    above.hidden = !at;
    const t = !at ? "" : v.failed && !v.busy.up ? `Couldn't load earlier messages: ${v.failed.why}` : "Loading earlier messages…";
    if (above.firstChild!.textContent !== t) above.firstChild!.textContent = t;
  }

  /** For find in this chat: the whole chat, searched by its host. */
  const whole = (): WholeChat | null => {
    const v = shown();
    if (!v) return null;
    return {
      at: () => shown()?.from ?? 0,
      async find(query: string, o: SearchOptions) {
        const r = await g.call(v.chat, "chat.search", { conversation: v.chat, query, matchCase: !!o.matchCase, wholeWord: !!o.wholeWord }), a = r.result as { hits?: unknown; wakePieces?: unknown; more?: unknown; reading?: unknown; unread?: unknown } | undefined;
        if (!Array.isArray(a?.hits)) return null;
        const hits = a.hits.slice(0, 2000).filter((h) => typeof h?.entry === "string" && Number.isSafeInteger(h.seq) && Number.isSafeInteger(h.n) && h.n > 0 && ["text", "summary", "body"].includes(h.field));
        return { hits: hits.map((h): FarHit => ({ beforeWakes: a.wakePieces !== true, seq: h.seq, entry: h.entry, field: h.field, key: typeof h.key === "string" ? h.key : "", piece: Number.isSafeInteger(h.piece) ? h.piece : 0, n: h.n })), more: a.more === true || !!a.reading || !!a.unread || hits.some((h) => h.more === true) };
      },
      async go(seq: number) {
        const now = shown();
        if (!now || now.chat !== v.chat) return false;
        // (the live chat came meanwhile, whole: it's there)
        if (g.whole(v.chat)) { view = null; renderThread(); return true; }
        if (seq > now.from && seq <= now.to && begun(now.events, seq) && (now.to >= now.last || ended(now.events, seq))) return true;
        const n = await around(v.chat, seq);
        if (shown() !== now) return shown() === null && v.chat === state.current;
        if (typeof n === "string") { toast(`Couldn't go there: ${n}`, 4000); return false; }
        n.blank = now.blank;
        view = n;
        renderThread();
        return true;
      },
    };
  };

  // (hosts' chats are in the next UI only: the classic page stays as it was)
  if (uiNext()) {
    hooks.threadInstead.push((t) => { const v = shown(); return v && v.chat === t.id ? drawnOf(v) : null; });
    hooks.threadRender.push(() => { if (view && view.chat !== state.current) view = null; if (view || jump) button(); });
    hooks.sent.push(() => void latest());
    hooks.start.push(() => { log().addEventListener("scroll", look, { passive: true }); addEventListener("resize", look); });
  }

  return {
    /** Ready to show a chat at one of its events: with only what's around it, unless the chat is here that far, or nearly
     *  all of it is. Shown by show(), as that chat becomes the one shown. Or why not. */
    async open(chat: string, seq: number): Promise<{ show(): void } | string> {
      const live = { show: () => { if (view?.chat === chat) view = null; } };
      const v = shown();
      if (v?.chat === chat && seq > v.from && seq <= v.to && begun(v.events, seq) && ended(v.events, seq)) return { show: () => { view = v; } };
      const have = await g.have(chat);
      if (have >= seq || g.whole(chat) || lastOf(chat) - have <= NEAR) return live;
      const n = await around(chat, seq);
      if (typeof n === "string") return n;
      return { show() { if (view?.chat === chat) n.blank = view.blank; view = n; setTimeout(look, 300); } };
    },
    /** A chat went from this page. */
    gone(chat: string) { if (view?.chat === chat) view = null; },
    /** What the page has for a chat only looked at far back, never loaded: null for any other. */
    blank: (chat: string): Thread | null => (view?.chat === chat && !g.begun(chat) ? view.blank : null),
    /** the thread shown in place of the chat's, or null */
    thread: (): Thread | null => { const v = shown(); return v ? drawnOf(v) : null; },
    whole, look,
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
    state: () => (view ? { chat: view.chat, from: view.from, to: view.to, last: view.last, latest: view.latest, shown: shown() === view } : null),
  };
}
/** Whether a chat's view stays as its end is reached (the person reads that chat in the Turns view, which would take its
 *  place): till they jump to the latest. */
let stays: (chat: string) => boolean = () => false;
export const setStays = (f: typeof stays) => { stays = f; };
