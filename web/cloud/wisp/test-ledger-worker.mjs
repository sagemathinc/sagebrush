// ci: web-sync.11 order=78
// The ledger's server (ledger-worker.mjs) in the real Workers runtime (Miniflare): whom it answers, and that whoever it refuses
// doesn't wake the object; and a relay that has its address and key (LEDGER_URL, LEDGER_KEY_FILE, LEDGER_NAME).
//   node web/cloud/wisp/test-ledger-worker.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// (this folder's own, else the site's, which CI installs, else core's for its Worker tests)
const from = (name) => {
  for (const at of ["package.json", "../site/package.json", "../../test-workers/package.json"])
    try { return createRequire(join(here, at)).resolve(name); } catch {}
  throw new Error(`${name} isn't installed: npm ci --ignore-scripts in web/cloud/site`);
};
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = require(from("miniflare"));
const wsDir = dirname(from("ws/package.json")), WS = require(wsDir);

let failures = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20_000) => { const t = Date.now(); while (!(await f()) && Date.now() - t < ms) await sleep(20); return !!(await f()); };

const dir = mkdtempSync(join(tmpdir(), "relay-ledger-worker-")), children = [];
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));

const LIMITS = JSON.stringify({ connections: 12, perAccount: 3, perShare: 3, shares: 6, bytesPerAccount: 3000, bytesPerDay: 9000, portion: 100, leaseMs: 3600_000 });
const newKey = (n = 32) => randomBytes(n).toString("base64");
let said = "";
const start = (bindings) => new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, handleStructuredLogs: (l) => (said += JSON.stringify(l)),
  workers: [{ name: "ledger", modules: ["ledger-worker.mjs", "ledger-do.mjs", "ledger.mjs"].map((path) => ({ type: "ESModule", path, contents: readFileSync(join(here, path), "utf8") })),
    compatibilityDate: "2026-10-01", bindings, durableObjects: { LEDGER: { className: "RelayLedger", useSQLite: true } } }] }));
const message = (n = 1) => JSON.stringify({ relay: "a", boot: 1, n, hold: [{ place: "p1", account: "somebody", share: null, used: 0 }] });
const ask = async (mf, key, { method = "POST", body = message(), headers = {}, path = "/", ...more } = {}) =>
  dispatch(mf, "http://ledger" + path, { method, redirect: "manual", headers: { ...(key ? { authorization: "Bearer " + key } : {}), ...headers }, ...(method === "POST" ? { body } : {}), ...more });
const status = async (...a) => (await ask(...a)).status;
/** a relay with these settings */
const relay = async (settings) => {
  const KEY = settings.RELAY_KEY ?? newKey(), c = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY, ORIGINS: "https://test.page", ...settings } });
  children.push(c);
  const r = { child: c, logs: "" };
  for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (r.logs += x));
  await until(() => r.logs.includes('"listening"') || c.exitCode !== null);
  r.port = /"listening":(\d+)/.exec(r.logs)?.[1];
  r.health = () => fetch(`http://127.0.0.1:${r.port}/health`).then(async (h) => [h.status, await h.text()]);
  r.ready = () => fetch(`http://127.0.0.1:${r.port}/ready`).then(async (h) => [h.status, await h.text()]);
  /** "open", or the status that refused */
  r.dial = (account) => new Promise((done) => {
    const m = `${account}.${Math.floor(Date.now() / 1000) + 600}`, ws = new WS(`ws://127.0.0.1:${r.port}/`, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", Buffer.from(KEY, "base64")).update(m).digest("base64url")], { origin: "https://test.page" });
    ws.on("open", () => done("open")); ws.on("error", () => done("error")); ws.on("unexpected-response", (_, x) => done(x.statusCode));
  });
  return r;
};
let files = 0;
const file = (key) => { const f = join(dir, "key" + files++); writeFileSync(f, key + "\n", { mode: 0o400 }); return f; };

const parts = {
  async whoIsAnswered() {
    const now = newKey(), next = newKey(48), mf = start({ LEDGER_KEY: now, LEDGER_KEY_NEXT: next, LEDGER_LIMITS: LIMITS });
    const a = await ask(mf, now);
    same([a.status, (await a.json()).hold], [200, { p1: { may: 100 } }], "1a the key: an answer");
    same(await status(mf, next, { body: message(2) }), 200, "1a ...and with the next key as well");
    same((await (await ask(mf, now, { body: message(2) })).json()), { old: true }, "1a a message that comes again is said to be old");
    same([await status(mf, now, { body: "{" }), await status(mf, now, { body: "" }), await status(mf, now, { body: '{"relay":"a b"}' }), await status(mf, now, { body: "null" })], [400, 400, 400, 400], "1b what is no message: 400");
    await mf.dispose();
  },
  async whoIsRefused() {
    // (with limits that make no sense, whatever wakes the object is answered 503)
    const now = newKey(), next = newKey(), mf = start({ LEDGER_KEY: now, LEDGER_KEY_NEXT: next, LEDGER_LIMITS: "secretsetting" });
    const woken = await ask(mf, now);
    same([woken.status, await woken.text()], [503, ""], "2a an object that can't start: 503, without a word of why");
    const long = "x".repeat(256 * 1024 + 1);
    const stream = () => ({ body: new Blob([long]).stream(), duplex: "half" });
    for (const [what, want, ...how] of [["no key", 401, null], ["another key", 401, newKey()], ["a part of the key", 401, now.slice(0, 40)], ["the key and more", 401, now.slice(0, -1) + "A" + now], ["another scheme", 401, null, { headers: { authorization: "Basic " + now } }],
      ["another key and a long body", 401, newKey(), { body: long }], ["a body too long", 413, now, { body: long }], ["one that doesn't say its length", 413, now, stream()],
      ["a page's question", 403, now, { headers: { origin: "https://test.page" } }], ["a page of its own origin", 403, now, { headers: { "sec-fetch-site": "same-origin" } }], ["GET", 405, now, { method: "GET" }], ["another path", 404, now, { path: "/look" }]])
      same(await status(mf, ...how), want, `2b ${what}: ${want}, and the object isn't woken`);
    await mf.dispose();
    await Promise.all(Object.entries({ "no key set": {}, "an empty one": { LEDGER_KEY: "" }, "a short one": { LEDGER_KEY: newKey(31) }, "one that isn't base64": { LEDGER_KEY: "*".repeat(44) }, "a good one and a malformed next one": { LEDGER_KEY: now, LEDGER_KEY_NEXT: "x" } }).map(async ([what, b]) => {
      const mf = start({ ...b, LEDGER_LIMITS: LIMITS });
      same([await status(mf, now), await status(mf, b.LEDGER_KEY || "x")], [404, 404], `2c ${what}: no route`);
      await mf.dispose();
    }));
    const only = start({ LEDGER_KEY_NEXT: next, LEDGER_LIMITS: LIMITS });
    same([await status(only, next), await status(only, now)], [200, 401], "2c only the next one set: that one is good");
    await only.dispose();
    ok(![now, next, "somebody", "secretsetting"].some((w) => said.includes(w)), "2d no key, account or setting in what it logs", said.slice(0, 300));
  },
  async aRelay() {
    const now = newKey(), next = newKey(), mf = start({ LEDGER_KEY: now, LEDGER_KEY_NEXT: next, LEDGER_LIMITS: LIMITS }), url = (await mf.ready).origin;
    const times = { TEST_LEDGER_TIMES: '{"everyMs":200,"awayMs":50}' };
    const [a, b, wrong] = await Promise.all([[now, "one"], [next, "two"], [newKey(), "three"]].map(([k, name]) => relay({ LEDGER_URL: url, LEDGER_KEY_FILE: file(k), LEDGER_NAME: name, ...times })));
    same([await a.dial("ann"), await a.dial("ann"), await b.dial("ann"), await b.dial("ann")], ["open", "open", "open", 429], "3a two relays, one with the present key and one with the next: a person's connections count over both");
    same([await a.health(), await b.health()], [[200, "ok\n"], [200, "ok\n"]], "3a ...and /health says ok");
    same([await a.ready(), await wrong.ready()], [[200, "ok\n"], [200, "ok\n"]], "3a ...and so does /ready, before a ledger has failed to answer");
    same([await wrong.dial("bob"), await wrong.health()], [503, [200, "ok, but the ledger doesn't answer: nobody new gets in\n"]], "3b a relay with another key lets nobody in, and its /health says so");
    same(await wrong.ready(), [503, "no answer from the ledger\n"], "3b ...and /ready is 503");
    ok(wrong.logs.includes('"asksTheLedger":"401"') && ![a, b, wrong].some((r) => [now, next].some((k) => r.logs.includes(k))), "3b ...and its log, with no key in it", wrong.logs.slice(-300));
    await mf.dispose();
  },
  async badAnswers() {
    // (a server that isn't the ledger, or is broken)
    let how = "long", elsewhere = 0, sent = 0;
    const s = createServer((req, res) => {
      req.resume();
      if (req.url !== "/") { elsewhere++; return res.end("{}"); }
      if (how === "moved") { res.writeHead(307, { location: "/elsewhere" }); return res.end(); }
      if (how === "words") return res.end("private words");
      if (how === "good") { let t = ""; req.on("data", (b) => (t += b)); return req.on("end", () => res.end(JSON.stringify({ ms: 1000_000, hold: Object.fromEntries((JSON.parse(t).hold ?? []).map((p) => [p.place, { may: p.used + 100 }])) }))); }
      // (without end: a relay that reads it all never answers)
      const more = () => { while (!res.destroyed && res.write(Buffer.alloc(65_536, 32))) sent += 65_536; };
      res.on("drain", more); more();
    });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const r = await relay({ LEDGER_URL: `http://127.0.0.1:${s.address().port}`, LEDGER_KEY_FILE: file(newKey()), LEDGER_NAME: "one", TEST_LEDGER_TIMES: '{"everyMs":200}' });
    for (const [h, why] of [["long", "a long answer"], ["moved", "fetch failed"], ["words", "no answer in it"]]) {
      how = h;
      same(await r.dial("ann"), 503, `4a ${h}: nobody gets in`);
      ok(await until(() => r.logs.includes(`"asksTheLedger":"${why}"`)), `4a ${h}: ...and the log says ${why}`, r.logs.slice(-300));
    }
    same([elsewhere, r.logs.includes("private words")], [0, false], "4a no redirect is followed, and the answer's words aren't logged");
    how = "good";
    ok(await until(async () => (await r.health())[1] === "ok\n"), "4b once it answers, /health says ok again, though nobody has dialled");
    same(await r.ready(), [200, "ok\n"], "4b ...and /ready is 200 again");
    same(await r.dial("ann"), "open", "4b ...and people get in");
    s.close(); s.closeAllConnections();
  },
  async settings() {
    const tokens = newKey(), ledger = file(newKey()), good = { RELAY_KEY: tokens, LEDGER_URL: "https://ledger.example.edu", LEDGER_KEY_FILE: ledger, LEDGER_NAME: "one" };
    for (const [what, s] of Object.entries({ "http": { LEDGER_URL: "http://ledger.example.edu" }, "a path": { LEDGER_URL: "https://ledger.example.edu/x" }, "a name and password": { LEDGER_URL: "https://a:b@ledger.example.edu" }, "this machine, without RELAY_TEST=1": { RELAY_TEST: "", LEDGER_URL: "http://127.0.0.1:9" },
      "no key file": { LEDGER_KEY_FILE: "" }, "a key file that isn't there": { LEDGER_KEY_FILE: join(dir, "none") }, "a short key": { LEDGER_KEY_FILE: file(newKey(31)) }, "the tokens' key": { LEDGER_KEY_FILE: file(tokens) },
      "the key it asks the site with": { ACCOUNTS: "site", ASK_URL: "https://test.page", ASK_KEY_FILE: ledger, BLOCKED_FILE: join(dir, "blocked"), MIB_PER_DAY: "10" }, "no name": { LEDGER_NAME: "" }, "a name with a dot": { LEDGER_NAME: "a.b" }, "a key but no address": { LEDGER_URL: "" } })) {
      const r = await relay({ ...good, ...s });
      ok(r.child.exitCode === 1 && !r.port, `5a ${what}: no start`, r.logs.slice(-300));
      ok(!r.logs.includes(tokens), `5a ${what}: ...and no key in the log`);
    }
    const r = await relay(good), alone = await relay({ RELAY_KEY: tokens });
    ok(r.port && alone.port, "5b an https address, a key and a name: it starts; and without any of them it counts alone", r.logs.slice(-300));
    same(await alone.dial("ann"), "open", "5b ...and lets people in");
  },
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of the ledger's server passed`);
process.exit(failures ? 1 : 0);
