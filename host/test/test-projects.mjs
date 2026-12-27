// The person's projects (docs/global.md, Projects): a tag with a permanent id, whose name is a record a browser of theirs
// signed; agents' names, each one agent's wherever it's used; and what agents read and write of a project.
//   bun host/test/test-projects.mjs
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { createHmac, webcrypto } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homeOf, NAME_MAX, openNaming, projectId, projectName, projectsOf, sameName } from "../src/global/projects.ts";
import { check as checked, notGiven, overOf, PROJECT_ID, textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { openMessages, REPEATS, TAG_RE } from "../src/messages/messages.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("projects");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "claude"), 0o755);
process.env.STUB_LOG = join(home, "stub.log");
const SB = "pj-" + "a".repeat(16), CC = "pj-" + "c".repeat(16), KEY = "B" + "A".repeat(86), SIG = "A".repeat(86);

// ================= the record
{
  const rec = (data, more = {}) => ({ v: 2, kind: "project", of: SB, after: [], n: 1, by: { key: KEY }, data, sig: SIG, ...more }), fits = (...a) => checked(rec(...a)).ok;
  ok(fits({ name: "Sagebrush" }) && fits({ name: "Числа 🧮 — 数论" }) && fits({ name: "a", gone: true }), "a project: its id and its name");
  ok(!checked({ ...rec({ name: "Sagebrush" }), by: { host: "abcdefghij", name: "lite", conversation: "x" }, sig: undefined }).ok && !checked({ ...rec({ name: "Sagebrush" }), by: { host: "abcdefghij", name: "lite", says: "person" }, sig: undefined }).ok, "only one a browser signed: a host, or an agent, names none");
  ok(!fits({}) && !fits({ name: "" }) && !fits({ name: 7 }) && !fits({ name: "a\nb" }) && !fits({ name: "x".repeat(61) }) && !fits({ name: "a", gone: 1 }) && !fits({ name: "Sage\u202Ehsurb" }) && !fits({ name: "Sage\u200Bbrush" }) && !fits({ name: "Sagebrush" }, { of: "sagebrush" }), "its name is one line of at most 60 characters, all to be seen; its id is one a page makes");
  ok(fits({ name: "Sagebrush", drive: { key: "abc" }, home: "~/sagebrush" }) && !fits({ name: "Sagebrush", drive: "x".repeat(4096) }), "a field from a later version: taken as it is, up to 4 KB in all");
  const some = Array.from({ length: 50 }, () => projectId(webcrypto.getRandomValues(new Uint8Array(10))));
  ok(new Set(some).size === 50 && [...some, projectId(new Uint8Array(10)), projectId(new Uint8Array(10).fill(255))].every((x) => PROJECT_ID.test(x) && TAG_RE.test(x)), "an id: 80 random bits, and a tag like any other");
  ok(projectName("  Sage\u200B \n brush ") === "Sage brush" && projectName("x".repeat(70)).length === NAME_MAX && projectName(`${"x".repeat(59)}🧮`).length === 59 && projectName("\u200B") === "" && sameName("Sagebrush", "sageBRUSH"), "a name as it's typed, made one that may be");
}
// ================= which version counts
{
  const kept = (id, name, after = [], more = {}) => ({ id, person: true, rec: { v: 2, kind: "project", of: SB, after, n: after.length + 1, by: { key: KEY }, data: { name }, sig: SIG }, ...more }), now = (l) => projectsOf(l).get(SB)?.name;
  const a = kept("a1", "Sage"), b = kept("b1", "Sagebrush", ["a1"]), c = kept("c1", "Brush", ["a1"]);
  ok(now([b, a]) === "Sagebrush", "renamed: the version after the other, whatever came first");
  ok(now([a, b, c]) === now([c, b, a]) && now([a, b, c]) !== "Sage", "renamed in two browsers at once: every copy takes the same one");
  ok(now([a, { ...b, person: false }]) === "Sage" && projectsOf([{ ...a, person: false }]).size === 0, "a version by a browser that isn't known for the person's changes nothing");
  const old = [a, b].map((k) => ({ ...k, since: 1 })), later = Date.now() + 400 * 86_400_000;
  ok(!overOf(old, later).length && !notGiven(old, later).length, "a name nobody has changed for a year is kept, and given to other copies");
}
// ================= what agents read and write of it
{
  const names = new Map([[SB, { id: SB, name: "Sagebrush" }], [CC, { id: CC, name: 'Co "Calc"' }]]), N = openNaming({ names: () => names, tags: (c) => (c === "both" ? [CC, "old", SB] : c === "one" ? [SB] : ["old"]) }), sc = (chat, x) => { const r = N.scope(chat, x); return r.scope ?? r.why; };
  ok(N.told(`(group ${SB}, open) group:${CC} tags: ${SB}, old`) === '(project "Sagebrush", open) project "Co \\"Calc\\"" tags: project "Sagebrush", old', "ids are told as names, quoted", N.told(`(group ${SB}, open) group:${CC} tags: ${SB}, old`));
  ok(N.told(`pj-${"q".repeat(16)} x${SB} ${SB}2`) === `pj-${"q".repeat(16)} x${SB} ${SB}2`, "…an id that names none here stays as it is, and so does a word that only has one in it");
  ok(sc("one", "project") === `group:${SB}` && sc("both", "project") === `group:${CC}` && homeOf(["old", CC, SB]) === CC, "project: the one it's in is the first of its tags that's a project");
  ok(sc("both", "project:sagebrush") === `group:${SB}` && sc("both", 'project: "Co "Calc""') === `group:${CC}` && sc("both", `project:${SB}`) === `group:${SB}`, "project:<name>, of its own");
  ok(/in no project "Co/.test(sc("one", 'project:Co "Calc"')) && !sc("one", "project:CoCalc").includes(CC) && /in no project/.test(sc("none", "project")), "…never one it isn't in, and it's told only its own", sc("one", "project:CoCalc"));
  ok(sc("one", "host") === "host" && sc("one", "group:old") === "group:old", "the other scopes as before");
  names.set(CC, { id: CC, name: "Sagebrush" });
  ok(/two of your projects/.test(sc("both", "project:Sagebrush")), "two of one name: it says which ids they have");
}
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
  ok(w.set("a", "tests", SB) === "ok" && w.set("b", "tests", CC) === "ok", "two projects each have a tests");
  ok(/@tests already there/.test(w.set("c", "tests", SB)), "one project has one");
  w.set("c", "docs", SB); w.set("d", "relay", CC);
  ok(/Delivered/.test(w.send("c", "tests")) && w.sent.at(-1).c === id("a") && /Delivered/.test(w.send("d", "@tests")) && w.sent.at(-1).c === id("b"), "each project's agents write to their own", w.sent);
  ok(/two agents called @tests/.test(w.set("c", undefined, SB, CC)) && w.M.tagsOf(id("c")).join() === SB, "an agent that could write to both: refused, nothing changed", w.set("c", undefined, SB, CC));
  ok(w.set("b", "checks", CC) === "ok" && w.set("c", undefined, SB, CC) === "ok" && /Delivered/.test(w.send("c", "checks")) && w.sent.at(-1).c === id("b") && /Delivered/.test(w.send("c", "tests")) && w.sent.at(-1).c === id("a"), "…one of them renamed: then it may");
  ok(/for one of those it could write to/.test(w.set("e", "relay", SB)), "a name that would be two agents' to a third: refused", w.set("e", "relay", SB));
  ok(/has another name now/.test(w.set("d", "tests", CC)), "the name an agent gave up goes to no other there");
  ok(w.set("a", undefined) === "ok" && /@tests was another agent's/.test(w.set("e", "tests", SB)) && w.set("a", undefined, SB) === "ok" && /Delivered/.test(w.send("c", "tests")), "…nor when it left the project; it comes back under its own");
  w.M.forget(id("a")); w.chats.delete(id("a"));
  ok(/is gone/.test(w.set("e", "tests", SB)) && w.set("e", "tests", "elsewhere") === "ok", "…nor when it's removed; where none of them can write to it, it's free");
  ok(w.set("e", "", SB) === "ok" && w.M.handleOf(id("e")) === "t-e" && w.M.tagsOf(id("e")).join() === SB && /Delivered/.test(w.send("e", "docs")) && /Delivered/.test(w.send("c", w.M.handleOf(id("e")))) && far(w.M).some((x) => x.handle === w.M.handleOf(id("e"))), "in a project with its name taken away: it has the host's own for it, so it writes and is written to", w.M.handleOf(id("e")));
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
  // (a file from before)
  mkdirSync(join(home, "v1")); writeFileSync(join(home, "v1/agents.json"), JSON.stringify({ v: 1, data: { agents: { [id("a")]: { handle: "tests", tags: ["old"] } }, paused: false, held: [], retired: ["gone-one"] } }));
  const o = open("v1");
  ok(o.M.handleOf(id("a")) === "tests" && /gone-one was another/.test(o.set("b", "gone-one", SB)), "a host's file from before: its agents as they were, its given-up names taken everywhere");
}

// ================= the whole host
const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
try {
  const p = H.pairingLink(), { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code });
  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
  const signed = async (of, data, after = []) => { const r = { v: 2, kind: "project", of, after: after.map(idOf), n: 1 + after.length, by: { key }, data }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
  const give = async (...records) => (await client.call("global.give", { records })).result;
  const tool = async (chat, name, args = {}) => { const r = await H.tools.call(chat, name, args); return (r.isError ? "NO " : "") + r.text; };
  await client.call("global.hello", { key });
  const sb = await signed(SB, { name: "Sagebrush", later: { x: 1 } }), cc = await signed(CC, { name: "CoCalc" });
  await give(sb, cc);
  ok(H.global.of(SB)[0]?.rec.data.later?.x === 1 && H.global.of(SB)[0].person, "a host keeps a project's record whole, what it doesn't know included");
  const mk = async (title) => (await client.call("chat.create", { agent: "claude", title })).result.conversation.id, [a, b, c, d] = [await mk("one"), await mk("two"), await mk("three"), await mk("four")];
  const set = async (conversation, x) => (await client.call("messages.set", { conversation, ...x })), lists = () => client.notes.filter((n) => n.method === "chat.list").at(-1)?.params.chats;
  await set(a, { handle: "tests", tags: [SB] }); await set(b, { handle: "docs", tags: [SB] }); await set(c, { handle: "tests", tags: [CC] });
  ok(await until(() => lists()?.find((x) => x.id === c)?.handle === "tests", 5000) && lists().find((x) => x.id === a).tags.join() === SB && !("tags" in lists().find((x) => x.id === d)), "the list of chats says each one's name and what it's in, as soon as it changes");
  ok(/@docs \(tags: project "Sagebrush"\)/.test(await tool(a, "list_agents")), "list_agents says the project by its name", await tool(a, "list_agents"));
  const post = await tool(a, "board_post", { title: "The heron suite is red", text: "Since noon.", scope: "project" }), t = /t[0-9a-f]{10}/.exec(post)?.[0];
  ok(H.board.get(t)?.scope === `group:${SB}` && /\(project "Sagebrush", open/.test(await tool(b, "board_read")) && !(await tool(c, "board_read", { thread: t })).includes("noon"), "a thread in the project: its agents read it under the project's name, another project's don't", [post, await tool(b, "board_read")]);
  ok(/^NO .*no project "CoCalc"/.test(await tool(a, "board_post", { title: "x", text: "y", scope: "project:CoCalc" })) && (await tool(a, "board_post", { title: "x", text: "y", scope: `group:${CC}` })).startsWith("NO"), "never one it isn't in, by its name or its id");
  const note = await tool(a, "memory_write", { kind: "lesson", description: "Heron needs the relay", scope: "project:Sagebrush" });
  ok(/project "Sagebrush"/.test(note) && /heron/i.test(await tool(b, "memory_search", { query: "heron" })) && !/Heron/.test(await tool(c, "memory_search", { query: "heron" })), "a note in the project: found by its agents only", note);
  await give(await signed(SB, { name: "Sagebrush 2" }, [sb]));
  ok(/project "Sagebrush 2"/.test(await tool(a, "list_agents")) && /project "Sagebrush 2", open/.test(await tool(b, "board_read")) && H.board.get(t).scope === `group:${SB}`, "renamed by one record: the same threads and notes, under its new name");
  const turn = H.chats.o.augment({ id: b, agent: "claude" }, "the heron suite", "x");
  ok(turn.includes('project "Sagebrush 2"') && !turn.includes(SB), "what a turn is given says it too, and no id", turn.slice(-600));
  ok(H.tools.names().every((n) => !/project|handle|rename|tag/.test(n)) && (await tool(a, "messages.set", { conversation: a, handle: "x" })).startsWith("NO"), "no tool puts an agent in a project, or names it");

  // ---- a handoff, and an instruction of the person's, are kept for the agent they were for
  const hand = /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await tool(b, "memory_write", { kind: "handoff", to: "tests", description: "Rerun heron" }))[0];
  ok(H.memory.get(hand).for === a && (await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && (await tool(c, "memory_read", { id: hand })).startsWith("NO"), "a handoff to @tests: the one of its writer's project, never the other of that name");
  await set(a, { handle: "checks" });
  ok((await tool(a, "memory_read", { id: hand })).includes("Rerun heron") && H.memory.forTurn(a, "x", H.memory.scopesFor([SB]), { handle: "checks" }).includes("Rerun heron"), "…its own under a new name too");
  await set(a, { handle: "tests" });
  const P = { device: "d" }, two = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"] }, P), one = H.board.personPost({ title: "T", text: "Stop the heron.", to: ["tests"], scope: `group:${SB}` }, P);
  ok(!two.ok && /2 agents called @tests/.test(two.why) && one.ok && one.post.for.join() === a, "the person's post to a name two agents have: in a project, never for the whole host", two);
  await set(a, { handle: "checks" });
  const its = (chat, handle, tags) => H.board.isFor(one.post, { scopes: H.board.scopesFor(tags), handle, conversation: chat });
  ok(its(a, "checks", [SB]) && !its(d, "tests", [SB]), "…it's that agent's instruction under any name, and nobody else's");
  const both = await tool(c, "memory_write", { kind: "handoff", to: "docs", description: "Not yours" });
  ok(/^NO .*share no project or tag/.test(both), "no handoff into another project", both);

  // ---- its coordinator: chosen by the person's record alone, told to its agents, and no right
  const me = H.transport.keys.id, turnOf = (chat, more = {}) => { const s = H.chats.o.augment({ id: chat, agent: "claude", ...more }, "go on", "x"); H.chats.o.onStarted({ id: chat }, true); return s; }, about = (s) => s.split("\n\n---\n").filter((x) => /coordinator/.test(x)).join("|");
  await set(a, { handle: "tests" }); turnOf(a); turnOf(b);
  let last = (await signed(SB, { name: "Sagebrush 2" }, [sb]));
  const reach = JSON.stringify([H.messages.reachable(a), H.messages.reachable(b)]), tools = JSON.stringify(H.tools.withUses());
  const choose = async (coordinator, data = {}) => { last = await signed(SB, { name: "Sagebrush 2", later: { x: 1 }, coordinator, ...data }, [last]); return give(last); };
  ok(!about(await tool(a, "list_agents")) && !about(turnOf(a)), "a project that never had a coordinator: nothing is said of one");
  await choose({ host: me, chat: a, name: "tests" });
  const you = about(turnOf(a)), them = about(turnOf(b));
  ok(/^\[The person chose you as the coordinator of project "Sagebrush 2"\./.test(you) && /no right over the others/.test(you) && /never the person's/.test(you), "the coordinator is told that it is, what that means, and that it's no right", you);
  ok(/^\[The coordinator of project "Sagebrush 2" is @tests: the person chose it\./.test(them) && /ask it before you ask the person/.test(them) && /can't approve or decide anything for them/.test(them), "the project's others are told who it is, and what its word is worth", them);
  ok(!about(turnOf(a)) && !about(turnOf(b)) && !about(turnOf(c)) && !about(H.chats.o.augment({ id: b, agent: "open", model: "x" }, "go on", "x")), "…once; another project's agents, and an open model, aren't");
  ok(/You are the coordinator of project "Sagebrush 2"/.test(await tool(a, "list_agents")) && /The coordinator of project "Sagebrush 2" is @tests: report to it/.test(await tool(b, "list_agents")) && !about(await tool(c, "list_agents")), "list_agents says it too", await tool(b, "list_agents"));
  H.chats.o.onClear(b);
  ok(about(turnOf(b)) === them, "…and it's told again once its context is new", about(turnOf(b)));
  ok(JSON.stringify([H.messages.reachable(a), H.messages.reachable(b)]) === reach && JSON.stringify(H.tools.withUses()) === tools, "it may write to nobody it couldn't before, and has no other tools");
  await tool(a, "send_message", { to: "docs", text: "Take the heron suite." });
  const came = () => H.chats.get(b).after(0, 5000).find((e) => e.method === "chat.message" && e.params.text === "Take the heron suite.")?.params;
  ok(await until(came) && came().author === "agent" && came().from === "tests" && !/coordinat/.test(JSON.stringify(came())), "a message from it reaches another as any agent's does", came());
  // (nobody but the person: not an agent, not a host, not a browser that isn't known)
  const forged = { v: 2, kind: "project", of: SB, after: [idOf(last)], n: 9, data: { name: "Sagebrush 2", coordinator: { host: me, chat: b, name: "docs" } } }, now = () => projectsOf(H.global.all()).get(SB)?.coordinator;
  const r1 = await give({ ...forged, by: { host: me, name: "lite", conversation: b, handle: "docs" } });
  const evil = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), ek = Buffer.from(await webcrypto.subtle.exportKey("raw", evil.publicKey)).toString("base64url"), er = { ...forged, by: { key: ek } };
  await give({ ...er, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, evil.privateKey, Buffer.from(textOf(er)))).toString("base64url") });
  ok(!r1?.took?.length && now()?.chat === a && /@tests/.test(await tool(b, "list_agents")) && H.tools.names().every((n) => !/coordinat/.test(n)), "neither an agent, nor a host, nor a browser that isn't the person's makes one: a record of theirs changes nothing, and there's no tool for it", [r1, now()]);
  // (renamed, moved out, back, taken away)
  await set(a, { handle: "checks" });
  ok(/is @checks/.test(about(turnOf(b))) && !about(turnOf(a)), "renamed: it's the same one, and the others are told its new name", now());
  await set(a, { tags: [] });
  ok(/^\[Project "Sagebrush 2" has no coordinator now: ask the person\.\]$/.test(about(turnOf(b))) && /You're no longer in project "Sagebrush 2", nor its coordinator/.test(about(turnOf(a))) && /has no coordinator now/.test(await tool(b, "list_agents")), "moved out: there's none, and both are told");
  await set(a, { tags: [SB] }); turnOf(a); await set(a, { handle: "" });
  { const now = H.messages.handleOf(a);
    ok(!!now && now !== "checks" && about(turnOf(b)).includes(`is @${now}`) && !about(turnOf(a)), "its name taken away: it has the host's own for it, and is still the coordinator", now); }
  await set(a, { handle: "tests" }); turnOf(a); turnOf(b);
  await choose(null);
  ok(/You're no longer the coordinator of project "Sagebrush 2", and it has none now/.test(about(turnOf(a))) && /has no coordinator now/.test(about(turnOf(b))) && !about(turnOf(b)), "taken away by the person: both are told, once");
  await choose({ host: me, chat: a, name: "tests" }); turnOf(a); turnOf(b);
  await choose({ host: me, chat: b, name: "docs" });
  ok(/no longer the coordinator of project "Sagebrush 2".*is @docs/.test(about(turnOf(a))) && /chose you/.test(about(turnOf(b))), "another one chosen: the one before is told whom it reports to now");
  await choose({ host: me, chat: b, name: "docs" }, { name: "Sagebrush 3" });
  ok(H.global.of(SB).at(-1) && now()?.chat === b && projectsOf(H.global.all()).get(SB).name === "Sagebrush 3", "renaming the project keeps it");
  await choose("@docs");
  ok(projectsOf(H.global.all()).get(SB).name === "Sagebrush 2" && now() === null, "a field that is something else is none, and the project keeps its name", now());
  await set(a, { handle: "checks" });

  // ---- a clone is in the project its source is in
  await set(d, { handle: "hub", tags: [SB, CC] }); await set(d, { tags: [CC, SB] });
  const made = await client.call("clone.make", { from: d });
  ok(made.result?.handle === "hub-2" && homeOf(H.messages.tagsOf(made.result.conversation)) === CC, "a clone is in the project its source is in", made);
  await set(b, { handle: "" });
  const plain = await client.call("clone.make", { from: b });
  ok(/^[a-z0-9-]+-\d+$/.test(plain.result?.handle) && plain.result.handle === H.messages.handleOf(plain.result.conversation) && H.messages.tagsOf(plain.result.conversation).join() === SB, "…and one of an agent whose name the host made has a name too", plain);
  await client.close();
} finally { await H.stop(); }
done();
