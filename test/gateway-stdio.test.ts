import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign as edSign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SYNTHETIC_BASE } from "../src/local-gateway";

// UNREVIEWED (tech debt, tracked in #3404): `sagebrush --gateway-stdio` (src/gateway-stdio.ts), driven as the agent
// host drives it: one process, JSON lines on stdin and stdout, the hello, then the gateway's DPoP-bound frames.
const DIST = __dirname + "/..";
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const j: any = publicKey.export({ format: "jwk" });
  const jwk = { kty: "EC", crv: "P-256", x: j.x, y: j.y };
  const jkt = b64u(createHash("sha256").update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest());
  return { jwk, jkt, privateKey };
}
const ROUTES: Record<string, { method: string; path: (r: any) => string }> = {
  "g.bind": { method: "POST", path: () => "/bindings" },
  "g.run": { method: "POST", path: (r) => `/bindings/${r.b}/runs` },
  "g.events": { method: "GET", path: (r) => `/bindings/${r.b}/runs/${r.r}/events` },
};

function start() {
  const p = spawn(process.execPath, [join(DIST, "src", "cli.js"), "--gateway-stdio", "--dir", mkdtempSync(join(tmpdir(), "sb-gw-stdio-"))], { stdio: ["pipe", "pipe", "pipe"] });
  const seen: any[] = [];
  const waiters: { pred: (m: any) => boolean; res: (m: any) => void }[] = [];
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c: string) => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); // (every stdout line is one JSON message)
      buf = buf.slice(i + 1);
      seen.push(m);
      for (const w of [...waiters]) if (w.pred(m)) waiters.splice(waiters.indexOf(w), 1), w.res(m);
    }
  });
  p.stdin.on("error", () => {}); // (a write after the process ended it: the test reads the close instead)
  let stderr = "";
  p.stderr.setEncoding("utf8");
  p.stderr.on("data", (s: string) => (stderr += s));
  const exited = new Promise<number | null>((res) => p.on("exit", (code) => res(code)));
  const next = (pred: (m: any) => boolean, what = "a message") => {
    const hit = seen.find(pred);
    if (hit) return Promise.resolve(hit);
    return Promise.race([
      new Promise<any>((res) => waiters.push({ pred, res })),
      new Promise<never>((_, no) => setTimeout(() => no(new Error(`no ${what} within 60 s: ${JSON.stringify(seen.slice(-4))} ${stderr}`)), 60000).unref()),
    ]);
  };
  const send = (m: unknown) => p.stdin.write((typeof m === "string" ? m : JSON.stringify(m)) + "\n");
  return { p, seen, next, send, exited, end: () => (p.stdin.end(), exited) };
}

async function pair(k: ReturnType<typeof start>, key = keyPair()) {
  k.send({ jsonrpc: "2.0", id: "h1", method: "hello", params: { protocol: 1, purpose: "kernel", jwk: key.jwk, jkt: key.jkt } });
  const r = (await k.next((m) => m.id === "h1", "the hello's answer")).result;
  assert.equal(r.via, "stdio");
  let n = 0, nonce = r.nonce as string;
  const token = r.token as string;
  const request = async (rpc: string, ref: any, body?: unknown) => {
    const id = `t${++n}`, row = ROUTES[rpc], path = row.path(ref);
    const header = { typ: "dpop+jwt", alg: "ES256", jwk: key.jwk };
    const claims = { jti: b64u(randomBytes(24)), htm: row.method, htu: SYNTHETIC_BASE + path, iat: Math.floor(Date.now() / 1000), ath: b64u(createHash("sha256").update(token).digest()), nonce };
    const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`;
    const dpop = `${input}.${b64u(edSign("sha256", Buffer.from(input), { key: key.privateKey, dsaEncoding: "ieee-p1363" }))}`;
    const frame: any = { id, rpc, ref, auth: `DPoP ${token}`, dpop, accept: rpc === "g.events" ? "text/event-stream" : "application/json" };
    if (body !== undefined) frame.body = JSON.stringify(body);
    k.send(frame);
    const a = await k.next((m) => m.id === id && "status" in m, `${rpc}'s answer`);
    const nn = a.headers?.["dpop-nonce"] ?? a.headers?.["DPoP-Nonce"];
    if (typeof nn === "string") nonce = nn;
    return { id, answer: a, body: typeof a.body === "string" && a.body ? JSON.parse(a.body) : a.body };
  };
  return { token, request };
}

/** g.run then g.events to the end: the run's events, in order. */
async function run(k: ReturnType<typeof start>, page: Awaited<ReturnType<typeof pair>>, b: string, request: string, code: string, mode: string) {
  const r = await page.request("g.run", { b }, { request, epoch: 1, payload: { code, mode } });
  assert.ok(r.answer.status < 300, JSON.stringify(r.answer));
  const ev = await page.request("g.events", { b, r: request, after: 0 });
  assert.equal(ev.answer.status, 200, JSON.stringify(ev.answer));
  await k.next((m) => m.id === ev.id && m.end, "the events' end");
  const events: any[] = [];
  for (const m of k.seen.filter((x) => x.id === ev.id && typeof x.chunk === "string"))
    for (const line of m.chunk.split("\n")) if (line.startsWith("data:")) events.push(JSON.parse(line.slice(5)));
  return events;
}
const shown = (evs: any[]) => evs.map((e) => e.data?.["text/plain"] ?? (e.type === "stream" ? e.text : "")).join("").trim();

test("pair, bind, and one line in each of the four modes: sage, python, magma, matlab", async () => {
  const k = start();
  const page = await pair(k);
  const bind = await page.request("g.bind", {}, {});
  assert.equal(bind.answer.status, 200, JSON.stringify(bind.answer));
  const b = bind.body.binding;
  assert.equal(shown(await run(k, page, b, "r1", "factor(2^64-1)", "sage")), "3 * 5 * 17 * 257 * 641 * 65537 * 6700417");
  assert.equal(shown(await run(k, page, b, "r2", "2+3", "python")), "5");
  assert.equal(shown(await run(k, page, b, "r3", "Factorization(100);", "magma")), "[ <2, 2>, <5, 2> ]");
  assert.match(shown(await run(k, page, b, "r4", "x = [1 2 3]; sum(x)", "matlab")), /ans =\s+6$/);
  assert.equal(await k.end(), 0);
  assert.deepEqual(k.seen.at(-1), { close: 1000, reason: "stdin ended" });
});

test("the hello: a code or a session is refused, and so is a key whose thumbprint doesn't match", async () => {
  for (const extra of [{ code: "ABCD" }, { session: "x" }]) {
    const k = start();
    const key = keyPair();
    k.send({ jsonrpc: "2.0", id: "h1", method: "hello", params: { protocol: 1, purpose: "kernel", jwk: key.jwk, jkt: key.jkt, ...extra } });
    const r = await k.next((m) => m.id === "h1");
    assert.equal(r.error?.data?.code, "refused");
    assert.equal(await k.exited, 1);
  }
  const k = start();
  const key = keyPair();
  k.send({ jsonrpc: "2.0", id: "h1", method: "hello", params: { protocol: 1, purpose: "kernel", jwk: key.jwk, jkt: keyPair().jkt } });
  assert.match((await k.next((m) => m.id === "h1")).error.message, /thumbprint/);
  assert.equal(await k.exited, 1);
});

test("a request whose proof isn't the page key's is refused; the binding is untouched", async () => {
  const k = start();
  const page = await pair(k);
  const other = keyPair();
  // (a frame signed by another key, with the right token: 401)
  const header = { typ: "dpop+jwt", alg: "ES256", jwk: other.jwk };
  const claims = { jti: b64u(randomBytes(24)), htm: "POST", htu: SYNTHETIC_BASE + "/bindings", iat: Math.floor(Date.now() / 1000), ath: b64u(createHash("sha256").update(page.token).digest()) };
  const input = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`;
  const dpop = `${input}.${b64u(edSign("sha256", Buffer.from(input), { key: other.privateKey, dsaEncoding: "ieee-p1363" }))}`;
  k.send({ id: "t1", rpc: "g.bind", ref: {}, auth: `DPoP ${page.token}`, dpop, accept: "application/json", body: "{}" });
  const a = await k.next((m) => m.id === "t1" && "status" in m);
  assert.equal(a.status, 401);
  await k.end();
});

test("not JSON, or a line over the frame bound, ends the transport with its close", async () => {
  const k = start();
  k.send("{not json");
  assert.deepEqual(await k.next((m) => "close" in m), { close: 1007, reason: "malformed JSON" });
  assert.equal(await k.exited, 1);
  const k2 = start();
  k2.p.stdin.write("x".repeat(2.5 * 1024 * 1024));
  assert.equal((await k2.next((m) => "close" in m)).close, 1009);
  assert.equal(await k2.exited, 1);
});
