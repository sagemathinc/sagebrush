// ci: web-runner order=490 runner=bun chrome
// Text typed in a file of this browser's, and its page left with no time to save it (a link, a reload, the tab closed, right
// after the last key), in headless Chrome on the built pages: the file's text once it's opened again, and in the file, for
// each editor of it (beside a chat, and its own page), with nothing asked. And: never over a version of the file made since
// (both are there, and the person is asked); another account's stays kept, out of sight; an earlier text is asked about; and
// nothing is left kept once it's in the file. The keeper: web/agents/page/kept-files.ts.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/page/test-typed-back.mjs
// (REP=4 types and leaves four times in each cell; ONLY=txt, say, one editor)
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";
import { backIn } from "./cells-kept.ts";

const { ok, done } = check("typed-back"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
// (served as the site serves it, so a page left is kept for the Back button: serve.py's "no-store" would have none kept)
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 120, fetch: async (r) => {
  const u = new URL(r.url), a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  headers.set("cache-control", "no-cache");
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, B = await browser(), REP = Number(process.env.REP ?? 1);
const asked = [];
B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") { asked.push(m.params.type); void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId); } });

const W = "window.__pageFiles.w", KEPT = "sb-host-file-kept:";
const go = async (P, path, ready) => { await P.send("Page.navigate", { url: origin + path }); await P.until(`document.readyState === "complete" && location.pathname === ${J(path.split("?")[0])} && ${ready}`, 30_000); };
const seen = (P, e, ms = 8000) => P.until(e, ms).then(() => true, () => false);
const row = (f) => `document.querySelector('#side-files-body [data-path=${J(f)}]')`;
// (what's there to type in, or to read, of the file shown)
const PANE = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`, FIELD = (page) => (page ? `document.querySelector(".code-page .code-edit textarea")` : `[...(${PANE})?.querySelectorAll('textarea.code-edit, .cm-content, [contenteditable="true"]') ?? []].find((e) => e.getClientRects().length)`);
const TEXT = (page) => (page ? `(document.querySelector(".code-page .code-edit textarea")?.value ?? document.querySelector(".code-page .code-src")?.textContent ?? "")` : `((e) => (e ? e.value ?? e.innerText : (${PANE})?.querySelector(".file-body")?.innerText ?? ""))(${FIELD(false)})`);
const EDIT = (page) => (page ? `document.querySelector(".code-page .code-toggle:not([disabled])")` : `[...(${PANE})?.querySelectorAll(".mode-toggle") ?? []].find((b) => b.getClientRects().length && /Edit/.test(b.textContent))`);

const A = await B.tab(); // (another tab, which looks at the files and writes in them)
await go(A, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
const read = (f) => A.ev(`${W}.read(${J(f)}).then((r) => new TextDecoder().decode(r.content), (e) => "ERR " + e.message)`);
const write = (f, t) => A.ev(`${W}.putFile(${J(f)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
const kept = (f) => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && JSON.parse(k.slice(${KEPT.length}))[1] === ${J(f)}).map((k) => JSON.parse(localStorage.getItem(k)).text)`);
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await f()) return true; return false; };

const open = async (P, f, page) => {
  if (page) { const fid = await A.ev(`${W}.stat(${J(f)}).then((e) => e.fid)`); await go(P, `/?code=${fid}`, `!!document.querySelector(".code-page .code-body :is(.code-src, .code-edit)")`); return; }
  await go(P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
  await P.until(`!!${row(f)}`, 15_000);
  await P.ev(`(${row(f)}.click(), 1)`);
  await P.until(`(${PANE})?.textContent.includes(${J(f.slice(1))})`, 15_000);
};
/** the file opened and "zqzq" typed at its end */
const typeIn = async (P, f, page) => {
  await open(P, f, page);
  await P.send("Page.bringToFront");
  await P.until(`/first/.test(${TEXT(page)})`, 15_000);
  if (!(await P.ev(`!!(${FIELD(page)})`))) await P.ev(`(${EDIT(page)}?.click(), 1)`);
  await P.until(`!!(${FIELD(page)})`, 15_000);
  await P.ev(`(() => { const e = ${FIELD(page)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); else { const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); } })()`);
  asked.length = 0;
  for (const c of "zqzq") { const k = { key: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, ...k }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }); }
  if (!(await P.ev(`/zqzq/.test(${TEXT(page)})`))) throw new Error(`not typed in ${f}`);
};
const HOW = {
  "a link": async (P) => { await P.send("Runtime.evaluate", { expression: `(() => { const a = document.createElement("a"); a.href = "/version.json"; document.body.append(a); a.click(); })()`, userGesture: true }); await P.until(`location.pathname === "/version.json" && document.readyState === "complete"`, 15_000); return P; },
  "a reload": async (P) => { await P.ev(`(window.__was = 1, 1)`); await P.send("Runtime.evaluate", { expression: "location.reload()", userGesture: true }); await P.until(`!window.__was && document.readyState === "complete"`, 30_000); return P; },
  "the tab closed": async (P) => { await P.send("Page.close").catch(() => {}); await sleep(300); return B.tab(); },
};
const EDITORS = { txt: [".txt", false, "a .txt beside a chat"], md: [".md", false, "a .md beside a chat"], py: [".py", false, "a .py beside a chat"], page: [".py", true, "a .py on its own page"], pagemd: [".md", true, "a .md on its own page"] };
let n = 0;

try {
  for (const [id, [ext, page, name]] of Object.entries(EDITORS)) if (!process.env.ONLY || process.env.ONLY.split(",").includes(id)) {
    for (const [how, leave] of Object.entries(HOW)) {
      const got = [];
      for (let i = 0; i < REP; i++) {
        const f = `/t${++n}${ext}`;
        await write(f, "first");
        await A.until(`!!${row(f)}`, 15_000);
        let P = await B.tab();
        await typeIn(P, f, page);
        P = await leave(P);
        const q = asked.join();
        await open(P, f, page);
        const shown = await seen(P, `/zqzq/.test(${TEXT(page)})`), there = await until(async () => /zqzq/.test(await read(f))), left = await until(async () => !(await kept(f)).length);
        got.push(shown && there && left && !q ? "good" : { shown, there, q, file: await read(f), kept: await kept(f) });
        await P.send("Page.close").catch(() => {});
      }
      const good = got.filter((g) => g === "good").length;
      ok(good === REP, `${name}, ${how} at once after the last key: the text is back, and in the file, with nothing asked (${good} of ${REP})`, got.find((g) => g !== "good"));
    }
    // ---- a newer version of the file made meanwhile: both are there, and asked about
    {
      const f = `/t${++n}${ext}`;
      await write(f, "first");
      await A.until(`!!${row(f)}`, 15_000);
      let P = await B.tab();
      await typeIn(P, f, page);
      P = await HOW["the tab closed"](P);
      await write(f, "first, changed on another device");
      await open(P, f, page);
      const bar = page ? `document.querySelector(".code-page .code-bar:not([hidden])")?.innerText ?? ""` : `document.querySelector("#artifacts").innerText`;
      const says = await seen(P, `/changed elsewhere/.test(${bar}) && /zqzq/.test(${TEXT(page)})`);
      await sleep(1500);
      const now = await read(f);
      ok(says && now === "first, changed on another device", `${name}, its file changed before it's opened again: the newer version stays the file's, the text typed is shown beside it, and the person is asked`, { says, now, text: await P.ev(TEXT(page)), bar: (await P.ev(bar)).slice(0, 300) });
      await P.send("Page.close").catch(() => {});
    }
    // ---- whose it is, and which: records as a closed page leaves them
    {
      const sha = `Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("first"))), (x) => x.toString(16).padStart(2, "0")).join("")`;
      const left = async (more) => {
        const f = `/t${++n}${ext}`;
        await write(f, "first");
        await A.until(`!!${row(f)}`, 15_000);
        await A.ev(`(async () => { localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(f)}, "gone"]), JSON.stringify({ text: "first, typed before", base: ${sha}, at: Date.now() - 1000, ...${J(more)} })); return 1; })()`);
        const P = await B.tab();
        await open(P, f, page);
        return [P, f];
      };
      const [P, f] = await left({ of: "another account", seen: { n: 1, who: "another account" } });
      await P.until(`/first/.test(${TEXT(page)})`, 15_000); await sleep(2500);
      const other = [await P.ev(TEXT(page)), await read(f), await kept(f)];
      ok(!/typed before/.test(other[0]) && other[1] === "first" && other[2][0] === "first, typed before", `${name}: what another account typed isn't shown, isn't written, and stays kept for that account`, other);
      await P.send("Page.close").catch(() => {});
      const [Q, g] = await left({});
      const back = await until(async () => (await read(g)) === "first, typed before");
      ok(back && (await until(async () => !(await kept(g)).length)), `${name}: …the same with no account's mark on it is put back`, [await read(g), await kept(g)]);
      await Q.send("Page.close").catch(() => {});
      const [R, h] = await left({ old: true });
      const shown = await seen(R, `/typed before/.test(${TEXT(page)})`);
      await sleep(1500);
      ok(shown && (await read(h)) === "first", `${name}: an earlier text, the last of which couldn't be kept, is shown and asked about, never saved by itself`, [shown, await read(h)]);
      await R.send("Page.close").catch(() => {});
    }
  }

  // ---- typed beside a chat, then the file opened on its own page in the same tab, at once
  if (!process.env.ONLY) {
    const f = `/t${++n}.py`;
    await write(f, "first");
    await A.until(`!!${row(f)}`, 15_000);
    const P = await B.tab();
    await typeIn(P, f, false);
    await open(P, f, true);
    const shown = await seen(P, `/zqzq/.test(${TEXT(true)})`), there = await until(async () => /zqzq/.test(await read(f))), left = await until(async () => !(await kept(f)).length);
    const tab = await P.ev(`Object.keys(sessionStorage).filter((k) => k.includes(${J(f)})).length`);
    ok(shown && there && left && !tab, "a .py beside a chat, then opened on its own page in the same tab at once: the text is there, and in the file, and nothing is left to put back", { shown, there, left, tab });
    await P.send("Page.close").catch(() => {});
  }
  // ---- a page kept for the Back button isn't open: what was typed there is there for another tab at once; and still there after Back, whether
  //      the browser kept the page or loads it again
  if (!process.env.ONLY) for (const page of [false, true]) {
    const name = page ? "a .py on its own page" : "a .py beside a chat", f = `/t${++n}.py`;
    await write(f, "first");
    await A.until(`!!${row(f)}`, 15_000);
    const P = await B.tab();
    await typeIn(P, f, page);
    await P.ev(`(addEventListener("pageshow", (e) => { window.__back = e.persisted; }), 1)`);
    await HOW["a link"](P);
    const Q = await B.tab();
    await open(Q, f, page);
    const shown = await seen(Q, `/zqzq/.test(${TEXT(page)})`), there = await until(async () => /zqzq/.test(await read(f))), left = await until(async () => !(await kept(f)).length);
    await P.send("Page.bringToFront");
    const h = await P.send("Page.getNavigationHistory"); await P.send("Page.navigateToHistoryEntry", { entryId: h.entries.at(-2).id });
    await P.until(`location.pathname !== "/version.json" && document.readyState === "complete"`, 30_000);
    const same = await P.ev("window.__back === true"), text = await seen(P, `/zqzq/.test(${TEXT(page)})`);
    await sleep(2500);
    ok(shown && there && left && text && /^firstzqzq\s*$/.test(await read(f)), `${name}, left by a link and kept for Back: its text is there for another tab at once, once, and still after Back`, { shown, there, left, same, text, file: await read(f), kept: await kept(f) });
    await P.send("Page.close").catch(() => {}); await Q.send("Page.close").catch(() => {});
  }
  // ---- a notebook, beside a chat and on its own page: its cells (web/page/cells-kept.ts)
  const NB = { nb: [false, "a notebook beside a chat"], nbpage: [true, "a notebook on its own page"] };
  const CELLS = (page) => `[...(${page ? `document.querySelector("#cells")` : PANE})?.querySelectorAll(".cell textarea") ?? []].map((t) => t.value)`;
  const cellsOf = (f) => A.ev(`${W}.read(${J(f)}).then((r) => (typeof r.content === "string" ? JSON.parse(r.content) : r.content).cells.map((c) => c.code ?? [].concat(c.source).join("")), (e) => ["ERR " + e.message])`);
  const keptNb = (ref) => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && k.includes(${J(`notebook:${ref}`)})).length`);
  for (const [id, [page, name]] of Object.entries(NB)) if (!process.env.ONLY || process.env.ONLY.split(",").includes(id)) {
    const make = async () => { const f = `/n${++n}.ipynb`, ref = await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "first" }, { id: "c2", code: "second" }] } }).then((e) => e.ref)`); await A.until(`!!${row(f)}`, 15_000); return [f, ref]; };
    const show = async (P, f, ref) => {
      if (page) await go(P, "/?nb=" + encodeURIComponent(ref), `${CELLS(page)}.length > 0`);
      else { await open(P, f, false); await P.until(`${CELLS(page)}.length > 0`, 20_000); }
    };
    const type = async (P, f, ref) => {
      await show(P, f, ref);
      await P.send("Page.bringToFront");
      await P.until(`/first/.test(${CELLS(page)}[0])`, 20_000); await sleep(1500);
      await P.ev(`(() => { const t = (${page ? `document.querySelector("#cells")` : PANE}).querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
      for (const c of "zqzq") { const k = { key: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, ...k }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }); }
      if ((await P.ev(`${CELLS(page)}[0]`)) !== "firstzqzq") throw new Error(`not typed in ${f}: ${await P.ev(J("") + ` + ${CELLS(page)}`)}`);
    };
    for (const [how, leave] of Object.entries(HOW)) {
      const got = [];
      for (let i = 0; i < REP; i++) {
        const [f, ref] = await make();
        let P = await B.tab();
        await type(P, f, ref);
        P = await leave(P);
        await show(P, f, ref);
        const shown = await seen(P, `JSON.stringify(${CELLS(page)}) === ${J(J(["firstzqzq", "second"]))}`), there = await until(async () => J(await cellsOf(f)) === J(["firstzqzq", "second"])), left = await until(async () => !(await keptNb(ref)));
        got.push(shown && there && left ? "good" : { shown, there, left, cells: await cellsOf(f), here: await P.ev(CELLS(page)) });
        await P.send("Page.close").catch(() => {});
      }
      const good = got.filter((g) => g === "good").length;
      ok(good === REP, `${name}, ${how} at once after the last key: the cell's text is back, and in the file (${good} of ${REP})`, got.find((g) => g !== "good"));
    }
    // (another account's: not shown, and still kept)
    {
      const [f, ref] = await make(), P = await B.tab();
      await A.ev(`localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, "gone"]), JSON.stringify({ text: ${J(J({ cells: [{ id: "c1", code: "another's" }], was: [{ id: "c1", code: "first" }] }))}, base: null, as: "notebook", of: "another", at: Date.now() - 1000 }))`);
      await show(P, f, ref); await P.until(`/first/.test(${CELLS(page)}[0])`, 20_000); await sleep(3000);
      ok(J(await P.ev(CELLS(page))) === J(["first", "second"]) && J(await cellsOf(f)) === J(["first", "second"]) && (await keptNb(ref)) === 1, `${name}: what another account typed isn't shown, isn't written, and stays kept for that account`, [await P.ev(CELLS(page)), await cellsOf(f), await keptNb(ref)]);
      await P.send("Page.close").catch(() => {});
    }
    // (the same cell changed elsewhere before it's opened again: both texts are in the notebook)
    {
      const [f, ref] = await make();
      const P = await B.tab();
      await A.ev(`(async () => { localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, "gone"]), JSON.stringify({ text: ${J(J({ cells: [{ id: "c1", code: "first typed" }, { id: "c2", code: "" }, { id: "c3", code: "a new one" }], was: [{ id: "c1", code: "first" }, { id: "c2", code: "" }] }))}, base: null, as: "notebook", at: Date.now() - 1000 })); const r = await ${W}.read(${J(f)}); await ${W}.write(${J(f)}, { ...r.content, cells: r.content.cells.map((c, i) => (i ? c : { ...c, code: "first of another device", source: undefined })) }, { base: r.rev }); return 1; })()`);
      await show(P, f, ref);
      const both = await until(async () => J(await cellsOf(f)) === J(["first of another device", "first typed", "second", "a new one"]));
      ok(both && (await until(async () => !(await keptNb(ref)))), `${name}, a cell changed elsewhere before it's opened again: it keeps that text, and the one typed is in a cell below it; a new cell is back where it was`, [await cellsOf(f), await keptNb(ref)]);
      await P.send("Page.close").catch(() => {});
    }
  }
  if (!process.env.ONLY) {
    const c = (id, code) => ({ id, code }), was = [c("a", "1"), c("b", "2")];
    ok(backIn({ cells: was, was }, [c("a", "9"), c("b", "2")]) === null, "cells: nothing typed, nothing put back over a change made elsewhere");
    ok(J(backIn({ cells: [c("a", "1 more"), c("b", "2")], was, sent: [c("a", "1 mo"), c("b", "2")] }, [c("a", "1 mo"), c("b", "2")])) === J({ set: [c("a", "1 more")], insert: [] }), "cells: a save that landed as the page went is no change of another's: the last text goes over it");
    ok(backIn({ cells: [c("a", "1 more")], was }, [c("a", "1 more"), c("b", "2")]) === null, "cells: a text that got there is not put back twice");
    ok(J(backIn({ cells: [c("a", "1"), c("b", "2 more")], was }, [c("a", "1")])) === J({ set: [], insert: [{ id: "b", code: "2 more", after: "a" }] }), "cells: a cell removed elsewhere while it was typed in is back, with the text");
    ok(J(backIn({ cells: [c("n", "0"), c("a", "1")], was }, was)) === J({ set: [], insert: [{ id: "n", code: "0", after: null }] }), "cells: a new first cell is back at the top");
  }
} catch (e) { ok(false, "the run threw", String(e?.stack ?? e).slice(0, 900)); }
finally { await B.close(); site.stop(true); dist.kill(); }
done();
