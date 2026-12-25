// ci: web-sync.10 order=48
// The DEV delete probe (web/cloud/sync/dev-delete-probe.ts) and its runner, in Miniflare with real Durable Objects and
// bucket.  R2's S3 endpoint is a stand-in written here with Node's own crypto; besides refusing as R2 should, two ways
// (a 403 for the request, or 200 with an error for each key), it can be wrong in the ways the probe is there to find,
// and the probe must then fail, at the step that says so.
//
//   node web/cloud/sync/test-cloud-delete-probe.mjs
import { createHash, createHmac, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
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
  seen.push({ vid, mode, method: req.method, query: url.search, name });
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
    if (await modes.get(vid)?.down?.()) return no("ServiceUnavailable", 503);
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
  if (mode === "other-bucket" && action === "GetObject") return no("NoSuchKey", 404);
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
  const probe = async (op, run, version = "v-1") => {
    const r = await post({ op, run, token: TOKEN, version: op === "cleanup" ? "" : version }), text = await r.text();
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
    const run = "0123456789abcdef", good = { op: "check", run, token: TOKEN, version: "v-1" };
    const bad = [{ ...good, token: "x" }, { ...good, token: "" }, { ...good, token: null }, { ...good, op: "purge" }, { ...good, op: ["run"] }, { ...good, op: "constructor" }, { ...good, run: "0123456789ABCDEF" }, { ...good, run: run + "0" }, { ...good, run: [run] }, { ...good, run: vidOf(run, "A") }, { ...good, vid: vidOf(run, "A") }, { op: "check", run }, { op: "check", run, token: TOKEN }, { ...good, version: 1 }, { ...good, version: "v 1" }, { ...good, version: "x".repeat(65) }, [], "null", "", "{", JSON.stringify(good) + " ".repeat(1024)];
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
    const shut = await startCloud({ accounts: ["c1c1c1c1-0001-4c1c-8c1c-c1c1c1c1c101"], cloud: true, bindings: { ...R2, CLOUD_VOLUMES: "0", CF_VERSION_METADATA: { id: "v-1" } } });
    try {
      const j = await (await post({ ...good, op: "run" }, {}, shut)).json(), c = await (await post({ ...good, op: "cleanup" }, {}, shut)).json();
      ok(!j.pass && failed(j) === "cloud volumes are on" && j.steps.length === 3 && c.steps.length === 3, "cloud volumes off: a run does nothing, a cleanup still tries both: " + JSON.stringify([j, c]));
    } finally {
      await shut.stop();
    }
  }

  const text = (run, which, role) => `cloud-delete-probe\n${run}\n${which} ${role}`, b64 = (x) => Buffer.from(x).toString("base64");
  // ---- a sound R2, refusing either way: run, check, cleanup
  const sound = async (mode) => {
    const run = start(mode), A = vidOf(run, "A"), B = vidOf(run, "B");
    const j = await probe("run", run);
    ok(j.pass && j.op === "run" && j.run === run && j.steps.length === 25, `${mode}: the run passes: ${failed(j)} (${j.steps.length} steps)`);
    const mixed = j.steps.find((s) => s.what.includes("in one request"));
    ok(mode === "keys" ? mixed?.status === 200 && mixed.code === "AccessDenied" && mixed.count === 1 : mixed?.status === 403 && mixed.code === "AccessDenied" && mixed.count === 0, `${mode}: the mixed request's answer is recorded: ` + JSON.stringify(mixed));
    ok((await under(A)).length === 0 && (await under(B)).length === 14, `${mode}: A is gone and B whole, with the note: ${(await under(B)).length}`);
    ok((await at(A).head({ owner: ownerOf(run) })).error?.status === 410 && "ok" in (await at(B).head({ owner: ownerOf(run) })), `${mode}: A answers 410, B its HEAD`);
    // (the same id again: refused before anything is written)
    const again = await probe("run", run);
    ok(!again.pass && again.steps.length === 4 && (await under(A)).length === 0 && (await under(B)).length === 14, `${mode}: a second run of the id is refused, and empties nothing: ` + failed(again));
    const early = await probe("check", run);
    ok(!early.pass && early.again === true && failed(early) === "A's purge says deleted" && (await under(B)).length === 14, `${mode}: a check too early fails on A's purge only, and leaves B for the next: ` + failed(early));
    await at(A).testAhead({ ms: 71 * 60_000 });
    const other = await probe("check", run, "v-2");
    ok(!other.pass && other.again === true && failed(other) === "this is the deployment expected" && (await under(B)).length === 14, `${mode}: a check of another deployment does nothing: ` + failed(other));
    const check = await probe("check", run);
    ok(check.pass && check.ran === "v-1" && check.again === undefined && check.steps.length === 8 && (await under(B)).length === 0, `${mode}: the check passes 71 minutes on, and empties B: ` + failed(check));
    return { run, A, B };
  };
  // ---- every way of being wrong fails, at its own step
  // (and then both volumes are emptied, unless that R2 is one that can't; then the answer says which wasn't)
  const LEFT = " (left as it is: something in it isn't the run's)";
  const LEAVES = { "deletes-nothing": "A", expires: "A", "purge-keeps-one": "A", "purge-adds-to-b": "B" };
  const wrong = async ([mode, what]) => {
    const run = start(mode), j = await probe("run", run), bad = j.steps.filter((s) => !s.ok).map((s) => s.what), leaves = LEAVES[mode];
    ok(!j.pass && bad[0] === what && bad.slice(1).join() === (leaves ? `after the failure, ${leaves} is emptied${mode === "purge-adds-to-b" ? LEFT : ""}` : ""), `${mode}: fails at "${what}": ${failed(j) || "passed"}`);
    ok(j.steps.at(-1).what.startsWith("after the failure, B is emptied") && j.steps.at(-2).what === "after the failure, A is emptied", `${mode}: emptying both is tried last`);
    for (const w of ["A", "B"]) ok(((await under(vidOf(run, w))).length > 0) === (w === leaves), `${mode}: ${w} is ${w === leaves ? "reported as left" : "empty"} after the failure`);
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
    ["read-refused", "the bucket is DEV's: A's read credential reads what was written"],
    ["other-bucket", "the bucket is DEV's: A's read credential reads what was written"],
    ["reads-b", "A's read credential is refused B"],
    ["get-signature", "A's read credential is refused B"],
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
  // ---- check: a volume changed after the run in any way, or A's purge never begun.  It then empties B all the same
  const WHOLE = "B is as the run left it: every key, byte, etag and upload time", PASSED = "the run passed, by its own note, and no check or cleanup has ended it";
  const EMPTIED = "B is emptied, its check done";
  const changed = async ([name, change, want, left, early, leftB = 0]) => {
    const run = start("request"), A = vidOf(run, "A"), B = vidOf(run, "B");
    ok((await probe("run", run)).pass, `${name}: (control) the run passes`);
    if (!early) await at(A).testAhead({ ms: 71 * 60_000 });
    await change({ run, A, B });
    const j = await probe("check", run);
    ok(!j.pass && failed(j) === want, `${name}: check fails: ${failed(j)}`);
    ok((await under(A)).length === left && (await under(B)).length === leftB, `${name}: ${leftB || "nothing"} left in B, ${left} in A`);
    // (that was the last word: neither another check nor one after a cleanup passes, and what was left stays left)
    const kept = JSON.stringify((await under(B)).filter((o) => !o.key.endsWith("/passed")).map((o) => [o.key, o.etag, o.uploaded])), more = await probe("check", run), c = await probe("cleanup", run);
    ok(!more.pass && more.again === undefined && more.ran === null && failed(more).includes(PASSED), `${name}: no later check passes: ${failed(more)}`);
    ok(JSON.stringify((await under(B)).filter((o) => !o.key.endsWith("/passed")).map((o) => [o.key, o.etag, o.uploaded])) === kept && failed(c).includes("B is deleted, with nothing left" + LEFT) === leftB > 0, `${name}: a cleanup ${leftB ? "leaves B as it is, and says so" : "has nothing to leave"}: ${failed(c)}`);
  };
  const again = async (k) => bucket.put(k, await (await bucket.get(k)).arrayBuffer());
  const CHANGED = [
    ["an object of B's written again, the same bytes", ({ B }) => again(`v/${B}/config`), WHOLE, 0],
    ["an object of B's gone", async ({ B }) => bucket.delete((await under(B))[5].key), WHOLE, 0],
    // (too early, but B is damaged already: a later check could say nothing more)
    ["an object of B's gone, and the check too early", async ({ B }) => bucket.delete((await under(B))[5].key), `${WHOLE}; A's purge says deleted`, 0, true],
    // (every other object is still older than HEAD)
    ["B's HEAD written an hour after the time it says", async ({ B }) => {
      const k = `v/${B}/HEAD`, head = JSON.parse(await (await bucket.get(k)).text());
      await bucket.put(k, JSON.stringify({ ...head, time_ms: head.time_ms - 3600_000 }));
    }, `${WHOLE}; ${EMPTIED}${LEFT}`, 0, false, 14],
    // (HEAD again, by something else: the same bytes; another run's; this run's own as it was before its commit)
    ["B's HEAD written again, the same bytes", ({ B }) => again(`v/${B}/HEAD`), `${WHOLE}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["B's HEAD written again, and the check too early", ({ B }) => again(`v/${B}/HEAD`), `${WHOLE}; A's purge says deleted; ${EMPTIED}${LEFT}`, 0, true, 14],
    ["another run's HEAD in B", async ({ B }) => {
      const other = start("request");
      ok((await probe("run", other)).pass, "(control) the other run passes");
      await bucket.put(`v/${B}/HEAD`, await (await bucket.get(`v/${vidOf(other, "B")}/HEAD`)).arrayBuffer());
    }, `${WHOLE}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["B's HEAD as another device's commit", async ({ B }) => {
      const k = `v/${B}/HEAD`, head = JSON.parse(await (await bucket.get(k)).text());
      await bucket.put(k, JSON.stringify({ ...head, generation: 2, time_ms: Date.now() }));
    }, `${WHOLE}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["B's HEAD gone", ({ B }) => bucket.delete(`v/${B}/HEAD`), WHOLE, 0],
    ["B's HEAD not JSON", ({ B }) => bucket.put(`v/${B}/HEAD`, "{"), `${WHOLE}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["an object of A's own that came back", ({ run, A }) => bucket.put(`v/${A}/config`, text(run, "A", "config")), "nothing of A has come back", 0],
    // (not the run's bytes: never deleted, and said)
    ["no note of a pass", ({ B }) => bucket.delete(`up/${B}/passed`), PASSED, 0],
    ["another run's note", ({ B }) => bucket.put(`up/${B}/passed`, "cloud-delete-probe\nffffffffffffffff\npassed v-1"), `${PASSED}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["another run's note, well formed", async ({ run, B }) => bucket.put(`up/${B}/passed`, (await (await bucket.get(`up/${B}/passed`)).text()).replace(run, "ffffffffffffffff")), `${PASSED}; ${EMPTIED}${LEFT}`, 0, false, 14],
    ["a stranger's object in A", ({ A }) => bucket.put(`v/${A}/data/late`, "x"), "nothing of A has come back; A's purge says deleted; nothing of A is listed", 1],
  ];
  const [one] = await Promise.all([sound("request"), sound("keys"), ...WRONG.map(wrong), ...CHANGED.map(changed)]);
  // ---- a check that failed while storage was failing: once storage is back, no check of that run passes
  // (B's purge gets 503s, so B is still whole for the second check.  What the first had seen: an object of A's come back;
  // the same, by a cleanup; nothing at all but those 503s)
  const outage = async (between) => {
    const run = start("request"), A = vidOf(run, "A"), B = vidOf(run, "B");
    let down = true;
    // (what the note says as each delete arrives: a check cut off right after one leaves it so)
    const said = { A: [], B: [] }, note = async (w) => said[w].push((await (await bucket.get(`up/${B}/passed`))?.text())?.split("\n")[3]);
    modes.set(B, { mode: "request", down: async () => (await note("B"), down) });
    ok((await probe("run", run)).pass, "outage: (control) the run passes");
    modes.set(A, { mode: "request", other: B, down: async () => (await note("A"), false) });
    await at(A).testAhead({ ms: 71 * 60_000 });
    if (between !== "only the outage") await bucket.put(`v/${A}/config`, text(run, "A", "config"));
    const first = between === "cleanup" ? await probe("cleanup", run) : await probe("check", run);
    ok(!first.pass && (await under(A)).length === 0 && (await under(B)).length === 14, `outage, ${between}: A's returned object is deleted, B isn't: ${failed(first)}`);
    if (between === "only the outage") ok(failed(first) === EMPTIED && first.ran === "v-1", `outage, ${between}: emptying B is all that failed: ${failed(first)}`);
    ok(said.A.length === (between === "only the outage" ? 0 : 1) && said.B.length > 0 && [...said.A, ...said.B].every((x) => x === "ended"), `outage, ${between}: the note said "ended" before each delete: ${JSON.stringify(said)}`);
    down = false;
    const second = await probe("check", run);
    ok(!second.pass && second.ran === null && failed(second) === PASSED, `outage, ${between}: the next check doesn't pass: ${failed(second) || "passed"}`);
  };
  await Promise.all(["check", "cleanup", "only the outage"].map(outage));
  {
    const run = "00000000000000aa", never = await probe("check", run);
    ok(failed(never) === "A's purge had begun" && !never.pass, "a run that never was: check fails");
    ok((await at(vidOf(run, "A")).head({ owner: ownerOf(run) })).error?.status === 404, "and check began no purge");
  }

  // ---- DEV by name: another host, and nothing is touched
  {
    const run = start("request"), n0 = seen.length;
    const r = await dispatch(h.mf, "https://dev.example.com" + PATH, { method: "POST", body: JSON.stringify({ op: "run", run, token: TOKEN, version: "v-1" }) }), j = await r.json();
    ok(!j.pass && j.steps.length === 1 && failed(j) === "this is DEV: its site, and the bucket its signed requests name" && seen.length === n0, "another host: refused at its first step: " + JSON.stringify(j));
    ok((await at(vidOf(run, "A")).head({ owner: ownerOf(run) })).error?.status === 404 && (await under(vidOf(run, "A"))).length === 0, "and no volume was made");
    const wrongV = await probe("run", run, "v-2"), none = await probe("run", run, "");
    ok([wrongV, none].every((x) => !x.pass && x.steps.length === 2 && failed(x) === "this is the deployment expected") && seen.length === n0 && (await under(vidOf(run, "A"))).length === 0, "another deployment, or none named: refused before anything is made");
  }

  // ---- cleanup, from the run id alone: after a passed run and check, and after a run broken off with both volumes standing
  const broken = start("request");
  for (const which of ["A", "B"]) {
    const vid = vidOf(broken, which);
    await at(vid).create({ owner: ownerOf(broken), device: "cloud-delete-probe", vid, sealed_meta: `cloud-delete-probe\n${broken}\n${which}`, config: b64(text(broken, which, "config")), key_commitment: "k" });
    await bucket.put(`up/${vid}/p/x`, text(broken, which, "left"));
  }
  for (const run of [one.run, broken]) {
    const vids = [vidOf(run, "A"), vidOf(run, "B")];
    const first = await probe("cleanup", run);
    ok(!first.pass && first.steps.length === 3 && (await under(vids[0])).length + (await under(vids[1])).length === 0, "a cleanup's first call empties both, and says it isn't finished: " + failed(first));
    for (const v of vids) await at(v).testAhead({ ms: 71 * 60_000 });
    ok((await probe("cleanup", run)).pass, "called again 71 minutes on: done");
    ok((await probe("cleanup", run)).pass, "and again: still done");
  }
  // (a volume at a probe's id that isn't the probe's own, by its objects or by its account, is never deleted)
  for (const [owner, device, config, what, meta, late] of [["probe", "cloud-delete-probe", "other", "an object that isn't the run's"], ["probe", "d", null, "a HEAD of another device's"], ["probe", "cloud-delete-probe", null, "another run's HEAD", "cloud-delete-probe\nffffffffffffffff\nB"], ["probe", "cloud-delete-probe", null, "the run's HEAD, uploaded an hour after the time it says", undefined, 3600_000], ["someone", "cloud-delete-probe", null, "another account's volume"]]) {
    const run = start("request"), vid = vidOf(run, "B");
    await at(vid).create({ owner: owner === "probe" ? ownerOf(run) : owner, device, vid, sealed_meta: meta ?? `cloud-delete-probe\n${run}\nB`, config: b64(config ?? text(run, "B", "config")), key_commitment: "k" });
    if (late) {
      const k = `v/${vid}/HEAD`, head = JSON.parse(await (await bucket.get(k)).text());
      await bucket.put(k, JSON.stringify({ ...head, time_ms: head.time_ms - late }));
    }
    const n0 = (await under(vid)).length, c = await probe("cleanup", run), r = await probe("run", run);
    ok(!c.pass && !r.pass && n0 === 2 && (await under(vid)).length === 2, `${what}: refused, and left as it was: ${failed(c)} / ${failed(r)}`);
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
  for (const env of [{ OP: "run" }, { OP: "purge", DEV_AUTH_TOKEN: TOKEN }, { OP: "none", DEV_AUTH_TOKEN: TOKEN }, { OP: "run", DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "" }, { OP: "check", DEV_AUTH_TOKEN: TOKEN }, { OP: "cleanup", RUN: "zz", DEV_AUTH_TOKEN: TOKEN }, { OP: "run", RUN: "0123456789abcdef", DEV_AUTH_TOKEN: TOKEN }]) ok((await runner(env)).code === 2, "the runner refuses " + JSON.stringify(env));
  for (const o of ["https://sagebrush.example", "https://dev.sagebrush.space.example.com", "http://dev.sagebrush.space", "https://dev.sagebrush.space/x"]) ok((await runner({ OP: "run", DEV_AUTH_TOKEN: TOKEN, PROBE_ORIGIN: o })).out.includes("refused: the probe's one target"), "the runner refuses the target " + o);
  ok(readdirSync(dir).length === 0, "and records nothing");
  const good = await runner({ OP: "delete-run", RUN: "", DEV_AUTH_TOKEN: TOKEN }), run = /run id: ([0-9a-f]{16})/.exec(good.out)?.[1];
  ok(good.code === 0 && /\nRESULT: run PASSED, 25 of 25 steps; deletes may be switched on for DEV only once this run's check passes too \(run [0-9a-f]{16}, deployment v-1\)\n/.test(good.out) && good.out.includes("not covered"), "the runner's run: " + good.out);
  ok((await runner({ OP: "cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN })).out.includes(`next: OP=cleanup RUN=${run} in 70 minutes or more, and again until it passes`), "a cleanup not finished says to run it again");
  for (const w of ["A", "B"]) await at(vidOf(run, w)).testAhead({ ms: 71 * 60_000 });
  const done = await runner({ OP: "cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN });
  ok(done.code === 0 && !done.out.includes("next:") && done.out.includes("\nRESULT: cleanup PASSED, 3 of 3 steps (run "), "the runner's cleanup finishes: " + done.out);
  const denied = await runner({ OP: "check", RUN: run, DEV_AUTH_TOKEN: "wrong-token" }), wrongVersion = await runner({ OP: "run", DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "another" });
  ok(denied.code === 1 && denied.out.includes("DID NOT PASS, 0 of 0 steps; no answer (404); deletes may NOT be switched on for DEV"), "a wrong token: fails, with the status");
  ok(wrongVersion.code === 1 && wrongVersion.out.includes("1 of 2 steps; failed: this is the deployment expected; deletes may NOT be switched on") && wrongVersion.out.includes("nothing was made: no cleanup is needed") && !wrongVersion.out.includes("next:"), "another deployment than the one expected: the run fails: " + wrongVersion.out);
  ok((await runner({ OP: "delete-cleanup", RUN: run, DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: "another" })).code === 0, "a cleanup passes whichever deployment answers, and takes the workflow's name");
  const nowhere = await runner({ OP: "run", DEV_AUTH_TOKEN: TOKEN, PROBE_ORIGIN: "http://127.0.0.1:1" });
  ok(nowhere.code === 1 && /run id: [0-9a-f]{16}/.test(nowhere.out) && nowhere.out.includes("no answer: a cleanup was sent"), "nothing answers: fails, the run id still printed");
  // (no answer: one cleanup is sent; an answered failure sends none.  And a failure's line names the step; and the job's summary)
  {
    const asked = [], reply = createServer((req, res) => { let t = ""; req.on("data", (d) => (t += d)); req.on("end", () => { const { op, run } = JSON.parse(t); asked.push(op); if (op === "run" && hangUp) return req.socket.destroy(); if (lie) return res.end(JSON.stringify({ op, run, version: "v-1", pass: true, steps: [{ what: "one", ok: true }], ran: "v-1", ...lie })); res.end(JSON.stringify({ op, run, version: "v-1", pass: op !== "run", steps: [{ what: "one", ok: true }, { what: "two", ok: op !== "run", extra: "not-for-the-record" }] })); }); });
    let hangUp = true, lie = null;
    await new Promise((r) => reply.listen(0, "127.0.0.1", r));
    const env = { OP: "run", DEV_AUTH_TOKEN: TOKEN, OUT_DIR: mkdtempSync(join(tmpdir(), "delete-probe-")), PROBE_ORIGIN: `http://127.0.0.1:${reply.address().port}`, GITHUB_STEP_SUMMARY: join(dir, "../" + randomUUID()) };
    const cut = await runner(env);
    ok(cut.code === 1 && asked.join() === "run,cleanup" && cut.out.includes("a cleanup was sent"), "a run with no answer: one cleanup, still a failure: " + asked);
    hangUp = false;
    asked.length = 0;
    const bad = await runner(env), check = await runner({ ...env, OP: "check", RUN: "0123456789abcdef" }), LINE = "RESULT: run DID NOT PASS, 1 of 2 steps; failed: two; deletes may NOT be switched on for DEV";
    ok(bad.code === 1 && asked.join() === "run,check" && bad.out.includes(LINE), "a run that answered a failure: no cleanup, and the line names the step: " + bad.out);
    ok(check.code === 1 && check.out.includes("deletes may NOT be switched on for DEV"), "a check that doesn't say its run passed: no pass: " + check.out);
    const ask = { ...env, OP: "check", RUN: "0123456789abcdef" };
    lie = { ran: "v-1" };
    const same = await runner(ask);
    ok(same.code === 0 && same.out.includes("RESULT: check PASSED, 1 of 1 steps; its run passed on the same deployment: deletes may be switched on for DEV (run"), "a passed check's line: " + same.out);
    lie = { ran: "v-0" };
    const moved = await runner(ask);
    ok(moved.code === 0 && moved.out.includes("its run passed on another deployment, v-0: deletes may be switched on for DEV only if volume.ts, r2-delete.mjs and r2-auth.mjs (web/cloud/sync) are the same in both, and no R2_PARENT_ secret changed between them (run"), "a deploy between the two: the line says what must be the same: " + moved.out);
    lie = { version: "v-9" };
    ok((await runner(ask)).code === 1, "a check answered by another deployment: a failure");
    lie = { pass: false, again: true, steps: [{ what: "one", ok: false }] };
    ok((await runner(ask)).out.includes("next: OP=check RUN=0123456789abcdef again"), "a check to repeat says so, not a cleanup");
    lie = { pass: false, steps: [{ what: "B is emptied (left as it is: something in it isn't the run's)", ok: false }] };
    ok((await runner(ask)).out.includes("next: a person looks at what is in the volume left as it is"), "a volume left as it is: a person looks, a cleanup alone doesn't end it");
    lie = null;
    const sum = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
    ok(sum.includes(LINE) && !sum.includes(TOKEN) && !readdirSync(env.OUT_DIR).some((f) => readFileSync(join(env.OUT_DIR, f), "utf8").includes("not-for-the-record")), "the summary has the line, and no token; a record only its own fields");
    // (an answer that says it passed, but not of a step, or not of this run: no pass)
    lie = { steps: [{ what: "one", ok: false }] };
    ok((await runner(env)).code === 1, "an answer that passes over a failed step: a failure");
    lie = { run: "ffffffffffffffff" };
    ok((await runner(env)).code === 1, "another run's answer: a failure");
    lie = {};
    ok((await runner(env)).code === 0, "(control) the same answer, right: a pass");
    reply.close();
  }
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
  ok(files.length === 7 && !all.includes(TOKEN) && !all.includes("wrong-token") && !all.includes(vidOf(run, "A")) && !/[0-9a-f]{32}/.test(all) && files.every((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).not_covered), "seven records, with no token, volume or object named, each saying what isn't covered: " + files.length);
} finally {
  await h.stop();
  await off?.stop();
}
console.log(failures ? `${failures} of ${count} FAILED` : `ok: ${count} checks`);
process.exit(failures ? 1 : 0);
