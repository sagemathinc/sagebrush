// ci: web-runner order=618 runner=bun
// Who is signed in, asked again by the Agents page while it has no answer that counts (page/signed-out.ts,
// ../workspace/account.ts): the real modules, each tab with a page of its own (fake, but for the account's place), one
// storage, and a clock and a site of the test's own. Each question waits here till the test answers it, so in any order.
// Then the same at random, also with a fault planted, which that has to find. In the browser: test-agents-signed-out.mjs.
//   bun web/agents/test-agents-account-retry.mjs [SEEDS]
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
const { ok, done } = check("agents-account-retry"), here = import.meta.dirname, SEEDS = Number(process.argv[2] ?? 300);

// ---- the page's modules, in one script that each tab runs for itself; what they only pass on to is left out
const NONE = "() => {}", stubs = {
  "page/my-files": { browsersLook: NONE, myBrowsers: NONE, onMyFiles: NONE, setAccount: NONE },
  "page/afresh": { asks: NONE }, "page/dom": { CLOSE_MENUS: `"x"`, hushToasts: NONE }, "page/render": { copyText: NONE }, "page/drafts": { draftsUnkept: NONE, flushDrafts: NONE },
  "page/global": { hasGlobal: NONE, reopenGlobal: NONE, shutGlobal: NONE }, "page/kept-files": { flush: NONE }, "page/questions": { keepAnswers: "() => []" },
  "page/unsent": { unsentSaid: NONE, wordsFor: NONE }, "page/host-live": { hasHostLinks: "() => !!globalThis.linked", letGoOfHosts: "() => { globalThis.linked = false; }", onNotAdmitted: "new Set()", ourHosts: NONE },
  "page/state": { draftOf: "null", editor: "{}", workspace: "null" }, "page/session": { save: "() => {}", session: "{}", state: "{ threads: [] }" }, "page/ui-flag": { uiNext: "() => !globalThis.oldPage" },
  "page/host-drive": { codeReady: NONE }, "page/away-browser": { bringers: NONE, foldersAway: "async () => []" }, "page/put-away": { openBringBack: NONE },
  "page/settings": { openSettings: NONE, settingsInMenu: "() => []" }, "page/about": { openAbout: NONE },
  "hostlink/hosts": { hostRecords: "() => []" },
};
async function script(faults = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-account-retry-")), entry = join(dir, "entry.ts"), at = (f) => JSON.stringify(join(here, f));
  writeFileSync(entry, `import { mountSideAccount, personName } from ${at("page/account.ts")}; import { knowOwner } from ${at("../workspace/account.ts")};
import { signedInHere } from ${at("../workspace/signed-in.ts")}; import { copyHidden, inDoubt } from ${at("../workspace/hostlink/sign-out.ts")};
globalThis.page = { mountSideAccount, personName, knowOwner, signedInHere, copyHidden, inDoubt };`);
  const left = new Set(faults);
  const r = await Bun.build({ entrypoints: [entry], target: "browser", format: "iife", plugins: [{ name: "stand-ins", setup: (b) => b.onLoad({ filter: /web\/(agents|workspace)\/.*\.ts$/ }, async ({ path }) => {
    const stub = Object.entries(stubs).find(([k]) => path.endsWith(`/${k}.ts`));
    if (stub) return { loader: "ts", contents: Object.entries(stub[1]).map(([k, v]) => `export const ${k} = ${v};`).join("\n") };
    let contents = await Bun.file(path).text();
    for (const f of faults) if (path.endsWith(f.in) && contents.includes(f.was)) { contents = contents.replace(f.was, () => f.now); left.delete(f); }
    return { loader: "ts", contents };
  }) }] });
  rmSync(dir, { recursive: true });
  if (!r.success || left.size) throw new Error(left.size ? `not where it was: ${[...left].map((f) => f.was)}` : r.logs.join("\n"));
  return r.outputs[0].text();
}

// ---- a browser
class Element {
  children = []; dataset = {}; classes = new Set(); hidden = false; text = "";
  classList = { add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c), toggle() {}, contains: (c) => this.classes.has(c) };
  append(...l) { this.children.push(...l); }
  replaceChildren(...l) { this.children = l; }
  setAttribute() {} addEventListener() {} remove() {}
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(" "); }
  set textContent(t) { this.text = t; }
}
const hash = (id) => createHash("sha256").update(`sagebrush-account\n${id}`).digest("hex");
const settled = () => new Promise((r) => setImmediate(r)); // (nothing in the page waits for more than promises)
class Browser {
  now = 1_800_000_000_000; t0 = this.now; n = 0; timers = new Map(); store = new Map(); tabs = [];
  /** the questions not answered yet; and what the site answers at once, if it does */
  open = []; auto = null; log = [];
  constructor(code) { this.code = code; this.store.set("sb-hosts-owner", "A"); }
  timer(f, ms, tab) { const id = ++this.n; this.timers.set(id, { at: this.now + Math.max(0, ms || 0), f, tab }); return id; }
  async tab({ oldPage = false } = {}) {
    const w = this, target = new EventTarget(), slot = new Element(), tab = { slot, asked: [] }, now = () => w.now, session = new Map();
    const storage = (m, tell) => { const set = (k, v) => { const was = m.get(k) ?? null; if (was === v) return; if (v === null) m.delete(k); else m.set(k, v); tell?.(k, v); }; return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => set(k, String(v)), removeItem: (k) => set(k, null) }; };
    const heard = (key, newValue) => { for (const t of w.tabs) if (t !== tab) w.timer(() => t.say("storage", { key, newValue }), 0); };
    const g = {
      oldPage, slot, setTimeout: (f, ms, ...a) => w.timer(() => f(...a), ms, tab), clearTimeout: (id) => void w.timers.delete(id), BroadcastChannel: undefined, MutationObserver: undefined,
      Date: class extends Date { constructor(...a) { a.length ? super(...a) : super(w.now); } static now = now; }, performance: { now },
      localStorage: storage(w.store, heard), sessionStorage: storage(session), navigator: { onLine: true }, confirm: () => true,
      location: { pathname: "/agents", search: "", hash: "", href: "https://site.test/agents", origin: "https://site.test", reload() { tab.loads = (tab.loads ?? 0) + 1; }, assign() {} },
      indexedDB: { deleteDatabase: () => { const r = {}; queueMicrotask(() => r.onsuccess?.()); return r; }, open() { throw new Error("none"); } },
      crypto: { subtle: { digest: async (_, d) => new Uint8Array(createHash("sha256").update(d).digest()).buffer }, getRandomValues: (b) => crypto.getRandomValues(b) },
      AbortSignal: { timeout: (ms) => { const c = new AbortController(); w.timer(() => c.abort(), ms); return c.signal; } },
      document: Object.assign(new EventTarget(), { visibilityState: "visible", head: new Element(), body: new Element(), createElement: () => new Element(), getElementById: (id) => (id === "acctslot" ? slot : id === "sbacct-css" ? {} : null), querySelector: () => null, querySelectorAll: () => [] }),
      fetch: (_, { signal }) => new Promise((yes, no) => {
        const q = { tab, at: w.now, end: (what) => {
          if (!w.open.includes(q)) return;
          w.open = w.open.filter((x) => x !== q); w.log.push({ ...q, what, came: w.now, late: Number(w.store.get("sagebrush-signed-in-asked")) > q.at });
          if (what === "lost") no(new Error("lost")); else yes(what === "503" ? new Response("", { status: 503 }) : what === "out" ? new Response("", { status: 401 }) : Response.json({ account_id: what[0], name: what, email: "" }));
        } };
        w.open.push(q); tab.asked.push(w.now);
        signal?.addEventListener("abort", () => q.end("lost"));
        if (w.auto) { const what = typeof w.auto === "function" ? w.auto() : w.auto; if (w.late) w.timer(() => q.end(what), w.late()); else q.end(what); }
      }),
      addEventListener: (...a) => target.addEventListener(...a), removeEventListener: (...a) => target.removeEventListener(...a), dispatchEvent: (e) => target.dispatchEvent(e),
    };
    g.window = g.globalThis = g.self = g;
    tab.say = (type, more = {}) => target.dispatchEvent(Object.assign(new Event(type), more));
    w.tabs.push(tab);
    new Function(...Object.keys(g), w.code)(...Object.values(g));
    tab.page = g.page; tab.world = g;
    g.page.mountSideAccount(async () => true, () => {});
    await w.go(0);
    return tab;
  }
  /** `ms` later. */
  async go(ms) {
    const end = this.now + ms;
    for (await settled(); ; await settled()) {
      let next = null;
      for (const [id, t] of this.timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      this.timers.delete(next[0]); this.now = Math.max(this.now, next[1].at);
      next[1].f(); this.each?.();
    }
    this.now = end;
  }
  /** The tab's question that has waited longest is answered. */
  async say(tab, what) { this.open.find((x) => x.tab === tab)?.end(what); await this.go(0); }
  waits(tab) { return this.open.filter((x) => x.tab === tab).length; }
}
/** what a tab's place for the account shows: a name, "out" (Sign in), or null */
const shows = (t) => (t.slot.hidden ? null : t.slot.children[0]?.className === "sbacct-in" ? "out" : t.page.personName());
/** …and what it knows */
const state = (w, t) => ({ shows: shows(t), known: t.page.signedInHere()?.slice(0, 6), hidden: !!t.page.copyHidden(), doubt: t.page.inDoubt(), waits: w.waits(t), asked: t.asked.map((x) => x - w.t0), timers: [...w.timers.values()].filter((x) => x.tab === t).map((x) => x.at - w.now) });

/** The cases, in order: each says whether it's as it should be, what it is, and what there was instead. */
async function* cases(code) {
  const start = async () => { const w = new Browser(code); w.auto = "A1"; const t = await w.tab(), u = await w.tab(); w.auto = null; await w.go(6000); return { w, t, u }; };
  /** `t` asks, and then `u`, which has its answer first */
  const overtaken = async (w, t, u, how = () => t.say("focus")) => { how(); await w.go(200); void u.page.knowOwner(true); await w.go(100); await w.say(u, "A2"); };

  // ---- a settled answer ends it
  for (const slow of [false, true]) {
    const { w, t, u } = await start();
    await overtaken(w, t, u);
    await w.say(t, "out"); await w.go(1800); await w.say(t, "503");
    await w.go(3500); t.say("focus"); await w.go(slow ? 1800 : 100); // (slow: the time to ask again comes while this one waits)
    const one = w.waits(t) === 1;
    await w.say(t, "A3"); const n = t.asked.length;
    w.auto = "503"; await w.go(300_000);
    yield [one && t.asked.length === n && shows(t)?.[0] === "A" && !t.page.copyHidden(), `a late answer, then none; asked as the page is looked at${slow ? ", answered after the time to ask again" : ""}: that answer ends it, and the account stays`, state(w, t)];
  }
  // ---- a late answer that names another account, and none to the question whether that's so
  for (const [what, how] of [["the page is looked at", (t) => t.say("focus")], ["it's asked whose the computers are", (t) => void t.page.knowOwner(true)]]) {
    const { w, t, u } = await start();
    await overtaken(w, t, u, () => how(t));
    await w.say(t, "B"); await w.say(t, "503");
    const stays = shows(t)?.[0] === "A" && !t.page.copyHidden(), n = t.asked.length;
    w.auto = "out"; await w.go(5500);
    yield [stays && t.asked.length > n && shows(t) === "out" && t.page.copyHidden(), `${what}, a late answer names another account, and then there is none: asked again within five seconds`, state(w, t)];
  }
  // ---- late each time
  for (const [what, how] of [["the page is looked at", (t) => t.say("focus")], ["it's asked whose the computers are", (t) => void t.page.knowOwner(true)]]) {
    const { w, t, u } = await start();
    how(t);
    for (let i = 0; i < 3 && w.waits(t); i++) { await w.go(100); void u.page.knowOwner(true); await w.go(1); await w.say(u, "A2"); await w.say(t, "out"); }
    const stays = shows(t)?.[0] === "A" && !t.page.copyHidden() && !w.waits(t), n = t.asked.length;
    w.auto = "out"; await w.go(5500);
    yield [stays && t.asked.length > n && shows(t) === "out" && t.page.copyHidden(), `${what}, and each answer is late: none is used, and it's asked again within five seconds`, state(w, t)];
  }
  {
    const { w, t, u } = await start();
    void t.page.knowOwner(true);
    for (let i = 0; i < 3; i++) { await w.go(100); await w.say(t, "B"); await w.go(100); void u.page.knowOwner(true); await w.go(1); await w.say(u, "A2"); await w.say(t, "B"); }
    const n = t.asked.length, of = w.store.get("sb-hosts-owner"), waits = w.waits(t);
    w.auto = "A3"; await w.go(5500);
    yield [of === "A" && !waits && t.asked.length > n && shows(t)?.[0] === "A" && !t.page.copyHidden(), "…nor when each names another account, twice: the computers stay this one's", { of, ...state(w, t) }];
  }
  // ---- an older answer for the same account
  {
    const { w, t, u } = await start();
    await overtaken(w, t, u);
    await w.say(t, "out"); await w.say(t, "503"); await w.go(4999);
    await overtaken(w, t, u, () => w.go(1)); await w.go(1);
    await w.say(t, "A0");
    const old = shows(t), more = w.waits(t);
    w.auto = "out"; await w.go(120_000); if (w.waits(t)) await w.say(t, "out");
    await w.go(10_000);
    yield [old !== "A0" && more === 1 && shows(t) === "out", "an older answer for the same account, as it's asked again: its name isn't taken, and the site is asked once more", { old, more, ...state(w, t) }];
  }
  for (const then of ["A", "out"]) {
    const { w, u } = await start(), t = await w.tab(), seen = [];
    for (let i = 0; i < 3; i++) { await w.go(100); void u.page.knowOwner(true); await w.go(1); await w.say(u, then === "A" ? "A2" : "out"); await w.say(t, "A0"); seen.push(shows(t)); }
    if (then === "out") { yield [seen.every((x) => x === null) && t.page.signedInHere() === "", "a page starts, and three answers in a row are late, after another tab's that nobody is signed in: none is used", { seen, ...state(w, t) }]; continue; }
    const n = t.asked.length, drawn = t.slot.children[0];
    w.auto = "503"; await w.go(5100); const kept = shows(t) === "A0" && t.slot.children[0] === drawn;
    w.auto = "A3"; await w.go(10_000); const now = shows(t), m = t.asked.length; await w.go(600_000);
    yield [seen[0] === null && seen[1] === null && kept && now === "A3" && m > n && t.asked.length === m, "a page starts, and three answers in a row are older than another tab's: the account is there, stays while there is no answer, and its name is read again", { seen, kept, now, ...state(w, t) }];
  }
  // ---- no answer hides nothing, and it's asked ever later
  {
    const { w, t } = await start(), drawn = t.slot.children[0];
    w.auto = "503"; t.say("focus"); await w.go(700_000);
    const [first, ...l] = t.asked.slice(1, 10), gaps = l.map((x, i) => Math.round((x - [first, ...l][i]) / 1000));
    yield [JSON.stringify(gaps) === "[5,10,20,40,80,120,120,120]" && shows(t) === "A1" && t.slot.children[0] === drawn, "no answer as the page is looked at: the account stays, with its menu, and it's asked again after 5 seconds, then ever later, up to two minutes", { gaps, ...state(w, t) }];
    w.auto = "A1"; await w.go(120_000); const n = t.asked.length; await w.go(600_000);
    yield [t.asked.length === n && shows(t) === "A1" && t.slot.children[0] === drawn, "…and no more once there is one", state(w, t)];
  }
  for (const oldPage of [false, true]) {
    const w = new Browser(code); w.auto = "503"; const t = await w.tab({ oldPage }); w.auto = "A1"; await w.go(4900);
    const early = shows(t); await w.go(200); const n = t.asked.length; await w.go(600_000);
    yield [early === null && shows(t) === "A1" && t.asked.length === n, `no answer as ${oldPage ? "the old page" : "a page"} starts: its account is there after five seconds, and no more is asked`, state(w, t)];
  }
  {
    const w = new Browser(code); w.auto = "503"; const t = await w.tab(); w.auto = "A1"; await w.go(1000); t.say("online"); await w.go(1);
    yield [shows(t) === "A1", "…and at once when the network is back", state(w, t)];
  }
  // ---- signed in and out again within a moment, and the computers' connections opened in it
  {
    const { w, t } = await start();
    w.auto = "out"; t.say("focus"); await w.go(10_000);
    t.world.linked = true; t.say("storage", { key: "sagebrush-signed-in" }); await w.go(100);
    yield [t.page.copyHidden() && !t.world.linked, "signed out, and a connection opened as an account came and went: let go of", state(w, t)];
  }
}

// ---- at random
/** One run: what went wrong, or null. The site's account changes, and the tabs' questions are answered in any order, or not.
 *  Then it changes no more, each tab asks once, whatever comes of that, and from then on the site answers. */
async function run(code, seed) {
  let s = seed * 2654435761 >>> 0;
  const rnd = (n) => { s = (s + 0x6d2b79f5) >>> 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) % n; };
  const w = new Browser(code); let who = "A", k = 1, wrong = null;
  let n = 0; // (each answer has a name of its own)
  const truth = () => (who === "out" ? "out" : `${who}${k}.${++n}`), said = new Map(); // (what the site had as each was asked)
  /** Since when nobody is signed in, by an answer asked for after every other one had come; and since when that is known */
  let lastIn = 0, out = null, known = null, read = 0;
  w.each = () => {
    for (; read < w.log.length; read++) {
      const q = w.log[read];
      if (q.what === "out" && q.at > lastIn) out = q.at;
      else if (/^[AB]/.test(q.what) && (out === null || q.at >= out)) { out = null; lastIn = q.came; }
    }
    for (const q of w.open) if (!said.has(q)) said.set(q, truth());
  };
  const look = () => {
    w.each();
    if (out === null) { known = null; return; }
    if (w.tabs[0].page.signedInHere() !== "") wrong ??= `${w.now - w.t0}: nobody is signed in, and that isn't known`;
    known ??= w.now;
    // (a tab's place for the account is read again every five seconds at most)
    for (const t of w.tabs) if (w.now - known > 5100 && /^[AB]/.test(shows(t) ?? "")) wrong ??= `${w.now - w.t0}: nobody is signed in, and a tab names ${shows(t)}`;
  };
  const go = async (ms) => { for (let left = ms; left > 0; left -= 500) { await w.go(Math.min(left, 500)); look(); } };
  const answer = async (fair = false) => { if (!w.open.length) return; const q = w.open[rnd(w.open.length)], x = fair ? 0 : rnd(10); q.end(x < 6 ? said.get(q) ?? truth() : x < 7 ? "lost" : "503"); await w.go(0); look(); };
  for (let i = 0, n = 2 + rnd(2); i < n; i++) { await w.tab(); look(); if (rnd(2)) await answer(); }
  for (let i = 0, n = 10 + rnd(40); i < n; i++) {
    const t = w.tabs[rnd(w.tabs.length)], x = rnd(12);
    if (x < 5) await answer();
    else if (x < 8) await go(1 + rnd([300, 3000, 9000][rnd(3)]));
    else if (x < 9) { t.say("focus"); await w.go(0); look(); }
    else if (x < 10) { void t.page.knowOwner(true); await w.go(0); look(); }
    else if (x < 11) { t.say("online"); await w.go(0); look(); }
    else { who = ["A", "A", "B", "out"][rnd(4)]; k++; }
  }
  while (w.open.length) await answer(true);
  who = ["A", "B", "out"][rnd(3)]; k++;
  await go(5100);
  for (const t of w.tabs) { t.say("focus"); await w.go(rnd(300)); look(); }
  for (let i = rnd(12); i > 0; i--) { if (rnd(3)) await answer(); else await go(1 + rnd(1500)); }
  w.late = () => 1 + rnd(400); w.auto = truth;
  await go(600_000);
  if (wrong) return wrong;
  const asked = w.log.length;
  await go(1_200_000);
  for (const t of w.tabs) {
    const it = shows(t);
    if (w.log.length !== asked || state(w, t).timers.length) return `the asking doesn't end: ${JSON.stringify(state(w, t)).slice(0, 300)}`;
    if (it?.[0] !== truth()[0] || t.page.signedInHere() !== (who === "out" ? "" : hash(who))) return `the site has ${truth()}, and a tab shows ${it}`;
    // (late: another one, asked for after it, had come before it, and counted)
    if (it !== "out" && w.log.find((q) => q.what === it).late) return `a tab shows ${it}, which came late`;
  }
  return null;
}
const runs = async (code, n, stop = false) => { const bad = []; for (let i = 1; i <= n && !(stop && bad.length); i++) { const e = await run(code, i).catch((e) => `error: ${e?.stack ?? e}`); if (e) bad.push([i, e]); } return bad; };
const code = await script();
for await (const [good, what, detail] of cases(code)) ok(good, what, detail);
{
  const bad = await runs(code, SEEDS);
  ok(!bad.length, `${SEEDS} runs at random: in the end each tab shows the site's account and asks no more, and none names one after a newer answer that nobody is signed in`, [bad.length, ...bad.slice(0, 2)]);
}
// ---- the same with a fault planted: the cases find it, and the runs at random the first four too
const ACCOUNT = "workspace/account.ts", PAGE = "page/signed-out.ts", TOLD = `if (typeof dispatchEvent === "function") dispatchEvent(`;
for (const [what, random, fault] of process.argv[3] === "plain" ? [] : [
  ["a settled answer doesn't end the asking", true, { in: PAGE, was: "missing = !(e as CustomEvent<boolean>).detail;", now: "missing ||= !(e as CustomEvent<boolean>).detail;" }],
  ["no answer to the question whether it's another account, and nobody asks again", true, { in: ACCOUNT, was: TOLD, now: `if (i || a.state !== "none") dispatchEvent(` }],
  ["an older answer for the same account counts", true, { in: ACCOUNT, was: "!olderThanKnown(asked);", now: "!(await outdated(id, asked));" }],
  ["a late answer counts, whatever it says", true, { in: ACCOUNT, was: "!olderThanKnown(asked);", now: "true;" }],
  ["late each time, and nobody asks again", false, { in: ACCOUNT, was: TOLD, now: "if (i < 2) dispatchEvent(" }],
  ["late each time, and the last one is used", false, { in: ACCOUNT, was: `.catch(() => true)) ? { state: "none" } :`, now: ".catch(() => true)) ? a :" }],
  ["the page doesn't hear that no answer counts", false, { in: PAGE, was: "addEventListener(ACCOUNT_READ,", now: `addEventListener("nothing",` }],
  ["more than one time to ask again", false, { in: PAGE, was: "if (againT !== undefined) return;", now: "" }],
  ["it's never asked later than after five seconds", false, { in: PAGE, was: "wait = Math.min(2 * wait, EVERY_MS);", now: "" }],
  ["the network back: no more than as the page is looked at", false, { in: PAGE, was: "if (againT !== undefined) retry(); else if (uiNext())", now: "if (uiNext())" }],
  ["the account's place is drawn anew each time", false, { in: PAGE, was: "if (side.shows() === null && !side.named())", now: "if (side.shows() !== undefined)" }],
  ["connections opened in that moment stay", false, { in: PAGE, was: "(now === hid && !(now && (hasHostLinks() || opened)))", now: "now === hid" }],
]) {
  const bad = await script([fault]), found = [];
  for await (const [good, row] of cases(bad)) if (!good) found.push(row);
  const [by] = random ? await runs(bad, SEEDS, true) : [];
  ok(found.length && (!random || (by && !/^error/.test(by[1]))), `a fault planted (${what}): found by ${found.length} of the cases${by ? `, and by run ${by[0]}: ${by[1].slice(0, 90)}` : ""}`, by);
}
done();
