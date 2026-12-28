// ci: web-sync.12 order=147 chrome
// What a page keeps for the next one, outside the files themselves (a board's pending copy, the LaTeX editor's draft, the
// text of a file open beside a chat, TimeTravel's versions, what is made while the files are closed), once this browser's
// files are one account's My files and another account has been signed in: none of it comes into those files, nor from
// there to the account's other browser; what the files' own account had typed before does. The built pages (web/dist) on
// two devices against the real Cloud in Miniflare, as test-agents-my-files.mjs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-left-open.mjs
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const DIST = process.env.DIST ?? join(dirname(fileURLToPath(import.meta.url)), "../..", "dist");
const A = "f5f1f5f1-0001-4f5f-8f5f-f5f1f5f1f501", B = "f5f1f5f1-0002-4f5f-8f5f-f5f1f5f1f502";
const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), hashOf = (a) => createHash("sha256").update("sagebrush-account\n" + a).digest("hex");
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""));
  if (!c) failures++;
};
const quiet = (p) => p.catch(() => null);
const h = await startCloud({ accounts: [A, B], cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
const devices = [], origins = [];
const COUNT = "sagebrush-signed-in-count", OTHER = /another account was signed in here/;
try {
  for (let i = 0; i < 2; i++) { origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(A), files: DIST })); devices.push(await device()); }
  const tab = async (i, path, ready = "true") => {
    const P = await devices[i].tab();
    devices[i].handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {}); });
    await P.send("Page.enable");
    await go(P, i, path, ready);
    return P;
  };
  const go = async (P, i, path, ready = "true") => {
    await P.ev(`(window.before = true)`).catch(() => {});
    await P.send("Page.navigate", { url: origins[i].origin + path });
    await P.until(`!window.before && document.readyState === "complete" && !!(${ready})`, 40000);
  };
  const AGENTS = "/agents/?ui=next&chat&speed=20", W = `window.__pageFiles.w`, OPEN = `window.__pageFiles?.w`;
  const DLG = `document.querySelector("dialog.mfk[open]")`;
  const press = async (P, label) => { await P.until(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((b) => b.textContent === ${J(label)})`, 30000); await P.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}).click(), true)`); };
  const a = await tab(0, AGENTS, OPEN);
  // (its account has no My files yet: made, with its recovery sheet)
  const end = await a.until(`${DLG}?.querySelector("pre")`, 40000).then(() => a.ev(`${DLG}.querySelector("pre").textContent.slice(-4)`));
  await press(a, "I saved it"); await a.until(`!!${DLG}?.querySelector("input")`, 20000);
  await a.ev(`(${DLG}.querySelector("input").value = ${J(end)}, true)`); await press(a, "Go on");
  const b = await tab(1, AGENTS, OPEN);
  await press(a, "Show code");
  const digits = await b.until(`!!${DLG}?.querySelector(".mfk-digits")`, 40000).then(() => b.ev(`${DLG}.querySelector(".mfk-digits").textContent`));
  await a.until(`!!${DLG}?.querySelector("input")`, 30000);
  await a.ev(`(${DLG}.querySelector("input").value = ${J(digits)}, true)`); await press(a, "Go on");
  await a.until(`/click "They match"/.test(${DLG}?.innerText ?? "")`, 30000);
  await press(b, "They match"); await press(a, "Done");
  await a.until(`localStorage.getItem("sagebrush-myfiles-bound") === ${J(hashOf(A))}`, 40000);
  const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => (r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : JSON.stringify(r.content)), () => null)`);
  const all = (P) => P.ev(`(async () => { const w = ${W}, out = {}; for (const e of await w.list("/", { recursive: true })) if (e.kind !== "folder") out[e.path] = await w.read(e.path).then((r) => (r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : JSON.stringify(r.content)), (x) => String(x)); return out; })()`);
  // (`word` in no file of either browser, once a file made after it has come over)
  let mark = 0;
  const nowhere = async (word) => {
    const m = `/mark-${++mark}.txt`;
    await put(a, m, "here"); await b.until(`${W}.read(${J(m)}).then(() => true, () => false)`, 40000);
    return [await all(a), await all(b)].flatMap((o, i) => Object.entries(o).filter(([, v]) => v.includes(word)).map(([p]) => "ab"[i] + p));
  };
  const other = (P) => P.ev(`(localStorage.setItem(${J(COUNT)}, (Date.now() + 1000) + " ${hashOf(B)} 1"), true)`);
  // (…and the first page, which had the files open too, loaded again)
  const reload = async () => { await a.send("Page.reload"); await sleep(500); await a.until(`document.readyState === "complete" && !!${OPEN}`, 40000); };
  const back = (P) => P.ev(`(localStorage.setItem(${J(COUNT)}, (Date.now() + 5000) + " ${hashOf(A)} 2"), true)`).then(reload);
  // (what of `word` is kept outside the files)
  const kept = (P, word) => P.ev(`(async () => { const out = [localStorage, sessionStorage].flatMap((s) => Object.keys(s).filter((k) => (s.getItem(k) ?? "").includes(${J(word)}))); for (const { name } of await indexedDB.databases()) { if (!/history/.test(name)) continue; const d = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); }); for (const s of d.objectStoreNames) if (JSON.stringify(await new Promise((r) => { const q = d.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); })).includes(${J(word)})) out.push(name); d.close(); } return out; })()`);
  // (its saves wait: the files' lock is held by another page)
  const hold = async () => { await a.ev(`(window.letGo = null, void ${W}.locked(() => new Promise((r) => (window.letGo = r))), true)`); await a.until(`!!window.letGo`); return () => a.ev(`(window.letGo(), true)`); };

  // ---- a board
  {
    const ref = await a.ev(`${W}.create("/b.board.json", { content: { title: "b", nodes: [{ id: "n0", type: "text", x: 0, y: 0, w: 200, h: 80, text: "board as was" }], edges: [] } }).then((e) => e.ref)`);
    const at = "/board/?doc=local:" + ref, ready = `!!window.sagebrush?.board && /board as|OWN|BEES/.test(document.body.innerText)`;
    const type = (P, t) => P.ev(`window.sagebrush.board.edit((d) => { d.nodes[0].text = ${J(t)}; }).then(() => true, (e) => String(e))`);
    const P = await tab(0, at, ready);
    await sleep(500);
    const letGo = await hold();
    await type(P, "OWN board");
    await sleep(300);
    await other(P);
    await type(P, "BEES board");
    const says = !!(await quiet(P.until(`${OTHER}.test(document.body.innerText)`, 6000)));
    await letGo(); await sleep(500);
    const k = await kept(P, "BEES");
    ok(says && k.length === 0, "board: typed in once another account has been in: it says so, and nothing of it is kept, no version either", { says, k });
    await back(P); await go(P, 0, at, ready); await sleep(1500);
    const shows = await P.ev(`document.body.innerText.includes("OWN board")`), at2 = await nowhere("BEES");
    ok(shows && at2.length === 0 && (await get(a, "/b.board.json")).includes("OWN board"), "board: loaded again as the files' own account: none of that in its files, nor in its other browser; what it had typed before, still being saved then, is", { shows, at2, now: await get(a, "/b.board.json") });
    await P.send("Page.close").catch(() => {});
  }
  // ---- a .tex
  {
    await put(a, "/t.tex", "\\documentclass{article}\\begin{document}as was\\end{document}");
    const fid = await a.ev(`${W}.stat("/t.tex").then((e) => e.fid)`), at = "/?latex=1&tex=" + fid, TA = `document.querySelector(".tex-page textarea")`, ready = `${TA} && /documentclass/.test(${TA}.value)`;
    const type = (P, t) => P.ev(`(${TA}.focus(), ${TA}.value = ${TA}.value.replace(/as was|OWN tex/, ${J(t)}), ${TA}.dispatchEvent(new InputEvent("input", { bubbles: true })), true)`);
    const P = await tab(0, at, ready);
    await sleep(500);
    await type(P, "OWN tex");
    await other(P);
    await type(P, "BEES tex");
    const says = !!(await quiet(P.until(`${OTHER}.test(document.body.innerText)`, 6000)));
    await sleep(1200);
    const k = await kept(P, "BEES"), own = await kept(P, "OWN tex"), file = await get(a, "/t.tex");
    ok(says && k.length === 0 && own.length > 0 && file.includes("as was"), "LaTeX: typed in once another account has been in: it says so, no draft of it is kept, and the one from before stays", { says, k, own, file });
    await back(P); await go(P, 0, at, ready);
    await quiet(a.until(`${W}.read("/t.tex").then((r) => new TextDecoder().decode(r.content).includes("OWN tex"))`, 10000));
    const at2 = await nowhere("BEES");
    ok((await get(a, "/t.tex")).includes("OWN tex") && at2.length === 0, "LaTeX: loaded again as the files' own account: its own draft is in the file, and none of the other text anywhere", { at2, now: await get(a, "/t.tex") });
    await P.send("Page.close").catch(() => {});
  }
  // ---- a file of no editor of its own, open beside a chat (its unsaved text is kept in the tab)
  {
    await put(a, "/open.xyz", "as was");
    const ROW = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.querySelector('.ft-name')?.textContent === "open.xyz")`, TA = `document.querySelector('#artifacts textarea.code-edit')`;
    const P = await tab(0, AGENTS, OPEN);
    await P.send("Page.bringToFront");
    await P.until(`!!${ROW}`, 20000); await P.ev(`(${ROW}.click(), true)`);
    const EDIT = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((t) => !t.hidden && t.offsetParent !== null)`;
    await P.until(`!!${EDIT} && [...document.querySelectorAll('#artifacts .place-head')].some((x) => x.offsetParent !== null && x.textContent.startsWith("open.xyz"))`, 20000);
    await P.until(`[...document.querySelectorAll("#artifacts .saved")].some((x) => x.offsetParent !== null && x.textContent === "Saved")`, 20000);
    // (a click while it still opens may do nothing)
    for (let i = 0; i < 20 && !(await P.ev(`!!${TA}`)); i++) { await P.ev(`(${EDIT} && ${EDIT}.textContent !== "View" && ${EDIT}.click(), true)`); await sleep(500); }
    const type = (t) => P.ev(`(${TA}.value = ${J(t)}, ${TA}.dispatchEvent(new Event("input")), true)`);
    await type("OWN text");
    await other(P);
    await type("OWN text, BEES");
    const says = !!(await quiet(P.until(`${OTHER}.test(document.querySelector("#artifacts").innerText + (document.querySelector("#toast")?.innerText ?? ""))`, 10000)));
    const k = await kept(P, "BEES"), own = await kept(P, "OWN text");
    ok(says && k.length === 0 && own.length > 0 && (await get(a, "/open.xyz")) === "as was", "Agents: a file typed in once another account has been in: it says so, nothing of it is kept, and what was before stays", { says, k, own });
    await back(P); await go(P, 0, AGENTS, OPEN);
    await quiet(a.until(`${W}.read("/open.xyz").then((r) => new TextDecoder().decode(r.content) === "OWN text")`, 15000));
    const at2 = await nowhere("BEES");
    ok((await get(a, "/open.xyz")) === "OWN text" && at2.length === 0, "Agents: loaded again as the files' own account: its own text is back and saved, and none of the other", { at2, now: await get(a, "/open.xyz") });
    await P.send("Page.close").catch(() => {});
  }
  // ---- a notebook open beside a chat
  {
    const ROW = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.querySelector('.ft-name')?.textContent === "n.ipynb")`, T = `[...document.querySelectorAll("#artifacts .cell textarea")].find((t) => /6 \\* 7|OWN|BEES/.test(t.value))`;
    await a.ev(`${W}.create("/n.ipynb", { content: { cells: [{ id: "c1", type: "code", code: "6 * 7", outputs: [] }] } }).then(() => true)`);
    const P = await tab(0, AGENTS, OPEN);
    await P.send("Page.bringToFront");
    await P.until(`!!${ROW}`, 20000); await P.ev(`(${ROW}.click(), true)`); await P.until(`!!${T}`, 30000); await sleep(1500);
    const type = (t) => P.ev(`(() => { const t = ${T}; t.focus(); t.value = ${J(t)}; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    await type("OWN = 1");
    await a.until(`${W}.read("/n.ipynb").then((r) => JSON.stringify(r.content).includes("OWN = 1"))`, 15000);
    await other(P);
    await type("BEES = 1");
    const says = !!(await quiet(P.until(`${OTHER}.test(document.body.innerText)`, 15000)));
    await sleep(2000);
    const k = await kept(P, "BEES = 1"), now = await get(a, "/n.ipynb");
    ok(says && k.length === 0 && now.includes("OWN = 1") && !now.includes("BEES"), "Agents: a notebook typed in once another account has been in: it says so, nothing of it is saved, no version either", { says, k, now });
    await back(P); await P.send("Page.close").catch(() => {});
  }
  // ---- a new board on a page that couldn't open the files in time (it is kept beside them, and brought in by the next page)
  {
    const letGo = await hold(), P = await tab(0, "/board/?new=python", `!!window.sagebrush?.board`);
    const type = (t) => P.ev(`window.sagebrush.board.edit((d) => { d.title = ${J(t)}; d.nodes = [{ id: "z", type: "text", x: 0, y: 0, w: 200, h: 80, text: ${J(t)} }]; }).then(() => true, (e) => String(e))`);
    await type("OWNLATE board"); await sleep(500);
    const own = (await kept(P, "OWNLATE")).filter((k) => /^sagebrush-board:/.test(k)).length;
    await letGo(); await other(P); await P.ev(`(localStorage.setItem(${J(COUNT)}, (Date.now() + 2000) + " ${hashOf(A)} 2"), true)`);
    await type("BEESLATE board");
    const says = !!(await quiet(P.until(`${OTHER}.test(document.body.innerText)`, 6000)));
    await sleep(500);
    const k = await kept(P, "BEESLATE");
    await back(P); await go(P, 0, "/board/", `!!window.sagebrush?.board`); await sleep(1500);
    const at2 = await nowhere("BEESLATE"), mine = Object.values(await all(a)).filter((v) => v.includes("OWNLATE")).length;
    ok(own === 1 && says && k.length === 0 && at2.length === 0 && mine === 1, "board: made on a page that couldn't open the files, and typed in once another account has been in: it says so, none of that is kept, and what was before is in the files", { own, says, k, at2, mine });
    await P.send("Page.close").catch(() => {});
  }
  // ---- pages opened while another account is signed in (the files are closed then)
  {
    const EX = "/board/", ready = `!!window.sagebrush?.board`;
    const P = await tab(0, EX, ready);
    // (its own edit first, kept, and a version)
    const change = (t) => P.ev(`window.sagebrush.board.edit((d) => { (d.nodes.find((n) => typeof n.text === "string") ?? d.nodes[0]).text = ${J(t)}; }).then(() => true, (e) => String(e))`);
    const versions = () => P.ev(`(async () => { const d = await new Promise((r) => { const q = indexedDB.open("sagebrush-board-history"); q.onsuccess = () => r(q.result); }); const n = await new Promise((r) => { const q = d.transaction("history").objectStore("history").getAllKeys(); q.onsuccess = () => r(q.result.filter((k) => /examples/.test(String(k[0]))).length); }); d.close(); return n; })()`);
    // (as the board has them: each version's texts; and as TimeTravel's bar says, once it is opened)
    const listed = () => P.ev(`(async () => { const b = window.sagebrush.board, out = []; for (const v of await b.versions()) out.push(JSON.stringify(await b.version(v.index))); return out.map((x) => ["OWN example 2", "OWN example", "BEES"].find((t) => x.includes(t)) ?? ""); })()`);
    const ttOpen = () => P.ev(`(async () => { document.querySelector('[data-sbb="timetravel"]').onclick(); for (let i = 0; i < 100 && document.querySelector('[data-sbb="tt"]').hidden; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 500)); const s = document.querySelector('[data-sbb="ttwhen"]').textContent.split(" ·")[0]; document.querySelector('[data-sbb="ttclose"]').onclick(); return s; })()`);
    const mine0 = () => P.ev(`Object.keys(localStorage).filter((k) => localStorage.getItem(k).includes("OWN example")).length`);
    await sleep(1500); const did = [await change("OWN example"), await change("OWN example 2")]; await sleep(1500);
    const was = [await versions(), await mine0()], had = await listed();
    await other(P);
    await P.ev(`window.sagebrush.board.edit((d) => { (d.nodes.find((n) => typeof n.text === "string") ?? d.nodes[0]).text = "BEES example, open"; }).then(() => true, (e) => String(e))`);
    await sleep(1000);
    const k = await kept(P, "BEES example");
    ok(k.length === 0, "board: an example changed on a page left open since before the other account: nothing kept", k);
    const bar = await ttOpen(), looked = await listed();
    await P.ev(`(document.querySelector('[data-sbb="revert"]').onclick(), true)`); await sleep(1500);
    const now = [await versions(), await mine0()], after = await listed(), bar2 = await ttOpen();
    ok(was[0] > 0 && was[1] === 1 && J(now) === J(was), "board: …no version either, and Revert there takes away neither the copy nor the versions from before", { did, was, now });
    ok(J(had) === J(["", "OWN example", "OWN example 2"]) && bar === "Version 3 of 3" && J(looked) === J(had), "board: …TimeTravel opened there lists what was kept, and keeps nothing of what is on the page", { had, bar, looked });
    await back(P); await go(P, 0, EX, ready); await sleep(1000);
    const later = await listed(), shown = await P.ev(`JSON.stringify(window.sagebrush.board.snapshot().doc).includes("OWN example 2")`);
    ok(J(after) === J(had) && bar2 === "Version 3 of 3" && J(later) === J(had) && shown, "board: …after Revert there the board still has each of its versions, there and in the next page of the files' own account, with the copy", { after, bar2, later, shown });
    const cookie = await h.signIn(B); origins[0].session(cookie);
    await go(P, 0, "/", `localStorage.getItem("sagebrush-signed-in") === ${J(hashOf(B))}`);
    await go(P, 0, "/board/?new=python", ready); await sleep(500);
    const edit = await P.ev(`window.sagebrush.board.edit((d) => { d.title = "BEES new"; d.nodes.push({ id: "z", type: "text", x: 0, y: 0, w: 200, h: 80, text: "BEES made" }); }).then(() => true, (e) => String(e))`);
    await go(P, 0, EX, ready); await sleep(500);
    await P.ev(`window.sagebrush.board.edit((d) => { (d.nodes.find((n) => typeof n.text === "string") ?? d.nodes[0]).text = "BEES example"; }).then(() => true, (e) => String(e))`);
    await sleep(1000);
    const there = await kept(P, "BEES");
    await go(P, 0, EX, ready); await sleep(800);
    ok(there.length > 0 && (await P.ev(`document.body.innerText.includes("BEES example")`)), "board: what another account makes and changes while the files are closed is kept for it, and there again at the next load", { there, edit });
    // (and a notebook: its text stays in the tab over the sign-in)
    await go(P, 0, "/", `[...document.querySelectorAll(".cell textarea")].length > 0`); await sleep(1500);
    await P.ev(`(() => { const t = document.querySelector(".cell textarea"); t.focus(); t.value = "BEES = 1"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); t.blur(); return true; })()`);
    await sleep(500);
    origins[0].session(await h.signIn(A));
    await go(P, 0, "/", `localStorage.getItem("sagebrush-signed-in") === ${J(hashOf(A))}`); await sleep(1500);
    await go(P, 0, "/", `!!window.__sbTestWs`); await sleep(2000);
    await go(P, 0, "/board/", ready); await sleep(1500);
    await reload();
    const at2 = await nowhere("BEES");
    ok(at2.length === 0, "signed in as the files' own account again: nothing of all that is in its files, nor in its other browser", at2);
    // (what was typed while signed out goes into My files only if the person presses Add it)
    origins[0].session(await h.signIn(B));
    await go(P, 0, "/", `localStorage.getItem("sagebrush-signed-in") === ${J(hashOf(B))}`);
    origins[0].session("");
    await go(P, 0, "/", `localStorage.getItem("sagebrush-signed-in") === ""`);
    await go(P, 0, "/", `[...document.querySelectorAll(".cell textarea")].length > 0`); await sleep(1500);
    await P.ev(`(() => { const t = document.querySelector(".cell textarea"); t.focus(); t.value = "OWNSIGNEDOUT = 1"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); t.blur(); return true; })()`);
    await sleep(500);
    origins[0].session(await h.signIn(A));
    await go(P, 0, "/", `localStorage.getItem("sagebrush-signed-in") === ${J(hashOf(A))}`); await sleep(1500);
    const add = `document.querySelector("#typedbar:not([hidden]) button")`;
    await go(P, 0, "/", `!!window.__sbTestWs && ${add}?.textContent === "Add it"`);
    await reload();
    const before = await nowhere("OWNSIGNEDOUT"), question = await P.ev(`${add}.parentElement.innerText`);
    ok(/while you were signed out/.test(question) && before.length === 0, "typed while nobody was signed in: the page asks, and neither browser has it in My files yet", { question, before });
    await P.ev(`(${add}.click(), true)`);
    await P.until(`!(sessionStorage.getItem("sagebrush-typed") ?? "").includes("OWNSIGNEDOUT")`, 20000);
    const mine = await nowhere("OWNSIGNEDOUT");
    ok(mine.length === 2 && mine[0].startsWith("a/") && mine[0].endsWith(".ipynb") && mine[1] === "b" + mine[0].slice(1), "…after Add it: one notebook of its own in both browsers", mine);
    await P.send("Page.close").catch(() => {});
  }
  // ---- the page that sends this browser's changes, asleep while another account was in: awake, it leaves that to another
  {
    const LOCK = `navigator.locks.query().then((q) => q.held.find((l) => l.name === "sagebrush-myfiles:sagebrush-workspace")?.clientId ?? "")`;
    const P = await tab(0, AGENTS, OPEN);
    const me = await P.ev(`navigator.locks.request("me", () => navigator.locks.query()).then((q) => q.held.find((l) => l.name === "me").clientId)`);
    await a.send("Page.navigate", { url: "about:blank" });
    await quiet(P.until(`${LOCK}.then((x) => x === ${J(me)})`, 30000));
    const first = await P.ev(LOCK);
    await a.send("Page.bringToFront");
    await other(P);
    await P.ev(`(localStorage.setItem(${J(COUNT)}, (Date.now() + 5000) + " ${hashOf(A)} 2"), true)`);
    await go(a, 0, AGENTS, OPEN);
    await P.send("Page.bringToFront");
    await quiet(a.until(`${LOCK}.then((x) => x !== "" && x !== ${J(me)})`, 20000));
    const then = await a.ev(LOCK), says = await P.ev(`document.querySelector("#sagebrush-reload-notice")?.textContent ?? ""`);
    ok(first === me && then !== "" && then !== me && /^Another account was signed in here/.test(says), "the page that sent this browser's changes, asleep while another account was in: awake again it says why it can't, and another tab sends them", { first, me, then, says });
    await put(a, "/after.txt", "sent by the other tab");
    ok(await b.until(`${W}.read("/after.txt").then(() => true, () => false)`, 40000).then(() => true, () => false), "…and they reach the account's other browser");
    await P.send("Page.close").catch(() => {});
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
