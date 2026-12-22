// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// The phase-2 front (front.mjs) against a fake upstream on loopback: the host, origin, context and path refusals; the
// server-side session (never to the page, never in the transcript); the frame tap and redaction; pacing at the wire;
// labelled faults (drop, reset mid-batch); a rate answer pausing its bucket; revoke.
//   node web/cloud/sync/fuzz/test-front.mjs        (ws from core's web/site, as world.mjs under with-core.sh)
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Faults, startFront } from "./front.mjs";
import { Pacer } from "./pacer.mjs";
import { leaks } from "./redact.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.SITE_PKG ?? join(here, "../../../site/package.json"));
const { WebSocket, WebSocketServer } = require("ws");

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) failures++, console.log("FAIL", what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SESSION = "__Host-sb_session=SECRET-session-value-0123456789abcdef";
const TICKET = "tkt_SECRET_9f8e7d6c5b4a3210fedcba98765432";

// ---- the fake upstream: records what it got; HTTP sets a session; the socket echoes and can answer rate
const got = { http: [], frames: [], cookies: [] };
const upHttp = createServer((req, res) => {
  got.http.push({ method: req.method, url: req.url, cookie: req.headers.cookie ?? null, origin: req.headers.origin ?? null });
  if (req.url === "/api/sync/v1/signin") res.writeHead(200, { "set-cookie": SESSION + "; Path=/; Secure; HttpOnly", "content-type": "application/json" }).end(JSON.stringify({ ok: true, ticket: TICKET }));
  else res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
});
const upWss = new WebSocketServer({ noServer: true });
upHttp.on("upgrade", (req, s, h) => upWss.handleUpgrade(req, s, h, (ws) => {
  got.cookies.push(req.headers.cookie ?? null);
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    got.frames.push(m);
    if ((m.t === "batch" || m.t === "ops") && m.wantRate) ws.send(JSON.stringify({ t: "error", req: m.req, code: "rate", detail: { retry_after: 500 } }));
    else ws.send(JSON.stringify({ t: "ack", req: m.req, ticket: TICKET }));
  });
}));
await new Promise((r) => upHttp.listen(0, "127.0.0.1", r));
const UP = `http://127.0.0.1:${upHttp.address().port}`;

// an upstream over that server (networkUpstream would add DEV's origin; here the fake one)
const { networkUpstream } = await import("./front.mjs");
const upstream = networkUpstream(UP, { WebSocket, name: "fake" });
const records = [];
const transcript = { write: (r) => records.push(JSON.parse(JSON.stringify(r))) };
const pacer = new Pacer({ profile: "paced" });
const front = await startFront({ upstream, pages: { "/": { type: "text/html", body: "<!doctype html>page" } }, pacer, transcript, WebSocketServer });
const O = front.origin;

/** a raw request to the front, with full control of Host/Origin/Cookie */
const raw = (method, path, headers = {}, body) => new Promise((res, rej) => {
  const r = request({ host: "127.0.0.1", port: front.port, method, path, headers: { host: `127.0.0.1:${front.port}`, ...headers } }, (x) => {
    const c = [];
    x.on("data", (d) => c.push(d));
    x.on("end", () => res({ status: x.statusCode, headers: x.headers, body: Buffer.concat(c).toString() }));
  });
  r.on("error", rej);
  if (body) r.write(body);
  r.end();
});

// 1. loopback only, host and origin
ok(front.origin.startsWith("http://127.0.0.1:"), "it listens on 127.0.0.1");
ok((await raw("GET", "/", { host: "evil.example" })).status === 421, "a foreign Host is refused (rebinding)");
ok((await raw("GET", "/")).body.includes("page"), "the page is served");

// 2. contexts: entered by their own URL; an unknown one refused; no API without one
const a = front.enter("acct-a");
const enter = await raw("GET", new URL(a.url).pathname);
const ctxCookie = (enter.headers["set-cookie"] ?? [])[0]?.split(";")[0];
ok(enter.status === 302 && /^fz_ctx=[a-f0-9]{16}$/.test(ctxCookie ?? ""), "entering sets the context cookie (no secret in it)");
ok((await raw("GET", "/__ctx/0123456789abcdef")).status === 403, "an unknown context is refused");
ok((await raw("GET", "/api/sync/v1/status")).status === 403, "no context: refused");
ok((await raw("POST", "/api/sync/v1/status", { cookie: ctxCookie, origin: "http://evil.example" }, "{}")).status === 403, "a write with a foreign Origin is refused");
ok((await raw("GET", "/admin/purge", { cookie: ctxCookie })).status === 404, "a path outside the sync API is refused");
ok((await raw("POST", "/auth/dev", { cookie: ctxCookie, origin: O }, "{}")).status === 404, "the dev sign-in isn't allowed on a network upstream");
ok(!got.http.some((h) => h.url === "/admin/purge" || h.url === "/auth/dev"), "refused paths never reach the upstream");
ok((await raw("GET", "/api/share/me", { cookie: ctxCookie })).status === 200 && got.http.at(-1).url === "/api/share/me", "GET /api/share/me (the client's identity call) goes through");
ok((await raw("POST", "/api/share/me", { cookie: ctxCookie, origin: O }, "{}")).status === 404, "but only as a GET");
ok((await raw("GET", "/api/share/list", { cookie: ctxCookie })).status === 404, "and nothing else under /api/share");

// 3. the session: captured from upstream into the context's jar, never sent to the page
const si = await raw("POST", "/api/sync/v1/signin", { cookie: ctxCookie, origin: O, "content-type": "application/json" }, "{}");
ok(si.status === 200 && !si.headers["set-cookie"], "the upstream's Set-Cookie isn't passed to the page");
ok(front.hasSession(a.id), "it's held in the context's jar");
await raw("GET", "/api/sync/v1/status", { cookie: ctxCookie });
ok(got.http.at(-1).cookie === SESSION && got.http.at(-1).origin === UP, "the next request carries the jar's session, with the upstream's own origin");
let threw = false;
try { front.setSession(a.id, "notacookie; Path=/"); } catch { threw = true; }
ok(threw, "setSession takes only a bare session cookie");

// 4. the socket: origin checked; frames both ways; tapped, redacted; paced
const wsBad = new WebSocket(`ws://127.0.0.1:${front.port}/api/sync/v1/account`, { headers: { origin: "http://evil.example", cookie: ctxCookie } });
const badStatus = await new Promise((r) => { wsBad.on("unexpected-response", (_q, res) => r(res.statusCode)); wsBad.on("error", () => r("error")); });
ok(badStatus === 403 || badStatus === "error", "a socket with a foreign Origin is refused");
const ws = new WebSocket(`ws://127.0.0.1:${front.port}/api/sync/v1/account`, { headers: { origin: O, cookie: ctxCookie } });
const inbox = [];
ws.on("message", (d) => inbox.push(JSON.parse(String(d))));
await new Promise((r, j) => { ws.once("open", r); ws.once("error", j); });
ws.send(JSON.stringify({ t: "batch", req: 1, doc: "d1", patches: [], ticket: TICKET }));
ws.send(JSON.stringify({ t: "pull", req: 2, doc: "d1" }));
await sleep(300);
ok(got.frames.length === 2 && got.frames[0].t === "batch" && got.frames[1].t === "pull", "frames reach the upstream, in order");
ok(got.cookies.at(-1) === SESSION, "the upstream socket carries the jar's session");
ok(inbox.length === 2 && inbox[0].t === "ack", "answers reach the page");
ok(pacer.report.batches?.taken === 1 && pacer.report.pulls?.taken === 1 && pacer.report.account_ops === undefined && pacer.report.preauth?.taken >= 3, "each frame spent its own domains, and no non-ops frame spent account_ops: " + JSON.stringify(Object.fromEntries(Object.entries(pacer.report).map(([k, v]) => [k, v.taken]))));
ws.send(JSON.stringify({ t: "ops", req: 10, ops: [{ dseq: 1 }, { dseq: 2 }, { dseq: 3 }] }));
await sleep(200);
ok(pacer.report.account_ops?.taken === 3, "an ops frame spends account_ops by its op count (3)");
ok(pacer.bucket("pulls", a.id).inflight === 0, "the pull's slot is released by its answer");

// 5. faults: a labelled drop; a reset right after a batch goes
front.faults.add({ kind: "drop", dir: "out", label: "drop-one-batch", match: (m) => m.t === "batch" });
ws.send(JSON.stringify({ t: "batch", req: 3, doc: "d1", patches: [] }));
await sleep(200);
ok(!got.frames.some((m) => m.req === 3), "a dropped frame never reaches the upstream");
ok(records.some((r) => r.t === "fault" && r.label === "drop-one-batch" && r.kind === "drop"), "the fault is labelled in the transcript");
{
  // (the fault record precedes its frame and is bound to it: the frame's req; a reviewer ORACLE-P2-2a)
  const fi = records.findIndex((r) => r.t === "fault" && r.label === "drop-one-batch");
  ok(records[fi].req === 3, "the fault record carries its frame's req");
}
threw = false;
try { new Faults().add({ kind: "drop" }); } catch { threw = true; }
ok(threw, "a fault without a label is refused");

// 6. a rate answer pauses its bucket (and in the paced profile it's a failure)
ws.send(JSON.stringify({ t: "batch", req: 4, doc: "d1", patches: [], wantRate: true }));
await sleep(200);
ok(pacer.report.batches.rate_answers === 1 && pacer.bucket("batches", "acct-a").until > performance.now(), "a rate answer paused the batches bucket");
ok(pacer.failures.length === 1, "paced profile: an unexpected rate is a failure");
ws.send(JSON.stringify({ t: "ops", req: 11, ops: [{ dseq: 4 }], wantRate: true }));
await sleep(200);
ok(pacer.report.account_ops.rate_answers === 1 && pacer.bucket("account_ops", "acct-a").until > performance.now() && pacer.failures.length === 2, "an ops rate answer pauses account_ops (its own domain) and fails the paced profile");

// (r5, a reviewer D4-DELIVERY-PENDING: delivery is affirmative.  A delayed answer is pending, with no outcome record,
// until its send completes; then front.delivered names it)
{
  const inFrame = (req) => front.log.find((r) => r.t === "frame" && r.dir === "in" && r.m?.req === req);
  const outcomes = (fr) => front.log.filter((r) => (r.t === "front.delivered" || r.t === "front.undelivered") && r.frame_seq === fr?.seq);
  const a1 = inFrame(1);
  ok(outcomes(a1).length === 1 && outcomes(a1)[0].t === "front.delivered", "an answer the page got has exactly one outcome: front.delivered");
  front.faults.add({ kind: "delay", dir: "in", ms: 400, label: "delay-one-answer", match: (m) => m.req === 30 });
  // (waits on the condition, never a fixed sleep: the batch may first wait on its bucket, paused by the rate answer
  // above; the check runs as soon as the answer is recorded, well inside its 400 ms delay)
  const until = async (cond, ms = 5000) => { const t0 = Date.now(); while (!cond() && Date.now() - t0 < ms) await sleep(5); return cond(); };
  ws.send(JSON.stringify({ t: "batch", req: 30, doc: "d1", patches: [] }));
  ok(await until(() => inFrame(30)), "the delayed answer is recorded");
  const a30 = inFrame(30);
  ok(outcomes(a30).length === 0 && !inbox.some((m) => m.req === 30), "a delayed answer: recorded, not yet sent, no outcome (pending)");
  ok(await until(() => outcomes(a30).length > 0 && inbox.some((m) => m.req === 30)), "then it's sent");
  ok(outcomes(a30).length === 1 && outcomes(a30)[0].t === "front.delivered" && outcomes(a30)[0].seq > a30.seq, "after its send: front.delivered, after the frame");
}
front.faults.add({ kind: "reset_after", dir: "out", label: "reset-mid-batch", match: (m) => m.t === "batch" });
const closed = new Promise((r) => ws.once("close", r));
ws.send(JSON.stringify({ t: "batch", req: 5, doc: "d1", patches: [] }));
await closed;
await sleep(150);
ok(got.frames.some((m) => m.req === 5), "reset mid-batch: the batch went upstream");
ok(!inbox.some((m) => m.req === 5), "and its answer never came back to the page");
{
  // (r4: the answer that arrived after the page side closed is marked undelivered, in the transcript and the log;
  // a delivered one isn't; the identity fingerprints live in the in-memory log only, never in the transcript)
  const late = front.log.find((r) => r.t === "frame" && r.dir === "in" && r.m?.req === 5);
  ok(front.log.some((r) => r.t === "front.undelivered" && r.frame_seq === late?.seq && r.why === "page closed") && !front.log.some((r) => r.t === "front.delivered" && r.frame_seq === late?.seq), "its outcome: front.undelivered (page closed), never front.delivered");
  ok(late?.undelivered === true && records.some((r) => r.t === "frame" && r.dir === "in" && r.m?.req === 5 && r.undelivered === true), "the answer after the reset is marked undelivered");
  ok(front.log.some((r) => r.t === "frame" && r.dir === "in" && r.m?.req === 1 && !("undelivered" in r)), "a delivered answer isn't");
  const o10 = front.log.find((r) => r.t === "frame" && r.dir === "out" && r.m?.req === 10);
  ok(Array.isArray(o10?.fps) && o10.fps.length === 3 && o10.fps.every((x) => /^[0-9a-f]{32}$/.test(x)) && new Set(o10.fps).size === 3, "an ops frame's log record carries one fingerprint per op");
  ok(!records.some((r) => "fps" in r || "id_fp" in r) && !JSON.stringify(records).includes(o10.fps[0]), "no fingerprint reaches the transcript");
}

// (a delayed answer whose page closes first: front.undelivered, never delivered)
{
  const ws2 = new WebSocket(`ws://127.0.0.1:${front.port}/api/sync/v1/account`, { headers: { origin: O, cookie: ctxCookie } });
  await new Promise((r, j) => { ws2.once("open", r); ws2.once("error", j); });
  front.faults.add({ kind: "delay", dir: "in", ms: 400, label: "delay-then-close", match: (m) => m.req === 31 });
  ws2.send(JSON.stringify({ t: "pull", req: 31, doc: "d1" }));
  await sleep(150);
  ws2.close();
  await sleep(600);
  const a31 = front.log.find((r) => r.t === "frame" && r.dir === "in" && r.m?.req === 31);
  const oc = front.log.filter((r) => (r.t === "front.delivered" || r.t === "front.undelivered") && r.frame_seq === a31?.seq);
  ok(a31 && oc.length === 1 && oc[0].t === "front.undelivered" && oc[0].why === "page closed", "a delayed answer whose page closed first: front.undelivered (page closed): " + JSON.stringify(oc));
}
// (deliver(): exactly one outcome, affirmative only after the send's callback without an error)
{
  const { deliver } = await import("./front.mjs");
  const run = (page) => { const got = []; deliver(page, "x", (ok, why) => got.push([ok, why])); return got; };
  ok(JSON.stringify(run({ readyState: 3, send: () => { throw new Error("no"); } })) === '[[false,"page closed"]]', "deliver: a closed page: undelivered, no send");
  ok(JSON.stringify(run({ readyState: 1, send: () => { throw new Error("boom"); } })) === '[[false,"send threw"]]', "deliver: a send that throws: undelivered");
  ok(JSON.stringify(run({ readyState: 1, send: (_s, cb) => cb(new Error("EPIPE")) })) === '[[false,"send failed"]]', "deliver: a send whose callback has an error: undelivered");
  ok(JSON.stringify(run({ readyState: 1, send: (_s, cb) => cb() })) === "[[true,null]]", "deliver: a completed send: delivered");
  ok(run({ readyState: 1, send: () => {} }).length === 0, "deliver: a send that hasn't completed: no outcome yet (pending)");
  ok(run({ readyState: 1, send: (_s, cb) => { cb(); cb(new Error("late")); } }).length === 1, "deliver: one outcome, even if the callback fires twice");
}

// (F3a's structural guard: a network upstream is loopback only; DEV, PROD and every trick to reach them throw)
{
  const { networkUpstream: nu, loopbackOrigin } = await import("./front.mjs");
  for (const bad of ["https://dev.sagebrush.space", "https://sagebrush.space", "https://files.dev.sagebrush.space", "https://www.sagebrush.space/", "http://127.0.0.1.evil.example", "http://localhost.evil.example:8787", "http://evil.example@127.0.0.1", "http://127.0.0.1@dev.sagebrush.space", "http://0.0.0.0:8787", "http://[::ffff:7f00:1]:8787", "http://10.0.0.5", "ws://127.0.0.1:8787", "file:///etc/passwd", "http://127.0.0.1:8787/api", "http://127.0.0.1:8787/?x=1", "not a url"]) {
    let threw = false;
    try { nu(bad, { WebSocket }); } catch { threw = true; }
    ok(threw, `networkUpstream refuses ${bad}`);
  }
  for (const good of ["http://127.0.0.1:8787", "http://localhost:9", "http://[::1]:8787/", UP]) ok(loopbackOrigin(good).hostname !== "", `a loopback origin is allowed: ${good}`);
}

// 7. nothing secret in the evidence
const evidence = JSON.stringify(records);
ok(leaks(evidence, [SESSION, "SECRET-session-value-0123456789abcdef", TICKET]).length === 0, "no session or ticket in the transcript: " + JSON.stringify(leaks(evidence, [SESSION, TICKET])));
ok(records.some((r) => r.t === "frame" && r.dir === "out" && r.m?.t === "batch"), "frames are in the transcript (by type)");

// 8. revoke and close
front.revoke();
ok(!front.hasSession(a.id), "revoke drops every session");
await front.close();
upHttp.close();
upWss.close();
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} pass`);
process.exit(failures ? 1 : 0);
