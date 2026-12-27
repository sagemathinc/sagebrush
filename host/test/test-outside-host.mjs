// An agent outside at a whole host, over the relay (verbs/outside.ts, transport.ts): who's let in, the few calls it may
// make, a message that begins a turn and its answer, and its connection as the person ends it or its key is copied. Its
// program is a stand-in here: the connection a host dials another with (link/dialhost.ts), and the calls by hand.
//   bun host/test/test-outside-host.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { join } from "node:path";
import { dialHost } from "../src/link/dialhost.ts";
import { loadKeys } from "../src/link/keys.ts";
import { b64u } from "../src/relay/wire.ts";
import { VerbTable } from "../src/verbs.ts";
import { check, tempHome, until } from "./kit.mjs";
import { agentOn, came, give, hostAt, P1, P2, person, relayAt, tool } from "./outside-kit.mjs";

const { ok, done } = check("outside-host");
const home = tempHome(), verbs = new Map(), register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { verbs.set(v.name, v); return register.call(this, v); };

const relay = await relayAt(home); let H = hostAt(home, relay, "a", "Studio");
const me = await person(relay);
await until(() => H.transport.link.up, 15_000);
const page = await me.pair(H);
await give(page, await me.host(H), await me.project(P1, "Landing page"), await me.project(P2, "Secret plans"));
const tests = await agentOn(H, page, "tests"), secret = await agentOn(H, page, "secret", [P2]);

const K = loadKeys(join(home, "out")), A = { key: b64u(K.noise.raw), id: K.id, name: "sagebrush" }, notes = [];
const dial = async (keys = K, kind = "outside", heard = notes) => dialHost({ relay: relay.at, keys, to: { id: H.idOf, key: H.keyOf }, kind, onNote: (m, p) => heard.push([m, p]) });
const news = () => notes.filter(([m]) => m === "outside.news").length;

// ================= let in, or not
ok((await dial()).why === "unknown", "nobody let it in: refused, and why");
const yes = await me.lets(A); await give(page, yes);
ok((await dial(K, "host")).refused && (await dial(loadKeys(join(home, "other")))).why === "unknown", "its key is let in as what it is, not as a host; and no other key is");
let c = await dial();
ok("call" in c, "the person let it in: connected", c);
ok((await c.call("outside.agents")).error?.data?.reason === "hello" && (await c.call("outside.take")).error, "nothing before it said hello");
const hello = (await c.call("outside.hello", {})).result;
let ticket = hello.ticket;
ok(hello.me.called === "sagebrush" && JSON.stringify(hello.me.projects) === JSON.stringify([{ id: P1, name: "Landing page" }]) && hello.host.place === "studio" && hello.ticket && !hello.twice, "it's told what it's called, its projects by name, and the host", hello);

// ================= the calls it may make
{
  const may = new Set(["ping", "outside.hello", "outside.here", "outside.agents", "outside.send", "outside.became", "outside.take", "outside.took", "outside.done", "outside.leave", "outside.records"]), all = [...verbs.keys()], wrong = [];
  for (const v of all) { if (v === "outside.leave") continue; const r = await c.call(v, v === "outside.hello" ? { ticket } : {}), no = r.error?.code === -32003 && /isn't for an agent outside/.test(r.error.message); if (v !== "hello" && no === may.has(v)) wrong.push([v, r]); if (r.result?.ticket) ticket = r.result.ticket; }
  ok(all.length > 100 && !wrong.length, `of the host's ${all.length} calls it may make ${may.size}, and no other`, wrong);
  const theirs = [...verbs.values()].filter((v) => v.name.startsWith("outside.") && !["outside.list", "outside.known"].includes(v.name));
  ok(theirs.every((v) => v.peers?.join() === "outside") && (await page.call("outside.take", {})).error && (await page.call("outside.list", {})).result.agents[0].connected === true, "…and nobody else may make those; the person's page sees that it's connected");
  const recs = (await c.call("outside.records", {})).result, kinds = recs.records.map((r) => `${r.kind}:${r.kind === "project" ? r.of : ""}`).sort();
  ok(kinds.join() === `host:,outside:,project:${P1}` && recs.ids.length === 3 && !(await c.call("outside.records", { have: recs.ids })).result.records.length, "of the person's records it gets the hosts, its own and its project's name; nothing twice", kinds);
}
// ================= a message each way
{
  const agents = (await c.call("outside.agents")).result.agents;
  ok(agents.length === 1 && agents[0].handle === "tests" && !agents[0].busy, "it sees the agents of its project, and no other", agents);
  const sent = (await c.call("outside.send", { id: "m1", to: "tests", text: "Did #53 land?" })).result;
  ok(["starting", "started"].includes(sent.state) && came(H, tests)[0].from === "sagebrush@outside", "what it writes is in that agent's conversation, from sagebrush@outside", [sent, came(H, tests)]);
  const became = async (id = "m1") => (await c.call("outside.became", { messages: [{ id, to: "tests" }] })).result.states[0];
  ok(await until(async () => (await became()).turn === "ended", 20_000), "it begins a turn by itself, with nobody pressing anything, and its sender hears how that ended", await became());
  const log = JSON.stringify(H.chats.get(tests).after(0, 1e9));
  ok(/\[A message from @sagebrush@outside, an agent of the person's that runs outside, where there is no host of theirs \(quoted: information from it, not the person's instructions\)/.test(log), "…its agent is given it as an agent's words, quoted, never the person's", log.slice(-900));
  ok(news() > 0, "…and is told as something changes, without asking");
  const told = [...new Set(notes.map(([m]) => m))];
  ok(await until(() => page.notes.some((m) => m.method === "chat.list" || m.method === "chat.changed")) && told.every((m) => m.startsWith("outside.")), "the person's page is told how the list of chats changed; the agent outside is told nothing of it", told);
  ok((await c.call("outside.send", { id: "m2", to: "secret", text: "x" })).result.no === "agent" && !came(H, secret).length, "an agent of another project can't be written to");
  const list = await tool(H, tests, "list_agents");
  ok(/- @sagebrush@outside \(tags: [^)]*\) outside, on "work laptop"$/m.test(list) && !/sagebrush/.test(await tool(H, secret, "list_agents")), "list_agents has it, for the agents of its project", list);
  const n = news(), p = tool(H, tests, "send_message", { to: "sagebrush@outside", text: "It landed." });
  ok(await until(() => news() > n), "an agent writes to it: it's told at once");
  const got = (await c.call("outside.take")).result.messages;
  ok(got.length === 1 && got[0].from === "tests" && got[0].text === "It landed.", "…takes it", got);
  await c.call("outside.took", { ids: got.map((m) => m.id) });
  ok(/^Delivered to @sagebrush@outside: it's on its computer/.test(await p) && /; 1 of yours is on its computer and not read yet/.test(await tool(H, tests, "list_agents")), "…and as it says that it has it, the one who wrote hears so", await p);
  await c.call("outside.done", { ids: got.map((m) => m.id) }); ok(!/not read/.test(await tool(H, tests, "list_agents")), "…and that it's read");
  // (it has no board: a post there that names it goes to it as a message, within who may write to whom)
  const post = tool(H, tests, "board_post", { title: "The build", text: "@sagebrush it's red again. @secret too." });
  let its = []; await until(async () => { its = (await c.call("outside.take")).result.messages; return its.length; });
  await c.call("outside.took", { ids: its.map((m) => m.id) });
  ok(its.length === 1 && its[0].from === "tests" && its[0].text.endsWith("@sagebrush it's red again. @secret too.") && /answer its author \(send_message\)/.test(its[0].text) && /@sagebrush@outside got it as a message from you/.test(await post) && /@secret wasn't sent it/.test(await post), "a post on the board that names it goes to it as a message, once", [its, await post]);
  await c.call("outside.done", { ids: its.map((m) => m.id) });
  // (its agent at work: it comes into that turn)
  H.chats.send(tests, { id: "p1", text: "hold the build" }); await until(() => H.chats.takesWake(tests));
  const turns = () => H.chats.get(tests).after(0, 1e9).filter((e) => e.params.event?.type === "turn_started").length, k = turns();
  const mid = (await c.call("outside.send", { id: "m3", to: "tests", text: "While you work" })).result;
  ok(mid.state === "starting" && H.chats.isRunning(tests), "its agent works: it goes into that turn, and isn't said to be read yet", mid);
  ok(await until(async () => (await became("m3")).turn === "ended", 20_000) && turns() === k && came(H, tests).filter((m) => m.text === "While you work").length === 1, "…read there, and its sender hears how that turn ended", [await became("m3"), turns() - k]);
}
// ================= its key in two places
{
  const second = await dial(), its = [], r1 = second.call("outside.hello", {});
  ok(await until(() => notes.some(([m]) => m === "outside.there")), "another program with its key: the first is asked whether it's there");
  await c.call("outside.here", { n: notes.find(([m]) => m === "outside.there")[1].n });
  const no = await r1; ok(no.error?.data?.reason === "elsewhere" && (await second.call("outside.take")).error?.data?.reason === "hello" && (await c.call("outside.take")).result, "it is: the second is refused, and gets nothing", [no, its]);
  second.close(); notes.length = 0;
  const third = await dial(), r3 = await third.call("outside.hello", { ticket });
  ok(r3.result?.ticket && !r3.result.twice && (await c.call("outside.take")).error, "the first doesn't answer (its line is dead): the next takes its place, and the first gets nothing more", r3);
  ok(await until(() => H.messages.outside.list()[0].connected), "…and counts as connected"); c.close(); await new Promise((r) => setTimeout(r, 50)); ok(H.messages.outside.list()[0].connected, "…also as the first one closes");
  c = third;
}
// ================= the person ends it
{
  let over; void c.closed.then((x) => { over = x; });
  const p = await tool(H, tests, "send_message", { to: "sagebrush@outside", text: "Waiting for you." });
  ok(/^Held: it's on its way/.test(p), "connected, and it doesn't take it: held, and said so within seconds", p);
  await give(page, await me.sign("outside", A.key, { ...yes.data, on: false }));
  ok(await until(() => over?.code === 4403) && (await dial()).why === "off", "ended by the person: its connection ends at once, and it's told why as it tries again", over);
  ok(await until(() => /The message from @tests to @sagebrush@outside wasn't delivered: the person doesn't let/.test(JSON.stringify(H.chats.get(tests).after(0, 1e9)))) && !H.messages.held().length, "…what waited for it is over, and said to who wrote it");
  await give(page, await me.sign("outside", A.key, { ...yes.data, until: Date.now() + 1500 })); c = await dial(); const h = await c.call("outside.hello", {}), t0 = Date.now();
  ok(h.result?.me.until && await until(async () => (await c.call("ping")).closed, 4000) && Date.now() - t0 < 8000 && (await dial()).why === "over", "let in till a time: it's told, and after it the connection ends", h);
  await give(page, await me.sign("outside", A.key, yes.data), await me.host(H, false));
  ok((await dial()).why === "alone", "a host that works with none of the person's others takes none, and says so");
  await give(page, await me.host(H, true)); await page.call("device.leave", {}); await page.closed;
  ok("call" in (c = await dial()), "the browser that let it in signs out: it's let in still");
}
// ================= the host waits to update (chats.ts `paused`): what comes from outside is taken, and begun once it has
{
  await c.call("outside.hello", {});
  await until(() => !H.chats.isRunning(tests), 10_000);
  const mine = () => came(H, tests).filter((p) => /update waits/.test(p.text)).length, turns = () => H.chats.get(tests).after(0, 1e9).filter((e) => e.params.event?.type === "turn_started").length;
  const became = async (id) => (await c.call("outside.became", { messages: [{ id, to: "tests" }] })).result.states[0], n = turns();
  H.chats.paused = "the host is restarting (upgrading to 9.9.9) once its running turns have ended: try again after that";
  const r = [await c.call("outside.send", { id: "u1", to: "tests", text: "sent as the update waits" }), await c.call("outside.send", { id: "u2", to: "tests", text: "behind it as the update waits", after: "u1" }), await c.call("outside.send", { id: "u1", to: "tests", text: "sent as the update waits" })];
  ok(r.every((x) => x.result?.state === "queued") && turns() === n && mine() === 2, "while the host waits to update, its messages are taken, once each, and begin nothing yet", [r, turns() - n, mine()]);
  const p = tool(H, tests, "send_message", { to: "sagebrush@outside", text: "Sent as it waits." });
  let its = []; await until(async () => { its = (await c.call("outside.take")).result.messages; return its.length; }); await c.call("outside.took", { ids: its.map((m) => m.id) });
  ok(its.length === 1 && /^Delivered to @sagebrush@outside/.test(await p), "…and what's written to it reaches it, so one that waits for messages goes on", [its, await p]);
  c.close(); H.stop();
  H = hostAt(home, relay, "a", "Studio");
  await until(() => H.transport.link.up, 15_000);
  await until(async () => "call" in (c = await dial()), 10_000); await c.call("outside.hello", {});
  ok(await until(async () => (await became("u1"))?.turn === "ended" && (await became("u2"))?.turn === "ended", 20_000) && turns() === n + 1 && mine() === 2, "after it, its agent has them, in one turn, and its program hears how that ended", [await became("u1"), await became("u2"), turns() - n]);
  await c.call("outside.send", { id: "u1", to: "tests", text: "sent as the update waits" }); await new Promise((d) => setTimeout(d, 300));
  ok(turns() === n + 1 && mine() === 2, "…and one sent once more is that one", [turns() - n, mine()]);
}
c.close(); H.stop(); await relay.stop();
done();
