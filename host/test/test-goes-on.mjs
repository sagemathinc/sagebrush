// A turn that a passing fault cut short goes on by itself (chats/goes-on.ts): when, how often, what its agent is told, and
// everything that ends that. Whole hosts, with stand-ins for the agents' programs (host/test/stubs): while $STUB_DOWN is
// there every turn ends as with the provider overloaded.
//   bun host/test/test-goes-on.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf, wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { againAt, againShort } from "../../web/workspace/agent-chat/turn-end.ts";
import { againOf, GOES_ON, planOf } from "../src/chats/goes-on.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-on");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), STUB_BEFORE_TAKE: join(home, "deaf"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), open = (g) => writeFileSync(join(home, `gate-${g}`), "");
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const send = async (H, from, to, text, more = {}) => (await H.tools.call(from, "send_message", { to, text, ...more })).text;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
const again = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.again).map((e) => e.params);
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
    const at = existsSync(`${process.env.STUB_LOG}.told`) ? told().length : 0;
    const c = agent(H, `${kind}-a`, kind); await send(H, boss, `${kind}-a`, "do:step,overloaded the parser"); await ended(H, c, 4); await sleep(900);
    const e = ends(H, c), a = again(H, c);
    ok(e.length === 4 && e.slice(0, 3).every((x, i) => x.again?.n === i + 1 && x.again.at > x.t) && !e[3].again && a.length === 3 && a.every((m, i) => m.again === e[i].turn), `${kind}: tried again three times, then no more`, e);
    ok(a.every((m, i) => log(H, c).find((x) => x.params.id === m.id).t >= e[i].again.at), "…each at its time, not before");
    ok(/^\[From this host \(Sagebrush\): your last turn was cut short at 20[\d: -]+ UTC: the provider was overloaded\. This host has you go on with it now \(try 1 of 3\)/.test(a[0].text) && /Its commands may have run, wholly or in part: look/.test(a[0].text) && /\n> [\w ]+: make \(done\)/.test(a[0].text), "…told that it was cut short, why, and which steps had run", a[0].text.slice(400));
    const tries = told().slice(at).filter((x) => x.includes("This host has you go on with it now"));
    ok(/The agent @boss had written \(from another agent, not the person\):\n> do:step,overloaded the parser/.test(tries[0]) && tries[2].split("> do:step,overloaded the parser").length === 2 && !tries[2].includes("> [From this host") && tries[2].split("make (done)").length === 4, "…and what it had been given, once, however often it's tried; the steps of every try", tries[2]);
  }
  const no = agent(H, "none-a"), nx = agent(H, "none-b", "codex");
  for (const x of ["filter", "full", "credit", "odd", "die", "limit"]) for (const c of [no, nx]) { const k = ends(H, c).length; person(H, c, `do:step,${x} it`); await ended(H, c, k + 1); }
  await sleep(700);
  ok([no, nx].every((c) => ends(H, c).length === 6 && ends(H, c).every((e) => !e.again) && !again(H, c).length), "any other end isn't tried again (a limit whose end nobody said, neither)", ends(H, nx));
  const c = await cut(H, "mends", "hello there"), t = ends(H, c)[0]; ok(t.again && row(H, c).stopped?.again === t.again.at, "its row shows the time until then", [row(H, c), t]);
  await ended(H, c, 2); await sleep(600);
  ok(ends(H, c).length === 2 && ends(H, c)[1].outcome === "completed" && !row(H, c).stopped && /The person had written:\n> hello there/.test(told().at(-1)), "the provider is back: it goes on, once, and that's all", ends(H, c));
  // (what was open beside the chat as they wrote goes with the words: the program that reads them may never have had it)
  {
    const d = agent(H, "beside"); down();
    H.chats.send(d, { id: `p${++n}`, text: "fix this file", context: { open: [{ address: "studio:~/plan.md", shown: true }] } }); await ended(H, d, 1); up();

    await ended(H, d, 2); const g = told().findLast((m) => m.includes("fix this file"));
    ok(g.split("plan.md").length === 2 && g.includes(`fix this file\n> \n> [Sagebrush: shown beside this chat: "studio:~/plan.md".]`), `goes on by itself: with the file that was shown beside the message`, g.slice(-250));
  }
  // (…also with a command between: that isn't the turn it's kept for)
  { const d = agent(H, "beside-command"); down(); H.chats.send(d, { id: `p${++n}`, text: "fix the last file", context: { open: [{ address: "studio:~/last.md", shown: true }] } }); await ended(H, d, 1); person(H, d, "/compact"); up();
    await until(() => told().some((m) => /try 1 of/.test(m) && m.includes("fix the last file")), 15_000); await ended(H, d, 3); const g = told().findLast((m) => m.includes("fix the last file"));
    ok(/try 1 of/.test(g) && g.split("last.md").length === 2 && ends(H, d).length === 3, "…also with a command before it goes on", [ends(H, d).length, g.slice(-250)]); }
  // (…also where the host starts again before it goes on; and once a turn has ended well nothing of it is kept)
  { let R = start("r", { waits: [1500] }); const d = agent(R, "beside-restart"), kept = () => { try { return readFileSync(join(home, "r", "chats", d, "waiting.json"), "utf8"); } catch { return ""; } };
    down(); R.chats.send(d, { id: `p${++n}`, text: "fix that file", context: { open: [{ address: "studio:~/after.md", shown: true }] } }); await ended(R, d, 1); up();
    R.stop(); R = start("r", { waits: [1500] }); await ended(R, d, 2); const g = told().findLast((m) => m.includes("fix that file"));
    ok(/try 1 of/.test(g) && g.split("after.md").length === 2, "…also after the host has started again", g.slice(-250));
    // The stand-in echoes everything the agent got. Its own reply is part of the conversation.
    const events = log(R, d), echo = (e) => e.params.event?.type === "text_delta";
    ok(events.filter(echo).some((e) => e.params.event.text.includes("after.md")) && !JSON.stringify(events.filter((e) => !echo(e))).includes("after.md"), "only the stand-in's reply names the file in the log", events.filter((e) => JSON.stringify(e).includes("after.md")).map((e) => e.params.event?.type ?? e.method));
    ok(await until(() => !kept().includes("after.md"), 3000), "…and once a turn has ended well, what was open isn't kept", kept()); R.stop(); }
  // (a turn ends well: the count begins anew)
  down(); person(H, c, "and more"); await until(() => ends(H, c).length === 3, 5000); up(); ok(ends(H, c)[2].again?.n === 1, "what's cut short after that counts from one"); await ended(H, c, 4);
  H.stop();
});
await part("what ends it", async () => {
  const H = start("b", { waits: [1500, 1500, 1500] }), boss = agent(H, "boss"), all = {};
  const fast = agent(H, "fast", "codex");
  person(H, fast, "reject before start count the violets"); await ended(H, fast, 1);
  ok(ends(H, fast)[0]?.again, "Codex did not accept the request but a retry is planned", ends(H, fast));
  person(H, fast, "Go on. Your last turn was cut short."); await ended(H, fast, 2);
  const input = told().at(-1);
  ok(input.includes("> reject before start count the violets") && input.includes("Go on. Your last turn") && !H.chats.goesOnAt(fast), "Go on now includes the task even if turn/start failed", input);
  // A Stop stands until the next request reaches the agent. What if that request itself needs a retry?
  for (const manual of [true, false]) {
    const chat = await cut(H, manual ? "sooner" : "later", "sort the marbles", "codex");
    H.chats.interrupt(chat, ends(H, chat)[0].turn);
    person(H, chat, "reject before start count the tulips"); await ended(H, chat, 2);
    const planned = !!H.chats.goesOnAt(chat);
    if (manual) person(H, chat, "Go on. Your last turn was cut short.");
    await ended(H, chat, 3);
    const given = told().at(-1);
    ok(planned && ends(H, chat)[2]?.outcome === "completed" && given.includes("the person stopped an earlier turn")
      && given.split("> reject before start count the tulips").length === 2 && !given.includes("sort the marbles"),
      `${manual ? "Go on now" : "automatic retry"} passes on the new task once, separate from the earlier Stop`, given);
  }
  const wipe = agent(H, "wipe"); down();
  H.chats.send(wipe, { id: `p${++n}`, text: "read the chart", context: { open: [{ address: "studio:~/chart.md", shown: true }] } });
  await ended(H, wipe, 1); up();
  const context = () => JSON.stringify(H.chats.get(wipe).waits ?? null).includes("chart.md");
  const had = context(); await H.chats.clear(wipe);
  ok(had && !context(), "clearing an idle chat removes pending file context");
  all.words = await cut(H, "words", "sort the shelf"); person(H, all.words, "good morning"); await ended(H, all.words, 2); let t = told().at(-1);
  ok(/^\[From this host, not the person's words: your last turn was cut short at .* UTC: the provider was overloaded\. The message below came before you could go on with it\. Its commands may have run.*unless the person's message here says otherwise\.\][\s\S]*> sort the shelf[\s\S]*\n\ngood morning/.test(t), "the person writes first: their message goes at once, and says before it what was cut short", t);
  all.other = await cut(H, "other", "sort the desk"); await send(H, boss, "other", "and mine"); await ended(H, all.other, 2); t = told().at(-1);
  ok(/your last turn was cut short/.test(t) && /Then go on with that work too\.\]/.test(t), "…another agent's too, which changes nothing of it", t);
  const k = agent(H, "counts"); down(); person(H, k, "one"); await ended(H, k, 2); // the host tried once
  await send(H, boss, "counts", "two"); await ended(H, k, 3); person(H, k, "three"); await ended(H, k, 4); up();
  ok(ends(H, k).map((e) => e.again?.n).join() === "1,2,2,1", "only the host's try advances the count, and the person starts it over", ends(H, k)); H.chats.interrupt(k);
  all.stop = agent(H, "stop"); down(); await send(H, boss, "stop", "sort the attic"); await ended(H, all.stop, 1); up();
  ok(H.chats.interrupt(all.stop, ends(H, all.stop)[0].turn) && !row(H, all.stop).stopped, "the person's Don't go on");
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
  const pz = await cut(H, "paused", "sort the pause"), pause = (on) => H.watches.setPaused(on); pause(true); ok(row(H, pz).stopped.paused && !("again" in row(H, pz).stopped), "wake-ups paused by the person: nothing goes on by itself"); await sleep(2200); ok(ends(H, pz).length === 1, "…while that's so"); pause(false); await ended(H, pz, 2); ok(again(H, pz).length === 1, "…and then it does");
  const m = await cut(H, "command", "sort the mail"); person(H, m, "/cost"); await ended(H, m, 2); ok(H.chats.goesOnAt(m) && !/cut short/.test(told().at(-1)), "a command of the person's changes nothing of it", told().at(-1)); await ended(H, m, 3); ok(again(H, m).length === 1 && ends(H, m)[2].outcome === "completed", "…it goes on after that", ends(H, m));
  H.stop();
});
await part("over a restart", async () => {
  let H = start("c", { waits: [1200, 1200] }); const c = await cut(H, "over", "sort the boxes"), t = ends(H, c)[0]; H.stop(); await sleep(300);
  H = start("c", { waits: [1200, 1200] }); ok(H.chats.goesOnAt(c)?.at === t.again.at, "the host starts anew: it still goes on, when it was to"); await ended(H, c, 2); await sleep(1500);
  ok(again(H, c).length === 1 && ends(H, c)[1].outcome === "completed" && log(H, c).find((e) => e.params.again).t >= t.again.at, "…once", ends(H, c)); H.stop();
  H = start("c", { waits: [1200, 1200] }); await sleep(600); ok(again(H, c).length === 1 && !H.chats.goesOnAt(c), "…and another start doesn't do it again");
  const passed = agent(H, "passed"); down();
  H.chats.send(passed, { id: "forward", from: "sender", text: "See the attached word", word: [{ link: "message:other/m1", at: Date.now(), now: Date.now(), title: "Test", since: 0, later: [], said: { text: "Paint the bench lilac" } }] });
  await ended(H, passed, 1); up(); H.stop();
  H = start("c", { waits: [1200, 1200] }); await ended(H, passed, 2);
  const given = told().at(-1);
  ok(given.split("Paint the bench lilac").length === 2 && given.includes("See the attached word") && given.includes("not @sender's words"), "a forwarded request and its origin survive a restart and automatic retry", given);
  const boss = agent(H, "boss"), o = agent(H, "old"); down(); await send(H, boss, "old", "sort the lot"); await ended(H, o, 1); up(); H.stop(); await sleep(1900);
  H = start("c", { waits: [1200], late: 300 }); await sleep(400);
  ok(!again(H, o).length && row(H, o).stopped && !row(H, o).stopped.again, "one long overdue, the computer was off: not taken up, still shown as stopped", row(H, o));
  H.stop();
});
await part("the host killed before the agent had what came next", async () => {
  // (the host's folder as it was right after the note that the agent is being given it, and an agent that never took it)
  for (const [k, next] of ["person", "retry"].entries()) {
    const dir = `cut${k}`, task = `sort the ${next} beads`, more = `and then the ${next} shells`, deaf = join(home, "deaf"), slow = { waits: [next === "retry" ? 300 : 60_000] };
    const R = start(dir, slow), c = agent(R, `cut-${next}`), l = R.chats.get(c), append = l.append;
    down(); person(R, c, task); await ended(R, c, 1); up(); writeFileSync(deaf, "");
    let copied = false;
    l.append = (method, ...r) => { const x = append.call(l, method, ...r); if (method === "chat.given" && !copied) { copied = true; cpSync(join(home, dir), join(home, `${dir}-after`), { recursive: true }); } return x; };
    if (next === "person") person(R, c, more);
    await until(() => copied, 10_000); await sleep(100); R.stop(); rmSync(deaf);
    const S = start(`${dir}-after`, { waits: [300] }), at = told().length;
    await until(() => told().slice(at).some((x) => x.includes(`> ${task}`)), 5000); await sleep(500); await until(() => !S.chats.isRunning(c), 5000);
    const got = told().slice(at);
    ok(copied && got.filter((x) => x.includes(`> ${task}`)).length === 1 && (next !== "person" || got.filter((x) => x.includes(more)).length === 1), `${next}: what was cut short is still gone on with, once`, got.map((x) => x.slice(0, 400)));
    S.stop();
  }
});
for (const restart of [false, true]) await part(restart ? "messages during a limit across a restart" : "messages during a limit", async () => {
  const dir = restart ? "limit-restart" : "limit-live", limit = process.env.STUB_DOWN + ".limit";
  let free = Date.now() + 3_600_000;
  const boot = () => { const h = start(dir); h.chats.o.freeAt = () => free; return h; };
  let H = boot();
  const c = agent(H, "garden"), boss = agent(H, "boss"), task = "Draw the garden plan", notes = ["Plant tulips", "Move the bench", "Leave the gate", "Trim the hedge", "Keep the pond", "Add a path"];
  try {
    writeFileSync(limit, "");
    person(H, c, task); await ended(H, c, 1);
    for (const [i, text] of notes.entries()) {
      if (restart && i === 3) { H.stop(); H = boot(); }
      if (i === notes.length - 1) free = Date.now() + 1000;
      const reply = await send(H, boss, "garden", text);
      if (!await ended(H, c, i + 2)) throw new Error(`missing turn for ${text}: ${reply}`);
    }
    rmSync(limit);
    const e = ends(H, c);
    ok(e.length === 7 && e.every((x) => x.kind === "limit" && x.again?.n === 1), "six other messages leave the first try available", e);
    await ended(H, c, 8);
    const given = told().at(-1);
    ok(again(H, c).length === 1 && ends(H, c)[7]?.outcome === "completed" && /try 1 of 5/.test(given)
      && [task, ...notes].every((m) => given.split(m).length === 2), "when the limit lifts, the agent gets the person's task and all six messages once", given);
  } finally { rmSync(limit, { force: true }); H.stop(); }
});
await part("a usage limit", async () => {
  const H = start("d", { waits: [300, 300, 300] }), c = agent(H, "real"); person(H, c, "limit known"); await ended(H, c, 1);
  const at = H.chats.o.freeAt(H.chats.get(c).meta); ok(ends(H, c)[0].kind === "limit" && at > Date.now() + 60_000 && ends(H, c)[0].again?.at > at, "a limit whose end its program said: that's when it has room", at);
  H.chats.interrupt(c, ends(H, c)[0].turn);
  person(H, c, "limit unknown"); await ended(H, c, 2);
  ok(ends(H, c)[1].kind === "limit" && !ends(H, c)[1].again, "the sign-in picker's fallback is no promise of a reset", ends(H, c));
  let free = 0; H.chats.o.freeAt = () => free; const l = agent(H, "soon"); free = Date.now() + 900; person(H, l, "do:limit it"); await ended(H, l, 1); H.chats.o.freeAt = () => null; await ended(H, l, 2);
  ok(ends(H, l)[0].again.at > free && log(H, l).find((e) => e.params.again).t > free && !ends(H, l)[1].again, "…not before a sign-in has room", [free, ends(H, l)]);
  H.stop();
});
{
  const d = new Date(2026, 4, 5, 12, 0).getTime(); ok(/^at \d/.test(againAt(d + 3_600_000, d)) && /^on .*5?6.* at \d/.test(againAt(d + 86_400_000, d)) && againAt(d + 5, d) === "in a moment" && againAt(d - 5, d) === "in a moment", "…in words", againAt(d + 86_400_000, d));
  { const d = new Date(2026, 4, 5, 23, 30).getTime(); ok(againShort(d + 3_600_000, d) === "at 12:30 AM" && againShort(d + 60_000 * 20, d) === "at 11:50 PM" && againShort(d + 86_400_000 * 2, d) === "May 7" && againShort(d + 5, d) === "in a moment", "…short, in the list: past midnight the time alone, further off the day", againShort(d + 3_600_000, d)); }
}
{
  ok(stoppedOf({}) === null && stoppedOf({ cut: { turn: "t" } }) === null, "older hosts have no stopped field");
  const s = { turn: "t", kind: "overloaded", at: 5 }; ok(stoppedOf({ stopped: { ...s, again: 7 } }).again === 7 && !("again" in stoppedOf({ stopped: { ...s, again: "7" } })) && !("again" in stoppedOf({ stopped: s })), "the page: when it goes on, if its host says so");
  ok(wokenBy("[From this host (Sagebrush): your last turn was cut short at 2026-12-27 05:00 UTC: usage limit reached. This host has you go on with it now (try 1 of 5); x]\n…") === "Went on by itself, after its turn was cut short: usage limit reached", "…and the line in the chat");
}
await done();
