// ci: web-runner-sync.1 order=59 runner=bun chrome
// Files of a host saved to this device, in the real page in headless Chromium against the assembled host with stand-ins
// for its agents, through a line that can be held up: Download in Files' menu and in a file's head, a folder as a .zip, a
// file too large to be shown (text, a PDF, a notebook, a board, LaTeX), how far it is, and Cancel; what was typed and isn't
// saved, in the file's own Download; what a .zip is without, said.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-download.mjs
import "../own-home.mjs";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { connect as dialTcp, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, until } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-host-download");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const root = mkdtempSync(join(tmpdir(), "sb-agents-hdown-")), home = join(root, "home"), saved = join(root, "saved");
mkdirSync(join(home, "proj", "data"), { recursive: true });
mkdirSync(saved);
writeFileSync(join(home, "proj", "data", "rain.csv"), "day,mm\n1,4\n");
const big = Buffer.alloc(70 * 2 ** 20 + 3);
for (let i = 0; i + 4 <= big.length; i += 4096) big.writeUInt32LE((i * 2654435761) >>> 0, i);
writeFileSync(join(home, "proj", "big.log"), big);
mkdirSync(join(home, "proj", "part"));
writeFileSync(join(home, "proj", "part", "yes.txt"), "yes\n"); writeFileSync(join(home, "proj", "part", "no.txt"), "no\n");
mkdirSync(join(home, "proj", "edit", "shut"), { recursive: true });
writeFileSync(join(home, "proj", "edit", "mine.csv"), "start\n"); writeFileSync(join(home, "proj", "edit", "shut", "shut.csv"), "start\n");
mkdirSync(join(home, "proj", "kinds"));
for (const n of ["paper.pdf", "long.csv", "n.ipynb", "b.board.json"]) writeFileSync(join(home, "proj", "kinds", n), "");
for (const n of ["big.ipynb", "big.board.json", "big.tex"]) { writeFileSync(join(home, "proj", "kinds", n), ""); truncateSync(join(home, "proj", "kinds", n), 66 * 2 ** 20 + 1); }
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
// (the line to it: held up while `held`, after `after` more bytes from the host)
let held = false, after = 0;
const line = createServer((a) => {
  const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1" });
  a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); a.on("close", () => b.destroy()); b.on("close", () => a.destroy());
  a.pipe(b);
  b.on("data", (d) => { after -= d.length; const go = () => { if (a.destroyed) return; if (held && after < 0) { setTimeout(go, 20); return; } a.write(d); b.resume(); }; b.pause(); go(); });
});
await new Promise((r) => line.listen(0, "127.0.0.1", r));
const B = await browser();
try {
  const P = await B.tab();
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  await B.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: saved });
  await P.navigate(`${origin}/agents/`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await P.navigate(`${origin}/agents/`);
  await P.ev(`(location.hash = ${JSON.stringify(H.transport.pairing().query.replace(/port=\d+/, `port=${line.address().port}`))}, true)`);
  await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click(), true)`);
  const LOC = JSON.stringify(`machine:${H.transport.keys.id}`);
  const row = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${LOC} && r.dataset.path === ${JSON.stringify(path)})`;
  const press = async (sel) => { await P.until(`!!(${sel})`); await P.ev(`((${sel}).click(), true)`); };
  const menu = async (path) => {
    await P.until(`!!${row(path)}`);
    await P.ev(`(() => { const r = ${row(path)}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
    return P.ev(`[...document.querySelectorAll(".ft-menu button")].map((b) => b.textContent)`);
  };
  const pick = () => P.ev(`([...document.querySelectorAll(".ft-menu button")].find((b) => b.firstElementChild.textContent === "Download")?.click(), true)`);
  const file = (n) => { const f = join(saved, n); return existsSync(f) && !readdirSync(saved).some((x) => /crdownload/.test(x)) ? readFileSync(f) : null; };
  const same = (n, want, ms = 30_000) => until(() => file(n)?.equals(want), ms);

  await P.until(`!!${row("/")} || !!${row("/proj")}`, 20_000);
  if (!(await seen(`!!${row("/proj")}`, 3000))) await press(row("/"));
  await press(row("/proj"));
  await press(row("/proj/data"));

  // ---- a small text file, in its menu and in its head
  const m = await menu("/proj/data/rain.csv");
  ok(m.includes("Download"), "a file's menu has Download", m);
  await pick();
  ok(await same("rain.csv", Buffer.from("day,mm\n1,4\n")), "…and it's saved, byte for byte", readdirSync(saved));
  rmSync(join(saved, "rain.csv"), { force: true });
  await press(row("/proj/data/rain.csv"));
  const HEAD = `document.querySelector("#artifacts .pane-host:not([hidden]) .place-head .host-dl")`;
  ok(await seen(`/day,mm/.test(document.querySelector("#artifacts")?.textContent ?? "") && !!${HEAD}`), "a text file's head has Download too");
  await P.ev(`(${HEAD}?.click(), true)`);
  ok(await same("rain.csv", Buffer.from("day,mm\n1,4\n")), "…which saves it", readdirSync(saved));

  // ---- a folder
  await menu("/proj/data");
  await pick();
  ok(await until(() => !!file("data.zip"), 20_000), "a folder: saved as a .zip", readdirSync(saved));
  const names = file("data.zip") && execFileSync("python3", ["-I", "-c", "import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(z.namelist(), z.read('data/rain.csv'))", join(saved, "data.zip")]).toString().trim();
  ok(names === "['data/', 'data/rain.csv'] b'day,mm\\n1,4\\n'", "…with its files", names);

  // ---- one too large to be shown
  await press(row("/proj/big.log"));
  const ART = `(document.querySelector("#artifacts .pane-host:not([hidden]) .place-body")?.innerText ?? "")`;
  ok(await seen(`/Too large to open here \\(70 MB\\)/.test(${ART})`, 30_000), "too large to be shown: said, with its size", await P.ev(ART));
  ok(!(await P.ev(`/Try again|can't be reached/.test(document.querySelector("#artifacts").innerText + (document.querySelector(".pane-bar:not([hidden])")?.innerText ?? ""))`)), "…without a Try again that never helps");
  // (slow after a few MB: how far it is, and Cancel, pressed as a person does, its row moving on all the while)
  const BIG = `document.querySelector("#artifacts .pane-host:not([hidden]) .place-body .host-dl")`, STRIP = `document.querySelector("#side-files .ft-transfer")`;
  held = true; after = 6 * 2 ** 20;
  const drip = setInterval(() => { after = Math.max(after, 0) + 40_000; }, 20);
  await P.ev(`(${BIG}?.click(), true)`);
  ok(await seen(`/Downloading big\\.log: [\\d.]+ MB of 70 MB/.test(${STRIP}?.innerText ?? "")`, 8000) && /^\d+%$/.test(await P.ev(`${BIG}?.textContent`)), "on its way: how far, in Files and on the button", await P.ev(`[${STRIP}?.innerText, ${BIG}?.textContent]`));
  const [x, y] = await P.ev(`(() => { const r = ${STRIP}?.querySelector(".ft-transfer-cancel").getBoundingClientRect(); return r ? [r.x + r.width / 2, r.y + r.height / 2] : [0, 0]; })()`);
  await P.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));
  await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  ok(await seen(`!${STRIP} && ${BIG}?.textContent === "Download"`, 2000), "Cancel: stopped at once", await P.ev(`[${STRIP}?.innerText, ${BIG}?.textContent]`));
  clearInterval(drip); held = false;
  await new Promise((r) => setTimeout(r, 1500));
  ok(!file("big.log"), "…and nothing saved", readdirSync(saved));
  await P.ev(`(${BIG}?.click(), true)`);
  ok(await same("big.log", big, 90_000), "downloaded whole, larger than the page shows", { bytes: file("big.log")?.length, sha: file("big.log") && createHash("sha256").update(file("big.log")).digest("hex") });

  // ---- what a .zip is without: said, by name
  const SAID = `[...document.querySelectorAll("#toast, .toast")].map((t) => t.textContent).join(" | ")`;
  if (process.getuid?.() !== 0) {
    chmodSync(join(home, "proj", "part", "no.txt"), 0);
    await menu("/proj/part");
    await pick();
    ok(await until(() => !!file("part.zip"), 20_000) && (await seen(`/part\\.zip was saved without no\\.txt \\(can't be read\\)/.test(${SAID})`, 5000)), "a folder with a file that can't be read: saved, and the toast names it", await P.ev(SAID));
  }

  // ---- the editor's Download is what's on the screen, saved there or not
  const edit = async () => { await press(`document.querySelector("#artifacts .pane-host:not([hidden]) .place-head .mode-toggle:not([hidden]):not(.place-copy):not(.place-reload)")`); await P.until(`!!document.querySelector("#artifacts .pane-host:not([hidden]) .code-edit")`); };
  const type = (text) => P.ev(`(() => { const t = document.querySelector("#artifacts .pane-host:not([hidden]) .code-edit"); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const BAR = `(document.querySelector(".pane-bar:not([hidden])")?.innerText ?? "")`;
  const opened = (text) => seen(`(document.querySelector("#artifacts .pane-host:not([hidden]) .place-body")?.textContent ?? "").includes(${JSON.stringify(text)})`);
  const mine = join(home, "proj", "edit", "mine.csv");
  await press(row("/proj/edit"));
  await press(row("/proj/edit/shut"));
  await press(row("/proj/edit/mine.csv"));
  await opened("start");
  await edit();
  // (typed first, so what comes next is a change elsewhere to a file with text that isn't saved)
  await type("mine\n");
  writeFileSync(mine, "other\n");
  ok(await seen(`/changed elsewhere/.test(${BAR})`), "(typed over a file that changed elsewhere: asked)", await P.ev(BAR));
  await P.ev(`(${HEAD}?.click(), true)`);
  ok(await same("mine.csv", Buffer.from("mine\n"), 8000), "Download then: what's on the screen, not what's in the file", String(file("mine.csv")));
  ok(readFileSync(mine, "utf8") === "other\n", "\u2026and theirs isn't written over");
  if (process.getuid?.() !== 0) {
    chmodSync(join(home, "proj", "edit", "shut"), 0o555);
    await press(row("/proj/edit/shut/shut.csv"));
    await opened("start");
    await edit();
    await type("mine too\n");
    ok(await seen(`/^Not saved/.test(${BAR})`), "(typed where nothing can be saved: said)", await P.ev(BAR));
    await P.ev(`(${HEAD}?.click(), true)`);
    ok(await same("shut.csv", Buffer.from("mine too\n"), 8000), "Download then: what's on the screen too", String(file("shut.csv")));
    chmodSync(join(home, "proj", "edit", "shut"), 0o755);
  }

  // ---- open, and too large since: said, with one Download, of the file as it is now; smaller again: shown
  const DLS = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .host-dl")].filter((b) => b.offsetParent && b.textContent === "Download")`;
  const grown = Buffer.alloc(66 * 2 ** 20 + 1);
  await press(row("/proj/kinds"));
  const kinds = join(home, "proj", "kinds");
  for (const [n, small, looks] of [
    ["paper.pdf", "%PDF-1.4\nsmall\n", `!!document.querySelector("#artifacts .pane-host:not([hidden]) .host-pdf")`],
    ["long.csv", "a,b\n1,2\n", `/1,2/.test(document.querySelector("#artifacts .pane-host:not([hidden]) .place-body")?.textContent ?? "")`],
    ["n.ipynb", JSON.stringify({ cells: [{ cell_type: "code", id: "c1", source: "1+1", metadata: {}, outputs: [], execution_count: null }], metadata: {}, nbformat: 4, nbformat_minor: 5 }), `!!document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell")?.offsetParent`],
    ["b.board.json", JSON.stringify({ version: 1, blocks: [] }), `!!document.querySelector("#artifacts .pane-host:not([hidden]) .board-frame")?.offsetParent`],
  ]) {
    writeFileSync(join(kinds, n), small);
    await press(row(`/proj/kinds/${n}`));
    ok(await seen(looks, 30_000), `${n}: shown while it's small`);
    writeFileSync(join(kinds, n), grown);
    ok(await seen(`/Too large to open here \\(66 MB\\)/.test(${ART}) && ${DLS}.length === 1`, 20_000) && !(await P.ev(`/can't be reached/.test(${BAR})`)), `${n}, too large since: said, with one Download`, await P.ev(`[${ART}.slice(0, 200), ${DLS}.length, ${BAR}]`));
    await P.ev(`(${DLS}[0]?.click(), true)`);
    ok(await same(n, grown, 60_000), "\u2026of the file as it is now", file(n)?.length);
    writeFileSync(join(kinds, n), small);
    ok(await seen(`${looks} && !/Too large/.test(${ART})`, 20_000), "\u2026small again: shown", await P.ev(`${ART}.slice(0, 200)`));
  }
  // ---- too large while it's edited: no field till it can be edited again, whatever is pressed
  const FIELD = `!!document.querySelector("#artifacts .pane-host:not([hidden]) :is(.code-edit, .mb, .me)")`;
  const RELOAD = `document.querySelector("#artifacts .pane-host:not([hidden]) .place-head .place-reload:not([hidden])")`;
  const large = `/Too large to open here \\(66 MB\\)/.test(${ART}) && ${DLS}.length === 1`;
  for (const n of ["notes.csv", "notes.md"]) {
    const f = join(kinds, n);
    writeFileSync(f, "first line\n");
    await press(row(`/proj/kinds/${n}`));
    await opened("first line");
    await press(`document.querySelector("#artifacts .pane-host:not([hidden]) .place-head .mode-toggle:not([hidden]):not(.place-copy):not(.place-reload)")`);
    ok(await seen(FIELD), `(${n}: in the editor)`);
    writeFileSync(f, grown);
    ok(await seen(`${large} && !${FIELD}`, 20_000), `${n}, too large while it's edited: said, with one Download, and no field`, await P.ev(`[${ART}.slice(0, 200), ${DLS}.length, ${FIELD}]`));
    ok(await P.ev(`(() => { const b = ${RELOAD}; b?.click(); return !!b; })()`), "(Reload pressed)");
    await new Promise((r) => setTimeout(r, 1500));
    ok(await P.ev(`${large} && !${FIELD}`), "\u2026Reload: still said, with its Download, and no field", await P.ev(`[${ART}.slice(0, 200), ${DLS}.length, ${FIELD}]`));
    writeFileSync(f, "small again\n");
    await opened("small again");
    ok(await seen(`${FIELD} && !/Too large/.test(${ART})`, 20_000), "\u2026small again: in the editor, with its text", await P.ev(`[${ART}.slice(0, 200), ${FIELD}]`));
  }
  // (too large from the start)
  for (const n of ["big.ipynb", "big.board.json", "big.tex"]) {
    await press(row(`/proj/kinds/${n}`));
    ok(await seen(`/Too large to open here \\(66 MB\\)/.test(${ART}) && ${DLS}.length === 1`, 30_000), `${n}, too large when it's opened: said, with one Download`, await P.ev(`[${ART}.slice(0, 200), ${DLS}.length, ${BAR}]`));
    await P.ev(`(${DLS}[0]?.click(), true)`);
    ok(await same(n, grown, 60_000), "\u2026which saves it", file(n)?.length);
  }
  writeFileSync(join(kinds, "big.tex"), "\\documentclass{article}\\begin{document}small now\\end{document}\n");
  ok(await seen(`!/Too large/.test(${ART}) && /small now/.test(document.querySelector("#artifacts .pane-host:not([hidden]) .tex-frame")?.contentDocument?.querySelector(".tex-src")?.value ?? "")`, 30_000), "a .tex that's small again: opened", await P.ev(`${ART}.slice(0, 200)`));
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 500));
} finally {
  try { H.stop(); } catch {}
  await B.close();
  line.close();
  dist?.kill("SIGKILL");
  try { chmodSync(join(home, "proj", "edit", "shut"), 0o755); } catch {}
  rmSync(root, { recursive: true, force: true });
}
done();
