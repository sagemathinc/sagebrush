// ci: web-runner order=409 runner=bun chrome
// A cell's outputs drawn as JupyterLab (4.6.7) draws them, loaded from a notebook and live: a display_data of text alone
// after a stream is a block of its own, and so are stdout and stderr; a display with LaTeX and nothing richer is text
// with its equations typeset; a stream's carriage returns and backspaces are applied ("10%\\r20%" shows "20%"), however
// it was split into messages, in linear work; and each is saved as it came. In headless Chromium, through the real
// notebook component over the real journal store. (The streams and equations one by one: test-overstrike.mjs.)
//   CHROME=google-chrome bun web/notebook/test-loaded-outputs.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-loadedout-site-")), profile = mkdtempSync(join(tmpdir(), "sb-loadedout-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
    `export * as IP from ${J(join(web, "notebook/ipynb.js"))};`,
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export * as O from ${J(join(web, "notebook/overstrike.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm",
    // (a stand-in for the isolated output page, so a remote kernel's outputs are sent to a frame as on the site)
    define: { __SB_OUTPUT_SHELL__: J("<!doctype html>"), __SB_OUTPUT_MATH__: J({ js: "none", css: "none" }) } });
  if (!b.success) throw new Error(String(b.logs));
  // (the real math module, as the page loads it; its stylesheet served empty: CSS changes no text)
  const m = await Bun.build({ entrypoints: [join(web, "math.ts")], outdir: site, naming: "sagebrush-math.js", target: "browser", format: "esm" });
  if (!m.success) throw new Error(String(m.logs));
  copyFileSync(join(here, "test-loaded-outputs.page.js"), join(site, "page.js"));
  // (standards mode, as the product page is: KaTeX doesn't typeset in quirks mode)
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  writeFileSync(join(site, "katex.css"), "");
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/sagebrush-math.js": "sagebrush-math.js", "/katex/katex.min.css": "katex.css" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  // (every CDP call with its own deadline)
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const r = await ev("window.run()", 120000);
  check(J(r.blocks) === J(["x\n", "42\n"]), "stdout then a text-only display_data: two blocks", r.blocks);
  check(J(r.savedMixed) === J(r.mixedIn), "…saved as they came (a stream, then a display_data)", { got: r.savedMixed, want: r.mixedIn });
  check(r.latexTyped === true, "a display whose only rich form is text/latex is typeset", r.latexHtml);
  check(r.latexRichHtml === true, "one with a richer form (HTML) is drawn as that, not as LaTeX", r.latexRich);
  check(J(r.latexSaved) === J(r.latexIn), "…the LaTeX display saved as it came (no mark of this page's added)", { got: r.latexSaved, want: r.latexIn });
  check(r.progress === "20%\n", "a saved stream's carriage return: the later text shown over the earlier", r.progress);
  check(r.backspace === "AC\n", "a saved stream's backspace deletes the character before it", r.backspace);
  check(r.crlf === "a\nb\n", "a CRLF is a line break, not a return to the line's start", r.crlf);
  check(r.err === "doneing\n", "the same on stderr (a shorter line writes over the start of the longer, as a terminal and Jupyter do)", r.err);
  check(J(r.savedCtl) === J(r.ctlIn), "…saved as written, carriage returns and backspaces kept", { got: r.savedCtl, want: r.ctlIn });
  check(r.live === "step 3/3\nok\n", "live, across messages: each carriage return overwrites the line, a newline keeps it", r.live);
  check(r.bar && r.bar.text === "99%\n" && r.bar.work <= 3 * r.bar.chars, "a progress bar of 20,000 returns: shown as its last line, the characters written to the page bounded by its text", r.bar);
  check(r.back && r.back.text === "" && r.back.work <= 4 * r.back.chars, "80,000 backspaces over a line of 80,000: shown as JupyterLab does, in linear work", r.back);
  check(r.over.ok && r.over.copied <= 5000, "20,000 saved outputs, each a return and a digit over a line of 20,000: opened, each copying a few thousand units of the page's text at most", r.over);
  check(!r.pieces.bad && r.pieces.longest <= r.pieces.max && r.pieces.most > 3, "random writes: the line shown in nodes of a bounded length is the line, no character in two of them", r.pieces);
  for (const [i, s] of r.streams.entries()) {
    check(J(s.loaded) === J(s.want), `stream ${i}, loaded: the blocks JupyterLab shows`, s);
    check(J(s.live) === J(s.want), `stream ${i}, live: the same`, s);
    check(s.kept && J(s.saved) === J(s.wantSaved), `stream ${i}: saved as written`, s);
  }
  for (const l of r.latex) {
    check(J(l.got) === J(l.want) && l.typeset && l.shows && l.plain && !l.numbered, `text/latex ${l.tex}: its equations typeset, its text around them`, l);
    check(J(l.saved) === J(l.savedWant), `text/latex ${l.tex}: saved as it came`, l.saved);
  }
  check(r.liveLatex.typed && J(r.liveLatex.saved) === J([{ output_type: "display_data", data: { "text/latex": "$x^2$" }, metadata: {} }]), "a live LaTeX-only display is typeset, and saved with the types it came with", r.liveLatex);
  check(r.late.text === "20%\n30%" && J(r.late.saved) === J([{ output_type: "stream", name: "stdout", text: "10%\r20%\n30%\r" }]), "a loaded stream written to again is saved with what was added", r.late);
  check(J(r.lateReturn) === J([{ output_type: "stream", name: "stdout", text: "AB\bC\n\r" }]), "…a carriage return too, which changes nothing shown", r.lateReturn);
  check(J(r.host.sent) === J([{ id: "o1", kind: "math", body: "\\alpha" }, { id: "o2", kind: "text", body: "and" }, { id: "o3", kind: "math", body: "\\beta" }]) && !r.host.here && /alpha.* and .*beta/.test(r.host.text),
    "a remote kernel's LaTeX goes to the isolated frame, part by part, never typeset on the page; its whole text until then", r.host);
  check(r.hostText.length === 5 && r.hostText.every((t) => !t.frame && t.same && t.saved), "a remote kernel's LaTeX that a frame can't take, or without an equation, is shown as its text, and kept", r.hostText);
  check(J(r.liveSaved) === J([{ output_type: "stream", name: "stdout", text: "step 1/3\rstep 2/3\rstep 3/3\nok\n" }]), "…saved as written", r.liveSaved);
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
