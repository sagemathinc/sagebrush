// A chat whose provider refuses it, or that is too long for its model: the person has its agent start with an empty context
// and go on (chats.ts clearAndGoOn, turnends.ts mayStartAfresh). What the agent is told, when it's offered, and hosts killed
// in between. Whole hosts, with stand-ins for the agents' programs (host/test/stubs).
//   bun host/test/test-clear-and-go-on.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf, wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("clear-and-go-on");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, waits = [300, 300]) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, "w"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, waits } });
const down = (as = "") => writeFileSync(join(home, "down"), as), up = () => rmSync(join(home, "down"), { force: true });
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ turn: e.params.turn_id, ...e.params.event }));
const hosts = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params);
const stopped = (H, chat) => H.chats.list().find((c) => c.id === chat).stopped;
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order: {id, text}, id being the session. */
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l));
const of = (word) => told().filter((x) => x.text.includes(word)), times = (s, x) => s.split(x).length - 1;
const HEAD = /^\[From this host \(Sagebrush\): the person cleared your context and asks you to go on/m;

for (const kind of ["claude", "codex"]) await part(`${kind}: with its last messages, and without`, async () => {
  const H = start(kind), c = agent(H, `${kind}-full`, kind), word = `${kind}-kiln`;
  person(H, c, `do:step,full build the ${word}`); await ended(H, c, 1);
  const s = stopped(H, c), before = told().at(-1);
  ok(s.kind === "full" && s.afresh === true && stoppedOf({ stopped: s }).afresh === true, "a chat that's too long may be cleared to go on", s);
  ok(await H.chats.clearAndGoOn(c, s.turn, true), "…done"); await ended(H, c, 2);
  const [m] = hosts(H, c), g = told().at(-1);
  ok(HEAD.test(g.text) && g.text.includes("with your last messages, as this chat had become too long for your model") && g.text.includes(`You are @${kind}-full.`) && /Your last turn had begun a step already\. Its commands may have run/.test(g.text), "its agent is told what happened, and who it is", g.text);
  ok(times(g.text, `do:step,full build the ${word}`) === 1 && /The steps your last turn had begun, as Sagebrush saw them:\n> .*\(done\)/.test(g.text) && g.text.includes(`The person had written:\n> do:step,full build the ${word}`), "…with the message, once, and the steps", g.text);
  ok(g.id !== before.id, "…in a session of its own", [before.id, g.id]);
  ok(wokenBy(m.text) === "Its agent goes on with an empty context, and was given your last message again" && !m.text.includes(word), "the chat has one line of it", m.text);
  // (the same message fills it again)
  ok(stopped(H, c)?.afresh && await H.chats.clearAndGoOn(c, stopped(H, c).turn, false), "too long again: it can be done again"); await ended(H, c, 3);
  const g3 = told().at(-1), m3 = hosts(H, c).at(-1);
  ok(HEAD.test(g3.text) && !g3.text.includes(word) && /had begun 2 steps already/.test(g3.text) && !/The steps your last/.test(g3.text) && ends(H, c)[2].outcome === "completed", "without its last messages: none of their words, only that steps had begun", g3.text);
  ok(wokenBy(m3.text) === "Its agent goes on with an empty context" && !stopped(H, c), "…and it ended well: nothing is offered any more", [m3.text, stopped(H, c)]);
  person(H, c, "and now paint it"); await ended(H, c, 4);
  ok(told().at(-1).id === g3.id && !told().at(-1).text.includes(word), "the next message is an ordinary one", told().at(-1));
  H.stop();
});
for (const kind of ["claude", "codex"]) await part(`${kind}: with the person's own words`, async () => {
  const H = start(`note-${kind}`), c = agent(H, `${kind}-note`, kind), word = `${kind}-anvil`;
  person(H, c, `do:step,filter secret ${word}`); await ended(H, c, 1); const s = stopped(H, c);
  const begin = H.chats.afreshNote(c, s.turn);
  ok(/^Your context was emptied, .*By this computer's record you .*Look at what is there/.test(begin) && !begin.includes(word) && !begin.includes("secret"), "a beginning for them: what the log knows, and nothing that was said", begin);
  ok(H.chats.afreshNote(c, "nosuch") === "" && H.chats.whyNot(c, "nosuch") === "gone", "not for another turn");
  ok(await H.chats.clearAndGoOn(c, s.turn, false, { text: "Your job is the north gate." }), "cleared, with a note"); await ended(H, c, 2);
  const g = told().at(-1), m = log(H, c).filter((e) => e.method === "chat.message" && e.params.id === `note-${s.turn}`), cl = log(H, c).find((e) => e.method === "chat.cleared");
  ok(ends(H, c).length === 2 && times(g.text, "Your job is the north gate.") === 1 && !g.text.includes(word) && /the person cleared your context .* The message below is theirs, for you to begin with\. /.test(g.text) && g.text.includes(`You are @${kind}-note.`), "its agent is given it in one turn, and told that its context was cleared", g.text);
  ok(m.length === 1 && m[0].params.author === "person" && m[0].params.text === "Your job is the north gate." && !hosts(H, c).length && !JSON.stringify(cl.params).includes("north gate"), "in the chat it's the person's message, once, and no line of the host's", [m, hosts(H, c), cl]);
  ok(!H.chats.get(c).meta.goes?.note && !await H.chats.clearAndGoOn(c, s.turn, false, { text: "Again." }) && H.chats.whyNot(c, s.turn) === "done" && !told().some((x) => x.text.includes("Again.")), "a second press does nothing, and it's said that it was done", H.chats.whyNot(c, s.turn));
  // ---- with the messages it had, too
  person(H, c, `do:full build the ${word}`); await ended(H, c, 3);
  await H.chats.clearAndGoOn(c, stopped(H, c).turn, true, { text: "Begin with the roof." }); await ended(H, c, 4); const b = told().at(-1).text;
  ok(times(b, "Begin with the roof.") === 1 && times(b, `do:full build the ${word}`) === 1, "with the messages it had: both, each once", b);
  person(H, c, "do:filter two"); await ended(H, c, 5); const two = stopped(H, c)?.turn ?? ends(H, c).at(-1).turn; person(H, c, "do:filter three"); await ended(H, c, 6);
  ok(!await H.chats.clearAndGoOn(c, two, false) && H.chats.whyNot(c, two) === "newer", "another turn began since: that's what is said", H.chats.whyNot(c, two));
  H.stop();
});
await part("when it's offered", async () => {
  const H = start("when", []), c = agent(H, "when");
  person(H, c, "do:network fetch"); await ended(H, c, 1); const s1 = stopped(H, c);
  ok(s1.kind === "network" && !s1.afresh && !await H.chats.clearAndGoOn(c, s1.turn, true), "not after another fault", s1);
  person(H, c, "do:filter one"); await ended(H, c, 2); const s2 = stopped(H, c);
  ok(s2.afresh && !s2.stuck, "after one refusal", s2);
  person(H, c, "do:filter two"); await ended(H, c, 3); const s3 = stopped(H, c);
  ok(s3.afresh && s3.stuck, "…and after two", s3);
  ok(!await H.chats.clearAndGoOn(c, s2.turn, true) && !log(H, c).some((e) => e.method === "chat.cleared"), "never for an older turn than the last: nothing is cleared");
  person(H, c, "do:network three"); await ended(H, c, 4); const s4 = stopped(H, c);
  ok(s4.kind === "network" && s4.stuck && s4.afresh, "a refused chat whose next turn met another fault", s4);
  H.watches.setPaused(true);
  const twice = await Promise.all([H.chats.clearAndGoOn(c, s4.turn, false), H.chats.clearAndGoOn(c, s4.turn, false)]); await ended(H, c, 5);
  ok(twice.join() === "true,false" && hosts(H, c).length === 1 && ends(H, c)[4].outcome === "completed", "pressed twice it's done once, also while wake-ups are paused", [twice, hosts(H, c)]);
  H.watches.setPaused(false);
  person(H, c, "do:filter five"); await ended(H, c, 6);
  ok(!stopped(H, c).stuck, "the refusals before don't count in the new context", stopped(H, c));
  await H.chats.clear(c); await sleep(200);
  ok(!stopped(H, c) && ends(H, c).length === 6, "an ordinary Clear context starts nothing", stopped(H, c));
  H.stop();
});
await part("what wakes a refused chat waits", async () => {
  const boot = () => start("wakes", []); let H = boot(); const c = agent(H, "wakes"), says = () => log(H, c).filter((e) => e.method === "chat.notice" && e.params.held).length, woke = () => hosts(H, c).filter((m) => /marker-/.test(m.text)).length;
  const wake = (what) => H.watches.wakeSaved(c, `[job j00000001 "build"] ended after 2 min: exit 0. marker-${what}`, `job:${what}:end`);
  person(H, c, "do:filter one"); await ended(H, c, 1); wake("one"); await sleep(600);
  ok(woke() === 0 && H.watches.held().find((x) => x.conversation === c)?.n === 1, "refused once: a wake waits already", [woke(), H.watches.held()]);
  person(H, c, "do:filter two"); await ended(H, c, 2); wake("two"); await until(() => says(), 5000); wake("three"); await sleep(600);
  const h = H.watches.held().find((x) => x.conversation === c);
  ok(woke() === 0 && says() === 2 && h?.n === 3 && h.reason === "refused" && ends(H, c).length === 2, "refused twice in a row: they wait, with the reason, no turn is spent on them, and the chat says so once for each refusal", [woke(), log(H, c).filter((e) => e.method === "chat.notice"), h]);
  H.stop(); H = boot(); await sleep(600);
  ok(woke() === 0 && says() === 2 && H.watches.held()[0]?.reason === "refused", "…also after the host's restart", [woke(), says(), H.watches.held()]);
  await H.chats.clearAndGoOn(c, stopped(H, c).turn, false); await until(() => woke() === 1, 8000); await until(() => !H.chats.isRunning(c));
  const m = hosts(H, c).at(-1).text, l = hosts(H, c).map((x) => HEAD.test(x.text));
  ok(/marker-one/.test(m) && /marker-two/.test(m) && /marker-three/.test(m) && l.join() === "true,false" && !H.watches.held().length, "its context cleared: it goes on first, then they come, together", hosts(H, c));
  H.stop();
});
await part("an answer that wasn't read, and a passing fault after it", async () => {
  const H = start("fault"), c = agent(H, "fault");
  person(H, c, "do:full draw the heron"); await ended(H, c, 1);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, true); await ended(H, c, 2);
  const e = ends(H, c)[1]; up();
  ok(e.kind === "overloaded" && e.again?.n === 1, "cut short by a passing fault, it goes on by itself: the first of its tries", e);
  await ended(H, c, 3); const g = told().at(-1).text;
  ok(times(g, "draw the heron") === 1 && /The person had cleared your context before that turn/.test(g), "…with the message still, and knowing that its context was cleared", g);
  H.stop();
  const Q = start("asked"), d = agent(Q, "asked");
  person(Q, d, "decide the glaze"); await ended(Q, d, 1); Q.chats.ask(d, [{ text: "Which colour?" }]);
  down("full"); Q.chats.answer(d, "q1", { id: "a1", text: "teal" }); await ended(Q, d, 2); up();
  ok(Q.chats.openQuestions(d).length === 1, "an answer its agent never had: the question is open", Q.chats.openQuestions(d));
  await Q.chats.clearAndGoOn(d, stopped(Q, d).turn, true); await ended(Q, d, 3); const t = told().at(-1).text;
  ok(t.includes('The person had answered your question "Which colour?":\n> teal') && !Q.chats.openQuestions(d).length, "an answer goes with its question, which isn't open again", t);
  Q.stop();
});
for (const kind of ["claude", "codex"]) for (const again of [true, false]) await part(`${kind}: the next messages after its going on failed, ${again ? "with" : "without"} its last messages`, async () => {
  const dir = `${kind}-next-${again}`, word = `${kind}-${again}-loom`; let H = start(dir, []); const c = agent(H, dir, kind);
  person(H, c, `do:step,full mend the ${word}`); await ended(H, c, 1);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, again); await ended(H, c, 2);
  person(H, c, "oil the hinge"); await ended(H, c, 3); up();
  H.stop(); H = start(dir, []);
  person(H, c, "sweep the floor"); await ended(H, c, 4); const g = told().at(-1).text, [, second, third] = ends(H, c);
  ok(second.unanswered && third.unanswered && times(g, "oil the hinge") === 1 && times(g, "sweep the floor") === 1 && g.indexOf("sweep the floor") < g.indexOf("oil the hinge"), "what its agent never got comes with the next message, once", [second, third, g]);
  ok(times(g, word) === (again ? 1 : 0) && /The (steps|last)[^]*\(done\)/.test(g) === again && /The person had cleared your context before that/.test(g) && g.includes(`You are @${dir}.`), again ? "…with what it was to be given again, and it's told that its context was cleared" : "…with nothing of what was cut away, and it's told that its context was cleared", g);
  person(H, c, "lock the door"); await ended(H, c, 5); const l = told().at(-1).text;
  ok(!/oil the hinge|cleared your context/.test(l) && !l.includes(word), "the message after that is an ordinary one", l);
  H.stop();
});
await part("its going on failed, and the person writes: with nothing to give again", async () => {
  const H = start("bare", []), c = agent(H, "bare", "codex");
  person(H, c, "do:step,full weigh the anvil"); await ended(H, c, 1);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, false); await ended(H, c, 2); up();
  person(H, c, "stack the wood"); await ended(H, c, 3); const g = told().at(-1).text;
  ok(/the person cleared your context before this, and asked you to go on\./.test(g) && !/request below|anvil|\(done\)/.test(g) && times(g, "stack the wood") === 1, "it hears that its context was cleared, and of no request below when there's none", g);
  person(H, c, "do:step,full weigh the scales"); await ended(H, c, 4);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, true); await ended(H, c, 5);
  await H.chats.clear(c); up(); person(H, c, "count the nails"); await ended(H, c, 6);
  ok(!/scales|cleared your context|request below/.test(told().at(-1).text), "cleared once more, by an ordinary Clear context: nothing of it comes back", told().at(-1).text);
  H.stop();
});
await part("not signed in as it's to go on", async () => {
  const H = start("signin"), c = agent(H, "out");
  person(H, c, "do:full sort the shells"); await ended(H, c, 1);
  writeFileSync(process.env.STUB_OUT, ""); await H.chats.clearAndGoOn(c, stopped(H, c).turn, true); await ended(H, c, 2);
  const s = stopped(H, c); rmSync(process.env.STUB_OUT); const before = of("sort the shells").length; H.chats.signedIn("claude"); await ended(H, c, 3);
  const l = of("sort the shells").slice(before);
  ok(s.kind === "signin" && !s.afresh && l.length === 1 && HEAD.test(l[0].text) && times(l[0].text, "sort the shells") === 1, "it waits for the sign-in, then goes on with the same, once", [s, l]);
  H.stop();
});
for (const [kind, again] of [["claude", false], ["claude", true], ["codex", false]]) await part(`${kind}${again ? ", with its last messages" : ""}: another message comes first`, async () => {
  let H = start(`first-${kind}${again}`), c = agent(H, `first-${kind}${again}`, kind);
  person(H, c, "do:step,full glue the vase"); await ended(H, c, 1);
  writeFileSync(process.env.STUB_OUT, ""); await H.chats.clearAndGoOn(c, stopped(H, c).turn, again); await ended(H, c, 2); H.stop(); rmSync(process.env.STUB_OUT);
  H = start(`first-${kind}${again}`); person(H, c, `the first-${kind}${again} news`); await until(() => of(`the first-${kind}${again} news`).length, 10_000); await ended(H, c, 3);
  const g = of(`the first-${kind}${again} news`)[0].text;
  ok(/the person cleared your context and asked you to go on, as this chat had become too long for your model\. The message below came before you could\. You are @first-/.test(g) && /you don't have it\. Look at your notes and your folder .* ask the person\. Your last turn had begun a step already\. Its commands may/.test(g) && times(g, "cleared your context") === 1, "not signed in as it was to go on, then the host started anew and another message came: that says that its context was cleared, and what to do", g);
  ok(times(g, "glue the vase") === (again ? 1 : 0), again ? "…with what its last turn had, once" : "…and nothing of what its last turn had", g);
  H.stop();
});
await part("cut short after that, and another message comes", async () => {
  const H = start("later", [60_000]), c = agent(H, "later");
  person(H, c, "do:full rake the leaves"); await ended(H, c, 1);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, false); await ended(H, c, 2); up();
  person(H, c, "the later news"); await ended(H, c, 3); const g = of("the later news")[0].text;
  ok(/your last turn was cut short at .*\. The message below came before you could go on with it\. The person had cleared your context before that turn\. You are @later\. What was said/.test(g) && !g.includes("rake the leaves"), "a passing fault cut that turn short: the next message says both", g);
  H.stop();
});
for (const again of [false, true]) await part(`no try left${again ? ", with its last messages" : ""}, and another message comes`, async () => {
  let H = start(`none${again}`, []), c = agent(H, "none", "codex"); const word = `none-${again}`;
  person(H, c, `do:full rake the ${word} leaves`); await ended(H, c, 1);
  down(); await H.chats.clearAndGoOn(c, stopped(H, c).turn, again); await ended(H, c, 2); up(); H.stop();
  const e = ends(H, c)[1]; H = start(`none${again}`, []); person(H, c, `the ${word} news`); await ended(H, c, 3); const g = of(`the ${word} news`)[0].text;
  ok(e.kind === "overloaded" && e.unanswered && times(g, "cleared your context before") === 1 && /You are @none\. What was said here before .* Look at your notes and your folder/.test(g), "its agent never had what it was told: the next message says it", [e, g]);
  ok(times(g, `rake the ${word} leaves`) === (again ? 1 : 0), again ? "…with what its last turn had, once" : "…and nothing of what its last turn had", g);
  H.stop();
});
await part("a host killed in between", async () => {
  const H = start("kill"), c = agent(H, "kill"), l = H.chats.get(c), append = l.append, at = [];
  person(H, c, "do:full mend the gate"); await ended(H, c, 1);
  l.append = (...a) => { const r = append.apply(l, a), [m, p] = a; const k = m === "chat.cleared" ? "as it was cleared" : m === "chat.message" ? "with its message written" : p.event?.type === "turn_started" ? "with its turn begun" : null; if (k && !at.includes(k)) { cpSync(join(home, "kill"), join(home, `kill-${at.length}`), { recursive: true }); at.push(k); } return r; };
  const save = l.saveMeta; l.saveMeta = (m) => { save.call(l, m); if (m.cleared && !at.includes("before its log says that it was cleared")) { cpSync(join(home, "kill"), join(home, `kill-${at.length}`), { recursive: true }); at.push("before its log says that it was cleared"); } };
  await H.chats.clearAndGoOn(c, stopped(H, c).turn, true); await ended(H, c, 2); H.stop();
  ok(at.length === 4, "killed at four places", at);
  for (const [i, k] of at.entries()) {
    const was = of("mend the gate").length, D = start(`kill-${i}`); await until(() => of("mend the gate").length > was, 10_000); await until(() => !D.chats.isRunning(c), 10_000); await sleep(400);
    const got = of("mend the gate").slice(was);
    ok(got.length === 1 && HEAD.test(got[0].text) && times(got[0].text, "mend the gate") === 1, `killed ${k}: it goes on after the start, once`, [got, log(D, c).slice(-8)]); D.stop();
  }
});
await part("a note that can't be written down yet", async () => {
  const seen = [];
  const H = start("nwaits"), c = agent(H, "nwaits"), l = H.chats.get(c), append = l.append, row = () => H.chats.list().find((x) => x.id === c); let full = false, tried = 0;
  person(H, c, "do:full mend the roof"); await ended(H, c, 1); const t = stopped(H, c).turn;
  l.append = (...a) => { if (a[0] === "chat.cleared") full = true; else if (full && a[0] === "chat.message") { tried++; throw new Error("no space"); } return append.apply(l, a); };
  const list = H.chats.o.onList; H.chats.o.onList = () => { list?.(); const w = row()?.noteWaits === true; if (seen.at(-1) !== w) seen.push(w); };
  ok(!row().noteWaits && await H.chats.clearAndGoOn(c, t, false, { text: "Sand the bench." }) && row().noteWaits === true && !of("Sand the bench").length, "cleared, and the list says that the note still waits", row());
  await until(() => tried > 1, 10_000); full = false; await ended(H, c, 2);
  ok(!row().noteWaits && of("Sand the bench").length === 1 && log(H, c).filter((e) => e.params.id === `note-${t}` && e.method === "chat.message").length === 1, "it's tried again, and given once", [row(), tried]);
  ok(seen.join() === "false,true,false", "a page is told as that begins, and as it ends", seen);
  H.stop();
});
await part("a host killed as it was cleared with a note", async () => {
  const H = start("nkill"), c = agent(H, "nkill"), l = H.chats.get(c), append = l.append, save = l.saveMeta, at = [];
  person(H, c, "do:full mend the fence"); await ended(H, c, 1); const t = stopped(H, c).turn;
  const copy = (k) => { if (!at.includes(k)) { cpSync(join(home, "nkill"), join(home, `nkill-${at.length}`), { recursive: true }); at.push(k); } };
  l.append = (...a) => { const r = append.apply(l, a), [m, p] = a; if (m === "chat.cleared") copy("as it was cleared"); else if (m === "chat.message") copy("with the note written"); else if (p.event?.type === "turn_started") copy("with its turn begun"); return r; };
  l.saveMeta = (m) => { save.call(l, m); if (m?.cleared) copy("before its log says that it was cleared"); };
  await H.chats.clearAndGoOn(c, t, false, { text: "Paint the hayloft." }); await ended(H, c, 2); H.stop();
  ok(at.length === 4, "killed at four places", at);
  for (const [i, k] of at.entries()) {
    const was = of("Paint the hayloft").length, D = start(`nkill-${i}`); await until(() => of("Paint the hayloft").length > was, 10_000); await until(() => !D.chats.isRunning(c), 10_000); await sleep(400);
    const got = of("Paint the hayloft").slice(was), m = log(D, c).filter((e) => e.method === "chat.message" && e.params.id === `note-${t}`);
    ok(got.length === 1 && times(got[0].text, "Paint the hayloft") === 1 && m.length === 1 && m[0].params.author === "person", `killed ${k}: the agent has the person's words after the start, once`, [got, log(D, c).slice(-8)]); D.stop();
  }
});
/** The note can't be written for as long as `shut` is set; the host's own next try isn't due while the test runs. */
const noteShut = async (dir, text) => {
  const H = start(dir), c = agent(H, dir), l = H.chats.get(c), append = l.append, S = { H, c, l, shut: true, row: () => H.chats.list().find((x) => x.id === c) };
  H.chats.times.blocked = 600_000;
  person(H, c, "do:full mend the roof"); await ended(H, c, 1); S.t = stopped(H, c).turn;
  l.append = (...a) => { if (S.shut && a[0] === "chat.message") throw new Error("no space"); return append.apply(l, a); };
  S.cleared = await H.chats.clearAndGoOn(c, S.t, false, { text });
  S.notes = (X = H) => log(X, c).filter((e) => e.params.id === `note-${S.t}`).map((e) => (e.method === "chat.message" ? `${e.params.author}: ${e.params.text}` : e.params.state));
  return S;
};
await part("another message comes before such a note could be written", async () => {
  const S = await noteShut("nbefore", "Sand the red bench."), { H, c } = S; let said = "";
  ok(S.cleared && S.row().noteWaits === true, "the note waits", S.row());
  try { person(H, c, "and paint the red chair"); } catch (e) { said = e.message; }
  ok(/wasn't taken: what you wrote for the empty context comes first/.test(said) && !H.chats.isRunning(c) && H.chats.goesOnAt(c)?.turn === S.t && S.row().noteWaits === true, "nothing can be written yet: that message isn't taken, and the note goes on waiting", [said, H.chats.goesOnAt(c)]);
  S.shut = false; person(H, c, "and paint the red chair");
  await until(() => of("paint the red chair").length && !H.chats.isRunning(c), 15_000); await sleep(300);
  const all = told().map((x) => x.text).join("\n@@\n");
  ok(of("Sand the red bench").length === 1 && of("paint the red chair").length === 1 && times(all, "Sand the red bench") === 1 && times(all, "paint the red chair") === 1 && all.indexOf("Sand the red bench") < all.indexOf("paint the red chair"), "its agent is given both, each once, the note first", all.slice(-1500));
  ok(/the person cleared your context/.test(of("Sand the red bench")[0].text) && !S.row().noteWaits && !H.chats.get(c).meta.goes?.note, "…told that its context was cleared, and nothing waits any more", S.row());
  H.stop(); const D = start("nbefore"); await sleep(600);
  ok(of("Sand the red bench").length === 1 && of("paint the red chair").length === 1 && S.notes(D).filter((x) => x.startsWith("person")).length === 1, "nothing is given again after a restart", S.notes(D)); D.stop();
});
await part("another agent's message that waited is due before such a note could be written", async () => {
  const S = await noteShut("ndue", "Oil the blue gate."), { H, c } = S;
  H.chats.queued.set(c, [{ id: "am-due", text: "the blue paint is here", at: Date.now(), agent: "@bob", by: "bob" }]); H.chats.startQueued(c);
  ok(!H.chats.isRunning(c) && H.chats.queued.get(c)?.length === 1 && H.chats.goesOnAt(c)?.turn === S.t, "it waits behind the note", H.chats.goesOnAt(c));
  S.shut = false; H.chats.startQueued(c); await until(() => of("blue paint is here").length && !H.chats.isRunning(c), 15_000);
  ok(of("Oil the blue gate").length === 1 && of("blue paint is here").length === 1 && !S.row().noteWaits, "both are given, each once", told().slice(-2)); H.stop();
});
for (const [what, note] of [["with a note", "Mend the grey fence."], ["without one", undefined]]) await part(`others' messages wait, and the log can't be written as it's to go on, ${what}`, async () => {
  for (const [i, how] of ["nothing more comes", "a restart", "Stop"].entries()) {
    const dir = `nq${note ? 1 : 0}${i}`, other = `the ${dir} oak is here`, H = start(dir), c = agent(H, dir), l = H.chats.get(c), append = l.append, mine = note?.replace("grey", `grey ${dir}`); let shut = false, tried = 0;
    H.chats.times.blocked = 150; person(H, c, "do:filter one"); await ended(H, c, 1); const t = stopped(H, c).turn;
    H.chats.send(c, { id: "am-other", text: other, from: "bob" });
    ok(H.chats.stopHeld(c) && H.chats.waitingIds(c).join() === "am-other", `${how}: held, and another agent's message waits`, H.chats.waitingIds(c));
    l.append = (...a) => { if (shut && a[0] === "chat.message") { tried++; throw new Error("no space"); } return append.apply(l, a); };
    shut = true; ok(await H.chats.clearAndGoOn(c, t, false, mine ? { text: mine } : undefined), "cleared"); await until(() => tried > 3, 10_000);
    ok(tried > 3 && !H.chats.isRunning(c) && H.chats.waitingIds(c).join() === "am-other", "it's tried again and again, and what waits stays", tried);
    let X = H;
    if (how === "Stop") H.chats.interrupt(c);
    if (how === "a restart") { H.stop(); X = start(dir); } else shut = false;
    const both = () => of(other).length && (!mine || of(mine).length) && !X.chats.isRunning(c);
    if (how === "Stop") { await sleep(600); person(X, c, `and now the ${dir} door`); await until(() => of(`${dir} door`).length && !X.chats.isRunning(c), 10_000); ok(!of(other).length && (!mine || !of(mine).length && log(X, c).filter((e) => e.params.id === `note-${t}`).map((e) => e.params.state ?? "said").join() === "said,dropped"), "neither is given after it: the note stands in the chat as not sent", log(X, c).slice(-8)); }
    else { await until(both, 10_000); await sleep(300); const all = told().map((x) => x.text).join("\n"); ok(times(all, other) === 1 && (!mine || times(all, mine) === 1 && of(mine)[0].text === of(other)[0].text) && !X.chats.waitingIds(c).length && !X.chats.goesOnAt(c), "all is given, each once and in one turn, with no further word from anybody", told().slice(-3)); }
    X.stop();
  }
});
for (const [what, note, all] of [["with a note", "Mend the green fence."], ["without one"], ["with a note, and nothing at all can be written", "Mend the old fence.", true]]) await part(`others' messages wait behind a going-on that lapses, ${what}`, async () => {
  const dir = `lapse${note ? 1 : 0}${all ? 1 : 0}`, other = `the ${dir} elm is here`, H = start(dir), c = agent(H, dir), l = H.chats.get(c), append = l.append; let shut = false, full = false, tried = 0;
  H.chats.times.blocked = 150; person(H, c, "do:filter one"); await ended(H, c, 1); const t = stopped(H, c).turn;
  H.chats.send(c, { id: "am-other", text: other, from: "bob" });
  l.append = (...a) => { if (shut && (full || a[0] === "chat.message")) { tried++; throw new Error("no space"); } return append.apply(l, a); };
  const clearing = H.chats.clearAndGoOn(c, t, false, note ? { text: note } : undefined); shut = true; ok(await clearing, "cleared"); await until(() => tried > 2, 10_000);
  const late = H.chats.times.late; full = !!all; H.chats.times.late = 1;
  if (note) { await until(() => !H.chats.goesOnAt(c), 10_000); await sleep(400); ok(!H.chats.isRunning(c) && H.chats.waitingIds(c).join() === "am-other" && !of(other).length, "it lapsed while nothing could be written: what waited still does", H.chats.waitingIds(c)); }
  shut = false; await until(() => of(other).length && !H.chats.isRunning(c), 10_000); H.chats.times.late = late; await sleep(300);
  ok(of(other).length === 1 && !H.chats.waitingIds(c).length && !H.chats.goesOnAt(c), "what waited begins by itself, once", [log(H, c).slice(-6), told().slice(-2)]);
  ok((!note || !of(note).length && log(H, c).filter((e) => e.params.id === `note-${t}`).map((e) => e.params.state ?? "said").join() === "said,dropped") && log(H, c).some((e) => e.method === "chat.notice" && e.params.lapsed === t), note ? "…and the note stands in the chat as not sent" : "…and the chat says that it lapsed", log(H, c).slice(-6));
  H.stop();
});
await part("such a note, and the person stops, or clears once more", async () => {
  for (const [dir, how] of [["nstop", (H, c) => H.chats.interrupt(c)], ["nclear", (H, c) => H.chats.clear(c)]]) {
    const S = await noteShut(dir, `Wash the ${dir} windows.`), { H, c } = S;
    S.shut = false; await how(H, c); await sleep(300);
    ok(S.notes().join() === `person: Wash the ${dir} windows.,dropped` && !S.row().noteWaits && !H.chats.get(c).meta.goes?.note && !of(`Wash the ${dir} windows`).length, `${dir}: it's in the chat as not sent, and its agent isn't given it`, S.notes());
    H.stop(); const D = start(dir); await sleep(500);
    ok(S.notes(D).filter((x) => x.startsWith("person")).length === 1 && !of(`Wash the ${dir} windows`).length, "…nor after a restart", S.notes(D)); D.stop();
  }
});
await part("what others sent while its provider's filter held it waits on through a cleared context and a restart", async () => {
  for (const kill of [false, true]) {
    const dir = `nlow${kill ? "-killed" : ""}`, word = `check the ${dir} pump`, H = start(dir), c = agent(H, dir), l = H.chats.get(c), save = l.saveMeta;
    person(H, c, "do:filter one"); await ended(H, c, 1);
    H.chats.send(c, { id: "am-low", text: word, from: "bob", priority: "low" });
    ok(H.chats.stopHeld(c) && H.chats.waitingIds(c).includes("am-low"), "held, and it waits", H.chats.waitingIds(c));
    if (kill) l.saveMeta = (m) => { save.call(l, m); if (m?.cleared) { cpSync(join(home, dir), join(home, `${dir}-copy`), { recursive: true }); l.saveMeta = save; } };
    await H.chats.clear(c); const before = H.chats.waitingIds(c).join(); H.stop();
    const D = start(kill ? `${dir}-copy` : dir); await sleep(400);
    ok(before === "am-low" && D.chats.waitingIds(c).join() === "am-low" && !of(word).length, kill ? "killed before the log said that it was cleared: it still waits" : "it still waits after a restart", [before, D.chats.waitingIds(c), log(D, c).slice(-4)]);
    person(D, c, `go on with ${dir}`); await until(() => of(word).length && !D.chats.isRunning(c), 15_000); D.stop();
    const E = start(kill ? `${dir}-copy` : dir); await sleep(400);
    ok(times(told().map((x) => x.text).join("\n"), word) === 1 && !E.chats.waitingIds(c).length, "the next message takes it along, once, also after another restart", told().slice(-2)); E.stop();
  }
});
await done();
