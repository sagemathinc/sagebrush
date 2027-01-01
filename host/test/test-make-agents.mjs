// Agents made from a list (host/src/agents/make-agents.ts): `sagebrush-host agent new` and `agent list` against an
// assembled host, with stand-ins for Claude Code and Codex.
//   bun host/test/test-make-agents.mjs
// ci: checks.1 order=106 runner=bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentsOf, numbers, openMakeAgents } from "../src/agents/make-agents.ts";
import { startHost } from "../src/main.ts";
import { checkAgents } from "../src/release/ask.ts";
import { openWord } from "../src/xchat/word.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("make-agents");
const home = tempHome("sbma-"), work = join(home, "work"), dir = join(home, "state"), STUBS = new URL("./stubs/", import.meta.url).pathname, CLI = new URL("../src/cli.ts", import.meta.url).pathname;
for (const d of [work, join(home, "p7"), join(home, "p8"), join(home, "briefs"), dir]) mkdirSync(d, { recursive: true });
process.env.STUB_LOG = join(home, "stub.log");
Object.assign(process.env, { CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx") });
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ v: 1, data: { accounts: ["claude-7", "claude-8"].map((id) => ({ id, agent: "claude", configDir: join(home, id) })) } }), { mode: 0o600 });
const opts = { dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, log: () => {} };
let H = startHost(opts);
const cli = async (...a) => { const p = Bun.spawn(["bun", CLI, "agent", ...a, "--dir", dir], { cwd: home, stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: home } }); const [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()]; return { code: await p.exited, out, err }; };
const count = () => H.chats.list().length, chatOf = (name) => H.messages.directory().find((x) => x.handle === name)?.conversation;
const sent = (c) => H.chats.get(c).after(0, 1e9).filter((e) => e.method === "chat.message");
const file = (name, x) => { const f = join(home, name); writeFileSync(f, typeof x === "string" ? x : JSON.stringify(x)); return f; };

try {
  // ================= the list's form
  ok(JSON.stringify([numbers("7-10"), numbers("7,8,12"), numbers("1-2, 9"), numbers(3), numbers([4, 5])]) === "[[7,8,9,10],[7,8,12],[1,2,9],[3],[4,5]]", "numbers: 7-10, 7,8,12, and both");
  ok(["", "x", "9-7", "1-", "1-99999", [], null, "1.5", -1].every((x) => { try { numbers(x); return false; } catch { return true; } }), "…anything else is refused");
  const l = agentsOf([{ name: "Tst{n}", n: "7-8", title: "Tests {n}", folder: "~/p{n}", account: "claude-{n}", tags: ["g{n}"], first: "You are {n} of {n}." }, { name: "lone", first: "a {n} stays" }]);
  ok(!l.wrong.length && JSON.stringify(l.agents[1]) === JSON.stringify({ name: "tst8", title: "Tests 8", folder: "~/p8", account: "claude-8", tags: ["g8"], first: "You are 8 of 8." }) && l.agents[2].first === "a {n} stays", "{n} is replaced in every text of an entry with numbers, and in no other", l);
  const wrong = (x) => agentsOf(x).wrong.join("; ");
  ok([[{ name: "same", n: "1-2" }], [{ name: "abc" }, { name: "@ABC" }], [{ name: "a b" }], [{}], [{ name: "abc", on: "gpt" }], [{ name: "abc", tags: "x" }], [{ name: "abc", tags: ["No"] }], [{ name: "abc", first: " " }], [{ name: "abc", first: "x".repeat(64_001) }], [{ name: "abc", model: "gpt-5" }], [{ name: "abc", effort: "a b" }], [{ name: "abc", title: 3 }], [3], [], {}].every((x) => wrong(x)), "what won't do is said");
  ok(/no field api_key/.test(wrong([{ name: "abc", api_key: "hush-hush" }])) && !/hush/.test(wrong([{ name: "abc", api_key: "hush-hush" }])), "a field there isn't is refused, without what's in it");

  // ================= one, and none on a dry run
  const dry = await cli("new", "solo", "--on", "codex", "--tags", "maths,home", "--dry-run");
  ok(dry.code === 0 && /@solo  would be made/.test(dry.out) && /Nothing was changed/.test(dry.out) && count() === 0, "--dry-run says what it would do and makes nothing", dry);
  const one = await cli("new", "solo", "--on", "codex", "--title", "Solo work", "--tags", "maths,home", "--effort", "high", "--folder", "p7"), S = chatOf("solo"), sm = S && H.chats.get(S).meta;
  ok(one.code === 0 && /@solo  made /.test(one.out) && sm?.agent === "codex" && sm.title === "Solo work" && sm.effort === "high" && sm.folder === join(home, "p7") && H.messages.tagsOf(S).join() === "maths,home" && !H.messages.isAuto(S), "one agent: its program, title, folder, thinking level, projects and name", [one, sm]);
  ok(/told to keep to one/.test(one.out) && !/told to keep/.test((await cli("new", "solo", "--dry-run")).out), "…what a folder does is said", one);
  ok(sent(S).length === 0 && !H.chats.isRunning(S), "…idle: it had no first message");
  const again = await cli("new", "solo");
  ok(again.code === 0 && /@solo  there already: left alone/.test(again.out) && count() === 1 && H.chats.get(S).meta.title === "Solo work", "the same name again: said, and nothing changed", again);

  // ================= on an open model
  const none = await cli("new", "opal", "--on", "open", "--model", "acme/one"), bare = await cli("new", "opal", "--on", "open"), more = await cli("new", "opal", "--on", "open", "--model", "acme/one", "--account", "claude-7", "--folder", "p7");
  ok([none, bare, more].every((r) => r.code === 1) && /no open model here is called so\. There's none yet/.test(none.err) && /opal: model: which of this computer's open models/.test(bare.err) && /account: an open model has none/.test(more.err) && /folder: an open model has none/.test(more.err) && count() === 1, "an open model: one this computer has, and neither a sign-in nor a folder; else nothing is made", [none, bare, more]);
  const om = (model, base) => H.models.add(base ? { provider: "endpoint", model, base } : { provider: "openrouter", model, key: `sk-or-v1-${"b2".repeat(20)}` }).id, one1 = om("acme/one"), two = om("acme/two"), twoB = om("acme/two", "http://127.0.0.1:9/v1");
  const both = await cli("new", "opal", "--on", "open", "--model", "acme/two"), odd1 = await cli("new", "opal", "--on", "open", "--model", "acme/three");
  ok(both.code === 1 && both.err.includes(two) && both.err.includes(twoB) && odd1.code === 1 && /There are: acme\/one, acme\/two/.test(odd1.err) && !/sk-or/.test(both.err + odd1.err) && count() === 1, "…two of one name: told apart by their ids; none of that name: which there are", [both, odd1]);
  const opal = await cli("new", "opal", "--on", "open", "--model", "acme/one"), byId = await cli("new", "opal2", "--on", "open", "--model", twoB), O = H.chats.get(chatOf("opal")).meta;
  ok(opal.code === 0 && O.agent === "open" && O.model === one1 && byId.code === 0 && H.chats.get(chatOf("opal2")).meta.model === twoB && /@opal +idle +an open model, acme\/one/.test((await cli("list")).out), "…made on it, by its name or its id, and listed so", [opal, byId, O, (await cli("list")).out]);
  for (const n of ["opal", "opal2"]) H.chats.remove(chatOf(n));

  // ================= four by number, each with its words, spaced
  file("briefs/b7.md", "Brief seven for {n}."); file("briefs/b8.md", "Brief eight.");
  const F = file("list.json", [{ name: "solo", first_text: "not for one that's there" }, { name: "tests{n}", n: "7-8", model: "opus", folder: "~/p{n}", account: "claude-{n}", tags: "suites", first: "briefs/b{n}.md" }]);
  const t0 = Date.now(), many = await cli("new", "--from", F), took = Date.now() - t0;
  const [A, B] = [chatOf("tests7"), chatOf("tests8")];
  ok(many.code === 0 && A && B && count() === 3 && /@solo  there already: left alone: it has had no message yet, and wasn't sent this one/.test(many.out) && /@tests7  made, at work/.test(many.out) && sent(S).length === 0, "a list: those that aren't there are made", many);
  ok(sent(A)[0]?.params.text === "Brief seven for 7." && sent(B)[0]?.params.text === "Brief eight." && sent(A).length === 1, "each with its own first message, from its own file", sent(A));
  ok(took >= 3000 && sent(B)[0].t - sent(A)[0].t >= 2900, "the first messages are some seconds apart", [took, sent(B)[0]?.t - sent(A)[0]?.t]);
  ok(sent(A)[0].params.by?.kind === "cli" && sent(A)[0].params.author === "person", "the first message is the command line's", sent(A)[0].params);
  await until(() => !H.chats.isRunning(A) && !H.chats.isRunning(B), 20_000);
  const word = openWord({ get: (c) => H.chats.get(c), title: () => "", may: () => true }).look(`message:${A}/first-tests7`, [S]);
  ok(/a program sent it/.test(word.no), "…and can't be passed on as the person's own", word);
  ok(/^claude-/.test(H.chats.get(A).meta.model) === true && H.chats.get(A).meta.folder === join(home, "p7"), "its model is kept by its exact name, and its folder is there", H.chats.get(A).meta);
  const ran = readFileSync(process.env.STUB_LOG, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.argv?.includes("-p")).map((x) => x.env.CLAUDE_CONFIG_DIR);
  ok(ran.join() === [join(home, "claude-7"), join(home, "claude-8")].join(), "each ran on the sign-in it was given", ran);
  const rerun = await cli("new", "--from", F);
  ok(rerun.code === 0 && (rerun.out.match(/there already/g) ?? []).length === 3 && count() === 3 && sent(A).length === 1, "the whole list again: nobody made, nothing sent", rerun);
  H.messages.setAgent(B, { handle: "checks" });
  const renamed = await cli("new", "tests8", "--first-text", "again");
  ok(/there already: left alone: it's called @checks now/.test(renamed.out) && count() === 3 && H.messages.handleOf(B) === "checks" && sent(B).length === 1, "one the person gave another name keeps it", renamed);

  // ================= nothing is made of a list with something wrong in it
  const n0 = count(), key = `sk-or-v1-${"a1".repeat(20)}`;
  for (const [what, x, re] of [
    ["a folder that isn't there", { name: "bad1", folder: "~/nowhere" }, /bad1: folder: there is no folder/], ["a sign-in that isn't there", { name: "bad1", account: "claude-99" }, /bad1: account: there's no Claude Code sign-in/],
    ["another program's model", { name: "bad1", model: "gpt-5" }, /bad1: model: one of/], ["a key in the first message", { name: "bad1", first_text: `use ${key}` }, /bad1: first: what looks like a key/], ["a key in the title", { name: "bad1", title: key }, /what looks like a key/],
    ["a field there isn't", { name: "bad1", key }, /entry 2: there's no field key/], ["a name that won't do", { name: "No Good" }, /the name: 3 to 40/],
  ]) { const r = await cli("new", "--from", file("bad.json", [{ name: "fine", first_text: "go" }, x])); ok(r.code === 1 && re.test(r.err) && !`${r.out}${r.err}`.includes(key) && count() === n0, `${what}: said, and not even the good one is made`, r); }
  const odd = [await cli("new"), await cli("new", "a", "b"), await cli("new", "abc", "--key", "x"), await cli("new", "--from", F, "--on", "codex"), await cli("new", "abc", "--first", "none.md"), await cli("new", "--from", file("x.json", `{"a": "${key}"`)), await cli("list", "more")];
  ok(odd.every((r) => r.code === 1 && !r.err.includes(key)) && count() === n0, "a command that's written wrong: said, nothing made", odd);
  const R = H.chats.create("claude", "gone one").id; H.messages.setAgent(R, { handle: "goner", tags: ["suites"] }); H.messages.setAgent(R, { handle: "stayer" });
  const had = await cli("new", "goner", "--tags", "suites");
  ok(had.code === 1 && /@goner  not made.*another agent's name here/.test(had.out), "a name another agent of that project had isn't given again", had);

  // ================= cut off half way
  const half = H.chats.create("claude", "half1", "new-half1").id, unsent = H.chats.create("claude", "half2", "new-half2").id;
  H.messages.setAgent(unsent, { handle: "half2" });
  const rest = [{ name: "half{n}", n: "1-2", tags: ["suites"], first_text: "Begin {n}." }], n1 = count();
  const fin = await cli("new", "--from", file("half.json", rest));
  ok(fin.code === 0 && /@half1  finished/.test(fin.out) && /@half2  there already.*no message yet/.test(fin.out) && count() === n1 && H.messages.handleOf(half) === "half1" && sent(half)[0]?.params.text === "Begin 1." && sent(unsent).length === 0, "one that a stop left without its name is finished, not made twice; one with its name is left alone", [fin, count(), n1]);
  await until(() => !H.chats.isRunning(half) && !H.chats.isRunning(unsent), 20_000);

  // ================= the list of them
  const list = await cli("list"), j = JSON.parse((await cli("list", "--json")).out);
  ok(list.code === 0 && /^NAME +STATE +RUNS ON/.test(list.out) && /@solo +idle +Codex +maths,home +Solo work/.test(list.out) && j.length === count() && j.find((x) => x.name === "solo").folder === join(home, "p7"), "agent list: name, state, program, projects, title; --json for a program", list);
  H.stop(); H = startHost(opts); await until(() => existsSync(join(dir, "state", "admin.json")), 5000);
  const after = await cli("new", "--from", F, "--dry-run");
  ok((after.out.match(/there already/g) ?? []).length === 3, "after a restart the list is still known to be made", after);
  H.stop();
  const down = await cli("list");
  ok(down.code === 1 && /Sagebrush isn't running on/.test(down.err), "no host: said", down);

  // ================= the host stops, or a chat fails, in between
  const chats = new Map(), names = new Map(), log = [];
  const M = openMakeAgents({ gapMs: 60_000, accounts: { mayBegin() {}, beginOn() {} }, messages: { directory: () => [...names].map(([conversation, handle]) => ({ conversation, handle })), handleOf: (c) => names.get(c), isAuto: () => false, handleFree: () => true, setAgent: (c, { handle }) => (names.set(c, handle), { ok: true }) },
    chats: { ids: () => [...chats.keys()], get: (c) => chats.get(c), list: () => [], paused: null, refuses: false, folders: null, set() {}, create: (agent, title, key) => { if (title === "full") throw new Error("no room"); const id = `c${chats.size}`; chats.set(id, { meta: { key }, after: () => [] }); return { id }; }, send: (c, m) => log.push(m.id) } });
  const going = M.make([{ name: "full", first: "x" }, { name: "one", first: "x" }, { name: "idle" }, { name: "two", first: "x" }]);
  await until(() => log.length === 1, 2000); await Bun.sleep(50); M.stop();
  const end = await going;
  ok(end.agents.map((a) => a.did).join() === "failed,made,made,failed" && /no room/.test(end.agents[0].why) && /stopping/.test(end.agents[3].why) && log.join() === "first-one" && !names.has("c2"), "one that fails doesn't keep the others; a host that stops makes no more, and says so", end);
  ok([{ ok: true, agents: [{ name: "x", did: "burnt" }] }, { ok: true, list: [{ state: "?" }] }, { ok: true, agents: 3 }].every((x) => { try { checkAgents(x); return false; } catch { return true; } }) && checkAgents({ ok: true, agents: [{ name: "x\u001b[31m", did: "made" }] }).agents[0].name.indexOf("\u001b") < 0, "the command line takes no odd answer, and no control character of one");
} finally { try { H.stop(); } catch {} }
done();
