// An agent's program that isn't on the host yet (agents/programs.ts install, agents/prepare.ts, chats/chats.ts), with a
// stand-in registry: a download that breaks off, stalls or isn't what was pinned; and the turn that waits for it: it says
// how far it is, runs with its message once, shares the install with other chats, is stopped, fails and is tried again,
// and goes on after the host stopped in the middle, whichever way it stopped.
//   bun host/test/test-install.mjs
// ci: checks.1 order=66 runner=bun
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentPrograms } from "../src/agents/programs.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";
import { registry } from "./registry.mjs";

const { ok, done } = check("install");
const home = tempHome("sbhost-install-"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.STUB_REQUESTS = join(home, "requests.log");
const given = () => (existsSync(process.env.STUB_REQUESTS) ? readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []);
/** how many times an agent was given these words */
const times = (words) => given().filter((x) => x.includes(words)).length;
const R = await registry(home), size = R.files.claude.length;
const fresh = () => { R.limit = Infinity; R.breakAt = R.then = null; R.status = 200; R.ranges = true; R.asked.length = 0; };

// ---- the download
{
  const make = (name, more = {}) => agentPrograms({ dir: join(home, name), log: () => {}, ...R.programs, ...more });
  const left = (name) => readdirSync(join(home, name, "agents"));
  const fails = async (p) => { try { await p; return null; } catch (e) { return e; } };

  fresh(); R.breakAt = 1_000_000;
  let P = make("p1"); const at = [];
  await P.install("claude", (p) => at.push(p));
  ok(R.asked.map((x) => x.from).join() === "0,1000000" && P.find("claude")?.how === "host", "a download that breaks off goes on from what came", R.asked);
  ok(at[0].got === 0 && at[0].total === size && at.every((p, i) => !i || p.got >= at[i - 1].got) && at.at(-1).step === "unpack", "how far it is: its size from the first word on, only ever more, then unpacking", at.slice(0, 3));
  ok(left("p1").join() === "claude-2.1.354", "nothing left beside it", left("p1"));

  fresh(); R.breakAt = 1_000_000; R.ranges = false; P = make("p2");
  await P.install("claude");
  ok(R.asked.length === 2 && !!P.find("claude"), "a registry that knows nothing of ranges: from the start, and right", R.asked);

  fresh(); R.limit = 500_000; P = make("p3", { stallMs: 300 });
  const stalled = P.install("claude");
  await until(() => R.asked.length > 1); R.limit = Infinity; await stalled;
  ok(R.asked.at(-1).from === 500_000 && !!P.find("claude"), "a connection that brings nothing any more is made again", R.asked);

  fresh(); R.breakAt = 2_000_000; R.then = 503; P = make("p4");
  let e = await fails(P.install("claude"));
  ok(e?.brief === "the download broke off" && R.asked.length === 4, "three tries in a row that bring nothing end it, said shortly", [e?.brief, R.asked]);
  fresh(); await P.install("claude");
  ok(R.asked[0].from === 2_000_000 && !!P.find("claude"), "…and the next install goes on from there", R.asked);

  fresh(); R.status = 404; e = await fails(make("p5").install("claude"));
  ok(e?.brief === "the registry answered 404" && R.asked.length === 1, "a registry without the package: said at once", [e?.brief, R.asked.length]);
  e = await fails(make("p6", { pins: { ...R.pins, claude: { version: "2.1.354", platforms: { "test-x": { ...R.pins.claude.platforms["test-x"], tarball: "http://127.0.0.1:9/x" } } } } }).install("claude"));
  ok(e?.brief === "this host can't reach the download", "a registry that can't be reached", e?.brief);
  e = await fails(make("p7", { platform: "other-y" }).install("claude"));
  ok(e?.brief === "there's none for this kind of host (other-y)", "a kind of host it isn't made for", e?.brief);

  // (what's on the disk is what's checked, whatever came when)
  fresh(); R.breakAt = 1_000_000; R.then = 503; P = make("p8");
  await fails(P.install("claude"));
  const part = join(home, "p8", "agents", left("p8")[0]), was = readFileSync(part); was[10] ^= 1; writeFileSync(part, was);
  fresh(); e = await fails(P.install("claude"));
  ok(e?.brief === "the download was damaged" && !P.find("claude") && left("p8").length === 0, "a part that isn't the package's: refused, and none of it kept", [e?.message, left("p8")]);
  await P.install("claude");
  ok(R.asked.at(-1).from === 0 && !!P.find("claude"), "…so the next one is right");

  fresh(); R.limit = 1_000_000; P = make("p9");
  const one = P.install("claude"); await until(() => existsSync(join(home, "p9", "agents")) && left("p9").some((n) => statSync(join(home, "p9", "agents", n)).size === 1_000_000));
  let heard = null; const two = P.install("claude", (p) => (heard ??= p));
  ok(one === two && heard?.got === 1_000_000, "one that joins an install hears at once how far it is", heard);
  R.limit = Infinity; await one;
}

// ---- the turn that waits for it
const start = (name) => startHost({ dir: join(home, name), name: "lite", home, work: join(home, "work"), origins: [], site: "http://localhost", programs: R.programs, log: () => {} });
const evs = (H, id) => H.chats.get(id).after(0, 1e9);
const turnEvents = (H, id) => evs(H, id).filter((e) => e.method === "turn.event").map((e) => ({ turn: e.params.turn_id, ...e.params.event }));
const count = (H, id, type) => turnEvents(H, id).filter((e) => e.type === type).length;
const prep = (H, id) => turnEvents(H, id).filter((e) => e.type === "model_prep");
const ended = (H, id, n = 1) => until(() => count(H, id, "turn_finished") >= n && !H.chats.isRunning(id));
const reply = (H, id) => turnEvents(H, id).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
/** the download held part way, and the chat's turn seen to wait there */
const partWay = async (H, id) => ok(await until(() => prep(H, id).some((e) => e.done > 0)), "(part of it came)", prep(H, id));
{
  fresh(); R.limit = 1_500_000;
  const H = start("h1");
  ok(!H.programs.find("claude") && !H.programs.find("codex"), "(neither program is there)");
  const a = H.chats.create("claude"), b = H.chats.create("claude");
  ok(H.chats.send(a.id, { id: "a1", text: "first words" }) === "started" && H.chats.send(b.id, { id: "b1", text: "other words" }) === "started", "a message to an agent that isn't installed is taken");
  await partWay(H, a.id); await partWay(H, b.id);
  const p = prep(H, a.id)[0];
  ok(p.state === "load" && p.program === "Claude Code" && p.step === "download" && p.done === 0 && p.total === size && /^Installing Claude Code \(4 MB\)$/.test(p.text), "its turn says at once what it waits for, and its size", p);
  ok(count(H, a.id, "turn_error") === 0 && H.chats.isRunning(a.id) && times("first words") === 0, "no error, and nothing given to an agent yet");
  ok(H.chats.send(a.id, { id: "a2", text: "second words", steer: true }) === "queued" && evs(H, a.id).at(-1).params.reason === undefined, "a message meanwhile waits behind it");
  R.limit = Infinity;
  ok(await ended(H, a.id, 2) && await ended(H, b.id), "once it's installed they run by themselves");
  ok(times("first words") === 1 && times("second words") === 1 && times("other words") === 1 && /first words/.test(reply(H, a.id)), "each message once", given());
  ok(R.asked.length === 1, "two chats, one download", R.asked);
  const t = turnEvents(H, a.id).filter((e) => e.turn === p.turn), steps = t.filter((e) => e.type === "model_prep").map((e) => e.step ?? e.state);
  ok([...new Set(steps)].join() === "download,unpack,ready" && t.filter((e) => e.type === "turn_started").length === 1 && t.at(-1).outcome === "completed", "downloading, unpacking, ready, then the answer, in the one turn", steps);
  ok(prep(H, a.id).length <= 30, "not an event for every piece that came", prep(H, a.id).length);
  ok(!!H.programs.find("claude"), "the host knows that it's installed now");
  const n = count(H, a.id, "model_prep"); H.chats.send(a.id, { id: "a3", text: "third words" }); await ended(H, a.id, 3);
  ok(count(H, a.id, "model_prep") === n && times("third words") === 1, "the next message has nothing to wait for");

  // ---- Codex the same; and only a message starts an install
  ok(!R.asked.some((x) => x.name === "codex"), "nothing asked for Codex, which no chat here used");
  const c = H.chats.create("codex");
  H.chats.send(c.id, { id: "c1", text: "codex words" });
  ok(await ended(H, c.id) && prep(H, c.id)[0].program === "Codex" && prep(H, c.id).at(-1).state === "ready" && turnEvents(H, c.id).at(-1).outcome === "completed", "Codex: the same", turnEvents(H, c.id).slice(-3));
  H.stop();
}
{
  // ---- stopped
  fresh(); R.limit = 1_000_000;
  const H = start("h2"), a = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: "never mind this" }); await partWay(H, a.id);
  H.chats.interrupt(a.id);
  ok(await ended(H, a.id) && turnEvents(H, a.id).at(-1).outcome === "interrupted", "Stop ends the waiting at once");
  R.limit = Infinity;
  ok(await until(() => !!H.programs.find("claude")) && R.asked.length === 1, "…and the install goes on");
  await sleep(300);
  ok(times("never mind this") === 0, "…and the message stopped isn't run");
  H.stop();
}
{
  // ---- failed, and tried again
  fresh(); R.status = 404;
  const H = start("h3"), a = H.chats.create("claude"), b = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: "try these" }); H.chats.send(a.id, { id: "a2", text: "and these" });
  await until(() => !H.chats.isRunning(a.id));
  const last = turnEvents(H, a.id).slice(-2);
  ok(last[0].state === "failed" && last[0].text === "Couldn't install Claude Code: the registry answered 404" && last[1].outcome === "error" && count(H, a.id, "turn_error") === 0, "a failed install: why, in one line", last);
  ok(R.asked.length === 1 && H.chats.list().find((x) => x.id === a.id).queued === 1, "what waited behind it goes on waiting (it doesn't try by itself)", R.asked);
  R.status = 200;
  ok(H.chats.retry(b.id, last[0].turn) === false && H.chats.retry(a.id, "t0") === false && H.chats.retry(a.id, last[0].turn) === true && H.chats.retry(a.id, last[0].turn) === false, "tried again: that turn, once");
  ok(await ended(H, a.id, 2) && times("try these") === 1 && times("and these") === 1 && turnEvents(H, a.id).at(-1).outcome === "completed", "…and its messages run, once", given());
  ok(H.chats.retry(a.id, last[0].turn) === false, "…and it can't be again");
  H.stop();
}
{
  // ---- failed, the host started again, and then another message, or Try again
  fresh(); R.status = 404;
  let H = start("h4"); const a = H.chats.create("claude"), b = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: "earlier words" }); H.chats.send(b.id, { id: "b1", text: "kept words" });
  await until(() => !H.chats.isRunning(a.id) && !H.chats.isRunning(b.id)); H.stop();
  fresh(); H = start("h4"); await sleep(200);
  ok(R.asked.length === 0 && !H.chats.isRunning(a.id), "one that failed isn't tried by a restart");
  H.chats.send(a.id, { id: "a2", text: "later words" });
  ok(await ended(H, a.id, 2) && given().some((x) => /earlier words[^]*later words/.test(x)), "the next message takes the earlier one with it", given());
  ok(H.chats.retry(b.id, prep(H, b.id)[0].turn) && await ended(H, b.id, 2) && times("kept words") === 1, "Try again after a restart");
  H.stop();
}
for (const how of ["stopped", "killed"]) {
  // ---- the host stopped in the middle
  fresh(); R.limit = 2_000_000;
  const words = `${how} words`, dir = `h5-${how}`;
  let H = start(dir); const a = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: words }); H.chats.send(a.id, { id: "a2", text: `behind ${how}` });
  await until(() => prep(H, a.id).some((e) => e.done > 1_000_000));
  const turn = prep(H, a.id)[0].turn;
  let on = dir;
  // (killed: what was on the disk just then, on its own)
  if (how === "killed") { on = `${dir}-2`; cpSync(join(home, dir), join(home, on), { recursive: true }); }
  H.stop(); await sleep(100); R.limit = Infinity; R.asked.length = 0;
  if (how === "killed") { await sleep(400); }
  const before = times(words);
  H = start(on);
  ok(H.chats.isRunning(a.id) && H.chats.list()[0].queued === 1, `${how} while it waited: the next start waits again, what was behind it too`);
  ok(H.chats.send(a.id, { id: "a1", text: words }) === "duplicate", "…its message is known, so it isn't taken twice");
  ok(await ended(H, a.id, 2) && times(words) === before + 1 && times(`behind ${how}`) === 1, "…and each message runs, once", [before, given()]);
  ok(turnEvents(H, a.id).filter((e) => e.turn === turn && e.type === "turn_started").length === 1 && turnEvents(H, a.id).filter((e) => e.turn === turn).at(-1).outcome === "completed", "…in the same turn");
  ok(R.asked[0].from >= 1_000_000, "…its download gone on with", R.asked);
  H.stop();
  // (and cut off once the agent may have had it: never given again)
  const l = join(home, on, "chats", a.id), all = [...readdirSync(join(l, "chunks")).sort().map((f) => readFileSync(join(l, "chunks", f), "utf8")), readFileSync(join(l, "live.jsonl"), "utf8")].join("").split("\n").filter(Boolean);
  const cut = all.findIndex((x) => JSON.parse(x).params.event?.state === "ready");
  cpSync(join(home, on), join(home, `${on}-cut`), { recursive: true });
  const lc = join(home, `${on}-cut`, "chats", a.id); for (const f of readdirSync(join(lc, "chunks"))) Bun.spawnSync(["rm", join(lc, "chunks", f)]);
  writeFileSync(join(lc, "live.jsonl"), all.slice(0, cut + 1).join("\n") + "\n");
  H = start(`${on}-cut`); await sleep(500);
  ok(!H.chats.isRunning(a.id) && times(words) === before + 1, "one whose agent was about to be given it isn't run again");
  H.stop();
}
{
  // ---- a restart that can't wait, given up; and one that comes
  fresh(); R.limit = 1_000_000;
  const H = start("h6"), a = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: "hold on" }); await partWay(H, a.id);
  ok(H.chats.busy() === 1, "a turn that waits is one that runs, to an update that waits for them");
  H.chats.paused = "the host is restarting"; H.chats.interruptAll();
  ok(H.chats.busy() === 0 && count(H, a.id, "turn_finished") === 0, "an update now ends the others, not this one");
  R.limit = Infinity; await until(() => !!H.programs.find("claude")); await sleep(400);
  ok(times("hold on") === 0 && prep(H, a.id).at(-1).state === "load", "…which doesn't begin just before the restart", prep(H, a.id).at(-1));
  H.chats.paused = null;
  ok(await ended(H, a.id) && times("hold on") === 1, "…and does once that's given up");
  H.stop();
}
{
  // ---- a wake (its watch gives it again after a restart, so it's never taken up as the person's is)
  fresh(); R.limit = 1_000_000;
  let H = start("h7"); const a = H.chats.create("claude");
  H.chats.wake(a.id, { id: "w1", text: "wake words" }); await partWay(H, a.id);
  ok(H.chats.had(a.id, "w1") === null, "a wake whose turn waits: not known yet to have arrived");
  H.stop(); R.limit = Infinity; H = start("h7"); await sleep(300);
  ok(!H.chats.isRunning(a.id) && H.chats.had(a.id, "w1") === false, "…and stopped there, it never did, so its watch gives it again");
  H.chats.wake(a.id, { id: "w1", text: "wake words" });
  ok(await until(() => times("wake words") === 1 && !H.chats.isRunning(a.id)) && H.chats.had(a.id, "w1") === true, "…and it runs once");
  H.stop();
}
const idle = (H, id) => until(() => !H.chats.isRunning(id));
{
  // ---- what waits behind one that failed, the host stopped and started: also when that one was an answer only
  fresh(); R.status = 404;
  let H = start("h8"); const a = H.chats.create("claude"), b = H.chats.create("claude");
  H.chats.ask(b.id, [{ text: "Which one?" }]);
  const q = H.chats.openQuestions(b.id)[0].id;
  H.chats.send(a.id, { id: "m1", text: "in front" }); H.chats.send(a.id, { id: "m2", text: "behind that" });
  H.chats.answer(b.id, q, { id: "m1", text: "this one" }); H.chats.send(b.id, { id: "m2", text: "behind an answer" });
  await idle(H, a.id); await idle(H, b.id); H.stop();
  fresh(); H = start("h8");
  ok(H.chats.list().every((x) => x.queued === 1 && !x.running) && H.chats.openQuestions(b.id)[0]?.id === q, "the host stopped after a failed install: what waited behind it still waits, a question whose answer wasn't given is open", H.chats.list());
  ok(H.chats.retry(a.id, prep(H, a.id).at(-1).turn) && H.chats.retry(b.id, prep(H, b.id).at(-1).turn) && await until(() => ["in front", "behind that", "behind an answer"].every((w) => times(w) === 1)) && times("this one") === 0, "…and Try again gives it", given().slice(-3));
  await idle(H, a.id); await idle(H, b.id); H.stop();
}

// ---- a log that can't be written just as the install is done: nothing is given that a restart would give again
for (const what of ["everything", "only that"]) {
  fresh(); R.limit = 1_000_000;
  const dir = `h10-${what.split(" ")[0]}`, words = `given once, ${what}`;
  let H = start(dir); const a = H.chats.create("claude"), L = H.chats.get(a.id), append = L.append;
  H.chats.send(a.id, { id: "m1", text: words }); H.chats.send(a.id, { id: "m2", text: `behind it, ${what}` }); await partWay(H, a.id);
  const turn = prep(H, a.id)[0].turn, D = H.chats.claude, begin = D.turn;
  let begun = 0; D.turn = function (...x) { begun++; return begin.apply(this, x); };
  L.append = function (m, p, sync) { if (what === "everything" || p.event?.state === "ready") throw new Error("ENOSPC: no space left on device"); return append.call(this, m, p, sync); };
  R.limit = Infinity;
  ok(await idle(H, a.id) && !!H.programs.find("claude") && begun === 0 && times(words) === 0, `"ready" can't be written (${what} fails): the turn ends, and its agent is given nothing`, [begun, given().slice(-2)]);
  cpSync(join(home, dir), join(home, `${dir}-2`), { recursive: true });
  delete L.append;
  ok(H.chats.list()[0].queued === 1 && H.chats.retry(a.id, turn) && await until(() => times(`behind it, ${what}`) === 1) && await idle(H, a.id) && times(words) === 1 && begun > 0, "…once it can be, Try again gives it, once, and what's behind it", given().slice(-2));
  const said = turnEvents(H, a.id).filter((e) => e.turn === turn).slice(-2);
  ok(said[0].state === "failed" && /can't write to its disk$/.test(said[0].text) && said[1].outcome === "error", "…and the log says how that turn ended", said);
  H.stop();
  // (killed while it couldn't be written)
  H = start(`${dir}-2`); await sleep(300);
  if (what === "everything") ok(await until(() => times(`behind it, ${what}`) === 2) && await idle(H, a.id) && times(words) === 2, "…killed before that: the next start takes the turn up, once");
  else ok(!H.chats.isRunning(a.id) && times(words) === 1 && H.chats.retry(a.id, turn) && await until(() => times(words) === 2), "…killed before that: it waits to be tried again");
  await idle(H, a.id);
  H.stop();
}
{
  // (a wake is given again by its watch, so Try again doesn't too)
  fresh(); R.limit = 1_000_000;
  const H = start("h11"), a = H.chats.create("claude"), L = H.chats.get(a.id), append = L.append, wake = { id: "w1", text: "a wake on a full disk" };
  H.chats.wake(a.id, wake); await partWay(H, a.id);
  const turn = prep(H, a.id)[0].turn;
  L.append = function (m, p, sync) { if (p.event?.state === "ready") throw new Error("ENOSPC: no space left on device"); return append.call(this, m, p, sync); };
  R.limit = Infinity; await idle(H, a.id); delete L.append;
  ok(times(wake.text) === 0 && H.chats.had(a.id, "w1") === false && H.chats.retry(a.id, turn) === false, "a wake not given for that: only its watch gives it again");
  H.chats.wake(a.id, wake); await until(() => times(wake.text) === 1); await idle(H, a.id);
  ok(times(wake.text) === 1 && H.chats.had(a.id, "w1") === true, "…and it runs once");
  H.stop();
}
R.stop();
done();
