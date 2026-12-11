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
import { ENTRY_CONFIG, PROD_BAY_URL, connectProblems, devBayProblem, entryTarget, parseJsonc } from "./entry-config.mjs";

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
  *:*/workers/domains/records?*) ans 200 '{"success":true,"result":[]}' ;;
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
function tree(config = filled) {
  const root = mkdtempSync(join(tmpdir(), "cocalc-entry-"));
  for (const f of ["web/cloud/deploy/cocalc-entry.sh", "web/cloud/deploy/entry-config.mjs", "web/cloud/deploy/scan-log.mjs"]) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    cpSync(join(repo, f), join(root, f));
  }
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
  writeFileSync(join(root, "web/dist-cocalc/_headers"), appHeaders(WIDE));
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
test("entry-config.mjs: prod's SB_BAY_URL exactly the reviewed constant, none in env.dev; no SB_PROXY_SECRET key anywhere", () => {
  assert.equal(PROD_BAY, PROD_BAY_URL);
  assert.equal(PROD_BAY_URL, "https://cocalc.ai");
  assert.deepEqual(parseJsonc(realConfig).env.dev.vars, {}, "env.dev holds no vars: dev's bay is the repository variable");
  const prodVars = `"vars": { "SB_BAY_URL": "${PROD_BAY}" }`;
  assert.ok(filled.includes(prodVars));
  assert.ok(filled.includes('"vars": {},'));
  const devVars = (v) => filled.replace('"vars": {},', `"vars": ${v},`);
  for (const [what, cfg, target, re] of [
    ["no SB_BAY_URL at the top", filled.replace(`${prodVars},`, ""), "prod", /prod vars' SB_BAY_URL is null, not the reviewed https:\/\/cocalc\.ai/],
    ["another prod bay", filled.replace(prodVars, '"vars": { "SB_BAY_URL": "https://bay.example" }'), "prod", /not the reviewed/],
    ["…seen from dev too", filled.replace(prodVars, '"vars": { "SB_BAY_URL": "https://bay.example" }'), "dev", /not the reviewed/],
    ["a trailing slash", filled.replace(prodVars, '"vars": { "SB_BAY_URL": "https://cocalc.ai/" }'), "prod", /not the reviewed/],
    ["an SB_BAY_URL in env.dev", devVars('{ "SB_BAY_URL": "https://bay.example" }'), "dev", /env\.dev names an SB_BAY_URL: dev's comes only from the repository variable SB_DEV_BAY_URL/],
    ["…seen from prod too", devVars('{ "SB_BAY_URL": "https://bay.example" }'), "prod", /env\.dev names an SB_BAY_URL/],
    ["SB_PROXY_SECRET as a var", devVars('{ "SB_PROXY_SECRET": "x" }'), "prod", /SB_PROXY_SECRET is a Worker secret/],
    ["SB_PROXY_SECRET anywhere", filled.replace('"workers_dev": false,', '"workers_dev": false, "x": { "SB_PROXY_SECRET": "" },'), "dev", /SB_PROXY_SECRET is a Worker secret/],
  ]) assert.throws(() => entryTarget(cfg, target), re, what);
});
test("entry-config.mjs: dev's bay, the repository variable SB_DEV_BAY_URL: set, an https origin, not prod's", () => {
  assert.equal(devBayProblem(DEV_BAY), null);
  for (const [v, re] of [["", /SB_DEV_BAY_URL is empty/], ["http://bay.example", /not an https origin/], ["https://bay.example/api", /not an https origin/], ["https://bay.example/", /not an https origin/],
    ["https://bay.example:8443", /not an https origin/], ["https://bay.example?x=1", /not an https origin/], [PROD_BAY_URL, /prod's bay/]]) {
    const why = devBayProblem(v) ?? "";
    assert.match(why, re, v);
    assert.match(why, /set the repository variable SB_DEV_BAY_URL .*the owner's step/, v);
  }
});
test("dev preflight and deploy: SB_DEV_BAY_URL refused before any call, named as the owner's step; the deploy passes it to wrangler", () => {
  const root = tree();
  try {
    for (const step of ["preflight", "deploy"]) {
      for (const v of ["", "http://bay.example", "https://bay.example/x", PROD_BAY_URL]) {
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
test("deploy: the built app page's connect-src, wide, refused for PROD before anything is uploaded (dev: allowed, the interim)", () => {
  // (the check itself)
  assert.deepEqual(connectProblems(appHeaders(WIDE), "dev"), []);
  const [why] = connectProblems(appHeaders(WIDE), "prod");
  assert.match(why, /the app page's CSP must be narrowed to 'self' plus the fixed host pattern before PROD: its connect-src has /);
  for (const src of ["data:", "blob:", "https:", "http:", "ws://127.0.0.1:*", "wss://*.proxy.runpod.net", "wss:"]) assert.ok(why.includes(src), src);
  for (const bad of ["'self' https:", "'self' wss:", "'self' ws:", "'self' http:", "'self' data:", "'self' blob:", "'self' wss://*.hosts.example", "'self' https://*", "'self' *"]) assert.equal(connectProblems(appHeaders(bad), "prod").length, 1, bad);
  assert.deepEqual(connectProblems(appHeaders("'self'"), "prod"), []);
  assert.deepEqual(connectProblems(appHeaders("'self' wss://h1.hosts.example https://h1.hosts.example"), "prod"), [], "exact origins");
  assert.deepEqual(connectProblems(appHeaders("'self' wss://*.hosts.example"), "prod", ["wss://*.hosts.example"]), [], "the fixed host pattern, once named");
  assert.match(connectProblems("/\n  X-Frame-Options: DENY\n", "prod")[0], /0 policies for the app page/);
  // (the deploy step: prod refused with the reason before wrangler; dev and a narrowed prod deployed)
  const root = tree();
  try {
    const prod = run(root, "deploy", "prod", "ok");
    assert.equal(prod.status, 1, prod.out);
    assert.match(prod.out, /::error::the app page's CSP must be narrowed to 'self' plus the fixed host pattern before PROD/);
    assert.doesNotMatch(prod.out, /^wrangler /m, "wrangler ran");
    assert.equal(run(root, "deploy", "dev", "ok").status, 0);
    writeFileSync(join(root, "web/dist-cocalc/_headers"), appHeaders("'self' wss://h1.hosts.example"));
    const narrow = run(root, "deploy", "prod", "ok");
    assert.equal(narrow.status, 0, narrow.out);
    assert.match(narrow.out, /^wrangler deploy --env= --message /m);
  } finally { rmSync(root, { recursive: true, force: true }); }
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
