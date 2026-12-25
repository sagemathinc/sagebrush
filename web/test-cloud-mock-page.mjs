// ci: web-browser/notebook order=157
// `?cloud=mock` on the built page (DEV; web/cloud-volume/mock-demo.ts through the lazy sagebrush-cloud.js chunk): the
// mock Cloud's volumes drawn in the Files panel, though the chunk is built apart from the page (the locations registry
// is one per page); their folders open in place. Without ?cloud=mock, no Cloud node. And ?cloud=new's passphrase dialog, with PASSPHRASE_COPY. The
// built page, served by web/serve.py, in headless Chrome.
// Run after `bun web/build.ts`:
//   CHROME=google-chrome node web/test-cloud-mock-page.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "./test-port.mjs";
import { browser } from "./agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${port}`;
const B = await browser();
try {
  const P = await B.tab();
  const load = async (url) => { await P.send("Page.navigate", { url }); await sleep(300); await P.until(`document.readyState === 'complete'`, 60000); };
  const appReady = () => P.until(`!!document.querySelector('#nbname') && !!document.querySelector('#filebtn') && document.querySelectorAll('#cells .cell').length > 0`, 60000);
  const showFiles = () => P.ev(`(document.querySelector('#wssidebar')?.hidden && document.querySelector('#wsfilesbtn').click(), true)`);
  const nodes = () => P.ev(`[...document.querySelectorAll('#wssidebar .floc')].map((x) => x.textContent)`);
  const waitFor = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(200)) if (await P.ev(expr)) return true; return false; };

  // (the page as always: no Cloud node)
  await load(`${site}/`);
  await appReady();
  await showFiles();
  await waitFor(`document.querySelectorAll('#wssidebar .frow').length > 0`);
  await sleep(500);
  ok((await nodes()).length === 0, "without ?cloud=mock: no Cloud node", await nodes());

  // (?cloud=mock: the chunk registers the demo's volumes; the page's panel draws them)
  await load(`${site}/?cloud=mock`);
  await appReady();
  await showFiles();
  const drawn = await waitFor(`document.querySelectorAll('#wssidebar .lrow[data-location="cloud:mock-research"]').length === 3`);
  ok(drawn && JSON.stringify(await nodes()) === JSON.stringify(["Cloud (mock): Research", "Cloud (mock): Locked"]), "?cloud=mock: both volumes drawn in the Files panel", await nodes());
  const rows = await P.ev(`[...document.querySelectorAll('#wssidebar .lrow[data-location="cloud:mock-research"]')].map((r) => r.querySelector('.n').textContent)`);
  ok(JSON.stringify(rows) === JSON.stringify(["data/", "papers/", "README.txt"]), "the research volume's top folder", rows);
  ok(await P.ev(`[...document.querySelectorAll('#wssidebar .fempty')].some((x) => x.textContent === "Cloud (mock): Locked: this device can't open it yet")`), "the locked volume: said, never empty");
  // (a row's state, and Keep on this device through the real location and mock source)
  const rowOf = (name) => `[...document.querySelectorAll('#wssidebar .lrow[data-location="cloud:mock-research"]')].find((r) => r.querySelector('.n').textContent === ${JSON.stringify(name)})`;
  const papers = await P.ev(`(() => { const r = ${rowOf("papers/")}; return { badge: r.querySelector('.lbadge')?.textContent, keep: r.querySelector('.lkeep')?.getAttribute('aria-pressed') }; })()`);
  ok(papers.badge === "kept on this device, not all here yet" && papers.keep === "true", "a kept folder, not all here yet: said, its Keep pressed", papers);
  await P.ev(`(${rowOf("README.txt")}.querySelector('.lkeep').click(), true)`);
  ok(await waitFor(`${rowOf("README.txt")}?.querySelector('.lkeep')?.getAttribute('aria-pressed') === "true"`), "Keep on README.txt: kept (the location's answer)");
  // (at the panel's own width: each name still shown, its state cut short rather than the name, Keep inside the panel)
  const fit = await P.ev(`(() => { const side = document.querySelector('#wssidebar').getBoundingClientRect(); return ["papers/", "README.txt"].map((n) => { const r = ${rowOf("__N__")}; const name = r.querySelector('.n').getBoundingClientRect(), keep = r.querySelector('.lkeep').getBoundingClientRect(); return { n, side: Math.round(side.width), name: Math.round(name.width), keepRight: Math.round(keep.right), sideRight: Math.round(side.right) }; }); })()`.replace('"__N__"', "n"));
  ok(fit.every((f) => f.name >= 24 && f.keepRight <= f.sideRight), "at the panel's width: each kept row's name shown, Keep inside the panel", fit);
  // (the system's dark preference, no theme chosen: the state and error words in their dark colours)
  await P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  const dark = await P.ev(`({ theme: document.documentElement.dataset.theme ?? null, badge: getComputedStyle(${rowOf("papers/")}.querySelector('.lbadge')).color })`);
  const errColor = await P.ev(`(() => { const s = document.createElement('span'); s.className = 'lerr'; document.querySelector('#wssidebar .ftree').append(s); const c = getComputedStyle(s).color; s.remove(); return c; })()`);
  ok((dark.theme === null || dark.theme === "system") && dark.badge === "rgb(179, 186, 178)" && errColor === "rgb(255, 138, 128)", "the system's dark preference: state words #b3bab2, error words #ff8a80", { ...dark, errColor });
  await P.send("Emulation.setEmulatedMedia", { features: [] });
  await P.ev(`(document.querySelector('#wssidebar .ltrash[data-location="cloud:mock-research"]').click(), true)`);
  ok(await waitFor(`[...document.querySelectorAll('#wssidebar .lrow[data-trash]')].map((r) => r.querySelector('.n').textContent).join() === "notes.txt"`), "its Trash opens in place: what went there");
  // (its folders open in place, on this page too (deep trees, page landing S4); its files have no open action here: this
  //  page doesn't say where they'd open (BrowserHost.openLocation))
  await P.ev(`(${rowOf("papers/")}.click(), true)`);
  ok(await waitFor(`!!${rowOf("draft.tex")} && !!${rowOf("refs.bib")} && ${rowOf("papers/")}.getAttribute('aria-expanded') === "true"`), "a folder opens in place: its files below it");
  ok(await P.ev(`!${rowOf("draft.tex")}.classList.contains('lopen')`), "…its files have no open action on this page");
  await P.ev(`(${rowOf("papers/")}.click(), true)`);
  ok(await waitFor(`!${rowOf("draft.tex")}`), "closed again");

  // (?cloud=new: the passphrase dialog, with what a passphrase protects (PASSPHRASE_COPY), before anything reaches the
  //  server; Cancel: nothing mounted, the address unchanged)
  await load(`${site}/?cloud=new`);
  await appReady();
  const shown = await waitFor(`!!document.querySelector('dialog[open][aria-label="Create a cloud drive"]')`);
  const copy = await P.ev(`[...document.querySelectorAll('dialog[open] p')].map((p) => p.textContent)`);
  ok(shown && copy.some((t) => t.startsWith("Your passphrase plus your account unlocks this drive.") && t.includes("can't be recovered")), "?cloud=new: the passphrase dialog, saying what the passphrase protects", copy);
  ok(await P.ev(`document.querySelector('dialog[open] input').type === "password"`), "…its field hides what's typed");
  await P.ev(`([...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === "Cancel").click(), true)`);
  ok(await waitFor(`!document.querySelector('dialog[open]')`) && (await P.ev(`location.search`)) === "?cloud=new", "Cancel: closed, nothing made (the address still ?cloud=new)");
  ok(P.errors.length === 0, "no page errors", P.errors);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.kill();
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
