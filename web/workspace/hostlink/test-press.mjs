// A press of Send and its signature (press.ts), without a page: the key that comes later, the account that changes between
// the press and the sending, and what a page says that it had of a chat.
//   bun web/workspace/hostlink/test-press.mjs
// ci: checks.1 order=105 runner=bun
import "../../own-home.mjs";
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { answers, sign, signedBefore } = await import("./press.ts"), { isHere } = await import("./sign-out.ts");
let bad = 0, n = 0;
const ok = (c, what, detail) => { n++; if (!c) bad++; console.log(c ? "ok  " : "FAIL", what, c ? "" : JSON.stringify(detail)?.slice(0, 400)); };
const key = (name) => ({ key: name, sign: async () => `${name}'s` }), at = { host: "h", hostKey: "k", chat: "c", id: "m1" }, press = (of) => ({ of, pressed: 1, answered: { is: "none", at: 0, writing: false } });

{
  const p = press("one"); await sign(p, at, "yes", () => null); const none = !p.stamp && !p.run;
  await sign(p, at, "yes", () => key("A")); ok(none && p.stamp?.key === "A" && !p.run, "no key at the press, one as it goes: signed then", p);
  const was = p.stamp; await sign(p, at, "yes", () => key("B")); ok(p.stamp === was, "…once: not anew with another key", p);
  const q = press("one"); let go; const slow = { key: "A", sign: () => new Promise((r) => (go = r)) }; const a = sign(q, at, "yes", () => slow), b = sign(q, at, "yes", () => key("B")); go("s"); await Promise.all([a, b]); ok(q.stamp?.key === "A" && q.stamp.sig === "s", "asked for twice at once: one signature", q);
  const f = press("one"); await sign(f, at, "yes", () => ({ key: "A", sign: async () => { throw new Error("no"); } })); await sign(f, at, "yes", () => key("A")); ok(f.stamp?.sig === "A's", "one that failed may be tried again", f);
}
// ---- the account changes between the press and the sending: `now` is whose key this browser has by then
for (const [of, now] of [["one", "two"], ["two", "one"]]) {
  store.set("sb-hosts-owner", of); const p = press(of), had = isHere(of);
  store.set("sb-hosts-owner", now); await sign(p, at, "yes", (x) => (isHere(x) ? key(now) : null));
  ok(had && !p.stamp, `${of}'s message, sent once ${now} is here: not signed with ${now}'s key`, p);
  const own = press(now); await sign(own, at, "yes", (x) => (isHere(x) ? key(now) : null)); ok(own.stamp?.key === now, `…${now}'s own is`, own);
}
store.delete("sb-hosts-owner"); ok(!isHere("one") && !isHere(""), "nobody known to be here: nobody's key");
// ---- what the page had
{
  const m = (id, text) => ({ kind: "message", id, revision: 1, text, truncated: false }), turn = (id, parts, more = {}) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts, tools: {}, attention: {}, started: 1, ...more }), thread = (...entries) => ({ id: "aaaaaaaaaaaaaaaa", entries });
  const of = (x) => [x.is, x.entry?.split("/")[0], x.writing];
  ok(answers(undefined, 0).is === "not loaded", "no chat here: not loaded");
  ok(of(answers(thread(), 0)).join() === "none,,false", "nothing said yet");
  const done = turn("t1", [m("a", "One."), { kind: "steer", id: "u" }, m("a", " Two.")]), whole = answers(thread(done), 5);
  ok(whole.hash === answers(thread(turn("t1", [m("a", "One. Two.")])), 5).hash, "a message that a steer split is one", whole);
  const runs = (...parts) => turn("t2", parts, { outcome: undefined, state: "running" });
  ok(of(answers(thread(done, runs(m("b", "Half"))), 6)).join() === "after,t1,true", "one still being written isn't had: the one before it is, and that its agent writes");
  ok(of(answers(thread(done, runs(m("b", "Whole."), { kind: "tool", call: "x" })), 7)).join() === "after,t2,true", "…with a tool's call after it, it's whole");
  ok(of(answers(thread(done, turn("t3", [m("c", "A sensor's")], { fresh: true })), 8)).join() === "after,t1,false", "a session of a sensor's own isn't the chat's agent");
}
// ---- an answer whose key is there only after the press, its reply lost, sent again as a reload has it: one id, time and signature
{
  store.set("sb-hosts-owner", "one"); const { HostChats } = await import("./host-chats.ts"), calls = [], W = { host: "h", hostKey: "k", chat: "aaaaaaaaaaaaaaaa", id: "a1" };
  let there = null, n = 0, kept, keptFirst;
  const slow = { key: "A", sign: async () => `sig ${++n}` }, q = { id: "q1", text: "Which?", at: 1 };
  const client = { dated: true, call: async (m, x) => { if (m !== "chat.answer") return { result: { events: [], last: 0 } }; keptFirst ??= kept?.sig === x.signed?.sig; calls.push(structuredClone(x)); return calls.length === 1 ? { timeout: true } : { result: { state: "started" } }; } };
  const chats = () => new HostChats(client, { sign: (p, at, text) => sign(p, W, text, () => there) });
  const C = chats(), p = C.press(W.chat, "Red", "a1", q); p.signed = (s) => { kept = structuredClone(s); };
  const none = !p.stamp && !p.run; there = slow; const lost = await C.answer(W.chat, "q1", "Red", "a1", undefined, p);
  await new Promise((r) => setTimeout(r, 5));
  const again = await chats().answer(W.chat, "q1", "Red", "a1", undefined, signedBefore("one", kept).press);
  ok(none && lost.unsure && keptFirst && again.state === "started" && n === 1 && calls.length === 2 && !!calls[0].signed && JSON.stringify(calls[0]) === JSON.stringify(calls[1]), "a key that comes after the press: the answer's signature is kept before it goes, and sent again it's the same answer", { none, lost, again, n, calls });
}
// ---- taken back while it waits for its signature: it doesn't go
{
  store.set("sb-hosts-owner", "one"); const { HostChats } = await import("./host-chats.ts"), calls = [];
  const client = { dated: true, call: async (m, x) => { calls.push([m, x?.id]); return { result: m === "chat.events" ? { events: [], last: 0 } : m === "chat.cancel" ? { state: "withdrawn" } : { state: "started" } }; } };
  const run = async (back) => { calls.length = 0; const C = new HostChats(client, { sign: () => new Promise(() => {}) }), id = back ? "m-back" : "m-goes", r = C.send("aaaaaaaaaaaaaaaa", "yes", { id, press: C.press("aaaaaaaaaaaaaaaa") }); await new Promise((f) => setTimeout(f, 300)); if (back) void C.takeBack("aaaaaaaaaaaaaaaa", id); return { out: await r, sent: calls.filter(([m]) => m === "chat.send").length }; };
  const goes = await run(false), back = await run(true);
  ok(goes.sent === 1 && goes.out.state === "started", "a signature that never comes: it goes, once", goes); ok(back.sent === 0 && back.out.state === "withdrawn", "taken back meanwhile: it isn't sent", back);
  // (an answer to a question: the other account has come while it waited for its signature)
  const answer = async (now) => { calls.length = 0; store.set("sb-hosts-owner", "one"); let go; const C = new HostChats(client, { sign: () => new Promise((r) => (go = r)) }), q = { id: "q1", text: "Which?", at: 1 }, r = C.answer("aaaaaaaaaaaaaaaa", "q1", "Red", "a1", undefined, C.press("aaaaaaaaaaaaaaaa", undefined, undefined, q)); for (let i = 0; i < 100 && !go; i++) await new Promise((f) => setTimeout(f, 5)); if (now === null) store.delete("sb-hosts-owner"); else store.set("sb-hosts-owner", now); go(); return { out: await r, sent: calls.filter(([m]) => m === "chat.answer").length }; };
  const same = await answer("one"), other = await answer("two"), nobody = await answer(null);
  ok(same.sent === 1 && same.out.state === "started", "an answer goes, its account still here", same); ok(other.sent === 0 && "failed" in other.out && nobody.sent === 0 && "failed" in nobody.out, "another account here by then, or it isn't known whose: it stays in its card", [other, nobody]);
}
// ---- one that waited in a new chat, sent by its press of then: known at once, also while its signature is being made
{
  store.set("sb-hosts-owner", "one"); const { HostChats } = await import("./host-chats.ts"), R = await import("./sent-record.ts"), calls = [], chat = "aaaaaaaaaaaaaaaa"; let go;
  const key = { key: "A", sign: () => new Promise((r) => (go = () => r("sig w"))) }, client = { dated: true, call: async (m, x) => { if (m === "chat.send") calls.push(structuredClone(x)); return { result: m === "chat.events" ? { events: [], last: 0 } : { state: "started" } }; } };
  const C = new HostChats(client, { sign: (p, at, text) => sign(p, { host: "h", hostKey: "k", ...at }, text, () => key) }), p = { of: "one", pressed: 7, answered: { is: "none", at: 0, writing: false } };
  R.writeSent([{ of: "one", host: "h", chat, id: "w9", text: "second", at: Date.now(), doubt: 7 }]); p.signed = (s) => R.keepSigned("w9", s);
  C.unanswered(chat, "second", "w9", Date.now(), undefined, undefined, undefined, 1, "one", undefined, p); const sent = C.sendAgain(chat, "w9");
  await new Promise((r) => setTimeout(r, 30)); const meanwhile = [C.unansweredAll().map((x) => x.id), calls.length, !!go]; go?.(); await sent;
  ok(meanwhile[0].join() === "w9" && meanwhile[1] === 0 && meanwhile[2] && calls.length === 1 && calls[0].signed?.sig === "sig w" && calls[0].signed.pressed === 7 && R.readSent().find((x) => x.id === "w9")?.signed?.sig === "sig w", "one that waited in a new chat: this page has it from the first moment, it goes with the signature of its press, and the record has that too", [meanwhile, calls, R.readSent()]);
}
// ---- the record of messages on their way
{
  store.set("sb-hosts-owner", "one"); const R = await import("./sent-record.ts"), row = (id) => R.readSent().find((x) => x.id === id), m = { host: "h", chat: "c", text: "yes" }, S = { sig: "s" };
  R.keepGoing({ ...m, id: "g1" }); const before = row("g1")?.signed; R.keepSigned("g1", S); R.keepGoing({ ...m, id: "g1" }); const after = row("g1");
  R.keepGoing({ ...m, id: "g2" }); R.shareFate({ ...m, id: "g2" }, "there"); R.keepSigned("g2", S); R.keepSigned("g3", S);
  ok(before === undefined && after?.signed?.sig === "s" && !row("g2")?.signed && !row("g3"), "on its way before it's signed: the record has the signature once it's made, also written again; not one that is settled, or isn't there", [before, after, row("g2")]);
  // (as another version of this page left it)
  const old = { of: "one", ...m, id: "w1", at: Date.now(), doubt: 5, held: 5, later: { a: 1 } }; R.writeSent([old]);
  const mine = (x = {}) => R.asKept([{ of: "one", ...m, id: "w1", at: Date.now(), doubt: 5, ...x }], new Set(["w1"])).its[0], kept = mine(), back = mine({ doubt: undefined, taken: true });
  ok(kept.held === 5 && kept.later?.a === 1 && kept.doubt === 5 && back.held === undefined && back.later?.a === 1, "kept as the page goes: what only another version of it knows stays in the record; taken back, it waits no more", [kept, back]);
  // (…as it's written again: sent again with room for it and without, back in the box, left as another account comes, in doubt again)
  const put = (x = {}) => store.set("sb-host-sent-v1", JSON.stringify([{ ...old, at: Date.now(), ...x }])), long = "x".repeat(5000), set = localStorage.setItem, has = (x) => x?.later?.a === 1;
  put(); R.keepGoing({ of: "one", ...m, id: "w1" }); const going = row("w1"); ok(has(going) && going.going && going.text === "yes", "…sent again: it stays", going);
  put(); localStorage.setItem = (k, v) => { if (v.length > 2000) throw new Error("full"); set(k, v); };
  const room = R.keepGoing({ of: "one", ...m, id: "w1", text: long }), less = row("w1"); ok(!room && has(less) && less.text === "" && less.len === 5000, "…and where the storage has no room for the words", [room, less]);
  put(); R.shareFate({ of: "one", ...m, id: "w1", text: long }, "taken"); const little = row("w1"); ok(has(little) && little.taken && little.len === 5000, "…taken back, without room", little);
  localStorage.setItem = set;
  put(); R.shareFate({ of: "one", ...m, id: "w1" }, "taken"); const taken = row("w1"); ok(has(taken) && taken.taken, "…taken back", taken);
  put(); R.keepFailed({ of: "one", ...m, id: "w1", sent: 4 }); const failed = row("w1"); ok(has(failed) && failed.sent === 4 && failed.doubt === undefined, "…back in its box, as it didn't go", failed);
  put({ signed: S }); const left = R.keepLeft([{ of: "one", ...m, id: "w1", at: Date.now(), doubt: 6 }]), gone = row("w1"); ok(left === "" && has(gone) && gone.held === 5 && gone.signed?.sig === "s" && gone.doubt === 6, "…left as another account signs in, with since when it waits and its signature", [left, gone]);
  put(); R.keepAsked({ of: "one", ...m, id: "w1", at: 5 }); const two = JSON.parse(store.get("sb-host-sent-v1")); store.set("sb-host-sent-v1", JSON.stringify(two.map((x) => (x.id === "w1" ? { of: "one", ...m, id: "w1", text: "", at: Date.now(), done: "back" } : x))));
  const again = row("w1"); ok(has(again) && again.doubt === 5 && again.text === "yes", "…in doubt again, where an older version had it as back", again);
}
ok(signedBefore("one", undefined).press === undefined && signedBefore("one", { pressed: 1, answered: { is: "none" }, sig: "s" }).press.stamp.sig === "s", "a kept one has its signature again; one without goes unsigned");
console.log(bad ? `press: ${bad} of ${n} FAILED` : `press: all ${n} passed`); process.exit(bad ? 1 : 0);
