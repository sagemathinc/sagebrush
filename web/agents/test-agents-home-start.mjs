// ci: web-runner-sync.1 order=61 runner=bun chrome
// Sagebrush (the brand) pressed with a file open on Home, in the real page in headless Chromium: Home's start, with its
// buttons, the file still open and one press away; Back shows it again.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-home-start.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-home-start");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const B = await browser();
try {
  const P = await B.tab();
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  await P.navigate(`${origin}/agents/?home`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  await P.navigate(`${origin}/agents/?home`);
  const START = `getComputedStyle(document.querySelector("#home")).display !== "none" && !!document.querySelector("#home [data-home=latex]")?.getClientRects().length`;
  const FILE = `document.body.classList.contains("has-artifact") && !!document.querySelector("#artifacts [data-tab]")`;
  const click = (q) => P.ev(`(document.querySelector(${JSON.stringify(q)}).click(), true)`);
  await click("#home [data-home=notebook]");
  await P.until(FILE, 20_000);
  const first = `document.querySelector("#artifacts .pane-host:not([hidden]) .file-body:not(.nb-opening) .nb-root .cell .ed textarea")`;
  await P.until(`!!${first}`, 20_000);
  await P.send("Input.insertText", { text: "x = 1" });
  ok(await P.ev(`document.activeElement === ${first} && ${first}.value === "x = 1"`), "New notebook: typing goes straight into its first cell", await P.ev("document.activeElement.tagName"));
  const nb = await P.ev(`document.querySelector("#artifacts [data-tab]").dataset.tab`);
  await click("#brand");
  ok(await seen(`${START} && !(${FILE})`, 3000), "pressed with a file open on Home: Home's start, its buttons there to press", await P.ev(`location.search`));
  const named = await P.ev(`document.querySelector("#home-open")?.innerText`);
  ok(!(await P.ev(`new URLSearchParams(location.search).has("file")`)) && /^Open now:/.test(named) && named.includes(nb.split("/").pop()), "…the file still open, and named there", named);
  await P.ev(`(history.back(), true)`);
  ok(await seen(`${FILE} && !(${START}) && new URLSearchParams(location.search).get("file") === ${JSON.stringify(nb)}`, 3000), "Back: the file again", await P.ev(`location.search`));
  await click("#brand");
  await seen(START, 3000);
  await P.ev(`(document.querySelector("#home-open button")?.click(), true)`);
  ok(await seen(`${FILE} && !(${START})`, 3000), "its name there: the file again");
  await click("#brand");
  await seen(START, 3000);
  await click("#home [data-home=latex]");
  ok(await seen(`${FILE} && document.querySelectorAll("#artifacts [data-tab]").length === 2`, 20_000), "a LaTeX document made there next: both are tabs", await P.ev(`document.querySelectorAll("#artifacts [data-tab]").length`));
  await click("#new");
  await P.until(`!document.body.classList.contains("file-main")`);
  await click("#brand");
  ok(await seen(FILE, 5000), "from a chat, as before: Home as it was left, with its file");
  // (a phone: Home's words and buttons have its width)
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await click("#brand");
  const start = await seen(START, 5000);
  const room = await P.ev(`(() => { const h = document.querySelector("#home"), c = getComputedStyle(h); return [parseFloat(c.paddingLeft), parseFloat(c.paddingRight), h.scrollWidth - h.clientWidth]; })()`);
  ok(start && room[0] <= 20 && room[1] <= 20 && room[2] <= 0, "on a phone, Home has narrow margins and nothing wider than the screen", { start, room });
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 500));
} finally {
  await B.close();
  dist?.kill("SIGKILL");
}
done();
