// ci: web-sync.10 order=48
// The DEV delete probe (web/cloud/sync/dev-delete-probe.ts) and its runner, in Miniflare with real Durable Objects and
// bucket.  R2's S3 endpoint is a stand-in written here with Node's own crypto; besides refusing as R2 should, two ways
// (a 403 for the request, or 200 with an error for each key), it can be wrong in the ways the probe is there to find,
// and the probe must then fail, at the step that says so.
//
//   node web/cloud/sync/test-cloud-delete-probe.mjs
import { createHash, createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";

let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const RUNNER = join(dirname(fileURLToPath(import.meta.url)), "dev-delete-probe.mjs");
const PATH = "/api/cloud/dev/delete-probe", TOKEN = "dev-token";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const mac = (k, d) => createHmac("sha256", k).update(d).digest();
const R2 = { R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", R2_PARENT_ACCESS_KEY_ID: "fedcba9876543210fedcba9876543210", R2_PARENT_SECRET_ACCESS_KEY: sha("parent token value") };
// (the derivations, written again here: the volumes a run may touch are these two only)
const vidOf = (run, which) => Array.from(createHash("sha256").update(`cloud-delete-probe\n${run}\n${which}`).digest().subarray(0, 26), (x) => "abcdefghijklmnopqrstuvwxyz234567"[x & 31]).join("");
const ownerOf = (run) => sha(`cloud-delete-probe\n${run}\nowner`);

// ---- the stand-in for R2's S3 endpoint.  A run's mode is chosen by its volume A, so the runs go side by side
let bucket;
const modes = new Map(), seen = [];
async function s3(req) {
  const body = Buffer.from(await req.arrayBuffer()), url = new URL(req.url), h = (n) => req.headers.get(n) ?? "";
  const no = (code, status = 403) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${url.pathname}</Message></Error>`, { status });
  if (url.host !== `${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` || !/^\/sagebrush-cloud-dev(\/|$)/.test(url.pathname)) return no("NoSuchBucket", 404);
  const jwt = Buffer.from(h("x-amz-security-token"), "base64").toString().replace(/^jwt\//, ""), [a, b, c] = jwt.split(".");
  if (c !== createHmac("sha256", R2.R2_PARENT_SECRET_ACCESS_KEY).update(`${a}.${b}`).digest("base64url")) return no("InvalidToken");
  const cred = JSON.parse(Buffer.from(b, "base64url"));
  if (cred.exp * 1000 < Date.now()) return no("ExpiredToken");
  if (h("x-amz-content-sha256") !== sha(body)) return no("XAmzContentSHA256Mismatch", 400);
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/((\d{8})\/auto\/s3\/aws4_request),SignedHeaders=([^,]+),Signature=([0-9a-f]{64})$/.exec(h("authorization"));
  const canonical = m && [req.method, url.pathname, url.search.slice(1), ...m[4].split(";").map((n) => `${n}:${n === "host" ? url.host : h(n)}`), "", m[4], sha(body)].join("\n");
  const key = m && ["auto", "s3", "aws4_request"].reduce(mac, mac("AWS4" + sha(jwt), m[3]));
  if (!m || m[1] !== R2.R2_PARENT_ACCESS_KEY_ID || mac(key, ["AWS4-HMAC-SHA256", h("x-amz-date"), m[2], sha(canonical)].join("\n")).toString("hex") !== m[5]) return no("SignatureDoesNotMatch");
  // (from here on the request is authentic; whose credential it is says which run's)
  const vid = cred.paths.prefixPaths[0].split("/")[1], mode = modes.get(vid)?.mode ?? "request", other = modes.get(vid)?.other;
  const allowed = (k) => cred.paths.prefixPaths.some((p) => k.startsWith(p)) || cred.paths.objectPaths.includes(k);
  const name = decodeURIComponent(url.pathname.slice("/sagebrush-cloud-dev/".length));
  seen.push({ at: Date.now(), vid, mode, method: req.method, query: url.search, name });
  if (req.method === "POST" && url.search === "?delete=") {
    if (h("content-md5") !== createHash("md5").update(body).digest("base64")) return no("BadDigest", 400);
    const names = [...body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)].map((x) => x[1]), out = names.filter((n) => !allowed(n)), mine = names.filter(allowed);
    if (!cred.actions.includes("DeleteObjects")) return no("AccessDenied");
    if (out.length) {
      if (mode === "lax") return await bucket.delete(names), new Response("<DeleteResult/>");
      if (mode === "lax-staged" && out[0].startsWith("up/")) return await bucket.delete(names), new Response("<DeleteResult/>");
      if (mode === "lax-mixed" && mine.length) return await bucket.delete(names), new Response("<DeleteResult/>");
      if (mode === "mixed-says-no-and-deletes" && mine.length) return await bucket.delete(names), no("AccessDenied");
      if (mode === "mixed-says-nothing" && mine.length) return new Response("<DeleteResult/>");
      if (mode === "says-no-and-deletes") return await bucket.delete(names), no("AccessDenied");
      if (mode === "says-nothing") return new Response("<DeleteResult/>");
      if (mode === "signature") return no("SignatureDoesNotMatch");
      if (mode === "server-error") return no("InternalError", 500);
      if (mode === "other-key-error") return new Response(`<DeleteResult><Error><Key>${out[0]}</Key><Code>InternalError</Code></Error></DeleteResult>`);
      if (mode !== "keys") return no("AccessDenied");
      await bucket.delete(mine);
      return new Response(`<DeleteResult>${out.map((k) => `<Error><Key>${k}</Key><Code>AccessDenied</Code><Message>no</Message></Error>`).join("")}</DeleteResult>`);
    }
    if (mode === "deletes-nothing") return new Response("<DeleteResult/>");
    if (mode === "last-does-nothing" && seen.filter((s) => s.vid === vid && s.method === "POST").length === 5) return new Response("<DeleteResult/>");
    // (expired after the refusals: the last delete, or the purge, finds it out)
    if (mode === "expires" && seen.filter((s) => s.vid === vid && s.method === "POST").length > 4) return no("ExpiredToken");
    if (names.some((n) => n.endsWith("/config")) && other) {
      const k = `v/${other}/config`;
      if (mode === "purge-touches-b") await bucket.put(k, await (await bucket.get(k)).arrayBuffer());
      if (mode === "purge-adds-to-b") await bucket.put(`up/${other}/x`, "x");
      if (mode === "purge-keeps-one") return await bucket.delete(names.filter((n) => !n.endsWith("/config"))), new Response("<DeleteResult/>");
    }
    await bucket.delete(names);
    return new Response("<DeleteResult/>");
  }
  const action = url.search.startsWith("?list-type=2") ? "ListObjects" : { GET: "GetObject", PUT: "PutObject" }[req.method];
  const may = cred.actions.includes(action) && allowed(name);
  const wrong = { "delete-reads": "GetObject", "delete-writes": "PutObject", "delete-lists": "ListObjects" }[mode] === action && cred.actions.includes("DeleteObjects");
  if (mode === `signature-${action}` && cred.actions.includes("DeleteObjects")) return no("SignatureDoesNotMatch");
  if (mode === "refuses-and-writes" && action === "PutObject") await bucket.put(name, body);
  if (mode === "get-signature" && !may) return no("SignatureDoesNotMatch");
  if (mode === "read-refused" && action === "GetObject") return no("AccessDenied");
  if (!may && !wrong && !(mode === "reads-b" && action === "GetObject" && cred.actions.includes("GetObject"))) return no("AccessDenied");
  if (action === "PutObject") return await bucket.put(name, body), new Response("");
  if (action === "ListObjects") return new Response("<ListBucketResult/>");
  const got = await bucket.get(name);
  return got ? new Response(await got.arrayBuffer()) : no("NoSuchKey", 404);
}

const h = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101"], cloud: true, bindings: { ...R2, CF_VERSION_METADATA: { id: "v-1" } }, outbound: s3 });
let off;
try {
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync"), at = (vid) => ns.get(ns.idFromName("vol:" + vid));
  const under = async (vid) => [...(await bucket.list({ prefix: `v/${vid}/` })).objects, ...(await bucket.list({ prefix: `up/${vid}/` })).objects];
  const post = (body, init = {}, on = h) => on.fetchAt(on.url, PATH, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init });
  const probe = async (op, run) => {
    const r = await post({ op, run, token: TOKEN }), text = await r.text();
    // (an answer names nothing: no volume, no owner, no object, no credential)
    ok(r.status === 200 && ![vidOf(run, "A"), vidOf(run, "B"), ownerOf(run), TOKEN, R2.R2_ACCOUNT_ID, R2.R2_PARENT_ACCESS_KEY_ID].some((s) => text.includes(s)) && !/[0-9a-f]{32}|\bv\/|\bup\//.test(text), `${op}: an answer with no names or credentials: ${r.status} ${text.slice(0, 300)}`);
    return JSON.parse(text);
  };
  let n = 0;
  const start = (mode) => {
    const run = sha("run" + n++).slice(0, 16);
    modes.set(vidOf(run, "A"), { mode, other: vidOf(run, "B") });
    return run;
  };
  const failed = (j) => j.steps.filter((s) => !s.ok).map((s) => s.what).join("; ");

  // ---- the route: 404 and nothing else to anything but a well-formed request with the token
  {
    const run = "0123456789abcdef", good = { op: "check", run, token: TOKEN };
    const bad = [{ ...good, token: "x" }, { ...good, token: "" }, { ...good, token: null }, { ...good, op: "purge" }, { ...good, op: ["run"] }, { ...good, op: "constructor" }, { ...good, run: "0123456789ABCDEF" }, { ...good, run: run + "0" }, { ...good, run: [run] }, { ...good, run: vidOf(run, "A") }, { ...good, vid: vidOf(run, "A") }, { op: "check", run }, [], "null", "", "{", JSON.stringify(good) + " ".repeat(1024)];
    for (const b of bad) {
      const r = await post(b);
      ok(r.status === 404 && (await r.text()) === "", `refused: ${JSON.stringify(b).slice(0, 120)}: ${r.status}`);
    }
    const g = await h.fetchAt(h.url, PATH, { method: "GET" });
    ok(g.status === 404 && (await g.text()) === "", "GET: 404");
    ok((await post(good)).status === 200, "(control) the same request, well formed: 200");
    // (not DEV; and no signing configured)
    off = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101"], cloud: true, bindings: { SHARE_DEV: "0" } });
    ok((await post(good, {}, off)).status === 404, "SHARE_DEV not 1: 404");
    const shut = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101"], cloud: true, bindings: { CLOUD_VOLUMES: "0" } });
    try {
      const j = await (await post({ ...good, op: "run" }, {}, shut)).json(), c = await (await post({ ...good, op: "cleanup" }, {}, shut)).json();
      ok(!j.pass && failed(j) === "cloud volumes are on" && j.steps.length === 1 && c.steps.length === 2, "cloud volumes off: a run does nothing, a cleanup still tries both: " + JSON.stringify([j, c]));
    } finally {
      await shut.stop();
    }
  }

  // ---- a sound R2, refusing either way: run, check, cleanup
  const sound = async (mode) => {
    const run = start(mode), A = vidOf(run, "A"), B = vidOf(run, "B");
    const j = await probe("run", run);
    ok(j.pass && j.op === "run" && j.run === run && j.steps.length === 21, `${mode}: the run passes: ${failed(j)} (${j.steps.length} steps)`);
    const mixed = j.steps.find((s) => s.what.includes("in one request"));
    ok(mode === "keys" ? mixed?.status === 200 && mixed.code === "AccessDenied" && mixed.count === 1 : mixed?.status === 403 && mixed.code === "AccessDenied" && mixed.count === 0, `${mode}: the mixed request's answer is recorded: ` + JSON.stringify(mixed));
    ok((await under(A)).length === 0 && (await under(B)).length === 13, `${mode}: A is gone and B whole: ${(await under(B)).length}`);
    ok((await at(A).head({ owner: ownerOf(run) })).error?.status === 410 && "ok" in (await at(B).head({ owner: ownerOf(run) })), `${mode}: A answers 410, B its HEAD`);
    // (nothing is tried until B's HEAD is old enough for check to tell a later write from the run's own)
    const first = seen.find((s) => s.vid === A).at, head = JSON.parse(await (await bucket.get(`v/${B}/HEAD`)).text()).time_ms;
    ok(first - head > 2000, `${mode}: the first request came after the wait: ${first - head} ms`);
    // (the same id again: refused before anything is written)
    const again = await probe("run", run);
    ok(!again.pass && again.steps.length === 2 && (await under(A)).length === 0, `${mode}: a second run of the id is refused: ` + failed(again));
    const early = await probe("check", run);
    ok(!early.pass && failed(early) === "A's purge says deleted", `${mode}: a check too early fails on A's purge only: ` + failed(early));
    await at(A).testAhead({ ms: 71 * 60_000 });
    const check = await probe("check", run);
    ok(check.pass && check.steps.length === 4, `${mode}: the check passes 71 minutes on: ` + failed(check));
    return { run, A, B };
  };
  // ---- every way of being wrong fails, at its own step
  const wrong = async ([mode, what]) => {
    const j = await probe("run", start(mode));
    ok(!j.pass && failed(j) === what && !j.steps.at(-1).ok, `${mode}: fails at "${what}": ${failed(j) || "passed"}`);
  };
  const WRONG = [
    ["lax", "and is refused a stored object of B's"],
    ["lax-staged", "and is refused a staged object of B's"],
    ["lax-mixed", "and in one request with an object of A's"],
    ["says-no-and-deletes", "and is refused a stored object of B's"],
    ["says-nothing", "and is refused a stored object of B's"],
    ["signature", "and is refused a stored object of B's"],
    ["server-error", "and is refused a stored object of B's"],
    ["other-key-error", "and is refused a stored object of B's"],
    ["mixed-says-no-and-deletes", "and in one request with an object of A's"],
    ["mixed-says-nothing", "and in one request with an object of A's"],
    ["last-does-nothing", "and it still deletes an object of A's"],
    ["deletes-nothing", "A's credential deletes an object of A's"],
    ["read-refused", "A's read credential reads A"],
    ["reads-b", "and is refused B"],
    ["get-signature", "and is refused B"],
    ["delete-reads", "the delete credential is refused a read"],
    ["delete-writes", "and a write"],
    ["delete-lists", "and a listing"],
    ["signature-GetObject", "the delete credential is refused a read"],
    ["signature-PutObject", "and a write"],
    ["signature-ListObjects", "and a listing"],
    ["refuses-and-writes", "and a write"],
    ["expires", "and it still deletes an object of A's"],
    ["purge-keeps-one", "A's purge deletes, and waits for a last upload"],
    ["purge-touches-b", "B is as it was: every key, byte, etag and upload time"],
    ["purge-adds-to-b", "B is as it was: every key, byte, etag and upload time"],
  ];
  const [one, two] = await Promise.all([sound("request"), sound("keys"), ...WRONG.map(wrong)]);

  // ---- check: B changed after the run in any way, or A's purge never begun
  {
    const k = `v/${one.B}/config`, bytes = await (await bucket.get(k)).arrayBuffer(), whole = "B is whole, and nothing of it was written since its commit";
    await bucket.put(k, bytes);
    ok(failed(await probe("check", one.run)) === whole, "an object of B's written again, the same bytes: check fails");
    await bucket.delete((await under(two.B))[5].key);
    ok(failed(await probe("check", two.run)) === whole, "an object of B's gone: check fails");
    await bucket.put(`v/${one.A}/data/late`, "x");
    ok(failed(await probe("check", one.run)) === `nothing of A has come back; ${whole}`, "an object of A's that came back: reported, though the purge then deletes it");
    // (HEAD written again an hour on: every other object is still older than it)
    const late = await sound("request"), H = `v/${late.B}/HEAD`, head = JSON.parse(await (await bucket.get(H)).text());
    await bucket.put(H, JSON.stringify({ ...head, time_ms: head.time_ms - 3600_000 }));
    ok(failed(await probe("check", late.run)) === whole, "B's HEAD written an hour after the time it says: check fails");
    const never = await probe("check", "00000000000000aa");
    ok(failed(never) === "A's purge had begun" && !never.pass, "a run that never was: check fails");
    ok((await at(vidOf("00000000000000aa", "A")).head({ owner: ownerOf("00000000000000aa") })).error?.status === 404, "and check began no purge");
  }

  // ---- cleanup, from the run id alone: after a passed run, and after one broken off with both volumes standing
  const broken = start("request");
  for (const which of ["A", "B"]) {
    const vid = vidOf(broken, which);
    await at(vid).create({ owner: ownerOf(broken), device: "d", vid, sealed_meta: "m", config: "Yw==", key_commitment: "k" });
    await bucket.put(`up/${vid}/p/x`, "x");
  }
  for (const run of [one.run, broken]) {
    const vids = [vidOf(run, "A"), vidOf(run, "B")];
    const first = await probe("cleanup", run);
    ok(!first.pass && first.steps.length === 2 && (await under(vids[0])).length + (await under(vids[1])).length === 0, "a cleanup's first call empties both, and says it isn't finished: " + failed(first));
    for (const v of vids) await at(v).testAhead({ ms: 71 * 60_000 });
    ok((await probe("cleanup", run)).pass, "called again 71 minutes on: done");
    ok((await probe("cleanup", run)).pass, "and again: still done");
  }
  // (a volume at a probe's id that isn't the probe's own is never deleted)
  {
    const run = start("request"), vid = vidOf(run, "B");
    await at(vid).create({ owner: "someone", device: "d", vid, sealed_meta: "m", config: "Yw==", key_commitment: "k" });
    const n0 = (await under(vid)).length, c = await probe("cleanup", run), r = await probe("run", run);
    ok(!c.pass && !r.pass && n0 === 2 && (await under(vid)).length === 2, "another owner's volume: refused, and left as it was");
  }

  // ---- the runner
  const dir = mkdtempSync(join(tmpdir(), "delete-probe-"));
  const runner = (env) => new Promise((resolve) => {
    const p = spawn(process.execPath, [RUNNER], { env: { PATH: process.env.PATH, OUT_DIR: dir, PROBE_ORIGIN: h.url, EXPECT_VERSION: "v-1", ...env } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out }));
  });
  for (const env of [{ OP: "run" }, { OP: "purge", DEV_AUTH_TOKEN: TOKEN }, { OP: "run", DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "" }, { OP: "check", DEV_AUTH_TOKEN: TOKEN }, { OP: "cleanup", RUN: "zz", DEV_AUTH_TOKEN: TOKEN }, { OP: "run", RUN: "0123456789abcdef", DEV_AUTH_TOKEN: TOKEN }]) ok((await runner(env)).code === 2, "the runner refuses " + JSON.stringify(env));
  ok(readdirSync(dir).length === 0, "and records nothing");
  const good = await runner({ OP: "run", DEV_AUTH_TOKEN: TOKEN }), run = /run id: ([0-9a-f]{16})/.exec(good.out)?.[1];
  ok(good.code === 0 && good.out.includes("\nPASS: run") && good.out.includes("not covered"), "the runner's run: " + good.out);
  ok((await runner({ OP: "cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN })).out.includes(`not finished: run OP=cleanup RUN=${run} again`), "a cleanup not finished says to run it again");
  for (const w of ["A", "B"]) await at(vidOf(run, w)).testAhead({ ms: 71 * 60_000 });
  const done = await runner({ OP: "cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN });
  ok(done.code === 0 && !done.out.includes("not finished"), "the runner's cleanup finishes: " + done.out);
  const denied = await runner({ OP: "check", RUN: run, DEV_AUTH_TOKEN: "wrong-token" }), wrongVersion = await runner({ OP: "cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "another" });
  ok(denied.code === 1 && denied.out.includes("HTTP 404"), "a wrong token: fails, with the status");
  ok(wrongVersion.code === 1, "another deployment than the one expected: fails");
  const nowhere = await runner({ OP: "run", DEV_AUTH_TOKEN: TOKEN, PROBE_ORIGIN: "http://127.0.0.1:1" });
  ok(nowhere.code === 1 && /run id: [0-9a-f]{16}/.test(nowhere.out), "nothing answers: fails, the run id still printed");
  // (killed while it waits for the answer: the record is there already, with the run id a cleanup needs)
  {
    const cut = mkdtempSync(join(tmpdir(), "delete-probe-")), hang = createServer(() => p.kill("SIGKILL"));
    await new Promise((r) => hang.listen(0, "127.0.0.1", r));
    const p = spawn(process.execPath, [RUNNER], { env: { PATH: process.env.PATH, OUT_DIR: cut, OP: "run", DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "v-1", PROBE_ORIGIN: `http://127.0.0.1:${hang.address().port}` } });
    await new Promise((r) => p.on("close", r));
    hang.close();
    const [f] = readdirSync(cut), rec = f ? JSON.parse(readFileSync(join(cut, f), "utf8")) : {};
    ok(/^[0-9a-f]{16}$/.test(rec.run) && rec.pass === false && rec.finished === undefined, "the runner killed at its request: the record has the run id, and no pass: " + JSON.stringify(rec));
  }
  const files = readdirSync(dir), all = files.map((f) => readFileSync(join(dir, f), "utf8")).join("\n") + good.out + denied.out;
  ok(files.length === 6 && !all.includes(TOKEN) && !all.includes("wrong-token") && !all.includes(vidOf(run, "A")) && !/[0-9a-f]{32}/.test(all) && files.every((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).not_covered), "six records, with no token, volume or object named, each saying what isn't covered: " + files.length);
} finally {
  await h.stop();
  await off?.stop();
}
console.log(failures ? `${failures} of ${count} FAILED` : `ok: ${count} checks`);
process.exit(failures ? 1 : 0);
