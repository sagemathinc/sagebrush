// ci: web-sync.11 order=74
// The ledger as a Durable Object (ledger-do.mjs) in the real Workers runtime (Miniflare): the same answers as ledger.mjs
// alone; nothing forgotten over a restart; limits that make no sense let nobody in; and a relay that uses it.
//   node web/cloud/wisp/test-ledger-do.mjs
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { ledger } from "./ledger.mjs";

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
const ok = (c, what, detail) => { checks++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const same = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20_000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(10); return !!f(); };
// (two clocks are compared below, and a day must not end between them)
const left = 86_400_000 - (Date.now() % 86_400_000);
if (left < 60_000) await sleep(left + 100);

const dir = mkdtempSync(join(tmpdir(), "relay-ledger-do-")), children = [];
process.on("exit", () => { for (const c of children) c.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });

// (a way in for these tests only: it lets in whoever asks; and a storage that refuses the place named "fails")
const DOOR = `import { RelayLedger as Ledger } from "./ledger-do.mjs";
export class RelayLedger extends Ledger {
  constructor(ctx, env) { super(ctx, env); ctx.storage.sql.exec("CREATE TRIGGER IF NOT EXISTS fails BEFORE INSERT ON places WHEN NEW.place = 'fails' BEGIN SELECT RAISE(ABORT, 'the storage failed'); END"); }
}
export default { async fetch(req, env) {
  const l = env.LEDGER.get(env.LEDGER.idFromName("all"));
  try { return Response.json(req.method === "POST" ? await l.tell(await req.json()) : await l.look()); }
  catch (e) { return new Response(String(e.message), { status: 500 }); }
} };`;
const LIMITS = { connections: 12, perAccount: 3, perShare: 3, shares: 6, bytesPerAccount: 3000, bytesPerDay: 9000, portion: 100, leaseMs: 3600_000 };
const start = (limits, persist) => new Miniflare(convertV4MiniflareOptions({ ...(persist ? { resourcePersistencePath: persist } : {}), host: "127.0.0.1", port: 0,
  workers: [{ name: "ledger", modules: [{ type: "ESModule", path: "door.mjs", contents: DOOR }, ...["ledger-do.mjs", "ledger.mjs"].map((path) => ({ type: "ESModule", path, contents: readFileSync(join(here, path), "utf8") }))],
    compatibilityDate: "2026-10-01", bindings: limits === undefined ? {} : { LEDGER_LIMITS: limits }, durableObjects: { LEDGER: { className: "RelayLedger", useSQLite: true } } }] }));
const tell = async (mf, m) => { const r = await dispatch(mf, "http://ledger/", { method: "POST", body: JSON.stringify(m) }); return r.status === 200 ? r.json() : { status: r.status, text: await r.text() }; };
const look = async (mf) => (await dispatch(mf, "http://ledger/")).json();
const h = (place, account = place, used = 0, share = null) => ({ place, account, share, used });

const parts = {
  async sameAnswers() {
    const at = join(dir, "kept"), db = new DatabaseSync(":memory:");
    const alone = ledger({ limits: LIMITS, sql: (q, ...v) => db.prepare(q).all(...v).map((r) => ({ ...r })), atomic: (f) => { db.exec("BEGIN"); const r = f(); db.exec("COMMIT"); return r; } });
    let mf = start(JSON.stringify(LIMITS), at), seed = 5, bad = null;
    const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const n = {}, used = {}, seen = new Set();
    for (let k = 0; k < 300 && !bad; k++) {
      if (k === 150) { await mf.dispose(); mf = start(JSON.stringify(LIMITS), at); }
      const relay = "abc"[rnd(3)], ids = [...new Set(Array.from({ length: rnd(8) }, () => rnd(24)))], cut = rnd(3);
      const of = (i) => ({ place: "p" + i, used: (used[i] = (used[i] ?? 0) + rnd(60)) });
      const m = k % 50 === 49 ? { relay: "a b" } : { relay, boot: 1 + (k > 100 ? 1 : 0), n: (n[relay] = (n[relay] ?? 0) + (rnd(10) ? 1 : 0)) || 1, end: ids.slice(0, cut).map(of), hold: ids.slice(cut).map((i) => ({ ...of(i), account: "u" + (i % 7), share: [null, "s", "t"][i % 3] })) };
      const a = await tell(mf, m), b = alone.tell(m);
      if (a?.ms) delete a.ms; if (b?.ms) delete b.ms;
      if (JSON.stringify(a) !== JSON.stringify(b)) bad = { k, a, b };
      for (const r of Object.values(b?.hold ?? {})) seen.add(r.no ?? "may");
      if (b === null || b.old) seen.add(String(b && "old"));
    }
    ok(!bad, "1a 300 random messages, a restart after the first half: the answers of the ledger alone", bad);
    same(await look(mf), alone.look(), "1a ...and the same counts");
    ok(seen.size >= 6, "1a ...with a yes, a late message, no message, and several kinds of no", [...seen]);
    await mf.dispose();
  },
  async halfway() {
    const mf = start(JSON.stringify(LIMITS)), say = (n, hold) => tell(mf, { relay: "a", boot: 1, n, hold });
    await say(1, [h("a1", "ann")]);
    const before = await look(mf), r = await say(2, [h("a1", "ann", 60), h("b1", "bob"), h("fails", "cat")]);
    same([r.status, await look(mf)], [500, before], "1b the storage fails in the middle of a message: nothing of it stays");
    same(await say(2, [h("a1", "ann", 60)]).then((x) => x.hold?.a1), { may: 160 }, "1b ...and the same message can come again");
    await mf.dispose();
  },
  async badLimits() {
    await Promise.all(Object.entries({ "no limits": undefined, "no JSON": "{connections: 5}", "a list with the text in it": [JSON.stringify(LIMITS)], "one missing": JSON.stringify({ ...LIMITS, portion: undefined }), "one as text": JSON.stringify({ ...LIMITS, perAccount: "3" }) }).map(async ([what, limits]) => {
      const mf = start(limits), r = await tell(mf, { relay: "a", boot: 1, n: 1, hold: [h("a1")] });
      same(r.status, 500, `2a ${what}: no answer, so nobody new gets in`);
      ok(!r.text.includes("connections: 5"), `2a ${what}: the setting isn't in the error`, r.text);
      await mf.dispose();
    }));
  },
  async relay() {
    const size = 1_000_000, body = Buffer.alloc(size, Buffer.from(Array.from({ length: 251 }, (_, i) => i)));
    const mf = start(JSON.stringify({ ...LIMITS, bytesPerAccount: 1_500_000, bytesPerDay: 10_000_000, portion: 200_000 }), join(dir, "relay")), url = (await mf.ready).origin;
    const host = net.createServer((k) => { k.on("error", () => {}); k.end(body); });
    await new Promise((r) => host.listen(0, "127.0.0.1", r));
    const port = host.address().port, KEY = randomBytes(32), ORIGIN = "https://test.page";
    for (const f of ["server.mjs", "usage.mjs", "asks.mjs"]) copyFileSync(join(here, f), join(dir, f));
    mkdirSync(join(dir, "node_modules")); symlinkSync(wsDir, join(dir, "node_modules/ws"));
    const c = spawn(process.execPath, [join(dir, "server.mjs")], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: "0", ACCOUNTS: "any", RELAY_TEST: "1", RELAY_KEY: KEY.toString("base64"), ORIGINS: ORIGIN,
      ALLOW_EXTRA: JSON.stringify({ "h.test": [port] }), TEST_RESOLVE: '{"h.test":"127.0.0.1"}', TEST_LEDGER: JSON.stringify({ url, relay: "r1", times: { everyMs: 500 } }) } });
    children.push(c);
    let logs = ""; for (const o of [c.stdout, c.stderr]) o.on("data", (x) => (logs += x));
    await until(() => logs.includes('"listening"') || c.exitCode !== null);
    const m = `ann.${Math.floor(Date.now() / 1000) + 600}`, ws = new WS(`ws://127.0.0.1:${/"listening":(\d+)/.exec(logs)?.[1]}/`, ["sagebrush-wisp.v1", `t.${m}.` + createHmac("sha256", KEY).update(m).digest("base64url")], { origin: ORIGIN });
    const got = { 1: [], 2: [] }, ends = {}; let closed = false, opened = false;
    ws.on("message", (b) => { const id = b.readUInt32LE(1); if (b[0] === 2) got[id].push(b.subarray(5)); if (b[0] === 4) ends[id] = b[5]; });
    ws.on("open", () => (opened = true)); ws.on("error", () => {}); ws.on("close", () => (closed = true));
    const connect = (id) => { const p = Buffer.alloc(8 + 6); p[0] = 1; p.writeUInt32LE(id, 1); p[5] = 1; p.writeUInt16LE(port, 6); p.write("h.test", 8); ws.send(p); };
    ok(await until(() => opened), "3a a relay with this ledger lets somebody in", logs.slice(-300));
    connect(1); await until(() => ends[1] !== undefined || closed);
    ok(Buffer.concat(got[1]).equals(body), "3a ...and a download arrives whole", { bytes: Buffer.concat(got[1]).length, closed });
    connect(2); await until(() => closed);
    same([Buffer.concat(got[2]).length, (await look(mf)).bytes], [500_000, 1_500_000], "3b the account's day ends it, to the byte");
    host.close(); await mf.dispose();
  },
};
const only = process.argv[2];
await Promise.all(Object.entries(parts).filter(([k]) => !only || k === only).map(async ([k, f]) => { try { await f(); } catch (e) { ok(false, k + " threw", e.stack); } }));
console.log(failures ? `${failures} of ${checks} FAILED` : `${checks}/${checks} checks of the ledger as a Durable Object passed`);
process.exit(failures ? 1 : 0);
