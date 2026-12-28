// Making a release (host/build.ts, host/release/): the keys a build embeds (a release build refuses unset keys and the
// prototype's key), the release's install.sh (the production keys filled in, the same refusals), the unsigned manifest,
// and the signer (release/sign.sh, OpenSSL and jq only): it recomputes each executable's sha256 and size before
// signing, renews a manifest's validity, signs a key statement with the recovery key, and refuses a key file others
// can read. What it signs, the host accepts. Then the publisher (release/publish.mjs) on a stand-in bucket, the
// way from dev to stable (release/promote.mjs: dev's own files, never a build), the commit a build is made from
// (release/commit.mjs: master's own, with a green ci run), and the workflow
// (.github/workflows/host-release.yml): who holds which secret, and what runs beside it.
//   bun host/test/test-release-tools.mjs
// ci: checks.1 order=72 runner=bun
import { createHash, generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODULES, sourceOf } from "../../scripts/wasm-modules.mjs";
import { buildHost, buildKeys, checkCore, RELEASE_TARGETS } from "../build.ts";
import { checkCommit, firstParents } from "../release/commit.mjs";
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
{
  const src = readFileSync(new URL("../build.ts", import.meta.url), "utf8");
  const b = Bun.spawnSync(["bun", new URL("../build.ts", import.meta.url).pathname, "--channel", "stable", "--targets", "native", "--out", "/nonexistent"], { stdout: "pipe", stderr: "pipe" });
  const eq = Bun.spawnSync(["bun", new URL("../build.ts", import.meta.url).pathname, "--channel=stable", "--targets", "native", "--out", "/nonexistent"], { stdout: "pipe", stderr: "pipe" });
  ok(eq.exitCode !== 0 && /a build is for every channel/.test(eq.stderr.toString()), "…written --channel=stable too", eq.stderr.toString());
  ok(!/SB_CHANNEL/.test(src) && b.exitCode !== 0 && /a build is for every channel/.test(b.stderr.toString()), "no channel goes into a build: one asked for is refused", b.stderr.toString());
}

// ---- the core a build carries: a release only the pinned one; a build with keys of its own also the one built here, while
// the pin is another source's (a stand-in checkout with no scripts, so nothing is fetched)
{
  const root = tempHome("sbcore-"), name = "sagebrush-cloud-core.wasm", at = (f) => join(root, "wasm", f), put = (f, v) => writeFileSync(at(f), typeof v === "string" ? v : JSON.stringify(v));
  const id = (t) => ({ sha256: createHash("sha256").update(t).digest("hex"), bytes: t.length }), git = (...a) => Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a]);
  const real = JSON.parse(readFileSync(new URL("../../wasm/pins.json", import.meta.url), "utf8"));
  // (a module new in this change has no pin yet)
  const modules = Object.fromEntries(MODULES.map((m) => [m, real.modules[m] ?? { ...real.modules[name], ...id(m) }]));
  const pins = (source) => put("pins.json", { ...real, source, modules: { ...modules, [name]: { ...real.modules[name], ...id("the pinned core") } } });
  const takes = (own) => throws(() => checkCore(root, own)) === "";
  mkdirSync(join(root, "wasm")); git("init", "-q"); git("commit", "-q", "--allow-empty", "-m", "a");
  const mine = sourceOf(root), another = "0".repeat(64);
  pins(another); put(name, "the pinned core");
  ok(takes(false) && takes(true), "the pinned core: any build carries it");
  put(name, "the core built here");
  ok(!takes(false), "a release refuses a core built here, also while the pin is another source's");
  ok(takes(true), "…a test's own build carries it then");
  pins(mine);
  ok(typeof mine === "string" && !takes(true), "…and not once the pin is this source's: those bytes are something else");
  put(`${name}.local.json`, id("the core built here"));
  ok(takes(true) && !takes(false), "one its builder's sidecar names: a test's own build only");
  put(`${name}.local.json`, id("another one")); pins(another); put(".installed.json", { [name]: id("the core built here") });
  ok(!takes(true), "one fetched for an earlier pin isn't one built here: refused");
  rmSync(at(name));
  ok(!takes(true) && !takes(false), "no core at all: refused");
}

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

// ---- the publisher: checked before any write, the manifest last, earlier executables and key statements kept
{
  const { KEYS, PLATFORMS, exeName, givenStatement, publish, s3FromEnv } = await import("../release/publish.mjs");
  const { mkdirSync, rmSync, symlinkSync } = await import("node:fs");
  const K2 = keyOf(), keys = { active: A.raw, recovery: R.raw };
  const k2File = join(dir, "k2.pem");
  writeFileSync(k2File, K2.pem, { mode: 0o600 });
  let count = 0;
  /** A signed release's folder, as the workflow's first two jobs make it. */
  const release = (version, { channel = "dev", key = keyFile, body = "", ks = keys, tail = "", say = (m) => m, days = 45, now } = {}) => {
    const d = join(dir, `rel-${++count}`);
    mkdirSync(d);
    for (const p of PLATFORMS) writeFileSync(join(d, exeName(version, p)), `${p} of ${version}${body}\n`);
    const script = Buffer.from(installScript(ks) + tail);
    writeFileSync(join(d, "install.sh"), script);
    writeFileSync(join(d, "manifest.json"), JSON.stringify(say(unsignedManifest({ version, channel, validDays: days, now, script, files: Object.fromEntries(PLATFORMS.map((p) => [p, join(d, exeName(version, p))])) })), null, 1) + "\n");
    const r = sign(["manifest", d], key);
    if (r.code) throw new Error(r.out);
    return d;
  };
  const statement = (seq, active, revoked = [], by = rFile) => {
    const d = join(dir, `keys-${++count}`), f = join(d, "keys.json");
    mkdirSync(d);
    writeFileSync(f, JSON.stringify({ format: KEYS_FORMAT, seq, active, revoked }) + "\n");
    const r = sign(["keys", f], by);
    if (r.code) throw new Error(r.out);
    return givenStatement(d);
  };
  const bucket = (objects = {}, { failOn, corrupt, getStatus } = {}) => {
    const puts = [], ops = [];
    return {
      objects, puts, ops,
      async get(k) { ops.push(k); return getStatus ? { status: getStatus, body: null } : k in objects ? { status: 200, body: objects[k] } : { status: 404, body: null }; },
      async put(k, b, type, { onlyIfAbsent = false } = {}) {
        ops.push(k);
        if (failOn === k) return { status: 500 };
        if (onlyIfAbsent && k in objects) return { status: 412 };
        puts.push({ name: k.split("/").pop(), type, onlyIfAbsent });
        objects[k] = corrupt === k ? Buffer.from("x") : Buffer.from(b);
        return { status: 200 };
      },
    };
  };
  const go = (d, s3, version, o = {}) => publish({ dir: d, channel: "dev", version, s3, keys, log: () => {}, ...o });
  const why = async (f) => { try { await f(); return ""; } catch (e) { return String(e?.message ?? e); } };
  const at = (n) => `host/dev/${n}`;
  const hostTakes = (o, running, by = A.raw) => verifyManifest(o[at("manifest.json")], o[at("manifest.sig")].toString(), by, running, { channel: "dev" }).ok;

  const one = release("0.1.1"), b = bucket();
  await go(one, b, "0.1.1");
  const names = b.puts.map((p) => p.name);
  ok(JSON.stringify(names) === JSON.stringify([...PLATFORMS.map((p) => exeName("0.1.1", p)), "install.sh.sha256", "install.sh.sig", "install.sh", "manifest.sig", "manifest.json"]), "a first release: the executables first, manifest.sig and manifest.json last", names);
  ok(b.puts.every((p) => p.onlyIfAbsent === p.name.startsWith("sagebrush-host-")) && hostTakes(b.objects, "0.1.0"), "the executables are written only where nothing is; a host accepts what's published");
  await go(one, b, "0.1.1");
  ok(b.puts.length === names.length, "the same release again: nothing written");
  const two = release("0.1.2");
  await go(two, b, "0.1.2");
  ok(PLATFORMS.every((p) => b.objects[at(exeName("0.1.1", p))].toString() === `${p} of 0.1.1\n` && at(exeName("0.1.2", p)) in b.objects) && hostTakes(b.objects, "0.1.1"), "the next release: the earlier version's executables stay as they were");
  ok(!Object.keys(b.objects).some((k) => /keys\./.test(k)), "no key statement given: none written");

  // (at every point a run can stop, the manifest there still has its files, and running it again finishes it)
  let whole = true, finished = true;
  for (const n of [...PLATFORMS.map((p) => exeName("0.1.2", p)), "manifest.sig", "manifest.json"]) {
    const s = bucket();
    await go(one, s, "0.1.1");
    const stopped = bucket(s.objects, { failOn: at(n) });
    whole &&= /500/.test(await why(() => go(two, stopped, "0.1.2")));
    const m = JSON.parse(s.objects[at("manifest.json")]);
    whole &&= m.version === "0.1.1" && Object.values(m.files).every((e) => s.objects[at(e.name)]?.length === e.size);
    await go(two, bucket(s.objects), "0.1.2");
    finished &&= hostTakes(s.objects, "0.1.1");
  }
  ok(whole, "stopped at any write: the manifest there is the earlier one, with all its files");
  ok(finished, "…and running it again on the same files finishes it");

  // (refused before any request)
  const refused = async (what, d, re, version = "0.1.1", o = {}) => { const s = bucket(), e = await why(() => go(d, s, version, o)); ok(re.test(e) && s.ops.length === 0, `${what}: refused before any request`, e); };
  const changed = (f, body = "") => { const d = release("0.1.1", { body }); f(d); return d; };
  const exe = exeName("0.1.1", "linux-x64");
  await refused("an executable changed after signing", changed((d) => writeFileSync(join(d, exe), "linux-x64 of 0.1.!\n")), /isn't the one the manifest names/);
  await refused("a manifest changed after signing", changed((d) => writeFileSync(join(d, "manifest.json"), readFileSync(join(d, "manifest.json"), "utf8") + " ")), /signature doesn't match/);
  await refused("a release signed by another key", release("0.1.1", { key: k2File }), /signature doesn't match/);
  await refused("an expired manifest", release("0.1.1", { days: 1, now: Date.now() - 3 * 86_400_000 }), /expired/);
  await refused("another channel's release", release("0.1.1", { channel: "stable" }), /stable channel/);
  await refused("another version's release", one, /missing/, "0.1.2");
  await refused("a file missing", changed((d) => rmSync(join(d, "install.sh.sig"))), /install\.sh\.sig missing/);
  await refused("an extra file", changed((d) => writeFileSync(join(d, "active.pem"), "x")), /active\.pem extra/);
  await refused("a link in place of an executable", changed((d) => { rmSync(join(d, exe)); symlinkSync(join(one, exe), join(d, exe)); }), /isn't a regular file/);
  await refused("an install.sh changed after signing", changed((d) => writeFileSync(join(d, "install.sh"), "echo hi\n")), /install\.sh isn't this commit's/);
  {
    // (built from an older commit, whose install.sh isn't this checkout's)
    const commit = "c".repeat(40), src = readFileSync(new URL("../install.sh", import.meta.url), "utf8") + "# older\n", older = release("0.1.1", { tail: "# older\n", say: (m) => ({ ...m, commit }) }), o = bucket();
    await go(older, o, "0.1.1", { built: { commit, script: src, over: "none" } });
    ok(JSON.parse(o.objects[at("manifest.json")]).commit === commit && hostTakes(o.objects, "0.1.0") && o.objects[at("install.sh")].toString().endsWith("# older\n"), "a release from an older commit, with that commit's install.sh: published, its manifest names the commit, and a host takes it");
    const says = async (d, built) => { const s = bucket(), w = await why(() => go(d, s, "0.1.1", { built })); return s.puts.length ? "written" : w; };
    ok(/install\.sh isn't this commit's/.test(await says(older, null)) && /install\.sh isn't this commit's/.test(await says(release("0.1.1", { say: (m) => ({ ...m, commit }) }), { commit, script: src, over: "none" })), "…an install.sh that isn't that commit's: refused, nothing written");
    ok(/built from c+, not d+/.test(await says(older, { commit: "d".repeat(40), script: src, over: "none" })) && /built from undefined/.test(await says(release("0.1.1", { tail: "# older\n" }), { commit, script: src, over: "none" })), "…a manifest that names another commit, or none: refused, nothing written");
    // (checked when dev had 0.1.1; its publishing fails, another release is published, and then only the publishing is repeated)
    const built = (c, over) => ({ commit: c.repeat(40), script: src, over }), from = (v, c) => release(v, { tail: "# older\n", say: (m) => ({ ...m, commit: c.repeat(40) }) }), three = from("0.1.3", "b"), failed = bucket({ ...o.objects }, { failOn: at(exeName("0.1.3", PLATFORMS[0])) });
    ok(/PUT/.test(await why(() => go(three, failed, "0.1.3", { built: built("b", "0.1.1") }))), "publishing fails at its first write");
    const again = bucket({ ...failed.objects }), after = bucket({ ...failed.objects });
    await go(three, again, "0.1.3", { built: built("b", "0.1.1") });
    ok(JSON.parse(again.objects[at("manifest.json")]).version === "0.1.3", "…and repeated, with dev as it was, it's finished");
    const more = again.puts.length; await go(three, again, "0.1.3", { built: built("b", "0.1.1") });
    ok(again.puts.length === more, "…and once more, with all of it there: nothing to do");
    await go(from("0.1.2", "d"), after, "0.1.2", { built: built("d", "0.1.1") });
    const n = after.puts.length, w = await why(() => go(three, after, "0.1.3", { built: built("b", "0.1.1") }));
    ok(/checked when dev had 0\.1\.1, and now it has 0\.1\.2/.test(w) && after.puts.length === n && JSON.parse(after.objects[at("manifest.json")]).version === "0.1.2", "…repeated after another release was published: refused, nothing written", w);
    ok(/when dev had no release, and now it has 0\.1\.1/.test(await why(() => go(three, bucket({ ...o.objects }), "0.1.3", { built: built("b", "none") }))) && /when dev had 0\.1\.1, and now it has no release/.test(await why(() => go(three, bucket(), "0.1.3", { built: built("b", "0.1.1") }))) && /when dev had undefined/.test(await why(() => go(three, bucket(), "0.1.3", { built: built("b") }))), "…the same where dev had none, has none any more, or it isn't said what it had");
  }
  await refused("a signed install.sh with other keys in it", release("0.1.1", { ks: { active: A.raw, recovery: K2.raw } }), /install\.sh isn't this commit's/);
  await refused("an install.sh.sig that isn't its signature", changed((d) => writeFileSync(join(d, "install.sh.sig"), readFileSync(join(d, "manifest.sig")))), /install\.sh's signature/);
  await refused("an install.sh.sha256 that isn't its", changed((d) => writeFileSync(join(d, "install.sh.sha256"), `${"0".repeat(64)}  install.sh\n`)), /install\.sh\.sha256/);
  {
    const d = release("0.1.1"), f = join(d, "manifest.json"), m = JSON.parse(readFileSync(f, "utf8"));
    writeFileSync(f, JSON.stringify({ ...m, tools: { "sb-cloud": { "linux-x64": m.files["linux-x64"] } } }));
    sign(["manifest", d]);
    await refused("a manifest that lists tools, whose files wouldn't be published", d, /lists tools/);
  }
  await refused("a pre-release version", one, /not a release version/, "0.1.1-dev");
  await refused("a channel that isn't one", one, /not a channel/, "0.1.1", { channel: "beta" });

  // (refused after reading the bucket, before any write)
  const unwritten = async (what, d, version, objects, re, o = {}, how = {}) => { const s = bucket({ ...objects }, how), e = await why(() => go(d, s, version, o)); ok(re.test(e) && s.puts.length === 0, `${what}: refused, nothing written`, e); };
  await unwritten("a version older than the one published", one, "0.1.1", b.objects, /older than 0\.1\.2/);
  await unwritten("the version published, built again", release("0.1.2", { body: "!" }), "0.1.2", b.objects, /published already/);
  await unwritten("an executable of this version there with other bytes", one, "0.1.1", { [at(exe)]: Buffer.from("other") }, /OTHER bytes/);
  await unwritten("a published manifest that isn't one", one, "0.1.1", { [at("manifest.json")]: Buffer.from("{") }, /refusing to replace it/);
  await unwritten("a bucket that can't be read (403)", one, "0.1.1", {}, /GET 403/, {}, { getStatus: 403 });
  {
    const s = bucket({}, { corrupt: at(exe) }), e = await why(() => go(one, s, "0.1.1"));
    ok(/didn't read back/.test(e) && !(at("manifest.json") in s.objects), "an executable that reads back other bytes: the run stops, no manifest", e);
  }

  // (key statements: signed offline, an existing one left alone, a given one carried if it's newer)
  const S2 = statement(2, [A.raw]), S3 = statement(3, [K2.raw], [A.raw]);
  const withKeys = (st) => ({ [at("keys.json")]: st.json, [at("keys.sig")]: st.sig });
  let s = bucket(withKeys(S2));
  await go(one, s, "0.1.1");
  ok(!s.puts.some((p) => /^keys/.test(p.name)) && s.objects[at("keys.json")].equals(S2.json), "a key statement published there: left as it is");
  await go(two, s, "0.1.2", { statement: statement(1, [A.raw]) });
  ok(!s.puts.some((p) => /^keys/.test(p.name)) && s.objects[at("keys.json")].equals(S2.json), "an older statement given: the published one stays");
  await unwritten("another statement with the published one's number", one, "0.1.1", withKeys(S2), /sequence number \(2\)/, { statement: statement(2, [A.raw, K2.raw]) });
  s = bucket();
  await go(one, s, "0.1.1", { statement: S2 });
  const order = s.puts.map((p) => p.name);
  ok(order.indexOf("keys.sig") < order.indexOf("keys.json") && order.indexOf("keys.json") < order.indexOf("manifest.sig") && verifyKeyStatement(s.objects[at("keys.json")], s.objects[at("keys.sig")].toString(), R.raw).ok, "a statement given: published before the manifest", order);
  await unwritten("a release by a key the given statement revokes", one, "0.1.1", {}, /signature doesn't match/, { statement: S3 });
  await unwritten("a release by a key the published statement revoked", two, "0.1.2", withKeys(S3), /signature doesn't match/);
  await go(release("0.1.2", { key: k2File }), s, "0.1.2", { statement: S3 });
  ok(hostTakes(s.objects, "0.1.1", K2.raw) && s.objects[at("keys.json")].equals(S3.json), "a rollover: the newer statement replaces the published one, with a release by its new key");
  await refused("a statement the recovery key didn't sign", one, /isn't signed by the recovery key/, "0.1.1", { statement: statement(4, [A.raw], [], keyFile) });
  await unwritten("a published statement that doesn't verify", one, "0.1.1", { ...withKeys(S2), [at("keys.sig")]: S3.sig }, /can't be used/);
  s = bucket({ ...withKeys(S2), [at("keys.sig")]: S3.sig });
  await go(release("0.1.1", { key: k2File }), s, "0.1.1", { statement: S3 });
  ok(s.objects[at("keys.json")].equals(S3.json), "…but one a stopped run left half-written is finished");
  s = bucket({ ...withKeys(S2), [at("keys.sig")]: S3.sig });
  const S4 = statement(4, [K2.raw], [A.raw]);
  await go(release("0.1.1", { key: k2File }), s, "0.1.1", { statement: S4 });
  ok(s.objects[at("keys.json")].equals(S4.json) && s.objects[at("keys.sig")].equals(S4.sig), "…or replaced by a newer one");
  await unwritten("a given statement older than a half-written one", one, "0.1.1", { [at("keys.json")]: S4.json, [at("keys.sig")]: S2.sig }, /can't be used/, { statement: S2 });
  // (an older statement given, naming a key since replaced: the published one decides)
  const B = { active: K2.raw, recovery: R.raw }, byB = (v) => release(v, { key: k2File, ks: B });
  s = bucket(withKeys(S3));
  await go(byB("0.1.1"), s, "0.1.1", { keys: B, statement: S2 });
  ok(hostTakes(s.objects, "0.1.0", K2.raw) && s.objects[at("keys.json")].equals(S3.json), "an older statement given that doesn't accept this release's key: the published one, which does, decides");
  // (a new built-in key: hosts out there have the old one, so it needs a statement by the recovery key they have)
  const old = bucket();
  await go(one, old, "0.1.1");
  await unwritten("a new active key without a key statement", byB("0.1.2"), "0.1.2", old.objects, /needs a key statement/, { keys: B });
  const R2 = keyOf(), r2File = join(dir, "r2.pem");
  writeFileSync(r2File, R2.pem, { mode: 0o600 });
  const C2 = { active: K2.raw, recovery: R2.raw };
  await unwritten("…or with one signed by a recovery key those hosts don't have", release("0.1.2", { key: k2File, ks: C2 }), "0.1.2", old.objects, /changing the recovery key has no path/, { keys: C2, statement: statement(3, [K2.raw], [], r2File) });
  // (the recovery key changed, the active key kept: a host stops at a statement its own recovery key didn't sign, so
  //  publishing would end its updates; with or without a statement there or given, on both channels)
  const S = { active: A.raw, recovery: R2.raw };
  for (const channel of ["dev", "stable"]) for (const [was, given] of [[S2, statement(3, [A.raw], [], r2File)], [null, statement(3, [A.raw], [], r2File)], [S2, null], [null, null]]) {
    const b = bucket();
    // (stable takes what dev has)
    if (channel === "stable") await go(release("0.1.1"), b, "0.1.1");
    await go(release("0.1.1", { channel }), b, "0.1.1", { channel, statement: was });
    if (channel === "stable") await go(release("0.1.2"), b, "0.1.2");
    await unwritten(`${channel}: a new recovery key, ${was ? "a" : "no"} statement there, ${given ? "one" : "none"} given`, release("0.1.2", { channel, ks: S }), "0.1.2", b.objects, /changing the recovery key has no path/, { channel, keys: S, statement: given });
    await go(release("0.1.2", { channel }), b, "0.1.2", { channel });
    ok(JSON.parse(b.objects[`host/${channel}/manifest.json`]).version === "0.1.2", "…and an ordinary release still goes there");
  }
  await go(byB("0.1.2"), old, "0.1.2", { keys: B, statement: S3 });
  ok(hostTakes(old.objects, "0.1.1", K2.raw) && old.objects[at("keys.json")].equals(S3.json), "…with the recovery key's statement: published");
  await go(byB("0.1.3"), old, "0.1.3", { keys: B });
  ok(hostTakes(old.objects, "0.1.2", K2.raw), "…and the releases after it need none given");
  await refused("a statement that both accepts and revokes a key", one, /both accepts and revokes/, "0.1.1", { statement: statement(4, [A.raw], [A.raw]) });
  // (a first release that stopped before its last write, its files since expired: a newer version isn't blocked)
  s = bucket();
  await why(() => go(one, bucket(s.objects, { failOn: at("manifest.json") }), "0.1.1"));
  const lone = at("manifest.sig") in s.objects && !(at("manifest.json") in s.objects);
  await go(two, s, "0.1.2");
  ok(lone && hostTakes(s.objects, "0.1.1"), "a first release stopped before manifest.json: a newer version is published over it");
  {
    // (the executable appears between this run's read and its put)
    const race = async (bytes) => { const b = bucket(), get = b.get; let seen = false; b.get = async (k) => { const r = await get(k); if (k === at(exe) && !seen) { seen = true; b.objects[k] = bytes; } return r; }; return [b, await why(() => go(one, b, "0.1.1"))]; };
    const [b1, e1] = await race(readFileSync(join(one, exe))), [b2, e2] = await race(Buffer.from("other"));
    ok(e1 === "" && at("manifest.json") in b1.objects && /didn't read back/.test(e2) && b2.objects[at(exe)].toString() === "other" && !(at("manifest.json") in b2.objects), "an executable put there meanwhile: kept if it's the same bytes, else the run stops, and it's never replaced", [e1, e2]);
  }
  const half = join(dir, "half"); mkdirSync(half); writeFileSync(join(half, "keys.json"), S2.json);
  ok(/go together/.test(throws(() => givenStatement(half))) && givenStatement(join(dir, "nothing-here")) === null, "keys.json without keys.sig: refused; neither: none given");

  // ---- from dev to stable: dev's own files, with a manifest that names them for stable
  {
    const { promote } = await import("../release/promote.mjs");
    const BASE = "https://releases.example/host", stable = (n) => `host/stable/${n}`;
    const serve = (objects, asked = []) => async (url) => { const k = String(url).replace("https://releases.example/", ""); asked.push(k); return k in objects ? new Response(objects[k]) : new Response("no", { status: 404 }); };
    const take = (objects, version, o = {}) => { const out = join(dir, `take-${++count}`); return promote({ version, base: BASE, out, keys, fetcher: serve(objects), log: () => {}, ...o }).then((m) => ({ m, out })); };
    const signed = (d, key = keyFile) => { const r = sign(["manifest", d], key); if (r.code) throw new Error(r.out); return d; };
    const ORDER = (version) => [...PLATFORMS.map((p) => exeName(version, p)), "keys.sig", "keys.json", "install.sh.sha256", "install.sh.sig", "install.sh", "manifest.sig", "manifest.json"];
    /** `objects` with dev's publication of the folder `d`, stopped before it wrote `stop`. */
    const into = (objects, d, version, stop, st = null) => {
      for (const n of ORDER(version)) { if (n === stop) break; if (n.startsWith("keys.")) { if (st) objects[at(n)] = n === "keys.sig" ? st.sig : st.json; } else objects[at(n)] = readFileSync(join(d, n)); }
      return objects;
    };
    const D = bucket();
    await go(release("0.1.1"), D, "0.1.1");
    await go(release("0.1.2"), D, "0.1.2");
    const { m, out } = await take(D.objects, "0.1.2"), dm = JSON.parse(D.objects[at("manifest.json")]);
    const { readdirSync } = await import("node:fs");
    ok(m.channel === "stable" && m.version === "0.1.2" && JSON.stringify(m.files) === JSON.stringify(dm.files) && readdirSync(out).sort().join() === [...PLATFORMS.map((p) => exeName("0.1.2", p)), "install.sh", "manifest.json"].sort().join(), "promote: a stable manifest naming dev's files by the same names, sizes and sha256s, unsigned", m);
    ok(PLATFORMS.every((p) => readFileSync(join(out, exeName("0.1.2", p))).equals(D.objects[at(exeName("0.1.2", p))])) && readFileSync(join(out, "install.sh")).equals(D.objects[at("install.sh")]), "…and the files themselves, byte for byte");
    signed(out);
    const dev0 = JSON.stringify(D.objects[at("manifest.json")]);
    await go(out, D, "0.1.2", { channel: "stable" });
    ok(PLATFORMS.every((p) => D.objects[stable(exeName("0.1.2", p))].equals(D.objects[at(exeName("0.1.2", p))])) && D.objects[stable("install.sh")].equals(D.objects[at("install.sh")]) && JSON.stringify(D.objects[at("manifest.json")]) === dev0, "signed and published: stable has dev's files, and dev is as it was");
    const takes = (channel, running) => verifyManifest(D.objects[stable("manifest.json")], D.objects[stable("manifest.sig")].toString(), A.raw, running, { channel });
    ok(takes("stable", "0.1.1").ok && /stable channel, not this host's dev/.test(takes("dev", "0.1.1").why), "a host that follows stable takes it, one that follows dev doesn't", takes("dev", "0.1.1"));

    const takesOf = (o) => verifyManifest(o[stable("manifest.json")], o[stable("manifest.sig")].toString(), A.raw, "0.1.1", { channel: "stable" }).ok;

    // (what promote refuses, with nothing made)
    const wont = async (what, objects, version, re, o = {}) => { const name = `take-${++count}`, e = await why(() => promote({ version, base: BASE, out: join(dir, name), keys, fetcher: serve({ ...objects }), log: () => {}, ...o })), left = readdirSync(dir).filter((n) => n.startsWith(name)); ok(re.test(e) && !left.length, `promote, ${what}: refused, nothing left on disk`, { e, left }); };
    const D2 = Object.fromEntries(Object.entries(D.objects).filter(([k]) => k.startsWith("host/dev/")));
    const devWith = async (d, version, o = {}) => { const b = bucket(); await go(d, b, version, o); return b.objects; };
    await wont("a version dev had before", D2, "0.1.1", /publishes 0\.1\.2, not 0\.1\.1/);
    await wont("a version dev never had", D2, "0.1.3", /publishes 0\.1\.2, not 0\.1\.3/);
    await wont("the version stable has", D.objects, "0.1.2", /isn't newer than 0\.1\.2/);
    await wont("nothing in dev", {}, "0.1.2", /has no manifest\.json/);
    await wont("a manifest changed since it was signed", { ...D2, [at("manifest.json")]: Buffer.concat([D2[at("manifest.json")], Buffer.from(" ")]) }, "0.1.2", /signature doesn't match/);
    await wont("a manifest signed by another key", { ...D2, [at("manifest.sig")]: readFileSync(join(release("0.1.2", { key: k2File }), "manifest.sig")) }, "0.1.2", /signature doesn't match/);
    await wont("dev's manifest past its date", D2, "0.1.2", /expired/, { now: Date.now() + 50 * 86_400_000 });
    await wont("a stable manifest in dev's folder", { ...D2, [at("manifest.json")]: D.objects[stable("manifest.json")], [at("manifest.sig")]: D.objects[stable("manifest.sig")] }, "0.1.2", /stable channel/);
    await wont("an executable with other bytes", { ...D2, [at(exeName("0.1.2", "linux-arm64"))]: Buffer.from("linux-arm64 of 0.1.!\n") }, "0.1.2", /isn't the one dev's manifest names/);
    await wont("an executable missing", Object.fromEntries(Object.entries(D2).filter(([k]) => k !== at(exeName("0.1.2", "darwin-x64")))), "0.1.2", /has no sagebrush-host-0\.1\.2-darwin-x64/);
    await wont("an install.sh changed since it was signed", { ...D2, [at("install.sh")]: Buffer.concat([D2[at("install.sh")], Buffer.from("echo hi\n")]) }, "0.1.2", /install\.sh's signature/);
    await wont("a key statement the recovery key didn't sign", { ...D2, [at("keys.json")]: S2.json, [at("keys.sig")]: S3.sig }, "0.1.2", /isn't signed by the recovery key/);
    await wont("a release by a key revoked since", { ...D2, [at("keys.json")]: S3.json, [at("keys.sig")]: S3.sig }, "0.1.2", /signature doesn't match/);
    await wont("a pre-release version", D2, "0.1.2-dev", /not a release version/);
    {
      // (the commit dev's was built from goes along, and stable's can't name another)
      const commit = "c".repeat(40), src = readFileSync(new URL("../install.sh", import.meta.url), "utf8"), o = await devWith(release("0.1.2", { say: (m) => ({ ...m, commit }) }), "0.1.2", { built: { commit, script: src, over: "none" } }), { m: made } = await take(o, "0.1.2");
      ok(made.commit === commit && made.channel === "stable", "promote: stable's manifest names the commit dev's does", made);
      const s3 = bucket({ ...o }), before = Object.keys(o).length, w = await why(() => go(release("0.1.2", { channel: "stable", say: (m) => ({ ...m, commit: "d".repeat(40) }) }), s3, "0.1.2", { channel: "stable" }));
      ok(/doesn't name the commit dev's does/.test(w) && Object.keys(s3.objects).length === before, "a stable manifest that names another commit: refused, nothing written", w);
    }
    {
      // (what stable has can't be told: never taken as nothing)
      const f = serve(D2), e = await why(() => promote({ version: "0.1.2", base: BASE, out: join(dir, `take-${++count}`), keys, log: () => {}, fetcher: async (u) => (/\/stable\//.test(String(u)) ? new Response("busy", { status: 503 }) : f(u)) }));
      ok(/HTTP 503/.test(e), "promote, stable's version can't be read: refused", e);
    }
    {
      // (a release from before the channel came from the install: its program follows dev whatever installs it)
      const before = release("0.1.2", { say: ({ channel_by_install, install_sh, ...m }) => m }), o = into({}, before, "0.1.2"), re = /from before a host's channel came from its install/;
      await wont("a release from before a host's channel came from its install", o, "0.1.2", re);
      await unwritten("stable: that release", release("0.1.2", { channel: "stable" }), "0.1.2", o, re, { channel: "stable" });
      // (its install.sh doesn't change that: a newer one there already, by a publication stopped after it)
      const mixed = into({ ...o }, release("0.1.3"), "0.1.3", "manifest.sig");
      await wont("that release beside a newer one's install.sh", mixed, "0.1.2", re);
      await unwritten("stable: that release beside a newer one's install.sh", release("0.1.2", { channel: "stable" }), "0.1.2", mixed, re, { channel: "stable" });
      await refused("stable: a release that doesn't say its programs follow their install's channel", release("0.1.2", { channel: "stable", say: ({ channel_by_install, ...m }) => m }), /follow their install's channel/, "0.1.2", { channel: "stable" });
      await refused("a manifest that names another install.sh", release("0.1.2", { say: (m) => ({ ...m, install_sh: "0".repeat(64) }) }), /doesn't name this install\.sh/, "0.1.2");
    }
    ok((await take(await devWith(release("0.1.2", { key: k2File }), "0.1.2", { statement: S3 }), "0.1.2")).m.version === "0.1.2", "a release by the key dev's own statement names: promoted");

    // (the publisher looks at dev's folder itself, whatever it was given)
    const stableOf = (version, o = {}) => release(version, { channel: "stable", ...o });
    const nope = (what, d, version, objects, re) => unwritten(`stable: ${what}`, d, version, objects, re, { channel: "stable" });
    await nope("a release dev never had", stableOf("0.1.2"), "0.1.2", {}, /isn't in host\/dev\/ with these bytes/);
    await nope("the version dev has, built again", stableOf("0.1.2", { body: "!" }), "0.1.2", D2, /isn't in host\/dev\/ with these bytes/);
    await nope("executables put in dev with no manifest", stableOf("0.1.2"), "0.1.2", Object.fromEntries(Object.entries(D2).filter(([k]) => !/manifest/.test(k))), /host\/dev\/: it has no manifest\.json/);
    await nope("a version newer than dev's manifest", stableOf("0.1.3"), "0.1.3", { ...D2, ...Object.fromEntries(PLATFORMS.map((p) => [at(exeName("0.1.3", p)), Buffer.from(`${p} of 0.1.3\n`)])) }, /publishes 0\.1\.2, not 0\.1\.3/);
    await nope("another install.sh than dev's", stableOf("0.1.2", { tail: "\n" }), "0.1.2", D2, /install\.sh isn't the one in host\/dev\//);
    await refused("stable: an install.sh with other keys", stableOf("0.1.2", { ks: { active: A.raw, recovery: K2.raw } }), /doesn't have this commit's release keys/, "0.1.2", { channel: "stable" });
    // (dev's next publication stopped at each of its writes, or dev gone on: promote and the publisher both judge dev as
    //  its own hosts do, so either all of it is 0.1.2 still, or nothing is made and nothing is written)
    const later = release("0.1.3", { tail: "# later\n" }), byK2 = release("0.1.3", { key: k2File, tail: "# later\n" }), ready = signed((await take(D2, "0.1.2")).out);
    for (const [what, d, st] of [["", later, null], [", with a key statement", byK2, S3]]) {
      const got = [];
      for (const n of [...ORDER("0.1.3").filter((x) => st || !x.startsWith("keys.")), null]) {
        const o = into({ ...D2 }, d, "0.1.3", n, st), s = bucket({ ...o });
        const e1 = await why(() => take(o, "0.1.2")), e2 = await why(() => go(ready, s, "0.1.2", { channel: "stable" }));
        got.push([n, !e1, !e2, !!e2 && s.puts.length > 0, e1.replace(/^.*?host\/dev\/: /, ""), e2.replace(/^.*?host\/dev\/: /, "")]);
      }
      const whole = got.filter(([, p, q]) => p && q).map(([n]) => n);
      ok(got.every(([, p, q, wrote, a, b]) => p === q && a === b && !wrote) && whole.join() === [...PLATFORMS.map((p) => exeName("0.1.3", p)), st ? "keys.sig" : "install.sh.sha256"].join(), `dev's next release${what}, stopped at each of its writes: 0.1.2 goes on until the first shared file changes, and then neither promote nor the publisher takes it`, got);
    }
    // (dev's own statement says which keys dev's release may have; stable's hosts have theirs)
    {
      const o = into({}, release("0.1.2", { key: k2File }), "0.1.2", undefined, S3), s = bucket(o), d = signed((await take(o, "0.1.2")).out);
      await go(d, s, "0.1.2", { channel: "stable" });
      ok(takesOf(s.objects), "a dev release by the key dev's own statement names, promoted and published in stable by the built-in one");
    }

    // (never published in dev, or no longer what dev publishes, and stable has none of it)
    await nope("a version whose publication in dev was abandoned", stableOf("0.1.2"), "0.1.2", into(into(into({}, release("0.1.1"), "0.1.1"), release("0.1.2"), "0.1.2", "manifest.sig"), later, "0.1.3"), /publishes 0\.1\.3, not 0\.1\.2/);
    await nope("a version dev had before", ready, "0.1.2", into({ ...D2 }, later, "0.1.3"), /publishes 0\.1\.3, not 0\.1\.2/);
    // (stable's run stopped at each of its writes, dev since gone on with another install.sh, and other keys: finished with
    //  the same signed files, from its first executable on)
    {
      const o = into({ ...D2 }, release("0.1.2", { tail: "# dev's own\n" }), "0.1.2"), d = signed((await take(o, "0.1.2")).out), got = [];
      for (const n of ORDER("0.1.2").filter((x) => !x.startsWith("keys."))) {
        const s = bucket({ ...o }, { failOn: stable(n) }), e1 = await why(() => go(d, s, "0.1.2", { channel: "stable" }));
        const t = bucket(into(s.objects, byK2, "0.1.3", undefined, S3)), e2 = await why(() => go(d, t, "0.1.2", { channel: "stable" }));
        got.push([n, /500/.test(e1), e2, !e2 && takesOf(t.objects) && t.objects[stable("install.sh")].equals(readFileSync(join(d, "install.sh")))]);
      }
      ok(got.every(([, stopped, e, fine], i) => stopped && (i === 0 ? /publishes 0\.1\.3, not 0\.1\.2/.test(e) : fine)), "stable: a run stopped at any write after its first is finished on the same signed files, whatever dev has by then; one that wrote nothing isn't begun again", got);
    }
    // (as the workflow runs it: plain Node, with nothing installed)
    const node = (...a) => { const r = Bun.spawnSync(["node", new URL("../release/promote.mjs", import.meta.url).pathname, ...a], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }); return `${r.exitCode} ${r.stderr}`; };
    const none = node("--version", "0.1.2", "--base", "", "--out", join(dir, "n1")), plainHttp = node("--version", "0.1.2", "--base", "http://releases.example/host", "--out", join(dir, "n1"));
    ok([none, plainHttp].every((t) => /^1 [^]*FAILED: --base: an https/.test(t)), "plain Node runs promote, which refuses without the releases' https address (the repository's variable unset)", [none, plainHttp]);
  }

  // (the client: only these objects)
  const good = [exeName("0.1.1", "darwin-x64"), "install.sh", "install.sh.sig", "install.sh.sha256", "manifest.json", "manifest.sig", "keys.json", "keys.sig"];
  ok(good.every((n) => KEYS.test(`host/dev/${n}`) && KEYS.test(`host/stable/${n}`)) && !["agent/x.tgz", "install.sh", "host/beta/manifest.json", "host/dev/../install.sh", "host/dev/sagebrush-host-linux-x64", "host/dev/manifest.json.sig"].some((k) => KEYS.test(k)), "the publisher names only a release's objects, in host/dev/ and host/stable/");
  const env = { R2_ACCOUNT_ID: "0".repeat(32), AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "b" };
  ok(/refused object key/.test(await why(() => s3FromEnv(env, async () => new Response(null, { status: 404 })).get("engine/x/manifest.json"))) && Object.keys(env).every((k) => /isn't set/.test(throws(() => s3FromEnv({ ...env, [k]: "" })))), "…and refuses any other, or a missing credential");
  // (as the workflow runs it: plain Node, with nothing installed)
  const node = Bun.spawnSync(["node", new URL("../release/publish.mjs", import.meta.url).pathname, one, "dev", "0.1.1", "a".repeat(40), new URL("../install.sh", import.meta.url).pathname, "none"], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" });
  ok(node.exitCode === 1 && /^FAILED: R2_ACCOUNT_ID isn't set/m.test(node.stderr.toString()), "plain Node runs the publisher, which refuses without the credential", node.stderr.toString());
  const cli = (...a) => Bun.spawnSync(["node", new URL("../release/publish.mjs", import.meta.url).pathname, ...a], { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" }).stderr.toString(), sh = new URL("../install.sh", import.meta.url).pathname;
  ok([[one, "dev", "0.1.1"], [one, "dev", "0.1.1", "a".repeat(40)], [one, "dev", "0.1.1", "master", sh, "none"], [one, "dev", "0.1.1", "a".repeat(40), sh], [one, "dev", "0.1.1", "a".repeat(40), sh, ""], [one, "stable", "0.1.1", "a".repeat(40), sh, "none"]].every((a) => /FAILED: usage/.test(cli(...a))) && /R2_ACCOUNT_ID isn't set/.test(cli(one, "stable", "0.1.1")), "for dev it needs the commit, its install.sh and what dev had, for stable none of them");
}

// ---- the commit a dev release is built from
{
  const home = tempHome("release-commit"), git = (...a) => { const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: home, stdout: "pipe", stderr: "pipe" }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
  const commit = (t) => { git("commit", "-q", "--allow-empty", "-m", t); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "master"); mkdirSync(join(home, "host/src/release"), { recursive: true }); writeFileSync(join(home, "host/src/release/key.ts"), "");
  const one = commit("one"); git("checkout", "-q", "-b", "side"); const inner = commit("inside a branch"); git("checkout", "-q", "master"); const two = commit("two");
  git("merge", "-q", "--no-ff", "-m", "the merge", "side"); const three = git("rev-parse", "HEAD"); git("checkout", "-q", "side"); const never = commit("never merged"); git("checkout", "-q", "master");
  const line = firstParents(home), CI = ".github/workflows/ci.yml";
  ok(line.map((l) => l.slice(41)).join() === "the merge,two,one", "master's first-parent line, newest first, without a merged branch's own commits", line);
  const run = (o = {}) => ({ head_sha: two, head_branch: "master", event: "push", path: CI, status: "completed", conclusion: "success", html_url: "https://run", ...o });
  let asked; const keyFile = (active = "a", more = "") => `// keys\nexport const PRODUCTION = { active: "${active}", recovery: "r" } as const;\n${more}`, noRelease = () => new Response("", { status: 404 });
  const world = ({ runs = [run()], keys = () => new Response(keyFile()), dev = noRelease } = {}) => async (url, init) => {
    const u = String(url);
    if (u.includes("/runs?")) { asked = { url: u, init }; return Response.json({ workflow_runs: runs }); }
    if (u.startsWith("https://api.github.com/repos/o/r/contents/host/src/release/key.ts?ref=")) return keys(u);
    if (u === "https://rel/dev/manifest.json" && !init.headers.authorization) return dev();
    throw new Error(`asked for ${u}`);
  }, answers = (...runs) => world({ runs });
  const tried = async (o) => { try { return await checkCommit({ commit: two, repo: "o/r", line, keys: keyFile(), published: "https://rel/dev/", token: "tok", fetcher: answers(run()), ...o }); } catch (e) { return String(e?.message ?? e); } };
  const good = await tried();
  ok(good.sha === two && good.behind === 1 && good.title === "two" && good.run === "https://run" && good.last === null, "an older commit of master with a green ci run is taken", good);
  ok(asked.url === `https://api.github.com/repos/o/r/actions/workflows/ci.yml/runs?head_sha=${two}&branch=master&event=push&per_page=100` && asked.init.headers.authorization === "Bearer tok" && asked.init.redirect === "error", "…having asked for that commit's own runs", asked.url);
  ok((await tried({ commit: three, fetcher: answers(run({ head_sha: three })) })).behind === 0, "master's newest is taken too");
  for (const [sha, what] of [[inner, "a commit inside a merged branch"], [never, "one never merged"], ["0".repeat(40), "one that doesn't exist"]]) ok(/isn't on master's first-parent line/.test(await tried({ commit: sha, fetcher: answers(run({ head_sha: sha })) })), `${what} is refused, whatever its ci run says`);
  const names = []; for (const c of ["", "master", two.slice(0, 12), `A${two.slice(1)}`, `${two} `, `${two}\n`, `--${two}`]) if (!/said in full/.test(await tried({ commit: c }))) names.push(c);
  ok(!names.length, "a branch, a short name, or anything but 40 characters is refused", names);
  const red = []; for (const o of [{ conclusion: "failure" }, { conclusion: "cancelled" }, { conclusion: "skipped" }, { conclusion: "timed_out" }, { conclusion: null }]) if (!/ended with/.test(await tried({ fetcher: answers(run(o)) }))) red.push(o);
  ok(!red.length, "a ci run that didn't succeed: refused", red);
  ok(/isn't over \(in_progress\)/.test(await tried({ fetcher: answers(run({ status: "in_progress", conclusion: null })) })), "one that isn't over: refused");
  ok(/ended with failure/.test(await tried({ fetcher: answers(run(), run({ conclusion: "failure" })) })), "two runs, one of them red: refused");
  const other = []; for (const o of [{ head_sha: one }, { head_branch: "side" }, { event: "pull_request" }, { event: "workflow_dispatch" }, { path: ".github/workflows/other.yml" }]) if (!/has no ci run/.test(await tried({ fetcher: answers(run(o)) }))) other.push(o);
  ok(!other.length && /has no ci run/.test(await tried({ fetcher: answers() })), "another commit's, branch's, event's or workflow's green run doesn't count, nor does none", other);
  ok(/HTTP 403/.test(await tried({ fetcher: async () => new Response("", { status: 403 }) })) && /couldn't read .* no network/.test(await tried({ fetcher: async () => { throw new Error("no network"); } })) && /HTTP 404/.test(await tried({ fetcher: async () => noRelease() })), "GitHub can't say: refused");
  // (its keys: master's)
  let ref; ok((await tried({ fetcher: world({ keys: (u) => { ref = u.split("ref=")[1]; return new Response(keyFile("a", "// more since\n")); } }) })).sha === two && ref === two, "the release keys are read at that commit; another change to their file doesn't matter");
  ok(/other release keys than master/.test(await tried({ fetcher: world({ keys: () => new Response(keyFile("old")) }) })), "a commit with other release keys than master's: refused");
  ok(/couldn't read \w+'s release keys/.test(await tried({ fetcher: world({ keys: noRelease }) })) && /couldn't read master's release keys/.test(await tried({ keys: "" })) && /HTTP 500/.test(await tried({ fetcher: world({ keys: () => new Response("", { status: 500 }) }) })), "…or whose keys, or master's, can't be read");
  // (the release dev has)
  const dev = (commit, o = {}) => world({ dev: () => Response.json({ format: "sagebrush-host-release", channel: "dev", version: "0.1.9", ...(commit ? { commit } : {}), ...o }) });
  ok([one, two].every((c) => line.some((l) => l.startsWith(c))) && (await tried({ fetcher: dev(one) })).last.commit === one && (await tried({ fetcher: dev(two) })).last.version === "0.1.9", "newer than the commit of dev's release, or the same: taken");
  ok(/is older than \w+, which the release dev has, 0\.1\.9/.test(await tried({ fetcher: dev(three) })) && (await tried({ fetcher: dev(three), older: true })).sha === two, "older than it: refused, unless that's said to be meant");
  ok(/isn't on master's first-parent line: say/.test(await tried({ fetcher: dev(never) })) && (await tried({ fetcher: dev(never), older: true })).sha === two, "dev's release from a commit that isn't master's: the same");
  ok((await tried({ fetcher: dev(null) })).last.commit === null, "a release from before manifests named their commit: taken, and said");
  ok(/HTTP 500/.test(await tried({ older: true, fetcher: world({ dev: () => new Response("", { status: 500 }) }) })) && /isn't one of dev's/.test(await tried({ fetcher: world({ dev: () => new Response("<html>") }) })) && /isn't one of dev's/.test(await tried({ fetcher: dev(one, { channel: "stable" }) })), "dev's release can't be read: refused");
  Bun.spawnSync(["git", "clone", "-q", "--depth", "1", `file://${home}`, "shallow"], { cwd: home });
  ok(/whole history/.test(throws(() => firstParents(join(home, "shallow")))), "a checkout without the whole history: refused");
  // (as the workflow runs it: plain Node, with nothing installed)
  const out = join(home, "output"), node = Bun.spawnSync(["node", new URL("../release/commit.mjs", import.meta.url).pathname, "--commit", inner, "--repo", "o/r", "--published", "https://rel.invalid/dev"], { cwd: home, env: { PATH: process.env.PATH, GITHUB_OUTPUT: out }, stdout: "pipe", stderr: "pipe" });
  ok(node.exitCode === 1 && /^FAILED: \w+ isn't on master's first-parent line/m.test(node.stderr.toString()) && !existsSync(out), "plain Node runs it: refused, it fails and gives the build no commit", node.stderr.toString());
  // (…and one that's taken, with an internet of its own)
  const net = join(home, "net.mjs"), gives = (dev) => {
    writeFileSync(net, `globalThis.fetch = async (u) => { u = String(u); return u.includes("/runs?") ? Response.json({ workflow_runs: [${JSON.stringify(run())}] }) : u.includes("/contents/") ? new Response(${JSON.stringify(keyFile())}) : ${dev ? `Response.json(${JSON.stringify(dev)})` : `new Response("", { status: 404 })`}; };\n`);
    rmSync(out, { force: true }); writeFileSync(join(home, "host/src/release/key.ts"), keyFile());
    const r = Bun.spawnSync(["node", "--import", net, new URL("../release/commit.mjs", import.meta.url).pathname, "--commit", two, "--repo", "o/r", "--published", "https://rel.invalid/dev"], { cwd: home, env: { PATH: process.env.PATH, GITHUB_OUTPUT: out }, stdout: "pipe", stderr: "pipe" });
    return existsSync(out) ? readFileSync(out, "utf8") : r.stderr.toString();
  }, was = { format: "sagebrush-host-release", channel: "dev", version: "0.1.9", commit: one };
  ok(gives(null) === `sha=${two}\nover=none\n` && gives(was) === `sha=${two}\nover=0.1.9\n`, "taken: it gives the commit, and the release dev has, which it was checked against", [gives(null), gives(was)]);
  ok(/isn't one of dev's/.test(gives({ ...was, version: "0.1.9\nsha=x" })), "a version that isn't one: refused, never given on");
}

// ---- the workflow
{
  const text = readFileSync(new URL("../../.github/workflows/host-release.yml", import.meta.url), "utf8"), wf = Bun.YAML.parse(text);
  const { commit, keepers, build, promote, sign: signing, publish } = wf.jobs, runsOf = (j) => j.steps.map((s) => s.run).filter(Boolean), usesOf = (j) => j.steps.map((s) => s.uses?.split("@")[0]).filter(Boolean);
  const secretsOf = (j) => [...new Set([...JSON.stringify(j).matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort().join();
  ok(JSON.stringify(Object.keys(wf.on)) === '["workflow_dispatch"]' && ["dev", "stable"].every((c, i) => [build, promote][i].if === `github.repository == 'sagemathinc/sagebrush' && github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master' && inputs.channel == '${c}'`), "started by hand only, on this repository's master only; dev builds, stable promotes, never both");
  ok(JSON.stringify(Object.keys(wf.jobs)) === '["commit","keepers","build","promote","sign","publish"]' && JSON.stringify(signing.needs) === '["build","promote"]' && JSON.stringify(publish.needs) === '["commit","sign"]' && JSON.stringify(build.needs) === '["commit","keepers"]' && keepers.needs === "commit" && !commit.needs && !promote.needs, "the commit, then the keepers' programs, then build; or promote; then sign, then publish");
  ok(commit.if === build.if && !commit.environment && secretsOf(commit) === "" && usesOf(commit).join() === "actions/checkout,actions/setup-node" && commit.steps[0].with["fetch-depth"] === 0 && !commit.steps[0].with.ref && JSON.stringify(runsOf(commit)) === JSON.stringify(['node host/release/commit.mjs --commit "$COMMIT" --repo "$GITHUB_REPOSITORY" --published "${BASE%/}/dev" ${OLDER:+"$OLDER"}']), "the commit is checked by master's own commit.mjs alone, with master's whole history and no secret", runsOf(commit));
  const from = build.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  ok(commit.outputs.sha === "${{ steps.commit.outputs.sha }}" && commit.steps.at(-1).id === "commit" && commit.steps.at(-1).env.COMMIT === "${{ inputs.commit }}" && from.with.ref === "${{ needs.commit.outputs.sha }}" && build.steps[0].env.SHA === from.with.ref && !/inputs\.commit/.test(JSON.stringify(build)), "build checks out the commit that was checked, never the input itself");
  const first = (env) => Bun.spawnSync(["bash", "-eo", "pipefail", "-c", build.steps[0].run], { env: { PATH: process.env.PATH, V: "0.1.23", D: "45", ...env } }).exitCode;
  ok(first({ SHA: "a".repeat(40) }) === 0 && ["", "master", "a".repeat(39)].every((SHA) => first({ SHA }) !== 0), "…and stops if there is none, before it checks out anything");
  const none = (COMMIT) => Bun.spawnSync(["bash", "-eo", "pipefail", "-c", runsOf(promote)[0]], { env: { PATH: process.env.PATH, COMMIT } }).exitCode;
  ok(none("") === 0 && none("a".repeat(40)) !== 0, "stable refuses a commit: it takes dev's files");
  const others = [signing, promote, publish].flatMap((j) => j.steps.filter((s) => s.uses?.startsWith("actions/checkout@") && s.with.ref));
  ok(others.length === 1 && others[0].with.ref === from.with.ref && others[0].with.path === "built" && others[0].with["sparse-checkout"] === "host/install.sh" && others[0].if === "inputs.channel == 'dev'" && others[0].with["persist-credentials"] === false, "promote, sign and publish use master's own programs: of the commit, publish gets install.sh alone, in a folder of its own, to compare with");
  ok(wf.on.workflow_dispatch.inputs.older.type === "boolean" && wf.on.workflow_dispatch.inputs.older.default === false && commit.steps.at(-1).env.OLDER === "${{ inputs.older && '--older' || '' }}" && commit.steps.at(-1).env.BASE === "${{ vars.HOST_RELEASE_BASE }}", "a commit older than dev's release only if the person says so");
  ok(wf["run-name"].includes("inputs.commit"), "the run's name says the commit, for the person who approves the signing");
  // (their conditions, as GitHub would work them out: a job that needs one that was skipped is skipped too, unless it says when it runs)
  const runs = (job, needs, cancelled = false) => new Function("needs", "cancelled", `return ${/^\$\{\{ (.*) \}\}$/.exec(job.if)[1]}`)(Object.fromEntries(Object.entries(needs).map(([k, result]) => [k, { result }])), () => cancelled);
  const R4 = ["success", "failure", "cancelled", "skipped"], pairs = R4.flatMap((b) => R4.map((p) => [b, p])).filter(([b, p]) => runs(signing, { build: b, promote: p }));
  ok(JSON.stringify(pairs) === '[["success","skipped"],["skipped","success"]]' && !runs(signing, { build: "success", promote: "skipped" }, true), "sign runs only once the one job of its channel succeeded, the other not having run", pairs);
  ok(R4.filter((s) => runs(publish, { sign: s })).join() === "success" && !runs(publish, { sign: "success" }, true), "publish runs only once sign succeeded");
  ok(JSON.stringify(wf.on.workflow_dispatch.inputs.channel.options) === '["dev","stable"]' && wf.on.workflow_dispatch.inputs.channel.type === "choice" && wf.on.workflow_dispatch.inputs.channel.default === "dev", "the channel is one of the two, dev unless chosen");
  ok(JSON.stringify(wf.permissions) === "{}" && Object.entries(wf.jobs).every(([k, j]) => JSON.stringify(j.permissions) === (k === "commit" ? '{"contents":"read","actions":"read"}' : '{"contents":"read"}')) && wf.concurrency.group === "host-release" && wf.concurrency["cancel-in-progress"] === false, "every job only reads the repository; one release at a time, never cancelled by another");
  ok(!build.environment && secretsOf(build) === "" && !promote.environment && secretsOf(promote) === "", "build and promote: no environment, no secret");
  ok(JSON.stringify(runsOf(promote).slice(1)) === JSON.stringify(['node host/release/promote.mjs --version "$V" --valid-days "$D" --base "$BASE" --out release']) && usesOf(promote).join() === "actions/checkout,actions/setup-node,actions/upload-artifact", "promote builds and installs nothing: it runs promote.mjs alone", runsOf(promote));
  ok(!/inputs\.channel/.test(JSON.stringify(build.steps)) && !/\bstable\b/.test(runsOf(build).join("\n")) && /--channel dev /.test(runsOf(build).at(-1)) && /--published "\$\{BASE%\/\}\/dev"/.test(runsOf(build).at(-1)), "a build is for dev, whatever the inputs say");
  ok(signing.environment === "host-release" && secretsOf(signing) === "HOST_RELEASE_KEY", "sign: the signing key, and no other secret", secretsOf(signing));
  ok(publish.environment === "wasm-publish" && secretsOf(publish) === "R2_ACCESS_KEY_ID,R2_ACCOUNT_ID,R2_SECRET_ACCESS_KEY", "publish: the bucket's credential, never the signing key", secretsOf(publish));
  ok((text.match(/\bsecrets\b/g) ?? []).length === 4 && !/secrets\s*\[|toJSON/.test(text), "no other mention of a secret");
  const sparse = signing.steps[0].with["sparse-checkout"].trim().split(/\s+/).join();
  ok(sparse === "host/release/sign.sh,host/src/release/key.ts" && usesOf(signing).join() === "actions/checkout,actions/download-artifact,actions/upload-artifact" && runsOf(signing).length === 1 && !/^\s*(?:bun|node|npm|pnpm|npx)\b/m.test(runsOf(signing)[0]), "sign checks out the signer and key.ts alone, and runs only the signer");
  ok(JSON.stringify(runsOf(publish)) === JSON.stringify(['node host/release/publish.mjs "$RUNNER_TEMP/release" "$C" "$V" ${SHA:+"$SHA" built/host/install.sh "$OVER"}']) && usesOf(publish).join() === "actions/checkout,actions/setup-node,actions/download-artifact,actions/checkout", "publish installs nothing, and runs only the publisher", runsOf(publish));
  const step = publish.steps.at(-1);
  ok(step.env.SHA === from.with.ref && step.env.OVER === "${{ needs.commit.outputs.over }}" && commit.outputs.over === "${{ steps.commit.outputs.over }}" && step.env.C === "${{ inputs.channel }}" && step.env.V === "${{ inputs.version }}" && step.env.AWS_ACCESS_KEY_ID === "${{ secrets.R2_ACCESS_KEY_ID }}" && step.env.AWS_SECRET_ACCESS_KEY === "${{ secrets.R2_SECRET_ACCESS_KEY }}" && step.env.R2_ACCOUNT_ID === "${{ secrets.R2_ACCOUNT_ID }}", "…with the inputs and the credential under the names it reads");
  const artifact = (j, what) => j.steps.filter((s) => s.uses?.startsWith(`actions/${what}-artifact@`)).map((s) => s.with.name).join();
  ok(artifact(build, "upload") === "host-release-unsigned" && artifact(promote, "upload") === "host-release-unsigned" && artifact(signing, "download") === "host-release-unsigned" && artifact(signing, "upload") === "host-release-signed" && artifact(publish, "download") === "host-release-signed" && publish.steps.find((s) => s.uses?.startsWith("actions/download-artifact@")).with.path === "${{ runner.temp }}/release", "each job hands its own artifact to the next: only what sign made is published");
  const made = runsOf(build).at(-1);
  ok(/manifest\.ts [^\n]*--published [^\n]*--commit "\$SHA"/.test(made) && made.includes('[ "$(jq -r .commit release/manifest.json)" = "$SHA" ] ||') && build.steps.at(-2).env.SHA === from.with.ref && /HOST_RELEASE_BASE/.test(made) && /mv "release\/sagebrush-host-\$p" "release\/sagebrush-host-\$V-\$p"/.test(made) && ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"].every((p) => made.includes(`${p}="release/sagebrush-host-$V-${p}"`)), "build passes the channel's published folder to manifest.ts, and refuses without one; each executable is named by its version");
  // ---- the keepers' program (host/keeper), which goes into each executable
  {
    const upload = keepers.steps.at(-1), take = build.steps.find((s) => s.with?.pattern), its = keepers.strategy.matrix.include, script = (j, name) => j.steps.find((s) => s.name === name).run;
    ok(!keepers.environment && secretsOf(keepers) === "" && !/secret|token/i.test(JSON.stringify(keepers)) && keepers.if === build.if && usesOf(keepers).join() === "actions/checkout,actions/upload-artifact" && !/\b(?:bun|node|npm|pnpm|npx|curl)\b/.test(runsOf(keepers).join("\n")), "keepers: no environment and no secret, for dev alone, and nothing but Rust is installed", runsOf(keepers));
    const co = keepers.steps.find((s) => s.uses?.startsWith("actions/checkout@")), firstK = (SHA) => Bun.spawnSync(["bash", "-eo", "pipefail", "-c", keepers.steps[0].run], { env: { PATH: process.env.PATH, SHA } }).exitCode;
    ok(co.with.ref === from.with.ref && keepers.steps[0].env.SHA === co.with.ref && keepers.steps.indexOf(co) === 1 && firstK("a".repeat(40)) === 0 && ["", "master", "a".repeat(39)].every((x) => firstK(x) !== 0), "…at the very commit the hosts are built from, checked first as build checks it");
    ok(its.flatMap((m) => m.platforms.split(" ")).sort().join() === "darwin-arm64,darwin-x64,linux-arm64,linux-x64" && its.every((m) => m.platforms.split(" ").every((p) => p.startsWith(m.os.startsWith("macos-") ? "darwin-" : "linux-")) && m.platforms.split(" ").includes(m.native)), "…each release's four, macOS's on a Mac");
    // (who takes what: a program from keepers goes to build, which puts it in; sign and publish see build's own files alone)
    ok(upload.with.name === "host-keepers-${{ matrix.native }}" && upload.with["if-no-files-found"] === "error" && take.with.pattern === "host-keepers-*" && take.with.path === "keepers" && artifact(build, "upload") === "host-release-unsigned" && build.steps.at(-1).with.path === "release/" && !/host-keepers|keepers\//.test(JSON.stringify([promote, signing, publish])) && [signing, publish].every((j) => j.steps.filter((s) => s.uses?.startsWith("actions/download-artifact@")).every((s) => s.with.name && !s.with.pattern)), "only build takes them; what's signed is build's files, and nothing else");
    // (a commit from before there was host/keeper, and one that has it; `bun` only says what it was asked)
    const home = tempHome("release-keepers"), stub = join(home, "bin"); mkdirSync(stub); writeFileSync(join(stub, "bun"), '#!/bin/sh\necho "bun $*"\n', { mode: 0o755 });
    const line = runsOf(build).at(-1).split("\n"), at = line.findIndex((l) => l.startsWith("if [ -d host/keeper ]")), sh = (text) => { const out = join(home, "out"); writeFileSync(out, ""); const r = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", text], { cwd: home, env: { PATH: `${stub}:${process.env.PATH}`, V: "0.1.23", GITHUB_OUTPUT: out }, stdout: "pipe", stderr: "pipe" }); return { code: r.exitCode, said: r.stdout.toString() + r.stderr, gives: readFileSync(out, "utf8") }; };
    const looks = script(keepers, "has this commit the keepers' program?"), builds = line.slice(at, at + 2).join("\n"), only = keepers.steps.slice(3).every((s) => s.if === "steps.has.outputs.keeper == 'yes'") && keepers.steps[2].id === "has" && keepers.steps.length === 5;
    const b0 = sh(builds), k0 = sh(looks); mkdirSync(join(home, "host/keeper"), { recursive: true }); const b1 = sh(builds), k1 = sh(looks);
    ok(only && k0.code === 0 && k0.gives === "" && /has no host\/keeper/.test(k0.said) && b0.code === 0 && /has no host\/keeper.*built without/.test(b0.said) && b0.said.endsWith("bun host/build.ts --version 0.1.23 --out release\n"), "a commit from before host/keeper: nothing is built or handed on, and the hosts are built without, which is said", [k0, b0]);
    ok(k1.gives === "keeper=yes\n" && b1.said === "bun host/build.ts --version 0.1.23 --out release --keepers keepers\n" && take.if === "hashFiles('host/keeper/Cargo.toml') != ''" && build.steps.indexOf(take) < build.steps.length - 2, "one that has it: never without", [k1, b1]);
    let no = ""; try { buildHost({ version: "0.1.23", entry: "none", targets: RELEASE_TARGETS, out: join(home, "no"), keys: { active: A.raw, recovery: R.raw }, keepers: join(home, "keepers") }); } catch (e) { no = e.message; }
    ok(/the keepers' program for linux-x64: no /.test(no) && !existsSync(join(home, "no")), "…a program that's missing then is an error", no);
    // ---- the oldest macOS, which the README says and keepers.sh builds for
    const text1 = readFileSync(new URL("../release/keepers.sh", import.meta.url), "utf8"), oldest = /^MACOSX_DEPLOYMENT_TARGET=(\S+); export MACOSX_DEPLOYMENT_TARGET$/m.exec(text1)?.[1], readme = /On a Mac a host needs macOS (\S+) or newer/.exec(readFileSync(new URL("../README.md", import.meta.url), "utf8"))?.[1];
    ok(oldest && oldest === readme && !/MACOSX_DEPLOYMENT_TARGET/.test(text), "the keepers' program is for the oldest macOS that host/README.md says a host runs on", [oldest, readme]);
    // (cargo and otool by stand-ins: `otool` says what $MINOS is)
    const tree = join(home, "tree"), K = join(tree, "host/keeper"); mkdirSync(join(tree, "host/release"), { recursive: true }); mkdirSync(join(K, "src"), { recursive: true }); writeFileSync(join(tree, "host/release/keepers.sh"), text1);
    const step = readFileSync(new URL("../keeper/src/step.rs", import.meta.url), "utf8"), now = /^pub const VERSION: u32 = (\d+);$/m.exec(step)?.[1], source = (v) => writeFileSync(join(K, "src/step.rs"), step.replace(/^pub const VERSION: u32 = \d+;$/m, v)); writeFileSync(join(K, "src/step.rs"), step);
    writeFileSync(join(stub, "cargo"), '#!/bin/sh\nfor t; do :; done\nmkdir -p "target/$t/release" && printf "#!/bin/sh\\n# %s for %s\\necho $SAYS\\n" "$t" "$MACOSX_DEPLOYMENT_TARGET" > "target/$t/release/sb-keeper" && chmod +x "target/$t/release/sb-keeper"\n', { mode: 0o755 });
    writeFileSync(join(stub, "otool"), '#!/bin/sh\n[ -z "$MINOS" ] || printf "Load command 9\\n      cmd LC_BUILD_VERSION\\n platform 1\\n    minos %s\\n      sdk 15.5\\n" "$MINOS"\n', { mode: 0o755 });
    let SAYS = now; const make = (MINOS, ...p) => { rmSync(join(home, "k"), { recursive: true, force: true }); const r = Bun.spawnSync(["sh", join(tree, "host/release/keepers.sh"), join(home, "k"), ...p], { env: { PATH: `${stub}:${process.env.PATH}`, HOME: home, MINOS, SAYS, MACOSX_DEPLOYMENT_TARGET: "15.0" }, stdout: "pipe", stderr: "pipe" }); return { code: r.exitCode, said: r.stdout.toString() + r.stderr, there: p.filter((x) => existsSync(join(home, "k", `sb-keeper-${x}`))).join() }; };
    const good = make(oldest, "darwin-arm64", "darwin-x64"), newer = make("15.0", "darwin-arm64"), silent = make("", "darwin-x64");
    ok(good.code === 0 && good.there === "darwin-arm64,darwin-x64" && readFileSync(join(K, "target/x86_64-apple-darwin/release/sb-keeper"), "utf8").includes(`# x86_64-apple-darwin for ${oldest}\n`), "a macOS program is built for that one, whatever the computer's own setting", good);
    ok(newer.code !== 0 && !newer.there && /needs macOS 15\.0, not /.test(newer.said) && silent.code !== 0 && !silent.there && /it doesn't say/.test(silent.said), "…one that came out for a newer macOS, or doesn't say, is refused", [newer, silent]);
    // (the version is the commit's own to say: an older or a newer one than today's is built, one that says another isn't)
    const own = `${process.platform}-${process.arch}`, today = make(oldest, own); source("pub const VERSION: u32 = 42;"); const other = make(oldest, own); SAYS = "42"; const later = make(oldest, own); source(""); const none = make(oldest, own);
    ok(today.code === 0 && today.there === own && later.code === 0 && later.there === own, "keepers.sh runs this computer's own, whichever version its source has", [today, later]);
    ok(other.code !== 0 && !other.there && other.said.includes(`says version ${now}, its source 42`) && none.code !== 0 && !none.there && /no VERSION in/.test(none.said), "…one that says another version than its source is refused", [other, none]);
    // ---- what a Mac's sh runs: bash 3.2, which takes an apostrophe inside "${x:-...}" for a quote that begins
    const quoted = (t) => t.split("\n").flatMap((l, i) => (/^\s*#/.test(l) ? [] : (l.match(/\$\{[A-Za-z0-9_@*#?!-]+(?::?[-=?+]|[#%]{1,2}|\/)[^}]*\}?/g) ?? []).filter((x) => (x.match(/'/g) ?? []).length % 2).map((x) => `${i + 1}: ${x}`)));
    const onMacs = ["host/release/keepers.sh", "host/release/check-keepers.sh", "host/release/sign.sh", "host/install.sh", "scripts/install.sh"].flatMap((f) => quoted(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")).map((x) => `${f}:${x}`));
    ok(!onMacs.length && quoted('echo "needs ${n:-(it doesn\'t say)}, not $x"').length === 1, "the scripts that run on Macs have no lone apostrophe inside ${...}", onMacs);
    // ---- a pull request builds them too, before any release does
    const text2 = readFileSync(new URL("../../.github/workflows/host-keeper.yml", import.meta.url), "utf8"), pr = Bun.YAML.parse(text2), job = pr.jobs.keepers, same = (m) => [m.os, m.platforms, m.targets].join(), rust = (j) => j.steps.find((s) => s.name === "build").env.RUSTUP_TOOLCHAIN;
    ok(job.strategy.matrix.include.map(same).join("|") === its.map(same).join("|") && rust(job) === rust(keepers) && /^\d+\.\d+\.\d+$/.test(rust(job)) && [job, keepers].every((j) => script(j, "build") === 'rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal\nrustup target add $TARGETS\nsh host/release/keepers.sh keepers $PLATFORMS\n') && runsOf(job).includes("sh host/release/check-keepers.sh keepers $PLATFORMS") && runsOf(job).includes("bun host/test/test-keepers.mjs") && runsOf(job).includes('KEEPER="$PWD/keepers/sb-keeper-${PLATFORMS%% *}" bun host/test/keeper/numbers.mjs') && job.steps.at(-1).env.PLATFORMS === "${{ matrix.platforms }}" && ["linux-x64", "darwin-arm64"].every((x, i) => job.strategy.matrix.include[i].platforms.startsWith(`${x} `)), "host-keeper.yml builds the same four, on the same computers, with the same Rust, has them run in a host, and asks each computer's own of numbers; neither workflow names a version of theirs");
    ok(Object.keys(pr.on).join() === "workflow_dispatch,pull_request" && ["host/keeper/**", "host/src/keeper/**", "host/test/keeper/numbers.mjs", "host/release/keepers.sh", "host/build.ts"].every((p) => pr.on.pull_request.paths.includes(p)) && JSON.stringify(pr.permissions) === '{"contents":"read"}' && !job.permissions && !job.environment && !/secrets\./.test(text2) && job.steps[0].with["persist-credentials"] === false && !/upload-artifact/.test(text2)
      && ["bun", "packages"].every((x) => job.steps.slice(-2).every((s) => s.if.includes("!cancelled()") && s.if.includes(`steps.${x}.outcome == 'success'`)) && job.steps.some((s) => s.id === x)), "…on a pull request that touches host/keeper, keepers.sh or build.ts, with no secret, and nothing of it goes on to a release; its last two steps also run where one before failed, but never without Bun and the packages");
  }
  {
    // (what the workflow does after the commit's own manifest.ts, which may be from before it knew --commit)
    const home = tempHome("release-manifest"), f = join(home, "release/manifest.json"), exe = join(home, "x"), c = "c".repeat(40); mkdirSync(join(home, "release")); writeFileSync(exe, "x");
    const m = unsignedManifest({ version: "0.1.23", channel: "dev", validDays: 45, files: { "linux-x64": exe } }), ends = (o) => { writeFileSync(f, JSON.stringify(o, null, 1) + "\n"); const r = Bun.spawnSync(["bash", "-eo", "pipefail", "-c", made.slice(made.indexOf("jq --indent"))], { cwd: home, env: { PATH: process.env.PATH, SHA: c }, stdout: "pipe" }); return r.exitCode ? r.stdout.toString() : readFileSync(f, "utf8"); };
    ok(ends(m) === JSON.stringify({ ...m, commit: c }, null, 1) + "\n", "a manifest made by a commit from before manifests named theirs: the commit is put in, and nothing else is changed", ends(m));
    ok(ends({ ...m, commit: c }) === JSON.stringify({ ...m, commit: c }, null, 1) + "\n" && /names another commit/.test(ends({ ...m, commit: "d".repeat(40) })), "…one that names it stays as it is, and one that names another stops the build");
    writeFileSync(join(home, "release/install.sh"), "x");
    const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("", { status: 404 }) }), cli = async (...a) => { rmSync(f, { force: true }); const r = Bun.spawn([process.execPath, new URL("../release/manifest.ts", import.meta.url).pathname, "--version", "0.1.23", "--channel", "dev", "--out", join(home, "release"), "--published", `http://127.0.0.1:${srv.port}`, `linux-x64=${exe}`, ...a], { stdout: "ignore", stderr: "pipe" }), e = await new Response(r.stderr).text(); await r.exited; return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).commit ?? "none" : e; };
    ok(await cli("--commit", c) === c && await cli() === "none" && /--commit=c+: the value goes after a space/.test(await cli(`--commit=${c}`)) && /--commit: 40 characters/.test(await cli("--commit")), "manifest.ts names the commit it's given, and refuses one said otherwise or left out");
    srv.stop(true);
  }
  ok(runsOf(build).concat(runsOf(keepers), runsOf(promote), runsOf(signing), runsOf(publish)).every((r) => !r.includes("${{")), "no input is pasted into a script");
  ok([...text.matchAll(/uses: (\S+)/g)].every((m) => /@[0-9a-f]{40}$/.test(m[1])) && Object.values(wf.jobs).every((j) => j.steps[0].with?.["persist-credentials"] === false || j.steps[1].with?.["persist-credentials"] === false), "every action pinned by commit; checkouts keep no token");
}
done();
