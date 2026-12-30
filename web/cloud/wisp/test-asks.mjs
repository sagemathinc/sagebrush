// ci: web-sync.11 order=73
// The relay and its ledger together (asks.mjs, ledger.mjs, server.mjs): two relays and one ledger on this machine.  The limits
// hold over both; no byte is lost, doubled or moved too early while the ledger is slow, away or at midnight; and the host list
// and the off switch work without it.
//   node web/cloud/wisp/test-asks.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { asker } from "./asks.mjs";
import { ledger } from "./ledger.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// (ws: this folder's own when installed, else the site's, which CI installs)
const wsDir = (() => {
  for (const at of [join(here, "package.json"), join(here, "../site/package.json")])
    try { return dirname(createRequire(at).resolve("ws/package.json")); } catch {}
  throw new Error("ws isn't installed: npm ci --ignore-scripts, here or in web/cloud/site");
})();
const WS = createRequire(import.meta.url)(wsDir);
let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20_000) => { const t = Date.now(); while (!(await f()) && Date.now() - t < ms) await sleep(5); return !!(await f()); };

const dir = mkdtempSync(join(tmpdir(), "relay-asks-")), children = [], servers = [];
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));
const KEY = randomBytes(32), ORIGIN = "https://test.page";
const listen = async (s) => { servers.push(s); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s.address().port; };

// (the bytes everybody sends and expects: the byte at i says where it is, so one lost, doubled or out of order shows)
const PATTERN = Buffer.alloc(251 * 40_000, Buffer.from(Array.from({ length: 251 }, (_, i) => i)));
/** packets in one write, so that the relay reads them together */
const packet = (type, id, payload = Buffer.alloc(0)) => { const m = Buffer.alloc(5 + payload.length); m[0] = type; m.writeUInt32LE(id, 1); payload.copy(m, 5); return m; };
const together = (c, ...ms) => { c.ws._socket.cork(); for (const m of ms) c.ws.send(m); c.ws._socket.uncork(); };
/** a host: it sends `size` bytes and closes; or keeps what it is sent */
const hosts = { got: [] };
const source = (size) => listen(net.createServer((k) => { k.on("error", () => {}); k.end(PATTERN.subarray(0, size)); }));
const keeper = () => listen(net.createServer((k) => { const mine = { bytes: [], get all() { return Buffer.concat(this.bytes); } }; hosts.got.push(mine); k.on("error", () => {}); k.on("data", (b) => mine.bytes.push(b)); k.on("close", () => { mine.closed = true; }); }));

/** a ledger that can be away, slow, or at a time of its own */
async function book(limits = {}) {
  const db = new DatabaseSync(":memory:");
  const b = { away: false, slowMs: 0, at: null, asked: 0 };
  b.now = () => b.at ?? Date.now();
  b.l = ledger({ sql: (q, ...v) => db.prepare(q).all(...v).map((r) => ({ ...r })), now: b.now,
    atomic: (f) => { db.exec("BEGIN"); try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } },
    limits: { connections: 20, perAccount: 3, perShare: 2, shares: 4, bytesPerAccount: 2 ** 40, bytesPerDay: 2 ** 41, portion: 100_000, leaseMs: 5000, ...limits } });
  b.url = "http://127.0.0.1:" + await listen(http.createServer(async (q, a) => {
    let text = ""; for await (const c of q) text += c;
    b.asked++;
    if (b.away) return a.writeHead(503).end();
    const r = b.l.tell(JSON.parse(text));
    if (b.slowMs) await sleep(b.slowMs);
    a.writeHead(r ? 200 : 400).end(JSON.stringify(r));
  }));
  return b;
}
let relays = 0;
async function relay(b, allow, settings = {}) {
  const env = Object.fromEntries(["PATH", "HOME", "TMPDIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const c = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { ...env, PORT: "0", ...(settings.ACCOUNTS_FILE ? {} : { ACCOUNTS: "any" }), RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN,
    ALLOW_EXTRA: JSON.stringify(allow), TEST_RESOLVE: JSON.stringify(Object.fromEntries(Object.keys(allow).map((h) => [h, "127.0.0.1"]))),
    TEST_LEDGER: JSON.stringify({ url: b.url, relay: "r" + ++relays, times: { everyMs: 500, awayMs: 50, gapMs: 5 } }), ...settings } });
  const r = { logs: "", child: c };
  children.push(c);
  for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (r.logs += x));
  await until(() => r.logs.includes('"listening"') || c.exitCode !== null);
  r.url = `ws://127.0.0.1:${/"listening":(\d+)/.exec(r.logs)?.[1]}/`;
  return r;
}
const mint = (acct) => { const m = `${acct}.${Math.floor(Date.now() / 1000) + 600}`; return m + "." + createHmac("sha256", KEY).update(m).digest("base64url"); };
/** a client: {status} when refused, else its streams */
function dial(r, acct = "ann") {
  return new Promise((res) => {
    const ws = new WS(r.url, ["sagebrush-wisp.v1", "t." + mint(acct)], { origin: ORIGIN });
    const c = { ws, status: 101, closed: null, got: new Map(), ends: new Map(), credit: new Map() };
    c.bytes = (id) => Buffer.concat(c.got.get(id) ?? []);
    c.size = (id) => (c.got.get(id) ?? []).reduce((n, b) => n + b.length, 0);
    c.connect = (id, host, port) => { const h = Buffer.from(host), m = Buffer.alloc(8 + h.length); m[0] = 1; m.writeUInt32LE(id, 1); m[5] = 1; m.writeUInt16LE(port, 6); h.copy(m, 8); c.credit.set(id, 8); ws.send(m); };
    c.send = async (id, b) => { for (let i = 0; i < b.length; i += 50_000) { await until(() => c.credit.get(id) > 0 || c.closed); if (c.closed) return; c.credit.set(id, c.credit.get(id) - 1); const p = b.subarray(i, i + 50_000), m = Buffer.alloc(5 + p.length); m[0] = 2; m.writeUInt32LE(id, 1); p.copy(m, 5); ws.send(m); } };
    ws.on("message", (m) => { const id = m.readUInt32LE(1); if (m[0] === 2) (c.got.get(id) ?? c.got.set(id, []).get(id)).push(m.subarray(5)); else if (m[0] === 4) c.ends.set(id, m[5]); else if (m[0] === 3) c.credit.set(id, m.readUInt32LE(5)); });
    ws.on("unexpected-response", (_, a) => { a.resume(); ws.terminate(); res({ status: a.statusCode, why: a.statusMessage }); });
    ws.on("error", () => {});
    ws.on("close", (code) => { c.closed = code; });
    ws.on("open", () => res(c));
  });
}
const wants = (n) => PATTERN.subarray(0, n);

// (each part has its own ledger and relays, so they run beside each other)
const parts = {
  async limits() {
    const b = await book({ perAccount: 2 }), port = await source(1000), allow = { "h.test": [port] }, [r1, r2] = await Promise.all([relay(b, allow), relay(b, allow)]);
    const a = await dial(r1), c = await dial(r2), d = await dial(r1);
    same([a.status, c.status, d.status, d.why], [101, 101, 429, "connections"], "1a two connections for an account, in whichever relay, and no third");
    same((await dial(r2, "bob")).status, 101, "1a ...another account's comes in");
    a.ws.close();
    await until(() => b.l.look().connections === 2);
    same((await dial(r2)).status, 101, "1b one has closed: its place is free, in the other relay too");
  },
  async bytes() {
    const b = await book({ bytesPerAccount: 1_000_000 }), port = await source(3_000_000), allow = { "h.test": [port] }, [r1, r2] = await Promise.all([relay(b, allow), relay(b, allow)]);
    const [a, c] = await Promise.all([dial(r1), dial(r2)]);
    a.connect(1, "h.test", port); c.connect(1, "h.test", port);
    ok(await until(() => a.closed && c.closed, 8000), "2a the day is used up: both connections end", [a.closed, c.closed]);
    same(a.size(1) + c.size(1), 1_000_000, "2a an account's day, through two relays: to the byte");
    ok(a.bytes(1).equals(wants(a.size(1))) && c.bytes(1).equals(wants(c.size(1))), "2a ...each in order");
    same(b.l.look().bytes, 1_000_000, "2a ...and the ledger's count is what was moved");
    same((await dial(r1)).why, "daily bytes", "2b nothing more today");
  },
  async whole() {
    const b = await book({ portion: 70_000 }); b.slowMs = 20;
    const size = 900_000, port = await source(size), up = await keeper(), r = await relay(b, { "h.test": [port], "k.test": [up] });
    const c = await dial(r), ids = [1, 2, 3];
    for (const id of ids) c.connect(id, "h.test", port);
    c.connect(9, "k.test", up);
    await c.send(9, wants(size));
    await until(() => ids.every((id) => c.ends.has(id)) && (hosts.got.at(-1)?.all.length ?? 0) >= size);
    same(ids.map((id) => c.bytes(id).equals(wants(size))), [true, true, true], "3a a slow ledger and small portions: three downloads arrive whole, though their hosts closed long before");
    ok(hosts.got.some((g) => g.all.equals(wants(size))), "3b ...and an upload beside them", hosts.got.map((g) => g.all.length));
    same(c.closed, null, "3b ...and the connection is still open");
  },
  async short() {
    const b = await book({ portion: 10_000 }); b.slowMs = 100;
    const port = await source(35_000), r = await relay(b, { "h.test": [port] }), c = await dial(r);
    c.connect(1, "h.test", port); c.connect(2, "h.test", port);
    await until(() => c.ends.has(1) && c.ends.has(2));
    same([1, 2].map((id) => c.bytes(id).equals(wants(35_000))), [true, true], "3c a short answer whose host has closed while it waits for the ledger: whole, and then its end");
    same([c.ends.get(1), c.closed], [2, null], "3c ...an ordinary end");
  },
  async leaving() {
    const b = await book({ portion: 3 }), port = await keeper(), mine = hosts.got, r = await relay(b, { "k.test": [port] }), c = await dial(r);
    const say = async (text) => { await until(() => mine.some((g) => g.all.toString() === text), 8000); return mine.find((g) => g.all.toString().startsWith(text.slice(0, 1))); };
    c.connect(1, "k.test", port);
    c.ws.send(packet(2, 1, Buffer.from("+"))); await say("+");
    b.slowMs = 50;
    // (DATA and CLOSE at once, and the number given to another stream at once)
    const host = Buffer.from("k.test"), dialAgain = Buffer.concat([Buffer.from([1, 0, 0]), host]); dialAgain.writeUInt16LE(port, 1);
    together(c, packet(2, 1, Buffer.from("abcdefghi")), packet(4, 1, Buffer.from([2])), packet(1, 1, dialAgain), packet(2, 1, Buffer.from("-xyz-")));
    const first = await say("+abcdefghi"), second = await say("-xyz-");
    same([first?.all.toString(), second?.all.toString()], ["+abcdefghi", "-xyz-"], "3d an upload and its stream's end in one go: the host gets all of it, and the stream that takes its number its own");
    ok(await until(() => first.closed, 8000), "3d ...and then the host's connection is closed");
    same([second.closed, c.closed], [undefined, null], "3d ...and not the other's");
  },
  async hostEndsFirst() {
    // (a host that ends its own side after the first bytes, and goes on reading, while the rest of the upload waits for the ledger)
    const got = []; let over = 0;
    const half = await listen(net.createServer({ allowHalfOpen: true }, (k) => { const mine = { n: 0, how: null }; got.push(mine); k.on("error", (e) => { mine.how = e.code; over++; }); k.on("data", (d) => { if (!mine.n) k.end(); mine.n += d.length; }); k.on("end", () => { mine.how = "end"; over++; }); }));
    const b = await book({ portion: 15_000 }), r = await relay(b, { "k.test": [half] }); b.slowMs = 100;
    const [c, d] = await Promise.all([dial(r), dial(r, "bob")]);
    for (const x of [c, d]) { x.connect(1, "k.test", half); await until(() => x.credit.get(1) === 8); }
    together(c, packet(2, 1, Buffer.from(wants(60_000))), packet(4, 1, Buffer.from([2])));
    together(d, packet(2, 1, Buffer.from(wants(60_000))));
    await until(() => over === 2, 8000);
    same(got, [{ n: 60_000, how: "end" }, { n: 60_000, how: "end" }], "3g a host that ends its own side while an upload waits for the ledger: it gets all of it and then the end, with the stream closed by its client and without");
    ok(await until(() => d.ends.has(1), 8000), "3g ...and that stream has ended for the client too", [...d.ends]);
    // (and when the ledger says no to the rest)
    const small = await book({ portion: 15_000, bytesPerAccount: 15_000 }); small.slowMs = 100;
    const e = await dial(await relay(small, { "k.test": [half] })); e.connect(1, "k.test", half); await until(() => e.credit.get(1) === 8);
    e.ws.send(packet(2, 1, Buffer.from(wants(60_000)))); await until(() => over === 3, 8000);
    same([got[2], !!(await until(() => e.closed, 8000))], [{ n: 15_000, how: "ECONNRESET" }, true], "3g ...the ledger says no to the rest: a reset, not an end");
    // (and with the ledger away: the client goes, and nothing of it is left)
    b.away = true; c.connect(2, "k.test", half); await until(() => got.length === 4 || c.closed);
    c.ws.send(packet(2, 2, Buffer.from(wants(60_000)))); await until(() => got[3]?.n > 0, 3000); await sleep(200); c.ws.terminate();
    ok(await until(() => over === 4, 8000) && got[3].how !== "end", "3g ...with the ledger away: the host's connection ends when the client has gone, by a reset", got[3]);
  },
  async readyOrFull() {
    const full = await book({ connections: 2, perShare: 1, shares: 1 }), day = await book({ bytesPerDay: 100_000, bytesPerAccount: 100_000 }), port = await source(300_000), allow = { "h.test": [port] };
    const [r, s] = await Promise.all([relay(full, allow, { TEST_ASKED_MS: "1500" }), relay(day, allow)]), ready = async (x, why) => {
      const q = await fetch(x.url.replace("ws:", "http:") + "ready"), said = `${q.status} ${(await q.text()).trim()}`, logged = () => [...x.logs.matchAll(/"ready":"([^"]*)"/g)].at(-1)?.[1];
      if (why) await until(() => logged() === why, 5000);
      return why ? `${said}, logged: ${logged()}` : said;
    };
    const a = await dial(r); await dial(r, "eve");
    same([await ready(r), (await dial(r, "bob")).status, await ready(r, "full")], ["200 ok", 503, "503 not ready, logged: full"], "3h the ledger has no place left for anybody: /ready is 503 and the log says why, once somebody was refused for it");
    a.ws.close(); await until(() => full.l.look().connections === 1);
    same([(await dial(r, "bob")).status, await ready(r)], [101, "200 ok"], "3h ...and that it is over, once somebody got in");
    same([(await dial(r, "cat")).status, await ready(r)], [503, "503 not ready"], "3h ...full again");
    ok(await until(async () => (await ready(r)) === "200 ok", 8000), "3h ...and after a while /ready is 200 though nobody came, so that somebody is sent here again");
    const c = await dial(s); c.connect(1, "h.test", port); await until(() => c.closed);
    same(await ready(s, "daily bytes of all accounts"), "503 not ready, logged: daily bytes of all accounts", "3h the day's bytes are used up, for everybody");
    const own = await relay(await book({ perAccount: 1, perShare: 1 }), allow); await dial(own);
    same([(await dial(own)).status, await ready(own)], [429, "200 ok"], "3h an account's own limit says nothing of the relay");
  },
  async setBack() {
    const b = await book(), port = await source(300_000), name = "r" + (relays + 1);
    // (the ledger knows a start of this name in an hour: the clock was set back since)
    b.l.tell({ relay: name, boot: Date.now() + 3600_000, n: 1, hold: [] });
    const r = await relay(b, { "h.test": [port] }), c = await dial(r);
    same(c.status, 101, "3f a relay whose clock was set back at a restart lets people in at once, under a new name");
    c.connect?.(1, "h.test", port);
    await until(() => c.ends.has(1), 8000);
    ok(c.bytes(1).equals(wants(300_000)), "3f ...and works");
    same(r.logs.split("a new name").length, 2, "3f ...which it takes once");
  },
  async empty() {
    const b = await book(), port = await keeper(), allow = { "k.test": [port] };
    for (const r of await Promise.all([relay(b, allow), relay(b, allow, { TEST_LEDGER: "null" })])) {
      const c = await dial(r); let credits = 0;
      c.ws.on("message", (m) => { if (m[0] === 3) credits++; });
      c.connect(1, "k.test", port);
      await until(() => c.credit.get(1) === 8 && credits > 0);
      credits = 0;
      for (let i = 0; i < 8; i++) c.ws.send(packet(2, 1));
      ok(await until(() => credits > 0, 8000), "3e eight empty packets spend credit, and get new, with a ledger and without");
    }
  },
  async away() {
    const b = await book(), port = await source(1_000_000), small = await source(500), file = join(dir, "accounts"), hostsFile = { "h.test": [port], "small.test": [small] };
    writeFileSync(file, "ann\nbob\ncat\n");
    const r = await relay(b, hostsFile, { ACCOUNTS_FILE: file });
    const [a, bob, cat] = [await dial(r), await dial(r, "bob"), await dial(r, "cat")];
    b.away = true;
    a.connect(1, "h.test", port);
    await until(() => a.size(1) >= 100_000); await sleep(200);
    same([a.size(1), a.closed], [100_000, null], "4a the ledger is away: an open connection moves what it may, not a byte more, and stays open");
    same((await dial(r)).why, "no answer from the ledger", "4b ...nobody new comes in");
    bob.connect(1, "small.test", small); bob.connect(2, "other.test", 443); bob.connect(3, "small.test", small + 1);
    await until(() => bob.ends.size === 3);
    same([bob.size(1), bob.ends.get(2), bob.ends.get(3)], [500, 0x48, 0x48], "4c ...the host list holds: a listed host answers, one that isn't, or another port, is refused");
    writeFileSync(file, "ann\nbob\n");
    await until(() => cat.closed);
    same([cat.closed, (await dial(r, "cat")).ws && a.closed], [4403, null], "4d ...an account switched off: its connection ends, the others don't");
    const again = await dial(r, "cat"); await until(() => again.closed);
    same(again.closed, 4403, "4d ...and it is told so when it dials again");
    b.away = false;
    await until(() => a.ends.has(1));
    ok(a.bytes(1).equals(wants(1_000_000)), "4e the ledger is back: the download goes on and arrives whole", a.size(1));
    b.away = true;
    a.connect(2, "h.test", port);
    let size = -1; while (size !== a.size(2)) { size = a.size(2); await sleep(150); }
    writeFileSync(file, "");
    await until(() => a.closed && bob.closed);
    same([a.closed, bob.closed], [4403, 4403], "4f everybody off while the ledger is away: one that waits for it ends too");
  },
  async midnight() {
    const b = await book({ portion: 300_000, bytesPerAccount: 500_000 }), port = await source(100_000), r = await relay(b, { "h.test": [port] });
    // (the ledger's clock stands still one second before midnight: every answer is good for one more second)
    const midnight = Date.UTC(2027, 0, 6);
    b.at = midnight - 1000;
    const a = await dial(r);
    a.connect(1, "h.test", port);
    await until(() => a.ends.has(1));
    same([a.size(1), b.l.look().day], [100_000, "2027-01-05"], "5a before midnight");
    b.away = true;
    const asked = b.asked;
    await until(() => b.asked > asked); await sleep(1100);
    b.at = midnight;
    a.connect(2, "h.test", port);
    await sleep(300);
    same([a.size(2), a.closed], [0, null], "5b midnight with the ledger away: what was left of the day moves nothing, and the connection waits");
    b.away = false;
    await until(() => a.ends.has(2));
    same([a.size(2), a.closed], [100_000, null], "5c ...it goes on when the ledger answers");
    await until(() => b.l.look().bytes === 100_000);
    same([b.l.look().bytes, b.l.look().day], [100_000, "2027-01-06"], "5c ...and only that counts for the new day");
  },
  async stopping() {
    const b = await book(), r = await relay(b, {});
    const a = await dial(r);
    same(b.l.look().connections, 1, "6a one place");
    a.ws.close();
    await until(() => b.l.look().connections === 0);
    const quiet = b.asked; await sleep(1200);
    same(b.asked, quiet, "6a a relay that holds nothing asks nothing");
    await dial(r);
    await sleep(700);
    ok(b.asked >= quiet + 2, "6a ...and one that holds something says so again and again");
    r.child.kill("SIGTERM");
    await until(() => r.child.exitCode !== null);
    same(b.l.look().connections, 0, "6a a relay that stops gives its places back");
    const c = await relay(b, {}, { RELAY_TEST: "0", PRODUCTION: "1" });
    ok(c.child.exitCode && c.logs.includes("TEST_LEDGER"), "6b production doesn't start with a test's ledger", c.logs.slice(0, 200));
  },
};
// (the relay's side alone, with a ledger that takes its time)
parts.manyEnds = async () => {
  const sizes = [], ended = new Set();
  let places = 0;
  const a = asker({ relay: "r", place: () => "p" + places++, gapMs: 1, tell: async (m) => {
    sizes.push(m.end.length); for (const e of m.end) ended.add(e.place);
    return { ms: 1e6, hold: Object.fromEntries(m.hold.map((p) => [p.place, { may: 100 }])) };
  } });
  const all = await Promise.all(Array.from({ length: 2500 }, () => a.open("ann")));
  for (const h of all) h.close();
  await until(() => ended.size === 2500);
  same([ended.size, Math.max(...sizes)], [2500, 1000], "7a 2,500 connections that end at once: at most 1,000 in one message, and all are told");
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of the relay with its ledger passed`);
process.exit(failures ? 1 : 0);
