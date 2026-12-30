// What a page is given of a long conversation it opens at its end (chat.events with `end`, verbs/chat.ts).
//   - In short (`brief`): a tool's row shows its name, its summary and how it went. What went in (but its first letters)
//     and what came out, most of a long log, are left out of the event, which says how long they are (input_left,
//     body_left, diff_left); the page asks for that event as the row is opened (chat.body). The log always has it whole.
//   - Its lead: the events before the page's first that something in it, or something that's still open, is about. A page
//     that has only the end makes the thread from them and the events after (web/workspace/hostlink/host-chats.ts, ingest),
//     so it's made of what that reads: of each message, question, turn and tool call the page or what's open names, all the
//     events, in their order. Of a turn, all but what was said and done in it: there, only the words of a message the page
//     begins in the middle of, the calls whose end is on the page, and those that still run. A message sent again has its
//     last sending, and what's before that only if it's near.
import type { ConversationLog, LogEvent } from "./log.ts";

/** the letters of a tool's input or output that a page is given as they are */
const SHORT = 200;
/** …and of a diff, as JSON */
const SHORT_DIFF = 1000;
/** the most a lead holds, as JSON, beside a message's words before the page; and those (longer: none of them) */
export const LEAD_BYTES = 2 * 1024 * 1024, WORDS_BYTES = 512 * 1024;

type Ev = Record<string, unknown>;
const eventOf = (e: LogEvent): Ev | undefined => (e.method === "turn.event" && e.params.event && typeof e.params.event === "object" ? (e.params.event as Ev) : undefined);
const withEvent = (e: LogEvent, event: Ev): LogEvent => ({ ...e, params: { ...e.params, event } });

/** An event in short: itself, if there's nothing to leave out. */
export function brief(e: LogEvent): LogEvent {
  const v = eventOf(e);
  if (v?.type === "tool_call_started" && typeof v.input === "string" && v.input.length > SHORT) {
    // (its first letters: a row without a summary is named by its code's first line)
    return withEvent(e, { ...v, input: v.input.slice(0, SHORT), input_left: v.input.length });
  }
  if (v?.type !== "tool_call_finished") return e;
  const { body, diff, ...rest } = v, b = typeof body === "string" && body.length > SHORT ? body.length : 0, d = diff ? JSON.stringify(diff).length : 0, cut = d > SHORT_DIFF;
  if (!b && !cut) return e;
  return withEvent(e, { ...rest, ...(b ? { body_left: b } : body === undefined ? {} : { body }), ...(cut ? { diff_left: d } : diff === undefined ? {} : { diff }) });
}

/** An event's method and its turn event's type, in its line as the log writes it. A quote within a text is escaped there, so
 *  no text can look like these; a line written in another order is parsed. */
const HEAD_RE = /^\{"seq":\d+,"t":\d+,"method":"([^"\\]*)"/, TYPE_RE = /"event":\{"type":"([^"\\]*)"(?:,"call":("(?:[^"\\]|\\.)*"))?/;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
/** what was said and done in a turn: never a turn's own */
const WITHIN = new Set(["text_delta", "thinking_delta", "message_revised", "message_truncated", "tool_call_started", "tool_output", "tool_call_finished", "artifact"]);
/** The kinds of a turn's own events of which a later one takes an earlier one's place: only the latest is needed. (A turn
 *  of hours has thousands of them.) Undefined: each counts. */
function replaces(v: Ev): string | undefined {
  const has = (...k: string[]) => k.filter((x) => typeof v[x] === "string").join();
  switch (v.type) {
    case "turn_usage": return typeof (v.usage as Ev | undefined)?.output_tokens === "number" ? "usage" : undefined;
    // (each time it was ready adds how long that took)
    case "model_prep": return typeof v.text === "string" && v.state !== "ready" ? "prep" : undefined;
    case "turn_info": return `info ${has("model", "effort")}`;
    case "turn_meta": return `meta ${has("subject", "priority")}`;
    case "turn_state": case "turn_speed": return `${String(v.type)}`;
  }
  return undefined;
}

export type OpenQuestion = { id: string; /** when it was asked, and its words: one asked before questions had ids is known by them */ at?: number; text?: string };
/** The lead of `page` (events in order, without a gap; `first`: the number its first has, or would have). `waits`: the
 *  messages that still wait, each with the turn that couldn't begin for it; `open`: the open questions; `about`: messages
 *  asked about. In order. `cut`: there was more than it holds. A log is read back a chunk at a time, only as far as something
 *  is looked for, and the host's other work goes on between them. */
export async function leadOf(l: ConversationLog, page: readonly LogEvent[], first: number, waits: readonly string[], open: readonly OpenQuestion[], about: readonly string[] = []): Promise<{ events: LogEvent[]; cut: boolean }> {
  // ---- what's looked for from the start
  const msgs = new Set<string>([...waits, ...about]), asks = new Set<string>(), calls = new Set<string>(), turns = new Set<string>();
  const words = new Map<string, { turn: string; events: LogEvent[]; bytes: number; from: number; done: boolean; cut?: true }>();
  /** what begins on the page */
  const here = { msg: new Set<string>(), ask: new Set<string>(), turn: new Set<string>(), call: new Set<string>(), words: new Set<string>() };
  /** the turns whose tools may still run, and the calls known to be over (as in their line) */
  const runs = new Set<string>(), over = new Set<string>();
  /** turns from before turn_started named its messages: those just before it may be its own, up to another turn's event */
  const unnamed = new Set<string>();
  /** a turn's event is on the page (or no page is given): else the nearest above says whether it's in one */
  let any = !page.length;
  for (const e of page) {
    const p = e.params, v = eventOf(e), turn = str(p.turn_id), id = str(p.id);
    if (e.method === "chat.message" && id !== undefined) { here.msg.add(id); if (typeof p.answers === "string" && !here.ask.has(p.answers)) asks.add(p.answers); }
    else if (e.method === "chat.receipt" && id !== undefined) {
      // (one taken back isn't shown, whatever came before that)
      if (p.state === "dropped" && p.reason === "withdrawn") { msgs.delete(id); here.msg.add(id); } else if (!here.msg.has(id)) msgs.add(id);
    }
    else if (e.method === "chat.ask" && id !== undefined) here.ask.add(id);
    else if (v && turn !== undefined) {
      if (v.type === "turn_started") { here.turn.add(turn); if (Array.isArray(p.messages)) for (const m of p.messages) { if (typeof m === "string" && !here.msg.has(m)) msgs.add(m); } else if (!any) unnamed.add(turn); }
      else if (!here.turn.has(turn) && !turns.has(turn)) { turns.add(turn); runs.add(turn); }
      any = true;
      if (v.type === "turn_finished") runs.delete(turn);
      const call = str(v.call), m = str(v.message);
      if (call !== undefined) { if (v.type === "tool_call_started") here.call.add(call); else { if (!here.call.has(call)) calls.add(call); if (v.type === "tool_call_finished") over.add(JSON.stringify(call)); } }
      if (m !== undefined) {
        // (written anew: its place is where it began, its words are these)
        const anew = v.type === "message_revised" ? Number(v.revision) || 1 : 0;
        if (anew === 1) here.words.add(m); else if (!here.words.has(m) && !words.has(m)) words.set(m, { turn, events: [], bytes: 0, from: anew, done: false });
      }
    }
  }
  const olds = open.filter((q) => !here.ask.has(q.id));

  // ---- what was met on the way back, whoever it turns out to be about: a message's receipts go by before the event that
  //      says that it's needed
  type Met = { events: LogEvent[]; /** where it began was met */ from?: LogEvent };
  const met = { msg: new Map<string, Met>(), turn: new Map<string, Met & { last: Set<string> }>(), call: new Map<string, Met>(), ask: new Map<string, LogEvent>() };
  const of = <T>(m: Map<string, T>, k: string, make: () => T): T => { let x = m.get(k); if (!x) m.set(k, (x = make())); return x; };
  const oldKey = (at: unknown, text: unknown) => `at ${String(at)} ${String(text)}`;
  const look = (line: string) => {
    let e: LogEvent | undefined;
    const parse = () => (e ??= JSON.parse(line) as LogEvent);
    const method = HEAD_RE.exec(line)?.[1] ?? parse().method;
    if (method === "chat.message" || method === "chat.receipt" || method === "chat.ask") {
      const p = parse().params, id = str(p.id);
      if (method === "chat.ask") { met.ask.set(id ?? oldKey(e!.t, p.text), e!); return; }
      if (id === undefined) return;
      const m = of(met.msg, id, (): Met => ({ events: [] }));
      m.events.push(e!);
      // (one taken back isn't shown: no more of it is needed)
      if (method === "chat.message" || (p.state === "dropped" && p.reason === "withdrawn")) m.from ??= e!;
      return;
    }
    if (method === "chat.stop") { const t = str(parse().params.turn_id); if (t !== undefined) of(met.turn, t, () => ({ events: [], last: new Set<string>() })).events.push(e!); return; }
    if (method !== "turn.event") return;
    const head = TYPE_RE.exec(line), type = head?.[1] ?? str(eventOf(parse())?.type) ?? "";
    // (the nearest turn event above a page with none)
    if (!any || unnamed.size) {
      const t = str(parse().params.turn_id);
      if (!any && t !== undefined) { any = true; if (type !== "turn_finished") { turns.add(t); runs.add(t); } }
      for (const x of unnamed) if (x !== t) unnamed.delete(x);
    }
    if (type.startsWith("tool_")) {
      const quoted = head?.[2] ?? JSON.stringify(str(eventOf(parse())?.call) ?? ""), call = JSON.parse(quoted) as string;
      if (type === "tool_call_finished") over.add(quoted);
      const runsOn = type === "tool_call_started" && runs.size > 0 && !over.has(quoted) && runs.has(str(parse().params.turn_id) ?? "");
      if (runsOn) calls.add(call);
      if (!calls.has(call)) return;
      const c = of(met.call, call, (): Met => ({ events: [] }));
      if (c.from) return;
      c.events.push(parse());
      if (type === "tool_call_started") c.from = e!;
      return;
    }
    if (type === "text_delta" || type.startsWith("message_")) {
      if (!words.size) return;
      const v = eventOf(parse())!, w = words.get(String(v.message));
      if (!w || w.done) return;
      const rev = typeof v.revision === "number" ? v.revision : 1;
      // (words that were written anew since aren't needed)
      if (type === "text_delta" && rev < w.from) return;
      if (type === "message_revised") { w.from = Math.max(w.from, rev); if (rev <= 1) w.done = true; }
      w.events.push(e!); w.bytes += Buffer.byteLength(line);
      // (all of them, from the message's beginning, or none)
      if (w.bytes > WORDS_BYTES) { w.events = []; w.done = w.cut = true; }
      return;
    }
    if (WITHIN.has(type)) return;
    const { turn_id, messages } = parse().params, turn = str(turn_id), v = eventOf(e!);
    if (turn === undefined || !v) return;
    const t = of(met.turn, turn, () => ({ events: [], last: new Set<string>() }));
    if (type === "turn_started") {
      t.from ??= e!; runs.delete(turn);
      if (!Array.isArray(messages)) unnamed.add(turn);
      for (const w of words.values()) if (w.turn === turn) w.done = true;
    } else if (type === "turn_finished") { runs.delete(turn); t.last.clear(); } // (what's said of one that's over may count for nothing)
    else { const k = replaces(v); if (k !== undefined) { if (t.last.has(k)) return; t.last.add(k); } }
    t.events.push(e!);
  };

  // ---- what of it is needed, and whether something is still to be found
  const needed = (): { events: LogEvent[]; all: boolean } => {
    let all = any && [...calls].every((c) => met.call.get(c)?.from) && [...words.values()].every((w) => w.done);
    const out = new Map<number, LogEvent>(), put = (l: readonly LogEvent[] | undefined) => { for (const e of l ?? []) out.set(e.seq, e); };
    const ms = new Set(msgs), ts = new Set(turns), qs = new Set(asks);
    // (one that waits: with the turn that couldn't begin for it, which says why)
    for (const id of waits) { const m = met.msg.get(id)?.events.find((e) => typeof e.params.turn_id === "string" && (e.method === "chat.message" || e.params.state === "started")); if (m && met.turn.has(m.params.turn_id as string)) ts.add(m.params.turn_id as string); }
    for (const t of new Set([...ts, ...here.turn])) {
      const x = met.turn.get(t), its = x?.from?.params.messages;
      put(x?.events);
      if (ts.has(t) && !x?.from) all = false;
      if (Array.isArray(its)) for (const m of its) if (typeof m === "string") ms.add(m);
      if (unnamed.has(t)) all = false;
    }
    for (const [id, m] of met.msg) for (const { seq, method, params: p } of m.events) {
      const t = str(p.turn_id);
      // (what went into it while it ran; what it began with, where it doesn't say; and guidance on its way into it)
      if (t !== undefined && (ts.has(t) || here.turn.has(t)) && (method === "chat.message" || p.state === "started" || p.state === "delivered")) ms.add(id);
      if (method === "chat.message" && p.steer === true && [...turns].some((x) => seq > (met.turn.get(x)?.from?.seq ?? Infinity))) ms.add(id);
    }
    for (const id of ms) {
      if (here.msg.has(id)) continue;
      const m = met.msg.get(id);
      put(m?.events);
      if (!m?.from) all = false;
      const q = m?.from?.params.answers;
      if (typeof q === "string" && !here.ask.has(q)) qs.add(q);
    }
    for (const id of qs) { const q = met.ask.get(id); if (q) put([q]); else all = false; }
    for (const q of olds) { const x = met.ask.get(q.id) ?? met.ask.get(oldKey(q.at, q.text)); if (x) put([x]); else all = false; }
    for (const c of calls) put(met.call.get(c)?.events);
    return { events: [...out.values()].sort((a, b) => a.seq - b.seq), all };
  };
  let need = needed();
  for (const lines of l.back(first)) {
    if (need.all) break;
    for (let i = lines.length - 1; i >= 0; i--) look(lines[i]);
    need = needed();
    await new Promise<void>((r) => setImmediate(r));
  }
  // ---- the latest of it, as much as a lead holds
  const out: LogEvent[] = [];
  let room = LEAD_BYTES, cut = [...words.values()].some((w) => w.cut);
  for (const was of need.events.reverse()) { const e = brief(was), n = Buffer.byteLength(JSON.stringify(e)); if (n > room) { cut = true; continue; } room -= n; out.push(e); }
  return { events: [...out, ...[...words.values()].flatMap((w) => w.events)].sort((a, b) => a.seq - b.seq), cut };
}
