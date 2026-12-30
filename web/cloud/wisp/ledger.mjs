// The ledger: the relay's limits (README.md), counted over all of its instances together.  Each instance tells it, in one
// message at a time, which connections it holds and what each has used; the ledger answers how much more each may use, or why
// it may not go on.  It keeps everything in SQL, so a restart of either side forgets nothing.
//
// It counts, and nothing else.  Which hosts a guest may reach, whose token is good and who is switched off are decided in the
// relay itself (server.mjs), which asks nothing here for that: the off switch works while the ledger is away.
//
// A message: {relay, boot, n, hold: [{place, account, share, used}], end: [{place, used}]}
//   relay    the instance's name; boot: when it started (ms); n: 1, 2, 3 ... within that start.  A message older than the last
//            one taken is answered {old: true} and changes nothing.  A later boot frees what the earlier one held.
//            {old: true} to an instance that has just begun: its clock was set back, or another took its name; it takes a new one
//   hold     a connection that is open, or that wants to be: the first message about it asks for its place.  used: its bytes
//            so far, both ways, since it opened (never "since the last message", so that one sent again counts once)
//   share    null for somebody who pays; else the label of the site licence that pays (letters, digits, - and _; never a domain)
//   end      a connection that has closed
// The answer: {ms, hold: {place: {may: bytes} | {no: why}}}
//   may      the most that `used` may become before the relay asks again
//   ms       how long every `may` here is good: until the UTC day ends.  The relay counts it from when it sent the message, by
//            a clock that only goes forward, and moves no byte on a `may` that is over: the connection waits for a new answer
//   {no}     the place isn't held (any more), and the connection ends
//
// A place is held for leaseMs after each message about it.  One that runs out was lost with its instance: what it had been
// allowed counts as used, since nobody can say how much of it was; as used that day, which is why no `may` outlives the day
// (an instance that is only cut off could else use it on the next, uncounted).  If the instance was only cut off, and tells later that
// day what the connection used, that counts instead.  So the day's bytes are never counted too low, and too high by at most `portion`
// for each connection lost.
//
// An instance the ledger doesn't answer lets nobody new in, and its open connections go on within what they may use, until the day ends.

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS relays (name TEXT PRIMARY KEY, boot INTEGER NOT NULL, n INTEGER NOT NULL, heard INTEGER NOT NULL)",
  // (seen: the last `used` told; may: the last answer; may - seen: allowed, and not yet known to be used; day: whose it is)
  "CREATE TABLE IF NOT EXISTS places (place TEXT PRIMARY KEY, relay TEXT NOT NULL, account TEXT NOT NULL, share TEXT, seen INTEGER NOT NULL, may INTEGER NOT NULL, day TEXT NOT NULL, until INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS places_account ON places(account)",
  "CREATE INDEX IF NOT EXISTS places_share ON places(share) WHERE share IS NOT NULL",
  "CREATE INDEX IF NOT EXISTS places_until ON places(until)",
  // (places that ran out today, as they were: for an instance that still tells what they used)
  "CREATE TABLE IF NOT EXISTS lost (place TEXT PRIMARY KEY, relay TEXT NOT NULL, account TEXT NOT NULL, seen INTEGER NOT NULL, may INTEGER NOT NULL, day TEXT NOT NULL)",
  // (the bytes of one UTC day; account '': all accounts together)
  "CREATE TABLE IF NOT EXISTS used (account TEXT PRIMARY KEY, day TEXT NOT NULL, bytes INTEGER NOT NULL)",
];
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const whole = (n, min = 0) => Number.isSafeInteger(n) && n >= min;
/** The most connections one message may speak of. */
export const MOST = 10_000;
const DAY = 86_400_000;

/** The message, or null if it isn't one. */
function read(m) {
  if (!m || typeof m !== "object" || typeof m.relay !== "string" || !ID.test(m.relay) || !whole(m.boot, 1) || !whole(m.n, 1)) return null;
  const { hold = [], end = [] } = m;
  if (!Array.isArray(hold) || !Array.isArray(end) || hold.length + end.length > MOST) return null;
  const place = (p) => p && typeof p === "object" && typeof p.place === "string" && ID.test(p.place) && whole(p.used);
  if (!end.every(place) || !hold.every((p) => place(p) && typeof p.account === "string" && ID.test(p.account) && (p.share === null || (typeof p.share === "string" && ID.test(p.share))))) return null;
  // (a place spoken of twice in one message has no one meaning)
  if (new Set([...hold, ...end].map((p) => p.place)).size !== hold.length + end.length) return null;
  return { relay: m.relay, boot: m.boot, n: m.n, hold, end };
}

/**
 * limits: connections (in all), perAccount, perShare (one site licence), shares (all site licences together), bytesPerAccount
 * and bytesPerDay (UTC days), portion (bytes allowed ahead), leaseMs.
 * sql(query, ...values): the rows, as objects.  atomic(f): f's changes, all or none (a Durable Object's transactionSync).
 */
export function ledger({ sql, atomic, limits, now = Date.now }) {
  const L = { ...limits };
  for (const k of ["connections", "perAccount", "perShare", "shares", "bytesPerAccount", "bytesPerDay", "portion", "leaseMs"]) if (!whole(L[k], 1)) throw new Error(`the ledger's ${k} must be a whole number from 1`);
  // (whoever pays keeps places that no site licence can take)
  if (L.shares >= L.connections || L.perShare > L.shares) throw new Error("the site licences' places must be fewer than all, and one licence's no more than theirs together");
  atomic(() => { for (const q of SCHEMA) sql(q); });
  const one = (q, ...v) => sql(q, ...v)[0];

  const usedNow = (account, day) => { const r = one("SELECT day, bytes FROM used WHERE account = ?", account); return r?.day === day ? r.bytes : 0; };
  const count = (where, ...v) => one(`SELECT COUNT(*) AS n FROM places${where}`, ...v).n;
  /**
   * What the limits read, for the connections of one message: added up once, in all and for each account and share that the
   * message speaks of, and kept from then on (S below).  Adding up all places again for each connection would take a time that
   * grows with the square of their number, while nobody else is answered.  places, shares; ahead: allowed today and not yet
   * used; used: today's bytes
   */
  const sums = (day) => {
    const AHEAD = "COALESCE(SUM(CASE WHEN day = ? THEN MAX(may - seen, 0) ELSE 0 END), 0) AS ahead", accounts = new Map(), shares = new Map();
    const kept = (map, k, f) => { if (!map.has(k)) map.set(k, f()); return map.get(k); };
    return {
      all: { ...one(`SELECT COUNT(*) AS places, COUNT(share) AS shares, ${AHEAD} FROM places`, day), used: usedNow("", day) },
      account: (a) => kept(accounts, a, () => ({ ...one(`SELECT COUNT(*) AS places, ${AHEAD} FROM places WHERE account = ?`, day, a), used: usedNow(a, day) })),
      share: (s) => kept(shares, s, () => ({ places: count(" WHERE share = ?", s) })),
    };
  };
  const add = (account, day, n, S) => {
    if (n === 0) return;
    if (S) for (const x of [S.account(account), S.all]) x.used += n;
    for (const a of [account, ""]) sql("INSERT INTO used (account, day, bytes) VALUES (?, ?, ?) ON CONFLICT (account) DO UPDATE SET bytes = bytes + excluded.bytes", a, day, n);
  };
  /** places whose instance is gone: what they were allowed counts as used (what was allowed on an earlier day, for that day) */
  const lose = (day, where, ...v) => {
    for (const p of sql(`SELECT place, relay, account, may, seen, day FROM places WHERE ${where}`, ...v)) {
      if (p.day === day) { add(p.account, day, p.may - p.seen); sql("INSERT OR REPLACE INTO lost (place, relay, account, seen, may, day) VALUES (?, ?, ?, ?, ?, ?)", p.place, p.relay, p.account, p.seen, p.may, day); }
      sql("DELETE FROM places WHERE place = ?", p.place);
    }
  };
  /** a place that ran out today, and had used `used`: that counts, and no longer all it was allowed.  Once: the place is forgotten */
  const found = (relay, place, used) => {
    const p = one("SELECT account, seen, may, day FROM lost WHERE place = ? AND relay = ?", place, relay);
    if (!p) return;
    add(p.account, p.day, Math.max(used, p.seen) - p.may);
    sql("DELETE FROM lost WHERE place = ?", place);
  };
  /** a connection has used `used` by now: what is new counts for today, but not what an earlier day allowed, which was used then */
  const told = (r, used, day, S) => {
    if (r.day !== day) { r.seen = r.may = Math.max(r.seen, Math.min(used, r.may)); r.day = day; }
    add(r.account, day, Math.max(0, used - r.seen), S);
    r.seen = Math.max(r.seen, used);
    r.may = Math.max(r.may, used);
  };

  const hold = (relay, p, day, t, S) => {
    let r = one("SELECT relay, account, share, seen, may, day FROM places WHERE place = ?", p.place);
    if (r && (r.relay !== relay || r.account !== p.account)) return { no: "another's place" };
    const A = S.account(p.account), all = S.all;
    const share = (s, n) => { if (s !== null) { S.share(s).places += n; all.shares += n; } };
    const ahead = (n) => { A.ahead += n; all.ahead += n; };
    /** the bytes that the account may still be allowed today */
    const free = () => Math.min(L.bytesPerAccount - A.used - A.ahead, L.bytesPerDay - all.used - all.ahead);
    const spent = () => (all.used + all.ahead >= L.bytesPerDay ? "daily bytes of all accounts" : "daily bytes");
    // (who pays has changed meanwhile: an open connection isn't ended for that, and counts where it belongs now)
    if (r && r.share !== p.share) { share(r.share, -1); share(p.share, 1); sql("UPDATE places SET share = ? WHERE place = ?", p.share, p.place); }
    if (!r) {
      const back = one("SELECT account, seen, may FROM lost WHERE place = ? AND relay = ?", p.place, relay);
      if (back && back.account !== p.account) return { no: "another's place" };
      if (A.places >= L.perAccount) return { no: "connections" };
      if (all.places >= L.connections) return { no: "full" };
      if (p.share !== null && (S.share(p.share).places >= L.perShare || all.shares >= L.shares)) return { no: "full for this share" };
      // (one that comes back after its place ran out today goes on as if it hadn't: it may still use what it was allowed, also if this
      //  answer is lost.  After one that ran out on an earlier day, what it used until now was counted then)
      if (back) { add(p.account, day, back.seen - back.may, S); ahead(back.may - back.seen); sql("DELETE FROM lost WHERE place = ?", p.place); }
      else if (free() <= 0) return { no: spent() };
      r = { account: p.account, seen: back?.seen ?? p.used, may: back?.may ?? p.used, day };
      share(p.share, 1); A.places++; all.places++;
      sql("INSERT INTO places (place, relay, account, share, seen, may, day, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", p.place, relay, p.account, p.share, r.seen, r.may, day, t + L.leaseMs);
    }
    if (r.day === day) ahead(r.seen - r.may);
    told(r, p.used, day, S);
    ahead(r.may - r.seen);
    const more = Math.min(L.portion - (r.may - r.seen), free());
    if (more > 0) { r.may += more; ahead(more); }
    if (r.may <= r.seen) {
      share(p.share, -1); A.places--; all.places--;
      sql("DELETE FROM places WHERE place = ?", p.place);
      return { no: spent() };
    }
    sql("UPDATE places SET seen = ?, may = ?, day = ?, until = ? WHERE place = ?", r.seen, r.may, day, t + L.leaseMs, p.place);
    return { may: r.may };
  };

  return {
    /** The answer to one message, or null for what is no message. */
    tell(message) {
      const m = read(message);
      if (!m) return null;
      return atomic(() => {
        const t = now(), day = new Date(t).toISOString().slice(0, 10);
        // (a name nobody has used for a day: no message of its is still on its way)
        sql("DELETE FROM relays WHERE heard < ?", t - DAY);
        const was = one("SELECT boot, n FROM relays WHERE name = ?", m.relay);
        if (was && (m.boot < was.boot || (m.boot === was.boot && m.n <= was.n))) return { old: true };
        sql("INSERT INTO relays (name, boot, n, heard) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET boot = excluded.boot, n = excluded.n, heard = excluded.heard", m.relay, m.boot, m.n, t);
        // (first of all: whatever is added below is added to today)
        for (const table of ["used", "lost"]) sql(`DELETE FROM ${table} WHERE day <> ?`, day);
        if (was && m.boot > was.boot) lose(day, "relay = ?", m.relay);
        // (first what this message says is still there: its instance is alive, however late the message is)
        for (const p of m.hold) sql("UPDATE places SET until = ? WHERE place = ? AND relay = ?", t + L.leaseMs, p.place, m.relay);
        for (const p of m.end) {
          const r = one("SELECT account, seen, may, day FROM places WHERE place = ? AND relay = ?", p.place, m.relay);
          if (!r) { found(m.relay, p.place, p.used); continue; }
          told(r, p.used, day);
          sql("DELETE FROM places WHERE place = ?", p.place);
        }
        lose(day, "until <= ?", t);
        const S = sums(day);
        return { ms: Date.parse(day) + DAY - t, hold: Object.fromEntries(m.hold.map((p) => [p.place, hold(m.relay, p, day, t, S)])) };
      });
    },
    /** How full it is now: numbers only. */
    look() {
      const t = now(), day = new Date(t).toISOString().slice(0, 10);
      return { connections: count(" WHERE until > ?", t), shares: count(" WHERE share IS NOT NULL AND until > ?", t), bytes: usedNow("", day), day };
    },
  };
}
