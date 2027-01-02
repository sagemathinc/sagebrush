// ci: web-runner-sync.1 order=56 runner=bun
// The composer's drafts over two and three tabs of one browser, at random: page/drafts.ts itself, a copy of it for each
// tab, over one storage whose events come late; its room a thousandth of the page's. A person types, shortens, clears,
// sends, looks, goes to another chat and loads again, and a plain model says who had which text as it was changed. What
// was sent, or changed by one who had it, never comes back; what was typed last is in the tab it was typed in, and there
// after a reload unless the box said it wouldn't be. Its steps are seconds apart, and some computers sleep.
//   bun web/agents/test-agents-drafts-random.mjs [sequences] [first seed]
// Every run is the same: what the page takes from chance and the clock is made from the seed (CHANCE=n: made otherwise).
const N = +(process.argv[2] ?? 3000), SEED = +(process.argv[3] ?? 1), CHANCE = +(process.env.CHANCE ?? 0), DRAFTS_TS = process.env.DRAFTS_TS ?? new URL("page/drafts.ts", import.meta.url).pathname;
// (whose a draft is: the page's own functions for that, by the account signed in here, WHO, whose hosts' chats these are; none: this browser's own chats, and nobody's known.
//  Not said: one after the other)
if (process.env.WHO === undefined) { let bad = 0; for (const WHO of ["", "one"]) bad |= Bun.spawnSync([process.execPath, import.meta.path, ...process.argv.slice(2)], { env: { ...process.env, WHO }, stdio: ["ignore", "inherit", "inherit"] }).exitCode; process.exit(bad ? 1 : 0); }
const WHO = process.env.WHO, OUT_TS = await Bun.file(new URL("../workspace/hostlink/sign-out.ts", import.meta.url)).text();
const MARKS = new Bun.Transpiler({ loader: "ts" }).transformSync(OUT_TS.slice(OUT_TS.indexOf("export const DRAFT_OF"), OUT_TS.indexOf("/** Whose what a page keeps of the hosts")));
const stub = (names) => `const T = globalThis.__tab; ${names}`;
const STUBS = {
  "./session": `export const chatStore = T.chatStore, storeFailed = false, storeWaiting = false, writeWaiting = () => {}, state = T.state, current = () => ({ id: T.state.current });`,
  "./left": `export const over = false;`,
  "./composer-size": `export const fitComposer = () => {};`,
  "./state": `export const STORE = "s", dictation = { finish() {} }, editor = T.editor, hostAgents = ${WHO ? "{ has: () => true, opening: () => false, heard: () => true }" : "null"}; export let draftOf = ""; export const setDraftOf = (v) => { draftOf = v; T.draftOf = v; };`,
  "../../workspace/agent-chat/thread-store": `export const INDEX_KEY = "i";`,
  "../../workspace/hostlink/sign-out": `export const wordsHiddenLong = (at) => at <= Date.now() - 30 * 86_400_000, DRAFTS_KEY = "drafts", DRAFTS_AT_KEY = "drafts-at", HOST_CHAT_LISTS = "l", HOST_EARLY = "early", HOST_NEW = "n", HOSTS_FORGOTTEN = "forgotten", HOSTS_KEY = "hosts", isHostChat = (id) => ${!!WHO} && !id.startsWith("of:"), isNewHostChat = () => false, ownerNow = () => ${JSON.stringify(WHO || null)}, tabOwner = ownerNow, othersApart = () => {}; ${MARKS}`,
};
const out = await Bun.build({
  entrypoints: [DRAFTS_TS], format: "cjs", target: "browser",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^\./ }, (a) => (a.path in STUBS ? { path: a.path, namespace: "stub" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stub(STUBS[a.path]), loader: "js" }));
    b.onLoad({ filter: /drafts\.ts$/ }, async (a) => ({ contents: (await Bun.file(a.path).text()).replaceAll(") * 1024;", ");"), loader: "ts" }));
  } }],
});
if (!out.success) { console.log("FAIL the drafts' module builds", out.logs.join("\n")); process.exit(1); }
const code = await out.outputs[0].text(), tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const make = new Function("globalThis", "window", "localStorage", "sessionStorage", "navigator", "document", "BroadcastChannel", "setTimeout", "clearTimeout", "Date", "Math", "crypto", `const module = { exports: {} }, exports = module.exports;\n${code}\nreturn module.exports;`);

// (sequences that fail when one of the repairs is missing: run each time)
const PINNED = process.argv[3] ? [] : [10341, 10629, 11221, 1981, 2777, 6905, 11161, 16361, 3113, 5225, 6701];
const CHATS = ["a", "b", "c"], tokens = (t) => t.match(/v\d+/g) ?? [], key = (t) => tokens(t).join();
async function run(seed, scene) {
  const random = (s) => () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // (chance in the page itself (a tab's name, the marks of what it writes) and how long things take come from the seed too,
  //  apart from which steps there are; another CHANCE: other names, marks and times for the same steps)
  const rnd = random(seed * 2654435761 >>> 0), lane = (n) => random((Math.imul(seed, 1597334677) ^ Math.imul(CHANCE * 8 + n, 0x5851f42d)) >>> 0), names = lane(1), marks = lane(2), chance = lane(3);
  let now = Date.UTC(2026, 0, 1);
  const wait = (ms) => { now += Math.floor(ms * (0.5 + chance())); }, naps = seed % 8 === 5, nap = () => { if (naps && chance() < 0.2) now += 600_000; };
  // (now and then a mark drawn is one the tab has met in what it read or was told of. One it never met, or that another tab
  //  draws in the same moment, comes up again once in millions, and nothing here could tell)
  const met = (T, x) => { const end = /[ \t\n\r]*$/.exec(x ?? "")[0]; for (let i = end.length; i >= 12; i -= 12) T.met.add(end.slice(i - 11, i)); return x; };
  const its = (T) => [{ now: () => now }, Object.create(Math, { random: { value: names } }), { getRandomValues: (a) => { const its = T.draws?.shift(); if (its) { a.set(its); return a; } const l = [...T.met], old = l.length && marks() < 0.2 ? l[Math.floor(marks() * l.length)] : null; for (let i = 0; i < a.length; i++) a[i] = old ? " \t\n\r".indexOf(old[i]) : Math.floor(marks() * 256); return a; } }];
  const pick = (l) => l[Math.floor(rnd() * l.length)], log = [], store = new Map(), locks = new Set(), tabs = [];
  let v = 0, clock = 0;
  /** (events for the other tabs, each tab's in order, given to it at once or some steps later) */
  const tell = (from, f) => { for (const T of tabs) if (T !== from && T.open) T.inbox.push(f); };
  const hear = async (T) => { T.stale = null; while (T.inbox.length) T.inbox.shift()(T); await tick(); };
  // (what a tab was told comes before its timers, as in a browser, where it reads another tab's change no sooner than that)
  const due = async (T, told = true) => { for (let i = 0; i < 20 && T.timers.size; i++) { if (told) await hear(T); const [k, [f, when]] = [...T.timers][0]; T.timers.delete(k); now = Math.max(now, when); f(); await tick(); } };
  const start = async (T, chat) => {
    Object.assign(T, { open: true, inbox: [], timers: new Map(), on: new Map(), chatStore: { storedIds: () => new Set(CHATS), save() {} }, state: { current: chat, threads: CHATS.map((id) => ({ id })) }, editor: { value: "", putBeside(at, gone, words) { this.value = this.value.slice(0, at) + words + this.value.slice(at + gone); } }, held: [], said: null, met: new Set(), left: new Map(), session: T.session ?? new Map() });
    const own = [];
    const local = { getItem: (k) => { const x = met(T, (T.stale?.has(k) ? T.stale.get(k) : store.get(k)) ?? null); T.reads?.(k); return x; }, setItem(k, x) { T.stale?.delete(k); const oldValue = store.get(k) ?? null; if (oldValue !== x) { store.set(k, x); tell(T, (o) => o.on.get("storage")?.forEach((f) => f({ key: k, oldValue, newValue: met(o, x) }))); } }, removeItem(k) { T.stale?.delete(k); const oldValue = store.get(k) ?? null; if (store.delete(k)) tell(T, (o) => o.on.get("storage")?.forEach((f) => f({ key: k, oldValue, newValue: null }))); } };
    const setT = (f, ms = 0) => { T.timers.set(++clock, [f, now + ms]); return clock; }, clearT = (k) => T.timers.delete(k);
    const win = { addEventListener: (k, f) => T.on.set(k, [...(T.on.get(k) ?? []), f]), setTimeout: setT, clearTimeout: clearT, setInterval: () => 0 };
    const nav = { locks: { request: (name, f) => { locks.add(name); own.push(name); return Promise.resolve(f()).finally(() => locks.delete(name)); }, query: async () => ({ held: [...locks].map((name) => ({ name })) }) } };
    const doc = { createElement: () => ({ style: {}, setAttribute() {}, set textContent(x) { T.said = x; }, get textContent() { return T.said; } }), querySelector: () => null };
    class Channel { constructor() { T.chan = this; } postMessage(data) { const c = structuredClone(data); tell(T, (o) => o.chan?.onmessage?.({ data: c })); } close() {} }
    T.locks = own;
    T.m = make({ __tab: T }, win, local, { getItem: (k) => T.session.get(k) ?? null, setItem: (k, x) => T.session.set(k, x), removeItem: (k) => T.session.delete(k) }, nav, doc, Channel, setT, clearT, ...its(T));
    T.m.showDraft(); await tick();
  };
  const leave = (T) => { T.m.flushDrafts(); T.on.get("pagehide")?.forEach((f) => f({})); T.open = false; for (const l of T.locks) locks.delete(l); };
  // ---- the model: each chat's texts that somebody typed (or that two tabs' words became), alive until one who had it
  // changes it; who typed the last in each tab
  const alive = Object.fromEntries(CHATS.map((c) => [c, new Set()])), last = new Map();
  // (a text there was no room for, which the box says: the last copy that had stays stored, and is back after a reload)
  const before = new Map(), madeFrom = new Map(), isStored = (c, k) => [JSON.parse(store.get("drafts") ?? "{}")[c] ?? "", ...JSON.parse(store.get("early") ?? "[]").filter((e) => e.chat === c).map((e) => e.text)].some((t) => k.split(",").every((x) => tokens(t).includes(x)));
  const at = (T) => T.state.current, box = (T) => T.editor.value;
  const fail = (why, T) => { throw new Error(`seed ${seed}${CHANCE ? `, CHANCE=${CHANCE}` : ""}: ${why}\n  ${log.join("\n  ")}\n  box of ${T.name} in ${at(T)}: ${key(box(T)) || "empty"} (${box(T).length}); stored: ${Object.entries(JSON.parse(store.get("drafts") ?? "{}")).map(([k, t]) => `${k || "marks"}=${typeof t === "string" ? key(t) + ":" + t.length : JSON.stringify(t)}`).join(" ")}; beside: ${JSON.parse(store.get("early") ?? "[]").map((e) => e.chat + "=" + key(e.text)).join(" ")}`); };
  const seen = (T, must) => {
    const c = at(T), k = tokens(box(T)), live = new Set([...alive[c]].flatMap((x) => [x, ...(isStored(c, x) ? [] : before.get(x) ?? [])]).flatMap((x) => x.split(",")));
    // (a box that is as it was left, its words still waiting in this tab: they were never away)
    const stayed = k.length && T.left.get(c) === k.join() && key(T.m.draftsPending.get(c) ?? "") === k.join();
    for (const x of k) if (!live.has(x) && !stayed) fail(`${x} came back in ${T.name}, sent or changed before`, T);
    if (k.length && !alive[c].has(k.join())) { alive[c].add(k.join()); if (k.length > 1 && !before.has(k.join())) before.set(k.join(), [...new Set(k.flatMap((x) => before.get(x) ?? []))]); }
    if (must && alive[c].has(must) && !must.split(",").every((x) => k.includes(x) || tabs.some((o) => o.open && (tokens(o.m.draftsPending.get(c) ?? "").includes(x) || (at(o) === c && tokens(box(o)).includes(x)))))) fail(`${must}, typed last in ${T.name}, isn't there`, T);
  };
  const show = async (T, c) => { log.push(`${T.name} shows ${c}`); T.left.set(at(T), key(box(T))); T.state.current = c; T.m.showDraft(); await tick(); seen(T, last.get(T.name + c)); };
  // (words beside another's draft that two tabs' writes left out: still in this tab, which asks before it's closed)
  const waits = (T, c, k) => key(T.m.draftsPending.get(c) ?? "") === k && T.m.draftsUnkept();
  const change = (T, text) => {
    const c = at(T), had = key(box(T));
    // (two tabs' words joined in this box: each of them was had here)
    const gone = [...alive[c]].filter((x) => x.split(",").every((y) => had.split(",").includes(y)));
    for (const x of gone) alive[c].delete(x);
    // (nor is what it was before, in this tab or another: also where another's change of that wasn't kept)
    const older = (k, l = new Set()) => { for (const y of [...(before.get(k) ?? []), ...(madeFrom.get(k) ?? [])]) if (!l.has(y)) { l.add(y); older(y, l); } return l; }, olders = older(had);
    for (const x of olders) alive[c].delete(x);
    // (it, changed or sent by one who had it, is nobody's older version any more)
    for (const l of before.values()) for (let i = l.length; i--; ) if ((gone.includes(l[i]) || (!text && l[i].split(",").every((y) => had.split(",").includes(y)))) && isStored(c, l[i])) l.splice(i, 1);
    if (text) { alive[c].add(key(text)); madeFrom.set(key(text), had ? [had] : []); before.set(key(text), [...gone, ...(isStored(c, had) ? [] : [...(before.get(had) ?? []), ...[...olders].filter((x) => isStored(c, x))])]); }
    last.set(T.name + c, key(text));
  };
  const step = {
    type(T) { const text = `v${++v} ` + "x".repeat(Math.floor([20, 180, 330, 440, 505][Math.floor(rnd() * 5)] * (0.8 + rnd() / 5))); log.push(`${T.name} types v${v} (${text.length}) in ${at(T)}, over ${key(box(T)) || "nothing"}`); change(T, text); T.editor.value = text; T.m.putDraft(at(T), text); },
    shorten(T) { if (!box(T)) return; const text = `v${++v} s`; log.push(`${T.name} shortens ${key(box(T))} in ${at(T)} to v${v}`); change(T, text); T.editor.value = text; T.m.putDraft(at(T), text); },
    clear(T) { if (!box(T)) return; log.push(`${T.name} clears ${key(box(T))} in ${at(T)}`); change(T, ""); T.editor.value = ""; T.m.putDraft(at(T), ""); },
    send(T) { if (!box(T)) return; log.push(`${T.name} sends ${key(box(T))} in ${at(T)}`); change(T, ""); T.editor.value = ""; T.m.putDraft(at(T), "", true); },
    async go(T) { await show(T, pick(CHATS.filter((x) => x !== at(T)))); },
    async reload(T) {
      const c = at(T), was = last.get(T.name + c) === key(box(T)) ? key(box(T)) : "";
      T.m.flushDrafts(); await tick();
      const said = T.said; log.push(`${T.name} loads again on ${c}${said ? ", said not kept" : ""}`);
      leave(T);
      for (const x of CHATS) { const k = last.get(T.name + x); if (k && alive[x].has(k) && !isStored(x, k)) { alive[x].delete(k); for (const y of before.get(k) ?? []) if (isStored(x, y)) alive[x].add(y); } last.delete(T.name + x); }
      await start(T, c); seen(T, said ? null : was);
    },
  };
  for (let i = 0; i < 2 + (seed % 2); i++) { const T = { name: "T" + (i + 1) }; tabs.push(T); await start(T, "a"); }
  if (scene) {
    const say = (T, chat, text) => { T.state.current = chat; T.m.showDraft(); T.editor.value = text; T.m.putDraft(chat, text); }, write = async (T) => { T.m.flushDrafts(); await tick(); };
    const all = async () => { for (let n = 0; n < 60 && tabs.some((o) => o.inbox.length || o.timers.size); n++) for (const o of tabs) { await hear(o); await due(o); } };
    return scene({ tabs, store, say, write, all, wait, now: () => now, again: async (T) => { leave(T); await start(T, at(T)); return box(T); }, open: async (name) => { const T = { name }; tabs.push(T); await start(T, "a"); return T; } });
  }
  const late = seed % 3 === 0;
  for (let i = 0; i < 26; i++) {
    const T = pick(tabs);
    wait(3000);
    if (late) await hear(T);
    // (two tabs, each in a chat the other has no words waiting for, that write in the same moment: the second reads what was
    //  there before the first. Where both have words waiting for one chat, one of them still wins)
    const U = seed % 4 === 1 && rnd() < 0.3 ? tabs.find((o) => at(o) !== at(T) && !o.m.draftsPending.has(at(T)) && !T.m.draftsPending.has(at(o)) && !CHATS.some((c) => o.m.draftsPending.has(c) && T.m.draftsPending.has(c))) : null;
    if (U) {
      for (const o of tabs) { await hear(o); await due(o); }
      const was = new Map(store);
      log.push(`${T.name} and ${U.name} write at once:`);
      await step.type(T); await due(T, false);
      U.stale = was;
      const its = key(box(U)); // (…or writes what is kept once more, as a tab does after every change)
      if (rnd() < 0.5 || !its || !alive[at(U)].has(its) || JSON.parse(store.get("drafts") ?? "{}")[at(U)] !== box(U)) await step.type(U); else { log.push(`(${U.name} writes ${key(box(U)) || "nothing"} again)`); U.m.putDraft(at(U), box(U)); }
      await due(U, false);
      // (…and the first goes on in a third chat, on what the second has stored, before either was told of anything)
      const third = CHATS.find((c) => c !== at(T) && c !== at(U)), first = [at(T), key(box(T)), T.said];
      if (rnd() < 0.5 && !tabs.some((o) => o.m.draftsPending.has(third) || (o !== T && at(o) === third))) {
        await show(T, third); await step.type(T); await due(T, false);
      }
      nap();
      // (a busy tab reads what another wrote before it's told of it, now and then)
      for (let n = 0; tabs.some((o) => o.inbox.length || o.timers.size); n++) { if (n > 60) fail("the tabs write to each other for ever", T); for (const o of tabs) { if (rnd() < 0.5) await hear(o); await due(o, rnd() < 0.5); } }
      if (at(T) !== first[0] && !first[2] && alive[first[0]].has(first[1]) && !isStored(first[0], first[1]) && !waits(T, first[0], first[1])) fail(`${first[1]}, typed in ${T.name} before it went on elsewhere, isn't kept`, T);
      for (const o of [T, U]) { const k = key(box(o)); if (!o.said && !isStored(at(o), k)) fail(`${k}, typed in ${o.name} as another tab wrote, isn't kept, and nothing says so`, o); }
    }
    // (a tab reads what another wrote before it's told of it, and sends or empties that: it's gone)
    if (seed % 4 === 1 && rnd() < 0.2) {
      const O = pick(tabs.filter((o) => o !== T)), c = at(T);
      for (let n = 0; n < 3; n++) for (const o of tabs) { await hear(o); await due(o); }
      if (!tabs.some((o) => o !== T && o.m.draftsPending.has(c)) && !tabs.some((o) => o !== T && o !== O && at(o) === c)) {
        await step.type(T); await due(T, false); const k = key(box(T));
        if (at(O) !== c) await show(O, c);
        if (isStored(c, k) && key(box(O)) === k) {
          step[rnd() < 0.5 ? "send" : "clear"](O); await due(O, false);
          for (let n = 0; tabs.some((o) => o.inbox.length || o.timers.size); n++) { if (n > 60) fail("the tabs write to each other for ever", O); for (const o of tabs) { if (rnd() < 0.5) await hear(o); await due(o, rnd() < 0.5); } }
          if (isStored(c, k)) fail(`${k} came back in the storage, sent or emptied in ${O.name}`, O);
        }
      }
    }
    await step[pick(["type", "type", "type", "shorten", "clear", "send", "go", "go", "go", "reload"])](T);
    await tick();
    // (a person's next step is seconds later: the draft's timer has run, and the other tabs have heard; or, in some
    //  sequences, a tab that sleeps hears only as it's used)
    await due(T);
    if (late) { const o = pick(tabs); await hear(o); await due(o); await hear(pick(tabs)); }
    else for (let n = 0; tabs.some((o) => o.inbox.length || o.timers.size); n++) { if (n > 20) fail("the tabs write to each other for ever", T); for (const o of tabs) { await hear(o); await due(o); } }
    for (const c of CHATS) for (const x of alive[c]) if (isStored(c, x)) before.delete(x);
    if (!late) for (const o of tabs) {
      const k = key(box(o)), mine = last.get(o.name + at(o)) === k && alive[at(o)].has(k);
      if (o.said && k && isStored(at(o), k)) fail(`${k} is said not to be kept in ${o.name}, and it is`, o);
      const held = tabs.some((p) => p !== o && k.split(",").every((x) => tokens(p.m.draftsPending.get(at(o)) ?? "").includes(x)));
      if (!o.said && k && mine && !isStored(at(o), k) && !held) fail(`${k} isn't kept in ${o.name}, and nothing says so`, o);
    }
    if (process.env.TRACE) log.push(`   stored ${Object.entries(JSON.parse(store.get("drafts") ?? "{}")).map(([k, t]) => `${k || "marks"}=${typeof t === "string" ? key(t) + ":" + t.length : JSON.stringify(t)}`).join(" ")} | beside ${JSON.parse(store.get("early") ?? "[]").map((e) => `${e.chat}=${key(e.text)}${locks.has("sb-early-" + e.page) ? "" : "(closed)"}`).join(" ")} | ${tabs.map((o) => `${o.name}:${at(o)}[${key(box(o))}] ${[...o.m.draftsPending].map(([k, t]) => k + "=" + key(t)).join(" ")}`).join("; ")}`);
  }
}
let bad = 0;
// ---- writes in the same moment, one by one: A's words in chat a are lost to B's write, which hadn't seen them, and have to be
// back, with everyone's, once each tab has heard
const mark = (n) => Uint8Array.from({ length: 11 }, (_, i) => (n >> (2 * i)) & 3), SCENES = {
  "a third tab that has read A's words, and not been told of them, draws their mark again": async ({ tabs: [A, B], store, open, say, write }) => {
    const C = await open("C"), was = new Map([["drafts", null], ...store]);
    say(C, "c", "cherry");
    say(A, "a", "apple"); A.draws = [mark(1)]; await write(A);
    C.state.current = "a"; C.m.showDraft();
    B.stale = was; say(B, "b", "berry"); await write(B);
    C.draws = [mark(1)]; await write(C);
    return ["apple", "berry", "cherry"];
  },
  "a record with all the marks it can have: A draws the oldest again": async ({ tabs: [A, B], store, open, say, write }) => {
    const C = await open("C");
    let was;
    for (let n = 1; n <= 48; n++) { if (n === 48) was = new Map(store); say(C, "c", `cherry ${n}`); C.draws = [mark(n)]; await write(C); }
    say(A, "a", "apple"); A.draws = [mark(1)]; await write(A);
    B.stale = was; say(B, "b", "berry"); await write(B);
    return ["apple", "berry", "cherry 48"];
  },
  "A writes just after B has read the record it changes": async ({ tabs: [A, B], say, write }) => {
    say(A, "a", "apple"); say(B, "b", "berry");
    B.reads = (k) => { if (k !== "drafts") return; B.reads = null; A.m.flushDrafts(); };
    await write(B);
    return ["apple", "berry", undefined];
  },
};
for (const [what, scene] of Object.entries(SCENES)) {
  let got, want;
  // (an even seed that is no third: two tabs, told of each other's writes in order)
  await run(2, async (x) => { want = await scene(x); await x.all(); const d = JSON.parse(x.store.get("drafts") ?? "{}"); got = [d.a, d.b, d.c, await x.again(x.tabs[0])]; }).catch((e) => { got = String(e?.stack); });
  const good = JSON.stringify(got) === JSON.stringify([...(want ?? []), "apple"]);
  console.log(good ? `ok   ${what}: all are kept` : `FAIL ${what}: all are kept  ${JSON.stringify({ got, want })}`);
  if (!good) bad++;
}
// ---- when a chat was typed in last: two tabs' words put together later were typed when the later of them was, also for the
// pages after that one; words typed since count as they're typed
{
  let got = null;
  await run(2, async ({ tabs: [A, B], store, say, write, all, wait, now, again }) => {
    const at = () => JSON.parse(store.get("drafts-at") ?? "{}").a ?? 0;
    say(A, "a", "apple"); await write(A); await all(); wait(60_000);
    const t0 = now(); say(B, "a", "berry"); await write(B); await all(); const t1 = now(); wait(60_000);
    const early = JSON.parse(store.get("early") ?? "[]").length;
    await again(B); await all(); const both = B.editor.value, one = [B.m.typedAt("a"), at()]; wait(60_000);
    await again(B); await all(); const two = [B.m.typedAt("a"), at()]; wait(60_000);
    const t2 = now(); say(B, "a", `${both} cherry`); await write(B); await all();
    got = { early, both, then: [...one, ...two].map((t) => t >= t0 && t <= t1), since: [B.m.typedAt("a"), at()].map((t) => t >= t2) };
  }).catch((e) => { got = String(e?.stack); });
  const good = got.early === 1 && /apple/.test(got.both) && /berry/.test(got.both) && got.then.every(Boolean) && got.since.every(Boolean);
  console.log(good ? "ok   two tabs' words put together: typed when the later of them was, after two reloads too, till more is typed" : `FAIL two tabs' words put together: typed when the later of them was  ${JSON.stringify(got)}`);
  if (!good) bad++;
}
const kinds = {}, t0 = Date.now();
for (const seed of [...PINNED, ...Array.from({ length: N }, (_, i) => SEED + i)]) {
  try { await run(seed); } catch (e) { const why = String(e?.message ?? e), kind = /came back/.test(why) ? "came back" : /isn't there|elsewhere, isn't kept/.test(why) ? "lost" : /said not to be|nothing says/.test(why) ? "said wrong" : /for ever/.test(why) ? "never quiet" : "threw"; kinds[kind] = (kinds[kind] ?? 0) + 1; if (!bad++ || process.env.ALL) console.log("FAIL " + (kind === "threw" ? String(e?.stack) : why).slice(0, 4000)); }
}
const failed = Object.values(kinds).reduce((a, b) => a + b, 0);
if (bad && !failed) console.log(`${bad} of the writes one by one failed`);
else console.log(bad ? `${failed} of ${PINNED.length + N} sequences failed ${JSON.stringify(kinds)}` : `ok   ${PINNED.length + N} random sequences over two and three tabs: nothing sent or changed comes back, nothing typed last is lost unsaid (${Date.now() - t0} ms)\nall passed`);
process.exit(bad ? 1 : 0);
