// ci: web-browser/notebook order=32
// A manual interact (auto_update=False) on the notebook page and in the LaTeX preview, with a kernel
// that only records its calls: an edit runs nothing, the click of Run Interact sends every value once. A control
// nobody moved sends its exact start, and a click while a run is under way waits with the values at the click.
//   node web/test-interact-manual.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const dir = mkdtempSync(join(tmpdir(), "sb-imanual-"));
let text = "";
try {
  execFileSync(process.env.BUN ?? "bun", ["build", fileURLToPath(new URL("./test-interact-manual-page.js", import.meta.url)), "--target=browser", "--format=iife", "--outfile=" + join(dir, "page.js")], { stdio: ["ignore", "ignore", "inherit"] });
  writeFileSync(join(dir, "page.html"), '<!doctype html><meta charset="utf-8"><body><script src="page.js"></script></body>');
  text = execFileSync(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--allow-file-access-from-files", "--user-data-dir=" + join(dir, "profile"), "--virtual-time-budget=20000", "--dump-dom", "file://" + join(dir, "page.html")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 });
} finally {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
const ok = /<body>\s*manual controls passed/.test(text);
console.log((ok ? "ok   " : "FAIL ") + "an edit waits for Run Interact, which sends every value once; an untouched control its exact start; a queued click its own values" + (ok ? "" : ": " + text.slice(text.lastIndexOf("<body>")).slice(0, 1500)));
if (!ok) process.exitCode = 1;
