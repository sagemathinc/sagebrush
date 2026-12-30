// The relay's side of the ledger (ledger.mjs): it tells the ledger which connections this instance holds and what each has
// used, one message at a time, and keeps what each may still use.
//
//   open(account, share)   a place for a new connection: its handle, {no: why}, or null when the ledger doesn't answer
//   handle.room()          the bytes it may move now: 0 when it has used them, or when the day they were for is over
//   handle.used += n       what it moved (never more than room())
//   handle.more()          it has little left, or none: ask soon
//   handle.on(a)           set by the relay: called at each answer, {may} or {no: why}
//   handle.close()         it has ended (again and again is fine)
//   well()                 whether the ledger answered the last message (true before the first)
//
// Nothing here says who may connect or where to: the host list, the tokens and the off switch don't come through here, and
// work whether the ledger answers or not.
//
// While the ledger is away nobody new comes in, and open connections go on within what they may use; it is asked again every
// awayMs (also when nobody is left: whoever was refused is an end it has yet to hear).  When this instance holds nothing it says nothing.
const DAY = 86_400_000;
/** The most ended connections in one message; the others go in the next. */
const ENDS = 1000;

/**
 * tell(message): the ledger's answer, as a promise.  relay: this instance's name; boot: when it started (ms); place(): a new
 * random name, for a place, or for this instance when the ledger has heard a later start under its own (a clock set back).
 * clock: only ever goes forward.  everyMs: well under the ledger's lease.  gapMs: the least between two messages.
 */
export function asker({ tell, relay, boot = Date.now(), place, log = () => {}, clock = () => performance.now(), everyMs = 25_000, awayMs = 1000, gapMs = 50 }) {
  const held = new Set(), fresh = new Set(), ended = new Map();
  let name = relay, n = 0, busy = false, wanted = false, away = false, timer = null, due = Infinity, was = "ok";

  const soon = (ms) => {
    if (busy) { wanted ||= ms <= gapMs; return; }
    const at = clock() + ms;
    if (timer && due <= at) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(round, ms);
  };

  /** the answer, or an error that says what is wrong with it */
  const read = (a, asked) => {
    if (!Number.isSafeInteger(a?.ms) || a.ms < 1 || a.ms > DAY) throw new Error("no answer in it");
    for (const h of asked) { const r = a.hold?.[h.place]; if (!(typeof r?.no === "string" || (Number.isSafeInteger(r?.may) && r.may >= 0))) throw new Error("no answer in it"); }
    return a;
  };

  async function round() {
    timer = null; due = Infinity; busy = true; wanted = false;
    const asked = [...held, ...fresh], ends = [...ended].slice(0, ENDS), sent = clock();
    let a = null, why = "ok";
    try {
      const say = () => tell({ relay: name, boot, n: ++n, hold: asked.map(({ place, account, share, used }) => ({ place, account, share, used })), end: ends.map(([place, used]) => ({ place, used })) });
      let r = await say();
      if (r?.old) { name = `${relay.slice(0, 40)}-${place()}`; log({ asksTheLedger: "a later start is known under this name: a new name" }); r = await say(); }
      a = read(r, asked);
    } catch (e) { why = e.message || e.name || "error"; }
    busy = false;
    away = !a;
    if (why !== was) { was = why; log({ asksTheLedger: why }); }
    if (a) for (const [place] of ends) ended.delete(place);
    for (const h of asked) {
      const r = a?.hold[h.place], isNew = fresh.delete(h);
      // (closed meanwhile: its end is told in the next message)
      if (h.closed) continue;
      if (!a) {
        // (it may have a place there, whose answer was lost: given back)
        if (isNew) { h.close(); h.opened(null); }
        continue;
      }
      if (r.no !== undefined) { h.closed = true; held.delete(h); isNew ? h.opened({ no: r.no }) : h.on(r); continue; }
      h.may = r.may;
      // (counted from when the message was sent, so that it is over here no later than there)
      h.good = sent + a.ms;
      h.low = h.used + (h.may - h.used) / 2;
      if (isNew) { held.add(h); h.opened(h); } else h.on(r);
    }
    if (away) { if (held.size || ended.size) soon(awayMs); else away = false; }
    else if (wanted || ended.size || fresh.size) soon(gapMs);
    // (at the end of the day it has to ask for the next one)
    else if (held.size) soon(Math.max(gapMs, Math.min(everyMs, sent + a.ms - clock())));
  }

  return {
    well: () => was === "ok",
    open(account, share = null) {
      if (away) return Promise.resolve(null);
      return new Promise((opened) => {
        const h = {
          place: place(), account, share, used: 0, may: 0, good: 0, low: 0, closed: false, opened, on() {},
          room: () => (h.closed || clock() >= h.good ? 0 : Math.max(0, h.may - h.used)),
          more() { if (!h.closed && !away) soon(gapMs); },
          close() { if (h.closed) return; h.closed = true; held.delete(h); ended.set(h.place, h.used); if (!away) soon(gapMs); },
        };
        fresh.add(h);
        soon(0);
      });
    },
  };
}
