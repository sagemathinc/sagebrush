// ci: web-hosts.1 order=72 runner=bun chrome
// Text typed in a .tex that isn't in its file, as another version of the LaTeX editor leaves it in this browser (two databases,
// and the page's records of typed text: workspace/hostlink/tex-kept.ts, latex/kept.ts), in headless Chrome on the built page
// with an assembled host: opening the file finds it, however old it is; it's saved over the text it was typed on, asked about
// over another, and gone from there once it's kept elsewhere; another account's is left alone; neither database is made.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-tex-kept.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-tex-kept"), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), DAY = 86_400_000;
const tex = (body) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`, sha = (t) => createHash("sha256").update(t).digest("hex");
const home = mkdtempSync(join(tmpdir(), "sb-tex-kept-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, there = (n) => readFileSync(join(home, "proj", n), "utf8");
const written = async (n, words) => { for (let i = 0; i < 100 && !there(n).includes(words); i++) await sleep(100); return there(n).includes(words); };
mkdirSync(join(home, "proj"));
process.env.STUB_LOG = join(home, "stub.log");
let server, B, H;
try {
  const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port, origin = `http://127.0.0.1:${port}`;
  H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
  const HOST = `machine:${H.transport.keys.id}`, ORIG = tex("The text.");
  for (const n of ["same.tex", "other.tex"]) writeFileSync(join(home, "proj", n), ORIG);
  B = await browser();
  const P = await B.tab(), seen = (expr, ms = 20_000) => P.until(expr, ms).then(() => true, () => false);
  const go = async (path, ready) => { await P.ev("(window.__was = 1, true)"); await P.send("Page.navigate", { url: `${origin}${path}` }); await P.until(`!window.__was && document.readyState === "complete" && (${ready})`, 60_000); };
  const agents = () => go(`/agents/?home&n=${Math.random()}`, "!!window.__pageFiles?.w"), away = () => go("/agents/connect/", "true");
  const W = "window.__pageFiles.w";
  const make = (path, t = ORIG) => P.ev(`(async () => (await ${W}.create(${J(path)}, { content: new TextEncoder().encode(${J(t)}) }), (await ${W}.stat(${J(path)})).fid))()`);
  const text = (p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content))`);
  const F = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.querySelector("iframe.tex-frame")`, D = `${F}?.contentDocument`, SRC = `${D}?.querySelector(".tex-src")`;
  const MINE = `[...(${D}?.querySelectorAll("button") ?? [])].find((b) => b.className === "tex-mine" && b.offsetParent)`, SAYS = `${D}?.querySelector(".tex-page")?.innerText ?? ""`;
  const row = (place, p) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.path === ${J(p)} && (r.dataset.place ?? "browser") === ${J(place)})`;
  const open = async (place, p) => {
    await P.until(`!!${row(place, p)}`, 20_000);
    await P.ev(`(${row(place, p)}.click(), true)`);
    await P.until(`${F}?.title === ${J(p.split("/").pop())} && !!${D}?.querySelector(".tex-page[data-view]") && !!${SRC} && !${SRC}.readOnly`, 60_000);
  };
  /** The databases as the other version makes them, with `rows`: [database, row]. */
  const put = (rows) => P.ev(`(async () => { for (const [name, row] of ${J(rows)}) await new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: ["file", "id"] }); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction("drafts", "readwrite"); t.objectStore("drafts").put(row); t.oncomplete = () => { r.result.close(); ok(); }; }; }); return true; })()`);
  const kept = () => P.ev(`(async () => { const out = []; for (const { name } of await indexedDB.databases()) if (/^sagebrush-tex-kept/.test(name)) out.push(...await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => { const q = r.result.transaction("drafts").objectStore("drafts").getAll(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; })); return out; })()`);
  const DB = "sagebrush-tex-kept", OWN = DB + "-own", draft = (n) => `d-${String(n).padStart(12, "0")}`;
  const mine = (words) => ORIG.replace("The text.", `${words} The text.`);
  const its = (file, n, o) => ({ file: J(file), id: draft(n), at: Date.now() - 60_000, place: file[0], text: mine(`Typed ${n}.`), base: sha(ORIG), sent: null, old: 0, ...o });

  await agents();
  ok(!(await P.ev(`indexedDB.databases().then((l) => l.some((d) => /^sagebrush-tex-kept/.test(d.name)))`)), "(nothing kept: no such database)");
  const fid = {};
  for (const n of ["one", "old", "asked", "earlier", "theirs", "record", "two"]) fid[n] = await make(`/${n}.tex`);
  await open("browser", "/one.tex"); await sleep(500);
  ok(!(await P.ev(`indexedDB.databases().then((l) => l.some((d) => /^sagebrush-tex-kept/.test(d.name)))`)), "…and opening a .tex makes none");
  await away();
  await put([
    [OWN, its(["browser", fid.one], 1)], [OWN, its(["browser", fid.old], 2, { at: Date.now() - 45 * DAY })], [OWN, its(["browser", fid.asked], 3, { base: sha("another"), later: { x: 1 } })],
    [OWN, its(["browser", fid.earlier], 4, { old: 1 })], [DB, its(["browser", fid.theirs], 5, { of: "f".repeat(64) })],
    // (typed on from another draft, whose own text is an earlier one)
    [OWN, its(["browser", fid.two], 6, { at: Date.now() - 90_000 })], [OWN, its(["browser", fid.two], 7, { was: [{ id: draft(6), at: Date.now() - 80_000 }] })],
  ]);
  const rec = "sb-host-file-kept:" + J(["browser", "/record.tex", draft(10)]);
  await P.ev(`(localStorage.setItem(${J(rec)}, ${J(J({ text: mine("Typed 10."), base: sha(ORIG), old: 0, fid: fid.record, at: Date.now() - 60_000 }))}), true)`);
  await agents();

  // ---- over the text it was typed on
  for (const [n, k, what] of [["one", 1, "typed on the file's text"], ["old", 2, "45 days old"], ["two", 7, "typed on from an earlier draft"], ["record", 10, "in the page's record only"]]) {
    await open("browser", `/${n}.tex`);
    const back = await seen(`(${SRC}?.value ?? "").includes("Typed ${k}. The text.")`), saved = await seen(`${W}.read("/${n}.tex").then((r) => new TextDecoder().decode(r.content).includes("Typed ${k}. The text."))`);
    ok(back && saved && !(await P.ev(`!!${MINE}`)), `${what}: it's in the editor, and saved, with nothing asked`, [back, saved, await P.ev(SAYS)]);
  }
  await sleep(500);
  let l = await kept();
  ok(!l.some((r) => [1, 2, 6, 7].map(draft).includes(r.id)) && (await P.ev(`localStorage.getItem(${J(rec)})`)) === null, "…and gone from where it was kept", l.map((r) => r.id));

  // ---- over another
  for (const [n, k, what] of [["asked", 3, "typed on another text of the file"], ["earlier", 4, "not the last text typed"]]) {
    await open("browser", `/${n}.tex`);
    ok((await seen(`(${SRC}?.value ?? "").includes("Typed ${k}.") && !!${MINE}`)) && (await text(`/${n}.tex`)) === ORIG, `${what}: it's shown and asked about, and the file is as it was`, [await P.ev(`${SRC}?.value`), await P.ev(SAYS)]);
  }
  await agents(); await open("browser", "/asked.tex");
  ok((await seen(`(${SRC}?.value ?? "").includes("Typed 3.") && !!${MINE}`)) && (await text("/asked.tex")) === ORIG, "…loaded again without an answer: asked again", await P.ev(SAYS));
  await P.ev(`(${MINE}.click(), true)`);
  ok(await seen(`${W}.read("/asked.tex").then((r) => new TextDecoder().decode(r.content).includes("Typed 3."))`), "…Keep mine: it's saved", await text("/asked.tex"));
  await open("browser", "/theirs.tex"); await sleep(2500);
  l = await kept();
  ok((await P.ev(`${SRC}.value`)) === ORIG && l.some((r) => r.id === draft(5)), "another account's: not shown, and still there", l.map((r) => r.id));

  // ---- a host's
  await go(`/agents/?speed=20&n=1#${H.transport.pairing().query}`, "true");
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`, 20_000);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  const named = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${J(HOST)} && r.dataset.path.split("/").pop() === ${J(n)})`;
  await P.until(`!!${named("proj")}`, 20_000); await P.ev(`(${named("proj")}.click(), true)`); await P.until(`!!${named("same.tex")}`, 20_000);
  const [SAME, OTHER] = await P.ev(`[${named("same.tex")}.dataset.path, ${named("other.tex")}.dataset.path]`);
  await put([[DB, its([HOST, SAME], 8)], [DB, its([HOST, OTHER], 9, { base: null })]]);
  await open(HOST, SAME);
  ok((await seen(`(${SRC}?.value ?? "").includes("Typed 8.")`)) && (await written("same.tex", "Typed 8.")), "in a host's file: it's in the editor, and saved there", [await P.ev(`${SRC}?.value`), there("same.tex")]);
  await open(HOST, OTHER);
  ok((await seen(`(${SRC}?.value ?? "").includes("Typed 9.") && !!${MINE}`)) && there("other.tex") === ORIG, "…over a text that isn't known: asked about", [await P.ev(SAYS), there("other.tex")]);
  await sleep(500);
  l = await kept();
  ok(J(l.map((r) => r.id)) === J([draft(5)]), "…and only the other account's is left there", l.map((r) => r.id));

  // ---- forgetting that host: asked about each text that goes, and where it can't be told
  const PAPER = SAME.replace("same.tex", "paper.tex"), note = "sb-host-file-kept:" + J([HOST, SAME.replace("same.tex", "notes.txt"), "closed"]);
  await put([[DB, its([HOST, PAPER], 11)]]);
  /** What `press` asks (answered no), with the databases as they are, or unreadable. */
  const asks = (press, unreadable) => P.ev(`(async () => { const c = window.confirm, open = IDBFactory.prototype.open, l = []; window.confirm = (t) => (l.push(t), false);
    if (${J(unreadable ?? "")}) IDBFactory.prototype.open = function (n, ...v) { if (!/^sagebrush-tex-kept/.test(n)) return open.call(this, n, ...v); if (${J(unreadable ?? "")} === "fails") throw new Error("no"); return {}; };
    try { (${press}).click(); for (let i = 0; i < 100 && !l.length; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 200)); } finally { window.confirm = c; IDBFactory.prototype.open = open; }
    return l; })()`);
  const forgets = async (where, press) => {
    await P.ev(`(localStorage.setItem(${J(note)}, ${J(J({ text: "x", base: null, at: Date.now() }))}), true)`);
    const both = await asks(press);
    ok(both.length === 1 && /notes\.txt isn't saved there yet/.test(both[0]) && /typed in a \.tex file is only in this browser/.test(both[0]), `${where}: a text file's and a .tex's are both named`, both);
    await P.ev(`(localStorage.removeItem(${J(note)}), true)`);
    for (const how of ["fails", "never answers"]) {
      const q = await asks(press, how);
      ok(q.length === 1 && /can't tell now whether text you typed in \.tex files is only here/.test(q[0]), `…a read of the databases that ${how}: asked, and that there may be some is said`, q);
    }
    ok((await kept()).some((r) => r.id === draft(11)) && (await P.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1")).length`)) === 1, "…and no leaves the text and the host");
  };
  await agents(); await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 20_000);
  await P.ev(`(document.querySelector("#threads .thost .thost-name").click(), true)`);
  const FORGET = `[...document.querySelectorAll("dialog.host-page-dlg[open] button")].find((b) => b.textContent === "Forget this host")`;
  await P.until(`!!${FORGET}`, 10_000);
  await forgets("Forget in the host's window", FORGET);
  await P.ev(`(localStorage.setItem("sb-ui", "classic"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go("/agents/?speed=20&ui=classic", `!!document.querySelector("#sb-hosts-btn")`);
  await P.ev(`(document.querySelector("#sb-hosts-btn").click(), true)`); await P.until(`!!document.querySelector("dialog.sb-hosts-dlg .sb-forget")`, 10_000);
  await forgets("Forget in the list of hosts", `document.querySelector("dialog.sb-hosts-dlg .sb-forget")`);
  ok(!P.errors.length, "no error in the page", P.errors);
} catch (e) { ok(false, "stopped", String(e?.stack ?? e).slice(0, 1200)); } finally {
  await B?.close().catch(() => {});
  try { H?.stop(); } catch {}
  server?.kill();
  rmSync(home, { recursive: true, force: true });
}
done();
