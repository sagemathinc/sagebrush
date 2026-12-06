#!/usr/bin/env node
// K, the startup envelope (design N1 r3, "K: the startup envelope", agreed with the remote host): the memory an
// engine process needs to start one session and run one cell, measured, for the host's admission.
//
//   node scripts/startup-envelope.mjs --entry <python|sage|magma|matlab> --backend <native|wasm> [--runs 5] [--root web/dist]
//
// Each run spawns the engine (app/engine/main.mjs --stdio) in its own process group, sends the hello, opens a
// session with the default limits, runs one `1+1` cell in the entry's mode and waits for its done.  Throughout, every process in the group
// is polled for its peak resident set (Linux: VmHWM); the run's figure is the sum of those peaks.  K is the largest
// of the runs (quiet runs, one after another; no margin added).  Only resident memory counts; each process's last
// VmRSS is printed beside it as a diagnostic.  The host's own buffers aren't in K: the host reserves them separately.
// The native backend takes SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 from the environment and forces
// SAGEBRUSH_ENGINE=native, so a native figure is never a wasm one; the wasm backend forces SAGEBRUSH_ENGINE=wasm.
// Prints one JSON line: {entry, backend, platform, runs: [bytes...], K: bytes}.  Linux only for now (N1:
// linux-x64-gnu; the other platforms come with N2).
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encode, decode, frame, frameReader } from "../app/engine/frames.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENTRIES = { python: {}, sage: { sage: true }, magma: { magma: true }, matlab: { matlab: true } };
const CELL = { python: "1+1", sage: "1+1", magma: "1+1;", matlab: "1+1" };
const POLL_MS = 10;
const RUN_DEADLINE_MS = 120_000;

function args(argv) {
  const o = { entry: "", backend: "", runs: 5, root: join(ROOT, "web", "dist") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--entry") o.entry = argv[++i] ?? "";
    else if (a === "--backend") o.backend = argv[++i] ?? "";
    else if (a === "--runs") o.runs = Number(argv[++i]);
    else if (a === "--root") o.root = resolve(argv[++i] ?? "");
    else throw new Error(`unknown argument ${a}`);
  }
  if (!(o.entry in ENTRIES)) throw new Error("--entry must be python, sage, magma or matlab");
  if (o.backend !== "native" && o.backend !== "wasm") throw new Error("--backend must be native or wasm");
  if (!Number.isInteger(o.runs) || o.runs < 1 || o.runs > 50) throw new Error("--runs must be 1 to 50");
  return o;
}

/** The processes of process group `pgid` now: their pids (Linux /proc). */
function groupPids(pgid) {
  const out = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      // (the fields after the command's closing parenthesis: state, ppid, pgrp, ...)
      const s = readFileSync(`/proc/${d}/stat`, "utf8");
      const f = s.slice(s.lastIndexOf(")") + 2).split(" ");
      if (Number(f[2]) === pgid) out.push(Number(d));
    } catch {}
  }
  return out;
}

/** A process's VmHWM and VmRSS, in bytes, or null once it is gone. */
function memoryOf(pid) {
  try {
    const s = readFileSync(`/proc/${pid}/status`, "utf8");
    const kb = (k) => Number((s.match(new RegExp(`^${k}:\\s+(\\d+) kB`, "m")) ?? [])[1] ?? NaN) * 1024;
    return { hwm: kb("VmHWM"), rss: kb("VmRSS") };
  } catch {
    return null;
  }
}

/** One run: the sum of the group's processes' peaks, from spawn to the cell's done. */
async function once(o) {
  const env = { ...process.env, SAGEBRUSH_ENGINE: o.backend };
  if (o.backend === "wasm") {
    delete env.SAGEBRUSH_ADDON;
    delete env.SAGEBRUSH_ADDON_SHA256;
  } else if (!env.SAGEBRUSH_ADDON || !env.SAGEBRUSH_ADDON_SHA256) {
    throw new Error("--backend native needs SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256");
  }
  const child = spawn(process.execPath, [join(ROOT, "app", "engine", "main.mjs"), "--stdio", "--root", o.root], { env, detached: true, stdio: ["pipe", "pipe", "inherit"] });
  const peaks = new Map(); // pid -> {hwm, rss}
  let measured = null; // (the peaks when the cell was done: the backend check after it isn't measured)
  const poll = () => {
    for (const pid of groupPids(child.pid)) {
      const m = memoryOf(pid);
      if (m && Number.isFinite(m.hwm)) peaks.set(pid, { hwm: Math.max(m.hwm, peaks.get(pid)?.hwm ?? 0), rss: m.rss });
    }
  };
  const timer = setInterval(poll, POLL_MS);
  const waiting = [];
  const taps = []; // (every message, as it comes)
  const reader = frameReader((x) => {
    const m = decode(x);
    for (const f of taps) f(m);
    for (const w of waiting.slice()) if (w.test(m)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(m); }
  });
  child.stdout.on("data", (d) => reader.push(d));
  const until = (test, what) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`no ${what} within ${RUN_DEADLINE_MS} ms`)), RUN_DEADLINE_MS);
    waiting.push({ test, resolve: (m) => (clearTimeout(t), res(m)) });
  });
  const send = (m) => child.stdin.write(frame(encode(m)));
  try {
    send({ hello: { protocol: { min: 1, max: 1 }, client: "startup-envelope", want: [] } });
    await until((m) => m.hello || m.incompatible, "hello");
    send({ open: "k" });
    // (the session's limits first, the defaults, as the page sends them: the worker runs nothing before its init)
    send({ to: "k", m: { init: { limits: null } } });
    send({ to: "k", m: { id: 1, code: CELL[o.entry], ...ENTRIES[o.entry] } });
    const end = await until((m) => (m.from === "k" && m.m?.id === 1 && (m.m.done || m.m.skipped)) || m.error === "k" || m.closed === "k" || m.protocolError, "the cell's done");
    if (!end.m?.done || end.m.error) throw new Error(`the cell didn't run: ${JSON.stringify(end).slice(0, 300)}`);
    poll();
    measured = new Map(peaks);
    // (after the measurement: the backend this session ran, asked of the session itself, must be the one asked for)
    let said = "";
    taps.push((m) => { if (m.from === "k" && m.m?.id === 2 && typeof m.m.stream === "string") said += String(m.m.text ?? ""); });
    send({ to: "k", m: { id: 2, code: "import sagebrush\nprint(sagebrush.engine_info()['backend'])" } });
    await until((m) => m.from === "k" && m.m?.id === 2 && (m.m.done || m.m.skipped), "the backend check");
    if (said.trim() !== o.backend) throw new Error(`the session ran on ${JSON.stringify(said.trim())}, not ${o.backend}`);
  } finally {
    clearInterval(timer);
    child.stdin.end();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
  }
  if (!measured) throw new Error("the run wasn't measured");
  let sum = 0;
  for (const [pid, p] of measured) {
    sum += p.hwm;
    process.stderr.write(`  pid ${pid}: VmHWM ${(p.hwm / 2 ** 20).toFixed(1)} MiB (last VmRSS ${(p.rss / 2 ** 20).toFixed(1)} MiB)\n`);
  }
  if (sum === 0) throw new Error("no process of the engine's group was measured");
  return sum;
}

const o = args(process.argv.slice(2));
if (process.platform !== "linux") throw new Error("the startup envelope is measured on Linux only (N1: linux-x64-gnu)");
const runs = [];
for (let i = 0; i < o.runs; i++) {
  runs.push(await once(o));
  process.stderr.write(`run ${i + 1}: ${(runs[i] / 2 ** 20).toFixed(1)} MiB\n`);
}
const platform = `linux-${process.arch === "x64" ? "x64" : process.arch}-gnu`;
console.log(JSON.stringify({ entry: o.entry, backend: o.backend, platform, runs, K: Math.max(...runs) }));
