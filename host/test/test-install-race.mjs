// ci: checks.1 order=75 runner=bun
// The check of a host's folder (src/release/own.ts folderProblem) while another install is at work in it: an install asks
// it before it has the lock, so what it lists may be gone, renamed or added to by the time it's looked at. A thread writes
// what an install writes, in its order, into one new folder after another; the check asked meanwhile never refuses one.
//   bun host/test/test-install-race.mjs
import { linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { folderProblem, lockText } from "../src/release/own.ts";

const V = "0.1.2", hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
if (!isMainThread) {
  const { top, rounds, at } = workerData, stage = (d, n, text) => { const t = join(d, `.${n}.${hex(6)}.tmp`); writeFileSync(t, text); return () => renameSync(t, join(d, n)); };
  for (let i = 0; i < rounds; i++) {
    const d = join(top, String(i)), state = join(d, "state"), v = join(d, "versions", V), lock = join(state, "install.lock");
    // (the other thread is at this folder already)
    while (Atomics.load(at, 0) < i) Atomics.wait(at, 0, Atomics.load(at, 0), 5);
    // (three that want the lock: a name of its own each, linked into place or not, and away)
    mkdirSync(state, { recursive: true });
    for (let k = 0; k < 3; k++) { const t = `${lock}.tmp-${hex(4)}`; writeFileSync(t, lockText(7)); try { linkSync(t, lock); } catch {} unlinkSync(t); }
    mkdirSync(v, { recursive: true });
    const part = join(v, `sagebrush-host.part-${hex(4)}`); writeFileSync(part, "x"); renameSync(part, join(v, "sagebrush-host"));
    const staged = [stage(state, "relay-token", "x"), stage(d, "config.json", "{}")];
    mkdirSync(join(d, "logs")); for (const commit of staged) commit();
    mkdirSync(join(d, "bin"));
    const l = join(d, "bin", "current"), t = `${l}.tmp-${hex(4)}`; symlinkSync(join("..", "versions", V, "sagebrush-host"), t); renameSync(t, l);
    unlinkSync(lock);
    Atomics.store(at, 1, i + 1);
  }
} else {
  const top = mkdtempSync(join(tmpdir(), "sbrace-")), rounds = 1500, at = new Int32Array(new SharedArrayBuffer(8)), refused = new Map();
  let fails = 0, checks = 0, asked = 0;
  const ok = (c, what, d) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 900) : ""}`); };
  const w = new Worker(new URL(import.meta.url), { workerData: { top, rounds, at } }), ended = new Promise((r, no) => { w.on("exit", r); w.on("error", no); });
  try {
    for (let i = 0; i < rounds; i++) {
      const d = join(top, String(i));
      Atomics.store(at, 0, i); Atomics.notify(at, 0);
      const until = Date.now() + 20_000;
      do { const why = folderProblem(d, d, "/nobody/home"); asked++; if (why) { const k = why.replace(d, "<folder>").replace(/[0-9a-f]{8}/g, "…"); refused.set(k, (refused.get(k) ?? 0) + 1); } if (Date.now() > until) throw new Error("the other thread is stuck"); } while (Atomics.load(at, 1) <= i);
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    await ended;
    ok(asked > rounds * 2, `asked ${asked} times while ${rounds} installs were at work`, asked);
    ok(refused.size === 0, "never refused: what another install was just writing isn't anyone else's", [...refused]);
    // (what is someone's stays so)
    for (const [n, f] of [["a file", "notes.txt"], ["one in state", "state/notes.txt"], ["one beside the executable", `versions/${V}/notes.txt`], ["one in logs", "logs/notes.txt"], ["another program's lock", "state/install.lock"]]) {
      const d = join(top, `own-${n}`), v = join(d, "versions", V);
      for (const x of [v, join(d, "state"), join(d, "logs")]) mkdirSync(x, { recursive: true });
      writeFileSync(join(v, "sagebrush-host"), "x");
      const before = folderProblem(d, d, "/nobody/home"); writeFileSync(join(d, f), "mine");
      ok(before === null && /isn't empty, and isn't a sagebrush-host's folder/.test(folderProblem(d, d, "/nobody/home") ?? ""), `…and a folder with ${n} of someone's in it is still refused`, before);
    }
  } finally { w.terminate(); rmSync(top, { recursive: true, force: true }); }
  console.log(`install race: ${fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`}`);
  process.exit(fails ? 1 : 0);
}
