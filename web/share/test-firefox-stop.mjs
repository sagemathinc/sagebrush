// ci: inline (ci.yml's webkit job, after the Firefox runner check)
// PLAYWRIGHT=<playwright's dir> node web/share/test-firefox-stop.mjs
// #26771: Stop in Firefox could miss the flag for seconds in a tight loop.
// The page then restarted Python. Check the interpreter and the variable,
// including after the loop has been hot for several seconds.
import { createRequire } from "node:module";
import { join } from "node:path";
import { startDev } from "./serve-dev.mjs";

const require = createRequire(join(process.env.PLAYWRIGHT ?? process.cwd(), "package.json"));
let pw;
try { pw = require("playwright-core"); } catch { pw = require("playwright"); }
const engine = process.env.BROWSER ?? "firefox";
const cases = [
  ...[300, 1700, 3500, 6000].map(ms => ["while", ms, "while True: pass"]),
  ["nested", 1700, "for i in range(2):\n    while True: pass"],
  ["comprehension", 1700, "[i for i in range(10**12) if i < 0]"],
  ["recursive", 1700, "def descend(n):\n    if n: return descend(n-1)\n    while True: pass\ndescend(20)"],
  // The same long engine call as in web/test-notebook.mjs.
  ["factor", 1700, "print('factoring', flush=True)\nfactor(1000000000000000000000000000000000000003 * 3000000000000000000000000000000000000037)"],
];
const dev = await startDev({ sitePort: 0, filesPort: 0, limits: {} });
let browser, failed = 0;
try {
  browser = await pw[engine].launch(engine === "chromium" ? { executablePath: process.env.CHROME } : {});
  for (const [name, ms, code] of cases) {
    const page = await browser.newPage({ serviceWorkers: "block" });
    try {
      await page.goto(dev.site + "/");
      await page.waitForFunction(() => window.sagebrush?.notebook && document.querySelector(".cell") && !document.body.classList.contains("opening"), null, { timeout: 90000 });
      await page.evaluate(() => document.querySelector("#filemenu [data-f=new]").click());
      await page.waitForFunction(() => document.querySelectorAll(".cell").length === 1 && !document.querySelector(".cell textarea").value && window.sagebrush.kernel.ready);
      if (name === "factor") await page.selectOption("#mode", "sage");
      const generation = await page.evaluate(async code => {
        const { notebook: n, kernel } = window.sagebrush;
        await n.applyEdits({ set: [{ id: n.cells()[0].id, code: "kept = 41\n" + code }] }, { run: false });
        void n.runAll();
        return kernel.generation;
      }, code);
      await page.waitForSelector(".cell.running");
      // The worker reports start before the first load of Sage mode. Wait
      // for the cell itself so Stop cannot interrupt that load instead.
      if (name === "factor") await page.waitForFunction(() => document.querySelector(".cell .out").textContent.includes("factoring"));
      const stop = await page.evaluate(async ms => {
        await new Promise(r => setTimeout(r, ms));
        if (!document.querySelector(".cell.running")) throw Error("cell finished before Stop");
        document.querySelector("#stop").click();
        return performance.now();
      }, ms);
      await page.waitForFunction(() => !document.querySelector(".cell.running,.cell.queued"), null, { timeout: 10000 });
      const result = await page.evaluate(stop => ({
        elapsed: Math.round(performance.now() - stop),
        end: document.querySelector(".cell .out").textContent.trim().slice(-160),
        generation: window.sagebrush.kernel.generation,
      }), stop);
      // A new cell: editing away the definition makes the reactive notebook
      // delete kept. Read through globals so the interrupted cell isn't a dependency.
      const value = await page.evaluate(async () => {
        const n = window.sagebrush.notebook;
        const run = n.applyEdits({ insert: [{ code: "print(globals()['kept'] + 1)" }] });
        const x = await Promise.race([run, new Promise(r => setTimeout(() => r(null), 30000))]);
        return String(x?.outputs?.[x.ids[0]] ?? "").trim().slice(-120);
      });
      const ok = result.generation === generation && /KeyboardInterrupt/.test(result.end) && value === "42";
      if (!ok) failed++;
      console.log(ok ? "ok" : "FAIL", engine, name, ms, { generation, ...result, value });
    } catch (e) {
      failed++;
      console.error("FAIL", engine, name, ms, e.message);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await dev.close();
}
console.log(engine, "Stop", cases.length - failed + "/" + cases.length);
process.exit(failed ? 1 : 0);
