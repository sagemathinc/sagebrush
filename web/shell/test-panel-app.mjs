// ci: web-browser/terminal.4 order=10 runner=bun
// The Terminal in the desktop and Android apps (William, Oct 30): the app's page, app/dist from
// app/build-frontend.mjs, served as the app serves it (app/serve-app.py: lib.rs's headers, the shell worker's CSP
// included), in headless Chromium with window.__TAURI__ before the page's scripts, as the app's web view has it.
// Twice: cross-origin isolated, as the desktop app, and not (--no-coi), as Android's web view, which has no
// SharedArrayBuffer.  Each time ⋯ ▸ Terminal shows, the dock opens, the bash set loads from the app's own files,
// and `echo ok` prints ok; the worker comes with its own policy, and from inside it a fetch (this origin's, another's),
// a module from another origin and a worker of its own are refused by that policy.
//   bun web/build.ts && node app/build-frontend.mjs && bun web/shell/test-panel-app.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, startServe } from "../test-port.mjs";

const root = join(import.meta.dir, "..", "..");
if (!existsSync(join(root, "app", "dist", "shell", "preview-set.json"))) throw new Error("build app/dist first (node app/build-frontend.mjs)");
const CSP = /const SHELL_WORKER_CSP: &str = "([^"]*)";/.exec(readFileSync(join(root, "app", "src-tauri", "src", "lib.rs"), "utf8"))?.[1];
let checks = 0;
const fails = [];
const check = (ok, what) => {
  checks++;
  if (!ok) fails.push(what);
  console.log(`${ok ? "ok" : "FAIL"} ${what}`);
};
const servers = [];
let chrome = null;
const profile = mkdtempSync(join(tmpdir(), "sb-test-panel-app-"));
try {
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--window-size=1100,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const dport = await devtoolsPort(profile);
  const target = (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let seq = 0;
  const waiting = new Map();
  // (the page's workers, attached as they start: the shell worker's session, by its script)
  const workers = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m), waiting.delete(m.id));
    if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "worker") workers.set(m.params.targetInfo.url, m.params.sessionId);
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => {
    const id = ++seq;
    waiting.set(id, r);
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text };
    return r.result?.result?.value;
  };
  const until = async (expr, ms = 30000) => {
    const t = Date.now();
    for (;;) {
      const v = await evaluate(expr);
      if (v && !v.error) return v;
      if (Date.now() - t > ms) return null;
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  // (the app's start: no files handed to it, no self-test; app/src-tauri/src/lib.rs's commands)
  await send("Page.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__TAURI__ = { core: { invoke: async (c) => (c === "startup_files" ? [] : null) }, event: { listen: async () => () => {} } };` });
  for (const coi of [true, false]) {
    const as = coi ? "the desktop app (isolated)" : "Android (not isolated)";
    const port = await startServe(() => {
      const s = spawn("python3", [join(root, "app", "serve-app.py"), ...(coi ? [] : ["--no-coi"]), "0"], { stdio: ["ignore", "pipe", "pipe"] });
      servers.push(s);
      return s;
    }).port;
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    // (the app-only File items shown: the page's start ran through, in app mode)
    const started = await until(`(() => { const b = document.querySelector('[data-f="openfile"]'); return !!window.__TAURI__ && !!b && !b.hidden; })()`, 60000);
    const iso = await evaluate(`({ coi: globalThis.crossOriginIsolated === true, sab: typeof SharedArrayBuffer })`);
    check(!!started && iso?.coi === coi && (coi || iso.sab === "undefined"), `${as}: the app's page started (${JSON.stringify(iso)})`);
    check(!!(await until(`(() => { const b = document.querySelector("#termbtn"); return !!b && !b.hidden; })()`, 10000)), `${as}: ⋯ ▸ Terminal shows`);
    const wcsp = await evaluate(`fetch("shell/worker-boot.js", { cache: "no-store" }).then((r) => r.headers.get("content-security-policy"))`);
    check(!!CSP && wcsp === CSP && /connect-src 'none'/.test(wcsp), `${as}: the shell worker comes with its own policy, lib.rs's: ${JSON.stringify(wcsp)}`);
    await evaluate(`document.querySelector("#termbtn").click()`);
    const up = await until(`(() => { const t = document.querySelector(".sb-term"); return !!t && !t.hidden && t.dataset.startMs !== undefined && !document.querySelector(".sb-term-loading"); })()`, 60000);
    const saved = await evaluate(`document.querySelector("#saved")?.textContent ?? ""`);
    check(!!up, `${as}: the dock opens and the shell starts from the app's own files${up ? "" : ` (the page says: ${JSON.stringify(saved)})`}`);
    // (the shell's screen read from xterm's buffer, the line set in the editor, a real Enter: web/shell/test-panel-page.mjs's way)
    await evaluate(`window.__lines = (from, to) => { const b = window.__sbTerm.term.buffer.active, out = []; for (let i = from; i < to; i++) { const l = b.getLine(i); if (!l) continue; const s = l.translateToString(true); if (l.isWrapped && out.length) out[out.length - 1] += s; else out.push(s); } return out; };
      window.__cursorLine = () => { const b = window.__sbTerm.term.buffer.active; return b.baseY + b.cursorY; }; 1`);
    const realEnter = async () => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); };
    const runCmd = async (cmd) => {
      const from = await evaluate(`(() => { window.__sbTerm.term.focus(); document.querySelector(".sb-term-status").textContent = ""; window.__sbTerm.editor.reset(${JSON.stringify(cmd)}); return window.__cursorLine(); })()`);
      await realEnter();
      await until(`!document.querySelector(".sb-term").classList.contains("running") && document.querySelector(".sb-term-status").textContent !== "" && !window.__sbTerm.writer.writing`, 60000);
      return evaluate(`(() => { const lines = window.__lines(Math.max(0, ${from} - 2), window.__cursorLine());
        const start = lines.findLastIndex((l) => l.includes(" $ ") && l.trimEnd().endsWith(${JSON.stringify(cmd.trimEnd())}));
        let out = lines.slice(start + 1); if (out.length && /^exit \\d+/.test(out.at(-1))) out.pop();
        return { out: out.length ? out.join("\\n") + "\\n" : "", status: document.querySelector(".sb-term-status").textContent }; })()`);
    };
    const r = await runCmd("echo ok");
    check(r?.out === "ok\n" && r.status === "done", `${as}: echo ok prints ok: ${JSON.stringify(r)}`);
    // The policy at work in the shell worker itself, from inside it (R-380-3, the correctness review's S2): a fetch of this origin's own
    // page and one of another origin (localhost, the same server, readable from anywhere: app/serve-app.py), a module imported
    // from that other origin, and a worker of its own, each refused, and each refusal the policy's (a
    // securitypolicyviolation event names its directive; the shell's own sandbox would refuse without one).  No
    // network connections; a module from this origin is still allowed (script-src 'self')
    const wsess = [...workers].find(([u]) => u === `http://127.0.0.1:${port}/shell/worker-boot.js`)?.[1];
    const probe = wsess && (await send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
      const seen = [], onViolation = (e) => seen.push(e.effectiveDirective);
      self.addEventListener("securitypolicyviolation", onViolation);
      const own = await fetch(location.origin + "/index.html", { cache: "no-store" }).then((r) => "fetched " + r.status, (e) => "refused");
      const other = await fetch("http://localhost:${port}/index.html", { mode: "no-cors", cache: "no-store" }).then((r) => "fetched", (e) => "refused");
      const mod = await import("http://localhost:${port}/shell/worker-boot.js").then(() => "imported", (e) => "refused");
      let worker;
      const blob = URL.createObjectURL(new Blob(["postMessage(1)"], { type: "text/javascript" }));
      try {
        const w = new Worker(blob);
        let timer;
        worker = await new Promise((r) => { w.onmessage = () => r("ran"); w.onerror = () => r("refused"); timer = setTimeout(() => r("no answer"), 5000); });
        clearTimeout(timer);
        w.terminate();
      } catch (e) { worker = "refused " + e.name; }
      URL.revokeObjectURL(blob);
      await new Promise((r) => setTimeout(r, 500));
      self.removeEventListener("securitypolicyviolation", onViolation);
      return { own, other, mod, worker, seen: seen.sort() };
    })()` }, wsess))?.result?.result?.value;
    check(!!probe && probe.own === "refused" && probe.other === "refused" && probe.mod === "refused" && /^refused/.test(probe.worker) &&
      probe.seen.filter((d) => d === "connect-src").length === 2 && probe.seen.includes("worker-src") && probe.seen.some((d) => /^script-src/.test(d)),
      `${as}: in the shell worker, a fetch of this origin and of another, a module from another origin, and a worker of its own, refused by its policy (connect-src, script-src, worker-src): ${wsess ? JSON.stringify(probe) : "no shell worker attached: " + JSON.stringify([...workers.keys()])}`);
    // The app self-test's own Terminal checks (web/notebook/selftest-terminal.js in sagebrush-selftest.js, as
    // selftest() runs them), here with the stubbed bridge as the page's: the module's logic on app/dist served
    // as the app serves it.  Information, not native evidence (the apps' self-tests and their logs are that).
    const tc = await evaluate(`import("./sagebrush-selftest.js").then((m) => m.terminalChecks((c, a) => window.__TAURI__.core.invoke(c, a)))`);
    // (Chromium: the engine fixed as chromium, the three requests' events matched one to one and nothing else
    // (the correctness review's NC-R1-A1), and the differential, the test review's cross-check)
    check(Array.isArray(tc) && tc.length === 3 && tc.every(([, ok]) => ok) && /routes=tauri-internals-invoke:unavailable,tauri-core-invoke:ok,/.test(tc[1][2]) &&
      /^engine=chromium mode=all-events violations=3 events=ipc-scheme:1,ipc-localhost:1,own-origin:1 unmatched=0 differential=own-origin:refused,control:fetched-ok /.test(tc[2][2]),
      `${as}: the self-test's three Terminal checks pass, the page's route the stub's core.invoke: ${JSON.stringify(tc?.[1]).slice(0, 300)} ${JSON.stringify(tc?.[2]).slice(0, 600)}`);
    // (a dead worker: the checks pointed at a directory with no shell/; check 3 must FAIL, the worker never
    // reporting (a load error ends the wait early; else the whole-report bound, 30 s), never pass on silence)
    const dead = await evaluate(`import("./sagebrush-selftest.js").then((m) => m.terminalChecks((c, a) => window.__TAURI__.core.invoke(c, a), location.origin + "/no-such-dir/"))`);
    check(Array.isArray(dead) && dead[0][1] === false && dead[2][1] === false && /didn't report|worker error|boot failed/.test(dead[2][2]),
      `${as}: a dead worker (no shell/ there): check 3 FAILS, no report: ${JSON.stringify(dead?.[2] ?? dead).slice(0, 300)}`);
    // ---- Tab completion, help, compgen and ls colours (plan-term-help-tab r3.1 §5 E1-E7), in the isolated pass only.
    // Each check's text starts with its case id ("E2.u1: ..."): the control runs (K*) compare the failing ids.  Tab and
    // Shift-Tab are real key events (CDP Input), so the browser's own focus move happens when the panel leaves it (Tab
    // stays in the Terminal; Esc then Tab, or Shift-Tab, leaves it).
    if (coi) {
      const TA = `document.querySelector(".sb-term .xterm-helper-textarea")`;
      const key = async (k, shift = false) => {
        const ev = { key: k, code: k === "Shift" ? "ShiftLeft" : k.length === 1 ? "Key" + k.toUpperCase() : k, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27, Shift: 16, ArrowUp: 38, ArrowDown: 40 }[k] ?? k.toUpperCase().charCodeAt(0), modifiers: shift || k === "Shift" ? 8 : 0 };
        await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...ev });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...ev });
      };
      // (the line and its caret, set in the editor; the focus in xterm's input, where real keys go)
      const set = (v, caret = v.length) => evaluate(`(() => { const t = window.__sbTerm; t.term.focus(); t.editor.reset(${JSON.stringify(v)}); t.editor.cur = ${caret}; return true; })()`);
      const value = () => evaluate(`window.__sbTerm?.editor.buf ?? null`);
      const focused = () => evaluate(`document.activeElement === ${TA}`);
      await evaluate(`window.__execs = 0; { const h = window.__sbTerm.opts.host, ex = h.exec.bind(h); h.exec = (...a) => (window.__execs++, ex(...a)); } 1`);
      const ncmds = () => evaluate(`window.__execs`);
      const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
      // (a value changed from `from`, or `from` after `ms`)
      const settle = async (from, ms = 3000) => { const t0 = Date.now(); let v; while ((v = await value()) === from && Date.now() - t0 < ms) await sleepMs(50); return v; };
      // (a command run: its output's text, status, the commands run so far)
      const run = async (cmd) => ({ ...(await runCmd(cmd)), n: await ncmds() });
      // (the colour of a word in the last screenful: its first cell's foreground, palette index or -1 for the default)
      const colourOf = (word) => evaluate(`(() => { const w = ${JSON.stringify(word)}, b = window.__sbTerm.term.buffer.active;
        for (let y = b.length - 1; y >= Math.max(0, b.length - 60); y--) { const l = b.getLine(y), s = l.translateToString(false);
          for (let k = s.indexOf(w); k >= 0; k = s.indexOf(w, k + 1)) if ((k === 0 || s[k - 1] === " ") && (k + w.length >= s.length || s[k + w.length] === " ")) { const c = l.getCell(k); return c.isFgPalette() ? c.getFgColor() : -1; } }
        return null; })()`);
      // (the fixtures: a folder of their own; each file holds its own name)
      const NAMES = ["a;touch m", "$(touch m)x", `it's "q"`, "q$(touch m)", "r`touch m`"];
      const sq = (x) => "'" + x.replace(/'/g, "'\\''") + "'";
      await run("mkdir -p /e2e && cd /e2e");
      for (const nm of NAMES) await run(`printf %s ${sq(nm)} > ${sq(nm)}`);
      await run("printf n > notes.csv; mkdir -p sub; touch xy1 xy2");
      const noM = async () => { const o = (await run("test -e m && echo HAS-M || echo no-m")).out; if (o !== "no-m\n") console.log("noM saw", JSON.stringify(o)); return o === "no-m\n"; };
      check((await noM()) && (await run("ls -1")).out.split("\n").filter(Boolean).length === NAMES.length + 4, `E0: the fixtures are in /e2e, and no m`);
      // E1 commands and paths
      await set("mkd"); await key("Tab"); const e1a = await settle("mkd");
      await set("cat no"); await key("Tab"); const e1b = await settle("cat no");
      await set("cd su"); await key("Tab"); const e1c = await settle("cd su");
      await set("cat xy"); await key("Tab"); const e1d = await settle("cat xy", 800); await key("Tab"); await sleepMs(800);
      await until(`!window.__sbTerm.writer.writing`, 3000);
      const block = await evaluate(`window.__lines(0, window.__cursorLine()).at(-1) ?? null`);
      check(e1a === "mkdir " && e1b === "cat notes.csv " && e1c === "cd sub/" && e1d === "cat xy" && block === "xy1  xy2", `E1: mkd → ${JSON.stringify(e1a)}; cat no → ${JSON.stringify(e1b)}; cd su → ${JSON.stringify(e1c)}; cat xy → ${JSON.stringify(e1d)}, then the block ${JSON.stringify(block)}`);
      // E2 the literal insertion, then Enter: exactly that file, one command, no m
      const e2 = async (id, typed, want) => {
        // (no m from an earlier case: each case answers for itself)
        await run("rm -f m");
        await set(typed); await key("Tab");
        const v = await settle(typed);
        const before = await ncmds();
        const r = v !== typed ? await run(v) : null;
        const ok = !!r && r.out.replace(/\n$/, "") === want && r.status === "done" && r.n === before + 1 && (await noM());
        check(ok, `${id}: ${JSON.stringify(typed)}+Tab → ${JSON.stringify(v)}; Enter: ${JSON.stringify(r?.out)} ${r?.status} (${before} → ${r?.n} commands)`);
      };
      await e2("E2.u1", "cat a", "a;touch m");
      await e2("E2.u2", "cat it", `it's "q"`);
      await e2("E2.u3", "cat \\$", "$(touch m)x");
      await e2("E2.s1", "cat 'a", "a;touch m");
      await e2("E2.s2", "cat 'it", `it's "q"`);
      await e2("E2.s3", "cat '$", "$(touch m)x");
      await e2("E2.d1", `cat "a`, "a;touch m");
      await e2("E2.d2", `cat "it`, `it's "q"`);
      await e2("E2.d3", `cat "\\$`, "$(touch m)x");
      await e2("E2.d4", `cat "q`, "q$(touch m)");
      await e2("E2.d5", `cat "r`, "r`touch m`");
      await set("cat $"); const e2xf = await focused(); await key("Tab"); await sleepMs(500);
      check(e2xf && (await value()) === "cat $" && (await focused()), `E2.x: cat $+Tab declined: unchanged (${JSON.stringify(await value())}), and the focus stays`);
      // E3 Tab never executes
      const n3 = await ncmds();
      await set("echo hi"); await key("Tab"); await sleepMs(800);
      const v3 = await value(), n3b = await ncmds();
      await set(""); await key("ArrowUp");
      const up = await value();
      check(v3 === "echo hi" && n3b === n3 && up !== "echo hi", `E3: echo hi+Tab: input ${JSON.stringify(v3)}, commands ${n3} → ${n3b}, history's last ${JSON.stringify(up)}`);
      // E4 Tab stays in the Terminal (completing where it can); the way out, no keyboard trap: Esc then Tab, or Shift-Tab
      const leaves = async (setup, ...keys) => { await setup(); for (const k of keys) await key(...k); await sleepMs(300); return !(await focused()); };
      const T_ = ["Tab"], ESC = ["Escape"];
      const e4 = {
        empty: await leaves(() => set(""), T_),
        mid: await leaves(() => set("cat no", 5), T_),
        escTab: await leaves(() => set(""), ESC, T_),
        escShiftTab: await leaves(() => set("cat no", 5), ESC, ["Shift"], ["Tab", true]),
        escKeyTab: await leaves(() => set(""), ESC, ["a"], T_),
        shift: await leaves(() => set("cat no"), ["Tab", true]),
        end: await (async () => { await set("cat no"); await key("Tab"); await settle("cat no"); return !(await focused()); })(),
      };
      // (a command that runs until Stop: the shell has no sleep)
      await evaluate(`window.__sbTerm.term.focus(); window.__sbTerm.editor.reset("while :; do :; done")`); await realEnter();
      await until(`document.querySelector(".sb-term").classList.contains("running")`, 30000);
      e4.running = await leaves(() => set("cat no"), T_);
      e4.runningEsc = await leaves(() => evaluate(`(window.__sbTerm.term.focus(), 1)`), ESC, T_);
      await evaluate(`document.querySelector(".sb-term-stop").click()`);
      await until(`!document.querySelector(".sb-term").classList.contains("running")`, 30000);
      check(!e4.empty, `E4.empty: empty input + Tab: the focus stays`);
      check(!e4.mid, `E4.mid: caret mid-word + Tab: the focus stays`);
      check(!e4.running, `E4.running: a command running + Tab: the focus stays`);
      check(e4.escTab, `E4.esc: Esc then Tab: the focus leaves`);
      check(e4.runningEsc, `E4.escRunning: a command running, Esc then Tab: the focus leaves`);
      check(e4.escShiftTab, `E4.escShift: Esc, then Shift-Tab (the Shift pressed between): the focus leaves (back)`);
      check(!e4.escKeyTab, `E4.escKey: Esc, another key, then Tab: the focus stays (the way out is Esc right before Tab)`);
      check(e4.shift, `E4.shift: Shift-Tab: the focus leaves`);
      check(!e4.end, `E4.end: at a word's end + Tab: the focus stays (it completes)`);
      // (TH-C1: inside a quoted word that goes on after the caret: declined, nothing asked of the host, the focus stays)
      const rq0 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabRequests ?? 0`));
      const qline = "cat 'notes x'";
      const qleft = await leaves(() => set(qline, 10), T_);
      const rq1 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabRequests ?? 0`));
      check(!qleft && (await value()) === qline && rq1 === rq0, `E4.qmid: Tab inside a quoted word, before its space: declined (focus left ${qleft}, ${JSON.stringify(await value())}, ${rq1 - rq0} requests)`);
      // E5 a late listing inserts nothing
      await evaluate(`window.__sbTermTabDelayMs = 400`);
      const req0 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabRequests ?? 0`));
      await set("cat no"); await key("Tab"); await sleepMs(50);
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "x", text: "x", unmodifiedText: "x", windowsVirtualKeyCode: 88 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "x", windowsVirtualKeyCode: 88 });
      await sleepMs(900);
      const e5a = await value(), req1 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabRequests ?? 0`));
      check(e5a === "cat nox" && req1 === req0 + 1, `E5.a: more typing during a slow listing: ${JSON.stringify(e5a)}, ${req1 - req0} request`);
      await set("cat no"); await key("Tab"); await sleepMs(50);
      await run("cd sub");
      await sleepMs(900);
      check((await value()) === "" && !(await evaluate(`window.__lines(0, window.__cursorLine()).some((l) => /notes\\.csv\\s+nox?$/.test(l))`)), `E5.b: a cd during a slow listing: nothing inserted (${JSON.stringify(await value())})`);
      await run("cd /e2e");
      // E5.d: history's Up then Down back to the same text during a slow listing: superseded, nothing inserted
      const ab0 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabAborts ?? 0`));
      await set("cat no"); await key("Tab"); await sleepMs(50);
      await key("ArrowUp"); await key("ArrowDown");
      const back = await value();
      await sleepMs(900);
      const ab1 = Number(await evaluate(`document.querySelector(".sb-term").dataset.tabAborts ?? 0`));
      check(back === "cat no" && (await value()) === "cat no" && ab1 === ab0 + 1, `E5.d: Up then Down back to the same text during a slow listing: ${JSON.stringify(await value())}, ${ab1 - ab0} abort`);
      // E6 colours
      const c6 = await run("ls");
      const c6l = await run("ls -l"), c6p = await run("ls | cat"), c6r = await run("ls > out.txt; cat out.txt");
      void c6l; void c6p;
      const cSub = await run("ls"), subC = await colourOf("sub"), csvC = await colourOf("notes.csv");
      check(cSub.status === "done" && subC === 4 && csvC === -1, `E6.ls: ls colours the folder sub (palette ${subC}), not a data file (${csvC})`);
      await run("ls | cat");
      const pipeC = await colourOf("sub");
      check(pipeC === -1 && c6r.status === "done", `E6.plain: ls | cat (and ls -l, ls > f, as complete.ts decides): no colour (${pipeC})`);
      await evaluate(`window.__sbTermTabDelayMs = 0`);
      // E7 help and compgen
      const h = await run("help"), hls = await run("help ls"), hno = await run("help nosuch"), cg = await run("compgen -c ca"), cz = await run("compgen -c zz"), cp = await run("echo x | compgen -c");
      check(/\bopen\b/.test(h.out) && /\bls\b/.test(h.out) && /\bcd\b/.test(h.out) && h.status === "done", `E7.help: help lists open, ls, cd (${h.status})`);
      check(/^ls - list directory contents/.test(hls.out), `E7.name: help ls shows ls's usage (${JSON.stringify(hls.out.slice(0, 60))})`);
      check(hno.status === "exit 1", `E7.none: help nosuch: exit 1 (${hno.status})`);
      check(cg.out === "caller\ncat\n" && cz.status === "exit 1" && cp.out === "", `E7.compgen: compgen -c ca ${JSON.stringify(cg.out)}; zz ${cz.status}; in a pipe bash's ${JSON.stringify(cp.out)}`);
      // E5.c last: the panel ended while a slow listing is in flight: nothing inserted anywhere, no block
      await evaluate(`window.__sbTermTabDelayMs = 400`);
      await set("cat no"); await key("Tab"); await sleepMs(50);
      // (the input and the root kept by reference: the close must abort the listing and leave the input as it was)
      await evaluate(`window.__e5c = { ed: window.__sbTerm.editor, root: document.querySelector(".sb-term"), ab: Number(document.querySelector(".sb-term").dataset.tabAborts ?? 0) }`);
      await evaluate(`window.confirm = () => true; document.querySelector("#termendbtn, [data-sbb=termend]").click()`);
      await sleepMs(900);
      const e5c = await evaluate(`({ v: window.__e5c.ed.buf, ab: Number(window.__e5c.root.dataset.tabAborts ?? 0) - window.__e5c.ab, left: !!document.querySelector(".sb-term") })`);
      check(e5c && e5c.v === "cat no" && e5c.ab === 1 && !e5c.left, `E5.c: the session ended during a slow listing: aborted, the input untouched, nothing left (${JSON.stringify(e5c)})`);
      await evaluate(`window.__sbTermTabDelayMs = 0`);
    }
  }
  ws.close();
} finally {
  // (its whole process group: the renderer and GPU processes too, not only the main one)
  try { if (chrome?.pid) process.kill(-chrome.pid, "SIGKILL"); } catch {}
  for (const s of servers) s.kill("SIGKILL");
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
if (fails.length) {
  console.log(`test-panel-app: ${fails.length} of ${checks} FAILED`);
  process.exit(1);
}
console.log(`test-panel-app: all ${checks} checks pass`);
