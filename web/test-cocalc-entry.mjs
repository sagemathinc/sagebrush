// ci: checks.3 order=157 runner=bun
// The per-project CoCalc entry's site (web/cocalc-entry.mts; plan v3.24 §0, §5, S5), made from a small built site
// here, and from web/dist when it is built:
//   - only the notebook page and the runners are served: the other pages' directories are left out, and a page the
//     builder doesn't know stops it;
//   - the notebook page's rules (/ and /index.html) say frame-ancestors 'none' and X-Frame-Options DENY; the runner's
//     keep 'self' (the page frames it); the other pages' rules are gone; isolation and nosniff are kept;
//   - the page carries the entry's meta tag, and nothing else of it changes (its scripts, so their hashes, intact);
//   - the service worker's record of the page has the new page's SHA-256 and size and the entry's headers.
//   bun web/test-cocalc-entry.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ENTRY_META, buildEntry, entryHeaders, entryPage, parseHeaders } from "./cocalc-entry.mts";

let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const throws = (f) => { try { f(); return null; } catch (e) { return String(e?.message ?? e); } };
const POLICY = (fa) => `default-src 'self'; script-src 'self' 'sha256-AAAA'; img-src 'self' data: blob: https: http:; connect-src 'self' https: http:; frame-ancestors ${fa}`;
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
const rule = (text, path) => parseHeaders(text).rules.find((r) => r.path === path);

// the headers
{
  const h = entryHeaders(HEADERS);
  for (const p of ["/", "/index.html"]) {
    const r = rule(h, p);
    ok(r && r.headers.some((x) => /frame-ancestors 'none'$/.test(x)) && !r.headers.some((x) => /frame-ancestors 'self'/.test(x)) && r.headers.includes("  X-Frame-Options: DENY"), `${p}: frame-ancestors 'none', X-Frame-Options DENY`);
  }
  ok(rule(h, "/runner/*")?.headers.some((x) => /frame-ancestors 'self'/.test(x)) && rule(h, "/runner/*").headers.includes("  X-Frame-Options: SAMEORIGIN"), "the runner keeps 'self' (the page frames it)");
  ok(!rule(h, "/agents/*") && !rule(h, "/frame/*") && !rule(h, "/s/og.png"), "the left-out pages' rules are gone");
  ok(["  Cross-Origin-Opener-Policy: same-origin", "  Cross-Origin-Embedder-Policy: require-corp", "  X-Content-Type-Options: nosniff"].every((x) => rule(h, "/*")?.headers.includes(x)), "isolation and nosniff kept");
  ok(rule(h, "/").headers.find((x) => /Content-Security-Policy/.test(x)).includes("img-src 'self' data: blob: https: http:") && rule(h, "/").headers.find((x) => /Content-Security-Policy/.test(x)).includes("connect-src 'self' https: http:"), "the page policy otherwise as the site's (https: for CoCalc's pictures and the host's sockets)");
  ok(/not both there/.test(throws(() => entryHeaders(HEADERS.replace(/^\/index\.html$/m, "/other.html"))) ?? ""), "a site without /index.html's rule: refused");
  ok(/frame-ancestors 'self'/.test(throws(() => entryHeaders(HEADERS.replace(/^(\/\n  Content-Security-Policy: .*)frame-ancestors 'self'/m, "$1frame-ancestors *"))) ?? ""), "a page policy without frame-ancestors 'self': refused, not passed through");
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
  buildEntry(dir, out);
  ok(!existsSync(join(out, "agents")) && !existsSync(join(out, "s")) && !existsSync(join(out, "frame")) && !existsSync(join(out, "board")), "the agents page, shares, frames and boards: left out");
  ok(existsSync(join(out, "runner/index.html")) && existsSync(join(out, "engine/0123456789abcdef0123/runner/index.html")) && existsSync(join(out, "lib/python.src.json")) && existsSync(join(out, "sagebrush-app.js")), "the runners and the page's files: kept");
  const page = readFileSync(join(out, "index.html"));
  ok(page.toString().includes(ENTRY_META), "the page says it is the entry");
  const sw = readFileSync(join(out, "sw.js"), "utf8"), d = JSON.parse(/const DIGESTS = (.*);\n/.exec(sw)[1]);
  ok(d["./"].sha256 === createHash("sha256").update(page).digest("hex") && d["./"].size === page.length, "the service worker's record of the page: its new SHA-256 and size");
  ok(/frame-ancestors 'none'$/.test(d["./"].headers["Content-Security-Policy"]) && d["./"].headers["X-Frame-Options"] === "DENY" && d["./"].headers["Content-Type"] === "text/html; charset=utf-8", "…and the entry's headers (the rest kept)");
  ok(JSON.stringify(d["sagebrush-app.js"]) === JSON.stringify({ sha256: "00", size: 1, headers: {} }) && sw.startsWith('const VERSION = "x";') && sw.endsWith('self.addEventListener("fetch", () => {});\n'), "…the other records and the script unchanged");
  rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
{
  const dir = site({ "docs/index.html": "<html>docs</html>" }), out = join(dir, "..", "sb-entry-out2-" + Date.now());
  ok(/docs\/index\.html/.test(throws(() => buildEntry(dir, out)) ?? ""), "a page the builder doesn't know (docs/index.html): the build stops, naming it");
  rmSync(out, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
}
// web/dist, when built
{
  const dist = new URL("./dist/", import.meta.url).pathname;
  if (!existsSync(join(dist, "index.html"))) console.log("note: no web/dist (bun web/build.ts): the built site isn't checked");
  else {
    const out = mkdtempSync(join(tmpdir(), "sb-entry-dist-"));
    const err = throws(() => buildEntry(dist, out));
    ok(err === null, `web/dist makes the entry${err ? ": " + err : ""}`);
    if (err === null) {
      const h = readFileSync(join(out, "_headers"), "utf8");
      ok(rule(h, "/")?.headers.some((x) => /frame-ancestors 'none'/.test(x)) && rule(h, "/index.html")?.headers.some((x) => /frame-ancestors 'none'/.test(x)), "web/dist: the notebook page unframeable");
      const sw = readFileSync(join(out, "sw.js"), "utf8"), i = sw.indexOf("const DIGESTS = "), d = JSON.parse(sw.slice(i + 16, sw.indexOf(";\n", i)));
      ok(d["./"].sha256 === createHash("sha256").update(readFileSync(join(out, "index.html"))).digest("hex") && d["./"].headers["X-Frame-Options"] === "DENY", "web/dist: the service worker's record is the entry's page");
    }
    rmSync(out, { recursive: true, force: true });
  }
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
