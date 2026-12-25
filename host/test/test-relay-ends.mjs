// The two ends of a relay's pipe, and what each says it has read (src/relay/paced.ts): the rule by itself; then this
// host's transport and the page's own client over the real relay, one of them on a slow line: what one sends keeps to the
// relay's window, so a message far larger than the relay would hold gets across whole; and a relay from before the marks.
// ci: checks.1 order=95 runner=bun
//   bun host/test/test-relay-ends.mjs
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { DEFAULTS } from "../src/defaults.ts";
import { startRelay } from "../src/relay/relay.ts";
import { paced } from "../src/relay/paced.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { deviceKey } from "../../web/workspace/hostlink/device-key.ts";
import { connectHost, hello } from "../../web/workspace/hostlink/host-client.ts";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { watchdog } from "./relay-kit.mjs";

const { ok: say, done } = check("relay-ends"), ok = watchdog(say);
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
  const q = paced((m) => got.push(m[0]), () => {}); q.heard(read(0, 1));
  for (let i = 0; i < 1000; i++) q.send(new Uint8Array(1).fill(i % 251));
  for (let i = 1; i < 1000; i++) q.heard(read(i, 1));
  ok(took() === Array.from({ length: 1000 }, (_, i) => i % 251).join(), "a thousand that waited: each once, in order");
}

// ---- a line of `rate` bytes a second, one way or both, in front of `port`
const lines = [];
async function line(port, { down = 0, up = 0 }) {
  const S = createServer((a) => {
    const b = connect(port, "127.0.0.1");
    const pass = (from, to, rate) => {
      from.on("error", () => {}); from.on("close", () => to.destroy());
      let owed = 0;
      from.on("data", (x) => { to.write(x); if (rate && (owed -= x.length) <= 0) from.pause(); });
      const t = rate && setInterval(() => { if (from.destroyed) clearInterval(t); owed = Math.min(owed + rate / 50, rate / 10); if (owed > 0) from.resume(); }, 20);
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
async function ends(hostUrl, pageUrl, name) {
  const verbs = new VerbTable();
  verbs.register({ name: "chat.give", params: (r) => r, handler: (p) => ({ text: text(p.n) }) });
  verbs.register({ name: "chat.take", params: (r) => r, handler: (p) => ({ sum: sum(p.text) }) });
  const H = startTransport({ stateDir: join(tempHome(), "state"), verbs, host: { name }, relay: { url: hostUrl }, log: () => {} });
  if (!await until(() => H.link.up, 10_000)) throw new Error("the host isn't at the relay");
  const q = new URLSearchParams(H.pairing().query);
  const r = await connectHost({ host: q.get("host"), key: q.get("key"), way: { relay: pageUrl } }, { device: await deviceKey(memStore()) });
  if (!r.client) throw new Error(JSON.stringify(r.failed));
  const h = await hello(r.client, { code: q.get("pair"), name: "a page" });
  if (!h.result) throw new Error(JSON.stringify(h));
  return { H, c: r.client, end: () => { r.client.close(); H.stop?.(); } };
}
// (a relay that holds far less for one reader than the message is long)
const limits = { stalledMs: 1500, bufferedBytes: 3 * MiB };
const most = (R) => { let m = 0; const t = setInterval(() => { m = Math.max(m, R.stats().waiting); }, 10); return () => { clearInterval(t); return m; }; };

await Promise.all([
  (async () => {
    const rp = await freePort(), R = startRelay({ origin: `ws://127.0.0.1:${rp}`, port: rp, admit: () => ({ account: "a" }), limits });
    const E = await ends(`ws://127.0.0.1:${rp}`, `ws://127.0.0.1:${await line(rp, { down: 6 * MiB })}`, "down"), held = most(R);
    const n = 15 * MiB, r = await E.c.call("chat.give", { n }, 60_000), m = held();
    ok(r.result && sum(r.result.text) === sum(text(n)), "one answer of 15 MiB to a page on a slow line: whole, though the relay holds 3 MiB at most", r.error ?? r.closed ?? r.timeout);
    ok(m <= window + 65_536, "…and never had more than the window there", m);
    ok((await E.c.call("chat.take", { text: "x" }, 10_000)).result?.sum === sum("x"), "…and the connection goes on");
    E.end(); await R.stop?.();
  })(),
  (async () => {
    const rp = await freePort(), slow = await line(rp, { down: 3 * MiB });
    const R = startRelay({ origin: `ws://127.0.0.1:${slow}`, port: rp, admit: () => ({ account: "a" }), limits });
    const E = await ends(`ws://127.0.0.1:${slow}`, `ws://127.0.0.1:${rp}`, "up"), held = most(R);
    const s = text(12 * MiB); let quiet = 0;
    const t = setInterval(() => { quiet = Math.max(quiet, E.c.silent()); }, 20);
    const r = await E.c.call("chat.take", { text: s }, 60_000), m = held(); clearInterval(t);
    ok(r.result?.sum === sum(s), "one call of 12 MiB to a host on a slow line: whole", r.error ?? r.closed ?? r.timeout);
    ok(m <= window + 65_536, "…and never had more than the window there", m);
    ok(quiet < 2000, "…the page hears from the host all the while: how much it has read", Math.round(quiet));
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
    const h = r.client && await hello(r.client, { code: q.get("pair") }), g = h?.result && await r.client.call("chat.give", { n: 5 * MiB }, 10_000);
    ok(g?.result && sum(g.result.text) === sum(text(5 * MiB)), "a relay from before the marks: as ever, a message larger than a window too", [r.failed, h, old.said]);
    ok(old.said.length === 2 && old.said.every((x) => x.reads === 1) && old.said.some((x) => x.t === "connect") && old.said.some((x) => x.t === "accept"), "…both ends had said that they take part", old.said);
    r.client?.close(); H.stop?.(); S.stop(true);
  })(),
]);
for (const S of lines) S.close();
done();
