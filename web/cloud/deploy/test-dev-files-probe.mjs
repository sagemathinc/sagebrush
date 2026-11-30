// ci: web-sync.11 order=46
// The DEV files probe (dev-files-probe.mjs) against the sync server and the files Worker in Miniflare, bound as DEV's
// are: SYNC_ACCOUNTS "none", the synthetic account in SYNC_TEST_ACCOUNTS.  It passes when the two Workers share
// SYNC_URL_KEY (twice: the second run finds its file already there); it fails, naming the key, when the files Worker's
// key differs; it fails at sign-in with a wrong token, and never prints the token; and it signs out after itself.
//   node web/cloud/deploy/test-dev-files-probe.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { buildEntry, migrate } from "../sync/test-harness.mjs";
import { filesProbe, PROBE_ACCOUNT, DEV_FILES } from "./dev-files-probe.mjs";
import { filesOrigin } from "../../content-domains.mts";
import { readFileSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) (failures++, console.log("FAIL", what)); };

const TOKEN = "dev-token-" + "f".repeat(20);
const script = buildEntry("test-entry.ts");
const base = { modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"] };
const shareBindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: TOKEN, COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key" };
const limits = { SYNC_PREAUTH: { namespace_id: "4601", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "84601", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "94601", simple: { limit: 1000000, period: 60 } }, SYNC_FILES_LIMIT: { namespace_id: "4602", simple: { limit: 100000, period: 60 } } };
const SITE = "https://dev.test", FILES = "https://files.test";
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    {
      ...base,
      name: "dev",
      r2Buckets: { SHARE_BUCKET: "share-bucket" },
      bindings: { ...shareBindings, SYNC_ACCOUNTS: "none", SYNC_TEST_ACCOUNTS: PROBE_ACCOUNT, SYNC_URL_KEY: "url-key", FILES_ORIGIN: FILES, SYNC_SITE_ORIGIN: SITE },
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
      routes: ["dev.test/*", "files.test/*"],
      outboundService: () => new Response("not found", { status: 404 }),
      ratelimits: limits,
    },
    // a files Worker whose key isn't the site's, on the same bucket
    { ...base, name: "files-otherkey", r2Buckets: { SHARE_BUCKET: "share-bucket" }, bindings: { SYNC_URL_KEY: "another-url-key" }, routes: ["otherfiles.test/*"], ratelimits: { SYNC_FILES_LIMIT: { namespace_id: "4603", simple: { limit: 100000, period: 60 } } } },
  ],
}));
await migrate(await mf.getD1Database("SHARE_DB", "dev"));
const fetchImpl = (u, init) => dispatch(mf, String(u), init);
// (the same probe, but the files origin's requests go to the Worker with the other key)
const otherKey = (u, init) => dispatch(mf, String(u).replace(FILES + "/", "https://otherfiles.test/"), init);
const run = (o = {}) => filesProbe({ origin: SITE, filesOrigin: FILES, token: TOKEN, fetchImpl, ...o });

try {
  let r = await run();
  ok(r.ok && r.steps.map((s) => s.step).join(",") === "sign in,enable,upload,signed URL,files Worker,headers", "the keys match: PASS, every step: " + JSON.stringify(r));
  ok(/201/.test(r.steps[2].detail), "the first run stores the file (201): " + r.steps[2].detail);
  r = await run();
  ok(r.ok && /^200/.test(r.steps[2].detail), "a second run: PASS, the file already there (200): " + JSON.stringify(r.steps[2]));
  r = await run({ fetchImpl: otherKey });
  ok(!r.ok && /SYNC_URL_KEY differ/.test(r.reason) && r.steps.at(-1).step === "files Worker", "the files Worker's key differs: FAIL, naming the key: " + r.reason);
  r = await run({ token: "wrong-token" });
  ok(!r.ok && r.steps.length === 1 && r.steps[0].step === "sign in" && /403/.test(r.reason), "a wrong token: FAIL at sign-in: " + JSON.stringify(r));
  r = await run({ token: "" });
  ok(!r.ok && r.steps.length === 0 && /no DEV_AUTH_TOKEN/.test(r.reason), "no token: FAIL before any request");
  r = await run({ account: "11111111-1111-4111-8111-111111111111" });
  ok(!r.ok && r.steps.at(-1).step === "enable", "an account on neither list: FAIL at enable (SYNC_ACCOUNTS none admits nobody else): " + r.reason);
  r = await run({ filesOrigin: "https://elsewhere.test" });
  ok(!r.ok && /isn't on https:\/\/elsewhere.test/.test(r.reason), "a signed URL on another origin than expected: FAIL: " + r.reason);
  // (it signs out after itself: the session it made no longer reads the account's status)
  let seen = null;
  const spy = async (u, init) => {
    const res = await fetchImpl(u, init);
    if (String(u).endsWith("/auth/dev")) seen = res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
    return res;
  };
  ok((await run({ fetchImpl: spy })).ok && !!seen, "(a run with its session seen)");
  const after = await fetchImpl(SITE + "/api/share/me", { headers: { cookie: seen } });
  ok(after.status === 401, "the probe's session is signed out after its run: " + after.status);
} finally {
  await mf.dispose();
}

// the command line: no token, refused before any request, and the token never printed
const cli = (env) => spawnSync(process.execPath, [join(here, "dev-files-probe.mjs")], { encoding: "utf8", env: { PATH: process.env.PATH, PROBE_ORIGIN: "https://127.0.0.1:9", PROBE_FILES_ORIGIN: "https://127.0.0.1:9", ...env } });
let c = cli({});
ok(c.status === 1 && /FILES PROBE FAILED: no DEV_AUTH_TOKEN/.test(c.stdout), "the CLI without DEV_AUTH_TOKEN: exit 1: " + c.stdout + c.stderr);
const SECRET = "s3cr3t-" + "9".repeat(30);
c = cli({ DEV_AUTH_TOKEN: SECRET });
ok(c.status === 1 && /FILES PROBE FAILED/.test(c.stdout) && !(c.stdout + c.stderr).includes(SECRET), "the CLI with a token and no site: exit 1, the token in no output");

// the probe's DEV constants agree with DEV's configuration
ok(DEV_FILES === filesOrigin("dev"), `DEV_FILES is filesOrigin("dev"): ${DEV_FILES}`);
ok(new RegExp(`SYNC_TEST_ACCOUNTS: bindings\\.text\\("${PROBE_ACCOUNT}[,"]`).test(readFileSync(join(here, "../site/cloudflare.config.ts"), "utf8")), "the probe's account is DEV's first synthetic test account");

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
