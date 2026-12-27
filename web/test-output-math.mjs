// ci: web-runner order=126 runner=bun chrome
// Math in the output frame (issue #3601; auth's OUT-ISO ruling of Dec 5, its five conditions), in headless Chromium:
//   - a remote kernel's TeX is typeset by KaTeX inside a math frame (output-frames.js mathSrcdoc: KaTeX's script and
//     stylesheet fetched with their pinned integrity and inlined into that frame's srcdoc), under the real shell policy
//     (meta) and the real page policy (inherited), with no CSP violation in the frame;
//   - KaTeX's options are pinned: \href, \url, \htmlClass and \includegraphics draw no link, class or picture; a macro
//     bomb stops at maxExpand and the frame still commits;
//   - a changed asset (or a changed hash) is refused by the fetch: mathSrcdoc gives null, the caller's text form;
//   - the page itself never has KaTeX: no katex global and no .katex element on its origin.
//   CHROME=google-chrome bun web/test-output-math.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
import { buildMathAssets, buildOutputShell, packShell } from "./output-shell/build.mts";
import { pagePolicy } from "./csp-policy.mts";
import { LIMITS, decode, encode } from "./output-shell/protocol.js";
import { createHash } from "node:crypto";

const here = new URL(".", import.meta.url).pathname;
const math = buildMathAssets(join(here, "..", "node_modules", "katex", "dist"));
const shell = await buildOutputShell(Bun.build.bind(Bun), join(here, "output-shell", "shell.js"), math);
const MATH = { js: "output-shell-math.js", css: "output-shell-math.css", jsIntegrity: math.jsIntegrity, cssIntegrity: math.cssIntegrity };
// (the page's script: output-frames.js, with the build's two defines, and a few helpers on window)
const entry = join(mkdtempSync(join(tmpdir(), "sb-outmath-src-")), "page.js");
await Bun.write(entry, `import { createOutputFrames, mathSrcdoc, PACKAGED_SHELL, OUTPUT_MATH } from ${JSON.stringify(join(here, "notebook", "output-frames.js"))};
window.events = [];
window.until = async (f, ms = 15000) => { const t = performance.now(); for (;;) { const v = f(); if (v) return v; if (performance.now() - t > ms) return null; await new Promise((r) => setTimeout(r, 50)); } };
window.loadMath = (m = OUTPUT_MATH) => mathSrcdoc(PACKAGED_SHELL, m, location.href);
window.show = async (outputs) => {
  const srcdoc = await loadMath();
  if (!srcdoc) return "no srcdoc";
  const F = createOutputFrames({ srcdoc, cap: 8, onEvent: (e) => events.push(e) });
  const box = document.body.appendChild(document.createElement("div"));
  const A = F.area("m", box, { title: "math" });
  A.show();
  A.render(outputs);
  return "shown";
};
window.ready = true;`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: false,
  define: { __SB_OUTPUT_SHELL__: JSON.stringify(packShell(shell.srcdoc)), __SB_OUTPUT_MATH__: JSON.stringify(MATH) } });
if (!built.success) throw new Error("the test page didn't build:\n" + built.logs.join("\n"));
const pageJs = await built.outputs[0].text();
const policy = pagePolicy(shell.scriptHashes);
const html = `<!doctype html><html><head><meta charset="utf-8"><title>math</title></head><body><script type="module" src="/page.js"></script></body></html>`;
const ENDTAG = math.js + "\n/* </script><b>x</b> */\n";
const ENDTAG_INTEGRITY = "sha256-" + createHash("sha256").update(ENDTAG).digest("base64");
const files = {
  "/": [html, "text/html"], "/page.js": [pageJs, "text/javascript"],
  "/output-shell-math.js": [math.js, "text/javascript"], "/output-shell-math.css": [math.css, "text/css"],
  // (the same files changed by one byte: a fetch with the real files' integrity must refuse them)
  "/tampered/output-shell-math.js": [math.js.replace("katex", "kateX"), "text/javascript"],
  // (a file that would end the frame's script early, served under its own matching hash: mathSrcdoc's guard refuses it)
  "/endtag/output-shell-math.js": [ENDTAG, "text/javascript"],
};
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const f = files[new URL(req.url).pathname];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(f[0], { headers: { "content-type": f[1], ...(f[1] === "text/html" ? { "content-security-policy": policy } : {}) } });
} });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-outmath-p-"));
let port = Number(process.env.CDP_PORT) || 0;
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1200,900", "about:blank"], { stdio: "ignore" });
let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === "page")) break; } catch {} await sleep(100); }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map(), frames = [], csp = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Log.entryAdded" && /Content Security Policy/i.test(m.params.entry.text)) csp.push(m.params.entry.text.slice(0, 200));
    if (m.method === "Runtime.consoleAPICalled" && m.params.args.some((a) => /Content Security Policy/i.test(String(a.value)))) csp.push("console: " + m.params.args.map((a) => a.value).join(" ").slice(0, 200));
    // (a sandboxed frame is its own process: reached as an attached target, its log watched from the start)
    if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "iframe") {
      frames.push(m.params.sessionId);
      for (const method of ["Runtime.enable", "Log.enable", "Runtime.runIfWaitingForDebugger"]) ws.send(JSON.stringify({ id: ++n, sessionId: m.params.sessionId, method }));
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const ev = async (expression, sessionId) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);

  // ---- the assets: fetched with their integrity; a changed file, or a changed hash, is refused (auth's condition 3)
  const loads = await ev(`(async () => {
    const good = await loadMath();
    const tampered = await loadMath({ ...${JSON.stringify(MATH)}, js: "tampered/output-shell-math.js" });
    const wrongHash = await loadMath({ ...${JSON.stringify(MATH)}, cssIntegrity: "sha256-" + "A".repeat(43) + "=" });
    const endTag = await loadMath({ ...${JSON.stringify(MATH)}, js: "endtag/output-shell-math.js", jsIntegrity: ${JSON.stringify(ENDTAG_INTEGRITY)} });
    return { good: good ? good.length : 0, tampered, wrongHash, endTag };
  })()`);
  ok(loads.good > 600000, `the math frame's srcdoc: the shell with KaTeX's script and stylesheet inlined (${loads.good} characters)`);
  ok(loads.tampered === null && loads.wrongHash === null, "a changed asset, and an asset under a changed hash, are refused by the fetch's integrity: no srcdoc, the text form");
  ok(loads.endTag === null, "an asset holding a closing script tag, even under its own matching hash, is refused (it would end the frame's script early)");
  // ---- the protocol's TeX cap: exactly LIMITS.mathChars UTF-16 code units goes as math, one more is refused both ways
  {
    const at = "x".repeat(LIMITS.mathChars), past = at + "x";
    const render = (body) => ({ generation: 1, area: "a", outputs: [{ id: "m", kind: "math", body }] });
    let encodedPast = true; try { encode("to-frame", "render", render(past)); } catch { encodedPast = false; }
    const forged = JSON.stringify({ v: 1, type: "render", ...render(past) });
    ok(!!decode("to-frame", encode("to-frame", "render", render(at))) && !encodedPast && decode("to-frame", forged) === null,
      `the protocol takes a math output of exactly ${LIMITS.mathChars} code units and refuses one more, encoding or decoding`);
  }

  // ---- a math frame: typeset, links and pictures drawn as text, a macro bomb bounded (conditions 1 and 2)
  const shown = await ev(`show([
    { id: "frac", kind: "math", body: "\\\\frac{1}{3} + \\\\sqrt{x^2+1}" },
    { id: "nolinks", kind: "math", body: "\\\\href{javascript:alert(1)}{hrefTxt} \\\\url{https://example.com/u} \\\\htmlClass{evil}{classTxt} \\\\includegraphics{pic.png}" },
    { id: "bomb", kind: "math", body: "\\\\def\\\\a{\\\\a\\\\a}\\\\a" },
    { id: "defines", kind: "math", body: "\\\\renewcommand{\\\\Re}{\\\\mathbb{R}}\\\\newcommand{\\\\foo}{q}\\\\foo" },
    { id: "uses", kind: "math", body: "\\\\Re\\\\foo" },
    { id: "again", kind: "math", body: "\\\\newcommand{\\\\foo}{r}\\\\foo" },
    { id: "label", kind: "math", body: "\\\\begin{align}\\\\label{a_{1}}x&=1\\\\\\\\y&=2\\\\tag{7}\\\\end{align}" },
    { id: "tall", kind: "math", body: ${JSON.stringify(String.raw`\begin{gathered}FIRST\\` + Array.from({ length: 2000 }, (_, k) => "r" + k).join(String.raw`\\`) + String.raw`\\LAST\end{gathered}`)} },
  ])`);
  const committed = await ev(`until(() => events.find((e) => e.type === "committed" || e.type === "error"))`);
  ok(shown === "shown" && committed?.type === "committed", "the math frame commits its eight outputs (the macro bomb ends at maxExpand, the frame doesn't hang): " + JSON.stringify(committed));
  await sleep(300);
  const f = frames.at(-1);
  ok(!!f, "the math frame's own context is reachable: " + frames.length);
  if (f) {
    const inside = await ev(`(() => {
      const sec = (id) => document.querySelector('section[data-id="' + id + '"]');
      const fr = sec("frac"), nl = sec("nolinks"), bomb = sec("bomb");
      return {
        katex: typeof self.katex?.render,
        frac: !!fr?.querySelector(".katex .mfrac") && !!fr?.querySelector(".katex .sqrt"),
        fontsLoaded: [...document.fonts].filter((x) => /KaTeX/.test(x.family) && x.status === "loaded").length,
        links: nl ? nl.querySelectorAll("a, [href]").length : -1,
        pics: nl ? nl.querySelectorAll("img, image, svg image").length : -1,
        evilClass: !!nl?.querySelector(".evil"),
        nlText: nl?.textContent ?? "",
        bombText: bomb?.textContent?.slice(0, 120) ?? null,
        bombError: !!bomb?.querySelector(".katex-error") || /maximum|expand/i.test(bomb?.textContent ?? ""),
        macros: ["defines", "uses", "again"].map((id) => sec(id)?.querySelector(".katex-html")?.textContent ?? "?"),
        label: { text: sec("label")?.querySelector(".katex-html")?.textContent ?? "?", numbers: [...(sec("label")?.querySelectorAll("*") ?? [])].filter((e) => /counter/.test(getComputedStyle(e, "::before").content)).length },
        tall: (() => { const m = sec("tall")?.querySelector(".math"); if (!m) return null; m.scrollTop = m.scrollHeight;
          return { overflowY: getComputedStyle(m).overflowY, client: m.clientHeight, scroll: m.scrollHeight, scrolled: m.scrollTop > 0, lastText: /LAST/.test(m.textContent) }; })(),
      };
    })()`, f);
    ok(inside.katex === "function" && inside.frac, "inside the frame KaTeX typesets the TeX into the DOM (a fraction and a root): " + JSON.stringify({ katex: inside.katex, frac: inside.frac }));
    ok(inside.fontsLoaded > 0, `the stylesheet's fonts (data: URLs) load under the shell's font-src: ${inside.fontsLoaded} KaTeX faces`);
    ok(inside.links === 0 && inside.pics === 0 && !inside.evilClass, "\\href, \\url, \\htmlClass and \\includegraphics draw no link, picture or class (trust: false): " + JSON.stringify({ links: inside.links, pics: inside.pics, evilClass: inside.evilClass, text: inside.nlText.slice(0, 120) }));
    ok(JSON.stringify(inside.macros) === '["q","Rq","r"]', "what one equation of a render defines the later ones know, and may define anew: " + JSON.stringify(inside.macros));
    ok(inside.label.numbers === 0 && !/label|a.?1/.test(inside.label.text) && /7/.test(inside.label.text), "no equation numbered by itself, no label shown, a tag shown: " + JSON.stringify(inside.label));
    ok(inside.bombError, "the macro bomb is drawn as an error at maxExpand: " + JSON.stringify(inside.bombText));
    ok(inside.tall && inside.tall.overflowY === "auto" && inside.tall.scroll > inside.tall.client && inside.tall.client <= 30000 && inside.tall.scrolled && inside.tall.lastText,
      "an equation taller than the frame's cap (2,000 rows) scrolls inside its frame, its last row reachable: " + JSON.stringify(inside.tall));
  }
  await sleep(500);
  ok(csp.length === 0, "no Content Security Policy violation in the page or the frame (KaTeX's styles go through the CSSOM): " + JSON.stringify(csp.slice(0, 3)));
  // ---- the page's own origin never has KaTeX (the S-2 guard's other half)
  const page = await ev(`({ katex: typeof window.katex, nodes: document.querySelectorAll(".katex").length })`);
  ok(page.katex === "undefined" && page.nodes === 0, "the page's origin has no KaTeX: " + JSON.stringify(page));
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  chrome.kill("SIGKILL");
  server.stop(true);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(failures ? `FAILED: ${failures}` : "all passed");
process.exit(failures ? 1 : 0);
