import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";
import { threadPort } from "../src/session-port";
import { INTR_CTRL_C } from "../src/runtime/interrupt";

// Every session has the engine in force (src/session-port.ts): notebooks open at once, one restarted, and a Jupyter kernel
// started again after a Stop that nothing answered. On the native engine, whose process is one session's, each has a
// process of its own; Stop in one leaves the others alone; one that ends by itself says so and isn't begun again; none
// outlives its server. They are native with SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 (scripts/native-ci.sh sets
// them), or in the finished program that SAGEBRUSH_PROGRAM names; with SAGEBRUSH_ENGINE=wasm they are WebAssembly's, where
// the rows about processes don't apply.
const ROOT = join(__dirname, "..", "..");
const CLI = join(ROOT, "dist", "src", "cli.js");
const PROGRAM = process.env.SAGEBRUSH_PROGRAM;
// (SAGEBRUSH_CLI: another build's, or a published one's)
const START = PROGRAM ? [PROGRAM] : [process.execPath, process.env.SAGEBRUSH_CLI ?? CLI];
const kernel = (cwd?: string) => startKernel([], {}, cwd, { exe: START[0], kernel: (conn) => [...START.slice(1), "--jupyter-kernel", conn, "--mode", "python"] });
const NATIVE = process.env.SAGEBRUSH_ENGINE !== "wasm";
const ENGINE = NATIVE ? "native" : "wasm";
const WHICH = "import sagebrush\nprint(sagebrush.nf.factor_integer(2**67-1), sagebrush.engine_info()['backend'])";
const LINUX = process.platform === "linux", WINDOWS = process.platform === "win32", MAC = process.platform === "darwin";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(f: () => T, what: string, ms = 60_000): Promise<NonNullable<T>> => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const v = f(); if (v) return v; }
  throw new Error(`timed out waiting: ${what}`);
};
const procText = (pid: number | string, name: string) => readFileSync(`/proc/${pid}/${name}`, "utf8");
/** The processes that `parent` has begun, held by test/hold-children.py: which there are, when one has ended, and one ended by
 *  its handle. What it can't find out is an error, not an end. (`MAC`: there none can be held, and so none is ended.) */
async function hold(parent: number) {
  const p = spawn(WINDOWS ? "python" : "python3", [join(ROOT, "test", "hold-children.py"), String(parent)], { stdio: ["pipe", "pipe", "inherit"] });
  const gone = new Set<number>();
  let pids: number[] | null = null, wrong = "", rest = "", closing = false;
  p.on("error", (e) => (wrong = String(e)));
  p.on("exit", () => { if (!closing) wrong ||= "hold-children.py ended"; });
  p.stdin.on("error", () => {});
  p.stdout.on("data", (b) => {
    const lines = (rest + b).split("\n");
    rest = lines.pop()!;
    for (const m of lines.map((l) => JSON.parse(l))) if (m.error) wrong = m.error; else if (m.gone) gone.add(m.gone); else pids = m.held;
  });
  const ok = <T>(v: T): T => { if (wrong) throw new Error(wrong); return v; };
  try { await until(() => ok(pids), "the processes held", 20_000); } catch (e) { closing = true; p.stdin.end(); throw e; }
  return {
    pids: pids as unknown as number[],
    gone: (pid: number) => { assert.ok(pids!.includes(pid), "one that is held"); return ok(gone.has(pid)); },
    end: (pid: number, sig = "SIGKILL") => { ok(0); p.stdin.write(`end ${pid} ${sig}\n`); },
    close: () => { closing = true; p.stdin.end(); },
  };
}
/** the one process that `parent` has begun, held, and there */
async function holdOne(parent: number) {
  const h = await hold(parent), [pid] = h.pids;
  try { assert.equal(h.pids.length, 1, "one process, its own"); assert.ok(!h.gone(pid), "and it is there"); } catch (e) { h.close(); throw e; }
  return { pid, gone: () => h.gone(pid), end: (sig?: string) => h.end(pid, sig), close: h.close };
}

async function server(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "native-sessions-"));
  const p = spawn(START[0], [...START.slice(1), "notebook", dir, "--no-browser", "--port", String(20000 + Math.floor(Math.random() * 20000))], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let out = "";
  p.stdout.on("data", (b) => (out += b));
  p.stderr.on("data", (b) => (out += b));
  const [, port, token] = await until(() => /127\.0\.0\.1:(\d+)\/\?token=(\w+)/.exec(out), "the server's address");
  // (the process whose children the notebooks' are: the finished program works on Windows in a child of the one started)
  let pid = p.pid!;
  if (PROGRAM && WINDOWS) { const h = await holdOne(pid); pid = h.pid; h.close(); }
  const headers = { Cookie: `sagebrush_token=${token}` };
  const at = (path: string, method: string) => ({ host: "127.0.0.1", port: Number(port), path, method, headers });
  const post = (sid: string, what: string, body: unknown) => new Promise<number>((res, rej) => {
    http.request(at(`/api/session/${sid}/${what}`, "POST"), (r) => { r.resume(); res(r.statusCode!); }).on("error", rej).end(JSON.stringify(body));
  });
  /** a page's session: its events, and runs in it */
  const open = async (sid: string, page = "") => {
    const msgs: any[] = [], s = { closed: false, status: 0 };
    const req = http.request(at(`${page}/api/session/${sid}/events`, "GET"), (r) => {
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
  return { p, pid, dir, open, post, stop, port: Number(port), token };
}
const PAGE = existsSync(join(ROOT, "web", "dist", "index.html")) ? false : "needs the built page (bun web/build.ts)";
// (it ends by itself after two minutes, whatever becomes of its test)
const LOOP = "import time\nend = time.time() + 120\nprint('on', flush=True)\nwhile time.time() < end:\n    pass\nprint('over')\n";
// (one call of the engine that takes minutes; `begun`: it is in it, a second after it said so, on a line of its own, which no
// error's text is, and its run isn't over)
const CALL = "import sagebrush\nprint('on', flush=True)\nsagebrush.nf.factor_integer((2**127-1)*(10**39+3))\nprint('over')\n";
const begun = async (a: { text(id: number): string; msgs: any[] }, id: number) => {
  const over = () => a.msgs.some((m) => m.id === id && m.done), still = () => assert.ok(!over(), `a call that is still going, not one that is over: ${a.text(id)}`);
  await until(() => over() || /^on\r?$/m.test(a.text(id)), "the call begun");
  still();
  await sleep(1000);
  still();
  assert.match(a.text(id), /^on\r?$/m);
};

test("the built page is there on Windows, where its rows are run", { skip: !WINDOWS && "elsewhere a run without it leaves them out" }, () => {
  assert.equal(PAGE, false);
});

test("two notebooks at once, and one restarted: each on the engine in force, and Stop in one leaves the other running", { skip: PAGE, timeout: 300_000 }, async () => {
  const v = await server(), held: ({ close(): void } | null)[] = [];
  try {
    const [a, b] = await Promise.all([v.open("a"), v.open("b")]);
    const said = `[(193707721, 1), (761838257287, 1)] ${ENGINE}`;
    assert.deepEqual(await Promise.all([a.run(1, WHICH), b.run(1, WHICH)]), [said, said]);
    const both = NATIVE ? await hold(v.pid) : null;
    held.push(both);
    if (both) assert.equal(both.pids.length, 2, "a process each");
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
    if (both) assert.deepEqual(both.pids.filter(both.gone), [], "both there until then");
    assert.equal(await v.post("a", "stop", {}), 200);
    const c = await v.open("c");
    assert.equal(await c.run(1, WHICH), said, "the one after a restart");
    if (both) {
      await until(() => both.pids.filter(both.gone).length === 1, "the restarted one's process gone", 10_000);
      const now = await hold(v.pid);
      held.push(now);
      assert.equal(now.pids.length, 2);
      assert.equal(both.pids.filter(both.gone).length, 1, "and the other's still there");
    }
  } finally { for (const h of held) h?.close(); await v.stop(); }
});

test("a notebook whose Python ends by itself says so, once, and isn't begun again; the other goes on", { skip: PAGE || (!NATIVE && "a native session's process") || (!LINUX && "reads /proc"), timeout: 300_000 }, async () => {
  const v = await server();
  let held: { close(): void } | null = null;
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "x = 5\nprint(x)"), "5");
    const h = (held = await holdOne(v.pid));
    const b = await v.open("b");
    assert.equal(await b.run(1, "print(1)"), "1");
    const { pid } = h;
    // (it has nothing of the server's: neither its token nor its socket)
    assert.ok(!["environ", "cmdline"].some((f) => procText(pid, f).includes(v.token)), "the server's token isn't given to it");
    const listening = procText(v.pid, "net/tcp").split("\n").map((l) => l.trim().split(/\s+/)).find((l) => l[3] === "0A" && l[1].endsWith(":" + v.port.toString(16).toUpperCase().padStart(4, "0")))![9];
    const open = (p: number) => readdirSync(`/proc/${p}/fd`).map((f) => { try { return readlinkSync(`/proc/${p}/fd/${f}`); } catch { return ""; } });
    assert.ok(open(v.pid).includes(`socket:[${listening}]`));
    assert.ok(!open(pid).includes(`socket:[${listening}]`), "nor its listening socket");
    h.end("SIGSEGV");
    await until(() => a.s.closed, "its page's stream ended", 10_000);
    const why = "Python ended (exit SIGSEGV): its variables are gone.";
    assert.equal(a.msgs.at(-1).ended, why);
    assert.equal(await v.post("a", "send", { id: 2, code: "print(x)" }), 410);
    const again = await v.open("a");
    await until(() => again.s.closed, "asked for again, its stream ended too", 10_000);
    assert.deepEqual(again.msgs, [{ ended: why }], "the same session isn't begun again with nothing in it");
    assert.equal(await b.run(2, "print(2)"), "2");
  } finally { held?.close(); await v.stop(); }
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

test("Stop ends a notebook's long native call within a second, and it runs on, natively, with its variables", { skip: PAGE || (!NATIVE && "a native call"), timeout: 300_000 }, async () => {
  const v = await server();
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "x = 5\nprint(x)"), "5");
    await a.start(2, CALL);
    await begun(a, 2);
    await v.post("a", "interrupt", { upTo: 2 });
    await a.done(2, 1000);
    assert.match(a.text(2), /KeyboardInterrupt/);
    assert.ok(!a.text(2).includes("over"));
    assert.equal(await a.run(3, "print(x)\n" + WHICH), `5\n[(193707721, 1), (761838257287, 1)] ${ENGINE}`);
  } finally { await v.stop(); }
});

test("a notebook restarted in the middle of a long native call: its process is gone within a second, and the other keeps its variables", { skip: PAGE || (!NATIVE && "a native session's process"), timeout: 300_000 }, async () => {
  const v = await server();
  let held: { close(): void } | null = null;
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "print(1)"), "1");
    const h = (held = await holdOne(v.pid));
    const b = await v.open("b");
    assert.equal(await b.run(1, "x = 5\nprint(x)"), "5");
    await a.start(2, CALL);
    await begun(a, 2);
    assert.equal(await v.post("a", "stop", {}), 200);
    await until(h.gone, "its process gone", 1000);
    assert.equal(await (await v.open("c")).run(1, WHICH), `[(193707721, 1), (761838257287, 1)] ${ENGINE}`);
    assert.equal(await b.run(2, "print(x)"), "5");
  } finally { held?.close(); await v.stop(); }
});

test("a notebook's process that ends takes nothing of another's: not what it printed while its page was away, nor the cell it is in", { skip: PAGE || (!NATIVE && "a native session's process") || (MAC && "a process can't be held there to be ended"), timeout: 300_000 }, async () => {
  const v = await server();
  let held: { close(): void } | null = null;
  try {
    const a = await v.open("a");
    assert.equal(await a.run(1, "print(1)"), "1");
    const h = (held = await holdOne(v.pid));
    const b = await v.open("b");
    await b.start(1, "import time\nfor i in range(40):\n    print('line', i, flush=True)\n    time.sleep(0.1)\n");
    await until(() => b.text(1).includes("line 3\n") || b.msgs.some((m) => m.id === 1 && m.done), "its first lines");
    assert.match(b.text(1), /^line 0\nline 1\n/, "its lines, not an error");
    b.leave();
    await sleep(500);
    h.end();
    await until(() => h.gone() && a.s.closed, "the other's end, and said", 10_000);
    await sleep(500);
    const again = await v.open("b");
    await again.done(1, 30_000);
    // (what the first page read, then what waited for the second: every line once)
    assert.equal(b.text(1) + again.text(1), Array.from({ length: 40 }, (_, i) => `line ${i}\n`).join(""));
    assert.ok(b.text(1).length > 0 && !b.text(1).includes("line 39"), "the page was away for some of them");
  } finally { held?.close(); await v.stop(); }
});

for (const sig of ["SIGINT", "SIGTERM", "SIGKILL"] as const) for (const [what, code] of [["it runs", LOOP], ["it is in a long native call", CALL]]) {
  test(`no notebook's process outlives its server, ended by ${sig}, also while ${what}`, { skip: PAGE || (!NATIVE && "a native session's process"), timeout: 300_000 }, async () => {
    const v = await server();
    let h: Awaited<ReturnType<typeof holdOne>> | null = null;
    try {
      const a = await v.open("a");
      await a.start(1, code);
      await begun(a, 1);
      h = await holdOne(v.pid);
      v.p.kill(sig);
      try { await until(h.gone, "its process gone", code === CALL ? 1000 : 10_000); }
      catch (e) { if (!MAC) h.end(); throw e; } // (by its handle; without one it ends by itself)
    } finally { h?.close(); await v.stop(); }
  });
}

// (a program that uses a file and a folder by their whole paths, from another current folder)
const WHOLE = (dir: string) => `import os, sys
with open(${JSON.stringify(join(dir, "a.txt"))}, "w") as f:
    f.write("one ")
with open(${JSON.stringify(join(dir, "a.txt"))}, "a") as f:
    f.write("two")
with open(${JSON.stringify(join(dir, "wholepath_mod.py"))}, "w") as f:
    f.write("X = 7")
sys.path.append(${JSON.stringify(dir)})
import wholepath_mod
print(open(${JSON.stringify(join(dir, "a.txt"))}).read(), wholepath_mod.X, sorted(n for n in os.listdir(${JSON.stringify(dir)}) if n != "__pycache__"))`;
const WHOLE_SAYS = "one two 7 ['a.txt', 'wholepath_mod.py']";
test("a notebook writes, reads and imports files by their whole paths", { skip: PAGE, timeout: 120_000 }, async () => {
  const v = await server(), dir = mkdtempSync(join(tmpdir(), "native-whole-"));
  try { assert.equal(await (await v.open("a")).run(1, WHOLE(dir)), WHOLE_SAYS); }
  finally { await v.stop(); rmSync(dir, { recursive: true, force: true }); }
});
test("a Jupyter kernel writes, reads and imports files by their whole paths", { timeout: 120_000 }, async () => {
  const k = await kernel(), dir = mkdtempSync(join(tmpdir(), "native-whole-"));
  try {
    const m = await k.outputs(WHOLE(dir));
    assert.equal(m.filter((x: any) => x.msg_type === "stream").map((x: any) => x.content.text).join("").trim(), WHOLE_SAYS, JSON.stringify(m));
  } finally { k.close(); await k.stop(); rmSync(dir, { recursive: true, force: true }); }
});

// (and by a name in the current folder, the notebook's or the kernel's)
const HERE = `with open("here.txt", "w") as f:
    f.write("one ")
with open("here.txt", "a") as f:
    f.write("two")
print(open("here.txt").read())`;
test("a notebook writes and reads a file in its folder, not by whole paths", { skip: PAGE, timeout: 120_000 }, async () => {
  const v = await server();
  try {
    assert.equal(await (await v.open("a", "/nb/x.ipynb")).run(1, HERE), "one two");
    assert.equal(readFileSync(join(v.dir, "here.txt"), "utf8"), "one two");
  } finally { await v.stop(); }
});
test("a Jupyter kernel writes and reads a file in its folder, not by whole paths", { timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "native-here-")), k = await kernel(dir);
  try {
    const m = await k.outputs(HERE);
    assert.equal(m.filter((x: any) => x.msg_type === "stream").map((x: any) => x.content.text).join("").trim(), "one two", JSON.stringify(m));
    assert.equal(readFileSync(join(dir, "here.txt"), "utf8"), "one two");
  // (Windows keeps a folder that a process still ending has as its current one)
  } finally { k.close(); await k.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); }
});

test("a Jupyter kernel started again after a Stop that nothing answered: the engine in force, as before", { timeout: 300_000 }, async () => {
  const k = await kernel();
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

// (a program's line that writes a word to a file, whole once `said` reads it)
const says = (file: string, word: string) => `with open(${JSON.stringify(file)}, "w") as f:\n    f.write("${word}")\n`;
const said = (file: string) => { try { return readFileSync(file, "utf8"); } catch { return ""; } };
/** `run`, a kernel's, whose program writes "on" to the file and goes on: once it has been in its call for a second */
const inCall = async (run: Promise<any>, file: string, what: string) => {
  let over: { reply: any } | null = null;
  const still = () => { if (over) throw new Error(`${what}: over already, ${JSON.stringify(over.reply)}`); };
  run.then((reply) => (over = { reply }), (e) => (over = { reply: String(e) }));
  await until(() => over || said(file) === "on", what);
  still();
  await sleep(1000);
  still();
};

test("a Jupyter kernel shut down in the middle of a long native call is gone within two seconds", { skip: !NATIVE && "a native call", timeout: 300_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "native-shutdown-")), file = join(dir, "said.txt");
  const k = await kernel();
  try {
    await inCall(k.exec(says(file, "on") + CALL), file, "the call begun");
    k.shutdown();
    assert.equal(await Promise.race([k.exited, sleep(2000).then(() => "still there")]), 0);
  } finally { k.close(); await k.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test("a Worker is told to end before the Stop that wakes it from a native call", { timeout: 60_000 }, async () => {
  // (the other way round its program's `except` or `finally` can begin, and is cut off)
  const said: string[] = [], dir = mkdtempSync(join(tmpdir(), "native-order-"));
  let words: Int32Array | null = null;
  try {
    await new Promise<void>((ready) => {
      const h = threadPort({ sagebrushNotebook: { dir } }, { entry: CLI }, (w) => {
        w.on("message", (m: any) => { if (m?.$intr) words = new Int32Array(m.$intr); });
        const end = w.terminate.bind(w);
        w.terminate = () => { said.push(Atomics.load(words!, 0) & INTR_CTRL_C ? "end, after the Stop" : "end"); return end(); };
      }).start((m) => { if (m.ready) { h.terminate(); ready(); } }, () => {});
    });
    assert.deepEqual(said, ["end"]);
    assert.ok(Atomics.load(words!, 0) & INTR_CTRL_C, "and a Stop then");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a kernel shut down in a native call runs nothing more of its program: a handler of the Stop doesn't begin", { skip: !NATIVE && "a native call", timeout: 300_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "native-handler-")), file = join(dir, "said.txt");
  const code = `try:\n${(says(file, "on") + CALL).trimEnd().replace(/^/gm, "    ")}\nexcept KeyboardInterrupt:\n${says(file, "handled").trimEnd().replace(/^/gm, "    ")}\n`;
  const k = await kernel();
  try {
    // (after a Stop alone it does begin, and changes the file)
    const first = k.exec(code);
    await inCall(first, file, "the first call begun");
    k.interrupt();
    await first;
    assert.equal(said(file), "handled");
    await inCall(k.exec(code), file, "the second call begun");
    k.shutdown();
    assert.equal(await Promise.race([k.exited, sleep(2000).then(() => "still there")]), 0);
    assert.equal(said(file), "on");
  } finally { k.close(); await k.stop(); rmSync(dir, { recursive: true, force: true }); }
});
