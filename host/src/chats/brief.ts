// What a page needs before a tool's row is opened. The original is always in the log at the same seq.
import type { LogEvent } from "./log.ts";

const withEvent = (e: LogEvent, event: Record<string, unknown>): LogEvent => ({ ...e, params: { ...e.params, event } });
const turnEvent = (e: LogEvent) => e.method === "turn.event" ? e.params.event as Record<string, unknown> | undefined : undefined;

export function briefEvent(e: LogEvent): LogEvent {
  const v = turnEvent(e);
  if (v?.type === "tool_call_started" && typeof v.input === "string" && v.input.length > 200) {
    return withEvent(e, { ...v, input: v.input.slice(0, 200), input_left: v.input.length });
  }
  if (v?.type !== "tool_call_finished") return e;
  const body = typeof v.body === "string" && v.body.length > 200 ? v.body.length : 0;
  const diff = v.diff ? JSON.stringify(v.diff).length : 0;
  if (!body && diff <= 1000) return e;
  const short = { ...v };
  if (body) { delete short.body; short.body_left = body; }
  if (diff > 1000) { delete short.diff; short.diff_left = diff; }
  return withEvent(e, short);
}

const size = (e: LogEvent) => Buffer.byteLength(JSON.stringify(e));
const left = (e: LogEvent) => withEvent(e, { type: "turn_usage", left: true });

/** In either direction the last usage of each turn on this page stays whole. Going forward, shorten the previous
 *  one only if its successor fits. No lookahead into another chunk, and no changes to the log's live events. */
export function briefPage(events: LogEvent[], limit: number, backwards: boolean) {
  const usage = new Map<string, { at: number; bytes: number }>();
  let bytes = 2; // brackets of the events array
  return (e: LogEvent) => {
    const turn = turnEvent(e)?.type === "turn_usage" && typeof e.params.turn_id === "string" ? e.params.turn_id : undefined;
    const last = turn === undefined ? undefined : usage.get(turn);
    const next = last && backwards ? left(e) : briefEvent(e);
    const n = size(next);
    let total = bytes + (events.length ? 1 : 0) + n;
    if (last && !backwards) {
      const shorter = left(events[last.at]);
      total += size(shorter) - last.bytes;
      if (total > limit) return false;
      events[last.at] = shorter;
    } else if (events.length && total > limit) return false;
    if (turn !== undefined && (!backwards || !last)) usage.set(turn, { at: events.length, bytes: n });
    events.push(next);
    bytes = total;
    return true;
  };
}
