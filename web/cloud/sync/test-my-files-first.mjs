// ci: web-sync.10 order=52 chrome
// The files made in a browser before anybody signed in there (my-files-first.ts), as the first account comes in, against the
// real /api/cloud/v1 in Miniflare, in headless Chromiums:
//   1. they are that account's by themselves, on its other devices too, those in Trash once they are put back; said until OK;
//   2. taken back: only in this browser again, as they are now, and in Trash on the others; also by a page closed right after;
//   3. taken back while one was changed elsewhere: both texts are kept;
//   4. an account that has files already: into a folder of their own, nothing written over; cut off halfway, or two tabs at
//      once: each file once;
//   5. not by themselves, where another account was here, or may have been, or another sync had them.
//   CHROME=chromium node web/cloud/sync/test-my-files-first.mjs
import { checks, rig } from "./my-files-rig.mjs";

const id = (n) => `a9f1a9f1-00${n}-4a9f-8a9f-a9f1a9f1b0${n}`, A = id(21), B = id(22), C = id(23), D = id(24), E = id(25), X = id(29), J = JSON.stringify;
const { ok, done } = checks();
const HELPERS = `
  m.FIRST_FILES.on = true;
  window.nb = (p, ...cells) => ws.create(p, { content: { mode: "python", cells: cells.map((code, i) => ({ id: "c" + i, code })) } });
  window.files = async (at = "/") => { const out = {}; for (const e of await ws.list(at, { recursive: true })) if (e.kind !== "folder" && !e.trashed) out[e.path] = [await get(e.path)].flat().join("|"); return Object.fromEntries(Object.entries(out).sort()); };
  window.bound = () => m.readMyFiles(ws).then((b) => b && { held: b.held.length, bring: !!b.bring, brought: b.brought?.ids.length ?? 0, back: b.back?.length ?? 0 });
  window.meta = (f) => new Promise((yes, no) => { const tx = ws.ws.transaction("meta", "readwrite"); f(tx.objectStore("meta")); tx.oncomplete = () => yes(true); tx.onerror = () => no(tx.error); });
  window.sync2 = async () => { await mf.flush(); await mf.flush(); return true; };
  true`;
let r;
try {
  r = await rig({ account: A, n: 2, more: { accounts: [A, B, C, D, E, X] } });
  // (a browser nobody has signed in to, in device `i`: its storage empty, its workspace a new one)
  const page = async (i, name) => { const P = await r.tab(i); await P.ev(HELPERS); await P.ev(`m.Workspace.open({ name: ${J(name)}, mainName: ${J(name + "-main")} }).then((w) => { window.ws = w; return true; })`); return P; };
  const fresh = async (i, name) => { const P = await r.tab(i); await P.ev(`(localStorage.clear(), true)`); await r.devices[i].closeTab?.(P); return page(i, name); };
  const as = async (i, who) => r.origins[i].session(await r.h.signIn(who));
  const boot = async (P, name, who) => { await P.ev(`boot(${J(name)}, ${J(who)})`); await P.until(`settled()`, 20000); };
  const both = async (...l) => { for (const P of [...l, ...l]) { await P.ev(`sync2()`); await P.until(`settled()`); } };
  const shut = async (...l) => { for (const P of l) { await P.ev(`(mf?.stop(), true)`).catch(() => {}); await P.send("Page.navigate", { url: "about:blank" }); } };
  const TRASHED = `ws.list(m.TRASH).then((l) => l.map((e) => e.path.split("/").pop()).sort())`;

  // ---- 1.
  {
    await as(0, A); await as(1, A);
    let a = await fresh(0, "first-1a");
    await a.ev(`(async () => { await put("/a.txt", "a"); await ws.mkdir("/d"); await put("/d/b.txt", "b"); await nb("/n.ipynb", "x = 1"); await put("/gone.txt", "in Trash"); await ws.remove("/gone.txt"); return true; })()`);
    await boot(a, "dev-a", A);
    const want = { "/a.txt": "a", "/d/b.txt": "b", "/n.ipynb": "x = 1" };
    await a.until(`mf.view.brought?.n === 3`, 5000).catch(() => {});
    ok(J(await a.ev(`files()`)) === J(want) && J(await a.ev(`mf.view.brought ?? null`)) === J({ n: 3 }) && (await a.ev(`mf.view.held`)) === 0, "1: made before the first sign-in: that account's, where they were, and said", [await a.ev(`files()`), await a.ev(`mf.view`)]);
    const b = await fresh(1, "first-1b"); await boot(b, "dev-b", A);
    ok(J(await b.ev(`files()`)) === J(want), "1: …on its other device too, without a word from the person", await b.ev(`files()`));
    ok((await b.ev(`mf.view.brought ?? null`)) === null, "1: …which had none of its own, and says nothing");
    await a.ev(`ws.list(m.TRASH).then((l) => ws.restore(l[0].path)).then(() => true)`); await both(a, b);
    ok((await b.ev(`get("/gone.txt")`)) === "in Trash", "1: …one that was in Trash goes there once it is put back", await b.ev(`files()`));
    // (said still after a reload; no more once the person has said OK)
    await shut(a); a = await page(0, "first-1a"); await boot(a, "dev-a", A);
    await a.until(`mf.view.brought?.n === 3`, 5000).catch(() => {});
    const still = await a.ev(`mf.view.brought ?? null`);
    await a.ev(`mf.keepBrought().then(() => true)`); await a.until(`!mf.view.brought`, 5000).catch(() => {});
    await both(a);
    ok(J(still) === J({ n: 3 }) && (await a.ev(`bound()`)).brought === 0 && (await a.ev(`mf.view.brought ?? null`)) === null && Object.keys(await a.ev(`files()`)).length === 4, "1: …said after a reload too, until OK", [still, await a.ev(`bound()`)]);
    await shut(a, b);
  }

  // ---- 2.
  {
    await as(0, B); await as(1, B);
    let a = await fresh(0, "first-2a");
    await a.ev(`(async () => { await put("/one.txt", "one"); await ws.mkdir("/d"); await put("/d/two.txt", "two"); await nb("/n.ipynb", "x = 1"); return true; })()`);
    await boot(a, "dev-a", B);
    await a.ev(`put("/since.txt", "made since")`);
    const b = await fresh(1, "first-2b"); await both(a); await boot(b, "dev-b", B);
    await b.ev(`put("/one.txt", "one, changed on b")`); await both(b, a);
    const before = await a.ev(`files()`);
    const n = await a.ev(`mf.undoBrought()`); await both(a, b);
    await a.until(`mf.view.held === 3`, 5000).catch(() => {});
    const here = await a.ev(`files()`), there = await b.ev(`files()`), trash = await b.ev(TRASHED);
    ok(n === 3 && J(here) === J(before) && here["/one.txt"] === "one, changed on b" && (await a.ev(`mf.view.held`)) === 3, "2: taken back: all of them are here still, as they are now, and held", { n, here, view: await a.ev(`mf.view`) });
    ok(J(there) === J({ "/since.txt": "made since" }) && trash.length === 3, "2: …on the other device they are in Trash; what was made since stays", { there, trash });
    ok((await a.ev(`bound()`)).back === 0, "2: …and nothing is left to be done", await a.ev(`bound()`));
    await both(a, b);
    ok(J(await a.ev(`files()`)) === J(before) && Object.keys(await b.ev(`files()`)).length === 1, "2: …so it stays, sync after sync");
    // (they go up again by the person's word, and are taken back by a page that is closed before anything of it is sent)
    await a.ev(`mf.moveHeld()`); await both(a, b);
    ok(J(await b.ev(`files()`)) === J(before), "2: moved into My files again: on the other device again", await b.ev(`files()`));
    await a.ev(`(async () => { const l = []; for (const e of await ws.list("/", { recursive: true })) if (e.kind !== "folder" && e.path !== "/since.txt") l.push(m.identOf(e)); const b0 = await m.readMyFiles(ws); await meta((s) => s.put({ ...b0, brought: { ids: l } }, "myfiles-keys")); window.fetch = () => Promise.reject(new TypeError("Failed to fetch")); return mf.undoBrought(); })()`);
    const left = await a.ev(`bound()`);
    await shut(a); a = await page(0, "first-2a"); await boot(a, "dev-a", B); await both(a, b);
    ok(left.back === 3 && J(await a.ev(`files()`)) === J(before) && J(await b.ev(`files()`)) === J({ "/since.txt": "made since" }) && (await a.ev(`bound()`)).back === 0, "2: taken back with no way to Cloud, and the page closed: done by the next one", { left, a: await a.ev(`files()`), b: await b.ev(`files()`), bound: await a.ev(`bound()`) });
    await shut(a, b);
  }

  // ---- 3.
  {
    await as(0, C); await as(1, C);
    const a = await fresh(0, "first-3a");
    await a.ev(`put("/x.txt", "mine").then(() => put("/y.txt", "y"))`); await boot(a, "dev-a", C);
    const b = await fresh(1, "first-3b"); await boot(b, "dev-b", C);
    await a.ev(`(window.fetch1 = window.fetch, window.fetch = () => Promise.reject(new TypeError("Failed to fetch")), true)`);
    await b.ev(`put("/x.txt", "changed on b")`); await b.ev(`sync2()`); await b.until(`settled()`);
    await a.ev(`mf.undoBrought()`); await a.ev(`(window.fetch = window.fetch1, true)`); await both(a, b, a);
    const here = await a.ev(`files()`), there = await b.ev(`files()`);
    ok(here["/x.txt"] === "changed on b" && Object.values(here).sort().join() === "changed on b,mine,y" && J(there) === J({ "/x.txt": "changed on b" }), "3: taken back, but changed elsewhere since: that one stays in Cloud, and the one from here is kept beside it", { here, there });
    ok((await a.ev(`bound()`)).held === 2, "3: …only here", await a.ev(`bound()`));
    await shut(a, b);
  }

  // ---- 4.
  {
    await as(0, D); await as(1, D);
    const b = await fresh(1, "first-4b"); await boot(b, "dev-b", D);
    await b.ev(`(async () => { await put("/x.txt", "of the account"); await ws.mkdir("/d"); await put("/d/f.txt", "of the account"); await ws.mkdir("/Agents"); await ws.mkdir("/Agents/both 1"); await put("/Agents/both 1/o.txt", "of the account"); return true; })()`); await both(b);
    const MAKE = `(async () => { await put("/x.txt", "of this browser"); await ws.mkdir("/d"); await put("/d/f.txt", "of this browser"); await put("/d/g.txt", "g"); await nb("/n.ipynb", "x = 1"); return true; })()`;
    // (as the page names it, by this browser's own date; a second browser's of that day with a number)
    const day = await b.ev(`new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })`), FOLDER = (n) => `Files from before you signed in, ${day}${n > 1 ? ` (${n})` : ""}`;
    const old = { "/d/f.txt": "of the account", "/x.txt": "of the account", "/Agents/both 1/o.txt": "of the account" }, inside = (at) => ({ [`/${at}/d/f.txt`]: "of this browser", [`/${at}/d/g.txt`]: "g", [`/${at}/n.ipynb`]: "x = 1", [`/${at}/x.txt`]: "of this browser" }), sorted = (o) => J(Object.fromEntries(Object.entries(o).sort()));
    let a = await fresh(0, "first-4a"); await a.ev(MAKE);
    // (chats' working folders: one stays where its chat has it; one that Cloud has another of, and a file beside them, don't)
    await a.ev(`(async () => { for (const d of ["/Agents", "/Agents/plot 7", "/Agents/both 1"]) await ws.mkdir(d); await put("/Agents/plot 7/p.txt", "the chat's"); await put("/Agents/both 1/o.txt", "of this browser"); await put("/Agents/note.txt", "beside"); return true; })()`);
    await boot(a, "dev 4", D); await both(a, b);
    const want = { ...old, ...inside(FOLDER(1)), "/Agents/plot 7/p.txt": "the chat's", [`/${FOLDER(1)}/Agents/both 1/o.txt`]: "of this browser", [`/${FOLDER(1)}/Agents/note.txt`]: "beside" };
    ok(sorted(await a.ev(`files()`)) === sorted(want) && sorted(await b.ev(`files()`)) === sorted(want), "4: the account has files: these go into a folder of their own, named in words, a chat's stay where the chat has them, and nothing is written over", [await a.ev(`files()`), await b.ev(`files()`)]);
    await a.until(`!!mf.view.brought`, 5000).catch(() => {});
    ok(J(await a.ev(`mf.view.brought ?? null`)) === J({ n: 7, into: FOLDER(1), chats: 1 }), "4: …said, with the folder", await a.ev(`mf.view.brought ?? null`));
    // (what has the name Agents in Cloud: a folder with nothing in it, which a browser doesn't send but another program may, one
    //  with other chats', none, and a file)
    const stays = await a.ev(`(async () => { const out = [], here = [["/Agents", "folder"], ["/Agents/plot 7", "folder"], ["/Agents/note.txt", "file"], ["/x.txt", "file"]].map(([path, kind]) => ({ path, kind }));
      for (const [type, inside] of [["dir", []], ["dir", ["other 2"]], ["dir", ["plot 7"]], [null, []], ["file", []]]) {
        const node = (name, type) => ({ name, type, size: 0, mtime_ms: 1 }), list = async (_, d) => (d === "" ? [node("x.txt", "file"), ...(type ? [node("Agents", type)] : [])] : d === "Agents" && type === "dir" ? inside.map((n) => node(n, "dir")) : Promise.reject(new Error("not a folder: " + d)));
        out.push(m.placeFor(await m.namesIn({ loadIndex: async () => {}, snapshot: async () => ({}), list }, { snapshot: "s", index: [] }, null), here).stay ?? null);
      } return out; })()`);
    ok(J(stays) === J([["/Agents/plot 7"], ["/Agents/plot 7"], null, ["/Agents/plot 7"], null]), "4: a chat's folder stays also where Agents in Cloud is an empty folder, or there is none; not where Cloud has that very folder, or a file called Agents", stays);
    await shut(a);
    // (the page closed once the first of them was moved)
    a = await fresh(0, "first-4c"); await a.ev(MAKE);
    await a.ev(`(() => { const rename = ws.rename; let n = 0; ws.rename = (...x) => (n++ ? new Promise(() => {}) : rename.apply(ws, x).then((e) => { window.one = true; return e; })); void boot("dev 5", ${J(D)}); return true; })()`);
    await a.until(`!!window.one`, 20000);
    const cut = await a.ev(`bound()`), midway = await a.ev(`files()`);
    await shut(a);
    // (another browser's folder has come to Cloud meanwhile, under the name this one had chosen)
    await b.ev(`(async () => { await ws.mkdir(${J("/" + FOLDER(2))}); await put(${J(`/${FOLDER(2)}/x.txt`)}, "of a third browser"); return true; })()`); await both(b);
    a = await page(0, "first-4c"); await boot(a, "dev 5", D); await both(a, b);
    const after = { ...want, [`/${FOLDER(2)}/x.txt`]: "of a third browser", ...inside(FOLDER(3)) };
    ok(cut.held === 4 && cut.bring && Object.keys(midway).filter((x) => x.startsWith(`/${FOLDER(2)}/`)).length > 0 && sorted(await a.ev(`files()`)) === sorted(after) && sorted(await b.ev(`files()`)) === sorted(after) && !(await a.ev(`bound()`)).bring, "4: cut off once the first was moved: all held till then, and the next page goes on: each once, and in no other browser's folder", { cut, midway, files: await a.ev(`files()`) });
    await shut(a);
    // (another account in as they are moved: none of them is the account's, all are held)
    a = await fresh(0, "first-4e"); await a.ev(MAKE);
    await a.ev(`(() => { const rename = ws.rename; let n = 0; ws.rename = async (...x) => { const e = await rename.apply(ws, x); if (++n === 3) { await m.signedIn.setSignedInHere(${J(X)}); window.one = true; } return e; }; void boot("dev 7", ${J(D)}).catch(() => {}); return true; })()`);
    await a.until(`!!window.one`, 20000); await a.ev(`new Promise((r) => setTimeout(r, 1000)).then(() => true)`);
    const other = await a.ev(`bound()`); await both(b);
    ok(other.held === 4 && !other.brought && other.bring && sorted(await b.ev(`files()`)) === sorted(after), "4: another account in just as they were moved: held, and not sent", { other, b: await b.ev(`files()`) });
    await shut(a);
    // (two tabs of one browser at once)
    a = await fresh(0, "first-4d"); await a.ev(MAKE); const a2 = await page(0, "first-4d");
    await Promise.all([a, a2].map((P) => P.ev(`boot("dev 6", ${J(D)})`)));
    await Promise.race([a.until(`settled()`, 20000), a2.until(`settled()`, 20000)]);
    for (const P of [a, a2]) await P.ev(`mf.flush()`); await both(b);
    const two = { ...after, ...inside(FOLDER(4)) };
    ok(sorted(await a.ev(`files()`)) === sorted(two) && sorted(await b.ev(`files()`)) === sorted(two), "4: two tabs at once: each once", [await a.ev(`files()`), await b.ev(`files()`)]);
    await shut(a, a2);
    // (what there is in Cloud can't be read: nothing is moved by a guess, nor made the account's, until it can)
    a = await fresh(0, "first-4f"); await a.ev(MAKE); const made = await a.ev(`files()`);
    await a.ev(`(() => { const C = m.CloudClient.prototype, read = C.read; window.fails = 0; C.read = function (vid, kind, ...x) { if (kind === "snapshots" && !window.reads) { window.fails++; return Promise.reject(new TypeError("Failed to fetch")); } return read.call(this, vid, kind, ...x); }; void boot("dev 8", ${J(D)}).catch(() => {}); return true; })()`);
    await a.until(`window.fails > 0 && mf.view.state === "offline"`, 20000);
    const blind = { bound: await a.ev(`bound()`), files: await a.ev(`files()`) };
    await a.ev(`(window.reads = true, mf.unlock())`); await a.until(`settled()`, 20000); await both(a, b);
    const last = { ...two, ...inside(FOLDER(5)) };
    ok(blind.bound === null && J(blind.files) === J(made) && sorted(await a.ev(`files()`)) === sorted(last) && sorted(await b.ev(`files()`)) === sorted(last), "4: what is in Cloud can't be read: every file stays where it is and nobody's, until it can", { blind, files: await a.ev(`files()`) });
    await shut(a, b);
  }

  // ---- 5.
  {
    await as(0, E);
    const rows = [
      ["another account was signed in here before", `await m.signedIn.setSignedInHere(${J(X)}); await m.signedIn.setSignedInHere(null); await sleep(5); await put("/f.txt", "f");`],
      ["another account came in after they were made", `await put("/f.txt", "f"); await sleep(5); await m.signedIn.setSignedInHere(${J(X)}); await m.signedIn.setSignedInHere(null);`],
      ["another account was here, and the browser no longer says so", `await put("/f.txt", "f"); await m.signedIn.setSignedInHere(${J(X)}); (await m.Workspace.open({ name: ws.ws.name, mainName: ws.ws.name + "-main" })).close?.(); localStorage.clear();`],
      ["…and this one has been in since", `await put("/f.txt", "f"); await sleep(5); const again = async () => (await m.Workspace.open({ name: ws.ws.name, mainName: ws.ws.name + "-main" })).close?.(); await m.signedIn.setSignedInHere(${J(X)}); await again(); await sleep(5); localStorage.clear(); await sleep(5); await m.signedIn.setSignedInHere(${J(E)}); await again();`],
      ["marked as another account's", `await put("/f.txt", "f"); const id = m.identOf(await ws.stat("/f.txt")); await meta((s) => s.put("0".repeat(64), "myfiles:made:" + id));`],
      ["listed, but its contents aren't here", `await put("/f.txt", "f"); const e = await ws.stat("/f.txt"); await new Promise((yes, no) => { const tx = ws.ws.transaction(["entries", "fileBytes"], "readwrite"); tx.objectStore("entries").put({ ...e, remote: true }); tx.objectStore("fileBytes").delete(e.fid); tx.oncomplete = yes; tx.onerror = () => no(tx.error); });`],
      ["made while it isn't known who is in", `await put("/f.txt", "f"); const f = await ws.stat("/f.txt"), keys = window.testKeys; window.testKeys = (...x) => { const k = keys(...x), open = k.open; return { ...k, open: async (...y) => { const o = await open(...y); m.signedIn.accountAsked(); await sleep(5); await new Promise((yes) => { const tx = ws.ws.transaction("entries", "readwrite"); tx.objectStore("entries").put({ ...f, created: Date.now() }); tx.oncomplete = yes; }); return o; } }; };`],
      ["a browser from before this was noted", `await put("/f.txt", "f"); await meta((s) => s.delete("begun"));`],
      ["another account may be in: not known yet", `await put("/f.txt", "f"); const keys = window.testKeys; window.testKeys = (...x) => { const k = keys(...x), open = k.open; return { ...k, open: async (...y) => { const o = await open(...y); await sleep(5); await m.signedIn.doubtHere(${J(X)}, Date.now()); return o; } }; };`],
      ["the notebook page's sync had them, and is off", `await put("/f.txt", "f"); await meta((s) => s.put({ ns: "x:1:d", gen: 1, off: true }, "sync:current"));`],
    ];
    for (const [i, [what, js]] of rows.entries()) {
      const P = await fresh(0, "first-5" + i);
      await P.ev(`(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${js} return true; })()`);
      const before = J(await P.ev(`files()`));
      const seen = await P.ev(`boot("dev-5", ${J(E)})`) && await P.ev(`bound()`);
      ok(seen && seen.held === 1 && !seen.brought && !seen.bring && J(await P.ev(`files()`)) === before, `5: ${what}: held, until the person moves them`, seen);
      await shut(P);
    }
    // (the notebook a first visit makes, untouched. Last, for the account has files from then on)
    {
      const P = await fresh(0, "first-5w");
      await P.ev(`(async () => { const cells = [{ id: "w0", code: "welcome" }]; m.MADE.Welcome = { mode: "python", sha256: await m.madeDigest(cells) }; const e = await ws.create("/Welcome.ipynb", { content: { mode: "python", cells } }), db = await m.openHistoryDb();
        await new Promise((yes, no) => { const tx = db.transaction("history", "readwrite"); tx.objectStore("history").put({ nb: e.ref, time: "v1" }); tx.oncomplete = yes; tx.onerror = () => no(tx.error); }); db.close(); await put("/own.txt", "own"); return true; })()`);
      await boot(P, "dev-5w", E); await P.until(`!!mf.view.brought`, 5000).catch(() => {});
      const s = await P.ev(`m.readMyFiles(ws).then((b) => ({ first: b.first?.length ?? 0, n: mf.view.brought?.n ?? 0, held: mf.view.held, there: Object.keys(mf.sync.loadBase()?.files ?? {}) }))`);
      ok(J(s) === J({ first: 1, n: 1, held: 0, there: ["own.txt"] }), "5: the notebook a first visit makes, untouched: nobody's, not counted and not sent; the file beside it goes", s);
      await shut(P);
    }
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally { await r?.close(); }
done();
