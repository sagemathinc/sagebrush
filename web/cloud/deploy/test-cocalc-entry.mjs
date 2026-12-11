// ci: web-sync.11 order=51
// The per-project entry Worker's deploy steps (cocalc-entry.sh, entry-config.mjs; cloud-entry.yml, Dec 11 2026): the
// targets read from wrangler.jsonc (and the repository's own file refused while its zone ids are placeholders; each
// target's SB_BAY_URL checked), and the
// preflight and smoke on a stubbed curl (a copy of the scripts in a temporary tree, curl a fake on PATH): no network, no
// credential.
//   node --test web/cloud/deploy/test-cocalc-entry.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DEV_BAY_URL_SHA256, ENTRY_CONFIG, routeProblems, PROD_BAY_URL, PROD_CONNECT_PATTERNS, PROD_PATTERN_CHOSEN, connectProblems, prodGateProblem, devBayProblem, entryTarget, parseJsonc } from "./entry-config.mjs";
const PROD_CONNECT_SRC = PROD_CONNECT_PATTERNS.join(" ");

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const realConfig = readFileSync(join(repo, ENTRY_CONFIG), "utf8");
const DEV_ZONE = "d".repeat(32), COM_ZONE = "c".repeat(32), ACCOUNT = "a".repeat(32);
// (the page sessions' bays, B v4.7 §6.3: prod's wrangler.jsonc's reviewed constant; dev's the repository variable
// SB_DEV_BAY_URL, here a neutral example)
const PROD_BAY = parseJsonc(realConfig).vars.SB_BAY_URL, DEV_BAY = "https://bay.example";
// (the built app page's headers: today's wide connect-src, and a narrowed one)
const appHeaders = (connect) => ["/*", "  X-Content-Type-Options: nosniff", ...["/", "/index.html"].flatMap((p) => [p, `  Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src ${connect}; frame-ancestors 'none'`, "  X-Frame-Options: DENY"]), ""].join("\n");
const WIDE = "'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:* wss://*.proxy.runpod.net wss://*.trycloudflare.com wss:";
// (the repository's file with real-looking zone ids in place of whatever it holds)
const filled = realConfig.replace(/("pattern": "\*\.sagebrushusercontent\.com\/\*", "zone_id": )"[^"]*"/, `$1"${COM_ZONE}"`).replace(/("pattern": "\*\.sagebrushusercontent\.dev\/\*", "zone_id": )"[^"]*"/, `$1"${DEV_ZONE}"`);

test("the repository's wrangler.jsonc names both targets' zones by real zone ids (fails while they are placeholders)", () => {
  for (const t of ["dev", "prod"]) {
    let why = "";
    try { entryTarget(realConfig, t); } catch (e) { why = e.message; }
    assert.equal(why, "", `${t}: ${why}`);
  }
});
test("entry-config.mjs: the targets, and a placeholder, a zone_name, a renamed Worker or a second route refused", () => {
  assert.deepEqual(entryTarget(filled, "dev"), { worker: "sagebrush-cocalc-entry-dev", zoneId: DEV_ZONE, zone: "sagebrushusercontent.dev", pattern: "*.sagebrushusercontent.dev/*", bayUrl: null });
  assert.deepEqual(entryTarget(filled, "prod"), { worker: "sagebrush-cocalc-entry", zoneId: COM_ZONE, zone: "sagebrushusercontent.com", pattern: "*.sagebrushusercontent.com/*", bayUrl: PROD_BAY });
  assert.throws(() => entryTarget(filled.replace(`"${DEV_ZONE}"`, '"PLACEHOLDER-zone-id-of-sagebrushusercontent.dev"'), "dev"), /PLACEHOLDER/);
  assert.throws(() => entryTarget(filled.replace(`"zone_id": "${COM_ZONE}"`, '"zone_name": "sagebrushusercontent.com"'), "prod"), /zone_name/);
  assert.throws(() => entryTarget(filled.replace('"name": "sagebrush-cocalc-entry-dev"', '"name": "sagebrush-site-dev"'), "dev"), /not sagebrush-cocalc-entry-dev/);
  assert.throws(() => entryTarget(filled.replace(`"zone_id": "${COM_ZONE}" }`, `"zone_id": "${COM_ZONE}" }, { "pattern": "files.sagebrushusercontent.com/*", "zone_id": "${COM_ZONE}" }`), "prod"), /routes aren't exactly/);
  assert.throws(() => entryTarget(filled.replace('"workers_dev": false', '"workers_dev": true'), "prod"), /workers_dev/);
  assert.throws(() => entryTarget(filled, "staging"), /no target/);
  // (comments go, strings stay whole: a pattern's "/*" is no comment)
  assert.deepEqual(parseJsonc('{ // a\n "p": "*.x/*", /* b */ "q": [1,], }'), { p: "*.x/*", q: [1] });
});

// A fake curl: answers by URL from the scenario in $SCEN; records its argv (never the token) and the URLs it was sent
// an Authorization header for on stdin.
const SHA = "0123456789abcdef0123456789abcdef01234567";
const P26 = "p-" + "a".repeat(26);
const FAKE_CURL = `#!/bin/bash
out=; hdr=; m=GET; url=; stdin=
printf '%s\\n' "$*" >> "$LOG.argv"
hs=
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; -D) hdr=$2; shift;; -X) m=$2; shift;; -H) [ "$2" = @- ] && stdin=1; hs="$hs|$2"; shift;; -w|--max-time|--data) shift;; -*) ;; *) url=$1;; esac; shift; done
if [ -n "$stdin" ]; then a=$(cat); [ "$a" = "Authorization: Bearer $CLOUDFLARE_API_TOKEN" ] && echo "$url" >> "$LOG.authed"; fi
ans() { printf '%s' "$2" > "$out"; [ -z "$hdr" ] || printf '%b' "$3" > "$hdr"; printf '%s' "$1"; }
mine='{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*","script":"sagebrush-cocalc-entry-dev"},{"pattern":"*.sagebrushusercontent.com/*","script":"sagebrush-cocalc-entry"},{"pattern":"files.sagebrushusercontent.dev/*","script":"sagebrush-files-dev"}]}'
denied='{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}'
case "$SCEN:$url" in
  noscript403:*/workers/scripts/*/settings) ans 403 "$denied" ;;
  noscript404:*/workers/scripts/*/settings) ans 404 '{"success":false,"errors":[{"code":10007,"message":"workers.api.error.script_not_found"}]}' ;;
  ratelimited:*/workers/scripts/*/settings) ans 429 '{"success":false,"errors":[{"code":971,"message":"Please wait and consider throttling your request speed"}]}' ;;
  *:*/workers/scripts/*/settings) ans 200 '{"success":true,"result":{}}' ;;
  dash*:*/workers/services/*/environments/production/bindings) ans 200 '{"success":true,"result":[]}' ;;
  dashotherroute:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[{"id":"r1","pattern":"*.sagebrushusercontent.dev/*","zone_name":"sagebrushusercontent.dev"},{"id":"r2","pattern":"x.example.com/*","zone_name":"example.com"}]}' ;;
  dashsamepatternotherzone:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[{"id":"r2","pattern":"*.sagebrushusercontent.dev/*","zone_name":"example.com"}]}' ;;
  dashownroute:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[{"id":"r1","pattern":"*.sagebrushusercontent.dev/*","zone_name":"sagebrushusercontent.dev","zone_id":"${"d".repeat(32)}"}]}' ;;
  dash*:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[]}' ;;
  dash*:*/workers/services/*/environments/production/subdomain) ans 200 '{"success":true,"result":{"enabled":false}}' ;;
  dash*:*/workers/services/*/environments/production) ans 200 '{"success":true,"result":{"script":{}}}' ;;
  dash*:*/workers/scripts/*/schedules) ans 200 '{"success":true,"result":{"schedules":[]}}' ;;
  dashdenied:*/workers/domains/records?*|domainsdenied:*/workers/domains/records?*) ans 403 "$denied" ;;
  domainattached:*/workers/domains/records?*|dashdomain:*/workers/domains/records?*) ans 200 '{"success":true,"result":[{"id":"d1","hostname":"entry.example.com","service":"x","zone_name":"example.com"}]}' ;;
  domainsodd:*/workers/domains/records?*) ans 200 '{"success":true,"result":{"hostname":"x"}}' ;;
  *:*/workers/domains/records?*) ans 200 '{"success":true,"result":[]}' ;;
  routesodd:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*"}]}' ;;
  routesnull:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":null}' ;;
  ownotherzone:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[{"id":"r2","pattern":"x.example.com/*","zone_name":"example.com"}]}' ;;
  *:*/workers/services/*/environments/production/routes?show_zonename=true) ans 200 '{"success":true,"result":[]}' ;;
  dash*:*/workers/services/*) ans 200 '{"success":true,"result":{"default_environment":{"environment":"production","script":{"last_deployed_from":"dash"}}}}' ;;
  *:*/workers/services/*) ans 200 '{"success":true,"result":{"default_environment":{"environment":"production","script":{"last_deployed_from":"wrangler"}}}}' ;;
  noroutes:*/workers/routes|routes403:*/workers/routes) ans 403 "$denied" ;;
  routes503:*/workers/routes) ans 503 '{"success":false,"errors":[{"code":10013,"message":"service unavailable"}]}' ;;
  routes429:*/workers/routes) ans 429 '{"success":false,"errors":[{"code":971,"message":"Please wait"}]}' ;;
  ownextra:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*","script":"sagebrush-cocalc-entry-dev"},{"pattern":"files.sagebrushusercontent.dev/x*","script":"sagebrush-cocalc-entry-dev"}]}' ;;
  taken:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*","script":"someone-else"}]}' ;;
  casetaken:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*.SagebrushUserContent.dev/*","script":"someone-else"}]}' ;;
  widetaken:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*sagebrushusercontent.dev/*","script":"someone-else"}]}' ;;
  projecttaken:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"https://${P26}.sagebrushusercontent.dev/x*","script":"someone-else"}]}' ;;
  disabled:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"${P26}.sagebrushusercontent.dev/*"}]}' ;;
  nullroutes:*/workers/routes) ans 200 '{"success":true,"result":null}' ;;
  noroute:*/workers/routes|routedenied:*/workers/routes) ans 200 '{"success":true,"result":[]}' ;;
  *:*/workers/routes) ans 200 "$mine" ;;
  sbopen:https://p-*/__sb/renew) ans 401 '{"error":"no session","code":"SID_DEAD"}' 'HTTP/2 401\\r\\n' ;;
  *:https://p-*/__sb/renew) if [[ "$hs" == *"|Origin: https://p-smokecheckaaaaaaaaaaaaaaaa."* && ( "$SCEN" = sbloose || "$hs" == *"|X-Sagebrush: 1"* ) ]]; then ans 401 '{"error":"no session","code":"SID_DEAD"}' 'HTTP/2 401\\r\\n'; else ans 403 '{"error":"forbidden","code":"ORIGIN"}' 'HTTP/2 403\\r\\n'; fi ;;
  *:https://p-check.*) ans 404 'not found' 'HTTP/2 404\\r\\ncache-control: no-store\\r\\n' ;;
  oldversion:https://p-*/version.json) ans 200 '{"core": "fedcba9876543210fedcba9876543210fedcba98"}' 'HTTP/2 200\\r\\n' ;;
  *:https://p-*/version.json) ans 200 "{\\"core\\": \\"$EXPECT\\", \\"built\\": \\"x\\"}" 'HTTP/2 200\\r\\n' ;;
  oldpage:https://p-*) ans 200 '<!doctype html><head>' 'HTTP/2 200\\r\\nx-frame-options: DENY\\r\\n' ;;
  noxfo:https://p-*) if [ "$m" = POST ]; then ans 405 'method not allowed' 'HTTP/2 405\\r\\n'; else ans 200 '<head>
<meta name="sagebrush-entry" content="cocalc">' 'HTTP/2 200\\r\\nx-frame-options: SAMEORIGIN\\r\\n'; fi ;;
  *:https://p-*) if [ "$m" = POST ]; then ans 405 'method not allowed' 'HTTP/2 405\\r\\n'; else ans 200 '<head>
<meta name="sagebrush-entry" content="cocalc">' 'HTTP/2 200\\r\\nX-Frame-Options: DENY\\r\\n'; fi ;;
  *) echo "fake curl: unexpected $url" >&2; exit 7 ;;
esac
`;
// A fake wrangler: what the deploy step runs (web/cocalc-entry-worker/node_modules/.bin/wrangler)
const FAKE_WRANGLER = `#!/bin/bash
echo "wrangler $*"
case "$SCEN" in
  leak) echo "using the token $CLOUDFLARE_API_TOKEN" ;;
  routedenied) echo "Uploaded sagebrush-cocalc-entry-dev"; echo "Authentication error [code: 10000]"; exit 1 ;;
  routewritefail) echo "Uploaded sagebrush-cocalc-entry-dev"; echo "Deployed sagebrush-cocalc-entry-dev version 1"; echo "A request to the Cloudflare API (/zones/x/workers/routes) failed. Authentication error [code: 10000]"; exit 1 ;;
  uploadfail) echo "Uploaded sagebrush-cocalc-entry-dev"; echo "Internal error [code: 10002]"; exit 1 ;;
esac
echo "Deployed"
`;
const TOKEN = "fake-token-for-the-test-0123456789";
// (the copy's entry-config.mjs: dev's pinned bay the neutral example's hash, and the PROD gate open unless d1 is false,
// so the other steps are exercised; the real file's gate and pin are tested on their own below)
const BAY_SHA = createHash("sha256").update(DEV_BAY).digest("hex");
function tree(config = filled, { d1 = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "cocalc-entry-"));
  for (const f of ["web/cloud/deploy/cocalc-entry.sh", "web/cloud/deploy/entry-config.mjs", "web/cloud/deploy/scan-log.mjs", "web/cocalc-entry-worker/entry-policy.mjs"]) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    cpSync(join(repo, f), join(root, f));
  }
  const ec = join(root, "web/cloud/deploy/entry-config.mjs");
  const src = readFileSync(ec, "utf8");
  assert.ok(src.includes(`DEV_BAY_URL_SHA256 = "${DEV_BAY_URL_SHA256}"`) && src.includes("PROD_PATTERN_CHOSEN = false;"));
  writeFileSync(ec, src.replace(DEV_BAY_URL_SHA256, BAY_SHA).replace("PROD_PATTERN_CHOSEN = false;", `PROD_PATTERN_CHOSEN = ${d1};`));
  mkdirSync(join(root, "web/cocalc-entry-worker"), { recursive: true });
  writeFileSync(join(root, ENTRY_CONFIG), config);
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin/curl"), FAKE_CURL);
  chmodSync(join(root, "bin/curl"), 0o755);
  mkdirSync(join(root, "web/cocalc-entry-worker/node_modules/.bin"), { recursive: true });
  writeFileSync(join(root, "web/cocalc-entry-worker/node_modules/.bin/wrangler"), FAKE_WRANGLER);
  chmodSync(join(root, "web/cocalc-entry-worker/node_modules/.bin/wrangler"), 0o755);
  mkdirSync(join(root, "web/dist-cocalc"), { recursive: true });
  writeFileSync(join(root, "web/dist-cocalc/index.html"), "<head>");
  // (the run's build: PROD's variant unless a test says otherwise)
  writeFileSync(join(root, "web/dist-cocalc/_headers"), appHeaders(PROD_CONNECT_SRC));
  return root;
}
function run(root, step, target, scen, env = {}) {
  const r = spawnSync("bash", ["web/cloud/deploy/cocalc-entry.sh", step, target], {
    cwd: root, encoding: "utf8", input: "",
    env: { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, LOG: join(root, "curl"), SCEN: scen, CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, SMOKE_ROUNDS: "1", SMOKE_PAUSE: "0", GITHUB_SHA: SHA, EXPECT: SHA, SCAN_NAMES: "CLOUDFLARE_API_TOKEN", SB_DEV_BAY_URL: DEV_BAY, ...env },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");

test("preflight: the Worker by name, the zone's routes by id, the token only on curl's stdin", () => {
  const root = tree();
  try {
    const r = run(root, "preflight", "dev", "ok");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /preflight ok: the token sees the Worker sagebrush-cocalc-entry-dev/);
    assert.match(r.out, /the route \*\.sagebrushusercontent\.dev\/\* is free or already sagebrush-cocalc-entry-dev's/);
    // (exactly the per-Worker and per-zone reads: no account-wide list, no zone lookup by name)
    assert.deepEqual(read(join(root, "curl.authed")).trim().split("\n"), [
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/sagebrush-cocalc-entry-dev/settings`,
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/services/sagebrush-cocalc-entry-dev`,
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/domains/records?page=0&per_page=5&service=sagebrush-cocalc-entry-dev&environment=production`,
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/services/sagebrush-cocalc-entry-dev/environments/production/routes?show_zonename=true`,
      `https://api.cloudflare.com/client/v4/zones/${DEV_ZONE}/workers/routes`,
    ]);
    assert.ok(!read(join(root, "curl.argv")).includes(TOKEN), "the token on a command line");
    assert.ok(!r.out.includes(TOKEN), "the token printed");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("preflight: the DEV token can't see the Worker (403 or 404): the owner's exact next step, nothing deployed", () => {
  const root = tree();
  try {
    for (const scen of ["noscript403", "noscript404"]) {
      const r = run(root, "preflight", "dev", scen);
      assert.equal(r.status, 1, r.out);
      assert.ok(r.out.includes("::error::The DEV token can't see the Worker sagebrush-cocalc-entry-dev. Create an empty placeholder Worker with exactly that name in the Cloudflare dashboard, then add it to the CF_DEV_WORKER_TOKEN token's Individual Workers Editor list (it lists only sagebrush-keys-dev and sagebrush-site-dev today). Nothing was deployed."), `${scen}: ${r.out}`);
      assert.doesNotMatch(r.out, /preflight ok/);
    }
    const p = run(root, "preflight", "prod", "noscript404");
    assert.equal(p.status, 1, p.out);
    assert.match(p.out, /::error::The PROD token can't see the Worker sagebrush-cocalc-entry\. .*CF_PROD_WORKER_TOKEN.*Nothing was deployed\./);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("preflight: no routes scope, a route held by another Worker, no token, no account: refused before any deploy", () => {
  const root = tree();
  try {
    let r = run(root, "preflight", "dev", "noroutes");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, new RegExp(`can't list the Workers routes of the zone sagebrushusercontent\\.dev \\(${DEV_ZONE}\\): give the CF_DEV_WORKER_TOKEN token Zone / Workers Routes: Edit`));
    r = run(root, "preflight", "dev", "taken");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /held by another Worker \(someone-else\)/);
    r = run(root, "preflight", "dev", "ok", { CLOUDFLARE_API_TOKEN: "" });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /no token in CLOUDFLARE_API_TOKEN/);
    r = run(root, "preflight", "prod", "ok", { CLOUDFLARE_ACCOUNT_ID: "" });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /CLOUDFLARE_ACCOUNT_ID isn't an account id/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("a placeholder zone id stops every step before any call", () => {
  const root = tree(filled.replace(`"${DEV_ZONE}"`, '"PLACEHOLDER-zone-id-of-sagebrushusercontent.dev"'));
  try {
    for (const step of ["preflight", "deploy", "smoke"]) {
      const r = run(root, step, "dev", "ok");
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /::error::.*PLACEHOLDER/);
    }
    assert.equal(read(join(root, "curl.argv")), "", "curl was called");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("smoke: a project origin's entry page, the Worker's 404 for another name, 405 for a POST; a wrong page fails", () => {
  const root = tree();
  try {
    const r = run(root, "smoke", "prod", "ok");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /smoke passed: sagebrush-cocalc-entry on sagebrushusercontent\.com/);
    assert.match(r.out, /smoke ok: POST https:\/\/p-[a-z2-7]{26}\.sagebrushusercontent\.com\/ 405/);
    const bad = run(root, "smoke", "dev", "oldpage");
    assert.equal(bad.status, 1, bad.out);
    assert.match(bad.out, /smoke failed: sagebrush-cocalc-entry-dev on sagebrushusercontent\.dev/);
    assert.equal(read(join(root, "curl.authed")), "", "the smoke sent a credential");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ---- round 1 of the review (Dec 11 2026): each test below failed before its fix
test("entry-config.mjs: workers_dev or preview_urls true at any level (env.dev's included) refused; JSONC strings kept whole", () => {
  const devOn = (k) => filled.replace('"name": "sagebrush-cocalc-entry-dev",', `"name": "sagebrush-cocalc-entry-dev",\n      "${k}": true,`);
  for (const k of ["preview_urls", "workers_dev"]) {
    for (const t of ["dev", "prod"]) assert.throws(() => entryTarget(devOn(k), t), new RegExp(`env\\.dev's ${k}`), `${k} ${t}`);
  }
  assert.throws(() => entryTarget(filled.replace('"preview_urls": false', '"preview_urls": true'), "dev"), /preview_urls/);
  assert.throws(() => entryTarget(filled.replace('"preview_urls": false,', ""), "prod"), /preview_urls/);
  // (an explicit false under env.dev is fine)
  assert.equal(entryTarget(filled.replace('"name": "sagebrush-cocalc-entry-dev",', '"name": "sagebrush-cocalc-entry-dev",\n      "preview_urls": false,'), "dev").worker, "sagebrush-cocalc-entry-dev");
  assert.deepEqual(parseJsonc('{"label":"x,}","arr":[1,],}'), { label: "x,}", arr: [1] });
});
test("preflight: a route that would take our hosts from the Worker (another case, a wider wildcard, one project's host, a disabled route) refused; another host's route is not", () => {
  const root = tree();
  try {
    for (const scen of ["casetaken", "widetaken", "projecttaken", "disabled"]) {
      const r = run(root, "preflight", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, /would serve this Worker's hosts on sagebrushusercontent\.dev.*Nothing was deployed/, scen);
    }
    // (files.<zone> held by another Worker: not one of ours; ok passes with it in the list)
    assert.equal(run(root, "preflight", "dev", "ok").status, 0);
    const n = run(root, "preflight", "dev", "nullroutes");
    assert.equal(n.status, 1, n.out);
    assert.match(n.out, /no list of routes/);
    const rl = run(root, "preflight", "dev", "ratelimited");
    assert.equal(rl.status, 1, rl.out);
    assert.match(rl.out, /HTTP 429.*try again/);
    assert.doesNotMatch(rl.out, /Create an empty placeholder/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("preflight: a Worker last deployed from the dashboard: wrangler's own reads of its dashboard config (the account's custom-domain list among them) made first, a refusal stops here", () => {
  const root = tree();
  try {
    const ok = run(root, "preflight", "dev", "dashok");
    assert.equal(ok.status, 0, ok.out);
    const authed = read(join(root, "curl.authed"));
    const W = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers`;
    for (const u of [`${W}/services/sagebrush-cocalc-entry-dev/environments/production/bindings`, `${W}/services/sagebrush-cocalc-entry-dev/environments/production/routes?show_zonename=true`, `${W}/domains/records?page=0&per_page=5&service=sagebrush-cocalc-entry-dev&environment=production`, `${W}/services/sagebrush-cocalc-entry-dev/environments/production/subdomain`, `${W}/services/sagebrush-cocalc-entry-dev/environments/production`, `${W}/scripts/sagebrush-cocalc-entry-dev/schedules`]) assert.ok(authed.includes(u + "\n"), u);
    const bad = run(root, "preflight", "dev", "dashdenied");
    assert.equal(bad.status, 1, bad.out);
    assert.match(bad.out, /refused the account's list of Workers custom domains for sagebrush-cocalc-entry-dev.*Nothing was deployed/);
    assert.doesNotMatch(bad.out, /preflight ok: the route/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("deploy: the log scanned before it is printed (a log holding the token withheld); the route checked after, loudly", () => {
  const root = tree();
  try {
    const ok = run(root, "deploy", "dev", "ok");
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /deploy ok: the route \*\.sagebrushusercontent\.dev\/\* is sagebrush-cocalc-entry-dev's/);
    const leak = run(root, "deploy", "dev", "leak");
    assert.equal(leak.status, 1, leak.out);
    assert.ok(!leak.out.includes(TOKEN), "the token printed");
    assert.match(leak.out, /withheld/);
    for (const scen of ["routedenied", "noroute"]) {
      const r = run(root, "deploy", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, /::error::.*the route \*\.sagebrushusercontent\.dev\/\* isn't sagebrush-cocalc-entry-dev's.*Workers Routes: Edit/, scen);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("deploy: wrangler failing after its upload began says a new version may be live; an unreadable route list is unverified, not a scope gap", () => {
  const root = tree();
  try {
    // (the Worker already owns its wildcard: wrangler activated the new version, then its route write was refused)
    const rw = run(root, "deploy", "dev", "routewritefail");
    assert.equal(rw.status, 1, rw.out);
    assert.match(rw.out, /::error::wrangler deploy of sagebrush-cocalc-entry-dev failed \(exit 1\).*may already be live.*shows a route error.*Workers Routes: Edit.*is sagebrush-cocalc-entry-dev's/);
    // (wrangler's own failure, no route error in its log, the route already the Worker's)
    const up = run(root, "deploy", "dev", "uploadfail");
    assert.equal(up.status, 1, up.out);
    assert.match(up.out, /::error::.*may already be live.*wrangler's own failure/);
    assert.doesNotMatch(up.out, /Workers Routes: Edit/);
    // (wrangler succeeded, the route list then answers 503 or 429: no verdict, and no scope advice)
    for (const [scen, code] of [["routes503", 503], ["routes429", 429]]) {
      const r = run(root, "deploy", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, new RegExp(`::error::.*couldn't verify the route \\(HTTP ${code}.*route ownership and serving status are unknown: re-run or check the dashboard.*may already be live`), scen);
      assert.doesNotMatch(r.out, /Workers Routes: Edit|serves no host/, scen);
    }
    // (only a refused read, a 403, gets the scope advice)
    const denied = run(root, "deploy", "dev", "routes403");
    assert.equal(denied.status, 1, denied.out);
    assert.match(denied.out, /::error::.*can't list the Workers routes.*HTTP 403.*Workers Routes: Edit/);
    assert.doesNotMatch(denied.out, /couldn't verify/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("smoke: the served build must be this run's commit (version.json), and the page must carry X-Frame-Options DENY", () => {
  const root = tree();
  try {
    assert.equal(run(root, "smoke", "dev", "ok").status, 0);
    for (const scen of ["oldversion", "noxfo"]) {
      const r = run(root, "smoke", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, /smoke failed/, scen);
    }
    assert.match(run(root, "smoke", "dev", "oldversion").out, new RegExp(`version\\.json.*${SHA}`));
    const nosha = run(root, "smoke", "dev", "ok", { GITHUB_SHA: "" });
    assert.equal(nosha.status, 1, nosha.out);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// The evidence job's script, as cloud-entry.yml has it, on a fake gh (two pages of runs)
const WF = readFileSync(join(repo, ".github/workflows/cloud-entry.yml"), "utf8");
function evidenceScript(wf = WF) {
  const lines = wf.split("\n");
  const at = lines.indexOf("      - name: this commit's own dev run of this workflow succeeded");
  const r = lines.indexOf("        run: |", at);
  assert.ok(at >= 0 && r > at, "no evidence step");
  const out = [];
  for (let i = r + 1; i < lines.length && (lines[i].startsWith("          ") || lines[i] === ""); i++) out.push(lines[i].slice(10));
  return out.join("\n");
}
const FAKE_GH = `#!/bin/bash
printf '%s\\n' "$*" >> "$LOG.gh"
cat "$PAGES/1.json"
case " $* " in *" --paginate "*) cat "$PAGES/2.json" ;; esac
`;
const runOf = (title, branch = "master", sha = SHA) => ({ id: 1, display_title: title, head_branch: branch, head_sha: sha, event: "workflow_dispatch", status: "completed", conclusion: "success" });
function evidence(page1, page2) {
  const root = mkdtempSync(join(tmpdir(), "cocalc-entry-ev-"));
  try {
    mkdirSync(join(root, "bin")); mkdirSync(join(root, "pages"));
    writeFileSync(join(root, "bin/gh"), FAKE_GH); chmodSync(join(root, "bin/gh"), 0o755);
    writeFileSync(join(root, "pages/1.json"), JSON.stringify({ total_count: page1.length + page2.length, workflow_runs: page1 }));
    writeFileSync(join(root, "pages/2.json"), JSON.stringify({ total_count: page1.length + page2.length, workflow_runs: page2 }));
    writeFileSync(join(root, "ev.sh"), evidenceScript());
    const r = spawnSync("bash", ["-e", join(root, "ev.sh")], { cwd: root, encoding: "utf8", env: { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, LOG: join(root, "log"), PAGES: join(root, "pages"), RUNNER_TEMP: root, GH_TOKEN: "x", REPO: "o/r", SHA } });
    return { status: r.status, out: r.stdout + r.stderr, gh: read(join(root, "log.gh")) };
  } finally { rmSync(root, { recursive: true, force: true }); }
}
test("evidence: a successful same-commit dev run on master, on any page of the run list; a prod run, another branch's run, none: refused", () => {
  const prods = Array.from({ length: 100 }, () => runOf(`cloud-entry prod ${SHA}`));
  const ok = evidence(prods, [runOf(`cloud-entry dev ${SHA}`)]);
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, /dev evidence: 1 successful dev run/);
  assert.match(ok.gh, new RegExp(`head_sha=${SHA}`));
  for (const [what, runs] of [["a prod run only", [runOf(`cloud-entry prod ${SHA}`)]], ["the title without dev", [runOf(`cloud-entry ${SHA}`)]], ["another branch", [runOf(`cloud-entry dev ${SHA}`, "feature")]], ["another commit", [runOf(`cloud-entry dev ${"f".repeat(40)}`, "master", "f".repeat(40))]], ["none", []]]) {
    const r = evidence(runs, []);
    assert.equal(r.status, 1, `${what}: ${r.out}`);
    assert.match(r.out, /no successful dev run of cloud-entry/, what);
  }
});

// ---- the page sessions (B v4.7 §6): the bay's URL and the rate limit binding per target, and the smoke's refused renew
test("entry-config.mjs: prod's SB_BAY_URL exactly the reviewed constant, none in env.dev; no policy variable, no SB_PROXY_SECRET key anywhere", () => {
  assert.equal(PROD_BAY, PROD_BAY_URL);
  assert.equal(PROD_BAY_URL, "https://cocalc.ai");
  const cfg = parseJsonc(realConfig);
  assert.deepEqual(cfg.vars, { SB_BAY_URL: PROD_BAY_URL, SB_RATE_PERIOD: "60" });
  assert.deepEqual(cfg.env.dev.vars, { SB_RATE_PERIOD: "60" }, "env.dev: no bay (the repository variable)");
  const prodVars = '"vars": { "SB_BAY_URL": "https://cocalc.ai", "SB_RATE_PERIOD": "60" }';
  const devVarsNow = '"vars": { "SB_RATE_PERIOD": "60" }';
  assert.ok(filled.includes(prodVars) && filled.includes(devVarsNow));
  const prod = (v) => filled.replace(prodVars, `"vars": ${JSON.stringify(v)}`);
  const devVars = (v) => filled.replace(devVarsNow, `"vars": ${JSON.stringify(v)}`);
  for (const [what, text, target, re] of [
    ["no SB_BAY_URL at the top", prod({ SB_RATE_PERIOD: "60" }), "prod", /prod vars' SB_BAY_URL is null, not the reviewed https:\/\/cocalc\.ai/],
    ["another prod bay", prod({ ...cfg.vars, SB_BAY_URL: "https://bay.example" }), "prod", /not the reviewed/],
    ["…seen from dev too", prod({ ...cfg.vars, SB_BAY_URL: "https://bay.example" }), "dev", /not the reviewed/],
    ["a trailing slash", prod({ ...cfg.vars, SB_BAY_URL: "https://cocalc.ai/" }), "prod", /not the reviewed/],
    ["a policy variable (D1r: never chosen at run time)", prod({ ...cfg.vars, SB_CONNECT_SRC: PROD_CONNECT_SRC }), "prod", /names a policy variable/],
    ["…in env.dev", devVars({ SB_RATE_PERIOD: "60", SB_CSP: "x" }), "dev", /names a policy variable/],
    ["an SB_BAY_URL in env.dev", devVars({ SB_RATE_PERIOD: "60", SB_BAY_URL: "https://bay.example" }), "dev", /env\.dev names an SB_BAY_URL: dev's comes only from the repository variable SB_DEV_BAY_URL/],
    ["…seen from prod too", devVars({ SB_RATE_PERIOD: "60", SB_BAY_URL: "https://bay.example" }), "prod", /env\.dev names an SB_BAY_URL/],
    ["an SB_RATE_PERIOD unlike the binding's", devVars({ SB_RATE_PERIOD: "10" }), "dev", /SB_RATE_PERIOD is "10", not "60"/],
    ["no SB_RATE_PERIOD", devVars({}), "dev", /SB_RATE_PERIOD is null/],
    ["SB_PROXY_SECRET as a var", devVars({ SB_RATE_PERIOD: "60", SB_PROXY_SECRET: "x" }), "prod", /SB_PROXY_SECRET is a Worker secret/],
    ["SB_PROXY_SECRET anywhere", filled.replace('"workers_dev": false,', '"workers_dev": false, "x": { "SB_PROXY_SECRET": "" },'), "dev", /SB_PROXY_SECRET is a Worker secret/],
  ]) assert.throws(() => entryTarget(text, target), re, what);
});
test("entry-config.mjs: dev's bay, the repository variable SB_DEV_BAY_URL, exactly the URL whose sha256 is pinned (SEC round 1, (2))", () => {
  // (the pin is a sha256 of 64 hex, and isn't the neutral example's, nor prod's)
  assert.match(DEV_BAY_URL_SHA256, /^[0-9a-f]{64}$/);
  assert.notEqual(DEV_BAY_URL_SHA256, BAY_SHA);
  assert.notEqual(DEV_BAY_URL_SHA256, createHash("sha256").update(PROD_BAY_URL).digest("hex"));
  assert.match(devBayProblem(DEV_BAY) ?? "", /its sha256 isn't entry-config\.mjs's DEV_BAY_URL_SHA256/, "any https origin but the pinned one: refused");
  // (SEC final round, deferred (b): the deploy check and the Worker share one rule, worker.mjs's bayUrlOk)
  assert.match(readFileSync(join(repo, "web/cloud/deploy/entry-config.mjs"), "utf8"), /import \{[^}]*\bbayUrlOk\b[^}]*\} from "\.\.\/\.\.\/cocalc-entry-worker\/entry-policy\.mjs";[\s\S]*if \(!bayUrlOk\(value\)\) return/);
  assert.match(readFileSync(join(repo, "web/cocalc-entry-worker/worker.mjs"), "utf8"), /import \{ BAY_URL_RE, bayUrlOk \} from "\.\/entry-policy\.mjs";[\s\S]*const bayBase = \(env\) => \(bayUrlOk\(env\.SB_BAY_URL\)/);
  assert.equal(devBayProblem(DEV_BAY, BAY_SHA), null);
  for (const [v, re] of [["", /SB_DEV_BAY_URL is empty/], ["https://attacker.example", /isn't entry-config\.mjs's DEV_BAY_URL_SHA256/], ["http://bay.example", /not exactly https:/], ["https://bay.example/api", /not exactly https:/],
    ["https://bay.example/", /not exactly https:/], ["https://bay.example.", /not exactly https:/], ["https://u@bay.example", /not exactly https:/], ["https://bay.example:8443", /not exactly https:/],
    ["https://bay.example?x=1", /not exactly https:/], ["https://Bay.example", /not exactly https:/], ["https://xn--bay-xxa.example", /not exactly https:/], ["https://bäy.example", /not exactly https:/],
    [" https://bay.example", /not exactly https:/], ["https://bay.example\n", /not exactly https:/], ["https://bay.example\t", /not exactly https:/], ["https://bay", /not exactly https:/], [PROD_BAY_URL, /prod's bay/]]) {
    const why = devBayProblem(v, BAY_SHA) ?? "";
    assert.match(why, re, JSON.stringify(v));
    assert.match(why, /set the repository variable SB_DEV_BAY_URL .*the owner's step/, v);
  }
});
test("dev preflight and deploy: SB_DEV_BAY_URL refused before any call, named as the owner's step; the deploy passes it to wrangler", () => {
  const root = tree();
  try {
    for (const step of ["preflight", "deploy"]) {
      for (const v of ["", "http://bay.example", "https://bay.example/x", "https://bay.example.", "https://attacker.example", PROD_BAY_URL]) {
        const r = run(root, step, "dev", "ok", { SB_DEV_BAY_URL: v });
        assert.equal(r.status, 1, `${step} ${v}: ${r.out}`);
        assert.match(r.out, /::error::SB_DEV_BAY_URL .*set the repository variable SB_DEV_BAY_URL/, `${step} ${v}`);
        assert.doesNotMatch(r.out, /^wrangler /m, `${step} ${v}: wrangler ran`);
      }
    }
    assert.equal(read(join(root, "curl.argv")), "", "a call was made");
    const ok = run(root, "deploy", "dev", "ok");
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /^wrangler deploy --env=dev --var SB_BAY_URL:https:\/\/bay\.example --message /m);
    // (prod: never a --var, whatever SB_DEV_BAY_URL holds; its bay is wrangler.jsonc's)
    const prod = run(root, "deploy", "prod", "ok", { SB_DEV_BAY_URL: "" });
    assert.doesNotMatch(prod.out, /--var|SB_DEV_BAY_URL/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("PROD's policies, before any Cloudflare call: the app page's connect-src exactly D1r's three sources, every other rule exactly connect-src 'none' (B v4.7 delta D1r §1 D1.2 (4), S1); dev keeps the interim", () => {
  assert.deepEqual([...PROD_CONNECT_PATTERNS], ["'self'", "https://*.cocalc.ai", "wss://*.cocalc.ai"], "the reviewed constant, 'self' included");
  assert.ok(Object.isFrozen(PROD_CONNECT_PATTERNS));
  assert.deepEqual(connectProblems(appHeaders(WIDE), "dev"), []);
  assert.deepEqual(connectProblems(appHeaders(PROD_CONNECT_SRC), "prod"), []);
  assert.deepEqual(connectProblems(appHeaders("wss://*.cocalc.ai 'self' https://*.cocalc.ai"), "prod"), [], "in any order");
  const [why] = connectProblems(appHeaders(WIDE), "prod");
  assert.match(why, /the PROD build's CSP isn't exactly connect-src 'self' https:\/\/\*\.cocalc\.ai wss:\/\/\*\.cocalc\.ai on the app page.*added: data: blob: https: http:/, "a DEV-built asset");
  const one = (connect, path) => appHeaders(PROD_CONNECT_SRC).replace(new RegExp(`(^${path.replace(/[./]/g, "\\$&")}\\n  Content-Security-Policy: [^\\n]*)connect-src [^;]*`, "m"), `$1connect-src ${connect}`);
  for (const [what, text, re] of [
    ["an added source", appHeaders(`${PROD_CONNECT_SRC} https://h1.cocalc.ai`), /added: https:\/\/h1\.cocalc\.ai/],
    ["an omitted source", appHeaders("'self' https://*.cocalc.ai"), /omitted: wss:\/\/\*\.cocalc\.ai/],
    ["'self' omitted", appHeaders("https://*.cocalc.ai wss://*.cocalc.ai"), /omitted: 'self'/],
    ["a bare scheme (https:)", appHeaders(`${PROD_CONNECT_SRC} https:`), /added: https:/], ["wss:", appHeaders(`${PROD_CONNECT_SRC} wss:`), /added: wss:/], ["ws:", appHeaders(`${PROD_CONNECT_SRC} ws:`), /added: ws:/],
    ["http:", appHeaders(`${PROD_CONNECT_SRC} http:`), /added: http:/], ["data:", appHeaders(`${PROD_CONNECT_SRC} data:`), /added: data:/], ["blob:", appHeaders(`${PROD_CONNECT_SRC} blob:`), /added: blob:/],
    ["a broader wildcard (*.ai)", appHeaders("'self' https://*.ai wss://*.cocalc.ai"), /added: https:\/\/\*\.ai/], ["*", appHeaders(`${PROD_CONNECT_SRC} *`), /added: \*/],
    ["a DEV-only source", appHeaders(`${PROD_CONNECT_SRC} wss://*.trycloudflare.com`), /added: wss:\/\/\*\.trycloudflare\.com/],
    ["a source twice", appHeaders(`${PROD_CONNECT_SRC} 'self'`), /connect-src/],
    ["no connect-src", appHeaders(PROD_CONNECT_SRC).replace(/; connect-src [^;]*/g, ""), /no connect-src/],
    ["two connect-src", appHeaders(`${PROD_CONNECT_SRC}; connect-src *`), /two connect-src directives/],
    ["the two rules disagreeing", one(`${PROD_CONNECT_SRC} https:`, "/index.html"), /\/index\.html: connect-src .*added: https:/],
    ["no app-page policy", "/*\n  X-Content-Type-Options: nosniff\n", /\/: 0 rules, 0 policies/],
    ["another rule (a /* catch-all) wider", `${appHeaders(PROD_CONNECT_SRC)}/*\n  Content-Security-Policy: default-src 'self'; connect-src 'self' https:\n`, /\/\*: connect-src 'self' https:, not exactly 'none'/],
    ["another rule falling back to a wide default-src", `${appHeaders(PROD_CONNECT_SRC)}/x/*\n  Content-Security-Policy: default-src *\n`, /\/x\/\*: connect-src \(none stated\), not exactly 'none'/],
    ["another rule with no connect-src nor default-src", `${appHeaders(PROD_CONNECT_SRC)}/x/*\n  Content-Security-Policy: script-src 'self'\n`, /\/x\/\*: connect-src \(none stated\)/],
    // (S1: a runner's rule with 'self', or a source of the PROD set, or 'none' only by default-src: refused)
    ["'self' on /runner/*", `${appHeaders(PROD_CONNECT_SRC)}/runner/*\n  Content-Security-Policy: default-src 'none'; connect-src 'self'\n`, /\/runner\/\*: connect-src 'self', not exactly 'none'/],
    ["'self' on /engine/*", `${appHeaders(PROD_CONNECT_SRC)}/engine/*\n  Content-Security-Policy: default-src 'none'; connect-src 'self'\n`, /\/engine\/\*: connect-src 'self', not exactly 'none'/],
    ["a PROD source on /runner/*", `${appHeaders(PROD_CONNECT_SRC)}/runner/*\n  Content-Security-Policy: connect-src https://*.cocalc.ai\n`, /\/runner\/\*: connect-src https:\/\/\*\.cocalc\.ai, not exactly 'none'/],
    ["'none' only by default-src on /engine/*", `${appHeaders(PROD_CONNECT_SRC)}/engine/*\n  Content-Security-Policy: default-src 'none'\n`, /\/engine\/\*: connect-src \(none stated\)/],
    ["'none' with another source", `${appHeaders(PROD_CONNECT_SRC)}/runner/*\n  Content-Security-Policy: connect-src 'none' 'self'\n`, /not exactly 'none'/],
  ]) assert.match(connectProblems(text, "prod").join(), re, what);
  // (the two rules disagreeing, each still within the set: refused too)
  assert.match(connectProblems(one("'self' https://*.cocalc.ai wss://*.cocalc.ai", "/index.html").replace(/(^\/\n  Content-Security-Policy: [^\n]*)connect-src [^;]*/m, "$1connect-src 'self' https://*.cocalc.ai"), "prod").join(), /omitted|disagree/);
  // (every other rule exactly connect-src 'none': the runners' and the shell worker's, as web/csp-policy.mts writes them)
  assert.deepEqual(connectProblems(`${appHeaders(PROD_CONNECT_SRC)}/runner/*\n  Content-Security-Policy: default-src 'none'; connect-src 'none'\n/engine/*\n  Content-Security-Policy: default-src 'none'; connect-src 'none'\n/shell/worker-boot.js\n  Content-Security-Policy: default-src 'none'; connect-src 'none'\n`, "prod"), []);
  // (every page under a rule with a policy)
  assert.deepEqual(connectProblems(`${appHeaders(PROD_CONNECT_SRC)}/runner/*\n  Content-Security-Policy: connect-src 'none'\n`, "prod", PROD_CONNECT_PATTERNS, ["index.html", "runner/index.html"]), []);
  assert.match(connectProblems(appHeaders(PROD_CONNECT_SRC), "prod", PROD_CONNECT_PATTERNS, ["index.html", "runner/index.html"]).join(), /\/runner\/: a page under no rule with a policy/);
  // (S2: a non-index page f.html at both /f.html and /f, the assets' auto-trailing-slash alias)
  const fRule = (path) => `${appHeaders(PROD_CONNECT_SRC)}${path}\n  Content-Security-Policy: connect-src 'none'\n`;
  assert.deepEqual(connectProblems(`${fRule("/notes.html")}/notes\n  Content-Security-Policy: connect-src 'none'\n`, "prod", PROD_CONNECT_PATTERNS, ["index.html", "notes.html"]), [], "both covered");
  assert.match(connectProblems(fRule("/notes.html"), "prod", PROD_CONNECT_PATTERNS, ["index.html", "notes.html"]).join(), /\/notes: a page under no rule with a policy/, "/f uncovered");
  assert.match(connectProblems(fRule("/notes"), "prod", PROD_CONNECT_PATTERNS, ["index.html", "notes.html"]).join(), /\/notes\.html: a page under no rule with a policy/, "/f.html uncovered");
  assert.deepEqual(connectProblems(fRule("/notes*"), "prod", PROD_CONNECT_PATTERNS, ["index.html", "notes.html"]), [], "a wildcard rule covering both");
  // (the steps: a DEV-built asset refused for PROD in the preflight and the deploy, before any call; dev not)
  const root = tree();
  try {
    writeFileSync(join(root, "web/dist-cocalc/_headers"), appHeaders(WIDE));
    for (const step of ["preflight", "deploy"]) {
      const r = run(root, step, "prod", "ok");
      assert.equal(r.status, 1, `${step}: ${r.out}`);
      assert.match(r.out, /::error::the PROD build's CSP isn't exactly connect-src/, step);
      assert.doesNotMatch(r.out, /^wrangler /m, step);
    }
    assert.equal(read(join(root, "curl.argv")), "", "a Cloudflare call was made");
    assert.equal(run(root, "preflight", "dev", "ok").status, 0, "dev: the interim");
    rmSync(join(root, "web/dist-cocalc/_headers"));
    const none = run(root, "preflight", "prod", "ok");
    assert.equal(none.status, 1, none.out);
    assert.match(none.out, /no built _headers .*the PROD build isn't here/);
    writeFileSync(join(root, "web/dist-cocalc/_headers"), appHeaders(PROD_CONNECT_SRC));
    assert.equal(run(root, "preflight", "prod", "ok").status, 0, "a PROD build: on to the Cloudflare reads");
    assert.equal(run(root, "deploy", "prod", "ok").status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("the PROD gate: while PROD_PATTERN_CHOSEN is false (the hosts pattern is William's choice, D1r), prod's preflight and deploy stop before any call; dev and the smoke are not gated", () => {
  assert.equal(typeof PROD_PATTERN_CHOSEN, "boolean");
  assert.match(prodGateProblem("prod", false), /PROD is held until William chooses the hosts pattern .*PROD_PATTERN_CHOSEN is false.*Nothing was deployed/);
  assert.equal(prodGateProblem("prod", true), null);
  assert.equal(prodGateProblem("dev", false), null);
  const root = tree(filled, { d1: false });
  try {
    for (const step of ["preflight", "deploy"]) {
      const r = run(root, step, "prod", "ok");
      assert.equal(r.status, 1, `${step}: ${r.out}`);
      assert.match(r.out, /::error::PROD is held until William chooses the hosts pattern/, step);
      assert.doesNotMatch(r.out, /^wrangler /m);
    }
    assert.equal(read(join(root, "curl.argv")), "", "a call was made");
    assert.equal(run(root, "preflight", "dev", "ok").status, 0);
    assert.equal(run(root, "smoke", "prod", "ok").status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
  // (the repository's own: held today)
  const real = spawnSync(process.execPath, [join(repo, "web/cloud/deploy/entry-config.mjs"), "gate", "prod"], { encoding: "utf8" });
  assert.equal(real.status, PROD_PATTERN_CHOSEN ? 0 : 1, real.stdout);
});
test("preflight: odd API shapes fail closed (SEC round 1, (6)); the Worker's own routes checked for every Worker, not only dashboard-deployed ones", () => {
  const root = tree();
  try {
    const d = run(root, "preflight", "dev", "domainsodd");
    assert.equal(d.status, 1, d.out);
    assert.match(d.out, /custom domains for sagebrush-cocalc-entry-dev came back in a form the preflight doesn't know/);
    for (const scen of ["routesodd", "routesnull"]) {
      const r = run(root, "preflight", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, /own routes came back in a form the preflight doesn't know/, scen);
    }
    const o = run(root, "preflight", "prod", "ownotherzone");
    assert.equal(o.status, 1, o.out);
    assert.match(o.out, /has a route attached other than \*\.sagebrushusercontent\.com\/\* on sagebrushusercontent\.com: x\.example\.com\/\* \(example\.com\)/);
    assert.match(read(join(root, "curl.authed")), /\/workers\/services\/sagebrush-cocalc-entry\/environments\/production\/routes\?show_zonename=true/, "the own-routes read made for a wrangler-deployed Worker");
  } finally { rmSync(root, { recursive: true, force: true }); }
  // (the zone's list: an entry without a pattern is a problem, not skipped)
  assert.match(routeProblems({ result: [{ script: "x" }] }, "dev").join(), /isn't a route with a pattern/);
});
test("entry-config.mjs: each target's own SB_RATE Rate Limiting binding (worker.mjs answers 503 without it), namespaces not shared", () => {
  const cfg = parseJsonc(realConfig);
  const [prod] = cfg.ratelimits, [dev] = cfg.env.dev.ratelimits;
  assert.equal(prod.name, "SB_RATE"); assert.equal(dev.name, "SB_RATE");
  assert.notEqual(prod.namespace_id, dev.namespace_id);
  const devRate = JSON.stringify(dev).replace(/,/g, ", ").replace(/:/g, ": ").replace(/\{/g, "{ ").replace(/\}/g, " }");
  assert.ok(filled.includes(devRate), devRate);
  for (const [what, cfgText, target, re] of [
    ["none in env.dev (bindings aren't inherited)", filled.replace(`,\n      "ratelimits": [${devRate}]`, ""), "dev", /dev section has no ratelimits binding SB_RATE/],
    ["none at the top", filled.replace(/\n  "ratelimits": \[.*\],/, ""), "prod", /prod section has no ratelimits binding SB_RATE/],
    ["another name", filled.replace(devRate, devRate.replace("SB_RATE", "RATE")), "dev", /no ratelimits binding SB_RATE/],
    ["two", filled.replace(devRate, `${devRate}, ${devRate.replace(dev.namespace_id, "9")}`), "dev", /no ratelimits binding SB_RATE/],
    ["a namespace not numeric", filled.replace(devRate, devRate.replace(`"${dev.namespace_id}"`, '"abc"')), "dev", /numeric namespace_id/],
    ["a period of 30", filled.replace(devRate, devRate.replace('"period": 60', '"period": 30')), "dev", /simple limit/],
    ["no limit", filled.replace(devRate, devRate.replace(/"limit": \d+, /, "")), "dev", /simple limit/],
    ["the namespace shared", filled.replace(devRate, devRate.replace(`"${dev.namespace_id}"`, `"${prod.namespace_id}"`)), "prod", /share the SB_RATE namespace/],
  ]) assert.throws(() => entryTarget(cfgText, target), re, what);
});
test("smoke: POST /__sb/renew without the exact Origin and X-Sagebrush: 1 refused (403), with no credential; a Worker that accepts it fails the smoke", () => {
  const root = tree();
  try {
    const r = run(root, "smoke", "dev", "ok");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /smoke ok: POST https:\/\/p-smokecheck[a-z]+\.sagebrushusercontent\.dev\/__sb\/renew refused \(403\) with no headers/);
    assert.match(r.out, /refused \(403\) with -H Origin: https:\/\/p-smokecheck[a-z]+\.sagebrushusercontent\.dev\n/);
    assert.match(r.out, /refused \(403\) with -H Origin: https:\/\/p-tmokecheck[a-z]+\.sagebrushusercontent\.dev -H X-Sagebrush: 1\n/);
    const argv = read(join(root, "curl.argv"));
    assert.doesNotMatch(argv, /cookie|-b |authorization/i, "the smoke sent a cookie or a credential");
    assert.equal(read(join(root, "curl.authed")), "", "the smoke sent the token");
    for (const scen of ["sbopen", "sbloose"]) {
      const bad = run(root, "smoke", "dev", scen);
      assert.equal(bad.status, 1, `${scen}: ${bad.out}`);
      assert.match(bad.out, /__sb\/renew .*answered 401, wanted 403/, scen);
      assert.match(bad.out, /smoke failed/, scen);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ---- what the placeholder Worker may carry into the deploy (the dashboard's template): no custom domain, no route but
// the configured one; its workers.dev subdomain is turned off by the deploy itself (wrangler.jsonc's workers_dev false)
test("preflight: a custom domain attached to the Worker stops the run, for every target and however it was last deployed", () => {
  const root = tree();
  try {
    for (const [target, scen] of [["dev", "domainattached"], ["prod", "domainattached"], ["dev", "dashdomain"]]) {
      const r = run(root, "preflight", target, scen);
      assert.equal(r.status, 1, `${target} ${scen}: ${r.out}`);
      assert.match(r.out, /::error::The Worker sagebrush-cocalc-entry(-dev)? has a Workers custom domain attached \(entry\.example\.com\): remove it in the Cloudflare dashboard .*Nothing was deployed\./, `${target} ${scen}`);
      assert.doesNotMatch(r.out, /preflight ok: the route/);
    }
    const denied = run(root, "preflight", "prod", "domainsdenied");
    assert.equal(denied.status, 1, denied.out);
    assert.match(denied.out, /refused the account's list of Workers custom domains for sagebrush-cocalc-entry .*CF_PROD_WORKER_TOKEN/);
    const ok = run(root, "preflight", "prod", "ok");
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /preflight ok: no custom domain is attached to sagebrush-cocalc-entry\n/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("preflight: a route of the Worker's other than exactly its pattern on its zone stops the run (the zone's list; a dashboard-deployed Worker's own routes, every zone)", () => {
  const root = tree();
  try {
    const own = run(root, "preflight", "dev", "ownextra");
    assert.equal(own.status, 1, own.out);
    assert.match(own.out, /::error::the route files\.sagebrushusercontent\.dev\/x\* is attached to sagebrush-cocalc-entry-dev, which may serve only \*\.sagebrushusercontent\.dev\/\*: remove it in the Cloudflare dashboard/);
    for (const [scen, what] of [["dashotherroute", /x\.example\.com\/\* \(example\.com\)/], ["dashsamepatternotherzone", /\*\.sagebrushusercontent\.dev\/\* \(example\.com\)/]]) {
      const r = run(root, "preflight", "dev", scen);
      assert.equal(r.status, 1, `${scen}: ${r.out}`);
      assert.match(r.out, /::error::The Worker sagebrush-cocalc-entry-dev has a route attached other than \*\.sagebrushusercontent\.dev\/\* on sagebrushusercontent\.dev: /, scen);
      assert.match(r.out, what, scen);
      assert.match(r.out, /Remove it in the Cloudflare dashboard.*Nothing was deployed\./, scen);
    }
    for (const scen of ["dashownroute", "dashok"]) assert.equal(run(root, "preflight", "dev", scen).status, 0, scen);
    // (after the deploy, too: an extra route of the Worker's fails the route check)
    const after = run(root, "deploy", "dev", "ownextra");
    assert.equal(after.status, 1, after.out);
    assert.match(after.out, /is attached to sagebrush-cocalc-entry-dev/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("wrangler.jsonc turns the workers.dev subdomain and preview URLs off (the deploy's own subdomain call; no owner step)", () => {
  const cfg = parseJsonc(realConfig);
  assert.equal(cfg.workers_dev, false);
  assert.equal(cfg.preview_urls, false);
  assert.match(readFileSync(join(repo, "web/cloud/deploy/cocalc-entry.sh"), "utf8"), /subdomainDeploy, which POSTs the Worker's \/subdomain with\n *# enabled = workers_dev and previews_enabled = preview_urls, both false/);
});

// ---- the entry's policy constants: ONE definition, web/cocalc-entry-worker/entry-policy.mjs (a core module), which
// entry-config.mjs re-exports holding no copy; the PROD guard, the build's selector and the bay-URL check all read it;
// and nothing from the environment, a variable or an argument can reach it
test("entry-policy.mjs: the one definition of the entry's policy constants, re-exported by entry-config.mjs (the same objects), read by the guard, the build and the Worker; it reads no environment", async () => {
  const policy = await import("../../cocalc-entry-worker/entry-policy.mjs");
  const config = await import("./entry-config.mjs");
  const worker = await import("../../cocalc-entry-worker/worker.mjs");
  for (const k of ["PROD_CONNECT_PATTERNS", "BAY_URL_RE", "bayUrlOk", "entryVariant", "connectProblems"]) assert.ok(policy[k] !== undefined && config[k] === policy[k], `entry-config.mjs's ${k} is entry-policy.mjs's own`);
  for (const k of ["BAY_URL_RE", "bayUrlOk"]) assert.ok(worker[k] === policy[k], `worker.mjs's ${k} is entry-policy.mjs's own`);
  const text = (f) => readFileSync(join(repo, f), "utf8");
  const code = (f) => text(f).replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  // (no copy anywhere: each constant defined in entry-policy.mjs only)
  for (const f of ["web/cloud/deploy/entry-config.mjs", "web/cocalc-entry-worker/worker.mjs", "web/cocalc-entry.mts", "web/cocalc-entry-worker/test-worker.mjs", "web/test-cocalc-entry.mjs"]) {
    assert.doesNotMatch(code(f), /\b(?:const|let|var|function)\s+(?:PROD_CONNECT_PATTERNS|BAY_URL_RE|bayUrlOk|entryVariant|connectProblems)\b/, `${f} defines its own copy`);
    assert.doesNotMatch(code(f), /\*\.cocalc\.ai wss/, `${f} spells the PROD set`);
  }
  // (the guard, the build's selector and the bay-URL check read it)
  assert.match(code("web/cocalc-entry.mts"), /import \{ PROD_CONNECT_PATTERNS, entryVariant \} from "\.\/cocalc-entry-worker\/entry-policy\.mjs";/);
  assert.match(code("web/cloud/deploy/entry-config.mjs"), /from "\.\.\/\.\.\/cocalc-entry-worker\/entry-policy\.mjs";/);
  // (it reads nothing: no import, no process, environment, arguments, Deno, global or dynamic code)
  const src = code("web/cocalc-entry-worker/entry-policy.mjs");
  assert.doesNotMatch(src, /\bimport\b|\brequire\s*\(|\bprocess\b|\bDeno\b|\bBun\b|\bglobalThis\b|(?<!')\bself\b(?!')|\bwindow\b|\benv\b|\bargv\b|\barguments\b|\beval\b|\bFunction\s*\(|\bfetch\b/, "entry-policy.mjs reads from outside itself");
  assert.equal(policy.PROD_CONNECT_PATTERNS.join(" "), "'self' https://*.cocalc.ai wss://*.cocalc.ai");
  assert.ok(Object.isFrozen(policy.PROD_CONNECT_PATTERNS));
});
