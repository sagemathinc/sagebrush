// The host's side of an agent's keeper: a pure function (state, event) -> (state, actions). Nothing here waits, reads or
// writes; client.ts does that, and the checker (test/keeper/check.ts) runs this very file against the keeper's own.
//
// The host has no memory of its own that a restart could lose. What it knows of an agent is what the agent's log says
// (`know`, over the whole log at a start, then entry by entry) and what it finds when it looks. `decide` picks the one
// next thing to do from that, always the same way: there is no "restarting", "updating" or "taking over" in it.
//
// The order of looking matters, and is the same everywhere:
//   1. the log says this folder's agent is over    -> remove the folder
//   2. who claimed the folder (`began`)             -> nobody: claim it as void, so that a late keeper starts nothing
//   3. does the keeper listen?                      -> yes: hello, and on
//   4. only then: did it write how the agent ended? -> yes: that; no: it was killed, and what's left of it is ended

/** What the log of one agent says. */
export type Entry =
  /** somebody's message for it */
  | { t: "want"; id: string }
  /** message n for the agent of this folder is this one: written down before it's sent, so that a number has one meaning for good
   *  (and synced to the disk: a computer that goes down may lose the folder, never this) */
  | { t: "send"; gen: number; n: number; id: string }
  /** a line of output, and where it ends; `done`: the messages that are dealt with at it (one given in the middle of a
   *  turn is dealt with at that turn's end) */
  | { t: "line"; gen: number; end: number; text: string; done?: string[] }
  /** it's going to be ended, and why (`asked`: the person wants it started again) */
  | { t: "ending"; gen: number; why: Why }
  /** it's over; `seen`: which of the messages (its own, and those the log says are still to be given: a computer that went
   *  down may have lost the log's last words) the agent's own session has */
  | { t: "over"; gen: number; how: string; seen: string[] };

export type Why = "now" | "replace" | "asked";
export type Known = {
  /** messages to give, in order */
  wants: string[];
  /** the last folder that's over: the next one's number is one more */
  over: number;
  /** of the folder after that: its messages by number, those whose turn isn't over, how far its output is in the log,
   *  where to read on from after a start (the beginning of the running turn's output; `pos` when none runs), why it's being ended */
  sends: string[]; open: string[]; pos: number; from: number; ending: Why | null;
  /** a turn of it came to its end; agents in a row of which none did */
  good: boolean; fails: number;
};
export const nothingKnown = (): Known => ({ wants: [], over: 0, sends: [], open: [], pos: 0, from: 0, ending: null, good: false, fails: 0 });

/** After so many agents in a row that finished nothing, no other is started until there is a new message, and then one. */
export const MOST_FAILS = 4;
/** The message for an agent whose turn was cut off: made from the log alone, so there is one for each cut and no more. */
export const goOn = (gen: number) => `go:${gen}`;

export function know(k: Known, e: Entry): Known {
  k = { ...k };
  if (e.t === "want") { k.wants = [...k.wants, e.id]; k.fails = Math.min(k.fails, MOST_FAILS - 1); }
  else if (e.t === "over") {
    // (one that's dealt with isn't given again, even if a power cut took it from the agent's session: it has been done)
    const not = (id: string) => !e.seen.includes(id), lost = k.open.filter(not), cut = k.open.some((id) => !not(id)) || k.wants.some((id) => !not(id));
    k.wants = [...(cut ? [goOn(e.gen)] : []), ...lost, ...k.wants.filter(not)];
    // (a host that died before it had started the keeper says nothing against the agent)
    k.fails = k.good || k.ending ? 0 : e.how === "void" ? k.fails : k.fails + 1;
    k.over = e.gen; k.sends = []; k.open = []; k.pos = 0; k.from = 0; k.ending = null; k.good = false;
  } else if (e.gen !== k.over + 1) throw new Error(`the log has ${e.t} of ${e.gen} after the end of ${k.over}`);
  else if (e.t === "send") {
    if (!k.open.length) k.from = k.pos;
    k.sends = [...k.sends, e.id]; k.open = [...k.open, e.id]; k.wants = k.wants.filter((id) => id !== e.id);
  } else if (e.t === "line") {
    k.pos = e.end;
    if (e.done !== undefined) { const done = e.done; k.open = k.open.filter((id) => !done.includes(id)); k.good = true; }
    if (!k.open.length) k.from = k.pos;
  } else k.ending = e.why;
  return k;
}

/** What a folder says of itself from its birth. A program's version may be unknown. */
export type About = { keeper: number; program: string; version: string | null };
/** The lowest versions a release allows, for keepers and for each program: below `replace` one is ended when its turn is
 *  over, below `now` at once. */
export type Floors = { keeper: { replace: number; now: number }; programs: { [program: string]: { replace?: string; now?: string } } };
export const NO_FLOORS: Floors = { keeper: { replace: 0, now: 0 }, programs: {} };

const lower = (a: string | null, b: string | undefined) => {
  if (b === undefined) return false;
  // (one whose version nobody knows is below any there is)
  if (a === null) return true;
  const x = a.split(/[.+-]/), y = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (parseInt(x[i] ?? "0") || 0) - (parseInt(y[i] ?? "0") || 0); if (d) return d < 0; }
  return false;
};
export function standing(a: About, f: Floors): "now" | "replace" | null {
  const p = Object.hasOwn(f.programs, a.program) ? f.programs[a.program] : {};
  return a.keeper < f.keeper.now || lower(a.version, p.now) ? "now" : a.keeper < f.keeper.replace || lower(a.version, p.replace) ? "replace" : null;
}

export type Line = { end: number; text: string; done?: string[] };
export type Status = { taken: number; first: number; size: number; refusals: number; closed: boolean };

export type Act =
  | { a: "list" } | { a: "make"; gen: number } | { a: "spawn"; gen: number } | { a: "look"; gen: number } | { a: "void"; gen: number }
  | { a: "connect"; gen: number } | { a: "ended"; gen: number } | { a: "endAll"; gen: number } | { a: "remove"; gen: number }
  /** the whole lines from there on (or some of them: `more`), to where the keeper says its output is on disk; `last`: to the end, nothing is added any more */
  | { a: "read"; gen: number; from: number; to: number; last: boolean }
  /** which of these the agent's own session has */
  | { a: "session"; gen: number; ids: string[] }
  | { a: "log"; e: Entry }
  | { a: "wait"; why: "starting" | "failed" | "busy" | "refused" | "not ended" | "trouble"; tries: number }
  | { a: "epoch" } | { a: "raise"; to: number }
  // (these are done at once, and nothing comes back)
  | { a: "hello"; epoch: number } | { a: "write"; n: number; id: string } | { a: "hangup" }
  /** output before this isn't needed any more. (The log is synced to the disk first: it's the only one that has it then) */
  | { a: "kept"; to: number }
  /** a place among the few that are ended and started at a time */
  | { a: "ask" } | { a: "release" }
  /** another host has taken over: this one is to stop */
  | { a: "stop" };

export type Event =
  | { e: "start" }
  | { e: "listed"; gen: number | null } | { e: "made"; ok: boolean; about: About } | { e: "spawned" } | { e: "looked"; began: "none" | "void" | "keeper"; about: About } | { e: "voided" }
  | { e: "connected"; ok: "yes" | "no" | "later" } | { e: "endedIs"; how: string | null } | { e: "allEnded"; ok: boolean } | { e: "removed" }
  | { e: "got"; lines: Line[]; more: boolean } | { e: "sessionIs"; seen: string[] } | { e: "logged" } | { e: "waited" } | { e: "epochIs"; epoch: number } | { e: "raised" }
  /** what was awaited couldn't be done (no room, no right to): in a moment it's looked at again what's to be done */
  | { e: "failed" }
  // (at any time)
  | ({ e: "status" } & Status) | { e: "closed" } | { e: "stale"; epoch: number } | { e: "want"; id: string } | { e: "end"; gen: number } | { e: "floors"; floors: Floors } | { e: "go" };

export type Side = {
  epoch: number; k: Known; floors: Floors;
  /** the one action whose answer is awaited */
  wait: Act | null;
  /** what was found: the folder (undefined: not looked), this process made it, its program is to be started */
  folder: number | null | undefined; mine: boolean; due: boolean; about: About | null;
  began: "none" | "void" | "keeper" | null; tries: number;
  link: "none" | "open" | "refused"; greeted: boolean; status: Status | null;
  /** the last connection ended before anything was said on it: the next one waits a moment */
  sore: boolean;
  ended: string | null | undefined; allEnded: boolean; notEnded: number;
  /** how far output was read, the size there was then, the lines not in the log yet, all of an ended one's is read, its session was asked */
  read: number; readAt: number; lines: Line[]; whole: boolean; seen: string[] | null;
  /** the message written on this connection and the refusals before it; output given up */
  wrote: number; refusals: number; kept: number;
  asked: boolean; go: boolean; paused: boolean; stale: number; stopped: boolean;
  /** give up output of finished turns when it's this much */
  cut: number;
};

const FOLDER = { folder: undefined, mine: false, due: false, about: null, began: null, tries: 0, link: "none", greeted: false, status: null, sore: false, ended: undefined, allEnded: false, notEnded: 0, read: 0, readAt: 0, lines: [], whole: false, seen: null, wrote: 0, refusals: 0, kept: 0 } as const;
export const begin = (log: Iterable<Entry>, epoch: number, floors: Floors = NO_FLOORS, cut = 1 << 20, k = nothingKnown()): Side => {
  for (const e of log) k = know(k, e);
  return { epoch, k, floors, wait: null, ...FOLDER, lines: [], asked: false, go: false, paused: false, stale: 0, stopped: false, cut };
};

/** The folder whose agent can be ended by order now: there is one, it isn't over, and no such order was given. */
export const endable = (s: Side): number | null => (s.folder && s.folder === s.k.over + 1 && !s.k.ending ? s.folder : null);

/** How often a folder this process made is looked at before its keeper is given up. */
const LOOKS = 60;

export function step(was: Side, ev: Event, looks = LOOKS): [Side, Act[]] {
  const s = { ...was };
  if (s.stopped) return [s, []];
  const w = s.wait;
  switch (ev.e) {
    // at any time
    case "status": s.status = { taken: ev.taken, first: ev.first, size: ev.size, refusals: ev.refusals, closed: ev.closed }; break;
    case "closed": s.sore = !s.status; s.link = "none"; s.greeted = false; s.status = null; s.wrote = 0; break;
    case "stale": s.stale = ev.epoch; break;
    case "want": s.k = know(s.k, { t: "want", id: ev.id }); break;
    // (as with `want` it's in the log already)
    case "end": s.k = know(s.k, { t: "ending", gen: ev.gen, why: "asked" }); break;
    case "floors": s.floors = ev.floors; break;
    case "go": s.go = true; break;
    case "start": break;
    // answers
    default:
      s.wait = null;
      if (ev.e === "failed") { if (w?.a === "read") s.readAt = 0; s.wait = { a: "wait", why: "trouble", tries: 0 }; return [s, [s.wait]]; }
      if (ev.e === "listed") { s.folder = ev.gen; if (ev.gen !== null) { s.read = s.k.from; s.kept = s.k.from; } }
      else if (ev.e === "made") { if (ev.ok) { s.folder = (w as { gen: number }).gen; s.mine = true; s.due = true; s.about = ev.about; s.paused = false; } else { s.folder = undefined; s.wait = { a: "wait", why: "trouble", tries: 0 }; return [s, [s.wait]]; } }
      else if (ev.e === "spawned") s.due = false;
      else if (ev.e === "looked") { s.began = ev.began; s.about = ev.about; }
      else if (ev.e === "voided") s.began = null;
      else if (ev.e === "connected") { s.link = ev.ok === "yes" ? "open" : ev.ok === "no" ? "refused" : "none"; s.greeted = false; s.status = null; s.wrote = 0; if (ev.ok === "later") return [{ ...s, wait: { a: "wait", why: "busy", tries: 0 } }, [{ a: "wait", why: "busy", tries: 0 }]]; }
      else if (ev.e === "endedIs") s.ended = ev.how;
      else if (ev.e === "allEnded") { s.allEnded = ev.ok; if (!ev.ok) { s.notEnded++; const wait: Act = { a: "wait", why: "not ended", tries: s.notEnded }; return [{ ...s, wait }, [wait]]; } }
      else if (ev.e === "removed") Object.assign(s, FOLDER, { lines: [] });
      else if (ev.e === "got") {
        if (ev.lines.length) s.read = ev.lines[ev.lines.length - 1].end;
        // (what the log has is read again only for what the driver makes of a turn that runs)
        s.lines = ev.lines.filter((l) => l.end > s.k.pos);
        if (ev.more) s.readAt = 0; else if (w?.a === "read" && w.last) s.whole = true;
      }
      else if (ev.e === "sessionIs") s.seen = ev.seen;
      else if (ev.e === "logged") { const e = (w as { e: Entry }).e; s.k = know(s.k, e); if (e.t === "line") s.lines = s.lines.slice(1); else if (e.t === "over") s.seen = null; }
      else if (ev.e === "waited") { const why = (w as { why: string }).why; if (why === "starting") s.began = null; else if (why === "failed") s.paused = true; else if (why === "refused") s.wrote = 0; }
      else if (ev.e === "epochIs") {
        // (a higher number on disk: another host began after this one. The same: the disk's is an old copy)
        if (ev.epoch > s.epoch) { s.stopped = true; return [s, [{ a: "stop" }]]; }
        const to = s.stale + 1; s.wait = { a: "raise", to }; return [s, [s.wait]];
      }
      else if (ev.e === "raised") { s.epoch = (w as { to: number }).to; s.stale = 0; }
  }
  return run(s, [], looks);
}

function run(s: Side, out: Act[], looks: number): [Side, Act[]] {
  // (one thing at a time is awaited; what else came meanwhile is in the state)
  while (!s.wait) {
    const a = decide(s, looks);
    if (!a) break;
    out.push(a);
    if (a.a !== "hello" && a.a !== "write" && a.a !== "kept" && a.a !== "hangup" && a.a !== "ask" && a.a !== "release") s.wait = a;
  }
  return [s, out];
}

function decide(s: Side, looks: number): Act | null {
  const k = s.k, over = (how: string): Act => (s.seen ? { a: "log", e: { t: "over", gen: k.over + 1, how, seen: s.seen } } : { a: "session", gen: k.over + 1, ids: [...k.sends, ...k.wants] });
  if (s.stale) return { a: "epoch" };
  if (s.folder === undefined) return { a: "list" };
  // (after the computer went down, the log may know of a folder that isn't there, or not that one before this is over)
  if (s.folder === null ? k.sends.length > 0 || k.pos > 0 || k.ending !== null : s.folder > k.over + 1) return over("lost");
  if (s.folder === null) {
    const work = k.wants.length > 0 && k.fails < MOST_FAILS;
    if (s.go && (!work || (k.fails > 0 && !s.paused))) { s.go = false; s.asked = false; return { a: "release" }; }
    if (!work) return null;
    if (k.fails > 0 && !s.paused) return { a: "wait", why: "failed", tries: k.fails };
    return { a: "make", gen: k.over + 1 };
  }
  const gen = s.folder;
  if (gen <= k.over) return { a: "remove", gen };
  // (told to end before it was started: it isn't)
  if (s.due && !k.ending) return { a: "spawn", gen };
  if (s.lines.length) return { a: "log", e: { t: "line", gen, ...s.lines[0] } };
  if (s.began === null) return { a: "look", gen };
  if (s.began === "none") return s.mine && !k.ending && s.tries < looks ? { a: "wait", why: "starting", tries: s.tries++ } : { a: "void", gen };
  if (s.began === "void") return over(s.mine ? "late" : "void");

  // a keeper had it. To be ended by order?
  const below = standing(s.about!, s.floors), must = below === "now" ? below : k.ending ?? (below === "replace" && !k.open.length ? below : null);
  if (must && !s.allEnded && s.link !== "refused") {
    if (!s.asked) { s.asked = true; return { a: "ask" }; }
    if (s.go) {
      if (!k.ending) return { a: "log", e: { t: "ending", gen, why: must } };
      if (s.link === "open") { s.link = "none"; s.greeted = false; s.status = null; return { a: "hangup" }; }
      return { a: "endAll", gen };
    }
    // (till it's its turn, what the agent says is read; nothing is written to it)
  } else if (s.go && s.status) { s.go = false; s.asked = false; return { a: "release" }; }

  if (s.link === "refused" && !s.allEnded) {
    if (s.ended === undefined) return { a: "ended", gen };
    if (s.ended === null) return { a: "endAll", gen };
  }
  if (s.allEnded || s.link === "refused") {
    if (!s.whole) return { a: "read", gen, from: s.read, to: 0, last: true };
    return over(k.ending ?? s.ended ?? "died");
  }
  // (one below `now` isn't even greeted: it waits for its end)
  if (s.link === "none") {
    if (must === "now") return null;
    if (s.sore) { s.sore = false; return { a: "wait", why: "busy", tries: 0 }; }
    return { a: "connect", gen };
  }

  if (!s.greeted) { if (must === "now") return null; s.greeted = true; return { a: "hello", epoch: s.epoch }; }
  const st = s.status;
  if (!st) return null;
  if (st.size > s.readAt && st.size > s.read) { s.readAt = st.size; return { a: "read", gen, from: s.read, to: st.size, last: false }; }
  if (!must && !st.closed) {
    if (st.taken < k.sends.length) {
      const n = st.taken + 1;
      if (s.wrote !== n) { s.wrote = n; s.refusals = st.refusals; return { a: "write", n, id: k.sends[n - 1] }; }
      if (st.refusals > s.refusals) return { a: "wait", why: "refused", tries: 0 };
      return null;
    }
    if (k.wants.length) return { a: "log", e: { t: "send", gen, n: k.sends.length + 1, id: k.wants[0] } };
  }
  if (!must && k.from - s.kept >= s.cut) { s.kept = k.from; return { a: "kept", to: k.from }; }
  return null;
}
