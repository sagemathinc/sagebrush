// What became of the turns that messages from elsewhere (another host, an agent outside) were given to, for their sender to
// be told. Read from the log, event by event, the same as they're written and after a restart (as endings.ts is).
import type { Ended } from "../agents/turn.ts";
import { AWAY_ID } from "./log.ts";

/** runs; or how it ended: completed, failed, stopped (by the person), or cut off (the host or its program ended) */
export type TheirTurn = "runs" | "ended" | "failed" | "stopped" | "cut";
/** messages remembered of each conversation */
const MOST = 1000;

type Ev = { method: string; params: Record<string, unknown> };
export class TheirTurns {
  /** the turn each was given to last */
  private turnOf = new Map<string, string>();
  private is = new Map<string, TheirTurn>();
  private now: string | null = null;

  private gave(id: unknown, turn: unknown) {
    if (typeof id !== "string" || !id.startsWith(AWAY_ID) || typeof turn !== "string") return;
    this.turnOf.delete(id); this.turnOf.set(id, turn);
    if (this.turnOf.size <= MOST) return;
    const [old, its] = this.turnOf.entries().next().value!;
    this.turnOf.delete(old);
    if (![...this.turnOf.values()].includes(its)) this.is.delete(its);
  }
  apply(e: Ev) {
    const p = e.params, turn = p.turn_id;
    if (e.method === "chat.message") this.gave(p.id, turn);
    else if (e.method === "chat.receipt") {
      if (p.state === "started") this.gave(p.id, turn);
      // (it went into the turn that runs, and is known to be read there)
      else if (p.state === "read") { this.gave(p.id, turn); if (turn === this.now && this.turnOf.get(String(p.id)) === turn && !this.is.has(this.now!)) this.is.set(this.now!, "runs"); }
      else if (p.state === "queued" || p.state === "dropped") this.turnOf.delete(String(p.id));
    } else if (e.method === "turn.event" && typeof turn === "string") {
      const ev = p.event as { type?: string; outcome?: string; ended?: Ended } | undefined;
      if (ev?.type === "turn_started") {
        // (the one before it has no end: the host was killed in it)
        if (this.now && this.now !== turn && this.is.get(this.now) === "runs") this.is.set(this.now, "cut");
        this.now = turn;
        if (Array.isArray(p.messages)) for (const id of p.messages) this.gave(id, turn);
        if ([...this.turnOf.values()].includes(turn)) this.is.set(turn, "runs");
      } else if (ev?.type === "turn_finished" && [...this.turnOf.values()].includes(turn)) this.is.set(turn, ev.outcome === "completed" ? "ended" : ev.ended?.by === "person" ? "stopped" : ev.ended ? "cut" : "failed");
    }
  }
  /** What became of the turn that had this one, if one had it. */
  of(id: string): TheirTurn | undefined { const t = this.turnOf.get(id); return t === undefined ? undefined : this.is.get(t); }
  /** Those the turn that runs was given. */
  given(): string[] { return this.now && this.is.get(this.now) === "runs" ? [...this.turnOf].flatMap(([id, t]) => (t === this.now ? id : [])) : []; }
}
