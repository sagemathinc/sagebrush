import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// Every session has the engine in force (src/session-port.ts): notebooks open at once, one restarted, and a Jupyter kernel
// started again after a Stop that nothing answered. On the native engine, whose process is one session's, each has a
// process of its own; Stop in one leaves the others alone; one that ends by itself says so and isn't begun again; none
// outlives its server. With SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 (scripts/native-ci.sh sets them) they are native,
// else WebAssembly's, where the rows about processes don't apply.
const ROOT = join(__dirname, "..", "..");
const CLI = join(ROOT, "dist", "src", "cli.js");
const NATIVE = !!process.env.SAGEBRUSH_ADDON && process.env.SAGEBRUSH_ENGINE !== "wasm";
const ENGINE = NATIVE ? "native" : "wasm";
const WHICH = "import sagebrush\nprint(sagebrush.nf.factor_integer(2**67-1), sagebrush.engine_info()['backend'])";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(f: () => T, what: string, ms = 60_000): Promise<NonNullable<T>> => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const v = f(); if (v) return v; }
  throw new Error(`timed out waiting: ${what}`);
};
const alive = (pid: number) => { try { process.kill(pid, 0); return !/^State:\s*Z/m.test(procText(pid, "status")); } catch { return false; } };
const procText = (pid: number | string, name: string) => { try { return readFileSync(`/proc/${pid}/${name}`, "utf8"); } catch { return ""; } };
/** the processes whose parent is `pid` (Linux) */
const children = (pid: number) => readdirSync("/proc").filter((p) => /^\d+$/.test(p) && new RegExp(`^PPid:\\s*${pid}$`, "m").test(procText(p, "status"))).map(Number);

async function server(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "native-sessions-"));
  const p = spawn(process.execPath, [CLI, "notebook", dir, "--no-browser", "--port", String(20000 + Math.floor(Math.random() * 20000))], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let out = "";
  p.stdout.on("data", (b) => (out += b));
  p.stderr.on("data", (b) => (out += b));
  const [, port, token] = await until(() => /127\.0\.0\.1:(\d+)\/\?token=(\w+)/.exec(out), "the server's address");
  const headers = { Cookie: `sagebrush_token=${token}` };
  const at = (path: string, method: string) => ({ host: "127.0.0.1", port: Number(port), path, method, headers });
  const post = (sid: string, what: string, body: unknown) => new Promise<number>((res, rej) => {
    http.request(at(`/api/session/${sid}/${what}`, "POST"), (r) => { r.resume(); res(r.statusCode!); }).on("error", rej).end(JSON.stringify(body));
  });
  /** a page's session: its events, and runs in it */
  const open = async (sid: string) => {
    const msgs: any[] = [], s = { closed: false, status: 0 };
    const req = http.request(at(`/api/session/${sid}/events`, "GET"), (r) => {
      s.status = r.statusCode!;
      let buf = "";
      r.on("data", (b) => {
        buf += b;
        for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) if (buf.startsWith("data: ")) msgs.push(JSON.parse(buf.slice(6, i)));
      });
      r.on("close", () => (s.closed = true));
    });
    req.on("error", () => (s.closed = true)).end();
    await until(() => s.status, "the events' answer");
    const text = (id: number) => msgs.filter((m) => m.id === id && m.stream).map((m) => m.text).join("");
    const start = async (id: number, code: string) => { await post(sid, "send", { id, code }); await until(() => msgs.some((m) => m.id === id && m.start), `run ${id} begun`); };
    const done = (id: number, ms?: number) => until(() => msgs.find((m) => m.id === id && m.done), `run ${id} over`, ms);
    const run = async (id: number, code: string) => { await start(id, code); await done(id); return text(id).trim(); };
    if (s.status === 200) await post(sid, "send", { init: { limits: null } });
    return { sid, msgs, s, leave: () => req.destroy(), text, start, done, run };
  };
  const stop = async () => { if (p.exitCode === null && p.signalCode === null) { p.kill("SIGKILL"); await new Promise((r) => p.once("exit", r)); } rmSync(dir, { recursive: true, force: true }); };
  return { p, open, post, stop, port: Number(port), token };
}
const PAGE = existsSync(join(ROOT, "web", "dist", "index.html")) ? false : "needs the built page (bun web/build.ts)";
const LOOP = "print('on', flush=True)\nwhile True:\n    pass\n";

test("two notebooks at once, and one restarted: each on the engine in force, and Stop in one leaves the other running", { skip: PAGE, timeout: 300_000 }, async () => {
  const v = await server();
  try {
    const [a, b] = await Promise.all([v.open("a"), v.open("b")]);
    const said = `[(193707721, 1), (761838257287, 1)] ${ENGINE}`;
    assert.deepEqual(await Promise.all([a.run(1, WHICH), b.run(1, WHICH)]), [said, said]);
    if (NATIVE && process.platform === "linux") assert.equal(children(v.p.pid!).length, 2, "a process each");
    await Promise.all([a.start(2, LOOP), b.start(2, LOOP)]);
    await v.post("a", "interrupt", { upTo: 2 });
    await a.done(2, 10_000);
    assert.match(a.text(2), /KeyboardInterrupt/);
    await sleep(500);
    assert.ok(!b.msgs.some((m) => m.id === 2 && m.done), "the other runs on");
    await v.post("b", "interrupt", { upTo: 2 });
    await b.done(2, 10_000);
    assert.equal(await a.run(3, "print(6*7)"), "42", "and the stopped one runs again");
    // (restarted: the page ends its session, and opens another)
    const before = NATIVE && process.platform === "linux" ? children(v.p.pid!) : [];
    assert.equal(await v.post("a", "stop", {}), 200);
    const c = await v.open("c");
    assert.equal(await c.run(1, WHICH), said, "the one after a restart");
    if (NATIVE && process.platform === "linux") {
      await until(() => before.filter(alive).length === 1, "the restarted one's process gone", 10_000);
      assert.equal(children(v.p.pid!).length, 2);
    }
  } finally { await v.stop(); }
});

test("a notebook whose Python ends by itself says so, once, and isn't begun again; the other goes on", { skip: PAGE || (!NATIVE && "a native session's process") || (process.platform !== "linux" && "reads /proc"), timeout: 300_000 }, async () => {
  const v = await server();
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "x = 5\nprint(x)"), "5");
    const [pid] = children(v.p.pid!);
    const b = await v.open("b");
    assert.equal(await b.run(1, "print(1)"), "1");
    // (it has nothing of the server's: neither its token nor its socket)
    assert.ok(!["environ", "cmdline"].some((f) => procText(pid, f).includes(v.token)), "the server's token isn't given to it");
    const listening = procText(v.p.pid!, "net/tcp").split("\n").map((l) => l.trim().split(/\s+/)).find((l) => l[3] === "0A" && l[1].endsWith(":" + v.port.toString(16).toUpperCase().padStart(4, "0")))![9];
    const open = (p: number) => readdirSync(`/proc/${p}/fd`).map((f) => { try { return readlinkSync(`/proc/${p}/fd/${f}`); } catch { return ""; } });
    assert.ok(open(v.p.pid!).includes(`socket:[${listening}]`));
    assert.ok(!open(pid).includes(`socket:[${listening}]`), "nor its listening socket");
    process.kill(pid, "SIGSEGV");
    await until(() => a.s.closed, "its page's stream ended", 10_000);
    const why = "Python ended (exit SIGSEGV): its variables are gone.";
    assert.equal(a.msgs.at(-1).ended, why);
    assert.equal(await v.post("a", "send", { id: 2, code: "print(x)" }), 410);
    const again = await v.open("a");
    await until(() => again.s.closed, "asked for again, its stream ended too", 10_000);
    assert.deepEqual(again.msgs, [{ ended: why }], "the same session isn't begun again with nothing in it");
    assert.equal(await b.run(2, "print(2)"), "2");
  } finally { await v.stop(); }
});

test("a page away for longer than its session waits is told so, and isn't given an empty one in silence; one back in time has its variables", { skip: PAGE, timeout: 300_000 }, async () => {
  const v = await server({ SAGEBRUSH_NOTEBOOK_AWAY_MS: "1500" });
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "x = 5\nprint(x)"), "5");
    a.leave();
    await sleep(200);
    const soon = await v.open("a");
    assert.equal(await soon.run(2, "print(x + 1)"), "6");
    soon.leave();
    await sleep(3000);
    const late = await v.open("a");
    await until(() => late.s.closed, "its stream ended", 10_000);
    const why = "Python was stopped, as this page was away for more than 30 seconds: its variables are gone.";
    assert.deepEqual(late.msgs, [{ ended: why }]);
    assert.equal(await v.post("a", "send", { id: 3, code: "print(x)" }), 410);
    // (the page's Restart: a session of another name)
    const b = await v.open("b");
    assert.equal(await b.run(1, "print(6*7)"), "42");
  } finally { await v.stop(); }
});

for (const sig of ["SIGINT", "SIGTERM", "SIGKILL"] as const) {
  test(`no notebook's process outlives its server, ended by ${sig}, also while it runs`, { skip: PAGE || (!NATIVE && "a native session's process") || (process.platform !== "linux" && "reads /proc"), timeout: 300_000 }, async () => {
    const v = await server();
    try {
      const a = await v.open("a");
      await a.start(1, LOOP);
      const had = children(v.p.pid!);
      assert.equal(had.length, 1);
      v.p.kill(sig);
      await until(() => !had.some(alive), "its process gone", 10_000);
    } finally { await v.stop(); }
  });
}

test("a Jupyter kernel started again after a Stop that nothing answered: the engine in force, as before", { timeout: 300_000 }, async () => {
  const k = await startKernel([]);
  try {
    const which = async () => { const m = await k.outputs(WHICH); return m.filter((x: any) => x.msg_type === "stream").map((x: any) => x.content.text).join("").trim(); };
    const said = `[(193707721, 1), (761838257287, 1)] ${ENGINE}`;
    assert.equal(await which(), said);
    // (a match that backtracks for hours and never looks at the Stop)
    const held = k.exec("import re\nre.match('a*a*a*a*a*a*a*b', 'a' * 400)");
    await sleep(1500);
    k.interrupt();
    assert.equal((await held).ename, "KeyboardInterrupt");
    assert.equal(await which(), said);
    // (an ordinary Stop reaches the new one too)
    const loop = k.exec("while True:\n    pass");
    await sleep(1000);
    k.interrupt();
    assert.equal((await loop).ename, "KeyboardInterrupt");
    assert.equal(await which(), said);
  } finally { k.close(); await k.stop(); }
});
