// ci: web-runner order=409 runner=bun chrome
// Saved outputs drawn as JupyterLab draws them (Codex audit B1318, the Agents page's notebook pane, which is this
// component): a display_data of text alone after a stream is a block of its own, never run into the stream; a display
// whose only rich form is text/latex is typeset; a stream's carriage returns and backspaces are shown overwritten
// ("10%\\r20%" shows "20%", "AB\\bC" shows "AC"), live across messages too, and saved as written. In headless Chromium,
// through the real notebook component over the real journal store.
//   CHROME=google-chrome bun web/notebook/test-loaded-outputs.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
    `export { createNotebook, overstrikeSteps } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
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
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let port;
  for (let i = 0; i < 200 && !port; i++) { try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); } }
  if (!port) throw new Error("no DevTools port");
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
  check(r.bar && r.bar.text === "99%\n" && r.bar.steps <= r.bar.chars, "a progress bar of 20,000 returns: shown as its last line, each character taken once (work bounded by the text, not the writes)", r.bar);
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
  rmSync(profile, { recursive: true, force: true });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);

