// ci: web-sync.10 order=51 chrome
// A file of My files' earlier versions (cloud-history.ts, my-files.ts bringBack, files-history.ts), against the real
// /api/cloud/v1 in Miniflare, in headless Chromiums of one account:
//   - every version, newest first, with its size and its bytes, also those under the name the file had before; read with
//     nothing asked of the site but the volume's own objects;
//   - one brought back is a new version, on every device, and every other version stays; undone, as long as nobody changed
//     the file since, the moment after it was brought back too;
//   - a folder of many files renamed: the versions of each go on; files with the same bytes aren't taken for each other;
//   - never over a change Cloud doesn't have, nor over one made meanwhile; a notebook too;
//   - nothing more is read once another account, or nobody, is signed in;
//   - the Agents page: Earlier versions… in a file's menu, a version pressed, Bring back, Undo.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-versions.mjs
import { checks, PLACE, rig } from "./my-files-rig.mjs";
import { open } from "../../workspace/cloud-devices.mjs";

const A = "a9f1a9f1-0003-4a9f-8a9f-a9f1a9f1b003", J = JSON.stringify;
const { ok, done } = checks();
/** On the page: a file's versions, each with its text (`text`: false: not read). */
const LOOK = `window.look = async (p, text = true) => { const h = await mf.history(), out = []; for await (const v of h.versions(p)) if (v) out.push({ ...v, ...(text ? { text: new TextDecoder().decode(await h.read(v)) } : {}) }); return out; };
  window.back = (p, i) => look(p.slice(1), false).then((l) => mf.bringBack(p, l[i])).then((u) => { if (u === null) return "same"; window.undo = u; return "done"; }, (e) => "refused: " + e.message);
  window.sent = async (p, text) => { await put(p, text); await mf.flush(); return mf.sync.pending().then((x) => x.count === 0); }; true`;
try {
  const r = await rig({ account: A, n: 3 });
  try {
    const a = await r.tab(0), b = await r.tab(1);
    for (const [P, name] of [[a, "dev-a"], [b, "dev-b"]]) { await P.ev(`boot(${J(name)})`); await P.until(`settled()`); await P.ev(LOOK); }
    const sent = async (P, p, t) => { if (!(await P.ev(`sent(${J(p)}, ${J(t)})`))) throw new Error(`${p} not sent`); };
    const comes = (P, p, t) => P.until(`mf.flush().then(() => get(${J(p)})).then((t) => t === ${J(t)})`);
    for (const t of ["one", "two two", "three"]) await sent(a, "/f/a.txt", t);
    await sent(a, "/other.txt", "another file");
    await comes(b, "/f/a.txt", "three");
    let l = await b.ev(`(requests.length = 0, look("f/a.txt"))`);
    ok(J(l.map((v) => [v.text, v.size, v.path])) === J([["three", 5, "f/a.txt"], ["two two", 7, "f/a.txt"], ["one", 3, "f/a.txt"]]) && l[0].time > l[1].time && l[1].time > l[2].time && new Set(l.map((v) => v.snapshot)).size === 3, "another device lists a file's versions, newest first, each with its bytes", l);
    const asked = await b.ev(`requests.map((x) => x.replace(/volumes\\/[^/]+/, "volumes/V").replace(/[0-9a-f]{40,}/g, "ID"))`);
    ok(asked.length > 0 && asked.every((x) => /^GET \/api\/cloud\/v1\/(volumes\/V\/(head|keys|objects\/(config|(data|index|snapshots|keys)\/ID))|token)$/.test(x)), "…asking the site only for the volume's own objects", [...new Set(asked)]);

    await b.ev(`ws.rename("/f/a.txt", "/f/b.txt").then(() => mf.flush())`);
    await sent(b, "/f/b.txt", "four");
    l = await b.ev(`look("f/b.txt")`);
    ok(J(l.map((v) => [v.text, v.path])) === J([["four", "f/b.txt"], ["three", "f/a.txt"], ["two two", "f/a.txt"], ["one", "f/a.txt"]]), "renamed: its versions go on under the name it had, and the renaming is none of its own", l);

    // ---- brought back
    ok((await b.ev(`back("/f/b.txt", 3)`)) === "done" && (await b.ev(`get("/f/b.txt")`)) === "one", "the first version brought back, under the name it has now");
    await comes(a, "/f/b.txt", "one");
    l = await a.ev(`look("f/b.txt")`);
    ok(J(l.map((v) => v.text)) === J(["one", "four", "three", "two two", "one"]), "…a new version, on the other device too, and every other one stays", l);
    ok((await b.ev(`back("/f/b.txt", 0)`)) === "same", "the newest brought back: said to be the same, nothing written");
    await b.ev(`mf.flush()`);
    ok((await b.ev(`undo().then(() => get("/f/b.txt"))`)) === "four", "undone: as it was before");
    ok((await b.ev(`mf.flush().then(() => look("f/b.txt"))`)).length === 6, "…a version of its own");
    await b.ev(`back("/f/b.txt", 5)`);
    await sent(b, "/f/b.txt", "five");
    ok(/changed since/.test(await b.ev(`undo().then(() => "undone", (e) => e.message)`)) && (await b.ev(`get("/f/b.txt")`)) === "five", "changed since: not undone, and the change is there");

    // (…or in the moment after it was written, before anything here looked at it again)
    const wrote = (path, i, then) => `(async () => { const f = mf.sync.files, w = f.put; f.put = async (...x) => { const r = await w.call(f, ...x); f.put = w; ${then}; return r; }; try { return await back(${J(path)}, ${i}); } finally { f.put = w; } })()`;
    ok((await b.ev(wrote("/f/b.txt", 1, `await put("/f/b.txt", "typed in another tab")`))) === "done" && /changed since/.test(await b.ev(`undo().then(() => "undone", (e) => e.message)`)) && (await b.ev(`get("/f/b.txt")`)) === "typed in another tab", "changed the moment after it was brought back: not undone, and the change is there", await b.ev(`get("/f/b.txt")`));
    await sent(b, "/f/b.txt", "five");
    // (…or as what was written is looked at: its entry read, its bytes not yet)
    ok((await b.ev(wrote("/f/b.txt", 1, `const c = ws.contents; ws.contents = async function (e) { if (e.path === "/f/b.txt") { delete ws.contents; await put("/f/b.txt", "typed just then"); } return c.call(ws, e); }`))) === "done" && /changed since/.test(await b.ev(`undo().then(() => "undone", (e) => e.message)`)) && (await b.ev(`get("/f/b.txt")`)) === "typed just then", "changed as what was brought back is looked at: not undone, and the change is there", await b.ev(`get("/f/b.txt")`));
    await sent(b, "/f/b.txt", "five");

    // ---- never over what Cloud doesn't have
    r.origins[1].rewrite((url) => (/\/pushes$/.test(url) ? 503 : null));
    await b.ev(`put("/f/b.txt", "only here")`);
    const said = await b.ev(`back("/f/b.txt", 1)`);
    ok(/aren't in Cloud yet/.test(said) && (await b.ev(`get("/f/b.txt")`)) === "only here", "a change Cloud doesn't have: nothing brought back over it, and it says so", said);
    r.origins[1].rewrite(null);
    await b.ev(`mf.flush()`);
    await b.until(`settled()`);
    // (the person types while the version is on its way: after what's there was looked at, before it is written)
    await b.ev(`(mf.read.check = async () => {}, true)`);
    const race = await b.ev(`(async () => { const f = mf.sync.files, w = f.put; let n = 0; f.put = async (...x) => { if (!n++) await put("/f/b.txt", "typed meanwhile"); return w.call(f, ...x); }; try { return [await back("/f/b.txt", 1), n]; } finally { f.put = w; } })()`);
    l = await b.ev(`mf.flush().then(() => look("f/b.txt"))`);
    ok(race[0] === "done" && race[1] === 2 && l[0].text === "five" && l[1].text === "typed meanwhile" && l[2].text === "only here", "changed at the last moment: that change goes to Cloud first, and is one of its versions", [race, l.slice(0, 3)]);
    const has = `mf.read.files().then((f) => f.has("f/b.txt"))`, before = await b.ev(has);
    ok(before === false && (await b.ev(`(delete mf.read.check, mf.read.check().then(() => ${has}))`)), "…the one brought back is in Cloud for certain only once it is read back, as any change of the person's", before);

    // ---- a notebook, a document here and a file in the volume
    const nb = (s) => J({ cells: [{ cell_type: "code", execution_count: null, metadata: {}, outputs: [], source: [s] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1) + "\n";
    const cells = (P) => P.ev(`get("/n.ipynb")`);
    for (const s of ["x = 1", "x = 2"]) await a.ev(`mf.sync.files.sha("n.ipynb").then((s) => mf.sync.files.write("n.ipynb", new TextEncoder().encode(${J(nb(s))}), s)).then(() => mf.flush())`);
    await a.until(`settled()`);
    const nl = await a.ev(`look("n.ipynb")`), first = nl.length - 1;
    ok(J(await cells(a)) === J(["x = 2"]) && /x = 1/.test(nl[first].text), "a notebook's versions", nl.map((v) => v.size));
    ok((await a.ev(`back("/n.ipynb", ${first})`)) === "done" && J(await cells(a)) === J(["x = 1"]), "…one brought back");
    await a.ev(`mf.flush()`);
    await a.until(`settled()`);
    ok((await a.ev(`undo().then(() => "undone", (e) => e.message)`)) === "undone" && J(await cells(a)) === J(["x = 2"]), "…undone after it was sent");
    await a.ev(`mf.flush()`);
    await a.until(`settled()`);
    ok((await a.ev(wrote("/n.ipynb", (await a.ev(`look("n.ipynb", false)`)).length - 1, `const s = await f.sha("n.ipynb"); await w.call(f, "n.ipynb", new TextEncoder().encode(${J(nb("x = 3"))}), s)`))) === "done" && /changed since/.test(await a.ev(`undo().then(() => "undone", (e) => e.message)`)) && J(await cells(a)) === J(["x = 3"]), "…one changed the moment after it was brought back: not undone", await cells(a));
    await a.ev(`mf.flush()`);
    await a.until(`settled()`);
    await a.ev(`mf.sync.files.sha("n.ipynb").then((s) => mf.sync.files.write("n.ipynb", new TextEncoder().encode(${J(nb("x = 2"))}), s)).then(() => mf.flush())`);
    await a.until(`settled()`);

    // ---- deleted, and another made under its name: one list; a file that never was: none
    await a.ev(`ws.remove("/other.txt").then(() => mf.flush())`);
    await sent(a, "/other.txt", "made again");
    l = await a.ev(`look("other.txt")`);
    ok(J(l.map((v) => v.text)) === J(["made again", "another file"]) && (await a.ev(`look("never.txt")`)).length === 0, "deleted and made again: the versions from before too", l);

    // (gone and made in one change, of one size: taken for the same file only by its bytes)
    await sent(a, "/m1.txt", "aaaa");
    await a.ev(`ws.remove("/m1.txt").then(() => sent("/m2.txt", "bbbb"))`);
    l = await a.ev(`look("m2.txt")`);
    ok(J(l.map((v) => v.text)) === J(["bbbb"]) && (await a.ev(`look("m1.txt")`))[0]?.snapshot !== l[0].snapshot, "another file made in the change that deleted one of its size: not taken for it", l);

    // ---- a folder of many files given another name in one change: each has its versions, none is among the deleted
    const many = Array.from({ length: 45 }, (_, i) => `f${String(i).padStart(2, "0")}.txt`);
    for (const v of ["v1", "v2"]) await b.ev(`(async () => { for (const n of ${J(many)}) await put("/many/" + n, n + " ${v}"); await mf.flush(); })()`);
    await b.until(`settled()`);
    await b.ev(`ws.rename("/many", "/more").then(() => mf.flush())`);
    await b.until(`settled()`);
    const of = await b.ev(`(async () => { const h = await mf.history(), out = {}; for (const n of ${J(many)}) out[n] = (await look("more/" + n)).map((v) => v.text); const gone = []; for await (const d of h.deleted()) if (d) gone.push(d.path); return { out, gone }; })()`);
    ok(many.every((n) => J(of.out[n]) === J([`${n} v2`, `${n} v1`])) && !of.gone.some((p) => p.startsWith("many/")), "a folder of 45 files renamed: every one of them has its versions, and none is taken for deleted", { less: many.filter((n) => of.out[n].length !== 2), gone: of.gone });

    // ---- files with the same bytes given other names in one change: told apart by the names that go on, or not at all
    for (const v of ["one", ""]) await b.ev(`(async () => { for (const n of ["a", "b"]) await put("/same/" + n + ".txt", ${v ? `n + " ${v}"` : `"the same"`}); await mf.flush(); })()`);
    await b.ev(`ws.rename("/same", "/alike").then(() => mf.flush())`);
    const texts = (p) => b.ev(`look(${J(p)}).then((l) => l.map((v) => v.text).join())`), apart = [await texts("alike/a.txt"), await texts("alike/b.txt")];
    ok(J(apart) === J(["the same,a one", "the same,b one"]), "two files with the same bytes, in a folder renamed: each has its own versions", apart);
    // (in one change: no sync of its own begins between the two, and one under way is waited for)
    await b.ev(`(async () => { const s = mf.sync, go = s.sync; s.sync = async () => {}; try { await go.call(s); await ws.rename("/alike/a.txt", "/alike/c.txt"); await ws.rename("/alike/b.txt", "/alike/d.txt"); } finally { delete s.sync; } await mf.flush(); })()`);
    const two = { of: [], gone: await b.ev(`(async () => { const h = await mf.history(), out = []; for await (const d of h.deleted()) if (d) out.push(d.path); return out.filter((p) => /^(same|alike)/.test(p)).sort(); })()`) };
    for (const n of ["c", "d", "a", "b"]) two.of.push(await texts(`alike/${n}.txt`));
    ok(J(two) === J({ of: ["the same", "the same", "the same,a one", "the same,b one"], gone: ["alike/a.txt", "alike/b.txt"] }), "two such files renamed: neither is taken for the other, and the earlier versions of both are there, under the names they had", two);

    // ---- both devices wrote on while both looked back: a third has it all, with a file of its own from before
    const c = await r.tab(2);
    await c.ev(`m.Workspace.open({ name: "mf-ws", mainName: "mf-main" }).then((w) => { window.ws = w; return put("/m1.txt", "from before"); })`);
    await c.ev(`boot("dev-c")`);
    await c.until(`settled()`);
    ok((await c.ev(`get("/f/b.txt")`)) === "five" && (await c.ev(`get("/other.txt")`)) === "made again" && J(await cells(c)) === J(["x = 2"]), "a device that comes later has every file as it is");

    await c.ev(LOOK);
    const own = await c.ev(`back("/m1.txt", 0)`);
    ok(/isn't in My files yet/.test(own) && (await c.ev(`get("/m1.txt")`)) === "from before", "a file of this browser's that isn't in My files: nothing is brought back over it", own);

    // ---- another account was signed in here for a while, and all of this one's changes are in Cloud since: that is noted, and
    // the earlier versions are there as before, looked at first after it or already before it
    await b.ev(`m.signedIn.setSignedInHere("a9f1a9f1-0004-4a9f-8a9f-a9f1a9f1b004").then(() => m.signedIn.setSignedInHere(${J(A)})).then(() => true)`);
    await open(b, r.origins[1].origin + "/");
    await b.ev(`boot("dev-b")`);
    await b.until(`settled()`);
    await b.ev(LOOK);
    await sent(b, "/other.txt", "after another account");
    const noted = `m.readPast(ws, mf.sync.vid).then((p) => p.length > 0)`;
    await b.until(noted, 20000).catch(() => {});
    const after = [await b.ev(noted)];
    for (const text of ["", " again"]) {
      if (text) await sent(b, "/other.txt", "after another account again");
      after.push(await b.ev(`look("other.txt").then((l) => l.map((v) => v.text).join(), (e) => String(e))`));
    }
    ok(J(after) === J([true, "after another account,made again,another file", "after another account again,after another account,made again,another file"]), "another account was signed in here, and what this one changed is all in Cloud since: its files' earlier versions open", after);

    // ---- signed out: nothing more
    const h = await a.ev(`(async () => { window.h = await mf.history(); window.v0 = (await look("other.txt", false))[1]; await m.signedIn.setSignedInHere(null); const n = requests.length; const say = (p) => p.then(() => "read", () => "refused"); return [await say(h.read(v0)), await say(h.versions("f/b.txt").next()), await say(mf.history()), requests.length - n]; })()`);
    ok(J(h) === J(["refused", "refused", "refused", 0]), "nobody signed in any more: nothing read, not even what was kept, and nothing asked", h);
  } finally { await r.close(); }

  const p = await rig({ account: A, n: 1, built: true });
  try {
    const a = await p.tab(0), W = "window.__pageFiles.w";
    const saved = `(${PLACE}).line === "saved"`;
    const put = async (path, text) => { await a.ev(`${W}.putFile(${J(path)}, new TextEncoder().encode(${J(text)}))`); await new Promise((r) => setTimeout(r, 300)); await a.until(`(${PLACE}).line !== "saved"`, 3000).catch(() => {}); await a.until(saved, 20000); };
    for (const t of ["the first words\n", "other words\n", "the last words\n"]) await put("/words.txt", t);
    const ROW = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === "words.txt")`;
    await a.until(`!!(${ROW})`, 10000);
    const menu = `(() => { const x = ${ROW}, b = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return [...document.querySelectorAll(".ft-menu button")].map((b) => b.textContent); })()`;
    const pick = `[...document.querySelectorAll(".ft-menu button")].find((b) => b.textContent.startsWith("Earlier versions")).click()`;
    ok((await a.ev(menu)).some((t) => t.startsWith("Earlier versions…")), "the Agents page: Earlier versions… in a file's menu");
    await a.ev(pick);
    await a.until(`/That's all of them/.test(document.querySelector(".ft-hist .ft-hist-line")?.textContent ?? "")`, 20000);
    const CLOUD = ".ft-hist .ft-trash-list:not(.ft-hist-here)", seen = `[...document.querySelectorAll("${CLOUD} .ft-hist-item")].filter((x) => x.getClientRects().length).map((x) => [x.querySelector(".ft-trash-size").textContent, x.querySelector(".ft-hist-now").textContent])`, body = `document.querySelector(".ft-hist .ft-trash-view-body")?.textContent`, back1 = `document.querySelector(".ft-hist .ft-trash-view .primary")`;
    const first3 = await a.ev(seen), moreSays = await a.ev(`document.querySelector("${CLOUD} .ft-hist-more")?.textContent`);
    ok(J(first3) === J([["15 B", "Newest"]]) && moreSays === "2 more just before", "…of those saved within minutes the last is shown, the others behind \"more\"", { first3, moreSays });
    await a.ev(`document.querySelector("${CLOUD} .ft-hist-more").click()`);
    const shown = await a.ev(seen);
    ok(J(shown) === J([["15 B", "Newest"], ["12 B", ""], ["16 B", ""]]) && !(await a.ev(`!!document.querySelector("${CLOUD} .ft-hist-more")`)), "…pressed: each version with its size", shown);
    ok(!(await a.ev(`[...document.querySelectorAll(".ft-hist button")].some((b) => /^Bring back/.test(b.textContent))`)), "…no Bring back before a version is looked at");
    const item = (i) => `[...document.querySelectorAll(".ft-hist .ft-hist-item[data-snapshot]")][${i}].click()`;
    await a.ev(item(0));
    await a.until(`${body} === "the last words\\n"`, 8000).catch(() => {});
    ok((await a.ev(body)) === "the last words\n" && !(await a.ev(`!!${back1}`)), "…the newest pressed: its text, and nothing to bring back", await a.ev(body));
    await a.ev(item(2));
    await a.until(`${body} === "the first words\\n"`, 8000);
    ok(await a.ev(`!!${back1} && document.querySelector(".ft-hist .ft-trash-view").previousElementSibling.dataset.snapshot === [...document.querySelectorAll(".ft-hist .ft-hist-item[data-snapshot]")][2].dataset.snapshot && document.querySelectorAll('.ft-hist [aria-expanded="true"]').length === 1`), "…another pressed: its text under it, with Bring back");
    const marks = await a.ev(`(() => { const its = [...document.querySelectorAll(".ft-hist .ft-hist-item")].filter((x) => x.getClientRects().length), open = document.querySelector('.ft-hist [aria-expanded="true"]'), bg = (x) => getComputedStyle(x).backgroundColor; return { said: open.querySelector(".ft-trash-name").textContent, back: ${back1}.textContent, focus: document.activeElement === open, alone: its.filter((x) => bg(x) === bg(open)).length === 1, times: its.map((x) => x.querySelector(".ft-trash-name").textContent) }; })()`);
    const plain = (t) => t.replace(/\u202f/g, " ");
    ok(marks.focus && marks.alone && /^Today, \d/.test(marks.said) && marks.back === "Bring back " + marks.said.replace("Today, ", "") && marks.times.every((t) => /^Today, \d+:\d\d(:\d\d)? [AP]M$/.test(plain(t))) && new Set(marks.times.slice(-3)).size === 3, "…it alone is marked, Bring back says which it is, and those of one minute have their seconds", marks);
    if (process.env.SHOT) { const { data } = await a.send("Page.captureScreenshot", { format: "webp", quality: 70 }); console.log("SHOT1 " + data); }
    await a.ev(item(2));
    ok(await a.ev(`document.querySelector(".ft-hist .ft-trash-view").hidden`), "…pressed again: put away");
    await a.ev(item(2));
    await a.until(`!document.querySelector(".ft-hist .ft-trash-view").hidden && !!${back1}`, 8000);
    await a.ev(`${back1}.click()`);
    const text = `${W}.read("/words.txt").then((r) => new TextDecoder().decode(r.content))`;
    await a.until(`!document.querySelector(".ft-hist")`, 10000);
    ok((await a.ev(text)) === "the first words\n" && /^words\.txt is as it was on /.test(await a.ev(`document.querySelector("#toast").textContent`)), "…Bring back: the file is that version, and it says so", await a.ev(`document.querySelector("#toast").textContent`));
    await a.ev(`[...document.querySelectorAll("#toast button")].find((b) => b.textContent === "Undo").click()`);
    await a.until(`${text}.then((t) => t === "the last words\\n")`, 10000);
    ok(true, "…Undo: as it was before");

    // ---- what this browser kept as the file was written over here, which Cloud never had: there too, and with no network
    const net = (offline) => a.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await a.send("Network.enable", {}); await net(true);
    for (const t of ["typed while offline\n", "and over it\n"]) await a.ev(`${W}.putFile("/words.txt", new TextEncoder().encode(${J(t)})).then(() => true)`);
    const here = (i) => `[...document.querySelectorAll(".ft-hist .ft-hist-item[data-kept]")][${i}]`, rows = `[...document.querySelectorAll(".ft-hist .ft-hist-item[data-kept]")].map((x) => x.querySelector(".ft-trash-size").textContent)`;
    await a.ev(menu); await a.ev(pick);
    await a.until(`!!${here(0)}`, 20000).catch(() => {});
    const kept = await a.ev(rows), heads = await a.ev(`[...document.querySelectorAll(".ft-hist h3")].map((x) => x.textContent)`);
    ok(kept[0] === "20 B" && kept.length > 1 && heads[0] === "In this browser" && heads[1] === "In Cloud", "Earlier versions… offline: what was written over here is listed, in this browser, the newest first", { kept, heads });
    await a.until(`/offline/.test(document.querySelector(".ft-hist-line").textContent)`, 5000).catch(() => {});
    const line = await a.ev(`document.querySelector(".ft-hist-line").textContent`);
    ok(line === "This browser is offline. The versions in Cloud can't be shown now.", "…and that those in Cloud can't be shown", line);
    await a.ev(`${here(0)}.click()`);
    await a.until(`document.querySelector(".ft-hist .ft-trash-view-body")?.textContent === "typed while offline\n"`, 8000).catch(() => {});
    if (process.env.SHOT) { const { data } = await a.send("Page.captureScreenshot", { format: "webp", quality: 60 }); console.log("SHOT2 " + data); }
    ok((await a.ev(`document.querySelector(".ft-hist .ft-trash-view-body")?.textContent ?? ""`)) === "typed while offline\n", "…pressed: its text");
    await a.ev(`${back1}.click()`);
    await a.until(`!document.querySelector(".ft-hist")`, 10000).catch(() => {});
    const back = await a.ev(text);
    await a.ev(`[...document.querySelectorAll("#toast button")].find((b) => b.textContent === "Undo").click()`);
    await a.until(`${text}.then((t) => t === "and over it\\n")`, 10000).catch(() => {});
    ok(back === "typed while offline\n" && (await a.ev(text)) === "and over it\n", "…Bring back, and Undo", { back, now: await a.ev(text) });
    // (another tab keeps a version of the file as this one is brought back: Undo is what was there, not that)
    await a.ev(`(() => { const w = ${W}, was = w.restoreVersion; w.restoreVersion = async function (...x) { delete w.restoreVersion; const now = await was.apply(w, x); await w.keepVersion(now, new TextEncoder().encode("a draft of another tab\\n")); return now; }; return 1; })()`);
    await a.ev(menu); await a.ev(pick);
    const its = `[...document.querySelectorAll(".ft-hist .ft-hist-item[data-kept]")].filter((x) => x.querySelector(".ft-trash-size").textContent === "20 B")[0]`;
    await a.until(`!!${its}`, 20000); await a.ev(`${its}.click()`);
    await a.until(`!!${back1}`, 8000); await a.ev(`${back1}.click()`);
    await a.until(`!document.querySelector(".ft-hist")`, 10000).catch(() => {});
    const beside = await a.ev(text), drafts = await a.ev(`${W}.history("/words.txt").then((l) => l.at(-1).size)`);
    await a.ev(`[...document.querySelectorAll("#toast button")].find((b) => b.textContent === "Undo").click()`);
    await a.until(`${text}.then((t) => t !== "typed while offline\\n")`, 10000).catch(() => {});
    ok(beside === "typed while offline\n" && drafts === 23 && (await a.ev(text)) === "and over it\n", "…a version kept by another tab meanwhile: Undo is what the file had", { beside, drafts, now: await a.ev(text) });
    // (one pressed, another, and the first again: its first read, answered last and with an error, changes nothing)
    await a.ev(menu); await a.ev(pick);
    await a.until(`!!${here(1)}`, 20000);
    await a.ev(`(() => { const w = ${W}, was = w.versionById; let n = 0; window.lateRead = new Promise((done) => { w.versionById = async function (...x) { if (n++) return was.apply(w, x); await new Promise((r) => { window.letRead = r; }); setTimeout(done, 50); throw new Error("too late"); }; }); window.readAgain = () => { delete w.versionById; }; return 1; })()`);
    for (const i of [0, 1, 0]) await a.ev(`(${here(i)}.click(), 1)`);
    await a.until(`!document.querySelector(".ft-hist .ft-trash-view").hidden && ${here(0)}.getAttribute("aria-expanded") === "true"`, 8000).catch(() => {});
    await a.ev(`(window.letRead(), window.lateRead.then(() => 1))`);
    const stays = await a.ev(`({ open: ${here(0)}.getAttribute("aria-expanded") === "true" && !document.querySelector(".ft-hist .ft-trash-view").hidden, said: /too late/.test(document.querySelector("#toast")?.textContent ?? "") })`);
    ok(stays.open && !stays.said, "…one pressed, another, and it again: its first read, failing late, leaves it open", stays);
    await a.ev(`(window.readAgain(), [...document.querySelectorAll(".ft-hist .row button")].find((b) => b.textContent === "Close").click(), 1)`);
    await net(false);
  } finally { await p.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
}
done();
