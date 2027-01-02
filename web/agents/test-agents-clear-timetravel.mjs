// ci: web-artifacts.1 order=60 runner=bun chrome
// Clear history in one tab, the same text file open in another: nothing from before the Clear is ever a version again, whatever
// that tab does afterwards or slept through, and every text the file has after it is one. This browser's files, whose earlier
// texts the workspace keeps too, and a host's. See also the two-tab orders in test-agents-host-history-accounts.mjs.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-clear-timetravel.mjs
import "../own-home.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { file, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";

const proj = dirname(file), ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const WAYS = ["closes", "opens", "edits", "sleeps", "typed"], ABC = "a\nb\nc\n", J = JSON.stringify;
for (const w of WAYS) writeFileSync(join(proj, `h-${w}.py`), ABC);
const WRITES = ["written", "answer", "more", "later", "back"];
for (const n of WRITES) writeFileSync(join(proj, n + ".py"), ABC);
writeFileSync(join(proj, "late.py"), "X\nb\nc\n");
// (the host's answers for this file wait, till they are let go)
let hold = null, reply = null;
const call = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, ...a) {
  if (hold && /late\.py/.test(J(a[0] ?? ""))) await hold.promise;
  if (reply && name === "fs.write" && /later\.py/.test(J(a[0] ?? ""))) {
    const wait = reply; reply = null; wait.written.resolve(); await wait.go.promise;
  }
  const r = await call.call(this, name, ...a);
  if (reply && name === "fs.write" && /(answer|back)\.py/.test(J(a[0] ?? ""))) {
    const wait = reply; reply = null; wait.written.resolve(); await wait.go.promise;
  }
  return r;
};

const mine = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`;
const pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`, q = (s) => `${pane}?.querySelector(${J(s)})`, P = (s) => `(${pane}?.querySelector(".tt-panel:not([hidden])")${s ? `?.querySelector(${J(s)})` : ""})`;
const FIELD = `[...document.querySelectorAll("#artifacts textarea.code-edit")].find((x) => x.offsetParent !== null)`;
const turn = `[...(${pane}?.querySelectorAll(".mode-toggle") ?? [])].find((b) => !b.hidden && /Edit$|^View$/.test(b.textContent))`;
const ownRow = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === "browser" && r.dataset.path === ${J("/" + n)})`;

/** What a person does in one tab. `own`: a file of this browser's; else the host's. */
const person = (p) => {
  const { ev, until, seen, press, send, row } = p;
  const at = (n, own) => (own ? ownRow(n) : row(n)), named = (n) => `${q(".place-name")}?.textContent === ${J(n)}`;
  const me = {
    ...p, awake: true,
    // (a tab that isn't looked at follows nothing)
    front: () => send("Page.bringToFront"),
    async open(n, own) {
      await me.front();
      const under = own ? `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")` : row("proj");
      await until(`!!${under}`, 15000);
      for (let i = 0; i < 4 && !(await seen(`!!${at(n, own)}`, i ? 3000 : 1000)); i++) await press(under);
      await until(`!!${at(n, own)}`, 15000); await press(at(n, own)); await until(`${named(n)} && !!${q(".file-body")}?.innerText.trim()`, 15000); await sleep(150);
    },
    async shut(n) { await me.front(); await press(`[...document.querySelectorAll("#artifacts .tab-wrap")].find((w) => w.innerText.includes(${J(n)})).querySelector("[data-close], .tab-x, button:last-child")`); await until(`!(${named(n)})`, 5000); },
    /** a line of it is another now */
    async line(i, t) {
      await me.front();
      await until(`!!${turn}`, 10000);
      if (await ev(`/Edit/.test(${turn}.textContent)`)) await press(turn);
      await until(`!!${FIELD}`, 5000);
      return ev(`(() => { const f = ${FIELD}, l = f.value.split("\\n"); f.focus(); l[${i}] = ${J(t)}; f.value = l.join("\\n"); f.dispatchEvent(new Event("input", { bubbles: true })); return f.value; })()`);
    },
    async saved() { await me.front(); await sleep(700); await until(`/^Saved/.test(${q(".saved")}?.textContent ?? "")`, 12000); await sleep(200); },
    async travel() { await me.front(); const more = q(".place-more"); await until(`!!${more} && !${more}.hidden`, 15000); await press(more); await until(`!!document.querySelector('[data-f="timetravel"]')`, 5000); await press(`document.querySelector('[data-f="timetravel"]')`); await until(`!!${P()}`, 10000); },
    ready: () => until(`/^Version/.test(${P(".tt-info")}.textContent)`, 10000),
    info: () => ev(`${P(".tt-info")}?.textContent ?? ""`),
    async leave() { await press(P('button[aria-label="Close TimeTravel"]')); await until(`!${P()}`, 5000); },
    /** TimeTravel ▸ Clear history… */
    async clear() {
      await ev(`(window.__b = [...${P()}.querySelectorAll("button")].find((b) => /^Clear/.test(b.textContent)), __b.click(), true)`);
      await sleep(50); await until(`!window.__b.disabled`, 10000);
      const no = await ev(`/Couldn't clear history[^\\n]*/.exec(document.body.innerText)?.[0] ?? null`);
      if (no) throw new Error(no);
      await until(`/^Version 1 of 1\\b/.test(${P(".tt-info")}?.textContent ?? "")`, 5000);
    },
    // (nothing at all runs in it. A browser lets no tab sleep in the middle of a transaction, which the others would wait for: `by`
    //  can write, or it's tried again)
    async sleep(by) {
      for (let i = 0; i < 20; i++) {
        await send("Debugger.enable"); void send("Runtime.evaluate", { expression: "debugger" }); await sleep(100);
        if (await by.ev(`Promise.race([new Promise((r) => setTimeout(r, 1500)), Promise.all([["sagebrush-history", "history"], ["sagebrush-workspace", "meta"], ["sagebrush-workspace", "entries"]].map(([n, s]) => new Promise((ok) => { const r = indexedDB.open(n); r.onsuccess = () => { const t = r.result.transaction(s, "readwrite"); t.objectStore(s).count(); t.oncomplete = () => { r.result.close(); ok(1); }; }; }))).then(() => navigator.locks.request("sagebrush-workspace", { ifAvailable: true }, (l) => !!l))])`)) { me.awake = false; return; }
        await me.wake(); await sleep(100);
      }
      throw new Error("the tab never rests");
    },
    async wake() { await send("Debugger.resume"); await send("Debugger.disable"); me.awake = true; await me.front(); await sleep(100); },
  };
  return me;
};
/** Every version kept of that file in this browser, the oldest first: read as they are stored, with nothing written. */
const stored = (p, n, own) => p.ev(`(async () => {
  const read = (name, store, how) => new Promise((ok, no) => { const r = indexedDB.open(name); r.onerror = () => no(r.error); r.onsuccess = () => { const db = r.result, a = how(db.transaction(store).objectStore(store)); a.onsuccess = () => { db.close(); ok(a.result); }; }; });
  const fid = ${own} && (await read("sagebrush-workspace", "entries", (st) => st.get(${J("/" + n)})))?.fid, rows = await read("sagebrush-history", "history", (st) => st.getAll());
  const key = rows.map((r) => r.nb).find((k) => ${own ? "k === `file:${fid}:text`" : `/^of:/.test(k) && k.endsWith(${J("/proj/" + n)})`});
  const M = await import("/sagebrush-history.js"), patches = rows.filter((r) => r.nb === key && r.env).map((r) => r.env);
  const h = await new M.PatchHistory({ loadInitial: async () => ({ patches, hasMore: false }), append: () => false, subscribe: () => () => {} }, M.createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] })).init();
  const l = h.versions().map((v) => h.valueAt(v.time).getOne({ type: "text" })?.text ?? "");
  h.close();
  return l;
})()`);

await suite(async (first) => {
  const A = person(first), B = person(await openPage("tab"));
  const flat = (l) => l.map((t) => t.replace(/\n/g, "")).join("|");
  const has = (n, own) => (own ? B.ev(`${mine}.read(${J("/" + n)}).then((r) => new TextDecoder().decode(r.bytes))`) : readFileSync(join(proj, n), "utf8"));
  const is = async (n, own, want, ms = 6000) => { let l; for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if ((l = flat(await stored(B, n, own))) === want) break; await sleep(500); return flat(await stored(B, n, own)); };
  /** Both have it, A has made Xbc and XbY of abc; B clears it, and closes it (`first`: before B does). */
  const cleared = async (n, own, first = async () => {}) => {
    if (own) { await A.ev(`${mine}.create(${J("/" + n)}, ${J(ABC)}).then(() => true)`); }
    await A.open(n, own); await A.line(0, "X"); await A.saved(); await A.line(2, "Y"); await A.saved();
    const was = await is(n, own, "abc|Xbc|XbY");
    await first();
    await B.open(n, own); await B.travel(); await B.ready(); await B.clear(); await B.leave();
    return [was, await is(n, own, "XbY")];
  };
  const good = (l) => l[0] === "abc|Xbc|XbY" && l[1] === "XbY";
  for (const way of WRITES) {
    // Delay the bundle or the write. B clears after changing that line, restoring the original, or before A’s write lands.
    const n = way + ".py", id = "CT-host-" + way, more = way === "more", later = way === "later";
    if (ONLY && !ONLY.test(id)) continue;
    if (way !== "written") await A.go(await A.ev("location.href"));
    const delayed = later || way === "answer" || way === "back" ? (reply = { written: Promise.withResolvers(), go: Promise.withResolvers() }) : null;
    if (!later) await A.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/timetravel.js*" }] });
    try {
      await A.open(n, false); await A.line(0, "X");
      if (delayed) {
        if (!(await Promise.race([delayed.written.promise.then(() => true), sleep(12000)]))) throw new Error("host write didn't arrive");
      } else await A.saved();
      if (more) { await A.line(2, "Q"); await A.sleep(B); }
      if (later) await is(n, false, "abc|Xbc");
      await B.open(n, false);
      if (!later) { await B.line(0, way === "back" ? "a" : "Y"); await B.saved(); }
      await B.travel(); await B.ready(); await B.clear(); await B.leave(); await B.shut(n);
    } finally {
      delayed?.go.resolve();
      if (!A.awake) await A.wake();
      if (delayed || more) await A.saved();
      if (!later) await A.send("Fetch.disable");
    }
    await A.travel(); await A.ready(); await A.leave(); await A.shut(n);
    const want = { back: "abc", later: "abc|Xbc", more: "Ybc|YbQ", answer: "Ybc", written: "Ybc" }[way];
    const why = {
      back: "the other tab restores the original and clears before the reply arrives",
      later: "a host write applies after Clear and becomes a new version",
      more: "a pending edit goes on the saved base",
      answer: "an answer after Clear cannot bring back a version saved before Clear",
      written: "a save before Clear stays forgotten even if the history loads later",
    }[way];
    const l = await is(n, false, want), disk = has(n, false);
    ok(id, l === want && disk === [...want.split("|").at(-1)].join("\n") + "\n", why, [l, disk]);
  }
  for (const own of [true, false]) for (const way of WAYS) {
    const n = `${own ? "o" : "h"}-${way}.py`, id = `CT-${own ? "own" : "host"}-${way}`;
    if (ONLY && !ONLY.test(id)) continue;
    const l = await cleared(n, own, async () => {
      if (way === "sleeps") await A.sleep(B);
      // (typed, and asleep before that is a version or saved)
      if (way === "typed") { await A.line(1, "Q"); await A.sleep(B); }
    });
    if (way !== "sleeps") await B.shut(n);
    if (way === "closes") { await A.shut(n); await sleep(500); l.push(await is(n, own, "XbY")); ok(id, good(l) && l[2] === "XbY", "Clear history in one tab; the other closes the file, unchanged: only the text as it is", l); }
    if (way === "opens") { await A.travel(); await A.ready(); l.push(await is(n, own, "XbY"), await A.info()); await A.leave(); await A.shut(n); l.push(await is(n, own, "XbY")); ok(id, good(l) && l[2] === "XbY" && /^Version 1 of 1\b/.test(l[3]) && l[4] === "XbY", "…opens TimeTravel", l); }
    if (way === "edits") { await A.line(1, "Q"); await A.saved(); l.push(await is(n, own, "XbY|XQY")); await A.shut(n); l.push(await is(n, own, "XbY|XQY")); ok(id, good(l) && l[2] === "XbY|XQY" && l[3] === l[2], "…edits it, then closes it: that is one more", l); }
    if (way === "sleeps") {
      // (…and it's changed after the Clear, too)
      await B.line(2, "R"); await B.saved(); l.push(await is(n, own, "XbY|XbR")); await B.shut(n); await A.wake();
      // (stopped as it was, it was told of none of that)
      await A.line(0, "Z"); await A.saved(); l.push(await is(n, own, "XbY|XbR|ZbR")); await A.shut(n); l.push(await is(n, own, "XbY|XbR|ZbR"));
      ok(id, good(l) && l[2] === "XbY|XbR" && l[3] === "XbY|XbR|ZbR" && l[4] === l[3], "…slept while it was cleared and changed, wakes, edits and closes it: what was made after the Clear, and nothing from before", l);
    }
    if (way === "typed") { await A.wake(); await A.saved(); l.push(await is(n, own, "XbY|XQY")); await A.shut(n); l.push(await is(n, own, "XbY|XQY"), await has(n, own)); ok(id, good(l) && l[2] === "XbY|XQY" && l[3] === l[2] && l[4] === "X\nQ\nY\n", "…fell asleep with something typed that wasn't saved: that is a version once it wakes", l); }
    if (!A.awake) await A.wake();
  }
  if (!ONLY || ONLY.test("CT-copy")) { // ---- the copy this browser had of it is shown, and cleared, while the file is read, which is another by now
    await A.open("late.py", false); await sleep(500); writeFileSync(join(proj, "late.py"), ABC); hold = Promise.withResolvers();
    await A.go(await A.ev("location.href")); await A.open("late.py", false); await A.until(`/X/.test(${q(".file-body")}.innerText)`, 15000);
    await A.travel(); await sleep(500);
    await A.ev(`([...${P()}.querySelectorAll("button")].find((b) => /^Clear/.test(b.textContent)).click(), true)`); await sleep(700);
    hold.resolve(); hold = null;
    await A.leave(); await A.until(`/^\\s*(1\\s*)?a/.test(${q(".file-body")}.innerText)`, 15000);
    await A.line(2, "Y"); await A.saved(); const l = await is("late.py", false, "Xbc|abc|abY"); await A.shut("late.py");
    ok("CT-copy", has("late.py", false) === "a\nb\nY\n" && l === "Xbc|abc|abY" && (await is("late.py", false, l)) === l, "cleared while the file is still read: the text that was shown, the file as it is, and the edit made of that", [l, has("late.py", false)]);
  }

  ok("CT-quiet", !A.exceptions.length && !B.exceptions.length, "nothing thrown in either page", [A.exceptions, B.exceptions]);
});
