// ci: web-sync.10 order=51 chrome
// My files' deleted files that only Cloud still has (my-files.ts deletedElsewhere, putBack; files-history.ts showDeleted),
// against the real /api/cloud/v1 in Miniflare, in headless Chromiums of one account:
//   - a browser that never had them, or whose Trash was emptied, is told of them; one that has them in its own Trash
//     isn't told twice; a file moved, or made again since, isn't deleted;
//   - one put back is where it was, on every device, or beside what has its name now: never over it;
//   - nothing more is read once nobody is signed in;
//   - the Agents page: listed under the browser's own Trash, opened, restored.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-trash.mjs
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const A = "a9f1a9f1-0004-4a9f-8a9f-a9f1a9f1b004", J = JSON.stringify;
const { ok, done } = checks();
const GONE = `window.gone = async (text = true) => { const h = await mf.history(), out = []; for await (const d of mf.deletedElsewhere()) if (d) out.push({ ...d, ...(text ? { text: new TextDecoder().decode(await h.read(d)) } : {}) }); return out; };
  window.back = async (p) => { const d = (await gone(false)).find((x) => x.path === p); return d ? mf.putBack(d) : null; }; true`;
const names = (l) => l.map((d) => d.path).sort();
try {
  const r = await rig({ account: A, n: 3 });
  try {
    const start = async (i, name) => { const P = await r.tab(i); await P.ev(`boot(${J(name)})`); await P.until(`settled()`); await P.ev(GONE); return P; };
    const step = async (P, js) => { await P.ev(`(async () => { ${js} })()`); await P.ev(`mf.flush()`); await P.until(`settled()`); };
    const a = await start(0, "dev-a");
    await step(a, `await put("/a.txt", "gone from a"); await put("/dir/one.txt", "in a folder"); await put("/dir/two.txt", "in it too"); await put("/moved.txt", "moved, not gone"); await put("/again.txt", "first time"); await put("/kept.txt", "kept")`);
    await step(a, `await ws.remove("/a.txt")`);
    await step(a, `await ws.remove("/dir"); await ws.rename("/moved.txt", "/elsewhere.txt"); await ws.remove("/again.txt")`);
    await step(a, `await put("/again.txt", "made again")`);
    ok(J(await a.ev(`gone()`)) === "[]", "the browser they were deleted in: all in its own Trash, none told again", await a.ev(`gone()`));

    const b = await start(1, "dev-b");
    const l = await b.ev(`gone()`);
    ok(J(names(l)) === J(["a.txt", "dir/one.txt", "dir/two.txt"]) && l.find((d) => d.path === "a.txt").text === "gone from a" && l.every((d) => d.size === d.text.length && Date.now() - d.time < 120_000) && l.at(-1).path === "a.txt", "a browser that never had them: each, the last deleted first, with its last bytes; not the one moved, nor the one made again", l);

    // ---- a deletion that comes with a sync: in this browser's Trash too
    await b.until(`get("/kept.txt").then((t) => t === "kept")`);
    await step(a, `await ws.remove("/kept.txt")`);
    await b.until(`mf.flush().then(() => get("/kept.txt")).then((t) => t === null)`);
    ok(!names(await b.ev(`gone(false)`)).includes("kept.txt"), "deleted elsewhere while this browser had it: in its own Trash, not told twice");
    await b.ev(`ws.emptyTrash()`);
    ok(names(await b.ev(`gone(false)`)).includes("kept.txt"), "…its Trash emptied: Cloud still has it");
    // (the same name and size, other bytes: another file)
    await step(b, `await put("/s.txt", "aaaa")`);
    await step(b, `await ws.remove("/s.txt")`);
    await step(b, `await put("/s.txt", "bbbb")`);
    await step(b, `await ws.remove("/s.txt"); const t = await ws.list(m.TRASH); for (const e of t) if ((await get(e.path)) === "bbbb") await ws.emptyTrash([e.path])`);
    const s = (await b.ev(`gone()`)).find((d) => d.path === "s.txt");
    ok(s?.text === "bbbb" && (await b.ev(`ws.list(m.TRASH).then((l) => l.length)`)) === 1, "its Trash has another file of that name and size: told of the one it doesn't have", s);

    // (a file whose name another one was moved to since: told, with its own bytes. Deleted twice: each. One made again at its name: a
    //  version of what is there)
    await step(a, `await put("/n1.txt", "had the name"); await put("/n2.txt", "is moved there"); await put("/n3.txt", "the first"); await put("/n4.txt", "made, and made again")`);
    await step(a, `await ws.remove("/n1.txt"); await ws.remove("/n3.txt"); await ws.remove("/n4.txt")`);
    await step(a, `await ws.rename("/n2.txt", "/n1.txt"); await put("/n3.txt", "the second"); await put("/n4.txt", "again")`);
    await step(a, `await ws.remove("/n3.txt")`);
    const c0 = await start(2, "dev-c0"), n = (await c0.ev(`gone()`)).filter((d) => /^n\d/.test(d.path)).map((d) => `${d.path}=${d.text}`).sort();
    ok(J(n) === J(["n1.txt=had the name", "n3.txt=the first", "n3.txt=the second"]), "a file whose name another was moved to since is told; one deleted, made again and deleted: both; one that is there again: not", n);
    await c0.ev(`(mf.stop(), true)`); await c0.send("Page.navigate", { url: "about:blank" });

    // ---- a notebook: known by what is in it
    const nb = J({ cells: [{ cell_type: "code", execution_count: null, metadata: {}, outputs: [], source: ["x = 1"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1) + "\n";
    await step(b, `await mf.sync.files.write("n.ipynb", new TextEncoder().encode(${J(nb)}), null)`);
    await a.until(`mf.flush().then(() => get("/n.ipynb")).then((c) => c?.[0] === "x = 1")`);
    await step(b, `await ws.remove("/n.ipynb")`);
    await a.until(`mf.flush().then(() => get("/n.ipynb")).then((c) => c === null)`);
    ok(!names(await b.ev(`gone(false)`)).includes("n.ipynb") && !names(await a.ev(`gone(false)`)).includes("n.ipynb"), "a notebook deleted: in both browsers' Trash, told in neither");

    // (another notebook of that name, made and deleted within the same two minutes, that this browser's Trash hasn't)
    const nb2 = nb.replace("x = 1", "y = 2");
    await step(a, `await mf.sync.files.write("n.ipynb", new TextEncoder().encode(${J(nb2)}), null)`);
    await step(a, `await ws.remove("/n.ipynb"); for (const e of await ws.list(m.TRASH)) if ((await get(e.path))?.[0] === "y = 2") await ws.emptyTrash([e.path])`);
    const n2 = (await a.ev(`gone()`)).filter((d) => d.path === "n.ipynb");
    ok(n2.length === 1 && /y = 2/.test(n2[0].text), "another notebook of that name, deleted at nearly the same time: told of, as this browser's Trash has only the first", n2);

    // ---- put back
    const room = await b.ev(`(async () => { const was = ws.limits, d = (await gone(false)).find((x) => x.path === "dir/one.txt"); await ws.mkdir("/dir"); Object.assign(ws, { limits: { ...was, maxFolderEntries: 0 } }); try { return [await mf.putBack(d).then(() => "put back", (e) => e.message), await get("/dir/one.txt")]; } finally { Object.assign(ws, { limits: was }); } })()`);
    ok(/as many files as it can hold/.test(room[0]) && room[1] === null && names(await b.ev(`gone(false)`)).includes("dir/one.txt"), "no room for it in its folder: not put back, said, and still told of", room);
    ok((await b.ev(`back("dir/one.txt")`)) === "/dir/one.txt" && (await b.ev(`get("/dir/one.txt")`)) === "in a folder", "put back where it was, its folder made again");
    await b.ev(`mf.flush()`);
    await a.until(`mf.flush().then(() => get("/dir/one.txt")).then((t) => t === "in a folder")`);
    ok(!names(await b.ev(`gone(false)`)).includes("dir/one.txt"), "…on the other device too, and it is no longer among the deleted");
    const taken = await b.ev(`(async () => { const d = (await gone(false)).find((x) => x.path === "a.txt"); await put("/a.txt", "another a"); return [await mf.putBack(d), await get("/a.txt"), await get("/a (2).txt")]; })()`);
    ok(J(taken) === J(["/a (2).txt", "another a", "gone from a"]), "its name taken since: put beside it, neither lost", taken);
    // (taken at the last moment, after the names were read)
    const race = await b.ev(`(async () => { const d = (await gone(false)).find((x) => x.path === "dir/two.txt"), f = mf.sync.files, w = f.put; let n = 0; f.put = async (...x) => { if (!n++) await put("/dir/two.txt", "made just now"); return w.call(f, ...x); }; try { return [await mf.putBack(d), await get("/dir/two.txt"), await get("/dir/two (2).txt")]; } finally { f.put = w; } })()`);
    ok(J(race) === J(["/dir/two (2).txt", "made just now", "in it too"]), "…at the last moment too", race);
    await b.ev(`mf.flush()`);
    await b.until(`settled()`);
    const c = await start(2, "dev-c");
    ok(J(await c.ev(`Promise.all(["/a.txt", "/a (2).txt", "/dir/one.txt", "/dir/two.txt", "/dir/two (2).txt", "/again.txt", "/elsewhere.txt"].map(get))`)) === J(["another a", "gone from a", "in a folder", "made just now", "in it too", "made again", "moved, not gone"]), "a device that comes later has every file as it is");

    const out = await c.ev(`(async () => { const d = (await gone(false))[0]; await m.signedIn.setSignedInHere(null); const n = requests.length, say = (p) => p.then(() => "read", () => "refused"); return [!!d, await say(mf.putBack(d)), await say(mf.deletedElsewhere().next()), requests.length - n]; })()`);
    ok(J(out) === J([true, "refused", "refused", 0]), "nobody signed in any more: nothing told, nothing put back, nothing asked", out);
  } finally { await r.close(); }

  const p = await rig({ account: A, n: 1, built: true });
  try {
    const a = await p.tab(0), W = "window.__pageFiles.w";
    const saved = async () => { await new Promise((r) => setTimeout(r, 300)); await a.until(`(${PLACE}).line !== "saved"`, 3000).catch(() => {}); await a.until(`(${PLACE}).line === "saved"`, 20000); };
    const write = (p, t) => a.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(t)}))`);
    await write("/old.txt", "an old file\n"); await write("/new.txt", "a new file\n"); await saved();
    await a.ev(`${W}.remove("/old.txt")`); await saved();
    await a.ev(`${W}.emptyTrash()`);
    await a.ev(`${W}.remove("/new.txt")`); await saved();
    await a.until(`!!document.querySelector("#side-files-body .ft-trashrow")`, 10000);
    await a.ev(`document.querySelector("#side-files-body .ft-trashrow").click()`);
    const LISTS = `[...document.querySelectorAll(".ft-trash .ft-trash-list")].map((l) => [...l.querySelectorAll(".ft-trash-item:not(.ft-trash-head)")].map((x) => x.querySelector(".ft-trash-name").textContent + " " + x.querySelector(".ft-trash-size").textContent))`;
    await a.until(`(${LISTS})[1]?.length === 1 && document.querySelector(".ft-trash .ft-hist-line").textContent === ""`, 20000);
    const both = await a.ev(LISTS);
    ok(J(both) === J([["new.txt 11 B"], ["old.txt 12 B"]]) && (await a.ev(`document.querySelector(".ft-trash .ft-hist-head").textContent`)) === "Deleted, and only in Cloud", "the Agents page's Trash: this browser's, and under it what only Cloud has", both);
    await a.ev(`[...document.querySelectorAll(".ft-trash .ft-trash-list")][1].querySelectorAll(".ft-trash-acts button")[1].click()`);
    await a.until(`document.querySelector(".ft-trash .ft-trash-view-body")?.textContent === "an old file\\n"`, 8000);
    ok(true, "…Open: its text, read only");
    const RESTORE = `[...document.querySelectorAll(".ft-trash .ft-trash-list")][1].querySelectorAll(".ft-trash-acts button")[0].click()`;
    await a.ev(`(window.__limits = ${W}.limits, Object.assign(${W}, { limits: { ...window.__limits, maxFolderEntries: 0 } }), ${RESTORE})`);
    await a.until(`/^Not put back: /.test(document.querySelector("#toast").textContent)`, 5000).catch(() => {});
    ok(/^Not put back: .*as many files as it can hold/.test(await a.ev(`document.querySelector("#toast").textContent`)) && (await a.ev(LISTS))[1].length === 1, "…Restore with no room for it: says so, and it stays listed", await a.ev(`document.querySelector("#toast").textContent`));
    await a.ev(`(Object.assign(${W}, { limits: window.__limits }), true)`);
    await a.ev(RESTORE);
    await a.until(`${W}.read("/old.txt").then((r) => new TextDecoder().decode(r.content) === "an old file\\n", () => false)`, 10000);
    await a.until(`(${LISTS})[1].length === 0`, 5000);
    ok(/^Put back old\.txt/.test(await a.ev(`document.querySelector("#toast").textContent`)), "…Restore: where it was, and it says so");
  } finally { await p.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
}
done();
