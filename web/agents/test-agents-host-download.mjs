// ci: web-runner-sync.1 order=59 runner=bun chrome
// Files of a host saved to this device, in the real page in headless Chromium against the assembled host with stand-ins
// for its agents, through a line that can be held up: Download in Files' menu and in a file's head, a folder as a .zip, a
// file too large to be shown, how far it is, and Cancel.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-download.mjs
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  const HEAD = `document.querySelector("#artifacts .place-head .host-dl")`;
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
  const ART = `(document.querySelector("#artifacts .place-body")?.innerText ?? "")`;
  ok(await seen(`/Too large to open here \\(70 MB\\)/.test(${ART})`, 30_000), "too large to be shown: said, with its size", await P.ev(ART));
  ok(!(await P.ev(`/Try again|can't be reached/.test(document.querySelector("#artifacts").innerText + (document.querySelector(".pane-bar:not([hidden])")?.innerText ?? ""))`)), "…without a Try again that never helps");
  // (slow after a few MB: how far it is, and Cancel, pressed as a person does, its row moving on all the while)
  const BIG = `document.querySelector("#artifacts .place-body .host-dl")`, STRIP = `document.querySelector("#side-files .ft-transfer")`;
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
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 500));
} finally {
  try { H.stop(); } catch {}
  await B.close();
  line.close();
  dist?.kill("SIGKILL");
  rmSync(root, { recursive: true, force: true });
}
done();
