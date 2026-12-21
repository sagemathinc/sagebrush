// The agent drivers (host/src/agents/claude.ts, codex.ts) against the stand-in programs (test/stubs/): a turn's events
// in the page's shapes, streamed text replaced by the whole message (never shown twice), steering, interrupting, errors
// (a failed result, a program that stops, a rate limit), tool rows, a file the agent wrote shown beside the chat (and
// not one outside its folder), the conversation's session started once and resumed after, private files at 0600 and
// never in argv, and Codex's thread, token use and rate limits.
//   bun host/test/test-drivers.mjs
// ci: checks.1 order=64 runner=bun
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver, placeTranscript, privateMode, transcriptPath } from "../src/agents/claude.ts";
import { CodexDriver, findRollout } from "../src/agents/codex.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("drivers");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const STUB_LOG = join(home, "stub.log");
process.env.STUB_LOG = STUB_LOG;
// (the host's own secrets in its environment: never passed on to an agent; its other settings are)
process.env.SB_RELAY_TOKEN = "relay-secret"; process.env.SAGEBRUSH_API_KEY = "api-secret"; process.env.SB_HOST_NAME = "test host";
const logLines = () => (existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms = 15_000) => Promise.race([p, sleep(ms).then(() => "timeout")]);
const collect = () => { const ev = []; return { ev, emit: (e) => ev.push(e), types: () => ev.map((e) => e.type) }; };
const textOf = (ev) => { const by = new Map(); for (const e of ev) if (e.type === "text_delta") { const k = `${e.message}@${e.revision}`; by.set(k, (by.get(k) ?? "") + e.text); } return by; };

// ================= Claude Code
{
  const cwd = join(home, "work"), priv = join(home, "private");
  mkdirSync(cwd, { recursive: true });
  const sessions = new Map(), transcripts = [], limits = [];
  let opts = {};
  const D = new ClaudeDriver({
    cwd, bin: () => join(STUBS, "claude"), privateDir: priv,
    mcp: (chat) => JSON.stringify({ mcpServers: { sagebrush: { command: "sb-mcp", args: [chat], env: { SB_TOKEN: "secret-token-123" } } } }),
    system: "You are a stub's agent.",
    session: (chat) => sessions.get(chat) ?? (sessions.set(chat, { id: `00000000-0000-4000-8000-${String(sessions.size).padStart(12, "0")}`, started: false }), sessions.get(chat)),
    started: (chat) => { sessions.get(chat).started = true; },
    opts: () => opts,
    onTranscript: (chat, f) => transcripts.push([chat, f]),
    onRateLimit: (account, info) => limits.push([account, info]),
  });

  // (a turn)
  const a = collect();
  const t = D.turn("c1", "t1", "hello there", a.emit);
  ok((await within(t.done)) === "completed" && t.ended, "a turn completes");
  const ty = a.types();
  ok(ty[0] === "turn_started" && ty.includes("turn_info") && ty.at(-1) === "turn_finished" && a.ev.at(-1).outcome === "completed", "its events: turn_started, turn_info, …, turn_finished completed", ty);
  ok(a.ev.find((e) => e.type === "turn_info")?.model === "stub-model", "turn_info names the model Claude Code says it runs");
  const texts = textOf(a.ev);
  const streamed = [...texts].find(([k]) => k.endsWith("@1")), whole = [...texts].find(([k]) => k.endsWith("@2"));
  ok(streamed?.[1] === "stub reply to: hello there" && whole?.[1] === "stub reply to: hello there" && streamed[0].split("@")[0] === whole[0].split("@")[0], "the reply streamed (revision 1), then the whole message as revision 2 of the same id: shown once", [...texts]);
  const u = a.ev.find((e) => e.type === "turn_usage")?.usage;
  ok(u?.input_tokens === 11 && u.output_tokens === 7 && u.cache_read_tokens === 3 && u.cache_write_tokens === 2, "turn_usage from the result", u);

  // (how it was started)
  const run1 = logLines().filter((l) => l.argv)[0];
  const argv = run1.argv, joined = argv.join(" ");
  ok(argv.includes("--session-id") && argv[argv.indexOf("--session-id") + 1] === sessions.get("c1").id && !argv.includes("--resume"), "the first process starts the conversation's own session (--session-id)");
  ok(sessions.get("c1").started === true, "…and the host is told it started");
  ok(!joined.includes("secret-token-123") && !joined.includes("You are a stub's agent"), "the MCP config's token and the instructions are never in argv (ps shows argv to every user)");
  const mcpFile = argv[argv.indexOf("--mcp-config") + 1], sysFile = argv[argv.indexOf("--append-system-prompt-file") + 1];
  ok(readFileSync(mcpFile, "utf8").includes("secret-token-123") && (statSync(mcpFile).mode & 0o777) === 0o600 && (statSync(sysFile).mode & 0o777) === 0o600 && (statSync(join(mcpFile, "..")).mode & 0o777) === 0o700, "…they're in files only this user can read (0600, in a 0700 folder)");
  ok(!run1.sbNames.includes("SB_RELAY_TOKEN") && !run1.sbNames.includes("SAGEBRUSH_API_KEY") && run1.sbNames.includes("SB_HOST_NAME"), "the host's own secrets (its relay token, any SB_/SAGEBRUSH_ token or key) are not in the agent's environment; its other settings are", run1.sbNames);
  ok(run1.cwd === cwd && run1.env.DISABLE_AUTOUPDATER === "1" && argv.includes("--dangerously-skip-permissions") && argv.includes("--include-partial-messages"), "run in the working folder, its own updater off, stream-json with partial messages");

  // (the same process for the next turn; a model change restarts it on the same session, resumed)
  const b = collect();
  await within(D.turn("c1", "t2", "again", b.emit).done);
  ok(logLines().filter((l) => l.argv).length === 1, "the next turn: the same process (no new one)");
  opts = { model: "opus", effort: "high" };
  await within(D.turn("c1", "t3", "with opus", collect().emit).done);
  const run2 = logLines().filter((l) => l.argv)[1]?.argv ?? [];
  ok(run2.includes("--resume") && run2[run2.indexOf("--resume") + 1] === sessions.get("c1").id && run2[run2.indexOf("--model") + 1] === "opus" && run2[run2.indexOf("--effort") + 1] === "high", "another model or thinking level: a new process resuming the same session, with --model and --effort", run2);
  opts = {};

  // (steering: a second message into a running turn; the turn ends once, after both)
  const s = collect();
  const ts = D.turn("c2", "t4", "slow start", s.emit);
  await sleep(300);
  ok(ts.steer("and also this") === true, "a message while the turn runs: steered into it");
  ok((await within(ts.done)) === "completed" && s.ev.filter((e) => e.type === "turn_finished").length === 1, "the turn ends once, after both");
  const st = [...textOf(s.ev).values()];
  ok(st.some((x) => x === "stub reply to: slow start") && st.some((x) => x === "stub reply to: and also this"), "both answered in the same turn", st);
  ok(ts.steer("too late") === false, "a steer after the turn ended: refused (the host starts a new turn)");

  // (interrupt)
  const i = collect();
  const ti = D.turn("c3", "t5", "slow and stopped", i.emit);
  await sleep(300);
  ti.interrupt();
  ok((await within(ti.done)) === "interrupted" && !D.running("c3"), "interrupted: the turn ends 'interrupted' and its process is stopped");
  await sleep(1800);
  ok(!i.ev.some((e) => e.type === "text_delta"), "nothing from the stopped process arrives after");

  // (errors)
  const f = collect();
  ok((await within(D.turn("c4", "t6", "fail now", f.emit).done)) === "error" && f.ev.find((e) => e.type === "turn_error")?.message === "stub failure", "an error result: turn_error with its words, then error");
  const c = collect();
  ok((await within(D.turn("c5", "t7", "crash", c.emit).done)) === "error" && /something broke/.test(c.ev.find((e) => e.type === "turn_error")?.message ?? ""), "the program stops mid-turn: an error with the last of its stderr", c.ev.find((e) => e.type === "turn_error"));
  const l = collect();
  const tl = D.turn("c6", "t8", "limit me", l.emit, { id: "acct-2", configDir: join(home, "acct2") });
  ok((await within(tl.done)) === "error" && tl.limited === true && limits.some(([acc, info]) => acc === "acct-2" && info.status === "rejected"), "a rate limit: the turn is marked limited, and the pool hears it for that account", limits);
  ok(logLines().filter((x) => x.argv).at(-1).env.CLAUDE_CONFIG_DIR === join(home, "acct2"), "an account's own config folder: CLAUDE_CONFIG_DIR");
  const th = collect();
  await within(D.turn("c7", "t9", "think first", th.emit).done);
  ok(th.ev.some((e) => e.type === "thinking_delta" && e.text === "stub thinking"), "thinking: a thinking_delta");

  // (a tool call, and the file it wrote shown beside the chat; one outside the folder isn't)
  const w = collect();
  await within(D.turn("c8", "t10", "tool notes/plan.md", w.emit).done);
  const started = w.ev.find((e) => e.type === "tool_call_started"), finished = w.ev.find((e) => e.type === "tool_call_finished");
  ok(started?.tool === "Wrote" && started.summary === "notes/plan.md" && finished?.status === "ok" && /File created/.test(finished.summary) && typeof finished.duration_ms === "number", "a tool call: started and finished rows, in words", [started, finished]);
  const art = w.ev.find((e) => e.type === "artifact");
  ok(art?.kind === "markdown" && art.path === "/notes/plan.md" && /written by the stub/.test(art.body), "the file it wrote: shown beside the chat, its text", art);
  const outside = join(home, "outside.txt");
  writeFileSync(outside, "not yours");
  symlinkSync(outside, join(cwd, "link.txt"));
  const w2 = collect();
  await within(D.turn("c9", "t11", "tool link.txt", w2.emit).done);
  ok(!w2.ev.some((e) => e.type === "artifact"), "a file reached through a link out of the working folder: never shown");
  ok(transcripts.length === 0 || transcripts.every(([, f]) => f.startsWith(join(home))), "(transcripts are only read where Claude Code keeps them)");

  // (a private folder that isn't this user's own real folder: refused, nothing written there)
  const elsewhere = join(home, "elsewhere"); mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(priv, "c10"));
  const pv = collect();
  ok((await within(D.turn("c10", "t12", "hello", pv.emit).done)) === "error" && /isn't this user's private folder/.test(pv.ev.find((e) => e.type === "turn_error")?.message ?? "") && !existsSync(join(elsewhere, "mcp.json")), "a private folder that's a link elsewhere: refused, and nothing written through it", pv.ev.find((e) => e.type === "turn_error"));
  mkdirSync(join(priv, "c11"), { mode: 0o755 });
  await within(D.turn("c11", "t13", "hello", collect().emit).done);
  ok((statSync(join(priv, "c11")).mode & 0o777) === 0o700, "one of this user's that others could read: made private (0700) before anything goes in");

  ok(privateMode(0o40700, "linux") && !privateMode(0o40750, "linux") && !privateMode(0o40707, "darwin") && privateMode(0o40666, "win32"), "private by its mode bits: owner only, on Linux and macOS; on Windows the bits don't reflect ACLs and aren't read");

  // (drop: an idle process ends now; one mid-turn ends when its turn does)
  D.drop("c1");
  ok(!D.running("c1"), "drop: an idle conversation's process ends");
  D.stopAll();
}

// ---- a transcript put back where Claude Code looks for it
{
  const kept = join(home, "kept.jsonl");
  writeFileSync(kept, '{"x":1}\n');
  const cfg = join(home, "cfg");
  placeTranscript(kept, "/w/a b", "sess-1", cfg);
  const to = transcriptPath("/w/a b", "sess-1", cfg);
  ok(to === join(cfg, "projects", "-w-a-b", "sess-1.jsonl") && readFileSync(to, "utf8") === '{"x":1}\n', "the host's copy of a transcript: put where Claude Code looks for it (the folder's name, every other character as -)");
}

// ================= Codex
{
  const cwd = join(home, "cx-work"), codexHome = join(home, "codex-home");
  mkdirSync(cwd, { recursive: true });
  const threads = new Map(), rollouts = [], limits = [];
  const mk = () => new CodexDriver({
    cwd, bin: () => join(STUBS, "codex"), overrides: ["-c", "model_instructions_file=/dev/null"],
    thread: (chat) => threads.get(chat), setThread: (chat, th) => threads.set(chat, th),
    onRollout: (chat, f, rel) => rollouts.push([chat, f, rel]),
    onRateLimit: (account, info) => limits.push([account, info]),
  });
  const D = mk();
  const acct = { id: "cx", configDir: codexHome };
  const a = collect();
  const t = D.turn("k1", "t1", "hello codex", a.emit, acct);
  ok((await within(t.done)) === "completed", "a Codex turn completes");
  ok([...textOf(a.ev).values()].includes("codex reply to: hello codex"), "its reply as text");
  const u = a.ev.find((e) => e.type === "turn_usage")?.usage;
  ok(u?.input_tokens === 6 && u.cache_read_tokens === 4 && u.output_tokens === 3, "token use: cached input counted once, as cache reads", u);
  ok(limits.some(([acc, i]) => acc === "cx" && i.rateLimitType === "five_hour" && i.utilization === 0.42 && i.status === "allowed") && limits.some(([, i]) => i.rateLimitType === "seven_day"), "rate limits: the 5-hour window and the week, as the pool reads Claude's", limits);
  const th = threads.get("k1");
  ok(typeof th === "string" && th.length > 0, "Codex's thread for the conversation: kept by the host");
  ok(rollouts.length === 1 && rollouts[0][2].startsWith("sessions/") && findRollout(codexHome, th) === rollouts[0][1], "the thread's rollout: reported after the turn, by its path under CODEX_HOME", rollouts);
  const started = logLines().filter((l) => l.argv && l.argv.at(-1) === "app-server");
  ok(started.length === 1 && started[0].argv.slice(0, 2).join(" ") === "-c model_instructions_file=/dev/null" && started[0].env.CODEX_HOME === codexHome && started[0].env.SB_CHAT === "k1", "started as `codex <overrides> app-server`, with the account's CODEX_HOME", started[0]);
  ok(logLines().some((l) => l.method === "thread/start"), "a new conversation: thread/start");
  ok(started[0].sbNames.includes("SB_CHAT") && !started[0].sbNames.includes("SB_RELAY_TOKEN") && !started[0].sbNames.includes("SAGEBRUSH_API_KEY"), "Codex too: the host's secrets stripped, its conversation's id given", started[0].sbNames);

  // (a command, steering, interrupting, failing)
  const c = collect();
  await within(D.turn("k1", "t2", "cmd please", c.emit, acct).done);
  const cs = c.ev.find((e) => e.type === "tool_call_started"), cf = c.ev.find((e) => e.type === "tool_call_finished");
  ok(cs?.tool === "Ran command" && cs.summary === "echo hi" && cf?.status === "ok" && /hi/.test(cf.body), "a command: its rows, the command itself (not bash -lc) and its output", [cs, cf]);
  const s = collect();
  const ts = D.turn("k1", "t3", "slow one", s.emit, acct);
  await sleep(400);
  ok(ts.steer("one more thing") === true, "a message while the turn runs: turn/steer");
  ok((await within(ts.done)) === "completed" && [...textOf(s.ev).values()].includes("steered: one more thing"), "…answered in the same turn", [...textOf(s.ev).values()]);
  const i = collect();
  const ti = D.turn("k1", "t4", "slow again", i.emit, acct);
  await sleep(400);
  ti.interrupt();
  ok((await within(ti.done)) === "interrupted", "interrupted: turn/interrupt, the turn ends 'interrupted'");
  const f = collect();
  const tf = D.turn("k1", "t5", "fail please", f.emit, acct);
  ok((await within(tf.done)) === "error" && f.ev.find((e) => e.type === "turn_error")?.message === "stub failed", "a failed turn: turn_error with Codex's words");

  // (a new process for the conversation resumes its thread)
  D.stopAll();
  const D2 = mk();
  await within(D2.turn("k1", "t6", "after restart", collect().emit, acct).done);
  const resumes = logLines().filter((l) => l.method === "thread/resume");
  ok(resumes.length === 1 && resumes[0].params.threadId === th && threads.get("k1") === th, "a new process: thread/resume of the conversation's own thread");
  process.env.STUB_NO_RESUME = "1";
  D2.stopAll();
  const D3 = mk();
  await within(D3.turn("k1", "t7", "thread gone", collect().emit, acct).done);
  ok(threads.get("k1") !== th && logLines().filter((l) => l.method === "thread/start").length === 2, "a thread Codex no longer has: a new thread started, and kept");
  delete process.env.STUB_NO_RESUME;
  D3.stopAll();
}
done();
