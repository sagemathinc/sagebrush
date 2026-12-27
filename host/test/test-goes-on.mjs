// A turn that a passing fault cut short goes on by itself (chats/goes-on.ts): when, how often, what its agent is told, and
// everything that ends that. Whole hosts, with stand-ins for the agents' programs (host/test/stubs): while $STUB_DOWN is
// there every turn ends as with the provider overloaded.
//   bun host/test/test-goes-on.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { againAt } from "../../web/workspace/agent-chat/turn-end.ts";
import { stoppedOf, wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { againOf, GOES_ON, planOf } from "../src/chats/goes-on.ts";
import { TurnEnds } from "../src/chats/turnends.ts";
import { startHost } from "../src/main.ts";
import { ENDS_HEAD, openEnds, stateWords } from "../src/messages/ends.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-on");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, ends: { gather: 300, quiet: 300, tick: 100 }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), open = (g) => writeFileSync(join(home, `gate-${g}`), "");
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const send = async (H, from, to, text, more = {}) => (await H.tools.call(from, "send_message", { to, text, ...more })).text;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
const again = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.again).map((e) => e.params);
const lines = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.startsWith(ENDS_HEAD)).flatMap((e) => e.params.text.split("\n").slice(1).filter((l) => l.startsWith("[")));
const row = (H, chat) => H.chats.list().find((c) => c.id === chat);
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order. */
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
/** A chat whose turn was cut short with this text, the provider down, and is to go on. */
const cut = async (H, handle, text, kind) => { const c = agent(H, handle, kind); down(); person(H, c, text); await ended(H, c, 1); up(); return c; };

// ================= when, and after what
{
  const now = 1e12, p = (kind, k, free = null, r = 0.5) => planOf(kind, k, free, GOES_ON, now, () => r);
  ok(["filter", "full", "credit", "signin", "program", "host", "stopped", "unknown"].every((k) => p(k, 1, now) === null), "nothing goes on by itself after the filter, a full chat, no credit, no sign-in, a Stop, or what isn't known");
  const at = [1, 2, 3, 4, 5].map((k) => p("overloaded", k).at - now);
  ok(at.every((x, i) => !i || x > at[i - 1]) && at[0] === 30_000 && p("network", 5).n === 5 && p("overloaded", 6) === null && p("limit", 6, now) === null, "a wait that grows, and five tries at most", at);
  ok(p("overloaded", 1, null, 0).at !== p("overloaded", 1, null, 1).at, "…not all agents at one moment");
  ok(p("limit", 1) === null && p("limit", 1, now + 3_600_000).at > now + 3_600_000 && p("limit", 1, now - 5).at > now && p("limit", 1, now + 30 * 86_400_000) === null, "a limit: once it's over, if it's known when");
  ok(againOf({ at: "x", n: 1 }) === undefined && againOf({ at: 5, n: 0 }) === undefined && againOf(null) === undefined && againOf({ at: 5, n: 1, x: 1 }).at === 5, "a plan in a log that isn't one is none");
}
await part("the tries, and what the agent is told", async () => {
  const H = start("a", { waits: [250, 300, 350], look: 60 }), boss = agent(H, "boss");
  for (const kind of ["claude", "codex"]) {
    const c = agent(H, `${kind}-a`, kind); await send(H, boss, `${kind}-a`, "do:step,overloaded the parser"); await ended(H, c, 4); await sleep(900);
    const e = ends(H, c), a = again(H, c), l = lines(H, boss).filter((x) => x.includes(`@${kind}-a's`));
    ok(e.length === 4 && e.slice(0, 3).every((x, i) => x.again?.n === i + 1 && x.again.at > x.t) && !e[3].again && a.length === 3 && a.every((m, i) => m.again === e[i].turn), `${kind}: tried again three times, then no more`, e);
    ok(a.every((m, i) => log(H, c).find((x) => x.params.id === m.id).t >= e[i].again.at), "…each at its time, not before");
    ok(/^\[From this host \(Sagebrush\): your last turn was cut short at 20[\d: -]+ UTC: the provider was overloaded\. This host has you go on with it now \(try 1 of 3\)/.test(a[0].text) && /Its commands may have run, wholly or in part: look/.test(a[0].text) && /\n> [\w ]+: make \(done\)/.test(a[0].text), "…told that it was cut short, why, and which steps had run", a[0].text.slice(400));
    ok(/The agent @boss had written \(from another agent, not the person\):\n> do:step,overloaded the parser/.test(a[0].text) && a[2].text.split("> do:step,overloaded the parser").length === 2 && !a[2].text.includes("> [From this host") && a[2].text.split("make (done)").length === 4, "…and what it had been given, once, however often it's tried; the steps of every try", a[2].text);
    ok(l.length === 1 && /was cut short: the provider was overloaded/.test(l[0]) && !/by itself/.test(l[0]), "its sender hears of it once, when it's over", l);
  }
  const no = agent(H, "none-a"), nx = agent(H, "none-b", "codex");
  for (const x of ["filter", "full", "credit", "odd", "die", "limit"]) for (const c of [no, nx]) { const k = ends(H, c).length; person(H, c, `do:step,${x} it`); await ended(H, c, k + 1); }
  await sleep(700);
  ok([no, nx].every((c) => ends(H, c).length === 6 && ends(H, c).every((e) => !e.again) && !again(H, c).length), "any other end isn't tried again (a limit whose end nobody said, neither)", ends(H, nx));
  const c = await cut(H, "mends", "hello there"), t = ends(H, c)[0]; ok(t.again && row(H, c).stopped?.again === t.again.at && H.chats.stateOf(c).again === t.again.at, "till then its row, and the other agents, have when", [row(H, c), t]);
  await ended(H, c, 2); await sleep(600);
  ok(ends(H, c).length === 2 && ends(H, c)[1].outcome === "completed" && !row(H, c).stopped && /The person had written:\n> hello there/.test(told().at(-1)), "the provider is back: it goes on, once, and that's all", ends(H, c));
  // (a turn ends well: the count begins anew)
  down(); person(H, c, "and more"); await until(() => ends(H, c).length === 3, 5000); up(); ok(ends(H, c)[2].again?.n === 1, "what's cut short after that counts from one"); await ended(H, c, 4);
  H.stop();
});
await part("what ends it", async () => {
  const H = start("b", { waits: [1500, 1500, 1500] }), boss = agent(H, "boss"), all = {};
  all.words = await cut(H, "words", "sort the shelf"); person(H, all.words, "good morning"); await ended(H, all.words, 2); let t = told().at(-1);
  ok(/^\[From this host, not the person's words: your last turn was cut short at .* UTC: the provider was overloaded\. The message below came before you could go on with it\. Its commands may have run.*unless the person's message here says otherwise\.\]\n\ngood morning/.test(t), "the person writes first: their message goes at once, and says before it what was cut short", t);
  all.other = await cut(H, "other", "sort the desk"); await send(H, boss, "other", "and mine"); await ended(H, all.other, 2); t = told().at(-1);
  ok(/your last turn was cut short/.test(t) && /Then go on with that work too\.\]/.test(t), "…another agent's too, which changes nothing of it", t);
  const k = agent(H, "counts"); down(); person(H, k, "one"); await ended(H, k, 1); await send(H, boss, "counts", "two"); await ended(H, k, 2); person(H, k, "three"); await ended(H, k, 3); up();
  ok(ends(H, k).map((e) => e.again?.n).join() === "1,2,1", "cut short again: one try more, but from one when the person has written", ends(H, k)); H.chats.interrupt(k);
  all.stop = agent(H, "stop"); down(); await send(H, boss, "stop", "sort the attic"); await ended(H, all.stop, 1); up();
  ok(H.chats.interrupt(all.stop, ends(H, all.stop)[0].turn) && !row(H, all.stop).stopped, "the person's Don't go on"); const of = () => lines(H, boss).filter((x) => x.includes("@stop's")); await until(() => of().length, 5000);
  ok(of().length === 1 && /the person stopped it/.test(of()[0]), "…its sender hears that they stopped it", of());
  all.any = await cut(H, "any", "sort the yard"); ok(H.chats.interrupt(all.any) && !H.chats.goesOnAt(all.any), "…a Stop that names no turn, the same");
  all.clear = await cut(H, "clear", "sort the cellar"); await H.chats.clear(all.clear); ok(!H.chats.goesOnAt(all.clear), "a cleared chat");
  await sleep(2200);
  ok(Object.values(all).every((c) => !again(H, c).length) && [all.stop, all.any, all.clear].every((c) => ends(H, c).length === 1), "none of these goes on by itself after that", Object.fromEntries(Object.entries(all).map(([k, c]) => [k, again(H, c).length])));
  person(H, all.stop, "hi"); await ended(H, all.stop, 2); ok(/the person stopped your last turn/.test(told().at(-1)) && !/was cut short/.test(told().at(-1)), "…and its next turn isn't told to take that up", told().at(-1));
  // ---- Stop, just as it goes on
  const s = await cut(H, "just", "do:gate-j"); await until(() => H.chats.isRunning(s) && told().at(-1).includes("do:gate-j") && again(H, s).length, 5000); await sleep(200);
  ok(H.chats.interrupt(s, ends(H, s)[0].turn), "Don't go on, pressed just as it does"); await ended(H, s, 2); open("j"); await sleep(300);
  ok(ends(H, s)[1].kind === "stopped" && ends(H, s).length === 2, "…stops the one that goes on", ends(H, s));
  // ---- what isn't for the agent to work on
  const w = await cut(H, "wakes", "sort the wakes"); ok(H.chats.wake(w, { id: "w1", text: "[watch] x" }) === "busy" && H.chats.wake(w, { id: "w2", text: "[turn ended] x", notices: true }) === "busy", "what would wake it waits till that's over");
  await ended(H, w, 2); ok(again(H, w).length === 1 && H.chats.wake(w, { id: "w1", text: "[watch] x" }) === true, "…and goes then"); await ended(H, w, 3);
  const pz = await cut(H, "paused", "sort the pause"), pause = (on) => H.watches.setPaused(on); pause(true); ok(!("again" in row(H, pz).stopped), "wake-ups paused by the person: nothing goes on by itself"); await sleep(2200); ok(ends(H, pz).length === 1, "…while that's so"); pause(false); await ended(H, pz, 2); ok(again(H, pz).length === 1, "…and then it does");
  const m = await cut(H, "command", "sort the mail"); person(H, m, "/cost"); await ended(H, m, 2); ok(H.chats.goesOnAt(m) && !/cut short/.test(told().at(-1)), "a command of the person's changes nothing of it", told().at(-1)); await ended(H, m, 3); ok(again(H, m).length === 1 && ends(H, m)[2].outcome === "completed", "…it goes on after that", ends(H, m));
  const nt = agent(H, "notices"); down(); H.chats.wake(nt, { id: "w3", text: "[turn ended] x", notices: true }); await ended(H, nt, 1); up(); ok(!ends(H, nt)[0].again, "a turn that only had the host's word on others isn't tried again");
  H.stop();
});
await part("over a restart", async () => {
  let H = start("c", { waits: [1200, 1200] }); const c = await cut(H, "over", "sort the boxes"), t = ends(H, c)[0]; H.stop(); await sleep(300);
  H = start("c", { waits: [1200, 1200] }); ok(H.chats.goesOnAt(c)?.at === t.again.at, "the host starts anew: it still goes on, when it was to"); await ended(H, c, 2); await sleep(1500);
  ok(again(H, c).length === 1 && ends(H, c)[1].outcome === "completed" && log(H, c).find((e) => e.params.again).t >= t.again.at, "…once", ends(H, c)); H.stop();
  H = start("c", { waits: [1200, 1200] }); await sleep(600); ok(again(H, c).length === 1 && !H.chats.goesOnAt(c), "…and another start doesn't do it again");
  const boss = agent(H, "boss"), o = agent(H, "old"); down(); await send(H, boss, "old", "sort the lot"); await ended(H, o, 1); up(); H.stop(); await sleep(1900);
  H = start("c", { waits: [1200], late: 300 }); await until(() => lines(H, boss).length, 4000); await sleep(400);
  ok(!again(H, o).length && row(H, o).stopped && !row(H, o).stopped.again && lines(H, boss).length === 1, "one long overdue, the computer was off: not taken up, and its sender is told that it was cut short", [row(H, o), lines(H, boss)]);
  H.stop();
  // ---- a host killed as it goes on, at each point
  const ev = (method, params) => ({ t: 1000, method, params }), T = () => {
    const x = new TurnEnds(); for (const e of [ev("chat.message", { id: "m1", author: "agent", from: "boss", text: "x", turn_id: "t1" }), ev("turn.event", { turn_id: "t1", messages: ["m1"], event: { type: "turn_started" } }), ev("turn.event", { turn_id: "t1", event: { type: "turn_finished", outcome: "error", kind: "network", again: { at: 2e5, n: 1 } } }), ev("chat.message", { id: "again-t2", author: "host", text: "y", again: "t1", turn_id: "t2" })]) x.apply(e); return x;
  };
  let x = T(); ok(x.goesOn?.turn === "t1" && x.fate("m1").is === "queued", "killed before its agent could have it: it still goes on"); x.apply(ev("chat.receipt", { id: "again-t2", state: "dropped", reason: "restart" })); ok(x.goesOn?.turn === "t1", "…also once the next start has put that message away");
  x.apply(ev("chat.receipt", { id: "again-t2", state: "dispatching", turn_id: "t2" })); ok(!x.goesOn && x.fate("m1").turn === "t2", "killed once its agent may have it: never a second time", x.fate("m1"));
  // (its turn had begun by then; and a host that never gets further)
  const one = (k) => { const b = { turn_id: `t${k}` }, id = `again-t${k}`; x.apply(ev("chat.message", { id, author: "host", text: "y", again: "t1", ...b })); x.apply(ev("turn.event", { ...b, messages: [id], event: { type: "turn_started" } })); return x.apply(ev("turn.event", { ...b, event: { type: "turn_finished", outcome: "error", kind: "host" } })); };
  x = T(); ok(!one(3) && x.goesOn?.turn === "t1" && x.lastEnd()?.turn === "t1" && x.all().length === 1, "…nor is one that only began an end that anyone hears of", x.all()); one(4); ok(one(5) && !x.goesOn && x.fate("m1").end?.turn === "t5", "…three times, then it's over", x.fate("m1"));
  // (…but its agent never got it, as that one's own record says at the next start: before or after its turn's end is written)
  const begun = (k) => { const b = { turn_id: `t${k}` }, id = `again-t${k}`; if (k > 2) x.apply(ev("chat.message", { id, author: "host", text: "y", again: "t1", ...b })); x.apply(ev("turn.event", { ...b, messages: [id], event: { type: "turn_started" } })); x.apply(ev("chat.receipt", { id, state: "dispatching", ...b })); return !x.goesOn; };
  const cutOff = (k) => x.apply(ev("turn.event", { turn_id: `t${k}`, event: { type: "turn_finished", outcome: "error", kind: "host" } })), not = (k) => x.apply(ev("chat.receipt", { id: `again-t${k}`, state: "dropped", reason: "restart" }));
  for (const l of [[cutOff, not], [not, cutOff]]) {
    x = T(); const taken = begun(2); for (const f of l) f(2); const still = x.goesOn?.turn === "t1" && x.fate("m1").is === "queued" && x.all().length === 1;
    for (const k of [3, 4]) { begun(k); for (const f of l) f(k); }
    ok(taken && still && !x.goesOn && x.fate("m1").end?.turn === "t4", "killed as it gives that to its agent, which never got it: it still goes on, three times at most", [taken, still, x.fate("m1")]);
  }
  x = T(); x.apply(ev("turn.event", { turn_id: "t2", messages: ["again-t2"], event: { type: "turn_started" } })); x.apply(ev("chat.stop", { turn_id: "t2" })); x.apply(ev("turn.event", { turn_id: "t2", event: { type: "turn_finished", outcome: "interrupted", kind: "stopped" } }));
  ok(!x.goesOn && x.fate("m1").end?.turn === "t2" && x.fate("m1").end.kind === "stopped", "the person's Stop just as it begins: its sender hears of that", x.fate("m1"));
});
await part("a limit, and a sign-in", async () => {
  const H = start("d", { waits: [300, 300, 300], signIn: [300, 300, 300] }), c = agent(H, "real"); person(H, c, "limit"); await ended(H, c, 1);
  const at = H.chats.o.freeAt(H.chats.get(c).meta); ok(ends(H, c)[0].kind === "limit" && at > Date.now() + 60_000, "a limit whose end its program said: that's when it has room", at);
  let free = 0; H.chats.o.freeAt = () => free; const l = agent(H, "soon"); free = Date.now() + 900; person(H, l, "do:limit it"); await ended(H, l, 1); H.chats.o.freeAt = () => null; await ended(H, l, 2);
  ok(ends(H, l)[0].again.at > free && log(H, l).find((e) => e.params.again).t > free && !ends(H, l)[1].again, "…not before a sign-in has room", [free, ends(H, l)]);
  const out = join(home, "out"), s = agent(H, "signs"); H.chats.o.signedInNow = async () => !existsSync(out); writeFileSync(out, ""); person(H, s, "hello again"); await ended(H, s, 1); ok(ends(H, s)[0].kind === "signin" && !ends(H, s)[0].again, "not signed in: that's the person's"); await sleep(450); ok(ends(H, s).length === 1, "…and stays so while it's so");
  rmSync(out); await ended(H, s, 2); ok(ends(H, s)[1].outcome === "completed" && told().at(-1).startsWith("hello again"), "…but over by itself a little later: what waited goes on", ends(H, s));
  writeFileSync(out, ""); H.chats.o.signedInNow = async () => true; const z = agent(H, "never"); person(H, z, "hello once"); await sleep(3000); ok(ends(H, z).length === 4, "a program that says it's signed in, and isn't: three more tries, no more", ends(H, z).length); rmSync(out);
  H.stop();
});
await part("who is told, with longer to wait", async () => {
  const H = start("e", { waits: [900, 900], soon: 200 }), boss = agent(H, "boss"), c = agent(H, "far", "codex"); await send(H, boss, "far", "do:step,network it"); await until(() => lines(H, boss).length, 5000);
  const s = stateWords(H.chats.stateOf(c), (x) => x.name); ok(/ago \(.* UTC\): couldn't reach the provider; it goes on by itself at 20.* UTC/.test(s), "list_agents says when", s);
  await ended(H, c, 3); await until(() => lines(H, boss).length > 1, 4000); await sleep(500); const l = lines(H, boss);
  ok(l.length === 2 && /It goes on by itself at 20[\d: -]+ UTC, so don't send it again\./.test(l[0]) && /cut short/.test(l[1]) && !/by itself/.test(l[1]), "its sender hears once that it goes on, and when, and once that it doesn't any more", l);
  await until(() => !H.chats.isRunning(boss), 5000); const st = agent(H, "far2", "codex"); await send(H, boss, "far2", "do:network it"); await until(() => lines(H, boss).length > 2, 4000); H.chats.interrupt(st, ends(H, st)[0].turn); await until(() => lines(H, boss).length > 3, 4000);
  ok(/by itself/.test(lines(H, boss)[2]) && /the person stopped it/.test(lines(H, boss)[3] ?? ""), "…or that the person stopped it after all", lines(H, boss).slice(2)); H.stop();
  // ---- its project's coordinator
  const P = `pj-${"a".repeat(16)}`, said = [], now = Date.now(), all = [], E = openEnds({
    dir: home, host: "h", handleOf: () => "docs", tagsOf: () => [P], held: () => undefined, times: { gather: 20, quiet: 20, tick: 50 }, projects: () => new Map([[P, { id: P, coordinator: { host: "h", chat: "lead", name: "lead" } }]]), wake: (chat, line) => { said.push(line); return true; },
    chats: { ids: () => [], stateOf: () => null, isStuck: () => false, isSoon: (e) => !!e.again && e.again.at - e.at < 600_000, fateOf: () => null, endsOf: () => all, lastReply: () => "", openModelsOf: () => null, titleOf: () => "", saidBetter() {} },
  });
  const turn = async (wait) => { all.push({ turn: `t${all.length}`, at: now + 10 + all.length, kind: "overloaded", steps: 0, ...(wait ? { again: { at: now + wait, n: 1 } } : {}) }); E.ended("c"); await sleep(150); };
  await turn(30_000); ok(!said.length, "a project's coordinator: nothing of a turn that soon goes on", said);
  await turn(1_200_000); await turn(3_600_000); ok(said.length === 1 && /It goes on by itself at 20/.test(said[0]) && !/write to that agent again/.test(said[0]), "…once of one that takes longer, and when", said);
  await turn(0); await turn(0); ok(said.length === 2 && !/by itself/.test(said[1]) && /write to that agent again/.test(said[1]), "…and once when it's over with that", said); E.stop();
});
{
  const s = { turn: "t", kind: "overloaded", at: 5 }; ok(stoppedOf({ stopped: { ...s, again: 7 } }).again === 7 && !("again" in stoppedOf({ stopped: { ...s, again: "7" } })) && !("again" in stoppedOf({ stopped: s })), "the page: when it goes on, if its host says so");
  const d = new Date(2026, 4, 5, 12, 0).getTime(); ok(/^at \d/.test(againAt(d + 3_600_000, d)) && /^on .*5?6.* at \d/.test(againAt(d + 86_400_000, d)) && againAt(d + 5, d) === "in a moment" && againAt(d - 5, d) === "in a moment", "…in words", againAt(d + 86_400_000, d));
  ok(wokenBy("[From this host (Sagebrush): your last turn was cut short at 2026-12-27 05:00 UTC: usage limit reached. This host has you go on with it now (try 1 of 5); x]\n…") === "Went on by itself, after its turn was cut short: usage limit reached", "…and the line in the chat");
}
await done();
