// ci: web-artifacts-files.1 order=28 runner=bun chrome
// What a browser kept before its files were listed, or while they were closed, on the Agents page (page/older-files.ts), in
// headless Chrome on the built page: notebooks, a data file and boards of the notebook page's from before there was a list
// are listed, once each however often the page is opened, the notebooks' and boards' stored records as they were (a data
// file's bytes are moved beside the list); what was typed in a page of this tab that couldn't open the files is a notebook of
// its own, once, under sync's journal too, each said with its own Open; what was made while an account's files were closed is
// shown then, all of it, and is never among that account's files without the person's word.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-older-files.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let fails = 0, checks = 0;
const ok = (id, c, msg, detail) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : ""}`); };

let server, B;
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
  await P.ev(`(${press("signed out")}, true)`);
  const asked = await settled(6), extra = asked.filter((p) => !twice.includes(p));
  ok("OF6-add", extra.length === 1 && /while_signed_out = 42/.test(await P.ev(`window.__pageFiles.w.read(${J(extra[0] ?? "/")}).then((r) => r.content.cells.map((c) => c.code).join(), String)`)) && (await kept()).length === 0, "…and pressed, it's a notebook there", asked);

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
    sessionStorage.setItem("sagebrush-typed", JSON.stringify(["First", "Second"].map((name, i) => ({ id: "c" + i, doc: { id: "x" + i, rev: 1, name, mode: "python", cells: [{ id: "c1", code: "x = " + i }] }, seen: { n: 0, who: "" }, apart: false }))));
    return true;`);
  await agents();
  await settled(8);
  await agents();
  const both = ["First", "Second"].map((n) => `/${n} (your changes, not saved there).ipynb`), under = await settled(8);
  ok("OF7", on && both.every((p) => under.includes(p)) && under.length === asked.length + 2 && (await kept()).length === 0, "sync's journal on: what was typed is a notebook, once, and no longer kept apart", under);
  await blank();
  await P.ev(`(sessionStorage.setItem("sagebrush-typed", JSON.stringify(["Third", "Fourth"].map((name, i) => ({ id: "d" + i, doc: { id: "y" + i, rev: 1, name, mode: "python", cells: [{ id: "c1", code: "y = " + i }] }, seen: { n: 0, who: "" }, apart: false })))), true)`);
  await agents();
  await P.until(`${said}.length === 2`, 15_000).catch(() => {});
  const lines = await P.ev(said);
  ok("OF8", lines.length === 2 && /"Third /.test(lines[0]) && /"Fourth /.test(lines[1]) && lines.every((x) => /Open$/.test(x)), "two brought in at once: each is said, with its own Open", lines);
  await P.ev(`(${press('"Third ')}, true)`);
  const opens = await P.until(`/y = 0/.test([...document.querySelectorAll("#artifacts .cell")].map((c) => c.textContent).join(" "))`, 30_000).then(() => true, () => false);
  ok("OF8-open", opens, "…and the first one's Open opens it, under the journal", await P.ev(`document.querySelector("#artifacts")?.textContent.slice(0, 300)`));

  // ---- made apart: names of any length; many of them, all reached with the mouse
  const LOCKED = `document.querySelectorAll(".files-locked .files-apart a").length`;
  const DROP = `await new Promise((ok, no) => { const r = indexedDB.deleteDatabase("sagebrush-signed-out"); r.onsuccess = ok; r.onerror = no; });`;
  await blank();
  await ev(`localStorage.setItem("sagebrush-signed-in", ""); localStorage.removeItem("sagebrush-signed-out-boards"); ${DROP}
    const d = await db("sagebrush-signed-out", NOTEBOOKS);
    for (const [i, name] of ["a".repeat(195), "b".repeat(200)].entries()) await put(d, "notebooks", { id: "long" + i, name, mode: "python", updated: 1600000000000 - i, cells: [{ id: "c", code: "1" }] });
    await put(d, "notebooks", { id: "ran", name: "Only a result", mode: "python", updated: 1500000000000, cells: [{ id: "c", code: "", outputs: [{ output_type: "stream", name: "stdout", text: "saved result" }] }] }); d.close();`);
  await agents(`${LOCKED} > 0`);
  const names = await P.ev(`(async () => { const got = [], click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) got.push(this.download); else click.call(this); };
    for (const a of document.querySelectorAll(".files-apart a[title^='Download']")) a.click();
    for (let i = 0; i < 30 && got.length < 3; i++) await new Promise((r) => setTimeout(r, 100));
    HTMLAnchorElement.prototype.click = click; return got; })()`);
  const long = names.filter((n) => /^(a|b){9}/.test(n));
  ok("OF9-names", long.length === 2 && long.every((n) => n.endsWith(".ipynb") && n.length <= 200), "a long name keeps its extension", long.map((n) => [n.length, n.slice(-10)]));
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
}
console.log(fails ? `FAIL: ${fails} of ${checks} checks` : `ok: all ${checks} checks`);
process.exit(fails ? 1 : 0);
