// ci: checks.3 order=140
// devtoolsPort's failures say why (web/test-port.mjs; the Chrome-start reds of Nov 3, master c6ac36fb's web-artifacts
// and #579's checks.3): fake Chromes, no browser.  A timeout lists the profile (none, empty, populated); given the
// process, one that exits fails at once with its code and the tail of its stderr, one that can't be started fails at
// once in words, a chatty one's stderr is drained and cut to its last CHROME_STDERR_TAIL bytes, and one that says its
// port still gives it.  Each check against its own fake.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, CHROME_STDERR_TAIL, PROFILE_LIST_MAX, devtoolsPort, freePort, startChrome } from "./test-port.mjs";

const dir = mkdtempSync(join(tmpdir(), "sb-devtools-port-"));
let failed = 0, passed = 0;
const check = (ok, what, detail) => {
  if (ok) passed++;
  else { failed++; console.log(`FAIL ${what}: ${JSON.stringify(detail)}`); }
};
// (a fake Chrome: node running `source`, its profile as argv[2], stderr piped as the shared launchers pipe it)
const fake = (name, source) => {
  const script = join(dir, `${name}.mjs`);
  writeFileSync(script, source);
  const profile = join(dir, `${name}-profile`);
  const child = spawn(process.execPath, [script, profile], { stdio: ["ignore", "ignore", "pipe"] });
  return { child, profile };
};
// (what a fake Chrome says, as Chrome does: it listens on 127.0.0.1, port 0, and then writes that port to `file`;
// for `node -e`, and as ESM for fake())
const listenThenSay = (file, then = "") => `const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { require('node:fs').writeFileSync(${JSON.stringify(file)}, s.address().port + '\\n/devtools/browser/x\\n'); ${then} });`;
const listenThenSayEsm = (then = "") => `import { mkdirSync, writeFileSync } from "node:fs"; import { createServer } from "node:net"; mkdirSync(process.argv[2]); const s = createServer().listen(0, "127.0.0.1", () => { writeFileSync(process.argv[2] + "/DevToolsActivePort", s.address().port + "\\n/devtools/browser/x\\n"); ${then} });`;
/** @param {string} profile */
const said = (profile) => Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
const failure = async (p) => {
  const t = Date.now();
  try {
    return { port: await p, ms: Date.now() - t };
  } catch (e) {
    return { message: String(/** @type {Error} */ (e).message), ms: Date.now() - t };
  }
};

try {
  check(CHROME_START_MS === 60_000, "shared startup default is 60 seconds", CHROME_START_MS);
  // The first child never announces a port. It must be dead before relaunch,
  // and a stale announcement must not satisfy either attempt.
  {
    const profile = join(dir, "retry-profile");
    mkdirSync(profile);
    writeFileSync(join(profile, "DevToolsActivePort"), "12345\n");
    const children = [];
    const launch = () => {
      if (children.length) check(children[0].signalCode === "SIGKILL", "failed child exits before retry", children[0].signalCode);
      const source = children.length === 0 ? 'setInterval(() => {}, 1000)' :
        listenThenSay(join(profile, "DevToolsActivePort"));
      const child = spawn(process.execPath, ["-e", source], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    };
    try {
      const started = await startChrome(profile, launch, 2000);
      check(started.port === said(profile) && started.port !== 12345 && started.child === children[1] && children.length === 2,
        "one timed-out launch retries and ignores the stale port", { port: started.port, attempts: children.length });
    } finally { for (const child of children) child.kill("SIGKILL"); }
  }
  {
    const profile = join(dir, "both-fail-profile");
    mkdirSync(profile);
    const children = [];
    const r = await failure(startChrome(profile, () => {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    }, 100));
    check(children.length === 2 && children.every(c => c.signalCode === "SIGKILL") && /after 2 attempts.*within 0\.1 s/.test(r.message ?? ""),
      "both failures are bounded, diagnosed and killed without a third launch", r);
  }
  // A profile per attempt (profile as a function), a caller's own kill, and both attempts' reasons in the error: two
  // stand-ins that never say a port, each naming its profile on stderr (the notebook scorer's start, the Dec 3 flake)
  {
    const made = [], children = [], killed = [];
    const r = await failure(startChrome((attempt) => { const p = join(dir, `fresh-${attempt}`); mkdirSync(p); made.push(p); return p; }, (profile, attempt) => {
      const child = spawn(process.execPath, ["-e", `process.stderr.write(${JSON.stringify(`[fake ${attempt}] hung in ${profile}\n`)}); setInterval(() => {}, 1000)`], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    }, 1000, { kill: (c) => { killed.push(c.pid); c.kill("SIGKILL"); } }));
    const m = r.message ?? "";
    check(made.length === 2 && made[0] !== made[1], "each attempt is given a profile of its own", made);
    check(killed.length === 2 && killed[0] === children[0].pid && killed[1] === children[1].pid && children.every(c => c.signalCode === "SIGKILL"),
      "each failed attempt is killed by the caller's kill, by its own recorded PID", { killed, pids: children.map(c => c.pid) });
    check(m.includes(`its stderr ends: [fake 2] hung in ${made[1]}`) && m.includes("(attempt 1: devtoolsPort") &&
      m.includes(`its stderr ends: [fake 1] hung in ${made[0]}`) && m.includes(`pid ${children[0].pid} still running at the deadline, killed`),
      "the error carries both attempts' stderr tails and state", r);
  }
  // A failed attempt whose launcher has already exited is still given to the caller's kill (a launcher's helpers can
  // outlive it in its process group), and that kill, a promise, is done before the next attempt starts
  {
    const made = [], children = [], events = [];
    const r = await failure(startChrome((attempt) => { const p = join(dir, `exited-${attempt}`); mkdirSync(p); made.push(p); return p; }, (profile, attempt) => {
      events.push(`launch ${attempt}`);
      const child = spawn(process.execPath, ["-e", `process.stderr.write("[fake ${attempt}] no usable sandbox\\n"); process.exit(7)`], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    }, 5000, { kill: async (c) => { events.push(`kill ${children.indexOf(c) + 1} (exit ${c.exitCode})`); await new Promise((r) => setTimeout(r, 100)); events.push("killed"); } }));
    check(events.join(", ") === "launch 1, kill 1 (exit 7), killed, launch 2, kill 2 (exit 7), killed",
      "an exited launcher is still killed, by the caller's kill, awaited before the retry", events);
    check(/^Chrome startup failed after 2 attempts: Chrome exited \(7\) before saying its DevTools port \(.*exited-2: the profile is empty\); its stderr ends: \[fake 2\]/.test(r.message ?? "") &&
      /\(attempt 1: Chrome exited \(7\) before saying its DevTools port \(.*exited-1: the profile is empty\); its stderr ends: \[fake 1\] no usable sandbox\)$/.test(r.message ?? ""),
      "an early exit's reason lists its profile, both attempts", r);
  }
  // The final failure is told to `failed` before the last attempt's kill: a kill that is slow (here, held until
  // released) never delays or loses why (#3662 HOLD: zombie helpers held each cleanup wait to its whole allowance and
  // the scorer's watchdog came first).  Each attempt's wait is asked of `ms` when it starts.
  {
    const children = [], events = [], asked = [];
    let release = () => {};
    const held = new Promise((r) => { release = r; });
    const p = startChrome((attempt) => { const q = join(dir, `report-${attempt}`); mkdirSync(q); return q; }, (profile, attempt) => {
      const child = spawn(process.execPath, ["-e", `process.stderr.write("[fake ${attempt}] hung\\n"); setInterval(() => {}, 1000)`], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    }, (attempt) => { asked.push(attempt); return 1000; }, {
      kill: async (c) => {
        const n = children.indexOf(c) + 1;
        events.push(`kill ${n}`);
        // (the last attempt's kill waits for `failed`, 3 s at most: told only after its kill, that is a failure)
        if (n === 2) await Promise.race([held, new Promise((r) => setTimeout(r, 3000))]);
        c.kill("SIGKILL");
        events.push(`killed ${n}`);
      },
      failed: (m) => { events.push(`failed: ${m}`); release(); },
    });
    const r = await failure(p);
    const said = events.find((e) => e.startsWith("failed: ")) ?? "";
    check(events.map((e) => e.startsWith("failed: ") ? "failed" : e).join(", ") === "kill 1, killed 1, failed, kill 2, killed 2",
      "the final failure is told before the last attempt's kill", events);
    check(said === `failed: ${r.message}` && /\[fake 2\] hung/.test(said) && /\(attempt 1: devtoolsPort.*\[fake 1\] hung/.test(said),
      "what is told is the final error, both attempts' reasons and stderr tails", { said, r });
    check(asked.join(",") === "1,2", "each attempt's wait is asked when it starts", asked);
  }
  // A second attempt that can't be set up (its profile can't be made) keeps the first attempt's exit code and stderr
  {
    const r = await failure(startChrome((attempt) => {
      if (attempt === 2) throw Object.assign(new Error("ENOENT: no such file or directory, mkdtemp '/nowhere/sbnb-XXXXXX'"), { code: "ENOENT" });
      const p = join(dir, "setup-1"); mkdirSync(p); return p;
    }, () => spawn(process.execPath, ["-e", `process.stderr.write("[fake 1] no usable sandbox\\n"); process.exit(7)`], { stdio: ["ignore", "ignore", "pipe"] }), 5000));
    check(/^Chrome startup failed after 2 attempts: attempt 2 could not be set up: ENOENT: no such file or directory, mkdtemp .* \(attempt 1: Chrome exited \(7\) before saying its DevTools port .*its stderr ends: \[fake 1\] no usable sandbox\)$/.test(r.message ?? ""),
      "a retry's setup error keeps the first attempt's reason", r);
  }
  // A launcher that says a port and then exits is no browser (#3676): that attempt fails as an exit, naming the port,
  // the retry runs, and a second one alike fails the start; one that is killed by a signal the same.  (The port is
  // written once its exit is seen, so the order is fixed.)
  {
    const children = [];
    const r = await failure(startChrome((attempt) => { const p = join(dir, `said-then-exited-${attempt}`); mkdirSync(p); return p; }, (profile, attempt) => {
      const child = spawn(process.execPath, ["-e", attempt === 1 ? "process.exit(7)" : "process.kill(process.pid, 'SIGTERM')"], { stdio: ["ignore", "ignore", "pipe"] });
      child.once("exit", () => writeFileSync(join(profile, "DevToolsActivePort"), "49152\n/devtools/browser/x\n"));
      children.push(child);
      return child;
    }, 5000));
    check(children.length === 2 && /^Chrome startup failed after 2 attempts: Chrome exited \(SIGTERM\) after saying its DevTools port 49152 \(.*said-then-exited-2: 1 profile entries: DevToolsActivePort\)/.test(r.message ?? "") &&
      /\(attempt 1: Chrome exited \(7\) after saying its DevTools port 49152 .*\)$/.test(r.message ?? ""),
      "a launcher that says its port and then exits is rejected, and retried", { attempts: children.length, ...r });
  }
  // ...and a first one alike is followed by a retry that starts: the retry's port and child are given back
  {
    const children = [];
    try {
      const started = await startChrome((attempt) => { const p = join(dir, `said-then-retried-${attempt}`); mkdirSync(p); return p; }, (profile, attempt) => {
        const child = spawn(process.execPath, ["-e", attempt === 1 ? "process.exit(0)" :
          listenThenSay(join(profile, "DevToolsActivePort"))], { stdio: ["ignore", "ignore", "pipe"] });
        if (attempt === 1) child.once("exit", () => writeFileSync(join(profile, "DevToolsActivePort"), "49152\n"));
        children.push(child);
        return child;
      }, 5000);
      check(children.length === 2 && started.child === children[1] && started.port === said(started.profile) && children[1].exitCode === null,
        "after a launcher that said its port and exited (0), the retry's live Chrome is given back", { port: started.port, attempts: children.length });
    } finally { for (const child of children) child.kill("SIGKILL"); }
  }
  // ...whenever Node learns of the exit (Codex review of #8035): here the launcher says a port nothing listens on and
  // exits while this process is busy (launch waits, synchronously, until its file is there and 300 ms more), so it
  // is a zombie Node has not been told of when its port is read; and one that says such a port and stays up is no
  // browser either: its port must answer
  {
    const closed = await freePort();
    const children = [];
    const r = await failure(startChrome((attempt) => { const p = join(dir, `said-dead-busy-${attempt}`); mkdirSync(p); return p; }, (profile, attempt) => {
      const file = join(profile, "DevToolsActivePort");
      const child = spawn(process.execPath, ["-e", `require('node:fs').writeFileSync(${JSON.stringify(file)}, '${closed}\\n'); process.exit(${attempt + 6})`], { stdio: ["ignore", "ignore", "pipe"] });
      const t = Date.now();
      let seen = 0;
      while (Date.now() - t < 10_000 && (!seen || Date.now() - seen < 300)) if (!seen && existsSync(file)) seen = Date.now();
      children.push(child);
      return child;
    }, 5000));
    check(children.length === 2 && new RegExp(`^Chrome startup failed after 2 attempts: Chrome exited \\(8\\) after saying its DevTools port ${closed} .*\\(attempt 1: Chrome exited \\(7\\) after saying its DevTools port ${closed} `).test(r.message ?? ""),
      "a launcher that says its port and exits before Node is told is still rejected, and retried", { attempts: children.length, ...r });
  }
  {
    const closed = await freePort();
    const profile = join(dir, "said-silent-profile");
    const child = spawn(process.execPath, ["-e", `require('node:fs').mkdirSync(${JSON.stringify(profile)}); require('node:fs').writeFileSync(${JSON.stringify(join(profile, "DevToolsActivePort"))}, '${closed}\\n'); setInterval(() => {}, 1000)`], { stdio: ["ignore", "ignore", "pipe"] });
    try {
      const r = await failure(devtoolsPort(profile, 600, { child }));
      check(new RegExp(`within 0\\.6 s; its port ${closed} does not answer \\(ECONNREFUSED\\)`).test(r.message ?? "") && child.exitCode === null,
        "a port said by a live launcher that does not answer is not given, and the timeout says so", r);
    } finally { child.kill("SIGKILL"); }
  }
  // A port is an integer from 1 through 65535: anything else in the file is not one yet (Codex review of #8035)
  for (const bad of ["65536", "49152.5", "Infinity", "-1", "0x10"]) {
    const profile = join(dir, `bad-port-${bad}`);
    mkdirSync(profile);
    writeFileSync(join(profile, "DevToolsActivePort"), `${bad}\n/devtools/browser/x\n`);
    const r = await failure(devtoolsPort(profile, 200));
    check(/within 0\.2 s/.test(r.message ?? ""), `a DevToolsActivePort of ${bad} is not a port`, r);
  }
  {
    const profile = join(dir, "first-ready-profile");
    let child;
    let launches = 0;
    try {
      const started = await startChrome(profile, () => {
        launches++;
        child = fake("first-ready", listenThenSayEsm()).child;
        return child;
      });
      check(launches === 1 && started.child === child && started.port === said(profile) && child.signalCode === null,
        "healthy first launch is returned alive without retry", started.port);
    } finally { child?.kill("SIGKILL"); }
  }
  // (1) no process, no profile: the timeout says there is none
  {
    const r = await failure(devtoolsPort(join(dir, "never"), 300));
    check(/within 0\.3 s/.test(r.message ?? "") && /no profile directory \(ENOENT\)/.test(r.message), "a timeout with no profile says so", r);
    check(!/stderr/.test(r.message ?? ""), "without { child }, no stderr is claimed", r);
  }
  // (2) an empty profile, and a populated one (named, at most PROFILE_LIST_MAX, sorted)
  {
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const r = await failure(devtoolsPort(empty, 300));
    check(/the profile is empty/.test(r.message ?? ""), "a timeout with an empty profile says so", r);
    const full = join(dir, "full");
    mkdirSync(full);
    for (let i = 0; i < PROFILE_LIST_MAX + 3; i++) writeFileSync(join(full, `f${String(i).padStart(2, "0")}`), "");
    const s = await failure(devtoolsPort(full, 300));
    check(new RegExp(`${PROFILE_LIST_MAX + 3} profile entries: f00, f01, `).test(s.message ?? "") && /, \.\.\.\)/.test(s.message) && !/f14/.test(s.message),
      "a timeout with a populated profile names its first entries", s);
  }
  // (3) a Chrome that exits 1 at once, after a line on stderr: it fails at once, with the code and the line
  {
    const { child, profile } = fake("exits", `process.stderr.write("[fake] no usable sandbox\\n"); process.exit(1);`);
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(/Chrome exited \(1\) before saying its DevTools port/.test(r.message ?? "") && /its stderr ends: \[fake\] no usable sandbox/.test(r.message),
      "an exit fails with its code and its stderr", r);
    check(r.ms < 10_000, "an exit fails at once, not after the timeout", r.ms);
  }
  // (3b) its last words after its exit (a helper process it leaves holding stderr, as Chrome's zygote can): kept
  {
    const { child, profile } = fake("late", `import { spawn } from "node:child_process"; spawn(process.execPath, ["-e", "setTimeout(() => process.stderr.write('[fake helper] crashed late\\\\n'), 300)"], { stdio: ["ignore", "ignore", "inherit"] }); process.exit(3);`);
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(/Chrome exited \(3\)/.test(r.message ?? "") && /\[fake helper\] crashed late/.test(r.message), "stderr written after the exit is waited for", r);
  }
  // (4) a Chrome that sleeps: the timeout, with the profile it made and its stderr
  {
    const { child, profile } = fake("sleeps", `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(process.argv[2]); writeFileSync(process.argv[2] + "/Local State", "{}"); process.stderr.write("[fake] starting\\n"); setTimeout(() => {}, 60_000);`);
    const r = await failure(devtoolsPort(profile, 1000, { child }));
    check(/within 1 s/.test(r.message ?? "") && /1 profile entries: Local State/.test(r.message) && /its stderr ends: \[fake\] starting/.test(r.message),
      "a timeout lists the profile and keeps the stderr", r);
    child.kill("SIGKILL");
  }
  // (5) a chatty Chrome (200 KB of stderr) that exits 2: never blocked on its pipe, and only the tail is kept
  {
    const { child, profile } = fake("chatty", `for (let i = 0; i < 2000; i++) process.stderr.write("x".repeat(99) + "\\n"); process.stderr.write("[fake] last words", () => process.exit(2));`);
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    const tail = (r.message ?? "").split("its stderr ends: ")[1] ?? "";
    check(/Chrome exited \(2\)/.test(r.message ?? "") && tail.endsWith("[fake] last words") && Buffer.byteLength(tail) <= CHROME_STDERR_TAIL,
      "a chatty Chrome's stderr is cut to its tail", { head: (r.message ?? "").slice(0, 120), tail: Buffer.byteLength(tail) });
  }
  // (6) a Chrome that can't be started: it fails at once in words, and the spawn error is never thrown unhandled
  {
    const profile = join(dir, "missing-profile");
    const child = spawn(join(dir, "no-such-chrome"), [], { stdio: ["ignore", "ignore", "pipe"] });
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(/Chrome couldn't start \(ENOENT\)/.test(r.message ?? "") && r.ms < 10_000, "a Chrome that can't be started fails at once", r);
  }
  // (7) a Chrome that says its port: given back, and its stderr drained after
  {
    const { child, profile } = fake("says", listenThenSayEsm(`process.stderr.write("[fake] up\\n");`));
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(r.port === said(profile), "a Chrome that says its port gives it", r);
    child.kill("SIGKILL");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed) {
  console.log(`${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`ok: devtoolsPort's failures, ${passed} checks`);
