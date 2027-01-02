// A chat's turns as the Turns view counts them, from its host's log, for its host (chat.turns) and the page alike: how
// many there are, how many unread and high, and where the oldest unread one stands. Pure, and with no words of anybody's:
// a line for each item has numbers and ids only.
//
// The items are reader-model.ts's own, made from the entries this file keeps: the same as the page's thread
// (../hostlink/host-chats.ts, read) without what was said, thought or run. test-turn-lines.mjs runs both over the same
// logs: where one of them changes, so must the other.
//
// What's READ is kept as ranges of the log's own numbers (TurnReads), with those marked unread again by name: an item is
// unread while its newest news, one number in the log, is in no range. News always comes at the log's end, so what is
// read stays read, and nobody's clock is asked. The numbers are the log's: where a log is copied, moved or restored, its
// ranges go with it, and a log that is numbered anew needs them made anew.
import { runningTurn, withTurnMeta, type Thread, type Turn, type UserEntry } from "./events";
import { messageKey } from "./preface";
import { entryKey, itemPriority, itemState, needsYou, readerItems, type ReaderItem, type ReaderState } from "./reader-model";

export type LogEvent = { seq: number; t: number; method: string; params: Record<string, unknown> };
/** One item: its key ("u:<message>" or "t:<turn>"), its message and its last turn, where each begins in the log, when
 *  something last came into it, its stamp; high; running; `none`: nothing to read in it yet. `keys`: its other entries'.
 *  `news`: the log's number of the newest thing to read in it (none: there's nothing yet): its last turn's end, or what
 *  showed that it was cut off; a prompt open in it, while it is; without a turn, its message, or that it was dropped. */
export type TurnLine = { id: string; message?: string; messageSeq?: number; turn?: string; seq: number; last: number; stamp: string; news?: number; high?: true; running?: true; none?: true; keys?: string[] };
export type TurnPlace = { no: number; seq: number; turn?: string; message?: string; messageSeq?: number };
export type TurnCounts = { turns: number; unread: number; high: number; running: boolean; first?: TurnPlace; firstHigh?: TurnPlace };
/** What of a chat is read: ranges of its log's numbers, from and to, in order, none touching another; and the items
 *  marked unread again, by the key of any entry of theirs. */
export type TurnReads = { ranges: readonly (readonly [number, number])[]; marked?: readonly string[] };
/** What it keeps between events: JSON, so a host can put it away and go on from there. */
export type TurnState = { last: number; entries: Thread["entries"]; seqs: Record<string, number> };

const ATTENTION = new Set(["open", "approved", "denied"]);
export class TurnLines {
  private t: Pick<Thread, "entries">;
  private seqs: Map<string, number>;
  /** the last event it has */
  last: number;
  constructor(was?: TurnState) { this.t = { entries: was?.entries ?? [] }; this.seqs = new Map(Object.entries(was?.seqs ?? {})); this.last = was?.last ?? 0; }
  state(): TurnState { return { last: this.last, entries: this.t.entries, seqs: Object.fromEntries(this.seqs) }; }

  private user = (id: unknown) => this.t.entries.find((x): x is UserEntry => x.kind === "user" && x.id === id);
  private put(e: UserEntry | Turn, seq: number) { this.t.entries.push(e); this.seqs.set(entryKey(e), seq); }
  private line(id: string, e: LogEvent, marker: NonNullable<UserEntry["marker"]>) { this.put({ kind: "user", id, text: "", mode: "note", time: e.t, marker }, e.seq); }
  /** The number of an entry's own event, by its key (0: not among these). */
  at = (k: string) => this.seqs.get(k) ?? 0;
  private out(id: unknown) { this.t.entries = this.t.entries.filter((x) => !(x.kind === "user" && x.id === id)); }
  private unsteer(id: unknown) { for (const x of this.t.entries) if (x.kind === "turn") x.parts = x.parts.filter((q) => !(q.kind === "steer" && q.id === id)); }

  /** The next event of the log; one it has already is left out. */
  add(e: LogEvent): void {
    if (e.seq <= this.last) return;
    this.last = e.seq;
    const p = e.params, all = this.t.entries;
    switch (e.method) {
      case "chat.message": {
        if (typeof p.id !== "string" || typeof p.text !== "string") break;
        if ((p.author === "host" || (p.author === "agent" && typeof p.from === "string")) && !this.user(p.id)) this.line(p.id, e, "woken");
        if (p.author !== "person") break;
        const steer = p.steer === true && !!runningTurn(this.t as Thread, "agent"), was = this.user(p.id);
        const n: UserEntry = { kind: "user", id: p.id, text: "", mode: steer ? "steer" : "sent", time: e.t };
        if (steer) n.receipt = "steering"; else if (typeof p.turn_id === "string") n.ran = p.turn_id;
        if (was) {
          if (was.ran && n.ran) { n.tried = [...(was.tried ?? []), was.ran]; if (was.ran === n.ran) n.tried.pop(); if (!n.tried.length) delete n.tried; }
          this.out(p.id); this.unsteer(p.id);
        }
        this.put(n, e.seq);
        break;
      }
      case "chat.receipt": {
        if (p.state === "dropped" && p.reason === "withdrawn") { this.out(p.id); break; }
        const u = this.user(p.id);
        if (!u || (u.marker && p.state !== "delivered")) break;
        if (p.state === "delivered") {
          if (!u.marker) { u.mode = "steer"; u.receipt = "delivered"; delete u.settled; }
          const turn = runningTurn(this.t as Thread, "agent");
          if (turn && !turn.parts.some((x) => x.kind === "steer" && x.id === u.id)) turn.parts.push({ kind: "steer", id: u.id });
        } else if (p.state === "queued") {
          this.unsteer(u.id); // (its turn was over before the agent had it)
          if (p.reason === "update") { u.mode = "queued"; delete u.receipt; delete u.settled; }
          else if (u.mode === "steer") u.receipt = "queued"; else u.mode = "queued";
        } else if (p.state === "started") {
          if (u.mode === "queued" || (u.mode === "steer" && u.receipt === "queued")) { u.mode = "sent"; delete u.receipt; }
          if (typeof p.turn_id === "string") { if (u.ran && u.ran !== p.turn_id) (u.tried ??= []).push(u.ran); u.ran = p.turn_id; }
        } else if (p.state === "possibly_delivered") { u.mode = "sent"; delete u.receipt; this.unsteer(u.id); }
        else if (p.state === "dropped") {
          this.seqs.set("d:" + entryKey(u), e.seq);
          while (u.ran && !all.some((x) => x.kind === "turn" && x.turn_id === u.ran)) { const was = u.tried?.pop(); if (was) u.ran = was; else delete u.ran; }
          if (!u.tried?.length) delete u.tried;
          if (u.mode === "steer") u.receipt = "rejected"; else u.mode = "note";
        }
        break;
      }
      case "chat.cleared": this.line(`cleared-${e.seq}`, e, "context-cleared"); break;
      case "chat.back": this.line(`back-${e.seq}`, e, "context-back"); break;
      case "chat.notice": if (typeof p.text === "string" && p.text.trim()) this.line(`notice-${e.seq}`, e, "notice"); break;
      case "chat.stop": { const turn = all.find((x): x is Turn => x.kind === "turn" && x.turn_id === p.turn_id); if (turn) turn.cut = { by: "person" }; break; }
      case "turn.event": this.turnEvent(e); break;
    }
  }
  private turnEvent(e: LogEvent) {
    const p = e.params, ev = p.event as Record<string, unknown> | undefined, all = this.t.entries, id = p.turn_id;
    if (!ev || typeof ev.type !== "string" || typeof id !== "string") return;
    if (ev.type === "turn_started") {
      for (const x of all) if (x.kind === "turn" && !x.outcome && x.turn_id !== id) { x.outcome = "error"; x.finished = e.t; x.cut ??= { by: "nobody" }; this.seqs.set("e:" + x.turn_id, e.seq); }
      const its = Array.isArray(p.messages) ? new Set<unknown>(p.messages) : null;
      for (const x of all) if (x.kind === "user" && (!its || its.has(x.id)) && (x.mode === "queued" || (x.mode === "steer" && x.receipt === "queued"))) { x.mode = "sent"; delete x.receipt; }
    }
    let turn = all.findLast((x): x is Turn => x.kind === "turn" && x.turn_id === id);
    // (taken for one its host never finished, and it goes on after all)
    if (turn?.cut?.by === "nobody") { delete turn.outcome; delete turn.finished; delete turn.cut; }
    if (ev.type === "turn_meta") { if (turn && !turn.outcome) { const m = withTurnMeta(undefined, { priority: ev.priority }) ?? turn.meta; if (m) turn.meta = m; } return; }
    if (!turn) this.put((turn = { kind: "turn", turn_id: id, state: "", parts: [], tools: {}, attention: {}, started: e.t }), e.seq);
    if (ev.type === "attention" && typeof ev.id === "string" && ATTENTION.has(ev.state as string)) {
      if (!Object.hasOwn(turn.attention, ev.id)) turn.parts.push({ kind: "attention", id: ev.id });
      Object.defineProperty(turn.attention, ev.id, { value: { id: ev.id, kind: "", title: "", state: ev.state }, writable: true, enumerable: true, configurable: true });
      const k = `a:${id} ${ev.id}`;
      if (ev.state === "open") this.seqs.set(k, e.seq); else this.seqs.delete(k);
    } else if (ev.type === "turn_finished") {
      if (!turn.outcome) this.seqs.set("e:" + id, e.seq); // (said twice: once is news)
      turn.outcome = ev.outcome === "completed" || ev.outcome === "interrupted" ? ev.outcome : "error"; turn.finished = e.t;
      for (const x of all) if (x.kind === "user" && x.mode === "steer" && (!x.receipt || x.receipt === "steering")) x.settled = true;
    }
  }

  items(): ReaderItem[] { return readerItems(this.t); }
  /** An item's news (TurnLine.news); also of one from the page's own thread of the same chat. */
  news(it: ReaderItem): number {
    if (needsYou(it)) return Math.max(...it.turns.flatMap((t) => (t.outcome ? [] : Object.keys(t.attention).map((a) => this.at(`a:${t.turn_id} ${a}`)))));
    const state = itemState(it), turn = it.turns.at(-1);
    if (state === "running" || state === "away" || state === "waiting") return 0;
    if (turn) return this.at("e:" + turn.turn_id);
    return Math.max(...it.entries.filter((e, i) => !i || (e.kind === "user" && !e.marker)).map((e) => Math.max(this.at(entryKey(e)), this.at("d:" + entryKey(e)))));
  }
  lines(): TurnLine[] {
    return this.items().map((it) => {
      const turn = it.turns.at(-1), first = it.turns[0], at = this.at, news = this.news(it), keys = it.entries.map(entryKey).filter((k) => k !== it.id);
      return {
        id: it.id, ...(it.start ? { message: messageKey(it.start.id), messageSeq: at(entryKey(it.start)) } : {}), ...(turn ? { turn: turn.turn_id } : {}), seq: at(first ? entryKey(first) : it.id), last: it.last, stamp: it.stamp,
        ...(itemPriority(it) === "high" ? { high: true as const } : {}), ...(news ? { news } : { none: true as const }), ...(itemState(it) === "running" ? { running: true as const } : {}), ...(keys.length ? { keys } : {}),
      };
    });
  }
}

/** Whether `n` is in one of the ranges. */
export function inRanges(ranges: TurnReads["ranges"], n: number): boolean {
  let lo = 0, hi = ranges.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1, [a, b] = ranges[m]; if (n < a) hi = m - 1; else if (n > b) lo = m + 1; else return true; }
  return false;
}
/** The ranges with `more` read too (in any order): in order, and joined where they meet, or where no unread item's news
 *  lies between two (or before the first), so that they stay few however many items are read one by one. Never past the
 *  last one's end: what comes next in the log isn't read. */
export function addRanges(ranges: TurnReads["ranges"], more: TurnReads["ranges"], lines: readonly TurnLine[] = []): [number, number][] {
  const ok = (r: readonly [number, number]) => Number.isSafeInteger(r[0]) && Number.isSafeInteger(r[1]) && r[0] >= 1 && r[0] <= r[1];
  const all = [...ranges, ...more].filter(ok).sort((a, b) => a[0] - b[0]), out: [number, number][] = [];
  for (const [a, b] of all) { const l = out.at(-1); if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  if (!lines.length || !out.length) return out;
  const unread = lines.map((l) => l.news ?? 0).filter((n) => n && !inRanges(out, n)).sort((a, b) => a - b), joined: [number, number][] = [];
  let k = 0;
  for (const [a, b] of out) {
    const l = joined.at(-1), from = k;
    while (k < unread.length && unread[k] < a) k++;
    if (k > from) joined.push([a, b]); else if (l) l[1] = b; else joined.push([1, b]);
  }
  return joined;
}
export const isMarked = (l: TurnLine, marked: readonly string[] | undefined) => !!marked?.length && (marked.includes(l.id) || !!l.keys?.some((k) => marked.includes(k)));
/** Whether a line is unread. */
export const lineUnread = (l: TurnLine, read: TurnReads | undefined): boolean => isMarked(l, read?.marked) || (!!l.news && !inRanges(read?.ranges ?? [], l.news));

/** How a browser kept it before: reader-model.ts's marks (its watermark by the clock, the stamps of those opened, those
 *  marked unread). */
export type OldMarks = Pick<ReaderState, "w" | "o" | "u">;
/** Whether a line was unread by those. */
export function wasUnread(l: TurnLine, was: OldMarks): boolean {
  if (isMarked(l, was.u)) return true;
  return !l.none && !((was.w !== undefined && l.last <= was.w) || (!!was.o && Object.hasOwn(was.o, l.id) && was.o[l.id] === l.stamp));
}
/** Those as ranges, by the chat's lines as they are now: exactly the ones unread by them are unread after, so nothing that
 *  was read comes back. A watermark that passed turns the person never opened (it could, once) claims them still: nothing
 *  kept says which those are, as a turn read by it has no stamp of its own; so they stay read. */
export function fromMarks(lines: readonly TurnLine[], was: OldMarks): { ranges: [number, number][]; marked: string[] } {
  const only = { ...was, u: undefined }; // (one marked unread was read before: its mark says it, by its name)
  return { ranges: addRanges([], lines.filter((l) => l.news && !wasUnread(l, only)).map((l) => [l.news!, l.news!] as const), lines), marked: [...(was.u ?? [])] };
}

/** How many, how many `unread`, and where the oldest of those stands. */
export function countTurns(lines: readonly TurnLine[], unread: (l: TurnLine) => boolean): TurnCounts {
  const out: TurnCounts = { turns: lines.length, unread: 0, high: 0, running: false };
  const place = (l: TurnLine, i: number): TurnPlace => ({ no: i + 1, seq: l.seq, ...(l.turn ? { turn: l.turn } : {}), ...(l.message ? { message: l.message, messageSeq: l.messageSeq } : {}) });
  lines.forEach((l, i) => {
    if (l.running) out.running = true;
    if (!unread(l)) return;
    out.unread++; out.first ??= place(l, i);
    if (l.high) { out.high++; out.firstHigh ??= place(l, i); }
  });
  return out;
}
