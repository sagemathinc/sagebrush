// ci: web-hosts.1 order=62 runner=bun chrome
// The LaTeX editor's own page (/tex-frame/, web/latex/frame.ts) for a .tex of a paired host, in headless Chromium with the
// assembled host (host/src/main.ts): one is kept ready, out of sight and out of reach of the keyboard, once a host is paired
// (none before); the next .tex opened is shown in that very page, moved to the pane as it is, and another is made after it.
// What is typed there is written on the host, and Run runs its Sage code, whose classes are fetched only then. Nothing of
// the notebook page is loaded for it. A reference followed in the preview, and Back, leave the document open, and the preview goes to its place and back. It opens as the document alone, or
// in the view last chosen; a new one with its source. In a browser that can't move a loaded frame (no moveBefore) none is kept, and a
// .tex opens in a page of its own. A preview of the site has the page too. The page does nothing by itself, outside a page that has a file for it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-tex-page.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import preview from "../preview/worker.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-texpage-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-")), at = (n) => join(home, "proj", n);
mkdirSync(join(home, "proj"), { recursive: true });
const tex = (words) => `\\documentclass{article}\n\\begin{document}\n${words}\n\\end{document}\n`;
writeFileSync(at("one.tex"), tex("The first."));
writeFileSync(at("two.tex"), tex("The second, \\sage{2^70} and \\sage{int(open('n.txt').read())}."));
writeFileSync(at("three.tex"), tex("\\tableofcontents \\section{Alpha} The third, see \\ref{sb}. \\section{Beta}\\label{sb} Text."));
writeFileSync(at("four.tex"), tex("The original."));
writeFileSync(at("n.txt"), "4711");
writeFileSync(at("new.tex"), tex("% nothing yet"));
// (a document of many parts, its contents first: links to parts near and far, and one to a place it hasn't)
writeFileSync(at("parts.tex"), tex(`\\hyperlink{ch:40}{To the fortieth} \\hyperlink{nowhere}{To nowhere}\n\\tableofcontents\n${Array.from({ length: 60 }, (_, i) => `\\hypertarget{ch:${i}}{}\\section{Part ${i}}\nWords of part ${i}. ${"They go on for a line or two. ".repeat(1 + (i % 7) * 12)}\n`).join("\n")}`).replace("\\begin", "\\usepackage{hyperref}\n\\begin"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
const H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const until = async (expr, ms = 20000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  const there = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (f()) return true; return false; };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`); await sleep(300); };

  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  const says = (word) => `/${word}/.test([...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})?.textContent ?? "")`;
  const press = (sel) => ev(`(${sel}.click(), true)`);
  const shown = `[...document.querySelectorAll('#artifacts .pane-host')].find((h) => !h.hidden)`;
  const named = (name) => `${shown}?.querySelector('.place-name')?.textContent === ${JSON.stringify(name)}`;
  /** the .tex shown in the pane: its frame's page, and what it was read as */
  const page = `${shown}?.querySelector('iframe.tex-frame')?.contentWindow`, src = `${page}?.document.querySelector('.tex-page .tex-src')`;
  const spare = `document.querySelector('.tex-spare iframe.tex-frame')`;
  // (loaded: it has started the editor's script, and asked for a file)
  const ready = `(async () => { const w = ${spare}?.contentWindow; return !!w && w.document.readyState === "complete" && w.performance.getEntriesByType("resource").some((r) => /sagebrush-latex\\.js$/.test(r.name) && r.responseEnd > 0); })()`;
  const fetched = (word) => ev(`${page}.performance.getEntriesByType("resource").map((r) => new URL(r.name).pathname).filter((p) => ${word}.test(p))`);
  const pair = async () => {
    await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await press(`document.querySelector('dialog[open] .sb-yes')`);
    await until(`!!${row("proj")}`);
    await press(row("proj"));
    await until(`!!${row("one.tex")}`);
  };

  // ---- no host yet: none is kept ready
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?speed=20&setup=2`);
  ok("TP-none", !(await seen(`!!${spare}`, 3000)), "with no host paired, no editor's page is kept ready");

  // ---- paired: one is ready, out of sight; the first .tex is shown in it
  await pair();
  ok("TP-ready", await seen(ready, 20000), "a host paired: an editor's page is loaded before a file is chosen");
  const hid = await ev(`(() => { const at = document.querySelector('.tex-spare'), f = ${spare}; f.focus(); return { inert: at.inert, aria: at.getAttribute("aria-hidden"), seen: getComputedStyle(f).visibility, focused: document.activeElement === f, right: f.getBoundingClientRect().right, wide: document.documentElement.scrollWidth <= innerWidth, page: f.contentDocument.body.innerText.trim() }; })()`);
  ok("TP-hidden", hid.inert && hid.aria === "true" && hid.seen === "hidden" && !hid.focused && hid.right <= 0 && hid.wide && hid.page === "", "…out of sight, out of the keyboard's and a screen reader's reach, and empty", hid);
  // (a preview's Worker gives a file or a folder's index.html, nothing else: the page kept ready asked of it, over this build)
  const PREVIEWS = { get: async (key) => {
    const p = key.replace(/^ui-1\//, ""), policy = p.startsWith(".preview/headers/"), f = join(here, "..", "dist", p);
    if (!policy && !statSync(f, { throwIfNoEntry: false })?.isFile()) return null;
    const bytes = policy ? Buffer.from(JSON.stringify({ csp: "default-src 'self'; frame-ancestors 'self'" })) : readFileSync(f);
    return { body: new Response(bytes).body, size: bytes.length, httpEtag: '"x"', json: async () => JSON.parse(bytes) };
  } };
  const asked = new URL(await ev(`${spare}.src`)), got = await preview.fetch(new Request(`https://ui-1.sagebrush.cloud${asked.pathname}${asked.search}`), { PREVIEWS });
  ok("TP-preview", got.status === 200 && /sagebrush-latex-frame\.js/.test(await got.text()), "a preview of the site has that page at that address", { path: asked.pathname, status: got.status });
  await ev(`(${spare}.contentWindow.__kept = 1, true)`);
  await press(row("one.tex"));
  ok("TP-moved", await seen(`${named("one.tex")} && /The first/.test(${src}?.value ?? "")`, 20000) && (await ev(`${page}.__kept === 1`)), "the .tex opened is shown in that page, as it was loaded");
  ok("TP-reach", await ev(`(() => { const f = ${shown}.querySelector('iframe.tex-frame'), r = f.getBoundingClientRect(); return !f.closest("[inert], [aria-hidden]") && !f.hasAttribute("tabindex") && f.title === "one.tex" && r.width > 200 && r.height > 200 && getComputedStyle(f).visibility === "visible"; })()`), "…in sight, in reach and named as the file");
  const nb = await fetched(`/sagebrush-(app|notebook|worker)\\b|sagebrush-latex-sandbox/`);
  ok("TP-light", nb.length === 0, "nothing of the notebook page is loaded for it, nor what Run needs", nb);
  ok("TP-next", await seen(`${ready}.then((r) => r && ${spare}.contentWindow.__kept !== 1)`, 20000), "another is made ready after it");

  // ---- the document alone, until another view is chosen
  const view = `${page}.document.querySelector('.tex-page').dataset.view`, look = (v) => press(`${page}.document.querySelector('.tex-view [data-view="${v}"]')`);
  const sees = () => ev(`[${view}, ...[".tex-left", ".tex-right"].map((c) => ${page}.document.querySelector(c).getBoundingClientRect().width > 100)].join()`);
  ok("TP-view", (await sees()) === "pdf,false,true", "it opens as the document alone, without its source", await sees());
  await look("both");
  ok("TP-view-both", (await sees()) === "both,true,true", "…Both: its source beside it", await sees());

  // ---- written in: on the host
  await ev(`(() => { const t = ${src}; t.focus(); const i = t.value.indexOf(" first"); t.setSelectionRange(i, i); return true; })()`);
  // (looked at in the same moment: before its save, which keeps the tab as well)
  const pinned = await ev(`(() => { const tab = () => [...document.querySelectorAll("#artifacts .pane-head [data-tab]")].find((t) => t.offsetParent && t.classList.contains("on")).classList.contains("preview"), before = tab(); ${page}.document.execCommand("insertText", false, " very"); return { before, after: tab() }; })()`);
  ok("TP-typed", pinned.before && !pinned.after, "typed in: the tab is kept at once, no longer the preview's", pinned);
  ok("TP-write", await there(() => readFileSync(at("one.tex"), "utf8") === tex("The very first.")), "what is typed there is written on the host", readFileSync(at("one.tex"), "utf8"));

  // ---- another .tex, in the next page; its Run
  await ev(`(${spare}.contentWindow.__kept = 2, true)`);
  await press(row("two.tex"));
  ok("TP-second", await seen(`${named("two.tex")} && /The second/.test(${src}?.value ?? "") && ${page}.__kept === 2`, 20000), "the next .tex in the next page");
  await until(`!!${view}`);
  ok("TP-view-last", (await sees()) === "both,true,true", "…in the view last chosen", await sees());
  const run = `${page}.document.querySelector('.tex-head .tex-run')`;
  await until(`${run}?.hidden === false`, 20000);
  await press(run);
  ok("TP-run", await seen(`${page}.document.querySelector('.tex-preview')?.textContent.replace(/[\\s,\u2009]/g, "").includes("1180591620717411303424and4711")`, 90000), "Run runs its Sage code, which reads a file beside it on the host, and the preview has the results", await ev(`[${page}.document.querySelector('.tex-status')?.textContent, ${page}.document.querySelector('.tex-preview')?.textContent.slice(0, 200)]`));
  ok("TP-run-lazy", (await fetched(`/sagebrush-latex-sandbox/`)).length === 1, "…with the classes fetched for it, once");

  // ---- a \ref clicked in the preview, then Back: the frame's own address and history, and the document stays
  await press(row("three.tex"));
  const REF = `[...(${page}?.document.querySelectorAll('.tex-preview a[href^="#"]') ?? [])].find((x) => x.textContent === "2" && x.getClientRects().length)`, third = `${named("three.tex")} && /The third/.test(${src}?.value ?? "") && !${page}.document.querySelector(".tex-gone")`;
  await until(`${named("three.tex")} && !!${REF}`);
  await ev(`(Object.assign(${src}, { __same: 1 }), ${REF}.scrollIntoView({ block: "center" }), true)`);
  // (once it keeps still, the same link at the same place: while the preview is drawn anew a click between two links follows nothing; for a moment there may be none)
  const at3 = () => ev(`(() => { const a = ${REF}, r = a?.getClientRects()[0]; if (!r) { window.__link = null; return null; } const f = ${shown}.querySelector("iframe.tex-frame").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, same = window.__link === a; window.__link = a; const on = a.contains(${page}.document.elementFromPoint(x, y)); if (!on) a.scrollIntoView({ block: "center" }); return { x: f.x + x, y: f.y + y, on: same && on, to: a.getAttribute("href") }; })()`);
  let spot = await at3(), still = 0;
  for (let k = 0; still < 3 && k < 200; k++) { await sleep(100); const now = await at3(); still = now?.on && now.x === spot?.x && now.y === spot?.y ? still + 1 : 0; spot = now; }
  if (still < 3) throw new Error("the reference in the preview didn't keep still for 20 s");
  const to = spot.to;
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: "left", clickCount: 1 });
  const went = await seen(`${page}.location.hash === ${JSON.stringify(to)}`);
  await sleep(1500);
  ok("TP-ref", went && (await ev(`${third} && ${src}.__same === 1`)), "a reference followed in the preview: the document is still open, in the same editor", await ev(`[${page}.location.hash, ${page}.document.querySelector(".tex-gone")?.textContent ?? null]`));
  await ev(`(${page}.history.back(), true)`);
  const came = await seen(`${page}.location.hash === ""`);
  await sleep(1500);
  ok("TP-ref-back", came && (await ev(`${third} && ${src}.__same === 1`)), "…and after Back", await ev(`[${page}.location.hash, ${page}.document.querySelector(".tex-gone")?.textContent ?? null]`));

  // ---- links in a longer document: each to its place in the preview, and Back to where it was
  await press(row("parts.tex"));
  await until(`${named("parts.tex")} && /Words of part 59/.test(${page}?.document.querySelector(".tex-preview")?.textContent ?? "")`);
  const D = `${page}.document`, link = (words) => `[...${D}.querySelectorAll(".tex-preview a[href^='#']")].find((a) => a.textContent.trim().endsWith(${JSON.stringify(words)}))`;
  // (how far below the preview's top a part's heading is)
  const down = (words) => `(() => { const h = [...${D}.querySelectorAll(".tex-preview :is(h2, h3)")].find((h) => h.textContent.trim().endsWith(${JSON.stringify(words)})); return h ? Math.round(h.getBoundingClientRect().top - ${D}.querySelector(".tex-right").getBoundingClientRect().top) : null; })()`;
  const stillOpen = () => ev(`!!${src} && !${D}.querySelector(".tex-gone")`), at0 = `${D}.querySelector(".tex-right").scrollTop`;
  // (at the place, and still there once what is above it has its own height)
  const stays = async (cond) => (await seen(cond)) && (await sleep(700), await ev(`!!(${cond})`));
  const near = (words) => `((d) => d !== null && d >= 0 && d < 120)(${down(words)})`;
  await until(`!!${link("Part 30")} && ${D}.querySelector(".tex-right").dataset.view === "1"`);
  await sleep(500);
  await press(link("Part 30"));
  ok("TP-link", (await stays(near("Part 30"))) && (await stillOpen()), "a line of the contents pressed: the preview goes to that part", await ev(down("Part 30")));
  await ev(`(${page}.history.back(), true)`);
  ok("TP-link-back", (await stays(`${at0} < 5`)) && (await stillOpen()), "…Back: at the contents again", await ev(at0));
  await press(link("To the fortieth"));
  ok("TP-link-hyper", (await stays(near("Part 40"))) && (await stillOpen()), "a \\hyperlink: to its \\hypertarget", await ev(down("Part 40")));
  await ev(`(${page}.history.back(), true)`);
  await stays(`${at0} < 5`);
  await press(link("To nowhere"));
  ok("TP-link-none", (await stays(`/doesn't have the place it names/.test(${D}.querySelector(".tex-status")?.innerText)`)) && (await stillOpen()) && (await ev(`${at0} < 5`)), "a link to a place the document hasn't: said so, and nothing moves", await ev(`${D}.querySelector(".tex-status")?.innerText`));

  // ---- a new document has nothing to read yet: its source is there, whatever was chosen last
  await look("pdf");
  await press(row("new.tex"));
  await until(`${named("new.tex")} && /nothing yet/.test(${src}?.value ?? "") && !!${view}`);
  ok("TP-view-new", (await sees()) === "both,true,true", "one with nothing in it yet: its source beside the page, though PDF was chosen last", await sees());
  await press(row("one.tex"));
  await until(`${named("one.tex")} && /The very first/.test(${src}?.value ?? "") && !!${view}`);
  ok("TP-view-kept", (await sees()) === "both,true,true", "a file opened again: in the view chosen for it", await sees());
  await look("both");

  // ---- typed, and not taken by the host before the page is closed: found again as the file is opened, in another page
  await press(row("one.tex"));
  await until(`${named("one.tex")} && /The very first/.test(${src}?.value ?? "")`);
  const frameOf = () => ev(`new URL(${shown}.querySelector("iframe.tex-frame").src).searchParams.get("tex")`), was = await frameOf();
  await ev(`(globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${JSON.stringify(LOC)}).writeIfUnchanged = () => Promise.reject(new Error("not now")), true)`);
  await ev(`(() => { const t = ${src}; t.focus(); const i = t.value.indexOf(" first"); t.setSelectionRange(i, i); return ${page}.document.execCommand("insertText", false, " own"); })()`);
  await sleep(2500);
  const before = readFileSync(at("one.tex"), "utf8");
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("one.tex")}`);
  ok("TP-draft-ready", await seen(ready, 20000), "the page loaded again: an editor's page is ready");
  await press(row("one.tex"));
  const found = await seen(`${named("one.tex")} && /The very own first/.test(${src}?.value ?? "")`, 20000), now = await frameOf();
  ok("TP-draft", before === tex("The very first.") && found && now !== was, "typed, and not saved as the page was closed: there again as the file is opened, in another editor's page", { before, now, was, text: await ev(`${src}?.value`) });
  ok("TP-draft-saved", await there(() => readFileSync(at("one.tex"), "utf8") === tex("The very own first.")), "…and written on the host", readFileSync(at("one.tex"), "utf8"));

  // ---- the same, the file changed on the host meanwhile: asked about, and changed there again and put back is no answer
  await press(row("four.tex"));
  await until(`${named("four.tex")} && /The original/.test(${src}?.value ?? "")`);
  await ev(`(globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${JSON.stringify(LOC)}).writeIfUnchanged = () => Promise.reject(new Error("not now")), true)`);
  await ev(`(() => { const t = ${src}; t.focus(); const i = t.value.indexOf(" original"); t.setSelectionRange(i, i); return ${page}.document.execCommand("insertText", false, " recovered"); })()`);
  await sleep(500);
  await send("Page.navigate", { url: `${origin}/agents/connect/` });
  await until(`location.pathname === "/agents/connect/"`);
  writeFileSync(at("four.tex"), tex("The new version."));
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("four.tex")}`);
  await press(row("four.tex"));
  const asks = `${named("four.tex")} && /The recovered original/.test(${src}?.value ?? "") && !!${page}.document.querySelector(".tex-mine")?.offsetParent`;
  ok("TP-asked", (await seen(asks, 20000)) && readFileSync(at("four.tex"), "utf8") === tex("The new version."), "typed and not saved, and the file changed on the host since: asked about, the file as it is", await ev(`${src}?.value`));
  // (each change told to the editor, and looked at, before the next)
  await ev(`(window.__told = 0, ${page}.addEventListener("message", (e) => { if (e.data?.t === "place-changed") window.__told++; }), true)`);
  const told = [];
  for (const words of ["The updated new version.", "The new version."]) {
    await ev(`(window.__told = 0, true)`);
    writeFileSync(at("four.tex"), tex(words));
    told.push(await seen(`window.__told > 0`, 20000));
    await sleep(3000);
  }
  ok("TP-asked-back", told.every(Boolean) && (await ev(asks)) && readFileSync(at("four.tex"), "utf8") === tex("The new version."), "…changed there again, and put back: still asked about, nothing written", [told, await ev(`${page}?.document.querySelector(".tex-page")?.innerText.slice(0, 200)`), readFileSync(at("four.tex"), "utf8")]);

  // ---- a browser that can't move a loaded frame: a page for each
  const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", { source: "delete Element.prototype.moveBefore;" });
  await go(`${origin}/agents/?speed=20`);
  await until(`!!${row("one.tex")} && !("moveBefore" in Element.prototype)`, 20000);
  ok("TP-nomove-none", !(await seen(`!!${spare}`, 3000)), "a browser that can't move a loaded frame: none is kept ready");
  await press(row("one.tex"));
  ok("TP-nomove", await seen(`${named("one.tex")} && /The very own first/.test(${src}?.value ?? "")`, 40000), "…and a .tex opens all the same");
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

  // ---- the page alone: nothing in it
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__asked = 0; addEventListener('message', () => window.__asked++);" });
  await send("Page.navigate", { url: `${origin}/tex-frame/?tex=0123456789abcdef&place=1&embed=1` });
  await until(`document.readyState === "complete" && location.pathname === "/tex-frame/"`, 10000);
  await sleep(500);
  ok("TP-alone", await ev(`document.body.innerText.trim() === "" && !document.querySelector(".tex-page") && window.__asked === 0`), "opened by itself, the page shows nothing and asks nobody");

  ok("TP-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
