// ci: web-runner order=610 runner=bun
// Whose an open model's key is (kept-for.ts): the account's that was signed in as it was typed, used by it alone; typed signed
// out, nobody's; kept before keys said whose they are, no one's: both offered, and an account's once the person says so. The
// same for the leave to train on the prompts. Nothing is used, asked with or kept while it isn't known who is signed in. A
// turn is of whoever sent its message, and ends when somebody else is here. With this test's own storage, at random too.
//   bun web/agents/om/test-om-keys.mjs [seed [runs]]
import { createServer } from "node:http";
// (this browser's storage: `room`, how many characters fit; and its events, in one page)
const L = new Map(), size = () => [...L].reduce((n, [k, v]) => n + k.length + v.length, 0);
let room = Infinity;
globalThis.localStorage = { getItem: (k) => L.get(k) ?? null, setItem: (k, v) => { v = String(v); const more = L.has(k) ? v.length - L.get(k).length : k.length + v.length; if (more > 0 && size() + more > room) throw new Error("full"); L.set(k, v); }, removeItem: (k) => void L.delete(k) };
const T = new EventTarget();
for (const f of ["addEventListener", "removeEventListener", "dispatchEvent"]) globalThis[f] = T[f].bind(T);
globalThis.__sbRetryMs = 1;
const S = await import("../../workspace/signed-in.ts"), K = await import("./kept-for.ts"), O = await import("./open-model.ts"), { ChatSession } = await import("../../workspace/agent-chat/session.ts");
let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 900) : "")); if (!c) failures++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const KEY = (n) => `sk-fake-${n}-0123456789`, OR = "openrouter", AT = "https://api.example.com/v1", V1 = "sb-open-model-keys-v1", V2 = "sb-open-model-keys-v2", OLD_ALWAYS = "sb-open-model-allow-always", ASKED = "sagebrush-signed-in-asked";
{ // (what can't be a key: said for what it is)
  const good = "sk-or-v1-" + "a1b2c3d4".repeat(8), at = (x) => good.slice(0, 20) + x + good.slice(20), bad = [" ", "\n", "\u00a0", "\u200b", "\u2014", "\u00e9"];
  ok(bad.every((x) => !O.keyAllowed(OR, at(x)) && !O.keyAllowed("http://localhost:11434/v1", at(x))) && O.keyAllowed(OR, ` ${good}\n`) && O.keyAllowed("http://localhost:11434/v1", "ollama"), "a key with a space, a line break or a letter no key has in the middle isn't taken; around it they do nothing");
  ok(bad.slice(0, 4).every((x) => /space or a line break/.test(O.notAKey(at(x)))) && /no key has \(\u2014\)/.test(O.notAKey(at("\u2014"))) && O.notAKey("abc") === O.NOT_A_KEY && !bad.some((x) => O.notAKey(at(x)).includes("a1b2")), "...which is said, and nothing of the key", bad.map((x) => O.notAKey(at(x))));
}
const as = (id) => S.setSignedInHere(id), nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** No page has had the site's answer since this one was loaded. */
const unknown = () => L.set(ASKED, String(Math.floor(performance.timeOrigin) - 60_000));
const afresh = async () => { room = Infinity; L.clear(); for (const w of ["ada", "ben", null]) { await as(w); for (const s of [OR, AT]) O.forgetKey(s); } L.clear(); };
const old = (keys, always) => { L.set(V1, JSON.stringify(keys)); if (always) L.set(OLD_ALWAYS, JSON.stringify(always)); };
const has = () => [O.keyFor(OR), O.keyFor(AT)], offers = () => K.offered().keys.join();

// ---- each account its own
{
  await afresh(); await as("ada"); O.setKey(OR, KEY("ada"), true); O.setKey(AT, KEY("tab"), false); K.allowAlways("tiny/a:free");
  const a = [...has(), O.keyRemembered(OR), O.keyRemembered(AT)];
  ok(same(a, [KEY("ada"), KEY("tab"), true, false]), "a key is its account's: kept in the browser, or in the tab", a);
  await as(null); const out = [...has(), O.keyRemembered(OR), K.allowedAlways().length, offers()];
  await as("ben"); const ben = [...has(), O.keyRemembered(OR), K.allowedAlways().length, offers()];
  ok(same(out, ["", "", false, 0, ""]) && same(ben, out), "…not used, shown, nor offered, signed out or for another account", [out, ben]);
  O.setKey(OR, KEY("ben"), true); K.allowAlways("tiny/b:free"); O.forgetKey(AT); const own = O.keyFor(OR);
  await as("ada"); const back = [...has(), K.allowedAlways()];
  ok(own === KEY("ben") && same(back, [KEY("ada"), KEY("tab"), ["tiny/a:free"]]), "…another's key takes nobody's place: the first one has theirs back", [own, back]);
  O.forgetKey(OR); await as("ben"); ok(O.keyFor(OR) === KEY("ben"), "…and forgetting theirs forgets no other");
  await as("ada"); O.setKey(OR, KEY("ada"), true); ok([KEY("ada"), KEY("ben")].every((k) => O.allKeys().includes(k)), "a provider's words are cleaned of every key there is, whoever's");
}
// ---- typed while nobody was signed in
{
  await afresh(); await as(null); O.setKey(OR, KEY("first"), true); O.setKey(AT, KEY("second"), false); const before = has();
  await as("ada"); const in1 = [has(), offers(), K.askedBefore()];
  ok(same(before, [KEY("first"), KEY("second")]) && same(in1, [["", ""], `${OR},${AT}`, false]), "typed signed out: used then; once somebody is in it's offered, and not used", [before, in1]);
  const did = K.take({ keys: [OR] }); K.nowAsked(); const took = [did, has(), K.askedBefore(), offers()];
  await as(null); const out = has(); await as("ben"); const ben = [has(), offers(), K.askedBefore()];
  ok(same(took, [true, [KEY("first"), ""], true, AT]) && same(out, ["", KEY("second")]) && same(ben, [["", ""], AT, false]), "…taken, it's that account's alone; what they didn't take stays as it was, and each is asked once", [took, out, ben]);
  K.take({ keys: [OR, "nothing"] }); const none = [has(), O.allKeys().includes(KEY("first"))]; await as("ada"); O.setKey(AT, KEY("own"), true); K.take({ keys: [AT, OR] });
  const mine = has(); await as(null); ok(same(none, [["", ""], true]) && same(mine, [KEY("first"), KEY("own")]) && same(has(), ["", KEY("second")]), "…only what is offered can be taken: not another's, nor in place of one's own", [none, mine, has()]);
}
// ---- kept by a page from before: whoever was here, nobody is given it without a question
{
  const got = [];
  for (const who of [[null], ["ada"], ["ada", null], ["ada", "ben"]]) {
    await afresh(); for (const w of who) await as(w); old({ [OR]: KEY("old") }, ["tiny/a:free"]);
    const at = [O.keyFor(OR), offers(), K.allowedAlways().length, K.offered().always.length, K.askedBefore(), O.allKeys().includes(KEY("old"))], done = K.take(K.offered());
    got.push([at, done, O.keyFor(OR), K.allowedAlways().length, offers(), K.offered().always.length, L.has(V1) || L.has(OLD_ALWAYS)]);
  }
  ok(got.every((g) => same(g, [["", OR, 0, 1, false, true], true, KEY("old"), 1, "", 0, false])), "a key and an \"always allow\" from before: never used, whether nobody, one or more accounts were here; offered; taken, they're theirs alone", got);
  await afresh(); await as("ada"); await as("ben"); old({ [OR]: KEY("one") }); K.take(K.offered()); old({ [OR]: KEY("two") }); const two = [O.keyFor(OR), offers()]; await as("ada"); const ada = [O.keyFor(OR), offers()];
  await as("ben"); O.forgetKey(OR); const gone = [O.keyFor(OR), offers()]; K.take({ keys: [OR] });
  ok(same([two, ada, gone, O.keyFor(OR)], [[KEY("one"), ""], ["", OR], ["", OR], KEY("two")]), "…a page from before, still open, keeps another one for the same place: neither is lost", [two, ada, gone, O.keyFor(OR)]);
}
// ---- the browser's storage is full
{
  await afresh(); await as("ada"); old({ [OR]: KEY("old") }, ["tiny/a:free"]); room = size(); const before = L.get(V1);
  const no = [K.take(K.offered()), O.keyFor(OR), offers(), K.allowedAlways().length, K.offered().always.length, L.get(V1) === before]; room = Infinity; const yes = [K.take(K.offered()), O.keyFor(OR), offers(), K.allowedAlways().length];
  ok(same(no, [false, "", OR, 0, 1, true]) && same(yes, [true, KEY("old"), "", 1]), "no room: it can't be taken, that is told, and it's offered still", [no, yes]);
  room = size(); O.forgetKey(OR); const gone = [O.keyFor(OR), O.allKeys().length]; room = Infinity; ok(same([...gone, O.keyFor(OR), offers()], ["", 0, "", ""]), "…Forget forgets all the same, for good", [gone, O.keyFor(OR), offers()]);
  O.setKey(OR, KEY("was"), true); room = size(); const kept = O.setKey(OR, KEY("a-longer-one"), true), now = [O.keyFor(OR), O.keyRemembered(OR), O.allKeys().includes(KEY("was"))];
  await afresh(); await as("ada"); K.allowAlways("tiny/a:free"); room = size(); const always = [K.allowAlways("tiny/b:free"), K.allowAlways("tiny/a:free"), K.allowedAlways()]; room = Infinity;
  ok(same(always, [false, true, ["tiny/a:free"]]), "…\"always allow\" for one more model isn't kept, and that is told; one that is allowed already stays so", always);
  ok(kept && same(now, [KEY("a-longer-one"), false, false]), "…a longer key in place of a kept one: kept in this tab, and the one before is gone", [kept, now]);
}
// ---- not known who is signed in
{
  await afresh(); await as("ada"); O.setKey(OR, KEY("ada"), true); K.allowAlways("tiny/a:free"); unknown(); const start = [S.whoseNow(), O.keyFor(OR), O.setKey(AT, KEY("x"), true), K.allowedAlways().length, K.allowAlways("b"), offers()];
  let asks = ""; try { O.keyForTurn(OR, K.sender())(); } catch (e) { asks = e.message; }
  await as("ada"); const known = O.keyFor(OR); await S.doubtHere("ben", Date.now()); const doubt = [S.whoseNow(), O.keyFor(OR)];
  ok(same(start, [null, "", false, 0, false, ""]) && known === KEY("ada") && same(doubt, [null, ""]) && /^It isn't known yet/.test(asks), "no answer since the page was loaded, or a doubt: no key is used, and none kept", [start, known, doubt, asks]);
  L.delete(S.DOUBT_KEY); ok(O.keyFor(OR) === KEY("ada") && !O.allKeys().includes(KEY("x")), "…and it's all there once it's known");
  await afresh(); old({ [OR]: KEY("old") }); const first = [S.whoseNow(), O.keyFor(OR), offers(), O.setKey(AT, KEY("x"), true)]; S.noAccounts(Date.now()); const site = [S.whoseNow(), O.setKey(AT, KEY("x"), true), O.keyFor(AT)];
  L.clear(); await as("ada"); unknown(); S.noAccounts(Date.now());
  ok(same(first, [null, "", "", false]) && same(site, ["", true, KEY("x")]) && S.whoseNow() === null, "…also where no account was ever in; a site that has none says so, and then nobody is", [first, site, S.whoseNow()]);
}
// ---- an account is deleted: all of its own goes, with a full storage too; nobody's and another's stay
{
  await afresh(); await as(null); O.setKey(AT, KEY("nobodys"), true); const m = { model: "tiny/a:free", allowCollection: true }, m2 = { ...m }, hash = {};
  for (const w of ["ada", "ben"]) { await as(w); hash[w] = S.signedInHere(); O.setKey(OR, KEY(w), true); O.setKey(AT, KEY(`${w}-tab`), false); K.allowAlways("tiny/b:free"); K.nowAsked(); K.allowTraining(m, w === "ada"); K.allowTraining(m2, w === "ben"); }
  await as("ada"); const out = [await as(null), K.theirKey(OR)], ada0 = (await as("ada"), has()); await as(null); room = size();
  const did = [K.forgetAccount?.(hash.ada, [m, m2, { model: "x" }]), K.forgetAccount?.(hash.ada, [m, m2]), K.forgetAccount?.("", [m])]; room = Infinity;
  const left = [...L].filter(([k]) => k.startsWith("sb-open-model")).some(([, v]) => v.includes(hash.ada)) || O.allKeys().some((k) => k.includes("ada")), nobody = O.keyFor(AT);
  await as("ada"); const ada = [has(), K.allowedAlways().length, K.askedBefore(), K.mayTrain(m), K.mayTrain(m2), offers()]; await as("ben"); const ben = [has(), K.allowedAlways().length, K.askedBefore(), K.mayTrain(m), K.mayTrain(m2)];
  ok(out[1] === null && same(ada0, [KEY("ada"), KEY("ada-tab")]) && same(did, [true, false, false]) && !left && nobody === KEY("nobodys") && same(ada, [["", ""], 0, false, false, false, AT]) && same(ben, [[KEY("ben"), KEY("ben-tab")], 1, true, false, true]) && same([m.allowBy, m.refusedBy, m2.allowBy, m2.refusedBy], [undefined, [hash.ben], [hash.ben], undefined]),
    "an account is deleted: its keys, also the tab's, what it allowed and that it was asked are gone; signed out of, it has them still; nobody else's change", [ada0, did, left, nobody, ada, ben, m, m2]);
}
// Another tab missed the deletion notification, even with the same id signed in again.
{
  await afresh(); await as("ada"); O.setKey(OR, KEY("sleeping"), false);
  const who = S.signedInHere(), sleeping = new Map(K.tabKeys());
  const t = { omWriters: [who] };
  room = size(); await as(null); K.forgetAccount(who, [], [t]); room = Infinity;
  await as("ada"); K.shareTabKeys(sleeping);
  const stale = O.keyFor(OR);
  O.setKey(OR, KEY("fresh"), false);
  ok(!stale && O.keyFor(OR) === KEY("fresh") && same(t.omWriters, ["?"]), "a sleeping tab drops the key after deletion, including with full storage, and accepts a fresh key", [!!stale, t]);
}
// The page and the lazy module may each have a map. A missed deletion can't travel with a key to the other map.
{
  await afresh(); await as("ada"); O.setKey(OR, KEY("earlier"), false);
  const sleeping = new Map(K.tabKeys()), who = S.signedInHere();
  K.forgetAccount(who);
  K.shareTabKeys(sleeping); K.shareTabKeys(new Map());
  ok(!O.keyFor(OR), "sharing a sleeping tab's keys after deletion cannot give an old key a fresh mark");
}
// ---- told of a change, once each
{
  await afresh(); await as("ada"); let n = 0; const off = S.onWhose(() => n++); await as("ada"); const same0 = n; await as("ben"); const one = n; await as(null); off();
  ok(same0 === 0 && one === 1 && n === 2, "what shows something of a key is told when who is here changes, not at each answer", [same0, one, n]);
}
// ---- the turns and the key's credit, at stand-ins
{
  const seen = [], lists = []; let then = null, reply = null;
  const said = 'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":null}]}\n\ndata: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const srv = createServer((q, r) => {
    const auth = q.headers.authorization ?? "";
    // Keep every price lookup across turns, with what was known when the request arrived.
    if (q.url.endsWith("/models")) {
      lists.push({ method: q.method, known: S.whoseNow() !== null, auth });
      return r.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}');
    }
    let b = ""; q.on("data", (c) => (b += c)); q.on("end", async () => {
      seen.push({ url: q.url, auth, body: b }); await then?.();
      if (q.url.endsWith("/key")) return r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: { limit: 2, limit_remaining: 1 } }));
      if (reply === "ok") return r.writeHead(200, { "content-type": "text/event-stream" }).end(said);
      r.writeHead(reply ? 400 : 503, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: reply ?? "overloaded" } }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}/v1`, free = `http://localhost:${srv.address().port}/v1`;
  const END = { provider: "endpoint", base, model: "m" }, ROUTER = { provider: "openrouter", model: "a/b" }, auths = () => seen.map((x) => x.auth), clean = () => { seen.length = 0; then = reply = null; };
  const seed = async () => { await afresh(); clean(); L.set("sb-open-model-openrouter", base); for (const w of ["ben", "ada"]) { await as(w); O.setKey(base, KEY(w), true); O.setKey(OR, KEY(w), true); } };
  /** A turn begun now, with no earlier messages. `who`: the page asking the site; `by`: who sent it, else whoever is here. */
  const start = (m, who, by, writers) => { const t = { omWriters: writers, id: "c", entries: [], openModel: { name: "M", tools: false, ...m } }, out = [], om = O.openModels({ thread: () => t, save() {}, ...(who ? { who } : {}) }), run = om.turn("Hi", (e) => out.push(e), "c", undefined, by); return { run, t, out, errors: () => out.filter((e) => e.type === "turn_error").map((e) => e.message).join(), end: () => out.at(-1)?.outcome }; };
  let say; const answer = () => new Promise((r) => { say = async (id) => { await as(id); r(); }; });

  await seed(); then = () => as("ben"); const a = start(END); await a.run.done;
  ok(same(auths(), [`Bearer ${KEY("ada")}`]) && /has changed, so this turn was stopped/.test(a.errors()), "another account comes in as a request is out: not asked again, with either key, and the turn says why", [auths(), a.errors()]);
  await seed(); unknown(); const e1 = start(END, answer); await nap(100); const w1 = [seen.length, e1.end()]; await say("ada"); await e1.run.done;
  ok(same(w1, [0, null]) && seen.length > 1 && auths().every((x) => x === `Bearer ${KEY("ada")}`) && /overloaded|503/.test(e1.errors()), "an endpoint, sent before it's known who is signed in: it waits, then goes with their key, every request", [w1, auths(), e1.errors()]);
  await seed(); O.forgetKey(OR); unknown(); const o1 = start(ROUTER, answer); await nap(100); const w2 = o1.end(); await say("ada"); await o1.run.done;
  ok(w2 === undefined && seen.length === 0 && /needs your key/.test(o1.errors()), "…OpenRouter waits, then asks for the missing key without sending a chat request", [w2, auths(), o1.errors()]);
  await seed(); unknown(); const o2 = start(ROUTER, answer); await nap(100); const w3 = seen.length; await say("ada"); await o2.run.done;
  ok(w3 === 0 && seen.length > 0 && auths().every((x) => x === `Bearer ${KEY("ada")}`), "…OpenRouter waits, then sends every chat request with that account's key", [w3, auths(), o2.errors()]);
  await afresh(); clean(); L.set("sb-open-model-openrouter", base); old({ [OR]: KEY("old") }); const f1 = start(ROUTER, answer); await nap(100); const w4 = [seen.length, f1.end()]; await say(null); await f1.run.done;
  ok(same(w4, [0, null]) && seen.length === 0 && /use the one from before/.test(f1.errors()), "…also where no account was ever in, with a key from before: nothing is sent, and it says what to do", [w4, auths(), f1.errors()]);
  await seed(); unknown(); const s1 = start(END, () => new Promise(() => {})); await nap(50); const t0 = Date.now(); s1.run.interrupt(); await s1.run.done;
  ok(s1.end() === "interrupted" && Date.now() - t0 < 1000 && !s1.errors(), "…Stop while it waits: over at once", [s1.out]);
  await seed(); unknown(); const n1 = start(END, async () => {}), n2 = start(ROUTER, async () => {}); await n1.run.done; await n2.run.done; const keyed = seen.length;
  const n3 = start({ ...END, base: free }, async () => {}); then = async () => { then = null; await as("ada"); }; await n3.run.done;
  ok(keyed === 0 && [n1, n2].every((x) => /^It isn't known yet who is signed in here/.test(x.errors())) && seen.length > 1 && auths().every((x) => x === "") && !/has changed/.test(n3.errors()), "the site can't be reached: what takes a key isn't asked, and that is said; a server that has none is, also once it's known who is here", [n1.errors(), n2.errors(), auths(), n3.errors()]);
  await seed(); unknown(); const b1 = start(END, answer); await nap(50); await say("ben"); await b1.run.done;
  ok(seen.length === 0 && /has changed/.test(b1.errors()), "…it turns out to be another account: stopped", [auths(), b1.errors()]);

  // (a message is of who sent it, however late its turn begins)
  await seed(); const mine = K.sender(); await as("ben"); const l1 = start(END, undefined, mine); await l1.run.done;
  await afresh(); clean(); const nobody = K.sender(), at0 = nobody(); await as("ada"); O.setKey(base, KEY("ada"), true); await as("ben"); O.setKey(base, KEY("ben"), true); const l2 = start(END, undefined, nobody); await l2.run.done;
  ok(seen.length === 0 && [l1, l2].every((x) => /has changed/.test(x.errors())) && at0 === null, "sent by one account and begun once another is in: not sent with that one's key, also by the first ever in", [auths(), l1.errors(), l2.errors()]);
  {
    // (one that waits for the turn before it; and Retry, by whoever presses it)
    await seed(); const by = [], ends = [];
    const page = new ChatSession({ load: () => null, store() {}, pairing: () => null, changed() {}, emitted() {}, notSent() {}, inPage: () => true, mayDemo: () => true, localAgent: () => "M in browser", sender: () => K.sender(),
      demo: (_p, emit, _c, _o, b) => { by.push(b()); emit({ type: "turn_started" }); return { interrupt() {}, answer() {}, done: new Promise((r) => ends.push(() => { emit({ type: "turn_finished", outcome: "error" }); r(); })) }; } });
    page.submit("one", "sent"); page.submit("two", "queued"); const ada = S.signedInHere(); await as("ben"); ends[0](); await nap(20); ends[1]?.(); await nap(20); const c = page.current(); page.retry(c, c.entries.find((e) => e.text === "two"));
    ok(same(by, [ada, ada, S.signedInHere()]), "…also one that waited for the turn before it; sent again (Retry), it's of whoever does", by);
  }
  // (what a server says is cleaned of the key it was asked with, and of no word of its own)
  await afresh(); clean(); await as(null); reply = "none of the models here is called m"; const k1 = start(END); await k1.run.done; ok(/none of the models here/.test(k1.errors()) && auths()[0] === "", "a server that takes no key: its words stay as they are", [auths(), k1.errors()]);

  // ---- leave to train on the prompts
  await seed(); reply = "ok"; const leave = { ...ROUTER, model: "tiny/a:free", allowCollection: true }, sent = () => seen.map((x) => JSON.parse(x.body).provider?.data_collection);
  K.allowAlways("tiny/a:free"); const p1 = start(leave); await p1.run.done; const one = [sent(), p1.out.some((e) => e.type === "attention")];
  await as("ben"); clean(); reply = "ok"; const p2 = start(leave), card = async (p) => { for (let i = 0; i < 200; i++) { const c = p.out.find((e) => e.type === "attention"); if (c) return c; await nap(10); } }; const c2 = await card(p2), w5 = seen.length; if (c2) p2.run.answer(c2.id, false); await p2.run.done; const two = [w5, c2?.state, sent()];
  ok(same(one, [["allow"], false]) && same(two, [0, "open", ["deny"]]), "a model one account always allows to train on its prompts: another one in that chat is asked, and not allowed, it isn't", [one, two]);
  clean(); reply = "ok"; const p3 = start(leave), c3 = await card(p3); if (c3) p3.run.answer(c3.id, true); await p3.run.done; const three = [sent(), p3.t.openModel.allowBy?.length]; clean(); reply = "ok";
  const chat = { ...p3.t.openModel }; await as("ada"); const p4 = K.mayTrain({ ...chat, model: "tiny/other:free" }); await as("ben"); const p5 = start(chat); await p5.run.done;
  ok(same([three, p4, sent(), p5.out.some((e) => e.type === "attention")], [[["allow"], 1], false, ["allow"], false]), "…allowed for the chat: from then on, for them alone", [three, p4, sent()]);
  {
    // Another tab saves the same model while the question is open. The answer belongs on that copy.
    await seed(); reply = "ok";
    const p = start(leave), q = await card(p);
    p.t.openModel = structuredClone(p.t.openModel);
    if (q) p.run.answer(q.id, false);
    await p.run.done;
    ok(q && same(p.t.openModel.refusedBy, [S.signedInHere()]) && same(sent(), ["deny"]), "Don't allow stays on the chat after another tab replaced its model", [p.t.openModel, sent()]);

    const pick = { ...leave };
    K.allowTraining(pick, true);
    O.openModels({ thread: () => p.t, save() {} }).set(p.t, pick);
    ok(K.maySendTraining(p.t.openModel, p.t.omWriters) && !p.t.openModel.refusedBy, "explicitly allowing the same model in the picker replaces my refusal", p.t.openModel);
  }
  {
    // A second request in the same turn has to check again.
    await seed(); reply = "ok";
    const m = { ...leave }; K.allowTraining(m, true);
    const p = start(m);
    then = () => {
      then = null;
      p.t.openModel = structuredClone(p.t.openModel);
      K.allowTraining(p.t.openModel, false);
      p.run.steer("one more");
    };
    await p.run.done;
    ok(same(sent(), ["allow", "deny"]), "a refusal in another tab applies to the next request of the running turn", sent());
  }
  // A tick of my own cannot opt in earlier writers. Check the actual provider request and what the chat says.
  for (const kind of ["old", "no-reply", "refused", "unanswered", "cleared", "off"]) {
    await seed(); reply = "No endpoints found matching your data policy";
    const model = { ...leave };
    K.allowTraining(model, kind !== "off");
    await as("ben");
    const writers = kind === "old" || kind === "no-reply" ? undefined : [S.signedInHere()];
    if (kind === "refused") K.allowTraining(model, false);
    await as("ada");
    const t = { id: "c", openModel: { ...model, name: "M", tools: false }, omWriters: writers, entries: [
      { kind: "user", id: "u1", text: "earlier", mode: "sent", time: 1 },
      { kind: "turn", turn_id: "t1", outcome: "completed", parts: [] },
    ] };
    if (kind === "no-reply") t.entries.pop();
    if (kind === "cleared") t.entries.push({ kind: "user", id: "clear", text: "Context cleared", mode: "note", marker: "context-cleared" });
    t.entries.push({ kind: "user", id: "u2", text: "now", mode: "sent", time: 2 });
    const out = [], om = O.openModels({ thread: () => t, save() {} });
    await om.turn("now", (e) => out.push(e), "c").done;
    const error = out.find(e => e.type === "turn_error");
    const explains = kind === "off" ? /Allow it in this model's settings/.test(error?.message) :
      /hasn't allowed training.*before that was recorded.*Start a new chat for it, or pick another model/.test(error?.message);
    ok(same(sent(), ["deny"]) && error?.code === "no_provider" && explains, `data policy (${kind}): explain what can be changed`, [sent(), error]);
  }
  // (one chat, kept as it is from turn to turn: each account's answer is its own, for this chat and with "always")
  const each = [];
  for (const how of ["chat", "always"]) {
    await seed(); let writers, m = { ...leave }; if (how === "always") K.allowAlways(m.model); else K.allowTraining(m, true);
    const turn = async (who, answer) => {
      await as(who); O.setKey(OR, KEY(who), true); clean(); reply = "ok"; const p = start(m, undefined, undefined, writers); let asked = null;
      await Promise.race([p.run.done, card(p).then((c) => { asked = c ?? null; if (c) p.run.answer(c.id, answer); })]); await p.run.done;
      writers = p.t.omWriters; m = JSON.parse(JSON.stringify(p.t.openModel)); return `${who} ${asked ? "asked " : ""}${sent()}`;
    };
    const tick = async (who, v) => { await as(who); K.allowTraining(m, v); };
    const got = [await turn("ada"), await turn("ben", false), await turn("ada"), await turn("ben"), await turn("cy", true), await turn("cy")];
    await tick("ada", false); got.push(await turn("ada"), await turn("cy"), await turn("ben")); await tick("ada", true); await tick("ben", true); got.push(await turn("ada"), await turn("ben"), await turn("dee", false), await turn("dee"));
    unknown(); K.allowTraining(m, false); got.push(K.mayTrain(m)); got.push(await turn("ada"));
    each.push(got);
  }
  ok(each.every((g) => same(g, ["ada allow", "ben asked deny", "ada deny", "ben deny", "cy asked deny", "cy deny", "ada deny", "cy deny", "ben deny", "ada allow", "ben allow", "dee asked deny", "dee deny", false, "ada deny"])), "…each account answers once, and the request needs permission from every writer", each);
  {
    // (a free model that is rate-limited, and the chat goes on with its paid version: nobody has allowed that one anything)
    const m = { ...leave }; await seed(); K.allowTraining(m, true); await as("ben"); K.allowTraining(m, false); const two = [m.allowBy?.length, m.refusedBy?.length]; K.forgetTraining?.(m);
    ok(same([two, m], [[1, 1], { ...ROUTER, model: "tiny/a:free" }]), "…another model in its place: no answer is left", [two, m]);
  }

  {
    // A clone from before writers were recorded still sends its summary on its very first request.
    await seed(); reply = "ok"; K.allowAlways(ROUTER.model);
    const p = start({ ...ROUTER, allowCollection: true, preamble: "earlier words" });
    await p.run.done;
    ok(same(sent(), ["deny"]) && seen.some(x => x.body?.includes("earlier words")), "a summary with unknown writers cannot be opted in by the next writer", sent());
  }

  {
    // Nobody was asked when the chat began with training off. The next writer turning it on cannot opt in the first.
    await seed(); reply = "ok";
    const first = start(ROUTER); await first.run.done;
    await as("ben"); const t = first.t, om = O.openModels({ thread: () => t, save() {} });
    K.allowTraining(t.openModel, true);
    await om.turn("second", () => {}, "c").done;
    await as("ada"); K.allowAlways(ROUTER.model); await as("ben");
    await om.turn("third", () => {}, "c").done;
    ok(same(sent(), ["deny", "deny", "allow"]), "a writer who never opted in, then allowed it for that model", sent());
    await as("ada"); K.allowTraining(t.openModel, false);
    await as("ben"); om.set(t, { ...ROUTER, name: "M", tools: false });
    await om.turn("fourth", () => {}, "c").done;
    const before = [t.openModel.allowBy?.length, t.openModel.refusedBy?.length, sent()[3]];
    om.set(t, { ...ROUTER, model: "another" });
    ok(same(before, [1, 1, "deny"]) && !t.openModel.allowBy && !t.openModel.refusedBy, "a fresh pick of the same paid model keeps both answers until the model changes", before);
  }

  {
    await seed(); reply = "ok";
    const { mergeThread } = await import("../../workspace/agent-chat/thread-merge.ts");
    const t = { id: "t", title: "t", entries: [], artifacts: [], applied_seq: 0, openModel: { ...ROUTER, name: "M", tools: false } };
    K.allowTraining(t.openModel, true);
    const mine = { ...t, omWriters: [S.signedInHere()] };
    await as("ben"); const theirs = { ...t, omWriters: [S.signedInHere()] };
    await as("ada");
    for (const chat of [mergeThread(t, mine, theirs), mergeThread(t, theirs, mine)]) {
      const om = O.openModels({ thread: () => chat, save() {} });
      await om.turn("both", () => {}, chat.id).done;
    }
    ok(same(sent(), ["deny", "deny"]), "one writer in each tab, neither merge order drops the other writer", sent());
    const old = { ...t, entries: [{ kind: "user", mode: "sent", text: "from an older tab", id: "u" }] };
    const joined = [mergeThread(t, old, mine), mergeThread(t, mine, old)];
    ok(joined.every(c => c.omWriters.includes("?") && !K.maySendTraining(c.openModel, c.omWriters)), "a message from an older tab counts even when the other tab already has writers", joined.map(c => c.omWriters));
    const before = { ...t, omWriters: [...mine.omWriters, ...theirs.omWriters] };
    const deleted = structuredClone(before), stale = { ...before, title: "renamed" };
    K.forgetAccount(theirs.omWriters[0], [deleted.openModel], [deleted]);
    const both = [mergeThread(before, stale, deleted), mergeThread(before, deleted, stale)];
    ok(both.every(c => same(c.omWriters, ["?", ...mine.omWriters].sort())), "a stale save after account deletion cannot put the old writer back", both.map(c => c.omWriters));
  }

  // ---- what is left of a key: asked with it and shown for whoever is here, and no one after them
  await seed(); const shown = []; unknown(); O.askCredit(KEY("typed-u"), (i) => shown.push(i)); await nap(50); const u = [seen.length, shown.length]; await as("ada");
  then = () => as("ben"); O.askCredit(KEY("typed-a"), (i) => shown.push(i)); await nap(150); const late = [seen.length, shown.length]; then = null; O.askCredit(KEY("typed-b"), (i) => shown.push(i)); await nap(150);
  ok(same(u, [0, 0]) && same(late, [1, 0]) && shown.length === 1 && shown[0]?.remaining === 1, "a key's credit: not asked for while it isn't known who is here, nor shown once somebody else is", [u, late, shown]);
  ok(lists.length > 0 && lists.every((x) => x.method === "GET" && !x.auth), "the price list is fetched by GET without a key", lists);
  ok(lists.every((x) => x.known), "even the price list waits until it is known who is signed in", lists);
  srv.close();
}
// ---- a key kept in the browser, replaced by one for this tab
{
  await afresh(); await as("ada"); O.setKey(OR, KEY("kept"), true); O.setKey(OR, KEY("tab"), false);
  ok(O.keyFor(OR) === KEY("tab") && !O.keyRemembered(OR) && ![...L.values()].some((v) => v.includes(KEY("kept")) || v.includes(KEY("tab"))), "a kept key replaced by one for this tab only: the kept one is gone from the browser's storage", [...L.values()]);
}
// ---- at random: accounts, nobody and not known; typed, forgotten, taken, from a page before, a full storage, somebody else at
//      any moment of a turn. A key goes out for its owner alone; none is lost without that being told; Forget forgets
{
  const seed = Number(process.argv[2] ?? 1), runs = Number(process.argv[3] ?? 150), SLOTS = [OR, AT, "https://b.example.com/v1"], WHO = ["ada", "ben", null];
  let x = seed; const rnd = (n) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n; };
  const hash = {}; for (const w of WHO) { await as(w); hash[w] = S.signedInHere(); }
  let bad = null, sends = 0, refused = 0;
  for (let run = 0; run < runs && !bad; run++) {
    await afresh(); for (const w of WHO) { await as(w); for (const s of SLOTS) O.forgetKey(s); } L.clear();
    // (what there is by the rule: each key once, by whose it is: an account, nobody (""), or "?", from before)
    const model = new Map(), log = []; let here = null, made = 0, turn = null; // here: null, not known
    const at = (who, s) => [...model].find(([, m]) => m.who === who && m.slot === s)?.[0];
    const check = (what) => {
      log.push(what); if (bad) return;
      const fail = (why) => { bad = { run, why, log: log.slice(-14) }; };
      for (const s of SLOTS) {
        const got = K.theirKey(s), want = here === null ? undefined : at(here, s);
        if ((got?.key ?? undefined) !== want) return fail(`${s}: ${got?.key} for ${here}, not ${want}`);
        const may = here !== null && !want && (!!at("?", s) || (here !== "" && !!at("", s)));
        if (K.offered().keys.includes(s) !== may) return fail(`${s} offered: ${!may}`);
      }
      const all = O.allKeys(); for (const k of model.keys()) if (!all.includes(k)) return fail(`${k} is lost`);
      for (const k of all) if (!model.has(k)) return fail(`${k} is back`);
    };
    for (let step = 0; step < 40 && !bad; step++) {
      const s = SLOTS[rnd(3)], op = rnd(12);
      if (op <= 1) { const w = WHO[rnd(3)]; await as(w); here = S.whoseNow(); if (here !== null && here !== hash[w]) bad = { why: `${here} for ${w}`, log }; check(`in: ${w}`); }
      else if (op === 2 && rnd(2)) { unknown(); here = null; check("not known"); }
      else if (op <= 4) { const k = KEY(`${run}-${++made}${"x".repeat(rnd(30))}`), did = O.setKey(s, k, rnd(3) > 0); if (did !== (here !== null)) { bad = { why: "kept while not known, or not kept", log }; break; } if (did) { const was = at(here, s); if (was) model.delete(was); model.set(k, { who: here, slot: s }); } check(`typed ${s} ${k}`); }
      else if (op === 5) { const did = O.forgetKey(s); if (did) { const was = at(here, s); if (was) model.delete(was); } check(`forget ${s}`); }
      else if (op === 6) { const full = room; room = Infinity; const v = JSON.parse(L.get(V1) ?? "{}"), k = KEY(`${run}-old-${++made}`), was = at("?", s); if (was) model.delete(was); v[s] = k; L.set(V1, JSON.stringify(v)); model.set(k, { who: "?", slot: s }); room = full === Infinity ? full : size(); check(`a page from before keeps ${s}`); }
      else if (op === 7) { room = room === Infinity ? size() + rnd(40) : Infinity; check(`room: ${room}`); }
      else if (op === 8) {
        const slots = SLOTS.filter(() => rnd(2)), off = K.offered().keys, did = K.take({ keys: slots });
        for (const q of slots) if (off.includes(q)) { const k = here !== "" && at("", q) ? at("", q) : at("?", q); if (did || K.theirKey(q)?.key === k) model.set(k, { who: here, slot: q }); }
        if (here === null && did) bad = { why: "taken while not known", log };
        check(`take ${slots}: ${did}`);
      } else {
        // (a message sent now, its turn's requests made later, whoever is here by then)
        if (!turn) { const by = K.sender(), q = SLOTS.find((q) => here !== null && at(here, q)) ?? s; turn = { s: q, by, of: here ?? (L.get("sagebrush-signed-in") ?? null), ask: here === null ? null : O.keyForTurn(q, by) }; log.push(`sent ${q}`); }
        else { let k = null; try { k = (turn.ask ?? O.keyForTurn(turn.s, turn.by))(); } catch {} if (k) { sends++; if (model.get(k)?.who !== here || turn.by() !== here) bad = { why: `${k} went out for ${here}, sent by ${turn.of}`, log }; } else refused++; turn = null; }
      }
    }
  }
  ok(!bad && sends > runs / 4 && refused > runs / 4, `at random (seed ${seed}, ${runs} times 40 steps): ${sends} keys went out, each for its owner; ${refused} times none did`, bad ?? [sends, refused]);
}
console.log(failures ? `FAIL: ${failures}` : "ok: open models' keys");
process.exit(failures ? 1 : 0);
