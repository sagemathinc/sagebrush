// ci: none (needs the pinned sb-cloud release binary; its CI step comes with the store ledger change, run by hand with SBCLOUD_BIN until then)
// sb-store end to end with the REAL sb-cloud binary: web/cloud/store/serve.ts on a temp directory (TLS with a throwaway
// self-signed certificate, which sb-cloud trusts through SSL_CERT_FILE: its release builds speak only https), a volume,
// tokens minted with the owner key, and then sb-cloud's own commands:
//   init, push, push a change, log (both versions), pull into another folder (the same), cat --range;
//   a second host (its own rw token and HOME) pulls and pushes, and the first sees it;
//   a ro token pulls, and its push is refused (AccessDenied), HEAD unmoved;
//   raw requests with the rw token: DELETE, an overwrite of the repository, a blind write of HEAD: refused;
//   forget and prune: refused with the rw token, done with a prune token (snapshot files deleted), the volume still
//   pulls; the usage record counts it all.
// No cloud credentials anywhere: the store's disk (or Miniflare's simulated R2) only.
//   bun web/cloud/store/test/test-store-sbcloud-e2e.mjs          (SBCLOUD_BIN=… to choose the binary)
//   SB_STORE_MINIFLARE=<miniflare package dir> bun web/cloud/store/test/test-store-sbcloud-e2e.mjs
//                                           (the same, against the Worker entry in workerd with R2 simulated)
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { ownerSig, sha, signRequest } from "./store-sign.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const BIN = process.env.SBCLOUD_BIN;
// (the sb-cloud this test was last run against; another one runs only with SBCLOUD_UNPINNED=1)
const SBCLOUD_SHA256 = "6171490b8bb74453a70e793243323d8db86b5ee993ec88ac73d54ba0bde0101b";
let failures = 0, passes = 0;
const ok = (c, m, d) => { console.log((c ? "ok   " : "FAIL ") + m + (!c && d !== undefined ? "  " + (typeof d === "string" ? d : JSON.stringify(d)).slice(0, 600) : "")); if (c) passes++; else failures++; };
if (!BIN || !existsSync(BIN)) { console.log("FAIL no sb-cloud binary (set SBCLOUD_BIN)"); process.exit(1); }
{
  const got = createHash("sha256").update(readFileSync(BIN)).digest("hex");
  if (got !== SBCLOUD_SHA256 && process.env.SBCLOUD_UNPINNED !== "1") { console.log(`FAIL sb-cloud isn't the pinned build (sha256 ${got}, pinned ${SBCLOUD_SHA256}); SBCLOUD_UNPINNED=1 to run anyway`); process.exit(1); }
}
console.log(`sb-cloud: ${BIN}`);

const T = mkdtempSync(join(tmpdir(), "sbstore-e2e-"));
let server;
try {
  // ---- a throwaway certificate for 127.0.0.1 ----
  const crt = join(T, "tls.crt"), key = join(T, "tls.key");
  const o = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", key, "-out", crt,
    "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-addext", "basicConstraints=critical,CA:FALSE"], { encoding: "utf8" });
  if (o.status !== 0) throw new Error("openssl: " + o.stderr);
  const ca = readFileSync(crt, "utf8");

  // ---- the store ----
  const MF = process.env.SB_STORE_MINIFLARE;
  if (MF) {
    const b = spawnSync("bun", ["build", join(ROOT, "worker.ts"), "--target", "browser", "--format", "esm", "--external", "cloudflare:workers", "--outfile", join(T, "worker.js")], { encoding: "utf8" });
    if (b.status !== 0) throw new Error("bun build: " + b.stderr);
    const port = String(42000 + Math.floor(Math.random() * 6000));
    server = spawn("node", [join(ROOT, "test/store-miniflare-run.mjs"), MF, join(T, "worker.js"), port, crt, key, join(T, "r2")], { stdio: ["ignore", "pipe", "pipe"] });
  } else {
    server = spawn("bun", [join(ROOT, "serve.ts"), "--port", "0", "--data", join(T, "data"), "--key-file", join(T, "keys/store.key"), "--open-create", "--tls-cert", crt, "--tls-key", key],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SB_STORE_RATE_RPS: "2000", SB_STORE_RATE_BURST: "4000", SB_STORE_PRUNE_GRACE_HOURS: "0" } });
  }
  let serverLog = "";
  server.stderr.on("data", (d) => (serverLog += d));
  const S = await new Promise((res, rej) => {
    let out = "";
    server.stdout.on("data", (d) => { out += d; const m = /listening on (https:\/\/[^ ]+)/.exec(out); if (m) res(m[1]); });
    server.on("exit", (c) => rej(new Error("serve.ts exited " + c + ": " + serverLog)));
    setTimeout(() => rej(new Error("serve.ts didn't start")), 15000);
  });
  console.log(`store: ${S}${MF ? " (workerd + simulated R2)" : " (serve.ts, disk)"}`);
  if (!MF) ok((statSync(join(T, "keys/store.key")).mode & 0o777) === 0o600 && statSync(join(T, "keys/store.key")).size === 32, "the store key file: made, 32 bytes, 0600");
  const call = (url, init = {}) => fetch(url, { ...init, tls: { ca } });

  const vol = await (await call(S + "/v1/volumes", { method: "POST", body: "{}" })).json();
  ok(/^v_[a-z2-7]{22}$/.test(vol.volume) && vol.endpoint === S + "/s3", "a volume created", vol.volume);
  async function mint(mode, host) {
    const t = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ volume: vol.volume, mode, host });
    const r = await call(S + "/v1/tokens", { method: "POST", headers: { "x-sb-time": t, authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-mint\n${vol.volume}\n${mode}\n${t}\n${sha(body)}`), "content-type": "application/json" }, body });
    const j = await r.json();
    if (!r.ok) throw new Error("mint: " + JSON.stringify(j));
    const f = join(T, `creds-${mode}-${host}`);
    writeFileSync(f, `access_key_id=${j.accessKeyId}\nsecret_access_key=${j.secretAccessKey}\ns3_endpoint=${j.endpoint}\n` + (j.sessionToken ? `session_token=${j.sessionToken}\n` : ""), { mode: 0o600 });
    return { ...j, file: f };
  }
  const rwA = await mint("rw", "host-a"), rwB = await mint("rw", "host-b"), ro = await mint("ro", "restore"), pr = await mint("prune", "hub");
  ok(rwA.prefix === `vols/${vol.volume}/` && rwA.accessKeyId.length <= 128, "tokens minted (rw for two hosts, ro, prune), prefix vols/<volume>/");

  const pw = join(T, "password");
  writeFileSync(pw, randomBytes(24).toString("base64"), { mode: 0o600 });
  function sb(tok, host, args, { input } = {}) {
    const home = join(T, "home-" + host);
    mkdirSync(home, { recursive: true });
    const r = spawnSync(BIN, args, { encoding: args.includes("cat") ? "buffer" : "utf8", timeout: 180000, input, env: {
      PATH: process.env.PATH, HOME: home, SBCLOUD_NO_KEY_CACHE: "1", SBCLOUD_HOST: host, SBCLOUD_CREDS: tok.file, SBCLOUD_BUCKET: "sb",
      SBCLOUD_NAME: vol.volume, SBCLOUD_PASSWORD_FILE: pw, SSL_CERT_FILE: crt } });
    let json;
    try { json = JSON.parse(String(r.stdout).trim().split("\n").pop()); } catch {}
    return { code: r.status, out: r.stdout, err: String(r.stderr), json };
  }
  const files = (d) => {
    const out = {};
    const walk = (p) => { for (const e of readdirSync(p, { withFileTypes: true })) { const q = join(p, e.name); if (e.isDirectory()) walk(q); else out[relative(d, q)] = readFileSync(q).toString("base64"); } };
    walk(d);
    return out;
  };
  const same = (a, b) => { const x = files(a), y = files(b); return JSON.stringify(Object.keys(x).sort()) === JSON.stringify(Object.keys(y).sort()) && Object.keys(x).every((k) => x[k] === y[k]); };
  // (what the store holds, seen through its own S3 API with the ro token: the same against the disk or R2)
  const has = async (rel) => (await call(...signRequest(ro, "HEAD", `${S}/s3/sb/vols/${vol.volume}/${rel}`))).status === 200;
  async function keys(dir) {
    const out = [];
    for (let tok = ""; ;) {
      const x = await (await call(...signRequest(ro, "GET", `${S}/s3/sb/?list-type=2&max-keys=3&prefix=${encodeURIComponent(`vols/${vol.volume}/${dir}`)}${tok ? "&continuation-token=" + encodeURIComponent(tok) : ""}`))).text();
      out.push(...[...x.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]));
      tok = x.match(/<NextContinuationToken>([^<]*)</)?.[1];
      if (!tok) return out;
    }
  }

  // ---- host A: init, push, push a change, log, pull, cat --range ----
  const A = join(T, "folder-a");
  mkdirSync(join(A, "sub"), { recursive: true });
  writeFileSync(join(A, "hello.txt"), "hello from host A\n");
  writeFileSync(join(A, "sub/numbers.txt"), Array.from({ length: 20000 }, (_, i) => String(i)).join("\n") + "\n");
  writeFileSync(join(A, "sub/random.bin"), randomBytes(3 * 2 ** 20));
  let r = sb(rwA, "host-a", ["init", "--json"]);
  ok(r.code === 0 && (await has("repo/config")), "sb-cloud init: the repository at vols/<volume>/repo/", r.err);
  r = sb(rwA, "host-a", ["push", A, "--json"]);
  ok(r.code === 0 && r.json?.head?.generation === 1 && (await has("HEAD")), "sb-cloud push: HEAD generation 1", r.err || r.json);
  appendFileSync(join(A, "hello.txt"), "a second line\n");
  writeFileSync(join(A, "new.txt"), "added in version 2\n");
  r = sb(rwA, "host-a", ["push", A, "--json"]);
  ok(r.code === 0 && r.json?.head?.generation === 2, "sb-cloud push of a change: generation 2 (HEAD moved by If-Match)", r.err || r.json);
  r = sb(rwA, "host-a", ["log", "--json"]);
  ok(r.code === 0 && r.json?.log?.length === 2, "sb-cloud log: both versions", r.err || r.json);
  const A2 = join(T, "pulled-a");
  r = sb(rwA, "host-a", ["pull", "--to", A2, "--json"]);
  ok(r.code === 0 && same(A, A2), "sb-cloud pull into another folder: the same files", r.err);
  r = sb(rwA, "host-a", ["cat", "sub/numbers.txt", "--range", "100:160"]);
  ok(r.code === 0 && Buffer.compare(r.out, readFileSync(join(A, "sub/numbers.txt")).subarray(100, 160)) === 0, "sb-cloud cat --range 100:160: those 60 bytes", r.err);

  // ---- host B: its own rw token pulls and pushes ----
  const Bd = join(T, "folder-b");
  r = sb(rwB, "host-b", ["pull", "--to", Bd, "--json"]);
  ok(r.code === 0 && same(A, Bd), "a second host (its own rw token): pull, the same files", r.err);
  writeFileSync(join(Bd, "from-b.txt"), "written on host B\n");
  r = sb(rwB, "host-b", ["push", Bd, "--json"]);
  ok(r.code === 0 && r.json?.head?.generation === 3, "…and push: generation 3", r.err || r.json);
  r = sb(rwA, "host-a", ["pull", "--to", A, "--json"]);
  ok(r.code === 0 && readFileSync(join(A, "from-b.txt"), "utf8") === "written on host B\n", "host A pulls host B's change", r.err);

  // ---- ro: pulls, can't push ----
  const R = join(T, "restored");
  r = sb(ro, "restore", ["pull", "--to", R, "--json"]);
  ok(r.code === 0 && same(A, R), "a ro token: pull, the same files", r.err);
  writeFileSync(join(R, "nope.txt"), "a ro token must not push this\n");
  r = sb(ro, "restore", ["push", R, "--json"]);
  // (sb-cloud may refuse a read-only push itself, before the store sees it: either way it fails, and the store's own
  //  refusal is checked below with a raw PUT)
  ok(r.code !== 0 && r.json?.applied !== true, "a ro token: push fails", r.err || r.json);
  r = sb(ro, "restore", ["log", "--json"]);
  ok(r.json?.log?.length === 3, "…and HEAD didn't move (3 versions)", r.json);
  const roPut = await call(...signRequest(ro, "PUT", `${S}/s3/sb/vols/${vol.volume}/repo/data/00/${"0".repeat(64)}`, { body: "x" }));
  ok(roPut.status === 403 && (await roPut.text()).includes("<Code>AccessDenied</Code>"), "…a raw PUT with the ro token: 403 AccessDenied");

  // ---- raw requests with an rw token: no delete, no overwrite ----
  const raw = (cred, method, rel, o) => call(...signRequest(cred, method, `${S}/s3/sb/vols/${vol.volume}/${rel}`, o));
  const packs = await keys("repo/data/");
  ok(packs.length >= 2 && packs.every((k) => /^vols\/v_[a-z2-7]+\/repo\/data\/[0-9a-f]{2}\/[0-9a-f]{64}$/.test(k)), `ListObjectsV2 across pages (3 a page): ${packs.length} packs`, packs);
  const pack = packs[0].slice(`vols/${vol.volume}/`.length);
  r = await raw(rwA, "DELETE", pack);
  ok(r.status === 403 && (await r.text()).includes("AccessDenied") && (await has(pack)), "a raw DELETE of a pack with an rw token: AccessDenied, still there");
  r = await raw(rwA, "PUT", "repo/config", { body: "overwritten" });
  ok(r.status === 412 && (await r.text()).includes("PreconditionFailed"), "a raw overwrite of repo/config (no condition): 412, create-only");
  const head = await raw(rwA, "HEAD", "repo/config");
  r = await raw(rwA, "PUT", "repo/config", { body: "overwritten", headers: { "if-match": head.headers.get("etag") } });
  ok(r.status === 403 && (await r.text()).includes("AccessDenied"), "…with its own ETag as If-Match: AccessDenied (repo keys are write-once)");
  r = await raw(rwA, "PUT", "HEAD", { body: "{}" });
  ok(r.status === 412, "a blind write of HEAD: 412 (only If-Match moves it)");
  r = await raw(rwA, "GET", "HEAD");
  ok(r.status === 200 && JSON.parse(await r.text()).generation === 3, "…HEAD is still generation 3");
  r = await call(...signRequest(rwA, "GET", `${S}/s3/sb/?list-type=2&prefix=vols%2F`));
  ok(r.status === 403, "listing every volume with an rw token: AccessDenied");

  // ---- forget and prune ----
  //  (--immediate is the hub's with no writer mid-push only: sb-cloud (PR 1184's build, Dec 19) requires --no-push-in-flight
  //  with it, for forget as for prune)
  const help = spawnSync(BIN, ["--help"], { encoding: "utf8" }).stdout;
  if (/^\s+forget\s/m.test(help) && /^\s+prune\s/m.test(help)) {
    r = sb(rwA, "host-a", ["forget", vol.volume, "--keep-last", "1", "--apply", "--immediate", "--no-push-in-flight", "--json"]);
    ok(r.code !== 0 && r.json?.applied !== true, "sb-cloud forget with an rw token: refused (the prune lease)", r.err || r.json);
    const snapsBefore = (await keys("repo/snapshots/")).length;
    if (MF) {
      // (the Worker's prune keeps every repository object younger than 48 h: this run's are all minutes old)
      r = sb(pr, "hub", ["forget", vol.volume, "--keep-last", "1", "--apply", "--immediate", "--no-push-in-flight", "--json"]);
      ok((await keys("repo/snapshots/")).length === snapsBefore, "on the Worker, forget with a prune token deletes no snapshot file younger than 48 h", r.err || r.json);
      const R2w = join(T, "restored-w");
      r = sb(ro, "restore", ["pull", "--to", R2w, "--json"]);
      ok(r.code === 0 && same(A, R2w), "…and the volume still pulls", r.err);
    } else {
    r = sb(pr, "hub", ["forget", vol.volume, "--keep-last", "1", "--apply", "--immediate", "--no-push-in-flight", "--json"]);
    ok(r.code === 0 && r.json?.applied === true && r.json?.counts?.forget >= 1, "sb-cloud forget --apply with a prune token: snapshots forgotten", r.err || r.json);
    const snapsAfter = (await keys("repo/snapshots/")).length;
    ok(snapsAfter < snapsBefore && (await has("forgotten.json")), `…their snapshot files deleted (${snapsBefore} -> ${snapsAfter}), forgotten.json written`);
    const packsBefore = (await keys("repo/data/")).length;
    r = sb(pr, "hub", ["prune", vol.volume, "--apply", "--immediate", "--grace", "0s", "--no-push-in-flight", "--json"]);
    const packsAfter = (await keys("repo/data/")).length, pj = r.json?.prune ?? {};
    ok(r.code === 0 && r.json?.applied === true && !(await has("prune.lock")), "sb-cloud prune --apply (no grace) with a prune token: done, its lease released (deleted)", r.err || r.json);
    // (repacked and unreferenced packs deleted; the repack writes at most one new pack this small)
    ok(pj.repack_packs + pj.unreferenced_packs > 0 && packsAfter <= packsBefore - pj.repack_packs - pj.unreferenced_packs + 1,
      `…its deletes went through the store: packs ${packsBefore} -> ${packsAfter} (repacked ${pj.repack_packs}, unreferenced ${pj.unreferenced_packs})`, pj);
    const R2 = join(T, "restored-2");
    r = sb(ro, "restore", ["pull", "--to", R2, "--json"]);
    ok(r.code === 0 && same(A, R2), "after forget and prune: a pull still gives the latest version", r.err);
    }
  } else {
    console.log("(this sb-cloud has no forget/prune: those rows skipped)");
  }

  // ---- usage ----
  const t = String(Math.floor(Date.now() / 1000));
  const u = await (await call(`${S}/v1/usage?volume=${vol.volume}`, { headers: { "x-sb-time": t, authorization: "SBOwner " + ownerSig(vol.ownerKey, `sb-usage\n${vol.volume}\n${t}`) } })).json();
  ok(u.A > 10 && u.B > 10 && u.bytesAdded > 3 * 2 ** 20 && u.stored.bytes > 3 * 2 ** 20 && u.stored.objects > 5, "the usage record: class A and B requests, bytes added, what is stored", u);
  ok(!/InternalError|sb-store:.*(failed|Error)/.test(serverLog), "no errors in the store's log", serverLog);
} catch (e) {
  ok(false, "the test ran to its end", String(e?.stack ?? e));
} finally {
  server?.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  rmSync(T, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
