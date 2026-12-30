// ci: web-sync.10 order=30
// Sync for every signed-in account (SYNC_ADMIT, web/sync/env.ts allowed()): with it "all", every signed-in account is
// admitted and its plan governs the rest; with it unset or anything else, only the lists, as before.  And the
// rollback: the same storage under a Worker with it unbound (as a deploy that unbinds it is, its objects restarted and
// their sockets with them) admits nothing new, refuses the account's socket and uploads, and keeps every op; bound
// again, it goes on from them.  (On a socket that stays open, the account object's own guards, sessionLive on every
// message and admit() on every batch and upload, check the same allowed(); a deploy leaves no such socket.)
// In Miniflare with real Durable Objects (SQLite), D1 and R2; the accounts' plans from the test entry's plan seam (the
// test_plans table, share/test-plans.ts).
//
//   node web/cloud/sync/test-sync-admit.mjs
import { readFileSync, rmSync } from "node:fs";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { readFigures } from "../../../scripts/sync-usage-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

const OPEN = "a0a0a0a0-0001-4a0a-8a0a-a0a0a0a0a001"; // on no list; a plan with sync
const NOSYNC = "a0a0a0a0-0002-4a0a-8a0a-a0a0a0a0a002"; // on no list; a plan without sync
const NOPLAN = "a0a0a0a0-0003-4a0a-8a0a-a0a0a0a0a003"; // on no list; the plan source has no plan for it
const BADPLAN = "a0a0a0a0-0004-4a0a-8a0a-a0a0a0a0a004"; // on no list; the plan source's answer isn't a plan
const LISTED = "a0a0a0a0-0005-4a0a-8a0a-a0a0a0a0a005"; // in SYNC_ACCOUNTS
const SMALL = "a0a0a0a0-0006-4a0a-8a0a-a0a0a0a0a006"; // on no list; a small plan (its file limit)
const ROLL = "a0a0a0a0-0007-4a0a-8a0a-a0a0a0a0a007"; // on no list; the rollback's account

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
const objects = { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } };
const ratelimits = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: id + "1", simple: { limit: 100000, period: 60 } } });

// ---- each account's plan, written to the plan seam's table (migrate, below); NOPLAN has no row ("no plan")
const plan = (enabled, max = 50_000) => ({ storage_bytes: 1 << 20, max_file_bytes: max, sync: { enabled, version_bytes: 1000, read_bytes_per_day: 1 << 20 } });
const plans = new Map([[OPEN, plan(true)], [NOSYNC, plan(false)], [LISTED, plan(true)], [SMALL, plan(true, 100)], [ROLL, plan(true)], [BADPLAN, { storage_bytes: "lots", sync: { enabled: true } }]]);

/** One deployment: its Worker's own admission bindings, on `dir`'s storage (null: in memory). */
function deployment(name, bindings, dir = null) {
  return new Miniflare(convertV4MiniflareOptions({
    ...(dir ? { resourcePersistencePath: dir } : {}),
    workers: [{ ...base, name, bindings: { ...shareBindings, ...bindings }, durableObjects: objects, routes: [`${name}.test/*`], ratelimits: ratelimits(String(9000 + name.length)) }],
  }));
}
async function migrate(m, name) {
  const db = await m.getD1Database("SHARE_DB", name);
  // (the whole share schema, core's and this deployment's migrations in their one order: the session reader needs 0015)
  for (const { path } of shareMigrations())
    for (const q of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((q) => q.trim()).filter(Boolean)) await db.prepare(q).run();
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
  for (const [a, l] of plans) await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(a, JSON.stringify(l)).run();
}
/** The site as one account sees it: its session, and its status, enable, socket and blob calls. */
function client(m, name) {
  const origin = `https://${name}.test`;
  const go = (path, init = {}) => dispatch(m, origin + path, { redirect: "manual", ...init });
  return {
    origin,
    go,
    async signIn(account_id) {
      const r = await go("/auth/dev", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id }) });
      return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    },
    async status(s) {
      const r = await go("/api/sync/v1/status", { headers: { ...(s ? { cookie: s } : {}), origin } });
      return { code: r.status, body: await r.json().catch(() => null) };
    },
    enable: async (s) => (await go("/api/sync/v1/enable", { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: "{}" })).status,
    async check(s, blobs) {
      const r = await go("/api/sync/v1/blobs/check", { method: "POST", headers: { cookie: s, origin, "content-type": "application/json" }, body: JSON.stringify({ blobs }) });
      return { code: r.status, body: await r.json().catch(() => null) };
    },
    async socket(s) {
      const r = await go("/api/sync/v1/account", { headers: { cookie: s, origin, upgrade: "websocket" } });
      if (r.status !== 101) return { status: r.status };
      const ws = r.webSocket;
      ws.accept();
      const queue = [], waiting = [];
      ws.addEventListener("message", (e) => {
        const msg = JSON.parse(e.data);
        const w = waiting.findIndex((x) => x.match(msg));
        if (w >= 0) waiting.splice(w, 1)[0].resolve(msg);
        else queue.push(msg);
      });
      let req = 0;
      const sock = {
        status: 101,
        ws,
        next(match = () => true) {
          const i = queue.findIndex(match);
          if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
          return new Promise((resolve) => {
            const w = { match, resolve };
            waiting.push(w);
            setTimeout(() => { const j = waiting.indexOf(w); if (j >= 0) waiting.splice(j, 1), resolve(null); }, 3000);
          });
        },
        async ask(msg) { const r = ++req; ws.send(JSON.stringify({ ...msg, req: r })); return sock.next((x) => x.req === r); },
        async hello(device) {
          ws.send(JSON.stringify({ t: "hello", v: 3, device, name: "test", index_after: 0 }));
          const w = await sock.next((x) => x.t === "welcome" || x.t === "error");
          const ix = w?.t === "welcome" ? await sock.next((x) => x.t === "index") : null;
          return { welcome: w, index: ix };
        },
      };
      return sock;
    },
  };
}

// ---- admission: "all" admits every signed-in account, its plan deciding the rest; anything else, the lists
{
  const m = deployment("admitall", { SYNC_ADMIT: "all" });
  const n = deployment("admitother", { SYNC_ADMIT: "yes", SYNC_ACCOUNTS: LISTED });
  const u = deployment("admitunset", { SYNC_ACCOUNTS: LISTED });
  try {
    for (const [mm, nm] of [[m, "admitall"], [n, "admitother"], [u, "admitunset"]]) await migrate(mm, nm);
    const all = client(m, "admitall"), other = client(n, "admitother"), unset = client(u, "admitunset");
    const so = await all.signIn(OPEN);
    const st = await all.status(so);
    ok(st.code === 200 && st.body?.available !== false && st.body?.reason !== "not_allowlisted", "all: an account on no list, its plan with sync: available: " + JSON.stringify(st));
    ok((await all.enable(so)) === 200, "all: …and it turns sync on");
    const s = await all.socket(so);
    const h = s.status === 101 ? await s.hello("device-open-0001") : null;
    ok(h?.welcome?.t === "welcome", "all: …and its socket is welcomed: " + JSON.stringify(h?.welcome));
    const a = await s.ask({ t: "ops", ops: [{ dseq: 1, t: 1001, by: "person", op: "mkdir", path: "/A", kind: "folder" }] });
    ok(a?.t === "ack" && a.ops?.[0]?.seq === 1, "all: …and its ops are accepted: " + JSON.stringify(a));
    s.ws.close();
    // (the daily usage check's own queries on this D1, after this registration: counted, in register()'s unit)
    {
      const db = await m.getD1Database("SHARE_DB", "admitall");
      const api = { d1: async (_db, sql, params) => [{ results: [await db.prepare(sql).bind(...params).first()] }], workerDay: async () => ({ requests: 0, egressBytes: 0 }) };
      const f = await readFigures({ api, d1: "x", worker: "x" });
      const old = await readFigures({ api, d1: "x", worker: "x", now: Date.now() + 2 * 86_400_000 });
      ok(f.registrations >= 1 && old.registrations === 0 && f.storageBytes >= 0, "all: the usage check counts this day's registration (created in register()'s unit), and not two days on: " + JSON.stringify({ f, old }));
    }
    // (no session: refused before any account is asked)
    const anon = await all.status(null);
    ok(anon.code === 401, "all: a request that isn't signed in is still refused: " + anon.code);
    // (the plan decides: without sync, no plan or not a plan, nothing is turned on)
    const sn = await all.signIn(NOSYNC);
    const stn = await all.status(sn);
    ok(stn.body?.available === false && stn.body?.reason === "plan_has_no_sync" && (await all.enable(sn)) === 403, "all: a plan without sync: plan_has_no_sync, and enable refused: " + JSON.stringify(stn.body));
    const sp = await all.signIn(NOPLAN);
    const stp = await all.status(sp);
    ok(stp.body?.available === false && (await all.enable(sp)) !== 200, "all: no plan for the account from the plan source: not available, enable refused: " + JSON.stringify(stp.body));
    const sb = await all.signIn(BADPLAN);
    const stb = await all.status(sb);
    ok(stb.body?.available === false && (await all.enable(sb)) !== 200, "all: an answer that isn't a plan: not available, enable refused (fail-closed): " + JSON.stringify(stb.body));
    // (the plan's limits as for any account: a file over its maximum refused)
    const ss = await all.signIn(SMALL);
    ok((await all.enable(ss)) === 200, "all: a small plan's account turns sync on");
    const bytes = Buffer.from("x".repeat(500)), sha = createHash("sha256").update(bytes).digest("hex");
    const put = await all.go(`/api/sync/v1/blob/${sha}`, { method: "PUT", headers: { cookie: ss, origin: all.origin, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha }, body: bytes });
    const pb = await put.json().catch(() => null);
    ok(put.status >= 400 && /too large/.test(JSON.stringify(pb)), "all: a file over the plan's maximum (100 bytes) refused at its upload: " + JSON.stringify({ status: put.status, body: pb }));
    // (any other value, or none: only the lists)
    for (const [c, label] of [[other, "SYNC_ADMIT \"yes\""], [unset, "SYNC_ADMIT unset"]]) {
      const x = await c.signIn(OPEN);
      const sx = await c.status(x);
      ok(sx.body?.available === false && sx.body?.reason === "not_allowlisted" && (await c.enable(x)) === 403, `${label}: an account on no list: not_allowlisted, enable 403: ` + JSON.stringify(sx.body));
      const l = await c.signIn(LISTED);
      ok((await c.enable(l)) === 200, `${label}: a listed account syncs as before`);
    }
  } finally {
    await Promise.all([m.dispose(), n.dispose(), u.dispose()]);
  }
}

// ---- the rollback: the same storage under a deployment with SYNC_ADMIT unbound, then bound again
{
  const dir = join(process.env.TMPDIR || "/tmp", "sync-admit-" + process.pid);
  let m = deployment("roll", { SYNC_ADMIT: "all" }, dir);
  try {
    await migrate(m, "roll");
    let c = client(m, "roll");
    let s = await c.signIn(ROLL);
    ok((await c.enable(s)) === 200, "rollback: on under \"all\"");
    let sock = await c.socket(s);
    await sock.hello("device-roll-0001");
    const a = await sock.ask({ t: "ops", ops: [{ dseq: 1, t: 1001, by: "person", op: "mkdir", path: "/kept", kind: "folder" }] });
    ok(a?.t === "ack" && a.ops?.[0]?.seq === 1, "rollback: an op accepted before it");
    sock.ws.close();
    await m.dispose();
    // (unbound: what a deploy without it is; the same storage)
    m = deployment("roll", {}, dir);
    c = client(m, "roll");
    s = await c.signIn(ROLL);
    const st = await c.status(s);
    ok(st.body?.available === false && st.body?.reason === "not_allowlisted", "rollback: unbound: the status says not admitted: " + JSON.stringify(st.body));
    ok((await c.enable(s)) === 403, "rollback: unbound: enable refused");
    sock = await c.socket(s);
    const h = sock.status === 101 ? await sock.hello("device-roll-0001") : { welcome: { t: "refused", status: sock.status } };
    ok(h.welcome?.t !== "welcome", "rollback: unbound: the account's socket isn't welcomed: " + JSON.stringify(h.welcome));
    if (sock.status === 101) {
      const b = await sock.ask({ t: "ops", ops: [{ dseq: 2, t: 1002, by: "person", op: "mkdir", path: "/after", kind: "folder" }] });
      ok(b?.t !== "ack", "rollback: unbound: an op sent on that socket anyway is refused: " + JSON.stringify(b));
      sock.ws.close();
    }
    const up = await c.check(s, [{ address: "0".repeat(64), ct_sha256: "0".repeat(64), size: 10 }]);
    ok(up.code === 403, "rollback: unbound: uploads refused: " + up.code);
    await m.dispose();
    // (bound again: the same account goes on from what it had: its op kept, nothing lost or redone)
    m = deployment("roll", { SYNC_ADMIT: "all" }, dir);
    c = client(m, "roll");
    s = await c.signIn(ROLL);
    ok((await c.status(s)).body?.available !== false, "rollback: bound again: available");
    sock = await c.socket(s);
    const h2 = await sock.hello("device-roll-0001");
    ok(h2.welcome?.t === "welcome" && h2.welcome.next_dseq === 2 && h2.index?.ops?.some((o) => o.path === "/kept") && !h2.index.ops.some((o) => o.path === "/after"), "rollback: bound again: its op kept (next dseq 2, /kept in its index), nothing from the unbound time: " + JSON.stringify({ next: h2.welcome?.next_dseq, ops: h2.index?.ops?.map((o) => o.path) }));
    sock.ws.close();
  } finally {
    await m.dispose().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- closed (SYNC_CLOSED "1"): the same storage, and the lists as they were. Nobody begins; who has something reads and
// deletes all of it, and writes nothing; unset again, it goes on
{
  const dir = join(process.env.TMPDIR || "/tmp", "sync-closed-" + process.pid), all = { SYNC_ADMIT: "all", SYNC_URL_KEY: "url-key", FILES_ORIGIN: "https://files.test", SYNC_TEST_PIN_MS: "1000" }, shut = { ...all, SYNC_CLOSED: "1" };
  const D = "device-shut-0001", nb = "aaaaaaaaaaa1", bytes = Buffer.from("what is in the file"), sha = (b) => createHash("sha256").update(b).digest("hex");
  let m = deployment("shut", { ...all, SYNC_TEST_FAIL_ENROLL: SMALL }, dir), c;
  const post = async (s, path, body) => { const r = await c.go(path, { method: "POST", headers: { cookie: s, origin: c.origin, "content-type": "application/json" }, body: JSON.stringify(body) }); return { code: r.status, body: await r.json().catch(() => null) }; };
  const put = async (s, b) => (await c.go(`/api/sync/v1/blob/${sha(b)}`, { method: "PUT", headers: { cookie: s, origin: c.origin, "content-type": "application/octet-stream", "x-sb-ct-sha256": sha(b) }, body: b }));
  const get = async (s, b) => { let r = await c.go(`/api/sync/v1/blob/${sha(b)}`, { headers: { cookie: s, "sec-fetch-site": "same-origin" } }); return { code: r.status, to: r.headers.get("location") }; };
  const patch = (n, body) => ({ t: "batch", doc: nb, epoch: 1, fgen: { clientS001: 0 }, patches: [{ cseq: n, id: `${String(n).padStart(11, "0")}_clientS001`, parents: [], size: body.length }], body: Buffer.from(body).toString("base64") });
  const again = async (bindings) => { await m.dispose(); m = deployment("shut", bindings, dir); c = client(m, "shut"); };
  /** all of what the account has, as a new device reads it */
  const read = async (s, device) => {
    const x = await c.socket(s), h = x.status === 101 ? await x.hello(device) : {};
    const p = x.status === 101 ? await x.ask({ t: "pull", doc: nb, epoch: 1, after: 0 }) : null;
    return { x, state: h.welcome?.state, paths: h.index?.ops?.map((o) => o.path) ?? [], patches: p?.items?.length ?? null, file: await get(s, bytes) };
  };
  try {
    await migrate(m, "shut");
    c = client(m, "shut");
    let s = await c.signIn(ROLL), o = await c.signIn(OPEN);
    ok((await c.enable(s)) === 200, "closed: on before it");
    const cut = await post(await c.signIn(SMALL), "/api/sync/v1/enable", {});
    let x = await c.socket(s);
    await x.hello(D);
    const up = await put(s, bytes);
    const a = await x.ask({ t: "ops", ops: [{ dseq: 1, t: 1, by: "person", op: "create", path: "/f.txt", kind: "file", fid: "0123456789abcdef", sha256: sha(bytes), size: bytes.length }, { dseq: 2, t: 2, by: "person", op: "create", path: "/n.ipynb", kind: "notebook", ref: nb }] });
    await x.ask({ t: "doc_claim", doc: nb, epoch: 1, client: "clientS001" });
    const b = await x.ask(patch(1, "one"));
    x.ws.close();
    const before = await read(s, "device-shut-0002");
    before.x.ws.close();
    ok(up.status === 201 && a?.ops?.length === 2 && b?.t === "ack" && before.patches === 1 && before.paths.length === 2 && before.file.code < 400, "closed: a file and a notebook before it: " + JSON.stringify([up.status, a, b, before.paths, before.patches, before.file]));
    await again(shut);
    s = await c.signIn(ROLL); o = await c.signIn(OPEN);
    // (who has nothing can't begin, and is told so in words an open page shows)
    const st = await c.status(o), en = await post(o, "/api/sync/v1/enable", {}), st2 = await c.status(o);
    ok(st.body?.available === false && st.body.state === "off" && /can't be turned on any more/.test(st.body.message) && en.code === 403 && /can't be turned on any more/.test(JSON.stringify(en.body)) && st2.body?.state === "off", "closed: an account with nothing there can't begin: " + JSON.stringify([st, en]));
    ok((await c.socket(o)).status === 403 && (await put(o, bytes)).status >= 400, "closed: …nor by its socket or an upload");
    // (nor does one whose turning on was cut short before it: it has nothing, and no page waits for it)
    const h0 = await c.signIn(SMALL), sc = await c.status(h0), ec = await post(h0, "/api/sync/v1/enable", {}), sc2 = await c.status(h0);
    ok(cut.code === 503 && [sc, sc2].every((x) => x.body?.available === false && x.body.state === "off" && /can't be turned on any more/.test(x.body.message)) && ec.code === 403, "closed: one whose turning on was cut short: as one with nothing there: " + JSON.stringify([cut, sc, ec, sc2]));
    // (who has something: all of it is read, in this browser and in another one)
    const sst = await c.status(s), now = await read(s, D), e2 = await post(s, "/api/sync/v1/enable", {});
    ok(sst.body?.available === true && sst.body.state === "readonly" && sst.body.generation === 1 && Number.isSafeInteger(sst.body.limit_bytes), "closed: one that has something: read-only, said with what Delete needs: " + JSON.stringify(sst.body));
    ok(now.state === "readonly" && JSON.stringify([now.paths, now.patches, now.file.code]) === JSON.stringify([before.paths, before.patches, before.file.code]) && e2.code === 200 && e2.body.state === "readonly", "closed: …all of it is read, by a device it knew: " + JSON.stringify([now.state, now.paths, now.patches, now.file, e2]));
    const other = await read(s, "device-shut-0003");
    ok(JSON.stringify([other.paths, other.patches]) === JSON.stringify([before.paths, before.patches]), "closed: …and by one it didn't");
    other.x.ws.close();
    // (nothing is written, in any way; "readonly" is what a page keeps its changes at: test-sync.mjs, test-workspace-sync-client.mjs)
    const more = Buffer.from("more"), refused = [
      await now.x.ask({ t: "ops", ops: [{ dseq: 3, t: 3, by: "person", op: "mkdir", path: "/after", kind: "folder" }] }),
      await now.x.ask({ t: "doc_claim", doc: nb, epoch: 1, client: "clientS002" }),
      await now.x.ask(patch(2, "two")),
    ].map((r) => r?.code);
    const pm = await put(s, more), pj = await pm.json().catch(() => null);
    ok(refused.every((r) => r === "readonly") && pm.status === 409 && pj?.error === "readonly", "closed: a change, a notebook's edit and an upload are refused as read-only: " + JSON.stringify([refused, pm.status, pj]));
    now.x.ws.close();
    const same = await read(s, "device-shut-0003");
    ok(JSON.stringify([same.paths, same.patches]) === JSON.stringify([before.paths, before.patches]), "closed: …and nothing of them is there");
    same.x.ws.close();
    // (nothing of it is kept of the account: once it is unset all goes on)
    await again(all);
    s = await c.signIn(ROLL);
    x = await c.socket(s);
    const h = await x.hello(D), g = await x.ask({ t: "ops", ops: [{ dseq: 3, t: 3, by: "person", op: "mkdir", path: "/after", kind: "folder" }] });
    ok(h.welcome?.state === "active" && h.welcome.next_dseq === 3 && g?.t === "ack", "closed, and unset again: the change that waited goes up: " + JSON.stringify([h.welcome, g]));
    x.ws.close();
    // (deleting: all of it, and then it is as an account that never began)
    await again(shut);
    s = await c.signIn(ROLL);
    const del = await post(s, "/api/sync/v1/delete", { confirm: "delete", generation: 1 });
    let gone = null;
    for (let i = 0; i < 100 && gone?.body?.state !== "off"; i++) { gone = await c.status(s); if (gone.body?.state !== "off") await new Promise((r) => setTimeout(r, 200)); }
    const left = await (await m.getR2Bucket("SHARE_BUCKET", "shut")).list(), e3 = await post(s, "/api/sync/v1/enable", {});
    ok(del.code === 202 && gone.body?.state === "off" && gone.body.available === false && left.objects.length === 0 && e3.code === 403, "closed: Delete deletes it all, and nothing begins again: " + JSON.stringify([del, gone.body, left.objects.length, e3]));
  } finally {
    await m.dispose().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: sync's admission and its rollback, ${count} checks`);
process.exit(failures ? 1 : 0);
