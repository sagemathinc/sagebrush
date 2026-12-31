// ci: checks.1 order=75 runner=bun
// Several installs at once on a new folder (src/release/service.ts folderRefusal): an install asks whether the folder can
// be a host's before it has the lock, so another may be writing in it. A thread installs into one new folder after
// another, under the real lock, with the real writer, in an install's order and with its work folder inside; whoever asks
// meanwhile is never refused. What is someone else's still is, and soon.
//   bun host/test/test-install-race.mjs
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { folderProblem, lockText, ownEntries } from "../src/release/own.ts";
import { folderRefusal, locked } from "../src/release/service.ts";
import { writeFileAtomic } from "../src/state-file.ts";

const V = "0.1.2", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!isMainThread) {
  const { top, rounds, at } = workerData;
  // (as service.ts stages a file: a temporary one beside it, itself written through another, then renamed over it)
  const stage = (d, n) => { const t = join(d, `.${n}.0123456789ab.tmp`); writeFileAtomic(t, "{}"); return () => renameSync(t, join(d, n)); };
  for (let i = 0; i < rounds; i++) {
    while (Atomics.load(at, 0) < i) await sleep(1);
    const d = join(top, String(i)), v = join(d, "versions", V);
    await locked(d, async () => {
      mkdirSync(join(d, "work"));
      mkdirSync(v, { recursive: true }); writeFileSync(join(v, "sagebrush-host.part-01234567"), "x"); renameSync(join(v, "sagebrush-host.part-01234567"), join(v, "sagebrush-host"));
      const staged = [stage(join(d, "state"), "relay-token"), stage(d, "config.json")];
      await sleep(i % 3);
      mkdirSync(join(d, "logs")); for (const commit of staged) commit();
      mkdirSync(join(d, "bin")); symlinkSync(join("..", "versions", V, "sagebrush-host"), join(d, "bin", "current.tmp-0123")); renameSync(join(d, "bin", "current.tmp-0123"), join(d, "bin", "current"));
    });
    Atomics.store(at, 1, i + 1);
  }
  process.exit(0);
}
const top = mkdtempSync(join(tmpdir(), "sbrace-")), rounds = 200, at = new Int32Array(new SharedArrayBuffer(8)), refused = new Map();
let fails = 0, checks = 0, asked = 0, half = 0;
const ok = (c, what, d) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 900) : ""}`); };
const w = new Worker(new URL(import.meta.url), { workerData: { top, rounds, at } }), ended = new Promise((r, no) => { w.on("exit", r); w.on("error", no); });
ended.catch(() => {});
try {
  for (let i = 0; i < rounds; i++) {
    const d = join(top, String(i)), all = [], from = Date.now();
    Atomics.store(at, 0, i);
    while (Atomics.load(at, 1) <= i) {
      if (folderProblem(d, d)) half++;
      if (all.length < 8) all.push(folderRefusal(d, 30_000, 5));
      if (Date.now() - from > 20_000) throw new Error("the other thread is stuck");
      await new Promise((r) => setImmediate(r));
    }
    for (const why of await Promise.all(all)) { asked++; if (why) { const k = why.replaceAll(d, "<folder>"); refused.set(k, (refused.get(k) ?? 0) + 1); } }
  }
  await ended;
  ok(half > 20, `what an install has half done was met ${half} times (it isn't a host's folder yet)`, half);
  ok(asked >= rounds && refused.size === 0, `asked ${asked} times while ${rounds} installs were at work: never refused`, [...refused]);

  // ---- what is someone's
  const latin1 = Buffer.from("636166e92e747874", "hex");
  for (const [what, put] of [["a file", (d) => writeFileSync(join(d, "notes.txt"), "mine")], ["one whose name isn't UTF-8", (d) => writeFileSync(Buffer.concat([Buffer.from(`${d}/`), latin1]), "mine")], ["a file named as a link of an install's", (d) => writeFileSync(join(d, "bin", "current.tmp-12345678"), "mine")], ["another program's lock", (d) => writeFileSync(join(d, "state", "install.lock"), `${process.pid}\n`)], ["a file, and the lock of an install that was killed", (d) => { writeFileSync(join(d, "notes.txt"), "mine"); writeFileSync(join(d, "state", "install.lock"), lockText(4194305)); }]]) {
    const d = mkdtempSync(join(top, "own-")), v = join(d, "versions", V);
    for (const x of [v, join(d, "state"), join(d, "bin")]) mkdirSync(x, { recursive: true });
    writeFileSync(join(v, "sagebrush-host"), "x");
    const before = await folderRefusal(d); put(d);
    const from = Date.now(), why = await folderRefusal(d), took = Date.now() - from;
    ok(before === null && /isn't empty, and isn't a sagebrush-host's folder/.test(why ?? "") && ownEntries(d).other.length > 0 && took < 5000, `a folder with ${what}: refused`, { before, why, took });
  }
  { const d = mkdtempSync(join(top, "busy-")); mkdirSync(join(d, "state")); writeFileSync(join(d, "notes.txt"), "mine"); writeFileSync(join(d, "state", "install.lock"), lockText(process.pid));
    ok(/^another install is running on .* \(process \d+\), and what's there now isn't a sagebrush-host's folder/.test((await folderRefusal(d, 300, 20)) ?? ""), "one with someone's file and an install that doesn't end: refused after the wait, and says why");
    const p = folderRefusal(d, 30_000, 20); await sleep(200); rmSync(join(d, "notes.txt"));
    ok((await p) === null, "…and taken as soon as it can be a host's"); }
  { const d = mkdtempSync(join(top, "gone-")), f = join(d, "notes.txt"); writeFileSync(f, "x"); const p = folderRefusal(d, 30_000, 200); await sleep(50); rmSync(f);
    ok((await p) === null, "one with something that's gone a moment later, and no lock to see: looked at again, and taken"); }
  { const d = join(top, "none"); ok((await folderRefusal(d)) === null && !existsSync(d), "a folder that isn't there yet: fine, and asking doesn't make it"); }
} finally { w.terminate(); rmSync(top, { recursive: true, force: true }); }
console.log(`install race: ${fails ? `${fails} of ${checks} FAILED` : `all ${checks} passed`}`);
process.exit(fails ? 1 : 0);
