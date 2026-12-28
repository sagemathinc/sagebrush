// ci: web-sync.13 order=60 runner=bun
// sb-store's Worker entry (web/cloud/store/worker.ts, bundled) in workerd through Miniflare, with R2 simulated: the same
// requests the handler's unit suite makes on the disk backend, here through the R2 backend:
//   a volume is made; tokens minted with the owner key (rw, ro, prune); a create-only PUT, and the second one refused
//   (412); HEAD moved by compare-and-swap, a stale If-Match refused; a Range GET; ListObjectsV2; rw and ro can't
//   delete; prune keeps a fresh pack and can't delete HEAD; cleanup deletes the pack; a wrong secret and an unsigned request are refused.
//   bun web/cloud/store/test/test-store-worker.mjs      (Miniflare from web/cloud/site: `cd web/cloud/site && npm ci`;
//                                                        or SB_MINIFLARE_DIR=<a miniflare package directory>)
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { ownerSig, sha, signRequest } from "./store-sign.mjs";
import { dispatch } from "../../../miniflare-dispatch.mjs";

const HERE = new URL(".", import.meta.url).pathname;
let failures = 0, passes = 0;
const ok = (c, m, d) => {
  console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + (typeof d === "string" ? d : JSON.stringify(d)).slice(0, 400) : ""));
  if (c) passes++;
  else failures++;
};

const T = mkdtempSync(join(tmpdir(), "sbstore-w-"));
const ADMIN = randomBytes(32).toString("base64url");
const built = await Bun.build({ entrypoints: [join(HERE, "../worker.ts")], target: "browser", format: "esm", external: ["cloudflare:workers"] });
if (!built.success) {
  console.log("FAIL the Worker entry doesn't bundle", built.logs);
  process.exit(1);
}
const script = await built.outputs[0].text();

const req = process.env.SB_MINIFLARE_DIR
  ? createRequire(join(process.env.SB_MINIFLARE_DIR, "package.json"))
  : createRequire(join(HERE, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = req("miniflare");
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: 0,
  resourcePersistencePath: join(T, "persist"),
  workers: [{
    name: "store", modules: true, script, compatibilityDate: "2026-10-01",
    r2Buckets: ["BUCKET"],
    durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
    bindings: { STORE_KEY: randomBytes(32).toString("base64url"), ADMIN_KEY: ADMIN, OPEN_CREATE: "1", BUCKET_JURISDICTIONS: { sb: "none" } },
  }],
}));
const B = (await mf.ready).origin;
const call = async (url, init) => {
  const r = await dispatch(mf, url, init);
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const codeOf = (r) => r.text.match(/<Code>([^<]*)<\/Code>/)?.[1] ?? r.headers.get("x-sb-error");

try {
  // ---- a volume, and its owner's tokens ----
  const v = await call(B + "/v1/volumes", { method: "POST", body: "{}" });
  ok(v.status === 200, "a volume is made", v.text);
  const vol = JSON.parse(v.text);
  ok(/^v_[a-z2-7]{22}$/.test(vol.volume) && vol.bucket === "sb" && vol.endpoint === B + "/s3", "…with its id, bucket and endpoint", vol);
  const mint = async (mode) => {
    const t = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ volume: vol.volume, mode });
    const r = await call(B + "/v1/tokens", {
      method: "POST", body,
      headers: { "x-sb-time": t, authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\n${mode}\n${t}\n${sha(body)}`) },
    });
    ok(r.status === 200, `a ${mode} token is minted with the owner key`, r.text);
    return JSON.parse(r.text);
  };
  const rw = await mint("rw"), ro = await mint("ro"), prune = await mint("prune");
  const P = `${B}/s3/sb/vols/${vol.volume}/`;
  const s3 = (cred, method, rel, o = {}) => call(...signRequest(cred, method, P + rel, o));

  // ---- writes ----
  const pack = randomBytes(5000).toString("hex");
  let r = await s3(rw, "PUT", "repo/data/ab/pack1", { body: pack, headers: { "if-none-match": "*" } });
  ok(r.status === 200 && /^"[^"]+"$/.test(r.headers.get("etag") ?? ""), "a create-only PUT of a pack (R2)", r.text);
  r = await s3(rw, "PUT", "repo/data/ab/pack1", { body: pack, headers: { "if-none-match": "*" } });
  ok(r.status === 412, "the same key again: 412, never replaced", r.status);
  r = await s3(rw, "PUT", "HEAD", { body: "h1", headers: { "if-none-match": "*" } });
  const e1 = r.headers.get("etag");
  ok(r.status === 200, "HEAD created");
  r = await s3(rw, "PUT", "HEAD", { body: "h2", headers: { "if-match": e1 } });
  ok(r.status === 200, "HEAD moved by compare-and-swap");
  r = await s3(rw, "PUT", "HEAD", { body: "h3", headers: { "if-match": e1 } });
  ok(r.status === 412, "a stale If-Match: 412", r.status);
  r = await s3(ro, "GET", "HEAD");
  ok(r.status === 200 && r.text === "h2", "ro reads HEAD as the winner wrote it", r.text);

  // ---- R2's own checksum: a body that isn't the signed SHA-256 is the request's error (400), not the store's ----
  r = await s3(rw, "PUT", "repo/data/ab/badsum", { body: "the real body", payload: sha("another body"), headers: { "if-none-match": "*" } });
  ok(r.status === 400 && codeOf(r) === "XAmzContentSHA256Mismatch", "a body that doesn't match its signed SHA-256: 400 XAmzContentSHA256Mismatch", [r.status, r.text.slice(0, 200)]);
  r = await s3(ro, "HEAD", "repo/data/ab/badsum");
  ok(r.status === 404, "…and nothing is stored", r.status);

  // ---- reads ----
  r = await s3(ro, "GET", "repo/data/ab/pack1", { headers: { range: "bytes=10-19" } });
  ok(r.status === 206 && r.text === pack.slice(10, 20) && r.headers.get("content-range") === `bytes 10-19/${pack.length}`, "a Range GET", r.headers.get("content-range"));
  r = await call(...signRequest(ro, "GET", `${B}/s3/sb/?list-type=2&prefix=${encodeURIComponent(`vols/${vol.volume}/repo/`)}`));
  ok(r.status === 200 && r.text.includes(`<Key>vols/${vol.volume}/repo/data/ab/pack1</Key>`), "ListObjectsV2 within the volume", r.text.slice(0, 300));
  r = await call(...signRequest(ro, "GET", `${B}/s3/sb/?list-type=2&prefix=vols/`));
  ok(r.status === 403, "…and not outside it", r.status);

  // ---- deletes ----
  r = await s3(rw, "DELETE", "repo/data/ab/pack1");
  ok(r.status === 403 && codeOf(r) === "AccessDenied", "rw can't delete", r.text);
  r = await s3(ro, "DELETE", "repo/data/ab/pack1");
  ok(r.status === 403, "ro can't delete");
  r = await s3(prune, "DELETE", "HEAD");
  ok(r.status === 403, "prune can't delete HEAD");
  r = await s3(prune, "DELETE", "repo/data/ab/pack1");
  ok(r.status === 403 && /younger than 48 h/.test(r.text), "prune doesn't delete a pack younger than 48 h", r.status);
  {
    const t = String(Math.floor(Date.now() / 1000)), body = JSON.stringify({ volume: vol.volume, mode: "cleanup" });
    const cl = JSON.parse((await call(B + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBAdmin " + createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(`sb-admin\n${t}\n${body}`).digest("base64url") } })).text);
    r = await s3(cl, "DELETE", "repo/data/ab/pack1");
    ok(r.status === 204, "a cleanup token (the admin's, for a volume being deleted) deletes it", r.status);
  }
  r = await s3(ro, "HEAD", "repo/data/ab/pack1");
  ok(r.status === 404, "…and it's gone");

  // ---- the admin's bucket must be one this Worker serves ----
  {
    const t = String(Math.floor(Date.now() / 1000));
    const adminMint = (body) => call(B + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBAdmin " + createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(`sb-admin\n${t}\n${body}`).digest("base64url") } });
    r = await adminMint(JSON.stringify({ volume: vol.volume, mode: "ro", bucket: "region-z" }));
    ok(r.status === 400 && /NoSuchBucket/.test(r.text), "an admin token for a bucket the Worker doesn't serve: 400 NoSuchBucket", r.text);
    r = await adminMint(JSON.stringify({ volume: vol.volume, mode: "ro", bucket: "sb" }));
    ok(r.status === 200, "…its own bucket: minted", r.status);
  }

  // ---- ranges and conditions: the same answers whether or not R2 takes the range ----
  {
    const ten = "0123456789";
    await s3(rw, "PUT", "repo/data/ab/ten", { body: ten, headers: { "if-none-match": "*" } });
    await s3(rw, "PUT", "repo/data/ab/empty", { body: "", headers: { "if-none-match": "*" } });
    const etag = (await s3(ro, "HEAD", "repo/data/ab/ten")).headers.get("etag");
    const rows = [
      // key, range, more headers, status, body, content-range
      ["ten", "bytes=2-5", {}, 206, "2345", "bytes 2-5/10"], ["ten", "bytes=7-", {}, 206, "789", "bytes 7-9/10"],
      ["ten", "bytes=7-99", {}, 206, "789", "bytes 7-9/10"], ["ten", "bytes=0-0", {}, 206, "0", "bytes 0-0/10"],
      ["ten", "bytes=-3", {}, 206, "789", "bytes 7-9/10"], ["ten", "bytes=-99", {}, 206, ten, "bytes 0-9/10"],
      ["ten", "bytes=10-", {}, 416, null, "bytes */10"], ["ten", "bytes=20-30", {}, 416, null, "bytes */10"], ["ten", "bytes=-0", {}, 416, null, "bytes */10"],
      ["empty", "bytes=0-", {}, 416, null, "bytes */0"], ["empty", "bytes=-5", {}, 416, null, "bytes */0"], ["none", "bytes=0-1", {}, 404, null, null],
      ["ten", "bytes=2-5", { "if-match": etag }, 206, "2345", "bytes 2-5/10"], ["ten", "bytes=2-5", { "if-match": '"other"' }, 412, null, null],
      ["ten", "bytes=2-5", { "if-none-match": etag }, 304, "", null], ["ten", "bytes=2-5", { "if-none-match": '"other"' }, 206, "2345", "bytes 2-5/10"],
      ["ten", "bytes=20-", { "if-match": '"other"' }, 412, null, null], ["ten", "bytes=20-", { "if-match": etag }, 416, null, "bytes */10"],
      ["ten", "bytes=20-", { "if-none-match": etag }, 304, "", null],
    ];
    for (const [k, range, more, status, body, cr] of rows) {
      const g = await s3(ro, "GET", "repo/data/ab/" + k, { headers: { range, ...more } });
      ok(g.status === status && (body === null || g.text === body) && g.headers.get("content-range") === cr && (status !== 416 || codeOf(g) === "InvalidRange"),
        `${k}, ${range}${Object.entries(more).map(([h, x]) => `, ${h} ${x === etag ? "its etag" : "another"}`).join("")}: ${status}`, [g.status, g.text.slice(0, 80), g.headers.get("content-range")]);
    }
  }
  // ---- tokens ----
  r = await call(...signRequest({ ...rw, secretAccessKey: rw.secretAccessKey.replace(/^./, (c) => (c === "A" ? "B" : "A")) }, "GET", P + "HEAD"));
  ok(r.status === 403 && codeOf(r) === "SignatureDoesNotMatch", "a wrong secret: SignatureDoesNotMatch", r.text);
  r = await call(P + "HEAD", { method: "GET" });
  ok(r.status === 403, "an unsigned GET: refused");
  ok(sha("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "(the test's own signer hashes as SigV4 needs)");

  // ---- jurisdictions: a volume's ledger is its bucket's jurisdiction's, for good ----
  // (workerd has no jurisdictions here: the entry is wrapped so that LEDGER.jurisdiction(j) gives other objects for the
  //  same name, as Cloudflare documents; the objects and R2 are Miniflare's own)
  {
    const wrap = join(T, "wrap.ts");
    writeFileSync(wrap, `import w from ${JSON.stringify(join(HERE, "../worker.ts"))};
export { VolumeLedger } from ${JSON.stringify(join(HERE, "../worker.ts"))};
let from, env;
const of = (ns, j) => ({ idFromName: (n) => ns.idFromName("<" + j + ">" + n), get: (id) => ns.get(id) });
export default { fetch(q, e, c) {
  if (from !== e) { const l = e.LEDGER; from = e; env = { ...e, LEDGER: { idFromName: (n) => l.idFromName(n), get: (id) => l.get(id), jurisdiction: (j) => of(l, j) } }; }
  return w.fetch(q, env, c);
} };`);
    const b2 = await Bun.build({ entrypoints: [wrap], target: "browser", format: "esm", external: ["cloudflare:workers"] });
    const script2 = await b2.outputs[0].text(), KEY = randomBytes(32).toString("base64url");
    let m2, B2;
    const start = async (table, more = {}, r2 = {}) => {
      await m2?.dispose();
      m2 = new Miniflare(convertV4MiniflareOptions({
        host: "127.0.0.1", port: 0, resourcePersistencePath: join(T, "persist-j"),
        workers: [{ name: "store", modules: true, script: script2, compatibilityDate: "2026-10-01", r2Buckets: { BUCKET: "BUCKET", R2_REGION_A: "R2_REGION_A", ...r2 },
          durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
          bindings: { STORE_KEY: KEY, ADMIN_KEY: ADMIN, OPEN_CREATE: "1", ...(table ? { BUCKET_JURISDICTIONS: table } : {}), ...more } }],
      }));
      B2 = (await m2.ready).origin;
    };
    const go = async (url, init) => { const x = await dispatch(m2, url, init); return { status: x.status, text: await x.text() }; };
    const hub = async (path, what, o) => {
      const t = String(Math.floor(Date.now() / 1000)), body = JSON.stringify(o);
      const mac = createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(what ? `${what}\n${t}\n${sha(body)}` : `sb-admin\n${t}\n${body}`).digest("base64url");
      return go(B2 + path, { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBAdmin " + mac } });
    };
    const usage = (volume, bucket) => { const t = String(Math.floor(Date.now() / 1000));
      return go(`${B2}/v1/usage?volume=${volume}&bucket=${bucket}`, { headers: { "x-sb-time": t, authorization: "SBAdmin " + createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(`sb-admin-usage\n${volume}\n${t}`).digest("base64url") } }); };
    const obj = (cred, method, bucket, volume, o = {}) => go(...signRequest(cred, method, `${B2}/s3/${bucket}/vols/${volume}/repo/data/ab/p`, o));
    const count = async (name) => { const ns = await m2.getDurableObjectNamespace("LEDGER", "store"); return (await ns.get(ns.idFromName(name)).state()).objects; };
    const put = { body: "eu-data", headers: { "if-none-match": "*" } };
    try {
      await start({ sb: "eu" });
      let x = await hub("/v1/tokens", null, { volume: "home1", mode: "rw", bucket: "region-a" });
      ok(x.status === 400 && /NoSuchBucket/.test(x.text), "jurisdictions: a bucket that is bound but not in the table: no token", [x.status, x.text]);
      const adm = [["/v1/epoch", "sb-admin-epoch"], ["/v1/budget", "sb-admin-budget"], ["/v1/inventory", "sb-admin-inventory"]];
      const st = []; for (const [p, w] of adm) st.push((await hub(p, w, { volume: "home1", bucket: "region-a" })).status);
      ok(st.every((s) => s === 400), "jurisdictions: …nor an epoch, a budget or an inventory", st);

      await start({ sb: "eu", "region-a": "eu" });
      const v = JSON.parse((await go(B2 + "/v1/volumes", { method: "POST", body: "{}" })).text).volume;
      const all = [["sb", v], ["region-a", "home1"]], cred = {};
      for (const [b, vol2] of all) cred[b] = JSON.parse((await hub("/v1/tokens", null, { volume: vol2, mode: "rw", bucket: b })).text);
      const w = []; for (const [b, vol2] of all) w.push((await obj(cred[b], "PUT", b, vol2, put)).status);
      ok(w.join() === "200,200", "jurisdictions: volumes in two EU buckets take writes", w);
      const eu = [await count(`<eu>sb/${v}`), await count("<eu>region-a/home1")], def = [await count(`sb/${v}`), await count("region-a/home1")];
      ok(eu.join() === "1,1" && def.join() === "0,0", "jurisdictions: the EU objects count them, and the default namespace's never hear of them", { eu, def });
      const A = await m2.getR2Bucket("R2_REGION_A", "store"), S = await m2.getR2Bucket("BUCKET", "store");
      ok(!!(await A.head("_sb/places/home1.json")) && !(await S.head("_sb/places/home1.json")), "jurisdictions: a volume's record is in its own bucket");

      // the table changed under them
      await start({ sb: "none", "region-a": "none" });
      const got = [];
      for (const [b, vol2] of all) {
        got.push((await obj(cred[b], "GET", b, vol2)).status, (await obj(cred[b], "PUT", b, vol2, put)).status, (await go(...signRequest(cred[b], "GET", `${B2}/s3/${b}/?list-type=2&prefix=vols/${vol2}/`))).status);
        got.push((await hub("/v1/tokens", null, { volume: vol2, mode: "rw", bucket: b })).status, (await usage(vol2, b)).status);
        for (const [p, w2] of adm) got.push((await hub(p, w2, { volume: vol2, bucket: b })).status);
      }
      ok(got.join() === [...Array(2)].fill("403,403,403,409,409,409,409,409").join(), "jurisdictions: the table changed: reads, writes, lists, tokens, usage, epoch, budget and inventory are all refused", got);
      ok((await count(`sb/${v}`)) === 0 && (await count("region-a/home1")) === 0, "jurisdictions: …and no empty ledger was used in the new place");

      await start({ sb: "eu", "region-a": "eu" });
      x = await obj(cred["region-a"], "GET", "region-a", "home1");
      const us = JSON.parse((await usage("home1", "region-a")).text);
      ok(x.status === 200 && x.text === "eu-data" && us.stored?.objects === 1, "jurisdictions: put back, the volume is served and counted as before", [x.status, us]);
      // a record that is gone isn't guessed
      await (await m2.getR2Bucket("R2_REGION_A", "store")).delete("_sb/places/home1.json");
      await start({ sb: "eu", "region-a": "eu" });
      ok((await obj(cred["region-a"], "GET", "region-a", "home1")).status === 403 && (await usage("home1", "region-a")).status === 409, "jurisdictions: a volume whose record is missing isn't served");

      await start({ sb: "none", "region-a": "eu" });
      const c2 = JSON.parse((await hub("/v1/tokens", null, { volume: "home2", mode: "rw", bucket: "region-a" })).text);
      x = await obj(c2, "PUT", "region-a", "home2", put);
      const ns = await m2.getDurableObjectNamespace("LEDGER", "store"), left = await ns.get(ns.idFromName("<eu>region-a/home2")).copyUsage();
      const R = await m2.getR2Bucket("R2_REGION_A", "store"), M = await m2.getR2Bucket("BUCKET", "store");
      const own = (await R.list({ prefix: "_sb/" })).objects.map((o) => o.key).filter((k) => k.includes("home2")), meta = (await M.list()).objects.map((o) => o.key).filter((k) => /region-a|home2/.test(k));
      const tot = await (await R.get("_sb/usage/region-a/home2/total.json"))?.json();
      ok(x.status === 200 && left === 0 && own.length === 3 && tot?.bytes === 7 && meta.length === 0, "jurisdictions: an EU bucket beside a default one in none: its volume's usage and records are in it, and nothing of it is in the default bucket", { s: x.status, left, own, meta, tot });
      const u2 = JSON.parse((await usage("home2", "region-a")).text);
      ok(u2.bytesAdded === 7 && u2.stored?.bytes === 7, "jurisdictions: …and its usage is answered", u2);

      // ---- a change that would hand a volume a second, empty ledger: its revoked tokens would work again ----
      const names = async (binding) => (await (await m2.getR2Bucket(binding, "store")).list()).objects.map((o) => o.key);
      const D = async (name) => { const n = await m2.getDurableObjectNamespace("LEDGER", "store"); return n.get(n.idFromName(name)); };
      const mintIn = (volume, bucket) => hub("/v1/tokens", null, { volume, mode: "rw", bucket });
      const tried = async (bucket, volume, cred) => [(await mintIn(volume, bucket)).status, (await hub("/v1/inventory", "sb-admin-inventory", { volume, bucket })).status, (await obj(cred, "GET", bucket, volume)).status, (await obj(cred, "PUT", bucket, volume, put)).status].join();
      const revoked = async (volume, bucket) => { const c = JSON.parse((await mintIn(volume, bucket)).text), s = (await obj(c, "PUT", bucket, volume, put)).status; const e = (await hub("/v1/epoch", "sb-admin-epoch", { volume, bucket })).status; if (s !== 200 || e !== 200) throw new Error(`setup ${s} ${e}`); return c; };

      // the bucket's name bound to another R2 bucket, in another jurisdiction and in the same one
      const c3 = await revoked("home3", "region-a");
      for (const j of ["us", "eu", "none"]) {
        await start({ sb: "none", "region-a": j }, {}, { R2_REGION_A: "other-" + j });
        const t = await tried("region-a", "home3", c3);
        ok(t === "409,409,403,403", `jurisdictions: the bucket bound to a new R2 bucket (${j}): a used volume gets no new ledger`, t);
        const o = await D("<eu>region-a/home3"), before = await o.state(), left = await o.copyUsage(); await o.reconcile(0);
        const after = await o.state(), there = await names("R2_REGION_A");
        ok(left > 0 && there.length === 0 && after.bytes === 7 && before.bytes === 7, `jurisdictions: …its ledger's alarm writes nothing there and uncounts nothing (${j})`, { left, there, after });
      }
      // the table changed or missing, the same R2 bucket: the alarm waits too
      for (const [what, table] of [["changed", { sb: "none", "region-a": "us" }], ["missing", undefined]]) {
        await start(table); const was = (await names("R2_REGION_A")).filter((k) => /usage.*home3/.test(k)).length, left = await (await D("<eu>region-a/home3")).copyUsage();
        ok(left > 0 && was === 0 && (await names("R2_REGION_A")).filter((k) => /usage.*home3/.test(k)).length === 0, `jurisdictions: the table ${what}: the ledger's alarm copies nothing`, { left, was });
      }
      await start({ sb: "none", "region-a": "eu" });
      ok((await (await D("<eu>region-a/home3")).copyUsage()) === 0 && (await names("R2_REGION_A")).some((k) => /usage.*home3/.test(k)), "jurisdictions: …and goes on once it is put back");

      // two names of one binding
      await start({ sb: "none", "a-b": "eu" }, {}, { R2_A_B: "ab" });
      const c4 = await revoked("home4", "a-b");
      await start({ sb: "none", "a.b": "eu" }, {}, { R2_A_B: "ab" });
      const t4 = (await mintIn("home4", "a.b")).status;
      ok(t4 === 409, "jurisdictions: the bucket renamed under one binding: refused", t4);

      // the store's own records moved together with the table
      await start({ sb: "eu", "region-m": "eu" }, { META_BUCKET: "region-m" }, { R2_REGION_M: "m" });
      const v5 = JSON.parse((await go(B2 + "/v1/volumes", { method: "POST", body: "{}" })).text).volume, c5 = await revoked(v5, "sb");
      await start({ sb: "none" });
      const t5 = await tried("sb", v5, c5);
      ok(t5 === "409,409,403,403", "jurisdictions: META_BUCKET and the default bucket's jurisdiction changed together: refused", t5);

      // a volume from before places were recorded: its ledger is unrestricted, and was never claimed
      for (const j of ["none", "eu"]) {
        await start({ sb: "none", "region-a": j });
        const o = await D("region-a/home6" + j); await o.fence();
        const m = await mintIn("home6" + j, "region-a"), e = (await o.state()).epoch;
        ok(m.status === (j === "none" ? 200 : 409) && e === 1, `jurisdictions: a used volume from before the records, the table now saying ${j}: ${j === "none" ? "recorded, with its epoch" : "refused"}`, [m.status, e]);
      }
      // …and once recorded, as any other: none before and after, on another R2 bucket
      await start({ sb: "none", "region-a": "none" });
      const c7 = await revoked("home7", "region-a");
      await start({ sb: "none", "region-a": "none" }, {}, { R2_REGION_A: "other-n2" });
      const t7 = await tried("region-a", "home7", c7), t6 = (await mintIn("home6none", "region-a")).status, n7 = await names("R2_REGION_A");
      ok(t7 === "409,409,403,403" && t6 === 409 && n7.length === 0, "jurisdictions: none before and after, the bucket bound to a new R2 bucket: refused, and nothing written there", { t7, t6, n7 });

      // a ledger that was claimed and never used counts as well: its epoch could change elsewhere
      await start({ sb: "none", "region-a": "eu" });
      const c8 = JSON.parse((await mintIn("home8", "region-a")).text);
      await start({ sb: "none", "region-a": "us" }, {}, { R2_REGION_A: "other-u8" });
      const t8 = await mintIn("home8", "region-a");
      ok(t8.status === 409, "jurisdictions: a volume that was only minted for, its bucket then changed: refused", [t8.status, t8.text]);
      await start({ sb: "none", "region-a": "eu" });
      ok((await obj(c8, "PUT", "region-a", "home8", put)).status === 200, "jurisdictions: …and served again once it's put back");

      // cut off between the claim and the record: the next request finishes it
      await (await D("<eu>region-a/home9")).claim("eu");
      const t9 = (await mintIn("home9", "region-a")).status;
      ok(t9 === 200, "jurisdictions: a first request cut off before the record: the next one goes on", t9);
      // refused where the table is wrong, a volume from before the records is served once the table is right
      const o11 = await D("region-a/home11"); await o11.fence();
      const t11 = []; for (const j of ["us", "none"]) { await start({ sb: "none", "region-a": j }); const m = await mintIn("home11", "region-a"); t11.push(m.status, /jurisdiction none, used/.test(m.text)); }
      ok(t11.join() === "409,true,200,false" && (await (await D("region-a/home11")).state()).epoch === 1, "jurisdictions: a mint refused under a wrong table leaves nothing behind that refuses it under the right one, and says where the ledger is", t11);
      // a volume that was only recorded, its bucket's name then bound to another R2 bucket in the same jurisdiction
      await start({ sb: "eu", "region-a": "eu" });
      const v12 = JSON.parse((await go(B2 + "/v1/volumes", { method: "POST", body: "{}" })).text), m12 = (await mintIn("home12", "region-a")).status;
      await start({ sb: "eu", "region-a": "eu" }, {}, { BUCKET: "other-s12", R2_REGION_A: "other-a12" });
      const t12 = [m12, (await mintIn("home12", "region-a")).status, (await mintIn(v12.volume, "sb")).status];
      ok(t12.join() === "200,409,409", "jurisdictions: a volume that was only recorded doesn't move to another R2 bucket in the same jurisdiction", t12);
      // cut off after the record of an earlier version's volume was written: its ledger's own check closes the exemption
      await start({ sb: "none", "region-a": "none" });
      const o13 = await D("region-a/home13"); await o13.adopt([{ key: "vols/home13/repo/data/ab/p", etag: "x", size: 1 }], "region-a"); await o13.claim("none"); const was13 = (await o13.state()).claimed;
      await (await m2.getR2Bucket("R2_REGION_A", "store")).put("_sb/places/home13.json", JSON.stringify({ volume: "home13", bucket: "region-a", jurisdiction: "none" }));
      await o13.copyUsage(); const now13 = (await o13.state()).claimed;
      ok(was13 === "late" && now13 === "recorded", "jurisdictions: a first mint cut off after the record: the ledger's alarm notes that it was made", { was13, now13 });
      // a used ledger from before the records, its record then written by hand: the first request tells the ledger where it is
      const o14 = await D("region-a/home14"), p14 = "vols/home14/repo/data/ab/p"; await o14.adopt([{ key: "vols/home14/repo/data/cd/q", etag: "x", size: 1 }], "region-a");
      const wait14 = await o14.copyUsage();
      await (await m2.getR2Bucket("R2_REGION_A", "store")).put("_sb/places/home14.json", JSON.stringify({ volume: "home14", bucket: "region-a", jurisdiction: "none" }));
      const c14 = await mintIn("home14", "region-a"), w14 = await obj(JSON.parse(c14.text), "PUT", "region-a", "home14", put);
      const left14 = await o14.copyUsage(), s14 = await o14.state();
      ok(wait14 > 0 && c14.status === 200 && w14.status === 200 && left14 === 0 && s14.claimed === "recorded" && !!(await o14.key(p14)), "jurisdictions: a record written by hand for a ledger from before the records: its usage is copied", { wait14, c: c14.status, w: w14.status, left14, s14 });
      // …and one that knows its bucket only, as before it kept its volume's name, and holds nothing but two open writes: one
      // was stored, one wasn't (no name can be had from these keys)
      const o16 = await D("region-a/home16"), R16 = await m2.getR2Bucket("R2_REGION_A", "store"), lim16 = { bytes: 100, objects: 10 };
      for (const key of ["old16/a", "old16/b"]) await o16.reserve({ bucket: "region-a", key, bytes: 5, epoch: 0, limits: lim16 });
      await R16.put("old16/a", "12345");
      await R16.put("_sb/places/home16.json", JSON.stringify({ volume: "home16", bucket: "region-a", jurisdiction: "none" }));
      const c16 = (await mintIn("home16", "region-a")).status, r16 = await o16.reconcile(0), s16 = await o16.state();
      ok(c16 === 200 && r16.committed === 1 && r16.released === 1 && r16.remaining === 0 && s16.open === 0 && s16.bytes === 5, "jurisdictions: …and one that held only open writes: they are settled", { c16, r16, s16 });
      // an owner is told no more than that
      await start({ sb: "us", "region-a": "eu" });
      const time = String(Math.floor(Date.now() / 1000)), body = JSON.stringify({ volume: v12.volume, mode: "rw" });
      const own12 = await go(B2 + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": time, authorization: "SBOwner " + ownerSig(v12.ownerKey, `sb-mint\n${v12.volume}\nrw\n${time}\n${sha(body)}`) } });
      ok(own12.status === 409 && !/jurisdiction|record/i.test(own12.text), "jurisdictions: an owner is told only that the volume can't be served now", [own12.status, own12.text]);
      // a damaged record: refused, and the admin is told
      await (await m2.getR2Bucket("R2_REGION_A", "store")).put("_sb/places/home10.json", "");
      const t10 = await mintIn("home10", "region-a");
      ok(t10.status === 409 && /damaged/.test(t10.text), "jurisdictions: a damaged record: refused, with the reason for the admin", [t10.status, t10.text]);
      const t15 = [];
      for (const volume of [undefined, "home9", 7]) {
        await (await m2.getR2Bucket("R2_REGION_A", "store")).put("_sb/places/home15.json", JSON.stringify({ volume, bucket: "region-a", jurisdiction: "eu" }));
        const m = await mintIn("home15", "region-a"); t15.push(m.status === 409 && /damaged/.test(m.text));
      }
      ok(t15.join() === "true,true,true", "jurisdictions: a record with no volume or another's is damaged too", t15);
      const why = await obj(c3, "GET", "region-a", "home3");
      ok(!/jurisdiction|record/i.test(why.text), "jurisdictions: a token's holder isn't told how the store is configured", why.text);
    } finally { await m2?.dispose(); }
  }
} finally {
  await mf.dispose();
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
