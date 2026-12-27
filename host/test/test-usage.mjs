// What each turn used (web/workspace/agent-chat/meters.mjs), as the drivers log it: the model and thinking level it
// really ran on, its tokens by kind and by model, how it was paid for, once each, whatever became of the turn: steered,
// compacted, stopped, failed, its session resumed in a new process, a subagent at work. Against the stand-in programs,
// which count as the real ones do, and against lines recorded from the real ones.
//   bun host/test/test-usage.mjs
// ci: checks.1 order=65 runner=bun
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ClaudeDriver } from "../src/agents/claude.ts";
import { CodexDriver } from "../src/agents/codex.ts";
import { ClaudeMeter, CodexMeter, usageEvent, UseSum } from "../../web/workspace/agent-chat/meters.mjs";
import { modelsOf, tokensOf } from "../../web/workspace/agent-chat/usage.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("usage");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
delete process.env.ANTHROPIC_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (f()) return true; return false; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const collect = () => { const ev = []; return { ev, emit: (e) => ev.push(e), used: () => ev.filter((e) => e.type === "turn_usage"), info: () => ev.filter((e) => e.type === "turn_info").map((e) => `${e.model}/${e.effort ?? ""}`) }; };
const ENDS = (c) => c.used().length === 1 && c.ev.at(-1).type === "turn_finished" && c.ev.indexOf(c.used()[0]) < c.ev.length - 1;

// ================= Claude Code
{
  const cwd = join(home, "work"), cfg = join(home, "cfg");
  mkdirSync(cwd, { recursive: true }); mkdirSync(cfg, { recursive: true });
  const sessions = new Map();
  let opts = {};
  const make = () => new ClaudeDriver({
    cwd, bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => "{}", system: "x", steerIdleMs: 4000,
    session: (chat) => sessions.get(chat) ?? (sessions.set(chat, { id: `00000000-0000-4000-8000-${String(sessions.size).padStart(12, "0")}`, started: false }), sessions.get(chat)),
    started: (chat) => { sessions.get(chat).started = true; }, opts: () => opts,
  });
  let D = make();
  const account = { id: "a", configDir: cfg };
  const run = async (chat, text, during) => { const c = collect(), t = D.turn(chat, `t${Math.random()}`, text, c.emit, account); c.turn = t; await during?.(t, c); c.outcome = await t.done; return c; };
  const ONE = { input_tokens: 11, output_tokens: 7, cache_read_tokens: 3, cache_write_tokens: 2, cache_write_1h_tokens: 1, thinking_tokens: 4 }, usd = (i, o) => Math.round((i * 5 + o * 25) * 1000) / 1e9;
  const M = "claude-opus-5-6";

  const a = await run("c", "hello");
  const u = a.used()[0];
  ok(ENDS(a) && same(u.models, [{ model: M, effort: "medium", cost_usd: usd(11, 7), ...ONE }]), "a turn's record, once, before its end: its model, the thinking level Claude Code says (none was chosen), each kind of token, its cost", a.used());
  ok(same(u.usage, { input_tokens: 11, output_tokens: 7, cache_read_tokens: 3, cache_write_tokens: 2 }) && u.paid === "plan" && u.duration_ms >= 0, "…its sums as before (an older page reads those), the subscription it ran on, how long it took", u);
  ok(a.info().at(-1) === `${M}/medium` && a.info().length <= 2, "…and turn_info says the model with its thinking level", a.info());
  const b = await run("c", "again");
  ok(same(b.used()[0]?.models, u.models), "the session's next turn: only what it used itself, though Claude Code's totals are the session's", b.used());
  opts = { model: "claude-sonnet-5-6", effort: "high" };
  const s = await run("c", "sub agents");
  ok(same(s.used()[0]?.models.map((m) => [m.model, m.effort, m.input_tokens, m.output_tokens]).sort(), [["claude-sonnet-5-6", "high", 11, 7], ["stub-small", undefined, 40, 9]]), "another model in a new process of the same session, with a subagent: each model its own, nothing of the turns before", s.used());
  opts = {};
  // (steered: two lines, two results)
  const st = await run("st", "slow one", async (t) => { await sleep(500); t.steer("two"); });
  ok(ENDS(st) && st.used()[0].usage.input_tokens === 22 && st.used()[0].models[0].output_tokens === 14 && st.used()[0].models[0].cost_usd === usd(22, 14), "a steered turn: both answers, summed", st.used());
  // (stopped while it answers: what its request had read is known, and the process is gone)
  const cut = await run("c", "cutoff", async (t, c) => { await until(() => c.ev.some((e) => e.type === "text_delta")); t.interrupt(); });
  ok(cut.outcome === "interrupted" && ENDS(cut) && same(cut.used()[0].models, [{ model: M, effort: "medium", input_tokens: 11, output_tokens: 1, cache_read_tokens: 3, cache_write_tokens: 2, cache_write_1h_tokens: 1 }]), "a turn stopped as it answered: what was used up to then, and no cost (none was said)", cut.used());
  const after = await run("c", "hello");
  ok(same(after.used()[0]?.models, u.models), "…and the next turn, in a new process, has none of that turn's", after.used());
  // (Claude Code ended by itself saves the session's totals: the next process starts from them)
  await run("saved", "hello");
  const proc = [...D["procs"].entries()].find(([c]) => c === "saved")[1];
  proc.p.stdin.end(); await proc.p.exited; await until(() => !D.running("saved"));
  const re = await run("saved", "hello");
  ok(same(re.used()[0]?.models, u.models), "a session resumed with its saved totals: those were the earlier turns'", re.used());
  const f = await run("fail", "fail now");
  ok(f.outcome === "error" && f.used().length === 0, "a turn that failed before it used anything: no record, never zeros", f.used());
  // (what it does by itself between two turns)
  await run("bg", "behind this");
  await sleep(900);
  const bg = await run("bg", "hello");
  ok(bg.used()[0]?.usage.input_tokens === 111 && bg.used()[0].usage.output_tokens === 57, "what Claude Code did by itself after a turn's end is in the next one's, once", bg.used());
  const comp = await run("comp", "compact it");
  ok(ENDS(comp) && same(comp.used()[0].models, u.models), "a turn whose context was compacted: its record, once");
  // (the host stops while one runs)
  const stop = collect(), t9 = D.turn("stop", "t9", "cutoff", stop.emit, account);
  await until(() => stop.ev.some((e) => e.type === "text_delta"));
  D.stopAll(); await t9.done;
  ok(ENDS(stop) && stop.used()[0].usage.input_tokens === 11, "the host stopping: what the turn used up to then", stop.used());
  D = make();
  process.env.ANTHROPIC_API_KEY = "x";
  const key = await run("key", "hello");
  delete process.env.ANTHROPIC_API_KEY;
  ok(key.used()[0]?.paid === "key", "a key of the person's pays by the token: said", key.used());
  D.stopAll();
}

// ================= Claude Code's own lines, as it wrote them (2.1.354, a stand-in for the API behind it)
{
  const mu = (m, i, o, r, w, h, th, c) => ({ [m]: { inputTokens: i, outputTokens: o, cacheReadInputTokens: r, cacheCreationInputTokens: w, webSearchRequests: 0, costUSD: c, contextWindow: 1000000, maxOutputTokens: 128000, thinkingTokens: th, cacheCreationEphemeral5mInputTokens: w - h, cacheCreationEphemeral1hInputTokens: h, canonicalModel: m, provider: "firstParty", costBasis: "list" } });
  const O = "claude-opus-5-6", S = "claude-sonnet-5-6";
  const usage = { input_tokens: 1000, cache_creation_input_tokens: 300, cache_read_input_tokens: 2000, cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 200 }, output_tokens: 1, service_tier: "standard" }, full = { ...usage, output_tokens: 500, output_tokens_details: { thinking_tokens: 120 } };
  const lines = (id, model) => [
    { type: "stream_event", event: { type: "message_start", message: { id, model, content: [], usage } }, parent_tool_use_id: null, api_message_id: id },
    { type: "assistant", message: { id, model, content: [{ type: "text", text: "hello" }], usage }, parent_tool_use_id: null },
    { type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: full }, parent_tool_use_id: null, api_message_id: id },
  ];
  const ONE = { input_tokens: 1000, output_tokens: 500, cache_read_tokens: 2000, cache_write_tokens: 300, cache_write_1h_tokens: 200, thinking_tokens: 120 };
  const r = new ClaudeMeter(true);
  r.totals(mu(O, 2000, 1000, 4000, 600, 400, 240, 0.033));
  for (const l of lines("m1", S)) r.note(l);
  r.result({ type: "result", usage: full, modelUsage: { ...mu(O, 2000, 1000, 4000, 600, 400, 240, 0.033), ...mu(S, 1000, 500, 2000, 300, 200, 120, 0.00825) } }, S, "low");
  ok(same(r.end(S, "low"), [{ model: S, effort: "low", cost_usd: 0.00825, ...ONE }]), "resumed on another model: get_usage's totals are what it had, and only the rest is the turn's");
  // (the answer came late, or never)
  const l = new ClaudeMeter(true);
  for (const x of lines("m1", S)) l.note(x);
  l.totals(mu(O, 9, 9, 9, 9, 9, 9, 9));
  l.result({ type: "result", usage: full, modelUsage: { ...mu(O, 2000, 1000, 4000, 600, 400, 240, 0.033), ...mu(S, 1000, 500, 2000, 300, 200, 120, 0.00825) } }, S, null);
  ok(same(l.end(S, null), [{ model: S, ...ONE }]), "with no totals to start from, its messages say what the turn used, with no cost");
  for (const x of lines("m2", S)) l.note(x);
  l.result({ type: "result", usage: full, modelUsage: { ...mu(O, 2000, 1000, 4000, 600, 400, 240, 0.033), ...mu(S, 2000, 1000, 4000, 600, 400, 240, 0.0165) } }, S, null);
  ok(l.end(S, null)[0]?.cost_usd === 0.00825, "…and the next result has a base, so its cost is known");
  // (a message's lines say its counts out of order: the most any said is what it used)
  const order = new ClaudeMeter();
  for (const x of [lines("m9", S)[0], lines("m9", S)[2], lines("m9", S)[1]]) order.note(x);
  ok(order.end(S, null)[0]?.output_tokens === 500, "a line that says fewer tokens than one before it takes none away");
  // (/clear: the totals start anew; a failure's zeros say nothing)
  l.result({ type: "result", usage: full, modelUsage: mu(S, 1000, 500, 2000, 300, 200, 120, 0.00825) }, S, null);
  ok(l.end(S, null)[0]?.input_tokens === 1000, "totals that start anew (/clear): all of them is the turn's");
  for (const x of lines("m4", S)) l.note(x);
  l.result({ type: "result", is_error: true, usage: { input_tokens: 0, output_tokens: 0 }, modelUsage: {} }, S, null);
  ok(l.end(S, null)[0]?.input_tokens === 1000, "a failure that says zeros: what its messages said");
  for (const x of lines("m5", S)) l.note(x);
  l.result({ type: "result", usage: full, modelUsage: mu(S, 3000, 1500, 6000, 900, 600, 360, 0.02475) }, S, null);
  ok(l.end(S, null)[0]?.input_tokens === 1000, "…and the result after it isn't counted twice");
  // (the web page's guess at a model it has no price for)
  const g = new ClaudeMeter(); const x = mu("m-new", 10, 10, 0, 0, 0, 0, 1); x["m-new"].costBasis = "unknown";
  g.result({ type: "result", modelUsage: x }, "m-new", null);
  ok(g.end("m-new", null)[0]?.cost_usd === undefined, "a cost Claude Code only guessed isn't kept");
  // (long prompts: the part of the counts that went with them)
  const big = new UseSum(); big.add({ model: "m", input_tokens: 1000, output_tokens: 5, cache_read_tokens: 250_000 }, 251_000); big.add({ model: "m", input_tokens: 10, output_tokens: 1 }, 10);
  ok(same(big.list()[0].big, { 100000: { input_tokens: 1000, output_tokens: 5, cache_read_tokens: 250_000 }, 200000: { input_tokens: 1000, output_tokens: 5, cache_read_tokens: 250_000 } }) && big.list()[0].input_tokens === 1010, "which counts went with prompts past 100,000 and 200,000 tokens", big.list());
  ok(same(modelsOf(big.list()), big.list()) && modelsOf([{ model: "<b>", input_tokens: -1, output_tokens: "5", cost_usd: Infinity, big: { 5: {} } }, 7])[0] && same(modelsOf([{ model: "<b>", input_tokens: -1 }]), [{}]) && same(modelsOf(undefined), []) && tokensOf({ input_tokens: 1, cache_write_tokens: 2, cache_write_1h_tokens: 2 }) === 3, "read back, each field is checked, and a record with no models reads as none");
}

// ================= Codex
{
  const cwd = join(home, "cwork"), ch = join(home, "ch");
  mkdirSync(cwd, { recursive: true });
  const threads = new Map();
  let opts = {};
  const make = () => new CodexDriver({ cwd, bin: () => join(STUBS, "codex"), overrides: [], thread: (c) => threads.get(c), setThread: (c, t) => threads.set(c, t), opts: () => opts });
  let D = make();
  const account = { id: "x", configDir: ch };
  const run = async (chat, text, during) => { const c = collect(), t = D.turn(chat, `t${Math.random()}`, text, c.emit, account); await during?.(t, c); c.outcome = await t.done; return c; };
  const ONE = { input_tokens: 5, output_tokens: 3, cache_read_tokens: 4, cache_write_tokens: 1, thinking_tokens: 2 };
  const a = await run("c", "hello");
  ok(ENDS(a) && same(a.used()[0].models, [{ model: "gpt-stub", effort: "medium", ...ONE }]) && a.used()[0].paid === "plan", "Codex, none chosen: the model its thread runs on, that model's own thinking level, each kind of token, the subscription", a.used());
  ok(a.info().at(-1) === "gpt-stub/medium", "…and turn_info says so", a.info());
  opts = { model: "gpt-stub-mini", effort: "high" };
  const b = await run("c", "hello");
  ok(same(b.used()[0]?.models, [{ model: "gpt-stub-mini", effort: "high", ...ONE }]) && b.info().at(-1) === "gpt-stub-mini/high", "another model and level chosen: the turn's own", b.used());
  const cut = await run("c", "tellcut", async (t) => { await sleep(500); t.interrupt(); });
  ok(cut.outcome === "interrupted" && cut.used().length === 0, "a turn stopped before its request ended: Codex says the last numbers again, and they aren't counted again", cut.used());
  const comp = await run("c", "please compact");
  ok(same(comp.used()[0]?.models.map((m) => [m.input_tokens, m.output_tokens]), [[10, 6]]), "a compaction: its own request counts, the numbers said again don't", comp.used());
  const sub = await run("c", "sub agents");
  ok(same(sub.used()[0]?.models.map((m) => [m.model, m.effort, m.by, m.input_tokens, m.output_tokens]).sort(), [["gpt-stub-mini", "high", undefined, 5, 3], ["gpt-stub-mini", "low", "subagent", 100, 20]].sort()), "a subagent's thread: counted under its own model", sub.used());
  D.drop("c");
  opts = {};
  const re = await run("c", "hello");
  ok(same(re.used()[0]?.models, [{ model: "gpt-stub", effort: "medium", ...ONE }]) && re.info().at(-1) === "gpt-stub/medium", "resumed in a new process, nothing chosen any more: what the thread had used isn't this turn's, and it's back on what Codex runs by default, not on what a turn chose before", [re.used(), re.info()]);
  opts = { model: "gpt-stub-mini" };
  const lv = await run("c", "hello");
  ok(lv.info().at(-1) === "gpt-stub-mini/low", "a model chosen with no thinking level: that model's own, not the last one's", lv.info());
  opts = {};
  const back = await run("c", "hello");
  ok(back.info().at(-1) === "gpt-stub/medium" && back.used()[0]?.models[0].model === "gpt-stub", "…and with none chosen again, in the same process, the default", back.info());
  process.env.STUB_CONFIG = JSON.stringify({ model: "gpt-stub-safe", model_reasoning_effort: "low" });
  D.drop("c");
  const conf = await run("c", "hello");
  delete process.env.STUB_CONFIG;
  ok(conf.info().at(-1) === "gpt-stub-safe/low", "a model and level in the person's own Codex configuration: those are the default", conf.info());
  D.drop("c");
  const mv = await run("c", "moved on");
  ok(mv.used()[0]?.models[0].model === "gpt-stub-safe" && mv.info().some((x) => x.startsWith("gpt-stub-safe/")), "a turn Codex moved to another model: that one", mv.used());
  const st = await run("st", "slow one", async (t) => { await sleep(700); t.steer("two"); });
  ok(ENDS(st) && st.used()[0].usage.input_tokens === 5, "a steered turn: once", st.used());
  const old = await run("old", "onlylast");
  ok(same(old.used()[0]?.models, [{ model: "gpt-stub", effort: "medium", input_tokens: 6, output_tokens: 3, cache_read_tokens: 4 }]), "a Codex that says no total: its requests, and what it doesn't say left out", old.used());
  const long = await run("long", "long prompt");
  ok(same(Object.keys(long.used()[0]?.models[0].big ?? {}), ["100000", "200000", "272000"]), "a long prompt's part is told apart", long.used());
  const fail = await run("f", "fail now");
  ok(fail.outcome === "error" && ENDS(fail), "a failed turn still says what it used", fail.used());
  D.stopAll();
  // (as the real 0.177.4 said them: turn 1; turn 2 stopped, with the same numbers again; a resumed thread's)
  const T = (n) => ({ totalTokens: 3400 * n, inputTokens: 3000 * n, cachedInputTokens: 2000 * n, cacheWriteInputTokens: 100 * n, outputTokens: 400 * n, reasoningOutputTokens: 150 * n });
  const say = (m, turnId, total, last) => m.note({ method: "thread/tokenUsage/updated", params: { threadId: "th", turnId, tokenUsage: { total, last, modelContextWindow: 258400 } } }, "th", "gpt", "low");
  const m = new CodexMeter(); m.note({ method: "turn/started", params: { threadId: "th", turn: { id: "1" } } }, "th");
  say(m, "1", T(1), T(1)); say(m, "2", T(1), T(1));
  const r = new CodexMeter(); say(r, "2", T(3), { ...T(0), totalTokens: 6513 }); say(r, "3", T(4), T(1));
  const early = new CodexMeter(); early.note({ method: "thread/tokenUsage/updated", params: { threadId: "th", turnId: "2", tokenUsage: { total: T(3), last: T(1) } } }, null);
  ok(!early.sum.take().length && !!say(early, "3", T(3), T(1)) === false, "a resumed thread's numbers, before Codex has said which thread is the chat's: not a subagent's");
  const one = [{ model: "gpt", effort: "low", input_tokens: 900, output_tokens: 400, cache_read_tokens: 2000, cache_write_tokens: 100, thinking_tokens: 150 }];
  ok(same(m.sum.take(), one) && same(r.sum.take(), one), "the real Codex's own numbers, said twice and on resuming: each request once");
}
ok(usageEvent([], { paid: "plan" }) === null, "nothing known: no record");
done();
