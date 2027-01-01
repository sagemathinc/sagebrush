// ci: checks.2 order=10 runner=bun
// Framing (security audit G-1): every HTML route the site serves says who may
// frame it, so another site can't put a page of ours in a frame and steer the
// clicks on it (clickjacking: the agents page's Allow and "Remember this
// agent").  Read from the _headers web/csp.ts writes, the way Cloudflare
// applies them: every rule whose path matches a URL adds its headers.
// - /agents/ and everything under it: frame-ancestors 'none' and X-Frame-Options DENY;
// - the routes made to be embedded (EMBEDDABLE): frame-ancestors * and no X-Frame-Options;
// - every other page: frame-ancestors 'self' or 'none', with X-Frame-Options SAMEORIGIN or DENY to match.
// Checked on a fixture site with a page in each kind of place, and on web/dist and
// web/site/public when a build has written them (CI builds before this step).  The checker is
// shown to refuse a policy without frame-ancestors, one with it but without X-Frame-Options,
// and a page under /agents/ that allows 'self', each a case of its own.
// And scripts (security audit G-2): no rule's script-src names another site, only 'self', its pages' hashes,
// 'wasm-unsafe-eval', and blob: and 'unsafe-eval' on the rules that have them (the runner's, the frame's, the
// shell worker's), with a control for each wrong shape; the examples gallery's (/examples/, data only), none at all.
// And nosniff (security audit G-3a): the /* rule of every page set, and every atlas response (C-H, C-A).
//   bun web/test-frame-ancestors.mjs
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const here = dirname(new URL(import.meta.url).pathname);
const { headersFor } = await import(join(here, "csp.ts"));
let bad = 0;
const ok = (c, what) => { if (c) console.log("ok   " + what); else { bad = 1; console.log("FAIL " + what); } };

// the routes meant to be framed by other sites, each with where that is decided
const EMBEDDABLE = [
  "/frame/", // web/csp-policy.mts:92 framePolicy (frame-ancestors *, sandboxed without allow-same-origin), web/csp.ts:60; design/frame.md
];
// (not in _headers, so not here: the cloud's LTI pages, whose Worker computes frame-ancestors from the approved
// registrations' origins (sagebrush-cloud-private web/lti/pages.ts:9-25); `sagebrush board open`'s local server,
// which serves the frame's policy with frame-ancestors 'none' (src/board-open.ts:125-131, test/board-open.test.ts).
// Headers a Worker sets have their own checks: web/atlas/server.ts in web/atlas/test-atlas.mjs, the preview
// Worker (the agents host) in web/preview/test-preview.mjs; the service worker's kept copy of index.html takes its
// headers from web/build.ts, the same pagePolicy and frameOptions.)

// _headers text -> rules: [pattern, [[name, value], ...]]
export function parseHeaders(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) rules.push([line.trim(), []]);
    else if (rules.length) {
      const i = line.indexOf(":");
      rules.at(-1)[1].push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}
// Cloudflare's matching: an exact path, a splat (*) and placeholders (:name, the gallery's /examples/latex/:slug/)
const { matches } = await import(join(here, "csp.ts"));
// the headers a URL gets: every matching rule's
export const effective = (rules, url) => rules.filter(([p]) => matches(p, url)).flatMap(([, h]) => h);

const urlsOf = (p) => (p === "index.html" ? ["/", "/index.html"] : p.endsWith("/index.html") ? ["/" + p.slice(0, -10), "/" + p] : ["/" + p, "/" + p.slice(0, -5)]);
function pages(dir, rel = "") {
  const out = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...pages(dir, p));
    else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

// One URL's framing, as a list of problems (empty: as it should be).
// (`site`: the site's folder, whose first page is the Agents page: web/build.ts SITE_MOVED)
export function framingProblems(rules, url, site = false) {
  const h = effective(rules, url);
  const csps = h.filter(([n]) => n === "content-security-policy").map(([, v]) => v);
  const xfo = h.filter(([n]) => n === "x-frame-options").map(([, v]) => v.toUpperCase());
  const fa = csps.flatMap((c) => c.split(";").map((d) => d.trim()).filter((d) => /^frame-ancestors\b/i.test(d)));
  const out = [];
  if (csps.length !== 1) out.push(`${csps.length} policies`);
  if (fa.length !== 1) return [...out, `frame-ancestors given ${fa.length} times`];
  const src = fa[0].replace(/^frame-ancestors\s+/i, "").trim();
  const embeddable = EMBEDDABLE.some((p) => url.startsWith(p));
  if (url === "/agents" || url.startsWith("/agents/") || (site && (url === "/" || url === "/index.html"))) {
    if (src !== "'none'") out.push(`frame-ancestors ${src}, not 'none'`);
    if (xfo.length !== 1 || xfo[0] !== "DENY") out.push(`X-Frame-Options ${JSON.stringify(xfo)}, not DENY`);
  } else if (embeddable) {
    if (src !== "*") out.push(`an embeddable route with frame-ancestors ${src}`);
    if (xfo.length) out.push(`an embeddable route with X-Frame-Options ${JSON.stringify(xfo)}`);
  } else {
    if (src !== "'self'" && src !== "'none'") out.push(`frame-ancestors ${src}`);
    const want = src === "'none'" ? "DENY" : "SAMEORIGIN";
    if (xfo.length !== 1 || xfo[0] !== want) out.push(`X-Frame-Options ${JSON.stringify(xfo)}, not ${want}`);
  }
  return out;
}

function wrongOf(dir, headers = headersFor) {
  const rules = parseHeaders(headers(dir));
  const urls = pages(dir).flatMap(urlsOf), site = existsSync(join(dir, "notebook.html"));
  return { urls, wrong: urls.map((u) => [u, framingProblems(rules, u, site)]).filter(([, p]) => p.length) };
}
// script-src (security audit G-2), per policy: exactly the tokens it has today (web/csp-policy.mts, the
// files-runner srcdoc's meta, the preview Worker's scripts), less the analytics beacon's host; 'sha256-' hashes
// where a policy takes its pages' scripts by hash.  No host, scheme, * or other keyword anywhere, but the fallback frame's two pinned CDN directories.
const SCRIPT_SRC = {
  page: ["'self'", "'wasm-unsafe-eval'"], // pagePolicy (and the atlas's, web/atlas/server.ts)
  shell: ["'self'", "blob:"], // shellWorkerPolicy
  runner: ["'unsafe-eval'", "'wasm-unsafe-eval'", "blob:"], // runnerPolicy (/runner/*, /engine/*)
  frame: ["'self'", "'unsafe-eval'", "'wasm-unsafe-eval'", "blob:"], // framePolicy (/frame/*)
  // fallbackPolicy (/fallback/*): the two pinned runtime directories, the only script hosts (connect-src also allows
  // webR's package repository; FALLBACK_POLICY below pins every directive)
  fallback: ["'unsafe-eval'", "'wasm-unsafe-eval'", "blob:", "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/", "https://webr.r-wasm.org/v0.6.1/"],
  file: ["'unsafe-inline'", "'unsafe-eval'", "data:", "blob:"], // pageFramePolicy (/page-frame/*, a person's .html file: PAGE_FRAME_POLICY below pins every directive)
  srcdoc: ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", "blob:"], // web/notebook/files-runner.js's meta
  preview: ["'self'", "blob:", "'unsafe-eval'", "'wasm-unsafe-eval'"], // web/preview/worker.mjs SCRIPT_POLICY
};
const HASHED = ["page", "runner", "frame", "fallback"];
// (a _headers rule's policy: by its path, as web/csp.ts chooses it)
const kindOf = (pattern) => (pattern.startsWith("/examples/") ? "data" : pattern === "/frame/*" ? "frame" : pattern === "/page-frame/*" ? "file" : pattern === "/fallback/*" ? "fallback" : pattern === "/runner/*" || pattern === "/engine/*" ? "runner" : pattern === "/shell/worker-boot.js" ? "shell" : "page");
export function scriptSrcProblems(kind, csp) {
  const d = csp.split(";").map((x) => x.trim()).filter((x) => /^script-src\b/i.test(x));
  // (the examples gallery's pages, data only (csp-policy.mts examplesPolicy): no script-src, default-src 'none')
  if (kind === "data") return [...(d.length ? [`script-src on a data page`] : []), ...(/(^|;)\s*default-src 'none'\s*(;|$)/.test(csp) ? [] : ["default-src not 'none'"])];
  if (d.length !== 1) return [`script-src given ${d.length} times`];
  // (exactly: nothing beyond the policy's set and its hashes, nothing of the set missing, nothing twice)
  const tokens = d[0].split(/\s+/).slice(1);
  return [
    ...tokens.filter((t, i) => tokens.indexOf(t) !== i).map((t) => `script-src ${t} twice`),
    ...tokens.filter((t) => !SCRIPT_SRC[kind].includes(t) && !(HASHED.includes(kind) && /^'sha256-[A-Za-z0-9+/]+=*'$/.test(t))).map((t) => `script-src ${t}`),
    ...SCRIPT_SRC[kind].filter((t) => !tokens.includes(t)).map((t) => `script-src lacks ${t}`),
  ];
}
const policiesOf = (text) => parseHeaders(text).flatMap(([p, h]) => h.filter(([n]) => n === "content-security-policy").map(([, v]) => [p, v]));
// the _headers rules whose script-src is wrong
const scriptWrong = (text) => policiesOf(text).filter(([p, v]) => scriptSrcProblems(kindOf(p), v).length).map(([p]) => p);
// the preview metadata prepare.mjs writes from them (the agents host's policies): [file, csp]
const { prepare } = await import(join(here, "..", "scripts", "preview", "prepare.mjs"));
function previewPolicies(dir, text) {
  writeFileSync(join(dir, "_headers"), text);
  const out = [...prepare(dir, "agents.sagebrush.cloud", []).files].filter(([p]) => p.startsWith(".preview/headers/")).map(([p, f]) => [p.slice(".preview/headers/".length, -5), JSON.parse(f.bytes.toString("utf8")).csp]);
  rmSync(join(dir, "_headers"));
  return out;
}
const previewKind = (file) => kindOf(file === "shell/worker-boot.js" ? "/shell/worker-boot.js" : "/" + file.split("/")[0] + "/*");
const previewWrong = (dir, text) => previewPolicies(dir, text).filter(([f, v]) => scriptSrcProblems(previewKind(f), v).length).map(([f]) => f);

// nosniff (security audit G-3a): the /* rule, which every static file gets (the 404 page and the /s/ card's copy of
// the page headers too), says it, and so every page URL has it; one problem for a site that lacks it anywhere
export function nosniffProblems(rules, urls) {
  const has = (h) => h.some(([n, v]) => n === "x-content-type-options" && v.toLowerCase() === "nosniff");
  const star = rules.find(([p]) => p === "/*");
  return !star || !has(star[1]) || urls.some((u) => !has(effective(rules, u))) ? ["nosniff missing"] : [];
}

// The sandbox allow- tokens a rule may carry, by its policy: the runtime frames' own (framePolicy, fallbackPolicy), and
// the examples gallery's one, allow-downloads (its Download (ZIP) link, csp-policy.mts examplesPolicy); no other
// rule has any
const ALLOW = { frame: "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads", fallback: "sandbox allow-scripts", file: "sandbox allow-scripts" };
export function allowProblems(policies) {
  return policies.flatMap(([p, v]) => {
    const tokens = (v.match(/\ballow-[a-z-]+/g) ?? []).join(" "), sandbox = v.split(";").map((d) => d.trim()).filter((d) => /^sandbox\b/.test(d));
    const want = p.startsWith("/examples/") ? (sandbox.length && sandbox[0] !== "sandbox" ? "sandbox allow-downloads" : sandbox.join(" ")) : ALLOW[kindOf(p)];
    return tokens === "" && (!want || !/allow-/.test(want)) ? [] : sandbox.length === 1 && sandbox[0] === want ? [] : [`${p}: ${sandbox.join(" ") || tokens}`];
  });
}
// Cloudflare reads at most 100 rules of a _headers file (web/cloud/portable/assets.ts parseHeaders) and drops the rest:
// a site's stays at most 90, room kept
export const RULES_MAX = 90;
export const ruleCount = (text) => text.split("\n").filter((l) => l && !/^\s|^#/.test(l)).length;
function checkSite(dir, label) {
  const count = ruleCount(headersFor(dir));
  ok(count <= RULES_MAX, `${label}: ${count} _headers rules, at most ${RULES_MAX} (Cloudflare reads 100)`);
  const al = allowProblems(policiesOf(headersFor(dir)));
  ok(al.length === 0, `${label}: allow- tokens only in the sandboxes that have them (${al.join("; ") || "none elsewhere"})`);
  const { urls, wrong } = wrongOf(dir);
  for (const [u, p] of wrong.slice(0, 20)) console.log(`     ${label} ${u}: ${p.join("; ")}`);
  ok(urls.length > 0 && wrong.length === 0, `${label}: all ${urls.length} HTML URLs say who may frame them (${wrong.length} wrong)`);
  const ns = nosniffProblems(parseHeaders(headersFor(dir)), urls);
  ok(urls.length > 0 && ns.length === 0, `${label}: the /* rule and all ${urls.length} HTML URLs say nosniff (${ns.join("; ") || "none missing"})`);
  const text = headersFor(dir), n = policiesOf(text).length, w = scriptWrong(text);
  for (const p of w.slice(0, 20)) console.log(`     ${label} ${p}: ${scriptSrcProblems(kindOf(p), policiesOf(text).find(([q]) => q === p)[1]).join("; ")}`);
  ok(n > 0 && w.length === 0, `${label}: all ${n} policies' script-src exactly as allowed, no other site's (${w.length} wrong)`);
  if (existsSync(join(dir, "page-frame", "index.html"))) {
    const p = policiesOf(text).filter(([p]) => p === "/page-frame/*").map(([, v]) => v), wrong = p.length === 1 ? exactly(p[0], PAGE_FRAME_POLICY) : [`${p.length} policies for /page-frame/*`];
    ok(wrong.length === 0, `${label}: the frame of a person's .html file: its whole policy exactly as allowed, no address in it (${wrong.join("; ") || "ok"})`);
    const own = parseHeaders(text).filter(([p]) => p === "/page-frame/*").flatMap(([, h]) => h.filter(([n]) => n === "document-isolation-policy").map(([, v]) => v));
    ok(own.join() === "isolate-and-require-corp", `${label}: …in a process of its own (${own.join() || "no Document-Isolation-Policy"})`);
  }
  // (a site with the fallback frame: exactly one policy for it, exactly as allowed)
  if (!existsSync(join(dir, "fallback", "index.html"))) return;
  const fb = policiesOf(text).filter(([p]) => p === "/fallback/*").map(([, v]) => v);
  const fbWrong = fb.length === 1 ? fallbackProblems(fb[0]) : [`${fb.length} policies for /fallback/*`];
  ok(fbWrong.length === 0, `${label}: the fallback frame's whole policy exactly as allowed, its sandbox included (${fbWrong.join("; ") || "ok"})`);
}
// The fallback runtimes' frame (/fallback/*, fallbackPolicy): every directive exactly, the script-src's hashes aside.
// Its sandbox directive keeps the page at an opaque origin even opened by itself or framed without the attribute.
const FALLBACK_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net/pyodide/v314.0.8/full/ https://webr.r-wasm.org/v0.6.1/",
  "worker-src blob: https://cdn.jsdelivr.net/pyodide/v314.0.8/full/ https://webr.r-wasm.org/v0.6.1/",
  "connect-src blob: https://cdn.jsdelivr.net/pyodide/v314.0.8/full/ https://webr.r-wasm.org/v0.6.1/ https://repo.r-wasm.org/",
  "img-src blob: data:",
  "base-uri 'none'",
  "form-action 'none'",
  "sandbox allow-scripts",
  "frame-ancestors 'self'",
];
// The frame a person's .html file is shown in (/page-frame/*, pageFramePolicy): every directive exactly
const PAGE_FRAME_POLICY = [
  "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' data: blob:", "style-src 'unsafe-inline' data:", "img-src data: blob:", "font-src data: blob:", "media-src data: blob:", "worker-src blob:",
  "connect-src 'none'", "frame-src 'none'", "object-src 'none'", "manifest-src 'none'", "form-action 'none'", "base-uri about:", "webrtc 'block'", "sandbox allow-scripts", "frame-ancestors 'self'",
];
const exactly = (csp, want) => { const got = csp.split(";").map((x) => x.trim()).filter(Boolean); return [...got.filter((d) => !want.includes(d)).map((d) => `unexpected: ${d}`), ...want.filter((d) => !got.includes(d)).map((d) => `missing: ${d}`)]; };
export function fallbackProblems(csp) {
  const got = csp.split(";").map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean).map((d) => (/^script-src /.test(d) ? d.split(" ").filter((t) => !/^'sha256-[A-Za-z0-9+/]+=*'$/.test(t)).join(" ") : d));
  return [...got.filter((d) => !FALLBACK_POLICY.includes(d)).map((d) => `unexpected: ${d}`), ...FALLBACK_POLICY.filter((d) => !got.includes(d)).map((d) => `missing: ${d}`)];
}
// (the check itself: a policy without the sandbox, or with another host, is refused)
ok(fallbackProblems(FALLBACK_POLICY.join("; ")).length === 0, "checker: the fallback policy as allowed passes");
ok(fallbackProblems(FALLBACK_POLICY.filter((d) => !d.startsWith("sandbox")).join("; ")).join() === "missing: sandbox allow-scripts", "checker: a fallback policy without its sandbox is refused");
ok(fallbackProblems(FALLBACK_POLICY.map((d) => (d.startsWith("connect-src") ? d + " https:" : d)).join("; ")).length === 2, "checker: a fallback policy connecting anywhere else is refused");

// web/csp.ts and its imports copied, with web/csp-policy.mts (or web/csp.ts) changed by `edit` (a mutation
// control): its headersFor
let mutations = 0;
async function mutated(edit, what, file = "csp-policy.mts") {
  const mut = mkdtempSync(join(tmpdir(), `frame-anc-mut${++mutations}-`));
  mkdirSync(join(mut, "notebook"));
  for (const f of ["csp.ts", "csp-policy.mts", "linux-origins.mts", "site-dir.mts", "_headers", "notebook/files-runner.js"]) copyFileSync(join(here, f), join(mut, f));
  const src = readFileSync(join(here, file), "utf8"), out = edit(src);
  ok(out !== null && out !== src, `control ${what}: the change applies to web/${file}`);
  writeFileSync(join(mut, file), out ?? src);
  const { headersFor: h } = await import(join(mut, "csp.ts"));
  return { headersFor: h, done: () => rmSync(mut, { recursive: true, force: true }) };
}
// (`a` in `src` exactly once, then replaced: or null)
const once = (src, a, b) => (src.split(a).length === 2 ? src.replace(a, b) : null);
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// the fixture: a page in each kind of place, and the shell worker's script
const fx = mkdtempSync(join(tmpdir(), "frame-anc-"));
try {
  const page = (p) => { mkdirSync(dirname(join(fx, p)), { recursive: true }); writeFileSync(join(fx, p), "<!doctype html><html><head><title>t</title></head><body><p>x</p></body></html>"); };
  for (const p of ["index.html", "agents/index.html", "agents/help.html", "board/index.html", "s/index.html", "w/index.html", "frame/board/index.html", "page-frame/index.html", "runner/index.html", "about.html", "examples/index.html", "examples/notebook/n/index.html", "examples/latex/index.html", "examples/latex/d/index.html", "examples/latex/d/preview.html"]) page(p);
  mkdirSync(join(fx, "shell"));
  writeFileSync(join(fx, "shell", "worker-boot.js"), "// worker\n");
  checkSite(fx, "fixture");
  const text = headersFor(fx), rules = policiesOf(text);
  const pageRules = rules.filter(([p]) => kindOf(p) === "page").map(([p]) => p);
  ok(rules.some(([p]) => kindOf(p) === "shell") && rules.some(([p]) => kindOf(p) === "frame") && rules.some(([p]) => kindOf(p) === "runner") && rules.some(([p]) => kindOf(p) === "data") && pageRules.length > 0, "fixture: a policy of each kind (page, shell, runner, frame, data)");
  // the agents host's policies, as the publisher writes them: script-src as allowed, and exactly the build's
  const meta = previewPolicies(fx, text), pagesMeta = meta.filter(([f]) => previewKind(f) === "page").map(([f]) => f);
  const scriptOf = (csp) => csp.split(";").map((x) => x.trim()).find((x) => /^script-src\b/.test(x));
  const ruleFor = (f) => rules.find(([p]) => matches(p, "/" + f))?.[1];
  ok(meta.length > 0 && previewWrong(fx, text).length === 0, `preview metadata: all ${meta.length} policies' script-src exactly as allowed`);
  ok(meta.every(([f, v]) => ruleFor(f) && scriptOf(v) === scriptOf(ruleFor(f))), "preview metadata: each script-src is the build's own (the publisher changes connect-src only)");
  // the files-runner's srcdoc (its own meta policy) and the preview Worker's scripts
  const { FILES_RUNNER } = await import(join(here, "notebook", "files-runner.js"));
  const srcdoc = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(FILES_RUNNER)?.[1] ?? "";
  ok(srcdoc && scriptSrcProblems("srcdoc", srcdoc).length === 0, "the files-runner srcdoc's script-src exactly as allowed");
  const { SCRIPT_POLICY } = await import(join(here, "preview", "worker.mjs"));
  ok(typeof SCRIPT_POLICY === "string" && scriptSrcProblems("preview", SCRIPT_POLICY).length === 0, "the preview Worker's script policy (exported) exactly as allowed");

  // the mutation controls, each failing exactly what it should
  {
    const m = await mutated((s) => once(s, "    `frame-ancestors ${frameAncestors}`,\n", ""), "(frame-ancestors out of pagePolicy)");
    const { urls, wrong } = wrongOf(fx, m.headersFor);
    const want = urls.filter((u) => !u.startsWith("/frame/") && !u.startsWith("/page-frame/") && !u.startsWith("/runner/") && !u.startsWith("/examples/"));
    ok(want.length > 0 && JSON.stringify(wrong.map(([u]) => u)) === JSON.stringify(want), `control: without frame-ancestors in pagePolicy, exactly its ${want.length} URLs fail (${wrong.length} did)`);
    m.done();
  }
  // C-XFO: web/csp.ts writes no X-Frame-Options -> every URL but the embeddable frame's fails;
  // C-AGENTS: /agents/* given pagePolicy's default ('self') -> exactly the /agents URLs fail
  for (const [name, edit, want] of [
    ["C-XFO (no X-Frame-Options written)", (s) => once(s, "${xfo(csp)}", ""), (u) => !EMBEDDABLE.some((p) => u.startsWith(p))],
    ["C-AGENTS (/agents/* framed by 'self')", (s) => once(s, `"/agents/*" ? agentsPagePolicy :`, `"/agents/*" ? machinePagePolicy :`), (u) => u.startsWith("/agents/")],
  ]) {
    const m = await mutated(edit, name, "csp.ts");
    const { urls, wrong } = wrongOf(fx, m.headersFor), expect = urls.filter(want);
    ok(expect.length > 0 && JSON.stringify(wrong.map(([u]) => u)) === JSON.stringify(expect), `control ${name}: exactly its ${expect.length} URLs fail (${wrong.map(([u]) => u).join(", ") || "none"} did)`);
    m.done();
  }
  // C-SITE: the site's folder, / given the notebook page's policy ('self') -> exactly / and /index.html fail; and as it is, none
  {
    const at = mkdtempSync(join(tmpdir(), "sb-fa-site-"));
    for (const f of ["index.html", "notebook.html"]) writeFileSync(join(at, f), "<!doctype html><title>x</title>");
    ok(wrongOf(at).wrong.length === 0, "the site's folder: / isn't framed by anyone, /notebook as the notebook page is");
    const m = await mutated((s) => once(s, `site && g.patterns[0] === "/" ? agentsPagePolicy :`, `site && g.patterns[0] === "/" ? machinePagePolicy :`), "C-SITE", "csp.ts");
    const { wrong } = wrongOf(at, m.headersFor);
    ok(JSON.stringify(wrong.map(([u]) => u)) === JSON.stringify(["/", "/index.html"]), `control C-SITE (/ framed by 'self'): exactly / and /index.html fail (${wrong.map(([u]) => u).join(", ") || "none"} did)`);
    m.done();
    rmSync(at, { recursive: true, force: true });
  }
  const PAGE_SRC = `"script-src 'self' 'wasm-unsafe-eval'"`, FRAME_SRC = `"script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob:"`;
  for (const [name, edit, want, wantMeta] of [
    ["C-G2a (the beacon's host back in pagePolicy)", (s) => once(s, PAGE_SRC, `"script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com"`), pageRules, pagesMeta],
    ["C-G2b (https://example.com in framePolicy)", (s) => once(s, FRAME_SRC, `"script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://example.com"`), ["/frame/*"], null],
    ["C-G2c ('unsafe-eval' in pagePolicy)", (s) => once(s, PAGE_SRC, `"script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'"`), pageRules, null],
    ["C-G2d (blob: in pagePolicy)", (s) => once(s, PAGE_SRC, `"script-src 'self' 'wasm-unsafe-eval' blob:"`), pageRules, null],
    ["C-G2e ('wasm-unsafe-eval' out of pagePolicy: exact, not only no extras)", (s) => once(s, PAGE_SRC, `"script-src 'self'"`), pageRules, pagesMeta],
    ["C-G2f (blob: out of framePolicy)", (s) => once(s, FRAME_SRC, `"script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'"`), ["/frame/*"], null],
    ["C-G2g (script-src 'self' in the examples gallery's)", (s) => once(s, `const EXAMPLES_DATA = ["default-src 'none'",`, `const EXAMPLES_DATA = ["default-src 'none'", "script-src 'self'",`), rules.filter(([p, v]) => kindOf(p) === "data" && v !== "sandbox; default-src 'none'").map(([p]) => p), meta.filter(([f]) => previewKind(f) === "data").map(([f]) => f)],
  ]) {
    const m = await mutated(edit, name), t = m.headersFor(fx), w = scriptWrong(t);
    ok(same(w, want), `control ${name}: exactly ${want.join(", ")} fail (${w.join(", ") || "none"} did)`);
    if (wantMeta) { const wm = previewWrong(fx, t); ok(wantMeta.length > 0 && same(wm, wantMeta), `control ${name}: and exactly the preview metadata of those pages (${wm.length} of ${wantMeta.length})`); }
    m.done();
  }
  // C-H (G-3a): web/_headers without its nosniff line -> exactly one "nosniff missing" for each page set checked
  {
    const m = await mutated((s) => once(s, "  X-Content-Type-Options: nosniff\n", ""), "C-H (nosniff out of web/_headers)", "_headers");
    for (const [d, label] of [[fx, "fixture"], ...[join(here, "dist"), join(here, "site", "public")].filter((d) => existsSync(d)).map((d) => [d, d.slice(here.length + 1)])]) {
      const p = nosniffProblems(parseHeaders(m.headersFor(d)), pages(d).flatMap(urlsOf));
      ok(JSON.stringify(p) === `["nosniff missing"]`, `control C-H: ${label}: exactly one "nosniff missing" (${JSON.stringify(p)})`);
    }
    m.done();
  }
} finally {
  rmSync(fx, { recursive: true, force: true });
}
for (const d of [join(here, "dist"), join(here, "site", "public")]) if (existsSync(d)) checkSite(d, d.slice(here.length + 1));

// The atlas (web/atlas/server.ts, a Worker's responses, which _headers doesn't reach): every body it makes, HTML and
// JSON, 200 and 404, says nosniff (G-3a).  Its data: a stub serving a minimal stats.json (no atlas data is committed;
// the 404s need none).  Control C-A: a copy of the atlas with an empty NOSNIFF -> exactly these four lack it.
const ATLAS_STATS = { commit: "0000000", bound: 1000, built: "2026-11-01", orbits: 1, spaces: 1, lmfdb: { agree: 1, differ: 0 }, weights: { 2: { maxLevel: 11, spaces: 1, orbits: 1, dims: { 1: 1 }, grid: [1] } } };
const ATLAS_CASES = [["/atlas/", 200, "text/html"], ["/atlas/?format=json", 200, "application/json"], ["/atlas/mf/x", 404, "text/html"], ["/atlas/mf/x.json", 404, "application/json"]];
const atlasAsset = async (p) => (p === "/atlas/data/stats.json" ? Response.json(ATLAS_STATS) : new Response("", { status: 404 }));
async function atlasLacking(server) {
  const { handleAtlas } = await import(server);
  const seen = [], lacking = [];
  for (const [u, status, type] of ATLAS_CASES) {
    const r = await handleAtlas(new Request("https://sagebrush.space" + u), atlasAsset);
    seen.push([u, r?.status, r?.headers.get("content-type")]);
    if (r?.status !== status || !r.headers.get("content-type")?.startsWith(type)) lacking.push(`${u}: ${r?.status} ${r?.headers.get("content-type")}`);
    else if (r.headers.get("x-content-type-options") !== "nosniff") lacking.push(u);
  }
  return { seen, lacking };
}
{
  const { seen, lacking } = await atlasLacking(join(here, "atlas", "server.ts"));
  ok(lacking.length === 0, `atlas: its HTML and JSON, 200 and 404, all say nosniff (${lacking.join(", ") || "none missing"}): ${JSON.stringify(seen)}`);
  // (the copy beside web/atlas, so its imports (katex) resolve as the original's; removed after)
  const mut = mkdtempSync(join(here, ".g3a-mut-atlas-"));
  try {
    mkdirSync(join(mut, "atlas"));
    for (const f of ["server.ts", "model.ts", "render.ts", "pages.ts", "plot.ts"]) copyFileSync(join(here, "atlas", f), join(mut, "atlas", f));
    for (const f of ["csp-policy.mts", "linux-origins.mts"]) copyFileSync(join(here, f), join(mut, f));
    const src = readFileSync(join(here, "atlas", "server.ts"), "utf8"), out = once(src, `const NOSNIFF = { "x-content-type-options": "nosniff" } as const;`, "const NOSNIFF = {} as const;");
    ok(out !== null, "control C-A: the change applies to web/atlas/server.ts");
    writeFileSync(join(mut, "atlas", "server.ts"), out ?? src);
    const c = await atlasLacking(join(mut, "atlas", "server.ts"));
    ok(same(c.lacking, ATLAS_CASES.map(([u]) => u)), `control C-A (an empty NOSNIFF): exactly the four atlas cases lack it (${c.lacking.join(", ") || "none"} did)`);
  } finally {
    rmSync(mut, { recursive: true, force: true });
  }
}

// the checker itself, on rules made to be wrong in one way each
{
  const R = (csp, xfo) => [["/*", [["cross-origin-opener-policy", "same-origin"]]], ["/x", [["content-security-policy", csp], ...(xfo ? [["x-frame-options", xfo]] : [])]]];
  const RA = (csp, xfo) => [["/agents/*", [["content-security-policy", csp], ...(xfo ? [["x-frame-options", xfo]] : [])]]];
  ok(framingProblems(R("default-src 'self'; frame-ancestors 'self'", "SAMEORIGIN"), "/x").length === 0, "checker: a page with frame-ancestors 'self' and SAMEORIGIN passes");
  ok(framingProblems(R("default-src 'self'", "SAMEORIGIN"), "/x").length > 0, "checker: a policy without frame-ancestors is refused");
  ok(framingProblems(R("default-src 'self'; frame-ancestors 'self'", ""), "/x").length > 0, "checker: frame-ancestors without X-Frame-Options is refused");
  ok(framingProblems(R("default-src 'self'; frame-ancestors https://evil.example", "SAMEORIGIN"), "/x").length > 0, "checker: another site in frame-ancestors is refused");
  ok(framingProblems(RA("default-src 'self'; frame-ancestors 'self'", "SAMEORIGIN"), "/agents/").length > 0, "checker: /agents/ allowing 'self' is refused");
  ok(framingProblems(RA("default-src 'self'; frame-ancestors 'none'", "DENY"), "/agents/").length === 0, "checker: /agents/ with 'none' and DENY passes");
  // (Cloudflare adds every matching rule's headers: X-Frame-Options in /* reaches /frame/ too)
  ok(framingProblems([["/*", [["x-frame-options", "SAMEORIGIN"]]], ["/frame/*", [["content-security-policy", "sandbox allow-scripts; frame-ancestors *"]]]], "/frame/board/").length > 0, "checker: an X-Frame-Options in /* reaching an embeddable route is refused");
  // script-src (G-2)
  const { pagePolicy } = await import(join(here, "csp-policy.mts"));
  ok(scriptSrcProblems("page", pagePolicy(["'sha256-abc+/='"])).length === 0, "checker: the page policy with a hash passes");
  const P = "script-src 'self' 'wasm-unsafe-eval'";
  ok(["https:", "*", "data:", "'strict-dynamic'", "https://static.cloudflareinsights.com"].every((t) => JSON.stringify(scriptSrcProblems("page", `${P} ${t}`)) === JSON.stringify([`script-src ${t}`])), "checker: https:, *, data:, an unlisted keyword and a host are refused, each alone");
  ok(JSON.stringify(scriptSrcProblems("page", `${P} 'unsafe-inline'`)) === `["script-src 'unsafe-inline'"]` && JSON.stringify(scriptSrcProblems("shell", "script-src 'self' blob: 'unsafe-eval'")) === `["script-src 'unsafe-eval'"]` && JSON.stringify(scriptSrcProblems("shell", "script-src 'self' blob: 'sha256-abc='")) === `["script-src 'sha256-abc='"]`, "checker: 'unsafe-inline', 'unsafe-eval' and a hash where a policy has none are refused");
  ok(JSON.stringify(scriptSrcProblems("page", "script-src 'self'")) === `["script-src lacks 'wasm-unsafe-eval'"]` && JSON.stringify(scriptSrcProblems("runner", "script-src 'unsafe-eval' 'wasm-unsafe-eval'")) === `["script-src lacks blob:"]` && JSON.stringify(scriptSrcProblems("srcdoc", "script-src 'self'")) === `["script-src 'self'","script-src lacks 'unsafe-inline'","script-src lacks 'unsafe-eval'","script-src lacks 'wasm-unsafe-eval'","script-src lacks blob:"]`, "checker: a policy missing a token of its set is refused (exact, not only no extras)");
  ok(JSON.stringify(scriptSrcProblems("page", `${P} 'self'`)) === `["script-src 'self' twice"]` && scriptSrcProblems("page", `${P} 'sha256-abc=' 'sha256-abc='`).length === 1, "checker: a token given twice is refused");
  ok(scriptSrcProblems("page", "default-src 'self'").length === 1, "checker: a policy without script-src is refused");
  ok(allowProblems([["/x", "default-src 'self'; sandbox allow-scripts"]]).length === 1 && allowProblems([["/examples/notebook/*", "sandbox allow-downloads allow-scripts; default-src 'none'"]]).length === 1 && allowProblems([["/examples/notebook/*", "sandbox allow-downloads; default-src 'none'"], ["/examples/index.json", "sandbox; default-src 'none'"], ["/frame/*", "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads; frame-ancestors *"]]).length === 0, "checker: an allow- token on another route, or another one in the gallery's sandbox, is refused; the gallery's and the frames' own pass");
  ok(ruleCount(Array.from({ length: 91 }, (_, i) => `# r${i}\n/r${i}\n  X-A: b`).join("\n")) === 91 && ruleCount("/*\n  X: y\n# c\n/a\n  X: y\n") === 2, "checker: rules are counted by their path lines (91 is over the limit), never comments or headers");
}

// The framed runtime pages the preview publishes as built (prepare.mjs's UNINJECTED_DIRS: no /preview-config.js,
// no banner script, no <head>/<body> required) are exactly the routes web/csp.ts gives a runtime policy of its own
// (runnerPolicy, framePolicy, fallbackPolicy), found by what headersFor does, so a new framed page can't break a
// publish ("Preview page lacks head/body", as /fallback/ did) or get a script its policy refuses
{
  const { UNINJECTED_DIRS } = await import(join(here, "..", "scripts", "preview", "prepare.mjs"));
  // (csp.ts's runtime routes, by what headersFor does rather than how csp.ts spells it: every "/x/*" route csp.ts names
  //  anywhere (any quote) gets the same page in a fixture site, and is a runtime route when headersFor gives that page
  //  a policy other than an ordinary page's. /agents/ and /space/ have policies of their own too, but are ordinary
  //  pages with <head>/<body> that take the preview's script: named here, so a new route of either kind is decided)
  const SPECIAL_PAGES = ["agents", "space"];
  const routesIn = (text) => [...new Set([...text.matchAll(/["'`]\/([a-z0-9-]+)\/\*["'`]/g)].map((m) => m[1]))];
  // (one fixture per route, beside an ordinary dir: a route csp.ts already gives rules of its own beyond a page's,
  //  as /gh/*, refuses a page there and is set aside, never counted as a runtime route)
  const runtimeRoutes = (headers, names) => {
    const out = new Set();
    for (const n of names.filter((x) => !SPECIAL_PAGES.includes(x))) {
      const dir = mkdtempSync(join(tmpdir(), "csp-routes-"));
      try {
        writeFileSync(join(dir, "index.html"), "<!doctype html><html><head></head><body></body></html>");
        for (const m of [n, "zz-ordinary"]) { mkdirSync(join(dir, m)); writeFileSync(join(dir, m, "index.html"), "<!doctype html><html><head></head><body><script src=\"a.js\"></script></body></html>"); }
        let text;
        try { text = headers(dir); } catch { continue; }
        const csp = new Map(policiesOf(text));
        if (csp.get(`/${n}/*`) !== csp.get("/zz-ordinary/*")) out.add(n);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
    return out;
  };
  const src = readFileSync(join(here, "csp.ts"), "utf8");
  const routed = runtimeRoutes(headersFor, routesIn(src));
  // (the reader itself, on csp.ts changed as a new runtime route would change it, however it is spelled: an arm of its
  //  own across lines with its own parameter name, a route sharing an existing arm, a route joining the runner
  //  condition on its own line, a single-quoted route)
  const mutants = [
    ["a frame-policy arm of its own, across lines", "lab", src.replace('g.patterns[0] === "/frame/*" ?', 'g.patterns[0] === "/lab/*"\n        ? (hashes: string[]) => framePolicy(hashes, runnerScriptHash)\n        : g.patterns[0] === "/frame/*" ?')],
    ["a route sharing the fallback arm", "lab", src.replace('g.patterns[0] === "/fallback/*" ? fallbackPolicy', '(g.patterns[0] === "/lab/*" || g.patterns[0] === "/fallback/*") ? fallbackPolicy')],
    ["a route on its own line of the runner condition", "lab", src.replace(/(const runner\s*=[^;]*?)(;)/, '$1 ||\n      g.patterns[0] === "/lab/*"$2')],
    ["a single-quoted route in the runner condition", "lab", src.replace(/(const runner\s*=[^;]*?)(;)/, "$1 || g.patterns[0] === '/lab/*'$2")],
  ];
  for (const [what, name, text] of mutants) {
    const f = join(here, `.csp-mutant-${process.pid}.ts`);
    let seen = false;
    try { writeFileSync(f, text); const m = await import(f + `?${Math.random()}`); seen = runtimeRoutes(m.headersFor, routesIn(text)).has(name); }
    catch (e) { console.log(`     mutant (${what}): ${e.message}`); }
    finally { rmSync(f, { force: true }); }
    ok(text !== src && seen, `checker: ${what} is a runtime route`);
  }
  ok(routed.size >= 4, `csp.ts's runtime routes, by headersFor's policies: ${[...routed].sort().join(", ")}`);
  // (the one deliberate exception, uninjected but no runtime route: the examples gallery, whose pages run no script
  //  at all, their policies having no script-src (csp-policy.mts examplesPolicy), so the preview's script would be refused)
  const NO_SCRIPT_DIRS = ["examples"];
  ok(JSON.stringify([...routed, ...NO_SCRIPT_DIRS].sort()) === JSON.stringify([...UNINJECTED_DIRS].sort()), `the preview's uninjected dirs (${[...UNINJECTED_DIRS].sort().join(", ")}) are csp.ts's runtime routes, and the examples gallery`);
  {
    const dir = mkdtempSync(join(tmpdir(), "csp-noscript-"));
    try {
      for (const p of ["index.html", ...NO_SCRIPT_DIRS.map((x) => `${x}/index.html`)]) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), "<!doctype html><html><head></head><body></body></html>"); }
      const own = policiesOf(headersFor(dir)).filter(([p]) => NO_SCRIPT_DIRS.some((x) => p.startsWith(`/${x}/`)));
      ok(own.length > 0 && own.every(([, v]) => !/(^|;)\s*script-src/.test(v) && /(^|;)\s*default-src 'none'/.test(v)), `and the gallery's pages run no script: none of its ${own.length} policies has a script-src`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  // (and it is what prepare does: a page with no <head>/<body> in each of them is published as built; elsewhere refused)
  const d = mkdtempSync(join(tmpdir(), "preview-uninjected-"));
  try {
    writeFileSync(join(d, "index.html"), "<!doctype html><html><head></head><body></body></html>");
    for (const dir of UNINJECTED_DIRS) { mkdirSync(join(d, dir)); writeFileSync(join(d, dir, "index.html"), "<!doctype html>\n<title>x</title>\n<script src=\"a.js\"></script>\n"); }
    writeFileSync(join(d, "_headers"), headersFor(d));
    let files = null, err = "";
    try { files = prepare(d, "agents.sagebrush.cloud", []).files; } catch (e) { err = e.message; }
    ok(files && UNINJECTED_DIRS.every((dir) => files.get(`${dir}/index.html`)?.bytes.toString("utf8") === readFileSync(join(d, dir, "index.html"), "utf8")), `prepare publishes a head/body-less page in ${UNINJECTED_DIRS.join("/, ")}/ as built${err ? `: ${err}` : ""}`);
    mkdirSync(join(d, "docs")); writeFileSync(join(d, "docs", "index.html"), "<!doctype html>\n<title>x</title>\n");
    writeFileSync(join(d, "_headers"), headersFor(d));
    let refused = "";
    try { prepare(d, "agents.sagebrush.cloud", []); } catch (e) { refused = e.message; }
    ok(refused === "Preview page lacks head/body", `prepare still refuses a head/body-less page elsewhere (docs/): ${refused || "accepted"}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
}

if (bad) { console.log("FAIL: test-frame-ancestors"); process.exit(1); }
console.log("ok: every HTML route says who may frame it, and every policy takes scripts from this site only");
