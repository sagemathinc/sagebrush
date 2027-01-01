// ci: web-sync.1 order=23
// Which browsers reach the saved copies of an account's hosts (server.ts), on the whole site in Miniflare with the store's
// own Worker. An account without a key chain: its signed-in sessions, as before. One with a chain: only the chain's
// devices, asked on every request, for reading, turning on, restoring and deleting; "off" and the short list need the
// sign-in alone. What was given to put a copy back ends as a device leaves the chain, and as a browser signs out. The
// A host that signs for its access: from its first signature on, the grant alone gives nothing. The
// page's own way of asking (web/workspace/hostlink/drive-ask.ts) gets its token once, and says so where there is none.
//   node web/cloud/hostdrive/test-drive-device.mjs
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrations } from "../share/migrations.mjs";
import { siteBundle } from "../share/signer-harness.mjs";
import { b64u, chainOf, e2eIdOf, hashOf } from "../sync/test-chain.mjs";
import { buildEntry } from "../sync/test-harness.mjs";
import { cloudTokenMessage } from "../../workspace/e2e/cloud-token.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url)), require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const { driveAsk, NotDevice } = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../workspace/hostlink/drive-ask.ts")));
const wire = await import("data:text/javascript," + encodeURIComponent(buildEntry("../../../host/src/relay/wire.ts")));
const A = "c1c1c1c1-0021-4c1c-8c1c-c1c1c1c1c121", B = "c1c1c1c1-0022-4c1c-8c1c-c1c1c1c1c122", me1 = wire.signer(randomBytes(32)), H1 = wire.idOf(me1.pub), H2 = "z".repeat(26);
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 1500)); };
/** a store's PUT of one byte, signed as a host signs it */
const signedPut = (c, volume, name) => signedFor(c, volume, name, "PUT", "x"), signedGet = (c, volume, name) => signedFor(c, volume, name, "GET", "");
/** …until it's refused: a store's Worker may take reads by ended access for some seconds yet */
const over = async (f) => { for (let i = 0; i < 40; i++) { if ((await f()) === 403) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
async function signedFor(c, volume, name, method, body) {
  const url = new URL(`${c.endpoint}/${c.bucket}/vols/${volume}/${name}`), sum = createHash("sha256").update(body).digest("hex"), at = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  const h = { host: url.host, ...(method === "PUT" ? { "if-none-match": "*" } : {}), "x-amz-content-sha256": sum, "x-amz-date": at, ...(c.sessionToken ? { "x-amz-security-token": c.sessionToken } : {}) }, names = Object.keys(h).sort(), scope = `${at.slice(0, 8)}/${c.region}/s3/aws4_request`;
  const text = ["AWS4-HMAC-SHA256", at, scope, createHash("sha256").update([method, url.pathname, "", ...names.map((n) => `${n}:${h[n]}`), "", names.join(";"), sum].join("\n")).digest("hex")].join("\n");
  const mac = (k, s) => createHmac("sha256", k).update(s).digest(), k = ["s3", "aws4_request"].reduce(mac, mac(mac("AWS4" + c.secretAccessKey, at.slice(0, 8)), c.region));
  const { host: _, ...send } = h;
  return [url.href, { method, ...(method === "PUT" ? { body } : {}), headers: { ...send, ...(method === "PUT" ? { "content-length": "1" } : {}), authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${mac(k, text).toString("hex")}` } }];
}
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

const port = await new Promise((res) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); }); });
const base = `http://127.0.0.1:${port}`, key = () => randomBytes(32).toString("base64url"), ADMIN = key();
const FRONT = `export default { fetch: (r, env) => (new URL(r.url).pathname.startsWith("/store/") ? env.STORE : env.SITE).fetch(r) };`;
/** between the site and the store: what was asked to be deleted, in order; and it can refuse to delete many at once, as a store that fails midway */
const BETWEEN = `let stop = false, log = []; export default { async fetch(r, env) { const u = new URL(r.url);
  if (u.pathname === "/__stop") { stop = u.search === "?1"; const was = log; log = []; return Response.json(was); }
  const many = r.method === "POST" && u.searchParams.has("delete");
  if (r.method === "DELETE") log.push(u.pathname.split("/").pop()); else if (many) { log.push("many"); if (stop) return new Response("", { status: 503 }); }
  return env.STORE.fetch(r); } };`;
const store = mkdtempSync(join(tmpdir(), "drive-device-")), storeKey = key(), scripts = [siteBundle(join(here, "../site/src/prod.ts")), siteBundle(join(here, "../store/worker.ts"))];
/** the whole site over what `store` holds, with CLOUD_PUT_BACK as given */
const site = (putBack) => new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port, resourcePersistencePath: store,
  workers: [
    { name: "front", modules: true, script: FRONT, compatibilityDate: "2026-10-01", serviceBindings: { SITE: "site", STORE: "store" } },
    { name: "site", modules: true, script: scripts[0], compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_E2E: "1", SYNC_ACCOUNTS: `${A},${B}`, SYNC_URL_KEY: "url-key", DRIVE_STORE_URL: `${base}/store`, DRIVE_STORE_ADMIN: `site:${ADMIN}`, DRIVE_ACCOUNTS: "*", DRIVE_OLD_HOSTS: "1", SITE_ORIGIN: base, ...(putBack ? { CLOUD_PUT_BACK: putBack } : {}) },
      serviceBindings: { ASSETS: "assets", DRIVE_STORE: "between" }, ratelimits: Object.fromEntries(["DRIVE_LIMIT", "DRIVE_HOST_LIMIT", "SYNC_PREAUTH", "SYNC_INGRESS_IP", "SYNC_ACCOUNT_INGRESS"].map((n, i) => [n, { namespace_id: `811${i}`, simple: { limit: 100000, period: 60 } }])),
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true }, SYNC_VOLUME: { className: "SyncVolume", useSQLite: true } } },
    { name: "store", modules: true, script: scripts[1], compatibilityDate: "2026-10-01", r2Buckets: ["BUCKET"], durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
      bindings: { STORE_KEY: storeKey, ADMIN_KEYS: `site:${ADMIN}`, BASE_PATH: "/store", PUBLIC_URL: `${base}/store`, BUCKET_JURISDICTIONS: { sb: "none" } } },
    { name: "between", modules: true, script: BETWEEN, compatibilityDate: "2026-10-01", serviceBindings: { STORE: "store" } },
    { name: "assets", modules: true, script: `export default { fetch: () => new Response("no such page", { status: 404 }) };`, compatibilityDate: "2026-10-01" },
  ],
}));
let mf = site();
try {
  await mf.ready;
  const db = await mf.getD1Database("SHARE_DB", "site"), bucket = await mf.getR2Bucket("BUCKET", "store");
  for (const { path: m } of migrations())
    for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const send = (path, init = {}) => dispatch(mf, base + path, { redirect: "manual", ...init });
  const signIn = async (id) => {
    const r = await send("/auth/dev", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ token: "dev-token", account_id: id }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
  const ask = async (cookie, token, method, path, json, headers = {}) => {
    const r = await send(path.startsWith("/") ? path : "/api/drive/v1/" + path, { method, headers: { cookie, origin: base, ...(token ? { authorization: "Bearer " + token } : {}), ...(json === undefined ? {} : { "content-type": "application/json" }), ...headers }, ...(json === undefined ? {} : { body: JSON.stringify(json) }) });
    const text = await r.text(); let v = {}; try { v = JSON.parse(text); } catch {}
    return { ...(v && typeof v === "object" ? v : {}), status: r.status, text };
  };
  /** H1 signs from the part about removed browsers on; before that its program is an older one */
  let signs1 = false;
  const access = async (grant, volume) => {
    const say = (g, b) => send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${g}` }, body: JSON.stringify(b) }), hk = grant.replace(/^hd_/, "hk_");
    if (!signs1 || hk === grant) return say(grant, {});
    const r = await say(hk, {}), c = r.status === 401 ? (await r.clone().json()).challenge : null;
    return c ? say(hk, { pub: b64u(me1.pub), challenge: c, sig: me1.sign(`sb-drive/1 access ${base} ${H1} ${volume ?? before.volume} ${createHash("sha256").update(hk).digest("hex")} ${c}`) }) : r;
  };
  const asHost = async (grant, volume) => (await access(grant, volume)).status;
  /** what "Delete the copy" sends, as the browser `d` signs it */
  const pressOf = async (d, host, volume, at = Math.floor(Date.now() / 1000)) => ({ host, at, signer: d.id, sig: b64u(await d.sign.sign(new TextEncoder().encode(["sagebrush-folder-delete-v1", e2eIdOf(A), volume, at, d.id].join("\n")))) });
  /** a copy with a file's worth in it, as the host leaves it */
  const fill = (volume) => bucket.put(`vols/${volume}/HEAD`, "head of it");
  /** what each request of a person's gets: turning on, the list, the keys, an object, restoring, and deleting last if wanted */
  const all = async (cookie, token, host, del = false) => {
    const o = [await ask(cookie, token, "GET", `keys?host=${host}`), await ask(cookie, token, "GET", `object?host=${host}&key=HEAD`), await ask(cookie, token, "POST", "hosts", { host }), await ask(cookie, token, "POST", "hosts/restore", { host })];
    if (del) o.push(await ask(cookie, token, "POST", "hosts/delete", { host }));
    return o;
  };
  const codes = (l) => l.map((r) => `${r.status}${r.code ? " " + r.code : ""}`).join();
  const same = (n, what) => Array(n).fill(what).join();

  // ---- without a key chain: the sign-in, as before
  const b1 = await signIn(B), b2 = await signIn(B);
  const plain = await ask(b1, null, "POST", "hosts", { host: H1 });
  await fill(plain.volume);
  const free = await all(b2, null, H1);
  ok(codes(free) === same(4, "200") && free[1].text === "head of it", "no key chain: any browser signed in to the account, with no token", codes(free));
  ok((await ask(b1, null, "GET", "hosts")).hosts?.[0]?.volume === plain.volume, "…and the list says all it knows");
  await ask(b2, null, "POST", "hosts", { host: H2 });
  const theirs = await ask(b2, null, "POST", "hosts/restore", { host: H2 });
  const r1 = await ask(b1, null, "POST", "hosts/restore", { host: H1 }), had = await asHost(r1.grant);
  await ask(b1, null, "POST", "/auth/logout", {});
  ok(had === 200 && (await asHost(r1.grant)) === 401 && (await asHost(free[2].grant)) === 200 && (await asHost(theirs.grant)) === 200, "one browser signed out: what it was given to put a copy back is over; the host saves on, and what the other browser was given goes on", [had, await asHost(r1.grant), await asHost(free[2].grant)]);
  ok(codes(await all(b1, null, H1, true)) === same(5, "401"), "…and that browser gets nothing");
  ok(codes(await all(b2, null, H1)) === same(4, "200"), "…the other one goes on");

  // ---- with one: its devices
  const a1 = await signIn(A), a2 = await signIn(A), before = await ask(a1, null, "POST", "hosts", { host: H1 });
  await fill(before.volume);
  for (const c of [a1, a2]) await send("/api/sync/v1/enable", { method: "POST", headers: { cookie: c, origin: base, "content-type": "application/json" }, body: "{}" });
  const old = await ask(a2, null, "GET", "device");
  ok(old.status === 200 && !!old.token, "no chain yet: a token for the session", old);
  const { ctx, device, genesis, add, remove, recover } = await chainOf(e2eIdOf(A), async (json) => ask(a1, null, "POST", "/api/sync/v1/e2e/chain", json), (c, what) => { if (!c) ok(c, what); });
  const lap = await device("laptop"), phone = await device("phone"), stranger = await device("stranger");
  await genesis(lap); await add(lap, phone);
  const sign = async (d, challenge) => ({ device: d.id, challenge, sig: b64u(await d.sign.sign(cloudTokenMessage({ ...ctx, challenge, signer: d.id }))) });
  const prove = async (cookie, d, headers) => ask(cookie, null, "POST", "device", await sign(d, (await ask(cookie, null, "GET", "device")).challenge), headers);
  const tLap = (await prove(a1, lap)).token, tPhone = (await prove(a2, phone)).token;
  ok(tLap?.startsWith(lap.id + ".") && codes(await all(a1, tLap, H1)) === same(4, "200"), "a device of the chain: everything, with its token");
  ok(codes(await all(a2, tPhone, H1)) === same(4, "200"), "the other one too");
  for (const [what, cookie, token] of [["the sign-in alone", a1, null], ["the session's token from before the chain", a2, old.token], ["another session's token", a2, tLap], ["another device's name before a token", a1, phone.id + tLap.slice(26)]])
    ok(codes(await all(cookie, token, H1, true)) === same(5, "401 device"), `${what}: refused for reading, turning on, restoring and deleting`, codes(await all(cookie, token, H1)));
  const none = await prove(a1, stranger), far = await prove(a1, lap, { origin: "https://elsewhere.example" });
  ok(none.status === 403 && none.code === "device" && /Approve it from another one/.test(none.error) && !none.token && far.status === 403 && !far.token, "a browser that isn't in the chain: no token, and told to be approved", [none, far]);
  await asHost((await ask(a1, tLap, "POST", "hosts", { host: H1 })).grant);
  const short = await ask(a1, null, "GET", "hosts"), long = await ask(a1, tLap, "GET", "hosts");
  ok(JSON.stringify(short.hosts) === JSON.stringify([{ host: H1, opens: false, on: true, signs: false }]) && long.hosts?.[0]?.volume === before.volume, "the list for the sign-in alone: which hosts, and whether each is on", [short, long]);

  // ---- turned on again: what was given out under the grant before writes nothing more
  const creds = async (grant) => (await access(grant)).json();
  const puts = async (c, name) => (await dispatch(mf, ...await signedPut(c, before.volume, name))).status;
  const g0 = await ask(a1, tLap, "POST", "hosts", { host: H1 }), c0 = await creds(g0.grant), first = await puts(c0, "repo/one");
  const g1 = await ask(a1, tLap, "POST", "hosts", { host: H1 }), c1 = await creds(g1.grant), again = [await puts(c0, "repo/two"), await puts(c1, "repo/three")];
  ok(first === 200 && again.join() === "403,200", "turned on again: the access given out under the grant before writes nothing more, the new one's does", [first, again]);
  // …and not before that: one that's refused, or never used, changes nothing
  const on = async () => (await ask(a1, tLap, "GET", "hosts")).hosts[0].on, hashOfRow = async () => (await db.prepare("SELECT grant_hash AS g FROM host_drives WHERE volume = ?1").bind(before.volume).first()).g;
  const waits = await ask(a1, tLap, "POST", "hosts", { host: H1 }), during = [await puts(c1, "repo/four"), await asHost(g1.grant), await on()];
  await db.prepare("UPDATE host_drives SET grant_hash = substr(grant_hash, 1, 67) || '1000000000' || substr(grant_hash, 78) WHERE volume = ?1").bind(before.volume).run();
  const late = [await asHost(waits.grant), await asHost(g1.grant), await puts(c1, "repo/five"), await on(), (await hashOfRow()).length];
  ok(during.join() === "200,200,true" && late.join() === "401,200,200,true,64", "a new grant the host doesn't use: the one before goes on, and after 15 minutes the new one is nothing", [during, late]);
  const back = await ask(a1, tLap, "POST", "hosts", { host: H1 }), no = await ask(a1, null, "POST", "hosts/off", { host: H1, grant: back.grant });
  ok(no.kept === true && (await asHost(back.grant)) === 401 && (await asHost(g1.grant)) === 200 && (await on()) === true, "taken back before the host used it: only that one goes", no);
  const w2 = await ask(a1, tLap, "POST", "hosts", { host: H1 }), all2 = await ask(a1, null, "POST", "hosts/off", { host: H1 });
  ok(all2.ok && !all2.kept && [await asHost(w2.grant), await asHost(g1.grant), await puts(c1, "repo/six")].join() === "401,401,403" && (await hashOfRow()) === null, "\"off\" ends both at once", all2);
  for (const n of ["one", "three", "four", "five"]) await bucket.delete(`vols/${before.volume}/repo/${n}`);

  // ---- removed: at once, signed in still or anew; the host signs from here on; and what was given to put a copy back ends
  signs1 = true;
  const mine = await ask(a2, tPhone, "POST", "hosts/restore", { host: H1 }), g = await ask(a1, tLap, "POST", "hosts", { host: H1 }), was = [await asHost(mine.grant), await asHost(g.grant)], asks = await ask(a2, tPhone, "POST", "hosts", { host: H1 });
  await remove(lap, phone);
  ok((await asHost(asks.grant)) === 401, "…and a grant to save that no host has used yet is nothing");
  ok(was.join() === "200,200" && (await asHost(mine.grant)) === 401 && (await asHost(g.grant)) === 200, "a device removed: what was given to put a copy back is over, the host saves on", [was, await asHost(mine.grant), await asHost(g.grant)]);
  ok(codes(await all(a2, tPhone, H1, true)) === same(5, "403 removed"), "the removed browser, still signed in, with the token it had: refused");
  const a3 = await signIn(A), t3 = await prove(a3, phone);
  ok(t3.status === 403 && !t3.token && codes(await all(a3, null, H1, true)) === same(5, "401 device"), "…and signed in anew: no token, refused", t3);
  ok(codes(await all(a1, tLap, H1)) === same(4, "200"), "the one that stayed goes on");
  const there = (await bucket.list({ prefix: `vols/${before.volume}/` })).objects.length;
  ok(there === 1, "and nothing of the copy went", there);

  // ---- a device leaves while the database doesn't take the end of what it was given: made up for at the next request
  {
    const again = async () => { const d = await device("phone " + Math.random()); await add(lap, d); const c = await signIn(A); return { d, c, t: (await prove(c, d)).token }; };
    const broken = async (f) => { await db.prepare("CREATE TRIGGER no_end BEFORE UPDATE OF restore_hash ON host_drives WHEN NEW.restore_hash IS NULL BEGIN SELECT RAISE(ABORT, 'not now'); END").run(); try { return await f(); } finally { await db.prepare("DROP TRIGGER no_end").run(); } };
    const reader = async () => (await db.prepare("SELECT restore_hash AS r, grant_hash AS g FROM host_drives WHERE volume = ?1").bind(before.volume).first());
    const reads = async (c) => (await dispatch(mf, ...await signedGet(c, before.volume, "HEAD"))).status;
    const p1 = await again(), r1 = await ask(p1.c, p1.t, "POST", "hosts/restore", { host: H1 }), c1 = await creds(r1.grant), was = await reads(c1);
    await broken(() => remove(lap, p1.d));
    const left = await reader(), said = await asHost(r1.grant), now = await reader();
    ok(was === 200 && !!left.r && said === 401 && now.r === null && (await over(() => reads(c1))), "the end failed as the device left: its grant to read gives nothing, and what was given out for it ends with that request", [was, left, said, now]);
    const p2 = await again(), r2 = await ask(p2.c, p2.t, "POST", "hosts/restore", { host: H1 }), c2 = await creds(r2.grant), w2 = await ask(p2.c, p2.t, "POST", "hosts", { host: H1 });
    await broken(() => remove(lap, p2.d));
    ok((await asHost(w2.grant)) === 401 && (await reader()).g.length === 64 && (await over(() => reads(c2))), "…a new grant to save that waits is nothing either");
    const p3 = await again(), r3 = await ask(p3.c, p3.t, "POST", "hosts/restore", { host: H1 }), c3 = await creds(r3.grant);
    await broken(() => remove(lap, p3.d));
    ok((await asHost(g.grant)) === 200 && (await reader()).r === null && (await asHost(r3.grant)) === 401 && (await over(() => reads(c3))), "…and the host's own next request ends them too, and goes on");
    const p4 = await again(), r4 = await ask(p4.c, p4.t, "POST", "hosts/restore", { host: H1 }), c4 = await creds(r4.grant);
    await broken(() => remove(lap, p4.d));
    await (await mf.getWorker("site")).scheduled({ cron: "17 4 * * *" });
    ok((await reader()).r === null && (await over(() => reads(c4))), "…or the daily job", await reader());
  }

  // ---- a host that doesn't sign: what a browser was handed for it, the browser can use first, and its removal ends that
  {
    const X = "c".repeat(26), volX = (await ask(a1, tLap, "POST", "hosts", { host: X })).volume;
    const bareOf = (grant) => send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${grant}` }, body: "{}" }), creds = async (g) => (await bareOf(g)).json(), asHost = async (g) => (await bareOf(g)).status, puts = async (c, name) => (await dispatch(mf, ...await signedPut(c, volX, name))).status;
    const inOne = async () => { const d = await device("tablet " + Math.random()); await add(lap, d); const c = await signIn(A); return { d, c, t: (await prove(c, d)).token }; };
    const h1 = async () => (await ask(a1, tLap, "GET", "hosts")).hosts.find((h) => h.host === X);
    const x = await inOne(), gx = await ask(x.c, x.t, "POST", "hosts", { host: X }), cx = await creds(gx.grant), w1 = await puts(cx, "repo/x1");
    await remove(lap, x.d);
    const w2 = [await puts(cx, "repo/x2"), await asHost(gx.grant)], said1 = await h1();
    ok(w1 === 200 && w2.join() === "403,401" && said1.on === false && said1.ended === "removed", "a browser uses the host's grant before the host does, then is removed: nothing more is written with it, and the list says why that host is off", [w1, w2, said1]);
    const y = await inOne(), y1 = await ask(y.c, y.t, "POST", "hosts", { host: X }), again1 = await h1(), used = await asHost(y1.grant);
    await ask(y.c, y.t, "POST", "hosts/off", { host: X });
    const said2 = await h1(), y2 = await ask(y.c, y.t, "POST", "hosts", { host: X }), cy = await creds(y2.grant), w3 = await puts(cy, "repo/x3");
    await remove(lap, y.d);
    ok(again1.on === false && !again1.ended && used === 200 && said2.on === false && !said2.ended && w3 === 200 && (await puts(cy, "repo/x4")) === 403 && (await asHost(y2.grant)) === 401, "…the same after \"off\" and turned on again", [again1, used, said2, w3]);
    // (the database didn't take the end of it as the browser was removed)
    const fail = async (f) => { await db.prepare("CREATE TRIGGER no_off BEFORE UPDATE OF grant_hash ON host_drives WHEN NEW.grant_hash IS NULL BEGIN SELECT RAISE(ABORT, 'not now'); END").run(); try { return await f(); } finally { await db.prepare("DROP TRIGGER no_off").run(); } };
    const z = await inOne(), gz = await ask(z.c, z.t, "POST", "hosts", { host: X }), cz = await creds(gz.grant);
    await fail(() => remove(lap, z.d));
    const still = (await h1()).on, at = await asHost(gz.grant);
    ok(still === true && at === 401 && (await puts(cz, "repo/x5")) === 403 && (await h1()).ended === "removed", "…and if its end failed then, at the next request with it", [still, at]);
    const v = await inOne(), gv = await ask(v.c, v.t, "POST", "hosts", { host: X }), cv = await creds(gv.grant);
    await fail(() => remove(lap, v.d));
    await (await mf.getWorker("site")).scheduled({ cron: "17 4 * * *" });
    ok((await puts(cv, "repo/x6")) === 403 && (await h1()).ended === "removed", "…or by the daily job", await h1());
    const u = await ask(a1, tLap, "POST", "hosts", { host: X }), was = await asHost(u.grant);
    ok(was === 200 && (await h1()).on === true && !(await h1()).ended, "turned on by a browser that stays: it saves again", was);
    ok((await asHost(u.grant)) === 200 && (await ask(a1, tLap, "POST", "hosts/delete", await pressOf(lap, X, volX))).status === 200 && (await h1()).goes > 0 && !(await h1()).ended, "…and the copy deleted, on the day that's said");
    const told = await ask(a1, tLap, "GET", "hosts"), it = await h1(); ok(told.days === 7 && it.goes - it.asked === told.days * 86400, "the list says how many days that is, for whoever is asked before the press", [told.days, it]);
  }

  // ---- the page's own way of asking
  const page = (cookie, d) => { const sent = []; return { sent, ask: driveAsk(async () => d && { cloudProof: async (c) => { const { device, sig } = await sign(d, c); return { device, sig }; } }, (u, i = {}) => { sent.push(`${i.method ?? "GET"} ${u.replace("/api/drive/v1/", "").split("?")[0]}`); return send(u, { ...i, headers: { ...i.headers, cookie, origin: base } }); }) }; };
  const url = `/api/drive/v1/object?host=${H1}&key=HEAD`, fails = (p) => p.then(() => null, (e) => e);
  const p1 = page(a1, lap), got = await Promise.all([p1.ask(url), p1.ask(url)]);
  await p1.ask(url);
  ok(got.every((r) => r.status === 200) && p1.sent.filter((x) => x === "POST device").length === 1 && p1.sent.length === 7, "the page: one token for calls that start together, and for those after", p1.sent);
  const e1 = await fails(page(a1, null).ask(url)), e2 = await fails(page(a3, phone).ask(url));
  ok(e1 instanceof NotDevice && e2 instanceof NotDevice, "a browser without a device, and a removed one: said in words", [String(e1), String(e2)]);
  const p2 = page(b2, null);
  ok((await p2.ask(url)).status === 200 && p2.sent.join() === "GET object", "an account without a chain: one request, no token asked for", p2.sent);

  // (the list is never refused: it leaves out which copies they are, and that asks for a token too)
  const said = async (r) => (await r.json()).hosts.every((h) => !!h.volume), hosts = "/api/drive/v1/hosts", why = [], vol = async (p) => (await (await p.ask(hosts, {}, { enough: said, without: (e) => why.push(e instanceof NotDevice) })).json()).hosts?.[0]?.volume;
  const p3 = page(a1, lap), p4 = page(a3, phone), p5 = page(b2, null), v = [await vol(p3), await vol(p4), await vol(p5)];
  ok(v[0] === before.volume && v[1] === undefined && v[2] === plain.volume && why.join() === "true" && p3.sent.join() === "GET hosts,GET device,POST device,GET hosts" && p5.sent.join() === "GET hosts", "the list, where it has to say which copies they are: a device gets its token for it; a removed one has the short list; without a chain nothing more is asked", [v, before.volume, plain.volume, why, p3.sent, p4.sent, p5.sent]);

  // ---- a host that signs
  {
    const me = wire.signer(randomBytes(32)), other = wire.signer(randomBytes(32)), H = wire.idOf(me.pub), hex = (s) => createHash("sha256").update(s).digest("hex");
    const turnOn = () => ask(a1, tLap, "POST", "hosts", { host: H }), g = await turnOn(), vol = g.volume, hk = (x) => x.grant.replace(/^hd_/, "hk_");
    const say = async (grant, body = {}) => { const r = await send("/api/drive/v1/token", { method: "POST", headers: { authorization: `Bearer ${grant}` }, body: JSON.stringify(body) }), v = await r.json(); return { ...v, status: r.status, said: `${r.status}${v.code ? " " + v.code : ""}` }; };
    const proof = (grant, challenge, by = me, o = {}) => ({ pub: b64u(by.pub), challenge, sig: by.sign(["sb-drive/1 access", o.origin ?? base, o.host ?? H, o.volume ?? vol, hex(o.grant ?? grant), o.challenge ?? challenge].join(" ")) });
    const signed = async (grant, by, o) => { const c = await say(grant); return say(grant, proof(grant, c.challenge, by, o)); };
    const write = async (c, name) => (await dispatch(mf, ...await signedPut(c, vol, name))).status, row = async () => (await ask(a1, tLap, "GET", "hosts")).hosts.find((h) => h.host === H);
    const c1 = await say(g.grant), plain1 = await write(c1, "repo/a"), before = await row();
    const asks = await say(hk(g)), still = await say(g.grant);
    ok(c1.status === 200 && plain1 === 200 && before.on && before.signs === false && asks.said === "401 sign" && /^\d{1,16}\.[0-9a-f]{64}$/.test(asks.challenge) && still.status === 200, "a host of before: the grant alone, and the list says that it doesn't sign; asking for a challenge changes nothing", [c1.said, before, asks.said, still.said]);
    const wrong = [];
    for (const [by, o] of [[other], [me, { origin: "https://elsewhere.example" }], [me, { host: H1 }], [me, { volume: "v_other" }], [me, { grant: g.grant }], [me, { challenge: "1.2" }]]) wrong.push((await signed(hk(g), by, o)).said);
    ok(wrong.join() === same(6, "403 key") && (await say(g.grant)).status === 200 && (await row()).signs === false, "another key, site, host, volume, grant or challenge in what's signed: refused, and nothing changes", wrong);
    const ch = (await say(hk(g))).challenge, p = proof(hk(g), ch), first = await say(hk(g), p), twice = await say(hk(g), p), next = await say(hk(g), proof(hk(g), twice.challenge));
    ok(first.status === 200 && (await write(first, "repo/b")) === 200 && twice.said === "401 sign" && twice.challenge !== ch && next.status === 200, "its own signature gives access, once; the same again is answered with a new challenge", [first.said, twice.said, next.said]);
    const alone = await say(g.grant);
    ok(alone.said === "403 program" && (await write(c1, "repo/c")) === 403 && (await row()).signs === true, "from then on the grant alone gives nothing, and what was given out for it is over", [alone, await row()]);
    const old = Date.now() - 125_000, stale = await say(hk(g), proof(hk(g), `${old}.${"0".repeat(64)}`)), forged = await say(hk(g), proof(hk(g), `${Date.now()}.${"0".repeat(64)}`));
    const theirs = await say("hk_" + "x".repeat(43)), both = await Promise.all([1, 2].map(async () => { const c = await say(hk(g)); return say(hk(g), proof(hk(g), c.challenge)); }));
    ok(stale.said === "401 sign" && forged.said === "401 sign" && theirs.said === "401" && theirs.error === "no such grant" && both.some((r) => r.status === 200) && both.every((r) => ["200", "401 sign"].includes(r.said)), "a late or made up challenge: a new one; a grant never given: no such grant; two at once: each access has a challenge of its own", [stale.said, forged.said, theirs, both.map((r) => r.said)]);
    // (turned on again: the host signs for the old one till it uses the new one, and then for that)
    const g2 = await turnOn(), during = await signed(hk(g)), bare = await say(g.grant), now = await signed(hk(g2)), after = [await signed(hk(g)), await say(g2.grant)];
    ok(during.status === 200 && bare.said === "403 program" && now.status === 200 && after.map((r) => r.said).join() === "401,403 program" && (await write(during, "repo/d")) === 403 && (await write(now, "repo/e")) === 200, "turned on again: signed for from its first use, and the one before is over then", [during.said, bare.said, now.said, after.map((r) => r.said)]);
    // (a site from before this knows a grant by its hash alone: the row has it as ever, so there the grant itself goes on)
    const kept = async () => db.prepare("SELECT grant_hash AS g, ended_hash AS e FROM host_drives WHERE volume = ?1").bind(vol).first(), k1 = await kept();
    ok(k1.g === hex(g2.grant) && /^;\d+$/.test(k1.e), "what an older site looks for is there, unchanged", k1);
    const g3 = await turnOn(), first3 = await say(g3.grant), old2 = await signed(hk(g2)), off3 = await ask(a1, null, "POST", "hosts/off", { host: H }), row3 = await row(), g4 = await turnOn(), bare4 = await say(g4.grant), now4 = await signed(hk(g4));
    ok([first3, old2, bare4, now4].map((r) => r.said).join() === "403 program,200,403 program,200" && off3.ok && !row3.on && row3.signs, "a host that signed once does so for a new grant too, also after \"off\": the grant alone never gives anything again", [first3.said, old2.said, off3, row3, bare4.said, now4.said]);
    const off = await ask(a1, null, "POST", "hosts/off", { host: H, grant: hk(g4) }), gone = await say(hk(g4)), twiceOff = await ask(a1, null, "POST", "hosts/off", { host: H, grant: g2.grant });
    ok(off.status === 200 && gone.said === "401" && gone.error === "no such grant" && twiceOff.status === 409, "turned off, by either form of the grant: no challenge any more", [off, gone, twiceOff]);
    // ("Delete the copy" and "Keep it": saving ends with the press, and that the host signs stays as it was)
    const g5 = await turnOn(), on5 = await signed(hk(g5)), at = Math.floor(Date.now() / 1000), pressed = await ask(a1, tLap, "POST", "hosts/delete", await pressOf(lap, H, vol, at));
    const row5 = await row(), over5 = await signed(hk(g5)), stays5 = await ask(a1, tLap, "POST", "hosts/keep", { host: H }), g6 = await turnOn(), bare6 = await say(g6.grant), now6 = await signed(hk(g6));
    ok(on5.status === 200 && pressed.done === false && pressed.goes > at && row5.signs && !row5.on && over5.said === "401" && stays5.ok && bare6.said === "403 program" && now6.status === 200, "deleted and kept: it has to sign after that too, the grant alone gives nothing", [on5.said, pressed, row5, over5.said, stays5, bare6.said, now6.said]);
  }

  // ---- "off" needs the sign-in alone
  const off = await ask(a3, null, "POST", "hosts/off", { host: H1 });
  ok(off.status === 200 && (await asHost(g.grant)) === 401, "\"off\" with the sign-in alone: the host gets nothing more", off);

  // ---- "Delete the copy": seven days, and "Keep it"
  const DAY = 86400, sec = () => Math.floor(Date.now() / 1000), account = e2eIdOf(A), objects = async () => (await bucket.list({ prefix: `vols/${before.volume}/` })).objects.length;
  const signed = async (d, more = {}) => { const p = { volume: before.volume, at: sec(), account, by: d.id, ...more }; return { host: H1, at: p.at, signer: p.by, sig: b64u(await d.sign.sign(new TextEncoder().encode(["sagebrush-folder-delete-v1", p.account, p.volume, p.at, p.by].join("\n")))) }; };
  const press = async (d, more) => ask(a1, tLap, "POST", "hosts/delete", await signed(d, more)), rowNow = () => db.prepare("SELECT * FROM host_drives WHERE volume = ?1").bind(before.volume).first(), daily = async () => { await (await mf.getWorker("site")).scheduled({ cron: "23 4 * * *" }); };
  const past = (n) => db.prepare("UPDATE host_drives SET goes = goes - ?2 WHERE volume = ?1").bind(before.volume, n * DAY).run(), listed = async () => (await ask(a1, tLap, "GET", "hosts")).hosts.find((x) => x.host === H1), keep = () => ask(a1, tLap, "POST", "hosts/keep", { host: H1 });
  const newAge = (ms) => db.prepare("UPDATE sessions SET reauth_ms = ?1 WHERE account_id = ?2").bind(ms, A).run();
  await newAge(null); const stale = await press(lap); await newAge(Date.now());
  ok(stale.status === 401 && stale.error === "fresh_auth_required" && (await rowNow()).goes === null, "deleting it wants a recent sign-in", stale);
  const wrong = [];
  for (const b of [{ host: H1 }, await signed(phone), await signed(lap, { at: sec() - 3600 }), await signed(lap, { volume: "x" }), await signed(phone, { by: lap.id }), { ...(await signed(lap)), at: sec() + 5 }, await signed(lap, { account: e2eIdOf(B) })]) wrong.push(await ask(a1, tLap, "POST", "hosts/delete", b));
  ok(wrong.every((r) => r.status === 403 && r.code === "signature") && (await rowNow()).goes === null, "no signature, a removed browser's, one of an hour ago, of another copy, another time or another account: refused", wrong);
  const saves = await ask(a1, tLap, "POST", "hosts", { host: H1 }), cs = await creds(saves.grant), wrote = await puts(cs, "repo/seven"), reads = await ask(a1, tLap, "POST", "hosts/restore", { host: H1 });
  const one = await press(lap), again2 = await ask(a1, tLap, "POST", "hosts/delete", { host: H1 }), l1 = await listed();
  ok(wrote === 200 && one.status === 200 && one.done === false && Math.abs(one.goes - sec() - 7 * DAY) < 60 && again2.goes === one.goes && l1.goes === one.goes && l1.asked === one.asked && l1.on === false && !l1.stands, "pressed: the day it goes, seven days on; pressed again: the same day", [one, again2, l1]);
  ok((await puts(cs, "repo/eight")) === 403 && (await asHost(saves.grant)) === 401 && (await asHost(reads.grant)) === 200 && (await ask(a1, tLap, "GET", `object?host=${H1}&key=HEAD`)).status === 200, "saving ends with the press, reading and putting back go on");
  const more = await ask(a1, tLap, "POST", "hosts", { host: H1 }); ok(more.status === 409 && more.code === "going", "it isn't turned on while it's to go", more);
  await past(6.9); await daily(); const n6 = await objects(); ok(n6 === 2 && (await rowNow()).deleting === null, "not a moment before its day", n6);
  const seenAlone = (await ask(a3, null, "GET", "hosts")).hosts.find((x) => x.host === H1), day = (await listed()).goes, alone = await ask(a3, null, "POST", "hosts/keep", { host: H1 }), l2 = await listed();
  ok(seenAlone.goes === day && seenAlone.volume === undefined && alone.status === 200 && l2.goes === undefined, "a sign-in without a device sees the day it goes, and can keep it", [seenAlone, alone, l2]);
  await press(lap); const kept1 = await keep(), l3a = await listed();
  await past(9); await daily(); ok(kept1.ok && l3a.goes === undefined && !l3a.on && (await objects()) === 2 && (await asHost(saves.grant)) === 401 && (await keep()).ok, "Keep it, from a device: it stays, and saving is off till it's turned on", [kept1, l3a]);
  const back2 = await ask(a1, tLap, "POST", "hosts", { host: H1 }); ok((await asHost(back2.grant)) === 200, "…and is turned on again as ever");
  // the database was set back: the press stands still, however long, till it's made anew
  await press(lap); await past(8); await db.prepare("UPDATE host_drives SET put_back = 'before' WHERE volume = ?1").bind(before.volume).run(); await daily();
  const l3 = await listed(); ok((await objects()) === 2 && l3.stands === true && (await rowNow()).deleting === null, "a press from before the database was set back deletes nothing", l3);
  const anew = await press(lap); ok(Math.abs(anew.goes - sec() - 7 * DAY) < 60 && !(await listed()).stands, "pressed anew: seven new days", anew);
  // the browser that pressed is removed before the day
  const spare = await device("spare"); await add(lap, spare); await keep(); await press(lap); await db.prepare("UPDATE host_drives SET press = ?2 WHERE volume = ?1").bind(before.volume, JSON.stringify(await signed(spare))).run(); await remove(lap, spare); await past(8); await daily();
  ok((await objects()) === 2 && (await listed()).goes === undefined, "pressed by a browser that was removed since: the copy stays", await rowNow());
  // …and its day comes
  await press(lap); await past(7); await daily(); const record = await db.prepare("SELECT * FROM host_drives_gone WHERE volume = ?1").bind(before.volume).first();
  ok((await objects()) === 0 && (await rowNow()) === null && record?.gone >= record?.asked && JSON.parse(record.press).signer === lap.id && (await keep()).status === 404, "after seven days the daily job deletes it, and a lasting record says so", record);
  ok((await bucket.list({ prefix: "vols/" })).objects.length > 0 && (await ask(b2, null, "GET", `object?host=${H1}&key=HEAD`)).status === 200, "another account's copy isn't touched");
  const fresh = await ask(a1, tLap, "POST", "hosts", { host: H1 }), undone = await ask(a1, tLap, "POST", "hosts/delete", { host: H1, grant: fresh.grant }); ok(fresh.made && undone.done === true && !(await listed()), "a place that no host has used goes at once, by its own grant", undone);

  // ---- a browser added less than seven days ago, however it came in: it can't delete yet; the one the key chain began with can
  const made = await ask(a1, tLap, "POST", "hosts", { host: H1 }), V = made.volume, used = await asHost(made.grant, V);
  await bucket.put(`vols/${V}/HEAD`, "head of it");
  const code = await device("by the code"), its = await device("let in by that one"); const added = await device("let in by an old one"); await add(lap, added); await recover(code); await add(code, its);
  const at7 = async (sql, ...v) => (await mf.getD1Database("SHARE_DB", "site")).prepare(sql).bind(V, ...v).run(), left = async () => (await (await mf.getR2Bucket("BUCKET", "store")).list({ prefix: `vols/${V}/` })).objects.length;
  const on7 = async (d) => ask(a1, tLap, "POST", "hosts/delete", await signed(d, { volume: V })), row7 = async () => (await mf.getD1Database("SHARE_DB", "site")).prepare("SELECT * FROM host_drives WHERE volume = ?1").bind(V).first();
  const early = [await on7(code), await on7(its), await on7(added)], still = await row7(), asEver = await on7(lap);
  ok(early.every((r) => r.other === true && r.until > sec() + 6.9 * DAY && r.until <= sec() + 7 * DAY + 1), "…it's told from when it can, and that an older one can now", early);
  // (a press that is a new browser's when its day comes: nothing goes, and it waits)
  await at7("UPDATE host_drives SET goes = 1, press = ?2 WHERE volume = ?1", JSON.stringify(await signed(its, { volume: V }))); await daily(); const waits7 = [(await row7())?.deleting, (await row7())?.goes, await left()];
  ok(waits7.join() === ",1,1", "a new browser's press begins nothing when its day comes", waits7); await keep();
  ok(used === 200 && early.every((r) => r.status === 403 && r.code === "new") && still.goes === null && still.grant_hash !== null && asEver.status === 200, "a browser that came in by the recovery code, one it let in, and one an old browser let in: refused for a week; the first one isn't", [early, still, asEver]);
  const restart = async (putBack, between = () => {}) => { await mf.dispose(); between(); mf = site(putBack); await mf.ready; };
  const sqlite = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sqlite(join(d, e.name)) : e.name.endsWith(".sqlite") ? [join(d, e.name)] : []));
  let aged = 0;
  await restart("", () => { for (const f of sqlite(store)) { const q = new DatabaseSync(f); if (q.prepare("SELECT 1 FROM sqlite_master WHERE name = 'e2e_times'").get()) aged += Number(q.prepare("UPDATE e2e_times SET at = at - ?").run(8 * DAY * 1000).changes); q.close(); } });
  const later = [await on7(its), await keep(), await on7(code), await keep(), await on7(added)];
  ok(aged > 0 && later.every((r) => r.status === 200), "…and after it they're like any other", [aged, later]);

  // ---- the database set back: the first daily job counts a new life before it looks at any press, and an old value isn't an old life
  const due = async () => (await mf.getD1Database("SHARE_DB", "site")).prepare("UPDATE host_drives SET goes = 1 WHERE volume = ?1").bind(V).run();
  await due(); await restart("1"); await daily(); const life1 = [await left(), (await row7())?.deleting, (await listed())?.stands];
  await restart(""); await daily(); const life2 = [await left(), (await row7())?.deleting, (await listed())?.stands];
  ok([life1, life2].every((l) => l.join() === "1,,true"), "the database set back: the first daily job after it deletes nothing pressed before, nor does one with the setting as it was", [life1, life2]);
  // …set back in the middle of the seven days, and after the deletion had begun: every file is there, and "Keep it" works
  await on7(lap); await restart("3"); await daily(); const mid = [await left(), (await listed())?.stands, (await keep()).ok, (await listed())?.goes];
  ok(mid.join() === "1,true,true,", "set back in the middle of the days: the file is there, and it can be kept", mid);
  await on7(lap); await at7("UPDATE host_drives SET goes = 1, deleting = 1 WHERE volume = ?1"); await restart("4"); await daily(); const begun = [await left(), (await row7())?.deleting, (await listed())?.stands];
  ok(begun.join() === "1,,true", "set back after the deletion had begun: nothing goes, and it's a press again that waits for its person", begun);
  await at7("UPDATE host_drives SET deleting = 1, put_back = 'x' WHERE volume = ?1"); const seen = [(await listed())?.stands, (await keep()).ok, await left(), (await row7())?.deleting];
  ok(seen.join() === "true,true,1,", "…also where the person looks before the daily job does", seen);
  await on7(lap); await at7("UPDATE host_drives SET deleting = 1, put_back = 'x' WHERE volume = ?1"); await on7(lap); const fresh7 = await row7();
  ok(fresh7.deleting === null && fresh7.goes > sec() + 6 * DAY, "…and pressed anew it has seven new days", fresh7);
  await at7("UPDATE host_drives SET deleting = 1, put_back = 'x' WHERE volume = ?1"); const kept7 = [(await keep()).ok, (await row7())?.deleting, await left()];
  ok(kept7.join() === "true,,1", "…\"Keep it\" works there without a look before", kept7);
  await on7(lap); await at7("UPDATE host_drives SET deleting = 1, put_back = 'x' WHERE volume = ?1"); const on1 = await ask(a1, tLap, "POST", "hosts", { host: H1 });
  ok(on1.status === 409 && on1.code === "going", "…and saving isn't turned on beside it, in a second place", on1);
  // (the host has a newer place in what was set back: the older one doesn't come up beside it)
  const D8 = await mf.getD1Database("SHARE_DB", "site"), newer = V.slice(0, -4) + (V.endsWith("2222") ? "3333" : "2222");
  await at7("UPDATE host_drives SET goes = 1, deleting = 1, put_back = 'x' WHERE volume = ?1");
  await D8.prepare("INSERT INTO host_drives (volume, account_id, host, created) SELECT ?2, account_id, host, created + 1 FROM host_drives WHERE volume = ?1").bind(V, newer).run().catch((e) => ok(false, "(a second place)", String(e)));
  // (and another's, whose turn is the same night)
  const other = V.slice(0, -4) + (V.endsWith("4444") ? "5555" : "4444"), T8 = await mf.getDurableObjectNamespace("SYNC_VOLUME", "site");
  await D8.prepare("INSERT INTO host_drives (volume, account_id, host, created, deleting, put_back) VALUES (?1, '', '', 1, 1, ?2)").bind(other, (await T8.get(T8.idFromName("site:trims")).siteLifeSince({ value: "4" })).life).run();
  await daily(); const two = [(await row7())?.deleting, await left(), (await D8.prepare("SELECT 1 AS x FROM host_drives WHERE volume = ?1").bind(other).first())?.x];
  ok(two.join() === "1,1,", "a copy that has a newer one beside it stays as it is: nothing goes, there aren't two, and the night's other work is done", two);
  await D8.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(newer).run(); await daily();
  // …since when there is this life of the database, for a deletion of an account that was asked for before
  const trims = async () => { const ns = await mf.getDurableObjectNamespace("SYNC_VOLUME", "site"), t = ns.get(ns.idFromName("site:trims")); return [await t.siteLifeSince({ value: "4" }), await t.siteLifeSince({ value: "9" }), await t.siteLifeSince({ value: "4" })]; }, lives = await trims();
  ok(lives.every((l) => l.at > sec() - 600 && l.at <= sec() + 1) && new Set(lives.map((l) => l.life)).size === 3, "each life of the database has its beginning", lives);
  await daily(); await on7(lap);
  // …a closed account's copy, whose emptying had begun
  const D7 = await mf.getD1Database("SHARE_DB", "site"), B7 = await mf.getR2Bucket("BUCKET", "store"), W = V.slice(0, -4) + (V.endsWith("0000") ? "1111" : "0000"), there7 = async () => (await B7.list({ prefix: `vols/${W}/` })).objects.length;
  await B7.put(`vols/${W}/HEAD`, "of a closed account"); await D7.prepare("INSERT INTO host_drives (volume, account_id, host, created, deleting, put_back) VALUES (?1, '', '', 1, 1, 'x')").bind(W).run();
  await daily(); const stays7 = await there7(); await D7.prepare("UPDATE host_drives SET put_back = (SELECT put_back FROM host_drives WHERE volume = ?2) WHERE volume = ?1").bind(W, V).run(); await daily();
  ok(stays7 === 1 && (await there7()) === 0 && (await left()) === 1, "a closed account's copies stand still too, until one of us has looked", stays7);
  // …files that were there when it was set back, and are gone: the copy is listed, but not as whole
  const B9 = () => mf.getR2Bucket("BUCKET", "store"), stop = async (on) => (await (await mf.getWorker("between")).fetch(`http://between/__stop?${on ? 1 : 0}`)).json(), mark9 = async () => { const x = await listed(); return [x?.whole, typeof x?.doubt, x?.stands, x?.goes === undefined]; };
  await keep(); for (let i = 0; i < 6; i++) await (await B9()).put(`vols/${V}/repo/data/${i}`, "x");
  const good = await mark9();
  await on7(lap); await due(); await stop(true); await daily(); const order = await stop(false), cut = [(await row7())?.deleting > 0, await left(), !!(await (await B9()).head(`vols/${V}/HEAD`))];
  ok(order[0] === "HEAD" && order[1] === "many" && cut.join() === "true,6,false", "HEAD is deleted first, by itself: stopped after it, every other file is there and HEAD isn't", [order, cut]);
  for (const i of [0, 1]) await (await B9()).delete(`vols/${V}/repo/data/${i}`);
  await at7("UPDATE host_drives SET last_used = 5, created = 5 WHERE volume = ?1"); await restart("5"); const begun9 = await mark9(), alone9 = (await ask(a3, null, "GET", "hosts")).hosts.find((x) => x.host === H1), kept9 = await ask(a3, null, "POST", "hosts/keep", { host: H1 }), after9 = await mark9();
  ok(good.join() === ",undefined,,true" && begun9.join() === "false,number,true,false" && alone9.whole === false && kept9.ok && after9.join() === "false,number,,true" && (await left()) === 4, "a third of the files gone, the database set back, \"Keep it\": listed as one that may not be whole, before and after", [good, begun9, alone9, kept9, after9]);
  // …also where what came back is from before the press
  await at7("UPDATE host_drives SET doubt = NULL, seen = NULL WHERE volume = ?1"); await restart("6"); await daily(); const early9 = await row7(), l9 = await listed();
  ok(early9.doubt > 0 && l9.whole === false && l9.goes === undefined, "…and one set back to before the press, by the daily job too", [early9, l9]);
  const no9 = [await ask(a3, null, "POST", "hosts/whole", { host: H1, doubt: l9.doubt }), await ask(a1, tLap, "POST", "hosts/whole", { host: H1, doubt: l9.doubt - 1 }), await ask(a1, tLap, "POST", "hosts/whole", { host: H1 })].map((r) => r.status), still9 = await mark9(), yes9 = await ask(a1, tLap, "POST", "hosts/whole", { host: H1, doubt: l9.doubt }), clean9 = await mark9();
  ok(no9.join() === "401,409,400" && still9[0] === false && yes9.ok && clean9.join() === ",undefined,,true", "it's whole again once a device has read it whole, and only then", [no9, still9, yes9, clean9]);
  // …one that has its HEAD is whole, and one made since isn't looked at
  await (await B9()).put(`vols/${V}/HEAD`, "head of it"); await restart("7"); const ok9 = await mark9(), seen9 = (await row7()).seen; await (await B9()).delete(`vols/${V}/HEAD`); await at7("UPDATE host_drives SET created = ?2, seen = NULL WHERE volume = ?1", sec() + 5); const made9 = await mark9();
  ok(ok9.join() === ",undefined,,true" && seen9 && made9.join() === ",undefined,,true", "a copy whose HEAD is there is whole; one made since then, before its first save, isn't doubted", [ok9, seen9, made9]);
  await at7("UPDATE host_drives SET created = 5 WHERE volume = ?1"); await (await B9()).put(`vols/${V}/HEAD`, "head of it");
  const last = await on7(lap); await due(); await daily(); ok(last.status === 200 && (await left()) === 0 && (await row7()) === null, "…and pressed anew, it goes on its day", last);

  {
  // ---- a new copy beside one that is going
  const Dn = await mf.getD1Database("SHARE_DB", "site"), Bn = await mf.getR2Bucket("BUCKET", "store"), files = async (v) => (await Bn.list({ prefix: `vols/${v}/` })).objects.length, put = async (v) => { await Bn.put(`vols/${v}/HEAD`, "head of " + v); await Bn.put(`vols/${v}/repo/keys/k`, "k"); await Dn.prepare("UPDATE host_drives SET last_used = 5 WHERE volume = ?1").bind(v).run(); };
  const make = (more = {}) => ask(a1, tLap, "POST", "hosts", { host: H1, ...more }), del = async (volume, more = {}) => ask(a1, tLap, "POST", "hosts/delete", { ...(await signed(lap, { volume })), ...more }), listB = async (t = tLap) => { const l = await ask(a1, t, "GET", "hosts"), of = (x) => x?.filter((h) => h.host === H1); return { hosts: of(l.hosts), ...(l.aside ? { aside: of(l.aside) } : {}) }; };
  const old1 = await make(); await put(old1.volume); await del(old1.volume);
  const plain = await make(), new1 = await make({ beside: true }), l1 = await listB(), at1 = l1.aside?.[0];
  ok(plain.status === 409 && plain.code === "going" && new1.status === 200 && new1.made === true && new1.volume !== old1.volume, "a new copy beside one that is going, only if it's asked for: another volume", [plain, new1]);
  ok(l1.hosts.length === 1 && l1.hosts[0].volume === new1.volume && l1.hosts[0].goes === undefined && l1.aside.length === 1 && at1.volume === old1.volume && at1.goes > sec() + 6 * DAY && at1.on === false && at1.aside > sec() - 600, "the list has both, the older one apart, with its day", l1);
  await put(new1.volume);
  const l2 = await listB(null); ok(l2.aside?.length === 1 && l2.aside[0].goes === at1.goes && !("volume" in l2.aside[0]) && !("volume" in l2.hosts[0]), "a sign-in alone sees that there is one, and its day", l2);
  const got = async (more) => { const r = await send(`/api/drive/v1/object?host=${H1}&key=HEAD${more}`, { headers: { cookie: a1, authorization: `Bearer ${tLap}`, "sec-fetch-site": "same-origin" } }); return [r.status, (await r.text()).slice(0, 80)]; }, both = [await got(""), await got(`&aside=${at1.aside}`), await got(`&aside=${at1.aside + 1}`)];
  ok(both[0][1] === "head of " + new1.volume && both[1][1] === "head of " + old1.volume && both[2][0] === 404, "each is read by its own place", both);
  await del(new1.volume); const third = await make({ beside: true });
  ok(third.status === 409 && third.code === "beside" && third.until === at1.goes && (await files(old1.volume)) === 2, "a third one isn't made while the first is going, and it's said until when", third);
  const k0 = await ask(a1, null, "POST", "hosts/keep", { host: H1 }), l3 = await listB(); ok(k0.ok && l3.hosts[0].goes === undefined && l3.hosts[0].kept > sec() - 600 && l3.aside[0].goes === at1.goes && l3.aside[0].kept === undefined, "\"Keep it\" takes back the one it names, not the other; and since when is said", l3);
  const k1 = await ask(a1, null, "POST", "hosts/keep", { host: H1, aside: at1.aside }), never = await make({ aside: at1.aside }), l4 = await listB();
  ok(k1.ok && l4.aside[0].goes === undefined && l4.aside[0].kept > 0 && l4.aside[0].on === false && l4.hosts[0].volume === new1.volume && never.status === 409 && never.code === "aside", "the older one is kept too, and nothing is ever saved to it again", [l4, never]);
  // (a kept one is one too: none is set apart beside it)
  await del(new1.volume); const kept = await make({ beside: true }), l4b = await listB();
  ok(kept.status === 409 && kept.code === "beside" && !("until" in kept) && /was kept/.test(kept.error) && l4b.aside.length === 1 && l4b.aside[0].volume === old1.volume && l4b.hosts[0].volume === new1.volume && l4b.hosts[0].goes > 0, "nor is a third one made while the older one is kept: one older copy at most", [kept, l4b]);
  await ask(a1, null, "POST", "hosts/keep", { host: H1 });
  // (the older one again, on its day: it goes, the newer one is whole)
  await del(old1.volume, { aside: at1.aside }); await Dn.prepare("UPDATE host_drives SET goes = 1 WHERE volume = ?1").bind(old1.volume).run(); await daily(); const l5 = await listB();
  ok((await files(old1.volume)) === 0 && (await files(new1.volume)) === 2 && l5.aside === undefined && l5.hosts[0].volume === new1.volume, "on its day the older one goes, and only that", [await files(old1.volume), await files(new1.volume), l5]);
  // (one that may be the only one; and no room for another copy: nothing is set apart then)
  await del(new1.volume); await Dn.prepare("UPDATE host_drives SET held = 'h', held_state = 'begun' WHERE volume = ?1").bind(new1.volume).run(); const held = await make({ beside: true }); await Dn.prepare("UPDATE host_drives SET held = NULL, held_state = NULL WHERE volume = ?1").bind(new1.volume).run();
  const spare = (i) => `v_spare${i}`; for (let i = 0; i < 39; i++) await Dn.prepare("INSERT INTO host_drives (volume, account_id, host, created, deleting) VALUES (?1, ?2, ?3, 1, 1)").bind(spare(i), A, "y".repeat(26)).run();
  const crowd = await make({ beside: true }), l6 = await listB(); await Dn.prepare("DELETE FROM host_drives WHERE volume LIKE 'v_spare%'").run();
  ok(held.code === "held" && crowd.status === 409 && l6.aside === undefined && l6.hosts[0].volume === new1.volume && l6.hosts[0].goes > 0, "none beside a folder that was put away, nor where there's no room: the one there stays in its place", [held, crowd, l6]);
  // (asked for twice at once: one new copy, and one set apart)
  const pair = await Promise.all([make({ beside: true }), make({ beside: true })]), lp = await listB(), made = pair.filter((r) => r.status === 200);
  ok(made.length >= 1 && new Set(made.map((r) => r.volume)).size === 1 && made.filter((r) => r.made).length <= 1 && lp.hosts.length === 1 && lp.hosts[0].volume === made[0].volume && lp.aside.length === 1 && lp.aside[0].volume === new1.volume, "two of them at once make one new copy, and set one apart", [pair, lp]);
  await Dn.prepare("DELETE FROM host_drives WHERE volume = ?1").bind(made[0].volume).run(); await Dn.prepare("UPDATE host_drives SET aside = NULL WHERE volume = ?1").bind(new1.volume).run();
  // (a press from before the database was set back has no day: no other beside it)
  await Dn.prepare("UPDATE host_drives SET put_back = 'x' WHERE volume = ?1").bind(new1.volume).run(); const stands = await make({ beside: true }), l7 = await listB();
  ok(stands.status === 409 && stands.code === "going" && l7.aside === undefined && l7.hosts[0].stands === true, "nor beside one whose deletion stands still", [stands, l7]);
  }
} catch (e) { failures++; console.log("FAIL", e); }
clearTimeout(watchdog);
await mf.dispose();
rmSync(store, { recursive: true, force: true });
console.log(failures ? `drive-device: ${failures} of ${count} failed` : `drive-device: all ${count} passed`);
process.exit(failures ? 1 : 0);
