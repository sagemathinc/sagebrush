// What a page is given of a long conversation it opens at its end (chat.events with `end`, verbs/chat.ts).
//   - In short (`brief`): a tool's row shows its name, its summary and how it went. What went in (but its first letters)
//     and what came out, most of a long log, are left out of the event, which says how long they are (input_left,
//     body_left, diff_left); the page asks for that event as the row is opened (chat.body). The log always has it whole.
//   - Its lead: the events before the page's first that something in it, or something that's still open, is about. A page
//     that has only the end makes the thread from them and the events after: the question an answer is to, the message a
//     receipt is for, what a tool that finished had been called with, how the turn it begins in began, whether it's over
//     and else which of its tools still run, and the words of a message it begins in the middle of. And, however far back, the messages that still wait and the open questions.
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

/** a tool event's call, in its line */
const CALL_RE = /"call":("(?:[^"\\]|\\.)*")/;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** The lead of `page` (events in order, without a gap; `first`: the number its first has, or would have). `waits`: the
 *  messages that still wait; `open`: the open questions. In order. `cut`: there was more than it holds. A log is read back
 *  a chunk at a time, only as far as something is looked for, and the host's other work goes on between them. */
export async function leadOf(l: ConversationLog, page: readonly LogEvent[], first: number, waits: readonly string[], open: readonly string[]): Promise<{ events: LogEvent[]; cut: boolean }> {
  /** messages, questions, tool calls, turns' beginnings looked for; and messages' words */
  const msgs = new Set<string>(), asks = new Set<string>(), calls = new Set<string>(), turns = new Set<string>(), words = new Map<string, { events: LogEvent[]; bytes: number }>();
  /** the turns looked for whose end hasn't been seen; and the tool calls known to be (`"<call>"`) */
  const runs = new Set<string>(), over = new Set<string>();
  /** the turns whose beginning is found: the messages just before it may be its own (in a log from before turn_started
   *  named them) */
  const began = new Set<string>();
  /** a turn's event is on the page: else the nearest above says whether it's in one */
  let any = false;
  {
    const has = new Set<string>(), key = (k: string, id: string) => `${k} ${id}`;
    const need = (k: string, id: string | undefined, to: { add(id: string): unknown }) => { if (id !== undefined && !has.has(key(k, id))) to.add(id); };
    for (const e of page) {
      const p = e.params, v = eventOf(e), turn = str(p.turn_id);
      if (e.method === "chat.message") { need("ask", str(p.answers), asks); has.add(key("msg", String(p.id))); }
      // (one taken back isn't shown)
      else if (e.method === "chat.receipt") { if (p.reason !== "withdrawn") need("msg", str(p.id), msgs); }
      else if (e.method === "chat.ask") has.add(key("ask", String(p.id)));
      else if (v && turn !== undefined) {
        if (v.type === "turn_started") { has.add(key("turn", turn)); if (Array.isArray(p.messages)) for (const m of p.messages) need("msg", str(m), msgs); else if (!any) began.add(turn); }
        else if (!turns.has(turn) && !has.has(key("turn", turn))) { turns.add(turn); runs.add(turn); }
        any = true;
        if (v.type === "turn_finished") runs.delete(turn);
        if (v.type === "tool_call_started") has.add(key("call", String(v.call)));
        else if (v.type === "tool_call_finished" || v.type === "tool_output") { need("call", str(v.call), calls); if (v.type === "tool_call_finished") over.add(JSON.stringify(v.call)); }
        else if (v.type === "message_revised") has.add(key("words", String(v.message)));
        else if (v.type === "text_delta") need("words", str(v.message), { add: (id) => { if (!words.has(id)) words.set(id, { events: [], bytes: 0 }); } });
      }
    }
    for (const id of waits) need("msg", id, msgs);
    for (const id of open) need("ask", id, asks);
  }
  const out: LogEvent[] = [], said: LogEvent[] = [];
  let room = LEAD_BYTES, cut = false;
  const put = (e: LogEvent) => { const n = Buffer.byteLength(JSON.stringify(e)); if (n > room) { cut = true; return; } room -= n; out.push(e); };
  for (const lines of l.back(first)) {
    if (!msgs.size && !asks.size && !calls.size && !turns.size && !words.size && !began.size && any) break;
    // (only the lines with one of these are parsed)
    const quoted = (s: Iterable<string>) => [...s].map((x) => JSON.stringify(x));
    let ids = quoted([...msgs, ...asks, ...calls, ...words.keys()]), its = quoted([...turns, ...began]);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i], tool = runs.size && line.includes('"tool_call_') ? CALL_RE.exec(line)?.[1] : undefined;
      if (!any && line.includes('"method":"turn.event"')) {
        any = true;
        const { params: p } = JSON.parse(line) as LogEvent, turn = str(p.turn_id);
        if (turn !== undefined && (p.event as Ev | undefined)?.type !== "turn_finished") { turns.add(turn); runs.add(turn); its = quoted([...turns, ...began]); i++; continue; }
      }
      // (in the turn that runs: a call without its end)
      if (tool && line.includes('"tool_call_finished"')) over.add(tool);
      const still = tool !== undefined && !over.has(tool) && line.includes('"tool_call_started"');
      if (began.size && line.includes('"method":"turn.event"') && !quoted(began).some((x) => line.includes(x))) { began.clear(); its = quoted(turns); }
      if (!still && !ids.some((x) => line.includes(x)) && !((line.includes('"method":"chat.') || line.includes('"turn_started"') || line.includes('"turn_finished"')) && its.some((x) => line.includes(x)))) continue;
      const e = JSON.parse(line) as LogEvent, p = e.params, v = eventOf(e), id = str(p.id) ?? "", turn = str(p.turn_id) ?? "";
      if (e.method === "chat.message") {
        if (!msgs.has(id) && !began.has(turn)) continue;
        put(e); msgs.delete(id);
        if (typeof p.answers === "string") asks.add(p.answers);
      } else if (e.method === "chat.receipt") {
        // (what became of it since; and what waited for the turn that began)
        if (msgs.has(id)) put(e);
        else if (p.state === "started" && (turns.has(turn) || began.has(turn))) { put(e); msgs.add(id); }
        else continue;
      } else if (e.method === "chat.ask") { if (!asks.delete(id)) continue; put(e); }
      else if (v?.type === "turn_started" && turns.delete(turn)) { put(e); runs.delete(turn); began.add(turn); if (Array.isArray(p.messages)) for (const m of p.messages) if (typeof m === "string") msgs.add(m); }
      // (it was over before the event that told of it: a model's step back is written after its turn's end)
      else if (v?.type === "turn_finished" && runs.delete(turn)) put(e);
      else if (v?.type === "tool_call_started" && (calls.delete(String(v.call)) || (still && runs.has(turn)))) put(brief(e));
      else if ((v?.type === "text_delta" || v?.type === "message_revised") && words.has(String(v.message))) {
        const w = words.get(String(v.message))!;
        w.events.push(e); w.bytes += Buffer.byteLength(line);
        // (all of them, from the message's beginning, or none)
        if (v.type === "message_revised") { words.delete(String(v.message)); said.push(...w.events); }
        else if (w.bytes > WORDS_BYTES) { words.delete(String(v.message)); cut = true; }
      } else continue;
      ids = quoted([...msgs, ...asks, ...calls, ...words.keys()]); its = quoted([...turns, ...began]);
    }
    await new Promise<void>((r) => setImmediate(r));
  }
  return { events: [...out, ...said].sort((a, b) => a.seq - b.seq), cut };
}
