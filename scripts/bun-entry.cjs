// The entry of the executable that Bun makes (scripts/build-cli.mjs --bun): what has to be so before the launcher
// (packages/sagebrush/bin/sagebrush.cjs) runs, then the launcher.
//
// JavaScriptCore reuses the frame of a function whose last act is a call. A Python function would then vanish from its
// traceback, and one that calls itself without end would never raise RecursionError. The engine takes the setting only
// from the environment, as the process starts: so this one starts itself again in place (same process id, terminal,
// descriptors), before anything else of the program is loaded. Its workers have the setting from it.
const { isMainThread } = require("node:worker_threads");
const KEY = "BUN_JSC_useTailCalls", OUTER = "SAGEBRUSH_OUTER_PROCESS";
/** The restart where this process was given descriptors past the first three (a host's socket, a pipe of a shell's): Bun closes
 *  those as it starts a program in its place, so the system is asked itself. Returns where there are none, or it can't. */
function keepDescriptors(args, env) {
  const fs = require("node:fs"), given = [];
  try {
    // (Bun's own have no kind that fstat names)
    for (const f of fs.readdirSync("/dev/fd")) if (+f > 2) try {
      const st = fs.fstatSync(+f);
      if (st.isFile() || st.isFIFO() || st.isSocket() || st.isCharacterDevice()) given.push(+f);
    } catch {}
    if (!given.length) return;
    const { dlopen, ptr } = require("bun:ffi");
    const { symbols: c } = dlopen(process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6", {
      dup2: { args: ["i32", "i32"], returns: "i32" }, dup: { args: ["i32"], returns: "i32" }, close: { args: ["i32"], returns: "i32" },
      execve: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
    });
    // (a duplicate doesn't close as a program starts: made under another number, and under its own again)
    for (const f of given) { const other = c.dup(f); if (other >= 0) { c.dup2(other, f); c.close(other); } }
    const held = [], text = (s) => (held.push(Buffer.from(s + "\0")), ptr(held.at(-1)));
    const list = (l) => { const a = new BigUint64Array(l.length + 1); l.forEach((s, i) => { a[i] = BigInt(text(s)); }); held.push(a); return ptr(a); };
    c.execve(text(args[0]), list(args), list(Object.entries(env).map(([k, v]) => `${k}=${v}`)));
  } catch {}
}
/** Windows: the system's own calls about a process, by a handle on it. */
const system = () => require("bun:ffi").dlopen("kernel32.dll", {
  OpenProcess: { args: ["u32", "i32", "u32"], returns: "ptr" }, WaitForSingleObject: { args: ["ptr", "u32"], returns: "u32" },
  GetProcessTimes: { args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "i32" },
}).symbols;
const open = (k, pid) => k.OpenProcess(0x100000 | 0x1000 /* SYNCHRONIZE, QUERY_LIMITED_INFORMATION */, 0, pid);
/** when the process of a handle began, in the system's own count; null: it can't be said */
function begun(k, handle) {
  const t = Array.from({ length: 4 }, () => new BigUint64Array(1));
  return handle && k.GetProcessTimes(handle, ...t) ? String(t[0][0]) : null;
}
/** Windows: end this process once the one that started it has ended: `outer` is its number and when it began. It is opened
 *  at once, and signalled only when it is over; one that can't be opened, or that began at another time, isn't it: it is
 *  over already. (A time that can't be read says nothing: the one that was opened is watched.) Where the system can't be
 *  asked, this one goes on. */
function endWith(outer) {
  const end = () => process.kill(process.pid, "SIGKILL");
  let k, handle, timer;
  const look = () => {
    let said;
    try { said = k.WaitForSingleObject(handle, 0); } catch (e) { process.stderr.write(`sagebrush: it can't be seen whether the process that started this one ends (${e.message})\n`); }
    if (said === 0 /* WAIT_OBJECT_0 */) end();
    if (said !== 0x102 /* WAIT_TIMEOUT */) clearInterval(timer);
  };
  try {
    const [pid, time] = outer.split(":");
    k = system();
    handle = open(k, +pid);
    if (!handle) return end();
    let its = null;
    try { its = begun(k, handle); } catch {}
    if (its !== null && its !== time) return end();
  } catch { return; }
  timer = setInterval(look, 500);
  timer.unref();
  look();
}
/** The first three descriptors that this process was started without: the null device takes their numbers, as with Node, so
 *  that no file opened later does. The result: those it couldn't give one to. */
function holdThree() {
  const fs = require("node:fs"), none = [];
  // (a look can fail once for another reason: it isn't there where a second one fails too)
  const there = (fd) => { try { fs.fstatSync(fd); return true; } catch { return false; } };
  for (const fd of [0, 1, 2]) if (!there(fd) && !there(fd)) {
    let got = -1;
    try { got = fs.openSync(require("node:os").devNull, "r+"); } catch {}
    if (got === fd) continue;
    none.push(fd);
    if (got >= 0) fs.closeSync(got);
  }
  return none;
}
/** Output to a pipe or a file is written before `write` returns, as Node does: Bun writes to a pipe later, and what a slow
 *  reader hasn't taken yet as the program ends would be lost. (A terminal's streams stay Bun's.) */
function writeAtOnce(name, fd, none) {
  const fs = require("node:fs"), { Writable } = require("node:stream");
  if (require("node:tty").isatty(fd)) return;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  let made;
  Object.defineProperty(process, name, { configurable: true, enumerable: true, get: () => {
    if (made) return made;
    made = new Writable({
      decodeStrings: true, emitClose: false,
      write(b, _, done) {
        if (none.includes(fd)) return done();
        for (let at = 0; at < b.length; ) try { at += fs.writeSync(fd, b, at); } catch (e) {
          // (a pipe that doesn't block, and is full)
          if (e.code !== "EAGAIN") return done(e);
          Atomics.wait(wait, 0, 0, 2);
        }
        done();
      },
      // (as Node's: never closed by the program)
      destroy(e, done) { done(e); },
    });
    return Object.assign(made, { fd, _type: "pipe", _isStdio: true, destroySoon: made.destroy });
  } });
}
if (isMainThread) {
  const none = holdThree();
  if (process.env[KEY] !== "0") {
    const env = { ...process.env, [KEY]: "0" }, args = process.argv.slice(2);
    if (process.platform !== "win32") {
      keepDescriptors([process.execPath, ...args], env);
      process.execve(process.execPath, [process.execPath, ...args], env);
    }
    // (Windows has no such call: the program runs as a child, with this one's terminal, and this one ends as it does)
    process.on("SIGINT", () => {});
    // (its number may be another's once it is over: when it began says which process is meant)
    delete env[OUTER];
    try { const k = system(), time = begun(k, open(k, process.pid)); if (time) env[OUTER] = `${process.pid}:${time}`; } catch {}
    const r = require("node:child_process").spawnSync(process.execPath, args, { env, stdio: "inherit" });
    process.exit(r.status ?? 1);
  }
  // (not for what the program starts)
  delete process.env[KEY];
  // (the child of the start above ends with it: Windows takes no child along when a program is ended from outside)
  const outer = process.env[OUTER];
  delete process.env[OUTER];
  if (process.platform === "win32" && outer) endWith(outer);
  writeAtOnce("stdout", 1, none);
  writeAtOnce("stderr", 2, none);
}
//PARTS
require("./sagebrush.cjs");
