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
ok(signedBefore("one", undefined).press === undefined && signedBefore("one", { pressed: 1, answered: { is: "none" }, sig: "s" }).press.stamp.sig === "s", "a kept one has its signature again; one without goes unsigned");
console.log(bad ? `press: ${bad} of ${n} FAILED` : `press: all ${n} passed`); process.exit(bad ? 1 : 0);
