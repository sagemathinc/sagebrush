// ci: web-sync.13 order=60 runner=bun
// sb-store's Worker entry (web/cloud/store/worker.ts, bundled) in workerd through Miniflare, with R2 simulated: the same
// requests the handler's unit suite makes on the disk backend, here through the R2 backend:
//   a volume is made; tokens minted with the owner key (rw, ro, prune); a create-only PUT, and the second one refused
//   (412); HEAD moved by compare-and-swap, a stale If-Match refused; a Range GET; ListObjectsV2; rw and ro can't
//   delete; prune keeps a fresh pack and can't delete HEAD; cleanup deletes the pack; a wrong secret and an unsigned request are refused.
//   bun web/cloud/store/test/test-store-worker.mjs      (Miniflare from web/cloud/site: `cd web/cloud/site && npm ci`;
//                                                        or SB_MINIFLARE_DIR=<a miniflare package directory>)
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
    bindings: { STORE_KEY: randomBytes(32).toString("base64url"), ADMIN_KEY: ADMIN, OPEN_CREATE: "1" },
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
  r = await call(...signRequest({ ...rw, secretAccessKey: rw.secretAccessKey.slice(0, -2) + "AA" }, "GET", P + "HEAD"));
  ok(r.status === 403 && codeOf(r) === "SignatureDoesNotMatch", "a wrong secret: SignatureDoesNotMatch", r.text);
  r = await call(P + "HEAD", { method: "GET" });
  ok(r.status === 403, "an unsigned GET: refused");
  ok(sha("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "(the test's own signer hashes as SigV4 needs)");
} finally {
  await mf.dispose();
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
