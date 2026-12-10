import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startKernel } from "./kernel-harness";

// The native engine's one session per process (design N1 r3: a process's claim is never reset), on the hosts that
// start sessions besides the local gateway (test/local-gateway.test.ts "native sessions"): `sagebrush notebook`, a
// Worker per open notebook, and the Jupyter kernel, whose restart replaces its Worker.  With an addon each session runs
// in a process of its own (src/local-gateway.ts processPort), so a second session, and a restarted one, is native too,
// not wasm.  Run on the real addon (scripts/native-ci.sh).
const CLI = join(__dirname, "..", "src", "cli.js");
const NATIVE = !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 ? "needs a verified native addon (SAGEBRUSH_ADDON, SAGEBRUSH_ADDON_SHA256: scripts/native-ci.sh)" : false;
const BACKEND = "import os, sagebrush\nprint(sagebrush.engine_info()['backend'], os.getpid())\n";

test("sagebrush notebook with an addon: a second notebook's session, and a session reopened after it ended, are native, each in a process of its own", { skip: NATIVE, timeout: 300_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-native-nb-"));
  const port = await new Promise<number>((res) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const n = (s.address() as AddressInfo).port;
      s.close(() => res(n));
    });
  });
  const p = spawn(process.execPath, [CLI, "notebook", dir, "--port", String(port), "--no-browser"], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stderr!.on("data", (b) => (err += b));
  const reqs: any[] = [];
  try {
    const [, at, token] = await new Promise<RegExpExecArray>((res, rej) => {
      p.stdout!.on("data", (b) => {
        out += b;
        const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=([0-9a-f]+)/.exec(out);
        if (m) res(m);
      });
      p.on("exit", (c) => rej(new Error(`the server exited (${c}): ${out}${err}`)));
    });
    const first = await fetch(`http://127.0.0.1:${at}/?token=${token}`, { redirect: "manual" });
    const cookie = (first.headers.get("set-cookie") ?? "").split(";")[0];
    // (a session's events opened, BACKEND run in it as run 1: its stdout)
    const backend = (sid: string) => new Promise<string>((res, rej) => {
      const base = `http://127.0.0.1:${at}/nb/t.ipynb/api/session/${sid}`;
      let line = "", text = "";
      const r = request(`${base}/events`, { headers: { cookie } }, (resp) => {
        resp.setEncoding("utf8");
        resp.on("data", (d) => {
          const lines = (line + d).split("\n");
          line = lines.pop()!;
          for (const l of lines) {
            if (!l.startsWith("data: ")) continue;
            const m = JSON.parse(l.slice(6));
            if (m.id === 1 && m.stream === "stdout") text += m.text;
            if (m.id === 1 && m.done) {
              r.destroy();
              return m.error ? rej(new Error(JSON.stringify(m))) : res(text.trim());
            }
          }
        });
        void fetch(`${base}/send`, { method: "POST", headers: { cookie }, body: JSON.stringify({ id: 1, code: BACKEND }) });
      });
      reqs.push(r);
      r.on("error", () => {});
      r.end();
    });
    const stop = (sid: string) => fetch(`http://127.0.0.1:${at}/nb/t.ipynb/api/session/${sid}/stop`, { method: "POST", headers: { cookie } });
    const a = (await backend("s1")).split(" ");
    const b = (await backend("s2")).split(" ");
    assert.equal(a[0], "native", "the first notebook's session");
    assert.equal(b[0], "native", "a second notebook's session, beside it");
    await stop("s1");
    const c = (await backend("s1")).split(" ");
    assert.equal(c[0], "native", "the session reopened after it ended");
    assert.equal(new Set([a[1], b[1], c[1], String(p.pid)]).size, 4, `each session in a process of its own: ${[a[1], b[1], c[1], p.pid]}`);
  } finally {
    for (const r of reqs) r.destroy();
    p.kill("SIGINT");
    await new Promise((r) => (p.exitCode !== null ? r(null) : p.on("exit", r)));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--jupyter-kernel with an addon: native, and native again in a new process after a restart replaced its Worker", { skip: NATIVE, timeout: 300_000 }, async () => {
  const k = await startKernel([]);
  const backend = async () => {
    const msgs = await k.outputs(BACKEND, 60_000);
    return msgs.filter((m) => m.msg_type === "stream").map((m) => m.content.text).join("").trim().split(" ");
  };
  try {
    const a = await backend();
    assert.equal(a[0], "native", k.out.stderr);
    // (a call that never checks for an interrupt: the kernel ends its Worker and starts another, src/kernel.ts)
    const stuck = k.exec("import re\nre.match('(a+)+$', 'a' * 40 + 'b')");
    await new Promise((r) => setTimeout(r, 500));
    k.interrupt();
    assert.equal((await stuck).status, "error");
    const b = await backend();
    assert.equal(b[0], "native", "the restarted Worker: " + k.out.stderr);
    assert.notEqual(b[1], a[1], "in a new process");
  } finally {
    k.close();
    await k.stop();
  }
});

// A SIGINT to the kernel's process group (a terminal's Ctrl-C, a client's interrupt_mode "signal") reaches the session
// host as well as the kernel: the kernel takes it (the running cell interrupted), the host lives on, the state kept.
test("--jupyter-kernel with an addon: a SIGINT to its process group interrupts the cell and keeps the session, running or idle", { skip: NATIVE, timeout: 300_000 }, async () => {
  const k = await startKernel([], {}, undefined, { detached: true });
  const within = (p: Promise<any>, ms: number) => Promise.race([p, new Promise<any>((r) => setTimeout(() => r({ status: `no reply within ${ms} ms` }), ms))]);
  try {
    assert.equal((await k.exec("retained = 41")).status, "ok", k.out.stderr);
    const sleeping = k.exec("import time\ntime.sleep(30)");
    await new Promise((r) => setTimeout(r, 1000));
    const t = Date.now();
    process.kill(-k.pid, "SIGINT");
    const r = await within(sleeping, 10_000);
    assert.equal(r.ename, "KeyboardInterrupt", JSON.stringify(r));
    assert.ok(Date.now() - t < 1500, "interrupted, not ended and restarted");
    const after = (code: string) => within(k.outputs(code, 10_000), 10_000);
    const text = (msgs: any) => (Array.isArray(msgs) ? msgs.filter((m: any) => m.msg_type === "stream").map((m: any) => m.content.text).join("").trim() : JSON.stringify(msgs));
    assert.equal(text(await after("print(retained + 1)")), "42", k.out.stderr);
    // (idle)
    process.kill(-k.pid, "SIGINT");
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(text(await after("print(retained + 1)")), "42", k.out.stderr);
  } finally {
    k.close();
    await k.stop();
  }
});
