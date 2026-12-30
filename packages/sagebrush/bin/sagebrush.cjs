#!/usr/bin/env node
// The launcher (also build/cli/pyjs): Node's compile cache on (faster starts
// after the first), then the bundle.
//
// A program (a file, -c, -m, or a program on stdin) runs in a worker
// thread, so that Ctrl-C raises KeyboardInterrupt in it as in CPython: a
// signal handler runs only when its thread is idle, and the program keeps
// its own thread busy, so this thread, which stays idle, takes SIGINT and
// sets the interrupt flag the compiled code polls (the runtime's INTR, in
// shared memory). A second Ctrl-C within 2 s, while the first is still
// unseen (a call that does not poll), ends the process as SIGINT's default
// action would. An uncaught KeyboardInterrupt ends it the same way after the
// traceback, so the shell sees 130, as CPython's does. This thread never
// loads the bundle then: only the worker does, once. Everything else (the
// interactive prompt, the notebook, the Jupyter kernel, board, --help) runs
// here as before; so does a program when SAGEBRUSH_NO_WORKER is set.
// Linux kernels with a small user virtual-address range (including browser
// Linux guests and 39-bit arm64 kernels) cannot reserve V8's roughly 10 GiB
// guard region for each wasm memory. This is not a JS heap/RAM limit. A low
// highest mapping is a conservative compatibility hint, not a measurement of
// free RAM: use inline wasm bounds checks there, before loading any engine.
// Keep the flag in NODE_OPTIONS so later Node subprocesses inherit it too.
function smallLinuxAddressSpace() {
  if (process.platform !== "linux") return false;
  try {
    let top = 0n;
    for (const line of require("node:fs").readFileSync("/proc/self/maps", "utf8").trim().split("\n")) {
      const match = /^[0-9a-f]+-([0-9a-f]+)\s/i.exec(line);
      if (!match) return false; // unknown format: do not infer a small range
      const end = BigInt("0x" + match[1]);
      if (end > top) top = end;
    }
    return top > 0n && top < 2n ** 40n;
  } catch {
    return false; // /proc may be absent or unreadable
  }
}
const trapFlag = "--disable-wasm-trap-handler";
if (require("node:worker_threads").isMainThread && !process.versions.bun && !process.versions.deno &&
    process.allowedNodeEnvironmentFlags?.has(trapFlag) &&
    !process.execArgv.includes(trapFlag) &&
    !String(process.env.NODE_OPTIONS || "").split(/\s+/).includes(trapFlag) && smallLinuxAddressSpace()) {
  const env = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, trapFlag].filter(Boolean).join(" ") };
  const args = [process.execPath, ...process.execArgv, ...process.argv.slice(1)];
  // execve preserves the PID, terminal, descriptors and signal semantics.
  // Older Node 22 releases lack it; their synchronous wrapper never loads
  // the bundle or retries a program and preserves the child's exit status.
  if (typeof process.execve === "function") process.execve(process.execPath, args, env);
  // (the fallback keeps the descriptor of `sagebrush [--limits FILE] --gateway-fd N`, as execve would: "inherit"
  //  alone passes only 0-2.  Only as the command, where the CLI reads it, after the one --limits FILE it takes out
  //  first (src/limits.ts takeLimitsOption): anywhere else it is a program's argument)
  let stdio = "inherit";
  const a = process.argv.slice(2);
  const c = a[0] === "--limits" && a.length > 1 ? 2 : 0;
  const fd = a[c] === "--gateway-fd" && /^\d{1,5}$/.test(a[c + 1] ?? "") ? Number(a[c + 1]) : NaN;
  // (only an fd open here: a closed one would fail the restart itself with EBADF, hiding the CLI's own words about
  //  it, or about a missing --limits file; the CLI, restarted without it, says which)
  let open = false;
  try { require("node:fs").fstatSync(fd); open = true; } catch {}
  if (fd >= 3 && fd <= 65535 && open) stdio = [...["inherit", "inherit", "inherit"], ...Array(fd - 3).fill("ignore"), fd];
  const child = require("node:child_process").spawnSync(process.execPath, args.slice(1), { env, stdio });
  if (child.error) {
    process.stderr.write(`sagebrush: cannot restart Node with ${trapFlag}: ${child.error.message}\n`);
    process.exit(1);
  }
  if (child.signal) process.kill(process.pid, child.signal);
  process.exit(child.status ?? 1);
}
// (not in the executable: it is compiled already, and the cache would be a folder left in the temporary one)
if (globalThis.__SAGEBRUSH_PARTS__ === undefined) try {
  require("node:module").enableCompileCache?.();
} catch {}
// The native engine, where its platform package is installed and the system qualifies (bin/native-choice.cjs): the
// runtime's verified loader takes the path and the sha256 from here; the worker inherits them with process.env.
if (require("node:worker_threads").isMainThread) {
  try {
    const { nativeChoice, realIo } = require("./native-choice.cjs");
    const { env } = nativeChoice(realIo());
    Object.assign(process.env, env);
    // (chosen here, so that a kernel that starts this file again chooses anew: src/kernel.ts installKernel)
    globalThis.__SAGEBRUSH_ADDON_CHOSEN__ = !!env.SAGEBRUSH_ADDON;
  } catch {} // (a launcher without it, or an unreadable pin: the runtime says that there is no native engine)
}
const { join } = require("node:path");
const { existsSync, openSync, readSync, closeSync } = require("node:fs");
// (in the executable, its entry says where: scripts/bun-parts.cjs)
const parts = globalThis.__SAGEBRUSH_PARTS__;
const bundle = parts ? join(parts, "pyjs.js") : [join(__dirname, "..", "dist", "sagebrush.cjs"), join(__dirname, "pyjs.cjs")].find((f) => existsSync(f));
const argv = process.argv.slice(2);

// `sagebrush host ...`: the agent host, a program of its own (sagebrush-host: host/ in the repository), found beside
// this one, on the PATH, or where its installer put it (~/.sagebrush-host/bin/current, or SB_HOST_DIR's), and run with
// the rest of the arguments; only a file that can run counts. As in Python, a file named host in this folder is still a
// program to run (sagebrush host runs it); a folder named host isn't.
const isFile = (f) => { try { return require("node:fs").statSync(f).isFile(); } catch { return false; } };
if (argv[0] === "host" && !isFile("host")) {
  const { dirname, delimiter } = require("node:path");
  const fs = require("node:fs");
  const exe = process.platform === "win32" ? "sagebrush-host.exe" : "sagebrush-host";
  const runnable = (f) => { try { if (!fs.statSync(f).isFile()) return false; if (process.platform !== "win32") fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; } };
  const dirs = [dirname(process.execPath), __dirname, ...(process.env.PATH ?? "").split(delimiter).filter(Boolean)];
  const installed = join(process.env.SB_HOST_DIR || join(require("node:os").homedir(), ".sagebrush-host"), "bin", "current");
  const found = [...dirs.map((d) => join(d, exe)), installed].find(runnable);
  if (!found) refuse("no sagebrush-host here: install the agent host (see https://sagebrush.space/agents/), then run sagebrush host again");
  const r = require("node:child_process").spawnSync(found, argv.slice(1), { stdio: "inherit" });
  process.exit(r.status ?? (r.signal ? 128 + (require("node:os").constants.signals[r.signal] ?? 0) : 1));
}

// The engine's limits (src/limits.ts has the same rules, for the bundle run
// directly): --limits FILE among the interpreter's own options (taken out of
// the arguments; after -c, -m, -, a script, a subcommand or --, it is the
// program's), else SAGEBRUSH_LIMITS=FILE; the file read here with a bounded
// read of at most 4097 bytes, a failure ending the run with status 2.  The
// text then goes to the program's worker (workerData) or to the bundle loaded
// here (a global, never an environment value a child would inherit), whose
// runtime validates it (lib/_limits.py) before its first statement.
const LIMITS_MAX = 4096;
const oneLine = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"));
function refuse(msg) {
  process.stderr.write(`sagebrush: ${msg}\n`);
  process.exit(2);
}
function limitsFile() {
  let file = null;
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--limits") {
      if (i + 1 >= argv.length) refuse("--limits takes a file");
      if (file !== null) refuse("--limits is given more than once");
      file = argv[i + 1];
      argv.splice(i, 2);
      i--;
      continue;
    }
    if (x === "--figures" || x === "--pkgset") {
      i++;
      continue;
    }
    if (x === "--" || x === "-c" || x === "-m" || x === "-" || !x.startsWith("-")) break;
  }
  if (file !== null) return file;
  try {
    return process.env.SAGEBRUSH_LIMITS || null;
  } catch {
    return null; // (a Deno without --allow-env)
  }
}
const WHY = { ENOENT: "No such file or directory", EACCES: "Permission denied", EISDIR: "Is a directory", ENOTDIR: "Not a directory", ELOOP: "Too many levels of symbolic links" };
function readLimits(path) {
  const name = oneLine(path), buf = Buffer.alloc(LIMITS_MAX + 1);
  let n = 0;
  try {
    const fd = openSync(path, "r");
    try {
      for (let k; n < buf.length && (k = readSync(fd, buf, n, buf.length - n, null)) > 0; ) n += k;
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    refuse(`limits: cannot read ${name}: ${WHY[e && e.code] || oneLine((e && (e.code || e.message)) || e)}`);
  }
  if (n > LIMITS_MAX) refuse(`limits: ${name} is larger than ${LIMITS_MAX} bytes`);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf.subarray(0, n));
  } catch {
    refuse(`limits: ${name} is not JSON: it is not UTF-8`);
  }
  return { text, name };
}
// (only on the main thread: the bundle's own workers start this file too,
// #88, and take their limits from their workerData, never from a file again)
const mainThread = require("node:worker_threads").isMainThread;
// (nor in a local gateway's native session host, src/local-gateway.ts processPort: its limits are the parent's
// first message, never a file read here)
let sessionHost = false;
try {
  sessionHost = !!process.env.SAGEBRUSH_SESSION_HOST && typeof process.send === "function";
} catch {} // (a Deno without --allow-env)
const limitsPath = mainThread && !sessionHost ? limitsFile() : null;
const limits = limitsPath === null ? null : readLimits(limitsPath);

// Whether the arguments run a program, by the rules of src/cli.ts's main().
// Never in a worker thread: the bundle's own workers (board check's and board
// try's interpreter, the notebook's sessions, the Jupyter kernel's) start this
// file, require.main's, and are told what to do by their workerData, not by
// arguments, which a worker has none of (its stdin not a terminal either, so
// it would otherwise start a program on stdin in a worker of its own).
function runsProgram(a) {
  if (!require("node:worker_threads").isMainThread) return false;
  try {
    if (process.env.SAGEBRUSH_NO_WORKER) return false;
    // (a local gateway's native session host, src/local-gateway.ts processPort: no arguments, the bundle's own)
    if (process.env.SAGEBRUSH_SESSION_HOST && typeof process.send === "function") return false;
  } catch {} // (a Deno without --allow-env)
  const first = a[0];
  if (["board", "notebook", "--notebook", "--jupyter-kernel", "--install-jupyter-kernel", "--uninstall-jupyter-kernel", "--gateway-fd"].includes(first)) return false;
  if (first === "--search" || first === "search") return true;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === "-i" || x === "--emit" || x === "-V" || x === "--version" || x === "--engines" || x === "--licenses" || x === "-h" || x === "--help") return false;
    if (x === "--figures") {
      i++;
      continue;
    }
    if (x === "-c" || x === "-m" || x === "-" || !x.startsWith("-")) return true;
  }
  // (options only: the prompt on a terminal, else a program on stdin)
  return !process.stdin.isTTY;
}

if (!runsProgram(argv)) {
  // (the arguments without --limits FILE, for the bundle's main())
  if (mainThread) {
    process.argv.splice(2, process.argv.length - 2, ...argv);
    globalThis.__SAGEBRUSH_LIMITS__ = limits;
  }
  require(bundle);
} else {
  const { Worker } = require("node:worker_threads");
  let intr = null, last = 0, interrupted = false;
  const die = () => {
    process.removeAllListeners("SIGINT");
    process.kill(process.pid, "SIGINT");
  };
  process.on("SIGINT", () => {
    const now = Date.now();
    // (before the worker has handed over its flag, or a second Ctrl-C the
    // program has not seen yet: SIGINT's default action)
    if (intr === null || ((Atomics.load(intr, 0) & 1) !== 0 && now - last < 2000)) return die();
    last = now;
    Atomics.or(intr, 0, 1); // (bit 0, Ctrl-C: the word's other bits left, src/runtime/interrupt.ts)
    Atomics.notify(intr, 0); // (a time.sleep waits on the flag)
    // (…and the native engine's current call ends: its control words, src/runtime/interrupt.ts stopNativeRun)
    if (intr.buffer.byteLength >= 24) {
      const c = new Uint32Array(intr.buffer, 8, 4);
      const was = Atomics.load(c, 1);
      if (Atomics.load(c, 0) === 1) Atomics.compareExchange(c, 1, was, Atomics.load(c, 2));
    }
  });
  // (the worker turns on the compile cache before it loads the bundle, as
  // this thread does: a Worker started on the file itself compiles it anew
  // every time, about 160 ms)
  const boot = `${globalThis.__SAGEBRUSH_PARTS__ === undefined ? "" : "if (0) "}try { require("node:module").enableCompileCache?.(); } catch {}\nrequire(${JSON.stringify(bundle)});`;
  // (stdout and stderr: true, so that this thread never opens its own
  // process.stdout, which would make the shared descriptor non-blocking: the
  // worker writes to fds 1 and 2 itself, cliWorker in src/cli.ts)
  // (entry: the bundle's path, for the CLI to find the files beside it and to start itself again, `sagebrush latex`:
  // in this worker, its main module and process.argv are not the bundle's)
  // (the program's heap: all of the computer's memory, the person's own computer with no cap of ours, the operating
  // system the limit; on Node, as Bun and Deno take no resourceLimits; and not where the person set
  // --max-old-space-size, which the worker then takes as Node gives it)
  const heapFlag = [...process.execArgv, ...String(process.env.NODE_OPTIONS ?? "").split(/\s+/)].some((a) => /^--max[-_](old[-_]space|heap)[-_]size/.test(a));
  const onNode = !!process.versions.node && !process.versions.bun && !process.versions.deno;
  // (the computer's memory as this process may have it: a container's limit (constrainedMemory) where there is one, and
  // never past it; at least 1 GiB where there is none; as app/engine/serve.mjs defaultHeapMb)
  const total = require("node:os").totalmem(), cap = Number(process.constrainedMemory?.() || 0);
  const mine = Math.floor((cap > 0 ? Math.min(total, cap) : total) / 2 ** 20);
  const heap = onNode && !heapFlag ? { resourceLimits: { maxOldGenerationSizeMb: cap > 0 ? Math.max(1, mine) : Math.max(1024, mine) } } : {};
  const worker = new Worker(boot, { eval: true, stdout: true, stderr: true, workerData: { sagebrushCli: { argv, limits, entry: bundle } }, ...heap });
  worker.on("message", (m) => {
    if (m && m.interrupt) intr = new Int32Array(m.interrupt);
    if (m && m.keyboardInterrupt) interrupted = true;
  });
  worker.on("error", (e) => {
    process.stderr.write(`sagebrush: ${(e && e.stack) || e}\n`);
    process.exitCode = 1;
  });
  worker.on("exit", (code) => {
    if (interrupted) return die();
    if (!process.exitCode) process.exitCode = code;
  });
}
