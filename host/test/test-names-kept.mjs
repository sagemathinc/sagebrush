// What's kept of agents' messages goes by the conversation, not by its name: what an earlier host counted and delivered (it
// went by names) still counts after an update; what waits, here or for another host, reaches its agent under a new name; and
// a retry after a rename is the same message. The person's posts for an agent follow its name, for a host from before too.
//   bun host/test/test-names-kept.mjs
//   OLD=<that version's host/src/messages/messages.ts> bun host/test/test-names-kept.mjs   (its files written by itself)
// ci: checks.1 order=105 runner=bun
import "../../web/own-home.mjs";
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openPerson } from "../src/board/person.ts";
import { openBoard } from "../src/board/store.ts";
import { openTell } from "../src/board/tell.ts";
import { openMessages } from "../src/messages/messages.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("names-kept");
const home = tempHome(), OLD = process.env.OLD ? await import(process.env.OLD) : null, FAR = "a".repeat(26), HOME = "b".repeat(26), P = "one", Q = "two";
const id = (c) => c.repeat(16), hash = (s) => createHash("sha256").update(s).digest("hex"), norm = (t) => t.toLowerCase().replace(/[0-9]+/g, "#").replace(/\s+/g, " ").trim();
let clock = 1_900_000_000_000;
const now = () => clock, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A host's conversations, with what each was given; they stay as it starts again as another version. */
function conversations(letters = "abcdef") {
  const titles = new Map([...letters].map((c) => [id(c), `T ${c}`])), sent = [];
  const host = { ids: () => [...titles.keys()], get: (c) => (titles.has(c) ? { meta: { title: titles.get(c), created: 1 } } : null), titleOf: (c) => titles.get(c) ?? "", exists: (c) => titles.has(c), paused: null,
    send: (c, m) => { if (sent.some((x) => x.c === c && x.id === m.id)) return "duplicate"; sent.push({ c, at: clock, ...m }); return "started"; }, messageState: (c, m) => { const x = sent.find((y) => y.c === c && y.id === m); return x ? { state: "started", at: x.at } : null; }, became: (c, m) => (sent.some((x) => x.c === c && x.id === m) ? "had" : null) };
  return { host, sent, titles, texts: (c) => sent.filter((x) => x.c === id(c)).map((x) => x.text) };
}
const word = (link) => ({ link, text: "the person's words" });
const open = (dir, chats, more = {}, as = openMessages) => { mkdirSync(join(home, dir), { recursive: true }); const M = as({ dir: join(home, dir), chats: chats.host, now, retryMs: 3_600_000, word, ...more }); return { M, set: (c, handle, ...tags) => { const r = M.setAgent(id(c), { ...(handle === undefined ? {} : { handle }), tags }); return r.ok ? "ok" : r.why; }, send: (c, to, text, w) => M.send(id(c), to, text, undefined, w) }; };
const put = (dir, f, v, data) => { mkdirSync(join(home, dir), { recursive: true }); writeFileSync(join(home, dir, f), JSON.stringify({ v, data })); };
const others = (more = {}) => ({ place: "lite", list: () => [{ id: FAR, name: "Far", connected: true }], call: async () => ({ closed: {} }), secret: () => new Uint8Array(32), ...more });

// ================= an update from a host that went by names
/** What that host leaves: a is @tests and c is @docs, both in one group, and c sent these to @tests. */
async function before(dir, chats, texts, { held, far } = {}) {
  if (OLD) {
    const h = open(dir, chats, { others: others(far ? { call: far } : {}) }, OLD.openMessages); h.set("a", "tests", P); h.set("c", "docs", P);
    if (held) h.M.setPaused(true);
    for (const t of texts) await h.send("c", far ? "relay@far" : "tests", t, held);
    h.M.stop(); return;
  }
  const key = (t) => hash(`docs\0${far ? `relay@${FAR}` : "tests"}\0${t}`), pair = `docs>${far ? `relay@${FAR}` : "tests"}`, l = texts.map((text, i) => ({ id: `am-${i}`, text }));
  if (!held && !far) for (const m of l) chats.host.send(id("a"), { ...m, from: "docs" });
  put(dir, "agents.json", 1, { agents: { [id("a")]: { handle: "tests", tags: [P] }, [id("c")]: { handle: "docs", tags: [P] } }, paused: !!held, retired: [], held: held ? l.map((m) => ({ ...m, from: "docs", to: "tests", at: clock, fromConversation: id("c"), toConversation: id("a"), word: held, sent: key(`${m.text}\0${held.join("\0")}`) })) : [], ...(far ? { away: { [FAR]: [{ handle: "relay", tags: [P] }] } } : {}) });
  put(dir, "rates.json", 2, { recent: { [pair]: l.map((m) => hash(norm(m.text))) }, sentAt: { docs: l.map(() => clock), [pair]: l.map(() => clock) }, sends: held ? {} : Object.fromEntries(l.map((m) => [key(m.text), { id: m.id, ...(far ? {} : { to: id("a") }), at: clock, state: "delivered", n: 0 }])), alerted: {} });
}
{
  const c = conversations(); await before("up-1", c, ["the same words"]); clock += 1000;
  let h = open("up-1", c); const r = await h.send("c", "tests", "the same words");
  ok(/already: the same message isn't sent twice/.test(r) && c.texts("a").length === 1, "sent just before an update, and the same again right after it: it goes once", [r, c.sent]);
  h.set("a", "checks", P); h.set("c", "writer", P); const r2 = await h.send("c", "checks", "the same words");
  ok(/isn't sent twice/.test(r2) && c.texts("a").length === 1, "…also where both have other names by then", r2);
  clock += 30_000; ok(/^Delivered to @checks\.$/.test(await h.send("c", "checks", "the same words")), "…and after a while it's a new one, as ever"); h.M.stop();
}
{
  const c = conversations(), w = ["sb:1"]; await before("up-2", c, ["with the person's words"], { held: w }); clock += 1000;
  const h = open("up-2", c), r = await h.send("c", "tests", "with the person's words", w); h.M.setPaused(false); const r2 = await h.send("c", "tests", "with the person's words", w);
  ok(/already held/.test(r) && /isn't sent twice/.test(r2) && c.texts("a").length === 1, "one that waited, with the person's words, through an update: known while it waits, and as it has gone", [r, r2, c.sent]); h.M.stop();
}
{
  const c = conversations(); await before("up-3", c, ["any news?", "any news?"]); clock += 60_000;
  let h = open("up-3", c); const r = await h.send("c", "tests", "any news?");
  ok(/3 times in a row/.test(r) && c.texts("a").length === 2, "two alike before an update: the third after it is refused", [r, c.texts("a")]); h.M.stop();
  const kept = JSON.parse(readFileSync(join(home, "up-3/rates.json"), "utf8")).data;
  ok(Object.keys(kept.recent).join() === `${id("c")}>${id("a")}` && kept.sentAt[id("c")]?.length === 2 && !kept.sentAt.docs, "…what was counted under names is under the conversations, once", kept);
  h = open("up-3", c); h.set("a", "checks", P); ok(/3 times in a row/.test(await h.send("c", "checks", "any news?")), "…after another start and a new name too"); h.M.stop();
}
{ // (forty in a minute, as a setting, most before and the rest after)
  const c = conversations(); await before("up-4", c, Array.from({ length: 29 }, (_, i) => `words ${"abcdefghijklmnopqrstuvwxyzABC"[i]}${i % 2 ? "x" : ""}${i}q`.repeat(1 + i))); clock += 1000;
  const h = open("up-4", c, { inMinute: { toOne: 40, inAll: 120 } }), more = []; for (let i = 0; i < 11; i++) more.push(await h.send("c", "tests", `then ${"abcdefghijk"[i]}`)); const two = await h.send("c", "tests", "one too many");
  ok(more.every((x) => /^Delivered/.test(x)) && /^Held: more than 40 messages to @tests in a minute, so it waits its turn/.test(two), "the limits go on through an update", [more, two]); h.M.stop();
}

// ================= another host's agent
/** Two hosts: here, with writer (b) in both groups; there. */
function two(name, more = {}) {
  const T = conversations(), H = conversations(), there = open(`${name}-there`, T, { others: others() }), link = async (_to, verb, p) => (verb === "peer.agents" ? { result: there.M.sharing(HOME, p) } : verb === "peer.message" ? { result: there.M.receive(HOME, p) } : { result: { states: p.messages.map((m) => there.M.became(HOME, m)) } });
  const here = open(`${name}-here`, H, { others: others({ call: link }), ...more }); here.set("b", "writer", P, Q);
  return { T, H, there, here, link, settle: async () => { for (let i = 0; i < 300 && here.M.held().length; i++) await sleep(5); }, stop() { here.M.stop(); there.M.stop(); } };
}
{
  const w = two("moved"); w.there.set("a", "tests", P); await w.here.M.reachableAway(id("b"));
  w.here.M.setPaused(true); const r = await w.here.send("b", "tests@far", "for you, whatever you're called"); w.there.set("a", "checks", P); clock += 20_000; w.here.M.setPaused(false); await w.settle();
  ok(/^Held/.test(r) && w.T.texts("a").join() === "for you, whatever you're called" && !w.here.M.held().length, "one that waits for an agent on another host, renamed there meanwhile: it gets it, once", [r, w.T.sent, w.here.M.held()]);
  const again = await w.here.send("b", "checks@far", "for you, whatever you're called");
  ok(/isn't sent twice/.test(again) && w.T.sent.length === 1, "…and the same again, by its new name: that one", again);
  // (it's gone from the group: nobody else gets it)
  clock += 60_000; w.here.M.setPaused(true); await w.here.send("b", "checks@far", "too late for you"); w.there.set("a", "gone", "elsewhere"); w.there.set("d", "checks", Q); clock += 20_000; w.here.M.setPaused(false); await w.settle();
  ok(w.T.sent.length === 1 && !w.here.M.held().length, "one for an agent that shares no tag any more, whose name another has: neither gets it", w.T.sent); w.stop();
}
// (…also one that was removed there; and where this host's list of a moment ago still says that the old one has the name)
for (const [how, gone, wait] of [["removed", (w) => { w.there.M.forget(id("a")); w.T.titles.delete(id("a")); }, 20_000], ["gone from the group, as this host's list doesn't say yet", (w) => w.there.set("a", "gone", "elsewhere"), 0]]) {
  const w = two(`taken-${wait}`); w.there.set("a", "tests", P); await w.here.M.reachableAway(id("b")); w.here.M.setPaused(true);
  const r = await w.here.send("b", "tests@far", "for the first one only"); gone(w); const took = w.there.set("d", "tests", Q); clock += wait; w.here.M.setPaused(false); await w.settle();
  ok(/^Held/.test(r) && took === "ok" && !w.T.sent.length && !w.here.M.held().length, `one for an agent that's ${how}, and another there has its name by now: it isn't given to that one, and doesn't wait on`, [r, took, w.T.sent, w.here.M.held()]); w.stop();
}
{
  const w = two("retry"); w.there.set("a", "tests", P); const r = await w.here.send("b", "tests@far", "please look"); w.there.set("a", "checks", P);
  const r2 = await w.here.send("b", "checks@far", "please look");
  ok(/^Delivered/.test(r) && /isn't sent twice/.test(r2) && w.T.sent.length === 1, "delivered on another host, its agent renamed, and the same sent again by the new name: once", [r, r2, w.T.sent]);
  w.there.set("d", "tests", Q); clock += 12_000; await w.here.M.reachableAway(id("b"));
  const r3 = await w.here.send("b", "tests@far", "please look");
  ok(/^Delivered to @tests@far\.$/.test(r3) && w.T.texts("d").join() === "please look", "…another agent with the old name, sent the same words: it gets them, and it's not said that it had", [r3, w.T.sent]); w.stop();
}
{ // (an update, of a host that didn't know which agent there it is)
  const T = conversations(), there = open("far-there", T, { others: others() }); there.set("a", "relay", P);
  const link = async (_to, verb, p) => (verb === "peer.agents" ? { result: there.M.sharing(HOME, p) } : verb === "peer.message" ? { result: there.M.receive(HOME, p) } : { result: { states: p.messages.map((m) => there.M.became(HOME, m)) } }), c = conversations();
  await before("far-here", c, ["any news?", "any news?"], { far: link }); const n = OLD ? 2 : 0; clock += 1000;
  const h = open("far-here", c, { others: others({ call: link }) }), r = await h.send("c", "relay@far", "any news?"); clock += 30_000; const r2 = await h.send("c", "relay@far", "any news?");
  ok(/isn't sent twice/.test(r) && /3 times in a row/.test(r2) && T.sent.length === n, "to another host's agent before an update: a retry after it goes once, and a third alike is refused", [r, r2, T.sent]);
  clock += 60_000; ok(/3 times in a row/.test(await h.send("c", "relay@far", "any news?")), "…still, a while later"); h.M.stop(); there.M.stop();
}

// ================= a post on the board, told to another host's agent as a message
{
  const w = two("told"), M = w.here.M, p = (n) => ({ id: `p000000000${n}`, n, at: clock, by: { conversation: id("b"), handle: "writer" }, kind: "note", text: "Please look at the reef." }), t = (x) => ({ id: "t0123456789", title: "T", scope: `group:${P}`, posts: [x] });
  const tell = (over = {}) => openTell({ dir: join(home, "told-here"), board: () => ({ touched() {}, called: (x) => x, get: () => t(p(2)) }), messages: () => ({ ...M, ...over }), scopesOf: () => new Set([`group:${P}`]), known: () => true, became: () => null, place: "lite", id: HOME, now });
  w.there.set("a", "tests", P); let T = tell(); const one = p(1), r = await T.post(t(one), one, id("b"), ["tests"]);
  w.there.set("a", "checks", P); clock += 30_000; T = tell(); const r2 = await T.post(t(one), one, id("b"), ["checks@far"]), r3 = await T.post(t(one), one, id("b"), ["checks"]);
  ok(/^ @tests@far got it/.test(r) && w.T.texts("a").length === 1 && [r2, r3].every((x) => /^ @checks@far got it/.test(x)), "told once, its agent renamed there, and the same post for it by the new name: not told again", [r, r2, r3, w.T.sent]);
  ok(M.waits(w.T.sent[0].id) === undefined && w.there.M.namesOf(id("a")).join() === "checks,tests", "…and the agent's host still knows the names it was told by", w.there.M.namesOf(id("a")));
  // (written down, and the host stops before it goes)
  clock += 60_000; const two1 = p(2); void tell({ sendOne: () => new Promise(() => {}) }).post(t(two1), two1, id("b"), ["checks@far", "checks"]); await sleep(50);
  w.there.set("a", "third", P); w.there.set("d", "checks", Q); clock += 30_000; await tell().resume();
  ok(w.T.texts("a").filter((x) => x.includes(two1.id)).length === 1 && !w.T.texts("d").length, "one on its way as this host stopped, its agent renamed there meanwhile: it gets it as this host is back, and another with the old name doesn't", w.T.sent);
  // (…and one that isn't in reach any more, while another has its name: a post for the whole computer, by an author in both groups)
  for (const [n, on] of [[3, true], [4, false]]) {
    const x = p(n), its = { ...t(x), scope: "host" }, name = `reef-${n}`; w.there.set("a", name, P); w.there.set("d", `other-${n}`, Q); clock += 30_000;
    const go = (over) => openTell({ dir: join(home, "told-here"), board: () => ({ touched() {}, called: (y) => y, get: () => its }), messages: () => ({ ...M, ...over }), scopesOf: () => new Set(["host"]), known: () => true, became: () => null, place: "lite", id: HOME, now });
    void go({ sendOne: () => new Promise(() => {}) }).post(its, x, id("b"), [name]); await sleep(50);
    // (on: this host hears of it before the post goes on; else only as it goes)
    w.there.set("a", `gone-${n}`, "elsewhere"); const took = w.there.set("d", name, Q); if (on) clock += 30_000; const T3 = go({}); await T3.resume(); const how = T3.seen(its).posts[x.id][0];
    for (let i = 0; i < 300 && M.held().length; i++) await sleep(5);
    ok(took === "ok" && ![...w.T.texts("a"), ...w.T.texts("d")].some((y) => y.includes(x.id)) && !M.held().length && (!on || how.is === "no" && /another agent on far is called @reef-3 now/.test(how.why)), `one on its way as this host stopped, its agent out of reach since and another with its name${on ? "" : ", which this host doesn't know yet"}: neither gets it${on ? ", and that's said" : ""}`, [took, how, w.T.sent.slice(-2)]);
  }
  w.stop();
}

// (the same update, and by then another agent there has the name: one delivered, one that waits)
for (const held of [false, true]) {
  const T = conversations(), there = open(`took-${held}-there`, T, { others: others() }); there.set("a", "relay", P);
  const link = async (_to, verb, p) => (verb === "peer.agents" ? { result: there.M.sharing(HOME, p) } : verb === "peer.message" ? { result: there.M.receive(HOME, p) } : { result: { states: p.messages.map((m) => there.M.became(HOME, m)) } }), c = conversations(), said = [], dir = `took-${held}`, text = "Please check.";
  if (held) { const wait = (i, t) => ({ id: `am-w${i}`, from: "docs", to: "relay", text: t, at: clock, fromConversation: id("c"), toConversation: "", host: FAR, place: "far" }); put(dir, "agents.json", 1, { agents: { [id("c")]: { handle: "docs", tags: [P, Q] } }, paused: true, retired: [], held: [], heldAway: [wait(1, text), wait(2, "and this")], away: { [FAR]: [{ handle: "relay", tags: [P] }] } }); }
  else await before(dir, c, [text], { far: link });
  const h = open(dir, c, { others: others({ call: link }), alert: (_c, t) => { said.push(t); } }); h.set("c", "docs", P, Q);
  there.set("a", "checks", P); const took = there.set("d", "relay", Q); clock += 12_000; await h.M.reachableAway(id("c"));
  if (held) {
    const r = await h.send("c", "relay@far", text); h.M.setPaused(false); for (let i = 0; i < 300 && h.M.held().length; i++) await sleep(5);
    ok(took === "ok" && T.texts("d").join() === text && !T.texts("a").length && !h.M.held().length && said.length === 2 && said.every((x) => /wasn't delivered: another agent had the name @relay there before/.test(x)), "one that waits since before the update, for a name that another agent there has by now: not given to that one, and its sender is told; the same words sent anew go to it", [took, r, T.sent, said]);
  } else {
    const r = await h.send("c", "relay@far", text);
    ok(took === "ok" && /^Delivered to @relay@far\.$/.test(r) && T.texts("d").join() === text, "delivered before the update, and the same words now for another agent that has the name: it gets them, and isn't said to have had them", [took, r, T.sent]);
  }
  h.M.stop(); there.M.stop();
}
{ // (…and where nobody else had it, what waits goes, in its order, also to a new name)
  const T = conversations(), there = open("wait-there", T, { others: others() }); there.set("a", "relay", P); const c = conversations(), wait = (i, t) => ({ id: `am-w${i}`, from: "docs", to: "relay", text: t, at: clock, fromConversation: id("c"), toConversation: "", host: FAR, place: "far" });
  put("wait", "agents.json", 1, { agents: { [id("c")]: { handle: "docs", tags: [P] } }, paused: true, retired: [], held: [], heldAway: [wait(1, "one"), wait(2, "two")], away: { [FAR]: [{ handle: "relay", tags: [P] }] } });
  const link = async (_to, verb, p) => { if (verb === "peer.message") { const r = there.M.receive(HOME, p); if (p.text === "one") there.set("a", "checks", P); return { result: r }; } return verb === "peer.agents" ? { result: there.M.sharing(HOME, p) } : { result: { states: p.messages.map((m) => there.M.became(HOME, m)) } }; };
  const h = open("wait", c, { others: others({ call: link }) }); h.M.setPaused(false); for (let i = 0; i < 300 && h.M.held().length; i++) await sleep(5);
  ok(T.texts("a").join() === "one,two" && !h.M.held().length, "two that wait since before the update, their agent renamed after the first: it gets both, in their order", [T.sent, h.M.held()]); h.M.stop(); there.M.stop();
}

// ================= one that waits here, for a chat without a title
{
  const c = conversations(); c.titles.set(id("e"), ""); const h = open("plain", c); h.M.named(id("e")); h.set("e", undefined, P); h.set("a", "docs", P); const was = h.M.handleOf(id("e"));
  h.M.setPaused(true); const r = await h.send("a", was, "hello there"); c.titles.set(id("e"), "Paper figures"); h.M.named(id("e")); const back = h.M.setPaused(false);
  ok(/^agent-\d+$/.test(was) && /^Held/.test(r) && back.delivered === 1 && back.discarded === 0 && c.texts("e").join() === "hello there", "written to before it had a title, and titled while that waits: it gets it", [was, r, back, h.M.handleOf(id("e"))]);
  ok(h.M.handleOf(id("e")) === was, "…and keeps the name it was written to by", h.M.handleOf(id("e"))); h.M.stop();
}
{ // (as a host left it that changed the name and not what waited)
  const c = conversations(); put("stale", "agents.json", 1, { agents: { [id("a")]: { handle: "docs", tags: [P] }, [id("e")]: { handle: "paper-figures", tags: [P], auto: "title" } }, paused: true, retired: [], held: [{ id: "am-1", from: "docs", to: "agent-1", text: "hello there", at: clock, fromConversation: id("a"), toConversation: id("e") }] });
  const h = open("stale", c), r = h.M.setPaused(false); ok(r.delivered === 1 && c.texts("e").length === 1, "…also where only the name it waits under is an old one", r); h.M.stop();
}

// ================= whom the person's posts are for
{
  mkdirSync(join(home, "board-old"));
  const names = new Map([["a", "tests"], ["b", "docs"], ["c", "relay"]].map(([c, h]) => [id(c), h])), D = { device: "phone" }, dir = join(home, "board"), macKey = new Uint8Array(32).fill(3); mkdirSync(dir);
  const up = () => { const person = openPerson({ dir, seqFile: join(home, "seq.json"), macKey, host: "h1", place: "here", now }); return openBoard({ dir, macKey, person, now, agentsNamed: (h) => [...names].flatMap(([c, x]) => (x === h ? [c] : [])), whoseWas: () => undefined, nameOf: (c) => names.get(c) }); };
  let b = up(); const p = b.personPost({ title: "T", text: "Mind the reef.", to: ["tests"] }, D).post, reader = (c) => ({ scopes: new Set(["host"]), handle: names.get(id(c)), conversation: id(c) }), now1 = () => b.person.get(p.id);
  names.set(id("a"), "checks"); b.follow?.();
  ok(now1().to.join() === "checks" && now1().for.join() === id("a") && now1().version === 1 && b.isFor(now1(), reader("a")), "its agent renamed: the post is for it by its new name, and no other version", now1());
  const e = b.personChange(p.id, { to: ["checks", "docs"] }, D), at = (x) => x.ok && [x.post.to.join(), x.post.for.join()].join(" ");
  ok(at(e) === `checks,docs ${id("a")},${id("b")}`, "one more is added: both have it", e);
  names.set(id("b"), "docs-2"); b.follow?.(); const e2 = b.personChange(p.id, { to: ["tests", "docs", "relay"] }, D);
  ok(at(e2) === `checks,docs-2,relay ${id("a")},${id("b")},${id("c")}`, "…also from a page that shows the names they had as it was opened", e2);
  // (another takes the name it had, while a page still shows that)
  names.set(id("d"), "tests"); const e3 = b.personChange(p.id, { to: ["tests", "docs-2", "relay"] }, D), still = now1().for.join(), e4 = b.personChange(p.id, { to: ["checks", "docs-2", "relay", "tests"] }, D), e5 = b.personChange(p.id, { to: ["tests", "docs-2", "relay"] }, D);
  ok(!e3.ok && /@tests is another agent's name now.*@checks/.test(e3.why) && still === [id("a"), id("b"), id("c")].join(), "…but where another has that name by now: refused, with the name its agent has, and nothing changed", [e3, still]);
  ok(at(e4) === `checks,docs-2,relay,tests ${id("a")},${id("b")},${id("c")},${id("d")}` && at(e5) === `tests,docs-2,relay ${id("d")},${id("b")},${id("c")}`, "…the other one can be added by a list that has both, and then be the only one of the two", [e4, e5]);
  names.delete(id("d")); b.personChange(p.id, { to: ["checks", "docs-2", "relay"] }, D);
  // (a post from before it was written down whose the names are)
  const old = openPerson({ dir: join(home, "board-old"), seqFile: join(home, "seq-old.json"), macKey, host: "h1", place: "here", now }), names2 = new Map([[id("a"), "tests"], [id("c"), "relay"]]), was2 = { tests: id("a"), relay: id("c") };
  const b2 = openBoard({ dir: join(home, "board-old"), macKey, person: old, now, agentsNamed: (h) => [...names2].flatMap(([c, x]) => (x === h ? [c] : [])), whoseWas: (h) => was2[h], nameOf: (c) => names2.get(c) });
  const made = old.add({ thread: "t0000000001", title: "T", scope: "host", to: ["tests"], n: 1, text: "Mind the reef." }, D).post, edit = (...to) => b2.personChange(made.id, { to }, D);
  names2.set(id("a"), "checks"); names2.set(id("d"), "tests"); const o1 = edit("tests", "relay"), kept1 = old.get(made.id).to.join(); names2.delete(id("d")); const o2 = edit("tests", "relay");
  ok(!made.for && !o1.ok && /another agent's name now.*@checks/.test(o1.why) && kept1 === "tests", "a post from before the update, its agent renamed and another with that name, and one more is added: refused, nothing changed", [o1, kept1]);
  ok(at(o2) === `checks,relay ${id("a")},${id("c")}`, "…and where no other has it, it's for the one it was for, and the one more", o2);
  const no = b.personChange(p.id, { to: ["checks", "nobody"] }, D); ok(!no.ok && /no agent @nobody/.test(no.why) && now1().to.length === 3, "a name nobody has or had: refused, nothing changed", no);
  // (a host from before goes by the names in the file, under a code over them)
  const f = JSON.parse(readFileSync(join(dir, "person.json"), "utf8")).data, at1 = (m) => (m ? [m.at, m.device] : null);
  const mac = createHmac("sha256", Buffer.from(macKey)).update(JSON.stringify(["board posts by the person, v1", f.host, f.place, f.moved ?? 0, f.seq, f.posts.map((x) => [x.id, x.thread, x.title, x.scope, x.to, x.n, x.at, x.device, x.text, x.until ?? null, x.version, at1(x.changed), x.ended ? [...at1(x.ended), x.ended.how] : null, x.doubt === true])])).digest("hex");
  ok(f.mac === mac && f.posts[0].to.join() === "checks,docs-2,relay", "a host from before that comes next finds each by the name it has now", f.posts[0]);
  b = up(); ok(b.person.holds(now1()) && now1().to.join() === "checks,docs-2,relay" && !b.person.trouble(), "…and after another start it stands", b.person.trouble());
}
// (…and another has that name: after a restart, where its agent is gone, and for a post in doubt that the person keeps)
{
  const D = { device: "phone" }, macKey = new Uint8Array(32).fill(3); let k = 0;
  const run = (f, old = false) => {
    const root = join(home, `took-post-${++k}`), dir = join(root, "b"), seqFile = join(root, "s.json"), names = new Map([[id("a"), "tests"], [id("b"), "docs"]]); mkdirSync(dir, { recursive: true });
    let b; const up = (host = "h1") => { const person = openPerson({ dir, seqFile, macKey, host, place: "here", now }); b = openBoard({ dir, macKey, person, now, agentsNamed: (h) => [...names].flatMap(([c, x]) => (x === h ? [c] : [])), whoseWas: (h) => (old && h === "tests" ? id("a") : undefined), nameOf: (c) => names.get(c) }); b.follow(); }; up();
    const p = old ? b.person.add({ thread: "t0000000001", title: "T", scope: "host", to: ["tests"], n: 1, text: "Mind the reef." }, D).post : b.personPost({ title: "T", text: "Mind the reef.", to: ["tests"] }, D).post;
    const r = f({ names, up, follow: () => b.follow(), edit: (...to) => b.personChange(p.id, { to, text: "Mind it." }, D), keep: () => b.personKeep(p.id, D) }), q = b.person.get(p.id);
    return { r, to: q.to.join(), its: q.for?.join(), text: q.text, doubt: !!q.doubt };
  };
  const re = run((w) => { w.names.set(id("a"), "checks"); w.follow(); w.names.set(id("b"), "tests"); w.up(); return w.edit("tests"); });
  ok(!re.r.ok && /is called @checks/.test(re.r.why) && re.to === "checks" && re.its === id("a") && re.text === "Mind the reef.", "a page from before the rename, and the host has started again since: refused all the same", re);
  const re2 = run((w) => { w.names.set(id("a"), "checks"); w.follow(); w.up(); return w.edit("tests", "docs"); });
  ok(re2.r.ok && re2.to === "checks,docs" && re2.its === `${id("a")},${id("b")}`, "…and where no other has the name, it's still its agent's, after that start too", re2);
  const gone = run((w) => { w.names.delete(id("a")); w.follow(); w.names.set(id("b"), "tests"); return w.edit("tests"); });
  ok(!gone.r.ok && /is gone\. Withdraw this post/.test(gone.r.why) && gone.its === id("a") && gone.text === "Mind the reef.", "its agent was removed, and another has the name: refused in words, and it isn't that one's", gone);
  // (the host's folder was copied from elsewhere: it can't vouch for the post)
  const doubt = (took) => run((w) => { w.names.set(id("a"), "checks"); if (took) w.names.set(id("b"), "tests"); w.up("h2"); return w.keep(); }, true), d1 = doubt(true), d2 = doubt(false);
  ok(!d1.r.ok && /is called @checks\. Withdraw this post/.test(d1.r.why) && d1.doubt && !d1.its, "a post in doubt from before the update, whose agent's name another has: it can't be kept for that one", d1);
  ok(d2.r.ok && !d2.doubt && d2.its === id("a") && d2.to === "checks" && d2.r.post.to.join() === "checks", "…and where nobody else has it, it's kept for its own agent, by its new name", d2);
}
done();
