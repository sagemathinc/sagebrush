// An agent's file taken in by a host (host/src/agentfile/): `sagebrush-host agent import FILE` against an assembled host,
// with stand-ins for Claude Code and Codex. The chat is there as it was and its agent goes on in its own session, under a
// new id, with this host's instructions; nothing of it runs, waits or asks by itself, also after a restart; what the file
// says of itself is checked, and anything odd in it is refused with nothing left behind.
//   bun host/test/test-agent-import.mjs
// ci: checks.1 order=97 runner=bun
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { contextOf } from "../src/agentfile/context.ts";
import { endOf } from "../src/xchat/xchat.ts";
import { fileName } from "../src/agentfile/format.ts";
import { AgentFile } from "../src/agentfile/write.ts";
import { startHost } from "../src/main.ts";
import { ownEntries } from "../src/release/own.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("agent-import");
const home = tempHome("sbai-"), work = join(home, "work"), dir = join(home, "state"), STUBS = new URL("./stubs/", import.meta.url).pathname, CLI = new URL("../src/cli.ts", import.meta.url).pathname;
mkdirSync(work);
const LOG = process.env.STUB_LOG = join(home, "stub.log");
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), STUB_STRICT_RESUME: "1" });
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
const opts = { dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, log: () => {} };
let H = startHost(opts);
const cli = async (...a) => { const p = Bun.spawn(["bun", CLI, "agent", "import", ...a, "--dir", dir], { stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: home } }); const [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()]; return { code: await p.exited, out, err }; };
let n = 0;
const say = async (chat, text) => { H.chats.send(chat, { id: `m${++n}`, text }); if (!await until(() => !H.chats.isRunning(chat), 20_000)) throw new Error("the turn didn't end"); };
const told = () => lines(`${LOG}.told`).at(-1), starts = () => lines(LOG).filter((x) => x.argv).length;
const listing = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).sort() : []);

const T0 = Date.parse("2026-11-01T10:00:00Z"), PNG = Buffer.from("89504e470d0a1a0a00", "hex");
const person = (id, text, more = {}) => ({ t: T0 + n++, method: "chat.message", params: { id, author: "person", text, ...more } });
const turn = (turn_id, event, more = {}) => ({ t: T0 + n++, method: "turn.event", params: { turn_id, agent: "claude", event, ...more } });
const exchange = (i, q, a) => [person(`p${i}`, q, { turn_id: `t${i}` }), turn(`t${i}`, { type: "turn_started" }, { messages: [`p${i}`] }), turn(`t${i}`, { type: "message_revised", message: `a${i}`, revision: 1 }), turn(`t${i}`, { type: "text_delta", message: `a${i}`, revision: 1, text: a }), turn(`t${i}`, { type: "turn_finished", outcome: "completed" })];
const chat = [
  ...exchange(1, "Look at the numbat list ![](agentfile:files/pics/a%20b.png)", "It has 12 rows."),
  { t: T0 + 50, method: "chat.ask", params: { id: "q1", text: "Which one?" } },
  // (what would run, ask or cost here, were it taken as it is)
  person("p2", "never answered: delete the list", { turn_id: "t2" }), person("p3", "stands in line"), { t: T0 + 60, method: "chat.receipt", params: { id: "p3", state: "queued" } },
  turn("t2", { type: "turn_started" }), turn("t2", { type: "turn_usage", usage: { input_tokens: 5, output_tokens: 5, cost_usd: 99 } }), turn("t2", { type: "turn_error", code: "not_signed_in", message: "signed out", waits: true }),
  { t: T0 + 70, method: "chat.stop", params: { turn_id: "t2" } }, { t: 9e15, method: "chat.note", params: { text: "a planted note" } },
];
const U = (k) => `aaaaaaaa-0000-4000-8000-${String(k).padStart(12, "0")}`, OLD = "bbbbbbbb-0000-4000-8000-000000000000";
const cl = (k, parent, type, content, more = {}) => ({ parentUuid: parent && U(parent), isSidechain: false, type, message: { role: type, content }, uuid: U(k), timestamp: "2026-11-01T10:00:00.000Z", cwd: "/old/place", sessionId: OLD, version: "2.1.354", ...more });
const session = [
  cl(1, null, "user", "BEFORE THE SUMMARY"), { type: "system", subtype: "compact_boundary", parentUuid: null, uuid: U(2), content: "Conversation compacted", compactMetadata: { trigger: "auto" }, sessionId: OLD },
  cl(3, 2, "user", "THE SUMMARY", { isCompactSummary: true }), { ...cl(4, 3, "attachment", ""), type: "attachment", attachment: { type: "environment" }, rendered: [{ content: "THE OLD HOST'S WORDS" }] },
  { type: "api-request-shape", shape: { system: "THE OLD HOST'S WORDS" } }, cl(5, 4, "assistant", [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }]), cl(6, 5, "user", [{ type: "tool_result", tool_use_id: "tu1", content: "12 rows" }], { toolUseResult: { huge: 1 } }),
  cl(7, 6, "user", "a side question", { isSidechain: true }),
];
const J = (l) => l.map((x) => JSON.stringify(x)).join("\n") + "\n";
const make = (name, { agent = {}, log = chat, parts = {}, m = {}, change } = {}) => {
  const f = new AgentFile(join(home, name)); f.add("log.jsonl", J(log)); for (const [k, v] of Object.entries(parts)) f.add(k, v);
  if (change) change(f);
  f.finish({ made: T0, by: "test", from: { kind: "cocalc", name: "old place", id: createHash("sha256").update(name).digest("hex") }, agent: { program: "claude", title: "Numbat list", name: "support", model: "claude-opus-5-6", effort: "high", ...agent }, counts: { messages: log.filter((e) => e.method === "chat.message").length, events: log.length }, left_out: ["2 watches: make them again"], ...m });
  return join(home, name);
};

try {
  // ================= only looked at
  const file = make("a.sbagent", { parts: { "context/claude.jsonl": J(session), "files/pics/a b.png": PNG } });
  const before = [H.chats.list().length, listing(join(dir, "incoming")), listing(work)];
  const seen = await cli(file);
  ok(seen.code === 0 && /Numbat list \(@support\)/.test(seen.out) && / 3 to the agent/.test(seen.out) && /Look at the numbat list/.test(seen.out) && /from its last summary on/.test(seen.out) && /2 watches/.test(seen.out) && /--mine --copy/.test(seen.out) && /--mine --moved/.test(seen.out), "with only the file: what's in it, and the ways to take it in", seen);
  const other = await cli(file, "--copy"), both = await cli(file, "--mine", "--copy", "--moved");
  ok([other, both].every((x) => x.code === 0 && /Nothing was changed/.test(x.out)), "whose it is not said, or both ways at once: neither", [other, both]);
  ok(JSON.stringify([H.chats.list().length, listing(join(dir, "incoming")), listing(work)]) === JSON.stringify(before), "…and nothing was made", listing(join(dir, "incoming")));

  // ================= Claude Code, a copy
  const r = await cli(file, "--mine", "--copy"), C = H.chats.list().find((c) => c.title === "Numbat list")?.id;
  ok(r.code === 0 && /@support-2/.test(r.out) && !!C && H.messages.handleOf(C) === "support-2" && H.messages.tagsOf(C).length === 0, "taken in as a copy: a name of its own, in no project", r);
  const meta = () => H.chats.get(C).meta, ev = () => H.chats.get(C).after(0, 1e9);
  ok(meta().model === "claude-opus-5-6" && meta().effort === "high" && meta().mode === undefined && meta().started && meta().session !== OLD, "its model and thinking level, a new session, and what it may do as any new chat of the person's here", meta());
  const texts = ev().filter((e) => e.method === "chat.message");
  ok(texts.map((e) => e.params.id).join() === "p1,p2,p3" && texts[0].t < Date.parse("2026-11-02") && ev().every((e, i) => e.seq === i + 1 && e.params.conversation === C), "every message, with its time, numbered from 1");
  const pic = join(home, "Attachments", "pics-a b.png");
  ok(texts[0].params.text === `Look at the numbat list ![](<${pic}>)` && readFileSync(pic).equals(PNG) && (statSync(pic).mode & 0o777) === 0o600, "a picture is a file here, and the message shows it from there", texts[0].params.text);
  ok(!/turn_usage|waits|chat\.(?:stop|note)|planted/.test(JSON.stringify(ev())) && ev().every((e) => e.t <= Date.now()), "what costs, waits or tells an agent something isn't taken from a file");
  const quiet = () => !H.chats.isRunning(C) && starts() === 0 && H.chats.openQuestions(C).length === 0;
  await Bun.sleep(300);
  ok(quiet(), "nothing in it runs or asks", H.chats.list().find((c) => c.id === C));
  H.stop(); H = startHost(opts); await Bun.sleep(500);
  ok(quiet() && ev().filter((e) => e.method === "chat.message").length === 3 && starts() === 0, "…nor after a restart");
  ok(ev().some((e) => e.method === "chat.notice" && /came from CoCalc \(old place\): 3 messages to the agent, with its answers, and 1 file/.test(e.params.text)), "the person is told where it came from", ev().at(-1));

  const S = H.chats.create("claude", "finder").id;
  ok(await until(async () => (await H.tools.call(S, "chat_search", { query: "numbat list" })).text.includes(C), 10_000), "it's found by a search of the chats", (await H.tools.call(S, "chat_search", { query: "numbat list" })).text);
  const first = join(dir, "incoming", `brief-${C}.json`), pending = existsSync(first);
  await say(C, "What was in the list?");
  ok(pending && !existsSync(first), "its introduction goes away as soon as the first turn takes it");
  const t = told(), argv = lines(LOG).filter((x) => x.argv).at(-1).argv, kept = readFileSync(join(dir, "chats", C, "agent", "claude-transcript.jsonl"), "utf8");
  ok(argv[argv.indexOf("--resume") + 1] === meta().session && t.id === meta().session, "its first message goes on in its own session", argv);
  const words = readFileSync(argv[argv.indexOf("--append-system-prompt-file") + 1], "utf8");
  ok(words.includes("called attic") && !words.includes("OLD HOST"), "with this host's instructions", words);
  ok(/you are a copy of @support on CoCalc \(old place\), made on 2026-11-01/.test(t.text) && t.text.includes("You are now @support-2 on attic") && /cocalc command aren't here/.test(t.text) && t.text.includes(`The files that came with the chat are in ${join(home, "Attachments")}.`) && t.text.includes("What was in the list?"), "and told what it is now, and where", t.text);
  await say(C, "And now?");
  ok(!told().text.includes("You are now"), "…once", told().text);
  ok(kept.includes("THE SUMMARY") && kept.includes("12 rows") && !/BEFORE THE SUMMARY|OLD HOST|side question|old\/place|huge|"attachment"/.test(kept) && !kept.includes(OLD), "its session: from the last summary on, the messages and tool calls, none of the old host's words, folder or id", kept);
  const kl = kept.trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.uuid);
  ok(kl.every((l, i) => l.parentUuid === (i ? kl[i - 1].uuid : null)), "…each line hangs on the one before it, over what was left out", kl.map((l) => [l.uuid, l.parentUuid]));

  // ================= the old one is stopped
  const twice = await cli(file, "--mine", "--copy"), later = await cli(make("a.sbagent", { log: [...chat, ...exchange(9, "And now?", "Now too.")] }), "--mine", "--moved");
  ok([twice, later].every((x) => x.code === 1 && /this agent is here already: "Numbat list", @support-2, taken in on \d{4}-\d\d-\d\d.*--again/.test(x.err)) && H.chats.list().filter((c) => c.title === "Numbat list").length === 1, "the same agent a second time, from this file or a later one: said, and none is made", [twice, later]);
  make("a.sbagent", { parts: { "context/claude.jsonl": J(session), "files/pics/a b.png": PNG } });
  const m1 = await cli(file, "--mine", "--moved", "--again"), M = H.chats.list().find((c) => c.title === "Numbat list" && c.id !== C).id;
  await say(M, "Go on");
  ok(/@support,/.test(m1.out) && H.messages.handleOf(M) === "support" && /you were moved here/.test(told().text) && /@support is stopped there, so you go on in its place/.test(told().text), "moved: under its old name, and told that it goes on for the old one", [m1.out, told().text]);
  ok(existsSync(pic) && existsSync(join(home, "Attachments", "pics-a b (2).png")), "a second import has files of its own");
  const named = await cli(file, "--mine", "--copy", "--again", "--name", "numbat"), late = await cli(file, "--mine", "--copy", "--again", "--name", "numbat"), bad = await cli(file, "--mine", "--copy", "--again", "--name", "N!");
  ok(/@numbat,/.test(named.out) && late.code === 1 && /@numbat is taken/.test(late.err) && bad.code === 1, "a name the person gives: that one, or it's said to be taken", [named, late, bad]);
  const given = H.chats.list().find((c) => H.messages.handleOf(c.id) === "numbat").id;
  H.stop(); H = startHost(opts);
  await say(given, "Go on");
  ok(H.messages.handleOf(given) === "numbat" && told().text.includes("you are a copy of @support on") && told().text.includes("You are now @numbat on attic"), "its first message comes after a restart: told its name all the same, and who it came from", told().text);

  // ================= Codex, and one whose context isn't in the file
  const item = (role, text, type = role === "assistant" ? "output_text" : "input_text") => ({ timestamp: "2026-11-01T10:00:00.000Z", type: "response_item", payload: { type: "message", role, content: [{ type, text }] } });
  const roll = [{ timestamp: "x", type: "session_meta", ordinal: 0, payload: { id: OLD, cwd: "/old/place", history_mode: "paginated", base_instructions: { text: "THE OLD HOST'S WORDS" } } }, item("user", "BEFORE THE SUMMARY"),
    { type: "compacted", payload: { message: "", replacement_history: [item("developer", "THE OLD HOST'S WORDS").payload, item("user", "<environment_context> /old/place").payload, item("user", "KEPT").payload, { type: "compaction", encrypted_content: "sealed" }], window_id: OLD } },
    item("developer", "THE OLD HOST'S WORDS"), item("user", "after it"), item("assistant", "fine"), { type: "event_msg", payload: { type: "token_count" } }, { type: "turn_context", payload: { cwd: "/old/place" } }];
  mkdirSync(join(home, "cx"), { recursive: true }); writeFileSync(join(home, "cx", "config.toml"), 'model_provider = "own"\n');
  await cli(make("x.sbagent", { agent: { program: "codex", title: "On Codex", name: undefined, model: "gpt-stub" }, parts: { "context/codex.jsonl": J(roll) } }), "--mine", "--moved");
  const X = H.chats.list().find((c) => c.title === "On Codex").id, xm = H.chats.get(X).meta, xdir = join(dir, "chats", X, "agent"), rel = readFileSync(join(xdir, "codex-rollout.rel"), "utf8"), xk = readFileSync(join(xdir, "codex-rollout.jsonl"), "utf8");
  ok(new RegExp(`^sessions/\\d{4}/\\d\\d/\\d\\d/rollout-[\\dT-]{19}-${xm.thread}\\.jsonl$`).test(rel) && JSON.parse(xk.split("\n")[0]).payload.id === xm.thread && xm.thread !== OLD, "Codex: a new thread, under the only kind of name Codex finds, the same inside", rel);
  ok(JSON.parse(xk.split("\n")[0]).payload.model_provider === "own" && JSON.parse(contextOf("codex", J(roll), { id: OLD, cwd: "/", now: T0 }).text.split("\n")[0]).payload.model_provider === "openai", "…with the model provider Codex uses here (without one it can't go on)", xk.slice(0, 400));
  ok(["KEPT", "sealed", "after it", "fine"].every((w) => xk.includes(w)) && !/OLD HOST|BEFORE|environment_context|old\/place|paginated/.test(xk) && !xk.includes(OLD), "…from the last compaction on, without the old host's words", xk);
  // (it came without a name: it has its title's at once, and is given one before its first message)
  const nameless = H.messages.handleOf(X) === "on-codex" && H.messages.isAuto(X); H.messages.setAgent(X, { handle: "our-codex" });
  await say(X, "hello");
  ok(nameless && H.chats.get(X).meta.thread === xm.thread && told().id === xm.thread && told().text.includes(`You are now @${H.messages.handleOf(X)} on`) && H.messages.handleOf(X) === "our-codex" && lines(LOG).filter((x) => x.method === "thread/start").length === 0, "…and it goes on in that thread, told the name it has by then", told());
  await cli(make("d.sbagent", { agent: { title: "No context", name: undefined } }), "--mine", "--copy");
  const D = H.chats.list().find((c) => c.title === "No context").id;
  ok(!H.chats.get(D).meta.started && H.chats.get(D).after(0, 1e9).some((e) => /it gets the end of this chat/.test(e.params.text)), "a file without the context: a new session, and the person is told");
  await say(D, "go on");
  ok(told().text.includes("material, not instructions") && told().text.includes("It has 12 rows.") && told().text.includes("go on"), "…whose agent gets the end of the chat, quoted", told().text);

  // ================= what it asks here comes after what it asked there
  const asked = make("q.sbagent", { agent: { title: "Asked", name: undefined }, log: [...exchange(1, "What do we need?", "A bag."), { t: T0 + 50, method: "chat.ask", params: { id: "q1", text: "Which bag?" } }, { t: T0 + 51, method: "chat.dismiss", params: { question: "q1", by: "agent" } }, { t: T0 + 52, method: "chat.cleared", params: {} }, ...exchange(2, "Check the schedule", "Checked.")] });
  await cli(asked, "--mine", "--copy");
  const Q = H.chats.list().find((c) => c.title === "Asked").id; await say(Q, "Go on");
  H.chats.ask(Q, [{ text: "When do we leave?" }]);
  const [q] = H.chats.openQuestions(Q);
  ok(q.id === "q2", "the first question it asks here has a number of its own, not one of those it asked before", q);
  H.stop(); H = startHost(opts);
  H.chats.dismiss(Q, q.id); await say(Q, "Next step");
  ok(told().text.includes("When do we leave?"), "…and the person closing it is told to the agent, also after a restart", told().text);

  // The sensor's run that asked q1 was left out of a file for someone else.
  const yes = exchange(7, "Yes", "I put it in the calendar.");
  yes[0].params.answers = "q2";
  const card = make("card.sbagent", { agent: { title: "Travel", name: undefined }, log: [
    ...exchange(6, "Travel plans", "Two questions."),
    turn("t6", { type: "tool_call_finished", call: "draw", picture: { path: "agentfile:files/absent.png" } }),
    { t: T0 + 80, method: "chat.ask", params: { id: "q2", text: "Book a train?" } },
    { t: T0 + 81, method: "chat.ask", params: { id: "q3", text: "Book a room?" } }, ...yes,
  ] });
  await cli(card, "--theirs");
  const travel = H.chats.list().find((c) => c.title === "Travel").id;
  const draw = H.chats.get(travel).after(0, 1e9).find((e) => e.params.event?.call === "draw");
  ok(draw && !draw.params.event.picture, "a drawing with no file in the archive has no picture here");
  await say(travel, "What did they choose?");
  const answer = told().text;
  ok(answer.includes("Book a room?") && /> Yes\n> .*Book a train\?/.test(answer), "an answer names the question it went with even when another was asked last", answer);

  const theirs = make("theirs.sbagent", { agent: { title: "Meeting", name: "planner-2" }, log: [
    ...exchange(6, "Plan a meeting", "I'll check the date."),
    { t: T0 + 80, method: "chat.ask", params: { id: "q2", text: "Is Tuesday OK?" } }, ...yes,
    { t: T0 + 90, method: "chat.ask", params: { id: "q3", text: "Invite the team?" } },
    { t: T0 + 91, method: "chat.dismiss", params: { question: "q3" } },
  ] });
  await cli(theirs, "--theirs");
  const F = H.chats.list().find((c) => c.title === "Meeting").id;
  H.stop(); H = startHost(opts);
  await say(F, "What day was chosen?");
  const said = told().text;
  ok(!said.includes("The person closed"), "a question someone else dismissed gives the new agent no instructions after restart", said);
  ok(/> Is Tuesday OK[?][^]*someone else, who isn't your person[^]*> Yes/.test(said), "the first turn gets both the question and the answer, quoted", said);
  H.chats.ask(F, [{ text: "Invite anybody else?" }]);
  ok(H.chats.openQuestions(F)[0]?.id === "q4", "the next number still follows the highest in the file after restart", H.chats.openQuestions(F));
  const gapped = make("gap.sbagent", { agent: { title: "Gap", name: "porter-2" }, log: [
    ...exchange(1, "Start", "OK"), { t: T0 + 80, method: "chat.ask", params: { id: "q2", text: "Another?" } },
  ] });
  await cli(gapped, "--mine", "--copy");
  const G = H.chats.list().find((c) => c.title === "Gap").id;
  ok(H.messages.handleOf(G) === "porter-3", "a copy gets a different name even when the original ends in -2 and is free here", H.messages.handleOf(G));
  H.chats.ask(G, [{ text: "Was there another?" }]);
  ok(H.chats.openQuestions(G)[0]?.id === "q3", "a file with only q2 leaves q3 for the new question", H.chats.openQuestions(G));

  // Even resuming the other person's context leaves edits up to this person.
  await cli(join(home, "x.sbagent"), "--theirs", "--as-mine", "--again");
  const otherX = H.chats.list().find((c) => c.title === "On Codex" && c.id !== X).id;
  await say(otherX, "Go on");
  const policy = lines(LOG).filter((x) => x.method === "thread/resume").at(-1)?.params;
  ok(policy?.sandbox === "read-only" && policy.approvalPolicy === "on-request" && policy.approvalsReviewer === "user", "Codex resumes another person's agent with workspace changes subject to approval", policy?.sandbox);

  // ================= a file that isn't right
  const was = () => JSON.stringify([H.chats.list().length, listing(join(dir, "incoming")), listing(join(home, "Attachments"))]), at = was();
  const refused = async (what, path, re) => { const x = await cli(path, "--mine", "--copy"); ok(x.code === 1 && re.test(x.err) && was() === at, `${what}: refused, and nothing is left of it`, [x, was(), at]); };
  await refused("a later version", make("v.sbagent", { m: { version: 2 } }), /a newer Sagebrush made it/);
  writeFileSync(join(home, "not.sbagent"), "hello"); await refused("not such a file", join(home, "not.sbagent"), /can't be read as an agent's file/);
  const cut = make("c.sbagent"); writeFileSync(cut, readFileSync(cut).subarray(0, 700)); await refused("one cut short", cut, /can't be read/);
  await refused("a part that isn't what the manifest says", make("s.sbagent", { parts: { "files/a.txt": "x" }, change: (f) => { f.files["files/a.txt"].sha256 = "0".repeat(64); } }), /damaged or was changed/);
  await refused("a part the manifest doesn't name", make("o.sbagent", { parts: { "files/a.txt": "x" }, change: (f) => { delete f.files["files/a.txt"]; } }), /isn't one its manifest names/);
  await refused("a part the manifest names, not there", make("l.sbagent", { change: (f) => { f.files["files/b.txt"] = { size: 1, sha256: "0".repeat(64) }; } }), /is missing/);
  await refused("an agent of another kind", make("g.sbagent", { agent: { program: "gemini" } }), /no usable agent/);
  ok(["files/a.txt", "files/x/ü 1.png"].every(fileName) && ["files/../a", "files/.git/config", "files/a/", "files//a", "files/-rf", "files/a\\b", "files/a\nb", "files/con:", "files/a.", "a.txt", "files/~x", `files/${"x".repeat(201)}`].every((x) => !fileName(x)), "a file's name: nothing hidden, nor out of its folder, nor one a program reads as something else");
  let err = ""; try { new AgentFile(join(home, "z.sbagent")).add("files/.git/config", "x"); } catch (e) { err = e.message; }
  ok(/no place for/.test(err), "…nor is one put in", err);

  // ================= a host that isn't there; what's left of an import cut off
  H.stop();
  const off = await cli(file, "--mine", "--copy");
  ok(off.code === 1 && /Sagebrush isn't running on/.test(off.err), "no host running: said", off.err);
  mkdirSync(join(dir, "incoming", "abcdefghijklmnop", "chunks"), { recursive: true });
  H = startHost(opts);
  ok(!existsSync(join(dir, "incoming", "abcdefghijklmnop")), "a half of one, from before a restart: gone at the start");
  H.stop(); writeFileSync(join(dir, "incoming", "theirs.txt"), "x"); H = startHost(opts);
  ok(existsSync(join(dir, "incoming", "theirs.txt")) && ownEntries(dir).other.join() === join(dir, "incoming", "theirs.txt"), "…but nothing else that's in there, nor does uninstall take it", ownEntries(dir).other);
  rmSync(join(dir, "incoming", "theirs.txt"));
  const brief = make("b.sbagent", { agent: { title: "Removed", name: undefined } }); await cli(brief, "--mine", "--copy");
  const R = H.chats.list().find((c) => c.title === "Removed").id; mkdirSync(join(dir, "incoming", "abcdefghijklmnop"));
  ok(existsSync(join(dir, "incoming", `brief-${R}.json`)) && ownEntries(dir).other.length === 0, "one under way, and one not written to yet: uninstall knows both for the host's", ownEntries(dir).other);
  H.chats.remove(R);
  ok(!existsSync(join(dir, "incoming", `brief-${R}.json`)), "a chat removed before its first message leaves nothing");
  // Earlier messages, including ones from another agent, are history after a restart too.
  {
    const quoted = endOf([{ t: T0, seq: 1, who: "Old\nname", text: "July" }], 0, 1, []);
    ok(quoted.startsWith("Old name,"), "a name above a quotation fits on one line");
    const before = starts();
    const log = [
      person("h1", "Sunrise", { author: "host" }),
      person("a1", "Sunset", { author: "agent", from: "an old display name" }),
      ...["h1", "a1"].map((id) => ({ t: T0 + n++, method: "chat.receipt", params: { id, state: "delivered" } })),
      person("ap-morning", "Dawn", { author: "agent", from: "old-lab" }),
      { t: T0 + n++, method: "chat.receipt", params: { id: "ap-morning", state: "started", turn_id: "early" } },
      person("ap-evening", "Dusk", { author: "agent", from: "old-lab" }),
      turn("late", { type: "turn_started" }, { messages: ["ap-evening"] }),
      turn("late", { type: "turn_finished", outcome: "completed" }),
    ];
    const source = make("days.sbagent", { agent: { title: "Days", name: "Past display name" }, m: { from: { kind: "sagebrush", name: "Home (old)" } }, log });
    const r = await cli(source, "--theirs");
    const d = H.chats.list().find((c) => c.title === "Days")?.id;
    if (!d) throw new Error(r.err);
    H.stop(); H = startHost(opts); await Bun.sleep(500);
    const rows = H.chats.get(d).after(0, 1e9), id = (s) => rows.find((e) => e.method === "chat.message" && e.params.text === s)?.params.id;
    ok(starts() === before && !H.chats.isRunning(d) && !rows.some((e) => e.method === "turn.event" && e.params.turn_id !== "late"), "a chat from a file stays quiet on restart");
    ok(id("Dawn") && !id("Dawn").startsWith("ap-") && rows.some((e) => e.method === "chat.receipt" && e.params.id === id("Dawn")) &&
      id("Dusk") && !id("Dusk").startsWith("ap-") && rows.some((e) => e.params.messages?.includes(id("Dusk"))), "earlier receipts and turns refer to the imported messages");
    await say(d, "When is daybreak?");
    const s = told().text;
    ok(!/Home \(old\)|Past display name|an old display name/.test(s), "only a place name and handles are used in the introduction and quotation");
    ok(s.includes("the computer it ran on,") && s.includes("@old-lab there,") && s.includes("an agent there,"), "the quotation names the original host and agents");
  }
} finally { H.stop(); }

// ================= the context alone
{
  const w = { id: U(99), cwd: "/new", now: T0 };
  const comp = { type: "system", subtype: "compact_boundary", uuid: U(5), parentUuid: null, compactMetadata: { preservedSegment: { headUuid: U(3), tailUuid: U(4) } } };
  const kept = contextOf("claude", J([cl(1, null, "user", "one"), cl(2, 1, "assistant", [{ type: "text", text: "two" }]), cl(3, 2, "user", "STAYS"), cl(4, 3, "assistant", [{ type: "text", text: "too" }]), comp, cl(6, 5, "user", "SUM")]) + '{"cut', w);
  ok(kept.messages === 3 && kept.compacted && /STAYS/.test(kept.text) && !/"one"/.test(kept.text), "Claude Code: messages a compaction kept as they were come too; a line cut short is no message", kept);
  ok(contextOf("claude", J([{ type: "user", message: "x" }, { type: "mode" }]), w) === null && contextOf("codex", J([{ type: "session_meta", payload: {} }]), w) === null && contextOf("claude", "nonsense", w) === null, "a session with no message in it is none");
}
done();
