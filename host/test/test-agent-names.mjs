// Agents' names for messages: one agent's wherever it's used, changed by the person; and what was held, handed off or posted
// for an agent stays its own under a new name.
//   bun host/test/test-agent-names.mjs
// ci: checks.1 order=97 runner=bun
import "../../web/own-home.mjs";
import { createHmac } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { openMessages, REPEATS } from "../src/messages/messages.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("agent-names");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "claude"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
const SB = "crew-a", CC = "crew-c";

// ================= an agent's name: one agent's wherever it's used
{
  const id = (c) => c.repeat(16).slice(0, 16), open = (dir, more = {}) => {
    const chats = new Map(), sent = [];
    const host = { get: (c) => (chats.get(c) ? { meta: { title: `T ${c[0]}` } } : null), titleOf: (c) => `T ${c[0]}`, exists: (c) => chats.has(c), send: (c, m) => { sent.push({ c, ...m }); return "sent"; }, messageState: () => null, became: (c, m) => (sent.some((x) => x.c === c && x.id === m) ? "had" : null) };
    for (const c of "abcdef") chats.set(id(c), true);
    mkdirSync(join(home, dir), { recursive: true });
    const M = openMessages({ dir: join(home, dir), chats: host, retryMs: 3_600_000, ...more });
    return { M, sent, chats, set: (c, handle, ...tags) => { const r = M.setAgent(id(c), { ...(handle === undefined ? {} : { handle }), tags }); return r.ok ? "ok" : r.why; }, send: (c, to, text = `hello ${"abcdefghijkl"[sent.length]}`) => M.send(id(c), to, text) };
  };
  // (another host, which names tags as the two do)
  const FAR = "a".repeat(26), others = { place: "lite", list: () => [{ id: FAR, name: "Far", connected: true }], call: async () => ({ closed: {} }), secret: () => new Uint8Array(32) };
  const tagAs = (t) => createHmac("sha256", new Uint8Array(32)).update(t).digest("hex").slice(0, 32), far = (M) => M.sharing(FAR, { tags: [tagAs(SB)] }).agents;
  const w = open("names", { others });
  ok(w.set("a", "tests", SB) === "ok" && w.set("b", "tests", CC) === "ok", "two groups each have a tests");
  ok(/@tests already there/.test(w.set("c", "tests", SB)), "one group has one");
  w.set("c", "docs", SB); w.set("d", "relay", CC);
  ok(/Delivered/.test(w.send("c", "tests")) && w.sent.at(-1).c === id("a") && /Delivered/.test(w.send("d", "@tests")) && w.sent.at(-1).c === id("b"), "each group's agents write to their own", w.sent);
  ok(/two agents called @tests/.test(w.set("c", undefined, SB, CC)) && w.M.tagsOf(id("c")).join() === SB, "an agent that could write to both: refused, nothing changed", w.set("c", undefined, SB, CC));
  ok(w.set("b", "checks", CC) === "ok" && w.set("c", undefined, SB, CC) === "ok" && /Delivered/.test(w.send("c", "checks")) && w.sent.at(-1).c === id("b") && /Delivered/.test(w.send("c", "tests")) && w.sent.at(-1).c === id("a"), "…one of them renamed: then it may");
  ok(/for one of those it could write to/.test(w.set("e", "relay", SB)), "a name that would be two agents' to a third: refused", w.set("e", "relay", SB));
  ok(/has another name now/.test(w.set("d", "tests", CC)), "the name an agent gave up goes to no other there");
  ok(w.set("a", undefined) === "ok" && /@tests was another agent's/.test(w.set("e", "tests", SB)) && w.set("a", undefined, SB) === "ok" && /Delivered/.test(w.send("c", "tests")), "…nor when it left the group; it comes back under its own");
  w.M.forget(id("a")); w.chats.delete(id("a"));
  ok(/is gone/.test(w.set("e", "tests", SB)) && w.set("e", "tests", "elsewhere") === "ok", "…nor when it's removed; where none of them can write to it, it's free");
  ok(w.set("e", "", SB) === "ok" && w.M.handleOf(id("e")) === "t-e" && w.M.tagsOf(id("e")).join() === SB && /Delivered/.test(w.send("e", "docs")) && /Delivered/.test(w.send("c", w.M.handleOf(id("e")))) && far(w.M).some((x) => x.handle === w.M.handleOf(id("e"))), "in a group with its name taken away: it has the host's own for it, so it writes and is written to", w.M.handleOf(id("e")));
  ok(JSON.parse(readFileSync(join(home, "names/agents.json"), "utf8")).data.agents[id("e")].tags.join() === SB && open("names").M.tagsOf(id("e")).join() === SB, "kept across a restart");
  // (renamed while a message waits)
  const h = open("held");
  h.set("a", "tests", SB); h.set("c", "docs", SB); h.M.setPaused(true);
  h.send("c", "tests", "wait for it"); h.set("a", "checks", SB); h.set("c", "writer", SB);
  ok(h.M.held()[0]?.to === "checks" && /already held/.test(h.send("c", "checks", "wait for it")) && h.M.setPaused(false).delivered === 1 && h.sent[0].c === id("a") && h.sent[0].from === "writer", "a message that waits goes to the agent it was for, under the names they have now, once", h.sent);
  // (the guards know an agent by its conversation: a new name is no fresh start)
  const g = open("guards"); g.set("a", "tests", SB); g.set("c", "docs", SB);
  for (let i = 1; i < REPEATS; i++) g.send("c", "tests", "attempt");
  g.set("c", "writer", SB);
  ok(/same message/.test(g.send("c", "tests", "attempt")), "a new name doesn't reset what's counted against an agent");
  // (another host's agent, in both)
  const r = open("away", { others }); r.set("a", "tests", SB); r.set("b", "tests", CC);
  const get = (tags, n = 1) => r.M.receive(FAR, { id: `am-${n}`, from: "far", tags: tags.map(tagAs), to: "tests", text: "hi" });
  ok(get([SB, CC]).no === "several" && !r.sent.length && get([CC]).state === "started" && r.sent[0].c === id("b") && get([], 2).no === "agent", "a message from another host to a name two have for its sender: refused, never a guess", r.sent);
  // (a third agent's tags, which would bring another one of a name it knows into its reach)
  const k = open("bridge"); k.set("a", "tests", SB); k.set("b", "writer", SB); k.set("c", "tests", CC); k.send("b", "tests"); k.set("a", "checks", SB);
  ok(/knows another agent as @tests/.test(k.set("b", undefined, SB, CC)) && k.set("b", undefined) === "ok" && /knows another agent as @tests/.test(k.set("b", undefined, CC)), "an agent that knew one as @tests isn't put with another @tests, nor once it has left that group", k.M.tagsOf(id("b")));
  const k2 = open("bridge2"); k2.set("a", "tests", SB); k2.set("b", "writer", SB); k2.set("a", "checks", SB); k2.set("b", undefined, CC);
  ok(/has another name now/.test(k2.set("c", "tests", CC)) && k2.set("b", undefined) === "ok" && k2.set("c", "tests", CC) === "ok", "…and none there is called that while it's there", k2.M.handleOf(id("c")));
  // (one held for another host's agent, whose name another one there has by the time it goes)
  { const farther = open("far-there", { others }), HOME = "b".repeat(26); let clock = Date.now();
    const near = open("far-here", { now: () => clock, others: { ...others, call: async (_to, verb, p) => (verb === "peer.agents" ? { result: farther.M.sharing(HOME, p) } : verb === "peer.message" ? { result: farther.M.receive(HOME, p) } : { closed: {} }) } });
    near.set("b", "writer", SB, CC); farther.set("a", "tests", SB); await near.M.reachableAway(id("b"));
    near.M.setPaused(true); const said = await near.send("b", "tests@far", "for the first one only");
    farther.set("a", "checks", SB); farther.set("c", "tests", CC); clock += 120_000; near.M.setPaused(false);
    for (let i = 0; i < 200 && near.M.held().length; i++) await new Promise((r) => setTimeout(r, 10));
    ok(/^Held/.test(said) && farther.sent.map((x) => x.c).join() === id("a") && !near.M.held().length, "a message held for another host's agent never goes to another one there that has its name by then: it goes to the one it's for, under its new name", [said, farther.sent, near.M.held()]);
    clock += 60_000; farther.set("d", "relay", SB); await near.M.reachableAway(id("b")); farther.set("d", "relay-2", SB); farther.set("f", "relay", CC); clock += 120_000;
    const one = await near.send("b", "relay@far", "who is it now"), two = await near.send("b", "relay@far", "who is it now");
    ok(/^Not sent: @relay on far is another agent now/.test(one) && /^Delivered/.test(two) && farther.sent.slice(1).map((x) => x.c).join() === id("f"), "…and one sent to a name that another one has since: not sent, and that is said", [one, two]);
    near.M.stop(); farther.M.stop(); }
  // (…two of one name there, each another agent's here: the list of the one is no news of the other's)
  { const there = open("two-there", { others }), HOME = "b".repeat(26), GG = "crew-g"; let clock = Date.now();
    const start = () => open("two-here", { now: () => clock, others: { ...others, call: async (_to, verb, p) => (verb === "peer.agents" ? { result: there.M.sharing(HOME, p) } : verb === "peer.message" ? { result: there.M.receive(HOME, p) } : { closed: {} }) } });
    let here = start();
    there.set("a", "tests", SB); there.set("c", "tests", CC); here.set("b", "writer", SB, GG); here.set("d", "docs", CC);
    const seen = [await here.M.reachableAway(id("d")), await here.M.reachableAway(id("b"))].map((l) => l.map((x) => `${x.to} ${x.tags}`).join());
    here.M.setPaused(true); const said = await here.send("b", "tests@far", "for the first one only"), other = await here.send("d", "tests@far", "for the second one");
    here.M.stop(); here = start(); there.set("a", "checks", SB); there.set("c", "tests", CC, GG); clock += 120_000; here.M.setPaused(false);
    for (let i = 0; i < 200 && here.M.held().length; i++) await new Promise((r) => setTimeout(r, 10));
    ok(seen.join("|") === `tests@far ${CC}|tests@far ${SB}` && /^Held/.test(said) && /^Held/.test(other) && there.sent.map((x) => `${x.c[0]} ${x.text}`).sort().join() === "a for the first one only,c for the second one" && !here.M.held().length, "two of one name there, each known to another agent here, and one takes the other's place for it: each message goes to the one it was for", [seen, said, other, there.sent]);
    // (both may be meant)
    here.set("e", "scout", SB, GG); await here.M.reachableAway(id("e")); there.set("f", "tests", SB, "crew-x"); there.set("a", "checks", "crew-x");
    there.set("b", "relay", SB); there.set("d", "relay", GG); clock += 120_000;
    const list = await here.M.reachableAway(id("e")), no = await here.send("e", "relay@far", "which one"), n = there.sent.length; here.M.setPaused(true); const held = await here.send("e", "relay@far", "which one");
    ok(!list.some((x) => /relay/.test(x.to)) && here.M.unsure(id("e")).some((x) => /^Two agents on far are called @relay for you/.test(x)) && [no, held].every((x) => /^Not sent: two agents on far are called @relay for you/.test(x)) && there.sent.length === n && !here.M.held().length, "two there of one name that may both be meant: not sent, nor held, and it's said why, as list_agents does", [list, no, held, here.M.unsure(id("e"))]);
    // (…which is so for the one that has both tags, not for one that has only the one)
    here.set("d", "docs", GG); clock += 120_000; const sees = async (c) => [(await here.M.reachableAway(id(c))).map((x) => x.to), here.M.unsure(id(c))]; here.M.setPaused(false);
    const d1 = await sees("d"), m1 = await here.send("d", "relay@far", "the first of them"), e1 = await sees("e"), d2 = await sees("d"), m2 = await here.send("d", "relay@far", "and another thing");
    ok(d1[0].includes("relay@far") && !e1[0].includes("relay@far") && e1[1].length === 1 && JSON.stringify(d2) === JSON.stringify(d1) && [m1, m2].every((x) => /^Delivered/.test(x)) && there.sent.slice(-2).every((x) => x.c === id("d")), "…and what one that may mean both asked doesn't stop another that can only mean one of them", [d1, m1, e1, d2, m2, there.sent.slice(-2)]);
    here.M.stop(); there.M.stop(); }
  // (more there than one answer brings, and two of one name just where the first ends)
  { const there = open("many-there", { others }), HOME = "b".repeat(26), tag = (t) => createHmac("sha256", new Uint8Array(32)).update(t).digest("hex").slice(0, 32), put = (c, handle, t) => { there.chats.set(c, true); return there.M.setAgent(c, { handle, tags: [t] }); };
    for (let i = 0; i < 199; i++) put(`n${String(i).padStart(15, "0")}`, `n${String(i).padStart(3, "0")}`, SB);
    const last = [put("y".repeat(16), "same", SB), put("z".repeat(16), "same", CC)], tags = [SB, CC].map(tag), p1 = there.M.sharing(HOME, { tags }), p2 = there.M.sharing(HOME, { tags, after: p1.agents.at(-1).handle });
    ok(last.every((r) => r.ok) && p1.more && p1.agents.length === 199 && !p2.more && p2.agents.length === 2 && new Set(p2.agents.map((e) => `${e.is} ${e.tags}`)).size === 2, "a long list of who's there is never cut between two of one name", [last, p1.agents.length, p2]);
    there.M.stop(); }
  // (a file from before)
  mkdirSync(join(home, "v1")); writeFileSync(join(home, "v1/agents.json"), JSON.stringify({ v: 1, data: { agents: { [id("a")]: { handle: "tests", tags: ["old"] } }, paused: false, held: [], retired: ["gone-one"] } }));
  const o = open("v1");
  ok(o.M.handleOf(id("a")) === "tests" && /gone-one was another/.test(o.set("b", "gone-one", SB)), "a host's file from before: its agents as they were, its given-up names taken everywhere");
}

// ================= a host from before names could change: its handoffs and the person's posts stay with whom they were for
{
  const dir = join(home, "older"), opts = { dir, name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} };
  let H = startHost(opts), hand, post;
  const mk = (t) => H.chats.create("claude", t).id, set = (c, handle, ...tags) => H.messages.setAgent(c, { handle, tags }).ok, a = mk("one"), b = mk("two"), c = mk("three");
  set(a, "tests", SB); set(b, "docs", SB);
  hand = /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec((await H.tools.call(b, "memory_write", { kind: "handoff", to: "tests", description: "Rerun osprey" })).text)[0];
  await H.stop();
  // (as its files were: nothing in them says whose a name is)
  const names = join(dir, "messages/agents.json"), f = JSON.parse(readFileSync(names, "utf8")); delete f.data.was; for (const e of Object.values(f.data.agents)) delete e.auto; writeFileSync(names, JSON.stringify({ ...f, v: 1, data: { ...f.data, retired: [] } }));
  const note = (function find(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name), r = e.isDirectory() ? find(p) : e.name.startsWith(hand) ? p : null; if (r) return r; } return null; })(join(dir, "memory"));
  const was = readFileSync(note, "utf8"); writeFileSync(note, was.replace(/^ "for": .*\n/m, ""));
  const older = { scope: "host", to: ["tests"] }, reads = async (x) => (await H.tools.call(x, "memory_read", { id: hand })).text.includes("Rerun osprey"), its = (x) => H.board.isFor(older, { scopes: new Set(["host"]), handle: H.messages.handleOf(x), conversation: x });
  for (const again of [false, true]) {
    H = startHost(opts);
    if (!again) { set(a, "checks", SB); set(c, "tests", CC); }
    ok(was !== readFileSync(note, "utf8") && H.memory.get(hand).for === undefined && (await reads(a)) && !(await reads(c)) && its(a) && !its(c), `${again ? "…also after another start" : "a handoff and a post for @tests, which has another name now, with another @tests beside it: the first one's"}`, [H.messages.handleOf(a), H.messages.handleOf(c), await reads(a), await reads(c), its(a), its(c)]);
    await H.stop();
  }
}

{ // ================= a host with many chats from before, as it first comes up
  const dir = join(home, "many"), ids = Array.from({ length: 1500 }, (_, i) => `c${String(i).padStart(15, "0")}`); mkdirSync(dir);
  let reads = 0; const keys = Array.from({ length: 40 }, (_, i) => `key-${i}-0123456789abcdef`), begun = performance.now();
  const M = openMessages({ dir, chats: { ids: () => ids, get: (c) => ({ meta: { title: "Chat", created: ids.indexOf(c) }, queue: () => [] }), exists: () => true, titleOf: (c) => (Number(c.slice(-1)) % 2 ? "Another chat" : `Chat ${c}`), send: () => "sent", messageState: () => null, became: () => null }, known: () => { reads++; return keys; }, retryMs: 3_600_000 });
  ok(new Set(M.directory().map((x) => x.handle)).size === 1500 && reads < 10, "each of 1,500 has a name of its own, and the keys the host knows aren't read again for each", [reads, Math.round(performance.now() - begun)]);
  console.log(`     (${Math.round(performance.now() - begun)} ms)`);
  M.stop?.();
}

// ================= the whole host: a handoff, and an instruction of the person's, are kept for the agent they were for
const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
try {
  const p = H.pairingLink(), { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const tool = async (chat, name, args = {}) => { const r = await H.tools.call(chat, name, args); return (r.isError ? "NO " : "") + r.text; };
  const mk = async (title) => (await client.call("chat.create", { agent: "claude", title })).result.conversation.id, [a, b, c, d] = [await mk("one"), await mk("two"), await mk("three"), await mk("four")];
  const set = (conversation, x) => client.call("messages.set", { conversation, ...x });
  await set(a, { handle: "tests", tags: [SB] }); await set(b, { handle: "docs", tags: [SB] }); await set(c, { handle: "tests", tags: [CC] });
  ok(H.tools.names().every((n) => !/handle|rename|tag/.test(n)) && (await tool(a, "messages.set", { conversation: a, handle: "x" })).startsWith("NO"), "no tool names an agent, or gives it a tag");
  const hand = /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await tool(b, "memory_write", { kind: "handoff", to: "tests", description: "Rerun heron" }))[0];
  ok((await client.call("chat.list", {})).result.can?.includes("rename"), "a page is told that a name can be changed on this host");
  ok(H.memory.get(hand).for === a && (await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && (await tool(c, "memory_read", { id: hand })).startsWith("NO"), "a handoff to @tests: the one in its writer's group, never the other of that name");
  await set(a, { handle: "checks" });
  ok((await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && H.memory.forTurn(a, "x", H.memory.scopesFor([SB]), { handle: "checks" }).includes("Rerun heron"), "…its own under a new name too");
  await set(a, { handle: "tests" });
  const P = { device: "d" }, two = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"] }, P), one = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"], scope: `group:${SB}` }, P);
  ok(!two.ok && /2 agents called @tests/.test(two.why) && one.ok && one.post.for.join() === a, "the person's post to a name two agents have: in a group, never for the whole host", two);
  await set(a, { handle: "checks" });
  const its = (chat, handle, tags) => H.board.isFor(one.post, { scopes: H.board.scopesFor(tags), handle, conversation: chat });
  ok(its(a, "checks", [SB]) && !its(d, "tests", [SB]), "…it's that agent's instruction under any name, and nobody else's");
  const both = await tool(c, "memory_write", { kind: "handoff", to: "docs", description: "Not yours" });
  ok(/^NO .*share no project or tag/.test(both), "no handoff into another group", both);

  // (a person's post, its agent renamed before it had a turn)
  const turn = (chat) => H.board.forTurn(chat, H.board.scopesFor(H.messages.tagsOf(chat)), H.messages.handleOf(chat), false, "claude");
  ok(turn(a).includes("Stop the heron.") && !turn(c).includes("Stop the heron."), "…given to it with its next turn, and not to the other one of that name");
  ok(H.board.personChange(one.post.id, { text: "Stop the heron now." }, P).ok && H.board.person.get(one.post.id).for.join() === a, "…and changed, it's still that agent's");
  // (a chat's first title, given by the person and not by a message; and its name taken away)
  const e = await mk(""), nameOf = () => H.messages.handleOf(e), n0 = nameOf(); await client.call("chat.set", { conversation: e, title: "Reef survey" }); const n1 = nameOf();
  await client.call("chat.set", { conversation: e, title: "Kelp counts" }); const n2 = nameOf(); await set(e, { handle: "" });
  ok(/^agent-\d+$/.test(n0) && n1 === "reef-survey" && n2 === n1 && nameOf() === "kelp-counts", "a chat's first title gives it its name; a later one doesn't, till the person takes the name away", [n0, n1, n2, nameOf()]);
  // (every page hears of it by itself: a name or a tag changed in another browser, and a name the host made)
  const heard = async (fn, chat, its) => { const from = client.notes.length; await fn(); return until(() => client.notes.slice(from).some((x) => x.method === "chat.list" && x.params.chats.some((y) => y.id === chat && its(y))), 3000, 20); };
  ok(await heard(() => H.messages.setAgent(d, { tags: [CC] }), d, (y) => y.handle === "four" && y.tags?.join() === CC) && await heard(() => H.messages.setAgent(d, { handle: "tides" }), d, (y) => y.handle === "tides"), "a tag alone, or a name, changed in another browser: every page is told, with the list");
  const f = await mk("");
  ok(await heard(() => client.call("chat.set", { conversation: f, title: "Dune maps" }), f, (y) => y.handle === "dune-maps"), "…and of the name that a first title gives an agent");
} finally { await H.stop(); }

done();
