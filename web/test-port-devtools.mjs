// ci: checks.3 order=140
// devtoolsPort's failures say why (web/test-port.mjs; the Chrome-start reds of Nov 3, master c6ac36fb's web-artifacts
// and #579's checks.3): fake Chromes, no browser.  A timeout lists the profile (none, empty, populated); given the
// process, one that exits fails at once with its code and the tail of its stderr, one that can't be started fails at
// once in words, a chatty one's stderr is drained and cut to its last CHROME_STDERR_TAIL bytes, and one that says its
// port still gives it.  Each check against its own fake.  And launchChrome's Chrome ends with its test on every way
// out (a signal, an exit without close(), close()).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CHROME_START_MS, CHROME_STDERR_TAIL, PROFILE_LIST_MAX, devtoolsPort, devtoolsTargets, startChrome } from "./test-port.mjs";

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
        `require('node:fs').writeFileSync(${JSON.stringify(join(profile, "DevToolsActivePort"))}, '43211\\n'); setInterval(() => {}, 1000)`;
      const child = spawn(process.execPath, ["-e", source], { stdio: ["ignore", "ignore", "pipe"] });
      children.push(child);
      return child;
    };
    try {
      const started = await startChrome(profile, launch, 2000);
      check(started.port === 43211 && started.child === children[1] && children.length === 2,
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
  {
    const profile = join(dir, "first-ready-profile");
    let child;
    let launches = 0;
    try {
      const started = await startChrome(profile, () => {
        launches++;
        child = fake("first-ready", `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(process.argv[2]); writeFileSync(process.argv[2] + "/DevToolsActivePort", "43212\\n"); setInterval(() => {}, 1000);`).child;
        return child;
      });
      check(launches === 1 && started.child === child && started.port === 43212 && child.signalCode === null,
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
    // Start the helper before the launcher's exit starts the stderr drain
    // deadline. Keep the late write after exit even on a slow process start.
    const helper = `process.once("disconnect", () => setTimeout(() => process.stderr.write("[fake helper] crashed late\\n"), 300)); process.send("ready");`;
    const { child, profile } = fake("late", `
      import { spawn } from "node:child_process";
      const helper = spawn(process.execPath, ["-e", ${JSON.stringify(helper)}], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
      helper.once("message", () => process.exit(3));
    `);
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
    const { child, profile } = fake("says", `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(process.argv[2]); writeFileSync(process.argv[2] + "/DevToolsActivePort", "43210\\n/devtools/browser/x\\n"); process.stderr.write("[fake] up\\n"); setTimeout(() => {}, 60_000);`);
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(r.port === 43210, "a Chrome that says its port gives it", r);
    child.kill("SIGKILL");
  }
  // (8) a port file still being written (#13411): its first line read only once complete, "43" of "43213" never taken
  {
    const { child, profile } = fake("half", `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(process.argv[2]); const f = process.argv[2] + "/DevToolsActivePort"; writeFileSync(f, "43"); setTimeout(() => writeFileSync(f, "43213\\n/devtools/browser/x\\n"), 400); setTimeout(() => {}, 60_000);`);
    const r = await failure(devtoolsPort(profile, 30_000, { child }));
    check(r.port === 43213, "a port file still being written gives the whole port, never the part written so far", r);
    child.kill("SIGKILL");
  }
  // (9) devtoolsTargets (#13411): a listener not up yet is asked again until it lists a page; one that never lists a
  // page, or answers after the bound, is refused within the bound. Each server listens on a port of its own choosing
  // from the start (no port reserved and released for another to take): "not up" is a listener that drops connections.
  {
    // (a server on port 0; `answer(ms since start)` gives the reply: "drop", or [body, delay ms])
    const serve = (answer) => new Promise((ready) => {
      // Measure the delay from the first request. Binding the socket and
      // initializing fetch can take most of the delay on a busy runner.
      let first;
      const server = createServer((req, res) => {
        first ??= Date.now();
        const a = answer(Date.now() - first);
        if (a === "drop") return void req.socket.destroy();
        setTimeout(() => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(a[0])); }, a[1]);
      }).listen(0, "127.0.0.1", () => ready({ port: server.address().port, close: () => { server.closeAllConnections?.(); server.close(); } }));
    });
    const page = (port) => [{ type: "page", webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/x` }];
    const timed = async (port, ms) => { const t = Date.now(); const r = await devtoolsTargets(port, ms).then((v) => ({ ok: v }), (e) => ({ err: String(e?.message ?? e) })); return { ...r, ms: Date.now() - t }; };
    {
      let port = 0, dropped = 0;
      const s = await serve((t) => (t < 600 ? (dropped++, "drop") : [page(port), 0]));
      port = s.port;
      const r = await timed(port, 20_000);
      check(Array.isArray(r.ok) && r.ok[0]?.type === "page" && dropped > 0 && r.ms >= 500, "a listener that comes up late is asked again until it lists a page", { ...r, dropped });
      s.close();
    }
    {
      const s = await serve(() => "drop");
      const r = await timed(s.port, 800);
      check(/didn't list a page within 0\.8 s/.test(r.err ?? "") && r.ms < 1000, "a listener that never answers fails within its bound, in words", r);
      s.close();
    }
    {
      // (a 5 s bound, not 0.8 s: this row is about what an answer with no page does, so at least one answer must come
      //  inside the bound. On a busy hosted runner a first request to this server took over 0.8 s, so the bound ran
      //  out on an aborted request, and the reason named the abort instead (train #15748). How long the bound holds
      //  is the next row's and the two rows above's to say. Each answer takes 105 ms, so the bound usually cuts a
      //  request short at the end, as a busy runner's can; the reason is still the no-page answer, a Codex review.)
      let asked = 0;
      const s = await serve(() => (asked++, [[{ type: "service_worker", webSocketDebuggerUrl: "ws://x" }], 105]));
      const r = await timed(s.port, 5000);
      check(r.ok === undefined && /didn't list a page within 5 s/.test(r.err ?? "") && /no page target yet/.test(r.err ?? "") && asked >= 1 && r.ms < 6000, "a target list with no page is not taken", { ...r, asked });
      s.close();
    }
    {
      // (Codex's witness: nothing for 600 ms, then a page that takes 350 ms to come: past the 800 ms bound, refused)
      let port = 0;
      const s = await serve((t) => (t < 600 ? [[], 0] : [page(port), 350]));
      port = s.port;
      const r = await timed(port, 800);
      check(!r.ok && /didn't list a page within 0\.8 s/.test(r.err ?? "") && r.ms < 1000, "an answer that would come after the bound is refused, within the bound", r);
      s.close();
    }
  }
  // (10) a port past 65535 is not a port: never given back
  {
    const { child, profile } = fake("wide", `import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync(process.argv[2]); writeFileSync(process.argv[2] + "/DevToolsActivePort", "70000\\n/devtools/browser/x\\n"); setTimeout(() => {}, 60_000);`);
    const r = await failure(devtoolsPort(profile, 800, { child }));
    check(r.port === undefined && /timed out/.test(r.message ?? ""), "a port past 65535 is never taken", r);
    child.kill("SIGKILL");
  }
  // (#13262: Chrome makes DevToolsActivePort before it writes it, so the file can be there and empty: devtoolsPort waits
  //  through that as through a missing file, never takes it as an answer or spins out its wait)
  {
    const profile = join(dir, "empty-first"); mkdirSync(profile);
    writeFileSync(join(profile, "DevToolsActivePort"), "");
    setTimeout(() => writeFileSync(join(profile, "DevToolsActivePort"), "43219\n/devtools/browser/x\n"), 300);
    const t0 = Date.now(), r = await failure(devtoolsPort(profile, 10_000));
    check(r.port === 43219 && Date.now() - t0 >= 250, "a DevToolsActivePort file that exists but is still empty is waited through (#13262)", { ...r, ms: Date.now() - t0 });
  }
  // (#13262: every browser test reads Chrome's port through devtoolsPort, never a loop of its own: ten such loops slept
  //  only on a read that threw, so an empty file spun their 200 tries out in milliseconds. A script that reads or tests
  //  for DevToolsActivePort itself, outside web/test-port.mjs, fails here; writing it (the fakes) is fine)
  {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const files = execFileSync("git", ["-C", root, "ls-files", "-z", "--", "*.mjs", "*.js", "*.ts", "*.cjs"], { encoding: "utf8" }).split("\0").filter(Boolean);
    // (every line that names the file is a read unless it writes or removes it (the fakes, a fresh profile) or is a
    //  comment: a read through a variable (`const f = join(profile, "DevToolsActivePort")`, then readFileSync(f)) or
    //  Bun.file(...).text() is a read too, Codex review of #13276)
    const reads = (text) => text.split("\n").flatMap((line, i) => line.includes("DevToolsActivePort") && !/^\s*(\/\/|\*|\/\*)/.test(line)
      && !/writeFileSync|writeFile\(|rmSync|unlinkSync|>\s*"\$/.test(line) ? [i + 1] : []);
    check(reads(`for (;;) { const p = (await Bun.file(join(profile, "DevToolsActivePort")).text()).split("\\n")[0]; }`).length === 1
      && reads(`const f = join(profile, "DevToolsActivePort");\nport = readFileSync(f, "utf8");`).length === 1
      && reads(`writeFileSync(join(d, "DevToolsActivePort"), "1\\n");\n// DevToolsActivePort\nrmSync(join(p, "DevToolsActivePort"), { force: true });`).length === 0,
      "the guard: a Bun.file read and a read through a variable count; a write, a removal and a comment don't");
    const own = [];
    for (const f of files) {
      // (the helper itself; this check; the portable package, sagebrush-portable, which ships apart and imports nothing
      //  of web/'s tests: its three loops already sleep on every try without a port; src/, the CLIs' own code, not a
      //  test (latex-cli's loop sleeps on every try and takes only a nonzero port); and the wasm-blas benchmark
      //  driver, #13277)
      if (f === "web/test-port.mjs" || f === "web/test-port-devtools.mjs" || f.includes("/portable/") || f.startsWith("src/")
        || f === "bench/wasm-blas/driver.mjs") continue;
      let text;
      try { text = readFileSync(join(root, f), "utf8"); } catch { continue; }
      if (!text.includes("DevToolsActivePort")) continue;
      for (const n of reads(text)) own.push(`${f}:${n}`);
    }
    check(own.length === 0, "no script reads DevToolsActivePort itself: every one uses devtoolsPort (#13262)", own);
  }
  // launchChrome: a Chrome ends with its test on every way out.  A harness's SIGTERM runs no `finally`, and the Chromes
  // it left, re-parented to init, held their memory and their profiles for days.  The fake Chrome (a shell script
  // running node) starts a helper that, like Chrome's renderers, outlives its parent for a moment, writing to the
  // profile, and then exits; it notes both PIDs and its profile.  A driver process launches it, then is signalled, exits without close(), closes it (three times), is
  // signalled during close(), has its close() fail, or has its whole process group killed (a supervisor's SIGKILL, which
  // no handler sees: Chrome must not have left that group).
  {
    const fakeSource = join(dir, "launch-fake.mjs");
    writeFileSync(fakeSource, [
      `import { spawn } from "node:child_process";`,
      `import { renameSync, writeFileSync } from "node:fs";`,
      `import { join } from "node:path";`,
      `const profile = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);`,
      `const helper = spawn(process.execPath, ["-e", "const p = process.ppid; setInterval(() => { if (process.ppid !== p) { setTimeout(() => { try { require('fs').mkdirSync(process.argv[1] + '/late', { recursive: true }); } catch {} process.exit(0); }, 150); } }, 50); process.send('ready')", profile], { stdio: ["ignore", "ignore", "ignore", "ipc"] });`,
      // Publish both PIDs only after the helper knows its parent. File
      // creation alone can precede the JSON write on a loaded machine.
      `await new Promise((r) => helper.once("message", r));`,
      `const files = Number(process.env.SB_LAUNCH_FILES ?? 0);`,
      `if (files) { const { mkdirSync } = await import("node:fs"); mkdirSync(join(profile, "many")); for (let i = 0; i < files; i++) writeFileSync(join(profile, "many", "f" + i), "x"); }`,
      `const note = join(process.env.SB_LAUNCH_NOTES, "fake.json");`,
      `writeFileSync(note + ".tmp", JSON.stringify({ pid: process.pid, helper: helper.pid, profile }));`,
      `renameSync(note + ".tmp", note);`,
      `setInterval(() => {}, 1000);`,
    ].join("\n"));
    const fakeChrome = join(dir, "launch-fake-chrome");
    writeFileSync(fakeChrome, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeSource)} "$@"\n`, { mode: 0o755 });
    const driver = join(dir, "launch-driver.mjs");
    writeFileSync(driver, [
      `import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";`,
      `import { tmpdir } from "node:os";`,
      `import { join } from "node:path";`,
      `const { launchChrome } = await import(${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "test-port.mjs")).href)});`,
      `const notes = process.env.SB_LAUNCH_NOTES, mode = process.argv[2];`,
      `if (mode === "badchrome") {`,
      `  const prefix = "sb-launch-bad-" + process.pid + "-", made = () => readdirSync(tmpdir()).filter((f) => f.startsWith(prefix));`,
      `  try { launchChrome(prefix, ["about:blank"]); console.log("LAUNCHED"); } catch (e) { console.log("THREW", e.code, JSON.stringify(made())); }`,
      `  for (const f of made()) rmSync(join(tmpdir(), f), { recursive: true, force: true });`,
      `  process.exit(0);`,
      `}`,
      `const c = launchChrome("sb-launch-", ["--headless", "about:blank"], mode === "natural-pipe" ? { stdio: ["ignore", "ignore", "pipe"] } : {});`,
      `for (const t = Date.now(); !existsSync(join(notes, "fake.json")) && Date.now() - t < 20000; ) await new Promise((r) => setTimeout(r, 20));`,
      `if (!existsSync(join(notes, "fake.json"))) throw new Error("fake Chrome did not report its PIDs");`,
      `console.log("READY");`,
      `if (mode === "exit") process.exit(3);`,
      `if (mode.startsWith("natural")) { console.log("END"); }`,
      `if (mode === "close") { await Promise.all([c.close(), c.close()]); await c.close(); console.log("CLOSED"); }`,
      `else if (mode === "closing") { c.close(); process.kill(process.pid, "SIGTERM"); setInterval(() => {}, 1000); }`,
      `else if (mode === "rmfail") {`,
      `  const locked = join(c.profile, "locked");`,
      `  mkdirSync(locked); writeFileSync(join(locked, "f"), "x"); chmodSync(locked, 0o500);`,
      `  const r = await c.close().then(() => "resolved", (e) => "rejected " + e.code);`,
      `  console.log("CLOSE", r, existsSync(c.profile));`,
      `  chmodSync(locked, 0o700);`,
      `}`,
      `else if (!mode.startsWith("natural")) setInterval(() => {}, 1000);`,
    ].join("\n"));
    // (a zombie, dead but not yet reaped (as under a child subreaper), isn't alive)
    const alive = (pid) => {
      // A zombie can be reaped between kill(pid, 0) and reading stat.
      // Check the PID only as a fallback when stat isn't available.
      try { return !/^\S+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); }
      catch { try { process.kill(pid, 0); return true; } catch { return false; } }
    };
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    /** @param {string} mode @param {{ signal?: NodeJS.Signals, again?: number, group?: boolean, env?: Record<string, string> }} [o] */
    const launchRun = async (mode, { signal, again, group = false, env = {} } = {}) => {
      const notes = join(dir, `launch-${mode}-${signal ?? ""}${group ? "-group" : ""}${again !== undefined ? "-again" : ""}`);
      mkdirSync(notes);
      const child = spawn(process.execPath, [driver, mode], { detached: group, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CHROME: fakeChrome, SB_LAUNCH_NOTES: notes, ...env } });
      let out = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { out += d; });
      const exited = new Promise((r) => child.once("exit", (code, sig) => r({ code, sig })));
      for (const t = Date.now(); !out.includes("READY") && child.exitCode === null && Date.now() - t < 20000; ) await pause(20);
      let info = null;
      try { info = JSON.parse(readFileSync(join(notes, "fake.json"), "utf8")); } catch {}
      if (group && child.pid) try { process.kill(-child.pid, "SIGKILL"); } catch {}
      else if (signal) {
        child.kill(signal);
        if (again !== undefined) { await pause(again); child.kill(signal); }
      }
      let watchdog;
      const end = await Promise.race([exited, new Promise((r) => { watchdog = setTimeout(() => { child.kill("SIGKILL"); r("timeout"); }, 20000); })]);
      clearTimeout(watchdog);
      let left = info ? [info.pid, info.helper].filter(alive) : [];
      for (const t = Date.now(); left.length && Date.now() - t < 3000; ) {
        await pause(50);
        left = left.filter(alive);
      }
      for (const pid of left) try { process.kill(pid, "SIGKILL"); } catch {}
      const profileLeft = info ? existsSync(info.profile) : null;
      // (a profile left behind, as the group SIGKILL leaves one: removed here, never kept)
      if (profileLeft) rmSync(info.profile, { recursive: true, force: true });
      return { end, out: out.slice(-400), started: Boolean(info), left, profileLeft };
    };
    /** @param {unknown} end @param {number} code */
    const exitedWith = (end, code) => typeof end === "object" && end !== null && /** @type {{ code: number }} */ (end).code === code;
    for (const [signal, code] of /** @type {const} */ ([["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]])) {
      const r = await launchRun("signal", { signal });
      check(r.started && exitedWith(r.end, code) && r.left.length === 0 && r.profileLeft === false,
        `launchChrome: on ${signal} its Chrome and that Chrome's helpers end, the profile is removed, and the test exits ${code}`, r);
    }
    for (const mode of ["natural", "natural-pipe"]) {
      const r = await launchRun(mode);
      check(r.started && exitedWith(r.end, 0) && r.out.includes("END") && r.left.length === 0 && r.profileLeft === false,
        `launchChrome: a test that simply ends (no close(), no process.exit()${mode === "natural-pipe" ? ", Chrome's stderr piped" : ""}) exits 0, ending its Chrome and removing the profile`, r);
    }
    // (a second SIGTERM while the first one's cleanup runs, as timeout(1) sends one to the test and then its group: the
    //  profile's 20000 files keep that cleanup busy past the second signal)
    const twice = await launchRun("signal", { signal: "SIGTERM", again: 30, env: { SB_LAUNCH_FILES: "20000" } });
    check(twice.started && exitedWith(twice.end, 143) && twice.left.length === 0 && twice.profileLeft === false,
      "launchChrome: a second SIGTERM during the first one's cleanup doesn't cut it short (exit 143, Chrome ended, profile removed)", { ...twice, out: twice.out.slice(-200) });
    const ex = await launchRun("exit");
    check(ex.started && exitedWith(ex.end, 3) && ex.left.length === 0 && ex.profileLeft === false,
      "launchChrome: a test that exits without close() still ends its Chrome and removes the profile", ex);
    const cl = await launchRun("close");
    check(cl.started && exitedWith(cl.end, 0) && cl.out.includes("CLOSED") && cl.left.length === 0 && cl.profileLeft === false,
      "launchChrome: close() (called three times) ends Chrome and its helpers and removes the profile", cl);
    const during = await launchRun("closing");
    check(during.started && exitedWith(during.end, 143) && during.left.length === 0 && during.profileLeft === false,
      "launchChrome: a SIGTERM while close() is still running ends Chrome and removes the profile (exit 143)", during);
    const grp = await launchRun("signal", { group: true });
    check(grp.started && typeof grp.end === "object" && grp.left.length === 0,
      "launchChrome: a SIGKILL to the test's whole process group (no handler runs) ends its Chrome too: Chrome stays in that group", grp);
    const bad = await launchRun("badchrome", { env: { CHROME: "" } });
    check(/THREW ERR_INVALID_ARG_VALUE \[\]/.test(bad.out),
      "launchChrome: a launch that throws at once (CHROME empty) removes the profile it made", bad);
    if (process.getuid?.() !== 0) {
      const rm = await launchRun("rmfail");
      check(rm.started && exitedWith(rm.end, 0) && /CLOSE rejected EACCES true/.test(rm.out) && rm.left.length === 0 && rm.profileLeft === false,
        "launchChrome: close() rejects when the profile can't be removed (EACCES), and the exit still ends Chrome and removes it", rm);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed) {
  console.log(`${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`ok: devtoolsPort's failures, ${passed} checks`);
