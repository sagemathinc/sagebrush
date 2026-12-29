// End of the last turn and the messages and steps needed if it goes on. The same events drive the live timer and
// reconstruct it at startup. An automatic continuation takes over the plan when its agent may have it (dispatching).
import { type EndKind, isEndKind, sentence } from "../../../web/workspace/agent-chat/turn-end.ts";
import { scrubCredentials } from "../secrets.ts";
import { type Again, againOf } from "./goes-on.ts";
import { type Step, stepOf, STEPS } from "./given-again.ts";

/** `kind` null: it ended well. again: it was to go on by itself. */
export type TurnEnd = { turn: string; agent?: string; at: number; kind: EndKind | null; says?: string; retryAt?: number; unanswered?: true; waits?: true; again?: Again };
/** A turn's work. given: the messages its agent had, or was to have, from others: not the host's own words to go on, and
 *  not what comes to it another way (`lost`: there was such a one); steps: the last few, and how many in all; of: the
 *  turns whose work it went on with. */
type Work = { /** the host had it go on with what was cut short */ goes?: true; given: Set<string>; lost: boolean; steps: Map<string, Step>; n: number; of: string[]; /** its agent did something in it, or said a word */ did?: true };
/** What a message is, where that matters here. aside: not for the conversation's agent to work on (a command, a fresh
 *  run's, its program's own turn); goes: the host's, that a turn goes on with; of: the turn whose work it gives again. */
type Kind = { person: boolean; host: boolean; notices: boolean; aside: boolean; goes: boolean };

const MESSAGES = 2000, TRIES = 3;
const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value!); };
type Ev = { t: number; method: string; params: Record<string, unknown> };

/** These can be continued explicitly even if the last try failed for a different reason. */
export const manualKind = (kind: EndKind | null) => kind === "network" || kind === "overloaded" || kind === "limit" || kind === "credit" || kind === "unknown" || kind === "program";

export class TurnEnds {
  private kinds = new Map<string, Kind>();
  /** of the turn that runs, the last one, and those whose work isn't done */
  private work = new Map<string, Work>();
  private now: { progress?: boolean; guided?: boolean; turn: string; error?: { kind: EndKind; says: string; retryAt?: number }; waits?: true; steps: number; notices: boolean; aside: boolean; goes: boolean } | null = null;
  /** the turn that goes on by itself, till it does or another begins */
  private plan: TurnEnd | null = null;
  /** …as it was before the turn that runs, or ran last, took it over */
  private took: { turn: string; plan: TurnEnd; cutShort: TurnEnd[]; tries: number } | null = null;
  /** how many turns began to, and the host stopped before their agent had it */
  private tries = 0;
  /** the turns cut short whose work no turn has gone on with to its end, the oldest first */
  private cutShort: TurnEnd[] = [];
  private last: TurnEnd | null = null;
  /** how many times the work was tried again by itself since the person wrote, or a turn ended well */
  private tried = 0;
  /** until when each program's provider said to wait, since a turn of that program's ended well */
  private untils = new Map<string, number>();
  /** what the provider's filter refused in a row, in this context, without making progress */
  private refused = 0;
  private program?: string;
  /** the turns in a row it stopped, whatever they had done by then */
  private inRow = 0;
  /** One event of the log, in its order; true: a turn ended, or doesn't go on after all, or a message was dropped. */
  apply({ t, method, params: p }: Ev): boolean {
    const id = String(p.id);
    if (method === "chat.message") {
      const host = p.author === "host";
      const k: Kind = { person: p.author === "person", host, notices: p.author !== "agent" && p.notices === true, aside: p.command === true || p.own === true || p.fresh !== undefined, goes: host && typeof p.again === "string" };
      this.kinds.delete(id);
      if (host || k.person || k.notices || k.aside) { this.kinds.set(id, k); trim(this.kinds, MESSAGES); }
    } else if (method === "chat.receipt") {
      if (p.state === "read" && this.now && p.turn_id === this.now.turn && this.kinds.get(id)?.person) { this.now.guided = true; this.tried = 0; }
      // (on its way to its agent, which may have it from now on: never a second time)
      if (this.kinds.get(id)?.goes && p.state !== "dropped" && typeof p.turn_id === "string") this.begins(p.turn_id, true);
      if (this.kinds.get(id)?.goes && p.state === "dropped" && p.reason === "restart") this.never();
      // (it waited for a sign-in, and wake-ups are paused: it's to go on as before it began)
      if (this.kinds.get(id)?.goes && p.state === "dropped" && p.reason === "paused") this.never(true);
      // (a wake its agent isn't known to have had: its watch gives it again. An answer that wasn't read is given again here)
      if (p.state === "dropped" || p.state === "queued" || p.state === "unread" && this.kinds.get(id)?.host) {
        for (const [turn, w] of this.work) if (w.given.delete(id)) {
          w.lost = true;
          // (all that its turn was given waits again, so its agent never had that, nor what was cut short before it. A turn that
          //  goes on by itself was given that too, whatever else came while it ran)
          if (p.state === "queued" && !w.given.size && !w.goes && this.took?.turn === turn) this.never();
        }
      }
      else if ((p.state === "started" || p.state === "delivered" || p.state === "read") && !this.kinds.get(id)?.goes) this.work.get(p.turn_id as string)?.given.add(id);
      // The host's retry itself expired while waiting for sign-in. A newer
      // message can still be in the queue, so there need not be a prep failure.
      if (p.state === "dropped" && p.reason === "late" && this.kinds.get(id)?.goes) return this.lapse();
    } else if (method === "chat.notice" && typeof p.lapsed === "string") {
      if (p.lapsed === (this.plan ?? this.over)?.turn) return this.lapse();
    } else if (method === "chat.given") {
      // (a start of the host found that the agent never had this turn: what was cut short before it is still to go on)
      if (p.never === true && this.took?.turn === p.turn_id) { this.never(); return true; }
    } else if (method === "chat.stop") {
      // (for one that was to go on just now: that one has it)
      if (this.now?.goes && this.now.turn === p.turn_id) this.begins(this.now.turn, true);
      // A newer message took the old work along. Keep just the new turn's
      // own messages and steps if it too has to be retried.
      if (this.now && this.cutShort.at(-1)?.turn === p.turn_id) {
        this.work.get(this.now.turn)!.of = [];
        this.lapse();
      }
      // (pressed as the turn was ending: it's the person's)
      if (this.last?.turn === p.turn_id && this.last?.kind) { this.last.kind = "stopped"; delete this.last.says; }
      if (this.plan?.turn === p.turn_id || this.last?.turn === p.turn_id && !this.now) return this.lapse();
    } else if (method === "chat.cleared") { this.refused = this.inRow = this.tried = 0; this.last = null; this.took = null; return this.lapse(); }
    else if (method === "turn.event") {
      const ev = p.event as Record<string, unknown> | undefined;
      if (ev?.type === "turn_started" && typeof p.agent === "string" && p.agent !== this.program) {
        this.refused = this.inRow = this.tried = 0;
        this.program = p.agent;
      }
      return this.event(t, p.turn_id as string, p.messages, p.continues, ev);
    }
    return false;
  }
  private event(t: number, turn: string, given: unknown, continues: unknown, ev?: Record<string, unknown>): boolean {
    if (ev?.type === "turn_started") {
      const l = Array.isArray(given) ? (given as string[]) : [];
      const all = (is: (k: Kind) => boolean) => l.length > 0 && l.every((id) => { const k = this.kinds.get(id); return !!k && is(k); });
      const aside = all((k) => k.aside), goes = !!this.plan && all((k) => k.goes);
      // A new turn may take up work even after the timer has ended.
      const over = this.over;
      if (!aside && over && continues === over.turn) this.cutShort = [over];
      if (!aside && l.some((id) => this.kinds.get(id)?.person)) this.tried = 0;
      this.now = { turn, steps: 0, notices: all((k) => k.notices), aside, goes };
      this.work.set(turn, { ...(l.some((id) => this.kinds.get(id)?.goes) ? { goes: true as const } : {}), given: new Set(l.filter((id) => !this.kinds.get(id)?.goes)), lost: false, steps: new Map(), n: 0, of: aside ? [] : this.cutShort.map((x) => x.turn) });
      if (!aside && !goes) this.begins(turn);
      // (the same try again, once it was signed in: that's the one that has the plan now)
      if (!aside && this.took && this.last?.waits && this.last.turn === this.took.turn && l.some((id) => this.kinds.get(id)?.goes)) this.took.turn = turn;
      // (while one is to go on, that's what there is to say)
      if (!this.plan) this.last = null;
    } else if (ev?.type === "model_prep" && ev.step === "back") {
      // (what waited for it doesn't any more)
      if (this.last?.turn === turn && this.last.waits) { this.last = null; return this.lapse(); }
    } else if (this.now?.turn !== turn) return false;
    else if ((ev?.type === "text_delta" && ev.text) || ev?.type === "tool_call_finished") {
      this.refused = 0; this.now.progress = true; this.work.get(turn)!.did = true;
      if (ev.type === "tool_call_finished") {
        this.now.steps++;
        const s = this.work.get(turn)!.steps.get(String(ev.call));
        if (s) s.done = ev.status === "ok" ? "ok" : "error";
      }
    } else if (ev?.type === "tool_call_started") {
      const w = this.work.get(turn)!;
      w.steps.set(String(ev.call), stepOf(ev)); w.n++; w.did = true; trim(w.steps, STEPS);
      if (this.now.goes) this.begins(turn, true);
    } else if (ev?.type === "model_prep" && ev.state === "failed") { this.now.waits = true; this.now.error = { kind: "program", says: String(ev.text ?? "") }; }
    else if (ev?.type === "turn_error" && isEndKind(ev.kind)) {
      this.now.error = { kind: ev.kind, says: String(ev.message ?? "") };
      if (typeof ev.retryAt === "number") this.now.error.retryAt = ev.retryAt;
      if (ev.waits === true) this.now.waits = true;
    }
    else if (ev?.type === "turn_finished") {
      const n = this.now, kind = ev.outcome === "completed" ? null : isEndKind(ev.kind) ? ev.kind : "unknown";
      // (the host stopped, or couldn't write, before its agent had it: it's as if it never began. But not for ever)
      if (n.goes && this.plan) {
        if (kind === "host" && ++this.tries < TRIES) { this.now = null; this.work.delete(turn); return false; }
        this.begins(turn, true);
      }
      const says = kind && kind !== "stopped" && kind !== "host" && n.error ? sentence(scrubCredentials(n.error.says)) : "";
      const end: TurnEnd = { turn, agent: this.program, at: t, kind, ...(says ? { says } : {}), ...(kind && kind !== "stopped" && n.waits ? { waits: true as const } : {}) };
      const again = kind ? againOf(ev.again) : undefined;
      if (again) end.again = again;
      else if (ev.unanswered === true) end.unanswered = true;
      if (n.error?.retryAt) { end.retryAt = n.error.retryAt; this.untils.set(this.program ?? "", Math.max(this.until(this.program), n.error.retryAt)); }
      else if (!kind && !n.aside) this.untils.delete(this.program ?? "");
      if (!kind && !n.aside) this.tried = 0;
      if (!n.aside) {
        this.plan = again ? end : null;
        // A retry waiting for sign-in still depends on the earlier messages. Its own
        // messages will come back separately, just as for any other waiting turn.
        if (again) this.cutShort = [...this.cutShort, end];
        else if (!end.waits) this.cutShort = [];
        this.tries = 0;
        const keep = again || manualKind(kind) || end.unanswered || end.waits || kind === "host" && this.took?.turn === turn ? this.chain(turn) : new Set();
        for (const x of [...this.work.keys()]) if (!keep.has(x)) this.work.delete(x);
      } else this.work.delete(turn);
      this.now = null;
      // (an older host's turn has no kind: nothing is said of that one now)
      if (!n.aside || !this.plan) this.last = kind && !isEndKind(ev.kind) ? null : end;
      // (one that did something first wasn't refused for what came before it. A context that can't even be made shorter is
      //  what sets it off)
      if (kind === "filter") this.refused = /\bcompact/i.test(says) ? 2 : n.steps ? 1 : this.refused + 1;
      // (a turn that ended before its provider answered says nothing of that; what an unknown end says isn't known)
      else if (!kind || kind === "unknown" || n.steps) this.refused = 0;
      if (kind === "filter") this.inRow++; else if (!kind || kind === "unknown" || n.progress) this.inRow = 0;
      return true;
    }
    return false;
  }
  /** A turn that has what was to go on: the messages of the one cut short are its messages now. itself: the host had it go on. */
  private begins(turn: string, itself = false) {
    const was = this.plan?.turn;
    if (this.plan && itself) this.tried = this.plan.again!.n;
    if (this.plan) this.took = { turn, plan: this.plan, cutShort: this.cutShort, tries: this.tries };
    this.plan = null;
    if (this.now?.turn === turn) this.now.goes = false;
    if (was !== undefined) this.last = null;
  }
  /** The agent of the turn that was to go on with it never got that: it's as if that turn had never begun. held: it only waits, which is no try of it. */
  private never(held = false) {
    const x = this.took;
    if (!x || !this.untouched || !held && x.tries + 1 >= TRIES) return;
    this.plan = x.plan; this.cutShort = x.cutShort; this.took = null;
    // (a turn without an end yet is counted as that's written)
    this.tries = x.tries + (this.now || held ? 0 : 1);
    this.tried = Math.max(0, x.plan.again!.n - 1);
    if (this.now) this.now.goes = true; else this.last = x.plan;
  }
  /** Whether the last turn is the one that was to go on, and its agent did nothing in it: it can wait as before it began. */
  get untouched(): boolean {
    const x = this.took;
    return !!x && !this.plan && !this.work.get(x.turn)?.n && (this.now ? this.now.turn : this.last?.turn) === x.turn;
  }
  /** That turn, and those whose work it had, the oldest first. */
  private chain(turn: string, seen = new Set<string>(), to = new Set<string>()): Set<string> {
    if (seen.has(turn)) return to;
    seen.add(turn);
    for (const x of this.work.get(turn)?.of ?? []) this.chain(x, seen, to);
    return to.add(turn);
  }
  /** What a turn had been given and had begun, with that of the turns it went on with. steps: the last few of `n`; lost:
   *  something of it comes to the agent another way; did: its agent did or said something in one of them; unheard: those given only
   *  to turns in which it did neither. */
  workOf(turn: string): { given: Set<string>; steps: Step[]; n: number; lost: boolean; did: boolean; unheard: Set<string> } {
    const all = [...this.chain(turn)].flatMap((x) => this.work.get(x) ?? []);
    // An answer to a question still open can be sent again under the same id. Its last place counts.
    const given = new Set<string>(), heard = new Set(all.flatMap((w) => (w.did ? [...w.given] : [])));
    for (const w of all) for (const id of w.given) { given.delete(id); given.add(id); }
    return { given, steps: all.flatMap((w) => [...w.steps.values()]).slice(-STEPS), n: all.reduce((n, w) => n + w.n, 0), lost: all.some((w) => w.lost), did: all.some((w) => w.did), unheard: new Set([...given].filter((id) => !heard.has(id))) };
  }
  /** Keep the open file of each message while its turn may still need it. */
  needed(id: string): boolean { for (const w of this.work.values()) if (w.given.has(id)) return true; return false; }
  /** Nothing goes on by itself, and no turn is told to: true if something was to. */
  lapse(): boolean { const was = !!this.plan; this.plan = null; this.cutShort = []; this.took = null; if (!this.now) this.work.clear(); return was; }
  /** The turn that goes on by itself, and when. */
  get goesOn(): (TurnEnd & { again: Again }) | null { return this.plan as (TurnEnd & { again: Again }) | null; }
  /** Exhaustion ends the timer. Keep that work available to the button until another turn begins. */
  get manual(): TurnEnd | null {
    const e = this.last;
    return e && !e.waits && !this.plan && manualKind(e.kind) && this.work.has(e.turn) ? e : null;
  }
  /** The last turn, if its agent never answered what it was given, however it ended: the next one has that too. */
  get unheard(): TurnEnd | null {
    const e = this.last;
    return e && e.unanswered && !e.waits && !this.plan && this.work.has(e.turn) ? e : null;
  }
  private get over() { return this.manual ?? this.unheard; }
  /** How many times the work was tried again by itself since the person wrote, or a turn ended well. */
  get triedAgain() { return this.tried; }
  /** Until when that program's provider said to wait (0: it didn't). */
  until(program: string | undefined): number { return this.untils.get(program ?? "") ?? 0; }
  get guided() { return !!this.now?.guided; }
  /** The turns cut short that nothing has gone on with yet. */
  get left(): readonly TurnEnd[] { return this.cutShort; }
  /** Whether the turn that runs is one that may go on by itself when it's cut short: its agent was given work. */
  get works(): boolean { return !!this.now && !this.now.aside && !this.now.notices; }
  /** Its provider refused this conversation twice in a row, whatever it was asked: something earlier in it sets the filter
   *  off, and will till its context is cleared. */
  get stuck() { return this.refused > 1 && !this.now?.steps; }
  /** The filter stopped its last two turns: that's the person's to look at. */
  get twice() { return this.inRow > 1; }
  /** The last turn's end, till another begins; the one's that is to go on, also with a command after it. */
  lastEnd(): TurnEnd | null { return this.now ? null : this.last; }
}
