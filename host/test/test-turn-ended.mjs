// Whoever writes to another agent hears when that one's turn ends without an answer (messages/ends.ts), on one host or on two.
// Whole hosts, with stand-ins for the agents' programs that end a turn as the real ones do ("do:…", host/test/stubs) and,
// between two, the relay program; agents' tools are called as the tool endpoint calls them.
//   bun host/test/test-turn-ended.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { Fates } from "../src/chats/fates.ts";
import { ERR } from "../src/protocol.ts";
import { ENDS_HEAD, openEnds, stateOf, stateWords } from "../src/messages/ends.ts";
import { tokenHash, TOKENS } from "../src/relay/admission.ts";
import { b64u } from "../src/relay/wire.ts";
import { writeState } from "../src/state-file.ts";
import { VerbTable } from "../src/verbs.ts";
import { BUDGET_STATE } from "../src/watches/budget.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("turn-ended", { atOnce: 4 });
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });

const start = (dir, name = "Studio", more = {}) => startHost({ dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => appendFileSync(join(home, `${dir}.log`), `${l}\n`), peers: { awayMs: 1500, retryMs: 300 }, watches: { every: { batch: 60, tick: 100 } }, ends: { tick: 150, off: 1500 }, goesOn: { waits: [] }, ...more });
let n = 0;
const agent = (H, handle, tags = ["work"], kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags }); if (!r.ok) throw new Error(r.why); return id; };
const tool = async (H, chat, name, args = {}) => (await H.tools.call(chat, name, args)).text;
const send = (H, from, to, text, more = {}) => tool(H, from, "send_message", { to, text: `${text} (${++n})`, ...more });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const open = (gate) => writeFileSync(join(home, `gate-${gate}`), "");
/** The lines about others' turns that its agent was told, in order, without those that say they may have come already (its own turn ended before it read them). (A message that its host stopped before its agent had it is
 *  given again, by the same id: that's one.) */
const HEAD = ENDS_HEAD.slice(0, -1); // (one that comes into a running turn says so before the bracket closes)
const lines = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.includes(HEAD)).filter((e, i, all) => all.findIndex((x) => x.params.id === e.params.id) === i).flatMap((e) => e.params.text.slice(e.params.text.indexOf(HEAD)).split("\n").slice(1).filter((l) => /^\[(turn ended|not begun|can't be \w+)\]/.test(l)));
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const idle = (H, chat) => until(() => !H.chats.isRunning(chat), 15_000);
const works = (H, chat) => until(() => { const l = log(H, chat).filter((e) => e.params.event); return H.chats.isRunning(chat) && l.length && l.at(-1).params.event.type !== "turn_finished"; }, 10_000);
/** …once nothing more is to come. */
const settled = async (H, chat, want, ms = 10_000) => { await until(() => lines(H, chat).length >= want, ms); await sleep(500); return lines(H, chat); };
const file = (dir) => JSON.parse(readFileSync(join(home, dir, "messages", "ends.json"), "utf8")).data;

await part("why a turn was cut short", async () => {
  const H = start("k"), boss = agent(H, "boss"), by = {};
  const KIND = { filter: "flagged by the provider", full: "the chat is too long for its model", limit: "usage limit reached", credit: "out of credit", overloaded: "the provider was overloaded", network: "couldn't reach the provider", odd: "an error", die: "its program ended" };
  for (const kind of ["claude", "codex"]) for (const x of Object.keys(KIND)) by[`${kind}-${x}`] = { id: agent(H, `${kind}-${x}`, ["work"], kind), why: KIND[x], x };
  for (const [to, y] of Object.entries(by)) { y.sent = await send(H, boss, to, `do:step,${y.x} the parser`); }
  const l = await settled(H, boss, 16, 30_000), of = (to) => l.filter((s) => s.includes(`@${to}'s turn`));
  for (const [to, { why }] of Object.entries(by)) ok(of(to).length === 1 && of(to)[0].includes(`was cut short: ${why}.`) && /with your message of 20[^"]*\("do:step/.test(of(to)[0]) && /It had done 1 step by then/.test(of(to)[0]), `${to}: its sender is told once, why, and how far it was`, of(to));
  const credit = (await tool(H, boss, "list_agents")).split("\n").find((s) => s.startsWith("- @claude-credit "));
  ok(credit?.includes("out of credit") && !credit.includes("wrote last"), "list_agents gives the reason a first turn ended, with no words of the agent's", credit);
  ok(/The provider said: "This content was flagged for possible cybersecurity risk\..*doesn't send it to another provider\. Describe the work more clearly, and truthfully.*Never try to get round the filter\.$/.test(of("codex-filter")[0]), "the filter: the provider's words, quoted, and nothing goes round it", of("codex-filter"));
  ok(/The error says: "Something nobody has seen"\./.test(of("claude-odd")[0]), "one that isn't known is said as it came", of("claude-odd"));
  const msgs = log(H, boss).filter((e) => e.method === "chat.message" && e.params.author === "host");
  ok(msgs.length < 16 && msgs.every((e) => e.params.text.startsWith(HEAD)), "those that come together are one message, which says that it's this host's, and not what a watch saw", msgs.length);
  // (20 agents, or 16, whose provider is down: their sender's own turns end, and that's the end of it)
  await idle(H, boss); const m = msgs.length; await sleep(1200);
  ok(lines(H, boss).length === 16 && log(H, boss).filter((e) => e.params.author === "host").length <= m + 1, "what's said comes to an end", lines(H, boss).length);
  H.stop();
});

await part("on one host", async () => {
  const H = start("o"), boss = agent(H, "boss"), aide = agent(H, "aide"), w = agent(H, "worker"), x = agent(H, "coder", ["work"], "codex");
  let b = 0, a = 0; const next = async (who, want = 1) => { const l = await settled(H, who, (who === boss ? b : a) + want, want ? 10_000 : 1), k = l.slice(who === boss ? b : a); if (who === boss) b = l.length; else a = l.length; return k; };
  await send(H, boss, "worker", "do:step hello"); await until(() => ends(H, w).length === 1); await idle(H, w);
  let l = await next(boss, 0);
  ok(!l.length, "it ended well, and no answer was asked for: nothing is said", l);
  await send(H, boss, "worker", "do:step hello again", { expect_reply: true }); l = await next(boss);
  ok(l.length === 1 && /^\[turn ended\] @worker finished its turn without an answer to you\. It had your message of .* It wrote last, in its own chat: ".+"\. Write to it if you still need an answer\.$/.test(l[0]), "…asked for, and none sent: one line, with what it wrote last in its own chat", l);
  H.xchat.setAgents(false); await send(H, boss, "worker", "do:step once more", { expect_reply: true }); l = await next(boss); const list0 = await tool(H, boss, "list_agents"); H.xchat.setAgents(true);
  ok(l.length === 1 && !/It wrote last/.test(l[0]) && !/wrote last/.test(list0), "…not where the person has agents read no other chats", [l, list0]);
  await send(H, boss, "worker", "do:gate-d reply", { expect_reply: true }); await works(H, w); await send(H, w, "boss", "here it is"); open("d"); await idle(H, w); l = await next(boss, 0);
  ok(!l.length, "…sent while that turn ran: nothing is said", l);
  await send(H, boss, "worker", "do:gate-e reply", { expect_reply: true }); await works(H, w); await send(H, w, "aide", "to somebody else"); open("e"); l = await next(boss);
  ok(l.length === 1 && /without an answer to you/.test(l[0]), "…sent to another: that's none", l);
  // (the stub echoes its input: give it a last reply without the sender's name for the list_agents check below)
  person(H, w, "progress"); await idle(H, w);
  const last = H.chats.wroteLast(w);
  await send(H, boss, "worker", "do:gate-f,filter work", { expect_reply: true }); await works(H, w); await send(H, w, "boss", "on it"); open("f"); l = await next(boss);
  ok(l.length === 1 && /cut short: flagged by the provider/.test(l[0]), "…answered, and then cut short: that's said all the same", l);
  ok(last.includes("progress") && H.chats.wroteLast(w) === last, "what it wrote last stays its own through a program notice", H.chats.wroteLast(w));
  // ---- the person's Stop, and one that waited behind it; its name changes meanwhile
  await send(H, boss, "coder", "do:gate-never work"); await works(H, x); H.chats.takesMore = () => false; await send(H, aide, "coder", "behind"); H.messages.setAgent(x, { handle: "builder" }); H.chats.interrupt(x); delete H.chats.takesMore;
  l = await next(boss); let m = await next(aide);
  ok(l.length === 1 && /@builder's turn was cut short: the person stopped it\..*unless the person asks for it\.$/.test(l[0]) && m.length === 1 && /@builder never got your message.*the person stopped it.*unless the person asks/.test(m[0]), "the person's Stop: said to who began the turn and to who waited behind it, by the name it has now", [l, m]);
  // ---- several in one turn
  await idle(H, x);
  await send(H, boss, "builder", "do:gate-g first"); await works(H, x); H.chats.takesMore = () => false; await send(H, boss, "builder", "do:step,limit one"); await send(H, boss, "builder", "two"); await send(H, aide, "builder", "three"); open("g"); l = await next(boss); m = await next(aide); delete H.chats.takesMore;
  ok(l.length === 1 && /\("do:step,limit one [^"]*"\) and 1 more of yours\./.test(l[0]) && m.length === 1 && /\("three [^"]*"\)\./.test(m[0]) && !/limit one/.test(m[0]), "several in one turn: one line for each sender, of its own only", [l.length, m.length, m.map((s) => s.slice(0, 200)), l]);
  // ---- nothing has begun
  await idle(H, x); await send(H, boss, "builder", "do:gate-h long"); await works(H, x); H.chats.takesMore = () => false; await send(H, aide, "builder", "soon", { tell_after_minutes: 0.01 }); m = await next(aide);
  ok(m.length === 1 && /^\[not begun\] @builder hasn't begun on your message.*the turn that runs there hasn't come to it\. It isn't lost: don't send it again/.test(m[0]), "nothing has begun by the time its sender gave: said once", m);
  const bad = [await send(H, aide, "builder", "x", { tell_after_minutes: -1 }), await send(H, aide, "builder", "x", { expect_reply: "yes" })];
  ok(/^Not sent: tell_after_minutes/.test(bad[0]) && /expect_reply must be boolean/.test(bad[1]), "a time that can't be, or no yes or no: refused", bad);
  open("h"); await until(() => !H.chats.isRunning(x)); m = await next(aide, 0); delete H.chats.takesMore;
  ok(!m.length, "…and then it had it, and ended well: nothing more", m);
  // ---- the same words again are one message, with what's wanted now
  await idle(H, x); await send(H, boss, "builder", "do:gate-i long"); await works(H, x); H.chats.takesMore = () => false;
  const twice = [await tool(H, aide, "send_message", { to: "builder", text: "the same" }), await tool(H, aide, "send_message", { to: "builder", text: "the same", expect_reply: true })]; open("i"); m = await next(aide); delete H.chats.takesMore;
  ok(/already waits in its queue/.test(twice[1]) && m.length === 1 && /without an answer/.test(m[0]), "sent again with expect_reply while it waits: it goes once, and the answer is waited for", [twice, m]);
  // ---- held here till its time was over
  H.messages.setPaused(true); const held = await send(H, aide, "worker", "late", { within_minutes: 0.005 }); await sleep(500); H.messages.setPaused(false); m = await next(aide);
  ok(/^Held:/.test(held) && m.length === 1 && /@worker never got your message.*its deadline passed\.$/.test(m[0]), "held till its time was over: it never came, and that's said", [held, m]);
  // ---- list_agents
  await idle(H, x); await send(H, boss, "builder", "do:gate-j now"); await works(H, x);
  const list = await tool(H, aide, "list_agents"), other = agent(H, "stranger", ["other"]); H.messages.setAgent(w, { tags: ["work", "other"] });
  ok(/@builder [^\n]*; working for less than a minute \(since 20/.test(list) && /@worker [^\n]*; stopped less than a minute ago [^\n]*; wrote last: "/.test(list) && /@boss [^\n]*; (idle|working) for/.test(list) && /@builder [^\n]*hasn't answered [^\n]*@boss \((\d messages, the first of )?20/.test(list), "list_agents: what each does, since when, what it wrote last, and whose message it hasn't answered", list);
  await send(H, boss, "worker", "do:filter no"); await next(boss); const theirs = await tool(H, other, "list_agents");
  ok(/@worker [^\n]*; stopped less than a minute ago \(20[^)]*\): flagged by the provider/.test(theirs) && !/boss/.test(theirs), "…stopped, and why; nothing of an agent that the one who asks shares no tag with", theirs);
  await send(H, x, "boss", "sorry, here"); ok(!/@builder [^\n]*hasn't answered[^\n]*@boss/.test(await tool(H, aide, "list_agents")), "…till it has answered");
  // ---- its sender works
  await idle(H, x); await idle(H, boss); await person(H, boss, "do:gate-k long"); await works(H, boss); const own = ends(H, boss).length; await send(H, boss, "worker", "do:step,limit it"); l = await next(boss);
  const into = log(H, boss).filter((e) => e.method === "chat.message" && e.params.author === "host").at(-1).params;
  ok(l.length === 1 && /@worker's turn was cut short: usage limit reached/.test(l[0]) && ends(H, boss).length === own && into.steer === true && into.text.startsWith(`${HEAD} It came while you work; it isn't the person's words.]\n`), "its sender works: told in that turn, which goes on", [l, ends(H, boss).length - own, into]);
  open("k"); await idle(H, boss); l = await next(boss, 0);
  ok(!l.length, "…and not again once that turn is over", l);
  // (its turn ends before it's known to have read it)
  await idle(H, w); await person(H, boss, "do:gate-never long"); await works(H, boss); const steer = H.chats.running.get(boss), real = steer.steer; steer.steer = () => true;
  await send(H, boss, "worker", "do:step,limit the last crane"); l = await next(boss); steer.steer = real; const many = () => log(H, boss).filter((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.includes("the last crane"));
  H.chats.interrupt(boss); await until(() => many().length > 1, 10_000); await idle(H, boss);
  ok(l.length === 1 && many().length === 2 && /\n\[turn ended; this may have reached you already\] @worker's turn was cut short/.test(many()[1].params.text), "its own turn ends before it has read it: told again, once, and that it may have come already", many().map((e) => e.params.text));
  // ---- its chat is removed
  H.chats.remove(x); l = await next(boss);
  ok(l.length === 1 && /its chat was removed|never got your message|the person stopped it/.test(l[0]), "its chat is removed as it works: said, once", l);
  await until(() => !file("o").asked.length); ok(!file("o").asked.length && !file("o").due.length, "nothing is left open", file("o"));
  H.stop();
});

await part("goes on by itself, or waits", async () => {
  const H = start("g", "Studio", { goesOn: { waits: [700], look: 50, limit: 100 } }), boss = agent(H, "boss"), w = agent(H, "worker"), v = agent(H, "signer");
  const down = (on) => (on ? writeFileSync(join(home, "down"), "") : rmSync(join(home, "down"), { force: true }));
  down(true); await send(H, boss, "worker", "do:step hello", { expect_reply: true }); const planned = await until(() => H.chats.goesOnAt(w)); await sleep(300);
  ok(planned && !lines(H, boss).length, "cut short, and it goes on in a moment: nothing is said", lines(H, boss));
  down(false); let l = await settled(H, boss, 1);
  ok(ends(H, w).length === 2 && l.length === 1 && /finished its turn without an answer to you/.test(l[0]), "…what's said is how the turn ended that went on with it", [ends(H, w), l]);
  down(true); await send(H, boss, "worker", "do:step again"); await until(() => ends(H, w).length === 3); H.chats.interrupt(w); await sleep(100); down(false); l = await settled(H, boss, 2);
  ok(l.length === 2 && /the person stopped it/.test(l[1]), "…the person stops it as it waits to go on: that's said", l);
  // (nor by a turn's end: the plan is over with nothing more)
  writeFileSync(join(home, "out"), ""); await send(H, boss, "signer", "do:step,odd after"); l = await settled(H, boss, 3);
  ok(l.length === 3 && /@signer couldn't begin: not signed in\..*It waits there and is given to it once the person has seen to that, so don't send it again/.test(l[2]), "not signed in: its message waits there, and that's said", l);
  H.chats.signedIn("claude"); await until(() => ends(H, v).length >= 2 && !H.chats.isRunning(v), 5000); l = await settled(H, boss, 3);
  ok(l.length === 3, "…tried again, and still not: nothing new", l);
  rmSync(join(home, "out")); H.chats.signedIn("claude"); l = await settled(H, boss, 4);
  ok(l.length === 4 && /@signer's turn was cut short: an error/.test(l[3]), "…signed in: it runs, and how that ends is said", l);
  // (the turn that went on finds itself signed out, twice)
  await idle(H, v); down(true); await send(H, boss, "signer", "do:step then on", { expect_reply: true }); await until(() => H.chats.goesOnAt(v)); writeFileSync(join(home, "out"), ""); down(false); l = await settled(H, boss, 5);
  ok(l.length === 5 && /@signer.*not signed in/.test(l[4]), "it goes on, and isn't signed in: said", l);
  const at = join(home, "g", "messages", "ends.json"), was = statSync(at).mtimeMs; await sleep(900);
  ok(statSync(at).mtimeMs === was, "…while it waits, nothing is written again and again");
  const k = ends(H, v).length; H.chats.signedIn("claude"); await until(() => ends(H, v).length > k && !H.chats.isRunning(v), 5000); await sleep(300);
  rmSync(join(home, "out")); H.chats.signedIn("claude"); l = await settled(H, boss, 6);
  ok(l.length === 6 && /@signer finished its turn without an answer to you/.test(l[5]), "…signed in at last: how the work ends is said, once", l);
  // (a time its sender gave for it to have begun; the sender isn't signed in either, and reads both once it is)
  writeFileSync(join(home, "out"), ""); const u = agent(H, "waiter"); await send(H, boss, "waiter", "do:step in time", { tell_after_minutes: 0.02 }); await until(() => file("g").asked.length && file("g").asked.every((e) => e.after === undefined), 5000);
  rmSync(join(home, "out")); H.chats.signedIn("claude"); await until(() => ends(H, u).length >= 2 && !H.chats.isRunning(u), 5000); l = (await settled(H, boss, 8, 5000)).slice(6);
  ok(l.length === 2 && /@waiter couldn't begin: not signed in/.test(l[0]) && /^\[not begun\] @waiter hasn't begun on your message.*it waits there: not signed in\. It isn't lost: don't send it again/.test(l[1]), "it waits for a sign-in as the time that its sender gave ends: that's said too, once, and nothing more as it ends well", l);
  H.stop();
});

await part("stopped after a newer message has begun", async () => {
  const more = { goesOn: { waits: Array(5).fill(60_000), look: 50, limit: 100 } };
  for (const again of [false, true]) for (const newer of ["ends well", "fails too", ""]) {
    const dir = `s${+again}${newer.slice(0, 1)}`; let H = start(dir, "Studio", more), go; const boss = agent(H, "boss"), w = agent(H, "worker"), left = async () => file(dir).asked.length;
    await send(H, boss, "worker", "do:step,overloaded the tulips", { expect_reply: true }); await until(() => H.chats.goesOnAt(w)); const failed = log(H, w).find((e) => e.params.event?.type === "turn_finished").params.turn_id;
    if (newer) { H.chats.o.prepare = () => () => new Promise((r) => { go = r; }); person(H, w, newer === "fails too" ? "do:step,credit roses" : "count roses"); await until(() => go, 5000); }
    const stopped = H.chats.interrupt(w, failed); if (again) { H.stop(); H = start(dir, "Studio", more); }
    if (newer) { go(); await until(() => ends(H, w).some((e) => newer === "fails too" ? e.kind === "credit" : e.outcome === "completed"), 10_000); } const l = await settled(H, boss, 1); await until(async () => !(await left()), 3000);
    ok(stopped && l.length === 1 && /@worker.*the person stopped it/.test(l[0]) && !(await left()), `${newer ? `the person writes, and then stops what failed before that (theirs ${newer})` : "the person stops what failed"}${again ? ", after restart" : ""}: its sender hears that, once`, [stopped, l, ends(H, w)]);
    H.stop();
  }
});

await part("its program isn't ready", async () => {
  for (const time of [true, false]) {
    const H = start(`y${+time}`), boss = agent(H, "boss"), w = agent(H, "worker"); let go; H.chats.o.prepare = () => () => new Promise((r) => { go = r; });
    await send(H, boss, "worker", "do:step hello", time ? { tell_after_minutes: 0.01 } : {}); await until(() => go, 5000); await sleep(1500); const waits = lines(H, boss); delete H.chats.o.prepare; go(); await until(() => ends(H, w).length === 1, 8000); const l = await settled(H, boss, 0);
    ok(waits.length === +time && l.length === +time && (!time || /^\[not begun\] @worker hasn't begun on your message.*its program isn't ready there yet\. It isn't lost/.test(l[0])), time ? "its program isn't ready by the time that its sender gave: that's said, once" : "…its sender gave no time: nothing is said", [waits, l]);
    H.stop();
  }
});

await part("an answer that waits, and a message sent again after its time", async () => {
  for (const again of [false, true]) {
    let H = start(`x${+again}`); const boss = agent(H, "boss"), w = agent(H, "worker"), owes = async () => /hasn't answered [^\n]*@boss/.test((await tool(H, boss, "list_agents")).split("\n").find((x) => x.startsWith("- @worker ")) ?? "");
    await send(H, boss, "worker", "do:step hello", { expect_reply: true }); await settled(H, boss, 1); await idle(H, w); const first = await owes();
    await person(H, w, "do:gate-ans" + +again + " more"); await works(H, w); H.messages.setPaused(true); const held = await send(H, w, "boss", "the answer", { within_minutes: 0.005 }), waits = await owes(); await sleep(500); if (again) { H.stop(); H = start(`x${+again}`); }
    const r = H.messages.setPaused(false), after = await owes(); open("ans" + +again); await idle(H, w); await person(H, w, "do:step once more"); await until(() => ends(H, w).length >= 3 && !H.chats.isRunning(w), 8000);
    H.messages.setPaused(true); const second = await send(H, w, "boss", "the answer again"), still = await owes(), r2 = H.messages.setPaused(false), last = await owes();
    ok(first && /^Held/.test(held) && waits && r.discarded === 1 && after && /^Held/.test(second) && still && r2.delivered === 1 && !last, `an answer that is held${again ? ", over a restart" : ""}: its question is unanswered till that one goes, and still is if it never does`, [first, held, waits, r, after, second, still, r2, last]);
    await idle(H, boss); const n0 = lines(H, boss).length; H.messages.setPaused(true); const one = await tool(H, boss, "send_message", { to: "worker", text: "count tulips", expect_reply: true, within_minutes: 0.005 }); await sleep(500); const two = await tool(H, boss, "send_message", { to: "worker", text: "count tulips" });
    if (again) { H.stop(); H = start(`x${+again}`); } const r3 = H.messages.setPaused(false), l = (await settled(H, boss, n0 + 1)).slice(n0);
    ok(/^Held/.test(one) && /^Held/.test(two) && r3.delivered === 1 && l.length === 1 && /@worker never got your message.*its deadline passed\.$/.test(l[0]), `sent again while it was held past its time${again ? ", over a restart" : ""}: its sender hears that the first never went, once`, [one, two, r3, l]);
    H.stop();
  }
});

await part("over a restart", async () => {
  let H = start("r"); const boss = agent(H, "boss"), w = agent(H, "worker"), x = agent(H, "coder", ["work"], "codex");
  // (the turn ended, and this host stopped before it told anyone)
  await send(H, boss, "worker", "do:gate-a,step,overloaded late"); await works(H, w); H.chats.o.onEnded = () => {}; const look = H.chats.fateOf; H.chats.fateOf = () => null; open("a"); await idle(H, w); await sleep(300);
  const none = lines(H, boss).length; H.stop(); H.chats.fateOf = look; H = start("r"); let l = await settled(H, boss, 1);
  ok(!none && l.length === 1 && /@worker's turn was cut short: the provider was overloaded/.test(l[0]), "the host stops between the end and the line: said once it's up, once", l);
  H.stop(); H = start("r"); await sleep(900); ok(lines(H, boss).length === 1, "…and not again after another start", lines(H, boss));
  // (on disk as a line that waits, and not yet written off here: the host dies between the two)
  const real = readFileSync(join(home, "r", "messages", "ends.json"), "utf8");
  await send(H, boss, "worker", "do:step,network two"); const before = file("r").asked.length ? readFileSync(join(home, "r", "messages", "ends.json"), "utf8") : real; l = await settled(H, boss, 2); H.stop(); writeFileSync(join(home, "r", "messages", "ends.json"), before); H = start("r"); l = await settled(H, boss, 3, 1500);
  ok(l.length === 2, "…nor where it stopped as the line was on disk, and that it was said wasn't", l);
  // (cut off by the host's own end)
  await idle(H, boss); await send(H, boss, "coder", "do:step,gate-b cut off", { expect_reply: true }); await until(() => log(H, x).some((e) => e.params.event?.type === "tool_call_finished"), 15_000); H.stop(); await idle(H, x); H = start("r"); open("b"); l = (await settled(H, boss, 3)).slice(2);
  const on = log(H, x).some((e) => e.method === "chat.message" && String(e.params.id).startsWith("on-"));
  ok(l.length === 1 && (on ? /without an answer/.test(l[0]) : /@coder's turn was cut short: its host stopped/.test(l[0])), "this host stops in a turn: how it ends is said, once, whether that goes on by itself or not", [on, l]);
  H.stop();
  // (a file from a newer host is left as it is)
  const at = join(home, "r", "messages", "ends.json"), newer = JSON.stringify({ v: 9, data: { x: 1 } }); writeFileSync(at, newer); H = start("r"); const k = lines(H, boss).length;
  await send(H, boss, "worker", "do:step,network three"); l = (await settled(H, boss, k + 1)).slice(k);
  ok(l.length === 1 && readFileSync(at, "utf8") === newer, "a record of a newer version is left as it is, and what ends is said all the same", [l, readFileSync(at, "utf8").slice(0, 60)]);
  H.stop();
});

await part("nothing goes round the person's pause and count", async () => {
  const H = start("p"), boss = agent(H, "boss"), w = agent(H, "worker");
  H.watches.setPaused(true); await send(H, boss, "worker", "do:step,network one"); await until(() => ends(H, w).length === 1); await sleep(900);
  const held = H.watches.held().filter((h) => h.conversation === boss), quiet = lines(H, boss).length; H.watches.setPaused(false); const l = await settled(H, boss, 1);
  ok(!quiet && held.length === 1 && l.length === 1, "the person has paused what wakes agents: the line waits with the rest, and comes when they resume", [quiet, held, l]);
  H.stop();
  // (a day's count of one)
  mkdirSync(join(home, "p2", "watches"), { recursive: true }); writeState(join(home, "p2", "watches", "budget.json"), BUDGET_STATE, { ...BUDGET_STATE.initial(), daily: 1 });
  const L = start("p2"), b = agent(L, "boss"), v = agent(L, "worker");
  await send(L, b, "worker", "do:step,network one"); await settled(L, b, 1); await idle(L, b); await send(L, b, "worker", "do:step,network two"); await until(() => ends(L, v).length === 2); await sleep(900);
  const waits = L.watches.held().filter((h) => h.conversation === b), book = JSON.parse(readFileSync(join(home, "p2", "watches", "budget.json"), "utf8")).data.wakes;
  ok(lines(L, b).length === 1 && waits.length === 1 && book.length === 1 && book[0].by?.turns === 1, "each counts as a wake: past the person's number a day it waits like any other", [lines(L, b), waits, book]);
  L.stop();
});

await part("the same words again", async () => {
  const H = start("w"), boss = agent(H, "boss"); let told = 0;
  for (const kind of ["claude", "codex"]) for (const x of ["credit", "filter", "odd"]) {
    const w = agent(H, `${kind}-${x}`, ["work"], kind), say = () => tool(H, boss, "send_message", { to: `${kind}-${x}`, text: `do:gate-${kind}-${x},step,${x} the harbour` }), first = await say(); await works(H, w); const runs = await say();
    open(`${kind}-${x}`); await settled(H, boss, ++told); const after = await say(); await until(() => ends(H, w).length === 2); await settled(H, boss, ++told);
    ok(/^Delivered to @[\w-]+\.$/.test(first) && /isn't sent twice|already waits/.test(runs) && /^Delivered to @[\w-]+\.$/.test(after) && ends(H, w).length === 2, `${kind}, ${x}: once while the turn that has them runs; once it has failed, they start another`, [first, runs, after, ends(H, w).length]);
  }
  const w = agent(H, "worker"), say = () => tool(H, boss, "send_message", { to: "worker", text: "do:step the lighthouse" }); await say(); await until(() => ends(H, w).length === 1); await idle(H, w); const well = await say();
  const s = agent(H, "stopped"), again = () => tool(H, boss, "send_message", { to: "stopped", text: "do:gate-never the pier" }); await again(); await works(H, s); H.chats.interrupt(s); await idle(H, s); const stopped = await again(); await sleep(300);
  ok([well, stopped].every((x) => /isn't sent twice/.test(x)) && ends(H, w).length === 1 && ends(H, s).length === 1, "a turn that ended well, or that the person stopped: still once", [well, stopped]);
  H.stop();
});

await part("two that wait for each other", async () => {
  const H = start("t"), a = agent(H, "left"), b = agent(H, "right");
  await send(H, a, "right", "do:gate-x,limit yours", { expect_reply: true }); await works(H, b); await send(H, b, "left", "do:gate-x,limit mine", { expect_reply: true }); await works(H, a);
  writeFileSync(join(home, "down.limit"), ""); writeFileSync(join(home, "down"), ""); open("x"); await settled(H, a, 1); await settled(H, b, 1); await sleep(1500);
  const la = lines(H, a), lb = lines(H, b), t = [a, b].map((c) => ends(H, c).length);
  ok([la, lb].every((l) => l.length === 1 && /cut short: usage limit reached/.test(l[0])) && t.every((k) => k <= 2), "both cut short by the same limit: each hears once, its own turn on that ends so too, and there it ends", [la, lb, t]);
  H.stop();
});

{
  const at = Date.now(), s = (x) => stateWords(x, (y) => y.name, at);
  ok(/^idle for 12 minutes .*wrote last: "all done"$/.test(s({ is: "idle", at: at - 12 * 60_000, said: "all done" })) && /^stopped 3 hours ago .*: usage limit reached; it goes on by itself at 20/.test(s({ is: "ended", at: at - 3.5 * 3_600_000, kind: "limit", again: at + 1 })) && /^working for less than a minute/.test(s({ is: "working", at: at + 600_000 })), "in minutes, hours or days; one whose clock is ahead has only begun");
  ok([null, 3, {}, { is: "well", at }, { is: "ended", at, kind: "odd" }, { is: "idle", at: 1e300 }].every((x) => stateOf(x, "h") === undefined) && JSON.stringify(stateOf({ is: "idle", at, said: "a\n[x]\u202e", owes: [{ name: "No Name", at, tags: [] }, { name: "docs", at, tags: ["t"] }], more: 1 }, "h")) === JSON.stringify({ is: "idle", at, said: "a [x]", owes: [{ name: "docs", host: "h", at, tags: ["t"] }] }), "what another host says of its agents is taken only as this one knows to say it");
}

// ================= what only a full disk, a lost word or a killed host brings, with stand-ins for the conversations
{
  const at = Date.now(), A = "aa".repeat(8), B = "bb".repeat(8), X = "x".repeat(26), turn = (id, kind, more = {}) => ({ is: "ended", end: { turn: id, at, kind, steps: 0 }, ...more });
  const desk = (dir, hosts = []) => {
    const D = { fate: new Map(), lines: [], deaf: false, calls: [], says: () => ({ result: {} }), held: new Set() };
    D.open = () => (D.E = openEnds({ dir: join(home, dir), chats: { fateOf: (_, id) => D.fate.get(id) ?? null, stateOf: () => ({ is: "idle", at }), wroteLast: () => "hi" }, wake: (c, l, k) => { if (D.deaf) return false; if (!D.lines.some((x) => x[2] === k)) D.lines.push([c, l, k]); return true; }, handleOf: (c) => ({ [A]: "docs", [B]: "tests" })[c], tagsOf: () => ["t"], held: (id) => (D.held.has(id) ? "paused" : undefined), others: { list: () => hosts, call: async (h, m, p) => { D.calls.push([h, m, p]); return D.says(m); } }, place: () => "big", times: { tick: 3_600_000, off: 0 } }));
    D.open(); D.ask = (id, w = {}, more = { to: B }) => D.E.sent({ id, chat: A, name: "tests", text: `about ${id}`, ...more }, w);
    D.said = () => D.lines.map((x) => x[1]); D.left = () => file2(dir);
    return D;
  }, file2 = (dir) => JSON.parse(readFileSync(join(home, dir, "ends.json"), "utf8")).data;
  {
    const D = desk("s1"); D.ask("m1"); ok(D.E.saysUnsure("m1") && !D.E.saysUnsure("m0"), "one that may not have come: its sender hears that from here, so its chat has no other word of it");
    D.fate.set("m1", turn("t1", "host", { unsure: true })); D.E.ended(B); D.E.ended(B);
    ok(D.said().length === 1 && /^\[turn ended\] It isn't known whether @tests got your message .*It isn't given again by itself.*send it again\.$/.test(D.said()[0]) && D.E.saysUnsure("m1"), "…once, and what to do", D.said());
    D.E.stop(); D.open(); ok(D.E.saysUnsure("m1"), "…also after a restart"); D.E.stop();
  }
  // (a file by a host that was never released: the same version, other fields. As one is on a computer where it ran)
  {
    const D = desk("s0", [{ id: X, connected: true }]); D.E.stop();
    const first = join(home, "s0", "ends.json"), second = join(home, "s0", "ends-2.json"), e = (id, more = {}) => ({ id, chat: A, to: B, name: "tests", at, about: `about ${id}`, expects: true, ...more });
    const was = JSON.stringify({ v: 1, data: { since: at, asked: [e("m1"), e("m2"), e("m3"), e("m4", { to: undefined, host: X })], due: [{ id: "d1", host: X, orig: "o1", from: "far", chat: B, at }, { id: "d2", host: X, orig: "o2", from: "far", chat: B, at }], out: [{ host: X, at, news: { project: "p", name: "x", turn: "t", at, kind: "limit" } }, { host: X, at, end: { turn: "t0", at, kind: "limit", ids: ["o0"] } }], box: [], had: ["k"], noted: { [B]: { turn: "t" } }, owed: { [B]: [{ chat: A, at }] } } });
    writeFileSync(first, was); rmSync(second, { force: true });
    D.fate.set("m1", turn("t1", null)); D.fate.set("m2", turn("t2", "limit")); D.fate.set("m3", { is: "runs" }); D.fate.set("d1", turn("t1", null)); D.fate.set("d2", { is: "runs" });
    D.open(); D.E.start(); await until(() => D.calls.some((c) => c[1] === "peer.ended"));
    const l = D.said(), left = () => JSON.parse(readFileSync(second, "utf8")).data;
    ok(l.length === 1 && /cut short: usage limit reached.*about m2/.test(l[0]) && left().asked.map((x) => x.id).join() === "m3,m4" && left().due.map((x) => x.id).join() === "d2" && D.calls.filter((c) => c[1] === "peer.ended").flatMap((c) => c[2].ends).map((x) => x.turn).join() === "t0" && D.E.debts(B).length === 2, "an older kind of file: who waits is known, what failed is said, and nothing of what ended well meanwhile", [l, left()]);
    ok(D.calls.filter((c) => c[1] === "peer.ended").every((c) => Array.isArray(c[2].news) && !c[2].news.length), "…told in the form that such a host takes too", D.calls);
    D.ask("m5"); D.E.stop(); D.open(); D.fate.set("m3", turn("t3", "limit")); D.E.ended(B); D.E.start();
    ok(D.said().length === 2 && /about m3/.test(D.said()[1]) && left().asked.map((x) => x.id).join() === "m4,m5" && readFileSync(first, "utf8") === was, "…kept over a restart in a file of its own, and the older one left as it is", [D.said(), left()]);
    D.E.stop();
  }
  // (a host from before 0.1.31 on the other side: what it takes, as it's released)
  {
    const D = desk("s5", [{ id: X, connected: true }]), first = join(home, "s5", "ends.json"), second = join(home, "s5", "ends-2.json"); D.E.stop();
    const no = (p) => { for (const e of p.ends) { if (!/^[\w-]{1,60}$/.test(e.turn)) return "turn: not as they are"; for (const k of ["ids", "answered"]) if (e[k] !== undefined && !(Array.isArray(e[k]) && e[k].length <= 500)) return `${k}: not as they are`; } return Array.isArray(p.news) ? "" : "news: at most 100"; };
    const names = () => D.calls.filter((c) => c[1] === "peer.ended").map((c) => c[2].ends.map((e) => e.turn).join()), end = (t, ids, more = {}) => ({ host: X, at, end: { turn: t, at, kind: "limit", ids, ...more } }), out = (p) => JSON.parse(readFileSync(p, "utf8")).data.out;
    let sees = () => ({ result: {} });
    const open = (path, data) => { D.E.stop(); rmSync(second, { force: true }); writeFileSync(path, JSON.stringify({ v: 1, data })); D.calls.length = 0; D.says = () => sees(D.calls.at(-1)[2]); D.open(); };
    const now = (l) => ({ asked: [], due: [], out: l, owed: {}, unsure: [] }), before = (l) => ({ asked: [], due: [], out: l, box: [], had: [], noted: {}, owed: {} });
    // names with a colon, as 0.1.31 to 0.1.34 kept them
    sees = (p) => (no(p) ? { error: { code: ERR.BAD_PARAMS, message: no(p) } } : { result: {} });
    open(first, now([end("t1", ["a"]), end("t2:unsure", ["b"]), end("t3:unsure:100", ["c"]), end("t4", ["d"])])); D.E.start(); await until(() => !out(first).length);
    ok(!out(first).length && names().join(" ") === "t1,t2:unsure,t3:unsure:100,t4 t1,t2-unsure,t3-unsure-100,t4", "one that waits under a name such a host refuses: refused once, then by a name it takes, and what's behind it goes too", names());
    let n = 0; sees = (p) => (no(p) ? { error: { code: ERR.BAD_PARAMS, message: no(p) } } : n++ ? { result: {} } : { closed: {} });
    open(first, now([end("t2:unsure", ["b"]), end("t4", ["d"])])); D.E.start(); await until(() => n === 1); await sleep(30); const kept = out(first).map((x) => x.end.turn).join(); D.E.stop(); D.open(); D.E.start(); await until(() => !out(first).length);
    ok(kept === "t2-unsure,t4" && names().join(" ") === "t2:unsure,t4 t2-unsure,t4 t2-unsure,t4", "…the new name is on disk before it's sent, and stays over a restart", [kept, names()]);
    for (const [what, r] of [["its host is away", { closed: {} }], ["another refusal", { error: { code: ERR.BAD_PARAMS, message: "ids: at most 100" } }], ["a fault there", { error: { code: -32603, message: "turn" } }]]) {
      sees = () => r; open(first, now([end("t2:unsure", ["b"])])); D.E.start(); await until(() => D.calls.length); await sleep(30); D.E.start(); await until(() => D.calls.length > 1); await sleep(30);
      ok(names().join(" ") === "t2:unsure t2:unsure" && out(first)[0].end.turn === "t2:unsure", `…and for nothing else: ${what}`, names());
    }
    // one of more messages than a host takes at once, as one from before 0.1.31 kept it
    sees = (p) => (p.ends.some((e) => e.ids.length > 100 || (e.answered?.length ?? 0) > 100) ? { error: { code: ERR.BAD_PARAMS, message: "ids: at most 100" } } : { result: {} });
    const ids = Array.from({ length: 250 }, (_, i) => `o${i}`), few = ids.slice(0, 101);
    open(first, before([end("t1", ids, { answered: ["o0", "o249"], says: "x" }), end("t2", few), end("t3", few.slice(1)), end("t4", ["z"])])); D.E.start(); await until(() => existsSync(second) && !out(second).length);
    const l = D.calls.flatMap((c) => c[2].ends);
    ok(l.map((e) => `${e.turn} ${e.ids.length}`).join() === "t1 100,t1-100 100,t1-200 50,t2 100,t2-100 1,t3 100,t4 1" && l.slice(0, 3).flatMap((e) => e.ids).join() === ids.join() && l.slice(0, 3).map((e) => e.answered?.join() ?? "").join("|") === "o0||o249" && l.slice(0, 3).every((e) => e.kind === "limit" && e.says === "x") && l.every((e) => !no({ ends: [e], news: [] })), "one of very many messages, kept by an older host: told in parts, each with its own answers, and what's behind it goes too", l.map((e) => [e.turn, e.ids.length, e.answered]));
    // …and one that such a host sends itself
    const { registerPeerVerbs } = await import("../src/verbs/peer.ts");
    const verbs = new Map(); registerPeerVerbs({ register: (v) => verbs.set(v.name, v) }, { peers: { host: () => ({ id: X }) }, messages: {}, ends: { receive: (h, e) => D.E.receive(h, e) } });
    const all = Array.from({ length: 500 }, (_, i) => `q${i}`), v = verbs.get("peer.ended"); D.lines.length = 0; for (const id of all) D.ask(id, {}, { host: X });
    const p = v.params({ ends: [{ turn: "t1", at, kind: "limit", ids: all, answered: all }], news: [] }); v.handler(p, { peer: { id: X } }); v.handler(p, { peer: { id: X } });
    let more = ""; try { v.params({ ends: [{ turn: "t1", at, kind: "limit", ids: [...all, "r"] }] }); } catch (e) { more = e.message; }
    ok(D.lines.length === 1 && /and 499 more of yours/.test(D.said()[0]) && !JSON.parse(readFileSync(second, "utf8")).data.asked.length && /at most 500/.test(more), "one of 500 messages that an older host sends is taken whole, and said once; more than any host sends isn't", [D.said(), more]);
    D.E.stop();
  }
  {
    const D = desk("s2"); D.ask("m1"); D.fate.set("m1", turn("t1", "limit")); D.deaf = true; D.E.ended(B); const kept = D.left().asked.length; D.deaf = false; D.E.start(); D.E.start();
    ok(kept === 1 && D.said().length === 1 && !D.left().asked.length, "its sender can't be told now: it's kept, and told later, once", [kept, D.said()]);
    for (const [id, why] of [["l1", "late"], ["l2", "group"], ["l3", "said_again"], ["l4", "not_started"], ["l5", undefined]]) { D.ask(id); D.fate.set(id, { is: "dropped", ...(why ? { why } : {}) }); }
    D.E.ended(B); const l = D.said().slice(1);
    ok(l.length === 4 && /waited there for more than a day/.test(l[0]) && /aren't both in the group/.test(l[1]) && /couldn't be given to it\. Send it again if it matters/.test(l[2]) && /the person stopped it/.test(l[3]) && !D.left().asked.length, "one that its agent never had: why; and nothing of one whose words came again as another", l);
    D.ask("w1"); D.fate.set("w1", { is: "queued", soon: true }); D.E.ended(B); D.fate.set("w1", { is: "ended", end: { turn: "t5", at, kind: "limit", steps: 0, again: at + 9e6 } }); D.E.ended(B); D.E.ended(B); D.fate.set("w1", turn("t5", "limit")); D.E.start(); const w = D.said().slice(5);
    ok(w.length === 2 && /It goes on by itself at 20.*so don't send it again/.test(w[0]) && !/goes on by itself/.test(w[1]), "it goes on much later: said once; and, though no turn ended, that in the end it doesn't", w);
    D.ask("v1"); D.ask("v2", { expects: true }); D.E.forget(B); ok(D.said().length === 9 && D.said().slice(7).every((x) => /its chat was removed/.test(x)) && !D.left().asked.length, "its chat is removed: who wrote to it hears that", D.said().slice(7));
    D.E.stop();
  }
  {
    const hosts = [{ id: X, connected: true }], D = desk("s3", hosts), went = () => D.calls.filter((c) => c[1] === "peer.ended").flatMap((c) => c[2].ends);
    for (let i = 0; i < 150; i++) { D.E.took({ id: `d${i}`, host: X, orig: `o${i}`, from: "far", chat: B }); D.fate.set(`d${i}`, turn("t1", "limit")); }
    D.E.ended(B); await until(() => !D.left().out.length);
    ok(went().length === 2 && went().every((e) => e.ids.length <= 100) && new Set(went().flatMap((e) => e.ids)).size === 150, "very many from another host in one turn: its word of them stays within what a host takes", went().map((e) => e.ids.length));
    for (let i = 0; i < 101; i++) { D.E.took({ id: `u${i}`, host: X, orig: `v${i}`, from: "far", chat: B }); D.fate.set(`u${i}`, turn("t9", "host", { unsure: true })); }
    D.E.ended(B); await until(() => !D.left().out.length);
    const names = went().map((e) => e.turn); ok(names.join() === "t1,t1-100,t9-unsure,t9-unsure-100" && names.every((x) => /^[\w-]{1,60}$/.test(x)), "…each by a name that a host from before 0.1.31 takes too", names);
    D.says = () => ({ error: { code: ERR.UNKNOWN_METHOD, message: "?" } }); D.E.took({ id: "e1", host: X, orig: "p1", from: "far", chat: B }); D.fate.set("e1", turn("t2", "limit")); D.E.ended(B); await until(() => !D.left().out.length);
    ok(!D.left().out.length && !D.left().due.length, "a host from before this isn't told, and nothing piles up for it", D.left());
    D.says = () => ({ closed: {} }); D.E.took({ id: "e2", host: X, orig: "p2", from: "far", chat: B }); D.fate.set("e2", { is: "dropped", why: "restart" }); D.E.ended(B); const stays = D.left().due.length; D.fate.set("e2", { is: "dropped" }); D.E.ended(B); await sleep(30);
    ok(stays === 1 && D.left().out.length === 1 && D.left().out[0].end.never, "dropped there as its program broke off: it's brought again, and nothing is said; by the person's Stop: that is, once that host can be reached", D.left());
    D.ask("f1", { expects: true }, { host: X, is: "1".repeat(16) }); D.ask("f2", {}, { host: X }); D.ask("f3", { expects: true }, { host: X }); D.held.add("f3"); hosts.length = 0; D.E.start();
    ok(D.said().length === 1 && /@tests@big is on a host that doesn't work with this one any more, so you won't hear what became of your message .*"about f1"/.test(D.said()[0]) && D.left().asked.map((e) => e.id).join() === "f3", "that host is taken out: who waits for an answer from there hears it; what's still held here is messages.ts's to say", [D.said(), D.left().asked]);
    D.E.receive(X, [{ turn: "t9", at, kind: "limit", ids: ["f3"], says: "sk-ant-api03-" + "a".repeat(80) }]);
    ok(D.said().length === 2 && !/sk-ant/.test(D.said()[1]), "a key in another host's words is masked", D.said()[1]);
    D.E.stop();
  }
  {
    const hosts = [{ id: X, connected: true }], D = desk("s4", hosts);
    D.ask("m1", {}, { host: X }); D.E.receive(X, [{ turn: "t1", at, kind: "credit", ids: ["m1"] }]); D.ask("m2", {}, { host: X }); D.E.receive(X, [{ turn: "t2", at, kind: "stopped", ids: ["m2"] }]); D.E.stop(); D.open();
    ok(D.E.failed("m1") && !D.E.failed("m2"), "it failed on another host: known after a restart too, so the same words go again");
    // (an answer held on its way)
    const answer = (id, held) => { D.ask(id, { expects: true }); D.fate.set(id, { is: "runs", turn: `t${id}` }); D.E.answered(B, { chat: A }, held); }, well = (id) => { D.fate.set(id, turn(`t${id}`, null)); D.E.ended(B); }, n = () => D.said().filter((x) => /without an answer to you/.test(x)).length;
    D.held.add("r1"); answer("a1", "r1"); D.E.never("r1", "its deadline passed."); D.held.delete("r1"); well("a1"); const before = n();
    D.held.add("r2"); answer("a2", "r2"); well("a2"); const waits = n(); D.E.never("r2", "its deadline passed."); D.held.delete("r2"); const after = n();
    D.held.add("r3"); answer("a3", "r3"); well("a3"); D.held.delete("r3"); D.E.start(); const went = n();
    D.held.add("r4"); answer("a4", "r4"); D.E.answered(B, { chat: A }); D.E.never("r4", "its deadline passed."); D.held.delete("r4"); well("a4");
    ok(before === 1 && waits === 1 && after === 2 && went === 2 && n() === 2 && !D.left().asked.length, "an answer that waits to go and never does is none: its sender hears that the turn ended without one; one that goes is one", [before, waits, after, went, n(), D.left().asked]);
    // (a time its sender gave, between two looks: the host looks every 15 s)
    D.held.add("l1"); D.ask("l1", { after: 0.005 }); D.fate.set("l2", { is: "runs", turn: "t9" }); D.ask("l2", { after: 0.005 }); await sleep(500); D.held.delete("l1"); D.fate.set("l1", { is: "runs", turn: "t9" }); D.E.start();
    const late = D.said().filter((x) => /^\[not begun\]/.test(x)); ok(late.length === 1 && /about l1/.test(late[0]), "nothing had begun by the time its sender gave, and it began just after: that's said", late);
    // (into a turn there that hasn't read it)
    // (start: the host's regular look, every 15 s there. Its time may be past before the message is written down, on a busy computer)
    const heard = (id) => until(() => { D.E.start(); return D.said().at(-1).includes(`about ${id}`); });
    D.says = (h, m) => ({ result: { states: [{ state: "started", ends: true, unread: true }] } }); D.ask("u1", { after: 0.003 }, { host: X }); await heard("u1");
    ok(/^\[not begun\] .*about u1.*hasn't come to it/.test(D.said().at(-1)), "one that a turn on another host hasn't read yet: the same", D.said().at(-1));
    // (its host said that it had begun, and can't be asked since)
    D.says = () => null; D.ask("u2", { after: 0.003 }, { host: X }); D.E.begun?.("u2"); D.ask("u3", { after: 0.003 }, { host: X }); await heard("u3");
    const unasked = D.said().filter((x) => /about u[23]/.test(x)); ok(unasked.length === 1 && /about u3.*can't be asked now whether it has begun/.test(unasked[0]), "one that had begun on another host, which can't be asked since: nothing is said; of one that isn't known to have, it is", unasked);
    D.E.stop();
  }
  {
    // (which turn a message went into while one ran, and which goes on with which: chats/fates.ts)
    const F = new Fates(1), ev = (method, params, t = 2) => F.apply({ t, method, params }), msg = (id) => ev("chat.message", { id, author: "agent" }), begin = (turn, ids) => ev("turn.event", { turn_id: turn, messages: ids, event: { type: "turn_started" } }), end = (turn, kind) => ev("turn.event", { turn_id: turn, event: { type: "turn_finished", outcome: kind ? "failed" : "completed", ...(kind ? { kind } : {}) } });
    msg("a"); begin("t1", ["a"]); msg("b"); ev("chat.receipt", { id: "b", state: "delivered", turn_id: "t1" }); const into = F.fate("b").is; msg("c"); ev("chat.receipt", { id: "c", state: "delivered", turn_id: "t1" }); ev("chat.receipt", { id: "c", state: "read", turn_id: "t1" }); const read = F.fate("c").is; const news = end("t1", "limit");
    ok(into === "queued" && read === "runs" && news === true && F.fate("a").end.kind === "limit" && F.fate("c").end.turn === "t1" && F.fate("b").is === "queued", "one put into a turn that runs is that turn's only once it's read there", [F.fate("a"), F.fate("b"), F.fate("c")]);
    begin("t2", ["b"]); F.moved("t1", "t2"); const moved = [F.fate("a").is, F.fate("b").turn]; F.back("t2"); const back = F.fate("a").end?.turn; F.moved("t1", "t2"); end("t2", null);
    ok(moved.join() === "runs,t2" && back === "t1" && F.fate("a").end.turn === "t2" && F.fate("a").end.kind === null, "a turn that goes on with another has its messages; if its agent never had that, they're the other's again", [moved, back, F.fate("a")]);
    ev("chat.stop", { turn_id: "t1" }); msg("z"); ev("chat.receipt", { id: "z", state: "dropped" }); ok(F.fate("z").is === "dropped" && F.fate("nobody") === null && F.fate("a", { turn: "t2", soon: true }).soon === true, "dropped, not known, and about to go on");
  }
}

await part("on two hosts", async () => {
  const TOKEN = `ends-${crypto.randomUUID()}`, port = await freePort(), url = `ws://127.0.0.1:${port}`, tokens = join(home, "tokens.json");
  writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(TOKEN), account: "acct-me" }] });
  const relay = spawnTracked(process.execPath, [new URL("../src/relay/main.ts", import.meta.url).pathname, "--port", String(port), "--origin", url, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((r) => relay.stdout.on("data", (b) => /listening/.test(String(b)) && r()));
  // (…a test's own hand: B's answer to peer.ended gets lost; or B is from before any of this)
  const register = VerbTable.prototype.register; let lose = 0, times = 0, older = false, refuses = false;
  VerbTable.prototype.register = function (v) {
    register.call(this, v.name === "peer.ended" ? { ...v, handler: async (p, c) => { times++; const r = await v.handler(p, c); if (lose-- > 0) throw new Error("lost"); return r; } }
      : v.name === "peer.message" ? { ...v, handler: async (p, c) => { if (refuses) return { no: "repeat" }; const r = await v.handler(p, c), { ends: _, ...x } = r; return older ? x : r; } } : v);
  };
  const go = (dir, name) => start(dir, name, { relay: { url, token: TOKEN } }), id = (H) => H.transport.keys.id, on = (H) => H.peers.list().hosts.some((x) => x.connected);
  let A = go("a", "Studio"), B = go("b", "Big server"); await until(() => A.transport.link.up && B.transport.link.up, 15_000);
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), dev = newDevice();
  const word = async (H, name) => { const r = { v: 2, kind: "host", of: b64u(H.transport.keys.noise.raw), after: [], n: 1, by: { key }, data: { id: id(H), name, linked: true } }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
  const intro = [await word(A, "Studio"), await word(B, "Big server")];
  for (const H of [A, B]) { const { client } = await pairedClient({ url: `${url}/v1/connect?host=${id(H)}`, hostId: id(H), hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", code: H.pairingLink().code }); await client.call("global.hello", { key }); await client.call("global.give", { records: intro }); await client.call("device.leave", {}); await client.closed; }
  ok(await until(() => on(A) && on(B), 15_000), "two hosts, connected");
  const boss = agent(A, "boss"), near = agent(A, "near", ["private"]), w = agent(B, "worker", ["work", "private"]), x = agent(B, "coder", ["work"], "codex"), to = "worker@big-server";
  let seen = 0; const next = async (want = 1, ms) => { const l = (await settled(A, boss, seen + want, want ? ms : 1)).slice(seen); seen += l.length; return l; };

  await send(A, boss, to, "do:step hi"); await until(() => ends(B, w).length === 1); let l = await next(0);
  ok(!l.length, "it ended well there, and no answer was asked for: nothing is said", l);
  await send(A, boss, to, "do:step hi again", { expect_reply: true }); l = await next();
  ok(l.length === 1 && /^\[turn ended\] @worker@big-server finished its turn without an answer to you\./.test(l[0]) && !/wrote last/.test(l[0]), "…asked for, and none sent: said, by the name it's written to by", l);
  // (the one that asked, and the one that answers, have other names by then)
  await send(A, boss, to, "do:gate-m reply", { expect_reply: true }); await works(B, w); A.messages.setAgent(boss, { handle: "chief" }); B.messages.setAgent(w, { handle: "hand" }); await tool(B, w, "list_agents"); await sleep(300);
  const back = await send(B, w, "chief@studio", "here it is"); open("m"); await idle(B, w); l = await next(0);
  ok(/^Delivered/.test(back) && !l.length && !file("a").asked.length, "answered in that turn, and both have another name since: nothing is said", [back, l, file("a").asked]);
  B.messages.setAgent(w, { handle: "worker" }); A.messages.setAgent(boss, { handle: "boss" });
  lose = 1; times = 0; await send(A, boss, to, "do:step,limit work"); l = await next();
  ok(l.length === 1 && /@worker@big-server's turn was cut short: usage limit reached\. The provider said: "/.test(l[0]), "cut short there: why, and the provider's words", l);
  await until(() => !file("b").out.length, 10_000); await sleep(300); l = await next(0);
  ok(!file("b").out.length && times >= 2 && !l.length, "…that host's word got lost on its way back, so it came twice: said once", [times, l]);
  // ---- the same words again
  { const say = () => tool(A, boss, "send_message", { to, text: "do:gate-same,step,credit the harbour" }), k = ends(B, w).length, first = await say(); await works(B, w); const runs = await say(); open("same"); await next(); const after = await say(); await until(() => ends(B, w).length === k + 2); await next();
    const well = () => tool(A, boss, "send_message", { to, text: "do:step the lighthouse" }); await well(); await until(() => ends(B, w).length === k + 3); await idle(B, w); const twice = await well(); await sleep(300);
    ok(/^Delivered to /.test(first) && /isn't sent twice|already waits/.test(runs) && /^Delivered to /.test(after) && !/twice/.test(after) && /isn't sent twice/.test(twice) && ends(B, w).length === k + 3, "the same words again: once while that turn runs, or when it ended well; a new message once it has failed", [first, runs, after, twice, ends(B, w).length - k]); }
  // ---- …after this host started again; and one that a turn there hasn't read
  { const say = () => tool(A, boss, "send_message", { to, text: "do:step,credit the orchard" }), k = ends(B, w).length; await say(); await next(); A.stop(); A = go("a", "Studio"); await until(() => on(A) && on(B), 15_000); const again = await say(); await until(() => ends(B, w).length === k + 2, 5000); await next();
    ok(/^Delivered to @[^ ]+\.$/.test(again) && ends(B, w).length === k + 2, "…also over a restart of the sender's host", again);
    await send(A, near, to, "do:gate-unread reply"); await works(B, w); const at0 = lines(A, boss).length; await send(A, boss, to, "and this", { tell_after_minutes: 0.01 }); l = await next(1, 5000); const queued = B.chats.became(w, log(B, w).filter((e) => e.method === "chat.message").at(-1).params.id); open("unread"); await idle(B, w); await until(() => !B.chats.isRunning(w), 5000);
    ok(l.length === 1 && lines(A, boss).length === at0 + 1 && /^\[not begun\] @worker@big-server hasn't begun on your message/.test(l[0]), "one that a turn there hasn't come to by the time its sender gave: said, once", [l, queued]); }
  // ---- an answer that this host doesn't take; and a time given for one that begins at once
  { await send(A, boss, to, "do:gate-no reply", { expect_reply: true, tell_after_minutes: 5 }); await works(B, w); await until(() => file("a").asked.at(-1)?.after === undefined, 3000); const began = file("a").asked.at(-1);
    refuses = true; const said = await send(B, w, "boss@studio", "here is the answer"); refuses = false; open("no"); await idle(B, w); l = await next();
    ok(/^Not delivered/.test(said) && l.length === 1 && /finished its turn without an answer to you/.test(l[0]), "an answer that was refused at its asker's host is none", [said, l]);
    ok(began?.expects && began.after === undefined, "one whose host says that it has begun: no time runs for it any more", began); }
  // ---- what one there does now
  await send(A, near, to, "do:step,network private"); await settled(A, near, 1);
  // (another host is asked who's there every ten seconds at most, and may have been just before)
  let list = ""; for (let k = 0; k < 60 && !/@worker@big-server [^\n]*; stopped/.test(list); k++) { if (k) await sleep(250); list = await tool(A, boss, "list_agents"); }
  const mine = await tool(A, near, "list_agents");
  ok(/@worker@big-server \(tags: work\) on another host; stopped less than a minute ago \(20[^)]*\): couldn't reach the provider[^\n]*hasn't answered [^\n]*@boss \((\d messages, the first of )?20/.test(list) && !/@near|private/.test(list) && /@near \(20/.test(mine), "list_agents: what that one does, and whose message it hasn't answered, only of those who share a tag with the one who asks", [list, mine]);
  // (what it wrote last: where the person has agents read other chats on both hosts, and to a rented model only by their choice)
  // (a tag of its own each time, so that the other host is asked anew)
  const shown = [], anew = (i) => A.messages.setAgent(boss, { tags: ["work", `t${i}`] });
  for (const [here, there] of [[true, true], [false, true], [true, false], [false, false]]) {
    A.xchat.setAgents(here); B.xchat.setAgents(there); anew(shown.length);
    shown.push([here, there, /@worker@big-server [^\n]*; wrote last: "/.test(await tool(A, boss, "list_agents"))]);
  }
  A.xchat.setAgents(true); B.xchat.setAgents(true); anew("on");
  ok(shown.every(([here, there, is]) => is === (here && there)), "…what it wrote last, only if both hosts let agents read other chats", shown);
  const its = A.chats.openModelsOf; A.chats.openModelsOf = (c) => (c === boss ? ["a-rented-model"] : its.call(A.chats, c)); const rented = await tool(A, boss, "list_agents"); delete A.chats.openModelsOf;
  A.messages.setAgent(boss, { tags: ["work"] });
  ok(/@worker@big-server [^\n]*; stopped/.test(rented) && !/@worker@big-server [^\n]*wrote last/.test(rented) && /@worker@big-server [^\n]*; wrote last: "/.test(await tool(A, boss, "list_agents")), "…and not to a rented model that the person doesn't let read other chats", rented);
  // ---- this host is away as it ends there
  await send(A, boss, "coder@big-server", "do:gate-n,step,credit far", { expect_reply: true }); await works(B, x); A.stop(); await until(() => !on(B), 10_000); open("n"); await idle(B, x); await sleep(300);
  const kept = file("b").out.length; B.stop(); B = go("b", "Big server"); A = go("a", "Studio"); l = await next(1, 20_000);
  ok(kept === 1 && l.length === 1 && /@coder@big-server's turn was cut short: out of credit/.test(l[0]), "it ends while the sender's host is away, and its own starts again: kept there, and said once both are back", [kept, l]);
  // ---- that host goes away with it
  await until(() => on(A) && on(B), 15_000); await send(A, boss, "coder@big-server", "do:gate-o,step waits", { expect_reply: true }); await send(A, near, to, "do:gate-o plain"); await works(B, x); B.stop(); l = await next(1, 15_000); await sleep(900);
  ok(l.length === 1 && lines(A, boss).length === seen && /^\[can't be reached\] big-server, where @coder@big-server is, hasn't been connected since 20.*may still work there: don't send it again\. You hear what became of it when that host is back/.test(l[0]), "that host goes away after it had the message: who waits for an answer hears it, once, after a while", l);
  ok(lines(A, near).length === 1, "…and nobody who doesn't", lines(A, near));
  open("o"); B = go("b", "Big server"); l = await next(1, 20_000);
  ok(l.length === 1 && /@coder@big-server('s turn was cut short: its host stopped| finished its turn without an answer)/.test(l[0]), "…it's back: what became of it is said", l);
  // ---- an older one
  await until(() => on(A) && on(B), 15_000); older = true; const s = [await send(A, boss, to, "do:step old", { expect_reply: true }), await send(A, boss, to, "do:step old, too")];
  ok(/^Delivered .* big-server has an older version of this host, which can't say when a turn ends: expect_reply does nothing there\.$/.test(s[0]) && /^Delivered to @worker@big-server\.?( |:|$)/.test(s[1]) && !/older version/.test(s[1]), "an older host there can't say it: its sender is told so at once, if it asked", s);
  older = false;
  // ---- its word is data
  const say = (H, p) => H.peers.call(id(H === B ? A : B), "peer.ended", p), odd = await say(B, { ends: [{ turn: "zz", at: 5, kind: "a kind of tomorrow", ids: ["am-nobody"], says: "x" }] }), wrong = await say(B, { ends: [{ turn: "zz", ids: "all" }] }); l = await next(0);
  ok(odd.result && wrong.error && !l.some((y) => /zz|nobody/.test(y)), "what it says of a message that wasn't sent there is nothing, and what isn't in its form is refused", [odd, wrong]);
  A.stop(); B.stop(); relay.kill();
});
done();
