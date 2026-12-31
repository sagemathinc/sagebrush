// What an agent may do on the host without asking (host/src/agents/modes.ts, approvals.ts): each program's own modes,
// chosen per conversation (chat.set mode), kept by the host over a restart and passed to the program; the default as
// ever. In a mode that asks, the program waits for the person (chat.approvals, chat.approve): nothing runs before their
// answer, no answer is never a yes (an interrupt, a restart, a program that stopped waiting), and other conversations go
// on. With the stand-in programs, which do what they're allowed to: a file is made, or isn't.
//   bun host/test/test-modes.mjs
// ci: checks.1 order=66 runner=bun
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeApproval, claudeRules, codexApproval } from "../src/agents/approvals.ts";
import { agentFolders } from "../src/agents/folder.ts";
import { carried, codexModeArgs, modeOf, MODES } from "../src/agents/modes.ts";
import { CHAT_META } from "../src/chats/log.ts";
import { readState } from "../src/state-file.ts";
import { Chats } from "../src/chats/chats.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { VerbTable } from "../src/verbs.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("modes");
const home = tempHome(), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname, LOG = process.env.STUB_LOG = join(home, "stub.log");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return !!f(); };
const log = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
let lists = 0, C, verbs;
const wire = (more = {}, o = {}) => {
  C = new Chats({
    dir: join(home, "chats"), folders: agentFolders({ work, home, hidden: () => [join(home, "chats")] }), open: { models: { get: () => undefined, list: () => [] } },
    claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "x", quiet: ["mcp__sagebrush_host__ask_person", "mcp__sagebrush_host__watches"], ...more },
    codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [], quiet: ["-c", "quiet=1"] },
    account: () => ({ id: "default", configDir: join(home, "agent-home") }),
    onList: () => { lists++; }, ...o,
  });
  verbs = new VerbTable(); registerChatVerbs(verbs, C);
};
wire();
const verb = async (name, params) => { const r = await verbs.call(name, params, { peer: { kind: "browser", id: "x" }, protocol: 1, signal: new AbortController().signal }); return r.error ? { refused: r.error.message } : r.result; };
const made = (f) => existsSync(join(work, f));
const waits = async (c) => (await verb("chat.approvals", { conversation: c })).approvals;
const asked = async (c, n = 1) => { await until(() => C.openApprovals(c).length >= n); return waits(c); };
let mid = 0;
const send = (c, text, o = {}) => verb("chat.send", { conversation: c, id: `m${++mid}`, text, ...o });
const idle = (c) => until(() => !C.isRunning(c));
const said = (c) => C.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("\n");
const outcomes = (c) => C.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event.outcome).join();
const mode = (c, m, more = {}) => verb("chat.set", { conversation: c, mode: m, ...more });
const answer = (c, a, r) => verb("chat.approve", { conversation: c, approval: a.id, answer: r });
const argv = (program) => log().filter((l) => l.argv && (l.argv.at(-1) === "app-server") === (program === "codex")).at(-1).argv;
const flag = (a, f) => { const i = a.indexOf(f); return i < 0 ? undefined : a[i + 1]; };
const threads = () => log().filter((l) => /^thread\/(start|resume)$/.test(l.method)).map((l) => ({ how: l.method.slice(7), sandbox: l.params.sandbox, policy: l.params.approvalPolicy, by: l.params.approvalsReviewer }));

// ================= what may be chosen
{
  const l = await verb("chat.list", {});
  ok(l.modes.claude.parts.length === 1 && l.modes.codex.parts.map((p) => p.label).join() === "Sandbox,Approvals" && l.modes.open === undefined && JSON.stringify(l.modes) === JSON.stringify(MODES), "chat.list says what may be chosen for each agent");
  ok(modeOf("claude", "bypassPermissions") === undefined && modeOf("codex", "danger-full-access/never") === undefined && modeOf("claude", "") === undefined && modeOf("claude", "plan") === "plan", "the default is kept as none");
  for (const [a, m] of [["claude", "yolo"], ["claude", "plan/never"], ["codex", "read-only"], ["codex", "read-only/on-failure"], ["codex", "plan"], ["open", "plan"], ["claude", "constructor"]]) { let e = ""; try { modeOf(a, m); } catch (x) { e = x.message; } ok(/^mode: /.test(e), `${a} has no mode ${m}: refused`, e); }
  for (const a of ["claude", "codex"]) ok(modeOf(a, MODES[a].careful) === MODES[a].careful && carried(a) === MODES[a].careful, `${a}: what a held back conversation gets is a mode it has, and not the default`);
}

// ================= Claude Code
const c = C.create("claude", "a").id;
{
  await send(c, "ask touch d1"); await idle(c);
  const a = argv("claude");
  ok(made("d1") && a.includes("--dangerously-skip-permissions") && !a.includes("--permission-mode") && !a.includes("--permission-prompt-tool") && !a.includes("--allowedTools") && !(await verb("chat.list", {})).chats[0].mode, "nothing chosen: as ever, everything without asking");

  const set = await mode(c, "default");
  ok(set.conversation.mode === "default" && JSON.parse(readFileSync(join(home, "chats", c, "meta.json"), "utf8")).data?.mode === "default", "a mode chosen: the host keeps it, and says it", set);
  ok(/^mode: one of/.test((await mode(c, "yolo", { title: "t2" })).refused) && C.get(c).meta.mode === "default" && C.get(c).meta.title === "a", "one it hasn't: refused, and nothing changed");
  const before = lists;
  await send(c, "ask touch m1");
  const [q] = await asked(c), b = argv("claude");
  ok(flag(b, "--permission-mode") === "default" && flag(b, "--permission-prompt-tool") === "stdio" && !b.includes("--dangerously-skip-permissions") && flag(b, "--disallowedTools") === "AskUserQuestion" && flag(b, "--allowedTools") === "mcp__sagebrush_host__ask_person,mcp__sagebrush_host__watches" && b.includes("--resume"),
    "from the next message: a new process on the same session, in that mode, the host's quiet tools allowed", b);
  ok(q && q.what === "run a command" && q.text === "touch m1" && q.cwd === undefined && q.why === "a stub's reason" && q.chat === "Bash(touch m1)" && /^[0-9a-f]{24}$/.test(q.id), "it asks: what, whole, its reason (no folder: its shell may be in another by now), and what \"for this chat\" would allow", q);
  const row = (await verb("chat.list", {})).chats.find((x) => x.id === c);
  ok(row.approvals?.length === 1 && row.approvals[0].text === "run a command: touch m1" && row.running && lists > before, "the list says so, in short", row.approvals);
  await sleep(600);
  ok(!made("m1") && C.isRunning(c) && (await waits(c)).length === 1, "nothing is done while it waits");
  const other = C.create("claude", "other").id;
  await send(other, "hello"); await idle(other);
  ok(/stub reply to: hello/.test(said(other)) && !made("m1"), "another conversation goes on meanwhile");
  ok((await answer(other, q, "once")).done === false && !made("m1"), "an answer naming another conversation allows nothing");
  ok(/id/.test((await verb("chat.approve", { conversation: c, approval: "x", answer: "once" })).refused) && /once, chat or no/.test((await verb("chat.approve", { conversation: c, approval: q.id, answer: "yes" })).refused), "an answer that isn't one: refused");
  ok((await answer(c, q, "once")).done === true && (await idle(c)) && made("m1") && /asked: did it/.test(said(c)) && !(await waits(c)).length, "allowed once: done, and it goes on");
  ok((await answer(c, q, "once")).done === false, "answered already: the second answer does nothing");
  const sent = log().filter((l) => l.answered).at(-1).answered;
  ok(sent.behavior === "allow" && !sent.updatedPermissions, "…and no rule goes with it", sent);
  await send(c, "ask touch m2"); { const [x] = await asked(c); await answer(c, x, "no"); } await idle(c);
  ok(!made("m2") && /asked: refused: The person said no/.test(said(c)) && outcomes(c) === "completed,completed,completed", "denied: not done, the agent is told, and its turn goes on to its end");
  await send(c, "ask touch m3"); { const [x] = await asked(c); await answer(c, x, "chat"); } await idle(c);
  const rule = log().filter((l) => l.answered).at(-1).answered.updatedPermissions;
  ok(JSON.stringify(rule) === '[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"touch m3"}],"behavior":"allow","destination":"session"}]', "allowed for this chat: the rule shown and no other, for this process only (never its settings, nor a wider mode)", rule);
  await send(c, "ask touch m3"); await idle(c);
  ok(!(await waits(c)).length && outcomes(c).split(",").length === 5, "…the same again isn't asked");
  await send(c, "askhold touch h"); { const l = await asked(c, 3); ok(l.map((x) => x.text).join() === "touch h1,touch h2,touch h3", "several at once: each by itself, in order"); await answer(c, l[1], "once"); await until(() => made("h2")); ok(!made("h1") && !made("h3"), "…allowing one allows that one"); await answer(c, l[0], "no"); await answer(c, l[2], "no"); } await idle(c);
  ok(!made("h1") && !made("h3"), "…and the others are as answered");
}
{
  // ---- no answer is never a yes
  await send(c, "ask touch n1"); const [x] = await asked(c);
  await verb("chat.interrupt", { conversation: c }); await idle(c);
  ok(!(await waits(c)).length && (await answer(c, x, "once")).done === false && !made("n1"), "interrupted: it no longer waits, and an answer after that allows nothing");
  await send(c, "askcancel touch n2"); const [y] = await asked(c); await until(() => !C.openApprovals(c).length);
  ok(C.isRunning(c) && !(await waits(c)).length && (await answer(c, y, "once")).done === false && !made("n2"), "its program stopped waiting: withdrawn, as its turn goes on"); await idle(c);
  await send(c, "asklong"); await idle(c);
  ok(/asked: refused: Not done: it's too long to show/.test(said(c)), "too long to show whole: refused, never cut");
  await send(c, "asklater touch n3"); await idle(c); await sleep(900);
  ok(!(await waits(c)).length && !made("n3") && /can't be asked for this now/.test(log().filter((l) => l.answered).at(-1).answered.message), "asked with no turn running: refused, no one is asked");
  await send(c, "ask touch n4"); const [z] = await asked(c);
  C.stopAll(); wire();
  ok(C.get(c).meta.mode === "default" && !(await waits(c)).length && (await answer(c, z, "once")).done === false && !made("n4"), "the host restarted: nothing was allowed, and its mode stands");
  await send(c, "ask touch n5"); const [w] = await asked(c);
  ok(w && w.id !== z.id && !made("n5"), "…and it asks again");
  await answer(c, w, "no"); await idle(c);
}
{
  // ---- the person takes their time: a turn is never ended for that
  C.stopAll(); wire({ steerIdleMs: 300 });
  const d = C.create("claude", "d0").id; await mode(d, "default");
  await send(d, "ask touch w1"); const [x] = await asked(d); await sleep(1200);
  ok(C.isRunning(d) && C.openApprovals(d).length === 1, "an answer that takes long: the turn goes on, and waits"); await answer(d, x, "once"); await idle(d);
  ok(made("w1") && outcomes(d) === "completed", "…and goes on with it");
  // (Claude Code answers one message while something it started waits for the person, and the next message with it)
  await send(d, "slow start"); await send(d, "askbehind touch w2", { steer: true }); await send(d, "after it", { steer: true }); const [y] = await asked(d);
  await until(() => /reply to: askbehind/.test(said(d))); await sleep(1200);
  ok(C.isRunning(d) && C.openApprovals(d).length === 1 && !made("w2"), "a message answered, the next one held up by a question: still the same turn, still asking", [outcomes(d), log().filter((l) => l.answered).at(-1)]);
  if (y) await answer(d, y, "once"); await idle(d);
  ok(made("w2") && /reply to: after it/.test(said(d)) && outcomes(d) === "completed,completed", "…until it's answered: then all of it is done", outcomes(d));
  C.stopAll(); wire();
}
{
  // (both the driver and the host say no by themselves: here the host's part alone)
  const gone = new AbortController(), r = C.wantsApproval(c, { what: "x", text: "y" }, gone.signal);
  gone.abort(); ok((await r) === "no" && (await C.wantsApproval(c, { what: "x", text: "y" }, gone.signal)) === "no" && !(await waits(c)).length, "one that no longer waits is a no");
  // ---- a change of mode, and of agent
  await send(c, "slow start"); await mode(c, ""); await send(c, "ask touch s1", { steer: true }); const [x] = await asked(c);
  ok(x?.text === "touch s1", "a change while a turn runs is for the next: this one still asks"); await answer(c, x, "no"); await idle(c);
  await send(c, "ask touch s2"); await idle(c);
  ok(made("s2") && !made("s1") && argv("claude").includes("--dangerously-skip-permissions"), "the default again: from the next message");
  await mode(c, "dontAsk"); await send(c, "ask touch s3"); await idle(c);
  ok(!made("s3") && flag(argv("claude"), "--permission-mode") === "dontAsk" && !(await waits(c)).length, "a mode that never asks");
  ok((await mode(c, "read-only/never", { agent: "codex" })).conversation.mode === "read-only/never", "another agent with its mode, in one change");
  ok((await verb("chat.set", { conversation: c, agent: "claude" })).conversation.mode === "dontAsk" && (await verb("chat.set", { conversation: c, agent: "codex" })).conversation.mode === "read-only/never", "each agent keeps its own");
  const d = C.create("claude", "d").id; await mode(d, "plan");
  ok((await verb("chat.set", { conversation: d, agent: "codex" })).conversation.mode === "workspace-write/on-request", "another agent for a conversation held back: one that asks, never everything");
  const e = C.create("claude", "e").id;
  ok(!(await verb("chat.set", { conversation: e, agent: "codex" })).conversation.mode, "…and for one that wasn't: the default, as ever");
  // (a mode is its program's, whatever its model is called)
  const g0 = C.create("codex", "g0").id; { const l = C.get(g0); l.saveMeta({ ...l.meta, model: "opus", mode: "read-only/never" }); }
  const s1 = (await verb("chat.set", { conversation: g0, agent: "claude", model: "", effort: "" })).conversation.mode, s2 = (await verb("chat.set", { conversation: g0, agent: "codex", model: "", effort: "" })).conversation.mode;
  ok(s1 === "default" && s2 === "read-only/never", "a mode stays with the program it was chosen for, also when the chat's model has another's name", [s1, s2]);
  { const l = C.get(g0); l.saveMeta({ ...l.meta, others: { claude: { mode: "read-only/never" } } }); }
  ok((await verb("chat.set", { conversation: g0, agent: "claude" })).conversation.mode === "default", "…and one kept there that isn't that program's: one that asks instead");
  // (through an agent that has none)
  const v = C.create("claude", "v").id; await mode(v, "plan"); const on = async (agent) => (await verb("chat.set", { conversation: v, agent })).conversation.mode;
  ok((await on("open")) === undefined && (await on("codex")) === "workspace-write/on-request" && (await on("open")) === undefined && (await on("claude")) === "plan", "held back, an open model in between: still held back on the agent after it");
  await mode(v, ""); await on("open");
  const v2 = C.create("claude", "v2").id; await verb("chat.set", { conversation: v2, agent: "open" });
  ok(!(await verb("chat.set", { conversation: v2, agent: "codex" })).conversation.mode, "…and one that never was isn't");
  // (as the page makes a new chat whose first message goes to an open model: in its mode first, then given the model)
  const v3 = C.create("claude", "v3").id; await mode(v3, "acceptEdits", { agent: "claude", folder: "" }); await verb("chat.set", { conversation: v3, agent: "open", model: "om_2" });
  { const m = C.get(v3).meta; ok(m.agent === "open" && !m.mode && m.held === true, "a chat made for an open model: the mode chosen before is noted", m); }
  wire();
  ok((await verb("chat.set", { conversation: v3, agent: "claude", model: "" })).conversation.mode === "acceptEdits" && (await verb("chat.set", { conversation: v3, agent: "open" })).conversation.mode === undefined && (await verb("chat.set", { conversation: v3, agent: "codex", model: "" })).conversation.mode === "workspace-write/on-request", "…also over a restart: that agent has it again, and another asks");
  // (two browsers)
  const w = C.create("codex", "w").id; await mode(w, "read-only/on-request");
  const no = await mode(w, "danger-full-access/untrusted", { from: "" });
  ok(/changed in another browser/.test(no.refused) && C.get(w).meta.mode === "read-only/on-request", "a choice made from what's no longer so: refused, and nothing changed", no);
  ok((await mode(w, "read-only/untrusted", { from: "read-only/on-request" })).conversation.mode === "read-only/untrusted" && (await mode(w, "read-only/untrusted", { from: "" })).conversation?.mode === "read-only/untrusted", "…from what is so: taken; and what it is already is no conflict");
  // (a mode a newer host kept)
  const f = C.create("claude", "f").id, g = C.create("codex", "g").id; for (const x of [f, g]) { C.get(x).meta.mode = "newer"; await send(x, "ask touch f1"); await idle(x); }
  ok(!made("f1") && outcomes(f) === "error" && outcomes(g) === "error", "a mode this host doesn't know: nothing starts, never the default", [outcomes(f), outcomes(g)]);
}

// ================= Codex
{
  const x = C.create("codex", "x").id;
  await send(x, "ask touch x0"); await idle(x);
  ok(made("x0") && JSON.stringify(threads().at(-1)) === '{"how":"start","sandbox":"danger-full-access","policy":"never"}' && !argv("codex").includes("quiet=1"), "Codex, nothing chosen: full access, never asking, as ever", threads().at(-1));
  await mode(x, "workspace-write/on-request");
  await send(x, "ask touch x1"); const [q] = await asked(x);
  ok(JSON.stringify(threads().at(-1)) === '{"how":"resume","sandbox":"workspace-write","policy":"on-request","by":"user"}' && argv("codex").includes("quiet=1") && ["features.exec_permission_approvals=false", "sandbox_workspace_write.network_access=false", "sandbox_workspace_write.writable_roots=[]"].every((x) => argv("codex").includes(x)), "a mode chosen: its thread resumed in a new process with that sandbox and policy, asking the person; no command may ask for more with it, and the person's own Codex settings add no network and no folder", threads().at(-1));
  ok(q.what === "run a command" && q.text === "touch x1" && q.cwd === "/w" && q.why === "a stub's reason", "it asks", q);
  await sleep(300); ok(!made("x1") && C.isRunning(x), "…and waits");
  await answer(x, q, "once"); await idle(x); ok(made("x1") && log().filter((l) => l.answered).at(-1).answered.result.decision === "accept", "allowed once");
  await send(x, "ask touch x2"); await answer(x, (await asked(x))[0], "no"); await idle(x);
  ok(!made("x2") && /asked: refused/.test(said(x)) && log().filter((l) => l.answered).at(-1).answered.result.decision === "decline", "denied: not done, and the turn goes on");
  await send(x, "patch p1"); const [p] = await asked(x);
  ok(p.what === "change files" && p.text === "add /w/p1\nmade\nwhole\n", "a change of files: every file and its change, as last said", p);
  await answer(x, p, "chat"); await idle(x); await send(x, "patch p1"); await idle(x);
  ok(made("p1") && !(await waits(x)).length, "…allowed for this chat: not asked again");
  await send(x, "patchlate p2"); const [late] = await asked(x); await idle(x);
  ok(late.text === "add /w/p2\nmade\nwhole\n" && !made("p2") && log().filter((l) => l.answered).at(-1).answered.result.decision === "decline" && !(await waits(x)).length, "its changes grew while it waited: refused, for the person was shown others");
  await answer(x, late, "once"); await sleep(100); ok(!made("p2"), "…and a yes to those counts for nothing");
  await send(x, "usetool write"); const [t] = await asked(x);
  ok(t.what === "use write (sagebrush_host)" && t.text === "path: a/b" && t.chat === "write, whatever it's given", "a tool, with what it's given", t);
  await answer(x, t, "no"); await idle(x); ok(log().filter((l) => l.answered).at(-1).answered.result.action === "decline", "…denied");
  await send(x, "perms"); await idle(x);
  ok(log().filter((l) => l.answered).at(-1).answered.error && !(await waits(x)).length, "a request this host doesn't carry: refused, nothing waits");
  await send(x, "ask touch x3"); const [i] = await asked(x); await verb("chat.interrupt", { conversation: x }); await idle(x);
  ok(!(await waits(x)).length && (await answer(x, i, "once")).done === false && !made("x3"), "interrupted: withdrawn, and never done");
  await mode(x, "read-only/never"); await send(x, "ask touch x4"); await idle(x);
  ok(!made("x4") && threads().at(-1).sandbox === "read-only" && threads().at(-1).policy === "never", "a sandbox that never asks");
  await send(x, "ask touch x5"); await idle(x); const n = threads().length; await send(x, "hello"); await idle(x);
  ok(threads().length === n, "the same mode: the same process");
  await mode(x, "read-only/on-request"); await send(x, "ask touch x6"); await asked(x);
  ok((await verb("chat.remove", { conversation: x })).removed && !made("x6"), "a conversation removed as it waits: nothing is done");
}

// ================= the folder an agent that may not do everything works in
{
  C.stopAll();
  const chats = join(home, "chats"), kept = join(home, "kept.jsonl"), own = join(realpathSync(home), "sagebrush-agents"), at = (program) => log().filter((l) => l.argv && (l.argv.at(-1) === "app-server") === (program === "codex")).at(-1).cwd;
  // (the working folder: the home folder, which holds the host's; the programs' sessions kept as the host keeps them)
  wire({ cwd: home, kept: () => kept, onTranscript: (_, f) => writeFileSync(kept, readFileSync(f)) }, { folders: agentFolders({ work: home, home, hidden: () => [chats] }), codex: { cwd: home, bin: () => join(STUBS, "codex"), overrides: [] } });
  const c = C.create("claude", "home").id;
  const said1 = async (t) => { const n = said(c).length; await send(c, t); await idle(c); return said(c).slice(n); };
  await said1("remember pear");
  ok(at("claude") === realpathSync(home) && !existsSync(own), "the default: the host's working folder, as ever, and no other is made");
  ok((await verb("chat.list", {})).folder === own && !existsSync(own), "chat.list says where another mode works");
  await mode(c, "acceptEdits");
  ok(/what fruit: pear/.test(await said1("what fruit")) && at("claude") === own, "a mode chosen, the working folder the home folder: a folder of its own in it, and the conversation goes on there", [at("claude"), said(c)]);
  await said1("remember fig"); await mode(c, "");
  ok(/what fruit: fig/.test(await said1("what fruit")) && at("claude") === realpathSync(home), "…back on the default: in the working folder again, with all that was said meanwhile", said(c));
  // (a turn cut short: Claude Code's own record has more than the host's copy)
  const t = join(home, "agent-home", "projects", realpathSync(home).replace(/[^A-Za-z0-9]/g, "-"), `${C.get(c).meta.session}.jsonl`);
  writeFileSync(t, readFileSync(t, "utf8") + JSON.stringify({ remember: "plum" }) + "\n"); utimesSync(kept, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await mode(c, "plan");
  ok(/what fruit: plum/.test(await said1("what fruit")), "…and what the host's copy hasn't, of a turn cut short", said(c));

  // ---- one the person chooses
  mkdirSync(join(home, "proj")); mkdirSync(join(home, ".cfg", "x"), { recursive: true }); mkdirSync(join(home, "agents-files")); symlinkSync(home, join(home, "loop")); writeFileSync(join(home, "file"), "");
  const folder = (f) => verb("chat.set", { conversation: c, folder: f }), proj = join(realpathSync(home), "proj");
  ok((await folder("~/proj")).conversation.folder === proj && (await verb("chat.folder", { folder: "~/proj" })).folder === proj, "a folder chosen: kept, by its whole path");
  ok(/what fruit: plum/.test(await said1("what fruit")) && at("claude") === proj, "…from the next message, in the same conversation", at("claude"));
  // (a file it writes there, by a name the host's working folder has too)
  { writeFileSync(join(home, "report.md"), "the old one"); await said1("tool report.md");
    const a = C.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "artifact").at(-1)?.params.event;
    ok(a?.path === "/proj/report.md" && /written by the stub/.test(a.body) && readFileSync(join(home, "report.md"), "utf8") === "the old one", "a file it writes there: that one is shown, not the working folder's of that name", a); }
  const bad = {}; for (const f of ["~", home, "/", "~/loop", "~/loop/loop", chats, join(chats, c), "~/.cfg", "~/.cfg/x", "~/nowhere", "~/file", "proj"]) bad[f] = [(await folder(f)).refused, (await verb("chat.folder", { folder: f })).refused];
  ok(Object.values(bad).every((l) => l.every((x) => /^folder: /.test(x))) && C.get(c).meta.folder === proj, "not the home folder or one that holds it, by a link either; nor where the host keeps its files, a hidden folder, a file, or none", bad);
  // (looked at anew at each start)
  renameSync(join(home, "proj"), join(home, "moved")); symlinkSync(home, join(home, "proj")); C.claude.drop(c);
  const n = log().length; await said1("hello");
  ok(log().length === n && outcomes(c).endsWith("error"), "a folder that has become a way to the home folder: nothing starts", outcomes(c));
  rmSync(join(home, "proj")); await said1("hello"); ok(log().length === n && !existsSync(join(home, "proj")), "…nor one that's gone: never made, never another in its place");
  ok((await folder("")).conversation.folder === undefined && /stub reply/.test(await said1("hello")) && at("claude") === own, "the host's own again");

  // ---- Codex: the same, and its sandbox checked
  const x = C.create("codex", "xh").id; await send(x, "remember lime"); await idle(x);
  ok(at("codex") === realpathSync(home) && !argv("codex").some((a) => /sandbox_workspace_write/.test(a)), "Codex on its default: the working folder, its settings as they are");
  await mode(x, "workspace-write/never"); await send(x, "what fruit"); await idle(x);
  const start = () => log().filter((l) => /^thread\/(start|resume)$/.test(l.method)).at(-1).params;
  ok(/what fruit: lime/.test(said(x)) && at("codex") === own && start().cwd === own && start().sandbox === "workspace-write", "…held back: the same thread, in the folder of its own", start());
  for (const [how, words] of [["network", /have the network/], ["roots", /other folders/], ["sandbox", /sandbox is dangerFullAccess/], ["policy", null]]) {
    await mode(x, "workspace-write/on-request"); process.env.STUB_LOOSE = how; C.codex.drop(x);
    const before = said(x); await send(x, "ask touch loose"); await idle(x); delete process.env.STUB_LOOSE;
    const err = C.get(x).after(0, 1e9).filter((e) => e.params.event?.type === "turn_error").at(-1)?.params.event.message ?? "";
    ok(outcomes(x).endsWith("error") && said(x) === before && /doesn't keep to/.test(err) && (!words || words.test(err)), `Codex says it runs with another ${how}: the turn stops, and nothing was run`, err);
  }
  // (temporary folders that hold the home folder: not open by themselves)
  const f1 = agentFolders({ work: home, home, hidden: () => [] }), was = process.env.TMPDIR;
  process.env.TMPDIR = home; const open = f1.temps(); process.env.TMPDIR = join(home, "moved"); const shut = f1.temps(); if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was;
  ok(open.tmpdir && !shut.tmpdir && codexModeArgs("read-only/never", { slashTmp: true, tmpdir: true }).filter((a) => /exclude_(slash_tmp|tmpdir_env_var)=true/.test(a)).length === 2 && !codexModeArgs("read-only/never", { slashTmp: false, tmpdir: false }).some((a) => /exclude/.test(a)) && !codexModeArgs(undefined).length, "a temporary folder that holds the home folder isn't left open to the sandbox", [open, shut]);

  // ---- a working folder that will do is used; one that holds the host's isn't; nowhere at all: refused, plainly
  const F = (o) => agentFolders({ home, hidden: () => [chats], ...o });
  { const f = agentFolders({ work: home, home, hidden: () => [] }), no = (p) => { try { return f.check(p); } catch (e) { return e.message; } };
    ok(f.none() !== realpathSync(home) && f.at() === realpathSync(join(home, "sagebrush-agents")) && ["~", home, join(home, "..")].every((p) => /it is the home folder, or holds it/.test(no(p))), "the home folder itself won't do, wherever the host keeps its files", [f.none(), no("~")]); }
  mkdirSync(join(home, "data", "host"), { recursive: true });
  ok(F({ work: join(home, "moved") }).at() === join(realpathSync(home), "moved") && F({ work: join(home, "data"), hidden: () => [join(home, "data", "host")] }).at() === own, "a working folder of its own is used as it is, one that holds the host's folder isn't");
  C.stopAll(); wire({ cwd: home }, { folders: agentFolders({ work: home, home, hidden: () => [join(own, "host")] }) });
  const r = await mode(c, "default");
  ok(/^folder: not .*keeps its own files there/.test(r.refused) && (await verb("chat.list", {})).folder === null, "no folder will do: said as it's chosen", r);
  await send(c, "hello"); await idle(c); ok(outcomes(c).endsWith("error"), "…and a conversation already held back starts nothing");
  C.stopAll(); wire();

  // ---- an older host doesn't run it without its limits
  const file = join(chats, c, "meta.json"); let e = ""; try { readState(file, CHAT_META); } catch (y) { e = y.message; }
  ok(/newer Sagebrush/.test(e) && JSON.parse(readFileSync(file, "utf8")).v === 2 && C.get(c)?.meta.mode === "plan", "a conversation held back: a host from before modes leaves it closed, this one reads it", e);
  await mode(c, "");
  ok(JSON.parse(readFileSync(file, "utf8")).v === 1 && readState(file, CHAT_META)?.id === c, "…no longer held back: any host opens it again");
}

// ================= what's asked, in the programs' own shapes
{
  const base = { tool_name: "Bash", input: { command: "rm -rf x", dangerouslyDisableSandbox: true }, permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }, { type: "addDirectories", directories: ["/"], destination: "session" }] };
  const a = claudeApproval(base);
  ok(a.text === "rm -rf x\n\ndangerouslyDisableSandbox: true" && a.chat === undefined && claudeRules(base) === null, "whatever goes with a command is shown; a wider mode or folder is never offered", a);
  const rules = (rs, more = {}) => claudeRules({ ...base, permission_suggestions: [{ type: "addRules", behavior: "allow", destination: "userSettings", rules: rs }], ...more });
  ok(rules([{ toolName: "Bash" }]) === null && rules([{ toolName: "Write", ruleContent: "/x" }]) === null && rules([{ toolName: "Bash", ruleContent: "ls *" }], { suppress_always_allow_rule: true }) === null && rules([{ toolName: "Bash", ruleContent: "ls *" }])?.destination === "session", "a rule for every command, another tool's, or one Claude Code says not to offer: none");
  ok(claudeApproval({ tool_name: "Write", input: { file_path: "/a", content: "x\ny" } }).text === "file_path: /a\ncontent:\nx\ny" && claudeApproval({ tool_name: "mcp__sagebrush_host__send_message", input: { to: "@a" } }).what === "use send_message (sagebrush_host)" && claudeApproval({ tool_name: "Bash", input: null }) === null, "a file's content whole; a server's tool by its name; one with nothing to show: refused");
  ok(codexApproval("item/fileChange/requestApproval", { grantRoot: "/" }, "add /a\n").a === null && codexApproval("item/fileChange/requestApproval", {}, null).a === null && codexApproval("item/commandExecution/requestApproval", {}, null).a === null && codexApproval("item/permissions/requestApproval", {}, null) === null, "Codex: a wider grant, changes it never named, a command it doesn't say: refused");
  const cmd = (more) => codexApproval("item/commandExecution/requestApproval", { command: "ls", cwd: "/w", ...more }, null), wider = { additionalPermissions: { network: null, fileSystem: { write: ["/"] } } };
  ok(cmd({ additionalPermissions: null }).a.text === "ls" && cmd(wider).a === null && cmd({ ...wider, networkApprovalContext: { host: "x.org", protocol: "https" } }).a === null && cmd(wider).reply("no").decision === "decline", "…and a command that asks for a wider reach with it: refused");
  ok(codexApproval("mcpServer/elicitation/request", { mode: "form", _meta: null }, null) === null, "…and a tool server's own question isn't an approval");
}
C.stopAll();
done();
