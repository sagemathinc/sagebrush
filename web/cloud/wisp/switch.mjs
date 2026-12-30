// The relay's off switch when relays run in containers, whose disks are empty at each start: the list of the accounts that are
// shut out, kept in one place, and brought to every relay as its BLOCKED_FILE.  Two parts, both without a clock or a network of
// their own, so that they can be tested alone:
//
//   theSwitch   keeps the list, and tells the keepers (switch-worker.mjs: one Durable Object)
//   keeper      one for each container: keeps a copy, writes the file, and asks the relay itself which list it has read
//
// A list: {n, all, off}.  n: its number, which only rises; a higher one is never replaced by a lower.  all: everybody is off.
// off: the accounts that are, each by itself.
//
// The relay is believed, not the writing: a list counts as there once GET /list of the relay answers its number and hash.  A container that
// doesn't, in time, is stopped if somebody it may still let in is now shut out; if the change only lets somebody in, it is tried again.
// While the switch is away, a container goes on with its copy, however long; without a copy it lets nobody in, as its image's
// file says `everybody`.

/** The most accounts in a list */
export const MOST = 1000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isId = (x) => typeof x === "string" && x !== "everybody" && ID.test(x);
const list = (n, all, off) => ({ n, all, off: [...new Set(off)].sort() });
/** x as a list, or null for what is none: such an answer changes nothing */
export const listOf = (x) => (x && Number.isSafeInteger(x.n) && x.n >= 1 && typeof x.all === "boolean" && Array.isArray(x.off) && x.off.length <= 2 * MOST && x.off.every(isId) ? list(x.n, x.all, x.off) : null);
const equal = (a, b) => a.n === b.n && a.all === b.all && a.off.join() === b.off.join();
/** the relay's BLOCKED_FILE */
export const fileOf = (l) => [`# list ${l.n}`, ...(l.all ? ["everybody"] : []), ...l.off].join("\n") + "\n";

/** what the relay's GET /list says once it has read that file */
export const markOf = async (l) => `${l.n} ${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fileOf(l)))), (b) => b.toString(16).padStart(2, "0")).join("")}`;

/** whoever either lets in: what a relay may be doing that has one of the two */
const looser = (a, b) => (a.all ? b : b.all ? a : list(Math.max(a.n, b.n), false, a.off.filter((id) => b.off.includes(id))));
/** does `to` shut out somebody whom `from` lets in? */
const shuts = (from, to) => !from.all && (to.all || to.off.some((id) => !from.off.includes(id)));

/** f's answer, or `late` after ms, or when it fails */
const within = (f, ms, late = null) => {
  let t;
  return Promise.race([new Promise((r) => { t = setTimeout(() => r(late), ms); }), (async () => f())().catch(() => late)]).finally(() => clearTimeout(t));
};

/** The switch knows this many of the lists it gave out last. */
const KNOWN = 200;

/**
 * sql, atomic: as in ledger.mjs.  tell(name): that container's keeper.hear.  tellMs: how long it is waited for.
 *
 * A switch that was set back, or lost its storage, no longer knows lists that containers still have.  Throwing one away could let
 * somebody in, so it is joined with the switch's own: whoever is off in either stays off, under a number above both.  It is told by the
 * list itself, not by its number, which may be lower than the switch's by now; so it doesn't matter which container comes first.
 * An account that was let in again on purpose can't be told from one whose shutting out was missed: such are kept in `doubt`,
 * until a person says off or on of each.
 */
export function theSwitch({ sql, atomic, tell, tellMs }) {
  sql("CREATE TABLE IF NOT EXISTS list (one INTEGER PRIMARY KEY CHECK (one = 1), body TEXT NOT NULL)");
  sql("CREATE TABLE IF NOT EXISTS known (at INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL UNIQUE)");
  sql("CREATE TABLE IF NOT EXISTS doubt (who TEXT PRIMARY KEY)");
  sql("CREATE TABLE IF NOT EXISTS containers (name TEXT PRIMARY KEY)");
  const read = () => { const [r] = sql("SELECT body FROM list"); return r ? listOf(JSON.parse(r.body)) : null; };
  const know = (l) => { sql("INSERT OR IGNORE INTO known (body) VALUES (?)", JSON.stringify(l)); sql("DELETE FROM known WHERE at <= (SELECT MAX(at) FROM known) - ?", KNOWN); };
  // (l.n: always higher than the one there)
  const keep = (l) => { sql("INSERT INTO list VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET body = excluded.body", JSON.stringify(l)); know(l); return l; };
  const names = () => sql("SELECT name FROM containers ORDER BY name").map((r) => r.name);
  const doubt = () => sql("SELECT who FROM doubt ORDER BY who").map((r) => r.who);
  /** The switch's list, joined with a container's if it doesn't know that one. */
  const joined = (its) => {
    const mine = read(), other = listOf(its);
    if (!other || sql("SELECT at FROM known WHERE body = ?", JSON.stringify(other)).length) return mine;
    const all = mine ? [mine, other] : [other], n = Math.max(...all.map((l) => l.n)) + 1, off = [...new Set(all.flatMap((l) => l.off))];
    know(other);
    for (const id of off) if (!all.every((l) => l.off.includes(id))) sql("INSERT OR IGNORE INTO doubt VALUES (?)", id);
    if (all.some((l) => l.all) && !all.every((l) => l.all)) sql("INSERT OR IGNORE INTO doubt VALUES ('everybody')");
    // (more than a list may have: everybody, until a person has looked)
    return keep(off.length <= 2 * MOST ? list(n, all.some((l) => l.all), off) : list(n, true, all[0].off));
  };
  /** the list as it is, with what each container says of it */
  const told = async () => {
    for (let round = 1; ; round++) {
      const l = read(), all = names();
      const says = await Promise.all(all.map((name) => (l ? within(() => tell(name), tellMs) : { says: "no list yet" })));
      // (each has asked meanwhile.  If a list of theirs was joined, or a person has said more, all are told anew)
      if (l && read().n !== l.n && round < 4) continue;
      const word = (x) => { const its = listOf(x?.its); return l && its && !equal(its, l) ? "has another list" : String(x?.says ?? "no answer"); };
      return { list: l, containers: all.map((name, i) => ({ name, says: word(says[i]) })), doubt: doubt() };
    }
  };
  return {
    /** A container asks for the list, and says which one it has: that one is known here, and kept, before it is answered. */
    ask: (name, its) => atomic(() => {
      if (!isId(name)) return null;
      sql("INSERT OR IGNORE INTO containers VALUES (?)", name);
      return joined(its);
    }),
    /**
     * What a person says: {do: "look"}; {do: "off" or "on", who: an account or "everybody"}; {do: "forget", who: a container that is no
     * more}.  The list is kept first, and then told.  Its answer: told(), or {error}.  Saying the same again tells it again
     */
    async say(m) {
      const what = m?.do, who = m?.who;
      const error = atomic(() => {
        if (what === "look") return null;
        if (what === "forget") { if (!names().includes(who)) return "no such container"; sql("DELETE FROM containers WHERE name = ?", who); return null; }
        if ((what !== "off" && what !== "on") || (who !== "everybody" && !isId(who))) return "say look, off or on with an account or everybody, or forget with a container";
        // (before the first list everybody is off)
        const l = read() ?? list(0, true, []), off = what === "off";
        const to = who === "everybody" ? list(l.n + 1, off, l.off) : list(l.n + 1, l.all, off ? [...l.off, who] : l.off.filter((id) => id !== who));
        if (off && to.off.length > MOST && to.off.length > l.off.length) return `at most ${MOST} accounts: shut them out at the site`;
        if (l.n === 0 || !equal({ ...to, n: l.n }, l)) keep(to);
        sql("DELETE FROM doubt WHERE who = ?", who);
        return null;
      });
      if (error) return { error };
      const r = await told();
      // (what was just said to be off is off, whatever a container's list said.  One said to be on may be off again by such a list)
      if (what === "off") { sql("DELETE FROM doubt WHERE who = ?", who); r.doubt = doubt(); }
      return r;
    },
  };
}

/**
 * A keeper replaces its list only by the switch's answer to `ask`, in which it said which one it has.  So nothing that it knew can
 * be lost on the way, whichever message is: a person's change only makes it ask at once.
 *
 * store: {get(), put(state)}, which outlives the container and this object; put is done when it resolves.
 * ask(its list or null): theSwitch.ask for this container.  write(text): BLOCKED_FILE in the container, a new file renamed into place.
 * seen(): the text that the relay's GET /list answers with 200, or null.  stop(): ends the container at once.  person(text): reaches a person.
 * confirmMs: how long the relay may take to say that it has a list.  askMs: the switch, to answer.
 */
export function keeper({ store, ask, write, seen, stop, person, confirmMs, askMs, againMs = 500 }) {
  // its: the copy.  may: whom the relay may be letting in: the loosest of the lists that were written since it last confirmed one;
  // null: the image's own file, so nobody.  runs: a container was started here.  missed: how many answers of the switch in a row, up to
  // two; away: a person was told so
  let state = null, last = Promise.resolve();
  const load = async () => (state ??= (await store.get()) ?? { its: null, may: null, runs: false, missed: 0, away: false });
  const keep = async (more) => { const s = { ...state, ...more }; await store.put(s); state = s; };
  // (one at a time)
  const inTurn = (f) => { const p = last.then(load).then(f); last = p.catch(() => {}); return p; };

  /** the newest list, brought to the relay: "has it", "not running", "not yet", "stopped", "could not be stopped", "no list yet" */
  async function bring(l) {
    if (l && (!state.its || l.n > state.its.n)) await keep({ its: l });
    const { its } = state;
    if (!its) return "no list yet";
    if (!state.runs) return "not running";
    const end = Date.now() + confirmMs, left = () => Math.max(0, end - Date.now());
    const mark = await markOf(its), has = async () => (await within(seen, left())) === mark;
    let there = await has();
    if (!there) {
      // (kept before it is written: this object may end at any moment)
      await keep({ may: state.may ? looser(state.may, its) : its });
      while (!there && left()) {
        await within(() => write(fileOf(its)), left());
        there = await has();
        if (!there) await new Promise((r) => setTimeout(r, Math.min(againMs, left())));
      }
    }
    if (there) { if (!state.may || !equal(state.may, its)) await keep({ may: its }); return "has it"; }
    if (!shuts(state.may, its)) return "not yet";
    if (!(await within(async () => { await stop(); return true; }, askMs, false))) return "could not be stopped";
    await keep({ runs: false });
    return "stopped";
  }
  const look = async () => {
    const l = listOf(await within(() => ask(state.its), askMs));
    const missed = l ? 0 : Math.min(2, state.missed + 1);
    if (missed !== state.missed) await keep({ missed });
    // (not after a single one; looked at every 20 s, a person hears of it within a minute)
    // (told again at the next look, if it didn't get through)
    if ((state.away ? l : missed === 2) && (await within(async () => { await person(l ? "the relay's off switch answers again" : "the relay's off switch doesn't answer: nobody can be shut out there now"); return true; }, askMs, false))) await keep({ away: !l });
    return bring(l);
  };
  return {
    /** a new container is up, with its image's file.  Clients may be sent there once this, or a later look, says "has it" */
    started: () => inTurn(async () => { await keep({ may: null, runs: true }); return look(); }),
    /** it has ended, whoever ended it */
    ended: () => inTurn(() => keep({ runs: false })),
    /** the switch has something new: {says: what look says, its: the container's list now} */
    hear: () => inTurn(async () => { const says = await look(); return { says: state.missed ? "couldn't ask the switch" : says, its: state.its }; }),
    /** every 20 s: for a message that was lost, a relay that was slow, a switch that is away */
    look: () => inTurn(look),
  };
}
