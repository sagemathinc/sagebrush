// ci: web-runner order=610 runner=bun
// Messages whose answer is lost (host-chats.ts, sent-record.ts, chat-cache's copies), at random: a host that comes and goes,
// and up to three pages of one browser, which send, lose answers, freeze, are loaded again days later, read what another page
// kept of the chat, and give words back. However it goes: words are never in the box while the host has had them; a message
// runs once, and once more only as the person sends again words that never came; none goes by itself once one sent before it
// was given back; and in the end each is in the chat or in the chat's box, there in the order they were sent. (The box is the
// browser's: every page puts words back in the same one, as page/host-agents.ts does.)
//   bun web/workspace/hostlink/test-sent-random.mjs [how many] [the first seed]
import { check } from "../../../host/test/kit.mjs";
const { ok, done } = check("sent-random");
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
const { HostChats } = await import("./host-chats.ts"), { cameBack } = await import("./came-back.ts"), { asKept, claim, fates, keepAsked, keepFailed, keepStay, sentHere, shareFate, staying, writeSent } = await import("./sent-record.ts");

// (the browser's locks, which a page that goes lets go of)
let locks = new Set();
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: async (name, _o, f) => { const l = locks, mine = !l.has(name); if (mine) l.add(name); try { return await f(mine ? { name } : null); } finally { if (mine) l.delete(name); } } } } });
const MANY = Number(process.argv[2] ?? 150), FIRST = Number(process.argv[3] ?? 1), DAY = 86_400_000, CHAT = "abcdefghijklmnop";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), real = Date.now.bind(Date);
let ahead = 0;
Date.now = () => real() + ahead;
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** A host with one chat, as the protocol has it: each message once by its id, one taken back never. */
function host() {
  const log = [], seen = new Set(), out = new Set(), ears = new Set();
  const put = (method, params) => { const e = { seq: log.length + 1, t: Date.now(), method, params: { ...params, conversation: CHAT } }; log.push(e); for (const f of [...ears]) f("chat.event", { event: structuredClone(e) }); };
  return {
    log, seen, ears, up: true, runs: (t) => log.filter((e) => e.method === "chat.message" && e.params.text === t).length,
    call(m, p) {
      if (m === "chat.list") return { chats: [{ id: CHAT, title: "A chat", agent: "claude", running: false, last: log.length, updated: Date.now() }] };
      if (m === "chat.events") { const l = log.filter((e) => e.seq > p.after).slice(0, 4); return { events: l, last: log.length }; }
      if (m === "chat.send") {
        if (seen.has(p.id)) return { state: "duplicate" };
        if (out.has(p.id)) return { state: "withdrawn" };
        seen.add(p.id); const turn_id = `t${log.length}`, ev = (event) => put("turn.event", { turn_id, agent: "claude", event });
        put("chat.message", { id: p.id, author: "person", text: p.text, turn_id }); ev({ type: "turn_started" }); ev({ type: "turn_finished", outcome: "completed" });
        return { state: "started" };
      }
      if (m === "chat.cancel") { if (seen.has(p.id)) return { state: "started" }; if (!out.has(p.id)) { out.add(p.id); put("chat.receipt", { id: p.id, state: "dropped", reason: "withdrawn" }); } return { state: "withdrawn" }; }
      return {};
    },
  };
}

async function run(seed) {
  store.clear(); ahead = 0; locks = new Set();
  const ends = rnd(seed ^ 0x5bd1e995), r = rnd(seed), one = (l) => l[Math.floor(r() * l.length)], H = host(), wrong = [], steps = [], texts = new Set(), gave = new Map(), after = new Map(), again = new Set(), order = new Map(), put = new Map();
  /** given back, and once more by a page that slept through it for longer than the record has it: twice in a box, then */
  const slept = (t) => { const g = gave.get(t) ?? []; return g.length > 1 && g.at(-1) - g[0] > 7 * DAY; };
  let kept = null, n = 0, box = "", nth = 0;
  const inBox = () => (box ? box.split("\n\n") : []), out = (t) => { const l = inBox(), i = l.indexOf(t); if (i >= 0) { l.splice(i, 1); box = l.join("\n\n"); } };
  const putIn = (P, text, at, sent) => { const c = cameBack(CHAT, box, P.came, { at, text, sent }); if (c) { P.came = c.l; box = box.slice(0, c.at) + c.words + box.slice(c.at); if (c.words) put.set(text, Date.now()); } };
  const send = (P, t, id) => { const at = ++P.marks, sent = Date.now(); order.set(t, ++nth); void P.chats.send(CHAT, t, { mark: at, ...(id ? { id } : {}) }).then((o) => { if ("failed" in o) putIn(P, t, at, sent); }); };
  const pages = new Set(), num = (t) => Number(t.split(" ")[1]);
  const load = async (cachedFirst) => {
    const P = { on: true, frozen: false, link: false, came: [], marks: 0, frees: new Set() };
    const never = new Promise(() => {}); // (a page that's gone does nothing any more)
    const call = async (m, p) => { const x = await answer(m, p); return P.on ? x : never; };
    const answer = async (m, p) => {
      if (!P.link || !H.up) return { closed: { code: 1006, reason: "not connected" }, unsent: true };
      await sleep(0);
      // (frozen: the host may have got it, and this page hears nothing)
      if (!P.on || P.frozen) { if (P.on && r() < .5) H.call(m, p); return { timeout: true }; }
      // (lost on its way; or its answer is)
      const x = r();
      if (x < P.loses / 2) return { timeout: true };
      const result = structuredClone(H.call(m, p));
      // (its answer may take a while: others ask meanwhile)
      if (m === "chat.cancel" && r() < .5) await sleep(r() * 20);
      return x < P.loses ? { timeout: true } : { result };
    };
    P.loses = r() < .5 ? .5 : 0;
    P.client = { call, get dated() { return P.link && H.up; } };
    P.chats = new HostChats(P.client, {
      back: (_c, t, at, sent) => { putIn(P, t, at ?? ++P.marks, sent); (gave.get(t) ?? gave.set(t, []).get(t)).push(Date.now()); }, begun: () => {}, landed: (_c, t) => out(t),
      // (one that is on its way as the one before it is given back can't be called back)
      unsent: (_c, t) => { if (H.runs(t) && !slept(t)) wrong.push(`said never to have come, though its host had it: ${t}`); for (const x of P.chats.unansweredAll()) if (x.at !== undefined && !P.chats.sent.get(x.id).going && num(x.text) > num(t) && !H.runs(x.text)) after.set(x.text, t); },
      shared: { fates, stay: keepStay, stays: staying, failed: (p) => { if (P.on) keepFailed({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }); }, asks: (p) => { if (P.on) keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at, passed: p.passed }); }, claim: async (id) => { const c = await claim(id); if (c.free) { if (P.on) P.frees.add(c.free); else c.free(false); } return c; }, share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent, gave: p.gave }, how) },
    });
    P.ear = (m, p) => { if (P.on && !P.frozen && P.link) P.chats.notify(m, p); };
    H.ears.add(P.ear);
    const mine = () => { for (const x of sentHere()) if (!x.done) { P.known.add(x.id); if (x.taken) P.chats.keepTaken(x.chat, x.text, x.id, x.told); else P.chats.unanswered(x.chat, x.text, x.id, x.doubt, x.steer, x.passed, x.turn, ++P.marks); } };
    P.known = new Set();
    const cached = () => { if (!kept) return; const k = structuredClone(kept); if (P.chats.thread(CHAT)) P.chats.adopt(CHAT, k); else P.chats.seed(CHAT, k); };
    if (cachedFirst) { cached(); mine(); } else { mine(); if (r() < .5) { void P.chats.open(CHAT); await sleep(0); } cached(); }
    pages.add(P);
    return P;
  };
  const up = async (P) => { P.link = true; await P.chats.refresh(); await P.chats.open(CHAT); await P.chats.resume(); };
  /** the page goes, and says what it knows (page/host-agents.ts keepSent) */
  const leave = (P) => {
    P.chats.hear();
    const at = Date.now(), its = [...P.chats.unansweredAll().map((x) => ({ host: "h", chat: x.conversation, id: x.id, text: x.text, at, ...(x.boxed ? { boxed: true } : {}), ...(x.sent === undefined ? {} : { sent: x.sent }), ...(x.at === undefined ? {} : { doubt: x.at }), ...(x.passed ? { passed: true } : {}) })), ...P.chats.takenAll().map((x) => ({ host: "h", chat: x.conversation, id: x.id, text: x.text, at, taken: true, ...(x.told ? { told: true } : {}) }))];
    const kept = asKept(its, P.known);
    writeSent([...kept.others, ...kept.its]);
    P.on = false; H.ears.delete(P.ear); pages.delete(P); for (const f of P.frees) f(false);
  };
  const keep = (P) => { const k = P.chats.kept(CHAT); if (k?.last && (!kept || k.last >= kept.last)) kept = structuredClone(k); };
  await up(await load(true));
  for (let i = 0; i < 14; i++) {
    const P = one([...pages]), x = r();
    if (!P || (x < .12 && pages.size < 3)) { steps.push("another page"); const Q = await load(r() < .5); if (r() < .8) await up(Q); }
    else if (x < .35) { const t = `words ${++n}`; texts.add(t); steps.push(`send ${t}`); send(P, t); await sleep(one([0, 1, 3])); }
    else if (x < .42 && !P.frozen && P.link && H.up) {
      const t = `words ${++n}`; texts.add(t); steps.push(`send ${t}, the page freezes, another reads the chat; loaded again later, away from its host`);
      P.frozen = true; send(P, t); await sleep(3);
      const R = await load(true); await up(R); keep(R); leave(R);
      leave(P); ahead += one([0, 1, 8]) * DAY; const Q = await load(false); if (r() < .7) await up(Q);
    }
    else if (x < .47) { steps.push("the host goes or comes"); H.up = !H.up; if (H.up) for (const Q of pages) if (!Q.frozen) await up(Q); }
    else if (x < .55) { steps.push("freezes or thaws"); P.frozen = !P.frozen; if (!P.frozen) await up(P); }
    else if (x < .65) { steps.push("kept"); keep(P); }
    else if (x < .85) { const days = one([0, 0, 1, 8, 40]); steps.push(`loaded again, ${days} days later`); if (r() < .7 && !P.frozen) keep(P); leave(P); ahead += days * DAY; const Q = await load(r() < .5); if (r() < .7) await up(Q); }
    else if (x < .92) { steps.push("answers are lost, or no more"); P.loses = P.loses ? 0 : .5; }
    else if (x > .97 && pages.size > 1) { steps.push("a page is closed"); if (!P.frozen) keep(P); leave(P); }
    else if (box) { const t = inBox()[0]; out(t); again.add(t); steps.push(`the person sends again: ${t}`); send(P, t, P.chats.idFor(CHAT, t)); await sleep(1); }
    await sleep(one([0, 2, 5]));
  }
  // (all is well again)
  H.up = true; ahead += 1000;
  // (half the time one never goes from a page and is sent again from another, where it may be lost; and then every page is
  //  closed, one after the other)
  if (ends() < .5) {
    const l = [...pages].filter((P) => !P.frozen), P = l[Math.floor(ends() * l.length)], t = `words ${++n}`;
    if (P && ends() < .5) {
      steps.push(`the host is away; send ${t}; from another page again; all are closed`); texts.add(t);
      H.up = false; send(P, t); await sleep(3); H.up = true;
      const Q = await load(true); Q.loses = 1; await up(Q);
      if (inBox().includes(t)) { out(t); again.add(t); send(Q, t, Q.chats.idFor(CHAT, t)); await sleep(3); }
    } else steps.push("all are closed");
    while (pages.size) { const l = [...pages]; leave(l[Math.floor(ends() * l.length)]); }
  }
  // (what a page that was closed knew is in the record: the next one opened has it)
  await load(true);
  for (const P of pages) { P.frozen = false; P.loses = 0; }
  const settled = () => [...pages].every((P) => !P.chats.unansweredAll().some((x) => x.at !== undefined) && !P.chats.takenAll().length);
  // (a lock is held for 5 s of the real time, however many days have gone by here)
  for (const t0 = real(); real() - t0 < 30 || (!settled() && real() - t0 < 12_000); ) { for (const P of pages) { await up(P); await P.chats.catchUp(CHAT); } await sleep(5); }
  await sleep(10);
  for (const t of texts) {
    const ran = H.runs(t), boxed = inBox().filter((x) => x === t).length;
    if (slept(t)) { if (ran > 1 + gave.get(t).length) wrong.push(`ran ${ran} times: ${t}`); continue; }
    if (ran && after.has(t) && !again.has(t)) wrong.push(`went by itself, though one before it was given back: ${t}, after ${after.get(t)}`);
    if (ran > 1) wrong.push(`ran ${ran} times: ${t}`);
    if (ran && boxed) wrong.push(`ran, and is in the box: ${t}`);
    if (!ran && !boxed) wrong.push(`nowhere: ${t}`);
    if (boxed > 1) wrong.push(`${boxed} times in the box: ${t}`);
    for (const P of pages) { const c = P.chats.thread(CHAT)?.entries.filter((e) => e.kind === "user" && e.text === t) ?? []; if (c.length !== (ran ? 1 : 0) || c.some((e) => e.doubt)) wrong.push(`in the chat ${c.length} times, ran ${ran}: ${t}`); }
  }
  // (what is kept of one in the box, but its words, is kept for a week: not where one stood there longer as another came)
  { const l = inBox().filter((t) => !slept(t)), when = inBox().map((t) => put.get(t)); if (Math.max(...when) - Math.min(...when) < 7 * DAY && l.some((t, i) => i && order.get(t) < order.get(l[i - 1]))) wrong.push(`the box isn't in the order they were sent: words: ${l.join()}`); }
  for (const P of [...pages]) { P.on = false; H.ears.delete(P.ear); }
  return wrong.length ? { seed, wrong: [...new Set(wrong)], steps } : null;
}
// (the last ones: words from a box sent again, lost on their way, with a second page that knows them as in a box)
const bad = [], seeds = [...Array.from({ length: MANY }, (_, i) => FIRST + i), ...(process.argv.length > 2 ? [] : [810664, 91521, 61220, 63127, 43008, 90102])];
for (const s of seeds) { const x = await run(s); if (x) bad.push(x); }
ok(!bad.length, `${seeds.length} at random: each runs once, is nowhere twice, and is never said not to have come when it had`, { of: bad.length, kinds: bad.flatMap((x) => x.wrong.map((w) => w.replace(/: words.*/, ""))).reduce((o, w) => ((o[w] = (o[w] ?? 0) + 1), o), {}), first: bad[0] });
done();
