// ci: web-sync.10 order=51
// The cloud volumes' signed-in check on DEV (web/cloud/sync/dev-volume-check.mjs), run as the workflow runs it, against
// the real Worker in Miniflare and a stand-in for R2 written here with Node's own crypto.  The script has no test hook:
// a module loaded before it sends its two addresses (DEV's site and R2) to this machine, and lets nothing else out.
// Right answers pass; each wrong one fails at the check that says so; and however a run ends, its session is dead and
// nothing secret was printed.
//
//   node web/cloud/sync/test-dev-volume-check.mjs
import { createHash, createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "dev-volume-check.mjs");
const ACCOUNT = "623fcb7a-2eab-4172-9f29-f2a7554031dd", SITE = "https://dev.sagebrush.space";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const mac = (k, d) => createHmac("sha256", k).update(d).digest();
const R2 = { R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", R2_PARENT_ACCESS_KEY_ID: "fedcba9876543210fedcba9876543210", R2_PARENT_SECRET_ACCESS_KEY: sha("parent token value") };
const HOST = `${R2.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

// ---- the stand-in for R2's S3 endpoint: presigned requests only, and the bucket's CORS policy
let bucket;
async function s3(req, body, mode) {
  const url = new URL(req.url, `https://${HOST}`), h = (n) => (n === "host" ? HOST : (req.headers[n] ?? ""));
  const no = (code, status = 403) => ({ status, body: `<?xml version="1.0"?><Error><Code>${code}</Code><Message>${url.href}</Message></Error>` });
  const site = h("origin") === SITE, get = req.method === "GET" || h("access-control-request-method") === "GET", open = mode === "cors-any-site" || (mode === "cors-any-site-reads" && get) || (mode === "cors-star-reads" && get);
  const to = mode === "cors-star-reads" && get ? "*" : h("origin");
  const cors = (site && mode !== "cors-get-no-origin") || (h("origin") && (open || mode === "reads-any-site")) ? { "access-control-allow-origin": to, ...(mode === "cors-hides-range" ? {} : { "access-control-expose-headers": "etag, content-range" }) } : {};
  if (req.method === "OPTIONS") {
    const asked = h("access-control-request-headers").split(","), allowed = ["content-type", "range", "x-amz-checksum-sha256", ...(mode === "cors-any-header" ? ["authorization"] : [])];
    if (mode === "preflight-503" && (!site || asked.includes("authorization"))) return { status: 503 };
    if (mode === "cors-says-no-with-204" && (!site || asked.includes("authorization"))) return { status: 204 };
    const methods = mode === "cors-no-methods" ? null : ({ "cors-get-only": "GET", "cors-lower-case": "get, put" }[mode] ?? "GET, PUT");
    if (mode === "cors-none" || (!site && !open) || !asked.every((x) => allowed.includes(x))) return { status: 403 };
    return { status: 204, headers: { ...(mode === "preflight-no-origin" ? {} : { "access-control-allow-origin": to }), "access-control-allow-headers": allowed.join(", "), ...(methods ? { "access-control-allow-methods": methods } : {}) } };
  }
  const q = url.searchParams, signed = q.get("X-Amz-SignedHeaders").split(";"), scope = q.get("X-Amz-Credential").split("/").slice(1);
  if (signed.some((n) => !h(n)) && mode !== "no-checksum-needed") return no(mode === "expired-first" ? "ExpiredRequest" : "SignatureDoesNotMatch");
  const sent = (method, path) => {
    const query = [...q].filter(([k]) => k !== "X-Amz-Signature").map((kv) => kv.map(encodeURIComponent).join("=")).sort().join("&");
    const canonical = [method, path, query, ...signed.map((n) => `${n}:${h(n)}`), "", q.get("X-Amz-SignedHeaders"), "UNSIGNED-PAYLOAD"].join("\n");
    const key = scope.reduce(mac, "AWS4" + R2.R2_PARENT_SECRET_ACCESS_KEY);
    return mac(key, ["AWS4-HMAC-SHA256", q.get("X-Amz-Date"), scope.join("/"), sha(canonical)].join("\n")).toString("hex") === q.get("X-Amz-Signature");
  };
  const waived = (mode === "any-key" && req.method === "PUT") || (mode === "any-method" && req.method === "DELETE") || (mode === "no-checksum-needed" && !h("x-amz-checksum-sha256"));
  if (!sent(req.method, url.pathname) && !waived) return mode === "expired" ? no("ExpiredRequest") : no("SignatureDoesNotMatch");
  const name = decodeURIComponent(url.pathname.slice("/sagebrush-cloud-dev/".length));
  if (req.method === "DELETE") return { status: 204 };
  if (req.method === "PUT") {
    if (mode === "slow-down" && h("x-amz-checksum-sha256") !== createHash("sha256").update(body).digest("base64")) return no("SlowDown", 429);
    const sum = h("x-amz-checksum-sha256");
    if (sum && sum !== createHash("sha256").update(body).digest("base64") && mode !== "any-bytes") return no("BadDigest", 400);
    // (a URL moved to another key: said to be stored, and not, so the rest of the run is as it was)
    if (!waived) await bucket.put(name, body, { sha256: sha(body) });
    return { status: 200 };
  }
  const o = await bucket.get(name);
  if (!o) return no("NoSuchKey", 404);
  let b = Buffer.from(await o.arrayBuffer());
  if (mode === "changed-bytes") b = Buffer.from(b.map((x) => x ^ 1));
  const m = mode === "no-range" ? null : /^bytes=(\d+)-(\d+)$/.exec(h("range"));
  if (m && site && mode === "range-500") return { status: 500, headers: cors };
  if (!site && h("origin") && mode === "elsewhere-503") return { status: 503 };
  if (m && site && mode === "range-200") return { status: 200, headers: { ...cors, "content-range": `bytes ${m[1]}-${m[2]}/${b.length}` }, body: b.subarray(+m[1], +m[2] + 1) };
  if (m && site && mode === "range-other-bytes") return { status: 206, headers: { ...cors, "content-range": `bytes ${m[1]}-${m[2]}/${b.length}` }, body: b.subarray(+m[1] + 1, +m[2] + 2) };
  return m ? { status: 206, headers: { ...cors, ...(site && mode === "range-unsaid" ? {} : { "content-range": `bytes ${m[1]}-${m[2]}/${b.length}` }) }, body: b.subarray(+m[1], +m[2] + 1) } : { status: 200, headers: cors, body: b };
}
const hanging = new Map();
const storage = createServer(async (req, res) => {
  const mode = req.headers["x-test-mode"], parts = [];
  for await (const c of req) parts.push(c);
  if (mode.startsWith("hang") && req.method === "PUT") return void hanging.get(mode)?.();
  if (mode === "drops" && req.method === "PUT") return void req.socket.destroy();
  const a = await s3(req, Buffer.concat(parts), mode).catch((e) => ({ status: 500, body: String(e) }));
  res.writeHead(a.status, a.headers ?? {}).end(a.body);
});
await new Promise((r) => storage.listen(0, "127.0.0.1", r));

const dir = mkdtempSync(join(tmpdir(), "volume-check-"));
// (what the script's requests meet instead of the network; `out` is what it was given that must not be printed)
writeFileSync(join(dir, "route.mjs"), `
import { appendFileSync } from "node:fs";
const { T_SITE, T_STORAGE, T_MODE: mode, T_LOG } = process.env, SITE = ${JSON.stringify(SITE)}, real = globalThis.fetch;
const log = (o) => appendFileSync(T_LOG, JSON.stringify(o) + "\\n");
globalThis.fetch = async (to, init = {}) => {
  const u = new URL(to), headers = new Headers(init.headers), body = typeof init.body === "string" ? init.body : null;
  log({ to: u.origin, method: init.method ?? "GET", path: u.pathname, env: process.env.DEV_AUTH_TOKEN ?? null, token: body?.includes('"token"') ?? false, ttl: u.pathname === "/auth/dev" ? JSON.parse(body).ttl : undefined });
  if (u.origin === "https://${HOST}") return real(T_STORAGE + u.pathname + u.search, { ...init, headers: { ...Object.fromEntries(headers), "x-test-mode": mode } });
  if (u.origin !== SITE) throw new Error("the network: " + u.href);
  if (u.pathname === "/api/version") return Response.json({ n: 1234 });
  if (u.pathname === "/auth/logout" && mode === "logout-does-nothing") return Response.json({ ok: true });
  if (headers.get("origin") === SITE) headers.set("origin", T_SITE);
  const r = await real(T_SITE + u.pathname + u.search, { ...init, headers });
  for (const c of r.headers.getSetCookie()) log({ secret: /=([^;]*)/.exec(c)[1] });
  if (!/token$|-urls$/.test(u.pathname) || !r.ok) return r;
  const j = await r.json();
  log({ secret: j.token ?? j.urls[0].url });
  if (mode === "uploads-elsewhere" && u.pathname.endsWith("upload-urls")) j.urls[1].url = j.urls[1].url.replace("sagebrush-cloud-dev", "sagebrush-cloud");
  if (mode === "reads-elsewhere" && u.pathname.endsWith("read-urls")) j.urls[1].url = "https://elsewhere.example/sagebrush-cloud-dev/x";
  return Response.json(j, { status: r.status });
};
`);
const h = await startCloud({ accounts: [ACCOUNT], cloud: true, bindings: R2 });
let ran = 0;
async function run(mode, { token = "dev-token", during } = {}) {
  const log = join(dir, `log-${ran++}`), summary = log + "-summary";
  writeFileSync(log, "");
  writeFileSync(summary, "");
  const p = spawn(process.execPath, ["--import", join(dir, "route.mjs"), SCRIPT], { env: { PATH: process.env.PATH, ...(token ? { DEV_AUTH_TOKEN: token } : {}), GITHUB_STEP_SUMMARY: summary, T_SITE: h.url, T_STORAGE: `http://127.0.0.1:${storage.address().port}`, T_MODE: mode, T_LOG: log } });
  let out = "";
  p.stdout.on("data", (b) => (out += b));
  p.stderr.on("data", (b) => (out += b));
  const ended = new Promise((r) => p.on("close", (code) => r(code)));
  await during?.(p);
  const code = await ended, all = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const secrets = [...all.flatMap((x) => (x.secret ? [x.secret] : [])), ...(token ? [token] : []), "X-Amz", "https://", "r2.cloudflarestorage"];
  ok(!secrets.some((s) => out.includes(s)), `${mode}: nothing secret and no URL is printed`);
  const sent = all.filter((x) => x.to), signIns = sent.filter((x) => x.path === "/auth/dev");
  ok(sent.every((x) => x.env === null) && sent.filter((x) => x.token).length === signIns.length && signIns.every((x) => x.ttl === 300), `${mode}: the token is in the sign-in's body only, for 300 seconds, and out of the environment`);
  // (each session this run was given, asked of the Worker itself)
  const cookies = all.flatMap((x) => (x.secret?.length && !/^https|^\d+\.[0-9a-f]{64}$/.test(x.secret) ? [x.secret] : []));
  const live = [];
  for (const c of cookies) live.push((await h.fetchAt(h.url, "/api/cloud/v1/token", { headers: { cookie: `__Host-sb_session=${c}`, origin: h.url } })).status);
  return { code, out, sent, live, failed: out.split("\n").filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5)), result: out.trim().split("\n").at(-1), summary: readFileSync(summary, "utf8") };
}
try {
  bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
  const dead = (r, what) => ok(r.live.length === 1 && r.live[0] === 401, `${what}: its one session is dead: ${r.live}`);
  // ---- each wrong answer, and the first check that says so
  const WRONG = [
    ["any-bytes", "other bytes of the same length are refused: 200"],
    ["no-checksum-needed", "the checksum header left out: 200"],
    ["any-key", "an upload URL moved to HEAD: 200"],
    ["any-method", "an upload URL used to delete: 204"],
    ["changed-bytes", "the config reads back the same: 200"],
    ["no-range", "one range of it: 200"],
    ["cors-none", "the site's pages may upload: 403"],
    ["cors-get-only", "the site's pages may upload: 204"],
    ["cors-no-methods", "the site's pages may upload: 204"],
    ["cors-lower-case", "the site's pages may upload: 204"],
    ["cors-any-site", "another site's pages may not upload: 204"],
    ["cors-any-site-reads", "nor read a range: 204"],
    ["cors-star-reads", "nor read a range: 204"],
    ["cors-any-header", "nor any page send an authorization header: 204"],
    ["cors-get-no-origin", "a page gets a range of it: 206"],
    ["cors-hides-range", "and can read its content-range: 206"],
    ["range-unsaid", "a page gets a range of it: 206"],
    ["range-500", "a page gets a range of it: 500"],
    ["range-other-bytes", "a page gets a range of it: 206"],
    // (answers that say nothing either way)
    ["slow-down", "other bytes of the same length are refused: 429 SlowDown"],
    ["preflight-no-origin", "the site's pages may upload: 204"],
    ["range-200", "a page gets a range of it: 200"],
    ["reads-any-site", "another site's page can't read a range: 206"],
    ["elsewhere-503", "another site's page can't read a range: 503"],
    ["expired-first", "the checksum header left out: 403 ExpiredRequest"],
    ["expired", "an upload URL moved to HEAD: 403 ExpiredRequest"],
    ["preflight-503", "another site's pages may not upload: 503"],
    ["uploads-elsewhere", "upload URLs, to DEV's bucket on R2: 200"],
    ["reads-elsewhere", "read URLs, to DEV's bucket on R2: 200"],
    ["drops", "every request got an answer"],
  ];
  const right = async (mode) => {
    const r = await run(mode);
    ok(r.code === 0 && r.failed.length === 0, `right answers pass: ${r.failed.join("; ") || r.result}`);
    const n = r.out.split("\n").filter((l) => l.startsWith("PASS ")).length;
    ok(n === 29 && r.result === `RESULT: volume-check PASSED, ${n} of ${n} checks (DEV build 1234)`, `one line says so: ${r.result}`);
    ok(r.summary === r.result + "\n", "the run's summary is that line");
    ok(/other bytes of the same length are refused: 400 BadDigest/.test(r.out) && /moved to config: 403 SignatureDoesNotMatch/.test(r.out), "R2's error codes are said");
    ok(r.sent[0].path === "/auth/dev" && r.sent.every((x) => x.to === SITE || x.to === `https://${HOST}`), "it talks to DEV's site and R2 only");
    dead(r, mode);
  };
  const wrong = async ([mode, what]) => {
    const r = await run(mode);
    ok(r.code === 1 && r.failed[0] === what, `${mode}: fails first at "${what}": ${r.failed.join("; ") || "passed"}`);
    ok(/^RESULT: volume-check DID NOT PASS, /.test(r.result), `${mode}: the last line says so: ${r.result}`);
    if (/elsewhere/.test(mode)) ok(!r.sent.some((x) => x.to.includes("elsewhere") || (mode === "uploads-elsewhere" && x.to !== SITE)), `${mode}: nothing is sent there`);
    dead(r, mode);
  };
  const kept = async () => {
    const r = await run("logout-does-nothing");
    ok(r.code === 1 && r.failed.join() === "signed out, and the session is dead: 200, then 200" && r.sent.filter((x) => x.path === "/auth/logout").length === 3, `a session that outlives its sign-out fails the check: ${r.failed.join("; ")}`);
    ok(r.live[0] === 200, "(control) that session is alive");
  };
  // ---- cut off in the middle of an upload, as a cancelled run is
  const interrupted = async (signal) => {
    const mode = `hang-${signal}`;
    const r = await run(mode, { during: (p) => new Promise((go) => hanging.set(mode, () => (p.kill(signal), go()))) });
    ok(r.code === 1 && /stopped: interrupted/.test(r.result), `${signal}: it doesn't pass: ${r.result}`);
    dead(r, signal);
  };
  const refused = async () => {
    const r = await run("bad token", { token: "wrong-token" });
    ok(r.code === 1 && r.failed.join() === "sign in, for 300 seconds: 403" && r.sent.length === 1 && r.live.length === 0, `a wrong token: refused, and nothing more is asked: ${r.failed.join("; ")}`);
    const none = await run("no token", { token: "" });
    ok(none.code === 2 && none.sent.length === 0, "no token: nothing is asked");
  };
  // (ten at a time: they are one account's sessions, and an account's oldest end when it has too many)
  const all = [() => right("right"), () => right("cors-says-no-with-204"), kept, refused, () => interrupted("SIGTERM"), () => interrupted("SIGINT"), ...WRONG.map((w) => () => wrong(w))];
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let next; (next = all.shift()); ) await next();
  }));
} finally {
  await h.stop();
  storage.closeAllConnections();
  storage.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} checks passed`);
process.exit(failures ? 1 : 0);
