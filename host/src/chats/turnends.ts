// What became of the messages other agents sent into a conversation, and how its turns ended (their kinds:
// web/workspace/agent-chat/turn-end.ts), read from its log, event by event, the same as they're written and after a
// restart. Who is told of it is in messages/ends.ts; what the person sees of the last one, in the list (chats.ts).
//   - A turn that didn't complete has its `kind` in its "turn_finished" event (chats.ts), and the provider's or the
//     program's sentence in the "turn_error" before it.
//   - One that never began, as its agent isn't signed in or its program couldn't be installed, keeps its messages
//     (`waits`): they're given to it in a later turn, which has an end of its own.
//   - One that goes on by itself has the plan in that event (goes-on.ts). Till then its messages wait, and the next turn,
//     whoever's, has them: it goes on with that work, or is told of it.
//   - One without an end in the log is one the host was killed in: its next start writes the end (chats.ts endCut).
import { type EndKind, isEndKind, sentence } from "../../../web/workspace/agent-chat/turn-end.ts";
import { scrubCredentials } from "../secrets.ts";
import { type Again, againOf, GOES_ON } from "./goes-on.ts";

/** `kind` null: it ended well. steps: the commands and other tools it finished; asks: it asked the person something;
 *  notices: it was only given the host's own word on other turns that ended; again: it was to go on by itself. */
export type TurnEnd = { turn: string; at: number; kind: EndKind | null; says?: string; waits?: true; steps: number; asks?: true; notices?: true; again?: Again };
/** Of a message: it waits (again: for its turn to go on, soon); its turn runs; its turn ended; or it was never given to the agent (`why`: the receipt's reason;
 *  none: the person's Stop). An end has `again` only while it's still to go on, and not soon. */
export type Fate = { is: "queued"; again?: number } | { is: "runs"; turn: string } | { is: "ended"; end: TurnEnd } | { is: "dropped"; why?: string };

const MESSAGES = 2000, TURNS = 500;
const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value!); };
type Ev = { t: number; method: string; params: Record<string, unknown> };

export class TurnEnds {
  private messages = new Map<string, { turn?: string; dropped?: { why?: string } }>();
  private notices = new Set<string>();
  private ends = new Map<string, TurnEnd>();
  private now: { turn: string; error?: { kind: EndKind; says: string }; waits?: true; steps: number; asks?: true; notices: boolean; aside: boolean } | null = null;
  /** messages that aren't for the conversation's agent to work on: a command, a fresh run's, its program's own turn */
  private aside = new Set<string>();
  /** the host's messages that a turn goes on with */
  private goingOn = new Set<string>();
  /** the turn that goes on by itself, till it does or another begins */
  private plan: TurnEnd | null = null;
  /** the turns cut short whose work no turn has gone on with to its end, the oldest first */
  private cutShort: TurnEnd[] = [];
  private last: TurnEnd | null = null;
  /** what the provider's filter refused in a row, in this context, and whether the person was told that wakes wait for that */
  private refused = 0;
  private saidHeld = false;
  /** the turns in a row it stopped, whatever they had done by then */
  private inRow = 0;

  constructor(private soon = GOES_ON.soon) {}

  /** One event of the log, in its order; true: a turn ended, or doesn't go on after all, or a message was dropped. */
  apply({ t, method, params: p }: Ev): boolean {
    const id = String(p.id);
    if (method === "chat.message") {
      if (p.author === "agent") { this.messages.delete(id); this.messages.set(id, { turn: p.turn_id as string | undefined }); trim(this.messages, MESSAGES); }
      else if (p.notices === true) this.notices.add(id);
      if (p.command === true || p.own === true || p.fresh !== undefined) this.aside.add(id);
      if (p.author === "host" && typeof p.again === "string") this.goingOn.add(id);
    } else if (method === "chat.receipt") {
      // (on its way to its agent, which may have it from now on: never a second time)
      if (this.goingOn.has(id) && p.state !== "dropped" && typeof p.turn_id === "string") this.begins(p.turn_id);
      const m = this.messages.get(id);
      if (!m) return false;
      if (p.state === "dropped") { m.dropped = { ...(typeof p.reason === "string" ? { why: p.reason } : {}) }; return true; }
      // (cut off before its agent had it: it waits for another turn)
      if (p.state === "queued") delete m.turn;
      if ((p.state === "started" || p.state === "delivered") && typeof p.turn_id === "string") m.turn = p.turn_id;
    } else if (method === "chat.ask") { if (this.now && p.turn_id === this.now.turn) this.now.asks = true; }
    else if (method === "chat.stop") {
      // (pressed as the turn was ending: it's the person's)
      const e = this.ends.get(p.turn_id as string);
      if (e?.kind) { e.kind = "stopped"; delete e.says; }
      return this.lapse();
    } else if (method === "chat.cleared") { this.refused = this.inRow = 0; this.saidHeld = false; this.last = null; return this.lapse(); }
    else if (method === "chat.notice") { if (p.held === true) this.saidHeld = true; }
    else if (method === "turn.event") return this.event(t, p.turn_id as string, p.messages, p.event as Record<string, unknown> | undefined);
    return false;
  }
  private event(t: number, turn: string, given: unknown, ev?: Record<string, unknown>): boolean {
    if (ev?.type === "turn_started") {
      const l = Array.isArray(given) ? (given as string[]) : [];
      for (const id of l) { const m = this.messages.get(id); if (m) m.turn = turn; }
      const aside = l.length > 0 && l.every((id) => this.aside.has(id));
      this.now = { turn, steps: 0, notices: l.length > 0 && l.every((id) => this.notices.has(id)), aside };
      if (!aside) this.begins(turn);
      this.last = null;
    } else if (ev?.type === "model_prep" && ev.step === "back") {
      // (what waited for it doesn't any more)
      if (this.last?.turn === turn && this.last.waits) this.last = null;
    } else if (this.now?.turn !== turn) return false;
    else if (ev?.type === "tool_call_finished") this.now.steps++;
    else if (ev?.type === "model_prep" && ev.state === "failed") { this.now.waits = true; this.now.error = { kind: "program", says: String(ev.text ?? "") }; }
    else if (ev?.type === "turn_error" && isEndKind(ev.kind)) { this.now.error = { kind: ev.kind, says: String(ev.message ?? "") }; if (ev.waits === true) this.now.waits = true; }
    else if (ev?.type === "turn_finished") {
      const n = this.now, kind = ev.outcome === "completed" ? null : isEndKind(ev.kind) ? ev.kind : "unknown";
      const says = kind && kind !== "stopped" && kind !== "host" && n.error ? sentence(scrubCredentials(n.error.says)) : "";
      const end: TurnEnd = { turn, at: t, kind, ...(says ? { says } : {}), ...(kind && kind !== "stopped" && n.waits ? { waits: true as const } : {}), steps: n.steps, ...(n.asks ? { asks: true as const } : {}), ...(n.notices ? { notices: true as const } : {}) };
      const again = kind ? againOf(ev.again) : undefined;
      if (again) end.again = again;
      if (!n.aside) { this.plan = again ? end : null; this.cutShort = again ? [...this.cutShort, end] : []; }
      this.now = null;
      this.ends.set(turn, end); trim(this.ends, TURNS);
      // (an older host's turn has no kind: nothing is said of that one now)
      this.last = kind && !isEndKind(ev.kind) ? null : end;
      // (one that did something first wasn't refused for what came before it. A context that can't even be made shorter is
      //  what sets it off)
      if (kind === "filter") this.refused = /\bcompact/i.test(says) ? 2 : n.steps ? 1 : this.refused + 1;
      // (a turn that ended before its provider answered says nothing of that; what an unknown end says isn't known)
      else if (!kind || kind === "unknown" || n.steps) this.refused = 0;
      if (!this.refused) this.saidHeld = false;
      if (kind === "filter") this.inRow++; else if (!kind || kind === "unknown") this.inRow = 0;
      return true;
    }
    return false;
  }
  /** A turn that has what was to go on: the messages of the one cut short are its messages now. */
  private begins(turn: string) {
    const was = this.plan?.turn;
    this.plan = null;
    if (was !== undefined) for (const m of this.messages.values()) if (m.turn === was) m.turn = turn;
  }
  /** Nothing goes on by itself, and no turn is told to: true if something was to. */
  lapse(): boolean { const was = !!this.plan; this.plan = null; this.cutShort = []; return was; }
  /** The turn that goes on by itself, and when. */
  get goesOn(): (TurnEnd & { again: Again }) | null { return this.plan as (TurnEnd & { again: Again }) | null; }
  /** The turns cut short that nothing has gone on with yet. */
  get left(): readonly TurnEnd[] { return this.cutShort; }
  /** Whether the turn that runs is one that may go on by itself when it's cut short: its agent was given work. */
  get works(): boolean { return !!this.now && !this.now.aside && !this.now.notices; }
  /** The messages the turn that runs was given. */
  given(): string[] { return this.now ? [...this.messages].flatMap(([id, m]) => (m.turn === this.now!.turn && !m.dropped ? id : [])) : []; }
  fate(id: string): Fate | null {
    const m = this.messages.get(id);
    if (!m) return null;
    if (m.dropped) return { is: "dropped", ...m.dropped };
    if (!m.turn) return { is: "queued" };
    const end = this.ends.get(m.turn);
    if (!end) return { is: "runs", turn: m.turn };
    const { again, ...rest } = end, still = again && this.plan === end;
    return still && again.at - end.at < this.soon ? { is: "queued", again: again.at } : { is: "ended", end: still ? end : rest };
  }
  /** Its provider refused this conversation twice in a row, whatever it was asked: something earlier in it sets the filter
   *  off, and will till its context is cleared. */
  get stuck() { return this.refused > 1; }
  /** The filter stopped its last two turns: that's the person's to look at. */
  get twice() { return this.inRow > 1; }
  get toldHeld() { return this.saidHeld; }
  /** The last turn's end, till another begins. */
  lastEnd(): TurnEnd | null { return this.last; }
  /** Every turn's that is still known, the oldest first. */
  all(): TurnEnd[] { return [...this.ends.values()]; }
}
