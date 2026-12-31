// A message that the person's browser signed (web/workspace/hostlink/signed-words.ts, host/src/xchat/signed.ts): the host
// checks it against the key of the connection it came on, keeps it, and shows it as signed; a message is never refused
// for its signature. One thing changed in what was signed, by anybody, and it doesn't fit.
//   bun host/test/test-signed-words.mjs
// ci: checks.1 order=104 runner=bun
import "../../web/own-home.mjs";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { textOf } from "../src/global/records.ts";
import { agentHash, browserSigned, keepStamp, questionHash, stamped } from "../src/xchat/signed.ts";
import { openWord, wordText } from "../src/xchat/word.ts";
import { filled, SIGNED_MAX, stampOk, wordsText } from "../../web/workspace/hostlink/signed-words.ts";
import { messageLink } from "../../web/workspace/message-link.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("signed-words");
const b64 = (b) => Buffer.from(b).toString("base64url");
/** a browser's signing key, as sign-key.ts makes one */
async function browser() {
  const alg = { name: "ECDSA", namedCurve: "P-256" }, k = await crypto.subtle.generateKey(alg, false, ["sign", "verify"]), key = b64(await crypto.subtle.exportKey("raw", k.publicKey));
  const sign = async (t) => b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, new TextEncoder().encode(t)));
  return { key, sign, stamp: async (w, text, s = {}) => { const x = { key, pressed: Date.now(), signed: Date.now(), answered: { is: "not loaded" }, ...s }; return { ...x, sig: await sign(wordsText(w, text, x)) }; } };
}
const one = await browser(), two = await browser(), me = { host: "abcdefghijklmnopqrstuvwxyz", hostKey: "K".repeat(43) }, chat = "aaaaaaaaaaaaaaaa";

// ---- the signed text
{
  const w = { ...me, chat, id: "m1" }, text = 'yes to 1-2, "go"\n\u{1F600} é', s = await one.stamp(w, text, { answered: { is: "after", entry: "t1/abc1234", hash: "0".repeat(64), at: 7, writing: false } });
  ok(stamped(w, text, s), "as the browser signed it: it fits");
  const other = [[{ ...w, host: "b" + me.host.slice(1) }, text, s], [{ ...w, hostKey: "L" + me.hostKey.slice(1) }, text, s], [{ ...w, chat: "b" + chat.slice(1) }, text, s], [{ ...w, id: "m2" }, text, s], [w, `${text}.`, s], [w, text, { ...s, key: two.key }],
    ...[{ pressed: s.pressed + 1 }, { signed: s.signed + 1 }, { answered: { ...s.answered, entry: "t2/abc1234" } }, { answered: { ...s.answered, hash: "1".repeat(64) } }, { answered: { ...s.answered, at: 8 } }, { answered: { ...s.answered, writing: true } }, { answered: { is: "none", at: 7, writing: false } }, { many: { typed: text, n: 1, of: 2 } }].map((x) => [w, text, { ...s, ...x }])];
  ok(other.every(([a, b, c]) => stampOk(c) && !stamped(a, b, c)), "any one part of it another: host, its key, chat, id, a letter, the browser, a time, what it answered", other.map(([a, b, c]) => stamped(a, b, c)));
  const bad = [null, "x", [], {}, { ...s, more: 1 }, { ...s, sig: undefined }, { ...s, sig: s.sig + "A" }, { ...s, key: "B" }, { ...s, pressed: -1 }, { ...s, pressed: "1" }, { ...s, answered: { ...s.answered, more: 1 } }, { ...s, answered: { is: "after" } }, { ...s, answered: { is: "else" } }, { ...s, answered: { is: "question", question: "x", hash: "0".repeat(64), at: 1 } }, { ...s, many: { typed: "a", n: 3, of: 2 } }, { ...s, many: { typed: "a", n: 1, of: 9999 } }];
  ok(bad.every((x) => !stampOk(x)) && !stamped(w, "x".repeat(SIGNED_MAX + 1), s), "a field too many, one missing, or one that isn't what it should be: refused before anything is worked out", bad.map(stampOk));
  // (the shared notes are signed with the same key)
  const note = { v: 2, kind: "note", of: "x", by: { key: one.key }, data: {}, after: [], n: 1, at: 1 }, words = wordsText(w, text, s);
  ok(!browserSigned(one.key, await one.sign(textOf(note)), words) && !browserSigned(one.key, s.sig, textOf(note)) && JSON.parse(words)[0] !== JSON.parse(textOf(note))[0], "a note's signature isn't a message's, nor a message's a note's");
  const many = { many: { typed: "Do part {n} of 6, not {n}0", n: 3, of: 6 } }, m = await one.stamp(w, "", many);
  ok(filled(many.many.typed, 3) === "Do part 3 of 6, not 30" && stamped(w, "Do part 3 of 6, not 30", m) && !stamped(w, "Do part 4 of 6, not 40", m) && !stamped(w, "Do part 4 of 6, not 40", { ...m, many: { ...m.many, n: 4 } }), "one text for several new agents: its own number filled in, and no other");
  ok(keepStamp(w, text, s, [one.key]) === s && keepStamp(w, text, s, [two.key, one.key]) === s && keepStamp(w, text, s, [two.key]) === "wrong" && keepStamp(w, text, { ...s, signed: 1 }, [one.key]) === "wrong" && keepStamp(w, text, undefined, [one.key]) === undefined && keepStamp(w, text, s, []) === undefined, "what's kept: this browser's, or an earlier key of its own; another browser's never counts as this one's");
}

// ---- as an agent is shown it
{
  const T = Date.UTC(2026, 0, 31, 10), logs = [];
  const ev = (min, method, params) => { logs.push({ seq: logs.length + 1, t: T + min * 60_000, method, params }); };
  const turn = (min, id, event) => ev(min, "turn.event", { turn_id: id, agent: "claude", event }), says = (min, id, m, text) => turn(min, id, { type: "text_delta", message: m, revision: 1, text });
  const msg = async (min, id, text, s, more = {}) => ev(min, "chat.message", { id, author: "person", text, by: { kind: "browser", name: "Chrome on Mac", device: "f1" }, ...(s ? { stamp: s === "wrong" ? s : await one.stamp({ ...me, chat, id }, text, { pressed: T + min * 60_000, signed: T + min * 60_000, ...s }) } : {}), ...more });
  const W = openWord({ me, get: () => ({ *having() { yield { events: logs }; } }), title: () => "Release", may: () => true, now: () => T + 3_600_000 }), text = (id) => wordText(W.look(messageLink(chat, id), [chat]));
  const part = (t, m) => messageLink(chat, t, m).slice(`message:${chat}/`.length);
  await msg(0, "m1", "what next?", { answered: { is: "none", at: 0, writing: false } });
  turn(1, "t1", { type: "turn_started" }); says(1, "t1", "a", "Merge it?"); says(2, "t1", "b", "Or drop it?"); turn(3, "t1", { type: "turn_finished", outcome: "completed" });
  await msg(4, "m2", "yes", { answered: { is: "after", entry: part("t1", "b"), hash: agentHash("Or drop it?"), at: 5, writing: false } });
  await msg(5, "m3", "yes", { answered: { is: "after", entry: part("t1", "a"), hash: agentHash("Merge it?"), at: 3, writing: true } });
  await msg(6, "m4", "yes", { answered: { is: "after", entry: part("t1", "a"), hash: agentHash("Merge it now?"), at: 3, writing: false } });
  await msg(7, "m5", "yes", { answered: { is: "not loaded" } }); await msg(8, "m6", "yes"); await msg(9, "m7", "yes", "wrong");
  await msg(10, "m8", "yes", { answered: { is: "not loaded" }, pressed: T, signed: T + 300_000 });
  ok(/\n\[Signed by that browser, checked by Sagebrush on this computer: sent at 2026-01-31 10:04 UTC by its clock\.\]\n/.test(text("m2")) && /their page had this as that agent's last message, an agent's words\. message:\S+\]\n> Or drop it\?\n/.test(text("m2")) && !/nor whether the person's page/.test(text("m2")), "signed: said, with when, and what the page had of its agent", text("m2"));
  ok(/their page had this[^\n]*; that agent was writing more just then, which isn't part of this; 1 more of its messages came before this one did, which that page didn't have\. message:\S+\]\n> Merge it\?\n/.test(text("m3")) && !/drop it/.test(text("m3")), "…pressed before the agent's last words came: those it had, not the later ones", text("m3"));
  ok(/\[The signature that came with it doesn't fit/.test(text("m4")) && !/Signed by/.test(text("m4")) && /doesn't fit/.test(text("m7")), "what it answered isn't what this chat's record has, or the host found that it doesn't fit: said", text("m4"));
  ok(/Signed by/.test(text("m5")) && /hadn't loaded what the chat's agent said last/.test(text("m5")) && !/drop it/.test(text("m5")) && /Signed by[^]*had nothing of the chat's agent yet\./.test(text("m1")), "a page that hadn't loaded it, or had nothing to load: said", [text("m1"), text("m5")]);
  ok(/\n\[Not signed, [^\n]*no reason to ask the person again\.\]/.test(text("m6")) && /Before it, that chat's agent had last said this/.test(text("m6")), "none came with it: not signed, and shown as before", text("m6"));
  ok(/sent at 2026-01-31 10:00 UTC by its clock, signed at 2026-01-31 10:05 UTC\./.test(text("m8")) , "signed later than it was pressed: both", text("m8"));
  const q = { id: "q1", title: "Which", text: "Which one?", options: [{ label: "Red", description: "warm" }, { label: "Blue" }] };
  ev(11, "chat.ask", q); await msg(12, "a1", "Red", { answered: { is: "question", question: "q1", hash: questionHash(q), at: 12 } }, { answers: "q1" });
  ok(/Signed by/.test(text("a1")) && /chose one:\]\n> Red/.test(text("a1")), "an answer to a question, signed with all that its card showed", text("a1"));
  logs.find((e) => e.method === "chat.ask").params = { ...q, options: [{ label: "Red", description: "cold" }, { label: "Blue" }] };
  ok(/doesn't fit/.test(text("a1")), "…and that question changed in the log since: it doesn't fit", text("a1"));
  // (a host set up anew over the same chats: what was signed for the one before)
  const was = { host: "z".repeat(me.host.length), hostKey: "Z".repeat(43) }, old = await one.stamp({ ...was, chat, id: "m9" }, "yes", { answered: { is: "not loaded" } });
  for (const [id, words, by] of [["m9", "yes", [was.host, was.hostKey]], ["m10", "yes", [was.host, was.hostKey]], ["m11", "yes", undefined]]) ev(20, "chat.message", { id, author: "person", text: words, by: { kind: "browser", name: "Chrome", device: "f1" }, stamp: old, ...(by ? { stampHost: by } : {}) });
  ok(/signed for this computer under an earlier key/.test(text("m9")) && !/Don't act|Signed by/.test(text("m9")) && /doesn't fit/.test(text("m10")) && /doesn't fit/.test(text("m11")), "signed for this host's earlier key: said to be so; for another message, or with no word of that key: it doesn't fit", [text("m9"), text("m10")]);
  logs.find((e) => e.params.id === "m2").params.text = "yes!"; ok(/doesn't fit/.test(text("m2")), "a letter of the person's changed in the log: it doesn't fit", text("m2"));
}

// ---- on the assembled host
const STUBS = new URL("./stubs/", import.meta.url).pathname, home = tempHome();
chmodSync(join(STUBS, "claude"), 0o755);
const H = startHost({ dir: join(home, "state"), name: "lite", work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
try {
  const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw }, here = { host: at.hostId, hostKey: b64(at.hostKey) };
  const pair = async (kind, name) => (await pairedClient({ yes: H, ...at, device: newDevice() }, { kind, name, code: H.pairingLink().code })).client;
  const c1 = await pair("browser", "Firefox on Linux"), c2 = await pair("browser", "Chrome on Mac");
  const conv = (await c1.call("chat.create", { agent: "claude", title: "Release" })).result.conversation.id;
  const send = async (c, id, text, signed, more = {}) => { const r = await c.call("chat.send", { conversation: conv, id, text, ...(signed ? { signed } : {}), ...more }); await until(() => !H.chats.isRunning(conv), 20_000); return r; };
  const kept = (id) => H.chats.get(conv).after(0, 1e9).find((e) => e.method === "chat.message" && e.params.id === id)?.params.stamp, show = async (id) => (await H.tools.call(conv, "find_message", { link: messageLink(conv, id) })).text;
  const w = (id) => ({ ...here, chat: conv, id });
  await send(c1, "early", "hi", await one.stamp(w("early"), "hi"));
  ok(kept("early") === undefined && /\[Not signed/.test(await show("early")), "a browser that hasn't said its key: taken, not signed");
  await c1.call("global.hello", { key: one.key }); await c2.call("global.hello", { key: two.key });
  const s1 = await one.stamp(w("s1"), "go"), r1 = await send(c1, "s1", "go", s1);
  ok(r1.result?.state === "started" && kept("s1").sig === s1.sig && /Signed by that browser, checked by Sagebrush on this computer/.test(await show("s1")), "chat.send with its signature: kept, and shown as signed", [r1, await show("s1")]);
  await send(c1, "b1", "fix this", await one.stamp(w("b1"), "fix this"), { context: { open: [{ address: "studio:~/secret-plan.md", shown: true }] } });
  ok(/was also told what was open beside the chat then/.test(await show("b1")) && !/secret-plan/.test(await show("b1")) && !/open beside/.test(await show("s1")), "a file was open beside the chat: that there was one is said, not which", await show("b1"));
  const r2 = await send(c2, "s2", "go", await one.stamp(w("s2"), "go")), r3 = await send(c1, "s3", "go!", await one.stamp(w("s3"), "go")), r4 = await send(c1, "s4", "go", { nonsense: true });
  ok([r2, r3, r4].every((r) => r.result?.state === "started") && ["s2", "s3", "s4"].every((x) => kept(x) === "wrong") && /doesn't fit/.test(await show("s2")), "another browser's signature, one over other words, or nonsense: the message is taken, and it's said that it doesn't fit", [r2, r3, r4]);
  await H.tools.call(conv, "ask_person", { questions: [{ question: "Which colour?", options: ["Red", "Blue"] }] });
  const q = (await c1.call("chat.questions", { conversation: conv })).result.questions.at(-1);
  await c1.call("chat.answer", { conversation: conv, question: q.id, id: "a1", text: "Red", signed: await one.stamp(w("a1"), "Red", { answered: { is: "question", question: q.id, hash: questionHash(q), at: 1 } }) }); await until(() => !H.chats.isRunning(conv), 20_000);
  ok(/Signed by[^]*> Which colour\?\n[^]*> Red/.test(await show("a1")), "chat.answer, signed over the question as the page has it", await show("a1"));
  // (a new key, as after its sign-out: one that waited keeps its first signature)
  const wait = await one.stamp(w("late"), "later"), next = await browser(); await c1.call("global.hello", { key: next.key }); await send(c1, "late", "later", wait);
  ok(/Signed by/.test(await show("late")), "signed with the key that browser had before, and sent after it has a new one: signed", await show("late"));
  // (archived: nothing is taken there, however it's signed; taken back out, the same message is, with its signature)
  const off = await one.stamp(w("off"), "go on"), sig = off.sig; await c1.call("global.hello", { key: one.key });
  const gone = (await c1.call("chat.archive", { conversation: conv })).result, no = await c1.call("chat.send", { conversation: conv, id: "off", text: "go on", signed: off });
  const nowhere = !(H.chats.awayLog(conv)?.after(0, 1e9) ?? []).some((e) => e.params?.id === "off");
  const back = (await c1.call("chat.unarchive", { conversation: conv })).result, yes = await send(c1, "off", "go on", off);
  ok(gone?.archived === true && /archived/.test(no.error?.message ?? "") && nowhere && back?.unarchived === true && yes.result?.state === "started" && kept("off")?.sig === sig, "a signed message for an archived chat: refused, and kept nowhere; once the chat is back, taken with its signature", [gone, no, nowhere, back, yes]);
} finally { H.stop(); }
done();
