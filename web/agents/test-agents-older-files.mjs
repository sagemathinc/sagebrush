// ci: web-artifacts-files.1 order=28 runner=bun chrome
// What a browser kept before its files were listed, or while they were closed, on the Agents page (page/older-files.ts), in
// headless Chrome on the built page: notebooks, a data file and boards of the notebook page's from before there was a list
// are listed, once each however often the page is opened, their stored records as they were; what was typed in a page of
// this tab that couldn't open the files is a notebook of its own, once, and stays where it was if it can't be written; what
// was made while an account's files were closed is shown then, and never among that account's files.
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
  ok("OF1-kept", (await stored()) === before, "their stored records are as they were");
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
  ok("OF3-said", await P.ev(`/kept as "First steps \\(your changes/.test(document.querySelector("#toast").textContent) && sessionStorage.getItem("sagebrush-typed") === null`), "…it's said, and no longer kept apart");
  // (another tab opened from this one begins with a copy of what it kept)
  await blank();
  await P.ev(`(sessionStorage.setItem("sagebrush-typed", ${J(J(KEPT))}), true)`);
  await agents();
  const twice = await settled(5);
  ok("OF3-once", twice.length === 5, "the same kept text again, a second tab's: no second notebook", twice);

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
    [...document.querySelectorAll(".files-apart a")][1].click(); URL.createObjectURL = was; HTMLAnchorElement.prototype.click = click;
    return [name, JSON.parse(await blob.text()).cells.map((c) => [].concat(c.source).join(""))]; })()`);
  ok("OF4-file", J(file) === J(["While signed out.ipynb", ["1 + 1"]]), "a click on the notebook downloads it, whole", file);
  // (the account in again: its own files, and nothing of what was made without it)
  await blank();
  await P.ev(`(localStorage.setItem("sagebrush-signed-in", "someone"), true)`);
  await agents();
  const its = await settled(5);
  ok("OF5", J(its) === J(twice) && !(await P.ev(`!!document.querySelector(".files-apart")`)), "the account in again: its own files alone", its);
  ok("OF5-kept", await ev(`const d = await db("sagebrush-signed-out"), r = await get(d, "notebooks", "apart1"); d.close(); return r?.cells[0].code === "1 + 1" && !!localStorage.getItem("sagebrush-signed-out-board:local:ba9876543210");`), "…and what was made apart is still kept");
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
