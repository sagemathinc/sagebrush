// ci: web-runner order=610 runner=bun
// Messages whose answer is lost, or that fail for certain (host-chats.ts, sent-record.ts, came-back.ts, chat-cache's copies),
// at random: a host that comes and goes, and up to three pages of one browser, each with a box of its own, whose words are
// kept and joined as page/drafts.ts does it. They send, lose answers, freeze, are loaded again days later, read what another
// page kept of the chat, and give words back; in the end all are closed, in any order, and one is opened. However it goes: a
// message runs once, and once more only as the person sends again words that never came; none goes by itself once one sent
// before it was given back; and in the end each is in the chat or in the box that opens then, there in the order they were
// sent. In every fourth, messages have the same words, or a part of another's: as many are there as were sent. (Not so: what
// two pages' boxes both had may be in the joined box twice, and has no order there.)
// Every other one is on a host that gives a chat's end (chat.events `end`), in a chat too long to be here whole: what became
// of a message is known then from what the host says of it, never from its not being among what's here.
//   bun web/workspace/hostlink/test-sent-random.mjs [how many] [the first seed]
import { check } from "../../../host/test/kit.mjs";
const { ok, done } = check("sent-random");
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
const { HostChats } = await import("./host-chats.ts"), { cameBack } = await import("./came-back.ts"), { asKept, claim, fates, keepAsked, keepFailed, keepLeft, keepStay, sentHere, shareFate, staying, behind, writeSent } = await import("./sent-record.ts");

// (the browser's locks, which a page that goes lets go of)
let locks = new Set();
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: async (name, _o, f) => { const l = locks, mine = !l.has(name); if (mine) l.add(name); try { return await f(mine ? { name } : null); } finally { if (mine) l.delete(name); } } } } });
const MANY = Number(process.argv[2] ?? 150), FIRST = Number(process.argv[3] ?? 1), DAY = 86_400_000, CHAT = "abcdefghijklmnop";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), real = Date.now.bind(Date);
let ahead = 0;
Date.now = () => real() + ahead;
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** A host with one chat, as the protocol has it: each message once by its id, one taken back never. */
function host(ends) {
  const log = [], seen = new Set(), out = new Set(), ears = new Set(), can = ends ? { can: ["end"] } : {};
  const put = (method, params) => { const e = { seq: log.length + 1, t: Date.now(), method, params: { ...params, conversation: CHAT } }; log.push(e); for (const f of [...ears]) f("chat.event", { event: structuredClone(e) }); };
  if (ends) for (let i = 0; i < 6000; i++) log.push({ seq: i + 1, t: Date.now(), method: "chat.notice", params: { text: "", conversation: CHAT } });
  return {
    log, seen, ears, up: true, runs: (t) => log.filter((e) => e.method === "chat.message" && e.params.text === t).length,
    call(m, p) {
      if (m === "chat.list") return { chats: [{ id: CHAT, title: "A chat", agent: "claude", running: false, last: log.length, updated: Date.now() }], ...can };
      // (4 at a time, as below: what it was asked about beside them, where the last few don't have it)
      if (m === "chat.events" && p.end && ends) {
        const l = log.slice(p.after, (p.before ?? Infinity) - 1).slice(p.before ? -1000 : -4), had = p.about?.filter((id) => seen.has(id) || out.has(id)), first = l[0]?.seq ?? log.length + 1;
        const lead = log.slice(6000, Math.max(6000, first - 1)).filter((e) => had?.includes(e.params.id));
        return { events: l, last: log.length, brief: true, ...(had ? { had } : {}), ...(lead.length || first > p.after + 1 ? { lead } : {}) };
      }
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
  const ends = rnd(seed ^ 0x5bd1e995), r = rnd(seed), one = (l) => l[Math.floor(r() * l.length)], H = host(seed % 2 === 0), wrong = [], steps = [], texts = new Set(), gave = new Map(), after = new Map(), again = new Set(), order = new Map(), put = new Map();
  /** given back, and once more by a page that slept through it for longer than the record has it: twice in a box, then */
  const slept = (t) => { const g = gave.get(t) ?? []; return g.length > 1 && g.at(-1) - g[0] > 7 * DAY; };
  // (`alike`: messages of the same words, or whose words are a part of another's; one page at a time then, for the drafts
  //  of several, joined, have equal words once)
  const alike = seed % 4 === 0, sentWords = [];
  let kept = null, n = 0, nth = 0, pageNo = 0, joined = false;
  // Each page has a box of its own. What's kept of them, as page/drafts.ts does it: one draft, which a page writes over only
  // if it's what this one had last or goes on from it; else its words are kept beside it (`early`), and the next page that
  // is loaded has them below the draft, once that page is gone.
  let draft = "", early = [], draftOld = new Set();
  // (the record has let go of one: sent again it's another message; `copies`: how often one was, from an old copy of its
  //  words; `stood`: those in another page's box as they were sent again)
  const ids = new Map(), copies = new Map(), stood = new Set();
  const parts = (t) => (t.trim() ? t.split("\n\n") : []), below = (all, t) => (`\n\n${all}\n\n`.includes(`\n\n${t}\n\n`) ? all : all ? `${all}\n\n${t}` : t);
  const write = (P) => {
    const its = (e) => e.no === P.no || P.took.includes(e);
    if (!P.box) early = early.filter((e) => !its(e));
    if (draft && draft !== P.had && !P.box.startsWith(draft)) { early = early.filter((e) => e.no !== P.no); if (P.box) early.push({ no: P.no, at: Date.now(), text: P.box }); return; }
    early = early.filter((e) => !its(e)); P.took = []; draft = P.had = P.box; draftOld = new Set(P.old);
  };
  const drafts = (P) => {
    P.box = P.had = draft; P.took = []; P.old = new Set(draftOld);
    const its = early.filter((e) => ![...pages].some((Q) => Q.no === e.no)).sort((a, b) => a.at - b.at);
    if (!its.length) return;
    P.took = its; joined = true; for (const e of its) P.box = below(P.box, e.text); write(P);
  };
  const out = (P, t) => { const k = `\n\n${P.box}\n\n`.indexOf(`\n\n${t}\n\n`); if (k >= 0) { P.box = [P.box.slice(0, k), P.box.slice(k + t.length)].map((x) => x.replace(/^\n\n|\n\n$/g, "")).filter(Boolean).join("\n\n"); write(P); } };
  const inOrder = (P) => { const l = parts(P.box).filter((t) => !slept(t) && !P.old.has(t) && !H.runs(t)), when = parts(P.box).map((t) => put.get(t)); return !(Math.max(...when) - Math.min(...when) < 7 * DAY && l.some((t, i) => i && order.get(t) < order.get(l[i - 1]))); };
  // (what is kept of one in the box, but its words, is kept for a week: not where one stood there longer as another came; nor
  //  is there an order of what several pages' drafts had, joined)
  const putIn = (P, text, at, sent, id) => {
    const c = cameBack(CHAT, P.box, P.came, { at, text, sent, id });
    if (!c) return;
    P.came = c.l; if (!c.words) return;
    P.box = P.box.slice(0, c.at) + c.words + P.box.slice(c.at); put.set(text, Date.now()); P.old.delete(text); write(P);
    if (!alike && !joined && !inOrder(P)) wrong.push(`the box isn't in the order they were sent: words: ${parts(P.box).join()}`);
  };
  const send = (P, t, id = P.chats.idFor(CHAT, t)) => { const at = ++P.marks, sent = Date.now(); order.set(t, ++nth); if ((ids.get(t) ?? id) !== id && P.old.has(t)) copies.set(t, (copies.get(t) ?? 0) + 1); ids.set(t, id); for (const Q of pages) if (Q !== P && parts(Q.box).includes(t)) { Q.old.add(t); stood.add(t); } if (parts(draft).includes(t)) draftOld.add(t); void P.chats.send(CHAT, t, { mark: at, id }).then((o) => { if ("failed" in o && P.on) putIn(P, t, at, sent, id); }); };
  const words = () => { ++n; const t = alike ? ["yes", "hello\n\nworld", "hello", "world"][Math.floor(ends() * 4)] : `words ${n}`; if (!alike) texts.add(t); return t; };
  /** the person sends words: those that stand in the box already leave it, as the whole box does on the page */
  const says = (P, t) => { if (alike) { if (`\n\n${P.box}\n\n`.includes(`\n\n${t}\n\n`)) out(P, t); else sentWords.push(...parts(t)); } send(P, t); };
  const pages = new Set(), num = (t) => Number(t.split(" ")[1]);
  const load = async (cachedFirst) => {
    const P = { no: ++pageNo, box: "", had: "", took: [], /** those of its box that another page has sent again since: they stand where they stood */ old: new Set(), on: true, frozen: false, link: false, came: [], marks: 0, frees: new Set() };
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
      back: (_c, t, at, sent, id) => { if (!P.on) return; putIn(P, t, at ?? ++P.marks, sent, id); (gave.get(t) ?? gave.set(t, []).get(t)).push(Date.now()); }, begun: () => {}, landed: (_c, t) => { if (P.on) out(P, t); },
      // (one that is on its way as the one before it is given back can't be called back)
      unsent: (_c, t) => { if (!alike && H.runs(t) && !slept(t)) wrong.push(`said never to have come, though its host had it: ${t}`); for (const x of P.chats.unansweredAll()) if (x.at !== undefined && !P.chats.sent.get(x.id).going && num(x.text) > num(t) && !H.runs(x.text)) after.set(x.text, t); },
      shared: { fates, stay: keepStay, stays: staying, ...(behind ? { behind } : {}), failed: (p) => { if (P.on) keepFailed({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }); }, asks: (p) => { if (P.on) keepAsked({ host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at, passed: p.passed }); }, claim: async (id) => { const c = await claim(id); if (c.free) { if (P.on) P.frees.add(c.free); else c.free(false); } return c; }, share: (p, how) => shareFate({ host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent, gave: p.gave }, how) },
    });
    P.ear = (m, p) => { if (P.on && !P.frozen && P.link) P.chats.notify(m, p); };
    H.ears.add(P.ear);
    const mine = () => { for (const x of sentHere()) if (!x.done) { P.known.add(x.id); if (x.taken) P.chats.keepTaken(x.chat, x.text, x.id, x.told); else P.chats.unanswered(x.chat, x.text, x.id, x.doubt, x.steer, x.passed, x.turn, ++P.marks); } };
    P.known = new Set();
    drafts(P);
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
    if (alike && x > .35 && x < .4) { steps.push("the host is away for one"); H.up = false; says(P, words()); await sleep(3); H.up = true; continue; }
    if (!P || (x < .12 && pages.size < (alike ? 1 : 3))) { steps.push("another page"); const Q = await load(r() < .5); if (r() < .8) await up(Q); }
    else if (x < .35) { const t = words(); steps.push(`send ${t}`); says(P, t); await sleep(one([0, 1, 3])); }
    else if (x < .42 && !P.frozen && P.link && H.up) {
      const t = words(); steps.push(`send ${t}, the page freezes, another reads the chat; loaded again later, away from its host`);
      P.frozen = true; says(P, t); await sleep(3);
      const R = await load(true); await up(R); keep(R); leave(R);
      leave(P); ahead += alike ? 300_000 : one([0, 1, 8]) * DAY; const Q = await load(false); if (r() < .7) await up(Q);
    }
    else if (x < .47) { steps.push("the host goes or comes"); H.up = !H.up; if (H.up) for (const Q of pages) if (!Q.frozen) await up(Q); }
    else if (x < .55) { steps.push("freezes or thaws"); P.frozen = !P.frozen; if (!P.frozen) await up(P); }
    else if (x < .65) { steps.push("kept"); keep(P); }
    else if (x < .85) { const days = one(alike ? [0, 0, .01] : [0, 0, 1, 8, 40]); steps.push(`loaded again, ${days} days later`); if (r() < .7 && !P.frozen) keep(P); leave(P); ahead += days * DAY; const Q = await load(r() < .5); if (r() < .7) await up(Q); }
    else if (x < .92) { steps.push("answers are lost, or no more"); P.loses = P.loses ? 0 : .5; }
    else if (x > .97 && pages.size > 1) { steps.push("a page is closed"); if (!P.frozen) keep(P); leave(P); }
    else if (P.box) { const t = parts(P.box)[0]; out(P, t); again.add(t); steps.push(`the person sends again: ${t}`); send(P, t); await sleep(1); }
    await sleep(one([0, 2, 5]));
  }
  // (all is well again)
  H.up = true; ahead += 1000;
  // (half the time one never goes from a page and is sent again from another, where it may be lost; and then every page is
  //  closed, one after the other)
  if (ends() < .5) {
    const l = [...pages].filter((P) => !P.frozen), P = l[Math.floor(ends() * l.length)], go = P && ends() < .5;
    if (go) {
      const t = words();
      steps.push(`the host is away; send ${t}; from another page again; all are closed`);
      H.up = false; says(P, t); await sleep(3); H.up = true;
      if (alike) leave(P);
      const Q = await load(true); Q.loses = 1; await up(Q);
      // (or another is sent in between and lost, and it fails for certain once more: the other one, too old when it comes
      //  back, stands before it)
      const between = !alike && ends() < .5, more = between && words();
      if (between) { steps.push(`${more} is sent in between; both are old`); says(Q, more); await sleep(3); H.up = false; }
      if (parts(Q.box).includes(t)) { out(Q, t); again.add(t); send(Q, t); await sleep(3); }
      if (between) { H.up = true; ahead += 300_000; }
    } else steps.push("all are closed");
    while (pages.size) { const l = [...pages]; leave(l[Math.floor(ends() * l.length)]); }
  }
  // (what a page that was closed knew is in the record: the next one opened has it)
  if (!pages.size || !alike) await load(true);
  for (const P of pages) { P.frozen = false; P.loses = 0; }
  const settled = () => [...pages].every((P) => !P.chats.unansweredAll().some((x) => x.at !== undefined) && !P.chats.takenAll().length);
  // (a lock is held for 5 s of the real time, however many days have gone by here)
  for (const t0 = real(); real() - t0 < 30 || (!settled() && real() - t0 < 12_000); ) { for (const P of pages) { await up(P); await P.chats.catchUp(CHAT); } await sleep(5); }
  await sleep(10);
  while (pages.size) leave([...pages][Math.floor(ends() * pages.size)]);
  const Z = await load(true); for (const t0 = real(); real() - t0 < 30 || ((!settled() || (Z.chats.lastOf(CHAT) ?? 0) < H.log.length) && real() - t0 < 12_000); ) { await up(Z); await Z.chats.catchUp(CHAT); await sleep(2); }
  // (only its end is here: what is, is there once and not in doubt; then all of it)
  const part = new Map();
  for (const P of pages) if (P.chats.isPart(CHAT)) { part.set(P, structuredClone(P.chats.thread(CHAT).entries.filter((e) => e.kind === "user"))); let no = "-"; for (let i = 0; no && i < 200; i++) { await up(P); no = await P.chats.whole(CHAT); } if (no) wrong.push(`the rest: ${no}`); }
  if (alike) {
    const has = [...H.log.filter((e) => e.method === "chat.message").flatMap((e) => parts(e.params.text)), ...parts(Z.box)].sort().join(), all = sentWords.sort().join();
    if (has !== all) wrong.push(`alike: not each once: words: sent ${all}; there ${has}`);
  }
  for (const t of texts) {
    const ran = H.runs(t), boxed = parts(Z.box).filter((x) => x === t).length;
    if (slept(t)) { if (ran > 1 + gave.get(t).length) wrong.push(`ran ${ran} times: ${t}`); continue; }
    if (ran && after.has(t) && !again.has(t)) wrong.push(`went by itself, though one before it was given back: ${t}, after ${after.get(t)}`);
    if (ran > 1 + (copies.get(t) ?? 0)) wrong.push(`ran ${ran} times: ${t}`);
    // (joined, what two pages' boxes both had is there twice: page/drafts.ts puts one whole box below the other. And one that
    //  stood in another page's box as it was sent again from here stays there: only a copy of its words)
    if (ran && boxed && !joined && !stood.has(t)) wrong.push(`ran, and is in the box: ${t}`);
    if (!ran && !boxed) wrong.push(`nowhere: ${t}`);
    if (boxed > 1 && !joined && !stood.has(t)) wrong.push(`${boxed} times in the box: ${t}`);
    for (const P of pages) { const c = part.get(P)?.filter((e) => e.text === t); if (c && (c.length > ran || c.some((e) => e.doubt))) wrong.push(`in the part that's here ${c.length} times, ran ${ran}, in doubt ${c.filter((e) => e.doubt).length}: ${t}`); }
    for (const P of pages) { const c = P.chats.thread(CHAT)?.entries.filter((e) => e.kind === "user" && e.text === t) ?? []; if (c.length !== ran || c.some((e) => e.doubt)) wrong.push(`in the chat ${c.length} times, ran ${ran}: ${t}`); }
  }
  for (const P of [...pages]) { P.on = false; H.ears.delete(P.ear); }
  return wrong.length ? { seed, wrong: [...new Set(wrong)], steps } : null;
}
// (the last ones: the same words sent several times; one sent between two sends of another)
const bad = [], seeds = [...Array.from({ length: MANY }, (_, i) => FIRST + i), ...(process.argv.length > 2 ? [] : [220, 277])];
for (const s of seeds) { const x = await run(s); if (x) bad.push(x); }
ok(!bad.length, `${seeds.length} at random: each runs once, is nowhere twice, and is never said not to have come when it had`, { of: bad.length, kinds: bad.flatMap((x) => x.wrong.map((w) => w.replace(/: words.*/, ""))).reduce((o, w) => ((o[w] = (o[w] ?? 0) + 1), o), {}), first: bad[0] });
{ // one that doesn't say whose it is, written before its host was paired as it is now
  const now = Date.now(), old = { host: "h", chat: CHAT, id: "old", text: "written long ago", at: now - 45 * DAY, doubt: now - 45 * DAY };
  store.clear(); store.set("sb-hosts-v1", JSON.stringify([{ id: "h", paired: now - DAY }])); store.set("sb-host-sent-v1", JSON.stringify([old]));
  const shown = sentHere(); keepFailed({ host: "h", chat: CHAT, id: "new", text: "written now", sent: now });
  const ids = JSON.parse(store.get("sb-host-sent-v1")).map((x) => x.id);
  ok(!shown.length && ids.includes("old") && ids.includes("new"), "a message from before the pairing, 45 days old: not shown, and still kept once another is written", { shown, ids });
}
{ // what a page writes of a message says whose it was when it was written, whoever is signed in by then
  const all = () => JSON.parse(store.get("sb-host-sent-v1") ?? "[]"), who = (o) => { store.set("sb-hosts-owner", o); };
  store.clear(); who("one"); store.set("sb-hosts-v1", JSON.stringify([{ id: "h", paired: Date.now() - DAY }]));
  const shared = { fates, stay: keepStay, stays: staying, behind, claim, failed: (p) => keepFailed({ of: p.of, host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }), asks: (p) => keepAsked({ of: p.of, host: "h", chat: p.conversation, id: p.id, text: p.text, at: p.at }), share: (p, how) => shareFate({ of: p.of, host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }, how) };
  const C = new HostChats({ call: () => new Promise(() => {}), on: () => {}, state: "off" }, { shared });
  C.keepTaken(CHAT, "words of one", "taken-1"); const mine = C.sent?.get("taken-1")?.of;
  who("two"); C.hear(); shared.asks({ of: "one", conversation: CHAT, id: "asked-1", text: "more words of one", at: Date.now() }); shared.failed({ of: "one", conversation: CHAT, id: "failed-1", text: "yet more of one" });
  const l = all(), its = l.filter((x) => /of one/.test(x.text));
  ok(mine === "one" && its.length === 3 && its.every((x) => x.of === "one"), "taken back, asked for and failed: each is written with its own account", l);
}
{ // a full storage: what's settled of another account gives way, and no words do
  store.clear(); store.set("sb-hosts-owner", "two"); store.set("sb-hosts-v1", JSON.stringify([{ id: "h", paired: 1 }]));
  const at = Date.now(), done = Array.from({ length: 20 }, (_, i) => ({ of: "one", host: "h", chat: CHAT, id: `done-${i}`, text: "", at, done: "there" })), words = { of: "one", host: "h", chat: CHAT, id: "kept", text: "words of one", at, doubt: at };
  store.set("sb-host-sent-v1", JSON.stringify([...done, words])); const room = store.get("sb-host-sent-v1").length, was = localStorage.setItem;
  localStorage.setItem = (k, v) => { if (String(v).length > room) throw new Error("full"); store.set(k, String(v)); };
  keepFailed({ of: "two", host: "h", chat: CHAT, id: "now", text: "words of two" }); localStorage.setItem = was;
  const ids = JSON.parse(store.get("sb-host-sent-v1")).map((x) => x.id);
  ok(ids.join() === "kept,now", "a full storage: this one is written, and another account's words stay", ids);
}
{ // a message that says whose it is, while nobody is known to be signed in: not shown; and it keeps its account as it's read
  store.clear(); store.set("sb-hosts-v1", JSON.stringify([{ id: "h", paired: 1 }])); store.set("sb-host-sent-v1", JSON.stringify([{ of: "one", host: "h", chat: CHAT, id: "its", text: "words of one", at: Date.now(), doubt: Date.now() }]));
  const nobody = sentHere(); store.set("sb-hosts-owner", "two"); const two = sentHere(); store.set("sb-hosts-owner", "one"); const one = sentHere();
  ok(!nobody.length && !two.length && one.length === 1 && one[0].of === "one", "a message that says whose it is is shown to that account alone, and to nobody while none is known", { nobody, two, one });
  const calls = [], make = () => new HostChats({ call: async (m, p) => { calls.push([m, p]); return { result: { state: "started" } }; }, on: () => {}, state: "on" }, {}), sent = (m) => calls.filter(([x]) => x === m).length;
  store.set("sb-hosts-owner", "two"); const C = make(); C.unanswered(CHAT, "words of one", "its", 1, undefined, true, undefined, 1, "one"); C.keepTaken(CHAT, "more of one", "its-2", undefined, "one");
  const r = await C.send(CHAT, "words of one", { id: "its" });
  ok(!sent("chat.send") && !/started/.test(JSON.stringify(r)) && C.sent.get("its-2").of === "one", "read again, it's still its own account's", r);
  // taken back while it isn't known who is signed in
  {
    calls.length = 0; store.set("sb-hosts-owner", "one"); const told = [], D = new HostChats({ call: async (m, p) => { calls.push([m, p]); return { result: { state: "started" } }; }, on: () => {}, state: "on" }, Object.fromEntries(["back", "unsent", "begun", "old"].map((k) => [k, (...a) => told.push([k, ...a])])));
    D.unanswered(CHAT, "taken back", "back", Date.now()); store.delete("sb-hosts-owner"); const waits = D.send(CHAT, "taken back", { id: "back" }); await sleep(250); void D.takeBack(CHAT, "back"); const b = await waits; await sleep(50);
    ok(!sent("chat.send") && b.state === "withdrawn" && told.map(([k]) => k).join() === "back", "taken back while it isn't known who is signed in: not sent, and nothing else is said of it", { b, told, calls });
    store.set("sb-hosts-owner", "one"); const N = make(); N.unanswered(CHAT, "waits", "waits", Date.now(), undefined, undefined, undefined, 1, "one"); store.delete("sb-hosts-owner"); const w = N.send(CHAT, "waits", { id: "waits" }); await sleep(150); ahead += 11_000; const n = await w;
    ok(!sent("chat.send") && /isn't known yet/.test(JSON.stringify(n)), "…nobody known after ten seconds: that's what it says", n);
  }
  // an answer to a question, the same
  const answer = async (now) => { calls.length = 0; store.set("sb-hosts-owner", "one"); const E = make(), a = E.answer(CHAT, "q1", "Red", "a1"); if (now) store.set("sb-hosts-owner", now); else store.delete("sb-hosts-owner"); return { out: await a, sent: sent("chat.answer") }; };
  const its = await answer("one"), other = await answer("two"), none = await answer("");
  ok(its.sent === 1 && its.out.state === "started" && !other.sent && /another account/.test(other.out.failed) && !none.sent && /isn't known yet/.test(none.out.failed), "an answer is sent by a page of its own account", { its, other, none });
}
{ // written while nobody was known, and the first account's that came since: it stays that one's as it's taken back
  store.clear(); store.set("sb-hosts-v1", JSON.stringify([{ id: "h", paired: 1 }]));
  const C = new HostChats({ call: () => new Promise(() => {}), on: () => {}, state: "off" }, { shared: { fates, claim, share: (p, how) => shareFate({ of: p.of, host: "h", chat: p.conversation, id: p.id, text: p.text, sent: p.sent }, how) } });
  C.unanswered(CHAT, "words of one", "first", Date.now()); store.set("sb-host-sent-v1", JSON.stringify([{ of: "one", host: "h", chat: CHAT, id: "first", text: "words of one", at: Date.now(), doubt: Date.now() }]));
  const none = C.sent.get("first").of; store.set("sb-hosts-owner", "one"); void C.takeBack(CHAT, "first"); await sleep(50); const l = JSON.parse(store.get("sb-host-sent-v1"));
  ok(none === "" && l.length === 1 && l[0].taken && l[0].of === "one", "written while nobody was known: it stays the account's that it became, once taken back", [none, l]);
}
{ // what a page still has as another account's sign-in takes the hosts from it
  const m = (id, x = {}) => ({ of: "one", host: "h", chat: CHAT, id, text: `words ${id}`, at: 1000, doubt: 900, ...x }), had = [m("over", { text: "", done: "back", doubt: undefined }), m("taken", { taken: true, doubt: undefined }), m("again", { doubt: undefined, sent: 5 }), m("theirs", { of: "two" })];
  store.clear(); store.set("sb-hosts-owner", "two"); store.set("sb-host-sent-v1", JSON.stringify(had));
  const all = keepLeft([m("new"), m("over"), m("taken"), m("again"), m("boxed", { doubt: undefined, sent: 5 })]), l = JSON.parse(store.get("sb-host-sent-v1")), of = (id) => l.filter((x) => x.id === id);
  ok(all === "" && l.length === 6 && of("new")[0].of === "one" && of("over")[0].done && of("taken")[0].taken && of("again")[0].doubt === 900 && of("theirs")[0].of === "two" && of("boxed")[0].text === "words boxed", "left by a page: each is its own account's, and what's over or taken back stays so", l);
  ok(sentHere().map((x) => x.id).join() === "theirs", "…and none is there for another account", sentHere());
  const stood = store.get("sb-host-sent-v1"), was = localStorage.setItem; localStorage.setItem = () => { throw new Error("full"); }; const full = keepLeft([m("late")]); localStorage.setItem = was;
  ok(full === "room" && store.get("sb-host-sent-v1") === stood, "…with no room for one, what's kept stands, and that is known", full);
  ok(keepLeft([m("nobody", { of: "" })]) === "whose" && !store.get("sb-host-sent-v1").includes("nobody"), "…one that doesn't say whose it is isn't kept, and that is known");
}
{ // no room to set drafts apart as another account comes: those that say whose they are stay, the others go
  const S = await import("./sign-out.ts"), A = "abcdefghijklmnop", N = "ponmlkjihgfedcba"; store.clear(); store.set("sb-hosts-owner", "one");
  store.set(S.DRAFTS_KEY, JSON.stringify({ [A]: "words of one", [S.DRAFT_OF + A]: S.draftMark("one", "words of one"), [N]: "nobody's", own: "this browser's" }));
  const was = localStorage.setItem; localStorage.setItem = (k, v) => { if (k === S.HOST_EARLY) throw new Error("full"); was(k, v); }; S.forgetKept(); localStorage.setItem = was;
  const d = Object.keys(JSON.parse(store.get(S.DRAFTS_KEY))).sort().join(); ok(d === [A, S.DRAFT_OF + A, "own"].sort().join(), "no room to set drafts apart: those that say whose they are stay where they are, a host's others go", d);
}
{ // another account comes: what this browser tells the person of on the desktop goes, their words stay for them; and a sign-out takes both
  const S = await import("./sign-out.ts"), its = [S.NOTICES_KEY, S.NOTICES_TOLD, S.NOTICES_OFFERED], at = Date.now();
  const fill = () => { store.clear(); store.set("sb-hosts-owner", "one"); for (const k of its) store.set(k, "{}"); store.set(S.HOST_SENT, JSON.stringify([{ of: "one", host: "h", chat: CHAT, id: "sent", text: "words of one", at, doubt: at }])); store.set(S.HOST_ANSWERS, JSON.stringify({ [`${CHAT}/q1`]: { of: "one", text: "an answer of one", picks: [], asked: "Which?", at } })); };
  const now = () => ({ told: its.filter((k) => store.has(k)), sent: /words of one/.test(store.get(S.HOST_SENT) ?? ""), answers: /an answer of one/.test(store.get(S.HOST_ANSWERS) ?? "") });
  fill(); const before = now(); await S.ownerLeft(); const other = now();
  ok(before.told.length === 3 && !other.told.length, "another account comes: nothing of the notifications stays", { before, other });
  ok(before.sent && before.answers && other.sent && other.answers, "…and the sent words and the answers that say whose they are do", { before, other });
  fill(); await S.forgetHosts(); const out = now();
  ok(!out.told.length && !out.sent && !out.answers, "a sign-out: all of them go", out);
}
done();
