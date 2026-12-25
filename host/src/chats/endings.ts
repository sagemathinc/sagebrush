// Who ended a conversation's last turn, for its agent to be told once. An agent's own record of a turn that was cut off
// can say that the person stopped it when nobody did (Claude Code 2.1.358 writes that at a
// SIGINT, Codex 0.180.0 at a SIGTERM and when the host interrupts it for an upgrade), and an agent that reads it stops
// working and waits. So:
//   - A turn that didn't complete has, in its "turn_finished" event, `ended`: {by, why}. `by`: "person" (Stop, or a
//     message sent now), "host" (it stopped, or restarts for an upgrade, or can't write the conversation down) or
//     "program" (the agent's own ended under the turn). A turn that failed with its program still there (a limit, an
//     error of the service's) has none: nothing was cut off.
//   - A turn with no end in the log is one the host was killed in: nobody stopped it.
//   - The next turn that isn't a command begins with a line saying so (chats.ts start). The log keeps the message as it
//     was sent. Once that turn's agent did anything, or completed, it isn't said again.
//   - But the person's stop stands until they write again: it's said with each message from another agent, and each wake,
//     before that, and nothing that ends a turn meanwhile takes its place.
// All of it is read from the log, event by event, the same as they're written and after a restart.
import type { Ended } from "../agents/turn.ts";
import { WORK } from "./questions.ts";

type Cut = (Ended | { by: "nobody" }) & { /** the person's stop, which the agent has heard of */ told?: true };

const WHY: Record<NonNullable<Ended["why"]>, string> = {
  stopped: "this host stopped or restarted", upgrade: "this host restarted for an upgrade", disk: "this host couldn't write the conversation to its disk",
  memory: "your program was ended, probably as memory ran out", signal: "something on this computer ended your program", exit: "your program ended",
};
/** The line for `cut`; `person`: the message after it is the person's own. */
export const cutLine = (cut: Cut, person: boolean) => `[From this host, not the person's words: ${cut.by === "person"
  ? `the person stopped ${cut.told ? "an earlier turn of yours" : "your last turn"}${person ? "" : ", and hasn't written since"}. Don't take that work up again unless ${person ? "their message here asks for it or goes on from it" : "they ask"}.`
  : `your last turn was cut off because ${"why" in cut && cut.why && Object.hasOwn(WHY, cut.why) ? WHY[cut.why] : cut.by === "nobody" ? "this host or this computer stopped without warning" : "it ended early"}. Nobody stopped you, whatever your session says. Check what the commands it cut off did, then go on.`}]\n\n`;

type Ev = { method: string; params: Record<string, unknown> };
export class Endings {
  /** each agent's last turn, if it was cut off and the agent hasn't been told (a conversation can go from one to another) */
  private cuts = new Map<string, Cut>();
  private now: { turn: string; agent: string; worked: boolean; /** waits for its agent's program to be installed: given nothing yet */ waits: boolean; command: boolean; host: boolean; /** it was given words of the person's */ person: boolean } | null = null;
  private commands = new Set<string>();
  private persons = new Set<string>();
  /** what the turn to come is, by the message that names it */
  private next: { turn: string; command: boolean; host: boolean; person: boolean } | null = null;

  /** One event of the log, in its order. */
  apply(e: Ev) {
    const p = e.params, turn = p.turn_id as string;
    if (e.method === "chat.message") {
      if (p.command === true) this.commands.add(String(p.id));
      if (p.author === "person") this.persons.add(String(p.id));
      if (turn) this.next = { turn, command: p.command === true, host: p.author === "host", person: p.author === "person" };
    } else if (e.method === "chat.receipt" && this.now && this.now.turn === turn && (p.state === "started" || p.state === "delivered")) {
      if (p.state === "started" && this.commands.has(String(p.id))) this.now.command = true;
      if (this.persons.has(String(p.id))) this.now.person = true;
    }
    else if (e.method === "turn.event") {
      const ev = p.event as { type?: string; state?: string; outcome?: string; ended?: Ended } | undefined, agent = String(p.agent);
      if (this.now?.turn !== turn) {
        this.over(); // (one with no end, before this: the host was killed in it)
        if (ev?.type === "turn_finished" || ev?.type === "turn_error") return;
        const n = this.next?.turn === turn ? this.next : null;
        this.now = { turn, agent, worked: false, waits: false, command: !!n?.command, host: !!n?.host, person: !!n?.person };
      }
      const t = this.now!;
      if (WORK.has(ev?.type ?? "")) t.worked = true;
      else if (ev?.type === "model_prep") t.waits = ev.state !== "ready";
      // (or, its end not written on a disk that was full, what was written after it)
      else if (ev?.type === "turn_finished" || ev?.type === "turn_error" && ev.ended) {
        this.now = null;
        if (t.waits) return;
        // (its agent had what it was given, so it was told of the one before)
        if (t.worked || ev.outcome === "completed") this.had(t);
        if (ev.outcome !== "completed" && ev.ended) this.cut(t, ev.ended);
      }
    }
  }
  /** A turn's agent had what it was given, so it knows of the one before. */
  private had(t: { agent: string; command: boolean; person: boolean }) {
    const c = this.cuts.get(t.agent);
    if (!c || t.command) return;
    if (c.by === "person" && !t.person) c.told = true; else this.cuts.delete(t.agent);
  }
  /** A turn cut off. Nothing but another takes the place of the person's stop, while that stands; and one whose program
   *  ended before it did anything doesn't count. */
  private cut(t: { agent: string; worked: boolean }, c: Cut) {
    if (!t.worked && c.by === "program" || c.by !== "person" && this.cuts.get(t.agent)?.by === "person") return;
    this.cuts.set(t.agent, { ...c });
  }
  /** The log has been read and no turn runs: one with no end was cut off as the host was killed (but for one that waits
   *  for its program, which goes on, and a wake its agent did nothing for, which goes again). */
  over() {
    const t = this.now;
    if (!t || t.waits) return;
    this.now = null;
    if (t.worked) this.had(t);
    if (t.worked || !t.host) this.cut(t, { by: "nobody" });
  }
  /** What `agent`'s next turn begins with ("" if its last wasn't cut off, or it knows). */
  line(agent: string, person: boolean) { const c = this.cuts.get(agent); return c ? cutLine(c, person) : ""; }
}
