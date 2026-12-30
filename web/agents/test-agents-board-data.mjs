// ci: web-hosts.1 order=54 runner=bun
// The page's copy of the computers' message boards (agents/board/data.ts), with computers of this test's own: what's asked
// for as one connects and as a thread changes; a first reading that failed, asked for again by itself; a change that comes
// while it's being read; an older host; one forgotten; what needs the person.
//   bun web/agents/test-agents-board-data.mjs
import { asksOf, endedToday, needs, openBoards } from "./board/data.ts";
import { answered } from "./page/answered.ts";
import { BOARD_DRAFTS, FILE_KEPT_PREFIX, FILES_AT_KEY, FILES_MOVED, forgetKept, HOST_ANSWERED, HOST_TERMS, NOTE_DRAFTS, UNSAVED_PREFIX } from "../workspace/hostlink/sign-out.ts";

let fails = 0, checks = 0;
const ok = (cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`); };
// (its waits a hundredth as long, in this test's clock)
const real = globalThis.setTimeout, sleep = (ms) => new Promise((r) => real(r, ms));
let waits = [];
/** `ms`, and then until every call is answered and none came for a while: a busy machine takes longer for each. */
let open = 0, last = 0;
const calm = async (ms) => { await sleep(ms); for (const t = performance.now(); (open || performance.now() - last < 15) && performance.now() - t < 10000; ) await sleep(5); };
globalThis.setTimeout = (f, ms = 0, ...a) => { waits.push(ms); return real(f, ms / 100, ...a); };

const head = (id, x = {}) => ({ id, title: id, scope: "host", created: 1, updated: 1, state: "open", by: { conversation: "c" }, ...x });
function computer(id) {
  const said = [], link = { client: null, gen: 0, down: "off", state: new Set(), notify: new Set(), tried: new Set() };
  const c = {
    r: { id, name: id }, link, said, threads: [head("t1")], mine: [], proposals: [], posts: [], answer: null,
    on() { link.client = { call: async (m, p) => { said.push(m); open++; try { await sleep(1); return (await c.answer?.(m, p)) ?? { result: m === "board.list" ? { threads: c.threads.slice(), more: false } : m === "board.mine" ? { posts: c.mine, trouble: null, limit: "L" } : m === "board.proposals" ? { proposals: c.proposals } : { thread: c.threads.find((t) => t.id === p.thread) ?? head(p.thread, { state: "done" }), posts: c.posts } }; } finally { open--; last = performance.now(); } } }; link.gen++; for (const f of [...link.state]) f(); },
    off() { link.client = null; for (const f of [...link.state]) f(); },
    tell(thread) { for (const f of [...link.notify]) f("board.changed", { thread }); },
  };
  return c;
}
const a = computer("a"), b = computer("b");
let hosts = [a.r], told = [];
const boards = openBoards({ hosts: () => hosts, link: (r) => (r.id === "a" ? a : b).link, open: async () => false, changed: (h, t) => told.push([h, t]) });
boards.sync();
ok(boards.get("a").on === false && !boards.get("a").loaded && a.said.length === 0, "a computer that isn't connected: nothing is asked");
a.on(); await calm(20);
ok(boards.get("a").has && boards.get("a").threads.has("t1") && a.said.length === 4, "connected: its board is read", a.said);

a.said.length = 0; a.threads = [head("t1", { asks: "waits" }), head("t2")];
a.tell("t2"); a.tell("t1"); a.tell("t2"); await calm(20);
ok(a.said.filter((m) => m === "board.thread").length === 2 && !a.said.includes("board.list") && boards.get("a").threads.has("t2"), "threads changed: each is asked for once, never the whole list", a.said);
ok(boards.need() === 0 && asksOf(boards.get("a").threads.get("t1")) === "waits" && asksOf(head("x", { waiting: true })) === "waits" && asksOf(head("x", { waiting: false })) === undefined && asksOf(head("x", { asks: "answered" })) === "answered", "an agent's question waits for an agent, also as an older host says it: it isn't counted as the person's");
a.said.length = 0; for (let i = 0; i < 9; i++) a.tell(`t${i}`); await calm(20);
ok(a.said.join() === "board.list,board.list,board.mine,board.proposals", "many at once: the board is read again instead", a.said);
a.threads = [head("t1", { waiting: true, state: "done" })]; a.tell("t1"); a.tell("t2"); await calm(20);
ok(boards.get("a").threads.size === 0 && boards.need() === 0, "done: out of the list, and nothing waits", [...boards.get("a").threads.keys()]);
ok(needs({ threads: new Map([["t", head("t", { asks: "waits" })]]), proposals: [], mine: [] }).size === 0 && [...needs({ threads: new Map(), proposals: [{ thread: head("t"), post: {} }, { thread: head("t"), post: {} }], mine: [{ thread: "u", doubt: true }, { thread: "v" }] })].map(([k, v]) => k + JSON.stringify(v)).join() === 't{"rules":2},u{"doubt":true}', "what needs the person: a rule, one in doubt; not an agent's question");
a.posts = [{ id: "p1", by: { person: true } }]; a.mine = [{ id: "p1", thread: "t3", holds: true }]; a.threads = [head("t3")]; a.said.length = 0; a.tell("t3"); await calm(20);
ok(boards.get("a").mine.length === 1 && a.said.includes("board.mine") && !a.said.includes("board.proposals"), "a post of the person's in it: theirs are asked for again", a.said);
a.off(); ok(!boards.get("a").on && boards.get("a").failed === "off" && boards.get("a").threads.size === 1, "gone: what was read stays, and why it's off is said");
a.said.length = 0; a.on(); await calm(20);
ok(a.said.includes("board.list") && boards.get("a").failed === undefined, "back: read again", a.said);

// (one that's connected and doesn't answer)
let failing = 3; b.answer = async (m) => (m === "board.mine" && failing-- > 0 ? { timeout: true } : undefined);
hosts = [a.r, b.r]; waits = []; boards.sync(); b.on(); await sleep(15);
ok(boards.get("b").failed === "no answer" && boards.get("b").on, "a first reading that got no answer: said");
await sleep(500);
ok(boards.get("b").has && boards.get("b").failed === undefined && boards.get("b").threads.has("t1") && waits.filter((x) => x >= 5000).join() === "5000,10000,20000", "…and asked again by itself, less and less often", waits);
b.answer = null;

// (a thread changed while the board was being read for the first time)
const c = computer("c"), d = computer("d"), all = { a, b, c, d };
hosts = [c.r, d.r];
const two = openBoards({ hosts: () => hosts, link: (r) => all[r.id].link, open: async () => false, changed: () => {} });
c.answer = async (m) => { if (m === "board.list" && c.said.filter((x) => x === m).length === 1) { const was = { result: { threads: c.threads.slice(), more: false } }; await sleep(15); return was; } };
two.sync(); c.on(); await sleep(3); c.threads = [head("t1"), head("t9")]; c.tell("t9"); await calm(60);
ok(two.get("c").threads.has("t9"), "one that came while the board was being read is there after it", c.said);
d.answer = async () => ({ error: { code: -32601, message: "no such method" } });
d.on(); await calm(20);
ok(two.get("d").has === false && !two.get("d").failed && /older host program/.test((await two.call("d", "board.list")).no), "an older host has no board, and it isn't a failure");
d.answer = async () => ({ timeout: true });
{ const r = await two.call("d", "board.post"); ok(r.unsure === true && /No answer/.test(r.no), "a call with no answer: it may have done it", r); }
d.answer = async () => ({ error: { code: -32602, message: "refused" } });
{ const r = await two.call("d", "board.post"); ok(r.no === "refused" && !r.unsure, "one that's refused says why, and did nothing", r); }
hosts = [d.r]; two.sync(); c.said.length = 0; c.tell("t1"); await calm(20);
ok(!two.get("c") && c.said.length === 0 && c.link.notify.size === 0 && c.link.state.size === 0, "one that's forgotten: its board is gone, and nothing listens to it", c.said);

// (threads that ended: how many today, where a host gives only the latest of them)
{
  const m = computer("m"), n = computer("n"), now = Date.now(), old = now - 3 * 86_400_000, over = (id, at, updated = at) => head(id, { state: "done", updated, done: { by: { conversation: "c" }, at } });
  let page = { threads: Array.from({ length: 50 }, (_, i) => over(`d${i}`, now - i)), more: true }, lost = 0;
  m.answer = async (name, p) => (name !== "board.list" || p.show !== "done" ? undefined : lost-- > 0 ? { timeout: true } : { result: { threads: page.threads.slice(), more: page.more } });
  n.answer = async (name, p) => (name === "board.list" && p.show === "done" ? { result: { threads: [over("e", old)], more: false } } : undefined);
  const b5 = openBoards({ hosts: () => [m.r, n.r], link: (r) => (r.id === "m" ? m : n).link, open: async () => false, changed: () => {} }), says = () => { const { n, some, old } = endedToday(b5.all()); return old ? "unknown" : `${n}${some ? "+" : ""}`; };
  b5.sync(); m.on(); n.on(); await calm(20); const s1 = says();
  page = { threads: [over("late", old, now), ...page.threads.slice(1)], more: true }; m.off(); m.link.gen++; m.on(); await calm(20); const s2 = says();
  page = { threads: [over("x", now), over("y", now), over("z", old)], more: true }; m.off(); m.link.gen++; m.on(); await calm(20); const s3 = says();
  ok(s1 === "50+" && s2 === "49+" && s3 === "2", "threads that ended today: at least so many where the page of them ends today, whatever other hosts have; else all", [s1, s2, s3]);
  waits = []; lost = 1; m.threads = [head("t1"), head("x"), head("new")]; m.off(); m.link.gen++; m.on(); await sleep(15);
  const b6 = b5.get("m"), s4 = [b6.has, b6.failed, b6.threads.has("new"), b6.ended.map((t) => t.id).join("/"), says()].join(); await sleep(200); await calm(20);
  ok(s4 === "true,,true,y/z,unknown" && says() === "2" && waits.filter((x) => x >= 5000).length === 1, "…only those don't come: the rest is there, with those known before that aren't open again, no number is said, and they're asked for again", [s4, says(), waits]);
  m.threads = Array.from({ length: 201 }, (_, i) => over(`w${i}`, now));
  for (let i = 0; i < 201; i++) { m.tell(`w${i}`); if (i % 5 === 4) await calm(4); }
  await calm(40); const s5 = [b6.ended.length, says()].join();
  ok(s5 === "200,200+", "…and more than are kept end while the page is open", s5);
}

// (more posts of the person's than one answer holds)
{
  const m = computer("m"), all1 = Array.from({ length: 2500 }, (_, i) => ({ id: `p${i}`, thread: `t${i}`, holds: true })), asked = [];
  let gone = 0;
  m.answer = async (name, p) => { if (name !== "board.mine") return; asked.push(p?.after ?? ""); const at = p?.after === undefined ? 0 : all1.findIndex((x) => x.id === p.after) + 1; if (p?.after !== undefined && (!at || gone-- > 0)) return { error: { code: -32602, message: "after: it isn't listed any more: ask from the start" } }; return { result: { posts: all1.slice(at, at + 1000), more: all1.length > at + 1000, trouble: null, limit: "L" } }; };
  const b4 = openBoards({ hosts: () => [m.r], link: () => m.link, open: async () => false, changed: () => {} });
  b4.sync(); m.on(); await calm(40);
  ok(b4.get("m").mine.length === 2500 && asked.join() === ",p999,p1999", "2,500 posts of the person's: every page of them is read", [b4.get("m").mine.length, asked]);
  gone = 1; asked.length = 0; m.posts = [{ id: "p1", by: { person: true } }]; m.tell("t1"); await calm(40);
  ok(b4.get("m").mine.length === 2500 && asked.join() === ",p999,,p999,p1999", "…as one of them changes too, and from the start when a page can't go on", [b4.get("m").mine.length, asked]);
}

// (the page's own board for every host, and a computer that has its threads too)
{
  const g = computer("global"), e = computer("e"), its = { global: g, e }, mine = new Set(["t5"]);
  g.link.down = undefined; g.threads = [head("t5", { scope: "global" })]; e.threads = [head("t1"), head("t5", { scope: "global" }), head("t6", { scope: "global" })];
  const b3 = openBoards({ hosts: () => [g.r, e.r], link: (r) => its[r.id].link, open: async () => false, changed: () => {}, hide: { thread: (t) => t.scope === "global" && mine.has(t.id), note: () => false } });
  b3.sync();
  ok(b3.get("global").on && !b3.get("global").loaded, "the page's own is never said to be away while it opens");
  g.on(); e.on(); await calm(20);
  ok(b3.get("global").threads.has("t5") && [...b3.get("e").threads.keys()].join() === "t1,t6", "a thread the page has is listed as its own alone; one it hasn't, where it is", [...b3.get("e").threads.keys()]);
  ok((await b3.call("e", "board.list")).ok.threads.length === 2, "…and so in what's asked for later");
  g.link.down = "signed out"; g.off();
  ok(!b3.get("global").threads.size && !b3.get("global").loaded && b3.get("e").threads.has("t1"), "signed out: nothing of the page's own is left at once");
}

// (what the view asks of a computer besides its board: whether something waits for its answer, and whether it let this browser go)
{ const k = computer("k"), b5 = openBoards({ hosts: () => [k.r], link: () => k.link, open: async () => false, changed: () => {} }); b5.sync(); const off = b5.waiting("k"); k.on(); k.link.client.waiting = 3; const n = b5.waiting("k"), was = b5.get("k").removed; k.link.quiet = true; const quiet = b5.waiting("k"); k.link.quiet = false; k.link.removed = true; k.off();
  ok(off === Infinity && n === 3 && quiet === Infinity && b5.waiting("nobody") === Infinity && !was && b5.get("k").removed === true, "how many calls wait for a computer's answer, and that it let this browser go", [off, n, quiet, was]); await sleep(20); }

// (what's typed for the boards, in the tab: one computer forgotten takes its own, and a form for it)
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
const typed = (v) => { sessionStorage.setItem(BOARD_DRAFTS, JSON.stringify(v)); forgetKept("a"); return sessionStorage.getItem(BOARD_DRAFTS); };
ok(typed({ "a/t1": "x", "a/t1/to": "[]", "b/t1": "y", "new/host": "a", "new/text": "z", "new/to": "[]", "last/host": "a" }) === '{"b/t1":"y"}', "a computer forgotten: what was typed for it goes, also the form", sessionStorage.getItem(BOARD_DRAFTS));
ok(typed({ "a/t1": "x", "new/host": "b", "new/text": "z", "last/host": "b" }) === '{"new/host":"b","new/text":"z","last/host":"b"}', "…and one for another computer stays", sessionStorage.getItem(BOARD_DRAFTS));
{
  // (the tab's own terminals there: page/host-term.ts)
  const at = (host) => ({ host, id: `t-${host}`, name: "proj", what: { folder: "/proj" } }), left = (...a) => { sessionStorage.setItem(HOST_TERMS, JSON.stringify([at("a"), at("b")])); forgetKept(...a); return JSON.parse(sessionStorage.getItem(HOST_TERMS)); };
  ok(left("a").map((x) => x.host).join() === "b" && left().length === 0 && left(undefined, true).length === 0, "a computer forgotten: this tab's terminals there go, another's stay; a sign-out, here or in another tab: none is left");
}
// (and for their notes)
{
  // (the files moved whose other traces haven't all followed yet: agents/moves.ts)
  const move = (from, to = from) => ({ id: `${from}-${to}`, at: 1, from: { place: from, path: "/a" }, to: { place: to, path: "/b" }, left: ["chats"] }), all = [move("machine:a"), move("machine:b"), move("browser", "machine:a"), move("browser")];
  const left = (host) => { localStorage.setItem(FILES_MOVED, JSON.stringify(all)); forgetKept(host); return JSON.parse(localStorage.getItem(FILES_MOVED)).map((n) => n.id).join(); };
  ok(left("a") === "machine:b-machine:b,browser-browser" && left() === "browser-browser", "a file's move noted for the next page: a host's goes with the host, all of them at a sign-out");
}
const notes = (host) => { sessionStorage.setItem(NOTE_DRAFTS, JSON.stringify({ "a/n1": { body: "x" }, "new a": { body: "y" }, "ab/n1": { body: "z" }, "new ab": { body: "w" } })); forgetKept(host); return sessionStorage.getItem(NOTE_DRAFTS); };
ok(notes("a") === '{"ab/n1":{"body":"z"},"new ab":{"body":"w"}}', "a computer forgotten: what was typed for its notes goes, another's stays", sessionStorage.getItem(NOTE_DRAFTS));
ok(notes() === "{}", "a sign-out: all of it goes", sessionStorage.getItem(NOTE_DRAFTS));
{
  // (where the Files list was, in the tab: a row of one's goes with it)
  const left = (...x) => { sessionStorage.setItem(FILES_AT_KEY, JSON.stringify({ key: "machine:a\u0000/x", dy: 0 })); forgetKept(...x); return sessionStorage.getItem(FILES_AT_KEY); };
  ok(left("a") === "{}" && left(undefined, true) === "{}" && /machine:a/.test(left("b")), "…and where the Files list was", [left("a"), left("b")]);
}

// (the chats with an answer nobody has seen: page/answered.ts)
{
  localStorage.setItem(HOST_ANSWERED, JSON.stringify({ x: [2, "a"], y: [2, "b"], z: [2, ""] })); forgetKept("a");
  ok(localStorage.getItem(HOST_ANSWERED) === '{"y":[2,"b"],"z":[2,""]}', "a computer forgotten: what its chats answered goes, also of a chat that's in no list any more", localStorage.getItem(HOST_ANSWERED));
  localStorage.removeItem(HOST_ANSWERED);
  const all = Array.from({ length: 301 }, (_, i) => `c${i}`), chats = (l, running) => l.map((id) => ({ id, host: "h", said: true, running, byPerson: false })), on = new Set(["h"]), now = (l, running, told = on) => answered(chats(l, running), told, "", () => false).size;
  now(all, true); const many = now(all, false), fewer = now(all.slice(1), false), kept = Object.keys(JSON.parse(localStorage.getItem(HOST_ANSWERED))).length;
  ok(many === 301 && fewer === 300 && kept === 300, "however many: each stays till it's opened, and one deleted there goes", [many, fewer, kept]);
  localStorage.setItem(HOST_ANSWERED, JSON.stringify({ gone: [2, "h"], away: [2, "k"] })); now([], false);
  ok(localStorage.getItem(HOST_ANSWERED) === '{"away":[2,"k"]}', "one deleted while this page was closed goes too, once its computer has said which it has", localStorage.getItem(HOST_ANSWERED));
}

// (what's kept of text typed in the computers' files, also of one that is in this browser since: its computer's still)
const files = (host) => {
  const m = new Map(), l = globalThis.localStorage = new Proxy(mem(), { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined), get: (_, k) => ({ getItem: (x) => m.get(x) ?? null, setItem: (x, v) => m.set(x, String(v)), removeItem: (x) => m.delete(x) })[k] });
  for (const [place, path, from] of [["machine:a", "/1"], ["machine:b", "/2"], ["browser", "/3", "machine:a"], ["browser", "/4", "machine:b"]]) l.setItem(FILE_KEPT_PREFIX + JSON.stringify([place, path, "p"]), JSON.stringify({ text: "t", ...(from ? { from } : {}) }));
  forgetKept(host);
  return [...m.keys()].filter((k) => k.startsWith(FILE_KEPT_PREFIX)).map((k) => JSON.parse(k.slice(FILE_KEPT_PREFIX.length))[1]).join();
};
ok(files("a") === "/2,/4" && files() === "", "text kept of files: a computer's goes as it's forgotten, all of it at a sign-out, wherever the file is now", [files("a"), files()]);

// (…and the tab's own copies: a forgotten computer's stay, as only there is the text still; a sign-out takes them all, but
//  not text of a file that was this browser's all along)
const inTab = (host) => {
  const m = new Map(), s = globalThis.sessionStorage = new Proxy(mem(), { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined), get: (_, k) => ({ getItem: (x) => m.get(x) ?? null, setItem: (x, v) => m.set(x, String(v)), removeItem: (x) => m.delete(x) })[k] });
  for (const [place, path, from] of [["machine:a", "/1"], ["browser", "/2", "machine:a"], ["browser", "/3"]]) s.setItem(UNSAVED_PREFIX + JSON.stringify([place, path]), JSON.stringify({ text: "t", ...(from ? { from } : {}) }));
  forgetKept(host);
  return [...m.keys()].filter((k) => k.startsWith(UNSAVED_PREFIX)).map((k) => JSON.parse(k.slice(UNSAVED_PREFIX.length))[1]).join();
};
ok(inTab("a") === "/1,/2,/3" && inTab() === "/3", "…the tab's own copies too: all of the computers' at a sign-out, wherever the file is now", [inTab("a"), inTab()]);

console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
