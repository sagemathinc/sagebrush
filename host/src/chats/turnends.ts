// End of the last turn and the messages and steps needed if it goes on. The same events drive the live timer and
// reconstruct it at startup. An automatic continuation takes over the plan when its agent may have it (dispatching).
import { type EndKind, isEndKind, sentence } from "../../../web/workspace/agent-chat/turn-end.ts";
import { scrubCredentials } from "../secrets.ts";
import { type Again, againOf } from "./goes-on.ts";
import { type Step, stepOf, STEPS } from "./given-again.ts";

/** Why the person may have a conversation's agent start with an empty context and go on: its provider refuses what is in
 *  this one, or it's too long for its model. */
export type Afresh = "filter" | "full";
const isAfresh = (x: unknown): x is Afresh => x === "filter" || x === "full";
/** `kind` null: it ended well. again: it was to go on by itself. */
export type TurnEnd = { turn: string; agent?: string; at: number; kind: EndKind | null; says?: string; retryAt?: number; unanswered?: true; waits?: true; again?: Again; /** its context was cleared for its agent to go on, and why */ afresh?: Afresh };
/** A turn's work. given: the messages its agent had, or was to have, from others: not the host's own words to go on, and
 *  not what comes to it another way (`lost`: there was such a one); steps: the last few, and how many in all; of: the
 *  turns whose work it went on with. */
type Work = { /** its agent's context was cleared after it, for it to go on */ afresh?: Afresh; /** the host had it go on with what was cut short */ goes?: true; given: Set<string>; lost: boolean; steps: Map<string, Step>; n: number; of: string[]; /** its agent did something in it, or said a word */ did?: true; /** when it ended with nothing planned: since then nobody goes on with it */ since?: number };
/** What a message is, where that matters here. aside: not for the conversation's agent to work on (a command, a fresh
 *  run's, its program's own turn); goes: the host's, that a turn goes on with; of: the turn whose work it gives again. */
/** …wake: the host's news alone; its: the messages it gives again, after an update. */
type Kind = { wake: boolean; its?: string[]; person: boolean; /** …or the host's, to go on with one of the person's */ theirs?: true; host: boolean; notices: boolean; aside: boolean; goes: boolean };

const MESSAGES = 2000, TRIES = 3;
const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value!); };
type Ev = { t: number; method: string; params: Record<string, unknown> };

/** These can be continued explicitly even if the last try failed for a different reason. */
export const manualKind = (kind: EndKind | null) => kind === "network" || kind === "overloaded" || kind === "limit" || kind === "credit" || kind === "unknown" || kind === "program";

export class TurnEnds {
  private kinds = new Map<string, Kind>();
  /** of the turn that runs, the last one, and those whose work isn't done */
  private work = new Map<string, Work>();
  private now: { progress?: boolean; guided?: boolean; turn: string; error?: { kind: EndKind; says: string; retryAt?: number }; waits?: true; steps: number; notices: boolean; aside: boolean; goes: boolean; wakes: boolean; /** the person began it, or it goes on with one of theirs under a hold */ person: boolean } | null = null;
  /** the turn that goes on by itself, till it does or another begins */
  private plan: TurnEnd | null = null;
  /** …as it was before the turn that runs, or ran last, took it over */
  private took: { turn: string; plan: TurnEnd; cutShort: TurnEnd[]; tries: number } | null = null;
  /** how many turns began to, and the host stopped before their agent had it */
  private tries = 0;
  /** the turns cut short whose work no turn has gone on with to its end, the oldest first */
  private cutShort: TurnEnd[] = [];
  private last: TurnEnd | null = null;
  /** what nobody answered before it, and the turn that runs (or ran last) wasn't given: a command, a wake on an agent with
   *  a record of its own. It's for the next one that isn't such a one, whatever became of those: they end nothing of it */
  private aside: TurnEnd | null = null;
  /** a turn's work, planned or unanswered, and the turns that took it along, one after another where none reached its agent (it
   *  wasn't signed in, say): till one does, it's still for the next one, and a Stop of any of them is one of it too */
  private along: { over: TurnEnd; turns: Set<string> } | null = null;
  /** how many times the work was tried again by itself since the person wrote, or a turn ended well */
  private tried = 0;
  /** until when each program's provider said to wait, since a turn of that program's ended well */
  private untils = new Map<string, number>();
  /** what the provider's filter refused in a row, in this context, without making progress */
  private refused = 0;
  /** the person was told that wakes wait for that */
  private saidHeld = false;
  /** The turn that its provider's filter stopped, and which no person has seen to since. held: nothing is given to its agent but
   *  the person's own words, till it went back or was cleared, or a turn that the person began got past the filter; after that
   *  (a turn like that on top of what was refused) its agent can still go back, till the person begins another. */
  private stop: { turn: string; at: number; agent?: string; held: boolean; /** who sent what began it */ from: string[] } | null = null;
  /** the latest turns that were refused */
  private refusedTurns = new Set<string>();
  /** its agent went back, and no turn of the conversation ended well since: it doesn't do so by itself again */
  private went = false;
  /** the latest refused turns that its agent went back from by itself, and who had sent what each was given */
  private wentFrom = new Map<string, string[]>();
  private program?: string;
  /** the agents whose context may still have a refusal in it: no turn of theirs ended well since, nor did it go back */
  private refusals = new Set<string>();
  /** …and those whose context went back to an earlier turn's end, with no turn of theirs that ended well since */
  private backs = new Set<string>();
  /** programs whose filter refused something before anything came of it, since they last did something */
  private untold = new Set<string>();
  /** the turns in a row it stopped, whatever they had done by then */
  private inRow = 0;
  /** `moved`: a turn goes on with the work of another; `back`: its agent never had that turn (fates.ts) */
  constructor(private tells: { moved(was: string, turn: string): void; back(turn: string): void } = { moved() {}, back() {} }) {}
  /** One event of the log, in its order; true: a turn ended, or doesn't go on after all, or a message was dropped. */
  apply(e: Ev): boolean { const r = this.take(e); if (!this.refused && !this.stop?.held) this.saidHeld = false; return r; }
  private take({ t, method, params: p }: Ev): boolean {
    const id = String(p.id);
    if (method === "chat.held") {
      // (a copy of a chat that was held: what it has of that one is in here too)
      this.stop = { turn: typeof p.turn === "string" ? p.turn : "", at: t, held: true, from: [] };
    } else if (method === "chat.message") {
      const host = p.author === "host";
      const k: Kind = { person: p.author === "person", ...(p.author === "person" || host && p.person === true ? { theirs: true as const } : {}), host, notices: p.author !== "agent" && p.notices === true, aside: p.command === true || p.own === true || p.fresh !== undefined, goes: host && typeof p.again === "string", wake: host && typeof p.again !== "string" && !Array.isArray(p.its) && p.fresh === undefined && !id.startsWith("on-"), ...(host && Array.isArray(p.its) && p.its.length ? { its: p.its.map(String) } : {}) };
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
        for (const [turn, w] of this.work) if (this.ids(id).filter((x) => w.given.delete(x)).length) {
          w.lost = true;
          // (all that its turn was given waits again, so its agent never had that, nor what was cut short before it. A turn that
          //  goes on by itself was given that too, whatever else came while it ran)
          if (p.state === "queued" && !w.given.size && !w.goes) { if (this.took?.turn === turn) this.never(); else this.unhad(turn); }
        }
      }
      else if ((p.state === "started" || p.state === "delivered" || p.state === "read") && !this.kinds.get(id)?.goes) for (const x of this.ids(id)) this.work.get(p.turn_id as string)?.given.add(x);
      // The host's retry itself expired while waiting for sign-in. A newer
      // message can still be in the queue, so there need not be a prep failure.
      if (p.state === "dropped" && p.reason === "late" && this.kinds.get(id)?.goes) return this.lapse();
    } else if (method === "chat.notice" && p.held === true) this.saidHeld = true;
    else if (method === "chat.notice" && typeof p.lapsed === "string") {
      if (p.lapsed === this.aside?.turn) this.aside = null;
      if ([this.plan ?? this.over ?? undefined, this.cutShort.at(-1)].some((x) => x?.turn === p.lapsed)) {
        // (its turn has begun: what is too old by now isn't among its work)
        if (this.now) this.work.get(this.now.turn)!.of = [];
        return this.lapse();
      }
    } else if (method === "chat.notice" && Array.isArray(p.old)) {
      for (const x of p.old) this.work.delete(String(x));
    } else if (method === "chat.given") {
      // (a start of the host found that the agent never had this turn: what was cut short before it is still to go on)
      if (p.never === true && this.took?.turn === p.turn_id) { this.never(); return true; }
      if (p.never === true) this.unhad(p.turn_id as string);
    } else if (method === "chat.stop") {
      // (for one that was to go on just now: that one has it)
      if (this.now?.goes && this.now.turn === p.turn_id) this.begins(this.now.turn, true);
      // A newer message took the old work along. Keep just the new turn's
      // own messages and steps if it too has to be retried.
      if (this.now && this.cutShort.at(-1)?.turn === p.turn_id) {
        this.work.get(this.now.turn)!.of = [];
        this.lapse();
      }
      if (this.aside && (this.aside.turn === p.turn_id || this.along?.over.turn === this.aside.turn && this.along.turns.has(p.turn_id as string))) { this.aside = null; if (!this.now) return this.lapse(); }
      // (what that turn wasn't given isn't stopped with it: lapse)
      // (pressed as the turn was ending: it's the person's)
      if (this.last?.turn === p.turn_id && this.last?.kind) { this.last.kind = "stopped"; delete this.last.says; }
      if (this.plan?.turn === p.turn_id || this.last?.turn === p.turn_id && !this.now) return this.lapse();
    } else if (method === "chat.back") {
      // (its agent doesn't have what was refused, nor anything after it)
      this.refused = this.inRow = this.tried = 0; this.last = null; this.took = this.aside = null; this.refusals.delete(this.program ?? ""); this.backs.add(this.program ?? ""); this.untold.delete(this.program ?? ""); this.stop = null; this.went = true;
      if (typeof p.itself === "string") { this.wentFrom.set(p.itself, Array.isArray(p.from) ? p.from.filter((x): x is string => typeof x === "string") : []); trim(this.wentFrom, 100); }
      return this.lapse();
    } else if (method === "chat.cleared") {
      this.refusals.clear(); this.backs.clear(); this.untold.clear(); this.stop = null;
      const end = this.last, was = end && end.turn === p.goes && isAfresh(p.why) ? this.workOf(end.turn) : null, why = p.why as Afresh;
      this.refused = this.inRow = this.tried = 0; this.last = null; this.took = this.aside = null;
      const lapsed = this.lapse();
      if (!was || !end) return lapsed;
      // (cleared for its agent to go on: at once, with what that turn had if the person said so. Of its steps, only that there were some)
      const again = p.again === true;
      this.work.set(end.turn, { afresh: why, given: again ? was.given : new Set(), lost: again && was.lost, steps: new Map(again ? was.steps.map((s, i) => [String(i), s]) : []), n: was.n, of: [] });
      this.plan = this.last = { ...end, waits: undefined, retryAt: undefined, unanswered: undefined, afresh: why, again: { at: t, n: 0 } };
      this.cutShort = [this.plan]; this.tries = 0;
      return true;
    }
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
      const aside = all((k) => k.aside), own = all((k) => k.goes), goes = !!this.plan && own;
      // A new turn may take up work even after the timer has ended.
      // (the host's own try goes on with what was planned, also once it was signed in: what was left aside waits on)
      if (aside || this.leaves(l)) this.putAside(); else if (!own) this.unite();
      const over = [this.manual, this.unheard].find((x) => x && continues === x.turn), wakes = l.length > 0 && this.wakes(l);
      if (!aside && !own && !this.leaves(l)) this.aside = null;
      // (the turn before it took that along, and waits for a sign-in: it's this one's now)
      const left = !over && !this.plan && this.last?.waits ? this.cutShort.find((x) => x.turn === continues) : undefined, work = over ?? this.plan ?? left;
      if (!aside && over) { this.cutShort = [over]; this.tells.moved(over.turn, turn); }
      if (!aside && left) { this.tells.back(this.last!.turn); this.tells.moved(left.turn, turn); }
      if (!aside && work) { if (this.along?.over !== work) this.along = { over: work, turns: new Set() }; this.along.turns.add(turn); }
      if (!aside && l.some((id) => this.kinds.get(id)?.person)) this.tried = 0;
      const person = !aside && (l.some((id) => this.kinds.get(id)?.theirs) || own && !!this.stop?.held);
      // (the person goes on with it as it is)
      if (person && this.stop && !this.stop.held) { this.stop = null; this.refusals.delete(this.program ?? ""); this.backs.delete(this.program ?? ""); }
      this.now = { turn, steps: 0, notices: all((k) => k.notices), aside, goes, wakes, person };
      this.work.set(turn, { ...(l.some((id) => this.kinds.get(id)?.goes) ? { goes: true as const } : {}), given: new Set(l.filter((id) => !this.kinds.get(id)?.goes).flatMap((id) => this.ids(id))), lost: false, steps: new Map(), n: 0, of: aside ? [] : this.cutShort.map((x) => x.turn) });
      if (!aside && !goes) this.begins(turn);
      // (the same try again, once it was signed in: that's the one that has the plan now)
      if (!aside && this.took && this.last?.waits && this.last.turn === this.took.turn && l.some((id) => this.kinds.get(id)?.goes)) { if (!left) { this.tells.back(this.took.turn); this.tells.moved(this.took.plan.turn, turn); } this.took.turn = turn; }
      // (while one is to go on, that's what there is to say)
      if (!this.plan) this.last = null;
    } else if (ev?.type === "model_prep" && ev.step === "back") {
      // (what waited for it doesn't any more)
      // (nor is there anything to try again; what nobody answered before it is for the next one all the same)
      if (this.last?.turn === turn && this.last.waits) { this.last = null; return this.unhad(turn) || this.lapse(); }
    } else if (this.now?.turn !== turn) return false;
    else if ((ev?.type === "text_delta" && ev.text && ev.notice !== true) || ev?.type === "tool_call_finished") {
      this.refused = 0; this.now.progress = true; this.untold.delete(this.program ?? ""); this.work.get(turn)!.did = true;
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
        if (kind === "host" && ++this.tries < TRIES) { this.now = null; this.work.delete(turn); this.tells.back(turn); return false; }
        this.begins(turn, true);
      }
      const says = kind && kind !== "stopped" && kind !== "host" && n.error ? sentence(scrubCredentials(n.error.says)) : "";
      const end: TurnEnd = { turn, agent: this.program, at: t, kind, ...(says ? { says } : {}), ...(kind && kind !== "stopped" && n.waits ? { waits: true as const } : {}) };
      const again = kind ? againOf(ev.again) : undefined;
      if (again) end.again = again;
      else if (ev.unanswered === true && !n.aside) end.unanswered = true;
      if (n.error?.retryAt) { end.retryAt = n.error.retryAt; this.untils.set(this.program ?? "", Math.max(this.until(this.program), n.error.retryAt)); }
      else if (!kind && !n.aside) this.untils.delete(this.program ?? "");
      if (!kind && !n.aside) { this.tried = 0; this.went = false; }
      const from = this.along?.turns.has(turn) ? this.along.over : undefined;
      if (!n.aside) {
        this.plan = again ? end : null;
        // A retry waiting for sign-in still depends on the earlier messages. Its own
        // messages will come back separately, just as for any other waiting turn.
        if (again) this.cutShort = [...this.cutShort, end];
        else if (!end.waits) this.cutShort = [];
        this.tries = 0;
        const keep = again || manualKind(kind) || kind === "filter" || kind === "full" || end.unanswered || end.waits || kind === "host" && this.took?.turn === turn ? this.chain(turn) : new Set<string>();
        if (kind && from) this.chain(from.turn, undefined, keep);
        if (this.aside) this.chain(this.aside.turn, undefined, keep);
        for (const [x, w] of [...this.work]) if (!keep.has(x)) this.work.delete(x); else if (!again) w.since ??= t;
      } else this.work.delete(turn);
      this.now = null;
      // (an older host's turn has no kind: nothing is said of that one now)
      if (!n.aside || !this.plan) this.last = kind && !isEndKind(ev.kind) ? null : end;
      // (one that did something first wasn't refused for what came before it. A context that can't even be made shorter is
      //  what sets it off)
      if (kind === "filter") this.refused = /\bcompact/i.test(says) ? 2 : n.steps ? 1 : this.refused + 1;
      // (a turn that ended before its provider answered says nothing of that; what an unknown end says isn't known)
      else if (!kind || kind === "unknown" || n.steps) this.refused = 0;
      if (kind === "filter" && ev.held === true) { this.stop = { turn, at: t, ...(this.program ? { agent: this.program } : {}), held: true, from: Array.isArray(ev.from) ? ev.from.filter((x): x is string => typeof x === "string") : [] }; this.saidHeld = false; this.refusedTurns.add(turn); if (this.refusedTurns.size > 100) this.refusedTurns.delete(this.refusedTurns.values().next().value!); }
      else if (this.stop?.held && n.person && (!kind || n.progress && kind !== "filter" && kind !== "host" && kind !== "stopped")) this.stop.held = false;
      if (kind === "filter") this.refusals.add(this.program ?? ""); else if (!kind && !n.aside && !this.stop) { this.refusals.delete(this.program ?? ""); this.backs.delete(this.program ?? ""); }
      if (kind === "filter" && !n.progress) this.untold.add(this.program ?? "");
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
    if (was !== undefined) { this.last = null; this.tells.moved(was, turn); }
  }
  /** The agent of the turn that was to go on with it never got that: it's as if that turn had never begun. held: it only waits, which is no try of it. */
  private never(held = false) {
    const x = this.took;
    if (!x || !this.untouched || !held && x.tries + 1 >= TRIES) return;
    this.plan = x.plan; this.cutShort = x.cutShort; this.took = null; this.tells.back(x.turn);
    // (a turn without an end yet is counted as that's written)
    this.tries = x.tries + (this.now || held ? 0 : 1);
    this.tried = Math.max(0, x.plan.again!.n - 1);
    if (this.now) this.now.goes = true; else this.last = x.plan;
  }
  /** Its agent never had that turn, which had taken along what nobody answered: that's for the next one. */
  private unhad(turn: string): boolean {
    const over = this.along?.turns.has(turn) ? this.along.over : null;
    // (one that is still to go on by itself does)
    if (!over || over === this.plan || !this.work.has(over.turn)) return false;
    if (this.aside && this.aside !== over) this.work.get(this.aside.turn)!.of.push(over.turn); else this.aside = over;
    this.took = this.plan = null; this.cutShort = [];
    this.tells.back(turn);
    return true;
  }
  /** A turn begins that isn't given what nobody answered. */
  private putAside() {
    const x = this.unheard;
    if (!x || x === this.aside) return;
    if (this.aside) this.work.get(this.aside.turn)!.of.push(x.turn); else this.aside = x;
  }
  /** A turn takes along all that nobody answered: what was left aside, and what failed since, are one work. */
  private unite() {
    const x = this.aside, to = this.plan ?? [this.unheard, this.manual, this.last?.waits ? this.cutShort.at(-1) : null].find((y) => y && y !== x);
    if (!x || !to || !this.work.has(to.turn)) return;
    this.work.get(to.turn)!.of.push(x.turn); this.tells.moved(x.turn, to.turn);
    if (!this.plan) to.unanswered = true;
    this.aside = null;
  }
  /** What a turn with these messages takes along of what nobody answered: chats.ts asks as it begins one that leaves nothing aside. */
  takes(): TurnEnd | null { this.unite(); return this.unheard; }
  /** What a message gives: itself, or those it gives again. */
  private ids(id: string): readonly string[] { return this.kinds.get(id)?.its ?? [id]; }
  private wakes(ids: readonly string[]) { return ids.every((id) => this.kinds.get(id)?.wake); }
  /** Whether a turn with these messages leaves aside what nobody answered: a wake, on an agent with a record of its own (which
   *  would keep a copy for each wake that fails). An open model's has none of it. */
  leaves(ids: readonly string[]): boolean { return this.program !== "open" && ids.length > 0 && this.wakes(ids); }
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
   *  to turns in which it did neither; in: the last turn each was given to. */
  workOf(turn: string): { given: Set<string>; steps: Step[]; n: number; lost: boolean; did: boolean; unheard: Set<string>; in: Map<string, string>; afresh?: Afresh } {
    const turns = [...this.chain(turn)].filter((x) => this.work.has(x)), all = turns.map((x) => this.work.get(x)!), last = new Map(turns.flatMap((x) => [...this.work.get(x)!.given].map((id) => [id, x] as const)));
    // An answer to a question still open can be sent again under the same id. Its last place counts.
    const given = new Set<string>(), heard = new Set(all.flatMap((w) => (w.did ? [...w.given] : [])));
    for (const w of all) for (const id of w.given) { given.delete(id); given.add(id); }
    return { given, steps: all.flatMap((w) => [...w.steps.values()]).slice(-STEPS), n: all.reduce((n, w) => n + w.n, 0), lost: all.some((w) => w.lost), did: all.some((w) => w.did), unheard: new Set([...given].filter((id) => !heard.has(id))), in: last, afresh: all.findLast((w) => w.afresh)?.afresh };
  }
  /** Of what that turn was given or took along: the turns that nobody has gone on with since `before`, and whether that was
   *  more than the host's own news. */
  old(turn: string, before: number): { turns: string[]; asked: boolean } {
    const turns = [...this.chain(turn)].filter((x) => (this.work.get(x)?.since ?? Infinity) < before);
    return { turns, asked: turns.some((x) => { const g = this.work.get(x)!; return !g.given.size && !!g.n || !this.wakes([...g.given]); }) };
  }
  /** Keep the open file of each message while its turn may still need it. */
  needed(id: string): boolean { for (const w of this.work.values()) if (w.given.has(id)) return true; return false; }
  /** Nothing goes on by itself, and no turn is told to: true if something was to. */
  lapse(): boolean {
    // (what was left aside isn't that turn's: it goes on waiting for the next one)
    const was = !!this.plan, keep = this.aside && this.work.has(this.aside.turn) ? this.chain(this.aside.turn) : null;
    this.plan = null; this.cutShort = []; this.took = null; if (this.along?.over !== this.aside) this.along = null;
    if (!keep) this.aside = null;
    if (this.last) delete this.last.unanswered;
    if (!this.now) for (const x of [...this.work.keys()]) if (!keep?.has(x)) this.work.delete(x);
    return was;
  }
  /** The turn that goes on by itself, and when. */
  get goesOn(): (TurnEnd & { again: Again }) | null { return this.plan as (TurnEnd & { again: Again }) | null; }
  /** Exhaustion ends the timer. Keep that work available to the button until another turn begins. */
  get manual(): TurnEnd | null {
    const e = this.last;
    return e && !e.waits && !this.plan && manualKind(e.kind) && this.work.has(e.turn) ? e : null;
  }
  /** The last turn, if its agent never answered what it was given, however it ended: the next one has that too. */
  get unheard(): TurnEnd | null {
    const l = this.last, e = l?.unanswered && !l.waits && this.work.has(l.turn) ? l : this.aside;
    return e && !this.plan && this.work.has(e.turn) ? e : null;
  }
  /** Either: what a turn that goes on when asked takes up. */
  get over() { return this.manual ?? this.unheard; }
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
  get toldHeld() { return this.saidHeld; }
  /** The filter stopped its last two turns: that's the person's to look at. */
  get twice() { return this.inRow > 1; }
  /** Whether its agent may start with an empty context and go on, and why: the last turn's end says so, and nothing is to go on. */
  get mayStartAfresh(): Afresh | null {
    const e = this.last;
    if (this.now || this.plan || !e || !this.work.has(e.turn)) return null;
    return this.stuck || e.kind === "filter" ? "filter" : e.kind === "full" ? "full" : null;
  }
  /** Whether its agent's context may go back to before what the provider refused: nothing runs, nor is to go on. `further`: it
   *  went back already, and is refused all the same: that place didn't help. once: only once since then, so where there's no
   *  earlier place, the same one may still do for what came after it. */
  get mayGoBack(): { further: boolean; once: boolean } | null {
    const e = this.last;
    return !this.now && !this.plan && (this.stop?.turn || e?.kind && (this.stuck || e.kind === "filter")) ? { further: this.backs.has(this.program ?? ""), once: this.refused < 2 } : null;
  }
  /** The turn that was refused, whose place its agent can go back to: the last one, or one before it that nobody has seen to. */
  get refusedTurn(): { turn: string; agent?: string } | null {
    const e = this.last;
    return !this.now && e?.kind && (this.stuck || e.kind === "filter") ? e : this.stop?.turn ? this.stop : null;
  }
  /** Its provider's filter stopped it, and what isn't the person's waits till they've seen to that. */
  get heldBy(): { turn: string; at: number; from: string[] } | null { return this.stop?.held ? { turn: this.stop.turn, at: this.stop.at, from: this.stop.from } : null; }
  /** The refused turn that nothing has begun after, where its agent may go back to before it by itself: once, till a turn ended
   *  well again. (Whether anything of the person's was in there is the caller's to see.) */
  get goesBackItself(): { turn: string; from: string[] } | null { const s = this.stop; return s?.held && s.turn && !this.went && !this.now && !this.plan && this.last?.turn === s.turn ? { turn: s.turn, from: s.from } : null; }
  /** Who had sent what a turn was given that its agent went back from by itself; null: it didn't. */
  wentBack(turn: string): string[] | null { return this.wentFrom.get(turn) ?? null; }
  wasRefused(turn: string): boolean { return this.refusedTurns.has(turn); }
  /** The turn that runs, if its provider has just refused it: how it ended may not be written yet. */
  get refusing(): string | null { return this.now?.error?.kind === "filter" ? this.now.turn : null; }
  /** Something was refused before anything came of it, and that program did nothing since: an open model's record leaves it out. */
  leftOut(program: string) { return this.untold.has(program); }
  /** What was refused may still be in the agent's context: where that stands now is no place to go back to. */
  get holdsRefusal() { return this.refusals.has(this.program ?? ""); }
  /** The last turn's end, till another begins; the one's that is to go on, also with a command after it. */
  lastEnd(): TurnEnd | null { return this.now ? null : this.last; }
}
