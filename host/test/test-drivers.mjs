// The agent drivers (host/src/agents/claude.ts, codex.ts) against the stand-in programs (test/stubs/): a turn's events
// in the page's shapes, streamed text replaced by the whole message (never shown twice), steering, interrupting, errors
// (a failed result, a program that stops, a rate limit), tool rows, a file the agent wrote shown beside the chat (and
// not one outside its folder), the conversation's session started once and resumed after, private files at 0600 and
// never in argv, and Codex's thread, token use and rate limits.
//   bun host/test/test-drivers.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { ClaudeDriver, findTranscript, placeTranscript, privateMode, transcriptPath } from "../src/agents/claude.ts";
import { CodexDriver, findRollout } from "../src/agents/codex.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("drivers");
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const STUB_LOG = join(home, "stub.log");
process.env.STUB_LOG = STUB_LOG;
// (the stand-ins keep their transcripts in folders of this run's own)
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude"), CODEX_HOME: join(home, "codex") });
// (the host's own secrets in its environment: never passed on to an agent; its other settings are)
process.env.SB_RELAY_TOKEN = "relay-secret"; process.env.SAGEBRUSH_API_KEY = "api-secret"; process.env.SB_HOST_NAME = "test host";
const logLines = () => (existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms = 15_000) => Promise.race([p, sleep(ms).then(() => "timeout")]);
/** a message into a turn, as soon as its program has said that the turn began (a steer before that is refused, and does nothing) */
const steered = async (turn, text) => { for (const end = Date.now() + 15_000; Date.now() < end; await sleep(20)) if (turn.steer(text)) return true; return false; };
const collect = () => { const ev = []; return { ev, emit: (e) => ev.push(e), types: () => ev.map((e) => e.type) }; };
/** a turn's thoughts as the page puts them together: deltas with nothing between them are one */
const thoughts = (ev) => { const out = []; let on = false; for (const e of ev) if (e.type === "thinking_delta") { if (on) out[out.length - 1] += e.text; else out.push(e.text); on = true; } else if ((e.type === "message_revised" && e.revision === 1) || e.type === "tool_call_started") on = false; return out; };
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
  ok(a.ev.find((e) => e.type === "turn_info")?.model === "claude-opus-5-6", "turn_info names the model Claude Code says it runs (none chosen: the default, by its exact ID)");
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
  ok(argv.filter((x) => x === "--model").length === 1 && argv[argv.indexOf("--model") + 1] === "claude-opus-5-6", "no model chosen: Claude Code is still given an exact one, --model claude-opus-5-6 (never its own alias's choice)", argv);
  ok(run1.cwd === realpathSync(cwd) && run1.env.DISABLE_AUTOUPDATER === "1" && run1.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY === "1" && argv.includes("--dangerously-skip-permissions") && argv.includes("--include-partial-messages"), "run in the working folder, its own updater and its own memory off, stream-json with partial messages");

  // (the same process for the next turn; a model change restarts it on the same session, resumed)
  const b = collect();
  await within(D.turn("c1", "t2", "again", b.emit).done);
  ok(logLines().filter((l) => l.argv).length === 1, "the next turn: the same process (no new one)");
  opts = { model: "opus", effort: "high" };
  await within(D.turn("c1", "t3", "with opus", collect().emit).done);
  const run2 = logLines().filter((l) => l.argv)[1]?.argv ?? [];
  ok(run2.includes("--resume") && run2[run2.indexOf("--resume") + 1] === sessions.get("c1").id && run2[run2.indexOf("--model") + 1] === "claude-opus-5-6" && run2[run2.indexOf("--effort") + 1] === "high", "another model or thinking level: a new process resuming the same session, with --model (\"opus\" as its exact ID) and --effort", run2);
  // (the same model by another name: the same exact ID, so the same process; another line's: a new one, with its ID)
  opts = { model: "claude-opus-5-6", effort: "high" };
  await within(D.turn("c1", "t3b", "same model, exact", collect().emit).done);
  ok(logLines().filter((l) => l.argv).length === 2, "\"opus\", then \"claude-opus-5-6\": the same model, the same process");
  opts = { model: "claude-haiku-4-5", effort: "high" };
  await within(D.turn("c1", "t3c", "an older haiku", collect().emit).done);
  const run3 = logLines().filter((l) => l.argv)[2]?.argv ?? [];
  ok(run3[run3.indexOf("--model") + 1] === "claude-haiku-5-5", "an older ID (claude-haiku-4-5): Claude Code started with its line's current one, --model claude-haiku-5-5", run3);
  // (Claude Code's own /model switches the process: a model chosen after it ends that process, even with the model it
  //  was started with, so the next turn starts one on that model; chosen with no /model since, the process is kept)
  const procs = () => logLines().filter((l) => l.argv).length;
  D.modelChosen("c1");
  await within(D.turn("c1", "t3d", "no switch yet", collect().emit).done);
  ok(procs() === 3, "a model chosen, no /model sent: the same process", procs());
  await within(D.turn("c1", "t3e", "/model sonnet", collect().emit).done);
  await within(D.turn("c1", "t3f", "on sonnet", collect().emit).done);
  ok(procs() === 3, "Claude Code's own /model, nothing chosen since: the same process", procs());
  D.modelChosen("c1");
  await within(D.turn("c1", "t3g", "chosen again", collect().emit).done);
  const run4 = logLines().filter((l) => l.argv)[3]?.argv ?? [];
  ok(procs() === 4 && run4[run4.indexOf("--resume") + 1] === sessions.get("c1").id && run4[run4.indexOf("--model") + 1] === "claude-haiku-5-5",
    "…then a model chosen (the same one it started with): a new process, resuming the same session, with --model claude-haiku-5-5", run4);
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
  ok(!i.ev.some((e) => e.type === "turn_error"), "an interrupted turn: no turn_error (only an error says one)");

  // (errors)
  const f = collect();
  ok((await within(D.turn("c4", "t6", "fail now", f.emit).done)) === "error" && f.ev.find((e) => e.type === "turn_error")?.message === "stub failure", "an error result: turn_error with its words, then error");
  ok(f.ev.filter((e) => e.type === "turn_error").length === 1 && !a.ev.some((e) => e.type === "turn_error"), "exactly one turn_error for an error, none for a completed turn");
  const c = collect();
  ok((await within(D.turn("c5", "t7", "crash", c.emit).done)) === "error" && /something broke/.test(c.ev.find((e) => e.type === "turn_error")?.message ?? ""), "the program stops mid-turn: an error with the last of its stderr", c.ev.find((e) => e.type === "turn_error"));
  const l = collect();
  const tl = D.turn("c6", "t8", "limit me", l.emit, { id: "acct-2", configDir: join(home, "acct2") });
  ok((await within(tl.done)) === "error" && tl.limited === true && limits.some(([acc, info]) => acc === "acct-2" && info.status === "rejected"), "a rate limit: the turn is marked limited, and the pool hears it for that account", limits);
  ok(logLines().filter((x) => x.argv).at(-1).env.CLAUDE_CONFIG_DIR === join(home, "acct2"), "an account's own config folder: CLAUDE_CONFIG_DIR");
  // (how much of the subscription is used: its answer to get_usage as a turn ends, in percent and with ISO times)
  process.env.STUB_RATE_LIMITS = JSON.stringify({ five_hour: null, seven_day: { utilization: 37, resets_at: "2027-01-15T08:00:00+00:00" }, seven_day_opus: { utilization: 100, resets_at: "2027-01-15T08:00:00+00:00" } });
  limits.length = 0;
  const usedDone = await within(D.turn("c-used", "t-used", "hello", collect().emit, { id: "used", configDir: join(home, "acct-used") }).done);
  for (let i = 0; i < 250 && !limits.length; i++) await sleep(20);
  ok(usedDone === "completed" && JSON.stringify(limits) === JSON.stringify([["used", { rateLimitType: "five_hour", utilization: 0, resetsAt: 0, none: true }], ["used", { rateLimitType: "seven_day", utilization: 0.37, resetsAt: Date.parse("2027-01-15T08:00:00Z") / 1000 }], ["used", { rateLimitType: "seven_day_opus", utilization: 1, resetsAt: Date.parse("2027-01-15T08:00:00Z") / 1000, model: "opus" }]]), "as a turn ends, how much of the subscription is used is asked for and told: the windows it says, with no status, that there's no 5-hour one, and a model's own week by its name", limits);
  delete process.env.STUB_RATE_LIMITS;
  {
    const asked = [], q = D.query; D.query = (_me, r) => asked.push(r.subtype);
    const proc = (waits, configDir) => ({ paid: "plan", account: { id: "x", configDir }, asks: { waited: () => waits } }), a = proc(true, "/one"), b = proc(false, "/one");
    D.askLimits(a); const waiting = asked.length; a.asks = b.asks; D.askLimits(a); D.askLimits(b); const of = asked.length; D.askLimits(proc(false, "/two")); D.askLimits({ ...proc(false, "/three"), paid: "key" }); D.query = q;
    ok(waiting === 0 && of === 1, "…not while a person's answer is awaited, and at most once a minute for a sign-in, whichever chats use it", [waiting, of]);
    ok(asked.join() === "get_usage,get_usage", "…another sign-in by itself, and never of a key", asked);
    // (a session that goes on is asked what it had used: with a key, nothing of the answer is a subscription's)
    const RATE = JSON.stringify({ five_hour: { utilization: 12, resets_at: "2027-01-15T08:00:00+00:00" }, seven_day: null }), resumed = async (n, key) => {
      const its = { id: `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`, started: false }, at = { id: "x", configDir: join(home, `resumed-${n}`) };
      const mk = () => new ClaudeDriver({ cwd, bin: () => join(STUBS, "claude"), privateDir: priv, mcp: () => "{}", system: "stub", session: () => its, started() { its.started = true; }, onRateLimit: (account, info) => limits.push([account, info]) });
      process.env.STUB_RATE_LIMITS = RATE; if (key) process.env.ANTHROPIC_API_KEY = "x";
      const first = mk(); let second;
      try {
        await within(first.turn("c", "t1", "hello", collect().emit, at).done); first.stopAll(); await sleep(300); limits.length = 0; second = mk();
        const how = await within(second.turn("c", "t2", "hello", collect().emit, at).done); await sleep(400);
        return [how, logLines().filter((x) => x.argv).at(-1).argv.includes("--resume"), limits.length].join();
      } finally { delete process.env.STUB_RATE_LIMITS; delete process.env.ANTHROPIC_API_KEY; first.stopAll(); second?.stopAll(); }
    };
    const [plan, key] = [await resumed(1, false), await resumed(2, true)];
    ok(plan === "completed,true,1" && key === "completed,true,0", "a chat that goes on in a new process: asked once, not again as its turn ends; with a key nothing is taken from the answer", [plan, key]);
    limits.length = 0; D.limits(b, undefined); D.limits(b, { rate_limits: { five_hour: { utilization: "x", resets_at: "never" } } });
    ok(!limits.length, "…and an answer with nothing usable in it says nothing", limits);
  }
  const th = collect();
  await within(D.turn("c7", "t9", "think first", th.emit).done);
  ok(th.ev.some((e) => e.type === "thinking_delta" && e.text === "stub thinking"), "thinking: a thinking_delta");
  const tt = collect();
  await within(D.turn("c7", "t9b", "think twice", tt.emit).done);
  ok(JSON.stringify(thoughts(tt.ev)) === JSON.stringify(["thought one\n\nthought two"]), "two thoughts in a row: a blank line between them, never run together", thoughts(tt.ev));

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
  const w3 = collect();
  writeFileSync(join(cwd, "notes", "denied.md"), "already there\n");
  await within(D.turn("c9b", "t11b", "toolfail notes/denied.md", w3.emit).done);
  ok(w3.ev.find((e) => e.type === "tool_call_finished")?.status === "error" && /permission denied/.test(w3.ev.find((e) => e.type === "tool_call_finished")?.summary ?? "") && !w3.ev.some((e) => e.type === "artifact"), "a Write that failed: an error row in words, and no file shown beside the chat", w3.ev.filter((e) => e.type.startsWith("tool")));
  ok(transcripts.length === 0 || transcripts.every(([, f]) => f.startsWith(join(home)) ), "(transcripts are only read where Claude Code keeps them)");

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
  ok(u?.input_tokens === 5 && u.cache_read_tokens === 4 && u.cache_write_tokens === 1 && u.output_tokens === 3, "token use: cached input counted once, as cache reads or writes", u);
  ok(limits.some(([acc, i]) => acc === "cx" && i.rateLimitType === "five_hour" && i.utilization === 0.42 && i.status === "allowed") && limits.some(([, i]) => i.rateLimitType === "seven_day"), "rate limits: the 5-hour window and the week, as the pool reads Claude's", limits);
  {
    const had = limits.length;
    D.rateLimits("cx", { primary: { usedPercent: 30, windowDurationMins: 10080, resetsAt: 1800500000 }, secondary: { usedPercent: 5, windowDurationMins: 43200, resetsAt: 1801000000 } });
    D.rateLimits("cx", { primary: { usedPercent: 30, windowDurationMins: 300, resetsAt: 1800000000 }, secondary: { usedPercent: 5, windowDurationMins: 10080, resetsAt: 1800500000 } });
    const got = JSON.stringify(limits.splice(had).map(([, i]) => i.rateLimitType ?? null));
    ok(got === '["seven_day","minutes_43200","five_hour","seven_day"]', "a plan with only a week, said first: the week, not the 5 hours; a month by its length; a plan with both, as said", got);
  }
  const th = threads.get("k1");
  ok(typeof th === "string" && th.length > 0, "Codex's thread for the conversation: kept by the host");
  ok(rollouts.length === 1 && rollouts[0][2].startsWith("sessions/") && findRollout(codexHome, th) === rollouts[0][1], "the thread's rollout: reported after the turn, by its path under CODEX_HOME", rollouts);
  // (its folder isn't gone through again for one that's known: here it can't be. Once the known one is gone, it's looked for)
  { const all = join(codexHome, "sessions"), one = rollouts[0][1], other = join(all, `rollout-other-${th}.jsonl`), aside = join(home, "aside.jsonl"); let known = null;
    chmodSync(all, 0o300); try { known = findRollout(codexHome, th); } catch (e) { known = String(e); } finally { chmodSync(all, 0o700); }
    renameSync(one, aside); writeFileSync(other, ""); const moved = findRollout(codexHome, th); rmSync(other); renameSync(aside, one);
    ok(known === one && moved === other && findRollout(codexHome, th) === one, "where it is is remembered while it's there, and looked for again once it isn't", [known, moved]); }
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
  ok(await steered(ts, "one more thing"), "a message while the turn runs: turn/steer");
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
  const c6 = collect(), end6 = await within(D2.turn("k1", "t6", "after restart", c6.emit, acct).done);
  const resumes = logLines().filter((l) => l.method === "thread/resume"), asked = () => logLines().map((l) => l.method).filter(Boolean).slice(-12);
  ok(resumes.length === 1 && resumes[0].params.threadId === th && threads.get("k1") === th, "a new process: thread/resume of the conversation's own thread", [end6, c6.ev.filter((e) => e.type === "turn_error"), asked()]);
  process.env.STUB_NO_RESUME = "1";
  D2.stopAll();
  const D3 = mk();
  const c7 = collect(), end7 = await within(D3.turn("k1", "t7", "thread gone", c7.emit, acct).done);
  ok(threads.get("k1") !== th && logLines().filter((l) => l.method === "thread/start").length === 2, "a thread Codex no longer has: a new thread started, and kept", [end7, c7.ev.filter((e) => e.type === "turn_error"), asked()]);
  delete process.env.STUB_NO_RESUME;
  D3.stopAll();
}
// ================= Claude Code: turns one at a time, each owning its own output (review round 1)
{
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const cwd = join(home, "work-r1"), priv = join(home, "private-r1"), cfg = join(home, "cfg-r1");
  mkdirSync(cwd, { recursive: true });
  const sessions = new Map(), transcripts = [];
  let throwTranscript = false, throwLimit = false;
  const mkD = (o = {}) => new ClaudeDriver({
    cwd, bin: () => join(STUBS, "claude"), privateDir: priv, mcp: () => "{}", system: "stub",
    session: (chat) => sessions.get(chat) ?? (sessions.set(chat, { id: `00000000-0000-4000-9000-${String(sessions.size).padStart(12, "0")}`, started: false }), sessions.get(chat)),
    started: (chat) => { sessions.get(chat).started = true; },
    onTranscript: (chat, f) => { if (throwTranscript) throw new Error("disk full"); transcripts.push([chat, f]); },
    onRateLimit: () => { if (throwLimit) throw new Error("pool file unwritable"); },
    ...o,
  });
  const D = mkD();
  const acct = { id: "r1", configDir: cfg };

  // (item 1: an error while a steer is still owed; the next turn gets only its own reply)
  const a = collect();
  const ta = D.turn("r1a", "t1", "slow fail now", a.emit, acct);
  await sleep(300);
  ok(ta.steer("extra words") === true, "(a steer while the first line is still running)");
  ok((await within(ta.done)) === "error", "the turn fails on its first line's error");
  const b = collect();
  ok((await within(D.turn("r1a", "t2", "next please", b.emit, acct).done)) === "completed", "the next turn completes");
  const bt = [...textOf(b.ev).values()];
  ok(bt.length > 0 && bt.every((x) => x === "stub reply to: next please"), "…with only its own reply: the failed turn's owed answer never reaches it", bt);

  // (item 2: a turn asked for while one runs waits for it; both settle, each with its own reply)
  const c1 = collect(), c2 = collect();
  const t1 = D.turn("r1b", "t3", "slow first", c1.emit, acct), t2 = D.turn("r1b", "t4", "second", c2.emit, acct);
  const [o1, o2] = await Promise.all([within(t1.done), within(t2.done)]);
  ok(o1 === "completed" && o2 === "completed", "two turns at once in one conversation: both settle", [o1, o2]);
  const x1 = [...textOf(c1.ev).values()], x2 = [...textOf(c2.ev).values()];
  ok(x1.every((x) => x === "stub reply to: slow first") && x2.every((x) => x === "stub reply to: second") && x1.length && x2.length, "…each with only its own reply", [x1, x2]);
  ok(c2.ev.findIndex((e) => e.type === "turn_started") >= 0 && c1.ev.at(-1).type === "turn_finished", "the second starts only after the first ended");

  // (item 3: a late interrupt of an ended turn never touches the next one)
  const tA = D.turn("r1c", "t5", "quick", collect().emit, acct);
  await within(tA.done);
  const cb = collect();
  const tB = D.turn("r1c", "t6", "slow new", cb.emit, acct);
  await sleep(300);
  tA.interrupt();
  ok((await within(tB.done)) === "completed" && [...textOf(cb.ev).values()].includes("stub reply to: slow new"), "an ended turn's interrupt, while the next runs: the next completes");

  // (item 4: drop, then stop: the turn ends interrupted at once, its process ends, nothing after)
  const D2 = mkD();
  const cs = collect();
  const ts = D2.turn("r1d", "t7", "slow and dropped", cs.emit, acct);
  await sleep(300);
  const pid = logLines().filter((l) => l.argv).at(-1).pid;
  D2.drop("r1d");
  const t0 = Date.now();
  D2.stopAll();
  ok((await within(ts.done, 1000)) === "interrupted" && Date.now() - t0 < 500, "dropped mid-turn, then the host stops: the turn ends interrupted at once");
  await sleep(1800);
  ok(!cs.ev.some((e) => e.type === "text_delta") && !alive(pid), "…its process ended, and nothing is delivered after", pid);
  ok((await within(D2.turn("r1d", "t8", "hello", collect().emit, acct).done, 2000)) === "interrupted", "a turn asked for after the host stopped: ends at once");

  // (item 6: the host's callbacks failing: the turn still settles, and says what wasn't kept)
  throwTranscript = true;
  const cp = collect();
  ok((await within(D.turn("r1e", "t9", "hello", cp.emit, acct).done)) === "completed" && cp.ev.some((e) => e.type === "turn_error" && e.code === "persist" && /disk full/.test(e.message)), "the transcript can't be kept: the turn settles, and says so", cp.ev.filter((e) => e.type === "turn_error"));
  throwTranscript = false;
  throwLimit = true;
  const tl = D.turn("r1f", "t10", "limit me", collect().emit, acct);
  ok((await within(tl.done)) === "error" && tl.limited === true, "the pool's callback failing: the limited turn still settles, limited");
  throwLimit = false;

  // (item 8: a working folder longer than Claude Code keeps in a project folder's name: its transcript found, and put
  //  back for a restart)
  let longCwd = home;
  while (longCwd.length < 344) longCwd = join(longCwd, "deep-folder-name-for-a-long-path".slice(0, Math.min(32, 344 - longCwd.length)));
  mkdirSync(longCwd, { recursive: true });
  const kept = join(home, "kept-long.jsonl");
  const lt = [];
  const mkL = () => mkD({ cwd: longCwd, onTranscript: (chat, f) => { lt.push(f); copyFileSync(f, kept); }, kept: () => kept });
  const L1 = mkL();
  ok((await within(L1.turn("r1g", "t11", "hello", collect().emit, acct).done)) === "completed" && lt.length === 1 && lt[0].length > 0, "a long working folder: the transcript is found where Claude Code put it", [longCwd.length, lt]);
  L1.stopAll();
  const L2 = mkL();
  const lr = collect();
  ok((await within(L2.turn("r1g", "t12", "after restart", lr.emit, acct).done)) === "completed" && [...textOf(lr.ev).values()].includes("stub reply to: after restart"), "…and a restart resumes it (no ENAMETOOLONG)", lr.ev.find((e) => e.type === "turn_error"));
  L2.stopAll();
  D.stopAll();
}

// ================= Codex: turns one at a time, each its own process's and account's (review round 1)
{
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const cwd = join(home, "cx-r1");
  mkdirSync(cwd, { recursive: true });
  const threads = new Map(), rollouts = [];
  let throwRollout = false;
  const mk = (o = {}) => new CodexDriver({
    cwd, bin: () => join(STUBS, "codex"), overrides: [],
    thread: (chat) => threads.get(chat), setThread: (chat, th) => threads.set(chat, th),
    onRollout: (chat, f, rel) => { if (throwRollout) throw new Error("disk full"); rollouts.push([chat, f, rel]); },
    ...o,
  });
  const h1 = join(home, "cx-acct1"), h2 = join(home, "cx-acct2");
  const A1 = { id: "a1", configDir: h1 }, A2 = { id: "a2", configDir: h2 };
  const D = mk();

  // (overlap: the second waits; both settle with their own replies)
  const c1 = collect(), c2 = collect();
  const t1 = D.turn("x1", "t1", "slow one", c1.emit, A1), t2 = D.turn("x1", "t2", "hello two", c2.emit, A1);
  const [o1, o2] = await Promise.all([within(t1.done), within(t2.done)]);
  ok(o1 === "completed" && o2 === "completed" && [...textOf(c1.ev).values()].every((x) => x === "codex reply to: slow one") && [...textOf(c2.ev).values()].every((x) => x === "codex reply to: hello two"), "Codex: two turns at once in one conversation both settle, each with its own reply", [o1, o2]);

  // (a late interrupt never touches the next turn)
  const tA = D.turn("x1", "t3", "quick", collect().emit, A1);
  await within(tA.done);
  const cb = collect();
  const tB = D.turn("x1", "t4", "slow b", cb.emit, A1);
  await sleep(400);
  tA.interrupt();
  ok((await within(tB.done)) === "completed" && [...textOf(cb.ev).values()].includes("codex reply to: slow b"), "Codex: an ended turn's interrupt, while the next runs: the next completes");

  // (item 5: each turn's rollout from its own process's account)
  rollouts.length = 0;
  const tOld = D.turn("x2", "t5", "slow old", collect().emit, A1);
  await sleep(400);
  D.drop("x2");
  const tNew = D.turn("x2", "t6", "replacement", collect().emit, A2);
  await within(Promise.all([tOld.done, tNew.done]));
  ok(rollouts.length === 2 && rollouts[0][1].startsWith(h1) && rollouts[1][1].startsWith(h2), "a dropped turn on one account, then a turn on another: each rollout is its own account's", rollouts.map((r) => r[1]));

  // (item 4: drop, then stop: interrupted at once, the process ends, nothing after)
  const D2 = mk();
  const cs = collect();
  const ts = D2.turn("x3", "t7", "slow and dropped", cs.emit, A1);
  await sleep(400);
  const pid = logLines().filter((l) => l.argv && l.argv.at(-1) === "app-server").at(-1).pid;
  D2.drop("x3");
  const t0 = Date.now();
  D2.stopAll();
  ok((await within(ts.done, 1000)) === "interrupted" && Date.now() - t0 < 500, "Codex: dropped mid-turn, then the host stops: interrupted at once");
  await sleep(1800);
  ok(!cs.ev.some((e) => e.type === "text_delta") && !alive(pid), "…its app server ended, and nothing is delivered after", pid);

  // (item 6: the rollout can't be kept, or Codex's sessions folder is a file: the turn settles and says so)
  throwRollout = true;
  const cp = collect();
  ok((await within(D.turn("x1", "t8", "hello", cp.emit, A1).done)) === "completed" && cp.ev.some((e) => e.type === "turn_error" && e.code === "persist" && /disk full/.test(e.message)), "Codex: the rollout can't be kept: the turn settles, and says so");
  throwRollout = false;
  const h3 = join(home, "cx-acct3");
  mkdirSync(h3, { recursive: true }); writeFileSync(join(h3, "sessions"), "a file, not a folder");
  const cf = collect();
  ok((await within(D.turn("x4", "t9", "hello", cf.emit, { id: "a3", configDir: h3 }).done)) === "completed" && cf.ev.some((e) => e.type === "turn_error" && e.code === "persist"), "…or its sessions folder is a file: the same");

  // (item 9: steers Codex refused run next in the order they were sent)
  process.env.STUB_STEER_HOLD = "1";
  const D3 = mk();
  const tsr = D3.turn("x5", "t10", "slow steered", collect().emit, A1);
  ok(await steered(tsr, "first") && tsr.steer("second"), "(two steers while the turn runs)");
  ok((await within(tsr.done)) === "completed", "the turn completes, with the refused steers run after it");
  const starts = logLines().filter((l) => l.method === "turn/start").map((l) => l.params.input?.[0]?.text);
  ok(starts.includes("first\n\nsecond") && !starts.includes("second\n\nfirst"), "…as one message, in the order they were sent (refusals came last first)", starts.slice(-3));
  delete process.env.STUB_STEER_HOLD;
  D3.stopAll();

  // (item 10: Codex's structured rate limit: the turn is limited)
  const tr = D.turn("x1", "t11", "ratelimited", collect().emit, A1);
  ok((await within(tr.done)) === "error" && tr.limited === true, "Codex's rateLimitExceeded (and a full window): the turn is limited");

  // (the person signed in with another account, and the one this process has in memory is refused: Codex says to sign in
  //  again for as long as it runs, so the next turn has a new one, on the same thread)
  {
    const h = join(home, "cx-signin"), acc = { id: "a9", configDir: h }, said = (c) => [...textOf(c.ev).values()].join(), [c0, c1, c2, c3] = [collect(), collect(), collect(), collect()];
    mkdirSync(h, { recursive: true }); writeFileSync(join(h, "stub-signin"), "one");
    await within(D.turn("x9", "s1", "as whom", c0.emit, acc).done);
    const pid = logLines().filter((l) => l.argv).at(-1).pid, th = threads.get("x9");
    writeFileSync(join(h, "stub-signin"), "two");
    ok(said(c0) === "as one" && (await within(D.turn("x9", "s2", "as whom", c1.emit, acc).done)) === "error" && c1.ev.some((e) => e.type === "turn_error" && e.code === "host_not_signed_in" && e.account === "a9"), "Codex: its sign-in is refused: the turn says so", [said(c0), c1.ev]);
    ok((await within(D.turn("x9", "s3", "as whom", c2.emit, acc).done)) === "completed" && said(c2) === "as two" && threads.get("x9") === th && !alive(pid), "…and the next one runs on the sign-in there is now, in the same thread", c2.ev);
    const now = logLines().filter((l) => l.argv).length;
    await within(D.turn("x9", "s4", "fail", collect().emit, acc).done); await within(D.turn("x9", "s5", "as whom", c3.emit, acc).done);
    ok(said(c3) === "as two" && logLines().filter((l) => l.argv).length === now, "…a turn that fails for anything else keeps its process");
    writeFileSync(join(h, "stub-signin"), "three");
    const [c4, c5] = [collect(), collect()];
    ok((await within(D.turn("x9", "s6", "as whom, by note", c4.emit, acc).done)) === "error" && c4.ev.some((e) => e.type === "turn_error" && e.code === "host_not_signed_in" && e.account === "a9") && (await within(D.turn("x9", "s7", "as whom, by note", c5.emit, acc).done)) === "completed" && said(c5) === "as three", "…a refusal said in an error notification alone: the next turn is on the sign-in there is, too", [c4.ev, c5.ev]);
  }

  // (Codex's error notification: its words when the turn fails without its own)
  const ce = collect();
  ok((await within(D.turn("x1", "t12", "errnote", ce.emit, A1).done)) === "error" && ce.ev.find((e) => e.type === "turn_error")?.message === "upstream broke", "Codex's error notification: the failed turn says its words", ce.ev.find((e) => e.type === "turn_error"));

  const cw = collect();
  await within(D.turn("x1", "t11b", "think twice", cw.emit, A1).done);
  ok(JSON.stringify(thoughts(cw.ev)) === JSON.stringify(["**Thought one**\n\n**Thought two**", "**Thought three**"]), "Codex: two thoughts in a row: a blank line between them; one after a command stands alone", thoughts(cw.ev));

  // (item 7: a passing resume failure keeps the conversation's thread; the turn says why)
  D.stopAll();
  const th = threads.get("x1"), startsBefore = logLines().filter((l) => l.method === "thread/start").length;
  process.env.STUB_RESUME_ERR = "database is locked";
  const D4 = mk();
  const cr = collect();
  ok((await within(D4.turn("x1", "t13", "hello", cr.emit, A1).done)) === "error" && /database is locked/.test(cr.ev.find((e) => e.type === "turn_error")?.message ?? "") && threads.get("x1") === th && logLines().filter((l) => l.method === "thread/start").length === startsBefore, "a passing resume failure: the thread stays the conversation's, no new one, and the turn says why", cr.ev.find((e) => e.type === "turn_error"));
  delete process.env.STUB_RESUME_ERR;
  D4.stopAll();

  // (the kept rollout put back for a new account; never one whose path climbs out)
  const keptFile = join(home, "kept-rollout.jsonl");
  writeFileSync(keptFile, '{"kept":1}\n');
  const h5 = join(home, "cx-acct5");
  const D5 = mk({ kept: () => ({ file: keptFile, rel: "sessions/2026/12/20/rollout-kept.jsonl" }) });
  await within(D5.turn("x6", "t14", "hello", collect().emit, { id: "a5", configDir: h5 }).done);
  const placed = join(h5, "sessions/2026/12/20/rollout-kept.jsonl");
  ok(existsSync(placed) && readFileSync(placed, "utf8") === '{"kept":1}\n', "the host's kept rollout: put back under the account's CODEX_HOME");
  { // (that older copy was removed since (agents/older-copies.ts), and the conversation comes back to this account)
    rmSync(placed); writeFileSync(keptFile, '{"kept":1}\n{"more":2}\n'); const D7 = mk({ kept: () => ({ file: keptFile, rel: "sessions/2026/12/20/rollout-kept.jsonl" }) });
    await within(D7.turn("x5b", "t10b", "hello", collect().emit, { id: "h5", configDir: h5 }).done); D7.stopAll();
    ok(existsSync(placed) && readFileSync(placed, "utf8") === '{"kept":1}\n{"more":2}\n', "Codex: back on an account whose copy is gone: its record is put there anew, whole"); }
  D5.stopAll();
  const h6 = join(home, "cx-acct6");
  const D6 = mk({ kept: () => ({ file: keptFile, rel: "../escaped/rollout.jsonl" }) });
  await within(D6.turn("x7", "t15", "hello", collect().emit, { id: "a6", configDir: h6 }).done);
  ok(!existsSync(join(home, "escaped")), "a kept rollout whose path climbs out of CODEX_HOME (..): never written");
  D6.stopAll();
  D.stopAll();
}

// ================= review round 2: a turn that ends while waiting never lets the next start beside a running one;
// interrupts, stops and drops at the edges; resumes; long folders under a new account; host callbacks failing
{
  const own = (c, want) => { const v = [...textOf(c.ev).values()]; return v.length > 0 && v.every((x) => x === want); };
  for (const [name, mk, reply] of [
    ["Claude Code", (o = {}) => new ClaudeDriver({ cwd: join(home, "r2-cl"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub", session: (chat) => ({ id: `00000000-0000-4000-a000-${chat.padStart(12, "0")}`, started: false }), started: () => {}, ...o }), "stub reply to: "],
    ["Codex", (o = {}) => { const th = new Map(); return new CodexDriver({ cwd: join(home, "r2-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th.get(c), setThread: (c, t) => th.set(c, t), ...o }); }, "codex reply to: "],
  ]) {
    mkdirSync(join(home, "r2-cl"), { recursive: true }); mkdirSync(join(home, "r2-cx"), { recursive: true });
    // (item 21: A runs, B and C wait; B is interrupted while waiting: C still waits for A, and each gets its own reply)
    const D = mk();
    const a = collect(), b = collect(), c = collect();
    const tA = D.turn("000021", "a", "slow A", a.emit), tB = D.turn("000021", "b", "hello B", b.emit), tC = D.turn("000021", "c", "hello C", c.emit);
    tB.interrupt();
    const outs = await within(Promise.all([tA.done, tB.done, tC.done]), 8000);
    ok(Array.isArray(outs) && outs.join() === "completed,interrupted,completed", `${name}: a waiting turn interrupted: the one running and the one after it both complete`, outs);
    ok(own(a, reply + "slow A") && own(c, reply + "hello C") && !b.ev.some((e) => e.type === "turn_started"), `${name}: …each with only its own reply (the third never starts beside the first)`, [[...textOf(a.ev).values()], [...textOf(c.ev).values()]]);
    // (item 24: stop or drop at once after a turn is asked for, on a fresh process and on one already running)
    const D2 = mk();
    const s1 = D2.turn("000024", "s1", "hello", collect().emit);
    D2.stopAll();
    ok((await within(s1.done, 4000)) === "interrupted", `${name}: the host stops as a turn starts (a new process): interrupted, not an error`);
    const D3 = mk();
    await within(D3.turn("000025", "w", "warm up", collect().emit).done);
    const s2 = D3.turn("000025", "s2", "hello", collect().emit);
    D3.stopAll();
    ok((await within(s2.done, 4000)) === "interrupted", `${name}: …and on a process already running: interrupted`);
    const D4 = mk();
    const cd = collect();
    const s3 = D4.turn("000026", "s3", "dropped at once", cd.emit);
    D4.drop("000026");
    ok((await within(s3.done)) === "completed" && own(cd, reply + "dropped at once"), `${name}: dropped just as its turn starts (a new process): the turn finishes`);
    await within(D4.turn("000027", "w", "warm up", collect().emit).done);
    const ce = collect();
    const s4 = D4.turn("000027", "s4", "dropped at once too", ce.emit);
    D4.drop("000027");
    ok((await within(s4.done)) === "completed" && own(ce, reply + "dropped at once too"), `${name}: …and on a process already running: the turn finishes`);
    for (const d of [D, D2, D3, D4]) d.stopAll();
  }

  // (item 22: Codex refuses an interrupt late, the turn still running: the next turn waits for that answer, then
  //  completes on its own process; never killed under it)
  process.env.STUB_INTERRUPT_REFUSE_MS = "600";
  const th = new Map();
  const X = new CodexDriver({ cwd: join(home, "r2-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th.get(c), setThread: (c, t) => th.set(c, t) });
  const xa = X.turn("x22", "a", "slow a", collect().emit);
  await sleep(400);
  xa.interrupt();
  const xb = collect();
  const tb = X.turn("x22", "b", "slow b", xb.emit);
  ok((await within(xa.done, 1000)) === "interrupted", "Codex: the interrupted turn ends at once");
  ok((await within(tb.done, 8000)) === "completed" && own(xb, "codex reply to: slow b"), "Codex: its interrupt refused late: the next turn still completes, with its own reply", xb.ev.filter((e) => e.type !== "text_delta" && e.type !== "message_revised"));
  delete process.env.STUB_INTERRUPT_REFUSE_MS;
  X.stopAll();

  // (item 23: a resume that fails for a reason other than a missing thread keeps the thread, and the turn says why)
  for (const why of ["model provider not found", "working directory does not exist"]) {
    const th2 = new Map([["x23", "thKept"]]);
    const starts = logLines().filter((l) => l.method === "thread/start").length;
    process.env.STUB_RESUME_ERR = why;
    const Y = new CodexDriver({ cwd: join(home, "r2-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th2.get(c), setThread: (c, t) => th2.set(c, t) });
    const cy = collect();
    ok((await within(Y.turn("x23", "a", "hello", cy.emit).done)) === "error" && th2.get("x23") === "thKept" && logLines().filter((l) => l.method === "thread/start").length === starts && (cy.ev.find((e) => e.type === "turn_error")?.message ?? "").includes(why), `Codex: resume fails with "${why}": the thread is kept, no new one, and the turn says why`, cy.ev.find((e) => e.type === "turn_error"));
    delete process.env.STUB_RESUME_ERR;
    Y.stopAll();
  }

  // (item 25: a long working folder resumed under a NEW account: the transcript goes back where Claude Code will look)
  let longCwd = join(home, "r2-long");
  while (longCwd.length < 330) longCwd = join(longCwd, "another-long-folder-name-segment".slice(0, Math.min(32, 330 - longCwd.length)));
  mkdirSync(longCwd, { recursive: true });
  const keptL = join(home, "r2-kept-long.jsonl"), sess = { id: "00000000-0000-4000-b000-000000000025", started: false };
  const mkL = () => new ClaudeDriver({ cwd: longCwd, bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub", session: () => sess, started: () => { sess.started = true; }, onTranscript: (chat, f) => copyFileSync(f, keptL), kept: () => keptL });
  const L1 = mkL();
  ok((await within(L1.turn("l25", "a", "hello", collect().emit, { id: "first", configDir: join(home, "r2-cfgA") }).done)) === "completed" && existsSync(keptL), "(a long folder's turn on one account, its transcript kept)");
  L1.stopAll();
  const L2 = mkL(), cl = collect();
  ok((await within(L2.turn("l25", "b", "on a new account", cl.emit, { id: "second", configDir: join(home, "r2-cfgB") }).done)) === "completed" && own(cl, "stub reply to: on a new account"), "Claude Code: a long working folder resumed under a new account: the kept transcript is put back, and it resumes", cl.ev.find((e) => e.type === "turn_error"));
  L2.stopAll();
  // (an account that has other long folders' transcripts, whose names begin alike and differ only in Claude Code's hash:
  //  the conversation goes to its own, whichever is listed first)
  {
    const name = basename(dirname(findTranscript(sess.id, join(home, "r2-cfgA")))), cfg = join(home, "r2-cfgC"), kept = readFileSync(keptL, "utf8");
    writeFileSync(`${keptL}.project`, name);
    for (const h of ["0", "m", "zzzzzzzz"]) mkdirSync(join(cfg, "projects", `${name.slice(0, 200)}-${h}`), { recursive: true });
    const L3 = mkL(), c = collect(), how = await within(L3.turn("l25", "c", "beside others", c.emit, { id: "third", configDir: cfg }).done), f = join(cfg, "projects", name, `${sess.id}.jsonl`);
    L3.stopAll();
    ok(how === "completed" && own(c, "stub reply to: beside others") && readFileSync(f, "utf8").startsWith(kept), "Claude Code: …also where that account has other long folders whose names begin alike", c.ev.find((e) => e.type === "turn_error"));
    // (and once more there after a turn on another account: what was said meanwhile isn't left out)
    const L4 = mkL(), d = collect(), e = collect();
    await within(L4.turn("l25", "d", "meanwhile", d.emit, { id: "second", configDir: join(home, "r2-cfgB") }).done);
    const longer = readFileSync(keptL, "utf8"), back = await within(L4.turn("l25", "e", "back again", e.emit, { id: "third", configDir: cfg }).done);
    L4.stopAll();
    ok(own(d, "stub reply to: meanwhile") && back === "completed" && own(e, "stub reply to: back again") && longer.length > kept.length && readFileSync(f, "utf8").startsWith(longer), "…and back on it after a turn on another account, it goes on with that turn too", [longer.length, kept.length, readFileSync(f, "utf8").length]);
  }

  // (a working folder reached through a link: Claude Code names its transcripts' folder by the real one)
  {
    const linked = join(home, "r2-linked"), keptK = join(home, "r2-kept-link.jsonl"), sk = { id: "00000000-0000-4000-b000-000000000026", started: false };
    mkdirSync(join(home, "r2-real", "proj"), { recursive: true }); symlinkSync(join(home, "r2-real"), linked);
    const K = new ClaudeDriver({ cwd: join(linked, "proj"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub", session: () => sk, started: () => { sk.started = true; }, onTranscript: (chat, f) => copyFileSync(f, keptK), kept: () => keptK });
    const on = async (n, words) => { const c = collect(); return [await within(K.turn("l26", n, words, c.emit, { id: n, configDir: join(home, `r2-link-${n}`) }).done), c]; };
    ok((await on("one", "hello"))[0] === "completed" && existsSync(keptK), "(a turn in a linked working folder on one account, its transcript kept)");
    const [how, c] = await on("two", "on a new account");
    ok(how === "completed" && own(c, "stub reply to: on a new account"), "Claude Code: a linked working folder: the conversation goes on under another account", c.ev.find((e) => e.type === "turn_error"));
    K.stopAll();
    // (one that an older host carried there under the path as given, and the host's own copy is gone: found, also where
    //  the folder of them all can't be listed)
    for (const [n, mode] of [["three", 0o700], ["four", 0o311]]) {
      const projects = join(home, `r2-link-${n}`, "projects"), at = join(projects, join(linked, "proj").replace(/[^A-Za-z0-9]/g, "-"));
      mkdirSync(at, { recursive: true }); copyFileSync(keptK, join(at, `${sk.id}.jsonl`)); chmodSync(projects, mode);
      const G = new ClaudeDriver({ cwd: join(linked, "proj"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub", session: () => sk, started() {}, kept: () => undefined });
      const c = collect(), how = await within(G.turn("l26", n, "carried before", c.emit, { id: n, configDir: join(home, `r2-link-${n}`) }).done);
      G.stopAll(); chmodSync(projects, 0o700);
      ok(how === "completed" && own(c, "stub reply to: carried before"), `Claude Code: a linked working folder, the conversation carried under its path as given (${mode === 0o700 ? "listed" : "not listed"}): it goes on`, c.ev.find((e) => e.type === "turn_error"));
    }
    // (the same, by a host that was ended before it noted that the conversation had started)
    {
      const cfg = join(home, "r2-link-five"), of = (path) => join(cfg, "projects", path.replace(/[^A-Za-z0-9]/g, "-"), `${sk.id}.jsonl`), at = of(join(linked, "proj")), said = '{"type":"user","message":{"role":"user","content":"apple"}}\n';
      mkdirSync(join(at, ".."), { recursive: true }); writeFileSync(at, said);
      const G = new ClaudeDriver({ cwd: join(linked, "proj"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub", session: () => ({ id: sk.id, started: false }), started() {}, kept: () => undefined });
      const c = collect(), how = await within(G.turn("l26", "five", "not noted", c.emit, { id: "five", configDir: cfg }).done);
      G.stopAll();
      const now = of(realpathSync(join(linked, "proj")));
      ok(how === "completed" && own(c, "stub reply to: not noted") && now !== at && existsSync(now) && readFileSync(now, "utf8").startsWith(said), "Claude Code: a linked working folder, its conversation under the path as given and its start not noted: it goes on with what was said", c.ev.find((e) => e.type === "turn_error"));
    }
  }

  // (item 26: the session lookup failing as a result is handled, and the session-start callback failing: the turn
  //  settles, and says what wasn't kept)
  let lookups = 0, throwAfter = Infinity;
  const P = new ClaudeDriver({ cwd: join(home, "r2-cl"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub",
    session: () => { if (++lookups > throwAfter) throw new Error("state unreadable"); return { id: "00000000-0000-4000-c000-000000000026", started: false }; },
    started: () => {}, onTranscript: () => {} });
  throwAfter = 1;
  const cp = collect();
  const tp = P.turn("p26", "a", "hello", cp.emit);
  ok((await within(tp.done, 5000)) === "completed" && cp.ev.some((e) => e.type === "turn_error" && e.code === "persist" && /state unreadable/.test(e.message)), "Claude Code: the session lookup fails at the result: the turn settles, with a persist error", cp.ev.filter((e) => e.type === "turn_error"));
  P.stopAll();
  const Q = new ClaudeDriver({ cwd: join(home, "r2-cl"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r2-priv"), mcp: () => "{}", system: "stub",
    session: () => ({ id: "00000000-0000-4000-c000-000000000027", started: false }), started: () => { throw new Error("meta unwritable"); } });
  const cq = collect();
  ok((await within(Q.turn("q26", "a", "hello", cq.emit).done)) === "completed" && cq.ev.some((e) => e.type === "turn_error" && e.code === "persist" && /meta unwritable/.test(e.message)), "Claude Code: the session-start callback fails: the turn says so (a persist error)", cq.ev.filter((e) => e.type === "turn_error"));
  Q.stopAll();
}

// ================= review round 2, the final witnesses (14, 15), exactly as given
{
  const own = (c, want) => { const v = [...textOf(c.ev).values()]; return v.length > 0 && v.every((x) => x === want); };
  // (14: A "slow first" runs; B is queued; B is interrupted; only THEN is C "third" sent, before A ends: A completes,
  //  B is interrupted, C completes, each with its own reply; at gaps of 0, 100 and 400 ms)
  for (const [name, mk, reply] of [
    ["Claude Code", () => new ClaudeDriver({ cwd: join(home, "r3-cl"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r3-priv"), mcp: () => "{}", system: "stub", session: (chat) => ({ id: `00000000-0000-4000-d000-${chat.padStart(12, "0")}`, started: false }), started: () => {} }), "stub reply to: "],
    ["Codex", () => { const th = new Map(); return new CodexDriver({ cwd: join(home, "r3-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th.get(c), setThread: (c, t) => th.set(c, t) }); }, "codex reply to: "],
  ]) {
    mkdirSync(join(home, "r3-cl"), { recursive: true }); mkdirSync(join(home, "r3-cx"), { recursive: true });
    for (const gap of [0, 100, 400]) {
      const D = mk(), chat = `14${gap}`;
      const a = collect(), b = collect(), c = collect();
      const tA = D.turn(chat, "a", "slow first", a.emit);
      const tB = D.turn(chat, "b", "second", b.emit);
      if (gap) await sleep(gap);
      tB.interrupt();
      if (gap) await sleep(gap);
      const tC = D.turn(chat, "c", "third", c.emit);
      const outs = await within(Promise.all([tA.done, tB.done, tC.done]), 8000);
      ok(Array.isArray(outs) && outs.join() === "completed,interrupted,completed", `${name} (14, gap ${gap} ms): A completes, the queued B interrupted, C sent after it completes`, outs);
      ok(own(a, reply + "slow first") && own(c, reply + "third") && !b.ev.some((e) => e.type === "turn_started"), `${name} (14, gap ${gap} ms): …A's reply only to A, C's only to C`, [[...textOf(a.ev).values()], [...textOf(c.ev).values()]]);
      D.stopAll();
    }
  }
  // (15: print mode with transcripts kept (CLAUDE_CONFIG_DIR); the conversation's session metadata goes missing after
  //  "slow first" starts: the turn still settles, and says what couldn't be kept)
  const cfg15 = join(home, "r3-cfg15");
  let metaGone = false;
  const enoent = () => Object.assign(new Error(`ENOENT: no such file or directory, open '${join(home, "r3-meta", "meta.json")}'`), { code: "ENOENT" });
  const P = new ClaudeDriver({ cwd: join(home, "r3-cl"), bin: () => join(STUBS, "claude"), privateDir: join(home, "r3-priv"), mcp: () => "{}", system: "stub",
    session: () => { if (metaGone) throw enoent(); return { id: "00000000-0000-4000-d000-000000000015", started: false }; },
    started: () => { if (metaGone) throw enoent(); }, onTranscript: () => {}, kept: () => join(home, "r3-kept15.jsonl") });
  const cp = collect();
  const tp = P.turn("p15", "a", "slow first", cp.emit, { id: "acct15", configDir: cfg15 });
  await sleep(300);
  metaGone = true;
  ok((await within(tp.done, 8000)) === "completed", "Claude Code (15): the session metadata gone after the turn starts: the turn still settles", cp.ev.filter((e) => e.type !== "text_delta" && e.type !== "message_revised"));
  ok(cp.ev.some((e) => e.type === "turn_error" && e.code === "persist" && /ENOENT/.test(e.message)) && own(cp, "stub reply to: slow first"), "Claude Code (15): …with its reply, and a persist error naming what couldn't be read");
  // (and the next turn, with the metadata back, runs normally)
  metaGone = false;
  ok((await within(P.turn("p15", "b", "after", collect().emit, { id: "acct15", configDir: cfg15 }).done, 8000)) === "completed", "Claude Code (15): the next turn, metadata back: completes");
  P.stopAll();

  // (16: a drop just as a new conversation's first turn starts, then that turn completes; the next turn, on another
  //  subscription with the kept record put back, still continues the same conversation: "what fruit" says "apricot")
  {
    const th16 = new Map(), keptCx = join(home, "r3-kept16.jsonl");
    let rel16 = null;
    const mkX = () => new CodexDriver({ cwd: join(home, "r3-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th16.get(c), setThread: (c, t) => th16.set(c, t),
      onRollout: (chat, f, rel) => { copyFileSync(f, keptCx); rel16 = rel; }, kept: () => (rel16 ? { file: keptCx, rel: rel16 } : undefined) });
    const X = mkX();
    const c1 = collect();
    const t1 = X.turn("x16", "a", "remember apricot", c1.emit, { id: "acct16a", configDir: join(home, "r3-cx16a") });
    X.drop("x16");
    ok((await within(t1.done)) === "completed" && typeof th16.get("x16") === "string", "Codex (16): dropped as the first turn starts: it completes, and the conversation's thread is kept", [th16.get("x16")]);
    const c2 = collect();
    ok((await within(X.turn("x16", "b", "what fruit", c2.emit, { id: "acct16b", configDir: join(home, "r3-cx16b") }).done)) === "completed" && own(c2, "codex reply to: what fruit: apricot"), "Codex (16): …so the next turn, on another subscription with the kept record, continues it (apricot)", [...textOf(c2.ev).values()]);
    X.stopAll();
  }
  {
    const s16 = { id: "00000000-0000-4000-d000-000000000016", started: false }, keptCl = join(home, "r3-kept16cl.jsonl"), cwd16 = join(home, "r3-cl");
    const mkC = () => new ClaudeDriver({ cwd: cwd16, bin: () => join(STUBS, "claude"), privateDir: join(home, "r3-priv"), mcp: () => "{}", system: "stub",
      session: () => s16, started: () => { s16.started = true; }, onTranscript: (chat, f) => copyFileSync(f, keptCl), kept: () => keptCl });
    const C = mkC();
    const c1 = collect();
    const t1 = C.turn("c16", "a", "remember apricot", c1.emit, { id: "acct16a", configDir: join(home, "r3-cl16a") });
    C.drop("c16");
    ok((await within(t1.done)) === "completed" && s16.started === true, "Claude Code (16): dropped as the first turn starts: it completes, and the session is kept as started");
    const c2 = collect();
    ok((await within(C.turn("c16", "b", "what fruit", c2.emit, { id: "acct16b", configDir: join(home, "r3-cl16b") }).done)) === "completed" && own(c2, "stub reply to: what fruit: apricot"), "Claude Code (16): …the next turn, on another subscription with the kept transcript, continues it (apricot)", [...textOf(c2.ev).values()]);
    C.stopAll();
  }
  // (17: account A's start is slow; its turn is interrupted at 180 ms; "remember apricot" completes on account B; once
  //  A's start finishes, "what fruit" on A still says "apricot": the cancelled start never records over B's thread)
  {
    process.env.STUB_STRICT_RESUME = "1";
    const th17 = new Map(), keptCx = join(home, "r3-kept17.jsonl");
    let rel17 = null;
    const X = new CodexDriver({ cwd: join(home, "r3-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th17.get(c), setThread: (c, t) => th17.set(c, t),
      onRollout: (chat, f, rel) => { copyFileSync(f, keptCx); rel17 = rel; }, kept: () => (rel17 ? { file: keptCx, rel: rel17 } : undefined) });
    const A = { id: "acct17a", configDir: join(home, "r3-cx17a") }, B = { id: "acct17b", configDir: join(home, "r3-cx17b") };
    process.env.STUB_INIT_DELAY_MS = "1000";
    const t1 = X.turn("x17", "a", "slow hello", collect().emit, A);
    delete process.env.STUB_INIT_DELAY_MS;
    await sleep(180);
    t1.interrupt();
    ok((await within(t1.done, 2000)) === "interrupted", "Codex (17): a turn interrupted while account A's process starts: interrupted");
    const c2 = collect();
    ok((await within(X.turn("x17", "b", "remember apricot", c2.emit, B).done)) === "completed", "Codex (17): …then 'remember apricot' on account B completes");
    const thB = th17.get("x17");
    await sleep(1300);
    ok(th17.get("x17") === thB, "Codex (17): A's start finishing later never records over B's thread", [thB, th17.get("x17")]);
    const c3 = collect();
    ok((await within(X.turn("x17", "c", "what fruit", c3.emit, A).done)) === "completed" && own(c3, "codex reply to: what fruit: apricot"), "Codex (17): 'what fruit' on account A: apricot", [...textOf(c3.ev).values()]);
    X.stopAll();
    delete process.env.STUB_STRICT_RESUME;
  }
  // (17b: account A's start is slow and its first turn is interrupted; "remember apricot" joins the same starting
  //  process; the process is dropped while it still starts; "what fruit" on account B: apricot. A turn that joins a
  //  starting process counts as wanting it, so its thread is recorded)
  {
    process.env.STUB_STRICT_RESUME = "1";
    const th = new Map(), keptJ = join(home, "r3-kept17b.jsonl");
    let relJ = null;
    const X = new CodexDriver({ cwd: join(home, "r3-cx"), bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => th.get(c), setThread: (c, t) => th.set(c, t),
      onRollout: (chat, f, rel) => { copyFileSync(f, keptJ); relJ = rel; }, kept: () => (relJ ? { file: keptJ, rel: relJ } : undefined) });
    const A = { id: "acct17c", configDir: join(home, "r3-cx17c") }, B = { id: "acct17d", configDir: join(home, "r3-cx17d") };
    process.env.STUB_INIT_DELAY_MS = "750";
    const t1 = X.turn("x17b", "a", "slow hello", collect().emit, A);
    delete process.env.STUB_INIT_DELAY_MS;
    await sleep(100);
    t1.interrupt();
    await within(t1.done, 2000);
    const c2 = collect();
    const t2 = X.turn("x17b", "b", "remember apricot", c2.emit, A);
    await sleep(100);
    X.drop("x17b");
    ok((await within(t2.done)) === "completed", "Codex (17b): 'remember apricot' joins the still-starting process, which is then dropped: it completes");
    const c3 = collect();
    ok((await within(X.turn("x17b", "c", "what fruit", c3.emit, B).done)) === "completed" && own(c3, "codex reply to: what fruit: apricot"), "Codex (17b): 'what fruit' on account B: apricot (the joining turn's thread was recorded)", [...textOf(c3.ev).values()]);
    X.stopAll();
    delete process.env.STUB_STRICT_RESUME;
  }
}

// ================= the person's Stop ends the commands of that turn too (each has a session of its own, and neither program
// ends it), with all they started; what an earlier turn left running goes on, and so does the program's own
{
  const alive = (pid) => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(existsSync("/proc/self/stat") ? readFileSync(`/proc/${pid}/stat`, "utf8") : ""); } catch { return false; } };
  const until = async (f, ms = 10_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (f()) return true; return false; };
  const ids = new Map(), threads = new Map();
  const claude = (cwd) => new ClaudeDriver({
    cwd, bin: () => join(STUBS, "claude"), privateDir: join(home, "stop-priv"), mcp: () => "{}", system: "s", onTranscript() {},
    session: (c) => ids.get(c) ?? (ids.set(c, { id: `00000000-0000-4000-9000-${String(ids.size).padStart(12, "0")}`, started: false }), ids.get(c)), started: (c) => { ids.get(c).started = true; },
  });
  const codex = (cwd) => new CodexDriver({ cwd, bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => threads.get(c), setThread: (c, t) => threads.set(c, t) });
  // (what `setsid` does, which not every computer has)
  const apart = join(home, "it's apart.mjs"); writeFileSync(apart, `import { spawn } from "node:child_process"; spawn(process.argv[2], process.argv.slice(3), { detached: true, stdio: "ignore" });`);
  for (const [name, make] of [["Claude Code", claude], ["Codex", codex]]) {
    // (0: not known, and never signalled: that would be this very test)
    const over = (f) => { const p = pid(f); if (p > 1) try { process.kill(p, "SIGKILL"); } catch {} };
    const cwd = join(home, `stop-${name.length}`), pid = (f) => { try { return Number(readFileSync(join(cwd, f), "utf8")) || 0; } catch { return 0; } };
    mkdirSync(cwd, { recursive: true });
    const D = make(cwd), acct = name === "Codex" ? [{ id: "st", configDir: join(home, "stop-cx") }] : [], turn = (id, text) => D.turn("s1", id, text, collect().emit, ...acct);
    ok((await within(turn("a", "shbg echo $$ > early; exec sleep 100").done)) === "completed" && await until(() => pid("early")), `${name}: a turn leaves a command running`);
    const t = turn("b", `sh echo $$ > shell; sleep 100 & echo $! > child; ${[process.execPath, apart].map((x) => `'${x.replaceAll("'", `'\\''`)}'`).join(" ")} sh -c 'echo $$ > stay; exec sleep 100' & wait; echo went on > after`);
    await until(() => pid("child") && pid("stay")); const were = [pid("shell"), pid("child"), pid("stay")].every((p) => p > 1 && alive(p));
    t.interrupt();
    ok(were && await until(() => !alive(pid("shell")) && !alive(pid("child")), 5000) && !existsSync(join(cwd, "after")), `${name}: the next turn is stopped: its command has ended, with what that had started`, [were, pid("shell"), pid("child")].map((x) => (x > 1 ? alive(x) : x)));
    ok(pid("early") > 1 && alive(pid("early")), "…the one from the turn before goes on");
    ok(pid("stay") > 1 && alive(pid("stay")), "…and so does what the command started to stay, in a session of its own");
    const c = collect();
    ok((await within(D.turn("s1", "c", "hello", c.emit, ...acct).done)) === "completed", "…and so does the conversation");
    ok(D.running("s1"), "…on a program that runs");
    over("early"); over("stay");
    if (name === "Codex") {
      // (Codex may take its time to answer: its command does nothing more meanwhile, and ends soon; dropped by then, at once)
      process.env.STUB_INTERRUPT_REFUSE_MS = "8000";
      for (const [how, ms] of [["no answer yet", 2500], ["…and the conversation is removed right after Stop", 600]]) {
        rmSync(join(cwd, "shell"), { force: true }); rmSync(join(cwd, "after"), { force: true });
        const s = D.turn(`slow${ms}`, "a", "sh echo $$ > shell; sleep 0.5; echo went on > after; exec sleep 100", collect().emit, ...acct);
        await until(() => pid("shell") > 1);
        const p = pid("shell"), at = Date.now();
        // (by the time both have returned, the removed one's command was told to end: how long this system takes to list its processes isn't counted there. That the two return at all soon is asked too)
        s.interrupt(); if (ms < 1000) D.drop(`slow${ms}`);
        const back = Date.now();
        const gone = p > 1 && await until(() => !alive(p), 8000), took = Date.now() - (ms < 1000 ? back : at);
        await sleep(Math.max(0, 800 - took));
        ok(gone && took < ms && back - at < 5000 && !existsSync(join(cwd, "after")), `${name}: ${how}: the command has ended, and did nothing more`, [p, took, back - at, existsSync(join(cwd, "after"))]);
        over("shell");
      }
      delete process.env.STUB_INTERRUPT_REFUSE_MS;
    }
    D.stopAll();
  }
}
done();
