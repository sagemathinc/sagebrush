// ci: web-hosts.1 order=54 runner=bun
// The page's copy of the computers' message boards (agents/board/data.ts), with computers of this test's own: what's asked
// for as one connects and as a thread changes; a first reading that failed, asked for again by itself; a change that comes
// while it's being read; an older host; one forgotten; what needs the person.
//   bun web/agents/test-agents-board-data.mjs
import { needs, openBoards } from "./board/data.ts";
import { BOARD_DRAFTS, FILE_KEPT_PREFIX, FILES_AT_KEY, FILES_MOVED, forgetKept, HOST_TERMS, NOTE_DRAFTS, UNSAVED_PREFIX } from "../workspace/hostlink/sign-out.ts";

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
  const said = [], link = { client: null, gen: 0, down: "off", state: new Set(), notify: new Set() };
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
ok(boards.get("a").has && boards.get("a").threads.has("t1") && a.said.length === 3, "connected: its board is read", a.said);

a.said.length = 0; a.threads = [head("t1", { waiting: true }), head("t2")];
a.tell("t2"); a.tell("t1"); a.tell("t2"); await calm(20);
ok(a.said.filter((m) => m === "board.thread").length === 2 && !a.said.includes("board.list") && boards.get("a").threads.has("t2"), "threads changed: each is asked for once, never the whole list", a.said);
ok(boards.need() === 1, "a question that waits counts");
a.said.length = 0; for (let i = 0; i < 9; i++) a.tell(`t${i}`); await calm(20);
ok(a.said.join() === "board.list,board.mine,board.proposals", "many at once: the board is read again instead", a.said);
a.threads = [head("t1", { waiting: true, state: "done" })]; a.tell("t1"); a.tell("t2"); await calm(20);
ok(boards.get("a").threads.size === 0 && boards.need() === 0, "done: out of the list, and nothing waits", [...boards.get("a").threads.keys()]);
ok(needs({ threads: new Map([["t", head("t", { waiting: true, state: "done" })]]), proposals: [], mine: [] }).size === 0 && [...needs({ threads: new Map(), proposals: [{ thread: head("t"), post: {} }, { thread: head("t"), post: {} }], mine: [{ thread: "u", doubt: true }, { thread: "v" }] })].map(([k, v]) => k + JSON.stringify(v)).join() === 't{"rules":2},u{"doubt":true}', "what needs the person: a rule, one in doubt; not a question whose thread is done");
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

// (the threads read last, as they were read: one is there at once as it's opened again)
{
  const k = computer("k"), g = computer("global"), its = { global: g, k }, post = (i, x = {}) => ({ id: `p${i}`, n: i, at: i, by: { conversation: "c" }, text: `text ${i}`, ...x }), asks = [];
  let on = [g.r, k.r], own = new Set(), wait = null, posts = [post(1), post(2)];
  g.link.down = undefined; g.threads = []; k.threads = [head("t1"), head("t2")];
  k.answer = async (m, p) => {
    if (m === "board.mine") return { result: { posts: [], trouble: null, limit: "", answers: true } };
    if (m !== "board.thread") return;
    asks.push(p); const l = posts, h = head(p.thread, p.thread === "tg" ? { scope: "global" } : {}); await wait;
    const end = p.before === undefined ? l.length : l.findIndex((x) => x.id === p.before), at = Math.max(0, end - p.max);
    return l === null ? undefined : { result: { thread: h, posts: l.slice(at, end), more: at > 0 } };
  };
  const b5 = openBoards({ hosts: () => on, link: (r) => its[r.id].link, open: async () => false, changed: () => {}, hide: { thread: (t) => own.has(t.id), note: () => false } }), texts = (t) => b5.page("k", t)?.posts.map((x) => x.n).join();
  b5.sync(); g.on(); k.on(); await sleep(20);
  ok(!b5.page("k", "t1") && "ok" in (await b5.read("k", "t1")) && texts("t1") === "1,2" && b5.page("k", "t1").sure && b5.page("k", "t1").whole, "a thread that was read is kept, all of it");
  posts = [...posts, post(3)]; k.tell("t1");
  ok(!b5.page("k", "t1").sure && texts("t1") === "1,2", "told that it changed: it may not be as it is any more"); await sleep(20);
  ok(b5.page("k", "t1").sure && texts("t1") === "1,2,3", "…and what's read of it then is kept, asked for once", [asks.length, texts("t1")]);
  ok(asks.length === 2, "(two readings in all)", asks);
  { let go1; wait = new Promise((r) => (go1 = r)); const was = b5.read("k", "t1"); posts = posts.map((x) => (x.n === 2 ? { ...x, text: "changed" } : x)); wait = null; const now = await b5.read("k", "t1"); go1(); const late = await was;
    ok(now.ok.posts[1].text === "changed" && late.ok.posts[1].text === "changed" && b5.page("k", "t1").posts[1].text === "changed", "an answer that comes after that of a later question never takes its place"); }
  { asks.length = 0; const [x, y] = await Promise.all([b5.read("k", "t2", { join: true }), b5.read("k", "t2", { join: true })]); ok(asks.length === 1 && x === y, "asked for twice as it's opened: one question"); asks.length = 0; await Promise.all([b5.read("k", "t2"), b5.read("k", "t2")]); ok(asks.length === 2, "…but after something was done to it, always one more"); }
  { posts = Array.from({ length: 130 }, (_, i) => post(i + 1)); await b5.read("k", "tl", { least: 20 }); const few = b5.page("k", "tl"); await b5.read("k", "tl"); const more = b5.page("k", "tl");
    ok(!few.whole && few.posts.length === 20 && few.more && more.whole && more.posts.length === 100 && more.posts[0].n === 31, "a long one's last posts, as its news brings them, say that they aren't all that's shown at first", [few.posts.length, more.posts.length]);
    b5.earlier("k", "tl", "p31", posts.slice(0, 30), false); posts = [...posts, post(131)]; k.tell("tl"); await sleep(20);
    ok(b5.page("k", "tl").posts.length === 131 && !b5.page("k", "tl").more, "earlier posts asked for stay, with what comes since", b5.page("k", "tl").posts.length); }
  { own = new Set(["tg"]); await b5.read("k", "tg"); const hid = b5.page("k", "tg"); own = new Set(); ok(!hid, "one the page has as its own is never shown as that computer's"); }
  { posts = [post(1)]; for (let i = 0; i < 100; i++) await b5.read("k", `m${i}`); const n = Array.from({ length: 100 }, (_, i) => b5.page("k", `m${i}`)).filter(Boolean).length;
    posts = [post(1, { text: "x".repeat(900_000) })]; for (let i = 0; i < 6; i++) await b5.read("k", `h${i}`); const h = Array.from({ length: 6 }, (_, i) => !!b5.page("k", `h${i}`)); posts = [post(1, { text: "x".repeat(2_000_000) })]; await b5.read("k", "huge");
    ok(n === 80 && h.join() === "false,false,true,true,true,true" && !b5.page("k", "huge") && b5.page("k", "h5"), "at most 80 of them, and 4 million characters: the ones read last stay, and one that is huge isn't kept", [n, h]); posts = [post(1)]; }
  // (ahead of the person: the first ones, a few at a time, and only while nothing else waits for that computer)
  { asks.length = 0; let go1; wait = new Promise((r) => (go1 = r)); const l = Array.from({ length: 12 }, (_, i) => ({ host: "k", thread: `n${i}` }));
    k.link.client.waiting = 1; b5.ahead(l); await sleep(30); const busy = asks.length; k.link.client.waiting = 0; await sleep(30); const some = asks.length; wait = null; go1(); await sleep(60);
    ok(busy === 0 && some === 4 && asks.length === 8 && new Set(asks.map((x) => x.thread)).size === 8, "the first rows are read ahead: none while something waits for that computer, four at once, eight in all", [busy, some, asks.length]);
    asks.length = 0; b5.early("k", "n1"); b5.early("k", "n9"); b5.early("k", "n9"); await sleep(10); ok(asks.map((x) => x.thread).join() === "n9", "the one under the pointer: read once, and not if it's here", asks); }
  k.answer = ((was) => async (m, p) => (m === "board.thread" && p.thread === "n1" ? { error: { code: -32602, message: "there's no such thread" } } : was(m, p)))(k.answer);
  await b5.read("k", "n1"); ok(!b5.page("k", "n1") && b5.page("k", "n2"), "a thread that is gone isn't kept any more");
  k.off(); ok(b5.page("k", "n2") && !b5.page("k", "n2").sure, "its computer away: what was read stays, and may be old"); k.on(); await sleep(20);
  await b5.read("k", "n2"); k.link.removed = true; k.off(); ok(!b5.page("k", "n2"), "…but not once that computer says that this browser isn't one of its own any more"); k.link.removed = false; k.on(); await sleep(20);
  { await b5.read("k", "n2"); let go1; wait = new Promise((r) => (go1 = r)); const late = b5.read("k", "n3"); on = [g.r]; b5.sync(); const gone = b5.page("k", "n2"); on = [g.r, k.r]; b5.sync(); wait = null; go1(); await late; ok(!gone && !b5.page("k", "n2") && !b5.page("k", "n3"), "that computer forgotten, and paired again: nothing of before is kept, nor what was still on its way"); }
  g.answer = async (m, p) => (m === "board.thread" ? { result: { thread: head(p.thread, { scope: "global" }), posts: [post(1, { by: { person: true }, holds: true, version: 1 })], more: false } } : m === "board.seen" ? { result: { given: { p1: { n: 2, of: 3 } } } } : undefined);
  { await b5.read("global", "tx"); await b5.seen("tx"); const had = b5.page("global", "tx").posts[0].seen?.n; await b5.read("global", "tx"); const still = b5.page("global", "tx").posts[0].seen?.n; g.link.down = "signed out"; g.off(); ok(had === 2 && still === 2 && !b5.page("global", "tx"), "one for every host: how many have it comes by itself and stays as it's read again; signed out, nothing of it is left", [had, still]); }
}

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
