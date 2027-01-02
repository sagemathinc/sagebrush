// Conversations on the host (host/src/chats/): the log (numbered events on disk before anyone hears of them, chunks
// closed at a turn's end, a crash's cut line dropped, a newer host's log refused), the model (a message starts a turn,
// is steered into a running one, or is queued for the next; a resend is harmless; interrupting drops the queue; the
// session and Codex's thread kept across restarts; choices taking effect at the next turn; removing moves aside), and
// the chat verbs over the transport with the stand-in agents: create, send, the events as notifications, catching up
// with chat.events, and bad params refused.
//   bun host/test/test-chats.mjs
// ci: checks.1 order=65 runner=bun
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Chats } from "../src/chats/chats.ts";
import { ConversationLog, validOption } from "../src/chats/log.ts";
import { ERR } from "../src/protocol.ts";
import { startTransport } from "../src/transport.ts";
import { registerChatVerbs } from "../src/verbs/chat.ts";
import { VerbTable } from "../src/verbs.ts";
import { openXchat } from "../src/xchat/xchat.ts";
import { AccountError } from "../src/agents/accounts.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome } from "./kit.mjs";

const { ok, done, part } = check("chats", { atOnce: 16 }); // (its parts mostly wait)
const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(String(e?.message ?? e)));
const home = tempHome();
const STUBS = new URL("./stubs/", import.meta.url).pathname;
const STUB_LOG = join(home, "stub.log");
process.env.STUB_LOG = STUB_LOG;
// (the stand-ins keep their transcripts in folders of this run's own)
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "claude"), CODEX_HOME: join(home, "codex") });
const STUB_REQUESTS = join(home, "stub-requests.log");
process.env.STUB_REQUESTS = STUB_REQUESTS;
/** how often the agents' own transcripts have these words */
const recorded = (words) => readdirSync(home, { recursive: true }).filter((f) => /(^|\/)(projects|sessions)\/.*\.jsonl$/.test(f)).reduce((n, f) => n + readFileSync(join(home, f), "utf8").split(words).length - 1, 0);
const requests = () => (existsSync(STUB_REQUESTS) ? readFileSync(STUB_REQUESTS, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
const argvs = () => (existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.argv && l.argv.at(-1) !== "app-server" && !["--version", "auth"].includes(l.argv[0])).map((l) => l.argv) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(25); } return !!f(); };
const dir = join(home, "chats");
const events = [];
let lists = 0;
const make = () => new Chats({
  dir,
  claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions", configDirs: () => [undefined, join(home, "codex-home")] },
  codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [undefined, join(home, "codex-home")] },
  account: () => ({ id: "default", configDir: join(home, "codex-home") }),
  onEvent: (e) => events.push(e),
  onList: () => { lists++; },
});
const finishedTurns = (l) => l.after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_finished");

await part("the model", async () => {
// ================= the model
let C = make();
const m = C.create("claude", "first");
ok(/^[a-z2-7]{16}$/.test(m.id) && m.agent === "claude" && !m.started && /^[0-9a-f-]{36}$/.test(m.session) && lists > 0, "a new conversation: an id, its agent, its own Claude Code session (not started yet); the list said to change");
const L = C.get(m.id);
ok(C.send(m.id, { id: "m1", text: "hello" }) === "started", "a message with no turn running: starts one");
ok(await until(() => finishedTurns(L).length === 1), "the turn runs to its end");
const ev = L.after(0);
ok(ev[0].seq === 1 && ev[0].method === "chat.message" && ev[0].params.author === "person" && ev[0].params.text === "hello" && ev[0].params.conversation === m.id, "the message is the log's first event, numbered 1, with its conversation");
ok(ev.every((e, i) => e.seq === i + 1) && ev.filter((e) => e.method === "turn.event").every((e) => typeof e.params.turn_id === "string"), "every event numbered in order, each turn event with its turn's id");
ok(events.length === ev.length && events.every((e, i) => e.seq === ev[i].seq), "each event heard (onEvent) after it's logged, in order");
ok(ev.some((e) => e.params.event?.type === "text_delta" && e.params.event.text === "stub reply to: hello"), "the agent's reply is in the log");
{
  // (a Claude conversation with no model chosen: shown as the default's exact ID, and run with it)
  const first = argvs().at(-1);
  ok(m.model === "claude-opus-5-6" && L.meta.model === undefined && C.list().find((c) => c.id === m.id)?.model === "claude-opus-5-6" && first[first.indexOf("--model") + 1] === "claude-opus-5-6",
    "a Claude conversation with no model: shown as claude-opus-5-6 (nothing saved), and Claude Code started with --model claude-opus-5-6", [m.model, first]);
}
ok(readdirSync(join(L.dir, "chunks")).length === 1 && readFileSync(join(L.dir, "live.jsonl"), "utf8") === "", "the turn's end closes a chunk (live.jsonl emptied)");
ok(JSON.parse(readFileSync(join(L.dir, "meta.json"), "utf8")).v === 1 && C.get(m.id).meta.started === true, "meta.json is a versioned state file; the session is now started");
ok(C.send(m.id, { id: "m1", text: "hello" }) === "duplicate" && L.after(0).filter((e) => e.params.id === "m1").length === 1, "the same message id again: 'duplicate', not logged or run twice");

// (steer into a running turn; a plain message while one runs is queued, then runs as the next turn)
ok(C.send(m.id, { id: "m2", text: "slow work" }) === "started");
await sleep(300);
ok(C.send(m.id, { id: "m3", text: "steer this", steer: true }) === "delivered", "a steer while the turn runs: delivered into it");
ok(L.after(0).some((e) => e.method === "chat.receipt" && e.params.id === "m3" && e.params.state === "delivered"), "…with a receipt");
{
  // (one that says which turn it's for)
  const now = L.after(0).findLast((e) => e.params.event?.type === "turn_started").params.turn_id, n = L.after(0).length;
  let no; try { C.send(m.id, { id: "m3b", text: "for this one", steer: true, turn: "tanother" }); } catch (e) { no = e.message; }
  ok(no === "the turn it was for has ended" && L.after(0).length === n, "a steer for a turn that isn't the one running: refused, nothing logged", [no, L.after(0).slice(n)]);
  ok(C.send(m.id, { id: "m3b", text: "for this one", steer: true, turn: now }) === "delivered" && C.send(m.id, { id: "m3b", text: "for this one", steer: true, turn: "tanother" }) === "duplicate", "…for the one running: delivered; and again, whatever it's said to be for: a duplicate");
}
ok(C.send(m.id, { id: "m4", text: "after that" }) === "queued" && C.list().find((c) => c.id === m.id).queued === 1, "a plain message while it runs: queued, and the list says so");
ok(await until(() => finishedTurns(L).length === 3), "the queued message ran as the next turn");
const texts = L.after(0).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text);
ok(texts.includes("stub reply to: steer this") && texts.includes("stub reply to: after that"), "both answered");

// (interrupt drops the queue)
C.send(m.id, { id: "m5", text: "slow again" });
await sleep(300);
C.send(m.id, { id: "m6", text: "never runs" });
ok(C.interrupt(m.id) === true, "interrupt: the running turn ends");
await sleep(1500);
ok(finishedTurns(L).at(-1).params.event.outcome === "interrupted" && !L.after(0).some((e) => e.params.event?.text === "stub reply to: never runs") && !C.isRunning(m.id), "…and what was queued is dropped");
ok(C.interrupt(m.id) === false, "interrupting with nothing running: false");
ok(L.after(0).some((e) => e.method === "chat.receipt" && e.params.id === "m6" && e.params.state === "dropped") && !L.after(0).some((e) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.id !== "m6"), "…each dropped message with its own 'dropped' receipt (and no other)");
// (a message queued after the interrupt, while the turn is still ending: not dropped, it runs)
C.send(m.id, { id: "m6b", text: "slow once more" });
await sleep(300);
C.send(m.id, { id: "m6c", text: "dropped too" });
C.interrupt(m.id);
const late = C.send(m.id, { id: "m6d", text: "after the interrupt" });
ok(await until(() => L.after(0).some((e) => e.params.event?.text === "stub reply to: after the interrupt") && finishedTurns(L).length === 6 && !C.isRunning(m.id)), "a message sent just after an interrupt runs", late);
ok(L.after(0).some((e) => e.params.id === "m6c" && e.params.state === "dropped") && !L.after(0).some((e) => e.params.id === "m6d" && e.params.state === "dropped"), "…and only what was queued before the interrupt is reported dropped");
ok(L.after(0).filter((e) => e.method === "turn.event").every((e) => e.params.agent === "claude"), "every turn event names the agent that ran it");

// (choices at the next turn; the session resumed)
C.set(m.id, { model: "opus", title: "renamed" });
C.send(m.id, { id: "m7", text: "with opus" });
ok(await until(() => finishedTurns(L).length === 7), "(the turn with the new model ran)");
const last = argvs().at(-1);
ok(last.includes("--resume") && last[last.indexOf("--resume") + 1] === m.session && last[last.indexOf("--model") + 1] === "claude-opus-5-6" && C.get(m.id).meta.title === "renamed", "a model chosen (\"opus\"): the next turn runs its line's exact ID, resuming the same session; the title changed", last);
ok(C.get(m.id).meta.model === "claude-opus-5-6" && C.list().find((c) => c.id === m.id)?.model === "claude-opus-5-6", "…kept and shown as claude-opus-5-6, what ran");
// (a Claude conversation's saved model: an alias, an older ID, a dated one, none: its line's current exact ID)
for (const [given, want] of [["opus", "claude-opus-5-6"], ["claude-opus-5-5", "claude-opus-5-6"], ["claude-opus-4-8", "claude-opus-5-6"], ["opusplan", "claude-opus-5-6"],
  ["sonnet", "claude-sonnet-5-6"], ["claude-sonnet-5-5", "claude-sonnet-5-6"], ["claude-sonnet-4-5-20250929", "claude-sonnet-5-6"],
  ["haiku", "claude-haiku-5-5"], ["claude-haiku-4-5", "claude-haiku-5-5"], ["fable", "claude-fable-5-2"], ["claude-fable-5-1", "claude-fable-5-2"],
  ["claude-opus-5-6", "claude-opus-5-6"], ["claude-fable-5-2", "claude-fable-5-2"], ["claude-sonnet-5-6", "claude-sonnet-5-6"], ["claude-haiku-5-5", "claude-haiku-5-5"],
  ["Sonnet", "claude-sonnet-5-6"], ["claude-3-5-sonnet-20241022", "claude-sonnet-5-6"], ["claude-3-opus-20240229", "claude-opus-5-6"],
  ["sonnet[1m]", "claude-sonnet-5-6"], ["opus[1m]", "claude-opus-5-6"]]) {
  C.set(m.id, { model: given });
  ok(C.get(m.id).meta.model === want && C.list().find((c) => c.id === m.id)?.model === want, `a Claude conversation's model "${given}": kept and shown as ${want}`, C.get(m.id).meta.model);
}
C.set(m.id, { model: "" });
ok(C.get(m.id).meta.model === undefined && C.list().find((c) => c.id === m.id)?.model === "claude-opus-5-6", "a Claude conversation's model cleared: nothing saved, shown as the default, claude-opus-5-6");
{
  let r = null; try { C.set(m.id, { model: "gpt-5.5", title: "not this" }); } catch (x) { r = x; }
  ok(r && /model: one of claude-opus-5-6, claude-fable-5-2, claude-sonnet-5-6, claude-haiku-5-5/.test(r.message) && C.get(m.id).meta.title === "renamed", "a model naming no Claude line, for a Claude conversation: refused, with the choices, and nothing else changed", r?.message);
  // (only a whole line name, an exact ID of a line, or one of Claude Code's own aliases: never a name that merely has a
  //  line's name in it)
  C.set(m.id, { model: "haiku" });
  for (const bad of ["octopus-v2", "sonneteer", "unfabled", "opus-mini", "claude-opus", "claude-opus-x", "my-sonnet-5-6", "claude-sonnet-5-6-turbo", "haiku[1m]", "sonnet[2m]"]) {
    let x = null; try { C.set(m.id, { model: bad, title: "changed" }); } catch (y) { x = y; }
    ok(x && /^model: /.test(x.message) && C.get(m.id).meta.model === "claude-haiku-5-5" && C.get(m.id).meta.title === "renamed", `a Claude conversation's model "${bad}": refused, its model (Haiku) and title kept`, [x?.message, C.get(m.id).meta]);
  }
}
{
  // (a conversation an older host saved with an alias, read as it is: shown and run as its line's current ID)
  const l = C.get(m.id); l.saveMeta({ ...l.meta, model: "sonnet" });
  C.send(m.id, { id: "m7s", text: "an alias saved by an older host" });
  ok(await until(() => finishedTurns(L).length === 8), "(the turn with the saved alias ran)");
  const a = argvs().at(-1);
  ok(a[a.indexOf("--model") + 1] === "claude-sonnet-5-6" && C.list().find((c) => c.id === m.id)?.model === "claude-sonnet-5-6", "a saved alias (\"sonnet\", by an older host): shown as claude-sonnet-5-6 and Claude Code started with --model claude-sonnet-5-6", a);
  ok(L.after(0).some((e) => e.params.event?.type === "turn_info" && e.params.event.model === "claude-sonnet-5-6"), "…and Claude Code says it runs that model (turn_info)");
  C.set(m.id, { model: "opus" });
}
{
  // (Claude Code's own /model switches the running process; a model chosen after that is the one the next request runs,
  //  even one the conversation already showed (its process restarts on the same session))
  const q = C.create("claude", "model switch"), Q = C.get(q.id);
  C.send(q.id, { id: "q1", text: "/model sonnet" });
  ok(await until(() => finishedTurns(Q).length === 1), "(the /model turn ran)");
  C.send(q.id, { id: "q2", text: "still sonnet" });
  ok(await until(() => finishedTurns(Q).length === 2), "(the next turn ran)");
  const q2 = requests().at(-1);
  ok(q2.text === "still sonnet" && q2.model === "sonnet" && argvs().filter((a) => a.includes(q.session)).length === 1, "Claude Code's own /model, nothing chosen since: the same process, on the model it switched to", q2);
  C.set(q.id, { model: "claude-opus-5-6" });
  C.send(q.id, { id: "q3", text: "Reply ok" });
  ok(await until(() => finishedTurns(Q).length === 3), "(the turn after choosing a model ran)");
  const q3 = requests().at(-1), a3 = argvs().at(-1);
  ok(q3.text === "Reply ok" && q3.model === "claude-opus-5-6" && a3[a3.indexOf("--resume") + 1] === q.session && C.list().find((c) => c.id === q.id)?.model === "claude-opus-5-6",
    "/model sonnet, then claude-opus-5-6 chosen (what it already showed): the next request runs claude-opus-5-6, resuming the same session", [q3, a3]);
  C.send(q.id, { id: "q4", text: "/model haiku" });
  ok(await until(() => finishedTurns(Q).length === 4), "(a second /model turn ran)");
  C.set(q.id, { model: "opus" });
  C.send(q.id, { id: "q5", text: "Reply ok again" });
  ok(await until(() => finishedTurns(Q).length === 5), "(the turn after choosing the same model again ran)");
  const q5 = requests().at(-1);
  ok(q5.text === "Reply ok again" && q5.model === "claude-opus-5-6", "/model haiku, then the model already saved chosen again: the next request runs claude-opus-5-6", q5);
  C.set(q.id, { title: "only a title" });
  C.send(q.id, { id: "q6", text: "a title changed" });
  ok(await until(() => finishedTurns(Q).length === 6), "(the turn after a title change ran)");
  ok(argvs().filter((a) => a.includes(q.session)).length === 3, "…a title changed, no model chosen: the same process");
  C.remove(q.id);
}
let e = null; try { C.set(m.id, { model: "bad model!" }); } catch (x) { e = x; }
ok(e && /model:/.test(e.message), "a model name with odd characters: refused");
for (const [k, v] of [["model", "--add-dir"], ["model", "-x"], ["effort", "--dangerously-skip-permissions"], ["model", ".hidden"]]) {
  let r = null; try { C.set(m.id, { [k]: v }); } catch (x) { r = x; }
  ok(r && new RegExp(`${k}:`).test(r.message), `a ${k} starting with "${v[0]}" (${v}): refused, so it can never be read as a flag`, r?.message);
}
ok(validOption("claude-opus-4.5") && validOption("high") && validOption("4o") && !validOption("-x"), "a model or effort starting with a letter or digit: accepted; one starting with - is not");

// (restart: the conversation, its session and its log are all there)
C.stopAll();
const before = L.after(0).length;
C = make();
const L2 = C.get(m.id);
ok(L2 && L2.after(0).length === before && L2.last === before && L2.meta.session === m.session && L2.meta.started && L2.meta.model === "claude-opus-5-6", "a restarted host: the conversation, every event, its session and choices");
ok(C.send(m.id, { id: "m1", text: "hello" }) === "duplicate", "…and a message it already had is still a duplicate");

// (Codex: a conversation on Codex keeps its thread across restarts)
const k = C.create("codex", "on codex");
{
  // (a Codex conversation's model is its own, as chosen: never a Claude ID, never refused for naming no Claude line)
  ok(k.model === undefined && C.list().find((c) => c.id === k.id)?.model === undefined, "a Codex conversation with no model: none shown (Claude's default isn't Codex's)");
  C.set(k.id, { model: "gpt-5.5" });
  ok(C.get(k.id).meta.model === "gpt-5.5" && C.list().find((c) => c.id === k.id)?.model === "gpt-5.5", "a Codex conversation's model: kept and shown as chosen");
  C.set(k.id, { model: "opus" });
  ok(C.get(k.id).meta.model === "opus", "…even one that names a Claude line: Codex's choices aren't Claude's");
  // (switched to Claude, its Codex model saved: shown and run as Claude's default; switched back, Codex's is as it was)
  C.set(k.id, { model: "gpt-5.5" });
  C.set(k.id, { agent: "claude" });
  ok(C.get(k.id).meta.model === undefined && C.list().find((c) => c.id === k.id)?.model === "claude-opus-5-6", "switched to Claude with a Codex model saved: shown as claude-opus-5-6 (what runs), the saved one left for Codex");
  C.set(k.id, { agent: "codex" });
  ok(C.list().find((c) => c.id === k.id)?.model === "gpt-5.5", "…switched back to Codex: its model as it was");
  // (each agent's own model and thinking level: never carried to another, there again when the conversation is back on
  //  it, a restart included; a choice made with the switch is the new agent's)
  {
    const d = C.create("claude", "both"), of = (X = C) => { const { model, effort } = X.optsOf(d.id); return `${model ?? "default"}/${effort ?? "default"}`; };
    C.set(d.id, { model: "sonnet", effort: "max" });
    const got = [of()];
    C.set(d.id, { agent: "codex" }); got.push(of());
    C.set(d.id, { model: "gpt-5.5", effort: "low" }); got.push(of());
    C.set(d.id, { agent: "claude" }); got.push(of());
    const X = make(); got.push(of(X)); X.set(d.id, { agent: "codex" }); got.push(of(X)); X.set(d.id, { agent: "claude" }); X.stopAll();
    C.set(d.id, { agent: "codex", model: "gpt-6" }); got.push(of());
    C.set(d.id, { agent: "claude", model: "" }); got.push(of());
    ok(got.join(" ") === "claude-sonnet-5-6/max default/default gpt-5.5/low claude-sonnet-5-6/max claude-sonnet-5-6/max gpt-5.5/low gpt-6/low claude-opus-5-6/max", "switching agents: each has its own model and thinking level, or its default, never the other's", got);
    ok(!("others" in C.list().find((c) => c.id === d.id)), "…and what the other had isn't in the list a client gets");
    C.remove(d.id);
    // (as an older host saved it: one model for whichever agent, here the other's, left there by a switch)
    const o = C.create("codex", "old"), ol = C.get(o.id), sw = (agent) => { C.set(o.id, { agent }); return C.optsOf(o.id).model ?? "default"; };
    ol.saveMeta({ ...ol.meta, model: "claude-sonnet-5-6" });
    const o1 = [sw("claude"), sw("codex")];
    ol.saveMeta({ ...ol.meta, agent: "claude", model: "gpt-5.5", others: undefined });
    const o2 = [C.optsOf(o.id).model, sw("codex"), sw("claude")];
    ok(o1.join() === "claude-sonnet-5-6,default" && o2.join() === "claude-opus-5-6,gpt-5.5,claude-opus-5-6", "a conversation an older host left with the other agent's model: it goes back to the agent it's one of", [o1, o2]);
    C.remove(o.id);
  }
  let r = null; try { C.set(k.id, { agent: "claude", model: "gpt-5.5" }); } catch (x) { r = x; }
  ok(r && /model: one of/.test(r.message) && C.get(k.id).meta.agent === "codex", "switching to Claude with a model naming no Claude line: refused, all of it (still on Codex)", r?.message);
  C.set(k.id, { model: "" });
}
C.send(k.id, { id: "k1", text: "hi codex" });
ok(await until(() => finishedTurns(C.get(k.id)).length === 1));
const th = C.get(k.id).meta.thread;
ok(typeof th === "string" && th.length > 0, "Codex's thread for it: kept in its meta");
C.stopAll();
C = make();
C.send(k.id, { id: "k2", text: "again" });
ok(await until(() => finishedTurns(C.get(k.id)).length === 2) && C.get(k.id).meta.thread === th, "after a restart, the same thread (resumed)");

// (a crash's cut line, a newer host's log, and removing)
const L3 = C.get(m.id);
appendFileSync(join(L3.dir, "live.jsonl"), '{"seq": 99999, "t": 1, "method": "chat.mess');
const reopened = new ConversationLog(L3.dir);
ok(reopened.last === L3.last, "a line cut short by a crash: dropped, everything before it stands");
writeFileSync(join(L3.dir, "live.jsonl"), "");
const x = C.create("claude", "newer");
const xdir = C.get(x.id).dir;
C.stopAll();
const meta = JSON.parse(readFileSync(join(xdir, "meta.json"), "utf8"));
meta.data.log = 2;
writeFileSync(join(xdir, "meta.json"), JSON.stringify(meta));
const logged = [];
C = new Chats({ dir, claude: { cwd: home, bin: () => join(STUBS, "claude"), mcp: () => "{}", system: "" }, codex: { cwd: home, bin: () => join(STUBS, "codex"), overrides: [] }, log: (l) => logged.push(l) });
ok(!C.get(x.id) && C.get(m.id) && logged.some((l) => l.includes(x.id) && /newer Sagebrush/.test(l)), "a conversation whose log a newer host wrote: not opened (said in the log); the others are");
ok(C.remove(m.id) === true && !C.get(m.id) && !existsSync(L3.dir) && readdirSync(join(dir, ".removed")).some((n) => n.startsWith(m.id)), "removing: gone from the list, its folder moved aside (not deleted)");
C.stopAll();
});

// ================= what goes wrong (review round 1): a crash's cut line, removing a running conversation, choices and
// a turn under way, all-or-nothing settings, storage that fails and comes back, and a catch-up page that fits
{
  await part("round 1: a cut line", async () => {
  // (1) a cut line is cut off on reopening, so later events start lines of their own and numbers are never reused
  const ld = join(home, "torn", "aaaaaaaaaaaaaaab");
  const meta = { id: "aaaaaaaaaaaaaaab", title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false };
  const L1 = new ConversationLog(ld, meta);
  L1.append("chat.message", { id: "e1", text: "one" });
  appendFileSync(join(ld, "live.jsonl"), '{"seq": 2, "t": 1, "method": "chat.mess');
  const L2r = new ConversationLog(ld);
  ok(L2r.last === 1 && readFileSync(join(ld, "live.jsonl"), "utf8").split("\n").filter(Boolean).length === 1, "a crash's cut line: cut off the file on reopening (one whole line left)");
  L2r.append("chat.message", { id: "e2", text: "two" });
  L2r.append("chat.message", { id: "e3", text: "three" });
  const L3r = new ConversationLog(ld);
  ok(L3r.last === 3 && L3r.after(0).map((e) => e.seq).join() === "1,2,3" && L3r.append("chat.message", { id: "e4", text: "four" }).seq === 4, "…events after it are kept on the next reopen, and numbering goes on from the last whole one (never reused)", L3r.after(0).map((e) => e.seq));
  });

  const D = join(home, "chats-r1");
  const R = () => new Chats({
    dir: D,
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions", configDirs: () => [undefined, join(home, "codex-home")] },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [undefined, join(home, "codex-home")] },
    account: () => ({ id: "default", configDir: join(home, "codex-home") }),
    log: () => {},
  });
  const Q = R();

  await part("round 1: removed while running", async () => {
  // (2) removing a conversation while its turn runs: removed, and its turn ends without an unhandled error
  const a = Q.create("claude", "removed while running");
  Q.send(a.id, { id: "a1", text: "slow one" });
  await sleep(150);
  const before2 = unhandled.length;
  ok(Q.remove(a.id) === true && !Q.get(a.id), "removing a conversation whose turn runs: removed");
  await sleep(2000);
  ok(unhandled.length === before2 && !Q.isRunning(a.id), "…its turn ends, with no unhandled error (nothing written into the moved folder)", unhandled.slice(before2));
  Q.stopAll();
  });

  await part("round 1: choices", async () => {
  // (3) choices are fixed when a turn starts: a change applies from the next turn, even on a fresh Codex process
  const k3 = Q.create("codex", "choices");
  Q.set(k3.id, { model: "old", effort: "low" });
  const mark = existsSync(STUB_LOG) ? readFileSync(STUB_LOG, "utf8").length : 0;
  Q.send(k3.id, { id: "c1", text: "slow first" });
  Q.set(k3.id, { model: "new", effort: "high" });
  Q.send(k3.id, { id: "c2", text: "second" });
  ok(await until(() => finishedTurns(Q.get(k3.id)).length === 2), "both turns run");
  const starts = readFileSync(STUB_LOG, "utf8").slice(mark).split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.turnStart).map((l) => `${l.turnStart.model}/${l.turnStart.effort}`);
  ok(starts.join() === "old/low,new/high", "a choice made just after a turn started: not that turn's (old/low), the next one's (new/high)", starts);

  // (4) settings are all or nothing
  let e4 = null; try { Q.set(k3.id, { model: "newer", effort: "bad effort" }); } catch (x) { e4 = x; }
  ok(e4 && /effort:/.test(e4.message) && Q.get(k3.id).meta.model === "new" && JSON.parse(readFileSync(join(Q.get(k3.id).dir, "meta.json"), "utf8")).data.model === "new", "a set with one bad choice: refused whole (the model stays, in memory and on disk)");

  // (9) the model itself refuses another agent while a turn runs (not only the verb)
  Q.send(k3.id, { id: "c3", text: "slow again" });
  await sleep(200);
  let e9 = null; try { Q.set(k3.id, { agent: "claude" }); } catch (x) { e9 = x; }
  ok(e9 && /running/.test(e9.message) && Q.get(k3.id).meta.agent === "codex", "another agent while a turn runs: refused by the model, the agent unchanged");
  ok(Q.set(k3.id, { agent: "codex", model: "gpt-x" }) === true, "…the same agent, with a new model, while it runs: accepted (it applies next turn)");
  await until(() => !Q.isRunning(k3.id));
  Q.stopAll();
  });

  await part("round 1: storage", async () => {
  // (5) a send that couldn't be written isn't remembered: sending it again starts the turn
  const f5 = Q.create("claude", "storage");
  const f5dir = Q.get(f5.id).dir;
  chmodSync(f5dir, 0o500);
  let e5 = null; try { Q.send(f5.id, { id: "s1", text: "a" }); } catch (x) { e5 = x; }
  chmodSync(f5dir, 0o700);
  ok(e5 && Q.send(f5.id, { id: "s1", text: "a" }) === "started", "a message that couldn't be written: an error, and the same message again starts the turn (not 'duplicate')");
  ok(await until(() => finishedTurns(Q.get(f5.id)).length === 1));

  // (6) a chunk that can't close at a turn's end: what was queued still runs next, before anything sent later
  const L6 = Q.get(f5.id);
  const before6 = unhandled.length;
  Q.send(f5.id, { id: "s2", text: "slow turn" });
  ok(Q.send(f5.id, { id: "s3", text: "second" }) === "queued");
  chmodSync(join(f5dir, "chunks"), 0o500);
  ok(await until(() => L6.after(0, 1e9).some((e) => e.params.event?.text === "stub reply to: slow turn")), "the slow turn answers");
  ok(await until(() => L6.after(0, 1e9).some((e) => e.params.event?.text === "stub reply to: second")), "…its chunk couldn't close, and the queued message still ran next");
  chmodSync(join(f5dir, "chunks"), 0o700);
  await until(() => !Q.isRunning(f5.id));
  Q.send(f5.id, { id: "s4", text: "third" });
  ok(await until(() => L6.after(0, 1e9).some((e) => e.params.event?.text === "stub reply to: third")));
  const order = L6.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text);
  ok(order.indexOf("stub reply to: second") < order.indexOf("stub reply to: third") && unhandled.length === before6, "…second before third, and no unhandled error", order);
  await until(() => !Q.isRunning(f5.id));

  // (6b) the live log can't be written during a reply: the turn ends instead of running on unseen
  Q.send(f5.id, { id: "s5", text: "slow unseen" });
  await sleep(200);
  chmodSync(join(f5dir, "live.jsonl"), 0o400);
  ok(await until(() => !Q.isRunning(f5.id), 6000), "events that can't be written end the turn (it doesn't run on unseen)");
  chmodSync(join(f5dir, "live.jsonl"), 0o600);
  Q.stopAll();
  });

  await part("round 1: removal, a big page", async () => {
  // (7) a removal that fails leaves the conversation listed and whole, and can be retried
  const g7 = Q.create("claude", "removal fails");
  mkdirSync(join(D, ".removed"), { recursive: true });
  chmodSync(join(D, ".removed"), 0o500);
  let e7 = null; try { Q.remove(g7.id); } catch (x) { e7 = x; }
  ok(e7 && Q.get(g7.id) && Q.list().some((c) => c.id === g7.id), "a removal that fails: an error, and the conversation is still there and listed");
  chmodSync(join(D, ".removed"), 0o700);
  ok(Q.remove(g7.id) === true && !Q.get(g7.id), "…removing it again works");

  // (8) a catch-up page fits the channel: big events come a few MiB at a time, the rest on asking again
  const h8 = Q.create("claude", "big");
  const L8 = Q.get(h8.id);
  for (let i = 0; i < 30; i++) L8.append("chat.message", { id: `b${i}`, text: "文".repeat(64_000) });
  const page = L8.after(0, 500, 4 * 1024 * 1024);
  const pageBytes = page.reduce((n, e) => n + Buffer.byteLength(JSON.stringify(e)), 0);
  ok(page.length > 0 && page.length < 30 && pageBytes <= 4 * 1024 * 1024, "a catch-up page of big events: at most about 4 MiB of them", { n: page.length, pageBytes });
  const rest = L8.after(page.at(-1).seq, 500, 4 * 1024 * 1024);
  ok(rest[0].seq === page.at(-1).seq + 1, "…and asking again after the last one given goes on from there");
  ok(L8.after(0, 500, 10).length === 1, "…a page always holds at least one event");
  Q.stopAll();
  });
}

// ================= what goes wrong (review round 2): a chunk in place whose live log couldn't be emptied, a chunk that
// can't close when an event fills it, and queued messages across a restart or a log that stops taking events
{
  const mk = (name) => {
    const ld = join(home, "r2", name);
    return { ld, L: new ConversationLog(ld, { id: name, title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false }) };
  };
  const seqs = (l) => l.after(0, 1e9).map((e) => e.seq).join();

  await part("a cut line in a read-only live log", async () => {
    const { ld, L } = mk("aaaaaaaaaaaaaaay"), file = join(ld, "live.jsonl");
    L.append("chat.message", { id: "one", text: "π ≈ 3" }, true);
    L.append("chat.receipt", { id: "one", state: "queued" }, true);
    const whole = readFileSync(file);
    appendFileSync(file, '{"seq":3,');
    chmodSync(file, 0o400);
    let error, intact = false;
    try {
      const opened = new ConversationLog(ld);
      intact = readFileSync(file).equals(whole) && seqs(opened) === "1,2" &&
        opened.append("chat.message", { id: "two" }, true).seq === 3 && seqs(new ConversationLog(ld)) === "1,2,3";
    } catch (e) { error = e.message; }
    ok(intact, "a read-only cut line in a writable folder leaves the complete bytes and can be followed by a new message", error);
  });

  await part("the file as it was is on the disk first", async () => {
    const { mock } = await import("bun:test"), fs = { ...await import("node:fs") };
    const names = ["a line in the middle", "numbers that don't follow", "its end cut short"], made = names.map((_, k) => {
      const { ld, L } = mk(`aaaaaaaaaaaaaec${"abc"[k]}`), live = join(ld, "live.jsonl"), add = (n) => { for (let i = 0; i < n; i++) L.append("chat.message", { id: `s${L.last + 1}`, text: "x" }); };
      add(3); L.close(); add(3); L.close(); add(5);
      if (k === 0) { const l = readFileSync(live, "utf8").split("\n"); l[2] = l[2].slice(0, 20); writeFileSync(live, l.join("\n")); }
      if (k === 1) rmSync(join(ld, "chunks", readdirSync(join(ld, "chunks")).sort()[1]));
      if (k === 2) truncateSync(live, statSync(live).size - 9);
      return { ld, live, was: readFileSync(live, "utf8"), is: ["1,2,3,4,5,6,7,8,10,11", "1,2,3,7,8,9,10,11", "1,2,3,4,5,6,7,8,9,10"][k] };
    });
    // (the folder as it is after each step, as if the host was killed there; and what was synced by the time the file changed)
    let on = null, n = 0, full = false, synced = new Set(), late = [], at = [];
    const files = new Map(), step = () => { if (on) { const to = `${on.ld}-at${n++}`; cpSync(on.ld, to, { recursive: true }); at.push(to); } };
    const changes = () => { if (!on) return; const k = fs.readdirSync(on.ld).find((f) => f.startsWith("live.kept-")); if (!(k && synced.has("kept") && synced.has("folder"))) late.push("changed first"); };
    mock.module("node:fs", () => ({ ...fs,
      openSync(path, ...a) { const fd = fs.openSync(path, ...a); files.set(fd, path); return fd; },
      fsyncSync(fd) { const p = files.get(fd); fs.fsyncSync(fd); if (on && p === on.ld) synced.add("folder"); if (on && (p === on.live || p.includes("live.kept-"))) synced.add("kept"); },
      renameSync(a, b) { if (on && a === on.live && !synced.has("kept")) late.push("renamed first"); fs.renameSync(a, b); step(); },
      truncateSync(p, ...a) { if (on && p === on.live) changes(); fs.truncateSync(p, ...a); step(); },
      writeFileSync(p, ...a) { if (on && full) throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); fs.writeFileSync(p, ...a); step(); },
      writeSync(...a) { if (on && full) throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); return fs.writeSync(...a); },
    }));
    for (const [k, x] of made.entries()) {
      on = x; full = true;
      const F = new ConversationLog(x.ld), left = readFileSync(x.live, "utf8") === x.was && seqs(F) === x.is && /no space left/.test(F.stuck ?? "") && !F.kept?.length;
      full = false; synced = new Set(); at = []; late = [];
      const G = new ConversationLog(x.ld), twice = new ConversationLog(x.ld).kept; on = null;
      const each = at.map((d) => { const C = new ConversationLog(d), all = [join(d, "live.jsonl"), ...(C.kept ?? []).map((f) => join(d, f))].some((f) => existsSync(f) && readFileSync(f, "utf8") === x.was); return all && seqs(C) === x.is; });
      ok(left, `${names[k]}, on a full disk: all of it is read, the file is as it was, and the log says why`, [seqs(F), F.stuck]);
      ok(!late.length && seqs(G) === x.is && twice?.length === 1 && readFileSync(join(x.ld, twice[0]), "utf8") === x.was, "…else it's kept and synced before anything is changed, once however often it's opened", [late, seqs(G), twice]);
      ok(each.length > 1 && each.every(Boolean), "…and killed after any step, the next start has every whole line, and the file as it was", each);
    }
  });

  await part("sync before retiring the live log", async () => {
    const { mock } = await import("bun:test");
    const fs = { ...await import("node:fs") };
    const { ld, L } = mk("aaaaaaaaaaaaaaax");
    const chunks = join(ld, "chunks"), live = join(ld, "live.jsonl");
    const one = L.append("chat.message", { id: "first", text: "π ≈ 3" }, true);
    const two = L.append("chat.receipt", { id: "first", state: "queued" }, true);
    const partial = ld + "-partial", folder = join(partial, "chunks");
    const order = [], files = new Map();
    let fail = "";
    const step = (what) => {
      if (!fail) { order.push(what); cpSync(ld, ld + "-" + what, { recursive: true }); }
    };
    // Each part runs in its own process. Copy the real files between operations.
    mock.module("node:fs", () => ({
      ...fs,
      openSync(path, ...args) {
        const fd = fs.openSync(path, ...args);
        files.set(fd, path);
        return fd;
      },
      fsyncSync(fd) {
        const path = files.get(fd);
        const which = (path === chunks || path === folder) ? "folder" : path?.startsWith(chunks) ? "file" : "";
        if (which && fail === which) throw Object.assign(new Error("sync failed"), { code: "EIO" });
        fs.fsyncSync(fd);
        if (which && path !== folder) step(which);
      },
      renameSync(from, to) {
        fs.renameSync(from, to);
        if (to.startsWith(chunks)) step("rename");
      },
      writeFileSync(path, ...args) {
        fs.writeFileSync(path, ...args);
        if (path === live) step("empty");
      },
    }));
    for (const which of ["file", "folder"]) {
      fail = which;
      let error;
      try { L.close(); } catch (e) { error = e; }
      ok(error?.code === "EIO" && readFileSync(live, "utf8").includes("first") && seqs(L) === "1,2" &&
        readdirSync(chunks).length === (fail === "file" ? 0 : 1), "failed sync of the " + fail + " leaves the live copy and each event once");
    }
    // Reopen before the rename is durable, then lose that name in a second crash.
    const copy = ld + "-reopen";
    cpSync(ld, copy, { recursive: true });
    appendFileSync(join(copy, "live.jsonl"), '{"seq":3,');
    new ConversationLog(copy);
    rmSync(join(copy, "chunks"), { recursive: true });
    ok(JSON.stringify(new ConversationLog(copy).after(0, 10)) === JSON.stringify([one, two]), "repairing a cut line after the rename keeps the live copy until the folder syncs");

    // Two failed directory syncs. A power cut can leave only the later name.
    cpSync(ld, partial, { recursive: true });
    const second = new ConversationLog(partial);
    const third = second.append("chat.message", { id: "second", text: "three" }, true);
    let error;
    try { second.close(); } catch (e) { error = e; }
    const names = readdirSync(folder).sort();
    rmSync(join(folder, names[0]));
    const recovered = new ConversationLog(partial);
    const all = JSON.stringify([one, two, third]);
    let picked;
    try { picked = JSON.stringify(recovered.pick([1, 2, 3])); } catch (e) { picked = e.message; }
    const before = JSON.stringify(recovered.after(0));
    fail = "";
    const fourth = recovered.append("chat.message", { id: "third" }, true);
    recovered.close();
    const after = new ConversationLog(partial);
    ok(error?.code === "EIO" && names.length === 2 && before === all && picked === all && fourth.seq === 4 &&
      JSON.stringify(after.after(0)) === JSON.stringify([one, two, third, fourth]) && seqs(after) === "1,2,3,4",
      "only the second chunk survived, the first is recovered from the live copy and survives the next close", { before, picked, after: seqs(after) });

    // The name was published despite the folder error. A later close must not cover those events twice.
    const three = L.append("chat.message", { id: "second", text: "two" }, true);
    L.close();
    ok(order.join() === "file,rename,folder,empty", "the chunk and its name reach disk before the live log is emptied", order);
    const expected = JSON.stringify([one, two, three]);
    for (const at of order) {
      const dir = ld + "-" + at;
      const log = new ConversationLog(dir);
      ok(JSON.stringify(log.after(0, 10)) === expected && log.append("chat.message", { id: "third" }, true).seq === 4 &&
        seqs(new ConversationLog(dir)) === "1,2,3,4", "restart after " + at + " has the messages and receipt once and the next number is 4");
    }
  });

  await part("round 2: chunks", async () => {
  // (a) a chunk in place, but live.jsonl couldn't be emptied: nothing after it is lost, and no number is used twice
  {
    const { ld, L } = mk("aaaaaaaaaaaaaaac");
    L.append("chat.message", { id: "m1", text: "one" });
    chmodSync(join(ld, "live.jsonl"), 0o400);
    let ec = null; try { L.close(); } catch (x) { ec = x; }
    chmodSync(join(ld, "live.jsonl"), 0o600);
    ok(ec && readdirSync(join(ld, "chunks")).length === 1, "a chunk in place whose live log couldn't be emptied: an error, the chunk written");
    L.append("chat.message", { id: "m2", text: "two" });
    const R1 = new ConversationLog(ld);
    ok(seqs(R1) === "1,2" && R1.last === 2 && R1.append("chat.message", { id: "m3", text: "three" }).seq === 3, "…reopened: [1,2], and the next number is 3 (the event after it is kept, nothing reused)", seqs(R1));
    const { ld: ld2, L: K } = mk("aaaaaaaaaaaaaaad");
    for (let i = 1; i <= 12; i++) K.append("chat.message", { id: `k${i}`, text: String(i) });
    chmodSync(join(ld2, "live.jsonl"), 0o400);
    try { K.close(); } catch {}
    chmodSync(join(ld2, "live.jsonl"), 0o600);
    K.append("chat.message", { id: "k13", text: "13" });
    K.append("chat.message", { id: "k14", text: "14" });
    K.close();
    K.append("chat.message", { id: "k15", text: "15" });
    const R2 = new ConversationLog(ld2);
    ok(seqs(K) === Array.from({ length: 15 }, (_, i) => i + 1).join() && seqs(R2) === seqs(K) && R2.last === 15, "…and another chunk closed before reopening: 1..15 once each, in memory and reopened (no event twice)", seqs(R2));
  }

  // (a2) a log with something in it that can't be read: every whole line stays, with its number, and the file is kept as it was
  {
    let n = 0;
    const live = (ld) => join(ld, "live.jsonl"), chunks = (ld) => readdirSync(join(ld, "chunks")).sort(), files = (ld) => JSON.stringify([...readdirSync(ld).filter((f) => f.startsWith("live")), ...chunks(ld).map((f) => `chunks/${f}`)].sort().map((f) => [f, readFileSync(join(ld, f), "latin1")]));
    const line = (f, i, as = (l) => l.slice(0, 30)) => { const l = readFileSync(f, "utf8").split("\n"); l[i] = as(l[i]); writeFileSync(f, l.join("\n")); };
    const up = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    // (what a host from before this opens: closed chunks whose every line can be read, and a live.jsonl that it needn't cut)
    const older = (ld) => {
      const out = []; let last = 0;
      for (const f of chunks(ld)) { for (const l of readFileSync(join(ld, "chunks", f), "utf8").split("\n")) if (l.trim()) out.push(JSON.parse(l).seq); last = Number(f.slice(13, 25)); }
      if (existsSync(live(ld))) for (const l of readFileSync(live(ld), "utf8").split("\n")) if (l.trim()) { const q = JSON.parse(l).seq; if (q <= last) continue; if (q !== last + 1) return `cut at ${q}`; out.push(last = q); }
      return out.join();
    };
    // `is`: the numbers that stay; `next`: the next event's; `same`: nothing is written anew; `closed`: what can't be read is in a closed chunk, which stays as it is
    const row = (what, harm, { is, next = 21, same = false, closed = false }) => {
      const { ld, L } = mk(`aaaaaaaaaaaaaad${"abcdefghijklmnopqrstuvwxyz"[n++]}`), add = (l, k) => { for (let i = 0; i < k; i++) l.append("chat.message", { id: `g${l.last + 1}`, text: `words ${l.last + 1}` }); };
      add(L, 5); L.close(); add(L, 5); L.close(); add(L, 10);
      harm(ld);
      const was = readFileSync(live(ld), "latin1"), before = files(ld), G = new ConversationLog(ld), got = seqs(G), once = files(ld), kept = G.kept ?? [];
      const whole = same ? once === before : kept.length === 1 && readFileSync(join(ld, kept[0]), "latin1") === was;
      const gaps = up(1, next - 1).filter((q) => !is.includes(q)).join(), said = (G.gaps?.() ?? []).flatMap(([a, b]) => up(a, b)).join(), picks = (() => { try { return G.pick(is).map((e) => e.params.text).join() === is.map((q) => `words ${q}`).join(); } catch (e) { return e.message; } })();
      const end = G.end(0, 1000, 1e9).map((e) => e.seq).join(), having = [...G.having(0, ["words"])].flatMap((x) => x.events.map((e) => e.seq)).join(), before12 = G.end(0, 1000, 1e9, 12).map((e) => e.seq).join();
      ok(got === is.join() && whole && said === gaps && picks === true && end === got && having === got && before12 === is.filter((q) => q < 12).join(), `${what}: every whole line is read, however it's asked for, the numbers that aren't there are named, and ${same ? "nothing is written anew" : "the file is kept as it was"}`, { got, kept, said, picks, end, having, before12 });
      const H = new ConversationLog(ld);
      ok(seqs(H) === got && files(ld) === once, "…opened again: the same, and no file is another one", [seqs(H), chunks(ld)]);
      if (!closed) ok(older(ld) === got, "…and so for a host from before this", older(ld));
      const e = H.append("chat.message", { id: "new", text: "new" }); H.close(); add(H, 1);
      ok(e.seq === next && seqs(new ConversationLog(ld)) === [...is, next, next + 1].join() && (same || readFileSync(join(ld, kept[0] ?? "-"), "latin1") === was), "…the next event has the next number, and all of it stays when that closes", [e.seq, seqs(new ConversationLog(ld))]);
    };
    const all = up(1, 20), but = (...x) => all.filter((q) => !x.includes(q));
    const closed = (ld, k) => join(ld, "chunks", chunks(ld)[k]);
    row("a line in the middle of live.jsonl", (ld) => line(live(ld), 3), { is: but(14) });
    row("no closed chunk before live.jsonl", (ld) => rmSync(closed(ld, 1)), { is: but(6, 7, 8, 9, 10) });
    row("a line of a closed chunk", (ld) => line(closed(ld, 0), 2), { is: but(3), same: true, closed: true });
    row("a closed chunk of zero bytes", (ld) => writeFileSync(closed(ld, 1), Buffer.alloc(400)), { is: but(6, 7, 8, 9, 10), same: true, closed: true });
    row("both: a line in live.jsonl, and no closed chunk before it", (ld) => { line(live(ld), 3); rmSync(closed(ld, 1)); }, { is: but(6, 7, 8, 9, 10, 14) });
    row("both: a line in live.jsonl, and one of a closed chunk", (ld) => { line(live(ld), 3); line(closed(ld, 0), 2); }, { is: but(3, 14), closed: true });
    row("two lines in live.jsonl, the last one too", (ld) => { line(live(ld), 3); line(live(ld), 9); }, { is: but(14, 20) });
    row("a line of live.jsonl with another number", (ld) => line(live(ld), 3, (l) => l.replace('"seq":14', '"seq":914')), { is: but(14) });
    row("the last line of live.jsonl with a number too long", (ld) => line(live(ld), 9, (l) => l.replace('"seq":20', '"seq":2000000000000')), { is: but(20) });
    row("bytes of live.jsonl that are no text", (ld) => { const b = readFileSync(live(ld)); b.fill(0, 200, 320); writeFileSync(live(ld), b); }, { is: but(12, 13) });
    row("live.jsonl's end, cut in the middle of a line", (ld) => truncateSync(live(ld), statSync(live(ld)).size - 20), { is: but(20), next: 20 });
    row("live.jsonl's last line without its end", (ld) => truncateSync(live(ld), statSync(live(ld)).size - 1), { is: all });

    row("a closed chunk with a line more, that can't be read, and one twice", (ld) => { const f = closed(ld, 0), l = readFileSync(f, "utf8").split("\n"); writeFileSync(f, [l[0], l[0], "{", ...l.slice(1)].join("\n")); }, { is: all, same: true, closed: true });

    // (what a chunk can't give, live.jsonl still has: it's kept when the next chunk closes)
    {
      const { ld, L } = mk("aaaaaaaaaaaaaaea"); for (let i = 1; i <= 4; i++) L.append("chat.message", { id: `t${i}`, text: `words ${i}` });
      const was = readFileSync(live(ld), "utf8"); L.close(); writeFileSync(live(ld), was); line(closed(ld, 0), 1);
      const G = new ConversationLog(ld); G.append("chat.message", { id: "t5", text: "words 5" }); G.close();
      ok(G.kept?.length === 1 && readFileSync(join(ld, G.kept[0]), "utf8") === was && seqs(new ConversationLog(ld)) === "1,3,4,5", "a line that only live.jsonl still has whole: that file is kept when the next chunk closes", [G.kept, seqs(G)]);
    }
    // (nothing can be written: it's read all the same, and the file is as it was until that can be done)
    {
      const { ld, L } = mk("aaaaaaaaaaaaaaeb"); for (let i = 1; i <= 6; i++) L.append("chat.message", { id: `t${i}`, text: `words ${i}` });
      line(live(ld), 2); const was = readFileSync(live(ld), "utf8");
      chmodSync(join(ld, "chunks"), 0o500);
      const G = new ConversationLog(ld), got = seqs(G), gaps = JSON.stringify(G.gaps?.()); let no = null; try { G.append("chat.message", { id: "t7", text: "words 7" }); } catch (e) { no = e; }
      const same = readFileSync(live(ld), "utf8") === was && /can't be kept aside now/.test(G.stuck ?? "") && no?.message === G.stuck; chmodSync(join(ld, "chunks"), 0o700);
      const e = G.append("chat.message", { id: "t7", text: "words 7" });
      ok(got === "1,2,4,5,6" && gaps === "[[3,3]]" && no && same && G.stuck === null && e.seq === 7 && seqs(new ConversationLog(ld)) === "1,2,4,5,6,7", "while nothing can be written there: all of it is read, the file is as it was, and the log says why; then it goes on", [got, gaps, String(no), same, e.seq]);
    }
  }

  // (b) an event fills a chunk that can't close: the event stands, the caller goes on, and the chunk closes later
  {
    const { ld, L } = mk("aaaaaaaaaaaaaaae");
    for (let i = 1; i <= 499; i++) L.append("turn.event", { i });
    chmodSync(join(ld, "chunks"), 0o500);
    let e500 = null, r500 = null; try { r500 = L.append("chat.message", { id: "x", text: "fills it" }); } catch (x) { e500 = x; }
    chmodSync(join(ld, "chunks"), 0o700);
    ok(!e500 && r500?.seq === 500 && L.last === 500, "an event that fills a chunk which can't close: it stands, no error to the caller");
    L.append("turn.event", { i: 501 });
    ok(readdirSync(join(ld, "chunks")).filter((f) => f.endsWith(".jsonl")).length === 1 && seqs(new ConversationLog(ld)).split(",").length === 501, "…the chunk closes at the next event, and a reopen has all 501");
  }

  // (c) a failed append leaves no part of its line behind
  {
    const { ld, L } = mk("aaaaaaaaaaaaaaaf");
    L.append("chat.message", { id: "p1", text: "one" });
    chmodSync(join(ld, "live.jsonl"), 0o400);
    try { L.append("chat.message", { id: "p2", text: "two" }); } catch {}
    chmodSync(join(ld, "live.jsonl"), 0o600);
    L.append("chat.message", { id: "p2", text: "two" });
    ok(seqs(new ConversationLog(ld)) === "1,2", "a failed append, then the same event again: [1,2] on reopening");
  }
  });

  const D = join(home, "chats-r2");
  const R = (dir = D) => new Chats({
    dir,
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions", configDirs: () => [undefined, join(home, "codex-home")] },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [undefined, join(home, "codex-home")] },
    account: () => ({ id: "default", configDir: join(home, "codex-home") }),
    log: () => {},
  });
  // (a resend answered: the reply to its text, after its last chat.message; each conversation first runs a quick turn
  //  to its end, so its session is saved and a later turn can resume it)
  const ranAgain = (l, id, text) => { const ev = l.after(0, 1e9); const i = ev.findLastIndex((e) => e.method === "chat.message" && e.params.id === id); return i >= 0 && ev.slice(i + 1).some((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(`reply to: ${text}`)); };
  const firstTurn = async (Q, c) => { Q.send(c.id, { id: "w0", text: "hello" }); return await until(() => finishedTurns(Q.get(c.id)).length === 1 && !Q.isRunning(c.id)); };
  const receipts = (l, id) => l.after(0, 1e9).filter((e) => e.method === "chat.receipt" && e.params.id === id).map((e) => e.params.state + (e.params.reason ? `:${e.params.reason}` : ""));
  await part("a message whose end the log doesn't have", async () => {
    const dir = join(home, "chats-gap"), turn = (id) => [["turn.event", { turn_id: id, agent: "claude", event: { type: "turn_started" }, messages: ["q"] }], ["turn.event", { turn_id: id, agent: "claude", event: { type: "turn_finished", outcome: "completed" } }]];
    for (const [id, lost] of [["aaaaaaaaaaaaaafa", false], ["aaaaaaaaaaaaaafb", true]]) {
      const now = Date.now(), L = new ConversationLog(join(dir, id), { id, title: "gap", agent: "claude", created: now, updated: now, log: 1, session: randomUUID(), started: false });
      const all = [["chat.message", { id: "q", author: "person", text: "do that" }], ["chat.receipt", { id: "q", state: "queued" }], ["chat.receipt", { id: "q", state: "started", turn_id: "t1" }], ...turn("t1"), ["chat.message", { id: "r", author: "person", text: "another" }], ["chat.receipt", { id: "r", state: "queued" }]];
      for (const [m, p] of all) L.append(m, p); L.close();
      const f = join(dir, id, "chunks", readdirSync(join(dir, id, "chunks"))[0]), l = readFileSync(f, "utf8").split("\n");
      if (lost) { for (const i of [2, 3, 4]) l[i] = l[i].slice(0, 20); writeFileSync(f, l.join("\n")); }
    }
    const Q = R(dir), of = (id) => [receipts(Q.get(id), "q").at(-1), Q.list().find((x) => x.id === id)?.queued];
    ok(JSON.stringify([of("aaaaaaaaaaaaaafa"), of("aaaaaaaaaaaaaafb")]) === JSON.stringify([["started", 1], ["possibly_delivered:restart", 1]]), "it isn't given to its agent again by itself, and that's said; one that came after waits as before", [of("aaaaaaaaaaaaaafa"), of("aaaaaaaaaaaaaafb")]);
    Q.stopAll();
    // (the last turn began, and the log has nothing after that: whether its agent was given the message isn't known)
    const dir2 = join(home, "chats-gap2"), ids = ["aaaaaaaaaaaaaafc", "aaaaaaaaaaaaaafd"], far = "aaaaaaaaaaaaaafe", ap = "ap-aaaaaaaaaaaaaaaaaaaa";
    for (const [k, id] of ids.entries()) {
      const now = Date.now(), L = new ConversationLog(join(dir2, id), { id, title: "gap", agent: "claude", created: now, updated: now, log: 1, session: randomUUID(), started: false });
      for (const [m, p] of [["chat.message", { id: "q", author: "person", text: "do that", turn_id: "t1" }], ["turn.event", { turn_id: "t1", agent: "claude", marks: true, messages: ["q"], event: { type: "turn_started" } }]]) L.append(m, p);
      if (k) appendFileSync(join(dir2, id, "live.jsonl"), '{"seq":3,"t":1,\n');
    }
    // (another computer's agent's message: what it was given can't be read, and the receipt after that can)
    {
      const now = Date.now(), L = new ConversationLog(join(dir2, far), { id: far, title: "gap", agent: "claude", created: now, updated: now, log: 1, session: randomUUID(), started: false }), f = join(dir2, far, "live.jsonl");
      for (const [m, p] of [["chat.message", { id: ap, author: "agent", from: "other", host: "h2", text: "do that", until: now + 864e5 }], ["chat.receipt", { id: ap, state: "queued" }], ["chat.receipt", { id: ap, state: "started", turn_id: "t1" }],
        ["turn.event", { turn_id: "t1", agent: "claude", marks: true, messages: [ap], event: { type: "turn_started" } }], ["chat.given", { turn_id: "t1", sum: "abc" }], ["chat.receipt", { id: ap, state: "dispatching", turn_id: "t1" }]]) L.append(m, p);
      const l = readFileSync(f, "utf8").split("\n"); l[4] = l[4].slice(0, 20); writeFileSync(f, l.join("\n"));
    }
    const P = R(dir2), its = ids.map((id) => [receipts(P.get(id), "q").at(-1), P.list().find((x) => x.id === id)?.queued]);
    ok(JSON.stringify(its) === JSON.stringify([["queued", 1], ["possibly_delivered:restart", 0]]), "…nor where its turn had just begun: given again only where the log says all there is", its);
    const there = [receipts(P.get(far), ap).at(-1), P.list().find((x) => x.id === far)?.queued];
    ok(JSON.stringify(there) === JSON.stringify(["possibly_delivered:restart", 0]), "…nor one from another computer, where only what comes after that can be read", there);
    P.stopAll();
  });
  // (g) the list's order after a reopen follows the last event, even one whose meta wasn't written after it (Codex
  //     round 2, item 10: B updated, then an event in A, reopened: A first)
  await part("round 2: the list's order", async () => {
    const { ld, L } = mk("aaaaaaaaaaaaaaag");
    const ev = L.append("chat.receipt", { id: "x", state: "queued" });
    ok(new ConversationLog(ld).meta.updated === ev.t && ev.t > 1, "a reopen takes the last event's time as the conversation's (the list puts it first), though its meta wasn't written after it");
  });

  for (const agent of ["claude", "codex"]) {
    await part(`round 2: ${agent}, stopped with a message queued`, async () => {
    // (d) queued, then the host stops (orderly, or a crash): the message still waits at the next start, the same id sent
    //     again is a duplicate, and it runs once; the turn a crash cut off is said to be
    for (const how of ["stopAll", "crash"]) {
      let Q = R();
      const c = Q.create(agent, `queued ${how}`);
      ok(await firstTurn(Q, c));
      // (slower: a loaded machine has to stop it, below, while it still works)
      const before = recorded("slower work");
      Q.send(c.id, { id: "w1", text: "slower work" });
      ok(Q.send(c.id, { id: "w2", text: "after that" }) === "queued");
      // (stopped once its agent has the first: one it hadn't got yet would wait again too)
      await until(() => recorded("slower work") > before, 20_000);
      const turn1 = Q.get(c.id).after(0, 1e9).findLast((e) => e.params.event?.type === "turn_started").params.turn_id;
      // (a crash: the folder as it was at that moment, opened by a new host; nothing after it ran)
      const crashDir = join(home, `r2-crash-${agent}`);
      if (how === "crash") { mkdirSync(crashDir, { recursive: true }); cpSync(Q.get(c.id).dir, join(crashDir, c.id), { recursive: true }); }
      Q.stopAll();
      await sleep(300);
      Q = how === "crash" ? R(crashDir) : R();
      const L = Q.get(c.id);
      ok(receipts(L, "w2").join() === "queued" && Q.list().find((x) => x.id === c.id).queued === 1 && Q.messageState(c.id, "w2")?.state === "queued" && Q.send(c.id, { id: "w2", text: "after that" }) === "duplicate", `${agent}, ${how} with a message queued: it still waits, and the same id again is a duplicate`, receipts(L, "w2"));
      const ends = () => L.after(0, 1e9).filter((e) => e.params.turn_id === turn1 && ["turn_error", "turn_finished"].includes(e.params.event?.type)).map((e) => e.params.event.code ?? e.params.event.outcome);
      ok(ends().join() === "host_stopped,error", `…the turn that ran is ended, and says the host stopped`, ends());
      Q.resume();
      await until(() => ranAgain(L, "w2", "after that")); await until(() => !Q.isRunning(c.id));
      const twice = () => new Set(L.after(0, 1e9).filter((e) => e.params.event?.text?.endsWith("reply to: after that")).map((e) => e.params.turn_id)).size;
      ok(twice() === 1 && receipts(L, "w2").join() === "queued,started" && Q.send(c.id, { id: "w2", text: "after that" }) === "duplicate", "…once the host is up it runs, once, and it's answered", receipts(L, "w2"));
      ok(L.after(0, 1e9).filter((e) => e.params.messages?.includes("w2") && e.params.event.type === "turn_started").length === 1, "…and that turn's first event says that it had it");
      if (how === "crash") { const n = L.last, Q3 = R(crashDir); Q3.resume(); await sleep(100); ok(Q3.get(c.id).last === n && !Q3.isRunning(c.id), "…and the next start finds nothing more to say or run"); Q3.stopAll(); }
      Q.stopAll();
      Q = how === "crash" ? R(crashDir) : R();
      ok(Q.get(c.id).after(0, 1e9).filter((e) => e.params.turn_id === turn1 && e.params.event?.code === "host_stopped").length === 1, "…said once, however often the host starts");
      Q.stopAll();
    }
    });

    // (e) the live log stops taking events during a reply with a message queued: the turn ends, the queued message is
    //     dropped (its receipt written once the log takes events again), and sending it again runs it; then a reopen
    //     holds every event
    await part(`round 2: ${agent}, the log stops`, async () => {
      const Q = R();
      const c = Q.create(agent, "log stops");
      const L = Q.get(c.id);
      ok(await firstTurn(Q, c));
      Q.send(c.id, { id: "q1", text: "slower one" });
      ok(Q.send(c.id, { id: "q2", text: "second" }) === "queued");
      await sleep(250);
      chmodSync(join(L.dir, "live.jsonl"), 0o400);
      ok(await until(() => !Q.isRunning(c.id), 15000), `${agent}: the live log stops taking events: the turn ends`);
      chmodSync(join(L.dir, "live.jsonl"), 0o600);
      ok(Q.send(c.id, { id: "q2", text: "second" }) === "started" && await until(() => ranAgain(L, "q2", "second")), "…the queued message wasn't lost: sending it again runs it (not 'duplicate')");
      ok(receipts(L, "q2")[0] === "queued" && receipts(L, "q2").includes("dropped:storage"), "…and its receipts say it was queued, then dropped (written once the log took events again)", receipts(L, "q2"));
      await until(() => !Q.isRunning(c.id));
      ok(Q.send(c.id, { id: "q3", text: "third" }) === "started" && await until(() => ranAgain(L, "q3", "third")), "…and a later message runs too");
      await until(() => !Q.isRunning(c.id));
      Q.send(c.id, { id: "q4", text: "slow third" });
      await sleep(250);
      const snap = new ConversationLog(L.dir);
      ok(seqs(snap) === seqs(L) && snap.after(0, 1e9).some((e) => e.params.id === "q4"), `${agent}: a reopen during the next turn holds every event, the last message too, each number once`, { disk: seqs(snap), mem: seqs(L) });
      await until(() => !Q.isRunning(c.id));
      Q.stopAll();
    });

    // (f) a conversation with 499 events: the message that fills its chunk (which can't close) still runs, once
    await part(`round 2: ${agent}, a full chunk`, async () => {
      const Q = R();
      const c = Q.create(agent, "full chunk");
      const L = Q.get(c.id);
      for (let i = 0; i < 499; i++) L.append("turn.event", { turn_id: "old", agent, event: { type: "note", i } });
      chmodSync(join(L.dir, "chunks"), 0o500);
      let e6 = null, r6 = null; try { r6 = Q.send(c.id, { id: "f1", text: "task" }); } catch (x) { e6 = x; }
      chmodSync(join(L.dir, "chunks"), 0o700);
      ok(!e6 && r6 === "started", `${agent}: the message that fills a chunk which can't close: 'started', no error`, e6?.message);
      const dup = Q.send(c.id, { id: "f1", text: "task" });
      const turnsAfter = () => { const ev = L.after(0, 1e9); const i = ev.findIndex((e) => e.method === "chat.message" && e.params.id === "f1"); return ev.slice(i + 1).filter((e) => e.params.event?.type === "turn_started").length; };
      ok(dup === "duplicate" && await until(() => !Q.isRunning(c.id)) && turnsAfter() === 1, "…the same message again is a duplicate, and it ran once", { dup, turns: turnsAfter() });
      ok(L.after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.id === "f1").length === 1, "…logged once");
      await until(() => !Q.isRunning(c.id));
      Q.stopAll();
    });
  }
}

// ================= what goes wrong (review round 3): a queued message whose receipt can't be written. A message is
// accepted only once what a restart needs to find it is on disk; otherwise the send fails, and the same id can be sent
// again (Codex round 3, item 12: the files can grow only by the message and 80 bytes of its receipt, by RLIMIT_FSIZE
// where prlimit is there, else the live log made read-only; then a restart, a crash or none, before writes come back)
{
  const pid = String(process.pid);
  let limited = null;
  const limitWrites = (file, room = 80) => {
    try { execFileSync("prlimit", ["--pid", pid, `--fsize=${statSync(file).size + room}:`]); limited = "fsize"; }
    catch { chmodSync(file, 0o400); limited = file; }
  };
  const restoreWrites = () => {
    if (limited === "fsize") execFileSync("prlimit", ["--pid", pid, "--fsize=unlimited:"]);
    else if (limited) chmodSync(limited, 0o600);
    limited = null;
  };
  let hook = null;
  const R3 = (dir, more = {}) => new Chats({
    ...more, dir,
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions", configDirs: () => [undefined, join(home, "codex-home")] },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [], homes: () => [undefined, join(home, "codex-home")] },
    account: () => ({ id: "default", configDir: join(home, "codex-home") }),
    onEvent: (e) => hook?.(e),
    log: () => {},
  });
  // (each turn that answered `text`: once, it ran once)
  const answers = (l, text) => new Set(l.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(`reply to: ${text}`)).map((e) => e.params.turn_id)).size;
  const receipts3 = (l, id) => l.after(0, 1e9).filter((e) => e.method === "chat.receipt" && e.params.id === id).map((e) => e.params.state + (e.params.reason ? `:${e.params.reason}` : ""));
  for (const agent of ["claude", "codex"]) await part(`round 3: ${agent}, sent after shutdown`, async () => {
    const dir = join(home, "after-stop"), Q = R3(dir), { id } = Q.create(agent, "idle");
    Q.stopAll();
    const pair = [{ id: "first", text: "Count October." }, { id: "second", text: "Include November.", steer: true }];
    const sent = pair.map((m) => Q.send(id, m));
    // Kill right after the second acknowledgement. Only what's on disk can come back.
    cpSync(dir, dir + "-killed", { recursive: true });
    const back = R3(dir + "-killed"), l = back.get(id);
    const saved = l.after(0, 1e9).filter((e) => e.method === "chat.message").map((e) => e.params);
    ok(sent.join() === "queued,queued" && saved.length === 2 && pair.every((m, i) =>
      saved[i].id === m.id && saved[i].text === m.text && !saved[i].turn_id && receipts3(l, m.id)[0]?.startsWith("queued")),
      `${agent}: both messages wait on disk without a turn of their own`, { sent, saved });
    back.resume();
    const idle = await until(() => !back.isRunning(id));
    const again = pair.map((m) => back.send(id, m));
    const given = agent === "claude" ? requests().map((r) => r.text) :
      readFileSync(STUB_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line)).flatMap((e) => (e.turnStart ?? e.turnSteer)?.text ?? []);
    ok(idle && again.join() === "duplicate,duplicate" && finishedTurns(l).length === 1 &&
      given.join("\n").match(/Count October|Include November/g)?.join() === "Count October,Include November",
      `${agent}: the next start gives both once, in order, even with a resend`, { again, given });
    back.stopAll();
  });
  for (const agent of ["claude", "codex"]) await part(`round 3: ${agent}, a receipt fails`, async () => {
    for (const how of ["crash", "stopAll", "no restart"]) {
      const D3 = join(home, `r3-${agent}-${how.replace(" ", "-")}`);
      let Q = R3(D3);
      const c = Q.create(agent, `receipt fails, ${how}`);
      Q.send(c.id, { id: "w0", text: "hello" });
      await until(() => finishedTurns(Q.get(c.id)).length === 1 && !Q.isRunning(c.id));
      const before = recorded("slow work");
      ok(Q.send(c.id, { id: "w1", text: "slow work" }) === "started");
      // (its agent has it: one it hadn't got yet would wait again after the crash, and what's sent then would go with it)
      await until(() => recorded("slow work") > before, 20_000);
      const live = join(Q.get(c.id).dir, "live.jsonl");
      // (the message is written, then the files may grow 80 bytes more: its receipt can't be)
      hook = (e) => { if (e.method === "chat.message" && e.params.id === "w2") { hook = null; limitWrites(live); } };
      let sent = null, err = null;
      try {
        try { sent = Q.send(c.id, { id: "w2", text: "after that" }); } catch (x) { err = x; }
        ok(sent === null && /wasn't taken/.test(err?.message ?? "") && Q.list().find((x) => x.id === c.id).queued === 0, `${agent}, ${how}: a queued message whose receipt can't be written: not 'queued', an error saying so (and nothing waits)`, { sent, err: err?.message, limited });
        if (how === "crash") {
          // (the folder as it was at that moment, opened by a new host while the files still can't grow)
          const snap = join(home, `r3-crash-${agent}`);
          restoreWrites();
          mkdirSync(snap, { recursive: true }); cpSync(Q.get(c.id).dir, join(snap, c.id), { recursive: true });
          limitWrites(join(snap, c.id, "live.jsonl"));
          Q.stopAll();
          Q = R3(snap);
        } else if (how === "stopAll") {
          Q.stopAll();
          await sleep(300);
          Q = R3(D3);
        }
        ok(Q.get(c.id) && Q.list().find((x) => x.id === c.id).queued === 0 && !receipts3(Q.get(c.id), "w2").includes("queued"), `…${how === "no restart" ? "" : "reopened: "}no receipt says it waits`, receipts3(Q.get(c.id), "w2"));
      } finally { restoreWrites(); }
      const L = Q.get(c.id);
      await until(() => !Q.isRunning(c.id), 8000);
      const again = Q.send(c.id, { id: "w2", text: "after that" });
      ok(again === "started" || again === "queued", `…writes back, the same id again: taken (${again}), not 'duplicate'`, again);
      ok(await until(() => answers(L, "after that") === 1), "…and answered", receipts3(L, "w2"));
      await until(() => !Q.isRunning(c.id));
      ok(Q.send(c.id, { id: "w3", text: "and later" }) === "started" && await until(() => answers(L, "and later") === 1), "…a later message too");
      await until(() => !Q.isRunning(c.id));
      const order = L.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text.replace(/^.*reply to: /, ""));
      ok(answers(L, "after that") === 1 && order.indexOf("after that") < order.indexOf("and later") && L.after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.id === "w2").length === 2 && receipts3(L, "w2").some((r) => r.startsWith("dropped")), "…'after that' answered once, before the later one; its first sending logged as dropped", { order, receipts: receipts3(L, "w2") });
      // (and a restart after all that: every message is settled, nothing dropped again, the retry a duplicate now)
      Q.stopAll();
      const Q2 = R3(how === "crash" ? join(home, `r3-crash-${agent}`) : D3);
      const n = receipts3(Q2.get(c.id), "w2").length;
      ok(Q2.send(c.id, { id: "w2", text: "after that" }) === "duplicate" && receipts3(Q2.get(c.id), "w2").length === n && receipts3(Q2.get(c.id), "w3").length === 0, "…reopened later: the answered message is a duplicate, no receipt added");
      Q2.stopAll();
    }
  });
  // (round 4, item 13: a steer is recorded ("dispatching", synced) before the agent is given it, so it never runs twice:
  //  its record can't be written: not given, and the same id again runs it once; given, then the log fails: 'delivered',
  //  and the same id again is a duplicate; a crash between the record and the agent: not run again, and the reopened
  //  log says "possibly_delivered")
  for (const agent of ["claude", "codex"]) await part(`round 4: ${agent}, steers`, async () => {
    const D5 = join(home, `r4-${agent}`);
    const Q = R3(D5);
    let onSteer = null;
    const drv = Q[agent], turnOf = drv.turn.bind(drv);
    drv.turn = (...a) => { const t = turnOf(...a), steer = t.steer.bind(t); t.steer = (x) => (onSteer ? onSteer(x, steer) : steer(x)); return t; };
    const c = Q.create(agent, "steers");
    const L = Q.get(c.id), live = join(L.dir, "live.jsonl");
    // (how many times the agent answered `text`, each answer its own message)
    const answered = (text) => new Set(L.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(`: ${text}`)).map((e) => e.params.event.message)).size;
    const slow = async (id, text) => { Q.send(c.id, { id, text }); await until(() => Q.running.get(c.id)?.canSteer?.(), 10_000); await sleep(100); };
    Q.send(c.id, { id: "v0", text: "hello" });
    await until(() => finishedTurns(L).length === 1 && !Q.isRunning(c.id));

    // (a) the record can't be written
    await slow("v1", "slow work a");
    hook = (e) => { if (e.method === "chat.message" && e.params.id === "s1") { hook = null; limitWrites(live); } };
    let r = null, err = null;
    try { r = Q.send(c.id, { id: "s1", text: "steer one", steer: true }); } catch (x) { err = x; } finally { restoreWrites(); }
    ok(r === null && /wasn't taken/.test(err?.message ?? ""), `${agent}: a steer whose record can't be written: an error, and the agent isn't given it`, { r, err: err?.message });
    const again = Q.send(c.id, { id: "s1", text: "steer one", steer: true });
    ok(["delivered", "queued", "started"].includes(again), `…the same id again: taken (${again})`, again);
    await until(() => !Q.isRunning(c.id) && answered("steer one") >= 1);
    await until(() => !Q.isRunning(c.id));
    ok(answered("steer one") === 1, "…and it ran once", answered("steer one"));

    // (b) recorded and given, then the log fails before its "delivered": still delivered, and the same id is a duplicate
    await slow("v2", "slow work b");
    onSteer = (x, steer) => { onSteer = null; limitWrites(live); return steer(x); };
    r = null; err = null;
    try { r = Q.send(c.id, { id: "s2", text: "steer two", steer: true }); } catch (x) { err = x; } finally { restoreWrites(); onSteer = null; }
    ok(r === "delivered", `${agent}: a steer given to the agent, its "delivered" not written: 'delivered'`, { r, err: err?.message });
    ok(Q.send(c.id, { id: "s2", text: "steer two", steer: true }) === "duplicate", "…the same id again: a duplicate");
    ok(Q.send(c.id, { id: "s3", text: "steer three", steer: true }) === "delivered" && Q.send(c.id, { id: "s3", text: "steer three", steer: true }) === "duplicate", "…a steer delivered with every write: the same id again, a duplicate");
    await until(() => !Q.isRunning(c.id) && answered("steer two") >= 1 && answered("steer three") >= 1);
    await until(() => !Q.isRunning(c.id));
    ok(answered("steer two") === 1 && answered("steer three") === 1 && JSON.stringify(receipts3(L, "s3")) === '["dispatching","delivered"]', "…each ran once; its receipts: dispatching, then delivered", { two: answered("steer two"), three: answered("steer three"), receipts: receipts3(L, "s3") });

    // (c) a steer the agent refuses (it never had it): queued, and runs next, once
    await slow("v3", "slow work c");
    onSteer = () => { onSteer = null; return false; };
    ok(Q.send(c.id, { id: "s4", text: "steer four", steer: true }) === "queued", `${agent}: a steer the agent refuses: queued`);
    await until(() => !Q.isRunning(c.id) && answered("steer four") >= 1);
    await until(() => !Q.isRunning(c.id));
    ok(answered("steer four") === 1 && JSON.stringify(receipts3(L, "s4")) === '["dispatching","queued:no_steer","started"]', "…it ran once, as the next turn", receipts3(L, "s4"));

    // (d) a crash after the record, before the agent has it: reopened, its agent's own record hasn't it, so it waits and
    //     runs next, and the same id is a duplicate
    await slow("v4", "slow work d");
    const snap = join(home, `r4-crash-${agent}`);
    onSteer = (x, steer) => { onSteer = null; mkdirSync(snap, { recursive: true }); cpSync(L.dir, join(snap, c.id), { recursive: true }); return steer(x); };
    Q.send(c.id, { id: "s5", text: "steer five", steer: true });
    const Qc = R3(snap), Lc = Qc.get(c.id);
    ok(JSON.stringify(receipts3(Lc, "s5")) === '["dispatching","queued:ended"]', `${agent}: a crash between a steer's record and the agent: reopened, it waits`, receipts3(Lc, "s5"));
    ok(Qc.send(c.id, { id: "s5", text: "steer five", steer: true }) === "duplicate" && !Qc.isRunning(c.id) && Qc.list().find((x) => x.id === c.id).queued === 1, "…the same id is a duplicate");
    Qc.stopAll();
    await until(() => !Q.isRunning(c.id));
    Q.stopAll();
  });

  // (MCP branch round 3, item 13: a steer the turn can't take is never recorded as on its way: it's queued, its receipt
  //  synced, and runs once, also across an orderly restart. Codex's sequence: the steer sent while the driver can't take
  //  it, 250 bytes of room after the message, writes restored, idle, stopped cleanly, reopened, the same id again; and
  //  without the restart. Then a steer the turn could take but refused at the last moment, when its "queued" can't be
  //  written: an error, and the same id runs once, also after an orderly restart. The 250 bytes need RLIMIT_FSIZE.)
  let fsizeOk = false;
  try { execFileSync("prlimit", ["--pid", pid, "--fsize=unlimited:"]); fsizeOk = true; } catch {}
  for (const agent of ["claude", "codex"]) {
    for (const [what, restart] of [["can't take it", true], ["can't take it", false], ["refuses it", true], ["refuses it", false]]) await part(`a steer the turn ${what}: ${agent}, ${restart ? "restart" : "no restart"}`, async () => {
      const label = `${agent}, a steer the turn ${what}, ${restart ? "then an orderly restart" : "no restart"}`;
      if (!fsizeOk) { ok(true, `${label}: skipped (needs prlimit for RLIMIT_FSIZE)`); return; }
      const D6 = join(home, `r5-${agent}-${what === "refuses it" ? "refused" : "cant"}-${restart ? "restart" : "live"}`);
      let Q = R3(D6);
      let mode = null;
      const drv = Q[agent], turnOf = drv.turn.bind(drv);
      drv.turn = (...a) => {
        const t = turnOf(...a), steer = t.steer.bind(t), can = t.canSteer?.bind(t);
        t.canSteer = () => (mode === "cant" ? false : can ? can() : true);
        t.steer = (x) => (mode ? false : steer(x));
        return t;
      };
      const c = Q.create(agent, label);
      let L = Q.get(c.id);
      const answered = (Lx, text) => new Set(Lx.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(`: ${text}`)).map((e) => e.params.event.message)).size;
      Q.send(c.id, { id: "v0", text: "hello" });
      await until(() => finishedTurns(L).length === 1 && !Q.isRunning(c.id));
      Q.send(c.id, { id: "v1", text: "slow work" });
      await until(() => Q.running.get(c.id)?.canSteer(), 10_000); await sleep(100);
      mode = what === "refuses it" ? "refuse" : "cant";
      hook = (e) => { if (e.method === "chat.message" && e.params.id === "s1") { hook = null; limitWrites(join(L.dir, "live.jsonl"), 250); } };
      let r = null, err = null;
      try { r = Q.send(c.id, { id: "s1", text: "steer one", steer: true }); } catch (x) { err = x; } finally { restoreWrites(); mode = null; }
      if (what === "can't take it") ok(r === "queued" && JSON.stringify(receipts3(L, "s1")) === '["queued:no_steer"]', `${label}: queued, its receipt on disk (never recorded as on its way)`, { r, err: err?.message, receipts: receipts3(L, "s1") });
      else ok(r === null && /wasn't taken/.test(err?.message ?? ""), `${label}, its "queued" not written: an error, the same id can be sent again`, { r, err: err?.message });
      await until(() => !Q.isRunning(c.id), 10_000);
      if (restart) { Q.stopAll(); await sleep(300); Q = R3(D6); L = Q.get(c.id); }
      const again = Q.send(c.id, { id: "s1", text: "steer one", steer: true });
      await until(() => !Q.isRunning(c.id) && answered(L, "steer one") >= 1);
      await until(() => !Q.isRunning(c.id));
      ok((what === "can't take it" ? again === "duplicate" : again === "started") && answered(L, "steer one") === 1, `…${restart ? "reopened, " : ""}the same id again: ${what === "can't take it" ? "a duplicate" : "taken"}, and it ran once`, { again, answers: answered(L, "steer one"), receipts: receipts3(L, "s1") });
      Q.stopAll();
    });
  }

  // (a message that started a turn of its own whose turn logged nothing (a crash before it began): it waits, and runs at the
  //  next start; one with neither a turn nor a receipt was never accepted: a restart drops it, and it can be sent again;
  //  one whose turn logged events stays a duplicate. A turn's first event names the queued messages it has: a crash before
  //  their receipts doesn't run them again; a steer the turn cut off never had runs; and nothing from days ago does)
  await part("round 3: a turn that never began", async () => {
    const id = "aaaaaaaaaaaaaaah", D4 = join(home, "r3-unsettled");
    const L4 = new ConversationLog(join(D4, id), { id, title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
    L4.append("chat.message", { id: "u1", author: "person", text: "ran", turn_id: "tA" });
    L4.append("turn.event", { turn_id: "tA", agent: "claude", event: { type: "turn_started" }, messages: ["u1"] });
    L4.append("turn.event", { turn_id: "tA", agent: "claude", event: { type: "turn_error", code: "persist", message: "its own reason" } });
    L4.append("chat.message", { id: "u4", author: "person", text: "steered", steer: true });
    for (const state of ["dispatching", "delivered"]) L4.append("chat.receipt", { id: "u4", state, turn_id: "tA" });
    L4.append("chat.message", { id: "u5", author: "person", text: "steered and read", steer: true });
    for (const state of ["dispatching", "delivered", "read"]) L4.append("chat.receipt", { id: "u5", state, turn_id: "tA" });
    L4.append("chat.message", { id: "u3", author: "person", text: "receipt lost" });
    const L7 = new ConversationLog(join(D4, "aaaaaaaaaaaaaaai"), { id: "aaaaaaaaaaaaaaai", title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
    L7.append("chat.message", { id: "x1", author: "person", text: "queued" }); L7.append("chat.receipt", { id: "x1", state: "queued" });
    L7.append("turn.event", { turn_id: "tX", agent: "claude", event: { type: "turn_started" }, messages: ["x1"] });
    L7.append("turn.event", { turn_id: "tX", agent: "claude", event: { type: "turn_finished", outcome: "completed" } });
    L7.append("chat.message", { id: "x2", author: "person", text: "never began", turn_id: "tB" });
    const L8 = new ConversationLog(join(D4, "aaaaaaaaaaaaaaaj"), { id: "aaaaaaaaaaaaaaaj", title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
    L8.append("chat.message", { id: "y1", author: "person", text: "old" }); L8.append("chat.receipt", { id: "y1", state: "queued" });
    const old = join(L8.dir, "live.jsonl"), days = Date.now() - 3 * 86_400_000;
    writeFileSync(old, readFileSync(old, "utf8").replace(/"t":\d+/g, `"t":${days}`));
    const Q = R3(D4), of = (chat, id) => receipts3(Q.get(chat), id).join(), queued = (chat) => Q.list().find((c) => c.id === chat).queued;
    ok(of(id, "u3") === "dropped:restart" && of(id, "u1") === "" && Q.send(id, { id: "u1", text: "ran" }) === "duplicate", "reopened: one with no turn and no receipt is dropped (restart); one whose turn ran: as it was, a duplicate");
    ok(Q.get(id).after(0, 1e9).filter((e) => e.params.turn_id === "tA" && e.params.event).map((e) => e.params.event.code ?? e.params.event.outcome ?? "").join() === ",persist,error", "…a turn that said why, and had no end, is ended, with no second reason");
    ok(queued(id) === 1 && of(id, "u4") === "dispatching,delivered,queued:ended" && of(id, "u5") === "dispatching,delivered,read", "…a steer that the turn cut off isn't known to have had waits; one it read doesn't", [of(id, "u4"), queued(id)]);
    ok(queued(L7.meta.id) === 1 && of(L7.meta.id, "x1") === "queued,started" && Q.send(L7.meta.id, { id: "x1", text: "queued" }) === "duplicate", "…a queued message whose turn began, its receipt lost: it ran; one whose own turn never began waits", of(L7.meta.id, "x1"));
    ok(queued(L8.meta.id) === 0 && of(L8.meta.id, "y1") === "queued,dropped:restart", "…one that waited days ago doesn't run now: dropped, and said so");
    Q.resume();
    await until(() => !Q.isRunning(id) && !Q.isRunning(L7.meta.id));
    const last = (chat) => Q.get(chat).after(0, 1e9).findLast((e) => e.params.event?.type === "text_delta")?.params.event.text;
    ok(answers(Q.get(id), "steered") === 1 && /steered$/.test(last(id)) && answers(Q.get(L7.meta.id), "never began") === 1 && answers(Q.get(L7.meta.id), "queued") === 0, "…once the host is up, what never ran runs, once", [last(id), last(L7.meta.id)]);
    ok(Q.send(id, { id: "u3", text: "receipt lost" }) === "started", "…and the one dropped can be sent again");
    await until(() => !Q.isRunning(id));
    Q.stopAll();
  });
  // (a turn whose program couldn't be installed, the host killed before it said that the turn ended: its end is written, and
  //  nothing that makes it anything but a failed install, so it can still be tried again, at every later start)
  await part("round 5: a failed install, the host killed", async () => {
    const D5 = join(home, "chats-r5"), id = "aaaaaaaaaaaaaaak", turn = "tF";
    const l = new ConversationLog(join(D5, id), { id, title: "", agent: "claude", created: 1, updated: 1, log: 1, session: randomUUID(), started: false });
    l.append("chat.message", { id: "z1", author: "person", text: "for a failed install", turn_id: turn });
    for (const event of [{ type: "turn_started" }, { type: "model_prep", state: "load", program: "Claude Code" }, { type: "model_prep", state: "failed", program: "Claude Code", text: "no" }]) l.append("turn.event", { turn_id: turn, agent: "claude", event, ...(event.type === "turn_started" ? { messages: ["z1"] } : {}) });
    R3(D5).stopAll();
    const Q = R3(D5), types = Q.get(id).after(0, 1e9).filter((e) => e.method === "turn.event").map((e) => e.params.event.state ?? e.params.event.type);
    ok(types.join() === "turn_started,load,failed,turn_finished" && Q.retry(id, turn) === true, "killed just after an install failed: that turn has ended, and can still be tried again", types);
    await until(() => !Q.isRunning(id));
    ok(answers(Q.get(id), "for a failed install") === 1, "…and then it runs, once");
    Q.stopAll();
  });
  // (the host stops while its agent's program is still being looked for: nothing was given, so the next start runs it)
  await part("round 6: stopped or killed while its program is looked for", async () => {
    const D6 = join(home, "chats-r6"), Q = R3(D6, { prepare: () => () => new Promise(() => {}) }), c = Q.create("claude", "slow to look");
    ok(Q.send(c.id, { id: "k1", text: "still looking" }) === "started", "(a turn whose program is being looked for)");
    // (killed there: its log says only that the turn began)
    cpSync(D6, `${D6}-killed`, { recursive: true });
    Q.stopAll();
    for (const n of [1, 2]) {
      const K = R3(`${D6}-killed`); K.resume();
      await until(() => answers(K.get(c.id), "still looking") === 1); await until(() => !K.isRunning(c.id));
      const again = K.send(c.id, { id: "k1", text: "still looking" });
      ok(answers(K.get(c.id), "still looking") === 1 && again === "duplicate" && !K.get(c.id).after(0, 1e9).some((e) => e.params.event?.code === "host_stopped"), n === 1 ? "killed while the program is looked for: the next start runs it, and the same message sent again is a duplicate" : "…once", [receipts3(K.get(c.id), "k1"), again]);
      K.stopAll();
    }
    // (found, and its agent has the message: killed then, it isn't given it again, also where the disk was full as what's
    //  kept of its wait was to go)
    let wait; const D7 = join(home, "chats-r7"), waits = (d) => join(d, f.id, "waiting.json"), F = R3(D7, { prepare: () => async () => { wait = readFileSync(waits(D7)); } }), f = F.create("claude", "found");
    F.send(f.id, { id: "f1", text: "slow and once" }); await until(() => F.get(f.id).after(0, 1e9).at(-1).params.event?.type === "turn_info", 3000);
    // (…and has written it down, by which the next start knows)
    await until(() => recorded("slow and once") > 0, 10_000);
    cpSync(D7, `${D7}-killed`, { recursive: true }); writeFileSync(waits(`${D7}-killed`), wait); await until(() => !F.isRunning(f.id)); F.stopAll();
    const F2 = R3(`${D7}-killed`); F2.resume();
    ok(!F2.isRunning(f.id) && F2.get(f.id).after(0, 1e9).some((e) => e.params.event?.code === "host_stopped"), "killed once its agent, looked for first, had the message: cut off, and not given it again");
    F2.stopAll();
    // (killed in the step between the two: the same)
    const D8 = join(home, "chats-r8"), G = R3(D8, { prepare: () => async () => {}, augment: (_m, _t, given) => { if (!existsSync(`${D8}-killed`)) cpSync(D8, `${D8}-killed`, { recursive: true }); return given; } }), g = G.create("claude", "being given");
    G.send(g.id, { id: "g1", text: "just once" }); await until(() => answers(G.get(g.id), "just once") === 1); await until(() => !G.isRunning(g.id)); G.stopAll();
    const G2 = R3(`${D8}-killed`); G2.resume();
    ok(await until(() => answers(G2.get(g.id), "just once") === 1, 5000) && G2.get(g.id).after(0, 1e9).some((e) => e.params.event?.code === "host_stopped"), "killed just before its agent was given it: cut off, and it's given it now", receipts3(G2.get(g.id), "g1"));
    G2.stopAll();
    const Q2 = R3(D6); Q2.resume();
    await until(() => answers(Q2.get(c.id), "still looking") === 1); await until(() => !Q2.isRunning(c.id));
    const said = Q2.get(c.id).after(0, 1e9).filter((e) => e.params.event?.code === "host_stopped").length;
    ok(answers(Q2.get(c.id), "still looking") === 1 && !said, "stopped while the program is looked for: the next start runs it, and nothing says that it was cut off", said);
    Q2.stopAll();
    // (one that comes as the host stops, its chat's turn not quite over: it waits for the next start too)
    const Q3 = R3(D6); Q3.send(c.id, { id: "k2", text: "slow" }); await until(() => Q3.get(c.id).after(0, 1e9).at(-1).params.event?.type === "turn_info", 3000);
    Q3.stopAll();
    const late = Q3.send(c.id, { id: "k3", text: "just as it stops" }); await until(() => !Q3.isRunning(c.id));
    // (with "slow" before it in one turn, if the host stopped before its agent had that)
    const ran = (l, words = "just as it stops") => new Set(l.after(0, 1e9).filter((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(words)).map((e) => e.params.turn_id)).size;
    const Q4 = R3(D6); Q4.resume(); await until(() => ran(Q4.get(c.id)) === 1, 8000); await until(() => !Q4.isRunning(c.id));
    ok(late === "queued" && ran(Q4.get(c.id)) === 1, "a message that comes just as the host stops: the next start runs it", [late, receipts3(Q4.get(c.id), "k3")]);
    // (what the person had open when they sent it goes with it, though the host stopped in between)
    Q4.send(c.id, { id: "k4", text: "slow" }); Q4.send(c.id, { id: "k5", text: "about this", context: "a.md" }); Q4.stopAll(); await until(() => !Q4.isRunning(c.id));
    const note = { contextNote: (_meta, open) => ` (open: ${open})` };
    const Q5 = R3(D6, note); Q5.resume();
    ok(await until(() => ran(Q5.get(c.id), "about this (open: a.md)") === 1, 8000), "a message that waited over a restart keeps what was open beside it", [receipts3(Q5.get(c.id), "k5"), Q5.get(c.id).after(0, 1e9).filter((e) => e.params.event?.type === "text_delta").slice(-2).map((e) => e.params.event.text)]); await until(() => !Q5.isRunning(c.id));
    // (guidance that the agent of a turn cut off by the host's stop hadn't taken up: it runs too, once, however often the
    //  host starts before it can)
    Q5.send(c.id, { id: "k6", text: "slow start" }); await until(() => Q5.isRunning(c.id) && Q5.send(c.id, { id: "k7", text: "also this", steer: true, context: "b.md" }) !== "queued", 1000);
    const how = receipts3(Q5.get(c.id), "k7").join(); Q5.stopAll(); await until(() => !Q5.isRunning(c.id)); R3(D6).stopAll();
    process.env.STUB_HOLD = join(home, "hold"); // (for the last row; its stand-in is started here)
    const Q6 = R3(D6, note); Q6.resume();
    ok(how === "dispatching,delivered" && await until(() => answers(Q6.get(c.id), "also this (open: b.md)") === 1, 5000), "guidance the cut-off turn's agent hadn't taken up runs at the next start, once, with what was open", [how, receipts3(Q6.get(c.id), "k7")]);
    await until(() => !Q6.isRunning(c.id));
    // (one behind another turn that has begun meanwhile keeps it too)
    writeFileSync(process.env.STUB_HOLD, "/wait");
    Q6.send(c.id, { id: "k8", text: "/wait" }); Q6.send(c.id, { id: "k9", text: "/wait again" }); Q6.send(c.id, { id: "k10", text: "then this", context: "c.md" });
    writeFileSync(process.env.STUB_HOLD, "again"); await until(() => receipts3(Q6.get(c.id), "k9").includes("started")); Q6.stopAll(); rmSync(process.env.STUB_HOLD); await until(() => !Q6.isRunning(c.id));
    const Q7 = R3(D6, note); Q7.resume();
    ok(await until(() => answers(Q7.get(c.id), "then this (open: c.md)") === 1, 5000), "…also one that waits while others run", receipts3(Q7.get(c.id), "k10"));
    await until(() => !Q7.isRunning(c.id)); Q7.stopAll(); delete process.env.STUB_HOLD;
    Q5.stopAll();
    // (stopped in its order, not killed: the turn's end is in its log already, and guidance its agent hadn't read runs too;
    //  with "slow" before it in one turn, if the host stopped before its agent had that)
    const Q8 = R3(D6); Q8.send(c.id, { id: "kd", text: "slow" }); await until(() => Q8.get(c.id).after(0, 1e9).at(-1).params.event?.type === "turn_info", 3000);
    const on = Q8.send(c.id, { id: "ke", text: "one more thing", context: "f.md", steer: true }); Q8.stopAll(); await until(() => !Q8.isRunning(c.id));
    const ends = Q8.get(c.id).after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").at(-1).params.event.outcome; R3(D6).stopAll();
    const Q9 = R3(D6, note); Q9.resume();
    ok(on === "delivered" && ends === "error" && await until(() => ran(Q9.get(c.id), "one more thing (open: f.md)") === 1, 8000), "guidance the agent of a turn the host cut off hadn't read: it runs at the next start, however often the host starts before", [on, ends, receipts3(Q9.get(c.id), "ke")]);
    await until(() => !Q9.isRunning(c.id)); Q9.stopAll();
    Q4.stopAll();
  });
  // (an update that doesn't wait cuts the turn off, and what waits runs at the next start; if there's none after all, now)
  for (const how of ["the host starts again", "given up", "given up before the turn has ended"]) await part(`round 7: an update now, ${how}`, async () => {
    const note = { contextNote: (_meta, open) => ` (open: ${open})` }, at = join(home, `now-${how.replace(/ /g, "-")}`);
    let Q = R3(at, note); const id = Q.create("claude", how).id, log = () => Q.get(id).after(0, 1e9), began = () => log().filter((e) => e.params.event?.type === "turn_started").length;
    Q.send(id, { id: "n1", text: "slow" }); await until(() => log().at(-1).params.event?.type === "turn_info", 3000);
    const st = Q.send(id, { id: "n2", text: "on that", context: "a.md", steer: true }); Q.send(id, { id: "n3", text: "/compact" }); Q.send(id, { id: "n4", text: "and then", context: "b.md" });
    Q.paused = "the host is restarting"; Q.interruptAll();
    if (how !== "given up before the turn has ended") {
      await until(() => !Q.isRunning(id)); await new Promise((r) => setTimeout(r, 200));
      ok(began() === 1 && Q.messageState(id, "n4")?.state === "queued" && Q.withdraw(id, "never-came") === "withdrawn", `an update now (${how}): nothing begins meanwhile`, began());
    }
    if (how === "the host starts again") { Q.stopAll(); Q = R3(at, note); Q.resume(); } else Q.paused = null;
    await until(() => answers(Q.get(id), "and then (open: b.md)") === 1, 8000); await until(() => !Q.isRunning(id));
    const ends = log().filter((e) => ["turn_error", "turn_finished"].includes(e.params.event?.type)).map((e) => e.params.event.code ?? e.params.event.outcome), n = began();
    // (a turn of its own goes on first only where its agent isn't known to have had what the one cut off was for)
    const goes = log().filter((e) => e.method === "chat.message" && /^on-/.test(e.params.id)).length;
    // (and one that it had taken in as it was cut off is that turn's: it isn't given again)
    const had = +receipts3(Q.get(id), "n2").includes("read");
    ok(st === "delivered" && ends.join() === `host_stopped,error${",completed".repeat(3 - had + goes)}` && goes <= 1 && goes >= had && answers(Q.get(id), "on that (open: a.md)") === 1 - had && answers(Q.get(id), "and then (open: b.md)") === 1 && !log().some((e) => e.params.state === "dropped" && e.params.id !== "never-came"), `…its turn is cut off, and says so, and goes on; what waited runs, in its order and once, with what was open`, [st, ends, ["n2", "n3", "n4"].map((m) => receipts3(Q.get(id), m).join())]);
    Q.stopAll(); const Z = R3(at, note); Z.resume();
    ok(!Z.isRunning(id) && began() === n && !existsSync(join(at, id, "waiting.json")), "…and not again after another start", began()); Z.stopAll();
  });
  // (a turn the person had stopped just before stays stopped, and what they stopped with it. Codex takes a moment to end one)
  await part("round 8: the person's Stop, then an update", async () => {
    const Q = R3(join(home, "now-stopped")), id = Q.create("codex", "stopped").id, log = () => Q.get(id).after(0, 1e9);
    Q.send(id, { id: "o1", text: "slow" }); await until(() => log().some((e) => e.params.event?.type === "turn_started"), 3000); await new Promise((r) => setTimeout(r, 500));
    Q.send(id, { id: "o2", text: "on that", steer: true }); Q.send(id, { id: "o3", text: "and then" });
    Q.interrupt(id); Q.paused = "the host is restarting"; Q.interruptAll(); const ending = Q.isRunning(id); await until(() => !Q.isRunning(id)); Q.paused = null; await new Promise((r) => setTimeout(r, 300));
    ok(ending && !Q.isRunning(id) && log().findLast((e) => e.params.event?.type === "turn_finished").params.event.outcome === "interrupted" && !log().some((e) => e.params.event?.code === "host_stopped"), "stopped by the person as an update cuts the rest off: stopped, and nothing of it runs", log().slice(-3).map((e) => e.params));
    Q.stopAll();
  });
}

// ================= the verbs, over the transport
await part("the verbs", async () => {
  const verbs = new VerbTable();
  const chats = make();
  const T = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "test host" }, loopback: { port: await freePort(), origins: [] }, log: () => {} });
  const C2 = new Chats({
    dir: join(home, "chats2"),
    claude: { cwd: join(home, "work2"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private2"), mcp: () => '{"mcpServers":{}}', system: "x" },
    codex: { cwd: join(home, "work2"), bin: () => join(STUBS, "codex"), overrides: [] },
    onEvent: (e) => T.notify("chat.event", { event: e }),
    onList: () => T.notify("chat.list", { chats: C2.list() }),
  });
  chats.stopAll();
  registerChatVerbs(verbs, C2);
  const at = { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw };
  const { client } = await pairedClient({ ...at, device: newDevice() }, { kind: "browser", code: T.pairing().code });
  const cr = await client.call("chat.create", { agent: "claude", title: "over the wire" });
  const id = cr.result?.conversation?.id;
  ok(/^[a-z2-7]{16}$/.test(id ?? ""), "chat.create: a conversation", cr);
  const sent = await client.call("chat.send", { conversation: id, id: "w1", text: "over the channel" });
  ok(sent.result?.state === "started", "chat.send: started");
  ok(await until(() => client.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.type === "turn_finished")), "the turn's events arrive as chat.event notifications, to its end");
  const evs = client.notes.filter((n) => n.method === "chat.event").map((n) => n.params.event);
  ok(evs.every((e, i) => e.seq === i + 1) && evs.some((e) => e.params.event?.text === "stub reply to: over the channel"), "…in order, with the reply");
  ok(client.notes.some((n) => n.method === "chat.list" && n.params.chats.some((c) => c.id === id)), "chat.list notifications when the list changes");
  const caught = await client.call("chat.events", { conversation: id, after: 2, max: 3 });
  ok(caught.result?.events.length === 3 && caught.result.events[0].seq === 3 && caught.result.last === evs.length, "chat.events: what came after N, at most max, and the last seq (catching up)", caught.result);
  const list = await client.call("chat.list", {});
  ok(list.result?.chats.length === 1 && list.result.chats[0].title === "over the wire" && list.result.chats[0].running === false, "chat.list: the conversations, with whether a turn runs");
  ok(JSON.stringify(list.result?.claudeModels) === JSON.stringify([
    { id: "claude-opus-5-6", label: "Opus 5.6", line: "opus" }, { id: "claude-fable-5-2", label: "Fable 5.2", line: "fable" },
    { id: "claude-sonnet-5-6", label: "Sonnet 5.6", line: "sonnet" }, { id: "claude-haiku-5-5", label: "Haiku 5.5", line: "haiku" },
  ]), "chat.list: the Claude models for the menu, each by its exact ID and version (Opus 5.6, the default, first)", list.result?.claudeModels);
  ok(cr.result?.conversation?.model === "claude-opus-5-6" && list.result.chats[0].model === "claude-opus-5-6", "chat.create and chat.list: a new Claude conversation's model is the default's exact ID");
  for (const [what, method, params] of [
    ["a conversation id that isn't one", "chat.send", { conversation: "../../etc", id: "a", text: "x" }],
    ["a conversation this host doesn't have", "chat.events", { conversation: "aaaaaaaaaaaaaaaa", after: 0 }],
    ["a message id with odd characters", "chat.send", { conversation: id, id: "a b", text: "x" }],
    ["an empty message", "chat.send", { conversation: id, id: "a2", text: "   " }],
    ["a message over 64,000 characters", "chat.send", { conversation: id, id: "a3", text: "x".repeat(64_001) }],
    ["an agent this host doesn't run", "chat.create", { agent: "gpt" }],
    ["steer that isn't true or false", "chat.send", { conversation: id, id: "a4", text: "x", steer: "yes" }],
    ["max over 2000", "chat.events", { conversation: id, after: 0, max: 5000 }],
  ]) {
    const r = await client.call(method, params);
    ok(r.error?.code === ERR.BAD_PARAMS, `${what}: refused (BAD_PARAMS)`, r);
  }
  // (a catch-up page over the channel: big events don't make the reply too big for it)
  const LW = C2.get(id);
  for (let i = 0; i < 30; i++) LW.append("chat.message", { id: `big${i}`, text: "文".repeat(64_000) });
  const big = await client.call("chat.events", { conversation: id, after: 0 });
  ok(big.result && big.result.events.length > 0 && big.result.events.length < big.result.last, "chat.events over big events: a page that fits the channel (fewer events, ask again for the rest)", big.error ?? big.result?.events.length);
  const slow = await client.call("chat.send", { conversation: id, id: "w2", text: "slow one" });
  await sleep(200);
  const swap = await client.call("chat.set", { conversation: id, agent: "codex" });
  ok(slow.result?.state === "started" && swap.error?.code === ERR.NOT_ALLOWED, "changing the agent while a turn runs: refused (interrupt or wait first)", swap);
  const same = await client.call("chat.set", { conversation: id, agent: "claude", model: "opus" });
  ok(same.result?.conversation?.model === "claude-opus-5-6", "…naming the same agent, with a new model (\"opus\"), while it runs: accepted, as its exact ID", same);
  const older = await client.call("chat.set", { conversation: id, model: "claude-sonnet-5-5" });
  ok(older.result?.conversation?.model === "claude-sonnet-5-6", "chat.set with an older ID: the conversation's model is its line's current one", older);
  const bad = await client.call("chat.set", { conversation: id, model: "gpt-5.5" });
  ok(bad.error?.code === ERR.BAD_PARAMS && /claude-opus-5-6/.test(bad.error.message), "chat.set with a model naming no Claude line, on a Claude conversation: refused (BAD_PARAMS), with the choices", bad);
  ok((await client.call("chat.set", { conversation: id, model: "haiku", title: "haiku chosen" })).result?.conversation?.model === "claude-haiku-5-5", "(Haiku chosen)");
  for (const name of ["octopus-v2", "sonneteer", "unfabled"]) {
    const r = await client.call("chat.set", { conversation: id, model: name, title: "changed" });
    const now = (await client.call("chat.list", {})).result.chats.find((c) => c.id === id);
    ok(r.error?.code === ERR.BAD_PARAMS && now?.model === "claude-haiku-5-5" && now.title === "haiku chosen", `chat.set {model: "${name}", title: "changed"} on Haiku: refused (BAD_PARAMS), the model and the title kept`, [r, now]);
  }
  for (const [name, want] of [["sonnet[1m]", "claude-sonnet-5-6"], ["opus[1m]", "claude-opus-5-6"]]) {
    const r = await client.call("chat.set", { conversation: id, model: name });
    ok(r.result?.conversation?.model === want, `chat.set with Claude Code's alias "${name}": its line's exact ID, ${want}`, r);
  }
  // (its own turn: the one above lasts 1.5 s, and on a busy machine the calls since can take longer)
  await client.call("chat.interrupt", { conversation: id });
  const idle = async () => (await client.call("chat.list", {})).result.chats.find((c) => c.id === id)?.running === false;
  for (let i = 0; i < 200 && !(await idle()); i++) await sleep(50);
  const own = await client.call("chat.send", { conversation: id, id: "w3", text: "slow two" });
  ok(own.result?.state === "started" && (await client.call("chat.interrupt", { conversation: id })).result?.interrupted === true, "chat.interrupt", own);
  ok((await client.call("chat.remove", { conversation: id })).result?.removed === true && (await client.call("chat.list", {})).result.chats.length === 0, "chat.remove");
  client.close();
  C2.stopAll();
  T.stop();
});

// ================= a conversation that no client gave a title: called by its person's first message, while that stands
await part("chats without a title", async () => {
  const dir = join(home, "untitled"), told = [];
  let refuse = false, C;
  const start = () => (C = new Chats({ dir, claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions" }, codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
    account: () => { if (refuse) throw new AccountError("its account is being signed out"); return { id: "default" }; }, onEvent: () => {}, onList: () => { told.push(C.list().map((c) => c.title)); } }));
  const title = (c) => C.list().find((x) => x.id === c.id).title, idle = (c) => until(() => !C.isRunning(c.id));
  // (what another chat's agent is told of the chats here)
  const listing = () => openXchat({ dir: join(home, "untitled-x"), chats: C }).list(t.id);
  start();
  const u = C.create("claude"), t = C.create("claude", "its own");
  C.send(u.id, { id: "u0", text: "from an agent", from: "tests" });
  const agents = title(u);
  C.send(u.id, { id: "u1", text: `\n  ${"é𝕏".repeat(40)} \nand more` });
  const named = title(u);
  C.send(u.id, { id: "u2", text: "something else" }); C.send(t.id, { id: "u3", text: "hello" });
  ok(agents === "" && named === `${"é𝕏".repeat(23)}é…` && told.at(-1).includes(named) && listing().includes(named), "named by the first line its person writes, not by an agent's; and told", [agents, named]);
  ok(title(u) === named && title(t) === "its own", "…once; and one with a title keeps it", [title(u), title(t)]);
  const g = C.create("claude");
  C.send(g.id, { id: "g1", text: "hi" }); const hi = title(g);
  C.send(g.id, { id: "g2", text: "# Factor 91, please" }); C.send(g.id, { id: "g3", text: "and 93" });
  ok(hi === "hi" && title(g) === "Factor 91, please" && told.at(-1).includes("Factor 91, please"), "begun with a greeting: called by the first message that says more", [hi, title(g)]);
  C.set(u.id, { title: "mine" }); const mine = title(u); C.set(u.id, { title: "" });
  ok(mine === "mine" && title(u) === named, "a title given goes before it, and cleared, it's called by its first words again", [mine, title(u)]);

  // (taken back while it waits)
  const w = C.create("claude");
  writeFileSync((process.env.STUB_HOLD = join(home, "untitled-hold")), "an agent's work");
  C.send(w.id, { id: "w0", text: "an agent's work", from: "tests" });
  const queued = C.send(w.id, { id: "w1", text: "Discard this idea" }), was = title(w), back = C.withdraw(w.id, "w1");
  ok(queued === "queued" && was === "Discard this idea" && back === "withdrawn" && title(w) === "" && !told.at(-1).includes(was) && !listing().includes("Discard"), "its first message taken back: its words are gone from the title, and from what another chat's agent is told", [queued, was, back, title(w)]);
  C.send(w.id, { id: "w2", text: "Discard this too" }); C.send(w.id, { id: "w3", text: "Keep this one" }); const two = title(w); C.withdraw(w.id, "w2");
  ok(two === "Discard this too" && title(w) === "Keep this one", "…with another behind it: called by that one", [two, title(w)]);
  C.withdraw(w.id, "w3");

  // (refused)
  const r = C.create("claude"); let no = "";
  refuse = true; told.length = 0; try { C.send(r.id, { id: "r1", text: "Rejected idea" }); } catch (e) { no = e.message; } refuse = false;
  ok(/signed out/.test(no) && title(r) === "" && !told.flat().includes("Rejected idea"), "a message refused never names it, nor for a moment", [no, title(r), told]);
  C.send(r.id, { id: "r2", text: "Accepted idea" });
  ok(title(r) === "Accepted idea", "…the first one taken does", title(r));

  // (the list says of one that was written in that nothing is in it now)
  const e = C.create("claude"), hollow = (x) => C.list().find((y) => y.id === x.id).empty, was0 = hollow(e);
  C.paused = "upgrading"; C.send(e.id, { id: "e1", text: "Never mind" }); const e1 = hollow(e); C.withdraw(e.id, "e1"); const e2 = hollow(e);
  C.send(e.id, { id: "e3", text: "This one stays" }); const e3 = hollow(e); C.withdraw(e.id, "e3"); const e4 = hollow(e); C.paused = null;
  ok(was0 === undefined && e1 === undefined && e2 === true && e3 === undefined && e4 === true && hollow(r) === undefined, "each message of a conversation taken back: the list says that nothing is in it, till the next one", [was0, e1, e2, e3, e4, hollow(r)]);

  // (a conversation from a host before this one, its messages in its log and its title never given)
  delete process.env.STUB_HOLD; C.interrupt(w.id); for (const c of [u, t, w, r]) await idle(c); C.stopAll();
  const o = { ...C.get(w.id).meta, id: "oldchatoldchatol", title: "", session: randomUUID(), started: false }, l = new ConversationLog(join(dir, o.id), o);
  l.append("chat.message", { id: "o1", author: "person", text: "Plan the trip\nextra detail", turn_id: "t1" }); l.append("turn.event", { turn_id: "t1", agent: "claude", event: { type: "turn_finished", outcome: "completed" } }); l.close();
  start();
  ok(title(w) === "" && !listing().includes("Discard") && title(r) === "Accepted idea" && title(u) === named, "after a restart too", [title(w), title(r), title(u)]);
  const before = title(o); C.send(o.id, { id: "o2", text: "What about trains?" });
  ok(before === "Plan the trip" && title(o) === before, "one from before hosts named them: by the first message in its log, not the next one sent", [before, title(o)]);
  C.stopAll(); start();
  ok(title(o) === "Plan the trip", "…and still after a restart", title(o));
  C.stopAll();
});

// ================= what a turn used, kept
await part("what a turn came to", async () => {
  // (what a turn used is kept with what it came to, where the program didn't say)
  const D = make(), last = (l) => l.after(0, 1e9).filter((e) => e.params.event?.type === "turn_usage").at(-1)?.params.event.models[0];
  const run = async (agent, model) => { const c = D.create(agent, "priced"); D.set(c.id, { model }); D.send(c.id, { id: `p-${agent}`, text: "hello" }); await until(() => finishedTurns(D.get(c.id)).length === 1); return last(D.get(c.id)); };
  const u = await run("codex", "gpt-6.2-sol"), usd = u && (u.input_tokens * 2 + (u.cache_read_tokens ?? 0) * 0.1 + (u.cache_write_tokens ?? 0) * 2.5 + u.output_tokens * 10) / 1e6;
  ok(u?.model === "gpt-6.2-sol" && usd > 0 && Math.abs(u.est_usd - usd) < 1e-8 && /^\d{4}-\d\d-\d\d$/.test(u.prices), "a Codex turn's record: its tokens, and their cost by the price table, with which table", u);
  const c = await run("claude", "claude-sonnet-5-6");
  ok(c?.cost_usd > 0 && c.est_usd === undefined, "…Claude Code's own cost: kept as it said it", c);
  D.stopAll();
});

// ================= an agent that isn't signed in on this host
for (const agent of ["claude", "codex"]) await part(`${agent} not signed in on this host`, async () => {
  const sign = join(home, "signed-out"), out = () => writeFileSync(sign, ""), heard = [];
  process.env.STUB_OUT = sign;
  const d3 = join(home, `out-${agent}`), open = () => new Chats({
    dir: d3,
    claude: { cwd: join(home, "work"), bin: () => join(STUBS, "claude"), privateDir: join(home, "private"), mcp: () => '{"mcpServers":{}}', system: "stub instructions" },
    codex: { cwd: join(home, "work"), bin: () => join(STUBS, "codex"), overrides: [] },
    account: () => ({ id: "work", configDir: join(home, `out-home-${agent}`) }), onSignedOut: (m) => heard.push(m.id),
  });
  out();
  let C3 = open(); const a = C3.create(agent), b = C3.create(agent), n = agent === "claude" ? "Claude Code" : "Codex";
  const evs = (id) => C3.get(id).after(0, 1e9).filter((e) => e.method === "turn.event").map((e) => ({ turn: e.params.turn_id, ...e.params.event }));
  const ends = (id, k) => until(() => evs(id).filter((e) => e.type === "turn_finished").length >= k && !C3.isRunning(id));
  const replies = (id) => evs(id).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
  const say = `${agent} first words`;
  C3.send(a.id, { id: "a1", text: say }); C3.send(b.id, { id: "b1", text: "taken back" });
  await ends(a.id, 1); await ends(b.id, 1);
  const errs = evs(a.id).filter((e) => e.type === "turn_error");
  ok(errs.length === 1 && errs[0].code === "host_not_signed_in" && errs[0].message === `${n} isn't signed in here.` && errs[0].agent === agent && errs[0].account === "work" && errs[0].waits === true, `${n} not signed in: said once, with the sign-in it needs`, errs);
  // (what the events say, each on a line of its own: all but their ids, which are random, and how long something took)
  const says = [];
  JSON.stringify(evs(a.id), (k, v) => { if (typeof v !== "object" && !/(^|_)(id|turn|ms)$/.test(k)) says.push(v); return v; });
  ok(says.length > 0 && !/login|(?<![\w.])401(?!\w|\.\d)/i.test(says.join("\n")) && replies(a.id) === "", "…and nothing of the program's own words for it", evs(a.id));
  ok(heard.includes(a.id), "…the host asks that sign-in again");
  C3.withdraw(b.id, "b1");
  C3.signedIn(agent === "claude" ? "codex" : "claude");
  ok(!C3.isRunning(a.id), "the other program signed in: nothing runs");
  {
    // (another agent chosen since: its sign-in isn't a yes to giving it the message. Back on the first: that one's is)
    const c = C3.create(agent), other = agent === "claude" ? "codex" : "claude";
    C3.send(c.id, { id: "c1", text: `${agent} alone` }); await ends(c.id, 1);
    C3.set(c.id, { agent: other }); C3.signedIn(other); await sleep(200);
    const none = !C3.isRunning(c.id) && evs(c.id).filter((e) => e.type === "turn_started").length === 1;
    ok(none, "the other program chosen, then signed in: the message waits for the person", evs(c.id));
    C3.set(c.id, { agent }); C3.withdraw(c.id, "c1");
  }
  // (signed in after the host started again: what waited is in the log)
  C3.stopAll(); await sleep(100); C3 = open();
  ok(!C3.isRunning(a.id), "the host started again: it goes on waiting");
  execFileSync("rm", [sign]);
  C3.signedIn(agent); C3.signedIn(agent);
  ok(await ends(a.id, 2) && replies(a.id).includes(`reply to: ${say}`) && evs(a.id).filter((e) => e.type === "turn_started").length === 2, "signed in: its message runs by itself, once", evs(a.id));
  ok(!C3.isRunning(b.id) && evs(b.id).filter((e) => e.type === "turn_started").length === 1, "…and one taken back meanwhile doesn't");
  C3.signedIn(agent); await sleep(200);
  ok(!C3.isRunning(a.id) && evs(a.id).filter((e) => e.type === "turn_started").length === 2, "signed in again later: nothing is left to run");
  // (signed out while the chat's process lives on, and the person's own Try again)
  out(); C3.send(a.id, { id: "a2", text: `${agent} later words` }); await ends(a.id, 3);
  const last = evs(a.id).at(-1).turn;
  ok(evs(a.id).filter((e) => e.type === "turn_error").length === 2, "its sign-in gone since: said again");
  execFileSync("rm", [sign]);
  ok(C3.retry(a.id, last) && await ends(a.id, 4) && replies(a.id).includes(`${agent} later words`), "Try again gives it the message");
  // (what isn't a sign-in on this host is said as the program says it, and nothing waits)
  out(); C3.send(a.id, { id: "a3", text: agent === "claude" ? "apikey is wrong" : "elsewhere it fails" }); await ends(a.id, 5);
  ok(evs(a.id).findLast((e) => e.type === "turn_error").code === agent && !C3.retry(a.id, evs(a.id).at(-1).turn), "a key or a service of the person's own refused: its own words, and nothing waits", evs(a.id).slice(-3));
  if (agent === "claude") {
    C3.send(a.id, { id: "a4", text: "begun words" }); await ends(a.id, 6);
    const e = evs(a.id).findLast((x) => x.type === "turn_error");
    ok(e.code === "host_not_signed_in" && !e.waits && !C3.retry(a.id, evs(a.id).at(-1).turn), "a turn that had begun its work: said, but never run again by itself", e);
  }
  // ---- signed in while the host takes no messages, for an update: they go once it takes them again, or has started again
  const inn = () => execFileSync("rm", ["-f", sign]), begun = (id) => evs(id).filter((e) => e.type === "turn_started").length;
  for (const how of ["the update given up", "the update made"]) {
    out(); const c = C3.create(agent); C3.send(c.id, { id: "c1", text: `${agent} while updating` }); await ends(c.id, 1);
    C3.paused = "the host is restarting"; inn(); C3.signedIn(agent); await sleep(100);
    ok(begun(c.id) === 1, "signed in as the host is about to restart: nothing begins", evs(c.id));
    if (how === "the update given up") C3.paused = null; else { C3.stopAll(); await sleep(100); C3 = open(); C3.resume(); }
    ok(await ends(c.id, 2) && replies(c.id).includes(`${agent} while updating`) && begun(c.id) === 2, `…${how}: its message goes then, with nothing more asked`, evs(c.id));
    C3.stopAll(); await sleep(100); C3 = open(); C3.resume(); await sleep(200);
    ok(begun(c.id) === 2, "…and once", evs(c.id));
  }
  // ---- what waited for a sign-in for a day: not sent any more, as the host runs on or as it starts again
  const clock = Date.now, DAY = 24 * 3_600_000, dropped = (id) => C3.get(id).after(0, 1e9).filter((e) => e.method === "chat.receipt" && e.params.state === "dropped").map((e) => `${e.params.id}:${e.params.reason}`).join();
  try {
    for (const again of [false, true]) {
      const start = async () => { if (!again) return; C3.stopAll(); await sleep(100); C3 = open(); C3.resume(); };
      Date.now = clock; out();
      const d = C3.create(agent), e = C3.create(agent), where = again ? "started again" : "running on";
      C3.send(d.id, { id: "d1", text: `${agent} long ago` }); C3.send(e.id, { id: "e1", text: `${agent} the day before` }); await ends(d.id, 1); await ends(e.id, 1);
      Date.now = () => clock() + DAY - 60_000; await start();
      ok(dropped(d.id) === "" && begun(d.id) === 1, `${where}, just under a day: it still waits`, dropped(d.id));
      // (one sent just now, to the program that still isn't signed in, takes what waited with it)
      C3.send(e.id, { id: "e2", text: `${agent} only now` }); await ends(e.id, 2);
      Date.now = () => clock() + DAY + 60_000; await start(); inn(); C3.signedIn(agent);
      ok(await ends(e.id, 3) && replies(e.id).includes(`${agent} only now`) && !replies(e.id).includes("the day before") && dropped(e.id) === "e1:late", `${where}, over a day, then signed in: only what was sent since goes`, { r: replies(e.id), d: dropped(e.id) });
      if (!again) {
        // (signed in elsewhere, so nobody said so here: the person's next message goes alone)
        Date.now = clock; out(); const g = C3.create(agent); C3.send(g.id, { id: "g1", text: `${agent} the week before` }); await ends(g.id, 1); inn();
        Date.now = () => clock() + DAY + 60_000;
        ok(C3.send(g.id, { id: "g2", text: `${agent} a new start` }) === "started" && await ends(g.id, 2) && replies(g.id).includes("a new start") && !replies(g.id).includes("the week before") && dropped(g.id) === "g1:late", "…nor does it go with the next message", { r: replies(g.id), d: dropped(g.id) });
      }
      const l = evs(d.id).at(-1);
      ok(begun(d.id) === 1 && replies(d.id) === "" && dropped(d.id) === "d1:late" && l.type === "model_prep" && l.step === "back" && /wasn't signed in here within a day/.test(l.text) && !C3.retry(d.id, l.turn), "…a turn with nothing else is dropped, said, and not to be tried again", { l, d: dropped(d.id) });
      ok(C3.send(d.id, { id: "d1", text: `${agent} long ago` }) === "started" && await ends(d.id, 2) && replies(d.id).includes("long ago"), "…the person can send it again", evs(d.id));
    }
  } finally { Date.now = clock; }
  C3.stopAll(); delete process.env.STUB_OUT; execFileSync("rm", ["-f", sign]);
});
await done();
