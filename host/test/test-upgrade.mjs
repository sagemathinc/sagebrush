// Upgrades (host/src/release/upgrade.ts, admin.ts): the release keys (the active key, the recovery key's statements:
// a rollover, a revocation, a replayed older statement), the signed manifest and what's refused (another key, another
// channel, expired, a downgrade), the install layout and its atomic switches, a pending upgrade's health and its rollback, draining, verified downloads, the updater, and the
// admin endpoint's upgrade (only under a service; it drains, switches, records the pending upgrade and exits 75).
//   bun host/test/test-upgrade.mjs
// ci: checks.1 order=66 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startAdmin } from "../src/release/admin.ts";
import { PRODUCTION, PROTOTYPE_KEY, builtInChannel, builtInKeys } from "../src/release/key.ts";
import {
  Drain, FORMAT, KEYS_FORMAT, MAX_ATTEMPTS, acceptStatement, acceptedKeys, savedStatement, verifyKeyStatement, RESTART_CODE, Updater, compareVersions, downloadVerified, exeOf, installedVersions, isInstalled, layout,
  linkVersion, markHealthy, platformKey, readNote, readPending, signManifest, startupCheck, switchTo, verifyManifest, writePending,
} from "../src/release/upgrade.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("upgrade");
const keys = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privateKey, raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") };
};
const K = keys(), OTHER = keys(), R = keys(), K2 = keys();
const sha = (b) => createHash("sha256").update(b).digest("hex");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const NOW = Date.now();
const manifest = (version, files, extra = {}) => Buffer.from(JSON.stringify({ format: FORMAT, channel: "dev", version, created: iso(NOW - 86_400_000), valid_until: iso(NOW + 30 * 86_400_000), files, ...extra }, null, 1) + "\n");
const DEV = { channel: "dev" };
const signed = (bytes, k = K) => signManifest(bytes, k.privateKey);
const entry = (name, bytes) => ({ name, sha256: sha(bytes), size: bytes.length });

// ---- versions
ok(compareVersions("0.1.2", "0.1.10") < 0 && compareVersions("1.0.0", "0.9.9") > 0 && compareVersions("0.1.3", "0.1.3") === 0, "versions compare by number, not as text");
ok(compareVersions("0.1.0-dev", "0.1.0") < 0 && compareVersions("0.1.1", "0.1.0-dev") > 0, "a pre-release is older than its release");
ok(Number.isNaN(compareVersions("0.1", "0.1.0")) && Number.isNaN(compareVersions("v0.1.0", "0.1.0")), "something that isn't a version compares as NaN");
ok(platformKey("linux", "x64") === "linux-x64" && platformKey("win32", "x64") === "windows-x64" && platformKey("darwin", "arm64") === "darwin-arm64", "platform keys");
const bk = builtInKeys();
ok(bk.active === PRODUCTION.active && bk.recovery === PRODUCTION.recovery && builtInChannel() === "dev", "a source run has the production keys (unset for now) and the dev channel");
ok(bk.active !== PROTOTYPE_KEY && bk.recovery !== PROTOTYPE_KEY, "the prototype's key is never a built-in key");
const installSh = readFileSync(new URL("../install.sh", import.meta.url), "utf8");
ok(installSh.includes('\nACTIVE_KEY=""\n') && installSh.includes('\nRECOVERY_KEY=""\n') && !installSh.includes(PROTOTYPE_KEY), "the repository's install.sh has no keys (a release fills in the production ones)");

// ---- the manifest
const exe = Buffer.from("#!/bin/sh\necho new\n");
const files = { [platformKey()]: entry(`sagebrush-host-${platformKey()}`, exe) };
const m2 = manifest("0.1.2", files);
let v = verifyManifest(m2, signed(m2), K.raw, "0.1.1", DEV);
ok(v.ok && v.manifest.version === "0.1.2" && v.manifest.files[platformKey()].sha256 === sha(exe), "a signed, newer manifest is accepted", v);
ok(!verifyManifest(m2, signed(m2, OTHER), K.raw, "0.1.1", DEV).ok, "signed by another key: refused");
const tampered = Buffer.from(m2.toString().replace("0.1.2", "0.1.9"));
ok(/signature/.test(verifyManifest(tampered, signed(m2), K.raw, "0.1.1", DEV).why), "a manifest changed after signing: refused");
ok(!verifyManifest(m2, "not base64!", K.raw, "0.1.1", DEV).ok && !verifyManifest(m2, Buffer.alloc(32).toString("base64"), K.raw, "0.1.1", DEV).ok, "a signature that isn't 64 bytes of base64: refused");
v = verifyManifest(m2, signed(m2), K.raw, "0.1.2", DEV);
ok(!v.ok && v.upToDate && /running/.test(v.why), "the version running: up to date, not an upgrade", v);
v = verifyManifest(m2, signed(m2), K.raw, "0.1.5", DEV);
ok(!v.ok && v.upToDate && /never downgraded/.test(v.why), "an older version: never a downgrade", v);
const bad = (what, files, extra) => { const b = manifest("0.1.2", files, extra); const r = verifyManifest(b, signed(b), K.raw, "0.1.1", DEV); ok(!r.ok && !r.upToDate, what, r); };
bad("a path as a file name: refused", { [platformKey()]: { ...files[platformKey()], name: "../evil" } });
bad("no sha256: refused", { [platformKey()]: { ...files[platformKey()], sha256: "x" } });
bad("a size over the cap: refused", { [platformKey()]: { ...files[platformKey()], size: 500 << 20 } });
bad("a size that isn't a whole number: refused", { [platformKey()]: { ...files[platformKey()], size: 1.5 } });
bad("a strange platform key: refused", { "Linux X64": files[platformKey()] });
bad("tools that aren't a map: refused", files, { tools: [] });
const withTools = manifest("0.1.2", files, { tools: { "sb-cloud": { [platformKey()]: entry("sb-cloud", exe) } } });
ok(verifyManifest(withTools, signed(withTools), K.raw, "0.1.1", DEV).ok, "a later release's well-formed tools: accepted, and ignored");
const wrongFormat = Buffer.from(JSON.stringify({ format: "other", version: "0.1.2", files }));
ok(/format/.test(verifyManifest(wrongFormat, signed(wrongFormat), K.raw, "0.1.1", DEV).why), "another format: refused");
const big = Buffer.alloc(70 << 10, 32);
ok(/too big/.test(verifyManifest(big, signed(big), K.raw, "0.1.1", DEV).why), "a manifest over 64 KB: refused before parsing");
v = verifyManifest(m2, signed(m2), K.raw, "0.1.1", { channel: "stable" });
ok(!v.ok && /dev channel, not this host's stable/.test(v.why), "a manifest for the other channel: refused", v);
const expired = manifest("0.1.2", files, { created: iso(NOW - 40 * 86_400_000), valid_until: iso(NOW - 86_400_000) });
v = verifyManifest(expired, signed(expired), K.raw, "0.1.1", DEV);
ok(!v.ok && /expired/.test(v.why) && !v.upToDate, "an expired manifest (replayed, or updates frozen): refused, not 'up to date'", v);
const forever = manifest("0.1.2", files, { valid_until: iso(NOW + 500 * 86_400_000) });
ok(/too long/.test(verifyManifest(forever, signed(forever), K.raw, "0.1.1", DEV).why), "a manifest claiming validity for more than 400 days: refused");
const noSpan = manifest("0.1.2", files, { valid_until: undefined });
ok(/time span/.test(verifyManifest(noSpan, signed(noSpan), K.raw, "0.1.1", DEV).why), "no valid_until: refused");
ok(/no release key/.test(verifyManifest(m2, signed(m2), [], "0.1.1", DEV).why), "a host with no key built in accepts nothing");
v = verifyManifest(m2, signed(m2, K2), [K.raw, K2.raw], "0.1.1", DEV);
ok(v.ok, "a manifest signed by any accepted active key (after a rollover: the next one) is accepted", v);

// ---- key statements, by the recovery key
const statement = (seq, active, revoked = []) => Buffer.from(JSON.stringify({ format: KEYS_FORMAT, seq, active, revoked }));
const S2 = statement(2, [K2.raw], [K.raw]);
let kv = verifyKeyStatement(S2, signed(S2, R), R.raw);
ok(kv.ok && kv.statement.seq === 2 && kv.statement.active[0] === K2.raw, "a key statement signed by the recovery key is accepted", kv);
ok(!verifyKeyStatement(S2, signed(S2, K), R.raw).ok, "a key statement signed by an active key (not the recovery key): refused");
ok(!verifyKeyStatement(S2, signed(S2, R), "").ok, "a host without a recovery key accepts no statement");
const both = statement(3, [K.raw], [K.raw]);
ok(/both accepts and revokes/.test(verifyKeyStatement(both, signed(both, R), R.raw).why), "a statement that accepts and revokes the same key: refused");
const none = statement(3, []);
ok(!verifyKeyStatement(none, signed(none, R), R.raw).ok, "a statement with no active key: refused");
const KD = join(tempHome("sbkeys-"), "host");
const BI = { active: K.raw, recovery: R.raw };
const warned = [];
ok(JSON.stringify(acceptedKeys(KD, BI)) === JSON.stringify([K.raw]) && savedStatement(KD, R.raw) === null, "with no statement, the built-in active key is the one accepted");
const asRec = statement(3, [R.raw]);
ok(/recovery key as an active key/.test(verifyKeyStatement(asRec, signed(asRec, R), R.raw).why), "a statement naming the recovery key as active (merging the two roles): refused");
ok(acceptStatement(KD, S2, signed(S2, R), R.raw) && JSON.stringify(acceptedKeys(KD, BI)) === JSON.stringify([K2.raw]), "after the rollover statement (active: K2, revoked: K1), only K2 is accepted");
ok(readFileSync(join(KD, "state", "release-keys.json")).equals(S2), "the statement is kept verbatim, with its signature");
ok(!verifyManifest(m2, signed(m2, K), acceptedKeys(KD, BI), "0.1.1", DEV).ok, "…so a manifest signed by the old key is refused");
const S1 = statement(1, [K.raw]);
ok(!acceptStatement(KD, S1, signed(S1, R), R.raw) && savedStatement(KD, R.raw).seq === 2, "a replayed older statement (a lower seq) changes nothing");
ok(!acceptStatement(KD, S2, signed(S2, K), R.raw), "a statement that doesn't verify is never kept");
// (tampering with what's kept, as anything running as this user could: ignored, the built-in key used, loudly)
const kept = join(KD, "state", "release-keys.json");
writeFileSync(kept, S2.toString().replace(`"active":["${K2.raw}"]`, `"active":["${K2.raw}","${OTHER.raw}"]`));
ok(JSON.stringify(acceptedKeys(KD, BI, (l) => warned.push(l))) === JSON.stringify([K.raw]) && warned.some((l) => /WARNING.*doesn't verify/.test(l)), "a tampered kept statement (an added key) is ignored: only the built-in key is accepted, with a loud warning", warned);
writeFileSync(kept, S2);
ok(JSON.stringify(acceptedKeys(KD, BI)) === JSON.stringify([K2.raw]), "the statement as it was verifies again");
ok(((await import("node:fs")).statSync(join(KD, "state", "release-keys.json")).mode & 0o077) === 0, "the accepted statement is kept in a private file");

// ---- the layout
const D = join(tempHome("sbupg-"), "host");
const put = (ver, body = `#!/bin/sh\necho ${ver}\n`) => { mkdirSync(join(D, "versions", ver), { recursive: true }); writeFileSync(exeOf(D, ver), body, { mode: 0o755 }); };
put("0.1.1"); put("0.1.2");
ok(!isInstalled(D), "nothing current yet: not installed");
let r = switchTo(D, "0.1.1");
ok(r.from === null && linkVersion(layout(D).current) === "0.1.1" && readlinkSync(layout(D).current) === "../versions/0.1.1/sagebrush-host", "current points at a version, by a relative link");
r = switchTo(D, "0.1.2");
ok(r.from === "0.1.1" && linkVersion(layout(D).current) === "0.1.2" && linkVersion(layout(D).previous) === "0.1.1", "switching keeps what was current as previous");
let threw = false; try { switchTo(D, "0.1.7"); } catch { threw = true; }
ok(threw && linkVersion(layout(D).current) === "0.1.2", "a version that isn't there: refused, current unchanged");
threw = false; try { switchTo(D, "../x"); } catch { threw = true; }
ok(threw, "not a version: refused");
ok(JSON.stringify(installedVersions(D)) === '["0.1.2","0.1.1"]', "installed versions, newest first");

// ---- a pending upgrade
ok(startupCheck(D, "0.1.2").action === "none", "no pending upgrade: nothing to do");
writePending(D, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
let s = startupCheck(D, "0.1.2");
ok(s.action === "trial" && s.attempts === 1 && readPending(D).attempts === 1, "the new version's first start is a trial");
for (let i = 2; i <= MAX_ATTEMPTS; i++) startupCheck(D, "0.1.2");
s = startupCheck(D, "0.1.2");
ok(s.action === "rolled-back" && s.from === "0.1.1" && linkVersion(layout(D).current) === "0.1.1" && !readPending(D), `a start past ${MAX_ATTEMPTS} attempts rolls back to where it came from`, s);
ok(readNote(D)?.kind === "rolled-back" && /0\.1\.2 failed/.test(readNote(D).text), "and leaves a note saying so");
switchTo(D, "0.1.2");
writePending(D, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
startupCheck(D, "0.1.2");
ok(markHealthy(D, "0.1.2") && !readPending(D) && readNote(D).kind === "upgraded" && /upgraded from 0\.1\.1 to 0\.1\.2/.test(readNote(D).text), "the host up: the upgrade succeeded, with a note");
ok(!markHealthy(D, "0.1.2"), "healthy twice: the second does nothing");
writePending(D, { from: "0.1.1", to: "0.1.9", attempts: 0, at: Date.now() });
ok(startupCheck(D, "0.1.2").action === "none" && !readPending(D), "a pending upgrade to another version is over");
writePending(D, { from: "0.0.9", to: "0.1.2", attempts: MAX_ATTEMPTS, at: Date.now() });
s = startupCheck(D, "0.1.2");
ok(s.action === "none" && readNote(D).kind === "failed" && linkVersion(layout(D).current) === "0.1.2", "nothing to roll back to: a note, and the version stays");

// ---- draining
let busy = 2, interrupted = 0;
let drain = new Drain({ busy: () => busy, when: "idle", interrupt: () => interrupted++, pollMs: 10 });
setTimeout(() => { busy = 0; }, 60);
ok(await drain.wait() === "drained" && interrupted === 0, "idle: waits for the running turns to end, interrupting none");
busy = 1;
drain = new Drain({ busy: () => busy, when: "now", interrupt: () => interrupted++, pollMs: 10, graceMs: 50 });
ok(await drain.wait() === "drained" && interrupted === 1, "now: interrupts, and is done after its grace even if a turn lingers");
drain = new Drain({ busy: () => 1, when: "idle", pollMs: 10 });
setTimeout(() => drain.cancel(), 30);
ok(await drain.wait() === "cancelled", "a drain can be cancelled");

// ---- downloads and the updater, from a local release folder
const release = {};
let served = 0, slow = false;
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
  const name = new URL(req.url).pathname.slice(1);
  served++;
  if (slow && name.startsWith("sagebrush-host")) return new Response(new ReadableStream({ async start(c) { c.enqueue(new Uint8Array(4)); await Bun.sleep(400); c.close(); } }));
  return name in release ? new Response(release[name]) : new Response("no", { status: 404 });
} });
const base = `http://127.0.0.1:${srv.port}`;
const dl = join(D, "dl", "x");
release["good"] = exe;
await downloadVerified(`${base}/good`, entry("good", exe), dl);
ok(readFileSync(dl).equals(exe) && !existsSync(`${dl}.part`), "a download whose sha256 matches is put in place");
for (const [what, e] of [["a wrong sha256", { ...entry("good", exe), sha256: "0".repeat(64) }], ["a smaller stated size", { ...entry("good", exe), size: exe.length - 1 }], ["a bigger stated size", { ...entry("good", exe), size: exe.length + 5 }]]) {
  const dest = join(D, "dl", "y");
  let err = ""; try { await downloadVerified(`${base}/good`, e, dest); } catch (x) { err = String(x?.message ?? x); }
  ok(err && !existsSync(dest) && !existsSync(`${dest}.part`), `${what}: refused, nothing left behind`, err);
}
slow = true;
let err = ""; try { await downloadVerified(`${base}/sagebrush-host-x`, entry("x", Buffer.alloc(8)), join(D, "dl", "z"), { idleMs: 100 }); } catch (x) { err = String(x?.message ?? x); }
ok(/stalled/.test(err), "a download that stalls is given up", err);
slow = false;

const U = join(tempHome("sbupd-"), "host");
const exe3 = Buffer.from("#!/bin/sh\necho 0.1.3\n");
const m3files = { [platformKey()]: entry(`sagebrush-host-${platformKey()}`, exe3) };
const m3 = manifest("0.1.3", m3files);
release["manifest.json"] = m3; release["manifest.sig"] = signed(m3); release[`sagebrush-host-${platformKey()}`] = exe3;
const statuses = [];
let u = new Updater({ dir: U, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev", onStatus: (x) => statuses.push(x.status) });
let st = await u.check();
ok(st.ready === "0.1.3" && readFileSync(exeOf(U, "0.1.3")).equals(exe3) && statuses.includes("downloading 0.1.3"), "the updater downloads a newer signed release, and says it's ready", st);
ok(!isInstalled(U), "and installs nothing");
st = await u.check();
ok(st.ready === "0.1.3" && statuses.filter((x) => x === "downloading 0.1.3").length === 1, "checking again: the same bytes aren't downloaded again");
ok(new Updater({ dir: U, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).ready === "0.1.3", "a new updater finds the version already downloaded");
ok(readFileSync(join(U, "versions", "0.1.3", "manifest.json")).equals(m3) && existsSync(join(U, "versions", "0.1.3", "manifest.sig")), "the download's manifest is kept beside it, as it came");
// (a downloaded version is re-checked against the accepted keys before it's offered or installed)
const RV = join(tempHome("sbrev-"), "h");
const uk = () => new Updater({ dir: RV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" });
st = await uk().check();
ok(st.ready === "0.1.3", "(downloaded under K1)");
const revoke = statement(5, [K2.raw], [K.raw]);
ok(acceptStatement(RV, revoke, signed(revoke, R), R.raw), "(then a statement revoking K1 is accepted)");
let ur = uk();
ok(ur.ready === undefined && !existsSync(join(RV, "versions", "0.1.3")), "a version downloaded under a key revoked since isn't ready, and is removed", ur.snapshot());
const XV = join(tempHome("sbexp-"), "h");
st = await new Updater({ dir: XV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
const old = manifest("0.1.3", m3files, { created: iso(NOW - 40 * 86_400_000), valid_until: iso(NOW - 60_000) });
writeFileSync(join(XV, "versions", "0.1.3", "manifest.json"), old); writeFileSync(join(XV, "versions", "0.1.3", "manifest.sig"), signed(old));
ur = new Updater({ dir: XV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" });
ok(ur.ready === undefined && !existsSync(join(XV, "versions", "0.1.3")), "a version whose kept manifest has expired isn't ready, and is removed");
const CV = join(tempHome("sbchan-"), "h");
st = await new Updater({ dir: CV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ur = new Updater({ dir: CV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "stable" });
ok(ur.ready === undefined && !existsSync(join(CV, "versions", "0.1.3")), "a version kept for another channel isn't ready for this one");
const NV = join(tempHome("sbnos-"), "h");
mkdirSync(join(NV, "versions", "0.1.3"), { recursive: true }); writeFileSync(exeOf(NV, "0.1.3"), exe3, { mode: 0o755 });
ok(new Updater({ dir: NV, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).ready === undefined, "a version without its kept manifest isn't ready");
release["manifest.sig"] = signed(m3, OTHER);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(/^error .*signature/.test(st.status) && !st.ready, "a manifest signed by another key: an error, nothing downloaded", st);
release["manifest.sig"] = signed(m3);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev", failed: () => "0.1.3" }).check();
ok(/rolled back here/.test(st.status) && !st.ready, "a version rolled back here isn't offered again", st);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev", platform: "plan9-mips" }).check();
ok(/no build for plan9-mips/.test(st.status), "no build for this platform: says so", st);
release[`sagebrush-host-${platformKey()}`] = Buffer.from("#!/bin/sh\necho 9.9.9\n"); // (the same size, other bytes)
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(/^error .*sha256/.test(st.status) && !st.ready, "an executable that isn't the manifest's: refused", st);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => undefined, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(st.status === "no update URL" && st.url === false, "no update URL: nothing checked");
// (key statements fetched before the manifest: a rollover to K2, a statement not by the recovery key)
release[`sagebrush-host-${platformKey()}`] = exe3;
const m3by2 = m3;
release["manifest.sig"] = signed(m3by2, K2);
const UK = join(tempHome("sbupd-"), "h");
st = await new Updater({ dir: UK, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(/^error .*signature/.test(st.status), "a manifest signed by a key the host doesn't accept yet: refused", st);
release["keys.json"] = S2; release["keys.sig"] = signed(S2, R);
st = await new Updater({ dir: UK, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(st.ready === "0.1.3" && savedStatement(UK, R.raw)?.seq === 2, "with the recovery key's statement served beside it (active: K2), the K2-signed release is accepted, and the statement kept", st);
release["keys.sig"] = signed(S2, K);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" }).check();
ok(/^error .*recovery key/.test(st.status) && !st.ready, "a key statement not signed by the recovery key stops the check", st);
delete release["keys.json"]; delete release["keys.sig"];
release["manifest.sig"] = signed(m3);
st = await new Updater({ dir: join(tempHome("sbupd-"), "h"), version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "stable" }).check();
ok(/stable/.test(st.status) && !st.ready, "a host on the stable channel refuses the dev channel's release", st);
put("0.0.5");
const D2 = D;
switchTo(D2, "0.1.2"); switchTo(D2, "0.1.1"); switchTo(D2, "0.1.2");
u = new Updater({ dir: D2, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: "dev" });
u.prune();
ok(!existsSync(join(D2, "versions", "0.0.5")) && existsSync(exeOf(D2, "0.1.1")) && existsSync(exeOf(D2, "0.1.2")), "old versions are pruned; current and previous are kept");
srv.stop(true);

// ---- the admin endpoint
const A = join(tempHome("sbadm-"), "host");
const putA = (ver) => { mkdirSync(join(A, "versions", ver), { recursive: true }); writeFileSync(exeOf(A, ver), "#!/bin/sh\n", { mode: 0o755 }); };
putA("0.1.2"); putA("0.1.3"); switchTo(A, "0.1.2");
const chats = { n: 1, interrupted: 0, paused: null, busy() { return this.n; }, interruptAll() { this.interrupted++; this.n = 0; } };
let releasable = true;
const ready = { ready: "0.1.3", snapshot: () => ({ version: "0.1.2", status: "ready 0.1.3", ready: "0.1.3", url: true }), check: async () => {}, recheck: () => "0.1.3", releasable: () => releasable };
const exits = [];
const call = async (adm, path, body, auth) => {
  const a = JSON.parse(readFileSync(layout(A).admin, "utf8"));
  const res = await fetch(`http://127.0.0.1:${a.port}/admin/${path}`, { method: "POST", headers: { authorization: auth ?? `Bearer ${a.token}` }, body: JSON.stringify(body ?? {}) });
  return { status: res.status, json: res.ok ? await res.json() : null };
};
let adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: false, exit: (c) => exits.push(c) });
const af = layout(A).admin;
ok(existsSync(af) && (Bun.file(af).size > 0) && ((await import("node:fs")).statSync(af).mode & 0o077) === 0, "the admin endpoint's address and token are in a file only this user can read");
ok((await call(adm, "status", {}, "Bearer wrong")).status === 403 && (await call(adm, "status", {}, "")).status === 403, "no token, or a wrong one: refused");
let a = await call(adm, "status");
ok(a.status === 200 && a.json.version === "0.1.2" && a.json.ready === "0.1.3" && a.json.service === false, "status: the version, what's ready, whether under a service", a.json);
a = await call(adm, "upgrade", { when: "idle" });
ok(a.json.ok === false && /service/.test(a.json.error) && chats.paused === null, "not under a service: an upgrade is refused (nothing would start the host again)", a.json);
adm.stop();
ok(!existsSync(af), "stopping removes the admin file");
adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: true, exit: (c) => exits.push(c) });
a = await call(adm, "upgrade", { when: "idle" });
ok(a.json.ok && a.json.to === "0.1.3" && a.json.waiting === 1 && /restarting/.test(chats.paused), "under a service: the upgrade starts, waits for the running turn, and takes no new messages", a.json);
a = await call(adm, "upgrade", { cancel: true });
ok(a.json.ok && a.json.cancelled && chats.paused === null && linkVersion(layout(A).current) === "0.1.2", "cancelled: messages are taken again, nothing switched");
releasable = false;
a = await call(adm, "upgrade", { when: "now" });
await until(() => chats.paused === null, 5000);
ok(a.json.ok && exits.length === 0 && linkVersion(layout(A).current) === "0.1.2" && chats.paused === null, "a version that no longer checks out just before the switch isn't installed: nothing switched, messages taken again");
releasable = true;
chats.n = 1; chats.interrupted = 0;
a = await call(adm, "upgrade", { when: "idle" });
a = await call(adm, "upgrade", { when: "now" });
await until(() => exits.length > 0, 5000);
ok(exits[0] === RESTART_CODE && chats.interrupted === 1, "now: the running turn is interrupted, and the host exits 75 for its service", exits);
ok(linkVersion(layout(A).current) === "0.1.3" && linkVersion(layout(A).previous) === "0.1.2", "current is switched before the exit");
const p = readPending(A);
ok(p && p.from === "0.1.2" && p.to === "0.1.3" && p.attempts === 0, "the pending upgrade is recorded, for the new version's health check", p);
adm.stop();
adm = startAdmin({ dir: A, version: "0.1.3", chats: { ...chats, n: 0, paused: null, busy: () => 0, interruptAll() {} }, updater: null, service: true, exit: (c) => exits.push(c) });
a = await call(adm, "upgrade", { rollback: true, when: "idle" });
await until(() => exits.length > 1, 5000);
ok(a.json.ok && a.json.to === "0.1.2" && exits[1] === RESTART_CODE && linkVersion(layout(A).current) === "0.1.2", "a rollback goes to previous the same way", a.json);
a = await call(adm, "upgrade", {});
adm.stop();
adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: null, service: true, exit: () => {} });
a = await call(adm, "upgrade", {});
ok(a.json.ok === false && /no new version/.test(a.json.error), "nothing downloaded: nothing to upgrade to", a.json);
adm.stop();

done();
