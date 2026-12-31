// "Stop everything", between the rules (link/stop.ts), the site's line (link/relaylink.ts) and what this host runs (main.ts).
//   - From the moment it's paused nothing new starts and no browser that isn't in may call anything (mayCall). It says "paused",
//     to a page or to the site, only once agents are cut off and jobs and programs are frozen; `left`: what couldn't be.
//   - To the site, on its own control line, as it links and as the record changes: {t:"stopped", n, paused, left?} for the newest
//     number it knows, and then {t:"going", n} if it went on from that one and the record still says "stopped".
//   - A question for a sign-in's statement ends with the line it was asked on.
import { HEAR_MS, Stops, type Known, type Row, type Statement, type StopOptions } from "./stop.ts";

/** What is frozen at a stop, and goes on after it. freeze: how much it couldn't; it may be called again while frozen. */
export type Halts = { freeze(): Promise<number>; go(): void | Promise<void>; /** this host starts, and isn't paused: what one before it left standing still goes on */ late?(): void; /** what goes on by "Start again" */ counts(): GoesOn };
/** `running`: those that weren't stopped, as only browsers the person had answered for well before used them */
export type GoesOn = { agents: number; terminals: number; notebooks: number; jobs: number; running?: { terminals: number; notebooks: number } };
export type StopView = { paused: boolean; n: number | null; missed?: true; me: "in" | "owes" | "never" | "free"; ago?: number; goesOn?: GoesOn; last?: { by: "browser" | "command"; at: number; name?: string }; others?: number; by?: string; left?: number };

export type StoppingOptions = Omit<StopOptions, "ask" | "account" | "changed" | "line" | "browsers"> & {
  browsers: () => Known[];
  /** a line to the site; false: there's none to it now */
  tell: (line: object) => boolean;
  /** it's paused from now on: calls that run for a browser that's shut out are cut */
  cut: () => void;
  /** each browser is told how it is with it now */
  said: () => void;
  answerMs?: number;
};

export class Stopping {
  readonly stops: Stops;
  private row: Row | null = null;
  /** the line there is now: its number, whether its site knows of stops, and whose this host is there */
  private line = 0; private knows = false; private account: string | null = null; private up = false;
  private asked = new Map<string, (s: Statement | null) => void>();
  private halts: Halts | null = null;
  /** the freezing or going on that's under way, one after the other */
  private work: Promise<void> = Promise.resolve();
  private frozen = false; private left = 0;
  private hears: (() => void)[] = [];

  constructor(private o: StoppingOptions) {
    this.stops = new Stops({
      ...o, account: () => this.account, line: () => (this.up ? this.line : null),
      ask: (q) => new Promise((done, fail) => {
        if (!this.up || !this.knows || !o.tell({ t: "signedin", ...q })) return fail(new Error("the site can't be asked now"));
        const t = setTimeout(() => { this.asked.delete(q.once); fail(new Error("no answer")); }, o.answerMs ?? 30_000);
        this.asked.set(q.once, (s) => { clearTimeout(t); this.asked.delete(q.once); done(s); });
      }),
      changed: ({ paused }) => (paused ? this.freezes() : this.goes()),
    });
  }

  /** What this host runs, once that's made; a host that was paused as it ended starts none of it. */
  runs(h: Halts) { this.halts = h; if (this.stops.paused) this.freezes(); else h.late?.(); }
  get paused() { return this.stops.paused; }
  /** What only such browsers used goes on during this stop. */
  trusted(key: string) { return this.stops.spares(key); }
  /** Resolves once what was begun is done. */
  settled() { return this.work; }

  private freezes() {
    this.frozen = false;
    try { this.o.cut(); } catch (e) { this.o.log?.(`[stop] ${(e as Error).message}`); }
    this.after(async () => {
      if (!this.stops.paused) return;
      let left = 0;
      try { left = (await this.halts?.freeze()) ?? 0; } catch (e) { left = 1; this.o.log?.(`[stop] not everything here could be stopped: ${(e as Error).message}`); }
      if (!this.stops.paused) return;
      this.frozen = true; this.left = left;
      this.answers(); this.o.said();
    });
  }
  private goes() {
    this.frozen = false; this.left = 0;
    this.after(async () => {
      if (this.stops.paused) return;
      try { await this.halts?.go(); } catch (e) { this.o.log?.(`[stop] not everything here goes on: ${(e as Error).message}`); }
      this.answers(); this.o.said();
    });
  }
  private after(f: () => Promise<void>) { this.work = this.work.then(f, f); }

  /** The site's line is there: `m`: its "ok". One from before this knows of no stops. */
  linked(m: { stops?: unknown; account?: unknown; stop?: unknown }) {
    this.line++; this.up = true; this.row = null;
    this.knows = m.stops === 1; this.account = typeof m.account === "string" && m.account ? m.account : null;
    if (this.knows) this.hear(m.stop === undefined || m.stop === null ? null : m.stop);
  }
  /** …and gone, with what was asked on it. */
  unlinked() { this.up = false; this.knows = false; for (const f of [...this.asked.values()]) f(null); }
  /** Another line of the site's. */
  told(m: { t?: unknown; once?: unknown; s?: unknown }) {
    if (!this.up || !this.knows) return;
    if (m.t === "stop") this.hear(m);
    else if (m.t === "signedin" && typeof m.once === "string") this.asked.get(m.once)?.((m.s ?? null) as Statement | null);
  }
  private hear(r: unknown) {
    const x = r as Row | null;
    if (x === null || (typeof x === "object" && Number.isSafeInteger(x.n) && (x.state === "stopped" || x.state === "going"))) {
      this.row = x && { n: x.n, state: x.state, ...(typeof x.ago === "number" ? { ago: x.ago } : {}) };
      if (this.row) this.stops.heard(this.row);
      this.answers();
    }
    for (const f of this.hears.splice(0)) f();
  }
  /** The site is told how it is with its number, once that's so. */
  private answers() {
    const r = this.row, s = this.stops;
    if (!r || !this.up || !this.knows || (s.paused && !this.frozen)) return;
    const h = s.heard(r);
    if (h.n !== r.n) return;
    this.o.tell({ t: "stopped", n: r.n, paused: h.paused, ...(h.paused && this.left ? { left: this.left } : {}) });
    if (h.went) this.o.tell({ t: "going", n: r.n });
  }

  /** What goes on by "Start again", for one that may know. */
  runsNow() { return this.halts?.counts() ?? null; }
  /** Paused and frozen: what a page may say "paused" by. */
  view(key: string): StopView {
    const s = this.stops, me = s.me(key), its = me === "in" || me === "free";
    const base = { paused: s.paused, n: s.stop, ...(s.missed ? { missed: true as const } : {}), me, ...(s.ago !== undefined ? { ago: s.ago } : {}) };
    if (!its) return base;
    const last = s.last, by = s.by;
    return { ...base, ...(s.paused ? { by: typeof by === "string" ? by : by?.browser ?? "", ...(this.left ? { left: this.left } : {}) } : {}), ...(s.paused && this.halts ? { goesOn: this.halts.counts() } : {}), ...(last ? { last } : {}), ...(s.others ? { others: s.others } : {}) };
  }
  /** Whether a browser is to be told of it at all, as it says hello. */
  shows(key: string) { return this.stops.paused || !this.stops.mayCall(key); }

  async stop(key: string) { this.stops.pressed(key); await this.work; }
  /** The person says at the computer that this one is theirs, and it hears so. */
  answered(key: string) { this.stops.answered(key); this.o.said(); }
  /** Looked at now and then, so that a clock set back is noticed. */
  tick() { this.stops.tick(); }
  startAgain(key: string) { return this.stops.startAgain(key); }

  // ---- the command on this computer
  async pause(): Promise<{ already?: true; left: number }> { const did = this.stops.command("pause"); await this.work; return { ...(did ? {} : { already: true as const }), left: this.left }; }
  /** `sagebrush-host resume`: what the site's record names now is waited for, so many ms. */
  async resume(hearMs = HEAR_MS) {
    const heard = async (): Promise<number | false> => {
      if (this.up && this.knows) return this.row?.n ?? 0;
      await new Promise<void>((done) => { const t = setTimeout(done, hearMs); this.hears.push(() => { clearTimeout(t); done(); }); });
      return this.up && this.knows ? this.row?.n ?? 0 : false;
    };
    const r = await this.stops.typed({ heard });
    await this.work;
    return r;
  }
}
