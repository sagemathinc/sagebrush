// ci: web-sync.10 order=52 chrome
// The files made in a browser before anybody signed in there (my-files-first.ts), as the first account comes in, against the
// real /api/cloud/v1 in Miniflare, in headless Chromiums:
//   1. they are that account's by themselves, on its other devices too, those in Trash once they are put back; said until OK;
//   2. taken back: only in this browser again, as they are now, and in Trash on the others; also by a page closed right after;
//   3. taken back while one was changed elsewhere: both texts are kept;
//   4. an account that has files already: into a folder of their own, nothing written over; cut off halfway, or two tabs at
//      once: each file once;
//   5. not by themselves, where another account was here, or may have been, or another sync had them;
//   6. in an account that has files: a chat goes on in its own folder, a drive's stays where it is, one in Trash is of them too,
//      a file too large isn't said to be in Cloud; and with another device's folder of that name, whenever it comes: each its own.
//   CHROME=chromium node web/cloud/sync/test-my-files-first.mjs
import { checks, rig } from "./my-files-rig.mjs";

const id = (n) => `a9f1a9f1-00${n}-4a9f-8a9f-a9f1a9f1b0${n}`, A = id(21), B = id(22), C = id(23), D = id(24), E = id(25), F = id(26), G = id(27), H = id(28), K = id(30), X = id(29), L = id(31), M = id(32), N = id(33), O = id(34), P0 = id(35), Q0 = id(36), R0 = id(37), J = JSON.stringify;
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
  r = await rig({ account: A, n: 2, more: { accounts: [A, B, C, D, E, F, G, H, K, X, L, M, N, O, P0, Q0, R0] } });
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
    await a.until(`mf.view.brought?.n === 4`, 5000).catch(() => {});
    const still = await a.ev(`mf.view.brought ?? null`);
    await a.ev(`mf.keepBrought().then(() => true)`); await a.until(`!mf.view.brought`, 5000).catch(() => {});
    await both(a);
    ok(J(still) === J({ n: 4 }) && (await a.ev(`bound()`)).brought === 0 && (await a.ev(`mf.view.brought ?? null`)) === null && Object.keys(await a.ev(`files()`)).length === 4, "1: …said after a reload too, until OK", [still, await a.ev(`bound()`)]);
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
  // (…while one of them is left out of the sync for an error of its own: its turn comes once the sync tries it again)
  {
    await as(0, L); await as(1, L);
    const a = await fresh(0, "first-2g"); await a.ev(`put("/one.txt", "one").then(() => put("/two.txt", "two"))`); await boot(a, "dev-a", L);
    const b = await fresh(1, "first-2gb"); await boot(b, "dev-b", L); await both(a, b);
    const sent = await b.ev(`files()`);
    await a.ev(`(() => { const f = mf.sync.files; window.sha1 = f.sha; f.sha = async (p) => { if (p === "one.txt") throw new Error("the disk failed"); return sha1(p); }; return put("/one.txt", "one, edited"); })()`);
    // (twice: after the second error it waits half a minute)
    const failed = []; for (let i = 0; i < 2; i++) { await a.ev(`mf.flush()`); await a.until(`mf.sync.trouble.get("one.txt")?.n > ${i}`, 10000).catch(() => {}); failed.push(await a.ev(`mf.view.trouble ?? null`)); }
    await a.ev(`(mf.sync.files.sha = sha1, true)`);
    await a.ev(`mf.undoBrought()`); await a.ev(`mf.flush()`); await a.until(`bound().then((x) => x.back < 2)`, 10000).catch(() => {}); await b.ev(`sync2()`);
    const during = { back: (await a.ev(`bound()`)).back, there: await b.ev(`files()`) };
    await a.ev(`(mf.sync.trouble.forEach((t) => { t.at = 0; }), true)`); await both(a, b, a);
    const here = await a.ev(`files()`), there = await b.ev(`files()`), l = await a.ev(`bound()`);
    ok(Object.keys(sent).length === 2 && !!failed[1]?.["one.txt"] && during.back === 1 && J(during.there) === J({ "/one.txt": "one" }), "2: taken back while one of them is left out of the sync: the other goes from Cloud, and that one isn't said to be gone", { sent, failed, during });
    ok(J(here) === J({ "/one.txt": "one, edited", "/two.txt": "two" }) && J(there) === "{}" && l.back === 0, "2: …it goes too once the sync tries it again, and stays here as it is", { here, there, l });
    await shut(a, b);
  }
  // (…and that one has another name by now, so that it can't be told which file it was: the others are known, and go from Cloud at once.
  //  One in Trash isn't, and waits: it goes too, also where it is put back from there before)
  for (const [i, [at, bad, text, make, two = "/two.txt", mid, later]] of [
    ["renamed", "/uno.txt", "one", `ws.rename("/one.txt", "/uno.txt")`], ["renamed and edited", "/uno.txt", "one, edited", `ws.rename("/one.txt", "/uno.txt").then(() => put("/uno.txt", "one, edited"))`],
    ["moved into a folder", "/d/one.txt", "one", `ws.mkdir("/d").then(() => ws.rename("/one.txt", "/d/one.txt"))`], ["renamed, and another one too", "/uno.txt", "one", `ws.rename("/one.txt", "/uno.txt").then(() => ws.rename("/two.txt", "/zwei.txt"))`, "/zwei.txt"],
    ["renamed, and another one too, and back", "/uno.txt", "one", `ws.rename("/one.txt", "/uno.txt")`, "/two.txt", `ws.rename("/two.txt", "/zwei.txt")`, `ws.rename("/zwei.txt", "/two.txt")`],
    ["renamed, and another one is where it was", "/uno.txt", "one", `ws.rename("/one.txt", "/uno.txt").then(() => ws.rename("/two.txt", "/zwei.txt"))`, "/one.txt", undefined, `ws.rename("/zwei.txt", "/one.txt")`],
  ].entries()) {
    const who = [M, N, O, P0, Q0, R0][i], known = i < 3; await as(0, who); await as(1, who);
    const a = await fresh(0, "first-2h" + i); await a.ev(`put("/one.txt", "one").then(() => put("/two.txt", "two")).then(() => put("/three.txt", "three"))`); await boot(a, "dev-a", who);
    const b = await fresh(1, "first-2hb" + i); await boot(b, "dev-b", who); await both(a, b);
    const sent = Object.keys(await b.ev(`files()`)).length;
    await a.ev(`(() => { const f = mf.sync.files; for (const k of ["sha", "read"]) { const was = f[k]; window[k + "1"] = was; f[k] = async (p, ...r) => { if (p === ${J(bad.slice(1))}) throw new Error("the disk failed"); return was(p, ...r); }; } return ${make}.then(() => true); })()`);
    for (let k = 0; k < 2; k++) { await a.ev(`mf.flush()`); await a.until(`mf.sync.trouble.get(${J(bad.slice(1))})?.n > ${k}`, 10000).catch(() => {}); }
    const failed = await a.ev(`mf.sync.trouble.get(${J(bad.slice(1))})?.n ?? 0`);
    await a.ev(`(mf.sync.files.sha = sha1, mf.sync.files.read = read1, true)`);
    await a.ev(`ws.remove("/three.txt").then(() => mf.undoBrought()).then(() => ${mid ?? 0}).then(() => mf.flush())`); await a.until(`bound().then((x) => x.back < 3)`, 10000).catch(() => {}); await b.ev(`sync2()`);
    const during = { back: (await a.ev(`bound()`)).back, there: await b.ev(`files()`) };
    await a.ev(`ws.list(m.TRASH).then((l) => ws.restore(l.find((e) => e.path.includes("three")).path)).then(() => ${later ?? 0}).then(() => { mf.sync.trouble.forEach((t) => { t.at = 0; }); return true; })`); await both(a, b, a, b);
    const here = await a.ev(`files()`), there = await b.ev(`files()`), l = await a.ev(`bound()`);
    ok(sent === 3 && failed > 1 && (!known || !("/two.txt" in during.there)), `2: taken back while one with another name since is left out of the sync (${at}): ${known ? "one of the others goes from Cloud at once" : "it is"}`, { sent, failed, during });
    ok(J(here) === J(Object.fromEntries([[bad, text], ["/three.txt", "three"], [two, "two"]].sort())) && J(there) === "{}" && l.back === 0, `2: …and in the end all of them (${at}), one put back from Trash meanwhile too; here they all are`, { during, here, there, l });
    await shut(a, b);
  }
  // (…offline, one of them in Trash by then and put back after, before Cloud has heard of either; in an account without files, and in one with some)
  for (const [name, some] of [["2e", false], ["2f", true]]) {
    const who = some ? K : H; await as(0, who); await as(1, who);
    const b = await fresh(1, "first-" + name + "b"); if (some) { await boot(b, "dev-b", who); await b.ev(`put("/there.txt", "there")`); await both(b); }
    const a = await fresh(0, "first-" + name + "a");
    await a.ev(`put("/xx.txt", "x").then(() => put("/yy.txt", "y")).then(() => put("/zz.txt", "z"))`); await boot(a, "dev-a", who);
    if (!some) await boot(b, "dev-b", who);
    await both(a, b);
    const sent = Object.values(await b.ev(`files()`)).filter((t) => ["x", "y", "z"].includes(t)).length;
    await a.ev(`(window.fetch1 = window.fetch, window.fetch = () => Promise.reject(new TypeError("Failed to fetch")), true)`);
    const at = await a.ev(`(async () => { const l = (await ws.list("/", { recursive: true })).map((e) => e.path), of = (n) => l.find((p) => p.endsWith("/" + n)); const y = of("yy.txt"), z = of("zz.txt"); await ws.remove(y); await ws.remove(z); await mf.undoBrought(); await ws.restore((await ws.list(m.TRASH)).find((e) => e.path.includes("yy")).path); return [y, z]; })()`);
    await a.ev(`(window.fetch = window.fetch1, true)`); await both(a, b, a);
    const here = Object.values(await a.ev(`files()`)), there = Object.values(await b.ev(`files()`)), l = await a.ev(`bound()`);
    ok(sent === 3 && here.includes("x") && here.includes("y") && !here.includes("z") && !there.some((t) => ["x", "y", "z"].includes(t)) && l.back === 0, `2: taken back offline, one put back from Trash after: here only, all gone in Cloud (${some ? "an account with files" : "one without"})`, { sent, at, here, there, l });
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
    await a.ev(`(window.chats = { folders: () => ["/Agents/plot 7", "/Agents/both 1"], moved() {} }, true)`);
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
        out.push(m.placeFor(await m.namesIn({ loadIndex: async () => {}, snapshot: async () => ({}), list }, { snapshot: "s", index: [] }, null), here, ["/Agents/plot 7"]).stay ?? null);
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
      ["another account made it, and the browser forgot, nothing opened since", `await m.signedIn.setSignedInHere(${J(X)}); await put("/f.txt", "f"); await m.signedIn.setSignedInHere(null); localStorage.clear();`],
      ["two accounts had been here, this one last, and the browser forgot", `await m.signedIn.setSignedInHere(${J(X)}); await m.signedIn.setSignedInHere(${J(E)}); await m.signedIn.setSignedInHere(null); window.ws = await m.Workspace.open({ name: "first-5two", mainName: "first-5two-main" }); await put("/f.txt", "f"); localStorage.clear();`],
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

  // ---- 6.
  {
    await as(0, F); await as(1, F);
    const b = await fresh(1, "first-6b"); await boot(b, "dev-b", F);
    await b.ev(`(async () => { await put("/x.txt", "of the account"); await ws.mkdir("/Agents"); await ws.mkdir("/Agents/plot 7"); await put("/Agents/plot 7/run.txt", "of the account"); return true; })()`); await both(b);
    const theirs = await b.ev(`files()`), DRIVE = "/Cloud/" + "a".repeat(26), sorted = (o) => J(Object.fromEntries(Object.entries(o).sort()));
    const CHATS = `(window.chats = { all: ["/Agents/plot 7", "/Agents/solo 8"], folders() { return this.all; }, moved(from, to) { this.all = this.all.map((p) => (p === from || p.startsWith(from + "/") ? to + p.slice(from.length) : p)); } }, true)`;
    let a = await fresh(0, "first-6a"); await a.ev(CHATS);
    await a.ev(`(async () => { for (const d of ["/Agents", "/Agents/plot 7", "/Agents/solo 8", "/Agents/notes", "/Cloud", ${J(DRIVE)}]) await ws.mkdir(d);
      for (const [p, t] of [["/x.txt", "mine"], ["/Agents/plot 7/run.txt", "draft"], ["/Agents/solo 8/s.txt", "solo"], ["/Agents/notes/manual.txt", "no chat's"], ["/Cloud/plain.txt", "plain"], [${J(DRIVE + "/in.txt")}, "the drive's"], ["/gone.txt", "in Trash"]]) await put(p, t);
      await ws.remove("/gone.txt"); return true; })()`);
    await boot(a, "dev 6", F); await both(a, b); await a.until(`!!mf.view.brought`, 5000).catch(() => {});
    const said = await a.ev(`mf.view.brought ?? null`), I = "/" + said?.into;
    const mine = { [I + "/x.txt"]: "mine", [I + "/Agents/plot 7/run.txt"]: "draft", "/Agents/solo 8/s.txt": "solo", [I + "/Agents/notes/manual.txt"]: "no chat's", [I + "/Cloud/plain.txt"]: "plain" }, drive = { [DRIVE + "/in.txt"]: "the drive's" };
    const got = await a.ev(`files()`);
    ok(sorted(got) === sorted({ ...theirs, ...mine, ...drive }) && sorted(await b.ev(`files()`)) === sorted({ ...theirs, ...mine }), "6: a folder in Agents that is no chat's goes with the rest, and so does what is beside a drive's folder; that one stays", got);
    ok(J(await a.ev(`chats.all`)) === J([I + "/Agents/plot 7", "/Agents/solo 8"]), "6: a chat whose folder's name the account has goes on in its own files, wherever they are now", await a.ev(`chats.all`));
    ok(said?.n === 5 && said.chats === 1, "6: …said", said);
    await a.ev(`ws.list(m.TRASH).then((l) => ws.restore(l.find((e) => e.path.includes("gone")).path)).then(() => true)`); await both(a, b);
    const restored = await b.ev(`files()`), n = await a.ev(`mf.undoBrought()`); await both(a, b);
    ok(restored["/gone.txt"] === "in Trash" && n === 6 && sorted(await b.ev(`files()`)) === sorted(theirs) && sorted(await a.ev(`files()`)) === sorted({ ...theirs, ...mine, ...drive, "/gone.txt": "in Trash" }), "6: one that was in Trash is of them once it is put back, and is taken back with them", { restored, n, a: await a.ev(`files()`), b: await b.ev(`files()`) });
    await shut(a);

    // (another device's folder of that very name)
    const day = await b.ev(`new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })`);
    const nameAt = (k) => `/Files from before you signed in, ${day}${k > 1 ? ` (${k})` : ""}`, take = async (k) => { await b.ev(`(async () => { await ws.mkdir(${J(nameAt(k))}); await put(${J(nameAt(k) + "/x.txt")}, "same"); await put(${J(nameAt(k) + "/other.txt")}, "other"); return true; })()`); await both(b); return { [nameAt(k) + "/x.txt"]: "same", [nameAt(k) + "/other.txt"]: "other" }; };
    const TWO = `(async () => { await put("/x.txt", "same"); await put("/y.txt", "draft"); return true; })()`, HOLD = `(() => { const rename = ws.rename; let k = 0; ws.rename = async (...x) => { const e = await rename.apply(ws, x); if (!k++) { window.one = true; await new Promise((r) => { window.on = r; }); } return e; }; return true; })()`, STUCK = HOLD.replace("window.on = r;", "");
    let all = theirs;
    a = await fresh(0, "first-6c"); await a.ev(TWO); await a.ev(HOLD);
    await a.ev(`(void boot("dev 6c", ${J(F)}), true)`); await a.until(`!!window.one`, 20000);
    all = { ...all, ...(await take(1)) };
    await a.ev(`(window.on(), true)`); await a.until(`settled()`, 20000); await both(a, b);
    const during = await b.ev(`files()`);
    await a.ev(`mf.undoBrought()`); await both(a, b);
    ok(sorted(during) === sorted({ ...all, [nameAt(2) + "/x.txt"]: "same", [nameAt(2) + "/y.txt"]: "draft" }) && sorted(await b.ev(`files()`)) === sorted(all), "6: another device makes a folder of that name while they are moved: these go into the next one, and taken back, the other's stay", { during, after: await b.ev(`files()`) });
    await shut(a);
    // (…after that, before anything is sent: one folder then, as two devices' of one name are)
    a = await fresh(0, "first-6d"); await a.ev(TWO);
    await a.ev(`(() => { const C = m.CloudClient.prototype, commit = C.commit; C.commit = async function (...x) { if (!window.sent) { window.sent = true; await new Promise((r) => { window.on = r; }); } return commit.apply(this, x); }; void boot("dev 6d", ${J(F)}); return true; })()`);
    await a.until(`!!window.sent`, 20000);
    all = { ...all, ...(await take(2)) };
    await a.ev(`(window.on(), true)`); await a.until(`settled()`, 20000); await both(a, b);
    const met = await b.ev(`files()`);
    await a.ev(`mf.undoBrought()`); await both(a, b);
    ok(sorted(met) === sorted({ ...all, [nameAt(2) + "/y.txt"]: "draft" }) && sorted(await b.ev(`files()`)) === sorted(all), "6: …once they are moved, but nothing is sent yet: in one folder, and taken back, the other device's file stays though this one had the same", { met, after: await b.ev(`files()`) });
    await shut(a);
    // (closed twice: after the first was moved, and once the folder has its next name)
    a = await fresh(0, "first-6e"); await a.ev(TWO); await a.ev(STUCK); await a.ev(`(void boot("dev 6e", ${J(F)}), true)`); await a.until(`!!window.one`, 20000); await shut(a);
    all = { ...all, ...(await take(3)) };
    a = await page(0, "first-6e"); await a.ev(STUCK); await a.ev(`(void boot("dev 6e", ${J(F)}), true)`); await a.until(`!!window.one`, 20000); await shut(a);
    a = await page(0, "first-6e"); await boot(a, "dev 6e", F); await both(a, b);
    ok(sorted(await b.ev(`files()`)) === sorted({ ...all, [nameAt(4) + "/x.txt"]: "same", [nameAt(4) + "/y.txt"]: "draft" }), "6: closed twice as they are moved: side by side in one folder", await b.ev(`files()`));
    await shut(a);
    // (closed as soon as a chat's folder, and a file open beside a chat, were moved, before either was told: the next start tells)
    const OPEN = `(window.chats = { all: ["/Agents/plot 7"], open: ["/y.txt", "/gone.txt"], folders() { return this.all; }, tabs() { return this.open; },
      moved(from, to) { this.all = this.all.map((p) => (p === from ? to : p)); }, moving(from) { return (to) => { if (to) this.open = this.open.map((p) => (p === from ? to : p)); }; } }, true)`;
    const LAST = `(() => { const rename = ws.rename; ws.rename = async (...x) => { const e = await rename.apply(ws, x); if ((await ws.stat(${J(nameAt(1) + "/y.txt")})) && (await ws.stat(${J(nameAt(1) + "/Agents/plot 7")}))) { window.one = true; await new Promise(() => {}); } return e; }; return true; })()`;
    await b.ev(`(async () => { for (const e of await ws.list("/")) if (e.path.startsWith("/Files from")) await ws.remove(e.path); return true; })()`); await both(b);
    a = await fresh(0, "first-6f"); await a.ev(OPEN); await a.ev(`(async () => { await ws.mkdir("/Agents"); await ws.mkdir("/Agents/plot 7"); await put("/Agents/plot 7/run.txt", "draft"); await put("/y.txt", "open"); return true; })()`);
    await a.ev(LAST); await a.ev(`(void boot("dev 6f", ${J(F)}), true)`); await a.until(`!!window.one`, 20000);
    await shut(a);
    a = await page(0, "first-6f"); await a.ev(OPEN); await boot(a, "dev 6f", F); await both(a, b);
    ok(J(await a.ev(`[chats.all, chats.open]`)) === J([[nameAt(1) + "/Agents/plot 7"], [nameAt(1) + "/y.txt", "/gone.txt"]]), "6: closed before a chat was told that its folder, and a file open beside it, are moved: both go on where they are", [await a.ev(`[chats.all, chats.open]`), Object.keys(await a.ev(`files()`))]);
    await shut(a);
    // (one of them open beside a chat, a save of it still on its way: none is moved, and that is said; they go once it's there)
    a = await fresh(0, "first-6h"); await a.ev(`(window.told = [], window.free = false, window.chats = { folders: () => [], moved() {}, moving(from) { const free = window.free; return Object.assign((to) => { window.told.push([from, to]); }, { held: Promise.resolve(free) }); } }, true)`);
    await a.ev(`put("/w.txt", "being saved")`); await a.ev(`(void boot("dev 6h", ${J(F)}), true)`); await a.until(`window.mf?.view.saving === "/w.txt"`, 20000).catch(() => {});
    const waits = await a.ev(`(async () => ({ view: [mf.view.state, mf.view.saving], at: !!(await ws.stat("/w.txt")), told }))()`);
    await a.ev(`(window.free = true, true)`); await both(a, b);
    const went = await a.ev(`(async () => ({ saving: mf.view.saving ?? null, at: !!(await ws.stat("/w.txt")), told: told.filter((x) => x[1]).map((x) => x[1]) }))()`);
    ok(J(waits.view) === J(["locked", "/w.txt"]) && waits.at && waits.told.every((x) => x[1] === null) && waits.told.length > 0 && went.saving === null && !went.at && went.told.length === 1 && went.told[0].endsWith("/w.txt"), "6: a file still being saved as they are to be moved: none goes till it's saved, and it's said", { waits, went });
    await shut(a);
    // (too large for Cloud)
    await as(0, G);
    a = await fresh(0, "first-6g"); await a.ev(`(async () => { await put("/s.txt", "s"); await ws.putFile("/huge.bin", new Uint8Array(64 * 1024 * 1024 + 1)); return true; })()`);
    await a.ev(`boot("dev 6g", ${J(G)})`); await a.until(`mf.view.tooLarge?.length === 1`, 30000).catch(() => {});
    ok(J(await a.ev(`[mf.view.brought ?? null, mf.view.tooLarge ?? null]`)) === J([{ n: 1 }, ["huge.bin"]]), "6: one too large for Cloud isn't said to be there", await a.ev(`mf.view`));
    await shut(a, b);
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally { await r?.close(); }
done();
