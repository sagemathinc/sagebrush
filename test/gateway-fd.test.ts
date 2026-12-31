import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign as edSign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { createServer, connect, Socket } from "node:net";
import { serveFd } from "../src/gateway-fd";
import { workerPort } from "../src/local-gateway";
import { SYNTHETIC_BASE } from "../src/local-gateway";

// UNREVIEWED (tech debt, tracked in #3404): `sagebrush --gateway-fd 3` (src/gateway-fd.ts), driven as the agent host
// drives it: one process, JSON lines on fd 3, the hello, then the gateway's DPoP-bound frames.
const DIST = __dirname + "/..";
// (SAGEBRUSH_PROGRAM: a built program started itself, not through Node, which passes no descriptor past 2 on: scripts/by-program.mjs)
const [EXE, ...CLI] = process.env.SAGEBRUSH_PROGRAM ? [process.env.SAGEBRUSH_PROGRAM] : [process.execPath, join(DIST, "src", "cli.js")];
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

// (a test that fails before it ends its process would keep the whole file waiting)
const started: ReturnType<typeof spawn>[] = [];
after(() => { for (const p of started) if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL"); });
function start() {
  // (as the host spawns it: the protocol on fd 3, stdout and stderr only logs)
  const p = spawn(EXE, [...CLI, "--gateway-fd", "3", "--dir", mkdtempSync(join(tmpdir(), "sb-gw-fd-"))], { stdio: ["ignore", "pipe", "pipe", "pipe"] });
  started.push(p);
  const io = p.stdio[3] as unknown as Duplex;
  const seen: any[] = [];
  const waiters: { pred: (m: any) => boolean; res: (m: any) => void }[] = [];
  let buf = "";
  io.setEncoding("utf8");
  io.on("data", (c: string) => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); // (every protocol line is one JSON message)
      buf = buf.slice(i + 1);
      seen.push(m);
      for (const w of [...waiters]) if (w.pred(m)) waiters.splice(waiters.indexOf(w), 1), w.res(m);
    }
  });
  io.on("error", () => {}); // (a write after the process ended it: the test reads the close instead)
  let stdout = "", stderr = "";
  p.stdout!.setEncoding("utf8");
  p.stdout!.on("data", (s: string) => (stdout += s));
  p.stderr!.setEncoding("utf8");
  p.stderr!.on("data", (s: string) => (stderr += s));
  const exited = new Promise<number | null>((res) => p.on("exit", (code) => res(code)));
  const next = (pred: (m: any) => boolean, what = "a message", ms = 60000) => {
    const hit = seen.find(pred);
    if (hit) return Promise.resolve(hit);
    return Promise.race([
      new Promise<any>((res) => waiters.push({ pred, res })),
      new Promise<never>((_, no) => setTimeout(() => no(new Error(`no ${what} within ${ms / 1000} s: ${JSON.stringify(seen.slice(-4))} ${stderr}`)), ms).unref()),
    ]);
  };
  const send = (m: unknown) => io.write((typeof m === "string" ? m : JSON.stringify(m)) + "\n");
  return { p, io, seen, next, send, exited, out: () => stdout, end: () => (io.end(), exited) };
}

async function pair(k: ReturnType<typeof start>, key = keyPair()) {
  k.send({ jsonrpc: "2.0", id: "h1", method: "hello", params: { protocol: 1, purpose: "kernel", jwk: key.jwk, jkt: key.jkt } });
  const r = (await k.next((m) => m.id === "h1", "the hello's answer")).result;
  assert.equal(r.via, "fd");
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
  assert.deepEqual(k.seen.at(-1), { close: 1000, reason: "the host ended the stream" });
  // (the protocol never reaches stdout)
  assert.ok(!k.out().includes('"jsonrpc"') && !k.out().includes('"status"'), k.out().slice(0, 200));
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
  k2.io.write("x".repeat(2.5 * 1024 * 1024));
  assert.equal((await k2.next((m) => "close" in m)).close, 1009);
  assert.equal(await k2.exited, 1);
});

test("a hello that isn't UTF-8 ends the transport with 1007, as the paired WebSocket's text frames do", async () => {
  const k = start();
  k.io.write(Buffer.concat([Buffer.from('{"jsonrpc":"2.0","id":"a'), Buffer.from([0xff]), Buffer.from('","method":"hello","params":{}}\n')]));
  assert.deepEqual(await k.next((m) => "close" in m), { close: 1007, reason: "not UTF-8" });
  assert.equal(await k.exited, 1);
});

test("the frame bound counts a line's bytes as sent: a leading BOM can't take 3 bytes past it", async () => {
  const { PAIR_LIMITS } = await import("../src/notebook-pair");
  const atBound = "{" + " ".repeat(PAIR_LIMITS.frame - 2) + "}"; // (exactly the bound, in bytes)
  const k = start();
  k.io.write(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(atBound + "\n")]));
  assert.equal((await k.next((m) => "close" in m)).close, 1009);
  assert.equal(await k.exited, 1);
  const k2 = start();
  k2.send(atBound);
  assert.notEqual((await k2.next((m) => "close" in m)).close, 1009); // (within the bound: refused as a hello, not by size)
  await k2.exited;
});

test("any inherited fd from 3 up: fd 4000 is served (its EOF closes 1000, exit 0); 10000 is parsed; a closed fd is said in words", async () => {
  // (4000: past 1024; under the usual hard limit on open files, which a child needs above the fd it inherits)
  const stdio: any[] = ["ignore", "pipe", "pipe", ...Array(4000 - 3).fill("ignore"), "pipe"];
  const p = spawn(EXE, [...CLI, "--gateway-fd", "4000", "--dir", mkdtempSync(join(tmpdir(), "sb-gw-fd-"))], { stdio });
  const io = (p.stdio as any[])[4000] as Duplex;
  let got = "";
  io.setEncoding("utf8");
  io.on("data", (c: string) => (got += c));
  io.on("error", () => {});
  const exited = new Promise<number | null>((res) => p.on("exit", (code) => res(code)));
  io.end();
  assert.equal(await exited, 0);
  assert.deepEqual(JSON.parse(got.trim().split("\n").pop()!), { close: 1000, reason: "the host ended the stream" });
  // (an fd that isn't open, as under npx, whose child keeps only 0-2; 10000 is an fd, not an unknown argument)
  for (const fd of ["9", "10000"]) {
    const q = spawn(EXE, [...CLI, "--gateway-fd", fd], { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    q.stderr!.setEncoding("utf8");
    q.stderr!.on("data", (s: string) => (err += s));
    assert.notEqual(await new Promise((res) => q.on("exit", res)), 0);
    assert.match(err, new RegExp(`fd ${fd} is not an open stream .*not npx`));
  }
});

test("the gate: a host that stops reading while a run prints a lot gets 1013 (or the stream's slow end), with the thread free", async () => {
  // (in-process, over a real unix socket, with a small gate: one run's events (at most 4 MiB) can't pass the 7 MiB
  // production gate, so the gate is the same code with smaller caps)
  const dir = mkdtempSync(join(tmpdir(), "sb-gw-gate-"));
  const path = join(dir, "s.sock");
  const accepted = new Promise<Socket>((res) => { const srv = createServer((s) => { srv.close(); res(s); }); srv.listen(path); });
  const client = connect(path);
  const sock = await accepted;
  const served = serveFd(sock, { dir, port: workerPort(dir, join(DIST, "src", "cli.js")), caps: { data: 256 * 1024, total: 512 * 1024 } });
  const seen: any[] = [];
  let buf = "";
  client.setEncoding("utf8");
  client.on("data", (c: string) => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { seen.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
  });
  client.on("error", () => {});
  const k: any = {
    seen,
    send: (m: unknown) => client.write(JSON.stringify(m) + "\n"),
    next: async (pred: (m: any) => boolean, what = "a message") => {
      for (let t = 0; t < 600; t++) { const hit = seen.find(pred); if (hit) return hit; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error(`no ${what}: ${JSON.stringify(seen.slice(-3))}`);
    },
  };
  const page = await pair(k);
  const b = (await page.request("g.bind", {}, {})).body.binding;
  const a = await page.request("g.run", { b }, { request: "r1", epoch: 1, payload: { code: "import sys, time\ntime.sleep(1)\nfor i in range(3000):\n    sys.stdout.write('x' * 1000 + '\\n')", mode: "python" } });
  assert.ok(a.answer.status < 300, JSON.stringify(a.answer));
  page.request("g.events", { b, r: "r1", after: 0 }).catch(() => {}); // (not awaited: the host stops reading now)
  client.pause();
  const t0 = Date.now();
  // (the gate acts while nothing is read: the server's side ends within the bound, not blocked in a write)
  const status = await Promise.race([served, new Promise<string>((r) => setTimeout(() => r("still serving"), 8000).unref())]);
  client.resume();
  if (status === "still serving") {
    // (a stream ended slow leaves the transport open: the stream's end must be there, and the gateway still answers)
    const slow = await k.next((m: any) => m.streamError === "slow", "the stream's slow end");
    assert.equal(slow.streamError, "slow");
    client.end();
    assert.equal(await served, 0);
  } else {
    assert.equal(status, 1);
    assert.ok(Date.now() - t0 < 8000);
    assert.equal((await k.next((m: any) => "close" in m, "the close")).close, 1013);
  }
});
