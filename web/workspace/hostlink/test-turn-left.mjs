// ci: web-runner order=577 runner=bun chrome
// A page left while it changes whose hosts these are, and brought back by Back (sign-out.ts inTurn), in headless Chromium
// with real pages, databases, locks and its back/forward cache: from the moment it's left it deletes and writes nothing
// more, so what the next page kept in the copy of what all agents share, and in the tab's storage, is still there. The same
// where the storage stands still for 3 s, and where the browser has no locks. A full copy is done in one go, however long it
// takes, and what was cut off goes on where it was.
//   CHROME=google-chrome bun web/workspace/hostlink/test-turn-left.mjs
import { join } from "node:path";
import { check, tempHome } from "../../../host/test/kit.mjs";
import { browser } from "../../agents/a14-cases.mjs";
import { writeFileSync } from "node:fs";

const { ok, done } = check("turn-left"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const entry = join(tempHome(), "page.ts");
writeFileSync(entry, `import * as S from ${JSON.stringify(join(import.meta.dirname, "sign-out.ts"))}; Object.assign(window, { S });`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
if (!built.success) throw new Error(built.logs.join("\n"));
const js = await built.outputs[0].text();
// (`holdOpen` n: the word that the n-th open of the copy from then on is done is kept back; `holdLot` n: its n-th lot to be
//  changed is kept as it's read, the transaction alive. Until letGo(), or the page is brought back. `slow`: each lot takes so many ms)
const HTML = `<!doctype html><meta charset="utf-8"><title>turn</title><script>
window.back = 0; window.held = 0; let free = [], opens = 0;
window.letGo = () => { window.holdOpen = 0; window.holdLot = 0; for (const f of free.splice(0)) f(); };
addEventListener("pageshow", (e) => { if (e.persisted) { back++; letGo(); } });
const open = IDBFactory.prototype.open;
const kept = (r, wait) => { let f = null; Object.defineProperty(r, "onsuccess", { configurable: true, get: () => f, set(g) { f = g; r.addEventListener("success", (e) => wait(() => g.call(r, e))); } }); return r; };
IDBFactory.prototype.open = function (n, ...a) { const r = open.call(this, n, ...a); if (n !== "sagebrush-global-v1" || !window.holdOpen || ++opens !== window.holdOpen) return r; return kept(r, (go) => { held++; free.push(go); }); };
// (read by getAll, or a record at a time by a cursor: 500 of those are a lot)
const paced = (name, part) => { const real = IDBObjectStore.prototype[name]; let n = 0; IDBObjectStore.prototype[name] = function (...a) {
  const r = real.apply(this, a), change = this.transaction.mode === "readwrite"; let from = performance.now();
  if (!window.slow && !(change && window.holdLot)) return r;
  return kept(r, (go) => { if (change) n += part; const hold = change && window.holdLot > 0 && Math.abs(n - part - (window.holdLot - 1)) < part / 2; if (hold) held++; const spin = () => { if (hold ? window.holdLot : performance.now() - from < window.slow * part) this.count().onsuccess = spin; else { from += (window.slow || 0) * part; go(); } }; spin(); });
}; };
paced("getAll", 1); paced("openCursor", 1 / 500);
const req = (r) => new Promise((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
const db = async (mode, f) => { const r = open.call(indexedDB, "sagebrush-global-v1", 1); r.onupgradeneeded = () => { r.result.createObjectStore("records", { keyPath: "id" }); r.result.createObjectStore("meta"); }; const d = await req(r); d.onversionchange = () => d.close(); try { const t = d.transaction(["records", "meta"], mode), over = new Promise((y, n) => { t.oncomplete = y; t.onabort = () => n(t.error); }); const v = await f(t.objectStore("records"), t.objectStore("meta")); await over; return v; } finally { d.close(); } };
/** (a post of an agent's that a host has too; one that only this browser has) */
window.put = (id, there, told) => db("readwrite", (s, m) => { s.put({ id, ...(there ? { there: { h1: 1 } } : {}), rec: { kind: "post", data: { text: id } } }); if (told) m.put(told, "told"); });
/** \`n\` posts that a host has too, and the first and last ones that only this browser has. */
window.fill = (n) => db("readwrite", (s, m) => { const text = "x".repeat(400); for (let i = 0; i < n; i++) s.put({ id: "p" + String(i).padStart(6, "0"), there: { h1: 1 }, rec: { kind: "post", data: { text } } }); for (const id of ["a-mine", "z-mine"]) s.put({ id, rec: { kind: "post", data: { text } } }); m.put({ c0: 1 }, "told"); });
window.count = () => db("readonly", async (s) => [await req(s.count()), (await req(s.get("a-mine"))) && (await req(s.get("z-mine"))) ? "mine" : ""]);
window.has = () => db("readonly", async (s, m) => [(await req(s.getAllKeys())).sort().join(), (await req(m.get("told"))) ?? null]);
</script><script type="module" src="/page.js"></script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (new URL(r.url).pathname === "/page.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(HTML, { headers: { "content-type": "text/html" } })) });
const site = `http://127.0.0.1:${server.port}`;
const J = JSON.stringify, OWNER = "sb-hosts-owner", LEAVING = "sb-hosts-leaving", WHOSE = "sb-global-whose", NOTES = "sb-host-note-drafts-v1";

const B = await browser();
try {
  const P = await B.tab();
  const at = async (path) => { await P.until(`location.pathname === ${J(path)} && !!window.S`); };
  const go = async (path) => { await P.send("Page.navigate", { url: site + path }); await at(path); };
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  /** A page with this in the storages; nothing else. */
  const start = async (path, local, posts = [], told = null) => {
    await go("/empty");
    await P.ev(`(async () => { localStorage.clear(); sessionStorage.clear(); await S.dropCopy(); for (const [k, v] of ${J(Object.entries(local))}) localStorage.setItem(k, v); for (const [id, there] of ${J(posts)}) await put(id, there, ${J(told)}); return true; })()`);
    await go(path);
  };
  /** The page left as \`expr\` is so; \`next\` done in the one after it; then Back, to the page as it was. */
  const leave = async (expr, next) => {
    const begun = await seen(expr);
    await go("/next");
    await P.ev(`(async () => { ${next}; return true; })()`);
    await P.ev(`(history.back(), true)`);
    await at("/turn");
    const back = await seen(`window.back === 1`);
    await sleep(700);
    return begun && back;
  };
  const now = async (...keys) => [...(await P.ev(`has()`)), ...(await P.ev(`${J(keys)}.map((k) => localStorage.getItem(k))`))];
  const NEXT = `localStorage.setItem("${OWNER}", "acct-1"); await put("new", true, { c1: 7 })`;
  const TOLD = J({ c1: 7 }), same = (l, posts, told, ...rest) => J(l) === J([posts, told, ...rest]);

  for (const locks of [true, false]) {
    const no = locks ? "" : "no locks: ", without = locks ? "" : `Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined }); `;
    // ---- a sign-out whose deletion was done, and the site's answer: what a host has goes from the copy, if anything does
    for (const [answer, words] of [[`{ state: "out" }`, "nobody is signed in"]]) {
      await start("/turn", { [LEAVING]: J({ at: Date.now() - 1000, of: "acct-1", gone: true }) }, [["old", true]]);
      // (asked once: what the page does when it asks again is the next row's)
      await P.ev(`(() => { ${without}window.holdOpen = 1; let n = 0; void S.askOwner(async () => (n++ ? { state: "none" } : ${answer})).then((w) => { window.whose = w; }); return true; })()`);
      const real = await leave(`held === 1`, NEXT), l = await now(OWNER);
      ok(real && same(l, "new,old", { c1: 7 }, "acct-1"), `${no}${words}, the page left as it looks at the copy, then Back: what the next page kept is there`, { real, l });
    }
    // ---- nobody signed in, and a host about to be paired: the copy's open on its way
    await start("/turn", { [OWNER]: "acct-1" }, [["mine", false], ["old", true]]);
    await P.ev(`(() => { ${without}window.holdOpen = 2; void S.ownerLeft().then((w) => { window.left = w; }); return true; })()`);
    const real = await leave(`held === 1`, NEXT), l = await now(OWNER), said = await P.ev(`window.left`);
    ok(real && said === false && same(l, "mine,new,old", { c1: 7 }, "acct-1"), `${no}a host about to be paired, the page left as it takes out of the copy what a host has, then Back: nothing goes`, { real, said, l });
  }
  // ---- left in the middle of the taking out: the lot begun isn't done, nor what comes after it, and the next page writes at once
  {
    await start("/turn", { [OWNER]: "acct-1" }, [["mine", false], ["old", true]], { c0: 1 });
    await P.ev(`(() => { window.holdLot = 1; void S.ownerLeft().then((w) => { window.left = w; }); return true; })()`);
    const real = await leave(`held === 1`, `window.t0 = performance.now(); localStorage.setItem("${OWNER}", "acct-1"); await put("new", true); sessionStorage.setItem("took", performance.now() - window.t0)`), l = await now(OWNER), took = +(await P.ev(`sessionStorage.getItem("took")`));
    ok(real && same(l, "mine,new,old", { c0: 1 }, "acct-1"), "…left in the middle of a lot: none of that is done", { real, l, took });
  }
  // ---- a full copy: done in one go, though it takes longer than 3 s; and cut off, it goes on where it was
  const N = 20_000, LOT = 500;
  const full = async (local) => { await start("/turn", local); await P.ev(`fill(${N}).then(() => true)`); };
  for (const [what, local, ask, want] of [["a host about to be paired", { [OWNER]: "acct-1" }, `S.ownerLeft()`, true], ["a sign-out to be settled", { [LEAVING]: J({ at: Date.now() - 1000, of: "acct-1", gone: true }) }, `S.askOwner(async () => ({ state: "out" }))`, "out"]]) {
    await full(local);
    const [said, ms] = await P.ev(`(async () => { window.slow = 100; const t = performance.now(), r = await ${ask}; window.slow = 0; return [r, Math.round(performance.now() - t)]; })()`), l = await P.ev(`count()`);
    ok(said === want && ms > 3000 && l[0] === 2 && l[1] === "mine", `a full copy, ${what}: gone through in one go, in more than 3 s`, { said, ms, l });
  }
  {
    await full({ [OWNER]: "acct-1" });
    await P.ev(`(() => { window.holdLot = 3; void S.ownerLeft().then((w) => { window.left = w; }); return true; })()`);
    const begun = await seen(`held === 1`), said = await seen(`window.left === false`, 8000), l = await P.ev(`count()`);
    await P.ev(`(letGo(), true)`); await sleep(500);
    const later = await P.ev(`count()`), again = await P.ev(`S.ownerLeft()`), then = await P.ev(`count()`);
    ok(begun && said && l[0] === N + 2 - (2 * LOT - 1) && later[0] === l[0] && again === true && then[0] === 2 && then[1] === "mine", "…standing still in its third lot: not done is the answer, nothing goes after it, and the next time does the rest", { begun, said, l, later, again, then });
    await full({ [OWNER]: "acct-1" });
    await P.ev(`(() => { window.holdLot = 3; void S.ownerLeft().then((w) => { window.left = w; }); return true; })()`);
    const real = await leave(`held === 1`, NEXT), at = await P.ev(`count()`), told = (await P.ev(`has()`))[1];
    ok(real && at[0] === N + 3 - (2 * LOT - 1) && at[1] === "mine" && J(told) === TOLD, "…the page left in its third lot, then Back: nothing goes after that", { real, at, told });
  }
  // ---- a storage that stands still for 3 s: said, and nothing done later
  {
    await start("/turn", { [OWNER]: "acct-1" }, [["mine", false], ["old", true]], { c0: 1 });
    await P.ev(`(() => { window.holdLot = 1; void S.ownerLeft().then((w) => { window.left = w; }); return true; })()`);
    const begun = await seen(`held === 1`), said = await seen(`window.left === false`, 8000);
    await P.ev(`(letGo(), true)`); await sleep(500);
    const l = await now(OWNER, WHOSE);
    ok(begun && said && same(l, "mine,old", { c0: 1 }, "acct-1", null), "a storage that stands still: not done is the answer after 3 s, and nothing goes after it", { begun, said, l });
  }
  {
    await start("/turn", { [LEAVING]: J({ at: Date.now() - 1000, of: "acct-1", gone: true }) }, [["mine", false], ["old", true]]);
    await P.ev(`(() => { window.holdLot = 1; void S.askOwner(async () => ({ state: "out" })).then((w) => { window.whose = w; }); return true; })()`);
    const begun = await seen(`held === 1`), said = await seen(`window.whose === "unsure"`, 8000);
    await P.ev(`(letGo(), true)`); await sleep(500);
    const l = await now(), again = await P.ev(`S.askOwner(async () => ({ state: "out" }))`), then = await now(LEAVING);
    ok(begun && said && same(l, "mine,old", null) && again === "out" && same(then, "mine", null, null), "…what was written since a sign-out isn't lost with it: asked again, it stays", { begun, said, l, again, then });
  }
  // ---- marked as theirs by a page that was left, or closed, before it had taken out the rest: the next one does it
  for (const [posts, kept, mark] of [[[["mine", false], ["old", true]], "mine", "of:acct-1"], [[["old", true]], "", null]]) {
    await start("/turn", { [OWNER]: "acct-1", [WHOSE]: "of:acct-1" }, posts, { c0: 1 });
    const said = await P.ev(`S.ownerLeft()`), l = await now(OWNER, WHOSE);
    ok(said === true && same(l, kept, null, null, mark), `begun by a page before, with ${kept ? "something" : "nothing"} that only this browser has: done from the start`, { said, l });
  }
  // ---- an answer on its way as the page is left: it may be about somebody who is signed out again by the time it's back
  {
    await start("/turn", { [OWNER]: "acct-1", "sb-hosts-v1": J([{ id: "h1", name: "lab box", key: "k", paired: 1 }]) });
    await P.ev(`S.askOwner(async () => ({ state: "in", id: "acct-1" }))`);
    await P.ev(`(() => { let n = 0; void S.askOwner(() => (n++ ? Promise.resolve({ state: "in", id: "acct-1" }) : new Promise((r) => { window.asked = true; addEventListener("pageshow", () => r({ state: "in", id: "acct-2" }), { once: true }); }))).then((w) => { window.whose = w; }); return true; })()`);
    const real = await leave(`window.asked === true`, `sessionStorage.setItem("${NOTES}", ${J(J({ "h1/n1": { body: "typed since" } }))})`);
    const r = await P.ev(`[window.whose, localStorage.getItem("${OWNER}"), JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length, sessionStorage.getItem("${NOTES}")]`);
    ok(real && r[0] === "in" && r[1] === "acct-1" && r[2] === 1 && /typed since/.test(r[3] ?? ""), "an answer from before the page was left: asked again, and what the next page kept in this tab stays", { real, r });
  }
  ok(!P.errors.length, "no errors on the page", P.errors);
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`); } finally { await B.close?.(); server.stop(true); }
done();
