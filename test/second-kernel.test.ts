import test from "node:test";
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// The native engine takes one session for the life of a process. An interpreter started later by the same program, the
// next notebook's or a restarted one, has the same engine as the first. (The rows with a real addon need SAGEBRUSH_ADDON
// and SAGEBRUSH_ADDON_SHA256: scripts/native-ci.sh sets them. The others run on WebAssembly, in the same process.)
const CLI = join(__dirname, "..", "src", "cli.js");
const native = !!process.env.SAGEBRUSH_ADDON && !!process.env.SAGEBRUSH_ADDON_SHA256;
const ENGINES: [string, Record<string, string>, boolean][] = [["native", { SAGEBRUSH_ENGINE: "native" }, !native], ["wasm", { SAGEBRUSH_ENGINE: "wasm" }, false]];
const ASK = "import sagebrush\nprint(sagebrush.engine_info()['backend'], pow(3, 10**5, 10**9 + 7))\n";
const POWER = (() => { let r = 1n; for (let i = 0; i < 10 ** 5; i++) r = (r * 3n) % 1000000007n; return r; })();
// (a call that never looks for an interrupt)
const STUCK = "import re\nre.match('(a+)+$', 'a' * 40 + 'b')\n";
// (an addon that isn't the one its hash names)
const BAD = { SAGEBRUSH_ENGINE: "", SAGEBRUSH_ADDON: __filename, SAGEBRUSH_ADDON_SHA256: "0".repeat(64) };
const NOT_USED = /^sagebrush: the native engine is not used: /m;

interface Page {
  run(code: string): Promise<string>;
  stream(name: string): string;
  start(code: string): Promise<void>;
  stop(): Promise<void>;
  /** its events ended, for good */
  ended: Promise<void>;
  /** everything its events said on a stream, whichever cell's */
  said(name: string): string;
  /** its connection broken; the real page's EventSource then asks again, for the same session */
  leave(): void;
}

/** `sagebrush notebook` on a folder of its own, and its pages: each opens a session's events, as the real one does. */
async function served(env: Record<string, string>, use: (open: (sid: string) => Page, ask: (sid: string, what: string, body?: unknown) => Promise<number>, err: () => string, server: ChildProcess) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "sb-second-"));
  // (this checkout may have no built page: one that says nothing)
  const page = join(dir, "page.cjs");
  writeFileSync(page, `globalThis.__SAGEBRUSH_WEB__ = { "index.html": ${JSON.stringify(Buffer.from("<head></head>").toString("base64"))} };\n`);
  const server = spawn(process.execPath, ["--require", page, CLI, "notebook", dir, "--no-browser", "--port", "18900"], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const exited = new Promise<number | null>((r) => server.on("exit", (c) => r(c)));
  let out = "", err = "";
  server.stderr.on("data", (d) => (err += d));
  const streams: http.ClientRequest[] = [];
  try {
    const url = await new Promise<URL>((res, rej) => {
      server.stdout.on("data", (d) => { const m = /(http:\S+)/.exec((out += d)); if (m) res(new URL(m[1])); });
      void exited.then(() => rej(new Error("the server ended: " + err)));
    });
    const headers = { Cookie: `sagebrush_token=${url.searchParams.get("token")}` };
    const at = (sid: string, what: string) => `${url.origin}/nb/${sid}.ipynb/api/session/${sid}/${what}`;
    const ask = async (sid: string, what: string, body?: unknown) => {
      const r = await fetch(at(sid, what), body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
      await r.text();
      return r.status;
    };
    const open = (sid: string): Page => {
      const got: any[] = [];
      let wake: (() => void)[] = [], text = "", id = 0, end!: () => void;
      const ended = new Promise<void>((r) => (end = r));
      const req = http.get(at(sid, "events"), { headers }, (r) => r.setEncoding("utf8").on("end", end).on("data", (d) => {
        text += d;
        for (let i; (i = text.indexOf("\n\n")) >= 0; text = text.slice(i + 2)) if (text.startsWith("data: ")) got.push(JSON.parse(text.slice(6, i)));
        const f = wake;
        wake = [];
        for (const g of f) g();
      }));
      req.on("error", () => {});
      streams.push(req);
      const until = async (is: (m: any) => boolean) => { while (!got.some(is)) await new Promise<void>((r) => wake.push(r)); };
      const send = async (code: string) => {
        const n = ++id;
        await until((m) => m.ready);
        assert.equal(await ask(sid, "send", { id: n, code }), 200);
        return n;
      };
      const stream = (name: string) => got.filter((m) => m.id === id && m.stream === name).map((m) => m.text).join("");
      return {
        stream, ended,
        said: (name) => got.filter((m) => m.stream === name).map((m) => m.text).join(""),
        leave: () => void req.destroy(),
        run: async (code) => { const n = await send(code); await until((m) => m.id === n && m.done); return stream("stdout"); },
        start: async (code) => { const n = await send(code); await until((m) => m.id === n && m.start); },
        stop: async () => { assert.equal(await ask(sid, "interrupt", { upTo: id }), 200); await until((m) => m.id === id && m.done); },
      };
    };
    await use(open, ask, () => err, server);
  } finally {
    for (const s of streams) s.destroy();
    server.kill("SIGINT");
    await exited;
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const [engine, env, skip] of ENGINES) {
  const want = `${engine} ${POWER}\n`;
  test(`a Jupyter kernel that had to start its interpreter again has the same engine: ${engine}`, { skip, timeout: 120_000 }, async () => {
    const k = await startKernel([], env);
    const ask = async () => (await k.outputs(ASK)).filter((m) => m.msg_type === "stream").map((m) => m.content.text).join("");
    try {
      assert.equal(await ask(), want, k.out.stderr);
      assert.equal((await k.exec("kept = 1")).status, "ok");
      for (let i = 0; i < 2; i++) {
        const stuck = k.exec(STUCK);
        await new Promise((r) => setTimeout(r, 500));
        k.interrupt();
        assert.equal((await stuck).ename, "KeyboardInterrupt");
        assert.equal(await ask(), want, `after restart ${i + 1}: ${k.out.stderr}`);
      }
      assert.equal((await k.exec("kept")).ename, "NameError", "an interpreter of its own");
      assert.doesNotMatch(k.out.stderr, NOT_USED);
      // (an interrupt between two runs is for neither, one in a run stops it, and the variables stay)
      k.interrupt();
      assert.equal((await k.exec("n = sum(range(10**5))")).status, "ok");
      const loop = k.exec("while True: pass");
      await new Promise((r) => setTimeout(r, 1000));
      k.interrupt();
      assert.equal((await loop).evalue, "");
      assert.equal((await k.exec("assert n == 4999950000")).status, "ok");
    } finally {
      k.close();
      await k.stop();
    }
  });

  test(`each notebook of one \`sagebrush notebook\` has the same engine: ${engine}`, { skip, timeout: 120_000 }, () => served(env, async (open, ask, err) => {
    const a = open("a"), b = open("b");
    assert.equal(await a.run(ASK), want, err());
    assert.equal(await b.run(ASK), want, err());
    // (two sessions, side by side)
    await a.run("x = 1");
    assert.equal(await b.run("print('x' in globals())"), "False\n");
    assert.equal(await a.run("print(x)"), "1\n");
    // (started again, as the page does it: the old one stopped, and a new session)
    assert.equal(await ask("a", "stop", {}), 200);
    assert.equal(await open("c").run(ASK), want, err());
    await b.start("y = 5\nwhile True: pass");
    await b.stop();
    assert.equal(await b.run("print(y)"), "5\n");
    assert.doesNotMatch(err(), NOT_USED);
  }));
}

test("a notebook whose interpreter ended is told, and the others go on", { skip: !native, timeout: 120_000 }, () => served(ENGINES[0][1], async (open, ask) => {
  const a = open("a"), b = open("b");
  const pid = async (p: Page) => Number(await p.run("import os\nx = 1\nprint(os.getpid())"));
  const [one, two] = [await pid(a), await pid(b)];
  assert.notEqual(one, two);
  process.kill(one, "SIGKILL");
  await a.ended;
  // (no content: a page's EventSource doesn't ask again, and takes its interpreter for ended)
  assert.equal(await ask("a", "events"), 204);
  assert.equal(await ask("a", "send", { id: 100, code: "1" }), 410);
  assert.equal(await b.run("print(x)"), "1\n");
}));

// (sessions in processes of their own, on either engine)
for (const [engine, env, skip] of [["native", ENGINES[0][1], !native], ["wasm", BAD, false]] as typeof ENGINES) {
  test(`an interpreter that ended while its page's connection was broken: the next connection gets what it said, and why it ended: ${engine}`, { skip, timeout: 120_000 }, () => served(env, async (open, ask, err, server) => {
    const dir = mkdtempSync(join(tmpdir(), "sb-away-")), go = join(dir, "go"), said = join(dir, "said");
    const there = async (is: () => boolean) => { while (!is()) await new Promise((r) => setTimeout(r, 20)); };
    try {
      const a = open("a"), pid = Number(await a.run("import os, time\nprint(os.getpid())"));
      assert.notEqual(pid, server.pid, "a process of its own");
      await a.start(`while not os.path.exists(${JSON.stringify(go)}): time.sleep(0.02)\nprint('said', 6 * 7)\nopen(${JSON.stringify(said)}, 'w').close()\ntime.sleep(1000)`);
      a.leave();
      // (a moment until the server has seen it go, and one until it has what the cell said)
      await new Promise((r) => setTimeout(r, 500));
      writeFileSync(go, "");
      await there(() => existsSync(said));
      await new Promise((r) => setTimeout(r, 1000));
      process.kill(pid, "SIGKILL");
      await there(() => /interpreter ended/.test(err()));
      const again = open("a");
      await again.ended;
      assert.equal(again.said("stdout"), "said 42\n");
      assert.match(again.said("stderr"), /^the interpreter ended \(.*\)$/);
      assert.equal(await ask("a", "events"), 204);
      assert.equal(await ask("a", "send", { id: 100, code: "1" }), 410);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }));
}

test("a native engine that can't be used is said in the cell that asked for one", { timeout: 120_000 }, () => served(BAD, async (open) => {
  const a = open("a");
  assert.equal(await a.run(ASK), `wasm ${POWER}\n`);
  assert.match(a.stream("stderr"), NOT_USED);
  await a.run(ASK);
  assert.doesNotMatch(a.stream("stderr"), NOT_USED, "once");
}));

// (a read of a FIFO nobody writes to: a call that ends by itself as little as a long one of the native engine does)
test("a cell inside a native call doesn't outlive the server", { skip: process.platform !== "linux" && "reads /proc", timeout: 120_000 }, () => served(BAD, async (open, _ask, _err, server) => {
  const dir = mkdtempSync(join(tmpdir(), "sb-fifo-")), fifo = join(dir, "fifo");
  try {
    execFileSync("mkfifo", [fifo]);
    const a = open("a"), pid = Number(await a.run("import os\nprint(os.getpid())"));
    assert.notEqual(pid, server.pid, "a process of its own");
    const runs = () => { try { return !/\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
    await a.start(`open(${JSON.stringify(fifo)}).read()`);
    // (the cell has started: a moment until it is in the read)
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(runs());
    const ended = new Promise((r) => server.on("exit", r));
    server.kill("SIGTERM");
    await ended;
    const until = Date.now() + 5000;
    while (runs() && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
    const left = runs();
    if (left) process.kill(pid, "SIGKILL");
    assert.ok(!left, "the interpreter's process ended with the server's");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}));
