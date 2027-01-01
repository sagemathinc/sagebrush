// ci: web-sync.1 order=21
// Hosts' folders in the cloud drive on the hosted site, in Miniflare on a real port: the site Worker's own routing
// (web/cloud/site/src/index.ts), its D1, and the store's own Worker (web/cloud/store/worker.ts) over R2, bound to it as
// DRIVE_STORE. A host's own saving (host/test/drive-site-host.mjs, in Bun) with the grant the site gave, the copy read
// back through the site by its person's session, off, a disabled account, the daily job, and all of it 404 unbound.
//   node web/cloud/hostdrive/test-hostdrive-site.mjs
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { migrations } from "../share/migrations.mjs";
import { SITE_INDEX, siteBundle } from "../share/signer-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const A = "22222222-2222-4222-8222-222222222222", B = "33333333-3333-4333-8333-333333333333", HOST = "abcdefghijklmnopqrstuvwxyz";

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 2000)); }
  else console.log("ok  ", what);
}
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

const tmp = mkdtempSync(join(tmpdir(), "hostdrive-site-"));
const free = () => new Promise((res) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); }); });
const port = await free(), base = `http://127.0.0.1:${port}`, key = () => randomBytes(32).toString("base64url"), ADMIN = key();
// (the site's address in front, and the store's under /store: the two Workers have hosts' names of their own when deployed)
const FRONT = `export default { fetch: (r, env) => (new URL(r.url).pathname.startsWith("/store/") ? env.STORE : env.SITE).fetch(r) };`;
const ASSETS = `export default { fetch: () => new Response("no such page", { status: 404 }) };`;
const siteScript = siteBundle(SITE_INDEX), site = { modules: true, script: siteScript, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const vars = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" };
const drive = { DRIVE_STORE_URL: `${base}/store`, DRIVE_STORE_ADMIN: `site:${ADMIN}`, DRIVE_BYTES: "50000000" };
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port,
  workers: [
    { name: "front", modules: true, script: FRONT, compatibilityDate: "2026-10-01", serviceBindings: { SITE: "site", STORE: "store" } },
    { name: "site", ...site, bindings: { ...vars, ...drive, DRIVE_OLD_HOSTS: "1", DRIVE_ACCOUNTS: A }, serviceBindings: { ASSETS: "assets", DRIVE_STORE: "store" }, ratelimits: { DRIVE_LIMIT: { namespace_id: "4112", simple: { limit: 3, period: 60 } }, DRIVE_HOST_LIMIT: { namespace_id: "4114", simple: { limit: 1000, period: 60 } } } },
    // (the site with this turned off, its store still bound)
    { name: "off", ...site, bindings: { ...vars, ...drive }, serviceBindings: { ASSETS: "assets", DRIVE_STORE: "store" } },
    // (the site with its own sign-in, for a sign-out everywhere)
    { name: "signin", ...site, bindings: { ...vars, ...drive, DRIVE_OLD_HOSTS: "1", DRIVE_ACCOUNTS: A, AUTH_PROVIDER: "workos" }, serviceBindings: { ASSETS: "assets", DRIVE_STORE: "store" }, ratelimits: { DRIVE_LIMIT: { namespace_id: "4113", simple: { limit: 3, period: 60 } }, DRIVE_HOST_LIMIT: { namespace_id: "4115", simple: { limit: 1000, period: 60 } } } },
    // (the site as it is before anything of this is bound)
    { name: "unbound", ...site, bindings: vars, serviceBindings: { ASSETS: "assets" } },
    { name: "store", modules: true, script: siteBundle(join(here, "../store/worker.ts")), compatibilityDate: "2026-10-01", r2Buckets: ["BUCKET"], durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
      bindings: { STORE_KEY: key(), ADMIN_KEYS: `site:${ADMIN}`, BASE_PATH: "/store", PUBLIC_URL: `${base}/store`, BUCKET_JURISDICTIONS: { sb: "none" } } },
    { name: "assets", modules: true, script: ASSETS, compatibilityDate: "2026-10-01" },
  ],
}));
await mf.ready;
const db = await mf.getD1Database("SHARE_DB", "site");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

const send = (path, init = {}) => dispatch(mf, base + path, { redirect: "manual", ...init });
const post = (path, body, headers = {}) => send(path, { method: "POST", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
const signIn = async (id) => ((await post("/auth/dev", { token: "dev-token", account_id: id })).headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
let cookie = await signIn(A); const other = await signIn(B);
const asHost = (grant) => send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${grant}` }, body: "{}" });
const host = (o) => {
  const r = spawnSync("bun", [join(here, "../../../host/test/drive-site-host.mjs")], { encoding: "utf8", timeout: 60_000, input: JSON.stringify(o) });
  try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return { err: r.stderr?.slice(-1500) }; }
};

const un = await mf.getWorker("unbound");
ok((await un.fetch(`${base}/api/drive/v1/hosts`, { headers: { cookie } })).status === 404 && (await un.fetch(`${base}/api/drive/v1/token`, { method: "POST", headers: { authorization: "Bearer hd_" + "x".repeat(43) } })).status === 404, "a site with nothing of this bound: its routes are 404");
ok((await send("/api/drive/v1/hosts")).status === 401 && (await send("/api/drive/v1/hosts", { headers: { cookie: other } })).status === 403, "nobody signed in, and an account that isn't on the list: refused");
const made = await (await post("/api/drive/v1/hosts", { host: HOST }, { cookie })).json();
ok(/^hd_[\w-]{43}$/.test(made.grant ?? "") && made.limit === 50_000_000, "a volume of the store's, made with the site's own named admin key, and a grant", { ...made, grant: "…" });

writeFileSync(join(tmp, "notes.txt"), "from the host\n");
const o = { site: base, host: HOST, folder: tmp, volume: made.volume, grant: made.grant };
const saved = host({ ...o, save: true });
ok(saved.files === 1, "a host with the grant saves its folder in the store's Worker", saved);
const read = host({ ...o, cookie, password: saved.password, read: "notes.txt" });
ok(read.text === "from the host\n", "and its person reads it through the site, with the host's password", read);

await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(A).run();
ok((await asHost(made.grant)).status === 503, "the account disabled: its host is given nothing for now");
await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(A).run();
ok((await asHost(made.grant)).status === 200, "(and not when it isn't)");

ok((await post("/api/drive/v1/hosts/off", { host: HOST }, { cookie })).status === 200 && (await asHost(made.grant)).status === 401, "turned off: the host gets no more access");
ok(host({ ...o, cookie, password: saved.password, read: "notes.txt" }).text === "from the host\n", "and its person still reads the copy");

// (signed out everywhere: in one go with the sessions' end)
const everywhere = async () => {
  const c = await signIn(A);
  await db.prepare("UPDATE sessions SET kind = 'workos' WHERE account_id = ?1").bind(A).run();
  const r = await (await mf.getWorker("signin")).fetch(`${base}/auth/logout-everywhere`, { method: "POST", headers: { cookie: c, origin: base } });
  return [r.status, (await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?1").bind(A).first()).n];
};
const back1 = await (await post("/api/drive/v1/hosts/restore", { host: HOST }, { cookie })).json(), on2 = await (await post("/api/drive/v1/hosts", { host: HOST }, { cookie })).json();
const were = [(await asHost(back1.grant)).status, (await asHost(on2.grant)).status], went = await everywhere();
ok(were.join() === "200,200" && went.join() === "200,0" && (await asHost(back1.grant)).status === 401 && (await asHost(on2.grant)).status === 200 && (await db.prepare("SELECT fence_owed FROM host_drives").first()).fence_owed === null, "signed out everywhere: what was given to put a copy back ends with the sessions, the host's own access doesn't", [were, went]);
cookie = await signIn(A);

// (the daily job, with a copy left half removed)
await db.prepare("UPDATE host_drives SET deleting = 1, put_back = '1'").run();
const bucket = await mf.getR2Bucket("BUCKET", "store"), objects = async (v = made.volume) => (await bucket.list({ prefix: `vols/${v}/` })).objects.length;
const before = await objects();
// (begun before the database was set back: it stands still)
await db.prepare("UPDATE host_drives SET put_back = NULL").run();
await (await mf.getWorker("site")).scheduled({ cron: "0 3 * * *" });
const stood = await objects();
await db.prepare("UPDATE host_drives SET put_back = '1'").run();
await (await mf.getWorker("site")).scheduled({ cron: "0 3 * * *" });
ok(before > 4 && stood === before && (await objects()) === 0 && (await db.prepare("SELECT COUNT(*) AS n FROM host_drives").first()).n === 0, "a copy left to be removed: the site's daily job removes every object, and then its row; not one that had begun before the database was set back", [before, stood, await objects()]);

// (turned off for the site: no routes, and what was to be removed still is, whatever its objects are called)
const more = await (await post("/api/drive/v1/hosts", { host: HOST }, { cookie })).json(), off = await mf.getWorker("off");
await bucket.put(`vols/${more.volume}/repo/notes&plans`, "x");
await db.prepare("UPDATE host_drives SET deleting = 1, put_back = '1', grant_hash = NULL, account_id = '', host = ''").run();
const closed = (await off.fetch(`${base}/api/drive/v1/hosts`, { headers: { cookie } })).status, there = await objects(more.volume);
await off.scheduled({ cron: "0 3 * * *" });
ok(closed === 404 && there === 1 && (await objects(more.volume)) === 0 && (await db.prepare("SELECT COUNT(*) AS n FROM host_drives").first()).n === 0, "turned off for the site: its routes are 404, and a deleted account's copy is still removed", [closed, there, await objects(more.volume)]);

// (new copies in a minute: the Worker's own limit, 3 here; eight are more than two minutes' in a row)
const many = await Promise.all([..."bcdefghi"].map(async (x) => { const r = await post("/api/drive/v1/hosts", { host: x.repeat(26) }, { cookie }); return [r.status, (await r.json()).error]; }));
ok(many.every(([n, e]) => n === 200 || (n === 429 && /wait a minute/.test(e))) && many.some(([n]) => n === 429), "more new copies in a minute than an account may make: refused in words", many);

// (its database not as far as this: signing out everywhere works all the same)
for (const q of ["DROP INDEX host_drives_restore", "ALTER TABLE host_drives DROP COLUMN restore_hash", "ALTER TABLE host_drives DROP COLUMN restore_until"]) await db.prepare(q).run();
const early = await everywhere();
await db.prepare("DROP TABLE host_drives").run();
ok(early.join() === "200,0" && (await everywhere()).join() === "200,0", "a database without this feature's columns, or its table: every session ends all the same", early);

clearTimeout(watchdog);
await mf.dispose();
rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `hostdrive-site: ${failures} of ${count} failed` : `hostdrive-site: all ${count} passed`);
process.exit(failures ? 1 : 0);
