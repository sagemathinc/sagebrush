// The entry's reviewed policy constants and rules, in one small module of the entry's own (no imports, no I/O), so the
// Worker (worker.mjs), the entry build (web/cocalc-entry.mts), its tests and the deploy checks
// (web/cloud/deploy/entry-config.mjs, which re-exports them) all use the same values:
//   - BAY_URL_RE / bayUrlOk: a bay's base URL (the Worker's SB_BAY_URL check and the deploy's SB_DEV_BAY_URL check);
//   - entryVariant: the build's policy variant from its selector (B v4.7 delta D1r §1 D1.2 (5));
//   - PROD_CONNECT_PATTERNS and connectProblems: PROD's app-page connect-src and the exact-set guard (D1.2 (1), (4)).

// A bay's base URL, exactly https://<lower-case ASCII host>: no trailing dot, port, userinfo, path, query, upper case,
// IDN (an xn-- label) or whitespace. The one rule, shared: web/cloud/deploy/entry-config.mjs's deploy check imports it
export const BAY_URL_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
export const bayUrlOk = (v) => typeof v === "string" && BAY_URL_RE.test(v) && !/(^|\.)xn--/.test(v.slice(8));

/** The policy variant a build makes (B v4.7 delta D1r §1 D1.2 (5)): DEV only for the exact selector "dev"; anything
 * else (missing, empty, "prd", "Dev", "staging") is PROD, the narrow one. Chosen at build time, never at run time. */
export const entryVariant = (selector) => (selector === "dev" ? "dev" : "prod");

// The app page's connect-src (B v4.7 delta D1r §1 D1.2). PROD's is exactly these three sources, a reviewed constant,
// never read from a variable or the environment: prod hosts are https://host-<host_id>-cocalc-prod.cocalc.ai (wss the
// same), and CSP allows a host wildcard only as a leading "*.". Assumptions (a change to either needs a new delta):
// (a) prod's dns is cocalc.ai; (b) no prod project host has a public_url or connect_url override outside *.cocalc.ai.
// The build bakes the variant into _headers (web/cocalc-entry.mts, entryVariant below: PROD unless its selector is
// exactly "dev"); DEV's stays wide as an interim.
export const PROD_CONNECT_PATTERNS = Object.freeze(["'self'", "https://*.cocalc.ai", "wss://*.cocalc.ai"]);
const APP = ["/", "/index.html"];
// (the Pages _headers format: each rule's path and its header lines)
function headerRules(text) {
  const rules = [];
  for (const line of String(text).split("\n")) {
    if (line.startsWith("#") || !line.trim()) continue;
    if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: [] });
    else if (rules.length) rules.at(-1).headers.push(line.trim());
  }
  return rules;
}
// (a policy's connect sources, as a browser takes them: connect-src's, else default-src's; null if neither is given)
const connectOf = (policy) => {
  const dirs = policy.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]);
  const of = (n) => dirs.filter((d) => d[0].toLowerCase() === n);
  return { connect: of("connect-src"), fallback: of("default-src")[0]?.slice(1) ?? null };
};
/** The problems with a PROD build's policies (its _headers text; with `htmlPaths`, the built HTML files, each must be
 * under a rule that gives a policy): the app page's (/ and /index.html) connect-src exactly PROD_CONNECT_PATTERNS, the
 * two the same; every other rule's policy exactly connect-src 'none'. Dev: none. */
export function connectProblems(headers, target, patterns = PROD_CONNECT_PATTERNS, htmlPaths = []) {
  if (target !== "prod") return [];
  const want = new Set(patterns), p = [];
  const rules = headerRules(headers);
  const policyOf = (r) => r.headers.filter((h) => /^content-security-policy:/i.test(h)).map((h) => h.replace(/^[^:]*:\s*/, ""));
  const sets = {};
  for (const path of APP) {
    const rs = rules.filter((r) => r.path === path), pols = rs.flatMap(policyOf);
    if (rs.length !== 1 || pols.length !== 1) { p.push(`${path}: ${rs.length} rules, ${pols.length} policies (not exactly one)`); continue; }
    const { connect } = connectOf(pols[0]);
    if (connect.length !== 1) { p.push(`${path}: ${connect.length ? "two connect-src directives" : "no connect-src"}`); continue; }
    const srcs = connect[0].slice(1);
    sets[path] = [...srcs].sort().join(" ");
    const extra = srcs.filter((x) => !want.has(x)), missing = [...want].filter((x) => !srcs.includes(x));
    if (extra.length || missing.length || new Set(srcs).size !== srcs.length) p.push(`${path}: connect-src ${srcs.join(" ")}${extra.length ? ` (added: ${extra.join(" ")})` : ""}${missing.length ? ` (omitted: ${missing.join(" ")})` : ""}`);
  }
  if (sets["/"] !== undefined && sets["/index.html"] !== undefined && sets["/"] !== sets["/index.html"]) p.push("the / and /index.html rules disagree");
  // (every other rule's policy (the runners', /runner/* and /engine/*, the shell worker's): exactly connect-src 'none',
  // stated, one directive; nothing else, not even 'self')
  for (const r of rules) {
    if (APP.includes(r.path)) continue;
    for (const pol of policyOf(r)) {
      const { connect } = connectOf(pol);
      if (connect.length !== 1 || connect[0].slice(1).join(" ") !== "'none'") p.push(`${r.path}: connect-src ${connect.map((d) => d.slice(1).join(" ")).join("; ") || "(none stated)"}, not exactly 'none'`);
    }
  }
  // (every page of the build under a rule with a policy: a rule's path exactly, or its prefix before a trailing *; a
  // page f.html at both /f.html and /f, the assets' auto-trailing-slash alias; a dir/index.html at /dir/ and itself)
  for (const f of htmlPaths) {
    const urls = f === "index.html" ? ["/", "/index.html"] : f.endsWith("/index.html") ? [`/${f.slice(0, -10)}`, `/${f}`] : [`/${f}`, `/${f.slice(0, -5)}`];
    for (const u of urls) if (!rules.some((r) => (r.path === u || (r.path.endsWith("*") && u.startsWith(r.path.slice(0, -1)))) && policyOf(r).length)) p.push(`${u}: a page under no rule with a policy`);
  }
  if (!p.length) return [];
  return [`the PROD build's CSP isn't exactly connect-src ${patterns.join(" ")} on the app page (and exactly 'none' on every other rule): ${[...new Set(p)].join("; ")} (B v4.7 delta D1r §1 D1.2 (4); a DEV-built asset never goes to PROD)`];
}
