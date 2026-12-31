// The agents' names and what waits between them (messages/agents.json), on a host that goes back to a released version and
// comes up again: each version reads what the other left, and nothing given up or waiting is lost on the way.
//   bun host/test/test-messages-back.mjs
//   OLD=<another version's host/src/messages/messages.ts> bun host/test/test-messages-back.mjs   (with that one itself)
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openPerson } from "../src/board/person.ts";
import { openTell } from "../src/board/tell.ts";
import { openMessages } from "../src/messages/messages.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("messages-back");
const home = tempHome(), OLD = process.env.OLD ? await import(process.env.OLD) : null;
const id = (c) => c.repeat(16), FAR = "f".repeat(26), P = "one", Q = "two";
const fileOf = (dir, f = "agents.json") => JSON.parse(readFileSync(join(dir, f), "utf8")), put = (dir, d, f = "agents.json") => writeFileSync(join(dir, f), JSON.stringify(d));
const hostOf = (chats) => ({ ids: () => [...chats], get: (c) => (chats.has(c) ? { meta: { title: `T ${c[0]}`, created: 1 }, queue: () => [] } : null), titleOf: (c) => `T ${c[0]}`, exists: (c) => chats.has(c), send: () => "sent", messageState: () => null, became: () => null, paused: () => false });
const others = { place: "lite", list: () => [{ id: FAR, name: "Far", connected: false }], call: async () => ({ closed: {} }), secret: () => new Uint8Array(32) };
const open = (dir, chats, as = openMessages) => { const M = as({ dir, chats: hostOf(chats), others, retryMs: 3_600_000 }); return { M, set: (c, p) => { const r = M.setAgent(id(c), p); return r.ok ? "ok" : r.why; }, stop: () => M.stop?.() }; };

/** A released host, as far as this file goes: what it refuses, and that it keeps what it doesn't know. */
const HANDLE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
function released(dir, { gone = [], tags = {} } = {}) {
  const f = fileOf(dir), d = f.data;
  if (f.v !== 1 || Object.keys(f).length !== 2) throw new Error("written by a newer host");
  if (typeof d.paused !== "boolean" || !Array.isArray(d.held) || !Array.isArray(d.retired)) throw new Error("not {agents, paused, held, retired}");
  if (!d.retired.every((h) => typeof h === "string" && HANDLE.test(h))) throw new Error("a bad retired handle");
  for (const e of Object.values(d.agents)) if (typeof e.handle !== "string" || !HANDLE.test(e.handle) || !Array.isArray(e.tags)) throw new Error("a bad agent entry");
  // (what waits for a host it knows nothing of is over, and what a removed agent sent)
  const agents = { ...d.agents }, retired = [...d.retired], l = (d.heldAway ?? []).filter((m) => m.host === FAR && !gone.some((c) => m.fromConversation === id(c))), { heldAway: _, ...rest } = d;
  for (const c of gone) { retired.push(agents[id(c)].handle); delete agents[id(c)]; }
  for (const [c, t] of Object.entries(tags)) agents[id(c)] = { handle: agents[id(c)].handle, tags: t };
  put(dir, { v: 1, data: { ...rest, agents, retired, ...(l.length ? { heldAway: l } : {}) } });
}
/** …or that version itself. */
function back(dir, chats, { gone = [], tags = {} } = {}) {
  for (const c of gone) chats.delete(id(c));
  if (!OLD) return released(dir, { gone, tags });
  const h = open(dir, chats, OLD.openMessages);
  h.M.hostsChanged?.();
  for (const [c, t] of Object.entries(tags)) { const r = h.set(c, { tags: t }); if (r !== "ok") throw new Error(r); }
  h.M.setPaused(true); h.M.setPaused(false); h.stop();
}
const agentsOf = (dir) => fileOf(dir).data.agents;

const msg = (n, from, to, more) => ({ id: `${n}`, from, to: "x-y-z", text: `text ${n}`, at: Date.now(), fromConversation: id(from), toConversation: "", host: to, ...more });
const start = (dir) => { mkdirSync(join(home, dir)); return join(home, dir); };

{ // ================= up, back, and up again
  const dir = start("a"), chats = new Set(["a", "b", "c", "d"].map(id));
  let h = open(dir, chats);
  h.set("a", { handle: "tests", tags: [P] }); h.set("b", { handle: "tests", tags: [Q] }); h.set("c", { handle: "docs", tags: [P] }); h.set("d", { handle: "relay", tags: [Q] });
  ok(h.set("a", { handle: "checks" }) === "ok" && h.set("c", { tags: [P, "three"] }) === "ok" && h.set("c", { tags: ["three"] }) === "ok", "names given up, one everywhere and one at one tag");
  h.stop();
  const f = fileOf(dir);
  ok(f.v === 1 && f.data.retired.length > 0 && f.data.retired.every((x) => typeof x === "string"), "agents.json is the released hosts' version, with handles alone", f);
  ok(fileOf(dir, "names.json").data.retired.some((r) => r.handle === "tests" && r.by === id("a") && r.tags.join() === P), "names.json has whose it was, and where", fileOf(dir, "names.json"));
  // (what waits for another host, and something a later version keeps)
  put(dir, { v: 1, data: { ...f.data, heldAway: [msg("m-far", "c", FAR), msg("m-far-d", "d", FAR)], later: { seen: 5 } } });
  const names = readFileSync(join(dir, "names.json"), "utf8");
  let why = ""; try { back(dir, chats, { gone: ["d"], tags: { b: [Q, "four"] } }); } catch (e) { why = e.message; }
  ok(!why, "a released host reads it, removes an agent and changes one", why);
  ok(readFileSync(join(dir, "names.json"), "utf8") === names, "…and leaves names.json alone");
  h = open(dir, chats);
  ok(h.set("a", { handle: "tests", tags: [P] }) === "ok", "up again: an agent may have the name back that it gave up itself");
  ok(/was another agent's/.test(h.set("a", { handle: "docs-2" }) === "ok" ? h.set("c", { handle: "tests", tags: [P] }) : "") , "…nobody else may, there");
  chats.add(id("e")); h.M.setAgent(id("e"), { handle: "e-one", tags: ["five"] });
  ok(h.set("e", { handle: "tests", tags: ["five"] }) === "ok", "…where nobody knew it, it's free as before");
  ok(/another agent's/.test(h.set("e", { handle: "relay", tags: ["six"] })), "the name of the one that the released host removed isn't given again, anywhere", h.set("e", { handle: "relay", tags: ["six"] }));
  ok(h.M.tagsOf(id("b")).join() === `${Q},four`, "…and what it changed counts");
  const held = h.M.held().map((m) => m.id);
  ok(held.includes("m-far"), "what waits for another host still waits", held);
  ok(!held.includes("m-far-d"), "…not what the removed agent sent", held);
  h.M.setPaused(true); h.stop();
  ok(fileOf(dir).data.later?.seen === 5, "what this version doesn't know is kept", fileOf(dir).data.later);
  // (again and again: the list doesn't grow by itself)
  const n = fileOf(dir, "names.json").data.retired.length;
  for (let i = 0; i < 3; i++) { back(dir, chats); h = open(dir, chats); h.M.setPaused(i % 2 === 0); h.stop(); }
  ok(fileOf(dir, "names.json").data.retired.length === n, "to and fro changes nothing", [n, fileOf(dir, "names.json").data.retired]);
}
{ // ================= the file of a version that was never released
  const dir = start("b"), chats = new Set(["a", "b", "c"].map(id));
  const v2 = { agents: { [id("a")]: { handle: "alpha", tags: [P], auto: "title" }, [id("b")]: { handle: "beta", tags: [P] }, [id("c")]: { tags: [Q] } }, paused: false, held: [], heldAway: [msg("m-far", "a", FAR)], retired: [{ handle: "old-a", tags: [P], by: id("a") }, { handle: "ancient" }] };
  put(dir, { v: 2, data: v2 });
  let h = open(dir, chats); h.stop();
  ok(fileOf(dir).v === 1 && fileOf(dir).data.retired.join() === "old-a,ancient" && fileOf(dir, "names.json").data.retired.length === 2, "version 2 is read, and written as version 1 with names.json at once", fileOf(dir));
  ok(agentsOf(dir)[id("a")].auto === "title" && agentsOf(dir)[id("c")].handle && agentsOf(dir)[id("c")].tags.join() === Q, "…nothing of an agent is lost, and one without a name has one", agentsOf(dir));
  ok(fileOf(dir).data.heldAway?.[0].id === "m-far", "…nor what waits for another host");
  let why = ""; try { back(dir, chats); } catch (e) { why = e.message; }
  ok(!why, "a released host reads that", why);
  // (…and back on that version, which brings version 1 up to its own, and gives up a name)
  const d = fileOf(dir).data;
  put(dir, { v: 2, data: { ...d, agents: { ...d.agents, [id("b")]: { handle: "gamma", tags: [P] } }, retired: [...d.retired.map((handle) => ({ handle })), { handle: "beta", tags: [P], by: id("b") }] } });
  h = open(dir, chats);
  ok(h.set("a", { handle: "old-a" }) === "ok" && /another agent's/.test(h.set("a", { handle: "beta" })) && h.set("b", { handle: "beta" }) === "ok", "to and fro with that version: whose each name was is known still");
  h.stop();
}
{ // ================= an agent that left a project while a released host ran
  const dir = start("f"), chats = new Set(["a", "b", "c"].map(id));
  let h = open(dir, chats); h.set("a", { handle: "alpha", tags: [P] }); h.set("b", { handle: "bravo", tags: [P] }); h.set("c", { handle: "charlie", tags: [P] }); h.stop();
  back(dir, chats, { tags: { a: [] } });
  h = open(dir, chats);
  ok(h.set("a", { handle: "delta" }) === "ok" && /@alpha was another agent's/.test(h.set("c", { handle: "alpha" })), "a name of an agent that lost the tag on a released host goes to no other there", h.set("c", { handle: "alpha" }));
  h.stop();
}
{ // ================= …where nothing was changed on this host before that
  const dir = start("g"), chats = new Set(["a", "b", "c"].map(id)), agents = Object.fromEntries(["a", "b", "c"].map((c, i) => [id(c), { handle: ["alpha", "bravo", "charlie"][i], tags: [P] }]));
  put(dir, { v: 1, data: { agents, paused: false, held: [], retired: [] } });
  let h = open(dir, chats); h.stop();
  back(dir, chats, { tags: { a: [] } });
  h = open(dir, chats);
  ok(h.set("a", { handle: "delta" }) === "ok" && /@alpha was another agent's/.test(h.set("c", { handle: "alpha" })), "…nor where this host only came up in between, and nothing was changed on it");
  h.stop();
}
{ // ================= cut off, or not to be written
  const dir = start("c"), chats = new Set(["a", "b"].map(id));
  let h = open(dir, chats); h.set("a", { handle: "alpha", tags: [P] }); h.set("b", { handle: "beta", tags: [P] });
  const before = readFileSync(join(dir, "agents.json"), "utf8");
  h.set("a", { handle: "again" }); h.stop();
  writeFileSync(join(dir, "agents.json"), before);
  h = open(dir, chats);
  ok(h.M.handleOf(id("a")) === "alpha" && h.set("a", { tags: [P, Q] }) === "ok" && /@alpha/.test(h.set("b", { handle: "alpha" })), "killed between the two files: the agent has the name it had, and it's nobody else's");
  h.stop();
  put(dir, { v: 9, data: {} }, "names.json"); const kept = readFileSync(join(dir, "names.json"), "utf8");
  let why = ""; try { open(dir, chats); } catch (e) { why = e.message; }
  ok(/names\.json: written by a newer Sagebrush/.test(why) && readFileSync(join(dir, "names.json"), "utf8") === kept, "a names.json of a newer host is refused and left as it is", why);
  const plain = start("d"); put(plain, { v: 1, data: { agents: { [id("a")]: { handle: "alpha", tags: [P] } }, paused: false, held: [], retired: ["old-one"] } });
  h = open(plain, chats); ok(!existsSync(join(plain, "names.json")) || fileOf(plain, "names.json").data.retired.length === 1, "a released host's file as it comes");
  ok(/another agent's/.test(h.set("a", { handle: "old-one" })), "…its names given up are everybody's"); h.stop();
}
{ // ================= two of one name, as a released host leaves them: a handoff in a group is for the one in it
  const dir = start("h"), chats = new Set(["a", "b", "c"].map(id));
  let h = open(dir, chats); h.set("a", { handle: "tests", tags: [P] }); h.set("b", { handle: "tests", tags: [Q] }); h.set("c", { handle: "docs", tags: [P] }); h.stop();
  back(dir, chats, { tags: { c: [P, Q] } });
  h = open(dir, chats);
  const to = (scope) => h.M.handOffTo(id("c"), "tests", scope), sent = await h.M.send(id("c"), "tests", "hello");
  ok(/two agents you share a project or tag with are called @tests/.test(sent) && to("host") === undefined && to(`group:${P}`) === id("a") && to(`group:${Q}`) === id("b") && to("group:three") === undefined, "a handoff is for the one of that name in its group, and for neither where that isn't said", [sent, to("host"), to(`group:${P}`), to(`group:${Q}`)]);
  h.stop();
}
{ // ================= a message for a group (the board's), held while the person pauses messages
  const dir = start("i"), chats = new Set(["a", "b", "c"].map(id));
  let h = open(dir, chats); h.set("a", { handle: "docs", tags: [P, Q] }); h.set("b", { handle: "tests", tags: [P, Q] }); h.set("c", { handle: "relay", tags: [Q] });
  const post = (to, n) => h.M.sendOne(id("a"), to, `words ${n}`, { id: `bp-${n}`, words: `words ${n}`, tag: P });
  ok((await post("relay", 1)).is === "no", "to one that isn't in the group: not sent");
  h.M.setPaused(true);
  ok((await post("tests", 2)).is === "held", "to one that is, while messages are paused: held");
  h.set("b", { tags: [Q] }); h.stop(); h = open(dir, chats);
  const r = h.M.setPaused(false);
  ok(r.delivered === 0 && r.discarded === 1, "it left the group meanwhile, and still shares another with the author: it isn't given it, also after a start", r);
  h.stop();
}
{ // ================= the person's posts on the board: one for an agent, and a released host reads all of them
  const dir = start("j"), macKey = new Uint8Array(32).fill(3), by = { device: "phone" }, file = () => fileOf(dir, "person.json").data;
  const o = { dir, seqFile: join(dir, "seq.json"), macKey, host: "h1", place: "here", now: () => 1000 }, up = () => openPerson(o);
  const at = (m) => (m ? [m.at, m.device] : null);
  /** the code over the set as the released host makes it: it knows nothing of whom a post is for but the names */
  const mac = (f) => createHmac("sha256", Buffer.from(macKey)).update(JSON.stringify(["board posts by the person, v1", f.host, f.place, f.moved ?? 0, f.seq, f.posts.map((p) => [p.id, p.thread, p.title, p.scope, p.to, p.n, p.at, p.device, p.text, p.until ?? null, p.version, at(p.changed), p.ended ? [...at(p.ended), p.ended.how] : null, p.doubt === true])])).digest("hex");
  const oldPerson = process.env.OLD ? (await import(new URL("../board/person.ts", `file://${process.env.OLD}`))).openPerson : null;
  /** the released host starts, and the person changes a post there */
  const older = (id, what) => {
    if (oldPerson) { const x = oldPerson(o); if (x.all().some((p) => p.doubt)) throw new Error(`in doubt: ${x.trouble()}`); if (id && !x.change(id, what, by).ok) throw new Error("not changed"); return; }
    const f = file(); if (f.mac !== mac(f)) throw new Error("in doubt: the file with your posts was changed outside this host");
    if (!id) return;
    const next = { ...f, seq: f.seq + 1, posts: f.posts.map((p) => (p.id === id ? { ...p, ...what, version: p.version + 1, changed: { at: 1000, device: "phone" } } : p)) };
    put(dir, { v: 1, data: { ...next, mac: mac(next) } }, "person.json"); put(dir, { v: 1, data: next.seq }, "seq.json");
  };
  const add = (x, more) => x.add({ thread: "t0123456789", title: "T", scope: "host", to: [], n: 1, text: "words", ...more }, by).post;
  let x = up(); const all = add(x), one = add(x, { to: ["tests"], for: [id("a")], n: 2 }), other = add(x, { to: ["docs"], for: [id("b")], n: 3 });
  let why = ""; try { older(); } catch (e) { why = e.message; }
  ok(why === "", "with a post for one agent there, the released host reads the person's posts as theirs", why);
  older(all.id, { text: "other words" });
  x = up();
  ok(!x.trouble() && x.holds(x.get(all.id)) && x.get(all.id).text === "other words" && x.get(one.id).for?.join() === id("a") && x.get(other.id).for?.join() === id("b"), "…changes another there, and up again each is for whom it was", [x.trouble(), x.all()]);
  older(one.id, { to: ["relay"] });
  x = up();
  ok(!x.holds(x.get(one.id)) && !x.get(one.id).for && x.holds(x.get(all.id)) && x.get(other.id).for?.join() === id("b"), "one given to another there is for nobody till the person keeps it, and the others stand", [x.trouble(), x.get(one.id)]);
  ok(x.keep(one.id, by, false, [id("c")]).ok && up().get(one.id).for?.join() === id("c") && !up().trouble(), "…then for whom that name is now", up().get(one.id));
  const f = file(), was = JSON.stringify({ v: 1, data: f });
  put(dir, { v: 1, data: { ...f, posts: f.posts.map((p) => (p.id === other.id ? { ...p, for: [id("d")] } : p)) } }, "person.json");
  x = up();
  ok(!x.holds(x.get(other.id)) && !x.get(other.id).for && x.holds(x.get(all.id)), "whom it's for changed on the disk: it's for nobody", x.get(other.id));
  // (its code from another post is no better)
  put(dir, { v: 1, data: { ...f, posts: f.posts.map((p) => (p.id === other.id ? { ...p, for: [id("c")], forMac: f.posts.find((y) => y.id === one.id).forMac } : p)) } }, "person.json");
  ok(!up().holds(up().get(other.id)), "…nor with another post's code");
  writeFileSync(join(dir, "person.json"), was); ok(!up().trouble(), "…and as it was, it stands");
}
{ // ================= whom a post in a group's thread is told to
  const sent = [], asked = [], messages = { hostCalled: (h) => h, whichAway: () => undefined, calledAway: async () => undefined, seekAway: async (_c, h, tag) => { asked.push([h, tag]); }, sendOne: async (_c, name, _t, as) => { sent.push([name, as.tag]); return { is: "sent", say: "" }; }, meant: () => undefined, meantAway: (_c, h, tag) => (h === "tests" && (tag === undefined || tag === Q) ? "tests@big" : undefined), handleOf: () => "docs", agentsNamed: () => [], waits: () => undefined, brought: () => undefined, namesOf: () => [], directory: () => [] };
  const T = openTell({ dir: start("k"), board: () => ({ touched() {} }), messages: () => messages, scopesOf: () => new Set(), known: () => true, became: () => null, place: "lite", id: FAR });
  const p = (n) => ({ id: `p000000000${n}`, n: 1, at: 1, by: { conversation: id("a"), handle: "docs" }, kind: "note", text: "@tests please look" }), t = (scope, x) => ({ id: "t0123456789", title: "T", scope, posts: [x] });
  const say = await T.post(t(`group:${P}`, p(1)), p(1), id("a")); await T.post(t(`group:${Q}`, p(2)), p(2), id("a")); await T.post(t("host", p(3)), p(3), id("a")); await T.post(t(`group:${P}`, p(4)), p(4), id("a"), ["tests@big"]);
  ok(/No agent you can write to is called @tests/.test(say) && JSON.stringify(sent) === JSON.stringify([["tests@big", Q], ["tests@big", undefined], ["tests@big", P]]), "one on another host is meant only where it's in the thread's group, and the message says the group", [say, sent]);
  ok(asked.length > 0 && asked.every(([h, tag]) => h === "tests" && tag === P), "…and where it isn't known, the other hosts are asked for one in that group only", asked);
  // (one here, that left the group; its thread is off the board by then)
  const E = "e".repeat(16); let its = new Set([`group:${P}`]);
  const T2 = openTell({ dir: start("k2"), board: () => ({ touched() {}, called: (x) => x, get: () => undefined }), messages: () => ({ ...messages, meant: (_c, h) => (h === "tests" ? E : undefined), sendOne: async () => ({ is: "sent", say: "" }) }), scopesOf: () => its, known: () => true, became: () => "dropped", place: "lite", id: FAR });
  await T2.post(t(`group:${P}`, p(5)), p(5), id("a")); const why = () => T2.seen(t(`group:${P}`, p(5))).posts[p(5).id][0].why, in1 = why(); its = new Set();
  ok(/its turn ended/.test(in1) && /left the group/.test(why()), "why it wasn't given is known by the post's own group, also once its thread is gone", [in1, why()]);
}
{ // ================= a restart, while a post is told to two here
  const A = id("a"), B = id("b"), C = id("c"), GRP = `group:${P}`, p = (n) => ({ id: `p000000001${n}`, n, at: 1, by: { conversation: A, handle: "docs" }, kind: "note", text: "Please look." }), t = (x) => ({ id: "t0000000010", title: "T", scope: GRP, posts: [x] });
  // (what each conversation's log says of its message; a sending that never answers: the host ends then)
  const fate = new Map(), sent = [], names = { tests: B, relay: C }, never = new Set();
  const up = (dir, x) => openTell({ dir, board: () => ({ touched() {}, called: (n) => n, get: () => t(x) }), scopesOf: () => new Set([GRP]), known: () => true, became: (c) => fate.get(c) ?? null, place: "lite", id: FAR,
    messages: () => ({ meant: (_c, h) => names[h], meantAway: () => undefined, whichAway: () => undefined, calledAway: async () => undefined, seekAway: async () => {}, hostCalled: () => undefined, handleOf: () => "docs", agentsNamed: () => [], waits: () => undefined, brought: () => undefined, namesOf: () => [], directory: () => [{ conversation: B, handle: "tests" }, { conversation: C, handle: "relay" }],
      sendOne: async (_c, name) => { sent.push(name); fate.set(names[name], "queued"); return never.has(name) ? new Promise(() => {}) : { is: "sent", say: "" }; } }) });
  for (const [n, stuck, how] of [[1, "relay", "the other one is on its way"], [2, "tests", "its own answer hadn't come"]]) {
    fate.clear(); sent.length = 0; never.clear(); never.add(stuck);
    const x = p(n), dir = start(`stop-${n}`); void up(dir, x).post(t(x), x, A, ["tests", "relay"]); await new Promise((r) => setTimeout(r, 20));
    // (the person stops the first; the host ends, and comes back: the author posts the same again, before the board goes on)
    fate.set(B, "stopped"); never.clear(); const T = up(dir, x); await T.post(t(x), x, A, ["tests", "relay"]); await T.resume(); const s = T.seen(t(x)).posts[x.id];
    ok(sent.filter((y) => y === "tests").length === 1 && sent.includes("relay") && s[0].is === "no" && /the person stopped/.test(s[0].why) && s[1].is === "going", `the person stopped one that a post was told to, while ${how}, and the host starts again: it isn't told once more, the other is`, [sent, s]);
  }
  const x = p(3), dir = start("unsure"); fate.clear(); await up(dir, x).post(t(x), x, A, ["tests"]); fate.set(B, "unsure");
  const T = up(dir, x); await T.resume(); const s = T.seen(t(x)), one = s.agents.find((y) => y.handle === "tests");
  ok(one.left === 1 && one.is !== "read" && !T.gets(B, x) && s.posts[x.id][0].is === "no" && /isn't known/.test(s.posts[x.id][0].why), "one of which it isn't known whether its agent had it, after a restart: it isn't read, and the post is there as news", s);
  fate.set(B, "had"); ok(T.seen(t(x)).agents.find((y) => y.handle === "tests").is === "read", "…and one its agent had is read");
}
done();
