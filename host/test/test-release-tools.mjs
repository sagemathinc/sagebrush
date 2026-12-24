// Making a release (host/build.ts, host/release/): the keys a build embeds (a release build refuses unset keys and the
// prototype's key), the release's install.sh (the production keys filled in, the same refusals), the unsigned manifest,
// and the signer (release/sign.sh, OpenSSL and jq only): it recomputes each executable's sha256 and size before
// signing, renews a manifest's validity, signs a key statement with the recovery key, and refuses a key file others
// can read. What it signs, the host accepts.
//   bun host/test/test-release-tools.mjs
// ci: checks.1 order=72 runner=bun
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildKeys } from "../build.ts";
import { installScript } from "../release/install-sh.ts";
import { checkNewer, unsignedManifest } from "../release/manifest.ts";
import { PROTOTYPE_KEY, releaseKeysProblem } from "../src/release/key.ts";
import { KEYS_FORMAT, verifyKeyStatement, verifyManifest } from "../src/release/upgrade.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("release-tools");
const keyOf = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { pem: privateKey.export({ type: "pkcs8", format: "pem" }), raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") }; };
const A = keyOf(), R = keyOf();
const throws = (f) => { try { f(); return ""; } catch (e) { return String(e?.message ?? e); } };

// ---- the keys a build embeds
ok(/aren't set/.test(throws(() => buildKeys(undefined, { active: "", recovery: "" }))), "a release build refuses while the production keys are unset");
ok(/prototype/.test(throws(() => buildKeys(undefined, { active: PROTOTYPE_KEY, recovery: R.raw }))) && /prototype/.test(throws(() => buildKeys(undefined, { active: A.raw, recovery: PROTOTYPE_KEY }))), "a release build refuses the prototype's key, as active or as recovery");
ok(/different/.test(throws(() => buildKeys(undefined, { active: A.raw, recovery: A.raw }))), "the active and recovery keys must differ");
ok(/isn.t an Ed25519/.test(releaseKeysProblem({ active: "nope", recovery: R.raw })), "a key that isn't one: refused");
const k = buildKeys(undefined, { active: A.raw, recovery: R.raw });
ok(k.active === A.raw && k.recovery === R.raw, "production keys that are set and aren't the prototype's: embedded");
ok(buildKeys({ active: A.raw, recovery: "" }).active === A.raw, "a test or developer build may pass its own keys");
ok(/--keys/.test(throws(() => buildKeys({ active: "x", recovery: "" }))), "…but they must be keys");

// ---- the release's install.sh
const src = readFileSync(new URL("../install.sh", import.meta.url), "utf8");
const filled = installScript({ active: A.raw, recovery: R.raw }, src);
ok(filled.includes(`\nACTIVE_KEY="${A.raw}"\n`) && filled.includes(`\nRECOVERY_KEY="${R.raw}"\n`), "the release's install.sh has the production keys filled in");
ok(/prototype/.test(throws(() => installScript({ active: PROTOTYPE_KEY, recovery: R.raw }, src))) && /aren't set/.test(throws(() => installScript({ active: "", recovery: "" }, src))), "…and is refused for the prototype's key, or unset keys");

// ---- the unsigned manifest, and the signer
const dir = tempHome("sbsign-");
writeFileSync(join(dir, "sagebrush-host-linux-x64"), "a release executable\n");
writeFileSync(join(dir, "sagebrush-host-darwin-arm64"), "another one\n");
const m = unsignedManifest({ version: "0.1.4", channel: "stable", validDays: 45, files: { "linux-x64": join(dir, "sagebrush-host-linux-x64"), "darwin-arm64": join(dir, "sagebrush-host-darwin-arm64") } });
ok(m.channel === "stable" && m.version === "0.1.4" && Date.parse(m.valid_until) - Date.parse(m.created) === 45 * 86_400_000 && m.files["linux-x64"].size === 21, "the unsigned manifest: channel, version, a validity span, each file's sha256 and size", m);
ok(/release version/.test(throws(() => unsignedManifest({ version: "0.1.4-dev", channel: "dev", validDays: 1, files: {} }))) && /channel/.test(throws(() => unsignedManifest({ version: "0.1.4", channel: "beta", validDays: 1, files: {} }))) && /valid-days/.test(throws(() => unsignedManifest({ version: "0.1.4", channel: "dev", validDays: 500, files: {} }))), "no pre-release version, no other channel, at most 400 days");
const mfile = join(dir, "manifest.json");
writeFileSync(mfile, JSON.stringify(m, null, 1) + "\n");
const keyFile = join(dir, "active.pem");
writeFileSync(keyFile, A.pem, { mode: 0o600 });
const signer = new URL("../release/sign.sh", import.meta.url).pathname;
const sign = (args, key = keyFile, expect) => { const r = Bun.spawnSync(["sh", signer, ...args], { env: { PATH: process.env.PATH, SB_SIGN_KEY_FILE: key, ...(expect ? { SB_EXPECT_PUB: expect } : {}) }, stdout: "pipe", stderr: "pipe" }); return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() }; };
writeFileSync(join(dir, "install.sh"), filled);
let r = sign(["manifest", dir]);
const bytes = readFileSync(mfile), sig = readFileSync(join(dir, "manifest.sig"), "utf8");
const { verify } = await import("node:crypto");
const { publicKeyOf } = await import("../src/release/upgrade.ts");
ok(verify(null, Buffer.from(filled), publicKeyOf(A.raw), Buffer.from(readFileSync(join(dir, "install.sh.sig"), "utf8").trim(), "base64")) && readFileSync(join(dir, "install.sh.sha256"), "utf8").startsWith((await import("node:crypto")).createHash("sha256").update(filled).digest("hex")), "the release's install.sh is signed too, with its sha256 beside it, for checking by hand");
ok(r.code === 0 && verifyManifest(bytes, sig, A.raw, "0.1.3", { channel: "stable" }).ok, "sign.sh signs the manifest, and the host accepts it", r.out);
ok(!r.out.includes("PRIVATE") && !r.out.includes(A.pem.split("\n")[1]), "the signer never prints the key");

{
  // (the production keys themselves pass the release build's own check)
  const { PRODUCTION, releaseKeysProblem: problem } = await import("../src/release/key.ts");
  ok(problem(PRODUCTION) === null, "the production keys pass releaseKeysProblem (set, Ed25519, not the prototype's, distinct)", problem(PRODUCTION));
  // (a COMPILED build with an explicitly empty recovery key (a developer's --keys ACTIVE,) keeps it empty: it never
  //  falls back to PRODUCTION.recovery, so it trusts no key statement)
  const { mkdtempSync: mk, writeFileSync: wf } = await import("node:fs");
  const { tmpdir: td } = await import("node:os");
  const d = mk(join(td(), "sb-keys-")), entry = join(d, "entry.ts"), out = join(d, "out.js");
  wf(entry, `import { builtInKeys } from ${JSON.stringify(new URL("../src/release/key.ts", import.meta.url).pathname)};\nconsole.log(JSON.stringify(builtInKeys()));\n`);
  const build = (rec) => { const b = Bun.spawnSync(["bun", "build", entry, "--outfile", out, "--target", "bun", "--define", `SB_ACTIVE_KEY=${JSON.stringify(A.raw)}`, "--define", `SB_RECOVERY_KEY=${JSON.stringify(rec)}`], { stdout: "pipe", stderr: "pipe" }); if (b.exitCode) throw new Error(b.stderr.toString()); return JSON.parse(Bun.spawnSync(["bun", out], { stdout: "pipe" }).stdout.toString()); };
  const empty = build(""), both = build(R.raw);
  ok(empty.active === A.raw && empty.recovery === "" && empty.recovery !== PRODUCTION.recovery, "a compiled build given --keys ACTIVE, keeps an EMPTY recovery key (never the production one)", empty);
  ok(both.active === A.raw && both.recovery === R.raw, "a compiled build given both keys has exactly them", both);
}
{
  // (SB_EXPECT_PUB: the workflow passes key.ts's PRODUCTION active key; a key file whose public half differs is refused)
  const good = sign(["manifest", dir], keyFile, A.raw), bad = sign(["manifest", dir], keyFile, R.raw);
  ok(good.code === 0 && bad.code !== 0 && /isn't the expected key/.test(bad.out), "sign.sh with SB_EXPECT_PUB: the matching key signs, another key's file is refused (a mis-set secret fails the run)", { good: good.out, bad: bad.out });
  const { PRODUCTION } = await import("../src/release/key.ts");
  const keyTs = new URL("../src/release/key.ts", import.meta.url).pathname;
  const got = Bun.spawnSync(["sh", "-c", `sed -n 's/.*PRODUCTION = { active: "\\([A-Za-z0-9+/]\\{43\\}=\\)".*/\\1/p' "$1"`, "sh", keyTs], { stdout: "pipe" }).stdout.toString().trim();
  ok(got === PRODUCTION.active, "the release workflow's sed reads exactly key.ts's PRODUCTION active key", got);
}
writeFileSync(join(dir, "sagebrush-host-darwin-arm64"), "tampered!!!\n");
r = sign(["manifest", dir]);
ok(r.code !== 0 && /sha256 isn't the manifest's/.test(r.out), "an executable that isn't the manifest's (sha256): not signed", r.out);
writeFileSync(join(dir, "sagebrush-host-darwin-arm64"), "another one\n");
const before = JSON.parse(readFileSync(mfile, "utf8"));
writeFileSync(mfile, JSON.stringify({ ...before, valid_until: "2020-01-01T00:00:00Z", created: "2019-12-01T00:00:00Z" }, null, 1) + "\n");
ok(!verifyManifest(readFileSync(mfile), sig, A.raw, "0.1.3", { channel: "stable" }).ok, "(an expired manifest isn't accepted)");
r = sign(["manifest", dir, "--renew", "30"]);
const renewed = JSON.parse(readFileSync(mfile, "utf8"));
ok(r.code === 0 && Date.parse(renewed.valid_until) > Date.now() && renewed.version === "0.1.4" && verifyManifest(readFileSync(mfile), readFileSync(join(dir, "manifest.sig"), "utf8"), A.raw, "0.1.3", { channel: "stable" }).ok, "--renew: the same release, a new validity, signed again and accepted", r.out);
writeFileSync(mfile, JSON.stringify({ ...before, files: { "linux-x64": { ...before.files["linux-x64"], name: "../etc/passwd" } } }));
ok(sign(["manifest", dir]).code !== 0, "a file name that isn't plain: not signed");
chmodSync(keyFile, 0o644);
r = sign(["manifest", dir]);
ok(r.code !== 0 && /readable by others/.test(r.out), "a key file others can read: refused", r.out);
chmodSync(keyFile, 0o600);
ok(sign(["manifest", dir], join(dir, "none.pem")).code !== 0, "no key file: refused");

// ---- a key statement, signed by the recovery key
const rFile = join(dir, "recovery.pem");
writeFileSync(rFile, R.pem, { mode: 0o600 });
const kfile = join(dir, "keys.json");
writeFileSync(kfile, JSON.stringify({ format: KEYS_FORMAT, seq: 2, active: [A.raw], revoked: [] }) + "\n");
r = sign(["keys", kfile], rFile);
ok(r.code === 0 && verifyKeyStatement(readFileSync(kfile), readFileSync(join(dir, "keys.sig"), "utf8"), R.raw).ok, "sign.sh keys: a key statement signed by the recovery key, accepted by the host", r.out);
writeFileSync(kfile, JSON.stringify({ format: KEYS_FORMAT, seq: 0, active: [A.raw] }));
ok(sign(["keys", kfile], rFile).code !== 0, "a statement without a sequence number of at least 1: not signed");
// ---- release ordering: a release is made only over a published version it can see, and only a newer one
{
  let answer = { status: 404, body: "" };
  const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(answer.body, { status: answer.status }) });
  const U = `http://127.0.0.1:${srv.port}/dev`;
  const pub = (v, channel = "dev") => JSON.stringify({ format: "sagebrush-host-release", channel, version: v, created: "2026-12-01T00:00:00Z", valid_until: "2026-12-31T00:00:00Z", files: {} });
  const err = async (f) => { try { await f(); return ""; } catch (e) { return String(e?.message ?? e); } };
  ok(await checkNewer("0.1.2", U, "dev") === null, "nothing published yet (404): the first release may be made");
  answer = { status: 200, body: pub("0.1.1") };
  ok(await checkNewer("0.1.2", U, "dev") === "0.1.1", "a newer version than the published one: made");
  answer = { status: 200, body: pub("0.1.3") };
  ok(/isn't newer than 0\.1\.3/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "an older version than the published one: refused");
  answer = { status: 200, body: pub("0.1.2") };
  ok(/isn't newer/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "the same version again: refused");
  answer = { status: 503, body: "busy" };
  ok(/HTTP 503/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "the published version can't be read (HTTP 503): refused, never taken as none");
  answer = { status: 200, body: "{not json" };
  ok(/isn't JSON/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "a published manifest that isn't JSON: refused");
  answer = { status: 200, body: JSON.stringify({ format: "other" }) };
  ok(/isn't a release manifest/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "one that isn't a release manifest: refused");
  answer = { status: 200, body: pub("0.0.1", "stable") };
  ok(/stable channel/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "another channel's manifest in this channel's folder: refused");
  srv.stop(true);
  ok(/can't tell/.test(await err(() => checkNewer("0.1.2", U, "dev"))), "the folder can't be reached at all: refused");
}
const wf = readFileSync(new URL("../release/workflow.yml", import.meta.url), "utf8");
ok(/manifest\.ts [^\n]*--published/.test(wf) && /HOST_RELEASE_BASE/.test(wf), "the release workflow passes the channel's published folder to manifest.ts, and refuses without one");
done();
