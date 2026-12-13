// Stop through the real host path (design N1 r3, "Stop (T1, S2, S3), through the real host path"): the engine
// (app/engine/main.mjs --stdio) with a native addon gives each session its own process, so a Stop of one session's
// native call ends that call as interrupted while another session's call runs on, the stopped session's next call
// works, and closing a session ends its process (reaped) while a new one gets a new process.
//   SAGEBRUSH_ADDON=/abs/sagebrush.node SAGEBRUSH_ADDON_SHA256=<hex> node --test engine/node/test/host.test.mjs
// It needs the built page (web/dist: bun web/build.ts) and Linux (/proc); scripts/native-ci.sh runs it.  Without the
// addon, the page or /proc, it is skipped.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encode, decode, frame, frameReader } from "../../../app/engine/frames.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WEB = join(ROOT, "web", "dist");
const skip =
  (!process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256) ? "SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 aren't set"
  : !existsSync(join(WEB, "sagebrush-worker.js")) ? "the page isn't built (bun web/build.ts)"
  : process.platform !== "linux" ? "Linux only (/proc)" : false;

// (a native call that runs about 40 s on a laptop, stopped long before; and one well under a second)
const LONG = "from sagebrush import modsym\nmodsym.charpoly_exact(20011, 2)\nprint('long finished')";
const SHORT = "from sagebrush import modsym\nprint(len(modsym.charpoly_exact(4001, 2)) > 0)";

/** The child processes of `pid` now (Linux /proc). */
function children(pid) {
  const out = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = readFileSync(`/proc/${d}/stat`, "utf8");
      if (Number(s.slice(s.lastIndexOf(")") + 2).split(" ")[1]) === pid) out.push(Number(d));
    } catch {}
  }
  return out.sort((a, b) => a - b);
}

function engine() {
  const env = { ...process.env, SAGEBRUSH_ENGINE: "native" };
  delete env.SAGEBRUSH_SESSION_PROCESS;
  const p = spawn(process.execPath, [join(ROOT, "app", "engine", "main.mjs"), "--stdio", "--root", WEB], { env, stdio: ["pipe", "pipe", "inherit"] });
  const msgs = [], waiters = [];
  const r = frameReader((x) => {
    const m = decode(x);
    msgs.push(m);
    for (const w of [...waiters]) if (w.test(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  p.stdout.on("data", (d) => r.push(d));
  const send = (m) => p.stdin.write(frame(encode(m)));
  const wait = (test, ms, what) => new Promise((res, rej) => {
    const hit = msgs.find(test);
    if (hit) return res(hit);
    const t = setTimeout(() => rej(new Error(`no ${what} within ${ms} ms`)), ms);
    waiters.push({ test, res: (m) => (clearTimeout(t), res(m)) });
  });
  const text = (sid, id) => msgs.filter((m) => m.from === sid && m.m?.id === id && typeof m.m.stream === "string").map((m) => m.m.text).join("");
  const done = (sid, id, ms) => wait((m) => m.from === sid && m.m?.id === id && (m.m.done || m.m.skipped), ms, `${sid}'s run ${id}'s end`);
  const open = async (sid) => {
    send({ open: sid });
    send({ to: sid, m: { init: { limits: null } } });
  };
  return { p, send, wait, text, done, open, close: () => p.stdin.end() };
}

test("host path: two native sessions in two processes; a Stop of one ends its call, the other's runs on", { skip, timeout: 300000 }, async () => {
  const e = engine();
  try {
    e.send({ hello: { protocol: { min: 1, max: 1 }, client: "host-test", want: [] } });
    await e.wait((m) => m.hello, 20000, "hello");
    await e.open("A");
    await e.open("B");
    // (each session's backend, asked of it: native in both)
    e.send({ to: "A", m: { id: 1, code: "import sagebrush\nprint(sagebrush.engine_info()['backend'])" } });
    e.send({ to: "B", m: { id: 1, code: "import sagebrush\nprint(sagebrush.engine_info()['backend'])" } });
    await e.done("A", 1, 60000);
    await e.done("B", 1, 60000);
    assert.equal(e.text("A", 1).trim(), "native");
    assert.equal(e.text("B", 1).trim(), "native");
    const procs = children(e.p.pid);
    assert.equal(procs.length, 2, `one process per session: ${procs}`);

    // A's long native call; once it has started, B's short one runs and ends while A's is still running
    e.send({ to: "A", m: { id: 2, code: LONG } });
    await e.wait((m) => m.from === "A" && m.m?.id === 2 && m.m.start, 30000, "A's run start");
    await new Promise((r) => setTimeout(r, 500));
    e.send({ to: "B", m: { id: 2, code: SHORT } });
    const b = await e.done("B", 2, 60000);
    assert.ok(b.m.done && !b.m.error, `B's call ran: ${e.text("B", 2)}`);
    assert.equal(e.text("B", 2).trim(), "True");

    // the Stop of A's run 2: A's call ends interrupted, long before its own end
    const t = Date.now();
    e.send({ to: "A", m: { runnerInterrupt: 2 } });
    const a = await e.done("A", 2, 30000);
    assert.ok(Date.now() - t < 20000, "stopped well before its own end");
    assert.ok(a.m.error, "A's run ended in an error");
    assert.match(e.text("A", 2), /KeyboardInterrupt/);
    assert.doesNotMatch(e.text("A", 2), /long finished/);

    // A's next native call works
    e.send({ to: "A", m: { id: 3, code: SHORT } });
    const a3 = await e.done("A", 3, 60000);
    assert.ok(!a3.m.error, e.text("A", 3));
    assert.equal(e.text("A", 3).trim(), "True");

    // closing A ends its process (reaped: gone from /proc); a new session gets a new process
    const before = children(e.p.pid);
    e.send({ close: "A" });
    await e.wait((m) => m.closed === "A", 30000, "A closed");
    for (let i = 0; i < 100 && children(e.p.pid).length !== 1; i++) await new Promise((r) => setTimeout(r, 50));
    const left = children(e.p.pid);
    assert.equal(left.length, 1, `only B's process left: ${left}`);
    const gone = before.filter((x) => !left.includes(x));
    assert.equal(gone.length, 1);
    assert.ok(!existsSync(`/proc/${gone[0]}`), "A's process is reaped");
    await e.open("C");
    e.send({ to: "C", m: { id: 1, code: SHORT } });
    await e.done("C", 1, 60000);
    const now = children(e.p.pid);
    assert.equal(now.length, 2);
    assert.ok(!now.includes(gone[0]), "C's process is a new one");
  } finally {
    e.close();
    await new Promise((r) => (e.p.exitCode !== null ? r() : e.p.once("exit", r)));
  }
});
