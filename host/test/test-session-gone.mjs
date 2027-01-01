// A chat whose agent's program no longer has its session: Claude Code removes transcripts that nobody wrote in for 30
// days, and a record can be gone any other way. The chat goes on in a new session, which is given the end of the chat and
// the message, once; the chat says so in one line. Whole hosts, with stand-ins for the programs (host/test/stubs), which
// refuse a session they have no record of as the real ones do.
//   bun host/test/test-session-gone.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("session-gone");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, CLAUDE = join(home, "claude"), CODEX = join(home, "codex");
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_STRICT_RESUME: "1", CODEX_HOME: CODEX, CLAUDE_CONFIG_DIR: CLAUDE });
const start = (dir) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const log = (H, c) => H.chats.get(c).after(0, 100_000), ends = (H, c) => log(H, c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const notices = (H, c) => log(H, c).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
const say = async (H, c, text) => { const k = ends(H, c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(H, c).length > k && !H.chats.isRunning(c), 15_000); return ends(H, c).at(-1); };
/** What the programs were given, in order. */
const told = () => { try { return readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text); } catch { return []; } };
const runs = () => readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").flatMap((l) => { const x = JSON.parse(l); return x.argv?.includes("--input-format") ? [x.argv] : []; });
const files = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => join(d, f)) : []);
/** What the program has of its sessions goes, and (`all`) the host's own copy too. */
const lose = (dir, c, all = true) => { for (const f of [...files(join(CLAUDE, "projects")), ...files(join(CODEX, "sessions"))]) rmSync(f); if (all) rmSync(join(home, dir, "chats", c, "agent"), { recursive: true, force: true }); };
const count = (s, x) => s.split(x).length - 1;

for (const kind of ["claude", "codex"]) await part(`${kind}: its session is gone`, async () => {
  const d = `a-${kind}`;
  let H = start(d);
  const { id: c } = H.chats.create(kind, "The greenhouse");
  await say(H, c, "the tomatoes are in bed four"); await say(H, c, "and the beans in bed two");
  H.stop(); lose(d, c, false); H = start(d);
  ok((await say(H, c, "still there?")).outcome === "completed" && !notices(H, c).length && !/tomatoes/.test(told().at(-1)), "the host has its copy: it goes on as it was, and nothing is said", [ends(H, c).at(-1), notices(H, c), told().at(-1)]);
  H.stop(); lose(d, c); H = start(d);
  const e = await say(H, c, "where are the beans?"), t = told().at(-1);
  ok(e.outcome === "completed", "no copy either: the message is answered", e);
  ok(notices(H, c).length === 1 && /new session/.test(notices(H, c)[0]), "…the chat says so, in one line", notices(H, c));
  ok(/tomatoes are in bed four/.test(t) && /beans in bed two/.test(t), "…its agent is given the end of the chat", t);
  ok(count(t, "where are the beans?") === 1 && t.indexOf("where are the beans?") > t.indexOf("bed two"), "…and the message after that, once", t);
  await say(H, c, "thanks");
  ok(!/tomatoes/.test(told().at(-1)) && notices(H, c).length === 1, "…the next one goes to that session as it is", told().at(-1));
  H.stop(); lose(d, c); H = start(d);
  ok((await say(H, c, "and once more")).outcome === "completed" && notices(H, c).length === 2, "gone again, later: the same again", notices(H, c));
  H.stop();
});
const env = async (e, f) => { Object.assign(process.env, e); try { return await f(); } finally { for (const k of Object.keys(e)) delete process.env[k]; } };
const got = (x) => told().filter((t) => t.includes(x)).length, session = (H, c) => H.chats.get(c).meta.session;
/** Two messages said, and the host stopped. */
const begun = async (d) => { const H = start(d), { id: c } = H.chats.create("claude", "The greenhouse"); await say(H, c, "the tomatoes are in bed four"); await say(H, c, "and the beans in bed two"); const its = session(H, c); H.stop(); return { c, its }; };

await part("Claude Code goes on by itself in the new session", async () => {
  const { c, its } = await begun("own"), H = start("own"), before = told().length;
  await env({ STUB_NO_SESSION: its }, async () => {
    H.chats.send(c, { id: `p${++n}`, text: "where are the leeks?, then comeback" }); await until(() => ends(H, c).length === 4 && !H.chats.isRunning(c), 15_000);
    const mine = log(H, c).findLast((e) => e.method === "chat.message").params, words = log(H, c).filter((e) => e.params.turn_id === mine.turn_id && e.params.event?.type === "text_delta").map((e) => e.params.event.text);
    ok(mine.own === true && words.at(-1) === "the build is over" && ends(H, c).at(-1).outcome === "completed", "its own reply is a turn", [mine, words]);
    ok(told().length === before + 1 && notices(H, c).length === 1, "…for which nothing is sent, neither the message again nor the end of the chat", [told().slice(before).map((x) => x.slice(-80)), notices(H, c)]);
    ok((await say(H, c, "thanks")).outcome === "completed" && !/bed two/.test(told().at(-1)) && notices(H, c).length === 1, "…and the next message goes to that session as it is", told().at(-1));
  });
  H.stop();
});

for (const quiet of ["", "1"]) await part(`Claude Code refuses a session whose file is there${quiet && ", by its error output alone"}`, async () => {
  const d = `b${quiet}`, { c, its } = await begun(d), H = start(d);
  await env({ STUB_NO_SESSION: its, ...(quiet ? { STUB_NO_SESSION_QUIET: "1" } : {}) }, async () => {
    const e = await say(H, c, "where are the leeks?"), t = told().at(-1);
    ok(e.outcome === "completed" && ends(H, c).length === 3 && got("where are the leeks?") === 1, "the message is answered, in the same turn", [ends(H, c).length, got("where are the leeks?"), told().map((x) => x.slice(-60))]);
    ok(!log(H, c).some((x) => x.params.event?.type === "turn_error") && notices(H, c).length === 1, "…with one line and no error", log(H, c).slice(-8));
    ok(/beans in bed two/.test(t) && count(t, "where are the leeks?") === 1 && session(H, c) !== its, "…in a new session, given the end of the chat", t);
    const aside = readdirSync(join(home, d, "chats", c, "agent")).filter((x) => x.startsWith("lost-"));
    ok(aside.length === 1 && existsSync(join(home, d, "chats", c, "agent", aside[0], "claude-transcript.jsonl")), "…the host's copy of the old one is put aside, not removed", [aside, aside.map((x) => readdirSync(join(home, d, "chats", c, "agent", x))), readdirSync(join(home, d, "chats", c, "agent"))]);
    ok((await say(H, c, "thanks")).outcome === "completed" && !/bed two/.test(told().at(-1)), "…and the next one goes on in it", told().at(-1));
    // (something else in that folder isn't the host's to remove)
    mkdirSync(join(home, d, "chats", c, "agent", "lost-and-found"), { recursive: true });
    ok(await H.chats.clear(c) && String(readdirSync(join(home, d, "chats", c, "agent")).filter((x) => x.startsWith("lost-"))) === "lost-and-found", "Clear: the copy put aside goes too", readdirSync(join(home, d, "chats", c, "agent")));
  });
  H.stop();
});

await part("no folder of transcripts at all", async () => {
  const { c } = await begun("c");
  lose("c", c); rmSync(join(CLAUDE, "projects"), { recursive: true, force: true });
  const H = start("c"), n0 = runs().length, e = await say(H, c, "where are the leeks?");
  ok(e.outcome === "completed" && notices(H, c).length === 1 && /beans in bed two/.test(told().at(-1)), "the message is answered, in a new session given the end of the chat", [e, notices(H, c), told().at(-1)]);
  ok(runs().length === n0 + 1 && !runs().at(-1).includes("--resume"), "…at the first try", runs().slice(n0));
  H.stop();
});

await part("a command is the first thing after it", async () => {
  const { c } = await begun("d");
  lose("d", c);
  const H = start("d"), k = ends(H, c).length;
  H.chats.send(c, { id: `p${++n}`, text: "/cost", command: true }); await until(() => ends(H, c).length > k && !H.chats.isRunning(c), 15_000);
  ok(told().at(-1) === "/cost" && notices(H, c).length === 1, "it goes as it is, and the chat says what happened", told().at(-1));
  await say(H, c, "where are the leeks?");
  ok(/beans in bed two/.test(told().at(-1)) && notices(H, c).length === 1, "…the message after it comes with the end of the chat", told().at(-1));
  H.stop();
});

/** The host is killed: what it has on the disk at that moment, in a folder of its own, is what the next one finds. */
const THINKS = "30000";
const killed = (H, d, to, change) => { cpSync(join(home, d), join(home, to), { recursive: true }); change?.(join(home, to)); H.stop(); return start(to); };
await part("the host is killed meanwhile", async () => {
  let { c } = await begun("e"), H = start("e"), H2;
  await H.stop(); lose("e", c); H = start("e");
  await env({ STUB_INIT_DELAY_MS: "4000" }, async () => { H.chats.send(c, { id: `p${++n}`, text: "where are the leeks?" }); await until(() => notices(H, c).length === 1, 15_000); H2 = killed(H, "e", "e2"); });
  await until(() => ends(H2, c).at(-1)?.outcome === "completed" && !H2.chats.isRunning(c), 15_000);
  ok(got("where are the leeks?") === 1 && /beans in bed two/.test(told().at(-1)) && notices(H2, c).length === 1, "before the new session had the message: it's given it, once, with the end of the chat; said once", [told(), notices(H2, c)]);
  H2.stop();
  const b = await begun("f"); c = b.c; H = start("f");
  await env({ STUB_NO_SESSION: b.its, STUB_THINK_MS: THINKS }, async () => {
    H.chats.send(c, { id: `p${++n}`, text: "where are the radishes?" }); await until(() => session(H, c) !== b.its && told().at(-1).includes("where are the radishes?"), 15_000);
    H2 = killed(H, "f", "f2");
  });
  await sleep(500); await until(() => !H2.chats.isRunning(c), 15_000);
  const had = got("where are the radishes?");
  await say(H2, c, "and the onions?");
  ok(had === 1 && got("where are the radishes?") === 1 && notices(H2, c).length === 1, "after the new session had it, and before it did anything: it isn't given again", [had, told().slice(-3)]);
  ok(!/bed two/.test(told().at(-1)), "…nor is the end of the chat", told().at(-1));
  H2.stop();
});

await part("the host is killed before it noted that the new session began, and works in another folder after that", async () => {
  const { c, its } = await begun("g"); let H = start("g"), H2;
  await env({ STUB_NO_SESSION: its, STUB_THINK_MS: THINKS }, async () => {
    H.chats.send(c, { id: `p${++n}`, text: "where are the leeks?" }); await until(() => session(H, c) !== its && told().at(-1).includes("where are the leeks?"), 15_000);
    H2 = killed(H, "g", "g2", (d) => { const f = join(d, "chats", c, "meta.json"), m = JSON.parse(readFileSync(f, "utf8")); writeFileSync(f, JSON.stringify({ ...m, data: { ...m.data, started: false } })); });
  });
  await until(() => !H2.chats.isRunning(c), 15_000);
  const now = session(H2, c);
  await say(H2, c, "and the onions?");
  ok(session(H2, c) === now && notices(H2, c).length === 1 && got("where are the leeks?") === 1 && !/bed two/.test(told().at(-1)), "it goes on with that session, with nothing given again", [now, session(H2, c), notices(H2, c), told().slice(-2)]);
  H2.stop();
});

for (const [kind, late] of [["claude", ""], ["claude", "500"], ["codex", ""]]) await part(`${kind}: more is written before the program has said that the session is gone${late && ", late"}`, async () => {
  const d = `i-${kind}${late}`; let H = start(d);
  const { id: c } = H.chats.create(kind, "Garden"), { id: other } = H.chats.create("claude", "Shed");
  [c, other].forEach((x, i) => H.messages.setAgent(x, { handle: ["garden", "shed"][i], tags: ["t"] }));
  await say(H, c, "earlier words"); const its = session(H, c); H.stop();
  if (kind === "codex") lose(d, c);
  const send = (text, steer = false) => { H.chats.send(c, { id: `p${++n}`, text, steer }); return `p${n}`; }, from = told().length, times = (x) => count(told().slice(from).join(" "), x);
  await env({ STUB_THINK_MS: "1000", ...(kind === "claude" ? { STUB_NO_SESSION: its, ...(late ? { STUB_NO_SESSION_MS: late } : {}) } : { STUB_INIT_DELAY_MS: "400" }) }, async () => {
    H = start(d);
    send("the first one"); send("the second, put in", true); send("the third, which waits"); const back = send("the fourth, taken back"); H.messages.send(other, "garden", "the fifth, another agent's");
    await until(() => told().length > from, 10_000, 5);
    const took = H.chats.withdraw(c, back);
    await until(() => times("the third, which waits") && times("the fifth, another agent's") && !H.chats.isRunning(c), 20_000);
    ok(/earlier words/.test(told()[from]) && ["the first one", "the second, put in", "the third, which waits", "the fifth, another agent's"].every((x) => times(x) === 1), "each goes to the new session once: none is in the end of the chat too", told().slice(from));
    ok(took === "withdrawn" && times("the fourth, taken back") === 0, "…and one taken back while it waits, never", [took, times("the fourth, taken back")]);
  });
  H.stop();
});

await part("another agent's message goes to the new session with the turn, and the person stops that before it's shown", async () => {
  let H = start("stop"); const { id: c } = H.chats.create("claude", "Garden"), { id: other } = H.chats.create("claude", "Shed"), from = told().length;
  [c, other].forEach((x, i) => H.messages.setAgent(x, { handle: ["plot", "hut"][i], tags: ["t"] }));
  await say(H, c, "earlier words"); const its = session(H, c); H.stop();
  await env({ STUB_THINK_MS: "3000", STUB_NO_SESSION: its, STUB_NO_SESSION_MS: "500" }, async () => {
    H = start("stop"); H.chats.send(c, { id: `p${++n}`, text: "go on" }); H.messages.send(other, "plot", "by the way", undefined, undefined, undefined, { priority: "urgent" });
    await until(() => told().slice(from).some((x) => x.includes("by the way")), 10_000, 5);
    H.chats.interrupt(c); await until(() => !H.chats.isRunning(c), 15_000);
  });
  const m = log(H, c).find((e) => e.method === "chat.message" && e.params.author === "agent").params.id, s = log(H, c).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(m)).map((e) => e.params.state).join();
  ok(session(H, c) !== its && s.endsWith("delivered,read"), "the new session's record has it: read, not dropped", s);
  H.stop();
});

await part("the host stops before Claude Code wrote anything of a chat's first turn", async () => {
  let H = start("first"); const { id: c } = H.chats.create("claude", "Garden"), from = told().length;
  await env({ STUB_THINK_MS: "3000" }, async () => { H.chats.send(c, { id: `p${++n}`, text: "the very first" }); await until(() => told().length > from && H.chats.get(c).meta.started, 10_000, 5); H.stop(); });
  lose("first", c);
  H = start("first"); await until(() => told().length > from + 1 && !H.chats.isRunning(c), 15_000);
  ok(!notices(H, c).some((x) => /new session/.test(x)) && told().length === from + 2 && !/no longer has/.test(told().at(-1)), "nothing was there to be lost: no word of it, and it has the message again", [notices(H, c), told().slice(from)]);
  H.stop();
});

await part("the host is killed as a new session begins, with a message put in", async () => {
  const { c, its } = await begun("j"); let H = start("j"), H2;
  await env({ STUB_NO_SESSION: its, STUB_TAKE_MS: "3000" }, async () => {
    H.chats.send(c, { id: "a", text: "the first one" }); H.chats.send(c, { id: "b", text: "the second, put in", steer: true });
    await until(() => session(H, c) !== its && log(H, c).filter((e) => e.method === "chat.given").length === 4, 15_000, 5);
    H2 = killed(H, "j", "j2");
  });
  await until(() => got("the first one") && got("the second, put in") && !H2.chats.isRunning(c), 15_000);
  await sleep(300);
  const all = told().join(" ");
  ok(log(H2, c).some((e) => e.method === "chat.receipt" && e.params.id === "b" && e.params.state === "dispatching"), "(the second one was put in)", log(H2, c).slice(-12));
  ok(count(all, "the first one") === 1 && count(all, "the second, put in") === 1, "both go to it after that, once", told());
  H2.stop();
});

for (const its of [["done"], ["done", "the build failed"]]) for (const has of [false, true]) await part(`the person's Stop, in a new session that was told of the same words, with ${its.length === 1 ? "a message" : "two together"} put in; its agent ${has ? "has" : "hasn't"} had that`, async () => {
  const d = `s${its.length}${has}`; let H = start(d); const { id: c } = H.chats.create("claude", "Garden"), { id: o } = H.chats.create("claude", "Shed");
  [c, o].forEach((x, i) => H.messages.setAgent(x, { handle: ["plot", "hut"][i], tags: ["t"] })); await say(H, c, "done"); const old = session(H, c); H.stop();
  const from = told().length, states = () => log(H, c).filter((e) => e.method === "chat.message" && e.params.author === "agent").map((m) => log(H, c).filter((e) => e.method === "chat.receipt" && (e.params.ids ?? [e.params.id]).includes(m.params.id)).at(-1)?.params.state).join(), all = [];
  await env({ STUB_THINK_MS: "1200", STUB_NO_SESSION: old, STUB_NO_SESSION_MS: "500" }, async () => {
    H = start(d); H.chats.send(c, { id: "s", text: "continue" }); await until(() => H.chats.takesWake(c), 10_000, 5);
    H.chats.takesMore = () => false; for (const x of its) H.messages.send(o, "plot", x, undefined, undefined, undefined, { priority: "urgent" }); delete H.chats.takesMore; H.chats.feed(c);
    await until(() => told().length > from + (has ? 1 : 0), 15_000, 5);
    const l = H.chats.get(c), append = l.append; l.append = function (m, ...r) { const x = append.call(l, m, ...r); if (m === "chat.stop") cpSync(join(home, d), join(home, `${d}-after`), { recursive: true }); return x; };
    H.chats.interrupt(c); await until(() => !H.chats.isRunning(c), 15_000); all.push(states()); H.stop();
  });
  const t = told().slice(from), had = t.slice(1).some((x) => x.includes("> done"));
  for (let i = 0; i < 2; i++) { H = start(`${d}-after`); await sleep(200); await until(() => !H.chats.isRunning(c), 15_000); all.push(states()); H.stop(); }
  ok(/> .*done/.test(t[0]) && had === has && all.every((x) => x === its.map(() => (has ? "read" : "dropped")).join()), has ? "read" : "dropped: words quoted from the chat before aren't it", [had, all, t.map((x) => x.slice(-120))]);
});

await part("the host is killed when the new session has the message, and not yet the one put in", async () => {
  // (that one has words of the chat's end, which went with the first)
  const { c, its } = await begun("k"); let H = start("k"), H2, given = 0;
  await env({ STUB_NO_SESSION: its, STUB_THINK_MS: THINKS }, async () => {
    H.chats.send(c, { id: "a", text: "go" }); H.chats.send(c, { id: "b", text: "and the beans in bed two", steer: true });
    const from = told().length; await until(() => told().length > from, 15_000, 5);
    given = told().length; H2 = killed(H, "k", "k2");
  });
  await until(() => told().length > given && !H2.chats.isRunning(c), 30_000); await sleep(300);
  const after = told().slice(given).map((t) => t.split("\n").filter((x) => !x.startsWith(">")));
  ok(after.length === 1 && after[0].includes("and the beans in bed two") && !after[0].includes("go"), "the one put in is given it then, and the other not again", [told().slice(given), log(H2, c).filter((e) => e.params.id === "b").slice(1).map((e) => e.params.state)]);
  H2.stop();
});

await part("a session that goes on from an earlier place of another one, and hasn't begun yet", async () => {
  // (`from`, in the chat's meta: which session, and which message of that)
  const put = (d, c, from) => { const f = join(home, d, "chats", c, "meta.json"), m = JSON.parse(readFileSync(f, "utf8")), session = crypto.randomUUID(); writeFileSync(f, JSON.stringify({ ...m, data: { ...m.data, session, started: false, from } })); return session; };
  const mark = (its) => { const id = crypto.randomUUID(); for (const f of [...files(join(CLAUDE, "projects")), ...files(join(home, "p"))].filter((f) => f.includes(its) || f.endsWith("claude-transcript.jsonl"))) { const [a, ...l] = readFileSync(f, "utf8").trim().split("\n"); writeFileSync(f, [JSON.stringify({ ...JSON.parse(a), uuid: id }), ...l].join("\n") + "\n"); } return id; };
  const { c, its } = await begun("p"), id = mark(its), to = put("p", c, { in: its, id });
  let H = start("p"); const e = await say(H, c, "where are the leeks?"), a = runs().at(-1), after = (x) => a[a.indexOf(x) + 1];
  ok(e.outcome === "completed" && after("--resume") === its && after("--resume-session-at") === id && a.includes("--fork-session") && after("--session-id") === to, "Claude Code is asked for just that", a);
  ok(told().at(-1).includes("where are the leeks?") && !/bed two/.test(told().at(-1)) && !notices(H, c).length && session(H, c) === to, "…the message goes to it, with nothing quoted and nothing said", [told().at(-1), notices(H, c)]);
  H.stop(); H = start("p"); await say(H, c, "thanks");
  ok(runs().at(-1)[runs().at(-1).indexOf("--resume") + 1] === to && !runs().at(-1).includes("--fork-session") && !("from" in H.chats.get(c).meta), "…then it goes on as any other", [runs().at(-1), H.chats.get(c).meta]);
  H.stop();
  for (const [what, d, from] of [["that session is gone", "q", (x) => (lose("q", x.c), { in: x.its, id: crypto.randomUUID() })], ["that message isn't in it", "r", (x) => ({ in: x.its, id: crypto.randomUUID() })]]) {
    const x = await begun(d); put(d, x.c, from(x));
    H = start(d); const e = await say(H, x.c, "where are the leeks?"), t = told().at(-1);
    ok(e.outcome === "completed" && notices(H, x.c).length === 1 && /beans in bed two/.test(t) && count(t, "where are the leeks?") === 1, `${what}: a new one, given the end of the chat`, [e, notices(H, x.c), t]);
    H.stop();
  }
});

// (a refused message, "poison …": the stand-ins refuse each message after it while their session has it, quoted too)
for (const kind of ["claude", "codex"]) for (const when of ["right after", "a good turn later"]) await part(`${kind}: it went back from what was refused, and its session is gone ${when}`, async () => {
  const later = when !== "right after", d = `back-${kind}-${later ? 2 : 1}`;
  let H = start(d); const { id: c } = H.chats.create(kind, "The greenhouse");
  await say(H, c, "the tomatoes are in bed four"); await say(H, c, "poison one"); await say(H, c, "and what of the slugs");
  const stopped = H.chats.list().find((x) => x.id === c).stopped, did = await H.chats.backTo(c, stopped?.turn);
  ok(did && log(H, c).some((e) => e.method === "chat.back"), "it goes back to before both", stopped);
  if (later) await say(H, c, "count the hens");
  for (const again of [false, true]) {
    H.stop(); lose(d, c); H = start(d);
    const e = await say(H, c, `where are the tomatoes, ${again}?`), t = told().at(-1);
    ok(e.outcome === "completed" && /> the tomatoes are in bed four/.test(t) && !/poison|slugs/.test(t) && /count the hens/.test(t) === later && (!again || /tomatoes, false/.test(t)), `${again ? "gone again" : "the host started again"}: the new session has the end of the chat, all but what it went back from`, [e, t]);
    ok(/is left out/.test(t) && /without what it went back from/.test(notices(H, c).at(-1)) && notices(H, c).length === (again ? 2 : 1), "…and it and the person are told that this is left out", [notices(H, c), t]);
  }
  ok(log(H, c).some((e) => e.method === "chat.message" && e.params.text === "poison one") && (await say(H, c, "thanks")).outcome === "completed", "the chat still shows it, and goes on");
  H.stop();
});

await part("it went back, worked, and was stopped: the session it did that in is gone, the one before is there", async () => {
  let H = start("back-cut"); const { id: c } = H.chats.create("claude", "The greenhouse");
  await say(H, c, "the tomatoes are in bed four"); await say(H, c, "poison one");
  ok(await H.chats.backTo(c, H.chats.list().find((x) => x.id === c).stopped?.turn), "it goes back");
  const k = ends(H, c).length; H.chats.send(c, { id: `p${++n}`, text: "cutoff" });
  await until(() => log(H, c).some((e) => e.method === "turn.event" && e.params.event.type === "text_delta" && e.seq > log(H, c).find((x) => x.method === "chat.back").seq), 15_000); H.chats.interrupt(c); await until(() => ends(H, c).length > k, 15_000);
  const its = session(H, c); H.stop();
  const l = files(join(CLAUDE, "projects")); for (const f of l) if (f.includes(its)) rmSync(f); rmSync(join(home, "back-cut", "chats", c, "agent"), { recursive: true, force: true });
  H = start("back-cut"); const e = await say(H, c, "where are the tomatoes?"), t = told().at(-1);
  ok(files(join(CLAUDE, "projects")).length > 1 && e.outcome === "completed" && notices(H, c).filter((x) => /new session/.test(x)).length === 1 && /> cutoff/.test(t) && !/poison/.test(t), "it doesn't go on from the old one as if nothing had been done since: a new one has the end of the chat", [l, notices(H, c), t]);
  H.stop();
});

for (const how of ["nosession", "nosession-quiet"]) await part(`the same words after it has worked${how === "nosession" ? "" : ", in its error output alone"}`, async () => {
  const d = `w-${how}`, { c, its } = await begun(d), H = start(d), k = ends(H, c).length;
  H.chats.send(c, { id: `p${++n}`, text: `do:run-1500,${how} the ${how} one` }); await until(() => got(`the ${how} one`) === 1, 15_000, 5); await sleep(300);
  H.chats.send(c, { id: `p${++n}`, text: `and this too, ${how}.`, steer: true });
  await until(() => ends(H, c).length > k && !H.chats.isRunning(c), 20_000); await sleep(1000);
  ok(ends(H, c)[k].outcome !== "completed" && got(`the ${how} one`) === 1 && session(H, c) === its && !notices(H, c).some((x) => /new session/.test(x)), "the turn ends with the error: nothing is given again, and its session is the same", [ends(H, c), told().slice(-3), notices(H, c)]);
  H.stop();
});

await part("Claude Code is told to keep its transcripts", async () => {
  const given = async (d) => { const H = start(d), { id: c } = H.chats.create("claude", "Seeds"); await say(H, c, "hello"); H.stop(); const a = runs().at(-1), i = a.indexOf("--settings"); return i < 0 ? null : JSON.parse(readFileSync(a[i + 1], "utf8")); };
  ok((await given("g"))?.cleanupPeriodDays === 3650, "for ten years, where nobody chose");
  const own = join(CLAUDE, "settings.json"), folder = join(home, "h-w", ".claude");
  writeFileSync(own, '{"cleanupPeriodDays":10}'); const mine = await given("g"); rmSync(own);
  mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, "settings.local.json"), '{"cleanupPeriodDays":10}');
  const its = await given("h");
  ok(mine === null && its === null, "…not over the person's own number, in their settings or their folder's", [mine, its]);
});
done();
