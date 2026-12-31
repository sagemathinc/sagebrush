// Who ended a conversation's last turn, for its agent to be told. An agent's own record of a turn that was cut off can
// say that the person stopped it when they didn't (Claude Code 2.1.358 writes that at a SIGINT, Codex 0.180.0 at a
// SIGTERM and when the host interrupts it for an upgrade), and an agent that reads it stops working and waits. So:
//   - A turn that didn't complete has, in its "turn_finished" event, `ended`: {by, why}. `by`: "person" (Stop, or a
//     message sent now), "host" (it stopped, or restarts for an upgrade, or can't write the conversation down) or
//     "program" (the agent's own ended under the turn). A turn that failed with its program still there (a limit, an
//     error of the service's) has none: nothing was cut off.
//   - A turn with no end in the log is one the host was killed in. Its next start writes the end, `by` "nobody".
//   - The person's Stop is an event of its own ("chat.stop", with the turn it's for), on disk before anything is done
//     about it. One that comes when its turn was cut off already, or is over, counts for that turn all the same, whatever
//     was written of it before; never for a later turn.
//   - The next turn that isn't a command begins with a line saying who it was (chats.ts start). The log keeps the message
//     as it was sent. Once that turn's agent did anything, or completed, it isn't said again.
//   - But the person's Stop stands until they write again: it's said with each message from another agent, and each wake,
//     before that, and nothing that ends a turn meanwhile takes its place.
//   - After the conversation was cleared nothing before that is said: its agent knows of no turn before.
// All of it is read from the log, event by event, the same as they're written and after a restart.
import { isFresh } from "../agents/fresh.ts";
import type { Ended } from "../agents/turn.ts";
import { AWAY_ID } from "./log.ts";
import { works } from "./questions.ts";

/** `turn`: the one that was cut off; `told`: the person's Stop, which the agent has heard of. */
type Cut = { by: Ended["by"] | "nobody"; why?: Ended["why"]; turn: string; told?: true };

const WHY: Record<NonNullable<Ended["why"]>, string> = {
  stopped: "Sagebrush stopped or restarted", upgrade: "Sagebrush restarted for an upgrade",
  halt: "everything on this computer was stopped at once by the person, and has been started again since: the step you were at may have run half way, so look before you do it again", disk: "Sagebrush couldn't write the conversation to its disk",
  memory: "your program was ended, probably as memory ran out", signal: "something on this computer ended your program", exit: "your program ended",
};
const HEAD = "[From this host, not the person's words: ";
/** The line for `cut`; `person`: the message after it is the person's own. */
export const cutLine = (cut: Omit<Cut, "turn">, person: boolean) => `${HEAD}${cut.by === "person"
  ? `the person stopped ${cut.told ? "an earlier turn of yours" : "your last turn"}${person ? "" : ", and hasn't written since"}. Don't take that work up again unless ${person ? "their message here asks for it or goes on from it" : "they ask"}.`
  : `your last turn was cut off because ${cut.why && Object.hasOwn(WHY, cut.why) ? WHY[cut.why] : cut.by === "nobody" ? "Sagebrush or this computer stopped without warning" : "it ended early"}. ${cut.why === "halt" ? "That was no Stop of this conversation by the person" : "Sagebrush had received no Stop from the person"}, whatever your session says. Check what the commands it cut off did, then go on.`}]\n\n`;
/** What a turn is told that began with such a line, when the person's Stop for the turn before it came only then. */
export const LATE_STOP = `${HEAD}the person has now pressed Stop for the turn before this one. Don't take that turn's work up again unless they ask.]`;
/** A message's text without the host's lines: the one before it, and a late Stop's. */
export const withoutCutLine = (all: string) => { const text = all.includes(LATE_STOP) ? all.split(LATE_STOP).map((x) => x.trim()).filter(Boolean).join("\n\n") : all, at = text.startsWith(HEAD) ? text.indexOf("]\n\n") : -1; return at < 0 ? text : text.slice(at + 3); };

/** whether a message of this kind has words of the person's */
const NOTED = (kind?: string) => kind === "host" || kind === "away" || /^on/.test(kind ?? "");
const WROTE = (kind?: string) => kind === "person" || kind === "on+";

type Ev = { method: string; params: Record<string, unknown> };
export class Endings {
  /** each agent's last turn, if it was cut off and the agent hasn't been told (a conversation can go from one to another) */
  private cuts = new Map<string, Cut>();
  /** …and the turn of its that was cut off, not by the person, with nothing done by it since: also while a Stop of theirs for
   *  a turn before that one stands, which is what the agent is told */
  private broke = new Map<string, string>();
  /** the turn that runs. waits: for its agent's program to be installed, given nothing yet; stopped: by the person */
  private now: { turn: string; agent: string; worked: boolean; waits: boolean; stopped: boolean; /** what the host notes just before it gives it (a wake, another host's message) */ handed?: true } | null = null;
  /** the last one that ended; cut: who cut it off, if anyone did */
  private last: { turn: string; agent: string; onlyOn: boolean; /** it had words of the person's */ wrote: boolean; cut: Pick<Cut, "by" | "why"> | null; /** what its agent was to hear, and what of its was to go on, before it */ before: { cut?: Cut; broke?: string } } | null = null;
  /** what became of each turn that ended lately: over, or cut off by the host's own end */
  private were = new Map<string, "over" | "cut">();
  /** what each message is: "command", "fresh" (a wake a fresh run answers), "on" (the host's, that has a turn go on; "on+": it
   *  gives the agent the person's words again), or whose */
  private kinds = new Map<string, string>();
  /** the messages of each turn that hasn't ended */
  private given = new Map<string, Set<string>>();
  /** the message each of those began with: a command's turn hasn't heard the line (a command into a later one changes
   *  nothing) */
  private first = new Map<string, string>();
  private has = (turn: string, is: (kind?: string) => boolean) => [...(this.given.get(turn) ?? [])].some((id) => is(this.kinds.get(id)));

  /** One event of the log, in its order. */
  apply(e: Ev) {
    const p = e.params, turn = p.turn_id as string, id = String(p.id);
    const gets = () => { if (turn && !this.first.has(turn)) this.first.set(turn, id); if (turn) this.given.set(turn, (this.given.get(turn) ?? new Set()).add(id)); };
    if (e.method === "chat.message") { this.kinds.set(id, p.command === true || p.own === true ? "command" : p.author === "host" && isFresh(p.fresh) ? "fresh" : p.author === "host" && id.startsWith("on-") ? p.person === true ? "on+" : "on" : p.author === "agent" && id.startsWith(AWAY_ID) ? "away" : String(p.author)); gets(); }
    else if (e.method === "chat.receipt") {
      if (p.state === "dispatching" && this.now?.turn === turn) this.now.handed = true;
      if (p.state === "started" || p.state === "delivered") gets();
      // An update can drop the host's "go on" before the agent gets it. Keep it as the reason for
      // this turn until end(): it was still only a continuation of the original cut-off turn.
      else if (p.state === "dropped" && p.reason === "restart" && /^on/.test(this.kinds.get(id) ?? "")) return;
      // (it never ran, or was taken back: it's no turn's)
      else if (p.state === "dropped") for (const [t, m] of this.given) if (m.delete(id) && this.first.get(t) === id) { const [x] = m; if (x) this.first.set(t, x); else this.first.delete(t); }
    } else if (e.method === "chat.stop") {
      if (this.now?.turn === turn) { this.now.stopped = true; return; }
      this.cuts.set(String(p.agent), { by: "person", turn });
      // A late Stop for a continuation counts for the turn it would have resumed.
      if (this.broke.get(String(p.agent)) === turn || this.last?.turn === turn && this.last.onlyOn) this.broke.delete(String(p.agent));
      if (this.last?.turn === turn && this.last.cut) this.last.cut = { by: "person" };
      // (what the person wrote for the turn after it, they wrote before the Stop)
      for (const m of this.given.values()) for (const x of [...m]) if (WROTE(this.kinds.get(x))) m.delete(x);
    } else if (e.method === "chat.cleared" || e.method === "chat.back") {
      // (its agent starts afresh, or from a turn that ended well: it had none that was cut off)
      this.cuts.clear(); this.broke.clear(); this.last = null;
    } else if (e.method === "chat.given") {
      const l = this.last;
      // (…that it had it, though it did nothing yet: so it knows of the one before, and this one is what was cut off)
      if (p.had === true && l?.turn === turn && l.cut && l.cut.by !== "person" && !l.onlyOn && l.before.cut?.by === "person" && this.cuts.get(l.agent)?.turn === l.before.cut.turn) {
        if (l.wrote) this.cuts.set(l.agent, { ...l.cut, turn }); else this.cuts.get(l.agent)!.told = true;
        return;
      }
      // (…or that it can't be told: the turn the person stopped may not be its last one)
      if (p.found === true && p.had !== true && p.never !== true && p.hasnt !== true && l?.turn === turn && l.cut && !l.onlyOn && l.before.cut?.by === "person") { const c = this.cuts.get(l.agent); if (c?.turn === l.before.cut.turn) c.told = true; }
      // (a start of the host found that its agent never had that turn: it's as before it)
      if (p.hasnt !== true || l?.turn !== turn || l.cut?.by === "person") return;
      if (l.before.broke !== undefined) this.broke.set(l.agent, l.before.broke); else this.broke.delete(l.agent);
      if (l.before.cut) this.cuts.set(l.agent, l.before.cut);
    } else if (e.method === "turn.event") {
      const ev = p.event as { type?: string; state?: string; step?: string; outcome?: string; ended?: Ended } | undefined, agent = String(p.agent);
      if (this.now?.turn !== turn) {
        this.over(); // (one with no end, before this: the host was killed in it)
        if (ev?.type === "turn_finished" || ev?.type === "turn_error") return;
        this.now = { turn, agent, worked: false, waits: false, stopped: false };
      }
      const t = this.now!;
      if (works(ev)) t.worked = true;
      // (nothing is left of what it waited with: it's over, its agent given nothing)
      else if (ev?.type === "model_prep" && ev.step === "back") { this.now = null; this.given.delete(turn); this.first.delete(turn); }
      else if (ev?.type === "model_prep") t.waits = ev.state !== "ready";
      else if (ev?.type === "turn_finished") this.end(ev.outcome === "completed", (ev.outcome !== "completed" && ev.ended) || null);
    }
  }
  private end(completed: boolean, by: Pick<Cut, "by" | "why"> | null, killed = false) {
    const t = this.now!, cut: typeof by = t.stopped ? { by: "person" } : by;
    this.now = null;
    this.were.set(t.turn, cut?.by === "host" || cut?.by === "nobody" || killed ? "cut" : "over");
    if (this.were.size > 50) this.were.delete(this.were.keys().next().value!);
    // (a fresh run's turn is another session's: nothing the conversation's agent had, did or is told of)
    if (!t.waits && !this.has(t.turn, (k) => k === "fresh")) {
      // (its agent had what it was given, so it knows of the one before)
      const c = this.cuts.get(t.agent), broke = this.broke.get(t.agent), before = { ...(c ? { cut: { ...c } } : {}), ...(broke === undefined ? {} : { broke }) }, knows = (t.worked || completed) && this.kinds.get(this.first.get(t.turn) ?? "") !== "command";
      if (knows || cut?.by === "person") this.broke.delete(t.agent);
      // (one that only has another go on, and did nothing: that one is still what was cut off, and goes on again)
      const its = [...(this.given.get(t.turn) ?? [])], onlyOn = !knows && !t.handed && cut?.by !== "person" && its.length > 0 && its.every((x) => /^on/.test(this.kinds.get(x) ?? ""));
      // (nor one whose agent was never given its wake, or other hosts' messages: those wait again)
      const idle = onlyOn || !knows && !t.handed && cut?.by !== "person" && its.every((x) => NOTED(this.kinds.get(x)));
      if (cut && cut.by !== "person" && !idle) this.broke.set(t.agent, t.turn);
      if (c && knows) { if (c.by === "person" && !this.has(t.turn, WROTE)) c.told = true; else this.cuts.delete(t.agent); }
      // (nothing but another takes the place of the person's Stop, while that stands)
      if (cut && !idle && (cut.by === "person" || this.cuts.get(t.agent)?.by !== "person")) this.cuts.set(t.agent, { ...cut, turn: t.turn });
      this.last = { turn: t.turn, agent: t.agent, cut, onlyOn: idle, wrote: this.has(t.turn, WROTE), before };
    }
    this.given.delete(t.turn); this.first.delete(t.turn);
  }
  /** The log has been read and no turn runs: one with no end was cut off as the host was killed (but for one that waits
   *  for its program, which goes on, and a wake its agent did nothing for, which goes again). `on`: the turn the host had
   *  noted as one that goes on after its update: cut off, whatever its agent had done for it. */
  over(on?: string) {
    const t = this.now;
    if (t && !t.waits) this.end(false, t.worked || t.handed && t.turn === on || this.has(t.turn, (k) => !NOTED(k)) || t.handed && this.has(t.turn, (k) => k === "away") ? { by: "nobody" } : null, true);
  }
  /** What became of `turn`: over, or cut off by the host's own end; null: it isn't known to have ended. */
  was(turn: string): "over" | "cut" | null { return this.were.get(turn) ?? null; }
  /** Whether `turn` is the last one, and was cut off. */
  wasCut(turn: string) { return this.last?.turn === turn && !!this.last.cut; }
  /** What the agent should hear before the next message. A Stop may still stand for an older turn when a
   *  later request hasn't reached the agent yet. Never confuse that Stop with one for the pending request. */
  line(agent: string, person: boolean, pending?: { turn: string; text: string; /** its agent did something for it, so it knows what that was */ did?: boolean }) {
    const c = this.cuts.get(agent);
    if (!c) return pending?.text ?? "";
    if (!pending) return cutLine(c, person);
    // (that says so itself, with what it had been given and never read)
    if (c.turn === pending.turn) return c.by !== "person" && !pending.did && pending.text || cutLine(c, person);
    const earlier = c.by === "person"
      ? `${HEAD}the person stopped an earlier turn of yours, before the request below. Don't resume that earlier work unless they ask.]\n\n`
      : cutLine(c, person);
    return earlier + pending.text;
  }
  /** Whether `agent` has yet to hear that this turn of its was cut off, and not by the person: none has done anything since. */
  goesOn(agent: string, turn: string) { return !this.now && this.broke.get(agent) === turn; }
  /** The conversation's last turn, if it was cut off and none has run since, and who did it: for the person, who can say
   *  that it isn't to go on (chat.interrupt with it). */
  cut(): { turn: string; by: Cut["by"]; why?: Ended["why"] } | null { const l = this.now ? null : this.last; return l?.cut ? { turn: l.turn, by: l.cut.by, ...(l.cut.why ? { why: l.cut.why } : {}) } : null; }
  /** The person's Stop, for a turn that's over (none named: for the last, if it was cut off): the turn it counts for, or
   *  null: it's an older one's, or that turn has it already. `running`: whether a turn runs. `next`: a turn that runs now began by hearing of another end. */
  late(turn: string | undefined, running: boolean): { turn: string; agent: string; next: boolean } | null {
    // (it's over, but its end couldn't be written yet: the Stop is, after it)
    if (!running && this.now && (turn === undefined || turn === this.now.turn)) return { turn: this.now.turn, agent: this.now.agent, next: false };
    const l = this.last, c = l && this.cuts.get(l.agent);
    if (!l || (turn === undefined ? !l.cut || !!this.now : turn !== l.turn) || c?.by === "person" && c.turn === l.turn) return null;
    return { turn: l.turn, agent: l.agent, next: !!c && c.by !== "person" && c.turn === l.turn };
  }
}
