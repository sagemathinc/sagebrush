// An agent's program that isn't on the host yet (agents/programs.ts install, agents/prepare.ts, chats/chats.ts), with a
// stand-in registry: a download that breaks off, stalls or isn't what was pinned; and the turn that waits for it: it says
// how far it is, runs with its message once, shares the install with other chats, is stopped, fails and is tried again,
// and goes on after the host stopped in the middle, whichever way it stopped.
//   bun host/test/test-install.mjs
// ci: checks.1 order=66 runner=bun
import "../../web/own-home.mjs";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installs } from "../src/agents/prepare.ts";
import { agentPrograms } from "../src/agents/programs.ts";
import { accountChoice } from "../src/agents/accounts.ts";
import { Chats } from "../src/chats/chats.ts";
import { ConversationLog } from "../src/chats/log.ts";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";
import { registry } from "./registry.mjs";

const { ok, done } = check("install");
const home = tempHome("sbhost-install-"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.STUB_REQUESTS = join(home, "requests.log");
process.env.STUB_LOG = join(home, "stub.log");
/** what either agent was given, in order */
const told = () => (existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l).text) : []);
const given = () => (existsSync(process.env.STUB_REQUESTS) ? readFileSync(process.env.STUB_REQUESTS, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l).text) : []);
/** how many times an agent was given these words */
const times = (words) => given().filter((x) => x.includes(words)).length;
const R = await registry(home), size = R.files.claude.length;
const fresh = () => { R.limit = Infinity; R.breakAt = R.then = null; R.status = 200; R.ranges = true; R.asked.length = 0; };

// A whole download within one reporting interval, with and without a known total.
for (const total of [4_000_000, 0]) {
  const heard = [];
  const start = installs({ known: () => false, findAsync: async () => null, allowed: () => true, size: () => undefined, async install(_, report) {
    for (const got of [0, 1_000_000, 2_000_000, 4_000_000]) report({ step: "download", got, total });
    report({ step: "unpack", got: 4_000_000, total });
  } }, "codex");
  await start((p) => heard.push(p));
  const first = heard.find((p) => p.done > 0), last = heard.at(-2);
  ok(first?.done === 1_000_000 && last.done === 4_000_000 && heard.at(-1).text === "Installing Codex" &&
    (total ? first.frac === 0.25 && last.frac === 1 : heard.every((p) => p.frac === undefined && p.total === undefined)),
    `fast Codex download: first and last amounts before installation, ${total ? "with fractions" : "without a made-up fraction"}`, heard);
}

// More than a reporting interval per piece. Advance the clock without making the suite wait.
{
  const heard = [], now = Date.now;
  let time = now();
  const start = installs({ known: () => false, findAsync: async () => null, allowed: () => true, size: () => undefined, async install(_, report) {
    const total = 200_000_000;
    try {
      Date.now = () => time;
      for (let got = 0; got <= total; got += 100_000) { time += 600; report({ step: "download", got, total }); }
      report({ step: "unpack", got: total, total });
    } finally { Date.now = now; }
  } }, "codex");
  await start((p) => { if (p.step === "download") heard.push(p.done); });
  ok(heard.length >= 100 && heard.length <= 203 && heard[1] === 100_000 && heard.at(-1) === 200_000_000,
    "slow 200 MB download: first and last amounts, with at most one update per MB in between", heard.length);
}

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
const unasked = (name, more = {}) => startHost({ dir: join(home, name), name: "lite", home, work: join(home, "work"), origins: [], site: "http://localhost", programs: R.programs, log: () => {}, ...more });
/** a host whose person has said yes to both programs */
const start = (name) => { const H = unasked(name); for (const k of ["claude", "codex"]) H.programs.allow(k); return H; };
const evs = (H, id) => H.chats.get(id).after(0, 1e9);
const turnEvents = (H, id) => evs(H, id).filter((e) => e.method === "turn.event").map((e) => ({ turn: e.params.turn_id, ...e.params.event }));
const count = (H, id, type) => turnEvents(H, id).filter((e) => e.type === type).length;
const prep = (H, id) => turnEvents(H, id).filter((e) => e.type === "model_prep");
const ended = (H, id, n = 1) => until(() => count(H, id, "turn_finished") >= n && !H.chats.isRunning(id));
const reply = (H, id) => turnEvents(H, id).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
/** the download held part way, and the chat's turn seen to wait there */
const partWay = async (H, id) => ok(await until(() => prep(H, id).some((e) => e.done > 0)), "(part of it came)", prep(H, id));
{
  // ---- nobody was asked: nothing is installed because somebody wrote a message
  fresh();
  let H = unasked("h0"), a = H.chats.create("claude"), last = () => prep(H, a.id).at(-1); const n = (w) => times(w);
  H.chats.send(a.id, { id: "a1", text: "the first of all" }); H.chats.send(a.id, { id: "a2", text: "the one behind" });
  await until(() => !H.chats.isRunning(a.id));
  ok(R.asked.length === 0 && last().state === "failed" && last().code === "not_installed" && last().size === size && last().program === "Claude Code" && last().text === "Claude Code isn't installed on this host. Installing it downloads 4 MB.", "a message to an agent that isn't installed, and nobody asked: nothing is downloaded, and its turn says so, and the size", last());
  H.stop(); H = unasked("h0"); await sleep(200);
  H.chats.wake(a.id, { id: "w1", text: "a wake at night" }); await sleep(100); await until(() => !H.chats.isRunning(a.id));
  H.chats.send(a.id, { id: "a3", text: "and once more" }); await sleep(100); await until(() => !H.chats.isRunning(a.id));
  ok(R.asked.length === 0 && last().code === "not_installed" && n("the first of all") === 0, "…nor by a restart, a wake or the next message", R.asked);
  ok(H.chats.retry(a.id, last().turn) === true && await until(() => !H.chats.isRunning(a.id)) && R.asked.length === 0, "…nor when the host itself tries again");
  ok(H.chats.retry(a.id, last().turn, { press: true }) && await until(() => n("and once more") === 1, 10_000) && n("the first of all") === 1 && n("the one behind") === 1 && R.asked.length === 1, "the person's Try again, the size before them, is the yes: it's installed, and all that waited is given, once", given());
  await until(() => !H.chats.isRunning(a.id)); H.stop();
}
{
  // ---- nor by a wake, a schedule, or another agent's message: each waits, over a restart, till the person says yes
  fresh();
  const soon = { watches: { every: { tick: 50, batch: 50 } } }; let H = unasked("h0a", soon); const chats = ["wakes", "schedules", "peers"].map((t) => H.chats.create("claude", t).id), [w, s, p] = chats, words = ["a watch has fired", "it is time again", "from another agent"];
  const all = async () => { await sleep(500); await until(() => !chats.some((x) => H.chats.isRunning(x)), 10_000); };
  H.chats.wake(w, { id: "w1", text: words[0] }); H.watches.wake(s, words[1]); H.chats.send(p, { id: "p1", text: words[2], from: "helper" }); await all();
  const kept = () => R.asked.length === 0 && !H.programs.find("claude") && chats.every((x) => prep(H, x).at(-1)?.code === "not_installed") && words.every((x) => times(x) === 0), before = kept(), turns = () => chats.map((x) => count(H, x, "turn_started")).join(), n0 = turns();
  H.stop(); H = unasked("h0a", soon); await all();
  ok(before && kept() && turns() === n0, "a wake, a schedule and another agent's message leave the program uninstalled, over a restart too, and aren't tried over and over", [R.asked, n0, turns(), chats.map((x) => prep(H, x).at(-1))]);
  for (const x of chats) H.chats.retry(x, prep(H, x).at(-1).turn, { press: true });
  ok(await until(() => words.every((x) => times(x) === 1), 10_000) && R.asked.length === 1, "…and each is given, once, after the person's yes", [given().slice(-4), R.asked]);
  await all(); H.stop();
}
{
  // ---- what is no yes
  const agents = (n) => join(home, n, "agents"), idle = (H, id) => until(() => !H.chats.isRunning(id), 10_000), first = (H, words) => { const id = H.chats.create("claude").id; H.chats.wake(id, { id: "w" + words.length, text: words }); return id; };
  const waits = (H, id) => R.asked.length === 0 && prep(H, id).at(-1)?.code === "not_installed" && prep(H, id).at(-1).size === size;
  const left = [["nothing of it yet", ".claude-2.1.354.tgz.part", 0], ["a part of it", ".claude-2.1.354.tgz.part", 65_536], ["a part of an older version", ".claude-2.1.200.tgz.part", 65_536], ["one cut off as it was unpacked", ".install-claude-1-1", null]];
  for (const [i, [what, name, bytes]] of left.entries()) {
    fresh(); mkdirSync(agents("no" + i), { recursive: true }); if (bytes === null) mkdirSync(join(agents("no" + i), name)); else writeFileSync(join(agents("no" + i), name), R.files.claude.subarray(0, bytes));
    const H = unasked("no" + i), a = first(H, "a wake over what is left"); await sleep(100); await idle(H, a);
    ok(waits(H, a), `what an older host left of a download it began by itself is no yes: ${what}`, [R.asked, prep(H, a)]); H.stop();
  }
  // (the program was there, and signed out: that said no size)
  fresh(); process.env.STUB_OUT = join(home, "signed-out"); writeFileSync(process.env.STUB_OUT, "");
  let H = unasked("no-in", { given: { claude: join(import.meta.dir, "stubs", "claude") } }); const a = H.chats.create("claude").id;
  H.chats.send(a, { id: "a1", text: "before it was signed in" }); await sleep(100); await idle(H, a); const turn = turnEvents(H, a).at(-1), out = turnEvents(H, a).some((e) => JSON.stringify(e).includes("host_not_signed_in")); H.stop();
  rmSync(process.env.STUB_OUT); delete process.env.STUB_OUT;
  H = unasked("no-in"); const tried = H.chats.retry(a, turn.turn, { press: true }); await sleep(100); await idle(H, a);
  ok(out && tried && waits(H, a), "Try again on a turn that wasn't signed in is no yes to installing: the size is said first", [turn, tried, R.asked, prep(H, a)]);
  ok(H.chats.retry(a, prep(H, a).at(-1).turn, { press: true }) && await until(() => /before it was signed in/.test(reply(H, a)), 10_000), "…and the next one is, with its size before them"); await idle(H, a); H.stop();
  // (two chats wait for the one program; the second is tried again when it's here)
  fresh(); H = unasked("no-two"); const two = ["one of two", "two of two"].map((t, i) => { const id = H.chats.create("claude").id; H.chats.send(id, { id: "t" + i, text: t }); return id; });
  await sleep(100); for (const x of two) await idle(H, x);
  for (const x of two) { H.chats.retry(x, prep(H, x).at(-1).turn, { press: true }); await until(() => /of two/.test(reply(H, x)), 10_000); await idle(H, x); }
  ok(R.asked.length === 1 && readdirSync(agents("no-two")).join() === "claude-2.1.354", "a yes to a program that's here already isn't kept", [R.asked, readdirSync(agents("no-two"))]); H.stop();
  fresh(); rmSync(join(agents("no-two"), "claude-2.1.354"), { recursive: true }); H = unasked("no-two"); const c = first(H, "after it was taken away"); await sleep(100); await idle(H, c);
  ok(waits(H, c), "…so when the program is taken away, it's asked again", [R.asked, prep(H, c)]); H.stop();
}
{
  // ---- the yes as a page gives it
  fresh();
  let H = unasked("h0b", { port: 0 }); const p = H.pairingLink();
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const call = async (m, x) => { const r = await client.call(m, x); return r.error ? r.error.message : r.result; }, idle = (id) => until(() => !H.chats.isRunning(id), 10_000);
  const l0 = (await call("accounts.list", {})).agents.find((x) => x.agent === "claude");
  ok(l0.installed === false && l0.size === size, "accounts.list: how much installing it downloads", l0);
  const a = (await call("chat.create", { agent: "claude" })).conversation.id;
  await call("chat.send", { conversation: a, id: "a1", text: "waits for a yes" }); await idle(a);
  const turn = prep(H, a).at(-1).turn;
  // (another agent chosen: that one's size wasn't said)
  await call("chat.set", { conversation: a, agent: "codex" });
  await call("chat.retry", { conversation: a, turn }); await idle(a);
  ok(R.asked.length === 0 && prep(H, a).at(-1).program === "Codex" && prep(H, a).at(-1).code === "not_installed", "Try again after another agent was chosen isn't a yes to that one", prep(H, a).at(-1));
  ok(/install/.test(await call("chat.set", { conversation: a, title: "x", install: true })) && /install/.test(await call("chat.create", { agent: "claude", install: "yes" })), "a yes to no agent, or one that's no yes, is refused");
  // (a page that heard "not installed" a moment ago, and asks again as soon as it's told that something changed)
  const facts = async () => (await call("host.facts", {})).agents.find((x) => x.agent === "codex"), told = () => client.notes.filter((x) => x.method === "accounts.changed").length;
  await facts(); await until(async () => !(await facts()).asking); await sleep(100);
  const f0 = await facts(), n0 = told(), first = until(() => told() > n0, 10_000).then(facts);
  await call("chat.retry", { conversation: a, turn: prep(H, a).at(-1).turn, install: true }); await until(() => /waits for a yes/.test(reply(H, a)), 10_000); await idle(a);
  ok(R.asked.map((x) => x.name).join() === "codex" && reply(H, a).split("waits for a yes").length === 2, "chat.retry with install: the present agent's program is installed, and has the message, once", [R.asked, reply(H, a)]);
  const f1 = await first;
  ok(f0.installed === false && f1.installed === true && f1.size === undefined, "host.facts says that it's installed from the first word that something changed", [f0, f1]);
  ok(await until(async () => (await facts()).accounts.every((x) => !x.asking), 10_000), "…and who is signed in there follows", await facts());
  // (a look that began before it was installed, and ends after)
  let there = null, end; const looks = [], A = accountChoice(join(home, "h0d"), () => {}, { programs: { findAsync: (k) => (k !== "codex" ? Promise.resolve(null) : looks.push(1) === 1 ? new Promise((r) => { end = () => r(null); }) : Promise.resolve(there)) } });
  A.now(); await until(() => !!end); there = { bin: join(home, "none"), how: "host" }; A.installed("codex"); end(); await until(() => looks.length > 1); await sleep(50);
  const f2 = A.now().find((x) => x.agent === "codex");
  ok(f2.installed === true && looks.length > 1, "…nor does a look from before it was installed say otherwise", [f2, looks.length]);
  const b = (await call("chat.create", { agent: "claude", install: true })).conversation.id;
  ok(R.asked.length === 1, "chosen with its size before them: nothing is downloaded yet");
  H.stop(); H = unasked("h0b");
  H.chats.send(b, { id: "b1", text: "chosen in the picker" }); await until(() => times("chosen in the picker") === 1, 10_000); await idle(b);
  ok(times("chosen in the picker") === 1 && !prep(H, b).some((e) => e.code) && readdirSync(join(home, "h0b", "agents")).every((x) => !x.endsWith(".yes")), "…the first message installs it with no more questions, over a restart too", prep(H, b).at(-1));
  H.stop(); client.close?.();
  // (an older version is here: the newer one that the host was tested with isn't asked about)
  fresh(); mkdirSync(join(home, "h0c", "agents", "claude-1.0.0"), { recursive: true }); H = unasked("h0c"); const c = H.chats.create("claude").id;
  H.chats.send(c, { id: "c1", text: "after an update" }); await until(() => times("after an update") === 1, 10_000); await idle(c);
  ok(times("after an update") === 1 && !prep(H, c).some((e) => e.code), "a program that only gets a newer version isn't asked about again"); H.stop();
}
{
  // (the yes that comes with another agent chosen for a chat)
  fresh();
  const H = unasked("h0e", { port: 0 }), p = H.pairingLink();
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const c = H.chats.create("codex").id, r = await client.call("chat.set", { conversation: c, agent: "claude", install: true });
  await new Promise((f) => setTimeout(f, 600)); // (nor a moment later, by itself)
  ok(r.result?.conversation?.agent === "claude" && R.asked.length === 0, "another agent chosen for a chat with its size before the person: nothing is downloaded yet", [r, R.asked]);
  H.chats.send(c, { id: "e1", text: "chosen in the header" }); await until(() => !H.chats.isRunning(c), 10_000);
  ok(times("chosen in the header") === 1 && !prep(H, c).some((e) => e.code) && R.asked.map((x) => x.name).join() === "claude", "…the first message installs that one, with no more questions", [prep(H, c).at(-1), R.asked]);
  H.stop(); client.close?.();
}
{
  fresh(); R.limit = 1_500_000;
  const H = start("h1");
  ok(!H.programs.find("claude") && !H.programs.find("codex"), "(neither program is there)");
  const a = H.chats.create("claude"), b = H.chats.create("claude");
  ok(H.chats.send(a.id, { id: "a1", text: "first words" }) === "started" && H.chats.send(b.id, { id: "b1", text: "other words" }) === "started", "a message to an agent that isn't installed is taken");
  await partWay(H, a.id); await partWay(H, b.id);
  const p = prep(H, a.id)[0];
  ok(p.state === "load" && p.program === "Claude Code" && p.step === "download" && p.done === 0 && p.total === size && /^Downloading Claude Code \(4 MB\)$/.test(p.text), "its turn says at once what it waits for, and its size", p);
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
  // (and cut off once the agent was given it: its own record has it, so never again)
  const l = join(home, on, "chats", a.id), all = [...readdirSync(join(l, "chunks")).sort().map((f) => readFileSync(join(l, "chunks", f), "utf8")), readFileSync(join(l, "live.jsonl"), "utf8")].join("").split("\n").filter(Boolean);
  const cut = all.findIndex((x) => JSON.parse(x).method === "chat.given");
  cpSync(join(home, on), join(home, `${on}-cut`), { recursive: true });
  const lc = join(home, `${on}-cut`, "chats", a.id); for (const f of readdirSync(join(lc, "chunks"))) Bun.spawnSync(["rm", join(lc, "chunks", f)]);
  writeFileSync(join(lc, "live.jsonl"), all.slice(0, cut + 1).join("\n") + "\n");
  H = start(`${on}-cut`); await sleep(500);
  ok(!H.chats.isRunning(a.id) && times(words) === before + 1, "one whose agent was given it isn't run again");
  const its = turnEvents(H, a.id).filter((e) => e.turn === turn).slice(-2);
  ok(its.map((e) => e.code ?? e.outcome).join() === "host_stopped,error" && await until(() => times(`behind ${how}`) === 2), "…and says that the host stopped; what was behind it runs", its);
  H.stop();
}
{
  // ---- a restart that can't wait, given up; and one that comes
  fresh(); R.limit = 1_000_000;
  const H = start("h6"), a = H.chats.create("claude");
  H.chats.send(a.id, { id: "a1", text: "slow, hold on" }); await partWay(H, a.id);
  ok(H.chats.busy() === 1, "a turn that waits is one that runs, to an update that waits for them");
  H.chats.paused = "the host is restarting"; H.chats.interruptAll();
  ok(H.chats.busy() === 0 && count(H, a.id, "turn_finished") === 0, "an update now ends the others, not this one");
  R.limit = Infinity; await until(() => !!H.programs.find("claude")); await sleep(400);
  ok(times("hold on") === 0 && prep(H, a.id).at(-1).state === "load", "…which doesn't begin just before the restart", prep(H, a.id).at(-1));
  H.chats.paused = null;
  await until(() => times("hold on") === 1);
  ok(H.chats.isRunning(a.id) && !existsSync(join(home, "h6", "chats", a.id, "waiting.json")), "(nothing is kept of what waited once it has begun)");
  ok(await ended(H, a.id) && times("hold on") === 1, "…and does once that's given up");
  H.stop();
}
{
  // ---- a wake: taken up after a restart as the person's messages are, so its watch doesn't give it again
  fresh(); R.limit = 1_000_000;
  let H = start("h7"); const a = H.chats.create("claude");
  H.chats.wake(a.id, { id: "w1", text: "wake words" }); await partWay(H, a.id);
  ok(H.chats.had(a.id, "w1") === null, "a wake whose turn waits: not known yet to have arrived");
  H.stop(); H = start("h7");
  ok(H.chats.isRunning(a.id) && H.chats.had(a.id, "w1") === null, "…nor is it after a restart, where it waits again");
  R.limit = Infinity;
  ok(H.chats.wake(a.id, { id: "w1", text: "wake words" }) === true, "…and stopped there, it goes on after the restart: given again, it's the one that's there");
  ok(await until(() => times("wake words") === 1 && !H.chats.isRunning(a.id)) && H.chats.had(a.id, "w1") === true, "…and it runs once");
  H.stop();
}
// ---- a message taken back before its agent had it
const dropped = (H, id) => evs(H, id).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").map((e) => e.params.id).join();
const idle = (H, id) => until(() => !H.chats.isRunning(id));
const BACK = "Taken back: Claude Code didn't get it";
{
  // ---- its install failed
  fresh(); R.status = 404;
  let H = start("h8"); const [a, b, c, d] = ["a", "b", "c", "d"].map((t) => H.chats.create("claude", t));
  for (const [x, w] of [[a, "gone at once"], [b, "gone by a restart"], [c, "gone of two"], [d, "gone before one"]]) H.chats.send(x.id, { id: "m1", text: w });
  for (const [x, w] of [[c, "stays of two"], [d, "stays behind one"]]) H.chats.send(x.id, { id: "m2", text: w });
  for (const x of [a, b, c, d]) await idle(H, x.id);
  const turn = (x) => prep(H, x.id).at(-1).turn;
  ok(H.chats.withdraw(a.id, "m1") === "withdrawn" && H.chats.withdraw(a.id, "m1") === "withdrawn" && dropped(H, a.id) === "m1", "one whose install failed is taken back, with one receipt", dropped(H, a.id));
  ok(prep(H, a.id).at(-1).text === BACK && prep(H, a.id).at(-1).step === "back", "…and its turn says so", prep(H, a.id).at(-1));
  ok(H.chats.retry(a.id, turn(a)) === false && H.chats.send(a.id, { id: "m1", text: "gone at once" }) === "withdrawn", "…Try again has nothing to give, nor is it taken when it comes again");
  // (both in one turn, which fails too)
  H.chats.retry(c.id, turn(c)); await idle(H, c.id);
  ok(H.chats.withdraw(c.id, "m1") === "withdrawn" && prep(H, c.id).at(-1).step === undefined, "one of two: the other still waits to be tried again");
  H.chats.withdraw(b.id, "m1"); H.chats.withdraw(d.id, "m1");
  fresh();
  H.chats.send(a.id, { id: "m3", text: "hello a" }); await until(() => times("hello a") === 1);
  ok(await idle(H, a.id) && times("hello a") === 1 && times("gone at once") === 0, "the next message goes without it", given().slice(-1));
  H.stop(); H = start("h8"); await sleep(200);
  ok(H.chats.withdraw(b.id, "m1") === "withdrawn" && dropped(H, b.id) === "m1" && H.chats.retry(b.id, turn(b)) === false && ![b, c, d].some((x) => H.chats.isRunning(x.id)), "the host started again: still taken back");
  H.chats.send(b.id, { id: "m3", text: "hello b" }); await until(() => times("hello b") === 1); await idle(H, b.id);
  ok(times("hello b") === 1 && times("gone by a restart") === 0, "…and the next message goes without it");
  ok(H.chats.retry(c.id, turn(c)) && await until(() => times("stays of two") === 1) && times("gone of two") === 0, "…Try again gives only the other of two");
  ok(H.chats.retry(d.id, turn(d)) && await until(() => times("stays behind one") === 1) && times("gone before one") === 0, "…or what waited behind it");
  for (const x of [c, d]) await idle(H, x.id);
  H.stop();
}
{
  // ---- it's still being installed
  fresh(); R.status = 404;
  let H = start("h9"); const [a, b, c, d] = ["a", "b", "c", "d"].map((t) => H.chats.create("claude", t));
  H.chats.send(c.id, { id: "m1", text: "back of a pair" }); H.chats.send(c.id, { id: "m2", text: "kept of a pair" }); await idle(H, c.id);
  fresh(); R.limit = 1_000_000;
  H.chats.retry(c.id, prep(H, c.id).at(-1).turn);
  H.chats.send(a.id, { id: "m1", text: "back alone" }); H.chats.send(b.id, { id: "m1", text: "back in front" }); H.chats.send(b.id, { id: "m2", text: "kept behind" });
  const q = (H.chats.ask(d.id, [{ text: "Which one?" }]), H.chats.openQuestions(d.id)[0].id);
  H.chats.wake(d.id, { id: "w1", text: "a wake waits" });
  for (const x of [a, b, d]) await partWay(H, x.id);
  await until(() => prep(H, c.id).at(-1).done > 0);
  ok(H.chats.withdraw(a.id, "m1") === "withdrawn" && await idle(H, a.id) && dropped(H, a.id) === "m1", "taken back while its agent is being installed");
  ok(turnEvents(H, a.id).at(-2).text === BACK && turnEvents(H, a.id).at(-1).outcome === "interrupted", "…its turn ends, and says so", turnEvents(H, a.id).slice(-2));
  ok(H.chats.withdraw(b.id, "m1") === "withdrawn" && await until(() => count(H, b.id, "turn_started") === 2) && H.chats.isRunning(b.id) && H.chats.list().find((x) => x.id === b.id).queued === 0, "…what's behind it waits in its place");
  ok(H.chats.withdraw(c.id, "m1") === "withdrawn" && H.chats.isRunning(c.id), "…one of two: its turn goes on waiting with the other");
  ok(H.chats.withdraw(d.id, "w1") === "started" && H.chats.isRunning(d.id), "(a wake isn't the person's to take back)");
  H.chats.interrupt(d.id); await idle(H, d.id);
  H.chats.answer(d.id, q, { id: "m1", text: "this one" });
  ok(H.chats.openQuestions(d.id).length === 0 && H.chats.withdraw(d.id, "m1") === "withdrawn" && H.chats.openQuestions(d.id)[0]?.id === q, "an answer taken back: its question is open again", H.chats.openQuestions(d.id));
  // (killed just then: what's on the disk, on its own)
  cpSync(join(home, "h9"), join(home, "h9-2"), { recursive: true });
  const all = async (H) => { R.limit = Infinity; await until(() => !!H.programs.find("claude")); await until(() => ![a, b, c, d].some((x) => H.chats.isRunning(x.id))); await sleep(200); };
  const gone = () => ["back alone", "back in front", "back of a pair", "this one"].filter((w) => times(w));
  await all(H);
  ok(gone().length === 0 && times("kept behind") === 1 && times("kept of a pair") === 1, "installed all the same: what was taken back isn't given, the rest is", given().slice(-4));
  H.stop();
  H = start("h9-2");
  ok(!H.chats.isRunning(a.id) && H.chats.isRunning(b.id) && H.chats.isRunning(c.id) && !H.chats.isRunning(d.id) && H.chats.openQuestions(d.id).length === 1, "the host killed before that: only the others wait again");
  await all(H); H.chats.send(a.id, { id: "m3", text: "hello after" }); await until(() => times("hello after") === 1); await idle(H, a.id);
  ok(gone().length === 0 && times("kept behind") === 2 && times("kept of a pair") === 2 && times("hello after") === 1, "…and only they, and the next message, are given", given().slice(-4));
  H.stop();
}

{
  // ---- what waits behind one that failed, the host stopped and started: also when that one was an answer only
  fresh(); R.status = 404;
  let H = start("h12"); const a = H.chats.create("claude"), b = H.chats.create("claude");
  H.chats.ask(b.id, [{ text: "Which one?" }]);
  const q = H.chats.openQuestions(b.id)[0].id;
  H.chats.send(a.id, { id: "m1", text: "in front" }); H.chats.send(a.id, { id: "m2", text: "behind that" });
  H.chats.answer(b.id, q, { id: "m1", text: "this one" }); H.chats.send(b.id, { id: "m2", text: "behind an answer" });
  await idle(H, a.id); await idle(H, b.id); H.stop();
  fresh(); H = start("h12");
  ok(H.chats.list().every((x) => x.queued === 1 && !x.running) && H.chats.openQuestions(b.id)[0]?.id === q, "the host stopped after a failed install: what waited behind it still waits, a question whose answer wasn't given is open", H.chats.list());
  ok(H.chats.retry(a.id, prep(H, a.id).at(-1).turn) && H.chats.retry(b.id, prep(H, b.id).at(-1).turn) && await until(() => ["in front", "behind that", "behind an answer"].every((w) => times(w) === 1)) && times("this one") === 1 && !H.chats.openQuestions(b.id).length, "…and Try again gives it, the answer too, its question closed", given().slice(-3));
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

// ---- what waited is what was sent: in its order, with what it came with, on its turn's model, a command or a wake alone
const LOG_FULL = () => { throw new Error("ENOSPC: no space left on device"); };
/** what the agent was given from the `n`th on, in order; and on which models */
const since = (n) => given().slice(n), models = (n) => readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").slice(n).map((l) => JSON.parse(l).model);
const receipts = (H, id, m) => evs(H, id).filter((e) => e.method === "chat.receipt" && e.params.id === m).map((e) => e.params.state + (e.params.reason ? `:${e.params.reason}` : ""));
const quiet = async (H, id) => { await until(() => !H.chats.isRunning(id) && !H.chats.list().find((x) => x.id === id).queued); await sleep(50); };
const failedTurn = async (H, id) => { await until(() => prep(H, id).at(-1)?.state === "failed" && !H.chats.isRunning(id)); return prep(H, id).at(-1).turn; };
{
  // (Stop, while the log can't be written)
  fresh(); R.limit = 1_000_000;
  let H = start("i1"); const a = H.chats.create("claude"), w = H.chats.create("claude"), L = H.chats.get(a.id), W = H.chats.get(w.id);
  H.chats.send(a.id, { id: "m1", text: "cancel this" }); H.chats.send(a.id, { id: "m2", text: "and what's behind it" }); H.chats.wake(w.id, { id: "w1", text: "a wake stopped" });
  await partWay(H, a.id); await partWay(H, w.id);
  L.append = W.append = LOG_FULL;
  const said = [a, w].map((c) => { try { return H.chats.interrupt(c.id); } catch (e) { return e.message; } });
  ok(said.every((x) => /^stopped, but this host can't write that down/.test(x)) && await until(() => !H.chats.isRunning(a.id)), "Stop, and the log can't be written: stopped, and said that a restart may run it", said);
  delete L.append; delete W.append; H.stop();
  R.limit = Infinity; H = start("i1"); await sleep(300);
  ok(!H.chats.isRunning(a.id) && !H.chats.isRunning(w.id) && turnEvents(H, a.id).at(-1).outcome === "interrupted", "…written once it can be: the next start doesn't take it up");
  H.chats.send(a.id, { id: "m3", text: "after the stop" });
  await until(() => times("after the stop") === 1); await quiet(H, a.id);
  ok(times("cancel this") === 0 && times("and what's behind it") === 0 && times("a wake stopped") === 0 && H.chats.had(w.id, "w1") === true, "…and nothing of it ever runs", given().slice(-2));
  H.stop();
}
for (const [first, second] of [["plain words", "/compact"], ["/compact", "plain words"]]) {
  // (a command and other words, the install failed between them)
  fresh(); R.status = 404;
  const H = start(`i2-${first.length}`), a = H.chats.create("claude"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: first }); await failedTurn(H, a.id); fresh();
  ok(H.chats.send(a.id, { id: "m2", text: second }) === "queued", `"${second}" after "${first}" failed: behind it`);
  await until(() => since(n).length === 2); await quiet(H, a.id);
  ok(JSON.stringify(since(n)) === JSON.stringify([first, second]) && turnEvents(H, a.id).filter((e) => e.type === "turn_finished").map((e) => e.outcome).join() === "error,completed,completed", "…each in a turn of its own, in that order", since(n));
  H.stop();
}
{
  // (a command that was queued)
  fresh(); R.limit = 1_000_000;
  const H = start("i3"), a = H.chats.create("claude"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "one" }); await partWay(H, a.id); H.chats.send(a.id, { id: "m2", text: "/compact" });
  R.status = 404; R.breakAt = 1_000_000; await failedTurn(H, a.id); fresh();
  H.chats.send(a.id, { id: "m3", text: "three" });
  await until(() => since(n).length === 3); await quiet(H, a.id);
  ok(JSON.stringify(since(n)) === '["one","/compact","three"]', "a command that waited behind one that failed: alone, in its place", since(n));
  // (the same words again are the person's own try: once, and the first is said not to have run)
  fresh(); rmSync(join(home, "i3", "agents"), { recursive: true, force: true }); H.programs.allow("claude"); R.status = 404;
  H.chats.send(a.id, { id: "s1", text: "say it twice" }); await failedTurn(H, a.id); fresh();
  ok(H.chats.send(a.id, { id: "s2", text: "say it twice" }) === "started" && await until(() => times("say it twice") === 1) && receipts(H, a.id, "s1").join() === "dropped:said_again", "the same words sent again after a failure: they run once, and the first is said not to have", receipts(H, a.id, "s1"));
  await quiet(H, a.id); H.stop();
}
{
  // (an answer, its turn's install failed after a restart: its question is open again, and only the new answer counts)
  fresh(); R.limit = 1_000_000;
  let H = start("i4"); const a = H.chats.create("claude"), n = given().length;
  H.chats.ask(a.id, [{ text: "Which colour?" }]); const q = H.chats.openQuestions(a.id)[0].id;
  H.chats.answer(a.id, q, { id: "red", text: "red" }); await partWay(H, a.id); H.stop();
  R.status = 404; H = start("i4");
  const turn = await failedTurn(H, a.id);
  ok(H.chats.openQuestions(a.id)[0]?.id === q, "an answer waited, a restart, its install failed: the question is open again");
  fresh(); H.chats.answer(a.id, q, { id: "blue", text: "blue" });
  await until(() => since(n).length); await quiet(H, a.id);
  ok(since(n).length === 1 && /blue$/.test(since(n)[0]) && !/red/.test(since(n)[0]) && !H.chats.retry(a.id, turn), "…and answered again, only that answer is given", since(n));
  H.stop();
}
for (const restart of [false, true]) {
  // (an answer only, tried again)
  fresh(); R.status = 404;
  const dir = `i5-${restart}`; let H = start(dir); const a = H.chats.create("claude"), b = H.chats.create("claude"), n = given().length;
  for (const c of [a, b]) { H.chats.ask(c.id, [{ text: "Tea or coffee?" }]); H.chats.answer(c.id, "q1", { id: "m1", text: `tea ${c.id}` }); }
  const turn = await failedTurn(H, a.id), other = await failedTurn(H, b.id);
  if (restart) { H.stop(); H = start(dir); }
  fresh();
  H.chats.dismiss(b.id, "q1");
  ok(H.chats.retry(a.id, turn) === true && !H.chats.openQuestions(a.id).length && H.chats.retry(b.id, other) === false, `Try again after an answer's install failed${restart ? ", and a restart" : ""}: the answer is tried, but not one whose question was closed since`);
  await until(() => since(n).length); await quiet(H, a.id);
  ok(since(n).length === 1 && since(n)[0].startsWith(`[The person's answer to your question q1, "Tea or coffee?"]\ntea ${a.id}`) && !H.chats.openQuestions(a.id).length, "…once, as an answer", since(n));
  H.stop(); H = start(dir);
  ok(!H.chats.openQuestions(a.id).length, "…and its question stays closed after a restart");
  H.stop();
}
for (const how of ["stopped", "killed", "failed"]) {
  // (what was open beside each message, and the model of the turn)
  fresh(); R.limit = 1_000_000;
  let dir = `i6-${how}`, H = start(dir); const a = H.chats.create("claude"), n = given().length, at = (d) => join(home, d, "chats", a.id, "waiting.json");
  H.chats.set(a.id, { model: "claude-sonnet-5-6" });
  H.chats.send(a.id, { id: "m1", text: "edit this", context: { open: [{ address: "a.txt", shown: true }] } });
  H.chats.send(a.id, { id: "m2", text: "/compact" }); H.chats.send(a.id, { id: "m3", text: "and this", context: { open: [{ address: "b.txt", shown: true }] } });
  await partWay(H, a.id);
  const kept = () => readFileSync(at(dir), "utf8").match(/[a-c]\.txt/g).join();
  H.chats.send(a.id, { id: "m4", text: "not this", context: { open: [{ address: "c.txt", shown: true }] } });
  const all = kept(); H.chats.withdraw(a.id, "m4");
  ok(all === "a.txt,b.txt,c.txt" && kept() === "a.txt,b.txt", "what was open beside one taken back isn't kept", [all, kept()]);
  H.chats.set(a.id, { model: "claude-opus-5-6" });
  if (how === "killed") { cpSync(join(home, dir), join(home, `${dir}-2`), { recursive: true }); H.chats.interrupt(a.id); dir += "-2"; }
  if (how === "failed") { R.status = 404; R.breakAt = 1_000_000; await failedTurn(H, a.id); }
  ok((statSync(at(dir)).mode & 0o777) === 0o600 && !evs(H, a.id).some((e) => /[ab]\.txt/.test(JSON.stringify(e))), "(what was open is the host's own, and not in the log)");
  H.stop(); fresh(); H = start(dir);
  if (how === "failed") H.chats.retry(a.id, prep(H, a.id).at(-1).turn);
  await until(() => since(n).length === 3); await quiet(H, a.id);
  const [x, y, z] = since(n);
  ok(/^edit this\n\n\[Sagebrush: shown beside this chat: "a\.txt"/.test(x) && y === "/compact" && /^and this\n\n\[Sagebrush: shown beside this chat: "b\.txt"/.test(z) && since(n).length === 3, `${how} while it waited: each message with what was open as it was sent`, since(n));
  // (a turn tried again is a new one, on the model chosen now)
  ok(models(n).join() === (how === "failed" ? "claude-opus-5-6,claude-opus-5-6,claude-opus-5-6" : "claude-sonnet-5-6,claude-opus-5-6,claude-opus-5-6"), "…and on the model its turn started with, those after it on the one chosen since", models(n));
  ok(!existsSync(at(dir)), "…and what was kept of it is gone");
  H.stop();
}
for (const how of ["stopped", "killed"]) {
  // (one more, written behind what was pressed for: what was open beside each is kept, that one's too)
  fresh(); R.status = 404;
  let dir = `i6b-${how}`, H = start(dir); const a = H.chats.create("claude"), n = given().length, open = (address) => ({ open: [{ address, shown: true }] });
  H.chats.send(a.id, { id: "m1", text: "/compact" }); H.chats.send(a.id, { id: "m2", text: `pressed for, ${how}`, context: open("a.txt") }); const turn = await failedTurn(H, a.id);
  fresh(); R.limit = 1_000_000; H.chats.retry(a.id, turn, { press: true }); await partWay(H, a.id);
  H.chats.send(a.id, { id: "m3", text: `one more, ${how}`, context: open("b.txt") });
  if (how === "killed") { cpSync(join(home, dir), join(home, `${dir}-2`), { recursive: true }); H.chats.interrupt(a.id); dir += "-2"; }
  H.stop(); fresh(); H = start(dir);
  await until(() => since(n).join().includes(`one more, ${how}`)); await quiet(H, a.id);
  const all = since(n).join("\n\n");
  ok(/pressed for[^]*"a\.txt"/.test(all) && /one more[^]*"b\.txt"/.test(all) && times(`one more, ${how}`) === 1, `one more written behind what was pressed for, then the host ${how}: each with what was open as it was sent`, since(n));
  H.stop();
}
{
  // (killed as a turn tried again began: its first events are written, not yet that its messages started)
  fresh(); R.status = 404;
  let H = start("i11"); const a = H.chats.create("claude"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "tried once" }); H.chats.send(a.id, { id: "m1b", text: "and this" }); await failedTurn(H, a.id);
  fresh(); R.limit = 1_000_000; H.chats.send(a.id, { id: "m2", text: "/compact" }); await partWay(H, a.id);
  const on = join(home, "i11-2"), log = join(on, "chats", a.id, "live.jsonl"); cpSync(join(home, "i11"), on, { recursive: true });
  const lines = readFileSync(log, "utf8").split("\n"), cut = lines.findIndex((x) => x.includes('"state":"started"'));
  ok(cut > 0 && lines[cut - 1].includes('"turn_started"'), "(cut there)"); // (its program was still being looked for)
  writeFileSync(log, lines.slice(0, cut).join("\n") + "\n");
  H.chats.interrupt(a.id); H.stop(); fresh();
  for (let k = 0; k < 2; k++) { H = start("i11-2"); await until(() => since(n).length === 2); await quiet(H, a.id); H.stop(); }
  ok(JSON.stringify(since(n)) === '["tried once\\n\\nand this","/compact"]' && evs(H, a.id).filter((e) => e.params.state === "dropped").length === 0, "a host killed just as a turn tried again began: its messages run, once", since(n));
}
{
  // (a message whose id was sent before and dropped: its place is where it was sent again)
  fresh(); R.limit = 1_000_000;
  let H = start("i7"); const a = H.chats.create("claude"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "first" }); await partWay(H, a.id);
  H.chats.send(a.id, { id: "m2", text: "sent twice" }); H.chats.interrupt(a.id); await idle(H, a.id);
  H.chats.send(a.id, { id: "m3", text: "third" }); H.chats.send(a.id, { id: "m4", text: "fourth" }); H.chats.send(a.id, { id: "m2", text: "sent twice" });
  await partWay(H, a.id); H.stop(); fresh(); H = start("i7");
  await until(() => since(n).length === 2); await quiet(H, a.id);
  ok(JSON.stringify(since(n)) === '["third","fourth\\n\\nsent twice"]', "a restart gives them in the order they were sent", since(n));
  H.stop();
}
{
  // (a wake never takes the person's message with it, nor the other way round)
  fresh(); R.status = 404;
  const H = start("i8"), a = H.chats.create("claude"), b = H.chats.create("claude"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "mine" }); const turn = await failedTurn(H, a.id);
  H.chats.wake(b.id, { id: "w1", text: "an early wake" }); await failedTurn(H, b.id); fresh();
  ok(H.chats.wake(a.id, { id: "w1", text: "reminder" }) === "busy" && !H.chats.isRunning(a.id) && R.asked.length === 0, "a wake where the person's message waits to be tried again: held");
  ok(H.chats.retry(a.id, turn) && await until(() => times("mine") === 1), "…that's still there to try");
  await quiet(H, a.id);
  ok(H.chats.wake(a.id, { id: "w1", text: "reminder" }) === true && await until(() => times("reminder") === 1), "…and then the wake comes");
  await quiet(H, a.id);
  H.chats.send(b.id, { id: "m1", text: "my words" }); await until(() => times("my words") === 1); await quiet(H, b.id);
  ok(JSON.stringify(since(n)) === '["mine","reminder","an early wake","my words"]', "a message after a wake whose install failed: the wake first, in a turn of its own", since(n));
  H.stop();
}
{
  fresh(); R.status = 404;
  const H = start("oldest-first"), a = H.chats.create("codex"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "first personal message" });
  H.chats.send(a.id, { id: "m2", text: "second personal message" });
  await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: "claude" });
  H.chats.send(a.id, { id: "x1", text: "only the peer message", from: "tests" });
  H.chats.withdraw(a.id, "m1"); H.chats.withdraw(a.id, "m2");
  ok(await until(() => since(n).join().includes("only the peer message"), 10_000) && !since(n).join().includes("personal message"),
    "two messages taken back oldest first leave the other chat's message to run alone", since(n));
  H.stop();
}
{
  // (another agent chosen while the person's message waits: it goes to that one only as they say so)
  fresh(); R.status = 404;
  let H = start("i8b"); const a = H.chats.create("codex"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "for whom I say" }); const turn = await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: "claude" });
  ok(H.chats.send(a.id, { id: "x1", text: "from another chat", from: "tests" }) === "queued", "another agent chosen while a message waits: what another chat sends waits behind it");
  await sleep(200); const before = !H.chats.isRunning(a.id) && R.asked.length === 0;
  H.stop(); H = start("i8b"); await sleep(300);
  ok(before && !H.chats.isRunning(a.id) && R.asked.length === 0 && since(n).length === 0, "…nothing goes, nor after a restart", [before, R.asked, since(n)]);
  ok(H.chats.retry(a.id, turn, { press: true }) && await until(() => since(n).join().includes("from another chat")), "…both once the person says so", since(n));
  await quiet(H, a.id);
  ok(times("for whom I say") === 1 && since(n).join().indexOf("for whom I say") < since(n).join().indexOf("from another chat"), "…once, in their order", since(n));
  const b = H.chats.create("codex"), m = given().length; R.status = 404;
  H.chats.send(b.id, { id: "m1", text: "taken back later" }); await failedTurn(H, b.id); H.chats.set(b.id, { agent: "claude" }); fresh();
  H.chats.send(b.id, { id: "x1", text: "behind it" , from: "tests" }); H.chats.withdraw(b.id, "m1");
  ok(await until(() => since(m).join().includes("behind it")) && times("taken back later") === 0, "…and the person's taken back: the other chat's goes, alone", since(m));
  H.stop();
}
{
  // (…nor as wake-ups are paused, and what failed there was one)
  fresh(); R.status = 404; const H = start("i8e"), a = H.chats.create("codex"), n = given().length;
  H.chats.wake(a.id, { id: "w1", text: "a wake for the other" }); await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: "claude" }); H.chats.paused = "the host is restarting"; H.chats.send(a.id, { id: "m1", text: "mine behind a wake" }); H.chats.paused = null; await sleep(100);
  const o = H.chats.o, was = o.wakesPaused; o.wakesPaused = () => true;
  const r = H.chats.send(a.id, { id: "x1", text: "from another chat, wakes paused", from: "tests" }); await sleep(300);
  ok(r === "queued" && !H.chats.isRunning(a.id) && since(n).length === 0, "…nor while wake-ups are paused, by what another chat sends", [r, since(n)]);
  H.chats.send(a.id, { id: "m2", text: "now go on" }); await until(() => since(n).join().includes("now go on")); await quiet(H, a.id);
  ok(["mine behind a wake", "from another chat, wakes paused", "now go on"].every((w) => times(w) === 1), "…all of it once with the person's next message", since(n));
  o.wakesPaused = was; H.stop();
}
for (const how of ["given up", "made, with a restart"]) {
  // (…nor by an update, whoever writes while it waits)
  fresh(); R.status = 404;
  const dir = `i8c-${how.length}`; let H = start(dir); const a = H.chats.create("codex"), n = given().length, words = ["for whom I say so", "from another chat then", "one more of mine"].map((w) => `${w} (${how})`);
  H.chats.send(a.id, { id: "m1", text: words[0] }); const turn = await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: "claude" }); H.chats.paused = "the host is restarting";
  H.chats.send(a.id, { id: "x1", text: words[1], from: "tests" }); H.chats.send(a.id, { id: "m2", text: words[2] });
  if (how === "given up") H.chats.paused = null; else { H.stop(); H = start(dir); }
  await sleep(300); const kept = () => !H.chats.isRunning(a.id) && R.asked.length === 0 && since(n).length === 0 && H.chats.list().find((c) => c.id === a.id).queued === 2;
  ok(kept(), `an update ${how}: what waits for the person to say to whom goes on waiting, and what was written meanwhile behind it`, [R.asked, since(n), H.chats.list().find((c) => c.id === a.id)]);
  H.chats.signedIn("codex"); H.stop(); H = start(dir); await sleep(300);
  ok(kept(), "…over the next restart too", [R.asked, since(n)]);
  ok(H.chats.retry(a.id, turn, { press: true }) && await until(() => since(n).join().includes(words[2])), "…and all of it goes as they say so", since(n));
  await quiet(H, a.id);
  ok(words.every((w) => times(w) === 1) && JSON.stringify(words.map((w) => since(n).join().indexOf(w))) === JSON.stringify(words.map((w) => since(n).join().indexOf(w)).sort((x, y) => x - y)), "…once, in the order it was written", since(n));
  H.stop();
}
for (const how of ["given up", "an update now, given up", "made, with a restart"]) for (const first of ["the person's, said again", "another chat's"]) for (const [was, now] of [["codex", "claude"], ["claude", "codex"]]) {
  // (…nor when what's left of the person's own is only what they wrote behind it, or once more while the update waited)
  fresh(); const again = first !== "another chat's", dir = `i8e-${how.length}-${first.length}-${was}`, tag = `(${how}, ${first} first, from ${was})`, mine = `mine to say ${tag}`, theirs = [`one from a chat ${tag}`, `another from a chat ${tag}`];
  let H = start(dir); const a = H.chats.create(was), n = told().length, got = () => told().slice(n);
  if (again) { R.status = 404; H.chats.send(a.id, { id: "m1", text: mine }); }
  else { R.limit = 1_000_000; H.chats.send(a.id, { id: "x0", text: theirs[0], from: "tests" }); await partWay(H, a.id); H.chats.send(a.id, { id: "m1", text: mine }); R.limit = Infinity; R.status = 404; R.breakAt = 1_000_001; }
  const turn = await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: now }); H.chats.paused = "the host is restarting"; if (how.startsWith("an update now")) H.chats.interruptAll();
  H.chats.send(a.id, { id: "x1", text: theirs[1], from: "tests" }); if (again) H.chats.send(a.id, { id: "m2", text: mine });
  if (how.endsWith("given up")) H.chats.paused = null; else { H.stop(); H = start(dir); }
  await sleep(300); const kept = () => !H.chats.isRunning(a.id) && R.asked.length === 0 && got().length === 0;
  ok(kept(), `an update ${how}, ${first} first, ${was} changed to ${now}: all goes on waiting for the person to say to whom`, [R.asked, got()]);
  H.stop(); H = start(dir); await sleep(300);
  ok(kept(), "…over the next restart too", [R.asked, got()]);
  const last = prep(H, a.id).at(-1).turn, words = again ? [theirs[1], mine] : [theirs[0], mine, theirs[1]];
  ok(last === turn && H.chats.retry(a.id, turn, { press: true }) && await until(() => words.every((w) => got().filter((x) => x.includes(w)).length === 1)), "…and goes, once, as they say so", got());
  await quiet(H, a.id); H.stop();
}
{
  // (the button said whose the messages would be; the chat has another agent by the time the press arrives)
  fresh(); R.status = 404; const H = start("i8f"), a = H.chats.create("codex"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "for the one I read" }); const turn = await failedTurn(H, a.id); fresh();
  const no = (to) => { try { return H.chats.retry(a.id, turn, { press: true, install: true, to }); } catch (e) { return e.message; } };
  const other = no({ agent: "claude" });
  ok(/has Codex now/.test(other) && !H.chats.isRunning(a.id) && R.asked.length === 0, "tried again for an agent the chat no longer has: nothing is installed or given, and it says so", [other, R.asked]);
  H.chats.set(a.id, { agent: "claude" });
  ok(no({ agent: "claude" }) === true && await until(() => times("for the one I read") === 1) && R.asked.every((x) => x.name !== "codex"), "…for the one it has: that one gets them", [since(n), R.asked]);
  await quiet(H, a.id); H.stop();
}
{
  // ---- the open models: each is one of its own
  // (a stand-in for OpenRouter: what each model was asked, and an answer held back while a row says so)
  const asked = []; let hold = null, refuses = false;
  const maker = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    if (new URL(req.url).pathname.endsWith("/key")) return Response.json({ data: { limit: 2, limit_remaining: 1, usage: 1, expires_at: null } });
    if (req.method === "GET") return Response.json({ data: [] });
    const b = await req.json(); const no = refuses; asked.push({ model: b.model, text: JSON.stringify(b.messages) }); await hold?.on;
    if (no) return Response.json({ error: { message: "Insufficient credits", code: 402 } }, { status: 402 });
    const c = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: b.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    return new Response(c({ role: "assistant", content: `${b.model} answers.` }) + c({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const held = () => { let go; hold = { on: new Promise((f) => (go = f)) }; return () => { hold = null; go(); }; };
  const open = (name) => unasked(name, { openModels: { openRouterBase: `http://127.0.0.1:${maker.port}/api/v1` } }), KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8);
  /** which models were given these words, each once */
  const who = (words) => [...new Set(asked.filter((x) => x.text.includes(words)).map((x) => x.model))].join();
  const models = (H) => ["small", "large"].map((m) => H.models.add({ provider: "openrouter", model: `maker/${m}`, name: m, key: KEY }).id);

  for (const how of ["pressed", "by a next message"]) for (const then of ["as the first turn runs", "as an update waits, given up", "with a restart"]) {
    const dir = `i9-${how.length}-${then.length}`, tag = `(${how}, ${then})`, first = "/compact", mine = `the second one ${tag}`;
    fresh(); let H = open(dir); const [A, Z] = models(H), a = H.chats.create("claude");
    H.chats.send(a.id, { id: "m1", text: first }); H.chats.send(a.id, { id: "m2", text: mine }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); const go = held(), n = asked.length;
    if (how === "pressed") H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } }); else H.chats.send(a.id, { id: "m3", text: `a third ${tag}` });
    ok(await until(() => asked.length > n) && who(mine) === "", `both said to be one model's, the first in a turn of its own ${tag}`, asked.slice(n));
    if (then !== "as the first turn runs") H.chats.paused = "the host is restarting";
    H.chats.set(a.id, { model: Z }); go(); await until(() => !H.chats.isRunning(a.id));
    if (then.endsWith("given up")) H.chats.paused = null; else if (then.endsWith("restart")) { H.stop(); H = open(dir); }
    await failedTurn(H, a.id); await sleep(100);
    ok(who(mine) === "" && prep(H, a.id).at(-1).turn !== turn, `…another model chosen meanwhile: the second goes to neither, and is asked for ${tag}`, [who(mine), prep(H, a.id).at(-1)]);
    H.chats.send(a.id, { id: "x1", text: "from another chat", from: "tests" }); H.stop(); H = open(dir); await sleep(300);
    ok(who(mine) === "" && !H.chats.isRunning(a.id), `…nor by another chat's message, or a restart ${tag}`, who(mine));
    const last = prep(H, a.id).at(-1).turn, no = (to) => { try { return H.chats.retry(a.id, last, { press: true, to }); } catch (e) { return e.message; } };
    ok(/another open model now/.test(no({ agent: "open", model: A })) && no({ agent: "open", model: Z }) === true && await until(() => who(mine) !== ""), `…and goes to the one said then ${tag}`, who(mine));
    await quiet(H, a.id);
    ok(who(mine) === "maker/large", `…that one alone ${tag}`, who(mine)); H.stop();
  }
  {
    // (the model stays: the second goes to it by itself)
    fresh(); const H = open("i9s"), [A] = models(H), a = H.chats.create("claude");
    H.chats.send(a.id, { id: "m1", text: "/compact" }); H.chats.send(a.id, { id: "m2", text: "no change of model" }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } });
    ok(await until(() => who("no change of model") === "maker/small"), "the model stays as it was said: the second message follows by itself", asked.at(-1));
    await quiet(H, a.id); H.stop();
  }
  {
    // (another model chosen as the first runs, and then a message of the person's own: that says whose the second is too)
    fresh(); const H = open("i9o"), [A, Z] = models(H), a = H.chats.create("claude");
    H.chats.send(a.id, { id: "m1", text: "/compact" }); H.chats.send(a.id, { id: "m2", text: "said before the change" }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); const go = held(), n = asked.length; H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } }); await until(() => asked.length > n);
    H.chats.set(a.id, { model: Z }); H.chats.send(a.id, { id: "m3", text: "and said after it" }); go();
    ok(await until(() => who("and said after it") !== ""), "another model chosen as the first runs, and the person writes to that one: all goes on", asked.at(-1));
    await quiet(H, a.id); const last = asked.findLast((x) => x.text.includes("and said after it")).text;
    ok(who("said before the change") === "maker/large" && last.indexOf("said before the change") < last.indexOf("and said after it"), "…to that one, in the order it was written", [who("said before the change"), last]); H.stop();
  }
  // (what the person writes behind something they said is one model's is for the one chosen as they write it, as that is)
  for (const [k, what] of ["another model chosen as the command runs", "another chosen before it was written, and the first again as the command runs", "two of them", "written as the command itself runs", "the model stays"].entries()) for (const restart of [false, true]) {
    const dir = `i9f-${k}-${restart}`, tag = `(${what}${restart ? ", with a restart" : ""})`, later = [`append the notes ${tag}`, ...(k === 2 ? [`and the list ${tag}`] : [])], none = () => later.every((x) => who(x) === "");
    fresh(); let H = open(dir); const [A, Z] = models(H), a = H.chats.create("claude"), write = () => later.forEach((text, i) => H.chats.send(a.id, { id: `m${i + 3}`, text, ...(k ? {} : { context: { open: [{ address: "notes.txt", shown: true }] } }) }));
    H.chats.send(a.id, { id: "m1", text: `summarize this ${tag}` }); H.chats.send(a.id, { id: "m2", text: "/compact" }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); let go = held(), n = asked.length; H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } }); await until(() => asked.length > n);
    if (k === 1) H.chats.set(a.id, { model: Z });
    if (k !== 3) write();
    n = asked.length; go(); go = held(); await until(() => asked.length > n);
    if (k === 3) write();
    if (k !== 4) H.chats.set(a.id, { model: k === 1 ? A : Z });
    if (restart) H.chats.paused = "the host is restarting";
    go(); await until(() => !H.chats.isRunning(a.id)); if (restart) { H.stop(); H = open(dir); }
    if (k === 4) {
      ok(await until(() => who(later[0]) === "maker/small"), `a message written behind them goes on by itself, and nobody is asked ${tag}`, who(later[0]));
      await quiet(H, a.id); ok(prep(H, a.id).filter((e) => e.state === "failed").length === 1, `…as only the first turn failed ${tag}`, prep(H, a.id)); H.stop(); continue;
    }
    ok(await until(() => prep(H, a.id).at(-1).state === "failed" && prep(H, a.id).at(-1).turn !== turn, 3000) && !H.chats.isRunning(a.id) && none(), `a message written behind them goes to no other model by itself, and is asked for ${tag}`, [later.map(who), prep(H, a.id).at(-1)]);
    const to = { agent: "open", model: k === 1 ? A : Z }; try { H.chats.retry(a.id, prep(H, a.id).at(-1).turn, { press: true, to }); } catch {}
    ok(await until(() => later.every((x) => who(x) !== "")), `…and goes once that's said ${tag}`, later.map(who));
    await quiet(H, a.id); const text = asked.findLast((x) => x.text.includes(later[0])).text;
    ok(later.every((x) => who(x) === (k === 1 ? "maker/small" : "maker/large")) && later.every((x, i) => !i || text.indexOf(later[i - 1]) < text.indexOf(x)), `…to that one, in order ${tag}`, later.map(who));
    if (!k) ok(/notes\.txt/.test(text), `…with what was open as it was written ${tag}`, text); H.stop();
  }
  // (…and what that one was given and didn't answer waits with it: work given again is no way round whose it is)
  for (const stays of [false, true]) for (const restart of [false, true]) {
    const tag = `(${stays ? "the model stays" : "another chosen as the first runs"}${restart ? ", with a restart" : ""})`, dir = `i9g-${stays}-${restart}`, one = `count the tulips ${tag}`, two = `count the roses ${tag}`, times = (x, w) => x.split(w).length - 1;
    fresh(); let H = open(dir); const [A, Z] = models(H), a = H.chats.create("claude");
    H.chats.send(a.id, { id: "m1", text: one }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); const go = held(); let n = asked.length; refuses = true; H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } }); await until(() => asked.length > n);
    H.chats.send(a.id, { id: "m3", text: two }); n = asked.length; refuses = false;
    if (!stays) H.chats.set(a.id, { model: Z }); if (restart) H.chats.paused = "the host is restarting";
    go(); await until(() => !H.chats.isRunning(a.id)); if (restart) { H.stop(); H = open(dir); }
    if (!stays) {
      const no = await until(() => prep(H, a.id).at(-1).state === "failed" && prep(H, a.id).at(-1).turn !== turn, 3000); H.chats.send(a.id, { id: "f1", text: `count the maples ${tag}`, from: "tests" }); await sleep(200);
      ok(no && asked.length === n && who(one) === "maker/small", `what waits for one model takes nothing along to another ${tag}`, [who(one), who(two), prep(H, a.id).at(-1)]);
      H.chats.retry(a.id, prep(H, a.id).at(-1).turn, { press: true, to: { agent: "open", model: Z } });
    }
    await until(() => who(two) !== ""); await quiet(H, a.id); const x = asked.findLast((y) => y.text.includes(two));
    ok(x.model === (stays ? "maker/small" : "maker/large") && times(x.text, one) === 1 && times(x.text, two) === 1, `${stays ? "…" : "…once that's said: "}both, once ${tag}`, [x.model, x.text.slice(x.text.indexOf('"role":"user"') - 1)]); H.stop();
  }
  {
    // (nothing failed, and nobody was told whose it is: what waits goes to the one chosen last)
    fresh(); const H = open("i9u"), [A, Z] = models(H), a = H.chats.create("claude"); H.chats.set(a.id, { agent: "open", model: A });
    const go = held(), n = asked.length; H.chats.send(a.id, { id: "m1", text: "at work on this" }); await until(() => asked.length > n);
    H.chats.send(a.id, { id: "m2", text: "then this, wherever" }); H.chats.set(a.id, { model: Z }); go();
    ok(await until(() => who("then this, wherever") === "maker/large"), "nothing failed, a message waits, another model is chosen: that one gets it, and nobody is asked", [who("then this, wherever"), prep(H, a.id)]);
    await quiet(H, a.id); H.stop();
  }
  {
    // (no model chosen: that's no one to send it to, whatever is chosen before the press arrives)
    fresh(); const H = open("i9n"), [, Z] = models(H), a = H.chats.create("claude");
    H.chats.send(a.id, { id: "m1", text: "to nobody yet" }); const turn = await failedTurn(H, a.id);
    const no = (to) => { try { return H.chats.retry(a.id, turn, { press: true, to }); } catch (e) { return e.message; } };
    H.chats.set(a.id, { agent: "open", model: "" });
    ok([no({ agent: "open", model: "" }), no()].every((x) => /no model chosen/.test(x)), "an open model, none chosen: nothing goes, and it says so", H.chats.get(a.id).meta);
    H.chats.set(a.id, { model: Z });
    ok([no({ agent: "open", model: "" }), no({ agent: "open" })].every((x) => /another open model now/.test(x)) && who("to nobody yet") === "", "…nor to one chosen since the press, with none named, or none said", who("to nobody yet"));
    H.stop();
  }
  // (killed at any moment while something said to be one model's waits: `kills` keeps what's on the disk after each thing the
  //  chat writes down, and each of those is started on its own)
  const kills = (dir, id, only) => {
    const P = ConversationLog.prototype, was = { append: P.append, saveWaits: P.saveWaits }, all = [];
    for (const how of Object.keys(was)) P[how] = function (...x) {
      const r = was[how].apply(this, x);
      if (this.meta.id === id && only(this, how, x)) { const to = `${dir}-k${all.length}`; cpSync(join(home, dir), join(home, to), { recursive: true }); all.push(to); }
      return r;
    };
    return () => { Object.assign(P, was); return all; };
  };
  {
    // (the turn that waits, for a model the chat no longer has)
    fresh(); const dir = "i9w", H = open(dir), [A, Z] = models(H), a = H.chats.create("claude"), words = "waiting as the host is killed";
    H.chats.send(a.id, { id: "m1", text: "/compact" }); H.chats.send(a.id, { id: "m2", text: words }); const turn = await failedTurn(H, a.id);
    H.chats.set(a.id, { agent: "open", model: A }); const go = held(), n = asked.length; H.chats.retry(a.id, turn, { press: true, to: { agent: "open", model: A } }); await until(() => asked.length > n);
    H.chats.set(a.id, { model: Z });
    const end = kills(dir, a.id, (l, how, [, p]) => how === "append" && p?.event?.type === "turn_started" && !!l.waits?.turn);
    go(); await until(() => prep(H, a.id).at(-1).state === "failed" && prep(H, a.id).at(-1).turn !== turn); const dirs = end(), named = prep(H, a.id).at(-1).program; H.stop();
    ok(dirs.length === 1 && named !== prep(H, a.id)[0].program, "(a turn that waits for one model, killed before it said why)", [dirs, named]);
    for (const on of dirs) {
      // (what this start read of the turn, just before it goes on with it)
      const resume = Chats.prototype.resume; let read; Chats.prototype.resume = function () { read = this.ungiven.get(a.id)?.program; return resume.call(this); };
      const K = open(on); Chats.prototype.resume = resume; ok(read === `open model ${Z}`, "killed while a turn waits for an open model: the next start knows which", read);
      await failedTurn(K, a.id); await sleep(100); const last = prep(K, a.id).at(-1);
      ok(who(words) === "" && !K.chats.isRunning(a.id) && last.program === named, "killed while a turn waits for one open model, another chosen since: it goes to neither, and says whose it was", [who(words), last, named]);
      ok(K.chats.retry(a.id, last.turn, { press: true, to: { agent: "open", model: Z } }) && await until(() => who(words) === "maker/large"), "…and goes to the one said then, alone", who(words));
      await quiet(K, a.id); K.stop();
    }
  }
  {
    // (a message of the person's own, sent where one failed: what was open beside it is kept from its first moment)
    fresh(); const dir = "i9x", H = open(dir), [A] = models(H), a = H.chats.create("claude"), words = "with the notes, as the host is killed";
    H.chats.send(a.id, { id: "m1", text: "this one failed" }); await failedTurn(H, a.id); H.chats.set(a.id, { agent: "open", model: A });
    const go = held(), end = kills(dir, a.id, (l) => l.after(0, 1e9).some((e) => e.params.id === "m2") && !l.after(0, 1e9).some((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes("m2")));
    H.chats.send(a.id, { id: "m2", text: words, context: { open: [{ address: "notes.txt", shown: true }] } }); const dirs = end(); go(); await quiet(H, a.id); H.stop();
    ok(dirs.length > 1, "(a message sent where one failed, killed at each step before its turn began)", dirs);
    for (const on of dirs) {
      const K = open(on), n = asked.length; await sleep(100);
      if (!K.chats.isRunning(a.id) && asked.length === n) K.chats.retry(a.id, prep(K, a.id).at(-1).turn, { press: true, to: { agent: "open", model: A } });
      await until(() => asked.slice(n).some((x) => x.text.includes(words))); await quiet(K, a.id); const its = asked.slice(n).filter((x) => x.text.includes(words));
      ok(its.length === 1 && its[0].model === "maker/small" && its[0].text.includes("notes.txt"), `…it goes once, with what was open as it was written (${on})`, its); K.stop();
    }
  }
  maker.stop(true);
}
{
  // (the person's message, said again while an update waited, taken back: another chat's behind it goes)
  fresh(); R.status = 404; const H = start("i8g"), a = H.chats.create("codex"), n = given().length;
  H.chats.send(a.id, { id: "m1", text: "said twice, then not" }); await failedTurn(H, a.id); fresh();
  H.chats.set(a.id, { agent: "claude" }); H.chats.paused = "the host is restarting";
  H.chats.send(a.id, { id: "x1", text: "only this in the end", from: "tests" }); H.chats.send(a.id, { id: "m2", text: "said twice, then not" }); H.chats.paused = null; await sleep(200);
  ok(since(n).length === 0 && H.chats.withdraw(a.id, "m2") === "withdrawn" && await until(() => since(n).join().includes("only this in the end")) && times("said twice, then not") === 0, "the person's message, sent again while an update waited, is taken back: what another chat sent behind it goes, alone", since(n));
  await quiet(H, a.id); H.stop();
}
{
  // (cut off by an update now while its program is fetched: it's that agent's still, and goes to it)
  fresh(); R.limit = 1_000_000; const H = start("i8d"), a = H.chats.create("codex");
  H.chats.send(a.id, { id: "m1", text: "for codex alone" }); await partWay(H, a.id);
  H.chats.paused = "the host is restarting"; H.chats.interruptAll();
  let no = ""; try { H.chats.set(a.id, { agent: "claude" }); } catch (e) { no = e.message; }
  R.limit = Infinity; H.chats.paused = null;
  ok(/before changing the agent/.test(no) && await until(() => /for codex alone/.test(reply(H, a.id)), 10_000) && R.asked.every((x) => x.name === "codex"), "a turn that an update cut off while its program was fetched: no other agent can be chosen for it", [no, R.asked, reply(H, a.id), turnEvents(H, a.id).slice(-3)]);
  await quiet(H, a.id); H.stop();
}
for (const how of ["stopped", "killed", "an update now"]) {
  // (the person's message behind a wake that waits)
  fresh(); R.limit = 1_000_000;
  let dir = `i9-${how.length}`, H = start(dir); const a = H.chats.create("claude"), n = given().length, wake = { id: "w1", text: "a slow wake" };
  H.chats.wake(a.id, wake); await partWay(H, a.id); H.chats.send(a.id, { id: "m1", text: "behind the wake" });
  if (how === "killed") { cpSync(join(home, dir), join(home, `${dir}-2`), { recursive: true }); H.chats.interrupt(a.id); dir += "-2"; }
  if (how === "an update now") { H.chats.paused = "the host is restarting"; H.chats.interruptAll(); ok(H.chats.busy() === 0, "(an update now doesn't wait for it)"); }
  H.stop(); fresh(); H = start(dir);
  ok(H.chats.wake(a.id, wake) === true, `${how} while a wake waited: it waits on, given again it's the same`);
  await until(() => since(n).length === 2); await quiet(H, a.id);
  ok(JSON.stringify(since(n)) === '["a slow wake","behind the wake"]' && !receipts(H, a.id, "m1").some((x) => x.startsWith("dropped")), "…and what was behind it: both once", [since(n), receipts(H, a.id, "m1")]);
  H.stop();
}
{
  // (a wake, stopped while it waits, the host gone as the Stop is written: it isn't given again)
  fresh(); R.limit = 1_000_000; let H = start("i12"), at = null;
  const w = H.chats.create("codex"), say = H.transport.notify, n = given().length;
  H.chats.wake(w.id, { id: "w1", text: "a wake stopped" }); await partWay(H, w.id);
  H.transport.notify = (m, p) => { if (!at && p?.event?.method === "chat.stop") { at = join(home, "i12-2"); cpSync(join(home, "i12"), at, { recursive: true }); } return say.call(H.transport, m, p); };
  H.chats.interrupt(w.id); await idle(H, w.id); H.stop();
  fresh(); H = start("i12-2"); await sleep(800); const had = H.chats.had(w.id, "w1"); H.stop();
  H = start("i12-2"); await sleep(300);
  ok(!!at && had === true && H.chats.had(w.id, "w1") === true && given().length === n && receipts(H, w.id, "w1").filter((x) => x.startsWith("dropped")).length === 1, "a wake stopped while it waits, the host killed just then: it's never given again", [had, receipts(H, w.id, "w1"), since(n)]);
  H.stop();
}
{
  // (a turn cut off, a later one whose program couldn't be installed, and what waits behind that: Stop for the first is only its own)
  fresh(); let H = start("i13"); const a = H.chats.create("claude"), l = () => H.chats.list().find((c) => c.id === a.id);
  H.chats.send(a.id, { id: "m1", text: "exits 3" }); await until(() => l().cut, 20_000); const first = l().cut?.turn;
  H.chats.set(a.id, { agent: "codex" }); R.limit = 1_000_000;
  H.chats.send(a.id, { id: "m2", text: "needs codex" }); await partWay(H, a.id); H.chats.send(a.id, { id: "m3", text: "later" });
  R.limit = Infinity; R.status = 404; R.breakAt = 1_000_001; await idle(H, a.id);
  const q = l().queued, had = H.chats.interrupt(a.id, first);
  ok(!!first && q === 1 && had === true && l().queued === 1 && l().cut?.by === "person", "a Stop for an earlier turn leaves what waits behind a later one", [first, q, had, l()]);
  H.stop();
  fresh(); H = start("i13"); await sleep(300);
  ok(l().queued === 1 && !receipts(H, a.id, "m3").some((x) => x.startsWith("dropped")), "…and so does the next start", [l(), receipts(H, a.id, "m3")]);
  H.stop();
}
{
  // (Stop while it waits, and the host gone as soon as what waited behind it is dropped)
  fresh(); R.limit = 1_000_000; let H = start("i11"), at = null;
  const a = H.chats.create("codex"), say = H.transport.notify, n = given().length;
  H.chats.send(a.id, { id: "m1", text: "stopped in time" }); await partWay(H, a.id); H.chats.send(a.id, { id: "m2", text: "behind it" });
  H.transport.notify = (m, p) => { if (!at && p?.event?.method === "chat.receipt" && p.event.params.state === "dropped") { at = join(home, "i11-2"); cpSync(join(home, "i11"), at, { recursive: true }); } return say.call(H.transport, m, p); };
  H.chats.interrupt(a.id); await idle(H, a.id); H.stop();
  fresh(); H = start("i11-2"); await sleep(1500);
  const last = turnEvents(H, a.id).at(-1);
  ok(!!at && !H.chats.isRunning(a.id) && given().length === n && last.outcome === "interrupted" && last.ended?.by === "person", "Stop while it waits, the host killed just after: the next start doesn't take it up, and its end says who", [!!at, H.chats.isRunning(a.id), since(n), last]);
  H.stop();
}
{
  // (an install that ends with nobody waiting for it)
  fresh(); R.limit = 1_000_000; const told = [];
  const H = start("i10"), a = H.chats.create("codex"), say = H.transport.notify;
  H.transport.notify = (m, p) => { told.push(m); return say.call(H.transport, m, p); };
  H.chats.send(a.id, { id: "m1", text: "stopped early" }); await partWay(H, a.id); H.chats.interrupt(a.id); await idle(H, a.id);
  ok(!told.includes("accounts.changed"), "(nothing said before it's there)");
  R.limit = Infinity; await until(() => told.includes("accounts.changed"));
  ok(!!H.programs.find("codex") && told.includes("accounts.changed"), "an install that ends after Stop: the pages are told", told);
  H.stop();
}
R.stop();
done();
