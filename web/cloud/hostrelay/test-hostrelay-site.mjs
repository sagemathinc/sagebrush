// ci: web-sync.1 order=20
// The hosted relay through the site Worker's own routing (web/cloud/site/src/index.ts, every route in its order, then
// its assets; ./test-site-entry.ts), in Miniflare on a real port: a host given the relay's URL (the site's origin plus
// /relay) registers, its pairing link names that base URL whole, and the Agents page's own code reads the link and
// pairs through exactly the relay it names (host/test/hostrelay-site-host.mjs, in Bun). The bare origin's /v1/* isn't
// the relay's on the site, so a link naming the origin alone (the old form) couldn't pair.
// Then the check for a deployed site, smoke.mjs, against this one.
//   node web/cloud/hostrelay/test-hostrelay-site.mjs
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { migrations } from "../share/migrations.mjs";
import { siteBundle } from "../share/signer-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const A = "22222222-2222-4222-8222-222222222222";
const SYNTHETIC = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5"; // (dev-session.mjs signs in as it)
const HOST = "abcdefghijklmnopqrstuvwxyz";

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 2000)); }
  else console.log("ok  ", what);
}
const until = async (f, ms = 5000) => { for (const t = Date.now(); ; await new Promise((r) => setTimeout(r, 100))) { const v = await f(); if (v || Date.now() - t > ms) return v; } };
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

// (the site's assets: what the site answers for a path no route takes, here a plain 404)
const ASSETS = `export default { fetch: () => new Response("no such page", { status: 404 }) };`;
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: 0,
  workers: [
    { name: "site", modules: true, script: siteBundle(join(here, "test-site-entry.ts")), compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY: "session-key", AUTH_PROVIDER: "workos", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", HOST_RELAY_ACCOUNTS: `${A},${SYNTHETIC}` },
      durableObjects: { HOST_RELAY: { className: "HostRelay", useSQLite: true } }, serviceBindings: { ASSETS: "assets" } },
    { name: "assets", modules: true, script: ASSETS, compatibilityDate: "2026-10-01" },
  ],
}));
const base = String(await mf.ready).replace(/\/$/, "");
const db = await mf.getD1Database("SHARE_DB", "site");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

// ---- the routes as the site answers them: the relay's sockets under /relay/v1/*, and nothing of it at /v1/*
const get = (path) => dispatch(mf, base + path, { redirect: "manual" });
ok((await get(`/relay/v1/connect?host=${HOST}`)).status === 426, "the site routes /relay/v1/connect to the relay (426 without an upgrade)");
ok((await get(`/v1/connect?host=${HOST}`)).status === 404, "the site's bare /v1/connect isn't the relay's (404): a relay link must carry /relay");

// ---- tokens made on the site, signed in
const post = (path, body, headers = {}) => dispatch(mf, base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
const r = await post("/auth/dev", { token: "dev-token", account_id: A });
const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
const tok = async (label) => (await (await post("/api/relay/v1/tokens", { label }, { cookie })).json()).token;
const HOST_TOKEN = await tok("site host"), CLIENT_TOKEN = await tok("site page"), TWO_TOKEN = await tok("box two"), OWN_TOKEN = await tok("smoke test");
ok([HOST_TOKEN, CLIENT_TOKEN, TWO_TOKEN, OWN_TOKEN].every((t) => /^sbr_/.test(t ?? "")), "(four relay tokens made on the site)");

// ---- the page is told of a site's own relay only by a self-hosted site (web/cloud/portable/sync-server.ts): never here
const me = await dispatch(mf, base + "/api/share/me", { headers: { cookie } });
const meText = await me.text();
ok(me.status === 200 && JSON.parse(meText).account_id === A && !("relay" in JSON.parse(meText)), "the hosted site's GET /api/share/me never has a `relay` field, though it serves the relay to this account", meText);
{
  // (a text or JSON binding of the self-hosted server's name wouldn't do it either: web/cloud/portable/test/relay.ts)
  const root = join(here, "../../.."), sh = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean);
  const names = sh("grep", "-l", "HOST_RELAY_SELF", "--", "web/cloud", ".github", "scripts").filter((f) => !/^web\/cloud\/(portable|hostrelay)\//.test(f));
  ok(names.length === 0, "…and no Worker's configuration or deployment names it", names);
}

// ---- the host and the page
const run = spawnSync("bun", [join(here, "../../../host/test/hostrelay-site-host.mjs")], { encoding: "utf8", timeout: 100_000, env: { ...process.env, SITE: base, RELAY: `${base}/relay`, HOST_TOKEN, CLIENT_TOKEN, TWO_TOKEN } });
let o = {};
try { o = JSON.parse(run.stdout.trim().split("\n").pop()); } catch { o = {}; }
const relay = `${base.replace(/^http/, "ws")}/relay`;
ok(o.up === true, "a host given the site's relay URL (origin plus /relay) registers through the site's routing", { o, err: run.stderr?.slice(-2000) });
ok(o.linkRelay === relay, "its pairing link's relay field is the relay's base URL, /relay and all", o.linkRelay);
ok(o.pageRelay === relay && o.allowed === true, "the page reads that base whole, and allows it", { pageRelay: o.pageRelay, allowed: o.allowed });
ok(o.dials === `${relay}/v1/connect?host=${o.id}`, "the page dials <base>/v1/connect", o.dials);
ok(typeof o.bare === "number", "the relay's bare origin (the old link's form): the page's connect fails there", o.bare);
ok(o.paired === true && o.record === relay, "the page pairs from the link through exactly the relay it names, and keeps that base", { paired: o.paired, message: o.pairMessage, record: o.record });
ok(o.known === "known" && o.echo === true, "reconnecting by the device key alone through it, and a call answered", { known: o.known, echo: o.echo });
ok(o.up2 === true, "a host given the link's relay field itself as its relay URL registers too", o.up2);

// ---- the check run on a deployed site (smoke.mjs), here on this one: it passes, its query finds the metering, it leaves no
// live token, and it prints no secret.  (The page's part needs the built site and a browser: it says it's left out)
{
  const script = (cmd, [name, ...args], env) => new Promise((r) => {
    const p = spawn(cmd, [join(here, name), ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, SMOKE_SITE: base, ...env } });
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { out += b; });
    p.on("close", (code) => r({ code, out }));
  });
  const smoke = (env) => script("bun", ["smoke.mjs"], env);
  await db.prepare("DELETE FROM relay_usage").run();
  // (earlier counts, today's and an older day's, which must not pass for this run's)
  for (const [d, n] of [[new Date().toISOString().slice(0, 10), 3], ["2026-01-01", 40]]) for (const id of [A, SYNTHETIC]) await db.prepare("INSERT INTO relay_usage (account_id, day, pipes, bytes_up, bytes_down) VALUES (?1, ?2, ?3, 100, 100)").bind(id, d, n).run();
  // (DEV's session, as the workflow has it: opened by dev-session.mjs, the test given only its file)
  const file = join(mkdtempSync(join(tmpdir(), "hr-smoke-")), "session"), session = (op, env = {}) => script("node", ["dev-session.mjs", op, file], env);
  const elsewhere = await session("open", { DEV_AUTH_TOKEN: "dev-token", SMOKE_SITE: "https://sagebrush.space" }), wrong = await session("open", { DEV_AUTH_TOKEN: "not-it" });
  ok(elsewhere.code === 2 && /to DEV only/.test(elsewhere.out) && wrong.code === 1 && /: 403/.test(wrong.out) && !existsSync(file), "dev-session.mjs: DEV's token is never sent to another site; a wrong one makes no session", { elsewhere, wrong });
  const opened = await session("open", { DEV_AUTH_TOKEN: "dev-token" });
  const left = (await db.prepare("SELECT MAX(expires) AS e FROM sessions WHERE account_id = ?1").bind(SYNTHETIC).first()).e - Date.now() / 1000;
  ok(opened.code === 0 && (statSync(file).mode & 0o777) === 0o600 && left > 200 && left <= 301, "dev-session.mjs open: a session of five minutes, in a file only its owner reads", { opened, left });
  {
    // (a site that answers otherwise: what it was asked, and what dev-session.mjs made of it)
    const asked = [];
    let lasts = 300, logout = 200, alive = false;
    const odd = createServer((q, a) => {
      asked.push(`${q.method} ${q.url}`);
      q.resume();
      if (q.url === "/auth/dev") { alive = true; a.writeHead(200, { "set-cookie": "__Host-sb_session=made-up; Path=/; Secure" }).end(JSON.stringify({ ok: true, ...(lasts === null ? {} : { expires: Math.floor(Date.now() / 1000) + lasts }) })); }
      else if (q.url === "/auth/logout") { alive = false; a.writeHead(logout).end("{}"); }
      else a.writeHead(alive ? 200 : 401).end("{}");
    });
    await new Promise((r) => odd.listen(0, "127.0.0.1", r));
    const dir = mkdtempSync(join(tmpdir(), "hr-session-")), at = (n) => join(dir, n);
    const run = async (op, f) => { asked.length = 0; const r = await script("node", ["dev-session.mjs", op, f], { SMOKE_SITE: `http://127.0.0.1:${odd.address().port}`, ...(op === "open" ? { DEV_AUTH_TOKEN: "dev-token" } : {}) }); return { ...r, asked: [...asked] }; };
    try {
      for (const [n, why] of [[3600, /would last 3(600|599|598) seconds/], [null, /doesn't say when/]]) {
        lasts = n;
        const r = await run("open", at("long"));
        ok(r.code === 1 && why.test(r.out) && !alive && r.asked.includes("POST /auth/logout") && !existsSync(at("long")), `dev-session.mjs open, answered a session of ${n ?? "unsaid"} seconds: a failure, and it's ended`, r);
      }
      lasts = 300;
      writeFileSync(at("there"), "mine");
      const none = await run("open", at("no/such/folder")), there = await run("open", at("there"));
      ok(none.code === 1 && there.code === 1 && !none.asked.length && !there.asked.length && readFileSync(at("there"), "utf8") === "mine", "…with no file of its own to keep it in: nobody is signed in, and a file that's there is left alone", { none, there });
      const good = await run("open", at("s"));
      logout = 500;
      const failed = await run("close", at("s"));
      ok(good.code === 0 && failed.code === 1 && /FAIL signed out.*: 500, then 401/.test(failed.out), "dev-session.mjs close: a sign-out that answers 500 is a failure, though the session is dead", { good, failed });
      logout = 200;
      mkdirSync(join(dir, "dir")); writeFileSync(at("cut"), '{"site":'); writeFileSync(at("empty"), "");
      for (const n of ["dir", "cut", "empty"]) { const r = await run("close", at(n)); ok(r.code === 1 && /FAIL the session's file can't be read/.test(r.out) && existsSync(at(n)), `…a file it can't read (${n}) is a failure, and stays`, r); }
      const gone = await run("close", at("never"));
      ok(gone.code === 0 && /no session to end/.test(gone.out), "…only a missing one is nothing to end", gone);
    } finally { odd.closeAllConnections(); odd.close(); }
  }
  // (three at once: in that session; a person's, with a token of their own; and one whose token is nobody's)
  const [d, s, bad] = await Promise.all([smoke({ SMOKE_SESSION: file, SMOKE_SITE: "https://sagebrush.space" }), smoke({ SB_RELAY_TOKEN: OWN_TOKEN, SB_CLIENT_TOKEN: CLIENT_TOKEN }), smoke({ SB_RELAY_TOKEN: "sbr_" + "x".repeat(43) })]);
  ok(d.code === 0 && /hostrelay-smoke: all \d+ passed/.test(d.out) && /ok +…and its host's registration ends at once/.test(d.out) && /not checked: pairing from the page/.test(d.out), "smoke.mjs, in that session (and only on its site): every check passes, and what it leaves out is said", d);
  ok((await db.prepare("SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?1 AND revoked IS NULL").bind(SYNTHETIC).first()).n === 0, "…and its token is revoked");
  const closed = await session("close"), n = (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(SYNTHETIC).first()).n;
  ok(closed.code === 0 && n === 0 && !existsSync(file) && (await session("close")).code === 0, "dev-session.mjs close: signed out, the file gone; nothing to do a second time", { closed, n });
  ok(s.code === 0 && /hostrelay-smoke: all \d+ passed/.test(s.out) && /not checked: revoking the token/.test(s.out), "smoke.mjs, with a person's own token: the same, and the token is theirs still", s);
  ok(bad.code === 1 && /FAIL a host registers/.test(bad.out), "smoke.mjs with a token that admits nothing: it fails", bad);
  ok(/a silent host socket is closed at its deadline/.test(s.out) && /a silent connect socket is closed at its deadline/.test(s.out), "…the silent sockets among them", s.out);
  const mine = (await db.prepare("SELECT id FROM relay_tokens WHERE account_id = ?1 AND label = 'site host'").bind(A).first()).id;
  for (const [what, o, id] of [["in the session", d, SYNTHETIC], ["with a token", s, mine]]) {
    const q = /^ {2}(SELECT .*)$/m.exec(o.out)?.[1]?.replace("<the token's id>", id), grown = Number(/grown by (\d+) at least/.exec(o.out)?.[1]);
    const row = q ? await until(async () => { const r = await db.prepare(q).first(); return r?.pipes >= 43 + grown ? r : null; }) : null;
    ok(grown === 2 && row?.pipes === 43 + grown && row.bytes_up > 200 && row.bytes_down > 200, `…${what}: the query it prints has grown by what it says, whatever was counted before`, { q, grown, row });
  }
  ok(!/sbr_|dev-token|__Host-/.test([d, s, bad, opened, closed, elsewhere, wrong].map((x) => x.out).join()), "…and it prints no token");
  const none = await smoke({});
  ok(none.code === 2, "…and it does nothing with neither a session nor a token", none);
}

clearTimeout(watchdog);
await mf.dispose();
console.log(failures ? `hostrelay-site: ${failures} of ${count} failed` : `hostrelay-site: all ${count} passed`);
process.exit(failures ? 1 : 0);
