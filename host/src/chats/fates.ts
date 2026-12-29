// What became of the messages that other agents sent into a conversation, how its turns ended, and what its agent wrote
// last: read from its log, event by event, the same as they're written and after a restart. Who is told is in
// messages/ends.ts; which turn goes on with which is turnends.ts's, and chats.ts's after an update.
//   - One that never began, as its agent isn't signed in or its program couldn't be installed, keeps its messages (`waits`):
//     they're given to it in a later turn, which has an end of its own.
//   - A turn that goes on with another's work has its messages too: what becomes of them is what becomes of it. Found later
//     that its agent never had that turn, they're the earlier one's again.
//   - One without an end in the log is one the host was killed in: its next start writes the end (chats.ts endCut).
import { type EndKind, isEndKind, sentence } from "../../../web/workspace/agent-chat/turn-end.ts";
import { scrubCredentials } from "../secrets.ts";

/** `kind` null: it ended well. steps: the commands and other tools it finished; asks: it asked the person something;
 *  again: when it was to go on by itself. */
export type End = { turn: string; at: number; kind: EndKind | null; says?: string; waits?: true; steps: number; asks?: true; again?: number };
/** Of a message: it waits (soon: for its turn to go on); its turn runs; its turn ended; or its agent was never given it (`why`:
 *  the receipt's reason; none: the person's Stop). */
export type Fate = { is: "queued"; soon?: true } | { is: "runs"; turn: string } | { is: "ended"; end: End; /** it isn't known whether its agent had it */ unsure?: true } | { is: "dropped"; why?: string };

const MESSAGES = 2000, TURNS = 500, LINE = 180;
const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value!); };
const cut = (s: string, max: number) => { const c = [...s]; return c.length > max ? `${c.slice(0, max - 1).join("")}…` : s; };
type Ev = { t: number; method: string; params: Record<string, unknown> };

export class Fates {
  /** unread: it went into that turn as it ran, and isn't known to be read */
  private messages = new Map<string, { turn?: string; /** the first that had it */ first?: string; dropped?: { why?: string }; unsure?: true; unread?: true }>();
  private ends = new Map<string, End>();
  private now: { turn: string; steps: number; error?: { kind: EndKind; says: string }; waits?: true; asks?: true } | null = null;
  /** which messages a turn has of the one it goes on with */
  private moves = new Map<string, { was: string; ids: string[] }>();
  /** when its last turn began, or ended */
  since: number;
  private raw = "";
  private line = "";
  private message?: unknown;
  constructor(created: number) { this.since = created; }

  /** One event of the log, in its order; true: a turn ended, or a message was dropped. */
  apply({ t, method, params: p }: Ev): boolean {
    if (method === "chat.message") {
      if (p.author !== "agent") return false;
      const id = String(p.id);
      this.messages.delete(id); this.messages.set(id, typeof p.turn_id === "string" ? { turn: p.turn_id } : {}); trim(this.messages, MESSAGES);
    } else if (method === "chat.receipt") {
      let news = false;
      for (const id of Array.isArray(p.ids) ? p.ids as string[] : [String(p.id)]) news = this.receipt(id, p) || news;
      return news;
    } else if (method === "chat.ask") { if (this.now && p.turn_id === this.now.turn) this.now.asks = true; }
    else if (method === "chat.stop") {
      // (pressed as the turn was ending, or while it was to go on by itself: it's the person's)
      // (one that took its work along since doesn't have that any more)
      this.without((x) => x === p.turn_id);
      const e = this.ends.get(p.turn_id as string);
      if (e?.kind) { e.kind = "stopped"; delete e.says; delete e.again; return true; }
    } else if (method === "chat.notice" && typeof p.lapsed === "string") this.without((x) => x === p.lapsed);
    else if (method === "chat.notice" && Array.isArray(p.old)) {
      // (too old to be given again: what became of it is what became of the turn it was given in)
      for (const m of this.messages.values()) if (m.first && p.old.includes(m.first)) m.turn = m.first;
    } else if (method === "chat.cleared") { this.raw = this.line = ""; }
    else if (method === "turn.event") return this.event(t, String(p.turn_id), p.messages, p.event as Record<string, unknown> | undefined);
    return false;
  }
  private receipt(id: string, p: Record<string, unknown>): boolean {
    const m = this.messages.get(id), turn = typeof p.turn_id === "string" ? p.turn_id : undefined;
    if (!m) return false;
    switch (p.state) {
      case "dropped": m.dropped = typeof p.reason === "string" ? { why: p.reason } : {}; return true;
      // (cut off before its agent had it: it waits for another turn)
      case "queued": delete m.turn; delete m.unread; delete m.unsure; break;
      // (on its way to its agent, which may have it from now on)
      case "dispatching": if (turn) m.turn ??= turn; break;
      case "started": case "read": if (turn) m.turn = turn; delete m.unread; break;
      case "delivered": if (turn) m.turn = turn; m.unread = true; break;
      case "possibly_delivered": m.unsure = true; delete m.unread; return true;
      // (not known to be read, and not given again: too old by now, or no longer for it)
      case "unread": if (p.reason === "late" || p.reason === "unlinked" || p.reason === "group") { m.unsure = true; delete m.unread; return true; }
    }
    return false;
  }
  private event(t: number, turn: string, given: unknown, ev?: Record<string, unknown>): boolean {
    if (ev?.type === "turn_started") {
      if (Array.isArray(given)) for (const id of given as string[]) { const m = this.messages.get(id); if (m) { m.turn = turn; delete m.unread; } }
      this.now = { turn, steps: 0 }; this.since = t; this.line = "";
      return false;
    }
    if (ev?.notice === true && (ev.type === "message_revised" || ev.type === "text_delta")) return false;
    if (ev?.type === "message_revised") { this.message = ev.message; this.line = ""; return false; }
    if (ev?.type === "text_delta" && typeof ev.text === "string") {
      if (this.message !== ev.message) { this.message = ev.message; this.line = ""; }
      // (the first line of its latest message is all that's kept)
      if (this.line.length >= 400 || this.line.includes("\n")) return false;
      this.line = (this.line + ev.text).trimStart().slice(0, 400).replace(/[\r\u0085\u2028\u2029]/g, "\n");
      if (this.line) this.raw = this.line;
      return false;
    }
    const n = this.now;
    if (n?.turn !== turn) return false;
    if (ev?.type === "tool_call_finished") n.steps++;
    else if (ev?.type === "model_prep" && ev.state === "failed") { n.waits = true; n.error = { kind: "program", says: String(ev.text ?? "") }; }
    else if (ev?.type === "turn_error" && isEndKind(ev.kind)) { n.error = { kind: ev.kind, says: String(ev.message ?? "") }; if (ev.waits === true) n.waits = true; }
    else if (ev?.type === "turn_finished") {
      const kind = ev.outcome === "completed" ? null : isEndKind(ev.kind) ? ev.kind : "unknown", at = (ev.again as { at?: unknown } | undefined)?.at;
      const says = kind && kind !== "stopped" && kind !== "host" && n.error ? sentence(scrubCredentials(n.error.says)) : "";
      this.ends.set(turn, { turn, at: t, kind, steps: n.steps, ...(says ? { says } : {}), ...(kind && kind !== "stopped" && n.waits ? { waits: true as const } : {}), ...(n.asks ? { asks: true as const } : {}), ...(kind && typeof at === "number" && Number.isFinite(at) ? { again: at } : {}) });
      trim(this.ends, TURNS);
      this.now = null; this.since = t;
      return true;
    }
    return false;
  }
  /** `turn` goes on with the work of `was`. */
  moved(was: string, turn: string) {
    if (was === turn) return;
    const ids = [...this.messages].flatMap(([id, m]) => (m.turn === was && !m.dropped ? [id] : []));
    for (const id of ids) { const m = this.messages.get(id)!; m.first ??= was; m.turn = turn; }
    this.moves.set(turn, { was, ids: [...(this.moves.get(turn)?.ids ?? []), ...ids] }); trim(this.moves, TURNS);
  }
  /** Of the turn that runs: what it took along of such a turn isn't its any more. */
  private without(is: (was: string) => boolean) { const x = this.now && this.moves.get(this.now.turn); if (x && is(x.was)) this.back(this.now!.turn); }
  /** …but its agent never had that. */
  back(turn: string) {
    const x = this.moves.get(turn);
    if (!x) return;
    this.moves.delete(turn);
    for (const id of x.ids) { const m = this.messages.get(id); if (m?.turn === turn) m.turn = x.was; }
  }
  /** goesOn: the turn that is still to go on by itself, if one is, and whether that's so soon that it's nobody's news. */
  fate(id: string, goesOn?: { turn: string; soon: boolean }): Fate | null {
    const m = this.messages.get(id);
    if (!m) return null;
    if (m.dropped) return { is: "dropped", ...m.dropped };
    // (nor has one begun on what it isn't known to have read: where its turn ends so, the next is given it)
    if (!m.turn || m.unread) return { is: "queued" };
    const end = this.ends.get(m.turn);
    if (!end) return { is: "runs", turn: m.turn };
    const still = goesOn?.turn === end.turn, { again: _, ...rest } = end;
    return still && goesOn.soon ? { is: "queued", soon: true } : { is: "ended", end: still ? end : rest, ...(m.unsure ? { unsure: true as const } : {}) };
  }
  /** The start of what its agent wrote last. */
  get wrote(): string { return cut(scrubCredentials((this.raw.split("\n").find((x) => x.trim()) ?? "").trim()), LINE); }
}
