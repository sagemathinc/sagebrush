// ci: web-runner order=610 runner=bun
// Whose an open model's key is (kept-for.ts): the account's that was signed in as it was typed, used by it alone; typed signed
// out, nobody's, till the person says that their account uses it; kept before keys said whose they are: the one account's
// that was ever here, else held. The same for the models allowed for good to use providers that may train on the prompts. A
// turn ends when who is signed in changes: no other key goes with it, and no other request. With this test's own storage.
//   bun web/agents/om/test-om-keys.mjs
import { createServer } from "node:http";
const L = new Map();
globalThis.localStorage = { getItem: (k) => L.get(k) ?? null, setItem: (k, v) => { if (full && /-v2$/.test(k)) throw new Error("full"); L.set(k, String(v)); }, removeItem: (k) => void L.delete(k) };
let full = false;
globalThis.__sbRetryMs = 1;
const S = await import("../../workspace/signed-in.ts"), K = await import("./kept-for.ts"), O = await import("./open-model.ts");
let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };
const KEY = (n) => `sk-fake-${n}-0123456789`, OR = "openrouter", AT = "https://api.example.com/v1";
const as = (id) => S.setSignedInHere(id), afresh = () => { L.clear(); full = false; O.forgetKey(OR); O.forgetKey(AT); L.clear(); };
const old = (keys) => L.set("sb-open-model-keys-v1", JSON.stringify(keys));

// ---- each account its own
{
  afresh(); await as("ada"); O.setKey(OR, KEY("ada"), true); O.setKey(AT, KEY("tab"), false); K.allowAlways("tiny/a:free");
  const a = [O.keyFor(OR), O.keyFor(AT), O.keyRemembered(OR), O.keyRemembered(AT)];
  ok(a.join() === [KEY("ada"), KEY("tab"), true, false].join(), "a key is its account's: kept in the browser, or in the tab", a);
  await as(null); const out = [O.keyFor(OR), O.keyFor(AT), O.keyRemembered(OR), K.allowedAlways().length, K.typedBefore().length];
  await as("ben"); const ben = [O.keyFor(OR), O.keyFor(AT), O.keyRemembered(OR), K.allowedAlways().length, K.typedBefore().length, K.heldKey(OR)];
  ok(out.join() === ",,false,0,0" && ben.join() === ",,false,0,0,false", "…not used, nor shown, signed out or for another account", [out, ben]);
  O.setKey(OR, KEY("ben"), true); K.allowAlways("tiny/b:free"); O.forgetKey(AT); const own = O.keyFor(OR);
  await as("ada"); const back = [O.keyFor(OR), O.keyFor(AT), K.allowedAlways().join()];
  ok(own === KEY("ben") && back.join() === [KEY("ada"), "", "tiny/a:free"].join(), "…another's key takes nobody's place; the first one has theirs back, but for what was in the tab only", [own, back]);
  O.forgetKey(OR); await as("ben"); ok(O.keyFor(OR) === KEY("ben"), "…and forgetting theirs forgets no other");
  await as("ada"); O.setKey(OR, KEY("ada"), true); ok([KEY("ada"), KEY("ben")].every((k) => O.allKeys().includes(k)), "a provider's words are cleaned of every key there is, whoever's");
}
// ---- typed while nobody was signed in
{
  afresh(); O.setKey(OR, KEY("first"), true); O.setKey(AT, KEY("second"), true); const before = O.keyFor(OR);
  await as("ada"); const in1 = [O.keyFor(OR), K.typedBefore().join(), K.askedBefore()];
  ok(before === KEY("first") && in1.join() === ["", OR, AT, false].join(), "typed signed out: used then; once somebody is in it isn't, till they say", [before, in1]);
  K.takeKeys([OR]); K.nowAsked(); const took = [O.keyFor(OR), O.keyFor(AT), K.askedBefore(), K.typedBefore().join()];
  await as(null); const out = [O.keyFor(OR), O.keyFor(AT)]; await as("ben"); const ben = [O.keyFor(OR), K.typedBefore().join(), K.askedBefore()];
  ok(took.join() === [KEY("first"), "", true, AT].join() && out.join() === ["", KEY("second")].join() && ben.join() === ["", AT, false].join(), "…taken, it's that account's alone; what they didn't take stays as it was, and each account is asked once", [took, out, ben]);
  K.takeKeys([OR, "nothing"]); ok(O.keyFor(OR) === "" && K.typedBefore().join() === AT, "…only what was typed signed out can be taken");
}
// ---- kept by a page from before
{
  const got = [];
  for (const who of [[], ["ada"], ["ada", null], ["ada", "ben"]]) {
    afresh(); for (const w of who) await as(w); old({ [OR]: KEY("old") }); L.set("sb-open-model-allow-always", '["tiny/a:free"]'); K.placeOld();
    const now = [O.keyFor(OR), K.heldKey(OR), K.allowedAlways().length]; await as("ada"); got.push([...now, O.keyFor(OR), K.typedBefore().length, K.heldKey(OR), L.has("sb-open-model-keys-v1")].join());
  }
  ok(got[0] === [KEY("old"), false, 1, "", 1, false, false].join(), "from before, and nobody was ever signed in: nobody's, as if typed so", got[0]);
  ok(got[1] === [KEY("old"), false, 1, KEY("old"), 0, false, false].join() && got[2] === ["", false, 0, KEY("old"), 0, false, false].join(), "…one account was: it's theirs, also where it's signed out now", got.slice(1, 3));
  ok(got[3] === ["", true, 0, "", 0, true, false].join() && O.allKeys().includes(KEY("old")), "…several were: held, not used for any, and not deleted", got[3]);
  afresh(); await as("ada"); O.setKey(OR, KEY("new"), true); old({ [OR]: KEY("old"), [AT]: KEY("at") }); const two = [O.keyFor(OR), O.keyFor(AT), O.allKeys().includes(KEY("old"))];
  ok(two.join() === [KEY("new"), KEY("at"), true].join(), "…a page from before, still open, keeps one more: a key here isn't replaced, and none is lost", two);
  afresh(); await as("ada"); old({ [OR]: KEY("old") }); full = true; const no = [O.keyFor(OR), L.has("sb-open-model-keys-v1")]; full = false; const then = [O.keyFor(OR), L.has("sb-open-model-keys-v1")];
  ok(no.join() === [KEY("old"), true].join() && then.join() === [KEY("old"), false].join(), "…no room to write it: it stays where it was, and is theirs all the same", [no, then]);
}
// ---- not known who is signed in
{
  afresh(); await as("ada"); O.setKey(OR, KEY("ada"), true); K.allowAlways("tiny/a:free"); const asked = L.get("sagebrush-signed-in-asked");
  L.set("sagebrush-signed-in-asked", String(Math.floor(performance.timeOrigin) - 1000)); const start = [S.whoseNow(), O.keyFor(OR), O.setKey(AT, KEY("x"), true), K.allowedAlways().length];
  L.set("sagebrush-signed-in-asked", asked); const known = O.keyFor(OR); await S.doubtHere("ben", Date.now()); const doubt = [S.whoseNow(), O.keyFor(OR)];
  ok(start.join() === ",,false,0" && known === KEY("ada") && doubt.join() === ",", "no answer since the page was loaded, or a doubt: no key is used, and none kept", [start, known, doubt]);
  L.delete(S.DOUBT_KEY); ok(O.keyFor(OR) === KEY("ada") && !O.allKeys().includes(KEY("x")), "…and it's all there once it's known");
}
// ---- told of a change, once each
{
  afresh(); await as("ada"); const T = new EventTarget(); globalThis.addEventListener = T.addEventListener.bind(T); globalThis.dispatchEvent = T.dispatchEvent.bind(T);
  let n = 0; S.onWhose(() => n++); await as("ada"); const same = n; await as("ben"); const one = n; await as(null);
  ok(same === 0 && one === 1 && n === 2, "what shows something of a key is told when who is here changes, not at each answer", [same, one, n]);
}
// ---- a turn, as somebody else signs in
{
  afresh(); await as("ada"); const auths = []; let then = null;
  const srv = createServer((q, r) => { q.resume(); q.on("end", async () => { auths.push(q.headers.authorization ?? ""); await then?.(); r.writeHead(503, { "content-type": "application/json", "access-control-allow-origin": "*" }).end('{"error":{"message":"overloaded"}}'); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}/v1`;
  O.setKey(base, KEY("ada"), true); await as("ben"); O.setKey(base, KEY("ben"), true); await as("ada");
  const run = async () => { const t = { id: "c", entries: [{ kind: "user", text: "Hi", at: 1 }], openModel: { provider: "endpoint", base, model: "m", name: "M", tools: false } }, out = []; const om = O.openModels({ thread: () => t, save() {} }); await om.turn("Hi", (e) => out.push(e), "c").done; return JSON.stringify(out.filter((e) => e.type === "turn_error")); };
  then = () => as("ben"); const said = await run();
  ok(auths.length === 1 && auths[0] === `Bearer ${KEY("ada")}` && /has changed, so this turn was stopped/.test(said), "another account comes in as a request is out: not asked again, with either key, and the turn says why", [auths, said]);
  // (sent before the site has said who is signed in: it waits for that. An endpoint has the key then, once it's the same one)
  then = null; const T = new EventTarget(); globalThis.addEventListener = T.addEventListener.bind(T); globalThis.removeEventListener = T.removeEventListener.bind(T); globalThis.dispatchEvent = T.dispatchEvent.bind(T);
  const start = async (m, who) => { L.set("sagebrush-signed-in-asked", String(Math.floor(performance.timeOrigin) - 1000)); const t = { id: "c", entries: [{ kind: "user", text: "Hi", at: 1 }], openModel: { name: "M", tools: false, ...m } }, out = []; const om = O.openModels({ thread: () => t, save() {}, who }), run = om.turn("Hi", (e) => out.push(e), "c"); return { run, out, errors: () => out.filter((e) => e.type === "turn_error").map((e) => e.message).join(), end: () => out.at(-1)?.outcome }; };
  const END = { provider: "endpoint", base, model: "m" }, nap = (ms) => new Promise((r) => setTimeout(r, ms));
  await as("ada"); auths.length = 0; let say; const answer = () => new Promise((r) => { say = async (id) => { await as(id); r(); }; });
  const e1 = await start(END, answer); await nap(100); const w1 = [auths.length, e1.end()]; await say("ada"); await e1.run.done;
  ok(w1.join() === "0," && auths.length > 1 && auths.every((a) => a === `Bearer ${KEY("ada")}`) && !/known yet|has changed/.test(e1.errors()), "an endpoint, sent before it's known who is signed in: it waits, then goes with their key, every request", [w1, auths, e1.errors()]);
  O.setKey(OR, "", false); const o1 = await start({ provider: "openrouter", model: "a/b" }, answer); await nap(100); const w2 = o1.end(); await say("ada"); await o1.run.done;
  O.setKey(OR, KEY("ada"), true); L.set("sb-open-model-openrouter", base); auths.length = 0; const o2 = await start({ provider: "openrouter", model: "a/b" }, answer); await nap(100); const w3 = auths.length; await say("ada"); await o2.run.done;
  ok(w2 === undefined && /needs your key/.test(o1.errors()) && w3 === 0 && auths.length > 0 && auths.every((a) => a === `Bearer ${KEY("ada")}`) && !/known yet|has changed/.test(o2.errors()), "…OpenRouter too: it waits, and then says what is so", [w2, o1.errors(), w3, auths, o2.errors()]);
  const s1 = await start(END, () => new Promise(() => {})); await nap(50); const t0 = Date.now(); s1.run.interrupt(); await s1.run.done;
  ok(s1.end() === "interrupted" && Date.now() - t0 < 1000 && !s1.errors(), "…Stop while it waits: over at once", [s1.out]);
  auths.length = 0; const n1 = await start(END, async () => {}); then = async () => { then = null; await as("ada"); }; await n1.run.done;
  const n2 = await start({ provider: "openrouter", model: "a/b" }, async () => {}); await n2.run.done;
  ok(auths.length > 1 && auths.every((a) => !a.includes("sk-")) && !/has changed/.test(n1.errors()) && /isn't known yet/.test(n2.errors()), "the site can't be reached: an endpoint is asked without a key, also once the same account is known again; OpenRouter isn't, and that is said", [auths, n1.errors(), n2.errors()]);
  auths.length = 0; const b1 = await start(END, answer); await nap(50); await say("ben"); await b1.run.done; await as("ada"); const b2 = await start(END, async () => {}); then = async () => { then = null; await as("ben"); }; await b2.run.done;
  ok(auths.length === 1 && !auths[0].includes("sk-") && /has changed/.test(b1.errors()) && /has changed/.test(b2.errors()), "…and it turns out to be another account: stopped, whether before the first request or after it", [auths, b1.errors(), b2.errors()]);
  srv.close();
}
// ---- a key kept in the browser, replaced by one for this tab
{
  afresh(); await as("ada"); O.setKey(OR, KEY("kept"), true); O.setKey(OR, KEY("tab"), false);
  ok(O.keyFor(OR) === KEY("tab") && !O.keyRemembered(OR) && ![...L.values()].some((v) => v.includes(KEY("kept")) || v.includes(KEY("tab"))), "a kept key replaced by one for this tab only: the kept one is gone from the browser's storage", [...L.values()]);
}
console.log(failures ? `FAIL: ${failures}` : "ok: open models' keys");
process.exit(failures ? 1 : 0);
