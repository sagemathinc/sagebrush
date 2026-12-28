// The tools with which an agent looks at its own work and shows it (host/src/tools/check-tools.ts), on an assembled host
// with stand-ins for Claude Code and for the sagebrush program: a .tex built, its problems by address and line and a page
// as a picture; a notebook's cells run, its failures by cell; a file opened beside the chat, an event of the running
// turn. What runs ends in time, with its turn and with the host, everything it started too; one at a time in a
// conversation; and no notebook is run here for an agent that's held back.
//   bun host/test/test-check-tools.mjs
// ci: checks.1 order=92 runner=bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { Place } from "../src/files/place.ts";
import { regularBytes } from "../src/files/regular.ts";
import { claudeQuiet, codexQuiet } from "../src/tools/agent-config.ts";
import { openCalls } from "../src/tools/calls.ts";
import { registerCheckTools } from "../src/tools/check-tools.ts";
import { registerFileTools } from "../src/tools/file-tools.ts";
import { ToolTable } from "../src/tools/table.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("check-tools");
const home = realpathSync(tempHome("sbct-")), away = realpathSync(tempHome("sbcta-")), tmp = join(home, "tmp");
const STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const HOLD = process.env.STUB_HOLD = join(home, "hold");
for (const d of ["work/paper", "docs", "tmp"]) mkdirSync(join(home, d), { recursive: true });
process.env.TMPDIR = tmp;

// (the program's stand-in: what it's given is in RAN; a word in the file's text says what it does)
const RAN = join(home, "ran.log"), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from("page two")]);
writeFileSync(join(home, "sb.mjs"), `
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
const a = process.argv.slice(2), file = a[2], text = readFileSync(file, "utf8"), at = (n) => a[a.indexOf(n) + 1];
const child = /child/.test(text) ? spawn("sleep", ["300"], { stdio: "inherit" }).pid : undefined;
appendFileSync(${JSON.stringify(RAN)}, JSON.stringify({ a, cwd: process.cwd(), pid: process.pid, child, env: Object.keys(process.env) }) + "\\n");
if (/hang/.test(text)) await new Promise((r) => setTimeout(r, 60000));
if (/dies/.test(text)) { console.error("Error: no browser here"); process.exit(3); }
if (/flood/.test(text)) { for (;;) await new Promise((r) => process.stdout.write("x".repeat(1 << 16), r)); }
if (a[0] === "latex") {
  mkdirSync(at("--png"), { recursive: true }); writeFileSync(at("-o"), "<p>");
  const pages = [1, 2, 3].map((n) => { const f = at("--png") + "/p" + n + ".png"; writeFileSync(f, n === 2 ? Buffer.from(${JSON.stringify(PNG.toString("base64"))}, "base64") : "one"); return { file: f }; });
  if (/elsewhere/.test(text)) pages[0].file = ${JSON.stringify(join(home, "docs", "secret.png"))};
  console.log(JSON.stringify({ check: { class: "article", problems: /bad/.test(text) ? [{ severity: "error", file: "ch/one.tex", line: 7, message: "undefined \\\\foo" }, { severity: "warning", line: 2, message: "wide" }] : [] }, png: { pages } }));
} else console.log(JSON.stringify({ mode: "sage", cells: [{ n: 1, status: "ok" }, ...(/bad/.test(text) ? [{ n: 2, status: "failed", error: "Traceback\\nZeroDivisionError: division by zero" }, { n: 3, status: "not run" }] : [])] }));
if (child) setTimeout(() => process.exit(0), 50);
`);
const ran = () => (existsSync(RAN) ? readFileSync(RAN, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const alive = (pid) => { try { process.kill(pid, 0); } catch { return false; } try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8")); } catch { return true; } };
const file = (p, text) => { const f = p.startsWith("/") ? p : join(home, p); writeFileSync(f, text); return f; };
const command = [process.execPath, join(home, "sb.mjs")];

const opts = { dir: join(home, ".sagebrush-host"), name: "lab", home, work: join(home, "work"), origins: ["http://127.0.0.1:1"], site: "http://127.0.0.1:1", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, kernels: { command: () => command }, log: () => {}, port: 0 };
const H = startHost(opts);
const A = H.chats.create("claude", "work").id, B = H.chats.create("claude", "other").id;
const call = (name, a, chat = A) => H.tools.call(chat, name, a);
const shown = (chat = A) => H.chats.get(chat).after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "artifact").map((e) => e.params.event);
let said = 0;
/** a turn that runs until end() */
const turn = async (chat = A) => { writeFileSync(HOLD, "work on it"); H.chats.send(chat, { id: `m${++said}`, text: `work on it ${said}` }); await until(() => H.chats.isRunning(chat)); };
const end = async (chat = A) => { writeFileSync(HOLD, "-none-"); await until(() => !H.chats.isRunning(chat), 20_000); };

// ================= a .tex built
{
  const doc = file("work/paper/doc.tex", "bad");
  const r = await call("latex_build", { path: "lab:~/work/paper/doc.tex", page: 2 }), run = ran().at(-1);
  ok(!r.isError && /^Built with errors: lab:~\/work\/paper\/doc\.tex: 1 error, 1 warning; 3 pages\./.test(r.text), "built: how many errors, warnings and pages", r);
  ok(r.text.includes("lab:~/work/paper/ch/one.tex:7: error: undefined \\foo") && r.text.includes("lab:~/work/paper/doc.tex:2: warning: wide"), "each problem by its file's address and its line", r.text);
  ok(r.images?.length === 1 && r.images[0].mimeType === "image/png" && r.images[0].data === PNG.toString("base64") && /page 2 of 3/.test(r.text), "the page asked for is the picture", r.images);
  ok(run.a.slice(0, 3).join() === `latex,render,${doc}` && run.cwd === join(home, "work", "paper"), "the program is given the file, in its folder", run);
  ok(!run.env.includes("SB_HOST_TOKEN") && readdirSync(join(home, "work", "paper")).join() === "doc.tex" && !readdirSync(tmp).some((n) => n.startsWith("sb-latex-build-")), "nothing is left beside the document, nor in the temporary folder", readdirSync(tmp));
  file("work/paper/ok.tex", "fine");
  const first = await call("latex_build", { path: "lab:~/work/paper/ok.tex" });
  ok(/^Built: .*0 errors, 0 warnings/.test(first.text) && first.images[0].data === Buffer.from("one").toString("base64"), "no problems, and no page said: the first", first);
  ok((await call("latex_build", { path: "lab:~/work/paper/ok.tex", page: 99 })).text.includes("page 3 of 3"), "a page past the end: the last");
  file("docs/secret.png", "private"); file("work/paper/else.tex", "elsewhere");
  ok(!(await call("latex_build", { path: "lab:~/work/paper/else.tex" })).images, "a picture that isn't this build's is never sent");
  file("work/paper/dies.tex", "dies");
  const dead = await call("latex_build", { path: "lab:~/work/paper/dies.tex" });
  ok(dead.isError && /didn't finish: Error: no browser here/.test(dead.text), "a build that fails: its own words", dead);
  const n = ran().length;
  for (const [path, why] of [["lab:~/docs/secret.png", /isn't a \.tex/], ["lab:~/work/paper/none.tex", /no such file/], ["cloud:/a.tex", /Cloud/], ["far:~/a.tex", /isn't this host/], ["work/paper/ok.tex", /bare path/], ["lab:~/.sagebrush-host/x.tex", /own folder/]]) {
    const x = await call("latex_build", { path }); ok(x.isError && why.test(x.text), `${path}: refused, and why`, x);
  }
  mkdirSync(join(home, "work", "dir.tex")); symlinkSync(join(home, ".sagebrush-host", "host-keys.json"), join(home, "work", "keys.tex"));
  ok(/isn't a file/.test((await call("latex_build", { path: "lab:~/work/dir.tex" })).text) && (await call("latex_build", { path: "lab:~/work/keys.tex" })).isError && ran().length === n, "a folder, or a link into the host's own folder: refused, nothing run", ran().slice(n));
}

// ================= a notebook checked
{
  const nb = file("work/a b.ipynb", "bad"), was = readFileSync(nb, "utf8");
  const r = await call("notebook_check", { path: "lab:~/work/a b.ipynb", timeout_s: 9 }), run = ran().at(-1);
  ok(!r.isError && /^Checked, with problems: .*: 3 code cells \(sage\), 2 not fine\./.test(r.text) && /cell 2: failed: ZeroDivisionError: division by zero\ncell 3: not run/.test(r.text), "a notebook: which cells failed, and their errors", r.text);
  ok(run.a.join("|") === `notebook|run|${nb}|--json|--timeout|9` && run.cwd === join(home, "work") && readFileSync(nb, "utf8") === was, "run in its folder, and never written into", run.a);
  file("work/fine.ipynb", "fine");
  ok(/^Checked: .*1 code cell \(sage\), none failed\./.test((await call("notebook_check", { path: "lab:~/work/fine.ipynb" })).text) && ran().at(-1).a.at(-1) === "60", "none failed; a cell has 60 seconds if nothing is said");
  // (held back: its agent runs it by its own program's rules)
  H.chats.set(B, { mode: "plan" });
  const n = ran().length, held = await call("notebook_check", { path: "lab:~/work/a b.ipynb" }, B);
  ok(held.isError && held.text.includes(`sagebrush notebook run '${nb}' --json --timeout 60`) && ran().length === n, "an agent that's held back: not run here, and it's told the command", held);
  ok(!(await call("latex_build", { path: "lab:~/work/paper/ok.tex" }, B)).isError, "…a build, which runs nothing of the document's, still is");
}

// ================= opened beside the chat
{
  file("docs/plan.md", "# Plan"); file(join(away, "log.txt"), "far away"); file(join(away, "raw.bin"), "a\0b"); file("work/pic.png", "png");
  const idle = await call("open", { path: "lab:~/docs/plan.md" });
  ok(idle.isError && /while your turn runs/.test(idle.text) && !shown().length, "no turn runs: nothing is opened", idle);
  await turn();
  const r = await call("open", { path: "lab:~/docs/plan.md" }), e = shown().at(-1);
  ok(!r.isError && e?.open === true && e.file === join(home, "docs", "plan.md") && e.title === "plan.md" && e.body === "", "a file of the home folder: shown in the running turn, by its path (the page reads it itself)", e);
  await call("open", { path: "lab:~/work/pic.png" });
  ok(shown().at(-1).path === "/pic.png" && shown().at(-1).body === "", "one in the working folder: by its path within it", shown().at(-1));
  await call("open", { path: `lab:${away}/log.txt` });
  ok(shown().at(-1).file === join(away, "log.txt") && shown().at(-1).body === "far away", "one outside the home folder: with its text", shown().at(-1));
  await call("open", { path: `lab:${away}/raw.bin` });
  ok(shown().at(-1).file === join(away, "raw.bin") && shown().at(-1).body === "", "…but for one that isn't text", shown().at(-1));
  const n = shown().length;
  ok(/isn't a file: only a file/.test((await call("open", { path: "lab:~/docs" })).text), "a folder: refused, and why");
  for (const path of ["lab:~/docs", "lab:~/none.txt", "lab:~/.sagebrush-host/host-keys.json", "lab:~/work/keys.tex"]) ok((await call("open", { path })).isError && shown().length === n, `${path}: not opened`);
  // (a pipe, and a device: neither ends. Read, the host would stand still until someone writes to the pipe, here after 4 s)
  if (process.platform !== "win32") {
    const pipe = join(away, "pipe"), tex = join(home, "work", "pipe.tex"); for (const f of [pipe, tex]) spawnSync("mkfifo", [f]);
    const w = spawnTracked("sh", ["-c", 'sleep 4; : > "$0"', pipe]), t0 = Date.now(), got = [];
    for (const p of [pipe, "/dev/zero", "/dev/tty"]) got.push((await call("open", { path: `lab:${p}` })).text);
    const ms = Date.now() - t0; w.kill("SIGKILL");
    ok(got.every((x) => /isn't a file: only a file/.test(x)) && ms < 2500 && shown().length === n, "a pipe or a device: refused at once, and the host goes on", [got, ms]);
    ok(/isn't a file/.test((await call("latex_build", { path: "lab:~/work/pipe.tex" })).text), "…nor built, whatever its name says");
    const st = "/proc/self/status";
    if (existsSync(st)) ok(regularBytes(st, 1 << 16)?.includes("Pid:") && regularBytes(st, 50) === null && regularBytes(pipe, 50) === null, "a file whose size is said to be 0: as much as was asked for, never more", regularBytes(st, 1 << 16)?.length);
  }
  symlinkSync(join(home, "docs", "plan.md"), join(home, "work", "link.md")); symlinkSync(join(away, "log.txt"), join(home, "docs", "far.txt"));
  await call("open", { path: "lab:~/work/link.md" });
  ok(shown().at(-1).file === join(home, "docs", "plan.md"), "a link: the file it leads to", shown().at(-1));
  await call("open", { path: "lab:~/docs/far.txt" });
  ok(shown().at(-1).file === join(home, "docs", "far.txt"), "…or the link itself, where that's the one in the home folder", shown().at(-1));
  // (asked as its end is written: too late too)
  const L = H.chats.get(A), log = L.append.bind(L); let atEnd = null;
  L.append = (m, p, ...more) => { const r = log(m, p, ...more); if (p.event?.type === "turn_finished") atEnd ??= H.chats.inTurn(A, { type: "artifact", id: "late", kind: "code", title: "late", body: "" }); return r; };
  await end();
  L.append = log;
  ok(atEnd === false && !shown().some((x) => x.id === "late"), "nothing is put into a turn that has just ended", atEnd);
  ok((await call("open", { path: "lab:~/docs/plan.md" })).isError, "the turn over: nothing more is opened in it");
}

// ================= what runs ends
{
  file("work/hang.ipynb", "hang child"); file("work/left.ipynb", "child"); file("work/flood.ipynb", "flood");
  await turn();
  const one = call("notebook_check", { path: "lab:~/work/hang.ipynb" }); await until(() => ran().at(-1).child);
  ok(H.kernels.count() === 0, "a notebook that's checked is none of the kernels the person's pages have");
  const p = ran().at(-1), two = await call("latex_build", { path: "lab:~/work/paper/ok.tex" });
  ok(two.isError && /still running/.test(two.text), "one at a time in a conversation", two);
  ok(!(await call("latex_build", { path: "lab:~/work/paper/ok.tex" }, B)).isError, "…another conversation's goes on beside it");
  ok(alive(p.pid) && alive(p.child), "(it runs)");
  await end();
  const r = await one;
  ok(r.isError && /stopped: the turn it was for ended/.test(r.text) && await until(() => !alive(p.pid) && !alive(p.child), 5000).then(() => true, () => false), "its turn ended: it's ended, and what it had started", r);
  const t0 = Date.now(), left = await call("notebook_check", { path: "lab:~/work/left.ipynb" }), c = ran().at(-1).child;
  ok(!left.isError && Date.now() - t0 < 10_000 && await until(() => !alive(c), 5000).then(() => true, () => false), "a program left running by one that's done is ended too, and doesn't hold its report back", { left, ms: Date.now() - t0 });
}
{
  // (the limits, small)
  const T = new ToolTable(), place = new Place({ home, dir: join(home, ".sagebrush-host") }), files = registerFileTools(T, { place, placeName: () => "lab" });
  let program = command;
  const seen = [];
  const K = registerCheckTools(T, { place, files, placeName: () => "lab", work: join(home, "work"), command: () => program, held: () => false, show: () => true, shown: () => false, onProcess: (pid, runs) => seen.push([pid, runs]), limits: { checkMs: 1500, buildMs: 1500, out: 1 << 20, atOnce: 2 } });
  const late = await T.call("a", "notebook_check", { path: "lab:~/work/hang.ipynb" }), p = ran().at(-1);
  ok(late.isError && /didn't finish in time/.test(late.text) && await until(() => !alive(p.pid) && !alive(p.child), 5000).then(() => true, () => false), "past its time: ended, with what it started", late);
  ok(seen.length === 2 && seen[0][0] === p.pid && seen[0][1] === true && seen[1][0] === p.pid && seen[1][1] === false, "the host knows of it while it runs", seen);
  const much = await T.call("a", "notebook_check", { path: "lab:~/work/flood.ipynb" }), f = ran().at(-1).pid;
  ok(much.isError && /more than this host reads/.test(much.text) && await until(() => !alive(f), 5000).then(() => true, () => false), "one that prints without end: ended", much);
  const runs = ["a", "b"].map((c) => T.call(c, "notebook_check", { path: "lab:~/work/hang.ipynb" }));
  const third = await T.call("c", "notebook_check", { path: "lab:~/work/fine.ipynb" });
  ok(third.isError && /2 builds and checks are running/.test(third.text), "too many at once on the host: refused, and why", third);
  K.stop();
  ok((await Promise.all(runs)).every((r) => r.isError && /stopped/.test(r.text)), "the host stops: they end");
  program = null;
  ok(/isn't on this host/.test((await T.call("a", "notebook_check", { path: "lab:~/work/fine.ipynb" })).text), "no sagebrush program here: it says so");
  program = [join(home, "not-there")];
  const none = await T.call("a", "notebook_check", { path: "lab:~/work/fine.ipynb" });
  ok(none.isError && /couldn't be run \(ENOENT\)/.test(none.text) && !(await T.call("a", "latex_build", { path: "lab:~/work/paper/ok.tex" })).text.includes("still running"), "…and one that can't be started: said, and nothing is taken to run", none);
}

// ================= what a turn is about, for the person's list of turns
{
  const metas = () => H.chats.get(A).after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_meta"), say = (a) => call("turn_meta", a);
  ok((await say({ subject: "Too early" })).isError && !metas().length, "no turn runs: there's none to describe");
  await turn();
  const one = await say({ subject: "Fixed\n the  build\u2028now", priority: "high" });
  ok(!one.isError && /Fixed the build now/.test(one.text) && metas().at(-1).params.event.subject === "Fixed the build now" && metas().at(-1).params.event.priority === "high", "its subject, one line, and its priority: in the running turn", metas().at(-1)?.params);
  await say({ subject: "x".repeat(300) });
  ok(metas().at(-1).params.event.subject.length === 120 && !("priority" in metas().at(-1).params.event), "a long one is cut, and what isn't said again stays", metas().at(-1).params);
  const n = metas().length, no = await Promise.all([{}, { priority: "urgent" }, { subject: 7 }].map(say));
  ok(no.every((r) => r.isError) && metas().length === n, "nothing said, or a priority that isn't one: refused", no);
  await end();
  ok((await say({ subject: "Too late" })).isError && metas().length === n && metas().every((e) => e.params.turn_id === metas()[0].params.turn_id), "the turn over: it stays as it was");
  ok(claudeQuiet.includes("mcp__sagebrush__turn_meta") && H.chats.claude.o.system(A).includes("turn_meta"), "an agent is told to say it, and never asks for leave to");
}

// ================= a call whose host was stopped after it was done, and before its answer was written down (tools/calls.ts)
{
  // (each tool there is, and what a second run of its call may do: a new one is decided on here)
  const AGAIN = {
    reads: ["ls", "read", "search", "latex_build", "chat_list", "chat_read", "chat_search", "find_message", "list_agents", "memory_search", "memory_index", "memory_read", "memory_brief", "board_read", "board_search", "watches", "sensors", "sensor_log"],
    once: ["ask_person", "withdraw_question", "turn_meta", "open", "send_message", "board_post", "board_reply", "board_done", "memory_write"],
    undefined: ["notebook_check", "write", "edit", "copy", "move", "trash", "board_claim", "memory_archive", "watch", "unwatch", "sensor_propose", "sensor_test", "sensor_pause", "sensor_delete", "notify_agent", "clone_agent"],
  };
  const wrong = [...H.tools.names().filter((t) => !AGAIN[String(H.tools.again(t))]?.includes(t)), ...Object.values(AGAIN).flat().filter((t) => !H.tools.names().includes(t)).map((t) => `no ${t}`)];
  ok(!wrong.length, "each tool says what a second run of its call does, as it's written down here", wrong);

  const dir = join(home, "kept-calls"), key = "k".repeat(43); let n = 0;
  /** The call is done, and its host gone before that's written down; `between`; then the next host is asked. */
  const twice = async (name, args, between, chat = A) => {
    const id = `0123456789abcdef.${++n}`; let first;
    const one = openCalls({ dir, tools: { again: (t) => H.tools.again(t), call: async (...a) => (first = await H.tools.call(...a)) }, at: (s) => { if (s === "done") throw new Error("gone"); } });
    await one.call(chat, key, id, name, args).catch(() => {}); await between?.();
    return [first, await openCalls({ dir, tools: H.tools }).call(chat, key, id, name, args)];
  };
  const events = (f, chat = A) => H.chats.get(chat).after(0, 1e9).filter(f), unknown = (r) => r.isError && /isn't known whether it was done/.test(r.text);
  const was = ran().length, [n1, n2] = await twice("notebook_check", { path: "lab:~/work/fine.ipynb" });
  ok(!n1.isError && unknown(n2) && ran().length === was + 1, "notebook_check: its cells run once, and the agent is told that nobody knows", [n1, n2, ran().length - was]);
  const [a1, a2] = await twice("ask_person", { questions: [{ question: "Which day?" }, { question: "Which room?" }] }, () => H.chats.dismiss(A, H.chats.openQuestions(A).find((q) => q.text === "Which day?").id)), its = events((e) => e.method === "chat.ask" && /Which (day|room)/.test(e.params.text));
  ok(its.length === 2 && H.chats.openQuestions(A).map((q) => q.text).join() === "Which room?" && a1.text === a2.text, "ask_person: a question the person closed meanwhile isn't asked again", [a1, a2, its.length]);
  // (it asked one of two: the other is asked)
  { const at = its[1].params.id, call = { id: "f".repeat(64), again: false, at: Date.now() }; await H.tools.call(A, "ask_person", { question: "One of two?" }, call); const r = await H.tools.call(A, "ask_person", { questions: [{ question: "One of two?" }, { question: "Two of two?" }] }, { ...call, again: true }); ok(events((e) => e.method === "chat.ask" && /of two/.test(e.params.text)).length === 2 && !r.isError, "…and what it hadn't come to is", [r, at]); }
  const [w1, w2] = await twice("withdraw_question", { id: "q999" }), open = H.chats.openQuestions(A)[0].id, [w3, w4] = await twice("withdraw_question", { id: open });
  ok(w1.isError && w1.text === w2.text && !w3.isError && w4.text === `${open} isn't open any more.`, "withdraw_question: one that never was isn't said to be closed", [w1, w2, w3, w4]);
  await turn();
  const metas = () => events((e) => e.params.event?.type === "turn_meta").length, m0 = metas(), s0 = shown().length;
  const [t1, t2] = await twice("turn_meta", { subject: "the budget", priority: "high" }), [o1, o2] = await twice("open", { path: "lab:~/work/fine.ipynb" });
  ok(metas() === m0 + 1 && !t2.isError && shown().length === s0 + 1 && !o2.isError && o1.text === o2.text, "turn_meta and open: one event each", [t1, t2, o1, o2, metas() - m0, shown().length - s0]);
  await end();
  H.messages.setAgent(A, { handle: "one", tags: ["t"] }); H.messages.setAgent(B, { handle: "two", tags: ["t"] });
  H.messages.setPaused(true);
  const [s1, s2] = await twice("send_message", { to: "@two", text: "urgent", within_minutes: 0.01 }, () => Bun.sleep(900)), r = H.messages.setPaused(false);
  ok(/^Held/.test(s1.text) && r.delivered === 0 && r.discarded === 1 && /the 0\.01 minutes it was good for are over/.test(s2.text) && !events((e) => e.params.text === "urgent", B).length, "send_message: good for as long as it was when it was first asked", [s1, s2, r]);
  const [d1, d2] = await twice("send_message", { to: "@two", text: "in time", within_minutes: 0.01 }, () => Bun.sleep(900));
  ok(/^Delivered/.test(d1.text) && /^Delivered/.test(d2.text) && events((e) => e.method === "chat.message" && e.params.text === "in time", B).length === 1, "…and one that was given in time was", [d1, d2]);
  const id = /^Posted as (\S+)\./.exec((await call("board_post", { title: "a task", text: "do this" }, B)).text)[1];
  await call("board_claim", { thread: id }, B);
  const [b1, b2] = await twice("board_claim", { thread: id, release: true });
  ok(/isn't claimed by you/.test(b1.text) && unknown(b2) && /claimed by @two/.test((await call("board_read", {})).text), "board_claim: nobody is told that another's claim was given back", [b1, b2]);
  const note = /^Kept as (\S+) /.exec((await call("memory_write", { kind: "fact", description: "one's own", body: "x" })).text)[1], [r1, r2] = await twice("memory_archive", { id: note }, () => H.memory.change(note, { archived: false }, { by: "person" }));
  ok(/^Archived/.test(r1.text) && unknown(r2) && !H.memory.get(note).archived, "memory_archive: a note the person brought back meanwhile isn't archived again", [r1, r2]);
}

// ================= the agent has them
{
  const words = H.chats.claude.o.system(A);
  ok(words.includes("latex_build builds a .tex") && words.includes("notebook_check runs a notebook"), "an agent is told to look at its work before it says it's done");
  ok(claudeQuiet.includes("mcp__sagebrush__open") && codexQuiet.some((x) => x.includes("tools.open.")) && !claudeQuiet.some((x) => /latex_build|notebook_check/.test(x)), "showing a file is never asked about; a build and a check are, in a mode that asks", claudeQuiet);
  // (a picture goes to the agent as one, through its own MCP server)
  const p = spawnTracked(process.execPath, [new URL("../src/tools/server.ts", import.meta.url).pathname], { env: { PATH: process.env.PATH, SB_HOST_URL: H.endpoint.url, SB_HOST_TOKEN: H.endpoint.tokenFor(A) }, stdio: ["pipe", "pipe", "inherit"] });
  let out = ""; p.stdout.on("data", (d) => { out += d; });
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "latex_build", arguments: { path: "lab:~/work/paper/ok.tex", page: 2 } } }) + "\n");
  await until(() => out.includes("\n"), 20_000);
  const c = JSON.parse(out.split("\n")[0]).result.content;
  ok(c.length === 2 && c[0].type === "text" && c[1].type === "image" && c[1].mimeType === "image/png" && c[1].data === PNG.toString("base64"), "the page is a picture in the tool's result over MCP", c.map((x) => x.type));
  p.kill();
}
H.stop();
done();
