// What of each chat the person has read (chat.read, chat.turns), kept once, here, so that all their devices show the same:
// ranges of the log's own numbers, and the items marked unread again (web/workspace/agent-chat/turn-lines.ts TurnReads).
//   - It's a file in the chat's folder, read.json: the only copy, unlike turns.json, which is made from the log.
//   - No clock: `rev` counts the changes, and each mark has the rev it was made at. Reading an item takes its mark away only
//     when the page that read it had seen that mark, so a call that comes again, or late from a device that was away,
//     undoes no newer mark.
//   - A chat that had events before anything was kept here (`base`: the last of them): what of those is read isn't known,
//     and they count as read, until a browser's old marks (`was`) say it. Later ones only ever add what that browser had read.
//   - A number is read only once it's in the log. A power cut can cost a log its last events, and the next ones have
//     their numbers: what's kept is cut back to the log before the next event counts.
import { join } from "node:path";
import { addRanges, fromMarks, inRanges, isMarked, type OldMarks, type TurnLine, type TurnReads, wasUnread } from "../../../web/workspace/agent-chat/turn-lines.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import type { ConversationLog, LogEvent } from "./log.ts";

type Range = [number, number];
type Kept = { rev: number; ranges: Range[]; /** each with the rev it was made at */ marked: Record<string, number>; base?: number };
const isRange = (r: unknown): r is Range => Array.isArray(r) && r.length === 2 && r.every(Number.isSafeInteger) && r[0] >= 1 && r[0] <= r[1];
const READ: StateFormat<Kept | null> = {
  name: "what of a chat is read", version: 1, initial: () => null,
  check(d) {
    const k = d as Kept;
    if (!k || !Number.isSafeInteger(k.rev) || !Array.isArray(k.ranges) || !k.ranges.every(isRange) || !k.marked || typeof k.marked !== "object" || !Object.values(k.marked).every(Number.isSafeInteger) || (k.base !== undefined && !Number.isSafeInteger(k.base))) throw new Error("its fields aren't as they should be");
    return k;
  },
};
export type ReadCall = { /** what the page last saw */ rev: number; ranges?: Range[]; unread?: string; was?: OldMarks };
export type Reads = TurnReads & { ranges: Range[]; marked: string[]; rev: number; unknown?: true };

export class ReadMarks {
  /** (by the log itself: one opened again is read again) */
  private all = new WeakMap<ConversationLog, { k: Kept; /** its file is there and can't be used: it's left as it is */ why?: string }>();
  constructor(private o: { get: (id: string) => ConversationLog | null; log?: (s: string) => void }) {}
  private file = (l: ConversationLog) => join(l.dir, "read.json");

  /** `last`: the last event that what's kept can be about. */
  private of(l: ConversationLog, last = l.last) {
    let x = this.all.get(l);
    if (x) return x;
    let k: Kept | null = null, why: string | undefined;
    try { k = readState(this.file(l), READ); }
    catch (e) { why = (e as Error).message; this.o.log?.(`[read] what of a chat is read isn't known: ${why}`); }
    const fresh = !k, end = k ? Math.max(k.ranges.at(-1)?.[1] ?? 0, k.base ?? 0) : 0;
    k ??= { rev: 0, ranges: [], marked: {}, ...(last ? { base: last } : {}) };
    if (end > last) k = { ...k, rev: k.rev + 1, ranges: k.ranges.filter((r) => r[0] <= last).map(([a, b]) => [a, Math.min(b, last)]), ...(k.base === undefined ? {} : { base: Math.min(k.base, last) }) };
    this.all.set(l, (x = { k, ...(why ? { why } : {}) }));
    // (written also for a chat with no events yet: after a restart it's known that it began here)
    if (!why && (fresh || end > last)) try { this.write(l, k); } catch (e) { this.o.log?.(`[read] not written: ${(e as Error).message}`); }
    return x;
  }
  private write(l: ConversationLog, k: Kept) { writeState(this.file(l), READ, k); }

  /** An event, as it's logged (chats.ts onEvent). */
  added(e: LogEvent) { const l = this.o.get(String(e.params.conversation)); if (l && !this.all.has(l)) this.of(l, e.seq - 1); }

  /** What's read of it, as the pages have it. */
  reads(l: ConversationLog): Reads {
    const { k } = this.of(l);
    return { rev: k.rev, ranges: k.base ? addRanges(k.ranges, [[1, k.base]]) : k.ranges, marked: Object.keys(k.marked), ...(k.base ? { unknown: true } : {}) };
  }

  /** The person read some of it, or marked an item unread. `lines`: the chat's now. True when it changed something; throws
   *  when it can't be kept, and then nothing changed. */
  read(l: ConversationLog, lines: readonly TurnLine[], c: ReadCall): boolean {
    const x = this.of(l), k = x.k, rev = k.rev + 1;
    if (x.why) throw new Error(`what's read of this chat can't be kept: ${x.why}`);
    let ranges = k.ranges, base = k.base;
    const marked = { ...k.marked }, more: Range[] = (c.ranges ?? []).filter((r) => r[0] <= l.last).map(([a, b]) => [a, Math.min(b, l.last)]);
    if (c.was) {
      if (base) {
        const f = fromMarks(lines, c.was);
        ranges = addRanges(ranges, f.ranges, lines); base = undefined;
        for (const m of f.marked) if (!Object.hasOwn(marked, m)) marked[m] = rev;
      } else ranges = addRanges(ranges, lines.filter((n) => n.news && !wasUnread(n, c.was!)).map((n) => [n.news!, n.news!] as Range), lines);
    }
    if (more.length) {
      const seen = addRanges([], more);
      ranges = addRanges(ranges, more, lines);
      for (const n of lines) if (n.news && inRanges(seen, n.news)) for (const m of [n.id, ...(n.keys ?? [])]) if (Object.hasOwn(marked, m) && marked[m] <= c.rev) delete marked[m];
    }
    if (c.unread !== undefined) { const n = lines.find((n) => isMarked(n, [c.unread!])); if (n) marked[c.unread] = rev; }
    // (marks of what isn't in the chat any more)
    const there = new Set(lines.flatMap((n) => [n.id, ...(n.keys ?? [])]));
    for (const m of Object.keys(marked)) if (!there.has(m)) delete marked[m];
    const next: Kept = { rev, ranges, marked, ...(base ? { base } : {}) };
    if (JSON.stringify({ ...next, rev: k.rev }) === JSON.stringify({ rev: k.rev, ranges: k.ranges, marked: k.marked, ...(k.base ? { base: k.base } : {}) })) return false;
    this.write(l, next);
    x.k = next;
    return true;
  }
}
