// ci: web-runner order=401 runner=bun
// TimeTravel of a notebook that is a file somewhere (a host's), open in tabs of one browser while a program writes it too:
// every read, save and notice of the file late at random, tabs opened and closed on the way, and few different lines, so that
// texts come back. LocationDoc and NotebookHistory as they are, the rest a stand-in. Against a model, the list of the texts the
// file had and what was typed in each tab:
//   - each version is a text the file had, or one an editor had as typed, and stands for one of them only;
//   - in the order the file had them, and in the order each tab typed them;
//   - "changed elsewhere" is said of the program's, and of those alone;
//   - none is missing of what was typed, nor of what the program wrote and a tab read;
//   - once all is still, the newest version is the notebook.
//   bun web/notebook/test-file-versions.mjs            (SEEDS=1-1200; one of them, with its log: SEEDS=17)
import { LocationDoc } from "../workspace/location-doc.ts";
import { NotebookHistory, mergeText } from "./history.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (Web Locks, those of one browser)
const chains = new Map(), held = [];
const locks = {
  async request(name, o, f) {
    if (typeof o === "function") f = o;
    const l = { name };
    if (o?.mode === "shared") { held.push(l); try { return await f(l); } finally { held.splice(held.indexOf(l), 1); } }
    const p = (chains.get(name) ?? Promise.resolve()).then(() => f(l));
    chains.set(name, p.catch(() => {}));
    return p;
  },
  query: async () => ({ held: [...held] }),
};
Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });

// (a file's text: a program's has a form of its own, as an .ipynb has)
const codeOf = (text) => text.replace(/\n%.*$/, "");
const docOf = (text) => ({ mode: "python", cells: [{ id: "a", code: text }] });
/** One browser's store of one notebook's versions, as each tab has it; a tab hears of another's after `heard`. */
function browser(id, late, heard = late) {
  const rows = new Map(), tabs = new Set();
  let file;
  return () => {
    const subs = new Set(), told = (env) => { for (const f of subs) f(env); };
    tabs.add(told);
    const store = {
      id, appending: Promise.resolve(),
      append(env) {
        const e = structuredClone(env);
        store.appending = store.appending.then(() => sleep(late())).then(() => { rows.set(e.time, e); for (const t of tabs) if (t !== told) setTimeout(() => t(e), heard()); });
      },
      async loadInitial() { await sleep(late()); return { patches: [...rows.values()], hasMore: false }; },
      async latestVersionTime() { return [...rows.keys()].sort().at(-1) ?? null; },
      subscribe(f) { subs.add(f); return () => subs.delete(f); },
      async file(now) { await sleep(late()); if (now) file = structuredClone(now); return structuredClone(file); },
    };
    return store;
  };
}
/** The host's file: each version it had, whose, and the tabs it told. */
function host(text, late, log, keeps = false) {
  let kept = null;
  const had = [{ v: "v0", text, raw: text, by: null }], subs = new Set();
  const put = (raw, by) => { const t = codeOf(raw); had.push({ v: `v${had.length}`, text: t, raw: by.name === "program" ? `${t}\n%${had.length}` : raw, by }); log(`${by.name} wrote ${had.at(-1).v} ${JSON.stringify(t)}`); for (const f of subs) setTimeout(f, late()); return had.at(-1); };
  const place = (tab) => ({
    id: "h", label: "H", caps: {}, writable: () => true, status: () => "online",
    onChange: (f) => { subs.add(f); return () => subs.delete(f); },
    async read() { await sleep(late()); const x = had.at(-1); await sleep(late()); kept = x; if (tab.open) { tab.had.push(x); log(`${tab.name} read ${x.v}`); } return { bytes: new TextEncoder().encode(x.raw), version: x.v, sha256: x.v }; },
    // (what this browser read last, shown at once as a tab opens: LocationDoc.open)
    ...(keeps && { async recent() { await sleep(late() / 4); const x = kept; return x && { bytes: new TextEncoder().encode(x.raw), version: x.v, sha256: x.v }; } }),
    async versions([path]) { await sleep(late()); const { v } = had.at(-1); await sleep(late()); return [{ path, version: v }]; },
    async writeIfUnchanged(_p, bytes, sha) {
      await sleep(late());
      const now = had.at(-1);
      if (now.v !== sha) { await sleep(late()); return { conflict: true, current: { version: now.v, sha256: now.v } }; }
      const x = put(new TextDecoder().decode(bytes), tab);
      await sleep(late());
      return { ok: true, version: x.v, sha256: x.v };
    },
  });
  return { had, put, place, of: (v) => had.find((x) => x.v === v) };
}
/** A notebook open in a tab: what place-notebook.ts and notebook-chrome.ts do of it. */
function openTab(name, H, store, rnd, log) {
  const tab = { name, open: true, file: null, shown: null, had: [], typed: [], was: [], unsure: new Set(), text: null };
  let h = null, busy = false, merged = null, timer = null, reloading = false;
  const queue = [], keep = async () => { if (busy) return; busy = true; for (let x; h?.session && (x = queue.shift()); ) { const n = h.editTimes().length; await x(h); if (process.env.LOG) log(`    ${name}: ${x} ${n} -> ${h.editTimes().length} ${JSON.stringify(h.docOfHead().cells?.[0]?.code)}`.replace(/\s+/g, ' ').slice(0, 160)); } busy = false; };
  const later = (f) => { queue.push(f); void keep(); };
  const record = (text, shown) => { if (text !== shown && text === tab.now) { if (shown !== undefined) tab.was.push(text); return; } tab.now = text; if (text !== shown) { tab.typed.push(text); tab.was.push(text); }
    const f = (h) => h.typed(docOf(text), shown === undefined ? undefined : docOf(shown));
    later(text === shown ? back(text, f) : f); };
  // (put back over what was typed here, by the file's: one version more of that)
  const back = (text, f) => again(async (h) => { const { mine } = h, r = await f(h); if (h.mine && h.mine !== mine) tab.was.push(text); return r; });
  // (and one more of the file's newest, where that was put back over it)
  const again = (f) => async (h) => {
    const was = h.head(), r = await f(h), now = h.head();
    if (now !== was && h.editTimes().at(-2) === (await store.file())?.back && !h.metaOf(now)?.elsewhere) tab.was.push(h.docAt(now).cells[0].code);
    return r;
  };
  const doc = new LocationDoc(H.place(tab), "/n", {
    text(raw) {
      if (!tab.open) return;
      const t = codeOf(raw), first = tab.text === null;
      tab.file = raw; tab.shown = t;
      if (first) { tab.text = t; later(async (h) => { const n = h.head(), was = n && h.docAt(n).cells[0].code; await h.opened(docOf(t)); if (n && h.head() !== n && H.gone(was)) tab.was.push(t); }); return; }
      const shown = raw === merged?.text ? codeOf(merged.there) : t;
      merged = null;
      if (reloading) { reloading = false; tab.now = t; later(back(t, (h) => h.chosen(docOf(t)))); }
      tab.text = t;
      record(t, shown);
    },
    state() {},
    typed: () => tab.fileText(),
    merge(base, mine, there) { const text = rnd() < 0.25 ? null : mergeText({ base: codeOf(base), local: codeOf(mine), remote: codeOf(there) }); merged = text === null ? null : { text, there }; return text; },
    reading(since, current) {
      const known = h?.editTimes() ?? [];
      return (t, v) => {
        // (nothing says where among them it was, where others read one more of the program's meanwhile, and it has changed since)
        const look = async () => {
          const now = await current(), seen = (await store.file())?.seen ?? [], after = seen.slice(seen.findIndex((x) => x.v === since) + 1);
          if (now !== v && (!after.some((x) => x.v === now) || after.some((x) => x.v !== now && H.of(x.v).by?.name === "program"))) tab.unsure.add(v);
          return now;
        };
        if (tab.open) later(again((h) => h.read(docOf(codeOf(t)), t, v, since, known, look)));
      };
    },
    async writing(t, on) {
      let told;
      await new Promise((ok) => later(async (h) => { const { mine } = h; told = await h.saving(docOf(codeOf(t)), t, on); if (h.mine !== mine) tab.was.push(codeOf(t)); ok(); }));
      return (v) => later(again(() => told(v)));
    },
  });
  Object.assign(tab, {
    doc,
    ready: (async () => { await doc.ready(); const it = new NotebookHistory(store); await it.init(); tab.h = h = it; await keep(); })(),
    // (as the file has it, where nothing was typed)
    fileText: () => (tab.text === tab.shown ? tab.file : tab.text),
    flush() { clearTimeout(timer); timer = null; if (!tab.open || tab.text === null) return; if (tab.dirty) { tab.dirty = false; record(tab.text); } doc.edit(tab.fileText()); return doc.save().then(() => { if (doc.state().kind === "clean") tab.file = doc.text(), tab.shown = codeOf(tab.file); }); },
    type(t) { if (!tab.open || tab.text === null || tab.text === t) return; log(`${name} types ${JSON.stringify(t)}`); tab.text = t; tab.was.push(t); tab.dirty = true; clearTimeout(timer); timer = setTimeout(tab.flush, 5); },
    async choose() { if (doc.state().kind !== "conflict") return false; const mine = rnd() < 0.5; log(`${name} ${mine ? "keeps its own" : "reloads"}`); if (mine) { tab.was.push(tab.text); await doc.keepMine(); } else { reloading = true; await doc.reloadTheirs(); if (doc.state().kind !== "clean") reloading = false; } return true; },
    async idle() { while (busy || queue.length) await sleep(2); await store.appending; },
    async close() { await tab.flush(); while (await tab.choose()); await doc.close(); await tab.idle(); tab.left = doc.state().kind !== "clean"; log(`${name} closes${tab.left ? ", what it had typed not saved" : ""}`); tab.open = false; doc.dispose(); h.close(); },
  });
  return tab;
}

/** Whether every one of `want` is found in `has`, in this order. `same(w, h)`; one may be where the one before it was if `twice`. */
const inOrder = (want, has, same, twice = () => false) => { let i = 0; for (const w of want) { let j = i; if (i && twice(w, has[i - 1])) continue; while (j < has.length && !same(w, has[j])) j++; if (j === has.length) return w; i = j + 1; } return null; };

async function run(seed, say = false) {
  let r = seed * 7919 + 1;
  const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647), pick = (l) => l[Math.floor(rnd() * l.length)];
  const lag = pick([4, 12, 40]), late = () => (rnd() < 0.3 ? 0 : rnd() * (rnd() < 0.15 ? 3 * lag : lag)), quick = () => rnd() * 3;
  const lines = [], log = (l) => { lines.push(l); if (say) console.log(l); };
  const H = host("x\ny", late, (l) => log(l), seed % 2 === 0), one = browser(`n${seed}`, quick, late), tabs = [], P = { name: "program" };
  // (typed last in a tab that is gone: the file as opened next is a version after it)
  H.gone = (text) => tabs.some((t) => !t.open && t.was.includes(text));
  const open = () => { const t = openTab("ABCDEFG"[tabs.length], H, one(), rnd, log); log(`${t.name} opens`); tabs.push(t); return t; };
  await Promise.all([open().ready, open().ready]);
  // (a line put in or taken out: of three, so that what was comes back)
  const edit = (t) => { const l = t.split("\n"), w = pick(["# a", "# b", "# c"]), i = l.indexOf(w); if (i >= 0) l.splice(i, 1); else l.splice(Math.floor(rnd() * (l.length + 1)), 0, w); return l.join("\n"); };
  for (let k = 0; k < 16; k++) {
    const what = rnd(), live = tabs.filter((t) => t.open), t = pick(live);
    if (what < 0.25) { H.put(rnd() < 0.2 ? H.had.at(-1).text : edit(H.had.at(-1).text), P); }
    else if (what < 0.32 && tabs.length < 5) open();
    else if (what < 0.37 && live.length > 1) { await t.ready; await t.close(); }
    else if (what < 0.45) await t.choose();
    else if (t.text !== null) t.type(edit(t.text));
    await sleep(rnd() * pick([2, 10, 60]));
  }
  // (till nothing moves any more)
  for (let still = 0; still < 3; ) {
    const n = H.had.length;
    await sleep(6 * lag + 25);
    let asked = false;
    for (const t of tabs) if (t.open) { await t.ready; asked = (await t.choose()) || asked; await t.idle(); }
    still = asked || n !== H.had.length ? 0 : still + 1;
  }
  const live = tabs.filter((t) => t.open), l = live.map((t) => t.h.versions().map(({ time }) => ({ text: t.h.docAt(time).cells[0]?.code ?? "", elsewhere: !!t.h.metaOf(time)?.elsewhere })));
  const all = l[0], now = H.had.at(-1).text, wrong = [], bad = (what, x) => wrong.push(`${what}: ${JSON.stringify(x)}`);
  for (const [i, t] of live.entries()) { if (t.text !== now) bad(`${t.name} shows`, t.text); if (JSON.stringify(l[i]) !== JSON.stringify(all)) bad(`${t.name} has other versions than ${live[0].name}`, l[i].map((v) => v.text)); }
  // (two that say the same: typed in two places at once, or typed as the program wrote it)
  for (let i = 1; i < all.length; i++) if (all[i].text === all[i - 1].text && all[i].elsewhere && all[i - 1].elsewhere) bad("one version twice", all[i].text);
  if (all.at(-1).text !== now && !tabs.some((t) => t.left && t.text === all.at(-1).text)) bad("the newest version isn't the notebook", all.at(-1));
  // (what the program wrote: a text of it that is as the one before is no version)
  const wrote = H.had.filter((x, i) => x.by === P && H.had[i - 1].text !== x.text), read = new Set(tabs.flatMap((t) => t.had)), same = (w, v) => w.text === v.text;
  const unsure = new Set(tabs.flatMap((t) => [...t.unsure]));
  const theirs = all.filter((v) => v.elsewhere), extra = inOrder(theirs, wrote, same);
  if (extra && !unsure.size) bad("changed elsewhere, but it wasn't, or not in this order", { is: theirs.map((v) => v.text), was: wrote.map((x) => x.text) });
  const lost = inOrder(H.had.filter((x) => (read.has(x) || x.by !== P) && !unsure.has(x.v)), all, same, same);
  if (lost) bad("the file had it, and it isn't there in its place", { v: lost.v, had: H.had.map((x) => [x.v, x.by?.name ?? "", x.text]) });
  for (const t of tabs) { const x = inOrder(t.typed.map((text) => ({ text })), all, same, same); if (x) bad(`${t.name} had it typed, and it isn't there in its place`, { x: x.text, typed: t.typed }); }
  // (each version that was typed: one of those a tab had typed, each of them for one version, where the order is known)
  const left = tabs.flatMap((t) => t.was);
  for (const v of all.slice(1)) if (!v.elsewhere) { const i = left.indexOf(v.text); if (i < 0 && !(unsure.size && H.had.some((x) => x.text === v.text))) { bad("a version that was never typed", v.text); break; } if (!unsure.size) left.splice(i, 1); }
  for (const t of live) { t.open = false; t.doc.dispose(); t.h.close(); }
  return { seed, wrong, unsure: unsure.size, all: all.map((v) => `${v.elsewhere ? "* " : "  "}${JSON.stringify(v.text)}`), lines };
}

// ---- by hand, no timer in it: what seldom comes about above. Two tabs that never hear of each other's versions but where they look
let wrong = 0;
const by = async (what, f, want) => {
  const one = browser(what, () => 0, () => 1e6), tab = async () => new NotebookHistory(one()).init(), P = await tab(), Q = await tab();
  // (`t` read as version `v`, asked for with `since` shown, the file being `now` by then)
  const read = (h, t, v, since, now = v, known = h.editTimes()) => h.read(docOf(t), `${t}\n%${v}`, v, since, known, async () => now);
  for (const h of [P, Q]) { await read(h, "x", "v0", null); await h.opened(docOf("x")); }
  await f(P, Q, read);
  await P.store.appending; await Q.store.appending;
  const h = await tab(), got = h.versions().map(({ time }) => (h.metaOf(time)?.elsewhere ? "*" : "") + h.docAt(time).cells[0].code), ok = got.join() === want.join();
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${got}, not ${want}`}`);
  for (const h of [P, Q]) h.close();
};
{ // (dated by when it was typed or read, also where what is kept has to wait for its turn, and none after it is)
  const rows = [], b = browser("dated", () => 0)(), append = b.append; b.append = (env) => { rows.push(env.wall); append(env); };
  const h = (await new NotebookHistory(b).init()).keepDated();
  let free; void locks.request(`sagebrush-history-read:${b.id}`, () => new Promise((ok) => { free = ok; }));
  const kept = h.dating(1000, () => h.opened(docOf("x"))); await sleep(5); free(); await kept;
  const from = Date.now(); h.typed(docOf("1")); await b.appending;
  const ok = rows.length === 2 && rows[0] === 1000 && rows[1] >= from;
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} what waits for its turn is dated as it was read, what comes after it isn't${ok ? "" : `: ${rows}`}`);
  h.close();
}
// ---- a notebook closed right after it was opened, and its database with it, as the versions stored are read: no error, and
//      nothing is written. Another error is said, and so is that one while the notebook is open
for (const [what, closed, name, at, says] of [
  ["closed as the newest version is asked for", true, "InvalidStateError", "latestVersionTime", false], ["closed as the versions are read", true, "InvalidStateError", "loadInitial", false],
  ["closed, and another error", true, "UnknownError", "latestVersionTime", true], ["the database gone, the notebook open", false, "InvalidStateError", "latestVersionTime", true]]) {
  const b = browser(what, () => 0)(), h = await new NotebookHistory(b).init(); let wrote = 0, error = "";
  if (at === "loadInitial") b.latestVersionTime = async () => "another tab's";
  b[at] = async () => { if (closed) h.close(); throw new DOMException("The database connection is closing.", name); };
  await h.withFile(() => { wrote++; }).catch((e) => { error = e.name; });
  const ok = error === (says ? name : "") && !wrote;
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}: ${says ? "said" : "no error"}${ok ? "" : `: ${error || "none"}, written ${wrote}`}`);
  if (!closed) h.close();
}
await by("opened in two tabs: one version", async () => {}, ["x"]);
// (opened again with what the browser kept of the file: shown at once, and read only if it has changed since. With the
//  versions from before, or none)
for (const changed of [false, true]) for (const none of [false, true]) for (const typed of [false, true]) {
  const what = `opened from what was kept, ${changed ? "written by a program since" : "the same still"}${none ? ", no version kept yet" : ""}${typed ? ", then typed in" : ""}`;
  const now = () => 0, H = host("x", now, () => {}, true), one = browser(what, now), open = (name, store) => openTab(name, H, store, () => 0.9, () => {});
  const A = open("A", one()); await A.ready; await A.close();
  if (changed) H.put("2", { name: "program" });
  const B = open("B", (none ? browser(`${what}, new`, now) : one)()); await B.ready;
  for (let i = 0; i < 400 && B.text !== (changed ? "2" : "x"); i++) await sleep(5);
  await sleep(20); await B.idle();
  if (typed) { B.type("1"); await B.flush(); await sleep(20); await B.idle(); }
  const got = B.h.versions().map(({ time }) => (B.h.metaOf(time)?.elsewhere ? "*" : "") + B.h.docAt(time).cells[0].code), want = ["x", ...(changed ? ["*2"] : []), ...(typed ? ["1"] : [])];
  const ok = got.join() === want.join() && B.had.length === +changed && H.had.at(-1).text === (typed ? "1" : changed ? "2" : "x");
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${got}, not ${want}; read ${B.had.length} times`}`);
  await B.close();
}
await by("read late, the file neither that by then nor what was read since: after what the tab had, before the rest", async (P, Q, read) => {
  P.typed(docOf("1")); await (await P.saving(docOf("1"), "1", "v0"))("v1");
  await read(Q, "3", "v3", "v0"); await read(P, "2", "v2", "v1", "v9", []);
}, ["x", "1", "*2", "*3"]);
await by("...and after what the tab knew that another had read", async (P, Q, read) => {
  await read(Q, "1", "v1", "v0"); await read(P, "1", "v1", "v0");
  const known = P.editTimes();
  await read(Q, "3", "v3", "v1"); await read(P, "2", "v2", "v0", "v9", known);
}, ["x", "*1", "*2", "*3"]);
await by("a program puts back what was saved, read before the save between them is known: a version after that", async (P, Q, read) => {
  P.typed(docOf("1")); await (await P.saving(docOf("1"), "1", "v0"))("v1");
  P.typed(docOf("2")); const told = await P.saving(docOf("2"), "2", "v1");
  await read(Q, "1", "v3", "v0"); await told("v2");
}, ["x", "1", "2", "*1"]);
await by("a save that a tab reads before it's told of it: one version", async (P, Q, read) => {
  P.typed(docOf("1")); const told = await P.saving(docOf("1"), "1", "v0");
  await Q.read(docOf("1"), "1", "v1", "v0", [], async () => "v1"); P.typed(docOf("x")); await told("v1");
}, ["x", "1", "x"]);
await by("a tab takes the file's text while another's save is on its way, and that lands: the notebook is the newest", async (P, Q, read) => {
  P.typed(docOf("1")); const told = await P.saving(docOf("1"), "1", "v0");
  Q.typed(docOf("2")); await Q.chosen(docOf("x")); await told("v1");
}, ["x", "1", "2", "x", "1"]);
await by("...also where it had typed just that", async (P, Q, read) => {
  P.typed(docOf("1")); const told = await P.saving(docOf("1"), "1", "v0");
  Q.typed(docOf("2")); Q.typed(docOf("x")); await Q.chosen(docOf("x")); await told("v1");
}, ["x", "1", "2", "x", "1"]);
await by("read by a tab as it opens, when nothing tells its place: once, whatever is saved after", async (P, Q, read) => {
  await read(P, "2", "v2", "v0"); await read(Q, "1", "v1", null, "v9", []); await read(P, "2", "v2", "v0");
  for (const n of [3, 4]) { P.typed(docOf(`${n}`)); await (await P.saving(docOf(`${n}`), `${n}`, `v${n - 1}`))(`v${n}`); }
}, ["x", "*2", "*1", "3", "4"]);
await by("another tab's version heard of before the one it's made from: what is typed then is kept, also if that seems to say it", async (P, Q) => {
  Q.typed(docOf("1")); Q.typed(docOf("12"));
  P.session.applyRemote(Q.session.getPatch(Q.head())); P.edits = null; P.typed(docOf(""));
}, ["x", "1", "12", ""]);

const [from, to = from] = (process.env.SEEDS ?? "1-1200").split("-").map(Number), many = [], bad = [], once = [];
// (a run isn't the same twice, for the timers aren't: one that is wrong is made again, and is a fault if it's wrong once more
//  in three. One wrong once is said: that was one in some thousand, where tabs keep versions within the same few ms)
const next = { n: from };
await Promise.all(Array.from({ length: 40 }, async () => {
  while (next.n <= to) {
    const x = await run(next.n++, from === to);
    many.push(x);
    if (!x.wrong.length) continue;
    let again = false;
    for (let i = 0; i < 3 && !again; i++) again = (await run(x.seed)).wrong.length > 0;
    (again ? bad : once).push(x);
  }
}));
const count = (f) => many.reduce((n, x) => n + f(x), 0), seeds = (l) => l.map((x) => x.seed).slice(0, 40).join(" ");
for (const x of [...bad, ...(process.env.LOG ? once : [])].slice(0, 6)) console.log(`FAIL seed ${x.seed}:\n  ${x.wrong.join("\n  ")}\n  ${process.env.LOG ? `${x.lines.join("\n  ")}\n  ` : ""}versions:\n    ${x.all.join("\n    ")}`);
if (once.length) console.log(`(wrong once, and not again: ${seeds(once)})`);
console.log(bad.length || wrong ? `FAIL: ${wrong} by hand, ${bad.length} of ${many.length} runs (${seeds(bad)})` : `ok: ${many.length} runs, ${count((x) => x.all.length)} versions; nothing says the order of ${count((x) => x.unsure)} of the file's (in ${count((x) => +!!x.unsure)} runs)`);
process.exit(bad.length || wrong ? 1 : 0);
