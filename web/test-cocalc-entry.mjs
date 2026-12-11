// ci: checks.3 order=157 runner=bun
// The per-project CoCalc entry's site (web/cocalc-entry.mts; plan v3.24 §0, §5, S5), made from a small built site
// here, and from web/dist when it is built:
//   - only the notebook page and the runners are served: the other pages' directories are left out, and any other
//     file not of a kind it knows to be no page (scripts, data, fonts, PNG, text) stops it (.html, .htm, .xhtm, .svg,
//     .xml, an unknown kind, no kind), leaving the last good entry as it was; OUT is never DIST, inside it, or holding
//     it, symbolic links followed, and a site named like the builder's half-made directory is kept;
//   - the notebook page's rules (/ and /index.html) say frame-ancestors 'none' and X-Frame-Options DENY; the runner's
//     keep 'self' (the page frames it); framing must be exactly 'self' and each rule there once, else refused; the page's
//     connect-src admits wss:; the other pages' rules are gone; isolation and nosniff are kept;
//   - the page's rules also send no Referer (Referrer-Policy: no-referrer), allow workers exactly 'self' blob:, and
//     scripts only 'self', 'wasm-unsafe-eval' and hashes (else refused); no Service-Worker-Allowed anywhere;
//   - the page carries the entry's meta tag, and nothing else of it changes (its scripts, so their hashes, intact);
//   - no service worker: the site's sw.js is left out;
//   - every inline script of the built page has its hash in the page's policy, and the policy no hash but those and
//     the output shell's (recomputed from the built HTML; the build stops otherwise).
//   bun web/test-cocalc-entry.mjs
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { ENTRY_META, buildEntry, entryHeaders, entryPage, inlineScriptHashes, parseHeaders, scriptHashProblems } from "./cocalc-entry.mts";

let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const throws = (f) => { try { f(); return null; } catch (e) { return String(e?.message ?? e); } };
// (the fixture page's one inline script, boot(), and its hash; SHELL, the output shell's, listed but not in the page)
const sha = (t) => `'sha256-${createHash("sha256").update(t).digest("base64")}'`;
const BOOT = sha("boot()"), SHELL = sha("shell()");
const POLICY = (fa) => `default-src 'self'; script-src 'self' ${BOOT} ${SHELL}; img-src 'self' data: blob: https: http:; connect-src 'self' https: http:; frame-ancestors ${fa}`;
const HEADERS = [
  "# isolation", "/*", "  Cross-Origin-Opener-Policy: same-origin", "  Cross-Origin-Embedder-Policy: require-corp", "  X-Content-Type-Options: nosniff",
  "/s/og.png", "  Cross-Origin-Resource-Policy: cross-origin",
  "# pages", "/", `  Content-Security-Policy: ${POLICY("'self'")}`, "  X-Frame-Options: SAMEORIGIN",
  "/index.html", `  Content-Security-Policy: ${POLICY("'self'")}`, "  X-Frame-Options: SAMEORIGIN",
  "/agents/*", `  Content-Security-Policy: ${POLICY("'none'")}`, "  X-Frame-Options: DENY",
  "/frame/*", `  Content-Security-Policy: ${POLICY("*")}`,
  "/runner/*", "  Content-Security-Policy: default-src 'none'; frame-ancestors 'self'", "  X-Frame-Options: SAMEORIGIN",
  "",
].join("\n");
const PAGE = "<!doctype html><html><head><title>Sagebrush</title><script>boot()</script></head><body></body></html>";
const record = (page) => ({ sha256: createHash("sha256").update(page).digest("hex"), size: Buffer.byteLength(page), headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": POLICY("'self'"), "X-Frame-Options": "SAMEORIGIN" } });
const SW = (page) => `const VERSION = "x";\nconst DIGESTS = ${JSON.stringify({ "./": record(page), "sagebrush-app.js": { sha256: "00", size: 1, headers: {} } })};\nself.addEventListener("fetch", () => {});\n`;

function site(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-entry-site-"));
  const files = { "index.html": PAGE, "_headers": HEADERS, "sw.js": SW(PAGE), "sagebrush-app.js": "app()", "runner/index.html": "<html><head></head></html>", "engine/0123456789abcdef0123/runner/index.html": "<html></html>", "agents/index.html": "<html>agents</html>", "s/index.html": "<html>share</html>", "s/og.png": "png", "frame/board/index.html": "<html>frame</html>", "board/index.html": "<html>board</html>", "lib/python.src.json": "{}", ...extra };
  for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); }
  return dir;
}
const site0 = (extra) => site(extra);
const rule = (text, path) => parseHeaders(text).rules.find((r) => r.path === path);

// the headers
{
  const h = entryHeaders(HEADERS, "dev");
  for (const p of ["/", "/index.html"]) {
    const r = rule(h, p);
    ok(r && r.headers.some((x) => /frame-ancestors 'none'$/.test(x)) && !r.headers.some((x) => /frame-ancestors 'self'/.test(x)) && r.headers.includes("  X-Frame-Options: DENY"), `${p}: frame-ancestors 'none', X-Frame-Options DENY`);
  }
  ok(rule(h, "/runner/*")?.headers.some((x) => /frame-ancestors 'self'/.test(x)) && rule(h, "/runner/*").headers.includes("  X-Frame-Options: SAMEORIGIN"), "the runner keeps 'self' (the page frames it)");
  ok(!rule(h, "/agents/*") && !rule(h, "/frame/*") && !rule(h, "/s/og.png"), "the left-out pages' rules are gone");
  ok(["  Cross-Origin-Opener-Policy: same-origin", "  Cross-Origin-Embedder-Policy: require-corp", "  X-Content-Type-Options: nosniff"].every((x) => rule(h, "/*")?.headers.includes(x)), "isolation and nosniff kept");
  ok(rule(h, "/").headers.find((x) => /Content-Security-Policy/.test(x)).includes("img-src 'self' data: blob: https: http:") && rule(h, "/").headers.find((x) => /Content-Security-Policy/.test(x)).includes("connect-src 'self' https: http:"), "the page policy otherwise as the site's (https: for CoCalc's pictures and the host's sockets)");
  ok(/not one rule for the notebook page's \/index\.html \(0\)/.test(throws(() => entryHeaders(HEADERS.replace(/^\/index\.html$/m, "/other.html"))) ?? ""), "a site without /index.html's rule: refused");
  ok(/not one rule for the notebook page's \/ \(2\)/.test(throws(() => entryHeaders(HEADERS.replace(/^\/index\.html$/m, "/"))) ?? ""), "two / rules and no /index.html rule: refused");
  ok(/framing not exactly/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)frame-ancestors 'self'/m, "$1frame-ancestors *"))) ?? ""), "a page policy without frame-ancestors 'self': refused, not passed through");
  ok(/framing not exactly/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)frame-ancestors 'self'/m, "$1frame-ancestors 'self' https://other.example"))) ?? ""), "frame-ancestors 'self' plus another source: refused (never 'none' beside it)");
  ok(/framing not exactly/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)$/m, "$1; frame-ancestors 'self'"))) ?? ""), "two frame-ancestors directives: refused");
  ok(/X-Frame-Options/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*\n  X-Frame-Options: SAMEORIGIN)$/m, "$1\n  X-Frame-Options: ALLOWALL"))) ?? ""), "a second X-Frame-Options: refused");
  ok(/X-Frame-Options/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*\n  X-Frame-Options: SAMEORIGIN)$/m, "$1\n  x-frame-options: ALLOWALL"))) ?? ""), "…in another case too (x-frame-options): refused");
  ok(!/set-cookie/i.test(h), "sec2 U1: the entry's headers set no cookie");
  for (const at of ["/runner/*", "/sw.js"]) ok(/Set-Cookie on the project entry/.test(throws(() => entryHeaders(HEADERS + `\n${at}\n  set-cookie: s=1; Path=/`)) ?? ""), `a Set-Cookie in the site's headers (${at}, any case): refused`);
  ok(/Set-Cookie on the project entry/.test(throws(() => entryHeaders(HEADERS.replace(/^\/\n/m, "/\n  Set-Cookie: s=1\n"))) ?? ""), "…in the notebook page's own rule (/): refused");
  ok(/Set-Cookie on the project entry/.test(throws(() => entryHeaders(HEADERS + "\n/stub.txt\nSet-Cookie: fixture=1")) ?? ""), "…unindented, at column one: refused");
  {
    // (header names in lower case, as HTTP allows: the page made unframeable and given wss: all the same)
    // (the policy's name alone, as the security review's probe, and both names)
    for (const [what, lower] of [["the policy's header name", HEADERS.replace(/^(\/(?:index\.html)?\n)  Content-Security-Policy: /gm, "$1  content-security-policy: ")], ["both header names", HEADERS.replace(/^(\/(?:index\.html)?\n)  Content-Security-Policy: (.*)\n  X-Frame-Options: SAMEORIGIN$/gm, "$1  content-security-policy: $2\n  x-frame-options: SAMEORIGIN")]]) {
    let lh = "";
    const err = throws(() => { lh = entryHeaders(lower, "dev"); });
    for (const p of ["/", "/index.html"]) {
      const hs = rule(lh, p)?.headers ?? [];
      ok(err === null && lower !== HEADERS && hs.some((x) => /^\s+Content-Security-Policy: .*connect-src 'self' https: http: wss:;.*frame-ancestors 'none'$/.test(x)) && !hs.some((x) => /frame-ancestors 'self'/.test(x)) && hs.includes("  X-Frame-Options: DENY") && !hs.some((x) => /SAMEORIGIN/i.test(x)), `${p} with ${what} in lower case: frame-ancestors 'none', wss:, X-Frame-Options DENY${err ? ` (${err})` : ""}`);
    }
    }
  }
  {
    const p = rule(h, "/").headers.find((x) => /Content-Security-Policy/.test(x));
    ok(/connect-src 'self' https: http: wss:(;|$)/.test(p) && (p.match(/wss:/g) ?? []).length === 1, "the page policy's connect-src admits wss: (the project host's socket), once");
    const again = rule(entryHeaders(HEADERS.replace(/connect-src 'self' https: http:/g, "connect-src 'self' https: http: wss:"), "dev"), "/").headers.find((x) => /Content-Security-Policy/.test(x));
    ok((again.match(/wss:/g) ?? []).length === 1, "…not added twice when the site's already has it");
  }
}
// the page sessions' headers (B v4.7 §4.5, §6.6): no Referer, workers 'self' and blob:, scripts only the site's and the
// page's own hashes, no Service-Worker-Allowed
{
  const h = entryHeaders(HEADERS);
  for (const p of ["/", "/index.html"]) {
    const hs = rule(h, p).headers, csp = hs.find((x) => /Content-Security-Policy/.test(x));
    ok(hs.filter((x) => /Referrer-Policy/i.test(x)).join() === "  Referrer-Policy: no-referrer", `${p}: Referrer-Policy: no-referrer, once`);
    ok(/; worker-src 'self' blob:; object-src 'none'; base-uri 'none';/.test(csp) && /frame-ancestors 'none'$/.test(csp), `${p}: worker-src 'self' blob:, object-src 'none' and base-uri 'none' added to a policy without them`);
  }
  ok(!rule(h, "/runner/*").headers.some((x) => /Referrer-Policy|worker-src 'self'/.test(x)), "the runner's rule: neither added");
  ok((h.match(/Referrer-Policy/g) ?? []).length === 2, "…nor on any other rule");
  const withSrc = (d) => HEADERS.replace(/^(\/\n  Content-Security-Policy: .*script-src )'self'/m, `$1${d} 'self'`);
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "https://cdn.example", "https:", "*", "data:", "blob:"]) ok(/script-src isn't only/.test(throws(() => entryHeaders(withSrc(bad))) ?? ""), `script-src with ${bad}: refused`);
  ok(/script-src isn't only/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)$/m, "$1; script-src 'self'"))) ?? ""), "two script-src: refused");
  ok(/script-src isn't only/.test(throws(() => entryHeaders(HEADERS.replace(BOOT, "'sha256-AAAA'"))) ?? ""), "a hash not of sha256's exact form: refused");
  ok(/script-src isn't only/.test(throws(() => entryHeaders(HEADERS.replace(/script-src 'self' /g, "script-src "))) ?? ""), "a script-src without 'self': refused");
  for (const p of ["/", "/index.html"]) ok(/; base-uri 'none'; form-action 'self';/.test(rule(h, p).headers.find((x) => /Content-Security-Policy/.test(x))), `${p}: form-action 'self' added to a policy without one`);
  ok(/form-action 'none'/.test(rule(entryHeaders(HEADERS.replace(/^(\/(?:index\.html)?\n  Content-Security-Policy: .*)$/gm, "$1; form-action 'none'")), "/").headers.join()), "form-action 'none' (stricter) kept");
  for (const bad of ["form-action *", "form-action 'self' https://x.example", "form-action 'none'; form-action 'self'"]) ok(/form-action isn't exactly 'self' or 'none'/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)$/m, `$1; ${bad}`))) ?? ""), `${bad}: refused`);
  for (const [d, bad] of [["worker-src", "worker-src *"], ["worker-src", "worker-src 'self'"], ["object-src", "object-src 'self'"], ["base-uri", "base-uri 'self'"], ["object-src", "object-src 'none'; object-src *"]]) ok(new RegExp(`${d} isn't exactly`).test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)$/m, `$1; ${bad}`))) ?? ""), `${bad} on the page: refused`);
  ok(/Referrer-Policy other than/.test(throws(() => entryHeaders(HEADERS.replace(/^\/\n/m, "/\n  Referrer-Policy: unsafe-url\n"))) ?? ""), "a Referrer-Policy other than no-referrer on the page: refused");
  ok(/Service-Worker-Allowed/.test(throws(() => entryHeaders(HEADERS + "\n/sw.js\n  Service-Worker-Allowed: /")) ?? ""), "a Service-Worker-Allowed: refused");
  // (the site's own page policy, web/csp-policy.mts, as the entry serves it: pinned here)
  const { machinePagePolicy } = await import("./csp-policy.mts");
  const site = machinePagePolicy(["'sha256-" + "A".repeat(43) + "='"]);
  const real = entryHeaders(HEADERS.replace(/^(\/(?:index\.html)?\n  Content-Security-Policy: ).*$/gm, `$1${site}`), "dev");
  const dirs = rule(real, "/").headers.find((x) => /Content-Security-Policy/.test(x)).replace(/^\s+Content-Security-Policy: /, "").split("; ");
  ok(dirs.find((d) => d.startsWith("script-src ")) === `script-src 'self' 'wasm-unsafe-eval' 'sha256-${"A".repeat(43)}='`, "the site's page policy: script-src exactly 'self', 'wasm-unsafe-eval' and the page's hashes (no 'unsafe-inline', no other site)");
  ok(dirs.find((d) => d.startsWith("worker-src ")) === "worker-src 'self' blob:" && dirs.filter((d) => d.startsWith("worker-src ")).length === 1, "…worker-src 'self' blob:, once");
  ok(dirs.find((d) => d.startsWith("object-src ")) === "object-src 'none'" && dirs.find((d) => d.startsWith("base-uri ")) === "base-uri 'none'" && dirs.find((d) => d.startsWith("form-action ")) === "form-action 'none'" && dirs.at(-1) === "frame-ancestors 'none'", "…object-src 'none', base-uri 'none', form-action 'none' (the site's, stricter than 'self'), frame-ancestors 'none'");
  ok(dirs.join("; ") === `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-${"A".repeat(43)}='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self' data:; connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:* wss://*.proxy.runpod.net wss://*.trycloudflare.com wss:; worker-src 'self' blob:; media-src 'self' data: blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'; frame-ancestors 'none'`, "…the whole app-page policy, exactly (B v4.7 §11)");
  ok(dirs.find((d) => d.startsWith("connect-src ")) === "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:* wss://*.proxy.runpod.net wss://*.trycloudflare.com wss:", "…connect-src as it is today (any https: and wss: host: the project host's connect origin is known only at run time)");
}
// the policy variant (B v4.7 delta D1r §1 D1.2 (5)): DEV only for the exact selector "dev"; PROD otherwise, connect-src
// exactly the three PROD sources
{
  const { entryVariant } = await import("./cocalc-entry.mts");
  const { PROD_CONNECT_PATTERNS } = await import("./cocalc-entry-worker/entry-policy.mjs");
  for (const sel of [undefined, null, "", "prd", "Dev", "DEV", "staging", "prod", " dev", "dev "]) ok(entryVariant(sel) === "prod", `selector ${JSON.stringify(sel)}: the PROD policy`);
  ok(entryVariant("dev") === "dev", "selector \"dev\": the DEV policy");
  const { machinePagePolicy } = await import("./csp-policy.mts");
  const site = HEADERS.replace(/^(\/(?:index\.html)?\n  Content-Security-Policy: ).*$/gm, `$1${machinePagePolicy(["'sha256-" + "A".repeat(43) + "='"])}`);
  const conn = (h, p) => rule(h, p).headers.find((x) => /Content-Security-Policy/.test(x)).split(";").map((d) => d.trim()).find((d) => d.startsWith("connect-src"));
  for (const p of ["/", "/index.html"]) {
    ok(conn(entryHeaders(site), p) === "connect-src 'self' https://*.cocalc.ai wss://*.cocalc.ai" && conn(entryHeaders(site, "prod"), p) === conn(entryHeaders(site), p), `${p}: PROD (the default): connect-src exactly 'self' https://*.cocalc.ai wss://*.cocalc.ai`);
    ok(conn(entryHeaders(site, "dev"), p) === "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:* wss://*.proxy.runpod.net wss://*.trycloudflare.com wss:", `${p}: DEV: the wide interim`);
  }
  ok(PROD_CONNECT_PATTERNS.join(" ") === "'self' https://*.cocalc.ai wss://*.cocalc.ai", "the PROD set is entry-config.mjs's reviewed constant");
  ok(rule(entryHeaders(site), "/runner/*").headers.join() === rule(entryHeaders(site, "dev"), "/runner/*").headers.join(), "the runner's rule the same in both variants");
  // (the build: PROD unless told dev)
  for (const [variant, want] of [[undefined, "'self' https://*.cocalc.ai wss://*.cocalc.ai"], ["prod", "'self' https://*.cocalc.ai wss://*.cocalc.ai"], ["dev", "'self' https: http: wss:"]]) {
    const dir = site0(), out = join(dir, "..", "sb-entry-v-" + Date.now() + Math.random());
    try {
      buildEntry(dir, out, [SHELL], variant);
      ok(conn(readFileSync(join(out, "_headers"), "utf8"), "/") === `connect-src ${want}`, `the built entry (${variant ?? "no selector"}): connect-src ${want}`);
    } finally { rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
  }
}
// the output shell's hashes, the single exception (D1r §1 D1.1): each must be a runnable inline script in its built HTML
{
  const { shellExceptions } = await import("./cocalc-entry.mts");
  const d = mkdtempSync(join(tmpdir(), "sb-shell-"));
  try {
    ok(shellExceptions(d).length === 0, "no shell-script-hash: no exception");
    writeFileSync(join(d, "shell-script-hash"), "");
    ok(shellExceptions(d).length === 0, "an empty one: no exception");
    mkdirSync(join(d, "production"));
    writeFileSync(join(d, "production", "index.html"), '<html><body><script>shell()</script><script type="application/json">{"x":1}</script></body></html>');
    writeFileSync(join(d, "shell-script-hash"), SHELL + "\n");
    ok(JSON.stringify(shellExceptions(d)) === JSON.stringify([SHELL]), "a listed hash that is the shell's built inline script: the exception");
    writeFileSync(join(d, "shell-script-hash"), `${SHELL}\n${sha("math()")}\n`);
    ok(/matches neither a runnable inline script in the output shell's built HTML nor the built output-shell-math\.js/.test(throws(() => shellExceptions(d)) ?? ""), "a listed hash that matches no inline script there (and no math file): the build fails");
    writeFileSync(join(d, "shell-script-hash"), `${sha('{"x":1}')}\n`);
    ok(/matches neither/.test(throws(() => shellExceptions(d)) ?? ""), "…nor a data block's (not runnable)");
    // (D1r-a: (b) the built output-shell-math.js of the same build)
    const mathFile = join(d, "output-shell-math.js");
    writeFileSync(mathFile, "math()");
    writeFileSync(join(d, "shell-script-hash"), `${SHELL}\n${sha("math()")}\n`);
    ok(JSON.stringify(shellExceptions(d, mathFile)) === JSON.stringify([SHELL, sha("math()")]), "D1r-a: the shell's hash and the built math file's both pass");
    writeFileSync(join(d, "shell-script-hash"), `${SHELL}\n${sha("math()")}\n${sha("other()")}\n`);
    ok(/sha256-.* matches neither/.test(throws(() => shellExceptions(d, mathFile)) ?? ""), "D1r-a: an extra listed hash matching neither artifact fails");
    writeFileSync(join(d, "shell-script-hash"), `${SHELL}\n${sha("math()")}\n`);
    writeFileSync(mathFile, "math();");
    ok(/matches neither/.test(throws(() => shellExceptions(d, mathFile)) ?? ""), "D1r-a: one byte changed in output-shell-math.js after the list is written fails");
  } finally { rmSync(d, { recursive: true, force: true }); }
}
// D1r-a's required test, on the real output-shell build with math (web/build.ts's own steps, into a temporary
// directory): (a) the shell's hash and output-shell-math.js's both pass; (b) an extra listed hash fails; (c) one byte
// changed in output-shell-math.js after the list is written fails. Needs the installed katex (CI's checkout has it)
{
  const katex = new URL("../node_modules/katex/dist/", import.meta.url).pathname;
  // (under CI=true a missing katex is a failure, never a skip: CI's checkout has node_modules)
  if (!existsSync(join(katex, "katex.min.js"))) { if (process.env.CI === "true") ok(false, "CI: no node_modules/katex, so D1r-a's real-build test can't run"); else console.log("note: no node_modules/katex: D1r-a's real-build test isn't run here"); }
  else {
    const { shellExceptions } = await import("./cocalc-entry.mts");
    const { buildOutputShell, buildMathAssets, hostedShellFiles } = await import("./output-shell/build.mts");
    const { SITES } = await import("./output-shell/sites.mts");
    const top = mkdtempSync(join(tmpdir(), "sb-d1ra-")), shellDir = join(top, "dist-output-shell"), mathFile = join(top, "dist", "output-shell-math.js");
    try {
      mkdirSync(join(top, "dist"), { recursive: true });
      const math = buildMathAssets(katex);
      writeFileSync(mathFile, math.js);
      const built = await buildOutputShell((o) => Bun.build(o), new URL("./output-shell/shell.js", import.meta.url).pathname, math);
      for (const [env, st] of Object.entries(SITES)) {
        mkdirSync(join(shellDir, env), { recursive: true });
        for (const [f, text] of Object.entries(hostedShellFiles(built, st.ancestors))) writeFileSync(join(shellDir, env, f), text);
      }
      const list = (hs) => writeFileSync(join(shellDir, "shell-script-hash"), hs.join("\n") + "\n");
      list(built.scriptHashes);
      const err = throws(() => shellExceptions(shellDir, mathFile));
      ok(built.scriptHashes.length === 2 && err === null, `D1r-a, the real build with math: the shell's hash and output-shell-math.js's both pass${err ? ": " + err : ""}`);
      ok(/matches neither/.test(throws(() => shellExceptions(shellDir)) ?? ""), "…(and without the math file, D1r's rule alone, KaTeX's hash fails: why D1r-a)");
      list([...built.scriptHashes, sha("extra")]);
      ok(/matches neither/.test(throws(() => shellExceptions(shellDir, mathFile)) ?? ""), "D1r-a (b): an extra listed hash matching neither artifact fails");
      list(built.scriptHashes);
      const bytes = readFileSync(mathFile); bytes[bytes.length - 1] ^= 1; writeFileSync(mathFile, bytes);
      ok(/matches neither/.test(throws(() => shellExceptions(shellDir, mathFile)) ?? ""), "D1r-a (c): one byte changed in output-shell-math.js after the list is written fails");
    } finally { rmSync(top, { recursive: true, force: true }); }
  }
}
// D1r-a's implementation review: (1) the built output-shell-math.js is byte-identical to the lockfile-pinned katex
// 0.19.0's dist/katex.min.js (nothing else: no auto-render, no contrib, no wrapper); (3) the fetched script goes into the
// math frame's srcdoc byte for byte (output-frames.js mathSrcdoc), so the inline script there is exactly that hash
{
  // (the pin: pnpm-lock.yaml's root importer resolves katex to 0.19.0)
  const lock = readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8");
  const importer = /\n {6}katex:\n {8}specifier: ([^\n]+)\n {8}version: ([^\n]+)\n/.exec(lock);
  ok(importer?.[2] === "0.19.0" && /\n {2}katex@0\.19\.0:\n/.test(lock), `pnpm-lock.yaml pins katex at 0.19.0 (${importer?.[2]})`);
  const pinnedKatex = (built, katexMin) => Buffer.from(built).equals(Buffer.from(katexMin));
  const katexDir = new URL("../node_modules/katex/", import.meta.url).pathname;
  const builtMath = new URL("./dist/output-shell-math.js", import.meta.url).pathname;
  let katexJs = null;
  if (!existsSync(join(katexDir, "dist", "katex.min.js"))) { if (process.env.CI === "true") ok(false, "CI: no node_modules/katex, so the byte-identity test can't run"); else console.log("note: no node_modules/katex: the byte-identity test isn't run here"); }
  else {
    ok(JSON.parse(readFileSync(join(katexDir, "package.json"), "utf8")).version === "0.19.0", "node_modules' katex is the pinned 0.19.0");
    katexJs = readFileSync(join(katexDir, "dist", "katex.min.js"));
    const { buildMathAssets } = await import("./output-shell/build.mts");
    const math = buildMathAssets(join(katexDir, "dist"));
    ok(pinnedKatex(Buffer.from(math.js), katexJs), "the output-shell math script the build writes is byte-identical to katex 0.19.0's dist/katex.min.js");
    if (existsSync(builtMath)) ok(pinnedKatex(readFileSync(builtMath), katexJs), "web/dist/output-shell-math.js (built): byte-identical to dist/katex.min.js");
    // (anything else fails: auto-render, contrib, a wrapper, an added byte)
    const others = [["auto-render", join(katexDir, "dist", "contrib", "auto-render.min.js")], ["copy-tex", join(katexDir, "dist", "contrib", "copy-tex.min.js")]].filter(([, f]) => existsSync(f));
    for (const [what, f] of others) ok(!pinnedKatex(readFileSync(f), katexJs), `…contrib ${what} instead: fails`);
    ok(!pinnedKatex(Buffer.concat([katexJs, readFileSync(others[0]?.[1] ?? join(katexDir, "dist", "katex.min.js"))]), katexJs), "…KaTeX with auto-render appended: fails");
    ok(!pinnedKatex(Buffer.from(`(function(){${katexJs}})();`), katexJs), "…KaTeX in a wrapper: fails");
    ok(!pinnedKatex(Buffer.concat([katexJs, Buffer.from("\n")]), katexJs), "…one byte more: fails");
  }
  // (3) mathSrcdoc: the fetched text inlined byte for byte; the frame's inline script is exactly the listed hash
  const { mathSrcdoc } = await import("./notebook/output-frames.js");
  const js = katexJs ? katexJs.toString("utf8") : "self.katex={render:function(){}};/* é ✓ */", css = ".katex{font:1em serif}";
  const shell = '<!doctype html><html><head><meta charset="utf-8"><title>output</title></head><body><script>shell()</script></body></html>';
  const asked = [];
  const fetcher = async (u, o) => { asked.push([String(u), o.integrity]); return new Response(String(u).endsWith(".js") ? js : css); };
  const doc = await mathSrcdoc(shell, { js: "output-shell-math.js", css: "output-shell-math.css", jsIntegrity: "sha256-J", cssIntegrity: "sha256-C" }, "https://p-x.example/", fetcher);
  ok(typeof doc === "string" && doc.split(`<script>${js}</script>`).length === 2 && doc.indexOf(`<script>${js}</script>`) < doc.indexOf("</head>"), "mathSrcdoc: the fetched script's text inlined byte for byte, once, before </head>");
  ok(inlineScriptHashes(doc ?? "").includes(sha(js)) && inlineScriptHashes(doc ?? "").includes(sha("shell()")), "…so the math frame's inline scripts are exactly the shell's and the fetched file's hashes");
  ok(JSON.stringify(asked) === JSON.stringify([["https://p-x.example/output-shell-math.js", "sha256-J"], ["https://p-x.example/output-shell-math.css", "sha256-C"]]), "…fetched from the page's own site with the pinned integrity");
}
// the page
{
  const p = entryPage(PAGE);
  ok(p.includes(`<head>\n${ENTRY_META}`) && p.replace(`\n${ENTRY_META}`, "") === PAGE, "the page: the meta tag added, nothing else changed");
  ok(/not one <head>/.test(throws(() => entryPage("<html><body></body></html>")) ?? ""), "a page without <head>: refused");
}
// the whole site
{
  const dir = site(), out = join(dir, "..", "sb-entry-out-" + Date.now());
  buildEntry(dir, out, [SHELL]);
  ok(!existsSync(join(out, "agents")) && !existsSync(join(out, "s")) && !existsSync(join(out, "frame")) && !existsSync(join(out, "board")), "the agents page, shares, frames and boards: left out");
  ok(existsSync(join(out, "runner/index.html")) && existsSync(join(out, "engine/0123456789abcdef0123/runner/index.html")) && existsSync(join(out, "lib/python.src.json")) && existsSync(join(out, "sagebrush-app.js")), "the runners and the page's files: kept");
  const page = readFileSync(join(out, "index.html"));
  ok(page.toString().includes(ENTRY_META), "the page says it is the entry");
  ok(!existsSync(join(out, "sw.js")) && existsSync(join(dir, "sw.js")), "no service worker on the entry: the site's sw.js left out (the site keeps its own)");
  rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
// the page's inline scripts against its policy, recomputed from the built HTML (SEC (4))
{
  ok(JSON.stringify(inlineScriptHashes('<script>a()</script><script src="/x.js"></script><script type="module">b()</script><script type="application/json">{"c":1}</script><SCRIPT>d()</SCRIPT >')) === JSON.stringify([sha("a()"), sha("b()"), sha("d()")]), "inline scripts: each a browser runs, by its exact text (no src, no data block)");
  const h = entryHeaders(HEADERS);
  ok(scriptHashProblems(entryPage(PAGE), h, [SHELL]).length === 0, "the fixture page: every inline script hashed, every hash its or the output shell's");
  ok(/an inline script without its hash/.test(scriptHashProblems(PAGE.replace("</head>", "<script>evil()</script></head>"), h, [SHELL]).join()), "an inline script the policy lacks: a problem");
  ok(/an inline script without its hash/.test(scriptHashProblems(PAGE.replace("boot()", "boot( )"), h, [SHELL]).join()), "…one changed by a byte: a problem");
  ok(/lists 'sha256-.*no inline script/.test(scriptHashProblems(PAGE, h, []).join()), "a hash in the policy that is no inline script's nor the shell's: a problem");
  const run = (page, shell = [SHELL]) => {
    const dir = site({ "index.html": page }), out = join(dir, "..", "sb-entry-h-" + Date.now() + Math.random());
    try { return throws(() => buildEntry(dir, out, shell)); } finally { rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
  };
  ok(run(PAGE) === null, "the build: a page matching its policy is made");
  ok(/script hashes don't match its policy: \/: an inline script without its hash/.test(run(PAGE.replace("</head>", "<script>evil()</script></head>")) ?? ""), "the build stops on an inline script without its hash");
  ok(/script-src lists .*no inline script/.test(run(PAGE, []) ?? ""), "…and on a policy hash no script of the page's (nor the shell's) has");
}
{
  const dir = site({ "docs/index.html": "<html>docs</html>" }), out = join(dir, "..", "sb-entry-out2-" + Date.now());
  ok(/docs\/index\.html/.test(throws(() => buildEntry(dir, out, [SHELL])) ?? ""), "a page the builder doesn't know (docs/index.html): the build stops, naming it");
  rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
for (const doc of ["lib/help.htm", "icons/logo.svg", "katex/feed.xml", "lib/page.xhtml", "lib/x.shtml", "help.xhtm", "lib/x.unknownkind", "lib/NOEXT", "engine/0123456789abcdef0123/other.html", "engine/x/runner/index.html", "lib/a.JS"]) {
  const dir = site({ [doc]: '<html xmlns="http://www.w3.org/1999/xhtml"><script>x()</script></html>' }), out = join(dir, "..", "sb-entry-doc-" + Date.now());
  ok(throws(() => buildEntry(dir, out, [SHELL]))?.includes(doc) && !existsSync(out), `a file the builder doesn't know (${doc}): the build stops, naming it, nothing made`);
  rmSync(dir, { recursive: true, force: true });
}
// a refused rebuild leaves the last good entry as it was
{
  const dir = site(), out = join(dir, "..", "sb-entry-keep-" + Date.now());
  buildEntry(dir, out, [SHELL]);
  const before = readFileSync(join(out, "_headers"), "utf8");
  writeFileSync(join(dir, "help.html"), "<html>help</html>");
  const err = throws(() => buildEntry(dir, out, [SHELL]));
  ok(/help\.html/.test(err ?? "") && !existsSync(join(out, "help.html")) && readFileSync(join(out, "_headers"), "utf8") === before && readFileSync(join(out, "index.html"), "utf8").includes(ENTRY_META), "a refused rebuild: the last entry kept whole, the unknown page not in it");
  ok(!readdirSync(join(dir, "..")).some((e) => e.startsWith(basename(out) + ".building-")), "…and no half-made directory left beside it");
  rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
// OUT never DIST, inside it, or holding it
{
  const dir = site();
  ok(/neither the site's/.test(throws(() => buildEntry(dir, dir, [SHELL])) ?? "") && existsSync(join(dir, "index.html")) && existsSync(join(dir, "agents/index.html")), "OUT the same as DIST: refused, the site intact");
  ok(/neither the site's/.test(throws(() => buildEntry(dir, join(dir, "entry"), [SHELL])) ?? "") && existsSync(join(dir, "index.html")), "OUT inside DIST: refused");
  ok(/neither the site's/.test(throws(() => buildEntry(dir, dirname(dir), [SHELL])) ?? "") && existsSync(join(dir, "index.html")), "OUT holding DIST: refused, nothing deleted");
  rmSync(dir, { recursive: true, force: true });
}
{
  // (OUT naming DIST's parent through a symbolic link to its parent: the same directory, refused, nothing deleted)
  const top = mkdtempSync(join(tmpdir(), "sb-entry-link-")), release = join(top, "release");
  const dir = site();
  mkdirSync(release); writeFileSync(join(release, "keep.txt"), "kept");
  const dist = join(release, "dist");
  cpSync(dir, dist, { recursive: true });
  symlinkSync(top, join(top, "link"));
  const err = throws(() => buildEntry(dist, join(top, "link", "release"), [SHELL]));
  ok(/neither the site's/.test(err ?? "") && existsSync(join(dist, "index.html")) && readFileSync(join(release, "keep.txt"), "utf8") === "kept", `OUT holding DIST through a symbolic link: refused, the site and the release's files intact (${err})`);
  rmSync(top, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
{
  // (a site beside OUT named like a half-made directory, OUT.building-<this process>: built from, never deleted)
  const top = mkdtempSync(join(tmpdir(), "sb-entry-name-")), out = join(top, "entry"), dist = `${out}.building-${process.pid}`;
  const dir = site();
  cpSync(dir, dist, { recursive: true });
  const err = throws(() => buildEntry(dist, out, [SHELL]));
  ok(err === null && existsSync(join(dist, "index.html")) && existsSync(join(dist, "agents/index.html")) && readFileSync(join(out, "index.html"), "utf8").includes(ENTRY_META), `a site named ${basename(dist)}: built from and kept (${err})`);
  rmSync(top, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
// web/dist, when built
{
  const dist = new URL("./dist/", import.meta.url).pathname;
  if (!existsSync(join(dist, "index.html"))) console.log("note: no web/dist (bun web/build.ts): the built site isn't checked");
  else {
    const out = mkdtempSync(join(tmpdir(), "sb-entry-dist-"));
    const { shellExceptions } = await import("./cocalc-entry.mts");
    let shell = [];
    const shellErr = throws(() => { shell = shellExceptions(new URL("./dist-output-shell/", import.meta.url).pathname, join(dist, "output-shell-math.js")); });
    ok(shellErr === null, `web/dist-output-shell: every listed hash a runnable inline script of the shell's built HTML or the built output-shell-math.js${shellErr ? ": " + shellErr : ""}`);
    const err = throws(() => buildEntry(dist, out, shell));
    ok(err === null, `web/dist makes the entry${err ? ": " + err : ""}`);
    if (err === null) {
      const h = readFileSync(join(out, "_headers"), "utf8");
      ok(rule(h, "/")?.headers.some((x) => /frame-ancestors 'none'/.test(x)) && rule(h, "/index.html")?.headers.some((x) => /frame-ancestors 'none'/.test(x)), "web/dist: the notebook page unframeable");
      ok(!existsSync(join(out, "sw.js")), "web/dist: no service worker on the entry");
      ok(scriptHashProblems(readFileSync(join(out, "index.html"), "utf8"), h, shell).length === 0, "web/dist: the built page's inline scripts exactly its policy's hashes (and the output shell's)");
    }
    rmSync(out, { recursive: true, force: true });
  }
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
