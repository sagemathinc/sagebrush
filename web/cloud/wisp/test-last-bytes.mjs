// ci: web-sync.11 order=79
// A client that closes a stream right after its last bytes: the host gets them all, however slowly it reads, and then the end;
// and where the relay has to give up, the host sees a reset, not an end.
//   node web/cloud/wisp/test-last-bytes.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30_000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(5); return !!f(); };

const dir = mkdtempSync(join(tmpdir(), "relay-last-")), children = [];
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) if (existsSync(join(here, f))) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));

const PACKET = 65_536, KEY = randomBytes(32), ORIGIN = "https://test.page";
/** a host: it says one byte, and reads when told; all: its connections, each {got, wrong, over: "end" or an error's name} */
async function host({ onConnect = () => {}, onEnd = (k) => k.end() } = {}) {
  const all = [];
  const s = net.createServer({ allowHalfOpen: true }, (k) => {
    const c = { k, got: 0, wrong: false, over: null, read() { k.on("data", c.take); }, take(b) { for (let i = 0; i < b.length; i += 997) if (b[i] !== Math.floor((c.got + i) / PACKET) % 251) c.wrong = true; c.got += b.length; } };
    all.push(c);
    k.on("end", () => { c.over ??= "end"; onEnd(k); }); k.on("error", (e) => (c.over ??= e.code)); k.on("close", () => (c.over ??= "close"));
    k.write("+"); onConnect(c);
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { all, port: s.address().port };
}
async function relay(port, env = {}) {
  const c = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN, MIB_PER_ACCOUNT_PER_DAY: "100000",
    TEST_RESOLVE: '{"h.test":"127.0.0.1"}', ALLOW_EXTRA: JSON.stringify({ "h.test": [port] }), ...env } });
  children.push(c); let logs = "";
  for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (logs += x));
  if (!(await until(() => logs.includes('"listening"')))) throw new Error("the relay didn't start: " + logs.slice(-500));
  const url = `ws://127.0.0.1:${/"listening":(\d+)/.exec(logs)[1]}/`;
  /** a client, or the status that refused it */
  return () => new Promise((done) => {
    const m = `ann.${Math.floor(Date.now() / 1000) + 600}`, ws = new WS(url, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", KEY).update(m).digest("base64url")], { origin: ORIGIN, perMessageDeflate: false });
    const credit = {}, said = {}, d = { ws, closed: false, ends: {} };
    ws.on("message", (b) => { const id = b.readUInt32LE(1); if (b[0] === 3 && id) credit[id] = (credit[id] ?? 8) + b.readUInt32LE(5); if (b[0] === 2) said[id] = (said[id] ?? 0) + b.length - 5; if (b[0] === 4) d.ends[id] = b[5]; });
    ws.on("close", () => (d.closed = true)); ws.on("error", () => {}); ws.on("unexpected-response", (_, r) => done(r.statusCode)); ws.on("open", () => done(d));
    d.connect = (id) => { const p = Buffer.alloc(14); p[0] = 1; p.writeUInt32LE(id, 1); p[5] = 1; p.writeUInt16LE(port, 6); p.write("h.test", 8); ws.send(p); };
    d.open = async (id) => { d.connect(id); await until(() => said[id]); };
    d.packet = (id, n) => { const p = Buffer.alloc(5 + PACKET, n % 251); p[0] = 2; p.writeUInt32LE(id, 1); ws.send(p); };
    /** as many packets as the credit lets through before the host reads; their number.  So the relay still has some of them */
    d.fill = async (id, most = Infinity) => { let n = 0; credit[id] ??= 8; while (n < most && await until(() => credit[id] > 0 || d.closed, 400) && !d.closed) { credit[id]--; d.packet(id, n++); } return n; };
    d.close = (id) => ws.send(Buffer.from([4, id, 0, 0, 0, 2]));
  });
}
const short = (idleMs, endMs = idleMs, gone = { idleMs, endMs }) => ({ TEST_LEAVING: JSON.stringify({ idleMs, endMs, gone }) });
const parts = {
  async late() {
    const h = await host(), c = await (await relay(h.port))();
    await c.open(1); const n = await c.fill(1); c.close(1);
    await sleep(300); h.all[0].read(); await until(() => h.all[0].over);
    ok(h.all[0].got === n * PACKET && h.all[0].over === "end" && !h.all[0].wrong && !c.closed, "1 a host that reads late gets all, and then the end", { of: n, got: h.all[0].got / PACKET, over: h.all[0].over });
  },
  async slow() {
    const h = await host(), c = await (await relay(h.port))();
    await c.open(1); const n = await c.fill(1); c.close(1);
    const x = h.all[0];
    while (!x.over) { const b = x.k.read(Math.min(x.k.readableLength || 1, PACKET)); if (b) x.take(b); await sleep(50); }
    ok(x.got === n * PACKET && x.over === "end" && !x.wrong, "2 a host that reads slowly gets all as well", { of: n, got: x.got / PACKET, over: x.over });
  },
  async never() {
    const h = await host(), c = await (await relay(h.port, short(300)))();
    await c.open(1); await c.fill(1); c.close(1);
    await sleep(1500); h.all[0].read(); await until(() => h.all[0].over);
    ok(h.all[0].over === "ECONNRESET", "3 a host that doesn't read at all is let go after a while, and sees a reset, not an end", { over: h.all[0].over });
  },
  async clientGone() {
    const h = await host(), dial = await relay(h.port, { CONNECTIONS_PER_ACCOUNT: "1" }), c = await dial();
    await c.open(1); const n = await c.fill(1); c.close(1); await sleep(50); c.ws.terminate(); await sleep(300);
    ok((await dial()) === 429, "4 the client goes as well: while its bytes wait, its place is taken");
    h.all[0].read(); await until(() => h.all[0].over);
    ok(h.all[0].got === n * PACKET && h.all[0].over === "end", "4 ...the host gets them all", { of: n, got: h.all[0].got / PACKET, over: h.all[0].over });
    let d; const t = Date.now(); while (typeof (d = await dial()) === "number" && Date.now() - t < 10_000) await sleep(20);
    ok(d.ws, "4 ...and then the place is free");
    // (nothing waits: free at once)
    await d.open(1); d.close(1); await sleep(50); d.ws.terminate(); await sleep(300);
    ok(typeof (await dial()) === "object", "4 a client that goes with nothing waiting: free at once");
  },
  async manyClosed() {
    const h = await host(), c = await (await relay(h.port))(), n = [];
    for (let id = 1; id <= 12; id++) { await c.open(id); n.push(await c.fill(id)); c.close(id); }
    ok(!c.closed, "5 twelve closed streams whose hosts don't read: the client isn't closed for it");
    for (const x of h.all) x.read();
    await until(() => h.all.every((x) => x.over));
    const reset = h.all.filter((x) => x.over === "ECONNRESET").length, whole = h.all.filter((x, i) => x.over === "end" && x.got === n[i] * PACKET).length;
    ok(reset > 0 && whole > 0 && reset + whole === 12 && h.all.at(-1).over === "end", "5 ...what waits for them is bounded: the oldest are reset, the others come whole, and none is cut without a word", { reset, whole, overs: h.all.map((x) => x.over) });
  },
  async download() {
    // (the client sent nothing at all)
    const block = Buffer.alloc(PACKET); let sent = 0;
    const endless = { onConnect: (x) => { const more = () => { while (!x.k.destroyed && x.k.write(block)) sent += PACKET; }; x.k.on("drain", more); more(); x.k.resume(); }, onEnd() {} };
    const h = await host(endless), c = await (await relay(h.port, short(1e6)))();
    await c.open(1); await sleep(200); const before = sent; c.close(1);
    ok(await until(() => h.all[0].k.destroyed, 5000) && sent - before < 64 << 20, "6 a download that is broken off: its host is cut off soon", { sent: sent - before });
    // (broken off right after something was sent: read on slowly, and not for ever)
    const g = await host(endless), d = await (await relay(g.port, short(1500)))();
    await d.open(1); await d.fill(1, 1); d.close(1); await sleep(300); const then = sent;
    ok(await until(() => g.all[0].k.destroyed, 10_000) && sent - then < 16 << 20, "6 ...and one broken off right after an upload is read on slowly, and then cut off", { sent: sent - then });
  },
  async answers() {
    // (hosts that write back at once and read late: 512 KiB, and one that never stops)
    for (const [what, many] of [["512 KiB", 8], ["without end", Infinity]]) {
      const block = Buffer.alloc(PACKET), h = await host(), c = await (await relay(h.port))();
      await c.open(1); const n = await c.fill(1), x = h.all[0]; c.close(1);
      let left = many; const more = () => { while (left > 0 && !x.k.destroyed && !x.over) { left--; if (!x.k.write(block)) break; } }; x.k.on("drain", more); more();
      await sleep(400); x.read(); await until(() => x.over);
      ok(x.got === n * PACKET && x.over === "end" && !x.wrong, `8 a host that writes back (${what}) while it still has to read: gets all`, { of: n, got: x.got / PACKET, over: x.over });
    }
  },
  async longBefore() {
    // (what the client sent went to the system a while before the close, and the host still hasn't read it)
    const h = await host(), c = await (await relay(h.port, short(60_000, 2000)))();
    await c.open(1); const n = await c.fill(1, 25), x = h.all[0]; await sleep(2500); c.close(1);
    for (let i = 0; i < 8; i++) x.k.write(Buffer.alloc(PACKET));
    await sleep(300); x.read(); await until(() => x.over);
    ok(x.got === n * PACKET && x.over === "end", "8 ...also when it was sent a while before the close", { of: n, got: x.got / PACKET, over: x.over });
  },
  async smallAnswers() {
    // (a host that says a byte now and then, for ever, and never closes: with nothing left for it, and with bytes it doesn't read.
    //  The short times are only those from when the client itself has gone)
    for (const [what, packets] of [["has everything", 1], ["doesn't read", Infinity]]) {
      const h = await host({ onConnect: (x) => { const i = setInterval(() => (x.k.destroyed ? clearInterval(i) : x.k.write(".")), 100); }, onEnd() {} }), dial = await relay(h.port, { ...short(60_000, 60_000, { idleMs: 1000, endMs: 1000 }), CONNECTIONS_PER_ACCOUNT: "1" }), c = await dial();
      await c.open(1); await c.fill(1, packets); if (packets === 1) h.all[0].read(); c.close(1); await sleep(50); c.ws.terminate();
      let d; const t = Date.now(); while (typeof (d = await dial()) === "number" && Date.now() - t < 8000) await sleep(50);
      ok(d.ws, `12 a host that ${what} and goes on answering a little: the place is free all the same, soon after the client has gone`);
    }
  },
  async early() {
    // (as a client may, by the protocol: it needn't wait for the stream to be open)
    const h = await host(), c = await (await relay(h.port, { TEST_RESOLVE_MS: "300" }))(), n = 5;
    c.connect(1); for (let i = 0; i < n; i++) c.packet(1, i); c.close(1);
    c.connect(2); c.close(2);
    ok(await until(() => h.all[0]) , "9 a stream closed before its host's name is known: with bytes, the host is still called"); h.all[0]?.read(); await until(() => h.all[0]?.over);
    await sleep(300); ok(h.all[0]?.got === n * PACKET && h.all[0].over === "end" && h.all.length === 1, "9 ...and gets them all; without any, it isn't called", { of: n, got: h.all[0]?.got / PACKET, hosts: h.all.length });
  },
  async smallWindow() {
    // (a host as across a real network: small segments, a small window, and it reads late.  Node can't set these)
    const py = spawn("python3", ["-c", `import socket,time
s=socket.socket(); s.setsockopt(6,2,536); s.setsockopt(socket.SOL_SOCKET,socket.SO_RCVBUF,32768); s.bind(("127.0.0.1",0)); s.listen(); print(s.getsockname()[1],flush=True)
k=s.accept()[0]; k.sendall(b"+"); time.sleep(.5); n=0
try:
  while b:=k.recv(65536): n+=len(b)
  print(n,"end",flush=True)
except OSError as e: print(n,e,flush=True)`], { stdio: ["ignore", "pipe", "inherit"] });
    children.push(py); let out = ""; py.stdout.on("data", (b) => (out += b));
    await until(() => out.includes("\n"));
    const c = await (await relay(+out.split("\n")[0]))();
    await c.open(1); await c.fill(1, 4); c.close(1);
    await until(() => out.split("\n").length > 2);
    ok(out.split("\n")[1] === `${4 * PACKET} end`, "10 an upload of 256 KiB to a host with a small window: whole", out);
  },
  async letGo() {
    // (the relay ends the connection itself: here, a frame it doesn't take)
    const h = await host(), c = await (await relay(h.port))();
    await c.open(1); await c.fill(1); c.close(1); await sleep(50); c.ws.send("text");
    await until(() => c.closed); await sleep(200); h.all[0].read(); await until(() => h.all[0].over);
    ok(h.all[0].over === "ECONNRESET", "11 a client that the relay lets go: nothing more goes out for it", h.all[0].over);
  },
  async hostEndsFirst() {
    const h = await host({ onConnect: (x) => setTimeout(() => x.k.end(), 1500) }), c = await (await relay(h.port))();
    await c.open(1); const n = await c.fill(1); await until(() => c.ends[1] !== undefined);
    await sleep(200); h.all[0].read(); await until(() => h.all[0].over);
    ok(h.all[0].got === n * PACKET && h.all[0].over === "end", "7 a host that ends its own side first still gets what was sent to it", { of: n, got: h.all[0].got / PACKET, over: h.all[0].over });
  },
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of a stream's last bytes passed`);
process.exit(failures ? 1 : 0);
