// ci: web-runner order=488 chrome
// No text typed in a notebook is lost without a word, whatever happens as notebooks are opened.  The page itself, driven
// at random: notebooks opened over each other, opens that fail, saves refused, failed or slow, another tab holding a
// notebook's writer lock or changing its record, "Try again" and "Keep it as a new notebook", the switch's reopen; typed
// in meanwhile, a cell and the title, wherever the page allows it.  At the end of each round, with the faults still
// there, every text typed is in a stored notebook (its own or a copy), or its notebook is named as not saved; with the
// faults gone and what was held sent again, every text is stored, nothing is said any more, and the notebook shown takes
// typing and keeps it.  With sync's journal off, then on.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/page/test-open-random.mjs        (ROUNDS=12 rounds of each; SEED=1 the first; ONLY=on or off)
import { devtoolsPort, launchChrome } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/", ROUNDS = Number(process.env.ROUNDS ?? 12), SEED = Number(process.env.SEED ?? 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { profile, close } = launchChrome("sb-open-random-", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", "about:blank"]);
const port = await devtoolsPort(profile);
const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page");
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map(), errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  // (the faults made here, left to the page's own callers)
  if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails?.exception?.description ?? ""; if (!/the test's|another notebook was opened here|a notebook you left|notebooks you left/.test(d)) errors.push(d.slice(0, 300)); }
  if (m.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r?.result?.value; };
for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
const go = async () => {
  await send("Page.navigate", { url: base });
  await sleep(300);
  for (const s = Date.now(); Date.now() - s < 45000; await sleep(100)) if (await ev(`!!(window.sagebrush?.workspace && sagebrush.notebook?.store && document.querySelector("#cells .cell textarea"))`).catch(() => false)) return true;
  return false;
};

// ---- in the page
async function journalOn() {
  const F = "__sagebrush-workspace__", open = (n) => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const db = await open("sagebrush");
  const f0 = await new Promise((ok) => { const r = db.transaction("notebooks").objectStore("notebooks").get(F); r.onsuccess = () => ok(r.result); });
  await new Promise((ok) => { const t = db.transaction("notebooks", "readwrite"); t.objectStore("notebooks").put({ ...f0, phase: "journal", journal: 1 }); t.oncomplete = ok; });
  db.close();
  const { id: _id, ...fence } = { ...f0, phase: "journal", journal: 1 };
  for (const n of ["sagebrush-history", "sagebrush-board-history"]) {
    if (!(await indexedDB.databases()).some((d) => d.name === n)) continue;
    const h = await open(n);
    if (h.objectStoreNames.contains("history")) await new Promise((ok) => { const t = h.transaction("history", "readwrite"), st = t.objectStore("history"), g = st.get([F, ""]); g.onsuccess = () => st.put({ ...(g.result ?? {}), nb: F, time: "", fence }); t.oncomplete = ok; });
    h.close();
  }
}
async function round(seed, journal) {
  const S = window.sagebrush, nb = S.notebook, W = S.workspace, T = S.shareTest;
  let x = (seed * 2654435761) >>> 0;
  const rnd = () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [], t0 = performance.now(), note = (...a) => log.push(`${Math.round(performance.now() - t0)} ${a.join(" ")}`);
  const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => ok(r.result); });
  const records = () => new Promise((ok) => { const g = db.transaction("notebooks").objectStore("notebooks").getAll(); g.onsuccess = () => ok(g.result.filter((r) => r.cells)); });
  const ids = [], short = (id) => { const i = ids.indexOf(id); return i < 0 ? String(id).slice(0, 6) : "ABCD"[i]; };
  for (const c of "ABCD") {
    const p = `/r${seed}${c}${journal ? "j" : ""}.ipynb`;
    await W.create(p, { content: { cells: [{ cell_type: "code", source: "x = 0", metadata: {}, outputs: [] }] } });
    ids.push((await W.stat(p)).ref);
  }
  await S.open(ids[0]);
  await nb.saved();
  // the faults
  let on = true, count = 0;
  const wrapped = new WeakSet();
  const wrap = (s) => {
    if (!s || wrapped.has(s)) return;
    wrapped.add(s);
    const save = s.save;
    s.save = async function (doc, opts) {
      if (!on || opts?.journal) return save.apply(s, arguments);
      const r = rnd(), ms = rnd() < 0.3 ? rnd() * 250 : 0;
      if (r < 0.35) { note("refused", short(s.id)); await sleep(ms); return "not saved: the test's refusal"; }
      if (r < 0.45) { note("throws", short(s.id)); await sleep(ms); throw new Error("the test's failed save"); }
      if (ms && rnd() < 0.5) { await sleep(ms); return save.apply(s, arguments); }
      return save.apply(s, arguments);
    };
  };
  const off = nb.on("attached", (s) => { note("shown", short(s.id), s.readOnly ?? ""); wrap(s); });
  wrap(nb.store);
  T.beforeAttach = async () => { if (!on) return; if (rnd() < 0.3) await sleep(rnd() * 150); if (rnd() < 0.4) { note("open fails"); throw new Error("the test's failed read"); } };
  T.beforeLeave = async () => { if (on && rnd() < 0.4) await sleep(rnd() * 200); };
  const held = new Set();
  const other = (id) => { // another tab: the writer lock, taken when it is free, for a while
    let end;
    const h = { end: () => { held.delete(h); end?.(); h.gone = true; } };
    held.add(h);
    void navigator.locks.request("sagebrush-nb-writer:" + id, () => { if (h.gone) return; note("other tab writes", short(id)); return new Promise((r) => { end = r; }); }).then(() => note("other tab gone", short(id)));
    if (rnd() < 0.7) setTimeout(h.end, 100 + rnd() * 700);
  };
  const elsewhere = (id) => new Promise((ok) => { // another tab's change of the record: a cell more
    const t = db.transaction("notebooks", "readwrite"), st = t.objectStore("notebooks"), g = st.get(id);
    g.onsuccess = () => { if (g.result) st.put({ ...g.result, rev: (g.result.rev ?? 0) + 1, cells: [...g.result.cells, { id: "e" + ++count + "-" + seed, code: "y" }] }); };
    t.oncomplete = ok;
  });
  // what was typed: each text, with the names its notebook had; of titles, the last of each notebook
  const texts = [], titles = new Map(), names = new Map(), wrong = [];
  const title = document.querySelector("#nbname");
  const type = (kind) => {
    const ta = nb.cells()[0]?.ta, id = nb.store?.id;
    if (kind === "title" ? title.readOnly : !ta || ta.readOnly) return false;
    if (!id) { wrong.push("typing taken with no notebook open"); return false; }
    const tok = (kind === "title" ? "T" : "k") + seed + "z" + ++count + "z";
    names.set(id, (names.get(id) ?? new Set()).add(title.value));
    if (kind === "title") { title.value = tok; title.dispatchEvent(new Event("input", { bubbles: true })); titles.set(id, tok); names.get(id).add(tok); }
    else { ta.value += " + " + tok; ta.dispatchEvent(new Event("input", { bubbles: true })); texts.push({ id, tok }); }
    note("typed", tok, "in", short(id));
    return true;
  };
  const press = (label) => { const b = [...document.querySelectorAll("#writerbar button")].find((b) => b.textContent === label && !b.disabled); if (b) { note("press", label); b.click(); } return !!b; };
  const all = [];
  const open = (id) => { note("open", short(id)); const p = S.open(id).then(() => {}, () => {}); all.push(p); return p; };
  const steps = 18 + Math.floor(rnd() * 16);
  for (let i = 0; i < steps; i++) {
    const r = rnd();
    if (r < 0.32) type("cell");
    else if (r < 0.38) type("title");
    else if (r < 0.62) { const p = open(pick(ids)); if (rnd() < 0.4) await Promise.race([p, sleep(1500)]); }
    else if (r < 0.72) { if (journal) other(pick([nb.store?.id ?? ids[0], pick(ids)])); else await elsewhere(pick([nb.store?.id ?? ids[0], pick(ids)])); }
    else if (r < 0.84) press(rnd() < 0.75 ? "Try again" : "Keep it as a new notebook");
    else if (r < 0.89) { note("saved()"); all.push(nb.saved().catch(() => {})); }
    else if (r < 0.92 && journal) { note("switch"); all.push(S.trashTest.nav.reopen()); }
    await sleep(rnd() < 0.5 ? 0 : rnd() * (rnd() < 0.3 ? 700 : 120));
  }
  const done = await Promise.race([Promise.all(all).then(() => true), sleep(20000)]);
  if (!done) wrong.push("an open, or saved(), never ended");
  await sleep(1500);
  // with the faults there
  const lost = async () => {
    const said = (document.querySelector("#unsaved")?.textContent ?? "") + "\n" + document.querySelector("#saved").textContent;
    const recs = await records(), code = recs.map((r) => r.cells.map((c) => c.code).join("\n")).join("\n"), called = recs.map((r) => r.name).join("\n");
    const named = (id) => /not saved/.test(said) && [...names.get(id)].some((name) => said.includes(name)) || (nb.store?.id === id && /^not saved/.test(document.querySelector("#saved").textContent));
    return { stored: [...texts.filter((t) => !code.includes(t.tok)), ...[...titles].filter(([, tok]) => !called.includes(tok)).map(([id, tok]) => ({ id, tok }))], named, said };
  };
  // (a change shows no word for the half second before its save: looked at again then)
  let a = await lost();
  for (let i = 0; i < 4 && a.stored.some((t) => !a.named(t.id)); i++) { await sleep(700); a = await lost(); }
  for (const t of a.stored) if (!a.named(t.id)) wrong.push(`${t.tok}, typed in ${short(t.id)}: not stored, and not said`);
  note("the faults end");
  // and without
  on = false;
  T.beforeAttach = T.beforeLeave = null;
  for (const h of [...held]) h.end();
  await sleep(300);
  if (!nb.store) { press("Try again"); await sleep(500); }
  let why = "";
  for (let i = 0; i < 12; i++) { why = await nb.saved().then(() => "", (e) => String(e?.message ?? e)); if (!why && !nb.leftOutstanding) break; await sleep(300); }
  if (why) wrong.push("saved() still fails: " + why);
  await sleep(300);
  const b = await lost();
  for (const t of b.stored) wrong.push(`${t.tok}, typed in ${short(t.id)}: in no notebook`);
  if ((document.querySelector("#unsaved")?.textContent ?? "")) wrong.push("still said: " + (document.querySelector("#unsaved")?.textContent ?? ""));
  if (!type("cell")) wrong.push("the notebook shown takes no typing at the end: " + JSON.stringify({ store: nb.store?.id && short(nb.store.id), readOnly: nb.store?.readOnly, bar: document.querySelector("#writerbar").textContent }));
  else { await nb.saved().catch((e) => wrong.push("the last text not saved: " + e.message)); await sleep(50); if ((await lost()).stored.length) wrong.push("the last text isn't stored"); }
  off();
  db.close();
  return { wrong: [...new Set(wrong)], log, texts: texts.length + titles.size };
}

let bad = 0, typed = 0;
try {
  if (!(await go())) throw new Error("the page didn't open");
  for (const journal of [false, true]) {
    if (process.env.ONLY && (process.env.ONLY === "on") !== journal) continue;
    if (journal) { await ev(`(${journalOn})()`); if (!(await go()) || !(await ev("!!sagebrush.notebook.store.journaled"))) throw new Error("the journal isn't on"); }
    for (let seed = SEED; seed < SEED + ROUNDS; seed++) {
      const r = await ev(`(${round})(${seed}, ${journal})`);
      typed += r.texts;
      if (!r.wrong.length) continue;
      bad++;
      console.log(`FAIL [journal ${journal ? "on" : "off"}] seed ${seed}: ${r.wrong.join("; ")}\n    ${r.log.join("\n    ")}`);
      await go();
    }
  }
  if (errors.length) { bad++; console.log("FAIL page errors: " + JSON.stringify([...new Set(errors)].slice(0, 5))); }
} catch (e) { bad++; console.log("FAIL the test ran: " + (e?.stack ?? e)); }
try { ws.close(); } catch {}
await close();
console.log(bad ? `FAIL ${bad} rounds` : `ok: ${typed} texts typed in random rounds, none lost without a word`);
process.exit(bad ? 1 : 0);
