// ci: web-sync.1 order=12
// Tests for what is left of the older way to one's own computer (web/cloud/remote), in Miniflare with a real D1 (all of
// web/share's migrations) and the two object classes:
//
// - the old addresses answer one sentence that says where hosts are, signed in or not; the challenge answers 404 (a
//   runner still installed stops on it), every other old route 410, whatever the request carries, and none of them
//   changes what is stored;
// - the relay forwards nothing: a connection an earlier version left open is closed (4403) on its first message, on the
//   alarm and on a revoke, together with every other one of its object; what the object stored stays; no new one is
//   admitted;
// - an account's deletion still takes its computers with it: each marked revoked in its object first, the rows deleted;
//   a database without the tables skips them; any other failure leaves web/share's purge running, retried when its lease
//   ends.
//
//   node web/cloud/remote/test-remote.mjs
import { createRequire } from "node:module";
import { connect } from "node:net";
import { readFileSync } from "node:fs";
import { migrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const SITE = "https://sagebrush.test";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "remote", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    durableObjects: { REMOTE_RELAY: { className: "TestRemoteRelay", useSQLite: true }, REMOTE_ACCOUNT: { className: "RemoteAccount", useSQLite: true } },
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", REMOTE_ACCOUNTS: A },
  }],
}));
const db = await mf.getD1Database("SHARE_DB");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

const site = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const json = async (path, headers = {}) => { const r = await site(path, { method: "POST", headers }); return { status: r.status, body: await r.json() }; };
async function session(account_id) {
  const r = await site("/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ token: "dev-token", account_id }) });
  return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
const cookie = await session(A);
await session(B);
ok(cookie, "(control) a session");
const row = (id, account, kind = "runner") => db.prepare("INSERT INTO remotes (remote_id, account, kind, jwk, jkt, name, created) VALUES (?1, ?2, ?3, '{}', ?1, ?1, 1)").bind(id, account, kind).run();
await row("rA1", A);
await row("rA2", A, "agent");
await row("rB1", B);
const TABLES = ["remotes", "remote_devices", "remote_wrong", "remote_usage"];
const stored = async () => JSON.stringify(await Promise.all(TABLES.map(async (t) => (await db.prepare(`SELECT * FROM ${t}`).all()).results)));
const of = async (account) => (await db.prepare("SELECT COUNT(*) AS n FROM remotes WHERE account = ?1").bind(account).first()).n;
const state = async (id) => (await json(`/__relay/__state?remote=${id}`)).body;
const before = await stored();
ok(JSON.parse(before)[0].length === 3, "(control) three computers stored");

// ---- the old addresses
for (const path of ["/remote/connect", "/remote/connect?x=1", "/remote/activate", "/remote/activate?code=ABCD-EFGH"])
  for (const init of [{}, { headers: { cookie } }, { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: "code=ABCDEFGH&approve=1" }]) {
    const r = await site(path, init), t = await r.text(), what = `${init.method ?? "GET"} ${path}${init.headers ? ", signed in" : ""}`;
    const body = t.slice(t.indexOf("<body>")).replace(/<[^>]*>/g, "");
    ok(r.status === 200 && body === "Your own computers are hosts now: add one on the Agents page." && t.includes('<a href="/agents/">'), `${what}: the one sentence, with its link (${r.status}: ${body})`);
    ok(/default-src 'none'/.test(r.headers.get("content-security-policy") ?? "") && r.headers.get("cache-control") === "no-store" && r.headers.get("x-frame-options") === "DENY"
      && r.headers.get("x-content-type-options") === "nosniff" && r.headers.get("referrer-policy") === "no-referrer" && !r.headers.get("set-cookie"), `${what}: its headers`);
  }
const GONE = ["device", "device/poll", "peers", "revoke", "disconnect", "runner", "page?remote=rA1&chan=kernel", "page?remote=rA1&chan=terminal", "page?remote=rA1&chan=agent", "challenge/x", "anything"];
for (const [paths, status, error] of [[["challenge"], 404, "unknown_remote"], [GONE, 410, "gone"]])
  for (const p of paths)
    for (const init of [{}, { headers: { cookie, upgrade: "websocket", origin: SITE } }, { method: "POST", headers: { cookie, origin: SITE, "content-type": "application/json" }, body: '{"remote_id":"rA1"}' }]) {
      const r = await site("/api/remote/v1/" + p, init), t = await r.text();
      ok(r.status === status && t === JSON.stringify({ error }) && !r.webSocket && r.headers.get("cache-control") === "no-store" && r.headers.get("x-content-type-options") === "nosniff",
        `${init.method ?? "GET"} /api/remote/v1/${p}${init.headers?.upgrade ? " as a WebSocket" : ""}: ${status} ${error} (${r.status} ${t})`);
    }
ok((await site("/remote/other")).status === 404 && (await site("/remotely")).status === 404, "other addresses aren't the old routes'");
ok(await stored() === before && !Object.keys((await state("rA1")).stored).length, "nothing stored changed, and no object was reached");

// ---- connections an earlier version left open
// (read from the wire: this Miniflare never ends a client's connection when the object closed it from another socket's
// event, a fetch or the alarm, so a WebSocket client's `close` event wouldn't come; the close frame, with its code, does)
const { hostname, port } = await mf.ready;
async function open(remote) {
  const s = connect(Number(port), hostname), got = [];
  let buf = Buffer.alloc(0), up = false, opened, close;
  const upgraded = new Promise((res) => (opened = res)), code = new Promise((res) => (close = res));
  s.on("error", () => close("an error"));
  s.on("close", () => close("no close frame"));
  s.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (!up) {
      const i = buf.indexOf("\r\n\r\n");
      if (i < 0) return;
      up = true;
      opened(/^HTTP\/1\.1 101 /.test(buf.toString("latin1")));
      buf = buf.subarray(i + 4);
    }
    // (every frame here is a short one, unmasked: a first byte with the opcode, a length, the payload)
    while (buf.length >= 2 && buf.length >= 2 + buf[1]) {
      const f = buf.subarray(2, 2 + buf[1]);
      if ((buf[0] & 15) === 8) close(f.readUInt16BE(0));
      else got.push(f);
      buf = buf.subarray(2 + f.length);
    }
  });
  s.write(`GET /__relay/__open?remote=${remote} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}\r\n\r\n`);
  ok(await upgraded, `(control) a connection to ${remote}`);
  const frame = (op, data) => s.write(Buffer.concat([Buffer.from([128 | op, 128 | data.length, 0, 0, 0, 0]), data])); // (masked with zeros)
  return {
    got, text: () => frame(1, Buffer.from("ping")), binary: () => frame(2, Buffer.from([1, 2, 3])), leave: () => frame(8, Buffer.from([3, 232])),
    closed: () => Promise.race([code, new Promise((res) => setTimeout(res, 5000, "still open"))]),
    open: () => Promise.race([code.then(() => false), new Promise((res) => setTimeout(res, 150, true))]),
  };
}
for (const [what, end] of [
  ["a text message", (a) => a.text()],
  ["a binary message", (a) => a.binary()],
  ["the alarm", (_a, id) => json(`/__relay/__alarm?remote=${id}`)],
  ["a refused connection", (_a, id) => json(`/__relay/page?remote=${id}`)],
]) {
  const id = "r-" + what.replaceAll(" ", "-");
  await json(`/__relay/__store?remote=${id}`);
  const was = JSON.stringify(await state(id));
  const a = await open(id), b = await open(id), other = await open(id + "-other");
  await end(a, id);
  const codes = [await a.closed(), await b.closed()];
  ok(codes.join() === "4403,4403", `${what}: every connection of the object is closed (${codes})`);
  ok(!a.got.length && !b.got.length, `${what}: nothing was passed on`);
  ok(JSON.stringify(await state(id)) === was, `${what}: what the object stored stays`);
  ok(await other.open(), `${what}: another object's isn't touched by it`);
  other.text();
  ok(await other.closed() === 4403, `${what}: and closes on its own message`);
}
{
  const a = await open("r-left"), b = await open("r-left");
  a.leave();
  ok(await b.closed() === 4403, "one side leaving closes the other too");
}
for (const path of ["page", "peer", "anything"]) {
  const r = await mf.dispatchFetch(`${SITE}/__relay/${path}?remote=rA1`, { headers: { upgrade: "websocket" } });
  ok(r.status === 410 && !r.webSocket, `an object admits nobody: /${path} (${r.status})`);
}
ok((await json(`/__account/lease?account=${A}`)).status === 410, "an account's allowance gives none");

// ---- an account's deletion
ok((await json(`/__purge?account=${A}`, { "x-test-fail": "schema" })).status === 200 && await of(A) === 2, "purge: a database without the tables skips the computers, the purge goes on");
for (const fail of ["operational", "relay"])
  ok((await json(`/__purge?account=${A}`, { "x-test-fail": fail })).status === 500 && await of(A) === 2, `purge: a failure isn't swallowed (${fail})`);
const live = await open("rA1");
await json("/__relay/__store?remote=rA1");
const RID = "44444444-4444-4444-8444-444444444444";
ok((await json(`/__bindpurge?account=${A}&rid=${RID}`)).body.r === "accepted", "purge: bound");
const status = async () => (await db.prepare("SELECT status FROM purges WHERE request_id = ?1").bind(RID).first()).status;
ok((await json("/__scheduled", { "x-test-fail": "relay" })).status === 200 && await status() === "running" && await of(A) === 2, "purge: a computer's object out of reach leaves it running, the rows there");
await json("/__scheduled");
ok(await of(A) === 2, "purge: not retried while its lease holds");
await db.prepare("UPDATE purges SET lease = 1 WHERE request_id = ?1").bind(RID).run();
// (an upload still running holds the purge at its files: the computers are gone already)
await db.prepare("INSERT INTO reservations (id, account_id, bytes, key, expires) VALUES ('res-a', ?1, 1, 'k', ?2)").bind(A, 9e9).run();
await json("/__scheduled");
ok(await of(A) === 0 && await status() === "files", `purge: retried after the lease, the computers deleted before it advances (${await status()})`);
const end = await state("rA1");
ok(await live.closed() === 4403 && end.stored.revoked > 0 && end.alarm === null, `purge: the computer's object marked revoked, its connection closed, its alarm off (${JSON.stringify(end)})`);
ok((await state("rA2")).stored.revoked > 0, "purge: the account's other one too");
await row("rA3", A); // (one stored meanwhile goes when the purge finishes)
await db.prepare("DELETE FROM reservations WHERE id = 'res-a'").run();
await json("/__scheduled");
ok(await of(A) === 0 && await status() === "done" && (await state("rA3")).stored.revoked > 0, `purge: done, with one stored while it waited (${await status()})`);
ok(await of(B) === 1 && !(await state("rB1")).stored.revoked, "purge: another account's stays as it was");

await mf.dispose();
console.log(`${count - failures}/${count} remote tests passed`);
process.exit(failures ? 1 : 0);
