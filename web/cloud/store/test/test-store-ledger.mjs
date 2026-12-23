// ci: web-sync.13 order=61 runner=bun
// The volume ledger (ledger.ts, as the Durable Object in ledger-do.ts) through the Worker entry in Miniflare, R2 and the
// objects' storage kept on disk so the store can be restarted:
//   (a) two writes that each fit alone but not together: exactly one admitted; outstanding bytes survive a restart and
//       still count; a new epoch refuses the old tokens' writes and deletes at once; a write admitted before the epoch
//       that completes after it is still counted;
//   (b) a write whose reply was lost is counted exactly once by reconcile; reconcile never releases inside its grace,
//       and an error looking releases nothing; a late commit and reconcile don't double count; ten racing deletes of
//       one object uncount it once; multipart stays refused;
//   (c) racing compare-and-swap writers of HEAD: exactly one wins, the other 412, nothing left outstanding.
//   bun web/cloud/store/test/test-store-ledger.mjs     (Miniflare from web/cloud/site, or SB_MINIFLARE_DIR=<dir>)
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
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

const T = mkdtempSync(join(tmpdir(), "sbstore-l-"));
const STORE_KEY = randomBytes(32).toString("base64url"), ADMIN = randomBytes(32).toString("base64url");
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

let mf, B;
async function start(extra = {}) {
  mf = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1", port: 0,
    resourcePersistencePath: join(T, "persist"),
    workers: [{
      name: "store", modules: true, script, compatibilityDate: "2026-10-01",
      r2Buckets: ["BUCKET"],
      durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
      bindings: { STORE_KEY, ADMIN_KEY: ADMIN, OPEN_CREATE: "1", QUOTA_BYTES: "1000", QUOTA_OBJECTS: "100", BUCKET_JURISDICTIONS: { sb: "none" }, ...extra },
    }],
  }));
  B = (await mf.ready).origin;
}
const call = async (url, init) => {
  const r = await dispatch(mf, url, init);
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const codeOf = (r) => r.text.match(/<Code>([^<]*)<\/Code>/)?.[1] ?? JSON.parse(r.text || "{}").error;
const ledgerOf = async (vol) => {
  const ns = await mf.getDurableObjectNamespace("LEDGER", "store");
  return ns.get(ns.idFromName(`sb/${vol}`));
};
const bucket = async () => mf.getR2Bucket("BUCKET", "store");

async function volume() {
  const v = JSON.parse((await call(B + "/v1/volumes", { method: "POST", body: "{}" })).text);
  return v;
}
async function mint(vol, mode) {
  const t = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ volume: vol.volume, mode });
  const r = await call(B + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\n${mode}\n${t}\n${sha(body)}`) } });
  if (r.status !== 200) throw new Error("mint: " + r.text);
  return JSON.parse(r.text);
}
async function adminMint(obj) {
  const t = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(obj);
  const r = await call(B + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBAdmin " + createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(`sb-admin\n${t}\n${body}`).digest("base64url") } });
  if (r.status !== 200) throw new Error("admin mint: " + r.text);
  return JSON.parse(r.text);
}
async function admin(path, obj) {
  const t = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(obj);
  const what = { "/v1/epoch": "sb-admin-epoch", "/v1/budget": "sb-admin-budget" }[path] ?? "sb-admin-owner";
  const sig = createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(`${what}\n${t}\n${sha(body)}`).digest("base64url");
  return call(B + path, { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBAdmin " + sig } });
}
const s3 = (vol, cred, method, rel, o = {}) => call(...signRequest(cred, method, `${B}/s3/sb/vols/${vol.volume}/${rel}`, o));
const claimsOf = (t) => JSON.parse(Buffer.from((t.sessionToken ?? t.accessKeyId.slice(4).split(".")[0]), "base64url"));

try {
  await start();

  // ---------- (a) admission ----------
  {
    let exactlyOne = 0;
    const runs = 5;
    for (let i = 0; i < runs; i++) {
      const v = await volume(), rw = await mint(v, "rw");
      const [x, y] = await Promise.all([
        s3(v, rw, "PUT", "repo/data/aa/one", { body: "1".repeat(600), headers: { "if-none-match": "*" } }),
        s3(v, rw, "PUT", "repo/data/aa/two", { body: "2".repeat(600), headers: { "if-none-match": "*" } }),
      ]);
      const st = [x.status, y.status].sort();
      if (st[0] === 200 && st[1] === 403 && [x, y].some((r) => codeOf(r) === "QuotaExceeded")) exactlyOne++;
    }
    ok(exactlyOne === runs, `(a) two concurrent 600-byte writes under a 1000-byte quota: exactly one admitted, ${runs} times of ${runs}`, exactlyOne);
  }
  {
    const v = await volume(), rw = await mint(v, "rw");
    const L = await ledgerOf(v.volume);
    const res = await L.reserve({ bucket: "sb", key: `vols/${v.volume}/repo/data/aa/inflight`, bytes: 700, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    ok(res.ok, "(a) a 700-byte write admitted, its reply never comes (the reservation stays open)", res);
    await mf.dispose();
    await start();
    const st = await (await ledgerOf(v.volume)).state();
    ok(st.outstanding === 700 && st.open === 1, "(a) after the store restarts, the open 700 bytes are still counted", st);
    const r = await s3(v, rw, "PUT", "repo/data/aa/more", { body: "m".repeat(400), headers: { "if-none-match": "*" } });
    ok(r.status === 403 && codeOf(r) === "QuotaExceeded", "(a) …so a 400-byte write is refused (700 on their way + 400 > 1000)", [r.status, r.text.slice(0, 200)]);
    const r2 = await s3(v, rw, "PUT", "repo/data/aa/fits", { body: "f".repeat(300), headers: { "if-none-match": "*" } });
    ok(r2.status === 200, "(a) …and a 300-byte one fits", r2.status);
    // (a store-key rotation, and a new epoch, keep the outstanding bytes)
    await mf.dispose();
    await start({ STORE_KEY: randomBytes(32).toString("base64url"), STORE_KEY_ID: "2", STORE_KEY_PREV: STORE_KEY, STORE_KEY_PREV_ID: "1" });
    let st2 = await (await ledgerOf(v.volume)).state();
    ok(st2.outstanding === 700, "(a) after a store-key rotation (and a restart), the open 700 bytes still count", st2);
    await admin("/v1/epoch", { volume: v.volume });
    st2 = await (await ledgerOf(v.volume)).state();
    ok(st2.outstanding === 700 && st2.epoch === 1, "(a) …and after a new epoch (a revocation) too", st2);
    await mf.dispose();
    await start();
  }
  {
    const v = await volume(), rw = await mint(v, "rw"), pr = await mint(v, "prune"), ro0 = await mint(v, "ro");
    await s3(v, rw, "PUT", "repo/data/aa/x", { body: "x", headers: { "if-none-match": "*" } });
    ok((await s3(v, ro0, "GET", "repo/data/aa/x")).status === 200, "(a) an ro token reads, before the new epoch");
    const L = await ledgerOf(v.volume);
    const early = await L.reserve({ bucket: "sb", key: `vols/${v.volume}/repo/data/aa/late`, bytes: 50, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    const e = await admin("/v1/epoch", { volume: v.volume });
    ok(e.status === 200 && JSON.parse(e.text).epoch === 1, "(a) the admin starts the volume's epoch 1", e.text);
    let r = await s3(v, rw, "PUT", "repo/data/aa/y", { body: "y", headers: { "if-none-match": "*" } });
    ok(r.status === 403 && codeOf(r) === "AccessDenied", "(a) a token from epoch 0 writes nothing now", [r.status, r.text.slice(0, 200)]);
    r = await s3(v, pr, "DELETE", "repo/data/aa/x");
    ok(r.status === 403, "(a) …nor deletes", r.status);
    {
      const xml = `<Delete><Object><Key>vols/${v.volume}/repo/data/aa/x</Key></Object></Delete>`;
      const d = await call(...signRequest(pr, "POST", `${B}/s3/sb/?delete`, { body: xml }));
      ok(d.status === 403 || /<Error><Key>[^<]*<\/Key><Code>AccessDenied/.test(d.text), "(a) …nor through DeleteObjects", [d.status, d.text.slice(0, 200)]);
    }
    {
      // (reads are fenced too, within the epoch cache's window)
      const t0 = Date.now();
      let st = 0;
      while (Date.now() - t0 < 8000) {
        st = (await s3(v, ro0, "GET", "repo/data/aa/x")).status;
        if (st === 403) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      ok(st === 403 && Date.now() - t0 <= 6000, "(a) an ro token from before the epoch reads nothing within the cache window (5 s)", { st, ms: Date.now() - t0 });
      const ro1 = await mint(v, "ro");
      ok((await s3(v, ro1, "GET", "repo/data/aa/x")).status === 200, "(a) …while a fresh ro token reads");
      const l = await call(...signRequest(ro0, "GET", `${B}/s3/sb/?list-type=2&prefix=${encodeURIComponent(`vols/${v.volume}/`)}`));
      ok(l.status === 403, "(a) …and the old one can't list either", l.status);
    }
    const rw1 = await mint(v, "rw");
    ok(claimsOf(rw1).n === 1, "(a) a token minted now carries epoch 1", claimsOf(rw1));
    r = await s3(v, rw1, "PUT", "repo/data/aa/y", { body: "y", headers: { "if-none-match": "*" } });
    ok(r.status === 200, "(a) …and writes", r.status);
    // (the write admitted before the epoch completes after it: still counted, exactly once)
    const before = await L.state();
    await (await bucket()).put(`vols/${v.volume}/repo/data/aa/late`, "L".repeat(50));
    const h = await (await bucket()).head(`vols/${v.volume}/repo/data/aa/late`);
    await L.commit({ id: early.id, etag: h.etag, size: 50 });
    await L.commit({ id: early.id, etag: h.etag, size: 50 });
    const after = await L.state();
    ok(after.bytes === before.bytes + 50 && after.open === 0, "(a) a write admitted before the epoch and completed after it: counted once", { before, after });
  }

  // ---------- (b) exact accounting ----------
  {
    const v = await volume();
    const L = await ledgerOf(v.volume);
    const key = `vols/${v.volume}/repo/data/bb/lost`;
    const res = await L.reserve({ bucket: "sb", key, bytes: 120, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    await (await bucket()).put(key, "z".repeat(120));
    let rc = await L.reconcile(10 * 60_000);
    ok(rc.remaining === 1 && rc.committed === 0 && rc.released === 0, "(b) inside its grace, reconcile settles nothing (the object may still be arriving)", rc);
    rc = await L.reconcile(0);
    let st = await L.state();
    ok(rc.committed === 1 && st.bytes === 120 && st.objects === 1 && st.open === 0, "(b) a write whose reply was lost: reconcile counts it, once", { rc, st });
    rc = await L.reconcile(0);
    st = await L.state();
    ok(rc.committed === 0 && st.bytes === 120, "(b) reconcile again: nothing more", { rc, st });
    await L.commit({ id: res.id, etag: "late", size: 120 });
    ok((await L.state()).bytes === 120, "(b) the lost reply's commit, arriving after reconcile: no second count");

    const res2 = await L.reserve({ bucket: "sb", key: `vols/${v.volume}/repo/data/bb/never`, bytes: 80, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    rc = await L.reconcile(0);
    st = await L.state();
    ok(res2.ok && rc.released === 1 && st.outstanding === 0 && st.bytes === 120, "(b) a write that never landed: released after its grace, nothing counted", { rc, st });
  }
  {
    const v = await volume(), rw = await mint(v, "rw"), pr = await mint(v, "prune");
    await s3(v, rw, "PUT", "repo/data/cc/gone", { body: "g".repeat(500), headers: { "if-none-match": "*" } });
    const young = await s3(v, pr, "DELETE", "repo/data/cc/gone");
    ok(young.status === 403 && /younger than 48 h/.test(young.text), "(prune age guard) prune can't delete a repository object younger than 48 h", young.status);
    const cl = await adminMint({ volume: v.volume, mode: "cleanup" });
    const rs = await Promise.all(Array.from({ length: 10 }, () => s3(v, cl, "DELETE", "repo/data/cc/gone")));
    const st = await (await ledgerOf(v.volume)).state();
    ok(rs.every((r) => r.status === 204) && st.bytes === 0 && st.objects === 0, "(b) ten racing deletes (cleanup) of one 500-byte object: uncounted once (0 bytes, 0 objects, never below)", st);
    const r = await s3(v, rw, "PUT", "repo/data/cc/mp?uploads", { body: "" });
    ok(r.status === 501, "(b) multipart stays refused: nothing reaches the bucket around the ledger", r.status);
  }

  {
    const v = await volume(), L = await ledgerOf(v.volume), b = await bucket();
    const key = `vols/${v.volume}/repo/index/inventory`;
    const h = await b.put(key, "four");
    await L.adopt([{ key, size: 4, etag: h.etag }], "sb");
    await L.deleting(key, 0);
    await b.delete(key);
    await L.reconcile(0);
    const st = await L.state();
    ok(st.bytes === 0 && st.objects === 0, "inventory alone supplies the location for reconciliation", st);
    const r = await L.reserve({ bucket: "sb", key, bytes: 4, epoch: 0, limits: { bytes: 1000, objects: 10 } });
    await b.put(key, "four");
    ok(await L.deleting(key, 0, true) === "busy", "prune waits for admitted writes to settle");
    await L.commit({ id: r.id, size: 4, etag: h.etag }, key);
    const id = await L.deleting(key, 0, true);
    const again = () => L.reserve({ bucket: "sb", key, bytes: 4, epoch: 0, limits: { bytes: 1000, objects: 10 } });
    const held = await again();
    ok(typeof id === "number" && !held.ok && held.why === "busy", "while a delete is on its way, no write on its key is admitted", held);
    ok(await L.deleted(key, id) === 4 && (await again()).ok, "…and one is as soon as the delete is answered");
  }

  {
    // (a volume from before the ledger, no inventory, being cleaned up: its deletes leave nothing behind)
    const v = await volume(), L = await ledgerOf(v.volume), b = await bucket();
    const cl = await adminMint({ volume: v.volume, mode: "cleanup" }), st = [];
    for (const n of ["a", "b", "c"]) { await b.put(`vols/${v.volume}/repo/data/aa/${n}`, n); st.push((await s3(v, cl, "DELETE", `repo/data/aa/${n}`)).status); }
    const r = await L.reconcile(0), s = await L.state();
    ok(st.join() === "204,204,204" && r.remaining === 0 && s.checking === 0 && s.bytes === 0, "deletes on a volume whose ledger never saw a write are settled", [st, r, s]);
  }

  // ---------- (c) racing compare-and-swap writers ----------
  {
    const v = await volume(), rw = await mint(v, "rw");
    const h0 = await s3(v, rw, "PUT", "HEAD", { body: "h0", headers: { "if-none-match": "*" } });
    const e0 = h0.headers.get("etag");
    const [x, y] = await Promise.all([
      s3(v, rw, "PUT", "HEAD", { body: "from-x", headers: { "if-match": e0 } }),
      s3(v, rw, "PUT", "HEAD", { body: "from-y", headers: { "if-match": e0 } }),
    ]);
    const st = [x.status, y.status].sort();
    const head = await s3(v, rw, "GET", "HEAD");
    const winner = x.status === 200 ? "from-x" : "from-y";
    const L = await (await ledgerOf(v.volume)).state();
    ok(st[0] === 200 && st[1] === 412 && head.text === winner && L.open === 0, "(c) two writers move HEAD from one ETag: one wins, the other 412, HEAD is the winner's, nothing outstanding", { st, head: head.text, L });
  }

  // ---------- part 3 through the Durable Object: budgets, records bound to their writer ----------
  {
    const v = await volume();
    const b = await admin("/v1/budget", { volume: v.volume, b: 700 });
    ok(b.status === 200 && JSON.parse(b.text).ceiling === 700, "(B) the admin sets the volume's ceiling to 700", b.text);
    const rw = await mint(v, "rw");
    const [x, y] = await Promise.all([
      s3(v, rw, "PUT", "repo/data/dd/one", { body: "1".repeat(400), headers: { "if-none-match": "*" } }),
      s3(v, rw, "PUT", "repo/data/dd/two", { body: "2".repeat(400), headers: { "if-none-match": "*" } }),
    ]);
    ok([x.status, y.status].sort().join() === "200,403", "(B) two 400-byte writes under B = 700: one admitted", [x.status, y.status]);
    const t = String(Math.floor(Date.now() / 1000));
    const mintH = async (host) => {
      const body = JSON.stringify({ volume: v.volume, mode: "rw", host });
      return JSON.parse((await call(B + "/v1/tokens", { method: "POST", body, headers: { "x-sb-time": t, authorization: "SBOwner " + ownerSig(v.ownerKey, `sb-mint\n${v.volume}\nrw\n${t}\n${sha(body)}`) } })).text);
    };
    const ha = await mintH("host-a"), hb = await mintH("host-b");
    const [p, q] = await Promise.all([
      s3(v, ha, "PUT", "bases/c.json", { body: "{}" }),
      s3(v, hb, "PUT", "bases/c.json", { body: "{}" }),
    ]);
    ok([p.status, q.status].sort().join() === "200,403", "(bases/ records bound to their host) two hosts writing a new bases/ record at once: one owns it", [p.status, q.status]);
    const owner = p.status === 200 ? ha : hb, intruder = p.status === 200 ? hb : ha;
    ok((await s3(v, intruder, "PUT", "bases/c.json", { body: "{\"x\":1}" })).status === 403 && (await s3(v, owner, "PUT", "bases/c.json", { body: "{\"y\":1}" })).status === 200,
      "(bases/ records bound to their host) …only its owner writes it again");
    const anon = await s3(v, rw, "PUT", "bases/n.json", { body: "{}" });
    const lk = await (await ledgerOf(v.volume)).key(`vols/${v.volume}/bases/n.json`);
    ok(anon.status === 403 && (await s3(v, ha, "GET", "bases/n.json")).status === 404 && lk === null,
      "(bases/ records bound to their host) a token with no host can't write a new bases/ record: refused, nothing stored or recorded", { status: anon.status, lk });
  }

  // (a day's usage record is read by its date, in UTC: with less than a minute of the day left, the next one is waited for)
  const wholeDay = async () => { const left = 86_400_000 - Date.now() % 86_400_000; if (left < 60_000) await new Promise((r) => setTimeout(r, left + 100)); };

  // ---------- usage: kept by the ledger, copied out by it ----------
  {
    await wholeDay();
    const v = await volume(), rw = await mint(v, "rw"), day = new Date().toISOString().slice(0, 10);
    await admin("/v1/budget", { volume: v.volume, b: 100_000 });
    const st = await Promise.all(Array.from({ length: 32 }, (_, i) => s3(v, rw, "PUT", `repo/data/uu/${i}`, { body: "u".repeat(100), headers: { "if-none-match": "*" } })));
    const L = await ledgerOf(v.volume), dir = `_sb/usage/sb/${v.volume}/`;
    const early = (await (await bucket()).list({ prefix: dir })).objects.length;
    const at = await L.alarmAt();
    ok(st.every((r) => r.status === 200) && early === 0 && at !== null && at <= Date.now() + 60_000, "(usage) 32 uploads at once write no usage record themselves; the copy is due within a minute", { early, at });
    await mf.dispose();
    await start();
    const left = await (await ledgerOf(v.volume)).copyUsage();
    const get = async (n) => JSON.parse(await (await (await bucket()).get(dir + n + ".json")).text());
    const t = await get("total"), d = await get(day);
    ok(left === 0 && t.bytes === 3200 && t.objects === 32 && d.bytesAdded === 3200 && d.A === 32, "(usage) …and after a restart the copy has all of them, exactly", { left, t, d });

    // a volume whose first request is a delete, of a key its ledger never knew; and a copy that fails in the object
    const v2 = await volume(), cl = await adminMint({ volume: v2.volume, mode: "cleanup" }), dir2 = `_sb/usage/sb/${v2.volume}/`;
    const key2 = `vols/${v2.volume}/repo/data/aa/older`;
    await (await bucket()).put(key2, "older");
    await (await bucket()).put(dir2 + day + ".json", "not a record");
    const del = await s3(v2, cl, "DELETE", "repo/data/aa/older"), L2 = await ledgerOf(v2.volume);
    const failed = await L2.copyUsage();
    ok(del.status === 204 && !(await (await bucket()).head(key2)) && failed === 1, "(usage) a delete of an object the ledger never knew; a day whose older record can't be read isn't copied over it", { del: del.status, failed });
    await (await bucket()).put(dir2 + day + ".json", JSON.stringify({ bytesAdded: 500, bytesRemoved: 0, A: 4, B: 3, roles: {} }));
    const then = [await L2.copyUsage(), await L2.copyUsage()], d2 = JSON.parse(await (await (await bucket()).get(dir2 + day + ".json")).text());
    ok(then.join() === "0,0" && d2.A === 5 && d2.B === 3 && d2.bytesAdded === 500 && d2.bytesRemoved === 0, "(usage) …and once it can, the copy has both, once", { then, d2 });
  }

  // ---------- the alarm settles on its own (a test-only grace of 1.5 s) ----------
  {
    await wholeDay();
    await mf.dispose();
    await start({ LEDGER_TEST_GRACE_MS: "1500" });
    // (with the test-only grace set, the Worker itself refuses to serve; the ledger objects are reached directly)
    const h = await call(B + "/v1/health");
    ok(h.status === 500, "(alarm) with LEDGER_TEST_GRACE_MS set, the Worker answers 500 to every request", h.status);
    const v = { volume: "v_alarmtest" };
    // (its place, as the store records it when a volume is made)
    await (await mf.getR2Bucket("BUCKET", "store")).put("_sb/places/v_alarmtest.json", JSON.stringify({ ...v, bucket: "sb", jurisdiction: "none" }));
    const L = await ledgerOf(v.volume);
    await L.claim("none");
    const key = `vols/${v.volume}/repo/data/al/lost`;
    const res = await L.reserve({ bucket: "sb", key, bytes: 64, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    ok(res.ok && (await L.alarmAt()) !== null, "(alarm) a reservation leaves the ledger's alarm set", await L.alarmAt());
    await (await bucket()).put(key, "a".repeat(64));
    const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
    ok(await until(async () => { const s = await L.state(); return s.open === 0 && s.bytes === 64; }, 15000), "(alarm) the alarm's reconcile counts the write whose reply was lost, with no reconcile call", await L.state());
    const del = await L.deleting(key, 0);
    ok(del && (await L.alarmAt()) !== null, "(alarm) a delete that starts leaves the alarm set", await L.alarmAt());
    await (await bucket()).delete(key);
    ok(await until(async () => { const s = await L.state(); return s.bytes === 0 && s.checking === 0; }, 15000), "(alarm) …and a delete whose answer never came is settled by it", await L.state());
    const copied = async (name) => { const o = await (await bucket()).get(`_sb/usage/sb/${v.volume}/${name}.json`); return o ? JSON.parse(await o.text()) : null; };
    ok(await until(async () => (await copied("total"))?.bytes === 0, 15000), "(alarm) …and the total it copies to the meta bucket follows", await copied("total"));
    const today = await copied(new Date().toISOString().slice(0, 10));
    ok(today?.bytesAdded === 64 && today.bytesRemoved === 64, "(alarm) …and so does the day's record", today);
    // (writes and deletes that are answered arm it too: both jobs are done, then it stops)
    ok(await until(async () => (await L.alarmAt()) === null, 15000), "(alarm) …and with nothing left to settle or copy, no alarm is set", await L.alarmAt());
    const w2 = await L.reserve({ bucket: "sb", key, bytes: 7, epoch: 0, limits: { bytes: 1000, objects: 100 } });
    await L.commit({ id: w2.id, etag: "e", size: 7 }, key);
    ok(await until(async () => (await L.alarmAt()) === null, 15000) && (await copied("total"))?.bytes === 7, "(alarm) an answered write is copied, and the alarm stops again", [await L.alarmAt(), await copied("total")]);
    await L.deleted(key, await L.deleting(key, 0));
    ok(await until(async () => (await L.alarmAt()) === null, 15000) && (await copied("total"))?.bytes === 0, "(alarm) …and so is an answered delete", [await L.alarmAt(), await copied("total")]);
    await mf.dispose();
    await start();
  }

  // ---------- the Worker refuses to serve with TRUST_FORWARDED ----------
  await mf.dispose();
  await start({ TRUST_FORWARDED: "1" });
  const r = await call(B + "/v1/health");
  ok(r.status === 500, "with TRUST_FORWARDED set, the Worker answers 500 to every request", r.status);
} finally {
  await mf?.dispose();
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
