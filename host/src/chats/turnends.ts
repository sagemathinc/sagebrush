// What became of the messages other agents sent into a conversation, and how its turns ended (their kinds:
// web/workspace/agent-chat/turn-end.ts), read from its log, event by event, the same as they're written and after a
// restart. Who is told of it is in messages/ends.ts; what the person sees of the last one, in the list (chats.ts).
//   - A turn that didn't complete has its `kind` in its "turn_finished" event (chats.ts), and the provider's or the
//     program's sentence in the "turn_error" before it.
//   - One that never began, as its agent isn't signed in or its program couldn't be installed, keeps its messages
//     (`waits`): they're given to it in a later turn, which has an end of its own.
//   - One that goes on by itself has the plan in that event (goes-on.ts). Till then its messages wait, and the next turn,
//     whoever's, has them: it goes on with that work, or is told of it. The turn that goes on takes the plan over only as
//     its agent may have it ("dispatching"): one the host stopped before that never was, and the plan stands, also where the
//     next start finds that its agent never got it ("dropped", with nothing done). A command
//     of the person's changes nothing of it.
//   - One record per turn says what another has to know to take its work up (`Work`): what it was given, which steps it
//     had begun, and the turns whose work it had itself. A retry and a cleared chat both read it, and nothing else.
//   - One without an end in the log is one the host was killed in: its next start writes the end (chats.ts endCut).
import { type EndKind, isEndKind, sentence } from "../../../web/workspace/agent-chat/turn-end.ts";
import { scrubCredentials } from "../secrets.ts";
import { type Again, againOf, GOES_ON } from "./goes-on.ts";
import { type Step, stepOf, STEPS } from "./given-again.ts";

/** `kind` null: it ended well. steps: the commands and other tools it finished; asks: it asked the person something;
 *  notices: it was only given the host's own word on other turns that ended; again: it was to go on by itself. */
export type TurnEnd = { turn: string; at: number; kind: EndKind | null; says?: string; waits?: true; steps: number; asks?: true; notices?: true; again?: Again };
/** Of a message: it waits (again: for its turn to go on, soon); its turn runs; its turn ended; or it was never given to the agent (`why`: the receipt's reason;
 *  none: the person's Stop). An end has `again` only while it's still to go on, and not soon. */
export type Fate = { is: "queued"; again?: number } | { is: "runs"; turn: string } | { is: "ended"; end: TurnEnd; /** it isn't known whether its agent had it */ unsure?: true } | { is: "dropped"; why?: string };

/** A turn's work. given: the messages its agent had, or was to have, from others: not the host's own words to go on, and
 *  not what comes to it another way (`lost`: there was such a one); steps: the last few, and how many in all; of: the
 *  turns whose work it went on with. */
type Work = { given: Set<string>; lost: boolean; steps: Map<string, Step>; n: number; of: string[] };
/** What a message is, where that matters here. aside: not for the conversation's agent to work on (a command, a fresh
 *  run's, its program's own turn); goes: the host's, that a turn goes on with; of: the turn whose work it gives again. */
type Kind = { host: boolean; notices: boolean; aside: boolean; goes: boolean; of?: string };

const MESSAGES = 2000, TURNS = 500, TRIES = 3;
const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value!); };
type Ev = { t: number; method: string; params: Record<string, unknown> };

export class TurnEnds {
  private messages = new Map<string, { turn?: string; dropped?: { why?: string }; unsure?: true; /** it went into that turn as it ran, and isn't known to be read */ unread?: true }>();
  private kinds = new Map<string, Kind>();
  /** of the turn that runs, the last one, and those whose work isn't done */
  private work = new Map<string, Work>();
  private ends = new Map<string, TurnEnd>();
  private now: { turn: string; error?: { kind: EndKind; says: string }; waits?: true; steps: number; asks?: true; notices: boolean; aside: boolean; goes: boolean } | null = null;
  /** the turn that goes on by itself, till it does or another begins */
  private plan: TurnEnd | null = null;
  /** …as it was before the turn that runs, or ran last, took it over */
  private took: { turn: string; plan: TurnEnd; cutShort: TurnEnd[]; tries: number; ids: string[] } | null = null;
  /** how many turns began to, and the host stopped before their agent had it */
  private tries = 0;
  /** the turns cut short whose work no turn has gone on with to its end, the oldest first */
  private cutShort: TurnEnd[] = [];
  private last: TurnEnd | null = null;
  /** what the provider's filter refused in a row, in this context, and whether the person was told that wakes wait for that */
  private refused = 0;
  private saidHeld = false;
  /** the turns in a row it stopped, whatever they had done by then */
  private inRow = 0;
  /** …which they were, but for those that weren't the conversation's own (a fresh run's), the first first */
  private row: string[] = [];
  /** its agent's context was put back (Chats.goBack), and no turn has ended well since */
  private back = false;

  constructor(private soon = GOES_ON.soon) {}

  /** One event of the log, in its order; true: a turn ended, or doesn't go on after all, or a message was dropped. */
  apply({ t, method, params: p }: Ev): boolean {
    const id = String(p.id);
    if (method === "chat.message") {
      if (p.author === "agent") { this.messages.delete(id); this.messages.set(id, { turn: p.turn_id as string | undefined }); trim(this.messages, MESSAGES); }
      const host = p.author === "host", of = host ? (p.work as { turn?: unknown } | undefined)?.turn : undefined;
      const k: Kind = { host, notices: p.author !== "agent" && p.notices === true, aside: p.command === true || p.own === true || p.fresh !== undefined, goes: host && typeof p.again === "string", ...(typeof of === "string" ? { of } : {}) };
      this.kinds.delete(id);
      if (host || k.notices || k.aside) { this.kinds.set(id, k); trim(this.kinds, MESSAGES); }
    } else if (method === "chat.receipt") {
      // (on its way to its agent, which may have it from now on: never a second time)
      if (this.kinds.get(id)?.goes && p.state !== "dropped" && typeof p.turn_id === "string") this.begins(p.turn_id);
      if (this.kinds.get(id)?.goes && p.state === "dropped" && p.reason === "restart") this.never();
      // (a wake its agent isn't known to have had: its watch gives it again. An answer that wasn't read is given again here)
      if (p.state === "dropped" || p.state === "queued" || p.state === "unread" && this.kinds.get(id)?.host) { for (const w of this.work.values()) if (w.given.delete(id)) w.lost = true; }
      else if ((p.state === "started" || p.state === "delivered" || p.state === "read") && !this.kinds.get(id)?.goes) this.work.get(p.turn_id as string)?.given.add(id);
      // (into the turn that runs, several in one line: its agent may have them from now on)
      if (p.state === "dispatching" && typeof p.turn_id === "string") for (const x of Array.isArray(p.ids) ? p.ids : [id]) { const m = this.messages.get(x); if (m) m.turn ??= p.turn_id; }
      // (a turn begun by the host's word on others' turns, and given something else since: it works on that)
      if (this.now?.notices && p.turn_id === this.now.turn && (p.state === "delivered" || p.state === "read") && !this.kinds.get(id)?.notices) this.now.notices = false;
      const m = this.messages.get(id);
      if (!m) return false;
      if (p.state === "dropped") { m.dropped = { ...(typeof p.reason === "string" ? { why: p.reason } : {}) }; return true; }
      // (cut off before its agent had it: it waits for another turn)
      if (p.state === "queued") delete m.turn;
      if (p.state === "delivered") m.unread = true; else delete m.unread;
      if (p.state === "possibly_delivered") m.unsure = true;
      if ((p.state === "started" || p.state === "delivered") && typeof p.turn_id === "string") m.turn = p.turn_id;
    } else if (method === "chat.ask") { if (this.now && p.turn_id === this.now.turn) this.now.asks = true; }
    else if (method === "chat.stop") {
      // (for one that was to go on just now: that one has it)
      if (this.now?.goes && this.now.turn === p.turn_id) this.begins(this.now.turn);
      // (pressed as the turn was ending: it's the person's)
      const e = this.ends.get(p.turn_id as string);
      if (e?.kind) { e.kind = "stopped"; delete e.says; }
      return this.lapse();
    } else if (method === "chat.cleared") { this.afresh(); this.back = false; return this.lapse(); }
    else if (method === "chat.back") { this.afresh(); this.back = true; return this.lapse(); }
    else if (method === "chat.notice") { if (p.held === true) this.saidHeld = true; }
    else if (method === "turn.event") return this.event(t, p.turn_id as string, p.messages, p.event as Record<string, unknown> | undefined);
    return false;
  }
  private event(t: number, turn: string, given: unknown, ev?: Record<string, unknown>): boolean {
    if (ev?.type === "turn_started") {
      const l = Array.isArray(given) ? (given as string[]) : [];
      for (const id of l) { const m = this.messages.get(id); if (m) m.turn = turn; }
      const all = (is: (k: Kind) => boolean) => l.length > 0 && l.every((id) => { const k = this.kinds.get(id); return !!k && is(k); });
      const aside = all((k) => k.aside), goes = !!this.plan && all((k) => k.goes);
      this.now = { turn, steps: 0, notices: all((k) => k.notices), aside, goes };
      this.work.set(turn, { given: new Set(l.filter((id) => !this.kinds.get(id)?.goes)), lost: false, steps: new Map(), n: 0, of: aside ? [] : [...this.cutShort.map((x) => x.turn), ...l.flatMap((id) => this.kinds.get(id)?.of ?? [])] });
      if (!aside && !goes) this.begins(turn);
      // (while one is to go on, that's what there is to say)
      if (!this.plan) this.last = null;
    } else if (ev?.type === "model_prep" && ev.step === "back") {
      // (what waited for it doesn't any more)
      if (this.last?.turn === turn && this.last.waits) this.last = null;
    } else if (this.now?.turn !== turn) return false;
    else if (ev?.type === "tool_call_started") {
      const w = this.work.get(turn)!;
      w.steps.set(String(ev.call), stepOf(ev)); w.n++; trim(w.steps, STEPS);
      if (this.now.goes) this.begins(turn);
    } else if (ev?.type === "tool_call_finished") { this.now.steps++; const s = this.work.get(turn)!.steps.get(String(ev.call)); if (s) s.done = ev.status === "ok" ? "ok" : "error"; }
    else if (ev?.type === "model_prep" && ev.state === "failed") { this.now.waits = true; this.now.error = { kind: "program", says: String(ev.text ?? "") }; }
    else if (ev?.type === "turn_error" && isEndKind(ev.kind)) { this.now.error = { kind: ev.kind, says: String(ev.message ?? "") }; if (ev.waits === true) this.now.waits = true; }
    else if (ev?.type === "turn_finished") {
      const n = this.now, kind = ev.outcome === "completed" ? null : isEndKind(ev.kind) ? ev.kind : "unknown";
      // (the host stopped, or couldn't write, before its agent had it: it's as if it never began. But not for ever)
      if (n.goes && this.plan) {
        if (kind === "host" && ++this.tries < TRIES) { this.now = null; this.work.delete(turn); return false; }
        this.begins(turn);
      }
      const says = kind && kind !== "stopped" && kind !== "host" && n.error ? sentence(scrubCredentials(n.error.says)) : "";
      const end: TurnEnd = { turn, at: t, kind, ...(says ? { says } : {}), ...(kind && kind !== "stopped" && n.waits ? { waits: true as const } : {}), steps: n.steps, ...(n.asks ? { asks: true as const } : {}), ...(n.notices ? { notices: true as const } : {}) };
      const again = kind ? againOf(ev.again) : undefined;
      if (again) end.again = again;
      if (!n.aside) {
        this.plan = again ? end : null; this.cutShort = again ? [...this.cutShort, end] : []; this.tries = 0;
        const keep = kind ? this.chain(turn) : new Set();
        for (const x of [...this.work.keys()]) if (!keep.has(x)) this.work.delete(x);
      } else if (!kind) this.work.delete(turn);
      this.now = null;
      this.ends.set(turn, end); trim(this.ends, TURNS);
      // (an older host's turn has no kind: nothing is said of that one now)
      if (!n.aside || !this.plan) this.last = kind && !isEndKind(ev.kind) ? null : end;
      // (one that did something first wasn't refused for what came before it. A context that can't even be made shorter is
      //  what sets it off)
      if (kind === "filter") this.refused = /\bcompact/i.test(says) ? 2 : n.steps ? 1 : this.refused + 1;
      // (a turn that ended before its provider answered says nothing of that; what an unknown end says isn't known)
      else if (!kind || kind === "unknown" || n.steps) this.refused = 0;
      if (!this.refused) this.saidHeld = false;
      if (kind === "filter") this.inRow++; else if (!kind || kind === "unknown") this.inRow = 0;
      if (!n.aside) { if (kind === "filter") this.row = n.steps ? [turn] : [...this.row, turn]; else if (!kind || kind === "unknown" || n.steps) this.row = []; if (!kind) this.back = false; }
      return true;
    }
    return false;
  }
  /** Its agent goes on without what was refused. */
  private afresh() { this.refused = this.inRow = 0; this.row = []; this.saidHeld = false; this.last = null; }
  /** A turn that has what was to go on: the messages of the one cut short are its messages now. */
  private begins(turn: string) {
    const was = this.plan?.turn;
    if (this.plan) this.took = { turn, plan: this.plan, cutShort: this.cutShort, tries: this.tries, ids: [...this.messages].flatMap(([id, m]) => (m.turn === was ? id : [])) };
    this.plan = null;
    if (this.now?.turn === turn) this.now.goes = false;
    if (was !== undefined) this.last = null;
    if (was !== undefined) for (const m of this.messages.values()) if (m.turn === was) m.turn = turn;
  }
  /** The agent of the turn that was to go on with it never got that: it's as if that turn had never begun. */
  private never() {
    const x = this.took, w = x && this.work.get(x.turn);
    if (!x || this.plan || w?.n || x.tries + 1 >= TRIES || (this.now ? this.now.turn : this.last?.turn) !== x.turn) return;
    this.plan = x.plan; this.cutShort = x.cutShort; this.took = null;
    for (const id of x.ids) { const m = this.messages.get(id); if (m) m.turn = x.plan.turn; }
    // (a turn without an end yet is counted as that's written)
    this.tries = x.tries + (this.now ? 0 : 1);
    if (this.now) this.now.goes = true; else { this.last = x.plan; this.ends.delete(x.turn); }
  }
  /** That turn, and those whose work it had, the oldest first. */
  private chain(turn: string, seen = new Set<string>(), to = new Set<string>()): Set<string> {
    if (seen.has(turn)) return to;
    seen.add(turn);
    for (const x of this.work.get(turn)?.of ?? []) this.chain(x, seen, to);
    return to.add(turn);
  }
  /** What a turn had been given and had begun, with that of the turns it went on with. steps: the last few of `n`; lost:
   *  something of it comes to the agent another way. */
  workOf(turn: string): { given: Set<string>; steps: Step[]; n: number; lost: boolean } {
    const all = [...this.chain(turn)].flatMap((x) => this.work.get(x) ?? []);
    return { given: new Set(all.flatMap((w) => [...w.given])), steps: all.flatMap((w) => [...w.steps.values()]).slice(-STEPS), n: all.reduce((n, w) => n + w.n, 0), lost: all.some((w) => w.lost) };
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
    // (nor has one begun on what it isn't known to have read: where it ends so, the next is given it)
    if (!m.turn || m.unread) return { is: "queued" };
    const end = this.ends.get(m.turn);
    if (!end) return { is: "runs", turn: m.turn };
    const { again, ...rest } = end, still = again && this.plan === end;
    return still && again.at - end.at < this.soon ? { is: "queued", again: again.at } : { is: "ended", end: still ? end : rest, ...(m.unsure ? { unsure: true as const } : {}) };
  }
  /** Its provider refused this conversation twice in a row, whatever it was asked: something earlier in it sets the filter
   *  off, and will till its context is cleared. */
  get stuck() { return this.refused > 1; }
  /** The filter stopped its last two turns: that's the person's to look at. */
  get twice() { return this.inRow > 1; }
  /** The conversation's own turns that the filter stopped in a row, the first first. */
  get refusals(): readonly string[] { return this.row; }
  /** Its context was put back, and no turn has ended well since. */
  get wentBack() { return this.back; }
  get toldHeld() { return this.saidHeld; }
  /** The last turn's end, till another begins; the one's that is to go on, also with a command after it. */
  lastEnd(): TurnEnd | null { return this.now ? null : this.last; }
  /** One turn's, if it's still known. */
  endOf(turn: string): TurnEnd | undefined { return this.ends.get(turn); }
  /** Every turn's that is still known, the oldest first. */
  all(): TurnEnd[] { return [...this.ends.values()]; }
}
