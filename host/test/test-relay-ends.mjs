// The two ends of a relay's pipe, and what each says it has read (src/relay/paced.ts): the rule by itself; then this
// host's transport and the page's own client over the real relay, one of them on a slow line: what one sends keeps to the
// relay's window, so a message far larger than the relay would hold gets across whole; and a relay from before the marks.
// ci: checks.1 order=95 runner=bun
//   bun host/test/test-relay-ends.mjs
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { DEFAULTS } from "../src/defaults.ts";
import { startRelay } from "../src/relay/relay.ts";
import { paced, QUIET_MS } from "../src/relay/paced.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { deviceKey } from "../../web/workspace/hostlink/device-key.ts";
import { b64u, connectHost, hello } from "../../web/workspace/hostlink/host-client.ts";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { watchdog } from "./relay-kit.mjs";

const { ok: say, done } = check("relay-ends"), ok = watchdog(say);
// (the connections a sign-out would end, web/workspace/hostlink/sign-out.ts)
const links = () => globalThis[Symbol.for("sagebrush.hostLinks")].open;
const MiB = 2 ** 20, window = DEFAULTS.relay.windowBytes, read = (n, max) => JSON.stringify({ t: "read", n, max });

// ---- the rule
{
  const got = []; let much = 0;
  const p = paced((m) => got.push(typeof m === "string" ? m : m.length), () => much++, 1000), piece = (n) => p.send(new Uint8Array(n)), took = () => got.splice(0).join();
  piece(400); piece(500);
  ok(took() === "400,500" && p.waits === 0, "no word from the relay (one from before the marks): all goes at once");
  ok(p.heard(read(0, 1000)) === true && p.heard(read(400, 1000)) === "on", "told what's read: whether it's more than before");
  piece(400); piece(300); piece(200);
  ok(took() === "400,300" && p.waits === 200, "it sends while less than the window is on its way, the rest waits", p.waits);
  const mark = JSON.stringify({ t: "mark", v: "abc" });
  ok(p.heard(mark) === true && took() === mark && p.waits === 200, "a mark goes straight back, before what waits");
  ok(p.heard(read(500, 1000)) === "on" && took() === "" && p.heard(read(900, 1000)) === "on" && took() === "200" && p.waits === 0, "more read: the rest goes, in order");
  ok(p.heard(read(900, 1)) === true && p.heard(read(900, 5000)) === true, "the newest window holds");
  const bad = [read(899, 1000), read(1801, 1000), read(900, 0), read(900.5, 1000), read("900", 1000), "", "null", "[]", "{}", "mark", `{"t":"open"}`, `{"t":"mark","v":"${"x".repeat(300)}"}`];
  ok(bad.every((t) => p.heard(t) === false) && took() === "", "what the relay wouldn't say isn't its word: less read than before, more than was sent, no window, no such text, a long one", bad.filter((t) => p.heard(t)));
  p.heard(read(1800, 100)); piece(100); piece(600); piece(400);
  ok(took() === "100" && p.waits === 1000 && !much, "as much as may wait");
  piece(1); piece(1);
  ok(much === 1 && p.waits === 0 && p.heard(read(1900, 100)) === "on" && took() === "", "more: given up, said once, and nothing more goes");
  // (the window gets smaller, below what is on the way, and larger again)
  const s = paced((m) => got.push(m.length), () => much++, 10_000), put = (...ns) => { for (const n of ns) s.send(new Uint8Array(n)); };
  s.heard(read(0, 1000)); put(600, 500, 90, 80, 70, 60); took();
  ok(s.heard(read(0, 100)) === true && took() === "" && s.waits === 300, "a window smaller than what is on the way: nothing goes, nothing is lost, and it's no sign that more was read", s.waits);
  ok(s.heard(read(600, 100)) === "on" && took() === "", "…nor while more than it is still on the way");
  ok(s.heard(read(1050, 100)) === "on" && took() === "90", "…less than it: the next goes");
  ok(s.heard(read(1050, 250)) === true && took() === "80,70", "a larger one, nothing more read: on it goes");
  ok(s.heard(read(1100, 1)) === "on" && took() === "" && s.heard(read(1340, 1)) === "on" && took() === "60" && s.waits === 0, "the smallest one there is: one piece at a time, never stuck", s.waits);
  // (every order of smaller and larger ones, with what was read before each)
  let seed = 7; const any = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const u = []; let out = 0, seen = 0, over = 0, w = 0;
  const z = paced((m) => { if (w && out - seen >= w) over++; u.push(m[0]); out += m.length; }, () => much++);
  z.heard(read(0, (w = 500)));
  for (let i = 0; i < 2000; i++) { z.send(new Uint8Array(1 + any(300)).fill(i % 251)); if (any(3)) { seen += any(out - seen + 1); w = 1 + any(700); z.heard(read(seen, w)); } }
  while (z.waits) { seen = out; const was = u.length; z.heard(read(seen, (w = 1 + any(50)))); if (u.length === was) break; }
  ok(u.join() === Array.from({ length: 2000 }, (_, i) => i % 251).join() && !over && much === 1, "windows that change at any moment: all of it goes, in order, and none past the window that holds", [u.length, over, much]);
  // (at the window exactly; and what an end still does when it's done with the pipe itself)
  const x = paced((m) => got.push(typeof m === "string" ? m : m.length), () => much++);
  x.heard(read(0, 1000)); for (const n of [600, 400, 90]) x.send(new Uint8Array(n));
  ok(took() === "600,400", "exactly the window on its way: nothing more goes");
  ok(x.heard(read(1, 1000)) === "on" && took() === "90" && x.waits === 0, "…one byte less: the next goes, whole, though it's past the window then");
  x.stop(); x.send(new Uint8Array(5));
  ok(x.heard(mark) === true && took() === mark, "done with the pipe: nothing more of its own goes, but a mark is answered, until the socket closes");
  // (closed while some waits: that goes first, then the close, once; or the close alone, when nothing more is read)
  {
    let shut = 0; const c = paced((m) => got.push(typeof m === "string" ? m : m.length), () => much++), was = much;
    c.heard(read(0, 100)); for (const n of [100, 60, 50]) c.send(new Uint8Array(n));
    c.finish(() => shut++, 60_000); c.send(new Uint8Array(7)); c.finish(() => (shut += 10));
    ok(took() === "100" && !shut && c.waits === 110, "closed while some waits: not yet, and nothing new is taken", [shut, c.waits]);
    c.heard(read(50, 100)); c.heard(read(100, 100)); c.heard(mark);
    ok(took() === `60,50,${mark}` && shut === 1 && much === was, "…it goes as room comes, and then the pipe is closed, once", [shut, much]);
    const d = paced((m) => got.push(m.length), () => {}); d.finish(() => (shut += 100)); d.finish(() => (shut += 100));
    ok(shut === 201, "nothing waits: closed at once", shut);
    const e = paced((m) => got.push(m.length), () => {}); e.heard(read(0, 10)); e.send(new Uint8Array(10)); e.send(new Uint8Array(20)); e.send(new Uint8Array(30)); took();
    const at = performance.now(); let after = 0; e.finish(() => (after = performance.now() - at), 200);
    setTimeout(() => e.heard(read(1, 10)), 120);
    await until(() => after, 3000);
    ok(after >= 300 && after < 1500 && took() === "20" && !e.waits, "the other end reads no more: closed after a while, counted from the last it read", after);
    const f = paced((m) => got.push(m.length), () => {}); f.heard(read(0, 1)); f.send(new Uint8Array(1)); f.send(new Uint8Array(2)); took(); f.finish(() => (shut = -1)); f.stop(); f.heard(read(1, 9));
    ok(shut !== -1 && took() === "", "…given up meanwhile: nothing goes, and no second close", shut);
  }
  const q = paced((m) => got.push(m[0]), () => {}); q.heard(read(0, 1));
  for (let i = 0; i < 1000; i++) q.send(new Uint8Array(1).fill(i % 251));
  for (let i = 1; i < 1000; i++) q.heard(read(i, 1));
  ok(took() === Array.from({ length: 1000 }, (_, i) => i % 251).join(), "a thousand that waited: each once, in order");
}

// ---- a line of `rate` bytes a second, one way or both, in front of `port` (an object with a rate: it can change)
const lines = [];
async function line(port, { down = 0, up = 0 }) {
  const S = createServer((a) => {
    const b = connect(port, "127.0.0.1");
    const pass = (from, to, rate) => {
      // (closed in order: what it still has goes on to the other side first)
      from.on("error", () => {}); from.on("close", (broken) => (broken ? to.destroy() : to.end()));
      let owed = 0, last = performance.now();
      from.on("data", (x) => { to.write(x); if (rate && (owed -= x.length) <= 0) from.pause(); });
      // (by the time that has passed: a busy machine comes here late)
      const t = rate && setInterval(() => { if (from.destroyed) clearInterval(t); const now = performance.now(), a = rate.rate ?? rate, more = (a * (now - last)) / 1000; last = now; owed = Math.min(owed + more, Math.max(more, a / 10)); if (owed > 0) from.resume(); }, 20);
    };
    pass(b, a, down); pass(a, b, up);
  });
  await new Promise((r) => S.listen(0, "127.0.0.1", r));
  lines.push(S);
  return S.address().port;
}
const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; };
const sum = (s) => { let h = 7; for (let i = 0; i < s.length; i += 997) h = (h * 31 + s.charCodeAt(i)) % 1e9; return `${s.length}:${h}`; };
const text = (n) => { let s = ""; for (let i = 0; s.length < n; i++) s += `${i} the line it is on, `; return s.slice(0, n); };

/** This host and the page's client at `relay`, each at its own address; paired. */
async function ends(hostUrl, pageUrl, name, WebSocketImpl) {
  const verbs = new VerbTable(), took = [];
  verbs.register({ name: "chat.give", params: (r) => r, handler: (p) => ({ text: text(p.n) }) });
  verbs.register({ name: "chat.take", params: (r) => r, handler: (p) => { took.push(sum(p.text)); return { sum: sum(p.text) }; } });
  const H = startTransport({ stateDir: join(tempHome(), "state"), verbs, host: { name }, relay: { url: hostUrl }, log: () => {} });
  if (!await until(() => H.link.up, 10_000)) throw new Error("the host isn't at the relay");
  const q = new URLSearchParams(H.pairing().query), device = await deviceKey(memStore());
  const r = await connectHost({ host: q.get("host"), key: q.get("key"), way: { relay: pageUrl } }, { device, WebSocketImpl });
  if (!r.client) throw new Error(JSON.stringify(r.failed));
  const h = await hello(r.client, { code: q.get("pair"), name: "a page" });
  if (!h.result) throw new Error(JSON.stringify(h));
  return { H, took, key: b64u(device.publicRaw), c: r.client, end: () => { r.client.close(); H.stop?.(); } };
}
// (a relay that holds far less for one reader than the message is long)
const limits = { stalledMs: 1500, bufferedBytes: 3 * MiB };
const most = (R) => { let m = 0; const t = setInterval(() => { m = Math.max(m, R.stats().waiting); }, 10); return () => { clearInterval(t); return m; }; };

/** A relay on a port of its own, and what goes before it on that port: `at(port)` is the relay's options. The port was free a
 *  moment ago; taken since by something else on this computer, another is tried. */
async function relayAt(at) {
  for (let i = 0; ; i++) {
    const rp = await freePort(), o = await at(rp);
    try { return { rp, R: startRelay({ port: rp, admit: () => ({ account: "a" }), ...o }) }; }
    catch (e) { if (e?.code !== "EADDRINUSE" || i > 8) throw e; }
  }
}

await Promise.all([
  (async () => {
    const { rp, R } = await relayAt((port) => ({ origin: `ws://127.0.0.1:${port}`, limits }));
    const E = await ends(`ws://127.0.0.1:${rp}`, `ws://127.0.0.1:${await line(rp, { down: 6 * MiB })}`, "down"), held = most(R);
    const n = 15 * MiB, r = await E.c.call("chat.give", { n }, 60_000), m = held();
    ok(r.result && sum(r.result.text) === sum(text(n)), "one answer of 15 MiB to a page on a slow line: whole, though the relay holds 3 MiB at most", r.error ?? r.closed ?? r.timeout);
    ok(m <= window + 65_536, "…and never had more than the window there", m);
    ok((await E.c.call("chat.take", { text: "x" }, 10_000)).result?.sum === sum("x"), "…and the connection goes on");
    E.end(); await R.stop?.();
  })(),
  (async () => {
    let slow; const { rp, R } = await relayAt(async (port) => ({ origin: `ws://127.0.0.1:${(slow = await line(port, { down: 3 * MiB }))}`, limits }));
    const E = await ends(`ws://127.0.0.1:${slow}`, `ws://127.0.0.1:${rp}`, "up"), held = most(R);
    const s = text(12 * MiB); let heard = 0, was = 0;
    const t = setInterval(() => { const q = E.c.silent(); if (q < was) heard++; was = q; }, 5);
    const r = await E.c.call("chat.take", { text: s }, 60_000), m = held(); clearInterval(t);
    ok(r.result?.sum === sum(s), "one call of 12 MiB to a host on a slow line: whole", r.error ?? r.closed ?? r.timeout);
    ok(m <= window + 65_536, "…and never had more than the window there", m);
    ok(heard > 3, "…the page hears from the host all the while: how much it has read", heard);
    E.end(); await R.stop?.();
  })(),
  (async () => {
    // (a relay from before the marks: it passes messages on, and reads neither field)
    const old = { said: [] };
    const S = Bun.serve({
      port: 0, hostname: "127.0.0.1",
      fetch: (req, s) => { const u = new URL(req.url); return s.upgrade(req, { data: { p: u.pathname, pipe: u.searchParams.get("pipe"), q: [] } }) ? undefined : new Response("no", { status: 400 }); },
      websocket: {
        open(ws) { if (ws.data.p === "/v1/host") { old.ctl = ws; ws.send(JSON.stringify({ t: "challenge", nonce: "n" })); } },
        message(ws, m) {
          const d = ws.data;
          if (d.p === "/v1/host") { ws.send(JSON.stringify({ t: "ok", id: old.id })); return; }
          if (!d.said) { d.said = JSON.parse(m); old.said.push(d.said); if (d.p === "/v1/connect") { old.wait = ws; old.ctl.send(JSON.stringify({ t: "open", pipe: "A".repeat(22) })); } else { d.to = old.wait; old.wait.data.to = ws; for (const x of old.wait.data.q) ws.send(x); } return; }
          if (d.to) d.to.send(m); else d.q.push(m.slice());
        },
        maxPayloadLength: 70_000,
      },
    });
    const url = `ws://127.0.0.1:${S.port}`, dir = tempHome();
    // (it says "ok" with the host's own id, which is in the address the host dials)
    const { loadKeys } = await import("../src/link/keys.ts");
    old.id = loadKeys(join(dir, "state"), () => {}).id;
    const verbs = new VerbTable(); verbs.register({ name: "chat.give", params: (r) => r, handler: (p) => ({ text: text(p.n) }) });
    const H = startTransport({ stateDir: join(dir, "state"), verbs, host: { name: "old" }, relay: { url }, log: () => {} });
    await until(() => H.link.up, 5000);
    const q = new URLSearchParams(H.pairing().query), r = await connectHost({ host: q.get("host"), key: q.get("key"), way: { relay: url } }, { device: await deviceKey(memStore()) });
    const h = r.client && await hello(r.client, { code: q.get("pair") }), g = h?.result && await r.client.call("chat.give", { n: 5 * MiB }, 60_000);
    ok(g?.result && sum(g.result.text) === sum(text(5 * MiB)), "a relay from before the marks: as ever, a message larger than a window too", [r.failed, h, old.said]);
    ok(old.said.length === 2 && old.said.every((x) => x.reads === 1) && old.said.some((x) => x.t === "connect") && old.said.some((x) => x.t === "accept"), "…both ends had said that they take part", old.said);
    r.client?.close(); H.stop?.(); S.stop(true);
  })(),
]);
// (one side closes while much of what it sent is still on its way to the other, whose line lets next to nothing through
//  until then. All of it on its way already, and, with the relay's own window, most of it still waiting at the sender)
for (const [windowBytes, how] of [[8 * MiB, ""], [window, ", most of it not sent yet"]]) await Promise.all([
  (async () => {
    const L = { windowBytes, stalledBytes: 64 << 10 }, n = 6 * MiB, down = { rate: 64 * MiB };
    const { rp, R } = await relayAt((port) => ({ origin: `ws://127.0.0.1:${port}`, limits: L })), slow = await line(rp, { down });
    let gone = false, after = 0;
    class Says extends WebSocket { send(m) { if (gone && typeof m === "string") after++; super.send(m); } }
    const E = await ends(`ws://127.0.0.1:${rp}`, `ws://127.0.0.1:${slow}`, "host closes", Says);
    down.rate = 1000;
    const given = E.c.call("chat.give", { n }, 30_000);
    // (its device is let go of once the host has answered)
    void E.c.call("device.remove", { key: E.key }, 30_000);
    // (closed as soon as all of it has gone to the relay: not yet, while some waits here)
    if (how) { await new Promise((r) => setTimeout(r, 700)); gone = E.H.connections() === 1; } else gone = await until(() => E.H.connections() === 0, 10_000, 5);
    down.rate = 64 * MiB;
    const r = await given, end = await E.c.closed;
    ok(gone && r.result && sum(r.result.text) === sum(text(n)) && end.code === 4403, `the host closes while the page, on a slow line, still reads${how}: it gets the whole answer, then the close`, [gone, r.closed, end]);
    ok(after > 0, "…for it goes on saying what it has read", after);
    E.end(); await R.stop?.();
  })(),
  (async () => {
    const L = { windowBytes, stalledBytes: 64 << 10 }, s = text(6 * MiB), down = { rate: 64 * MiB };
    let slow; const { rp, R } = await relayAt(async (port) => ({ origin: `ws://127.0.0.1:${(slow = await line(port, { down }))}`, limits: L }));
    const E = await ends(`ws://127.0.0.1:${slow}`, `ws://127.0.0.1:${rp}`, "page closes");
    down.rate = 1000;
    void E.c.call("chat.take", { text: s }, 30_000); E.c.close();
    await new Promise((r) => setTimeout(r, 500));
    const early = E.took.length; down.rate = 64 * MiB;
    ok(!early && await until(() => E.took.length, 10_000) && E.took[0] === sum(s) && await until(() => E.H.connections() === 0, 5000), `the page closes while the host, on a slow line, still reads${how}: it gets the whole call, then the close`, [early, E.took]);
    E.end(); await R.stop?.();
  })(),
]);
// (…and closed on a line that goes on, but so slowly that the words that more was read are over half a minute apart. The
//  relay's own limits here; the lines are fast again after a while, so that this ends)
{
  const L = DEFAULTS.relay, most = L.stalledMs + (L.windowBytes * 1000) / L.slowestBytesPerS, n = 6 * MiB;
  ok(QUIET_MS > most, "an end that closes waits longer than the relay gives the slowest reader", [QUIET_MS, most]);
  /** the two ends at a relay of their own, `which` of them on a line whose rate is told */
  const scene = async (which, name, f) => {
    const rate = { rate: 64 * MiB }; let fast, slow, host;
    const { R } = await relayAt(async (port) => { fast = `ws://127.0.0.1:${port}`; slow = `ws://127.0.0.1:${await line(port, { down: rate })}`; host = which === "host" ? slow : fast; return { origin: host }; });
    const E = await ends(host, which === "host" ? fast : slow, name);
    await f(E, async (bytes, ms) => { rate.rate = bytes; await new Promise((r) => setTimeout(r, ms)); rate.rate = 64 * MiB; });
    E.end(); await R.stop?.();
  };
  await Promise.all([
    scene("page", "host closes, very slow", async (E, slowly) => {
      const given = E.c.call("chat.give", { n }, 90_000), removed = E.c.call("device.remove", { key: E.key }, 90_000);
      await slowly(50_000, 38_000);
      const r = await given, end = await E.c.closed;
      ok(r.result && sum(r.result.text) === sum(text(n)) && (await removed).result && end.code === 4403, "the host closes on a very slow line: the page gets the whole answer and the next one, then the close", [r.closed, end]);
    }),
    scene("host", "page closes, very slow", async (E, slowly) => {
      const s = text(n), was = new Set(links());
      void E.c.call("chat.take", { text: s }, 90_000); E.c.close(); E.c.close();
      const mine = [...links()].filter((f) => !was.has(f));
      await slowly(50_000, 38_000);
      ok(await until(() => E.took.length, 10_000) && E.took.join() === sum(s), "the page closes on a very slow line, twice: the host gets the whole call, once", E.took);
      ok(mine.length === 1 && await until(() => !links().has(mine[0]), 5000), "…a sign-out would have ended it till then, once", mine.length);
    }),
    scene("host", "given up", async (E, slowly) => {
      void E.c.call("chat.take", { text: text(n) }, 90_000); E.c.close(4408, "it stopped answering");
      await slowly(1000, 500);
      ok(await until(() => E.H.connections() === 0, 10_000) && !E.took.length, "given up as frozen: what waited is dropped, and the call isn't done", E.took);
    }),
  ]);
}
for (const S of lines) S.close();
done();
