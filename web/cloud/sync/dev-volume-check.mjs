#!/usr/bin/env node
// The cloud volumes' signed-in check on DEV: one volume of a scratch account made, written, committed and read back on
// real R2 the way a browser does it (web/cloud/sync/cloud-route.ts), and what an upload URL must refuse.  cloud-dev.yml's
// dev-probe job runs it (volume-check), dispatched by a person.
//
//   DEV_AUTH_TOKEN=... node web/cloud/sync/dev-volume-check.mjs
//
// The site and the account are fixed below.  The token comes from the environment only, is sent only in the sign-in's
// body, and leaves the environment before the first request.  The session lasts SESSION_S seconds at most, stays in this
// process's memory, and is signed out whatever happened (a failure, the time limit, an interrupt), then checked to be
// dead; a session that isn't fails the check (one whose sign-in's answer never came ends by itself in that time).  Nothing but check names, HTTP statuses, error codes and the site's build
// number is printed: never a URL, a token, the cookie, a key or an answer's text.  No request is sent again, the sign-out
// aside.  Left behind: one volume of about 260 KB of random bytes in the scratch account (there is no delete route).
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";

const SITE = "https://dev.sagebrush.space";
/** fz-scratch-1, one of DEV's fixed scratch accounts (web/cloud/site/cloudflare.config.ts, SYNC_TEST_ACCOUNTS) */
const ACCOUNT = "623fcb7a-2eab-4172-9f29-f2a7554031dd";
/** where a presigned URL may lead: R2's own endpoint, and DEV's bucket */
const STORAGE = /^https:\/\/[0-9a-f]{32}\.r2\.cloudflarestorage\.com\/sagebrush-cloud-dev\//;
const SESSION_S = 300, REQUEST_MS = 20_000, ALL_MS = 150_000;

const token = process.env.DEV_AUTH_TOKEN ?? "";
delete process.env.DEV_AUTH_TOKEN;
if (!token) {
  console.error("needs DEV_AUTH_TOKEN");
  process.exit(2);
}

let count = 0, bad = 0, build = "unknown";
const ok = (cond, what) => {
  count++;
  if (!cond) bad++;
  console.log(cond ? "PASS" : "FAIL", what);
  return cond;
};
/** (the end of the checks, never of the process: the sign-out still follows) */
class Stop extends Error {}
const need = (cond, what) => {
  if (!ok(cond, what)) throw new Stop("the later checks need this one");
};
const sha = (b) => createHash("sha256").update(b).digest("hex");
const over = new AbortController();
const send = (url, init = {}, signal = over.signal) => fetch(url, { redirect: "error", ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]) });
const word = (s) => (/^[\w-]{1,40}$/.test(s ?? "") ? s : "");
const cut = (r) => r.body?.cancel().catch(() => {});

let cookie = "";
const site = (method, path, json, headers = {}, signal) =>
  send(SITE + path, { method, headers: { origin: SITE, ...(cookie ? { cookie } : {}), ...(json === undefined ? {} : { "content-type": "application/json" }), ...headers }, ...(json === undefined ? {} : { body: JSON.stringify(json) }) }, signal);

async function signIn() {
  const r = await site("POST", "/auth/dev", { token, account_id: ACCOUNT, ttl: SESSION_S });
  cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => /^__Host-sb_session=[^\s]+$/.test(c)) ?? "";
  await cut(r);
  need(r.status === 200 && cookie, `sign in, for ${SESSION_S} seconds: ${r.status}`);
}

let bearer = "";
async function checks() {
  const v = await (await site("GET", "/api/version")).json().catch(() => null);
  if (Number.isSafeInteger(v?.n)) build = String(v.n);
  let r = await site("GET", "/api/cloud/v1/token");
  need(r.status === 200, `a cloud token: ${r.status}`);
  bearer = "Bearer " + (await r.json()).token;
  r = await site("POST", "/api/cloud/v1/volumes", {});
  await cut(r);
  ok(r.status === 401, `the cookie without the token is refused: ${r.status}`);
  const api = async (method, path, json) => {
    const r = await site(method, "/api/cloud/v1/" + path, json, { authorization: bearer });
    const body = await r.json().catch(() => null);
    return { status: r.status, body: body ?? {}, says: `${r.status} ${word(body?.error?.code)}`.trim() };
  };
  // (an answer of R2's: its status, and its error's code)
  const code = async (r) => `${r.status} ${word(/<Code>(\w+)<\/Code>/.exec(await r.text())?.[1])}`.trim();
  const config = Buffer.from("cloud volume check");
  const made = await api("POST", "volumes", { sealed_meta: "volume-check", config: config.toString("base64"), key_commitment: "volume-check" });
  need(made.status === 201 && /^[a-z2-7]{26}$/.test(made.body.vid), `make a volume: ${made.says}`);
  const vid = made.body.vid;
  const pushed = await api("POST", `volumes/${vid}/pushes`, { base_generation: 0 }), push = pushed.body.push_id;
  need(pushed.status === 201 && /^[a-z2-7]{26}$/.test(push), `begin a push: ${pushed.says}`);

  const snap = randomBytes(2048), pack = randomBytes(256 << 10), other = randomBytes(2048);
  const u = await api("POST", `volumes/${vid}/pushes/${push}/upload-urls`, { objects: [snap, pack, other].map((b) => ({ name: sha(b), size: b.length })) });
  const urls = u.body.urls ?? [];
  need(u.status === 200 && urls.length === 3 && urls.every((x) => STORAGE.test(x?.url)), `upload URLs, to DEV's bucket on R2: ${u.says}`);
  const [us, up, uo] = urls;
  const put = (x, body, headers = x.headers) => send(x.url, { method: "PUT", headers, body });
  // ---- what an upload URL must refuse: other bytes, no checksum, another key, another method
  // (each by R2's own word for it: a 429, a 5xx or an expired URL refuses nothing.  The first says besides that this URL's
  // signature is good, so the refusals after it aren't a bad URL's)
  let says = await code(await put(uo, randomBytes(2048)));
  ok(says === "400 BadDigest", `other bytes of the same length are refused: ${says}`);
  const denied = (says) => says === "403 SignatureDoesNotMatch" || says === "403 AccessDenied";
  says = await code(await put(uo, other, {}));
  ok(denied(says), `the checksum header left out: ${says}`);
  for (const [what, key] of [["HEAD", `v/${vid}/HEAD`], ["config", `v/${vid}/config`]]) {
    const x = new URL(uo.url);
    x.pathname = `/sagebrush-cloud-dev/${key}`;
    says = await code(await put({ ...uo, url: x.href }, other));
    ok(denied(says), `an upload URL moved to ${what}: ${says}`);
  }
  // (the same body and headers, so that only the method differs from what was signed)
  says = await code(await send(uo.url, { method: "DELETE", headers: uo.headers, body: other }));
  ok(denied(says), `an upload URL used to delete: ${says}`);
  // ---- written, committed, read back
  r = await put(us, snap);
  need(r.status === 200, `upload the snapshot: ${await code(r)}`);
  r = await put(up, pack);
  need(r.status === 200, `upload a 256 KiB pack: ${await code(r)}`);
  const c = await api("POST", `volumes/${vid}/commit`, { push_id: push, base_generation: 0, snapshot: sha(snap), index: [], packs: [sha(pack)], locator: null, declared_bytes: pack.length });
  need(c.status === 200 && c.body.generation === 1, `the commit finds each object by its SHA-256: ${c.says}`);
  const g = await api("POST", `volumes/${vid}/read-urls`, { objects: [{ kind: "config" }, { kind: "data", id: sha(pack) }] });
  const reads = (g.body.urls ?? []).map((x) => x?.url);
  need(g.status === 200 && reads.length === 2 && reads.every((x) => STORAGE.test(x)), `read URLs, to DEV's bucket on R2: ${g.says}`);
  const same = async (r, want) => want.equals(Buffer.from(await r.arrayBuffer()));
  r = await send(reads[0]);
  ok((await same(r, config)) && r.status === 200, `the config reads back the same: ${r.status}`);
  r = await send(reads[1]);
  ok((await same(r, pack)) && r.status === 200, `the pack reads back the same: ${r.status}`);
  r = await send(reads[1], { headers: { range: "bytes=100-199" } });
  ok((await same(r, pack.subarray(100, 200))) && r.status === 206, `one range of it: ${r.status}`);
  // ---- the bucket's CORS policy, judged as a browser does (the Fetch Standard, for a request without credentials): the
  // site's pages may PUT and GET with their headers, and read a range; no other site may, and no other header
  const list = (r, name) => (r.headers.get(name) ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const opens = (r, origin) => [origin, "*"].includes(r.headers.get("access-control-allow-origin"));
  const preflight = async (url, method, origin, header) => {
    const r = await send(url, { method: "OPTIONS", headers: { origin, "access-control-request-method": method, "access-control-request-headers": header } });
    await cut(r);
    const methods = list(r, "access-control-allow-methods"), may = list(r, "access-control-allow-headers").map((h) => h.toLowerCase());
    // (GET needs no naming; "*" never covers authorization)
    const yes = r.ok && opens(r, origin) && (method === "GET" || methods.includes(method) || methods.includes("*")) && header.split(",").every((h) => may.includes(h) || (may.includes("*") && h !== "authorization"));
    // (a refusal is an answer that says no: 403, or a success without the permission.  Any other status says nothing)
    return { status: r.status, yes, no: !yes && (r.ok || r.status === 403) };
  };
  const ELSEWHERE = "https://elsewhere.example";
  let q = await preflight(uo.url, "PUT", SITE, "content-type,x-amz-checksum-sha256");
  ok(q.yes, `the site's pages may upload: ${q.status}`);
  q = await preflight(reads[1], "GET", SITE, "range");
  ok(q.yes, `the site's pages may read a range: ${q.status}`);
  q = await preflight(uo.url, "PUT", ELSEWHERE, "x-amz-checksum-sha256");
  ok(q.no, `another site's pages may not upload: ${q.status}`);
  q = await preflight(reads[1], "GET", ELSEWHERE, "range");
  ok(q.no, `nor read a range: ${q.status}`);
  q = await preflight(uo.url, "PUT", SITE, "authorization");
  ok(q.no, `nor any page send an authorization header: ${q.status}`);
  // (the reads themselves: a page gets the range and its Content-Range; another site's page gets nothing, asking for a
  // range or, with no preflight at all, for the whole object)
  const ten = { range: "bytes=0-9" };
  r = await send(reads[1], { headers: { origin: SITE, ...ten } });
  const right = (await same(r, pack.subarray(0, 10))) && r.status === 206 && r.headers.get("content-range") === `bytes 0-9/${pack.length}`;
  ok(right && opens(r, SITE), `a page gets a range of it: ${r.status}`);
  ok(right && opens(r, SITE) && list(r, "access-control-expose-headers").some((h) => /^(?:content-range|\*)$/i.test(h)), `and can read its content-range: ${r.status}`);
  for (const [what, headers, status] of [["a range", ten, 206], ["all of it", {}, 200]]) {
    r = await send(reads[1], { headers: { origin: ELSEWHERE, ...headers } });
    await cut(r);
    ok(r.status === status && !opens(r, ELSEWHERE), `another site's page can't read ${what}: ${r.status}`);
  }
}

/** The session ended, and seen to be: up to three sign-outs, on their own time (the checks' limit may have passed). */
let ending = null;
const end = () => (ending ??= signOut());
async function signOut() {
  if (!cookie) return;
  const own = AbortSignal.timeout(60_000);
  let out = "no answer", after = "no answer";
  for (let i = 0; i < 3 && after !== 401; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000));
    try {
      let r = await site("POST", "/auth/logout", {}, {}, own);
      await cut(r);
      out = r.status;
      r = await site("GET", "/api/cloud/v1/token", undefined, {}, own);
      await cut(r);
      after = r.status;
    } catch {}
  }
  ok(out === 200 && after === 401, `signed out, and the session is dead: ${out}, then ${after}`);
  if (!bearer || after !== 401) return;
  const r = await site("POST", "/api/cloud/v1/volumes", {}, { authorization: bearer }, own).catch(() => null);
  if (r) await cut(r);
  ok(r?.status === 401, `nor does its cloud token open anything: ${r?.status ?? "no answer"}`);
}

function result(why = "") {
  const line = `RESULT: volume-check ${bad ? "DID NOT PASS" : "PASSED"}, ${count - bad} of ${count} checks${why ? `; stopped: ${why}` : ""} (DEV build ${build})`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");
}

let why = "";
// (a cancelled run, or a time limit passed: the requests end, and with them the checks; the sign-out follows)
const stop = (reason) => {
  why ||= reason;
  over.abort();
};
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop("interrupted"));
const limit = setTimeout(() => stop(`${ALL_MS / 1000} seconds passed`), ALL_MS);
try {
  await signIn();
  await checks();
} catch (e) {
  // (an error's own text may name a URL: only its kind is said)
  if (e instanceof Stop) why ||= e.message;
  else {
    why ||= `a request failed (${word(e?.name) || "error"})`;
    ok(false, "every request got an answer");
  }
} finally {
  clearTimeout(limit);
  await end();
}
result(why);
process.exit(bad ? 1 : 0);
