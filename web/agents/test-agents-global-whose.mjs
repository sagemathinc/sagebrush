// ci: checks.1 order=64 runner=bun
// The notes and the board that a tab has open are the account's that was in as it opened them (global/gate.ts): another
// account comes in, in another tab, and this one isn't told, or a moment late. As the page has it (global/index.ts), with a
// store in memory, hosts that write down what they're sent, and this test's own storage for who is signed in.
import "./test-locks.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountsSeen, DOUBT_KEY, setSignedInHere, SIGNED_IN_KEY } from "../workspace/signed-in.ts";
import { COPY_WHOSE, OWNER_KEY } from "../workspace/hostlink/sign-out.ts";
import { accountHash } from "../sync-protocol/protocol.ts";
import { check } from "../../host/test/kit.mjs";
import { idOf } from "./global/copy.ts";
import { hashOfAccount } from "./global/gate.ts";
import { openPart } from "./global/index.ts";
import { host as realHost, memStore, pair, said, settle, signer } from "./test-global-kit.mjs";

const { ok, done } = check("agents-global-whose"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const L = new Map();
globalThis.localStorage = { getItem: (k) => L.get(k) ?? null, setItem: (k, v) => void L.set(k, String(v)), removeItem: (k) => void L.delete(k) };
/** the site says who is in (null: nobody), read by any tab of this browser: the owner of what is kept, and the count */
const COUNT = "sagebrush-signed-in-count";
const as = async (id) => { if (id) L.set(OWNER_KEY, id); await setSignedInHere(id); };
/** …at once, as another tab's write shows in this one's storage: between two steps of one use */
const hash = {}; for (const a of ["ada", "ben"]) hash[a] = await accountHash(a);
const is = (id) => { const s = accountsSeen(); L.set(OWNER_KEY, id); L.set(SIGNED_IN_KEY, hash[id]); if (s.who !== hash[id]) L.set(COUNT, `${s.n + 1} ${hash[id]} ${s.n}`); };
ok(["ada", "ben", "acct-1"].every((a) => a.length) && hashOfAccount("ada") === hash.ada && hashOfAccount("ben") === hash.ben, "an account is named here as everywhere", [hashOfAccount("ada"), hash.ada]);

/** A browser: its store, its key, how often that signed. */
const machine = async () => { const k = await signer(), st = memStore(), m = { ...st, signs: 0, uses: 0, use: (...a) => { m.uses++; return st.use(...a); } }; m.signer = async () => ({ key: k.key, sign: (t) => { m.signs++; return k.sign(t); } }); return m; };
const open = async (m, use = m.use) => { const P = { over1: 0, told: [] }; return Object.assign(P, await openPart({ use, newId: m.newId, signer: m.signer, chan: { postMessage: (x) => P.told.push(x), close() {}, onmessage: null }, told: () => P.over1++ })); };
/** A host that has nothing, and writes down what it's given. */
const host = (id = "hostA") => { const h = { id, got: [], calls: 0, call: async (m, p, still) => { h.calls++; h.still = still; if (m === "global.give") { h.got.push(...p.records); return { result: { took: [], refused: [] } }; } return { result: m === "global.hello" ? { digest: "x" } : m === "global.have" ? { ids: [], more: false } : { records: [], left: 0 } }; } }; return h; };
const text = (m) => JSON.stringify([...m.rows.values()]), post = (P, title, body) => P.call("board.post", { title, text: body });
const fails = (p) => p.then(() => "", (e) => String(e.message ?? e));

// ---- a page that hasn't asked yet who is in, and what it opened is the last one's: it reads first that another is
{
  L.set(OWNER_KEY, "ada"); L.set(SIGNED_IN_KEY, hash.ada); L.set(COUNT, `1 ${hash.ada} 0`);
  const m = await machine(), P = await open(m); await post(P, "Cello", "the zebra one"); const had = m.rows.size;
  await setSignedInHere("ben"); const first = [P.open(), (await post(P, "Drums", "Ben's")).error?.message]; L.set(OWNER_KEY, "ben");
  ok(!first[0] && first[1] && !P.open() && P.over() && m.rows.size === had, "opened before this page had read who is in, and it reads that it's another: shut", [first, P.over()]);
  P.stop();
}
await as("ada");

/** All that a part has to give or do, each called with what may bring something out of it. */
const Z = /zebra/i, NOT = new Set(["stop", "close", "leaveOut"]);
async function each(P, ids) {
  const out = [], show = (x) => { if (x === undefined || x === null) return ""; if (x instanceof Map) x = [...x.entries()]; else if (typeof x === "object" && typeof x.next === "function") x = [...x]; try { return JSON.stringify(x) ?? String(x); } catch { return String(x); } };
  const args = [[], ...ids.map((i) => [i]), ["violin"], ["violin", new Set(["global"])], ["chat1", "violin"], ["chat1", "violin", new Set(["global"])], [new Set(["global"])], [new Set(["global"]), { conversation: "chat1" }, {}], [["open", "claimed", "done", "quiet"]], [() => true], [{ id: ids[0], version: 1, description: "violin", confirm: true }]];
  const verbs = [["memory.list", {}], ["memory.search", { query: "violin" }], ["memory.changes", {}], ["memory.write", { kind: "fact", description: "written after" }], ["memory.edit", { id: ids[0], description: "changed after" }], ["memory.import", { notes: [{ kind: "fact", description: "uploaded after" }] }], ["memory.confirm", { notes: [{ id: ids[0], version: 1 }] }], ["memory.undo", { entry: "x" }],
    ["board.list", {}], ["board.search", { query: "violin" }], ["board.mine", {}], ["board.proposals", {}], ["board.thread", { thread: ids[1] }], ["board.read", { thread: ids[1] }], ["board.post", { title: "after", text: "posted after" }], ["board.done", { thread: ids[1], done: true }]];
  const tools = [["memory_index", {}], ["memory_search", { query: "violin" }], ["memory_read", { id: ids[0] }], ["memory_write", { kind: "fact", description: "by an agent after" }], ["memory_archive", { id: ids[0] }], ["board_read", {}], ["board_read", { thread: ids[1] }], ["board_search", { query: "violin" }], ["board_post", { title: "after", text: "by an agent after" }], ["board_reply", { thread: ids[1], text: "after" }], ["board_claim", { thread: ids[1] }], ["board_done", { thread: ids[1], text: "after" }]];
  const run = async (name, f) => { let r; try { r = show(await f()); } catch (e) { r = `no: ${e.message}`; } out.push([name, r]); };
  for (const [m, p] of verbs) await run(`call ${m}`, () => P.call(m, p));
  for (const [m, p] of tools) await run(`tools ${m}`, () => P.tools.call("chat1", m, p));
  for (const [of, o] of [["", P], ...["copy", "notes", "board", "carry", "together", "tools"].map((k) => [`${k}.`, P[k]])]) for (const k of Object.keys(o)) {
    const d = Object.getOwnPropertyDescriptor(o, k);
    if (d.get || typeof o[k] !== "function" || NOT.has(k) || (of === "" && k === "call")) continue;
    for (const a of args) await run(`${of}${k}`, () => o[k](...a));
  }
  return out;
}
const fill = async (m) => {
  const P = await open(m), n = (await P.call("memory.write", { kind: "decision", description: "Tune the violin by the zebra", body: "zebra", pinned: true })).result.note.id, t = (await post(P, "violin zebra", "zebra: do it so")).result.thread.id;
  await P.copy.add([said("post", t, { post: "p0000000009", kind: "question", text: "which zebra?" }), said("note", `${Date.now().toString(36)}-0000000b`, { kind: "decision", description: "violin, says an agent: zebra", body: "" })], "hostA"); return { P, ids: [n, t] };
};

// ---- another account is in, and this tab hasn't heard: nothing comes out of it, goes into it, is signed or is sent
{
  const a = await machine(), A = await fill(a), h0 = host(); await A.P.carry.met(h0); const gives = new Set((await each(A.P, A.ids)).filter(([, r]) => Z.test(r)).map(([k]) => k));
  A.P.stop();
  const m = await machine(), { P, ids } = await fill(m), h = host(); await P.carry.met(h); P.tools.forMessage("chat1", "violin");
  const was = [text(m), m.signs, h.calls, JSON.stringify([...m.meta]), m.uses];
  await as("ben"); const given = P.tools.started("chat1", true), out = await each(P, ids), leaks = [...new Set(out.filter(([, r]) => Z.test(r)).map(([k]) => k))]; await sleep(400);
  ok(gives.size >= 25 && !leaks.length && given === false, `another account is in, and this tab hasn't heard: nothing of what it has open is given, by any of the ${new Set(out.map(([k]) => k)).size} ways there are (${gives.size} of them gave something before)`, [gives.size, leaks, given]);
  ok(text(m) === was[0] && m.signs === was[1] && h.calls === was[2] && JSON.stringify([...m.meta]) === was[3], "…nor is anything written, signed or sent to a host by any of them", [m.signs - was[1], h.calls - was[2], text(m) === was[0]]);
  ok(m.uses === was[4], "…nor is what is kept so much as opened (which would make it anew where a sign-out has just deleted it)", m.uses - was[4]);
  ok(P.over() && P.over1 === 1, "…and the page is told once that it's to be opened anew", P.over1);
  P.stop();
}
// ---- …it writes there, and the first one is in again before this tab has heard of anything
{
  await as("ada"); const m = await machine(), P = await open(m), h = host(); await post(P, "Cello", "Ada's own"); await P.carry.met(h); const n = m.rows.size, signs = m.signs;
  // (queued behind what the tab is doing: it comes to its turn once the first one is back)
  let go; const busy = P.copy.turn(() => new Promise((r) => { go = r; })); await sleep(0);
  await as("ben"); const queued = [post(P, "Drums", "Ben's own"), P.call("memory.write", { kind: "fact", description: "Ben's note" }), P.tools.call("chat1", "board_post", { title: "Drums", text: "for Ben" }).catch((e) => ({ isError: true, text: e.message }))]; L.set(OWNER_KEY, "ada"); await as("ada"); let ran = false; const turned = fails(P.copy.turn(async () => { ran = true; })); go(); await busy; await turned;
  const now = await post(P, "Drums", "Ben's too"), said1 = await Promise.all(queued); await P.carry.flush(); await sleep(400);
  // (Ben's words, never "Ben" alone: a signature's own letters have that now and then)
  const his = /Ben's|for Ben/, parts = { rows: m.rows.size === n, signs: m.signs === signs, "not in the store": !his.test(text(m)), "not at a host": !his.test(JSON.stringify(h.got)), "each says no": said1.every((r) => r.error || r.isError), "so does one asked now": !!now.error, "none of it ran": !ran }, bad = Object.keys(parts).filter((k) => !parts[k]);
  ok(!bad.length, "another one was in for a moment, and wrote here: none of it is kept, signed as the first one's or sent to a host, though the first one is in again", [bad, m.rows.size - n, m.signs - signs, said1, now, ran]);
  const N = await open(m); ok(N.board.list().map((t) => t.title).join() === "Cello" && (await post(N, "Viola", "Ada again")).result, "…opened anew, it has all that was the first one's, and takes what they write", N.board.list().map((t) => t.title));
  P.stop(); N.stop();
}
// ---- it comes as what is kept is read for the first time
for (const [what, change] of [["another account comes in", () => is("ben")], ["another one comes in, and the first again", () => { is("ben"); is("ada"); }]]) {
  is("ada"); const m = await machine(); { const P = await open(m); await post(P, "Cello", "the zebra one"); P.stop(); }
  const got = [];
  for (const at of ["in it", "after it"]) {
    is("ada"); let k = 0;
    const why = await fails(open(m, async (w, run) => { const r = await m.use(w, async (s) => { const x = await run({ ...s, records: { ...s.records, all: async () => { const l = await s.records.all(); if (at === "in it" && !k++) change(); return l; } } }); return x; }); if (at === "after it" && !k++) change(); return r; }));
    got.push(why);
  }
  ok(got.every((x) => /another account/.test(x)), `${what} as this browser's copy is read for the first time: it isn't opened`, got);
}
// ---- …at each moment of one use
{
  const bad = []; let i = 0;
  const changes = { "another account": () => is("ben"), "another, and the first again": () => { is("ben"); is("ada"); }, nobody: () => L.set(SIGNED_IN_KEY, ""), "not certain": () => L.set(DOUBT_KEY, JSON.stringify({ id: "ben", asked: Date.now() + 1 })) };
  for (const [c, change] of Object.entries(changes)) for (const at of ["before it", "as it begins", "as it reads", "as it writes", "after it"]) for (const what of ["take", "write", "clear", "read"]) {
    // (what is written by then was the first one's own; what comes out of it is given to nobody)
    if ((at === "as it writes" && what === "read") || (at === "after it" && (what === "take" || what === "write"))) continue;
    L.delete(DOUBT_KEY); is("ada"); const m = await machine(); let on = false, then = 0;
    const hit = (x) => { if (on && x === at) { on = false; then = 1; change(); } };
    const P = await open(m, async (w, run) => { hit("before it"); return m.use(w, async (s) => { hit("as it begins"); const rd = (f) => async (...a) => { if (then) then++; const r = await f(...a); hit("as it reads"); return r; }, wr = (f) => (...a) => { f(...a); hit("as it writes"); }, t = (x) => ({ ...x, get: rd(x.get), all: rd(x.all), put: wr(x.put) }); return run({ records: t(s.records), meta: t(s.meta) }); }).then((r) => { hit("after it"); return r; }); });
    await post(P, "Cello", "the zebra one"); await P.copy.add([said("post", "t0000000001", { post: "p0000000001", kind: "note", text: "zebra", title: "x" })], "hostA"); for (const w of ["there", "whole"]) await P.copy.mark(P.copy.ids(), w);
    const was = text(m), r = said("post", `t${String(++i).padStart(10, "0")}`, { post: `p${String(i).padStart(10, "0")}`, kind: "note", text: "new", title: "new" }); on = true;
    const no = what === "take" ? await fails(P.copy.add([r], "hostA")) : what === "write" ? (await post(P, "New", "new")).error?.message ?? "" : what === "clear" ? await fails(P.copy.clear()) : await fails(P.copy.heard(["x".repeat(40)]));
    // (nothing is even read once it has begun with another one in)
    if (!no || on || text(m) !== was || (then > 1 && (at === "before it" || at === "as it begins"))) bad.push([c, at, what, no, on, then]);
    P.stop();
  }
  L.delete(DOUBT_KEY); is("ada");
  ok(!bad.length, "whoever is in changes at any moment of a use of what is kept, before it, as it begins, reads, writes or after: it's undone, and says so", bad);
}
// ---- once all of it is read, and before whoever asked has the answer
{
  const m = await machine(), got = [];
  for (const [of, name, ask] of [["board", "call", (P) => P.call("board.list", {}).then((r) => r.error?.message)], ["notes", "write", (P) => fails(P.tools.call("chat1", "memory_write", { kind: "fact", description: "a zebra" }))]]) {
    is("ada"); const P = await open(m), was = P[of][name]; await post(P, "Cello", "the zebra one"); let n = 0; P[of][name] = async (...a) => { const r = await was(...a); n++; is("ben"); return r; };
    got.push([n === 0 && (await ask(P)), n]); P.stop();
  }
  is("ada"); ok(got.every(([why, n]) => /another account/.test(why) && n === 1), "another account is in by the time a window, or an agent, would have its answer: it has none", got);
}
// ---- as it is signed; and as a call waits to be sent
{
  const m = await machine(), k = await m.signer(); let at = null; m.signer = async () => ({ key: k.key, sign: async (t) => { const s = await k.sign(t); at?.(); return s; } });
  const P = await open(m); await post(P, "Cello", "one"); const was = text(m); at = () => { at = null; is("ben"); is("ada"); };
  const r = await post(P, "Drums", "two"); ok(!!r.error && text(m) === was, "another one was in as it was signed: not kept", r); P.stop();
  is("ada"); let signs = 0; const Q = await open(m); at = () => { if (!signs++) is("ben"); };
  const three = await fails(Q.copy.makeAll(["one", "two", "three"].map((description, i) => ({ kind: "note", of: `${Date.now().toString(36)}-0000000${i}`, data: { kind: "fact", description, body: "" }, by: "person" })))); at = null; ok(signs === 1 && !!three && text(m) === was, "…nor is the next one of several signed", [signs, three]); Q.stop(); is("ada");
  const N = await open(m), h = host(); await post(N, "Viola", "three"); await N.carry.met(h); const before = h.still?.(); is("ben"); const after = h.still?.(); is("ada");
  ok(before === true && after === false && h.still() === false, "a call to a host that waits to be sent: whoever sends it can ask whether it still may be", [before, after]); N.stop();
}
// ---- a change begun (it waits its turn), and a look at whether anything was written here, as another account comes in
{
  is("ada"); const marks = [];
  for (const other of [false, true]) {
    // (asked for before a look that found nothing: they're asked whose it is after all. Never by the one before)
    is("ada"); L.delete(COPY_WHOSE); const m = await machine(), P = await open(m); let none = 0; await P.written(() => none++); const was = [none, !!m.meta.get("settled"), text(m)];
    P.since(performance.now() - 1000); const change = post(P, "Cello", "begun"); if (other) is("ben"); const r = await change; await sleep(5);
    marks.push([L.get(COPY_WHOSE) ?? null, !!r.result, text(m) === was[2], was.slice(0, 2).join()]); P.stop();
  }
  ok(marks.map(String).join(" ") === "1,true,false,1,true ,false,true,1,true", "a change begun, and another account in before its turn: nothing is written, nor is anybody asked whose it is", marks);
  const got = [];
  for (const at of ["before it", "as it writes", "after it"]) {
    is("ada"); L.delete(COPY_WHOSE); const m = await machine(); let on = false, none = 0;
    const hit = (x) => { if (on && x === at) { on = false; is("ben"); } };
    const P = await open(m, async (w, run) => { hit("before it"); const r = await m.use(w, async (s) => run({ ...s, meta: { ...s.meta, put: (v, k) => { s.meta.put(v, k); if (k === "settled") hit("as it writes"); } } })); if (m.meta.get("settled")) hit("after it"); return r; });
    on = true; const why = await fails(P.written(() => none++)); got.push([at, !!why, none, at !== "after it" && !!m.meta.get("settled"), on]); P.stop();
  }
  is("ada"); ok(got.every(([, why, none, kept, on]) => why && !none && !kept && !on), "…and a look whether anything was written here, with another one in before its end: nothing is settled by it", got);
}
// ---- a page that stays: each account that comes in has its own copy opened, in turn
{
  const m = await machine(), out = [];
  for (const id of ["ada", "ben", "ada", "ben"]) { await as(id); const P = await open(m), r = await post(P, `of ${id}`, "text"); out.push([P.open(), !!r.result, P.over1]); P.stop(); }
  ok(out.every((x) => x.join() === "true,true,0"), "several accounts in turn, on a page that stays: the copy that's opened with each in works", out);
}
// ---- what is stored tells it in part only (the storage full, or a tab's writes half seen): each part is enough
{
  const out = [], says = async (change) => { await as("ada"); const m = await machine(), P = await open(m); await post(P, "Cello", "one"); const n = m.rows.size; change(); const why = (await post(P, "Drums", "two")).error?.message; out.push([why, m.rows.size - n, P.over()]); P.stop(); };
  await says(() => L.set(SIGNED_IN_KEY, hash.ben)); await says(() => L.set(OWNER_KEY, "ben")); await says(() => L.delete(OWNER_KEY));
  ok(out.every(([, n]) => n === 0) && /isn't certain/.test(out[0][0]) && /another account/.test(out[1][0]) && /signed out/.test(out[2][0]) && out.map((x) => x[2]).join() === "false,true,true", "another one is in by the storage, though the number of changes doesn't say so; the copy is another one's; it's nobody's, after a sign-out: nothing is written, and each says why", out);
}
// ---- the same person, signed out and in again
{
  await as("ada"); const m = await machine(), P = await open(m), h = host(), n = accountsSeen().n; await post(P, "Cello", "one"); await P.carry.met(h);
  await as(null); const out = [P.open(), P.over(), (await post(P, "Drums", "while out")).error?.message]; await as("ada");
  const r = await post(P, "Viola", "two"); await P.carry.flush(); await sleep(400);
  ok(!out[0] && !out[1] && out[2] && accountsSeen().n === n && r.result && P.over1 === 0 && P.board.list().map((t) => t.title).sort().join() === "Cello,Viola" && /Viola/.test(JSON.stringify(h.got)), "the same person signs out and in again: shut meanwhile, then as it was, with nothing opened anew and nothing lost", [out, accountsSeen().n - n, r, P.over1]);
  P.stop();
}
// ---- two tabs notice at once that another one is in, one with an older view of the storage; then the first one is back
{
  const m = await machine(), P = await open(m); await post(P, "Cello", "one"); const old = new Map(L), get = localStorage.getItem;
  await as("ben"); localStorage.getItem = (k) => old.get(k) ?? null; const p = setSignedInHere("ben"); await p; localStorage.getItem = get;
  L.set(OWNER_KEY, "ada"); await as("ada"); localStorage.getItem = (k) => (/turns|count/.test(k) ? old.get(k) ?? null : get(k)); await setSignedInHere("ada"); localStorage.getItem = get;
  const r = await post(P, "Drums", "Ben's"); ok(!!r.error && P.over(), "two tabs noticed it at once, one with an older view: it counts all the same", [r, accountsSeen()]); P.stop();
}
// ---- what was nobody's becomes an account's: the first one's, and never the next one's
{
  L.clear(); const m = await machine(), P = await open(m), r0 = await post(P, "Cello", "one"); L.set(OWNER_KEY, "ada"); L.set(SIGNED_IN_KEY, hash.ada); L.set(COUNT, `1 ${hash.ada} 0`);
  const r1 = await post(P, "Viola", "two"); is("ben"); const r2 = await post(P, "Drums", "three");
  ok(r0.result && r1.result && r2.error && P.over(), "opened with nobody ever in: the first one's from then on, and shut as another comes in", [r0, r1, r2].map((r) => !!r.result)); P.stop();
}
// ---- something was looked at while nobody was signed in: nobody is asked for that alone, nor for the order of a list. It's the
//      account's that signs in, but where another one was signed in here before: then it's nobody's, and a computer that was
//      paired meanwhile doesn't keep it either
const home = mkdtempSync(join(tmpdir(), "sb-whose-"));
const looks = async (P, name) => { const h = P.historyOf("Laptop"); h.saw({ kind: "file", to: `lite:~/${name}`, title: name }); return await h.flush(); };
const titles = (P) => P.historyOf("Laptop").all().map((x) => x.title).join(), told = (p) => Promise.race([p, sleep(8000).then(() => "never told")]);
for (const before of ["", "ada"]) for (const more of [false, true]) {
  L.clear(); if (before) { await as(before); await setSignedInHere(null); L.delete(OWNER_KEY); }
  const H = await realHost(home, `h${before}${more}`), at = await pair(H), hosts = () => JSON.stringify([...H.global.all()].map((r) => r.rec));
  const m = await machine(), P = await open(m), why = await looks(P, "a.md"); P.carry.met(at); await settle(P, at); const gave = /a\.md/.test(hosts());
  await P.orders.set(`pj-${"a".repeat(16)}`, ["x", "y"]); if (more) await P.call("memory.write", { kind: "fact", description: "a zebra", body: "" }); await sleep(5);
  L.set(OWNER_KEY, "ben"); await setSignedInHere("ben"); L.set(COPY_WHOSE, "1"); P.stop();
  const Q = await open(m), asks = Q.writtenHere(); let none = 0; const is = await told(Q.written(() => none++)); if (is === true) { await Q.keepAsMine(); await Q.dropVisits(); }
  L.delete(COPY_WHOSE); await sleep(5); await looks(Q, "b.md"); await Q.dropVisits(); Q.carry.met(at); await settle(Q, at);
  const has = titles(Q), want = before ? "b.md" : "b.md,a.md", there = /a\.md/.test(hosts());
  ok(!why && gave && asks === more && is === more && none === (more ? 0 : 1) && has === want && /b\.md/.test(hosts()) && there === !before && (!before || !/a\.md/.test(text(m))) && Q.orders.all().size === (before ? 0 : 1) && Q.notes.all().size === (more ? 1 : 0),
    `looked at signed out${more ? ", with a note written" : ""}, then an account signs in, ${before ? "another than the last one: it isn't in that one's history, nor kept here or on a computer paired meanwhile" : "the first here: it's theirs"}${more ? "; the note is asked about, and stays" : ", and nothing is asked"}`, [why, gave, asks, is, none, has, there, Q.orders.all().size, Q.notes.all().size]);
  Q.stop(); at.client.close?.(); await H.stop?.();
}
// ---- …what waits here for an account that is known is that one's still, as it's back
{
  L.clear(); await as("ben"); await as("ada"); const m = await machine(), P = await open(m); await looks(P, "a.md"); P.stop(); await sleep(5);
  await setSignedInHere(null); await sleep(5); await setSignedInHere("ada"); L.set(OWNER_KEY, "ada"); L.set(COPY_WHOSE, "of:ada");
  const Q = await open(m), is = await told(Q.written(() => L.delete(COPY_WHOSE)));
  ok(is === false && titles(Q) === "a.md", "what the account that is back had opened here is in its history still, where another one was in before it", [is, titles(Q)]); Q.stop();
}
rmSync(home, { recursive: true, force: true });
await done();
