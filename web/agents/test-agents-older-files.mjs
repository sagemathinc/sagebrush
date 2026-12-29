// ci: web-artifacts-files.1 order=28 runner=bun chrome
// What a browser kept before its files were listed, or while they were closed, on the Agents page (page/older-files.ts), in
// headless Chrome on the built page: notebooks, a data file and boards of the notebook page's from before there was a list
// are listed, once each however often the page is opened, the notebooks' and boards' stored records as they were (a data
// file's bytes are moved beside the list); what was typed in a page of this tab that couldn't open the files is a notebook of
// its own, once, under sync's journal too, each said with its own Open; what was made while an account's files were closed is
// shown then, all of it, and is never among that account's files without the person's word; nor is what an older page kept,
// which doesn't say whose it is; and a download's name is cut to what a file system holds (workspace/download-name.ts).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-older-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { downloadName } from "../workspace/download-name.ts";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let fails = 0, checks = 0;
const ok = (id, c, msg, detail) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : ""}`); };

let server, B;
const saved = mkdtempSync(join(tmpdir(), "sb-older-"));
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  B = await browser();
  const P = await B.tab();
  const go = async (path, ready) => { await P.ev("(window.__was = 1, true)"); await P.send("Page.navigate", { url: origin + path }); await P.until(`!window.__was && location.pathname === ${J(path.split("?")[0])} && document.readyState === "complete" && (${ready})`, 60_000); };
  const agents = (ready = "!!window.__pageFiles?.w") => go("/agents/?home", ready);
  // (a page of this site with none of its scripts: where the stores are filled as an old page left them)
  const blank = () => go("/agents/connect/", "true");
  const DB = `const db = (name, make) => new Promise((ok, no) => { const r = indexedDB.open(name); r.onupgradeneeded = () => make?.(r.result); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const put = (d, store, v, k) => new Promise((ok, no) => { const t = d.transaction(store, "readwrite"); k === undefined ? t.objectStore(store).put(v) : t.objectStore(store).put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); });
    const get = (d, store, k) => new Promise((ok, no) => { const r = d.transaction(store).objectStore(store).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const NOTEBOOKS = (d) => { d.createObjectStore("notebooks", { keyPath: "id" }); d.createObjectStore("files"); };`;
  const ev = (body) => P.ev(`(async () => { ${DB} ${body} })()`);
  const list = () => P.ev(`window.__pageFiles.w.list("/", { recursive: true }).then((l) => l.filter((e) => e.kind !== "folder").map((e) => e.path).sort())`);
  const shown = (name) => `[...document.querySelectorAll("#side-files-body .ft-name")].some((x) => x.textContent === ${J(name)})`;
  /** a moment in which nothing more comes to the list */
  const settled = async (n) => { for (let i = 0, was = "", same = 0; i < 100 && same < 8; i++) { const l = J(await list()); same = l === was && JSON.parse(l).length >= n ? same + 1 : 0; was = l; await new Promise((r) => setTimeout(r, 150)); } return list(); };

  // ---- from before the list
  await blank();
  const BOARD = { title: "Old board", nodes: [{ id: "n1", type: "text", x: 0, y: 0, w: 200, text: "on the board" }] };
  await ev(`const d = await db("sagebrush", NOTEBOOKS);
    await put(d, "notebooks", { id: "old1", name: "First steps", mode: "python", rev: 3, updated: 1700000000000, cells: [{ id: "c1", code: "6 * 7" }] });
    await put(d, "notebooks", { id: "old2", name: "In Sage", mode: "sage", rev: 1, updated: 1700000001000, cells: [{ id: "c1", code: "factor(2026)" }] });
    await put(d, "files", new Uint8Array([97, 44, 98]), "/data.csv"); d.close();
    localStorage.setItem("sagebrush-board:local:0123456789ab", ${J(J(BOARD))});`);
  const stored = () => ev(`const d = await db("sagebrush"); const r = [await get(d, "notebooks", "old1"), await get(d, "notebooks", "old2"), localStorage.getItem("sagebrush-board:local:0123456789ab")]; d.close(); return JSON.stringify(r);`);
  const before = await stored();
  await agents();
  const WANT = ["/First steps.ipynb", "/In Sage.ipynb", "/Old board.board.json", "/data.csv"];
  const first = await settled(4);
  ok("OF1", J(first) === J(WANT), "notebooks, a data file and a board from before there was a list of files are listed", first);
  await P.until(shown("First steps.ipynb"), 10_000).catch(() => {});
  ok("OF1-seen", await P.ev(`${shown("First steps.ipynb")} && ${shown("Old board.board.json")} && ${shown("data.csv")}`), "…and shown in Files, with nothing pressed");
  const read = await P.ev(`Promise.all(["/First steps.ipynb", "/In Sage.ipynb", "/data.csv"].map((p) => window.__pageFiles.w.read(p))).then(([a, b, c]) => [a.content.cells[0].code, b.content.cells[0].code, b.content.mode, new TextDecoder().decode(c.content)])`);
  ok("OF1-read", J(read) === J(["6 * 7", "factor(2026)", "sage", "a,b"]), "each reads as it was left", read);
  ok("OF1-kept", (await stored()) === before, "the notebooks' and the board's stored records are as they were");
  // (the data file's bytes are the list's now: its old record goes only once they are there, as on the notebook page)
  const oldFile = () => ev(`const d = await db("sagebrush"), r = await get(d, "files", "/data.csv"); d.close(); return r === undefined;`);
  let moved = false;
  for (let i = 0; i < 100 && !(moved = await oldFile()); i++) await new Promise((r) => setTimeout(r, 100));
  ok("OF1-moved", moved && (await P.ev(`window.__pageFiles.w.read("/data.csv").then((r) => new TextDecoder().decode(r.content))`)) === "a,b", "the data file's bytes are moved beside the list, whole", moved);
  await agents(); await settled(4); await agents();
  const again = await settled(4);
  ok("OF2", J(again) === J(WANT), "the page opened twice more: each is there once", again);
  await P.ev(`(() => { const x = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "First steps.ipynb"); (x.closest("[data-path], .ft-row, button") ?? x).click(); return true; })()`);
  await P.until(`/6 \\* 7/.test([...document.querySelectorAll("#artifacts .cell")].map((c) => c.textContent).join(" "))`, 30_000).catch(() => {});
  ok("OF2-open", await P.ev(`/6 \\* 7/.test([...document.querySelectorAll("#artifacts .cell")].map((c) => c.textContent).join(" "))`), "a click opens it, its cells there", await P.ev(`document.querySelector("#artifacts")?.textContent.slice(0, 300)`));

  // ---- typed in a page of this tab that couldn't open the files
  const KEPT = [{ id: "a1b2", doc: { id: "old1", rev: 3, name: "First steps", mode: "python", cells: [{ id: "c1", code: "6 * 7 + 1" }] } }];
  const typed = "/First steps (your changes, not saved there).ipynb";
  await blank();
  await P.ev(`(sessionStorage.setItem("sagebrush-typed", ${J(J(KEPT))}), true)`);
  await agents();
  const withTyped = await settled(5);
  ok("OF3", withTyped.includes(typed) && withTyped.length === 5, "what was typed where the files couldn't open is a notebook of its own", withTyped);
  ok("OF3-read", (await P.ev(`window.__pageFiles.w.read(${J(typed)}).then((r) => r.content.cells[0].code)`)) === "6 * 7 + 1" && (await stored()) === before, "…as it was typed, and the notebook it was typed in is as it was");
  ok("OF3-said", await P.ev(`/kept as "First steps \\(your changes/.test(document.querySelector("#kept-said")?.textContent) && sessionStorage.getItem("sagebrush-typed") === null`), "…it's said, and no longer kept apart");
  // (another tab opened from this one begins with a copy of what it kept)
  await blank();
  await P.ev(`(sessionStorage.setItem("sagebrush-typed", ${J(J(KEPT))}), true)`);
  await agents();
  const twice = await settled(5);
  ok("OF3-once", twice.length === 5, "the same kept text again, a second tab's: no second notebook", twice);

  // ---- typed in the LaTeX editor on its own page, and not in the file yet
  const TEX = (words) => `\\\\documentclass{article}\\n\\\\begin{document}\\n${words}\\n\\\\end{document}\\n`;
  await P.ev(`window.__pageFiles.w.create("/paper.tex", {content: new TextEncoder().encode("${TEX("As saved.")}")}).then(async () => {
    const e = await window.__pageFiles.w.stat("/paper.tex"), writerId = "0123456789abcdef".repeat(2);
    localStorage.setItem("sb-tex-draft:" + e.fid + ":" + writerId, JSON.stringify({ fid: e.fid, writerId, gen: 7, path: "/paper.tex", baseRev: e.rev, text: "${TEX("Typed there.")}", t: 1700000000000 }));
    return true;
  })`);
  await agents();
  await P.until(shown("paper.tex"), 20_000);
  await P.ev(`(() => { const x = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "paper.tex"); (x.closest("[data-path], .ft-row, button") ?? x).click(); return true; })()`);
  const ed = `document.querySelector("#artifacts iframe.tex-frame")?.contentDocument`, drafts = `Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:")).length`;
  const inFile = () => P.ev(`window.__pageFiles.w.read("/paper.tex").then((r) => new TextDecoder().decode(r.content))`);
  for (let i = 0; i < 400 && !(/Typed there/.test(await inFile()) && (await P.ev(drafts)) === 0); i++) await new Promise((r) => setTimeout(r, 100));
  ok("OF6", /Typed there/.test(await inFile()) && (await P.ev(`${ed}?.querySelector(".tex-src")?.value.includes("Typed there")`)) && (await P.ev(drafts)) === 0, "text typed on the LaTeX editor's own page and not saved is there in the pane, saved in the file, and no longer kept apart", { file: await inFile(), drafts: await P.ev(drafts) });
  await P.ev(`window.__pageFiles.w.remove?.("/paper.tex")`).catch(() => {});

  // ---- made while the files here were an account's, and it wasn't signed in
  const NB = { id: "apart1", name: "While signed out", mode: "python", rev: 1, updated: 1700000002000, cells: [{ id: "c1", code: "1 + 1" }] };
  await blank();
  await ev(`const d = await db("sagebrush-signed-out", NOTEBOOKS); await put(d, "notebooks", ${J(NB)}); await put(d, "notebooks", { id: "empty", name: "Nothing in it", mode: "python", cells: [{ id: "c", code: "" }] }); d.close();
    localStorage.setItem("sagebrush-signed-out-boards", ${J(J([{ id: "ba9876543210", title: "Apart", mode: "python", at: 1700000003000 }]))});
    localStorage.setItem("sagebrush-signed-out-board:local:ba9876543210", ${J(J({ ...BOARD, title: "Apart" }))});
    const w = await db("sagebrush-workspace"); await put(w, "meta", { account: "someone", vid: "v", at: 1, held: [] }, "myfiles-keys"); w.close();
    localStorage.setItem("sagebrush-signed-in", "");`);
  await agents(`!!document.querySelector(".files-locked .files-apart")`);
  const words = await P.ev(`document.querySelector(".files-locked").innerText`), links = await P.ev(`[...document.querySelectorAll(".files-apart a")].map((a) => [a.textContent, a.getAttribute("href")])`);
  ok("OF4", J(links) === J([["Apart.board.json", "/board/?doc=local:ba9876543210"], ["While signed out.ipynb", "#"]]) && /to see your files\./.test(words) && /Made here while signed out:/.test(words), "files closed: what was made here while they were is shown, the newest first, nothing empty", { links, words });
  const file = await P.ev(`(async () => { let blob = null; const was = URL.createObjectURL; URL.createObjectURL = (b) => { blob = b; return was.call(URL, b); };
    let name = ""; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { name = this.download; return; } click.call(this); };
    [...document.querySelectorAll(".files-apart a")][1].click();
    for (let i = 0; i < 50 && !name; i++) await new Promise((r) => setTimeout(r, 100));
    URL.createObjectURL = was; HTMLAnchorElement.prototype.click = click;
    return [name, JSON.parse(await blob.text()).cells.map((c) => [].concat(c.source).join(""))]; })()`);
  ok("OF4-file", J(file) === J(["While signed out.ipynb", ["1 + 1"]]), "a click on the notebook downloads it, whole", file);
  // (the account in again: its own files, and nothing of what was made without it)
  await blank();
  await P.ev(`(localStorage.setItem("sagebrush-signed-in", "someone"), true)`);
  await agents();
  const its = await settled(5);
  ok("OF5", J(its) === J(twice) && !(await P.ev(`!!document.querySelector(".files-apart")`)), "the account in again: its own files alone", its);
  const line = `document.querySelector("#side-files-body > .files-apart-line")`;
  await P.until(`!!${line}`, 10_000).catch(() => {});
  ok("OF5-line", await P.ev(`${line}?.querySelector("span").textContent === "Notebooks and boards made here while signed out are kept apart. Sign out to see them." && ${line}.getClientRects().length > 0`), "…with a line that says where those are, none of them named", await P.ev(`${line}?.outerHTML`));
  await P.ev(`(${line}?.querySelector("button").click(), true)`);
  await agents(); await settled(5); await new Promise((r) => setTimeout(r, 2500));
  ok("OF5-hid", !(await P.ev(`!!${line}`)), "…hidden for good with its ✕");
  ok("OF5-kept", await ev(`const d = await db("sagebrush-signed-out"), r = await get(d, "notebooks", "apart1"); d.close(); return r?.cells[0].code === "1 + 1" && !!localStorage.getItem("sagebrush-signed-out-board:local:ba9876543210");`), "…and what was made apart is still kept");

  // ---- typed in the notebook page while the account was out, then this page, then the account in again
  const kept = () => P.ev(`JSON.parse(sessionStorage.getItem("sagebrush-typed") ?? "[]").map((k) => k.doc.cells.map((c) => c.code).join())`);
  const said = `[...document.querySelectorAll("#kept-said:not([hidden]) .kept-line")].map((x) => x.textContent)`, press = (n) => `[...document.querySelectorAll("#kept-said .kept-line")].find((x) => x.textContent.includes(${J(n)}))?.querySelector("button")?.click()`;
  await blank();
  await P.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
  await go("/", `[...document.querySelectorAll("#cells .cell textarea")].some((x) => x.offsetParent) && !!window.sagebrush?.notebook?.store`);
  // typed until the document has it (a page still starting can draw its cells anew under the first try), and the page has tried to save and said that it can't
  await P.until(`(() => { const n = window.sagebrush.notebook;
    if (n.snapshot().cells.some((c) => /while_signed_out = 42/.test(c.code))) return !!n.saveFailure(n.docKey);
    const t = [...document.querySelectorAll("#cells .cell textarea")].find((x) => x.offsetParent);
    if (t) { t.focus(); t.select(); document.execCommand("insertText", false, "while_signed_out = 42"); }
    return false; })()`, 30_000);
  await agents(`!!document.querySelector(".files-locked .files-apart")`);
  const out = await kept();
  await blank();
  await P.ev(`(localStorage.setItem("sagebrush-signed-in", "someone"), true)`);
  await agents();
  await P.until(`${said}.length > 0`, 10_000).catch(() => {});
  const back = await settled(5), words2 = await P.ev(said);
  ok("OF6", out.length === 1 && /while_signed_out = 42/.test(out[0]) && J(back) === J(twice) && J(await kept()) === J(out), "typed while signed out, then the account in again: not among its files, and still kept", { out, back, kept: await kept() });
  ok("OF6-said", words2.length === 1 && /while you were signed out/.test(words2[0]) && /Add it$/.test(words2[0]), "…it's said, with Add it", words2);
  const [REC] = JSON.parse(await P.ev(`sessionStorage.getItem("sagebrush-typed")`));
  await P.ev(`(${press("signed out")}, true)`);
  const asked = await settled(6), extra = asked.filter((p) => !twice.includes(p));
  ok("OF6-add", extra.length === 1 && /while_signed_out = 42/.test(await P.ev(`window.__pageFiles.w.read(${J(extra[0] ?? "/")}).then((r) => r.content.cells.map((c) => c.code).join(), String)`)) && (await kept()).length === 0, "…and pressed, it's a notebook there", asked);

  // ---- the same, kept by an older page: each shape of record there has been. None of them says that it's this account's
  const { apart: _a, whose: _w, seen: _s, ...bare } = REC, WHO = { n: 0, who: "someone" };
  const OLDER = [["the first writer's: no word of who was in", {}], ["the next one's, the site out of reach: the last account in", { seen: WHO }], ["…and with a page that had read that nobody was", { seen: { ...WHO, out: 1700000000000 } }], ["the one after: not closed, and no more", { seen: WHO, apart: false }]]
    .map(([what, x], i) => [what, { ...bare, ...x, id: "older" + i, doc: { ...REC.doc, name: "Older " + i } }]);
  const older = async (l, more = "") => { await blank(); await P.ev(`(sessionStorage.setItem("sagebrush-typed", ${J(J(l))}), ${more || "true"}, true)`); };
  for (const [what, k] of OLDER) {
    await older([k]);
    await agents();
    await P.until(`${said}.length > 0`, 15_000).catch(() => {});
    const now = await settled(asked.length), l = await P.ev(said), n = (await kept()).length;
    ok("OF6-older", J(now) === J(asked) && n === 1 && l.length === 1 && l[0].startsWith(`"${k.doc.name}" was changed in this tab`) && /Add it$/.test(l[0]), `an older page's record, ${what}: asked about, not added`, { now, l, n });
  }
  await older([OLDER[0][1]], `localStorage.setItem("sagebrush-signed-in-turns", JSON.stringify([{ who: "other", read: 1, from: 1, to: 2 }, { who: "someone", read: 3, from: 2, to: null }]))`);
  await agents();
  await P.until(`${said}.length > 0`, 15_000).catch(() => {});
  const maybe = await P.ev(said);
  ok("OF6-other", J(await settled(asked.length)) === J(asked) && (await kept()).length === 1 && maybe.length === 1 && /another account may have been/.test(maybe[0]) && !/Older 0|Add it/.test(maybe[0]), "…where another account has been in, it's neither added nor offered, and its name isn't said", maybe);
  await older([], `localStorage.removeItem("sagebrush-signed-in-turns")`);
  // (the notebook page, with the same)
  const bar = `[...document.querySelectorAll("#typedbar:not([hidden]) > div")].map((x) => x.textContent)`;
  await older([OLDER[1][1]]);
  await go("/", `!!window.sagebrush?.workspace`);
  await P.until(`${bar}.length > 0`, 20_000).catch(() => {});
  const barred = await P.ev(bar), waits = (await kept()).length;
  await P.ev(`(document.querySelector("#typedbar button")?.click(), true)`);
  await P.until(`!sessionStorage.getItem("sagebrush-typed")`, 20_000).catch(() => {});
  const gone = await P.ev(bar);
  await agents();
  const nbs = await settled(asked.length + 1), its2 = nbs.filter((p) => !asked.includes(p) && p !== "/Welcome.ipynb"); // (that page makes its own first one)
  ok("OF6-page", barred.length === 1 && /^"Older 1" was changed in this tab.*Add it$/.test(barred[0]) && waits === 1 && gone.length === 0 && J(its2) === J(["/Older 1 (your changes, not saved there).ipynb"]), "the notebook page asks about it too, and makes it once Add it is pressed", { barred, waits, gone, its2 });
  // (signed out and in again while a page that can't open the files is there: that page keeps that)
  const no = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const O = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-workspace" && location.pathname === "/") throw new DOMException("the test's refusal", "UnknownError"); return O.call(this, name, ...a); }; })()` });
  await blank();
  await go("/", `[...document.querySelectorAll("#cells .cell textarea")].some((x) => x.offsetParent) && !!window.sagebrush?.notebook?.store`);
  const who = (v) => P.ev(`(localStorage.setItem("sagebrush-signed-in", ${J(v)}), dispatchEvent(new Event("sagebrush:signed-in")), true)`);
  await who("");
  await P.until(`(() => { const n = window.sagebrush.notebook;
    if (n.snapshot().cells.some((c) => /typed_between = 1/.test(c.code))) return !!n.saveFailure(n.docKey);
    const t = [...document.querySelectorAll("#cells .cell textarea")].find((x) => x.offsetParent);
    if (t) { t.focus(); t.select(); document.execCommand("insertText", false, "typed_between = 1"); }
    return false; })()`, 30_000).catch(() => {});
  await who("someone");
  await agents();
  await P.send("Page.removeScriptToEvaluateOnNewDocument", no);
  await P.until(`${said}.length > 0`, 15_000).catch(() => {});
  const between = await P.ev(said), still = await kept();
  ok("OF6-between", J(await settled(nbs.length)) === J(nbs) && still.length === 1 && /typed_between = 1/.test(still[0]) && between.length === 1 && /while you were signed out/.test(between[0]), "signed out for a while as it was typed, and in again before the page is left: asked too", { between, still });
  await older([]);

  // ---- sync's journal on: two kept at once
  await blank();
  const on = await ev(`const F = "__sagebrush-workspace__", d = await db("sagebrush"), f0 = await get(d, "notebooks", F); if (!f0) return false;
    const f = { ...f0, phase: "journal", journal: 1 }; await put(d, "notebooks", f); d.close();
    const { id: _, ...fence } = f;
    for (const n of ["sagebrush-history", "sagebrush-board-history"]) {
      if (!(await indexedDB.databases()).some((x) => x.name === n)) continue;
      const h = await db(n);
      if (h.objectStoreNames.contains("history")) await put(h, "history", { ...((await get(h, "history", [F, ""])) ?? {}), nb: F, time: "", fence });
      h.close();
    }
    sessionStorage.setItem("sagebrush-typed", JSON.stringify(["First", "Second"].map((name, i) => ({ id: "c" + i, doc: { id: "x" + i, rev: 1, name, mode: "python", cells: [{ id: "c1", code: "x = " + i }] }, seen: { n: 0, who: "someone" }, apart: false, whose: "someone" }))));
    return true;`);
  await agents();
  await settled(8);
  await agents();
  const both = ["First", "Second"].map((n) => `/${n} (your changes, not saved there).ipynb`), under = await settled(8);
  ok("OF7", on && both.every((p) => under.includes(p)) && under.length === nbs.length + 2 && (await kept()).length === 0, "sync's journal on: what was typed is a notebook, once, and no longer kept apart", under);
  await blank();
  await P.ev(`(sessionStorage.setItem("sagebrush-typed", JSON.stringify(["Third", "Fourth"].map((name, i) => ({ id: "d" + i, doc: { id: "y" + i, rev: 1, name, mode: "python", cells: [{ id: "c1", code: "y = " + i }] }, seen: { n: 0, who: "someone" }, apart: false, whose: "someone" })))), true)`);
  await agents();
  await P.until(`${said}.length === 2`, 15_000).catch(() => {});
  const lines = await P.ev(said);
  ok("OF8", lines.length === 2 && /"Third /.test(lines[0]) && /"Fourth /.test(lines[1]) && lines.every((x) => /Open$/.test(x)), "two brought in at once: each is said, with its own Open", lines);
  await P.ev(`(${press('"Third ')}, true)`);
  const opens = await P.until(`/y = 0/.test([...document.querySelectorAll("#artifacts .cell")].map((c) => c.textContent).join(" "))`, 30_000).then(() => true, () => false);
  ok("OF8-open", opens, "…and the first one's Open opens it, under the journal", await P.ev(`document.querySelector("#artifacts")?.textContent.slice(0, 300)`));

  // (two of one name: each is said by the name of its own file)
  await older(["1", "2"].map((x) => ({ id: "same" + x, doc: { id: "s" + x, rev: 1, name: "Draft", mode: "python", cells: [{ id: "c1", code: "x = " + x }] }, seen: WHO, apart: false, whose: "someone" })));
  await agents();
  await P.until(`${said}.length === 2`, 15_000).catch(() => {});
  const same = (await P.ev(said)).map((x) => /kept as "(.*)"\./.exec(x)?.[1]);
  const read2 = await P.ev(`Promise.all(${J(same)}.map((n) => window.__pageFiles.w.read("/" + n + ".ipynb").then((r) => r.content.cells[0].code, String)))`);
  ok("OF8-same", J(same) === J(["Draft (your changes, not saved there)", "Draft (your changes, not saved there) (2)"]) && J(read2) === J(["x = 1", "x = 2"]), "two of one name: each line names the file made of it", { same, read2 });

  // (kept before anybody had ever signed in here: the first account's own, also of an older page. Not so once another has been in)
  {
  const COUNT = `localStorage.setItem("sagebrush-signed-in-count", `, NOBODY = { seen: { n: 0, who: "", out: 1700000000000 } };
  const early = [["Early 1", {}], ["Early 2", { apart: false, whose: "" }]].map(([name, x], i) => ({ id: "early" + i, doc: { id: "e" + i, rev: 1, name, mode: "python", cells: [{ id: "c1", code: "e = " + i }] }, ...NOBODY, ...x }));
  await older(early, `${COUNT}"1 someone 0")`);
  await agents();
  await P.until(`${said}.length === 2`, 15_000).catch(() => {});
  const first = await P.ev(said);
  ok("OF6-first", first.length === 2 && first.every((x, i) => x.startsWith(`What you typed while your files couldn't be opened is kept as "Early ${i + 1} `)) && (await kept()).length === 0, "typed before anybody had ever signed in here, then the first account: made at once, not asked about", first);
  await older(early.map((k) => ({ ...k, id: "l" + k.id })), `${COUNT}"1700000000000 someone 1")`);
  await agents();
  await P.until(`${said}.length > 0`, 15_000).catch(() => {});
  const later = await P.ev(said);
  ok("OF6-later", (await kept()).length === 2 && !later.some((x) => /is kept as/.test(x)), "…and where another account had been in since, it isn't", later);
  await older([], `localStorage.removeItem("sagebrush-signed-in-count")`);
  }

  // ---- the notebook page: two of one name, and what can't be added
  await older(["1", "2"].map((x) => ({ id: "nsame" + x, doc: { id: "ns" + x, rev: 1, name: "Sketch", mode: "python", cells: [{ id: "c1", code: "x = " + x }] }, seen: WHO, apart: false, whose: "someone" })));
  const hear = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__said = []; document.addEventListener("DOMContentLoaded", () => { const s = document.querySelector("#status"); if (s) new MutationObserver(() => window.__said.push(s.textContent)).observe(s, { childList: true, characterData: true, subtree: true }); });` });
  await go("/", `!!window.sagebrush?.workspace`);
  await P.until(`!sessionStorage.getItem("sagebrush-typed")`, 20_000).catch(() => {});
  const lined = async () => [...new Set((await P.ev(`window.__said`)).map((x) => /kept as "(Sketch.*)"$/.exec(x)?.[1]).filter(Boolean))];
  await P.until(`window.__said.filter((x) => /kept as "Sketch/.test(x)).length > 1`, 10_000).catch(() => {});
  const names2 = await lined();
  await P.send("Page.removeScriptToEvaluateOnNewDocument", hear);
  ok("OF8-page", J(names2) === J(["Sketch (your changes, not saved there)", "Sketch (your changes, not saved there) (2)"]), "two of one name on the notebook page: each is said by the name of its own file", names2);
  // (its transaction is aborted, as a full storage does, as Add it is pressed)
  const FULL = `(() => { for (const f of ["put", "add"]) { const was = IDBObjectStore.prototype[f]; IDBObjectStore.prototype[f] = function (...a) { const r = was.apply(this, a); if (window.__full && String(a[0]?.id).startsWith("typed-")) this.transaction.abort(); return r; }; } return true; })()`;
  for (const [page, path, ready, lines, button] of [["agents", "/agents/?home", "!!window.__pageFiles?.w", said, `document.querySelector("#kept-said:not([hidden]) .kept-line button")`], ["notebook", "/", "!!window.sagebrush?.workspace", bar, `document.querySelector("#typedbar:not([hidden]) button")`]]) {
    const name = "No room " + page;
    await older([{ ...OLDER[1][1], id: "full-" + page, doc: { ...REC.doc, name } }]);
    await go(path, ready);
    await P.until(`${lines}.length > 0`, 20_000).catch(() => {});
    await P.ev(FULL);
    await P.ev(`(window.__full = true, ${button}?.click(), true)`);
    await P.until(`${lines}.some((x) => /couldn't be added/.test(x))`, 10_000).catch(() => {});
    const full = await P.ev(lines), left = (await kept()).length;
    ok("OF6-full-" + page, full.length === 1 && full[0].startsWith(`"${name}" couldn't be added to your files.`) && /Add it$/.test(full[0]) && left === 1, `the ${page} page, no room as Add it is pressed: it's said, and asked about still`, { full, left });
    await P.ev(`(window.__full = false, ${button}?.click(), true)`);
    ok("OF6-room-" + page, await P.until(`!sessionStorage.getItem("sagebrush-typed")`, 15_000).then(() => true, () => false), "…and pressed again once there is room, it's made", await P.ev(lines));
  }

  // ---- out and in again, the same account, as a page that can't open the files was frozen
  {
  const refuse = { source: `(() => { const O = IDBFactory.prototype.open; IDBFactory.prototype.open = function (name, ...a) { if (name === "sagebrush-workspace" && location.pathname === "/") throw new DOMException("the test's refusal", "UnknownError"); return O.call(this, name, ...a); }; })()` };
  const T = (...l) => J(J(l.map(([who, read, to]) => ({ who, read, from: read, to }))));
  // told: the storage's events come once the account is in again; untold: none does (the page was put away)
  for (const [how, code, asks] of [
    ["told", `localStorage.setItem("sagebrush-signed-in", ""); localStorage.setItem("sagebrush-signed-in", "someone"); for (const [oldValue, newValue] of [["someone", ""], ["", "someone"]]) dispatchEvent(new StorageEvent("storage", { key: "sagebrush-signed-in", oldValue, newValue, storageArea: localStorage }));`, true],
    ["untold", `localStorage.setItem("sagebrush-signed-in-turns", ${T(["someone", 1000, 2000], ["", 2000, 3000], ["someone", 3000, null])});`, true],
    ["stayed", `dispatchEvent(new StorageEvent("storage", { key: "sagebrush-signed-in-asked", oldValue: "1", newValue: "2", storageArea: localStorage }));`, false]]) {
    await older([], `localStorage.setItem("sagebrush-signed-in-turns", ${T(["someone", 1000, null])}), localStorage.setItem("sagebrush-signed-in-count", "1 someone 0"), localStorage.setItem("sagebrush-signed-in", "someone")`);
    const no2 = await P.send("Page.addScriptToEvaluateOnNewDocument", refuse);
    await go("/", `[...document.querySelectorAll("#cells .cell textarea")].some((x) => x.offsetParent) && !!window.sagebrush?.notebook?.store`);
    await P.until(`(() => { const n = window.sagebrush.notebook;
      if (n.snapshot().cells.some((c) => /typed_frozen = 1/.test(c.code))) return !!n.saveFailure(n.docKey);
      const t = [...document.querySelectorAll("#cells .cell textarea")].find((x) => x.offsetParent);
      if (t) { t.focus(); t.select(); document.execCommand("insertText", false, "typed_frozen = 1"); }
      return false; })()`, 30_000).catch(() => {});
    await P.ev(`(() => { ${code} return true; })()`);
    await agents();
    await P.send("Page.removeScriptToEvaluateOnNewDocument", no2);
    await P.until(`${said}.length > 0`, 15_000).catch(() => {});
    const l = await P.ev(said), n = (await kept()).length;
    ok("OF6-frozen-" + how, l.length === 1 && (asks ? n === 1 && /Add it$/.test(l[0]) : n === 0 && /is kept as/.test(l[0])), { told: "out and in again, heard only once it was over: asked about", untold: "…and never heard of: asked about too", stayed: "…and nobody went: made at once" }[how], { l, n });
  }
  await older([], `localStorage.removeItem("sagebrush-signed-in-turns"), localStorage.removeItem("sagebrush-signed-in-count")`);
  }

  // ---- made apart: names of any length; many of them, all reached with the mouse
  const LOCKED = `document.querySelectorAll(".files-locked .files-apart a").length`;
  const DROP = `await new Promise((ok, no) => { const r = indexedDB.deleteDatabase("sagebrush-signed-out"); r.onsuccess = ok; r.onerror = no; });`;
  await blank();
  await ev(`localStorage.setItem("sagebrush-signed-in", ""); localStorage.removeItem("sagebrush-signed-out-boards"); ${DROP}
    const d = await db("sagebrush-signed-out", NOTEBOOKS);
    for (const [i, name] of ["a".repeat(195), "b".repeat(200), "文".repeat(195)].entries()) await put(d, "notebooks", { id: "long" + i, name, mode: "python", updated: 1600000000000 - i, cells: [{ id: "c", code: "1" }] });
    await put(d, "notebooks", { id: "ran", name: "Only a result", mode: "python", updated: 1500000000000, cells: [{ id: "c", code: "", outputs: [{ output_type: "stream", name: "stdout", text: "saved result" }] }] }); d.close();`);
  await agents(`${LOCKED} > 0`);
  const names = await P.ev(`(async () => { const got = [], click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) got.push(this.download); else click.call(this); };
    for (const a of document.querySelectorAll(".files-apart a[title^='Download']")) a.click();
    for (let i = 0; i < 30 && got.length < 4; i++) await new Promise((r) => setTimeout(r, 100));
    HTMLAnchorElement.prototype.click = click; return got; })()`);
  const long = names.filter((n) => /^(a|b){9}/.test(n));
  ok("OF9-names", long.length === 2 && long.every((n) => n.endsWith(".ipynb") && n.length <= 255), "a long name keeps its extension", long.map((n) => [n.length, n.slice(-10)]));
  // (really downloaded, as Chrome does it: it cancels one whose name is too long for a file)
  await B.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: saved });
  await P.ev(`([...document.querySelectorAll(".files-apart a[title^='Download']")].find((a) => a.textContent.startsWith("文")).click(), true)`);
  let on1 = [];
  for (let i = 0; i < 100 && !(on1 = readdirSync(saved).filter((n) => n.endsWith(".ipynb"))).length; i++) await new Promise((r) => setTimeout(r, 100));
  ok("OF9-download", on1.length === 1 && /^文{50,}\.ipynb$/.test(on1[0]) && JSON.parse(readFileSync(join(saved, on1[0]), "utf8")).cells.length === 1, "a name of 195 Chinese characters: it's downloaded, whole", on1.map((n) => [n.length, n.slice(-8)]));
  const size = (s) => new TextEncoder().encode(s).length, FAMILY = "👩‍👩‍👧‍👦", cuts = [["short.ipynb", (n) => n === "short.ipynb"], ["文".repeat(195) + ".ipynb", (n) => /^文{77}\.ipynb$/.test(n)], ["文".repeat(300) + ".board.json", (n) => /^文+\.board\.json$/.test(n)],
    [FAMILY.repeat(20) + ".txt", (n) => n === FAMILY.repeat(9) + ".txt"], ["x" + "e\u0301".repeat(200) + ".tex", (n) => /^x(e\u0301)+\.tex$/.test(n)], ["文".repeat(100), (n) => /^文{79}$/.test(n)], ["a." + "文".repeat(100), (n) => /^a\.文+$/.test(n)], ["e" + "\u0301".repeat(300) + ".md", (n) => /^e\u0301+\.md$/.test(n)]]
    .map(([name, right]) => [downloadName(name), right]).filter(([n, right]) => size(n) > 239 || !right(n)).map(([n]) => [size(n), n]);
  ok("OF9-cut", !cuts.length, "a name is cut to 239 bytes, before its extension and never within a character", cuts);
  ok("OF9-result", names.includes("Only a result.ipynb"), "a notebook with a result and no code is one of them", names.map((n) => n.slice(0, 20)));
  await blank();
  await ev(`localStorage.setItem("sagebrush-signed-out-boards", JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ id: (0x100000000000 + i).toString(16), title: "Board " + i, mode: "python", at: 1700000100000 + i })))); ${DROP}`);
  await agents(`${LOCKED} > 0`);
  const without = await P.ev(LOCKED);
  await blank();
  await ev(`(await db("sagebrush-signed-out", NOTEBOOKS)).close();`);
  await agents(`${LOCKED} > 0`);
  const empty = await P.ev(LOCKED);
  ok("OF9", without === 51 && empty === 51, "51 boards made while signed out: all listed, with no notebooks and with an empty store of them", [without, empty]);
  const last = `[...document.querySelectorAll(".files-locked .files-apart a")].at(-1)`, body = `document.querySelector("#side-files-body")`;
  const inSight = `(() => { const r = ${last}.getBoundingClientRect(), b = ${body}.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && document.elementFromPoint(r.x + 5, r.y + r.height / 2) === ${last}; })()`;
  const hid = await P.ev(inSight), at = await P.ev(`(() => { const b = ${body}.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: 100_000 });
  const reached = await P.until(inSight, 5_000).then(() => true, () => false);
  ok("OF9-scroll", !hid && reached, "more than fit: the mouse's wheel brings the last one in sight", { hid, reached });
  ok("OF-errors", !P.errors.length, "no error in the page", P.errors);
} catch (e) {
  fails++;
  console.log("FAIL OF: " + String(e?.stack ?? e).slice(0, 1500));
} finally {
  await B?.close().catch(() => {});
  server?.kill();
  rmSync(saved, { recursive: true, force: true });
}
console.log(fails ? `FAIL: ${fails} of ${checks} checks` : `ok: all ${checks} checks`);
process.exit(fails ? 1 : 0);
