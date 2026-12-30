// ci: web-sync.12 order=10 runner=bun
// Production has none of the DEV databaseSize probe, and connected computers' DEV-only parts (plan-sync-dev-dbsize-probe
// r3 §2): the production entry's (src/prod.ts) import graph and bundle hold
// neither the probe's module nor its class (they do hold sync's document and
// account classes since PROD sync, Nov 1); the dev entry's hold all of them
// (the control); and in web/cloud/site/cloudflare.config.ts every mention of the
// probe's binding, export and version binding is inside a `dev` branch.
// (The byte-identical production build is the PR's separate evidence, from
// the deploy script's BUILD_ONLY builds of main and of the PR.)
//
//   bun web/cloud/site/test-no-probe-in-prod.mjs     (after the site build: src/build-id.ts exists)
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

async function graph(entry) {
  const outdir = mkdtempSync(join(tmpdir(), "no-probe-"));
  const r = await Bun.build({ entrypoints: [join(here, "src", entry)], outdir, target: "browser", format: "esm", external: ["cloudflare:workers"], metafile: true });
  if (!r.success) throw new Error(`bun build ${entry}: ${r.logs.map(String).join("\n")}`);
  const inputs = Object.keys(r.metafile.inputs).map((p) => relative(root, join(process.cwd(), p)));
  const text = readdirSync(outdir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(outdir, f), "utf8")).join("\n");
  return { inputs, text };
}
const prod = await graph("prod.ts");
const dev = await graph("dev.ts");
const reached = (g, f) => g.inputs.some((p) => p.endsWith(f));
for (const f of ["web/cloud/sync/dev-probe.ts", "web/cloud/sync/size-fixture.mts", "web/cloud/sync/dev-delete-probe.ts"]) {
  ok(!reached(prod, f), `production's import graph doesn't reach ${f}`);
}
ok(reached(dev, "web/cloud/sync/dev-delete-probe.ts"), "(control) the dev entry's graph reaches dev-delete-probe.ts");
ok(reached(dev, "web/cloud/sync/dev-probe.ts") && reached(dev, "web/cloud/sync/doc.ts"), "(control) the dev entry's graph reaches dev-probe.ts and doc.ts");
ok(reached(prod, "web/cloud/sync/doc.ts") && reached(prod, "web/cloud/sync/account.ts"), "production's graph reaches sync's doc.ts and account.ts (PROD sync)");
for (const s of ["size-probe", "SyncDocProbe", "probeRun", "delete-probe"]) {
  ok(!prod.text.includes(s), `production's bundle has no ${JSON.stringify(s)}`);
  ok(dev.text.includes(s), `(control) the dev bundle has ${JSON.stringify(s)}`);
}

// the config: the probe's names only inside the dev branches of the env and the exports
const cfg = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
const expDev = cfg.indexOf("...(dev ? { SyncDocProbe:"), expEnd = cfg.indexOf("\n", expDev);
ok(envDev > 0 && envEnd > envDev && expDev > 0 && expEnd > expDev, "the config's two dev branches are where this test expects them");
// (the delete probe: DEV's bucket is the one it names, and none of the probes' files names another site or bucket)
ok(cfg.slice(envDev, envEnd).includes('CLOUD_BUCKET: bindings.r2({ name: "sagebrush-cloud-dev" })'), "DEV's CLOUD_BUCKET is sagebrush-cloud-dev");
for (const f of ["dev-delete-probe.ts", "dev-delete-probe.mjs", "dev-volume-check.mjs", "dev-trial-session.mjs", "dev-delete-trial.mjs"]) {
  const t = readFileSync(join(here, "../sync", f), "utf8").replace(/\\/g, "");
  ok(t.includes("dev.sagebrush.space") && !/(?<!dev\.)sagebrush\.space|sagebrush-cloud(?!-dev)/.test(t), `${f} names DEV's site and bucket only`);
}
for (const name of ["SYNC_DOC_PROBE", "SyncDocProbe", "CF_VERSION_METADATA"]) {
  const at = [...cfg.matchAll(new RegExp(name, "g"))].map((m) => m.index);
  const inside = (i) => (i > envDev && i < envEnd) || (i > expDev && i < expEnd);
  ok(at.length > 0 && at.every(inside), `the config names ${name} only inside a dev branch (${at.length} mention(s))`);
}

// the fund ledger's DEV ops route (web/cloud/fund/dev-admin.ts) and the ledger itself: DEV only.  Production's import graph
// and bundle hold neither; the dev entry's reach the route (the control); and every mention of their bindings, key
// and class in the config is inside the dev env branch (none until DEV's fund database exists)
for (const f of ["web/cloud/fund/dev-admin.ts", "web/cloud/fund/ledger.ts"]) ok(!reached(prod, f), `production's import graph doesn't reach ${f}`);
ok(reached(dev, "web/cloud/fund/dev-admin.ts"), "(control) the dev entry's graph reaches web/cloud/fund/dev-admin.ts");
for (const s of ["/api/fund-dev/admin/", "x-fund-signature", "fund_admin_audit"]) {
  ok(!prod.text.includes(s), `production's bundle has no ${JSON.stringify(s)}`);
  ok(dev.text.includes(s), `(control) the dev bundle has ${JSON.stringify(s)}`);
}
for (const name of ["FUND_DB", "FUND_LEDGER", "FUND_ADMIN_KEY", "FundLedger"]) {
  const at = [...cfg.matchAll(new RegExp(name, "g"))].map((m) => m.index);
  ok(at.every((i) => i > envDev && i < envEnd), `the config names ${name} only inside the dev env branch (${at.length} mention(s))`);
}

// connected computers (web/cloud/remote) and the host relay (web/cloud/hostrelay; its own rows are
// test-host-relay-accounts.mjs's) on both sites, each with its own: both entries reach the relay's and the
// account's modules and their bundles have both classes; the config exports both classes on both modes, and binds the
// objects, the per-IP limit and the allow-list once in each env branch, production's objects on its
// own Worker and its limit in its own namespace.  DEV's own parts (the derive mode, the synthetic account) stay in the
// dev env branch
for (const f of ["web/cloud/remote/relay.ts", "web/cloud/remote/account.ts", "web/cloud/hostrelay/relay.ts"]) {
  ok(reached(prod, f), `production's import graph reaches ${f}`);
  ok(reached(dev, f), `the dev entry's graph reaches ${f}`);
}
for (const s of ["class RemoteRelay", "class RemoteAccount", "class HostRelay"]) {
  ok(prod.text.includes(s), `production's bundle has ${JSON.stringify(s)}`);
  ok(dev.text.includes(s), `the dev bundle has ${JSON.stringify(s)}`);
}
// (My files' cloud volumes on both sites, each with its own bucket and objects)
ok(reached(prod, "web/cloud/sync/cloud-route.ts") && reached(prod, "web/cloud/sync/volume.ts") && prod.text.includes("SyncVolume"), "production's import graph reaches the cloud volumes' routes and object");
ok(!cfg.includes("...(dev ? { RemoteRelay:"), "the config exports the remotes' classes on both modes, not only on dev");
for (const c of ["SyncVolume", "RemoteRelay", "RemoteAccount", "HostRelay"]) ok(cfg.includes(`        ${c}: exports.durableObject({ storage: "sqlite" }),`), `the config exports ${c} with SQLite storage`);
const prodEnv = envEnd, prodEnd = cfg.indexOf("\n            }),", prodEnv);
ok(prodEnd > prodEnv, "the config's production env branch is where this test expects it");
const count1 = (name, a, b) => [...cfg.matchAll(new RegExp(`\\b${name}: bindings\\.`, "g"))].filter((m) => m.index > a && m.index < b).length;
for (const name of ["CLOUD_BUCKET", "SYNC_VOLUME", "CLOUD_VOLUMES", "REMOTE_RELAY", "REMOTE_ACCOUNT", "REMOTE_PREAUTH", "REMOTE_ACCOUNTS", "HOST_RELAY", "HOST_RELAY_PREAUTH", "HOST_RELAY_REG", "HOST_RELAY_ACCOUNTS"]) {
  ok(count1(name, envDev, envEnd) === 1 && count1(name, prodEnv, prodEnd) === 1, `the config binds ${name} once in each env branch`);
}
const prodPart = cfg.slice(prodEnv, prodEnd);
ok(/REMOTE_RELAY: bindings\.durableObject\(\{ worker: "sagebrush-site", exportName: "RemoteRelay" \}\)/.test(prodPart)
  && /REMOTE_ACCOUNT: bindings\.durableObject\(\{ worker: "sagebrush-site", exportName: "RemoteAccount" \}\)/.test(prodPart),
  "production's remotes objects are on its own Worker");
ok(/REMOTE_PREAUTH: bindings\.rateLimit\(\{ namespace: "42\d\d"/.test(prodPart) && !prodPart.includes('"4106"'), "production's per-IP limit is in a namespace of its own (42xx), not DEV's");
ok(!prodPart.includes("sagebrush-site-dev") && !prodPart.includes("sagebrush-cloud-dev"), "production's branch names no DEV Worker and no DEV bucket");
// (production's per-IP limit is DEV's, 60 a minute: the same `simple` in both branches)
const preauthSimple = (part) => (/REMOTE_PREAUTH: bindings\.rateLimit\(\{ namespace: "\d+", (simple: \{[^}]*\})/.exec(part) || [])[1];
ok(preauthSimple(prodPart) !== undefined && preauthSimple(prodPart) === preauthSimple(cfg.slice(envDev, envEnd)) && preauthSimple(prodPart) === "simple: { limit: 60, period: 60 }", `production's REMOTE_PREAUTH limit is DEV's, 60 a minute (${preauthSimple(prodPart)})`);
// (the namespaces' distinctness across the site, files and support Workers: scripts/deploy/test-deploy.mjs, which
// reads all three configs from the cloud checkout)
for (const name of ["REMOTE_CHAL_DERIVE", "session-hkdf-v1", "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5"]) {
  const at = [...cfg.matchAll(new RegExp(name, "g"))].map((m) => m.index);
  ok(at.length > 0 && at.every((i) => i > envDev && i < envEnd), `the config names ${name} only inside the dev env branch (${at.length} mention(s))`);
}
// (a secret nothing reads any more, still declared on DEV: never in production)
{
  const at = [...cfg.matchAll(/\bGRANT_TAG_KEY\b/g)].map((m) => m.index);
  ok(at.length === 1 && at[0] > envDev && at[0] < envEnd, `the config names GRANT_TAG_KEY only inside a dev branch (${at.length} mention(s))`);
}
// ("Sign out everywhere…", and encrypted sync with its command-line devices: on DEV only, until production's yes)
for (const name of ["SIGN_OUT_EVERYWHERE", "SYNC_E2E", "CLOUD_CLI", "CLOUD_CLI_JOIN", "CLOUD_DEVICE_IP", "CLOUD_DEVICE_FAIL"]) {
  const at = [...cfg.matchAll(new RegExp(`\\b${name}\\b`, "g"))].map((m) => m.index);
  ok(at.length > 0 && at.every((i) => i > envDev && i < envEnd), `the config names ${name} only inside a dev branch (${at.length} mention(s))`);
}
// (the files stored for a closed account deleted with it: approved for DEV only, so once, there, and nowhere in production's part)
{
  const at = [...cfg.matchAll(/CLOUD_DELETES/g)].map((m) => m.index);
  ok(at.length === 1 && at[0] > envDev && at[0] < envEnd && /\n {14}CLOUD_DELETES: bindings\.text\("1"\),\n/.test(cfg), `the config names CLOUD_DELETES once, inside the dev env branch (${at.length} mention(s))`);
}
// (the notebook page's own sync, after an account's plan stops including it: a clock would delete the data where this is
// "1", web/sync/env.ts lapsedDeletes. On nowhere until the owner's yes, and said so by a written "0", in every branch)
for (const [file, n] of [["web/cloud/site/cloudflare.config.ts", 2], ["web/site/cloudflare.config.ts", 1]]) {
  const text = readFileSync(join(root, file), "utf8"), all = text.match(/SYNC_LAPSED_DELETES/g)?.length ?? 0, off = text.match(/\n {14}SYNC_LAPSED_DELETES: bindings\.text\("0"\),\n/g)?.length ?? 0;
  ok(all === n && off === n, `${file} has SYNC_LAPSED_DELETES ${n} time(s), each the text "0" (${all}, ${off})`);
}
// (the sweep of cloud volumes nothing was ever saved to: on nowhere, until the owner's yes)
// (its name nowhere at all, a comment included: however it would be written, quoted or not)
ok(!cfg.includes("CLOUD_SWEEP"), "the config names CLOUD_SWEEP nowhere");
// (and web/site/cloudflare.config.ts, the older copy of the site, names the same DEV Worker: its sync server hasn't the
// refusal for accounts without keys, so encrypted sync is never switched on from there)
{
  const older = readFileSync(join(root, "web/site/cloudflare.config.ts"), "utf8");
  ok(older.includes('"sagebrush-site-dev"') && !/\b(SYNC_E2E|CLOUD_CLI\w*)\b/.test(older), "the older site config never names encrypted sync's switch or the command-line devices'");
}
// the challenge key: DEV derives its own (above); production's is a secret of its own, bound once, in its branch only
const keyAt = [...cfg.matchAll(/\bREMOTE_CHAL_KEY\b/g)].map((m) => m.index);
ok(keyAt.length === 1 && keyAt[0] > envEnd && keyAt[0] < cfg.indexOf("\n            }),", envEnd) && /REMOTE_CHAL_KEY: bindings\.secret\(\)/.test(cfg), "the config binds REMOTE_CHAL_KEY once, as a secret, in production's branch only");
// the tests' plan seam (web/cloud/share/server.ts setPlanSeam): only a test entry installs it.  Neither site entry's import graph
// reaches a test entry or the seam they install (test-plans.ts), neither bundle holds that seam's table (test_plans) or a call that
// installs one, and in the whole tree only share/server.ts and test entries (test-*entry.ts) name its setter
for (const [name, g] of [["production", prod], ["the dev entry", dev]]) {
  ok(!g.inputs.some((p) => /(^|\/)test-[\w-]*entry\.ts$/.test(p)) && !reached(g, "web/cloud/share/test-plans.ts"), `${name}'s import graph reaches no test entry, nor test-plans.ts`);
  ok(!g.text.includes("test_plans") && !/\bsetPlanSeam\(/.test(g.text.replace(/function setPlanSeam\(/g, "")), `${name}'s bundle has no plan seam installed (no test_plans, no setPlanSeam call)`);
}
ok(reached(prod, "web/cloud/share/server.ts") && reached(prod, "web/cloud/sync/account.ts"), "(control) production's graph reaches the seam's two callers, share/server.ts and sync/account.ts");
{
  const { execFileSync } = await import("node:child_process");
  const named = execFileSync("git", ["grep", "--untracked", "-l", "setPlanSeam", "--", "."], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const allowed = (f) => f === "web/cloud/share/server.ts" || f === "web/cloud/site/test-no-probe-in-prod.mjs" || /(^|\/)test-[\w-]*entry\.ts$/.test(f);
  ok(named.includes("web/cloud/share/server.ts") && named.some((f) => /test-[\w-]*entry\.ts$/.test(f)), `(control) the setter is named in share/server.ts and in a test entry: ${named.join(", ")}`);
  ok(named.every(allowed), `only share/server.ts and test entries name setPlanSeam: ${named.filter((f) => !allowed(f)).join(", ") || "none else"}`);
  // (and in share/server.ts only its definition: nothing there calls it)
  const own = readFileSync(join(root, "web/cloud/share/server.ts"), "utf8");
  ok([...own.matchAll(/\bsetPlanSeam\b/g)].length === 1 && own.includes("export function setPlanSeam("), "share/server.ts names setPlanSeam once, its definition");
}
// the LTI tool's admin (web/cloud/site/src/admin/lti.ts, over the LTI_ADMIN service binding to its LtiAdmin entrypoint):
// production binds none; DEV binds it only once the tool is deployed, and only inside its env branch
{
  const at = [...cfg.matchAll(/\bLTI_ADMIN\b/g)].map((m) => m.index);
  ok(at.every((i) => i > envDev && i < envEnd), `the config names LTI_ADMIN only inside the dev env branch, if at all (${at.length} mention(s))`);
  ok(prod.text.includes("/admin/lti") && dev.text.includes("/admin/lti"), "(control) both bundles have the admin page's LTI section (inert unless bound)");
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
