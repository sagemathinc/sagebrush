// ci: web-sync.11 order=51
// The per-project entry Worker's deploy steps (cocalc-entry.sh, entry-config.mjs; cloud-entry.yml, Dec 11 2026): the
// targets read from wrangler.jsonc (and the repository's own file refused while its zone ids are placeholders), and the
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
import { ENTRY_CONFIG, entryTarget, parseJsonc } from "./entry-config.mjs";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const realConfig = readFileSync(join(repo, ENTRY_CONFIG), "utf8");
const DEV_ZONE = "d".repeat(32), COM_ZONE = "c".repeat(32), ACCOUNT = "a".repeat(32);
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
  assert.deepEqual(entryTarget(filled, "dev"), { worker: "sagebrush-cocalc-entry-dev", zoneId: DEV_ZONE, zone: "sagebrushusercontent.dev", pattern: "*.sagebrushusercontent.dev/*" });
  assert.deepEqual(entryTarget(filled, "prod"), { worker: "sagebrush-cocalc-entry", zoneId: COM_ZONE, zone: "sagebrushusercontent.com", pattern: "*.sagebrushusercontent.com/*" });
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
const FAKE_CURL = `#!/bin/bash
out=; hdr=; m=GET; url=; stdin=
printf '%s\\n' "$*" >> "$LOG.argv"
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; -D) hdr=$2; shift;; -X) m=$2; shift;; -H) [ "$2" = @- ] && stdin=1; shift;; -w|--max-time) shift;; -*) ;; *) url=$1;; esac; shift; done
if [ -n "$stdin" ]; then a=$(cat); [ "$a" = "Authorization: Bearer $CLOUDFLARE_API_TOKEN" ] && echo "$url" >> "$LOG.authed"; fi
ans() { printf '%s' "$2" > "$out"; [ -z "$hdr" ] || printf '%b' "$3" > "$hdr"; printf '%s' "$1"; }
case "$SCEN:$url" in
  noscript403:*/workers/scripts/*/settings) ans 403 '{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}' ;;
  noscript404:*/workers/scripts/*/settings) ans 404 '{"success":false,"errors":[{"code":10007,"message":"workers.api.error.script_not_found"}]}' ;;
  *:*/workers/scripts/*/settings) ans 200 '{"success":true,"result":{}}' ;;
  noroutes:*/workers/routes) ans 403 '{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}' ;;
  taken:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*","script":"someone-else"}]}' ;;
  *:*/workers/routes) ans 200 '{"success":true,"result":[{"pattern":"*.sagebrushusercontent.dev/*","script":"sagebrush-cocalc-entry-dev"}]}' ;;
  *:https://p-check.*) ans 404 'not found' 'HTTP/2 404\\r\\ncache-control: no-store\\r\\n' ;;
  oldpage:https://p-*) ans 200 '<!doctype html><head>' 'HTTP/2 200\\r\\nx-frame-options: DENY\\r\\n' ;;
  *:https://p-*) if [ "$m" = POST ]; then ans 405 'method not allowed' 'HTTP/2 405\\r\\n'; else ans 200 '<head>
<meta name="sagebrush-entry" content="cocalc">' 'HTTP/2 200\\r\\nX-Frame-Options: DENY\\r\\n'; fi ;;
  *) echo "fake curl: unexpected $url" >&2; exit 7 ;;
esac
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
  return root;
}
function run(root, step, target, scen, env = {}) {
  const r = spawnSync("bash", ["web/cloud/deploy/cocalc-entry.sh", step, target], {
    cwd: root, encoding: "utf8", input: "",
    env: { PATH: `${join(root, "bin")}:${process.env.PATH}`, HOME: root, LOG: join(root, "curl"), SCEN: scen, CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, SMOKE_ROUNDS: "1", SMOKE_PAUSE: "0", ...env },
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
