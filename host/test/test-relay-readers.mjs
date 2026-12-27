// The self-hosted relay and its readers (host/src/relay/readers.ts): a slow one gets a large message whole, one that
// stopped is given up, and what waits for all of a host's pipes together is limited. First the rule by itself, with a
// clock and a buffer of the test's own; then the relay (relay.ts), with clients whose line is slow (slow-line.mjs).
// ci: checks.1 order=93 runner=bun
//   bun host/test/test-relay-readers.mjs
import { DEFAULTS } from "../src/defaults.ts";
import { MAX_TEXT } from "../src/link/channel.mjs";
import { startRelay } from "../src/relay/relay.ts";
import { Readers } from "../src/relay/readers.ts";
import { idOf } from "../src/relay/wire.ts";
import { check, until } from "./kit.mjs";
import { acceptRaw, connectRaw, newSigner, registerRaw, sleep, watchdog } from "./relay-kit.mjs";
import { slowLine } from "./slow-line.mjs";

const c0 = check("relay-readers");
const ok = watchdog(c0.ok), done = c0.done;
const MiB = 2 ** 20, D = DEFAULTS.relay;

// ---- the rule
{
  const L = { stalledBytes: 100, stalledMs: 1000, bufferedBytes: 1000 }, s = {};
  let w = 0;
  const R = new Readers(() => L, () => w);
  ok(R.due(s, 0) === null, "nothing sent yet: nothing is due");
  w = 100;
  ok(!R.sent(s, 100, 0) && R.due(s, 0) === null, "no more waits than a reader may leave for as long as it likes");
  w = 101;
  ok(!R.sent(s, 1, 5000) && R.due(s, 5000) === 6000 && R.due(s, 5900) === 6000, "more waits: given up a while after it last took something, not after it last had little waiting long ago");
  w = 401;
  ok(!R.sent(s, 300, 5950) && R.due(s, 5950) === 6000, "more sent, nothing taken: the same time");
  w = 600;
  ok(!R.sent(s, 201, 5990) && R.due(s, 5990) === 6990, "more waits than before, though it took a byte: it reads, so its time starts again");
  w = 50;
  ok(R.due(s, 9000) === null, "little waits again: nothing is due");
  w = 1000;
  const at = R.sent(s, 950, 9100);
  w = 1001;
  ok(!at && R.sent(s, 1, 9100), "more than bufferedBytes: too much at once");
}
{
  // (what it took between two sends counts from when it's looked at)
  let w = 0;
  const R = new Readers(() => ({ stalledBytes: 100, stalledMs: 1000, bufferedBytes: 1000 }), () => w), s = {};
  w = 500; R.sent(s, 500, 0);
  w = 400;
  ok(R.due(s, 900) === 1900 && R.due(s, 1500) === 1900, "it took something with nothing more sent: its time starts again", R.due(s, 1500));
}
ok(D.bufferedBytes > MAX_TEXT + (MAX_TEXT / 60_000 + 1) * 64, "the channel's largest message, sealed, fits in what may wait for one reader");

// ---- the relay
const relays = [], relay = (limits = {}) => { const r = startRelay({ origin: "ws://placeholder", port: 0, admit: (a) => ({ account: "a" }), limits: { pipeOpenBurst: 100, ...limits } }); relays.push(r); return r; };
/** a host at relay `L`, and pipe() to it: a client on a line of `rate` bytes a second, and the host's side */
async function hostAt(L) {
  const s = newSigner(), id = idOf(s.pub), h = await registerRaw(L.url, s);
  return { h, pipe: async (rate) => {
    const c = await slowLine(L.port, `/v1/connect?host=${id}`, JSON.stringify({ t: "connect", token: "c".repeat(32) }), { rate });
    const o = await h.c.json();
    return { c, hs: await acceptRaw(L.url, s, id, o.pipe, L.origin), pipe: o.pipe };
  }, fast: async () => { const c = connectRaw(L.url, id); const o = await h.c.json(); return { c, hs: await acceptRaw(L.url, s, id, o.pipe, L.origin) }; } };
}
/** `bytes` sent in the channel's pieces, all in one go, as a host sends a message */
const send = (hs, bytes) => { const m = new Uint8Array(60_000); let n = 0; for (; n < bytes; n += m.length) hs.send(m); return n; };

await Promise.all([
  (async () => {
    // (the line's own buffers take some megabytes: the rest waits at the relay for seconds, far over stalledMs)
    const L = relay({ stalledMs: 1500 }), H = await hostAt(L), p = await H.pipe(2 * MiB), t0 = Date.now();
    const n = send(p.hs, 16 * MiB);
    let much = 0;
    const look = setInterval(() => { if (L.stats().waiting > D.stalledBytes) much = Date.now() - t0; }, 50);
    ok(await until(() => p.c.bytes >= n || p.c.gone, 30_000) && p.c.bytes === n && !p.hs.closeInfo, "a message of 16 MiB to a slow reader arrives whole", { bytes: p.c.bytes, n, close: p.hs.closeInfo, ms: Date.now() - t0 });
    clearInterval(look);
    ok(much > 2000, "(much waited at the relay for longer than a reader may take nothing)", much);
    p.c.end(); H.h.c.close();
  })(),
  (async () => {
    const L = relay({ stalledMs: 1500 }), H = await hostAt(L), p = await H.pipe(0), t0 = Date.now();
    const n = send(p.hs, 16 * MiB);
    const c = await p.hs.closed, ms = Date.now() - t0;
    ok(c.code === 4413 && ms >= 1400 && ms < 8000 && L.stats().pipes === 0, "a reader that takes nothing: the pipe ends after stalledMs (4413)", { c, ms, stats: L.stats() });
    p.c.rate = 64 * MiB;
    ok(await until(() => p.c.gone, 5000) && p.c.bytes < n, "…and what waited for it is let go of, not kept until it reads", p.c.bytes);
    H.h.c.close();
  })(),
  (async () => {
    // (the sender is done and closes: the reader gets the rest, then the close; the pipe counts until then)
    const L = relay(), H = await hostAt(L), p = await H.pipe(4 * MiB), n = send(p.hs, 16 * MiB);
    await sleep(300); p.hs.close(4001, "done");
    ok((await p.hs.closed) && await until(() => L.stats().waiting > D.stalledBytes, 2000) && L.stats().pipes === 1, "a sender closes while much waits: the pipe stays for the reader", L.stats());
    ok(await until(() => p.c.gone, 20_000) && p.c.bytes === n && p.c.code === 4001 && L.stats().pipes === 0, "…which gets the whole message, then the sender's close", { bytes: p.c.bytes, n, code: p.c.code, stats: L.stats() });
    H.h.c.close();
  })(),
  (async () => {
    const L = relay({ stalledMs: 1500 }), H = await hostAt(L), p = await H.pipe(0), n = send(p.hs, 16 * MiB);
    await sleep(300); p.hs.close(4001, "done"); const t0 = Date.now();
    ok(await until(() => !L.stats().pipes, 8000) && Date.now() - t0 > 800, "…and one that takes nothing is given up, though the sender is gone", Date.now() - t0);
    p.c.rate = 64 * MiB;
    ok(await until(() => p.c.gone, 5000) && p.c.bytes < n, "…what waited for it is let go of", p.c.bytes);
    H.h.c.close();
  })(),
  (async () => {
    const L = relay({ stalledMs: 60_000 }), H = await hostAt(L), p = await H.pipe(0);
    let n = 0;
    for (; n < 256 * MiB && !p.hs.closeInfo; n += 60_000) { p.hs.send(new Uint8Array(60_000)); if (p.hs.ws.bufferedAmount > 2 * MiB) await sleep(2); if (n % (6 * MiB) < 60_000) await sleep(1); }
    ok((await p.hs.closed).code === 4413 && n > D.bufferedBytes && n < 64 * MiB, "a host that goes on sending to one: ended at bufferedBytes", n);
    p.c.end(); H.h.c.close();
  })(),
  (async () => {
    // (two that read nothing and a third with less: together over the host's limit)
    const L = relay({ stalledMs: 60_000, bufferedBytesPerId: 24 * MiB }), H = await hostAt(L), G = await hostAt(L);
    const a = await H.pipe(0), b = await H.pipe(0), q = await H.fast(), g = await G.pipe(0);
    send(g.hs, 14 * MiB);
    send(a.hs, 18 * MiB); await sleep(700);
    ok(!a.hs.closeInfo && !g.hs.closeInfo, "one pipe under the host's limit, and another host's: both stay", [a.hs.closeInfo, g.hs.closeInfo]);
    send(b.hs, 16 * MiB);
    ok((await a.hs.closed).code === 4413, "over the host's limit: the pipe with the most waiting ends", a.hs.closeInfo);
    q.hs.send(new Uint8Array(10));
    ok((await q.c.next())?.length === 10 && !b.hs.closeInfo && !g.hs.closeInfo, "…only that one: this host's others and another host's go on", [b.hs.closeInfo, g.hs.closeInfo]);
    for (const x of [a, b, g]) x.c.end(); q.c.close(); H.h.c.close(); G.h.c.close();
  })(),
]);
for (const r of relays) await r.stop?.();
done();
