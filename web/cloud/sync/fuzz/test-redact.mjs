// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// Redaction before logging (redact.mjs): planted secrets of every kind the front handles never survive, and
// what's kept (lengths, origins, paths, message types) is enough to debug a run.
//   node web/cloud/sync/fuzz/test-redact.mjs
import { leaks, redactFrame, redactHeaders, redactHttp, redactText, redactUrl, redactValue } from "./redact.mjs";

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) failures++, console.log("FAIL", what); };
const S = {
  cookie: "__Host-sb_session=s3ss10n-c00k1e-value-0123456789abcdef",
  ticket: "tkt_9f8e7d6c5b4a3210fedcba9876543210",
  signed: "https://files.dev.sagebrush.space/b/abc?X-Amz-Signature=deadbeefcafebabe0123&X-Amz-Expires=600",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0LWFjY291bnQifQ.c2lnbmF0dXJlLXBhcnQtaGVyZQ",
  opaque: "A".repeat(20) + "b1C2d3E4f5G6h7I8j9K0LmNoPq",
};
const all = Object.values(S).concat(["s3ss10n-c00k1e-value-0123456789abcdef", "deadbeefcafebabe0123"]);
const dump = (x) => JSON.stringify(x);

// headers: the session cookie, set-cookie and authorization keep only a length
const h = redactHeaders({ Cookie: S.cookie, "Set-Cookie": S.cookie + "; Path=/; Secure", Authorization: "Bearer " + S.jwt, "Content-Type": "application/json" });
ok(leaks(dump(h), all).length === 0, "headers: no secret survives " + dump(leaks(dump(h), all)));
ok(h["content-type"] === "application/json" && /^\[redacted \d+\]$/.test(h.cookie), "headers: the rest kept, secrets as lengths");
ok(dump(redactHeaders(new Headers({ cookie: S.cookie }))).includes("redacted"), "a Headers object too");

// frames: ticket, token, session fields at any depth; signed URLs inside values; the message type kept
const f = redactFrame(JSON.stringify({ t: "welcome", req: 3, session: S.cookie, nested: { doc_ticket: S.ticket, list: [{ url: S.signed }, { note: "see " + S.jwt }] }, limits: { read_bytes_per_day: 1 << 26 } }));
ok(leaks(dump(f), all).length === 0, "frame: no secret survives " + dump(leaks(dump(f), all)));
ok(f.t === "welcome" && f.req === 3 && f.limits.read_bytes_per_day === 1 << 26, "frame: type, req and figures kept");
ok(f.nested.list[0].url === "https://files.dev.sagebrush.space/b/abc?[redacted]", "a signed URL keeps its origin and path: " + f.nested.list[0].url);
ok(redactFrame(Buffer.from("not json " + S.ticket)).startsWith("[non-JSON frame"), "a non-JSON frame is kept by length only");

// HTTP: auth routes' bodies never kept, both ways; other bodies redacted as text
const a = redactHttp({ method: "POST", path: "/auth/dev", status: 200, reqHeaders: {}, resHeaders: { "set-cookie": S.cookie }, reqBody: JSON.stringify({ token: "dev-token-0123456789" }), resBody: JSON.stringify({ ok: true, account: "x" }) });
ok(a.auth === true && /^\[redacted \d+\]$/.test(a.req_body) && /^\[redacted \d+\]$/.test(a.res_body), "an auth exchange keeps no body");
const p = redactHttp({ method: "GET", path: "/api/sync/v1/blob?sig=" + S.opaque, status: 302, reqHeaders: { cookie: S.cookie }, resHeaders: { location: S.signed }, resBody: "moved to " + S.signed });
ok(leaks(dump(p), all.concat([S.opaque])).length === 0, "a signed redirect: no secret survives " + dump(leaks(dump(p), all)));
ok(p.path === "/api/sync/v1/blob?[redacted]", "a relative path keeps its path, not its query: " + p.path);

// free text and URLs
ok(redactUrl("wss://dev.sagebrush.space/api/sync/v1/account") === "wss://dev.sagebrush.space/api/sync/v1/account", "a URL without a query is kept whole");
ok(!redactText("token " + S.jwt).includes(S.jwt), "a JWT in free text is removed");
ok(redactValue({ password: "hunter2", depth: { api_key: "k" } }).password.startsWith("[redacted"), "password and api_key keys");

// the evidence check itself (a control): it finds a planted secret, ignores short strings
ok(leaks("xx " + S.ticket + " yy", all).length === 1 && leaks("ab", ["ab"]).length === 0, "leaks() finds a planted secret (control)");

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} pass`);
process.exit(failures ? 1 : 0);
