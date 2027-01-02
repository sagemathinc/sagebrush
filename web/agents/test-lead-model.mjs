// ci: web-sync.1 order=66 runner=bun
// What the page with the coordinator in front says of a project's agents (lead/model.ts): stuck, working, finished, or on a
// computer that isn't connected; who is first; what waits for the person.
//   bun web/agents/test-lead-model.mjs
import { countWords, counts, firstPart, found, mayLead, rowsOf, waitsIn } from "./lead/model.ts";

let bad = 0, n = 0;
const ok = (yes, what, got) => { n++; if (!yes) { bad++; console.log(`FAIL ${what}${got === undefined ? "" : `: ${JSON.stringify(got)}`}`); } };
const P = "pj-aaaaaaaaaaaaaaaa", Q = "pj-bbbbbbbbbbbbbbbb", all = new Set([P, Q]), soon = Date.now() + 3_600_000;
const chat = (id, more = {}) => ({ id, title: `Chat ${id}`, handle: `agent-${id}`, tags: [P], updated: 1000, created: 1, running: false, waiting: false, questions: [], ...more });
const ask = (at, text = "Which one?") => ({ waiting: true, questions: [{ id: `q${at}`, text, at }] });
const on = { id: "h1", name: "lite", state: "on", chats: [
  chat("lead", ask(5)), chat("asks", ask(900)), chat("asked-first", ask(100, "From which zero?")), chat("runs", { running: true, updated: 2000 }), chat("rests", { updated: 3000 }), chat("rests-later", { updated: 4000, handle: undefined }),
  chat("broke", { stopped: { kind: "limit", at: 500 } }), chat("goes-on", { stopped: { kind: "overloaded", at: 600, again: soon } }), chat("twice", { stopped: { kind: "filter", at: 700, again: soon, twice: true } }), chat("mine", { stopped: { kind: "stopped", at: 800 } }),
  chat("empty", { updated: Infinity }), chat("other", { tags: [Q] }), chat("loose", { tags: ["algebra"] }), chat("unknown", { tags: ["pj-cccccccccccccccc"] }) ] };
const off = { id: "h2", name: "studio", state: "off", chats: [chat("far", { updated: 9000 }), chat("far-asks", ask(50))] };
const rows = rowsOf([on, off], P, all, "lead"), is = (id) => rows.find((r) => r.chat === id);

ok(rows.map((r) => r.chat).join() === "asked-first,broke,twice,asks,goes-on,runs,rests-later,rests,mine,far,far-asks".replace("goes-on,runs", "runs,goes-on"), "order: stuck, the longest first; then working, finished, not connected, the latest first", rows.map((r) => r.chat));
ok(!is("lead") && !is("empty") && !is("other"), "without the coordinator, one with nothing in it, and another project's");
ok(is("asked-first").what === "From which zero?" && is("asked-first").at === 100, "one that asks: its question, since it was asked", is("asked-first"));
ok(is("broke").is === "stuck" && is("broke").what === "Stopped: usage limit reached", "one stopped by a limit is stuck", is("broke"));
ok(is("goes-on").is === "work" && /^Goes on .*: the provider was overloaded$/.test(is("goes-on").what), "one that goes on by itself isn't", is("goes-on"));
ok(is("twice").is === "stuck", "…but stopped twice for the same it is", is("twice"));
ok(is("mine").is === "done" && is("mine").what === "Stopped by you", "the person's own Stop is no trouble", is("mine"));
ok(is("far").is === "away" && is("far-asks").is === "away" && is("far").what === "studio isn't connected", "a computer that isn't connected: never finished", is("far"));
ok(is("rests-later").name === "Chat rests-later" && is("rests-later").what === "" && is("rests").name === "agent-rests" && is("rests").what === "Chat rests", "its name, and its title beside it", [is("rests-later"), is("rests")]);
const c = counts(rows);
ok(JSON.stringify(c) === JSON.stringify({ stuck: 4, work: 2, done: 3, away: 2 }), "counts", c);
ok(countWords(c) === "Agents: 2 working, 4 stuck, 3 finished, 2 not connected" && countWords({ stuck: 0, work: 1, done: 0, away: 0 }) === "Agents: 1 working, 0 stuck, 0 finished", "…in words");
ok(rowsOf([on, off], null, all).map((r) => r.chat).sort().join() === "loose,unknown", "in no project: also one of a project that has no name here", rowsOf([on, off], null, all));
ok(waitsIn([on, off], P) === 4 && waitsIn([on, off], Q) === 0, "what waits: the coordinator's own question too", waitsIn([on, off], P));
ok(found(rows, "ZERO which").map((r) => r.chat).join() === "asked-first" && found(rows, "@agent-rests").length === 1 && found(rows, "  ").length === rows.length && !found(rows, "nobody").length, "found by every word, in any order");
ok(firstPart(c) === "stuck" && firstPart({ stuck: 0, work: 2, done: 1, away: 0 }) === "work" && firstPart({ stuck: 0, work: 0, done: 0, away: 0 }) === "done" && firstPart({ stuck: 0, work: 0, done: 0, away: 3 }) === "away", "what the list shows first");
const may = mayLead([{ ...on, chats: [chat("b", { created: 9 }), chat("a", { created: 3 }), chat("nameless", { handle: undefined }), chat("other", { tags: [Q] })] }, off], P);
ok(may.map((m) => m.chat).join() === "a,b" && JSON.stringify(may[0]) === JSON.stringify({ host: "h1", chat: "a", name: "agent-a", title: "Chat a", on: "lite" }), "who may coordinate: named, in it, connected; the longest there first", may);
console.log(`${bad ? "FAILED" : "ok"}: lead-model, ${n - bad}/${n}`);
if (bad) process.exit(1);
