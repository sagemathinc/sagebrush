// ci: web-runner order=472
// ci: inline (cloud-entry.yml, before each deploy of this Worker)
// The p-<k> entry's Worker (worker.mjs): only a project origin is served, only GET and HEAD, and what it serves is the
// assets binding's answer untouched (the build's _headers are the single source of the entry's headers).
import worker, { HOST_RE } from "./worker.mjs";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const K = "abcdefghijklmnopqrstuvwxyz".slice(0, 20) + "234567"; // (26 of base32's lower-case alphabet)
const asked = [];
const answer = new Response("<!doctype html>", { status: 200, headers: { "cross-origin-opener-policy": "same-origin", "content-security-policy": "frame-ancestors 'none'" } });
const env = { ASSETS: { fetch: async (req) => { asked.push(req.url); return answer; } } };
const answers = [];
const get = async (url, method = "GET") => { const x = await worker.fetch(new Request(url, { method }), env); answers.push(x); return x; };

const r = await get(`https://p-${K}.sagebrushusercontent.com/`);
ok(r === answer && asked.length === 1, "a project origin: the assets binding's own response, untouched (no header added or changed)");
ok((await get(`https://p-${K}.sagebrushusercontent.dev/engine/x/y.wasm`)) === answer, "the .dev root too, any path the build has (the binding answers 404 for the rest)");
ok((await get(`https://p-${K}.sagebrushusercontent.com/`, "HEAD")) === answer, "HEAD is served");
const n = asked.length;
for (const host of [`p-${K.slice(1)}.sagebrushusercontent.com`, `p-${K}x.sagebrushusercontent.com`, `p-${K.slice(0, 25)}1.sagebrushusercontent.com`,
  `q-${K}.sagebrushusercontent.com`, `x.p-${K}.sagebrushusercontent.com`, "sagebrushusercontent.com", "files.sagebrushusercontent.com", "run.sagebrushusercontent.com", `p-${K}.sagebrush.space`, "sagebrush.space", `p-${K}.sagebrushusercontent.com.evil.example`]) {
  const x = await get(`https://${host}/`);
  ok(x.status === 404 && x.headers.get("cache-control") === "no-store", `${host}: 404, never the build`, x.status);
}
ok((await get(`https://p-${K}.sagebrushusercontent.com:8443/`)).status === 404, "a non-default port: 404");
ok((await get(`http://p-${K}.sagebrushusercontent.com/`)).status === 404, "plain http: 404");
for (const m of ["POST", "PUT", "DELETE", "OPTIONS"]) ok((await get(`https://p-${K}.sagebrushusercontent.com/`, m)).status === 405, `${m}: 405`);
ok(asked.length === n, "no refused request reached the assets binding");
ok(HOST_RE.test(`p-${K}.sagebrushusercontent.com`) && !HOST_RE.test(`p-${K}.sagebrushusercontent.com.`), "HOST_RE: exact, anchored");

ok(answers.length >= 20 && answers.every((x) => !x.headers.has("set-cookie")), "sec2 U1: no answer here (served, 404 or 405) sets a cookie; the build's _headers refuse one (web/cocalc-entry.mts)", answers.length);

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
