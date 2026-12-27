// What an end has read, as it says itself (src/relay/marks.ts): the rule with a clock of its own; then the relay with
// ends that take part and ends that don't: a sender that keeps to its window gets a message of any size across, a slow
// reader that answers isn't given up, one that doesn't answer is; and many pipes at once share what the relay holds.
// ci: checks.1 order=94 runner=bun
import { DEFAULTS } from "../src/defaults.ts";
import { answered, ask, dueAt, settled, share, told, windowOf } from "../src/relay/marks.ts";
import { startRelay } from "../src/relay/relay.ts";
import { acceptText, idOf } from "../src/relay/wire.ts";
import { check, until } from "./kit.mjs";
import { acceptRaw, connectRaw, newSigner, registerRaw, sleep, watchdog } from "./relay-kit.mjs";
import { slowLine } from "./slow-line.mjs";

const { ok: say, done } = check("relay-marks"), ok = watchdog(say);
const D = DEFAULTS.relay, MiB = 2 ** 20, READS = { reads: 1 };

// ---- the rule
{
  const L = { markBytes: 100, stalledBytes: 200, stalledMs: 1000, slowestBytesPerS: 100 };
  ok(ask({ read: 0 }, 99, L, 0) === null, "little is unproven: no mark");
  const k = ask({ read: 0 }, 150, L, 0), k2 = ask({ read: 0 }, 150, L, 0);
  ok(k.flow.read === 0 && k.flow.mark.to === 150 && JSON.parse(k.text).t === "mark" && k.text !== k2.text, "more: a mark, another each time");
  ok(ask(k.flow, 5000, L, 0) === null, "one on its way: no other");
  ok(answered(k.flow, k2.text) === null && answered(k.flow, k.text + " ") === null && answered({ read: 0 }, k.text) === null && answered(k.flow, undefined) === null, "only the text it waits for is an answer");
  ok(JSON.stringify(answered(k.flow, k.text)) === '{"read":150}', "the answer: what was sent before the mark is read");
  ok(dueAt(k.flow, 200, L) === null, "no more than stalledBytes unproven: it may stay, though it doesn't answer");
  ok(dueAt(k.flow, 201, L) === 2500, "more: given up after stalledMs and the time those bytes take on the slowest line", dueAt(k.flow, 201, L));
  ok(dueAt({ read: 500 }, 900, L) === null, "no mark on its way: nothing is due");
}
{
  // (a total of 1600: 800 to give out)
  const L = { windowBytes: 200, leastWindowBytes: 10, markBytes: 100, stalledBytes: 200, stalledMs: 1000, slowestBytesPerS: 100 }, way = (max, sent = 0, read = 0) => ({ f: told({ read }, max).flow, sent }), W = (others, pipes) => windowOf(others, pipes, 1600, L);
  ok(W([], 1) === 200 && W([way(200)], 2) === 200 && share(4, 1600, L) === 100 && share(1000, 1600, L) === 10, "few pipes: the whole window; more: a share each; never less than the least");
  ok(W([way(200), way(200), way(200), way(150)], 2) === 50 && W([way(400), way(400)], 2) === 10, "no more than the others leave, whether they've used it or not");
  ok(W([{ f: { read: 100 }, sent: 850 }], 1) === 50, "a reader whose sender keeps to no window counts with what it hasn't read");
  const left = (f) => windowOf([{ f, sent: 0 }], 1, 1600, { ...L, windowBytes: 1e9 });
  const big = told({ read: 0 }, 790), less = told(big.flow, 500), least = told(less.flow, 400), more = told(least.flow, 450);
  ok(big.texts.length === 1 && less.texts.length === 2 && least.texts.length === 2 && more.texts.length === 1, "a mark follows each word that takes some back, and only those", [big, less, least, more].map((k) => k.texts));
  ok([big, less, least, more].every((k) => left(k.flow) === 10), "a smaller window: the larger one counts still, however often it changes, as what was sent under it is on its way");
  ok(settled(more.flow, less.texts[1]) === null && left(settled(more.flow, least.texts[1])) === 350, "…until its sender answers the newest of those marks");
  ok(told(less.flow, 790).flow.was === undefined && settled(big.flow, less.texts[1]) === null, "as large as it was: nothing to wait for");
  const small = told({ read: 1000 }, 60).flow;
  ok(ask(small, 1029, L, 0) === null && ask(small, 1030, L, 0)?.flow.may === 1060, "a small window: a mark at half of it, so a sender that waits always has one on its way");
  const k = ask(small, 1060, L, 0);
  ok(dueAt(k.flow, 1059, L) === null && dueAt(k.flow, 1060, L) === 1600, "a sender that waits: its reader is given up, however little is unproven");
  ok(ask({ read: 0 }, 16_384, { ...L, markBytes: 1e9 }, 0, true) && !ask({ read: 0 }, 16_383, { ...L, markBytes: 1e9 }, 0, true), "a quiet pipe is asked about less, but not about very little");
}
{
  // (senders that keep to what they're told, on lines where anything may take any time, but keeps its order; readers that
  // answer when they get to it; pipes that open whenever. Whatever happens, no more is unproven than the total)
  const total = D.unprovenBytesPerId, seeds = 60; let most = 0, moved = 0, shrank = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    let x = seed * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const ways = [], lazy = rnd(4), others = (w) => ways.filter((v) => v !== w);
    const tell = (w, max) => { const k = told(w.f, max); w.f = k.flow; w.down.push(...k.texts); shrank += k.texts.length - 1; };
    const mark = (w) => { const k = ask(w.f, w.sent, D); if (k) { w.f = k.flow; w.out.push(k.text); } };
    for (let step = 0; step < 6000; step++) {
      if (ways.length < 2 * D.pipesPerId && rnd(60) === 0) {
        const mine = [0, 1].map(() => ({ f: { read: 0 }, sent: 0, up: [], down: [], out: [], s: { sent: 0, to: 0 } }));
        ways.push(...mine); const pipes = ways.length / 2, each = share(pipes, total, D);
        for (const w of ways) if (!mine.includes(w) && w.f.may - w.f.read > each) { tell(w, each); mark(w); }
        for (const w of mine) tell(w, windowOf(others(w), pipes, total, D));
      }
      if (!ways.length) continue;
      const w = ways[rnd(ways.length)], what = rnd(lazy ? 8 : 4), n = 1 + rnd(12);
      // (the sender: it gets a word or a mark, or sends)
      if (what === 0) for (let i = 0; i < n && w.down.length; i++) { const m = JSON.parse(w.down[0]); if (m.t === "read") w.s.to = m.n + m.max; else w.up.push(w.down[0]); w.down.shift(); }
      else if (what === 1 || what > 4) for (let i = 0; i < 3 * n && w.s.sent < w.s.to; i++) { const b = rnd(8) ? D.maxFrame : 1 + rnd(D.maxFrame); w.s.sent += b; w.up.push(b); }
      // (the relay gets it)
      else if (what === 2) for (let i = 0; i < 3 * n && w.up.length; i++) { const m = w.up.shift(); if (typeof m === "string") w.f = settled(w.f, m) ?? w.f; else { w.sent += m; moved += m; mark(w); } }
      // (the reader's answer)
      else if (w.out.length) { const f = answered(w.f, w.out.shift()); w.f = f; tell(w, windowOf(others(w), ways.length / 2, total, D)); mark(w); }
      most = Math.max(most, ways.reduce((t, v) => t + v.sent - v.f.read, 0));
    }
  }
  ok(most <= total && most > total / 4 && shrank > 1000 && moved > 100 * total, "whatever takes long, and however pipes open: senders that keep to their windows never pass the total", { most, total, shrank, moved });
}
ok((D.leastWindowBytes + D.maxFrame) * 2 * D.pipesPerId <= D.unprovenBytesPerId / 2 && D.unprovenBytesPerId <= D.bufferedBytesPerId, "half the total has room for the least window and a frame each way of all the pipes there may be");
ok(D.markBytes < D.stalledBytes && D.markBytes + 65_535 < D.windowBytes, "a sender at its window always has a mark on its way");

// ---- the relay
const relays = [], relay = (limits = {}) => { const r = startRelay({ origin: "ws://placeholder", port: 0, admit: () => ({ account: "a" }), limits: { pipeOpenBurst: 100, ...limits } }); relays.push(r); return r; };
async function hostAt(L) {
  const s = newSigner(), id = idOf(s.pub), h = await registerRaw(L.url, s);
  const taken = async (more) => { const o = await h.c.json(); return acceptRaw(L.url, s, id, o.pipe, L.origin, undefined, more); };
  return {
    h,
    pipe: async (client, host) => { const c = connectRaw(L.url, id, "c".repeat(32), client); return { c, hs: await taken(host) }; },
    slow: async (rate, client, host) => { const c = await slowLine(L.port, `/v1/connect?host=${id}`, JSON.stringify({ t: "connect", token: "c".repeat(32), ...client }), { rate }); const texts = []; c.onText = (t) => texts.push(t); return { c, texts, hs: await taken(host) }; },
    /** the same with the host's side as the slow one: `c`, and `hs` the client that sends to it */
    slowHost: async (rate, client, host) => { const hs = connectRaw(L.url, id, "c".repeat(32), client), { pipe } = await h.c.json(); return { hs, c: await slowLine(L.port, `/v1/accept?pipe=${pipe}`, JSON.stringify({ t: "accept", id, sig: s.sign(acceptText(L.origin, pipe)), ...host }), { rate }) }; },
  };
}
/** Sends `bytes` in the channel's pieces, as an end does: no more while what the relay said is on the way (so a frame may go past it); the most it had there */
async function paced(hs, bytes) {
  let sent = 0, read = 0, max = 0, most = 0;
  while (sent < bytes || read < bytes - D.markBytes) {
    while (max && sent < bytes && sent - read < max) { hs.send(new Uint8Array(60_000)); sent += 60_000; most = Math.max(most, sent - read); }
    const text = await hs.next(20_000), m = typeof text === "string" ? JSON.parse(text) : null;
    if (m?.t === "mark") { hs.send(text); continue; }
    if (m?.t !== "read") return { sent, read, most, got: m, close: hs.closeInfo };
    read = m.n; max = m.max;
  }
  return { sent, read, most };
}
const isMark = (t) => typeof t === "string" && JSON.parse(t).t === "mark";

await Promise.all([
  (async () => {
    // (a slow reader that answers; both take part)
    const L = relay({ stalledMs: 700 }), H = await hostAt(L), p = await H.slow(4 * MiB, READS, READS);
    const texts = p.texts; p.c.onText = (t) => { texts.push(t); if (isMark(t)) p.c.say(t); };
    let waited = 0; const look = setInterval(() => { waited = Math.max(waited, L.stats().waiting); }, 20);
    const r = await paced(p.hs, 16 * MiB); clearInterval(look);
    ok(r.sent >= 16 * MiB && await until(() => p.c.bytes === r.sent, 10_000), "a message of 16 MiB, sent within the window, reaches a slow reader whole", { ...r, bytes: p.c.bytes });
    ok(r.most < D.windowBytes + 60_000 && waited <= D.windowBytes + 65_536, "…never more than the window and a part of a frame on its way", { most: r.most, waited });
    ok(texts[0] === JSON.stringify({ t: "read", n: 0, max: D.windowBytes }), "both are told the window when the pipe opens", texts[0]);
    p.c.end(); H.h.c.close();
  })(),
  (async () => {
    // (it reads everything and answers nothing)
    const L = relay({ stalledMs: 1000, slowestBytesPerS: MiB }), H = await hostAt(L), p = await H.pipe(READS, {}), t0 = Date.now();
    for (let i = 0; i < 35; i++) p.hs.send(new Uint8Array(60_000));
    const c = await p.hs.closed, ms = Date.now() - t0;
    ok(c.code === 4413 && ms >= 1200 && ms < 5000 && L.stats().pipes === 0, "a reader that never answers a mark: given up (4413)", { c, ms });
    H.h.c.close();
  })(),
  (async () => {
    // (it answers the first mark only, and nothing more is sent after)
    const L = relay({ stalledMs: 700, slowestBytesPerS: 4 * MiB }), H = await hostAt(L), p = await H.pipe(READS, {});
    for (let i = 0; i < 30; i++) p.hs.send(new Uint8Array(60_000));
    let t; do t = await p.c.next(); while (t && !isMark(t));
    p.c.send(t);
    ok((await p.hs.closed).code === 4413, "one that answers once, then no more: given up too", p.hs.closeInfo);
    H.h.c.close();
  })(),
  (async () => {
    // (so slow that this machine's buffers don't move for longer than stalledMs, but it answers: 256 KiB a second)
    const L = relay({ stalledMs: 300, slowestBytesPerS: 100_000 }), H = await hostAt(L), p = await H.slow(MiB / 4, READS, {}), t0 = Date.now();
    p.c.onText = (t) => { if (isMark(t)) p.c.say(t); };
    let n = 0; for (; n < 1.5 * MiB; n += 60_000) p.hs.send(new Uint8Array(60_000));
    ok(await until(() => p.c.bytes === n || p.c.gone, 15_000) && p.c.bytes === n && Date.now() - t0 > 3000, "a very slow reader that answers gets it all", [p.c.bytes, n, Date.now() - t0]);
    p.c.end(); H.h.c.close();
  })(),
  (async () => {
    // (one takes part, the other doesn't: an end of an earlier release)
    const L = relay(), H = await hostAt(L), p = await H.pipe({}, READS);
    for (let i = 0; i < 5; i++) p.c.send(new Uint8Array(60_000));
    let t; do t = await p.hs.next(); while (t && typeof t !== "string");
    ok(isMark(t), "an end that takes part is asked, though the other doesn't", t);
    p.hs.send(t); p.c.send(new Uint8Array(7));
    ok((await p.hs.next())?.length === 7, "…and its answer brings it nothing more");
    p.hs.send(t); p.hs.send("mine");
    ok(await p.c.next() === t && await p.c.next() === "mine", "the answer itself isn't passed on; the same text again is (nobody waits for it now)");
    p.c.send(JSON.stringify({ t: "mark", v: "x" })); p.c.send(JSON.stringify({ t: "read", n: 1e9, max: 1e9 })); p.c.send(new Uint8Array(8));
    ok((await p.hs.next())?.length === 8, "an end that takes part gets no text the other side wrote, whether that one takes part or not");
    const q = await H.pipe({}, {});
    for (let i = 0; i < 20; i++) q.hs.send(new Uint8Array(60_000));
    q.hs.send("end");
    const all = []; do all.push(await q.c.next()); while (all.at(-1) && all.at(-1) !== "end");
    ok(all.length === 21, "neither does: nothing is added to the pipe", all.length);
    p.c.close(); q.c.close(); H.h.c.close();
  })(),
  (async () => {
    // (the sender closes: the reader gets the rest, answering on)
    const L = relay({ stalledMs: 700 }), H = await hostAt(L), p = await H.slow(4 * MiB, READS, {}); let n = 0;
    p.c.onText = (t) => { if (isMark(t)) p.c.say(t); };
    for (; n < 16 * MiB; n += 60_000) p.hs.send(new Uint8Array(60_000));
    await sleep(300); p.hs.close(4001);
    ok(await until(() => p.c.gone, 15_000) && p.c.bytes === n && p.c.code === 4001, "the sender closes while much waits: a reader that answers gets the rest, then the close", [p.c.bytes, n, p.c.code]);
    H.h.c.close();
  })(),
  ...["slow", "slowHost"].map(async (side) => {
    // (…one so slow that its first mark's time is up before it has read all: its answers are what keeps it)
    const L = relay({ stalledMs: 300, slowestBytesPerS: 100_000 }), H = await hostAt(L), p = await H[side](MiB / 4, side === "slow" ? READS : {}, side === "slow" ? {} : READS);
    p.c.onText = (t) => { if (isMark(t)) p.c.say(t); };
    await sleep(100);
    let n = 0; for (; n < 14 * MiB; n += 60_000) p.hs.send(new Uint8Array(60_000));
    await sleep(300); p.hs.close(4001);
    await sleep(5000); p.c.rate = 64 * MiB;
    ok(await until(() => p.c.gone, 15_000) && p.c.bytes === n && p.c.code === 4001, `the same with a very slow reader, ${side === "slow" ? "a client" : "a host"}`, [p.c.bytes, n, p.c.code]);
    H.h.c.close();
  }),
  (async () => {
    // (two pipes have half the total between them; one that comes after gets the least until their senders have answered
    // that they know their smaller windows)
    const total = 4 * MiB, H = await hostAt(relay({ bufferedBytesPerId: total, windowBytes: total / 8, leastWindowBytes: 4096 })), p = await H.pipe(READS, READS), q = await H.pipe(READS, READS);
    const legs = [p.c, p.hs, q.c, q.hs], word = async (l) => { let m; do m = await l.next(); while (m && !(typeof m === "string" && m.startsWith('{"t":"read"'))); return m && JSON.parse(m); };
    const firsts = await Promise.all(legs.map(word)), r = await H.pipe(READS, READS), f = await word(r.hs);
    ok(firsts.every((m) => m?.max === total / 8) && f?.max === 4096, "a pipe opens while the others may still send under their larger windows: it gets the least", [firsts, f]);
    const marks = await Promise.all(legs.map(async (l) => [(await word(l))?.max, await l.next()]));
    ok(marks.every(([max, m]) => max === Math.floor(total / 12) && isMark(m)), "…each of them is told its share, then gets a mark", marks);
    legs.forEach((l, i) => l.send(marks[i][1])); await sleep(200);
    r.hs.send(new Uint8Array(4096)); r.hs.send(new Uint8Array(20_000));
    let m; do m = await r.c.next(); while (m && !isMark(m)); r.c.send(m);
    const g = await word(r.hs);
    ok(g?.max === Math.floor(total / 12), "…and once they have answered, the new one gets its share too", g);
    for (const x of [p, q, r]) x.c.close(); H.h.c.close();
  })(),
  ...["down", "up"].map(async (dir) => {
    // (240,000 bytes: too few for a mark while the window is large, and more than half of what it is once a third pipe opens.
    // A sender that then waits for the reader would wait for good, were the reader not asked)
    const total = 4 * MiB, H = await hostAt(relay({ bufferedBytesPerId: total, windowBytes: total / 8 })), p = await H.pipe(READS, READS), texts = [], early = [];
    const [from, to] = dir === "down" ? [p.hs, p.c] : [p.c, p.hs];
    for (let i = 0; i < 4; i++) from.send(new Uint8Array(60_000));
    const q = await H.pipe(READS, READS);
    for (let bytes = 0; bytes < 240_000; ) { const m = await to.next(); if (!m) break; if (typeof m === "string") early.push(m); else bytes += m.length; }
    const r = await H.pipe(READS, READS);
    for (let i = 0, m; i < 2 && (m = await to.next(3000)); ) if (isMark(m)) { to.send(m); i++; }
    for (let m; (m = await from.next(3000)); ) { texts.push(m); if (m.startsWith('{"t":"read","n":240000,')) break; }
    ok(!early.some(isMark) && texts.at(-1)?.startsWith('{"t":"read","n":240000,'), `a window shrinks to where its reader has to be asked: it is, and the sender hears what it has read (${dir})`, [early, texts]);
    for (const x of [p, q, r]) x.c.close(); H.h.c.close();
  }),
  (async () => {
    // (twenty at once, each with 2 MiB for a reader that takes it slowly and answers: less may wait in all than twenty windows)
    const total = 16 * MiB, L = relay({ bufferedBytesPerId: total }), H = await hostAt(L), ps = [];
    let most = 0; const look = setInterval(() => { most = Math.max(most, L.stats().waiting); }, 10);
    const runs = [];
    for (let i = 0; i < 20; i++) {
      const p = await H.slow(MiB, READS, READS); ps.push(p);
      p.c.onText = (t) => { p.texts.push(t); if (isMark(t)) p.c.say(t); };
      runs.push(paced(p.hs, 2 * MiB));
    }
    const rs = await Promise.all(runs); clearInterval(look);
    ok(rs.every((r) => r.sent >= 2 * MiB && !r.close) && await until(() => ps.every((p, i) => p.c.bytes === rs[i].sent), 10_000), "twenty pipes at once, each with much for a slow reader: all of it arrives, none is cut", rs.map((r) => r.close?.code ?? r.sent));
    ok(most <= total, "…and no more waits than this host may have", most);
    const told0 = ps[0].texts.filter((t) => !isMark(t)).map((t) => JSON.parse(t).max);
    ok(told0[0] === Math.min(D.windowBytes, total / 4) && Math.min(...told0) === Math.floor(total / 4 / 20), "…the first one's window shrank as the others came", told0);
    for (const p of ps) p.c.end(); H.h.c.close();
  })(),
]);
for (const r of relays) await r.stop?.();
done();
