// ci: web-runner order=124 runner=bun
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTENT_DOMAINS, LEGACY_CONTENT_ROOTS, PROJECT_PAGE_LABEL, agentOrigin, checkContentDomains, contentHostProblem, filesOrigin, filesHost, filesHosts, forbiddenContentRoots } from "./content-domains.mts";
import { HOST_RE } from "./cocalc-entry-worker/worker.mjs";
import { SITES, checkSites } from "./output-shell/sites.mts";
const it = (name, f) => { f(); console.log("ok   " + name); };
const legacy = ["cocalcusercontent.com", "cocalcusercontent.dev"];
const empty = () => ({ dev: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "" }, prod: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "" } });
const configured = () => ({ dev: { root: "content-example.dev", filesOrigin: "https://files.content-example.dev", runOrigin: "", renderOrigin: "" }, prod: { root: "content-example.com", filesOrigin: "https://files.content-example.com", runOrigin: "", renderOrigin: "" } });
const rootProblem = "dev: choose a dedicated .dev content root";
const originProblem = "dev: filesOrigin must be the exact https files origin under its content root";
it("keeps deployed files routes and all hosted roles unchanged", () => {
  assert.deepEqual(checkContentDomains(), []);
  assert.deepEqual(LEGACY_CONTENT_ROOTS, legacy);
  for (const [env, root] of [["dev", legacy[1]], ["prod", legacy[0]]]) {
    assert.equal(filesOrigin(env), `https://files.${root}`);
    assert.equal(filesHost(env), `files.${root}`);
    assert.deepEqual(filesHosts(env), [`files.${root}`]);
  }
  assert(Object.values(CONTENT_DOMAINS).every((c) => Object.values(c).every((v) => v === "")), "every role unset");
  assert(Object.values(SITES).every((s) => s.shell === ""));
  assert.deepEqual(checkSites(), []);
});
it("rejects the wrong environment suffix without another broken rule", () => {
  const c = empty(); c.dev.root = "content-example.com";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("rejects a legacy root with the correct environment suffix", () => {
  const c = empty(); c.dev.root = "cocalcusercontent.dev";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("rejects extra labels after a superficially valid root", () => {
  const c = empty(); c.dev.root = "content-example.dev.extra.dev";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("requires exact role origins, with a valid corresponding root", () => {
  assert.deepEqual(checkContentDomains(configured()), []);
  for (const value of ["http://files.content-example.dev", "https://files.content-example.com", "https://files.content-example.dev/", "https://files.content-example.dev/x", "https://files.content-example.dev?key=1", "https://user@files.content-example.dev", "https://files.content-example.dev:443"]) {
    const c = configured(); c.dev.filesOrigin = value;
    assert.deepEqual(checkContentDomains(c), [originProblem], value);
  }
});
it("refuses an origin whose root has not been configured", () => {
  for (const origin of ["https://files.content-example.dev", "https://files."]) {
    const c = empty(); c.dev.filesOrigin = origin;
    assert.deepEqual(checkContentDomains(c), [originProblem], origin);
  }
});
it("reports a shared environment root as well as the suffix mismatch", () => {
  const c = empty(); c.dev.root = c.prod.root = "content-example.com";
  assert.deepEqual(checkContentDomains(c), [rootProblem, "dev and prod must use different content roots"]);
});
it("filesOrigin refuses an invalid configuration before returning a route", () => {
  const c = empty(); c.dev.root = "cocalcusercontent.dev";
  assert.throws(() => filesOrigin("dev", c), { message: rootProblem });
});
it("configured routes retain each environment's legacy host alongside its new one", () => {
  const c = configured();
  assert.equal(filesOrigin("dev", c), "https://files.content-example.dev");
  assert.equal(filesHost("prod", c), "files.content-example.com");
  assert.deepEqual(filesHosts("dev", c), ["files.cocalcusercontent.dev", "files.content-example.dev"]);
  assert.deepEqual(filesHosts("prod", c), ["files.cocalcusercontent.com", "files.content-example.com"]);
});
it("legacy and pending content roots stay forbidden for hosted rendering", () => {
  assert.deepEqual(forbiddenContentRoots(), legacy);
  assert.deepEqual(forbiddenContentRoots(configured()), [...legacy, "content-example.dev", "content-example.com"]);
  for (const root of legacy) {
    const problems = checkSites({ ...SITES, dev: { ...SITES.dev, shell: `https://render.${root}/` } });
    assert.deepEqual(problems, [`dev: the shell may not share the app's or the user-content site (${root})`]);
  }
});
it("SEC G-O1, permanent: the agent guest is never on the content root (project pages run people's code there; no PSL listing, ever)", () => {
  assert.equal(agentOrigin("dev"), "");
  assert.equal(agentOrigin("prod"), "");
  const g = "dev: agentOrigin can never be on the content root: project pages (p-<k>) run people's code there (SEC G-O1)";
  // (even the exact agent origin, with no run or render host set: the root always has the p-<k> project pages)
  const c = configured(); c.dev.agentOrigin = "https://agent.content-example.dev";
  assert.deepEqual(checkContentDomains(c), [g]);
  assert.throws(() => agentOrigin("dev", c), /SEC G-O1/);
  for (const role of ["run", "render"]) {
    const d = configured(); d.dev.agentOrigin = "https://agent.content-example.dev"; d.dev[`${role}Origin`] = `https://${role}.content-example.dev`;
    assert.deepEqual(checkContentDomains(d), [g], role);
  }
  // (a malformed one is refused for its form as well)
  for (const bad of ["https://agent.other-example.dev", "http://agent.content-example.dev", "https://x.agent.content-example.dev", "https://agent.content-example.dev/"]) {
    const d = configured(); d.dev.agentOrigin = bad;
    assert.deepEqual(checkContentDomains(d), ["dev: agentOrigin must be the exact https agent origin under its content root", g], bad);
  }
  // (no listing to record: the config has no such key)
  assert.ok(!("pslAdopted" in CONTENT_DOMAINS.dev) && !("pslAdopted" in CONTENT_DOMAINS.prod));
  // (run or render on a root, with no guest anywhere: as before)
  const r = configured(); r.prod.runOrigin = "https://run.content-example.com";
  assert.deepEqual(checkContentDomains(r), []);
});
it("sec2 U3: p- names on a content root are the project pages'; only role hosts and the entry's wildcard otherwise", () => {
  const root = "sagebrushusercontent.com";
  for (const label of ["files", "run", "render", "agent"]) assert.equal(contentHostProblem(`${label}.${root}`, root), "", label);
  assert.equal(contentHostProblem(`*.${root}`, root, true), "", "the entry's wildcard");
  assert.match(contentHostProblem(`*.${root}`, root), /only the project entry's route is the wildcard/);
  for (const host of [`*.x.${root}`, `*x.${root}`, `x.*.${root}`]) assert.match(contentHostProblem(host, root, true), /only the role hosts/, `${host}: not the entry's wildcard, even in its config`);
  const K = "abcdefghijklmnopqrst234567";
  assert.ok(PROJECT_PAGE_LABEL.test(`p-${K}`) && HOST_RE.test(`p-${K}.${root}`), "the entry answers exactly the reserved form");
  for (const [host, r] of [[`p-${K}.${root}`, root], [`p-files.${root}`, root], [`p-.${root}`, root], [`P-FILES.${root}`, root], [`p-files.SAGEBRUSHUSERCONTENT.COM`, root], [`p-files.${root}`, "SagebrushUserContent.com"]])
    assert.match(contentHostProblem(host, r), /project pages' \(sec2 U3\)/, host);
  assert.equal(contentHostProblem(`FILES.${root}`, root), "", "case: as routing compares");
  for (const label of ["www", "pfiles", "x.files", "files.x", ""]) assert.match(contentHostProblem(`${label}.${root}`, root), /only the role hosts/, label);
  assert.match(contentHostProblem("files.sagebrushusercontent.dev", root), /not on/);
  assert.match(contentHostProblem(root, root), /not on/);
});
// The deployment scan: code and config, their comments removed (strings kept whole, so "*.<root>/*" is never taken for
// a comment's start), each host on a content root named in a string: a role host; the wildcard "*" only in the project
// entry's own config, with its path exactly "/*"; the bare root never as a route or URL. A Worker config is also parsed, so
// a route on the apex (a Custom Domain or a route with no path, a zone wildcard "*<root>") is found however it is written.
const ENTRY_CONFIG = "web/cocalc-entry-worker/wrangler.jsonc";
const HOSTS = /(?<![a-z0-9.-])(?:(?<label>[a-z0-9*][a-z0-9*.-]*)\.)?(?<root>(?:sagebrush|cocalc)usercontent\.(?:com|dev))(?![a-z0-9-])(?<path>\/[^\s"'`]*)?/gi;
const WORKER_CONFIG = /(?:^|\/)wrangler\.(?:jsonc?|toml)$/;
const ROOT = /^(?:sagebrush|cocalc)usercontent\.(?:com|dev)$/i;
// The routes a Worker config defines ("route" and "routes", at the top and in each env; a string or { pattern }) whose host
// is a content root itself, or the zone wildcard "*<root>" that also matches it: each serves the apex. (A pattern may name
// its scheme, "https://<root>/*"; a file may start with a byte order mark, which Wrangler skips.)
const routeKey = (pattern) => pattern.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^\*/, "").toLowerCase();
function apexRoutes(file, text) {
  text = text.replace(/^\uFEFF/, "");
  const config = file.endsWith(".toml") ? Bun.TOML.parse(text) : Bun.JSONC.parse(text);
  const out = [];
  for (const c of [config, ...Object.values(config?.env ?? {})]) {
    for (const r of [...(c?.route === undefined ? [] : [c.route]), ...(Array.isArray(c?.routes) ? c.routes : [])]) {
      const pattern = typeof r === "string" ? r : r?.pattern;
      if (typeof pattern === "string" && ROOT.test(routeKey(pattern).split("/")[0])) out.push(pattern);
    }
  }
  return out;
}
function stripComments(text, hash = false) {
  let out = "", q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { out += c; if (c === "\\") out += text[++i] ?? ""; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; out += c; continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); const gone = text.slice(i, e < 0 ? text.length : e + 2); out += gone.replace(/[^\n]/g, ""); i = e < 0 ? text.length : e + 1; continue; }
    if (hash && c === "#" && (i === 0 || /\s/.test(text[i - 1]))) { while (i < text.length && text[i] !== "\n") i++; out += "\n"; continue; }
    out += c;
  }
  return out;
}
function scanHosts(file, text) {
  const problems = [], seen = [], apex = new Set();
  if (WORKER_CONFIG.test(file)) {
    try {
      for (const pattern of apexRoutes(file, text)) { apex.add(routeKey(pattern)); problems.push(`${file}: ${pattern}: the bare content root is never served`); }
    } catch (e) { problems.push(`${file}: the Worker config doesn't parse: ${e.message}`); }
  }
  for (const m of stripComments(text, /\.(?:ya?ml|toml)$/.test(file)).matchAll(HOSTS)) {
    const { label, root, path } = m.groups;
    const before = m.input.slice(Math.max(0, m.index - 3), m.index);
    if (label === undefined) {
      // (the bare root: a zone name or a list of roots is fine; as a URL or route pattern it would serve the apex; a parsed
      // apex route above is reported once)
      if ((path !== undefined || before.endsWith("://")) && !apex.has(`${root}${path ?? ""}`.toLowerCase())) problems.push(`${file}: ${root}${path ?? ""}: the bare content root is never served`);
      continue;
    }
    const host = `${label}.${root}`, wild = label === "*";
    seen.push(`${file}: ${host}`);
    const problem = contentHostProblem(host, root, wild && file === ENTRY_CONFIG);
    if (problem) problems.push(`${file}: ${problem}`);
    else if (wild && path !== "/*") problems.push(`${file}: ${host}${path ?? ""}: the entry's route is the whole host ("/*")`);
  }
  return { problems, seen };
}
it("sec2 U3, the scan: comments, case, other wildcards and the bare root", () => {
  const entry = (routes, tail = "") => `{\n  "routes": [${routes}]${tail}\n}`;
  const r = (p) => `{ "pattern": "${p}", "zone_name": "sagebrushusercontent.com" }`;
  assert.deepEqual(scanHosts(ENTRY_CONFIG, entry(r("*.sagebrushusercontent.com/*"))).problems, []);
  const bad = (file, text, re, why) => { const { problems } = scanHosts(file, text); assert.ok(problems.length === 1 && re.test(problems[0]), `${why}: ${JSON.stringify(problems)}`); };
  bad(ENTRY_CONFIG, entry(`${r("*.sagebrushusercontent.com/*")}, ${r("p-files.sagebrushusercontent.com/*")}`, "\n  /* a block comment after */"), /project pages'/, "a reserved route, a block comment below");
  bad(ENTRY_CONFIG, entry(r("P-FILES.sagebrushusercontent.com/*")), /project pages'/, "upper case");
  bad(ENTRY_CONFIG, entry(r("p-files.SAGEBRUSHUSERCONTENT.COM/*")), /project pages'/, "an upper-case root");
  bad("web/other/wrangler.jsonc", entry(r("*.sagebrushusercontent.com/download/*")), /only the project entry's route is the wildcard/, "a second Worker's wildcard");
  bad(ENTRY_CONFIG, entry(r("*.sagebrushusercontent.com/download/*")), /the whole host/, "the entry's wildcard on a narrower path");
  bad("web/other/wrangler.jsonc", entry(r("sagebrushusercontent.com/*")), /bare content root/, "the apex as a route");
  bad("web/x.ts", 'const u = "https://sagebrushusercontent.dev/x";', /bare content root/, "the apex as a URL");
  // (a Worker config's routes on the apex, however written: a Custom Domain or a route with no path, in JSONC or TOML, at
  // the top or in an env, after other routes; a zone wildcard "*<root>" matches the apex too)
  const W = "web/other/wrangler.jsonc", T = "web/other/wrangler.toml", R = "sagebrushusercontent.com";
  bad(W, entry(`{ "pattern": "${R}", "custom_domain": true }`), /sagebrushusercontent\.com: the bare content root/, "the apex as a Custom Domain");
  bad(W, entry('{ "custom_domain": true, "pattern": "SagebrushUserContent.dev" }'), /bare content root/, "a Custom Domain, key order and case");
  bad(W, entry(`${r(`files.${R}/*`)}, "${R}"`), /bare content root/, "a route string after a route object");
  bad(W, entry(`"files.${R}/a'b", ${Array.from({ length: 4 }, (_, k) => `"files.${R}/${"x".repeat(60)}${k}/*"`).join(", ")}, "${R}"`), /bare content root/, "last, after long routes and an apostrophe");
  bad(W, entry(`{ "p\\u0061ttern": "sagebrushusercontent\\u002ecom", "custom_domain": true }`), /sagebrushusercontent\.com: the bare content root/, "JSON escapes in the key and the host");
  bad(W, `{ "env": { "staging": { "route": { "pattern": "${R}", "custom_domain": true } } } }`, /bare content root/, "an env's one route object");
  bad(W, entry(`{ "pattern": "*${R}", "zone_name": "${R}" }`), /\*sagebrushusercontent\.com: the bare content root/, "a zone wildcard");
  bad(T, `routes = [{ pattern = "${R}", custom_domain = true }]`, /bare content root/, "TOML: a Custom Domain");
  bad(T, `route = '''${R}'''`, /bare content root/, "TOML: a literal multi-line string");
  bad(T, `[env.staging]\nroute = "sagebrushusercontent.dev"`, /bare content root/, "TOML: an env's one route");
  bad(W, entry(`{ "pattern": "https:\\/\\/${R}\\/*", "zone_name": "${R}" }`), /https:\/\/sagebrushusercontent\.com\/\*: the bare content root/, "a scheme, its slashes escaped");
  bad(W, entry(`{ "pattern": "https://${R}/*", "zone_name": "${R}" }`), /https:\/\/sagebrushusercontent\.com\/\*: the bare content root/, "a scheme, reported once");
  bad(T, `\uFEFFroute = "${R}"`, /bare content root/, "TOML: a byte order mark");
  bad(W, `\uFEFF{ "route": "${R}" }`, /bare content root/, "JSONC: a byte order mark");
  bad(T, `routes = ["files.${R}/*", "${R}/*"]`, /sagebrushusercontent\.com\/\*: the bare content root/, "the apex with a path, reported once");
  bad(W, "{ routes: [", /doesn't parse/, "a config that doesn't parse is a problem, never a pass");
  // (no route: a zone name, vars of any name or text, a host on another zone, and code or YAML outside a Worker config)
  for (const [file, ok] of [[W, `{ "routes": [${r(`files.${R}/*`)}] }`], [W, `{ "vars": { "service.route": "${R}", "ROUTE": "${R}", "pattern": "${R}", "routes": ["${R}"] } }`],
    [W, `{ "vars": { "HELP": "Use pattern: ${R} as an example." } }`], [W, `{ "routes": [{ "pattern": "${R}.example.org", "custom_domain": true }] }`],
    [T, `[vars]\nroute = "${R}"`], ["web/x.ts", `const HELP = "Use pattern: ${R}"; const ROOTS = ["cocalcusercontent.com"];`], ["x.yml", `pattern: ${R}`]])
    assert.deepEqual(scanHosts(file, ok).problems, [], ok);
  bad("x.yml", 'host: "p-x.sagebrushusercontent.dev" # files.sagebrushusercontent.dev', /project pages'/, "YAML: a # comment is dropped, the value kept");
  // (comments: a reserved name only in a comment is no route, and a comment never hides one)
  assert.deepEqual(scanHosts(ENTRY_CONFIG, entry(r("*.sagebrushusercontent.com/*"), " // not p-files.sagebrushusercontent.com")).problems, []);
  assert.deepEqual(scanHosts("web/x.ts", "/* p-files.sagebrushusercontent.com */ const z = 'sagebrushusercontent.com';").problems, []);
  assert.deepEqual(scanHosts("web/x.ts", 'const s = "a // b"; const t = "p-q.sagebrushusercontent.com";').problems.length, 1, "a // inside a string is no comment");
});
it("sec2 U3, the deployment: every host a tracked config serves on a content root is a role host or the entry's wildcard", () => {
  const top = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files = execFileSync("git", ["ls-files", "-z", "--", "web", "scripts", ".github"], { cwd: top, encoding: "utf8" }).split("\0")
    .filter((f) => /\.(?:m?[jt]s|jsonc?|toml|ya?ml)$/.test(f) && !/(?:^|\/)test-[^/]*$|\/fixtures\/|node_modules/.test(f));
  const seen = [], problems = [];
  for (const f of files) { const x = scanHosts(f, readFileSync(join(top, f), "utf8")); seen.push(...x.seen); problems.push(...x.problems); }
  assert.deepEqual(problems, []);
  // (the scan sees the deployment: the entry's wildcard routes and the legacy files hosts)
  for (const want of [`${ENTRY_CONFIG}: *.sagebrushusercontent.com`, `${ENTRY_CONFIG}: *.sagebrushusercontent.dev`]) assert.ok(seen.includes(want), want);
  assert.ok(seen.some((s) => s.endsWith(": files.cocalcusercontent.com")) && seen.some((s) => s.endsWith(": files.cocalcusercontent.dev")), "the deploy configs' files hosts");
  for (const env of ["dev", "prod"]) for (const h of filesHosts(env)) assert.equal(contentHostProblem(h, h.slice(h.indexOf(".") + 1)), "", h);
});
