// Upgrades (host/src/release/upgrade.ts, admin.ts): the release keys (the active key, the recovery key's statements:
// a rollover, a revocation, a replayed older statement), the signed manifest and what's refused (another key, another
// channel, expired, a downgrade), the install layout and its atomic switches, a pending upgrade's health and its rollback, draining, verified downloads, the updater, and the
// admin endpoint's upgrade (only under a service; it drains, switches, records the pending upgrade and exits 75).
//   bun host/test/test-upgrade.mjs
// ci: checks.1 order=66 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startAdmin } from "../src/release/admin.ts";
import { adminCall, checkDone, checkStatus, makePrivateFolder, oldHost, socketFolders } from "../src/release/ask.ts";
import { PRODUCTION, PROTOTYPE_KEY, builtInKeys } from "../src/release/key.ts";
import { startFailed, trialWaits } from "../src/release/upgrade.ts";
import {
  Drain, FORMAT, KEYS_FORMAT, MAX_ATTEMPTS, acceptStatement, acceptedKeys, savedStatement, verifyKeyStatement, RESTART_CODE, Updater, compareVersions, downloadVerified, exeOf, installedVersions, isInstalled, layout,
  linkVersion, markHealthy, platformKey, readFailed, readNote, readPending, signManifest, startupCheck, switchTo, verifyManifest, writeNote, writePending,
} from "../src/release/upgrade.ts";
import { upgradeCli } from "../src/release/service.ts";
import { check, freePort, tempHome, until } from "./kit.mjs";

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
ok(bk.active === PRODUCTION.active && bk.recovery === PRODUCTION.recovery, "a source run has the production keys");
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
ok(!v.ok && /dev channel, not this one's stable/.test(v.why), "a manifest for the other channel: refused", v);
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

// ---- a folder in which nothing can be written, as on a full disk: that is no reason not to start
if (process.getuid?.() !== 0) {
  const F = join(D, "full");
  for (const v of ["0.1.1", "0.1.2"]) { mkdirSync(join(F, "versions", v), { recursive: true }); writeFileSync(exeOf(F, v), "", { mode: 0o755 }); }
  mkdirSync(join(F, "bin")); switchTo(F, "0.1.1"); switchTo(F, "0.1.2");
  writeNote(F, { kind: "rolled-back", from: "0.1.1", to: "0.1.2", at: Date.now(), text: "an earlier try failed: its reason" });
  writePending(F, { from: "0.1.1", to: "0.1.2", attempts: 0, at: 1 });
  chmodSync(F, 0o500);
  const said = [];
  for (let i = 0; i < MAX_ATTEMPTS; i++) { let r; try { r = startupCheck(F, "0.1.2"); } catch (e) { r = e.message; } said.push(r.action ?? r, r.attempts, readPending(F)?.attempts); }
  ok(said.join() === Array.from({ length: MAX_ATTEMPTS }, (_, i) => `trial,${i + 1},${i + 1}`).join(), "the start goes on where its count can't be written anew, and is counted all the same", said);
  let up; try { up = markHealthy(F, "0.1.2"); } catch (e) { up = e.message; }
  ok(/^upgraded from 0\.1\.1 to 0\.1\.2$/.test(up) && readPending(F)?.attempts === 0 && !/earlier try/.test(readNote(F)?.text ?? ""), "…and so does the host that came up, which says so, not what an older note said; its starts are counted from none again", [up, readPending(F), readNote(F)]);
  for (let i = 0; i < 4; i++) { startupCheck(F, "0.1.2"); trialWaits(F, "0.1.2", true); }
  ok(readPending(F).attempts === 0, "…starts that wait for a port aren't counted there either", readPending(F));
  chmodSync(F, 0o700); chmodSync(join(F, "bin"), 0o500);
  writePending(F, { from: "0.1.1", to: "0.1.2", attempts: MAX_ATTEMPTS, at: 1 });
  const stuck = [startupCheck(F, "0.1.2").action, startupCheck(F, "0.1.2").action, linkVersion(layout(F).current), !!readPending(F), readFailed(F).length];
  chmodSync(join(F, "bin"), 0o700);
  const back = startupCheck(F, "0.1.2");
  ok(stuck.join() === "trial,trial,0.1.2,true,0" && back.action === "rolled-back" && /started 2 times/.test(back.text) && linkVersion(layout(F).current) === "0.1.1" && !readPending(F), "it can't be switched back: the record stays and the host goes on; the next start that can goes back", [stuck, back]);
  switchTo(F, "0.1.2"); writePending(F, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
  const next = startupCheck(F, "0.1.2");
  ok(next.attempts === 1 && markHealthy(F, "0.1.2") && !readPending(F) && readNote(F)?.kind === "upgraded", "…and once it can be written again, all of it is as ever", next);
  ok(!readdirSync(F).some((n) => /\.tmp-/.test(n)), "…and nothing half written is left", readdirSync(F));
}

// ---- a disk that is really full (one of its own, in memory, where this system lets a test have one), of bytes and of
// files, and filled again after each step: each start of a new version that never comes up is counted, and the one past the
// last goes back to the old one; and the record of the host's own socket is written over the last one's, or waited for
{
  const F = join(D, "disk"); mkdirSync(F);
  const src = (f) => JSON.stringify(new URL(`../src/release/${f}.ts`, import.meta.url).pathname);
  const child = `import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { join } from "node:path";
    import { exeOf, layout, linkVersion, readPending, startupCheck, switchTo, writePending } from ${src("upgrade")}; import { startAdmin } from ${src("admin")};
    const F = ${JSON.stringify(F)}, socks = [${JSON.stringify(join(D, "socks"))}], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const v of ["0.1.1", "0.1.2"]) { mkdirSync(join(F, "versions", v), { recursive: true }); writeFileSync(exeOf(F, v), "x", { mode: 0o755 }); }
    mkdirSync(join(F, "bin")); mkdirSync(join(F, "state")); mkdirSync(join(F, "f")); switchTo(F, "0.1.1"); switchTo(F, "0.1.2"); writePending(F, { from: "0.1.1", to: "0.1.2", attempts: 0, at: 1 });
    const file = layout(F).admin, log = []; writeFileSync(file, JSON.stringify({ socket: "/nowhere/admin-00000000.sock", token: "old", pid: 1 }) + "\\n", { mode: 0o600 });
    let n = 0; const fill = () => { const e = []; try { for (;;) appendFileSync(join(F, "f", "fill"), Buffer.alloc(4096)); } catch (x) { e.push(x.code); } try { for (;;) writeFileSync(join(F, "f", String(n++)), ""); } catch (x) { e.push(x.code); } return e.join(); };
    const full = fill(), said = [];
    const A = startAdmin({ dir: F, version: "0.1.2", chats: { busy: () => 0, interruptAll() {}, paused: null }, updater: null, folders: socks, service: false, retryMs: 200, alive: () => false, log: (l) => log.push(l) });
    const over = A.reachable; A.stop(); fill();
    const B = startAdmin({ dir: F, version: "0.1.2", chats: { busy: () => 0, interruptAll() {}, paused: null }, updater: null, folders: socks, service: false, retryMs: 200, alive: () => false, log: (l) => log.push(l) });
    const without = B.reachable; rmSync(join(F, "f"), { recursive: true }); await sleep(700); const later = B.reachable; mkdirSync(join(F, "f")); B.stop(); fill();
    for (let i = 0; i <= ${MAX_ATTEMPTS}; i++) { try { const r = startupCheck(F, "0.1.2"); said.push(r.action, readPending(F)?.attempts ?? null); } catch (e) { said.push(e.message); } fill(); }
    console.log(JSON.stringify({ full, over, without, later, log, said, now: linkVersion(layout(F).current), parts: [F, join(F, "bin"), join(F, "state")].flatMap((d) => readdirSync(d)).filter((n) => /tmp-/.test(n)) }));`;
  writeFileSync(join(D, "full.mjs"), child);
  // (the disk is seen by this one process only, and goes with it; as root where a user may not have one)
  const run = (...how) => { try { return Bun.spawnSync([...how, "sh", "-c", 'mount -t tmpfs -o size=256k,nr_inodes=60 tmpfs "$1" && echo mounted >&2 && exec "$2" "$3"', "sh", F, process.execPath, join(D, "full.mjs")]); } catch (e) { return { stdout: "", stderr: String(e?.message ?? e) }; } };
  const had = (p) => /mounted/.test(p.stderr.toString());
  let p = run("unshare", "-Urm"); if (!had(p)) p = run("sudo", "-n", "unshare", "-m");
  if (!had(p)) console.log("  (not run: no disk of its own here)", p.stderr.toString().trim().slice(0, 120));
  else {
    let r; try { r = JSON.parse(p.stdout.toString()); } catch { r = { err: p.stderr.toString().slice(0, 600) }; }
    ok(r.full === "ENOSPC,ENOSPC" && r.said?.join() === [...Array.from({ length: MAX_ATTEMPTS }, (_, i) => ["trial", i + 1]).flat(), "rolled-back", null].join() && r.now === "0.1.1" && !r.parts.length, "a full disk: a new version that never comes up is given its starts, then the old one is back", r);
    ok(r.over === true && r.without === false && r.later === true && r.log?.length === 2 && /tries again every minute/.test(r.log[0]), "…the record of the host's socket is written over the last one's; with none there the host is up without it, says so once, and writes it when there's room", r);
  }
}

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
let served = 0, slow = false, gate = null;
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
  const name = new URL(req.url).pathname.slice(1);
  served++;
  if (gate && name.startsWith("sagebrush-host")) { gate.asked(); await gate.go; }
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
{
  // (the channel read again at each check, as an install changes it under a running host)
  let channel = "dev";
  const d = join(tempHome("sbchan-"), "h"), there = () => existsSync(join(d, "versions", "0.1.3"));
  const u = new Updater({ dir: d, version: "0.1.2", url: () => base, keys: { active: K.raw, recovery: R.raw }, channel: () => channel });
  await u.check();
  ok(u.ready === "0.1.3" && u.releasable("0.1.3"), "(a dev release downloaded)");
  // (a config that can't be read: no channel, which is never taken for dev, and nothing is thrown away for it)
  channel = null;
  st = await u.check();
  ok(/^error .*can't be read/.test(st.status) && !st.ready && !u.releasable("0.1.3") && there(), "no channel known: nothing is ready or looked for, and what was downloaded stays", st);
  channel = "dev";
  ok((await u.check()).ready === "0.1.3", "…and is ready again once it is known");
  channel = "stable";
  ok(!u.releasable("0.1.3"), "the host switched to stable: the dev release can't be installed any more");
  st = await u.check();
  ok(/dev channel, not this one's stable/.test(st.status) && !st.ready && !there(), "…and is gone at the next check, which refuses the dev folder's manifest", st);
}
{
  // (as a host has it: the address and the channel both from config.json)
  let conf = { url: base, channel: "dev" };
  const mk = (d, o = {}) => new Updater({ dir: d, version: "0.1.2", url: () => conf?.url, keys: { active: K.raw, recovery: R.raw }, channel: () => conf?.channel ?? null, ...o });
  const d = join(tempHome("sbconf-"), "h"), there = (v = "0.1.3") => existsSync(exeOf(d, v)), u = mk(d);
  await u.check();
  conf = null;
  st = await u.check();
  ok(/^error .*can't be read/.test(st.status) && !st.ready && there(), "a config that can't be read, the address in it too: said, nothing offered, the download kept", st);
  conf = { url: base, channel: "dev" };
  ok((await u.check()).ready === "0.1.3", "…offered again once it can be");
  conf = { channel: "stable" };
  st = await u.check();
  ok(st.status === "no update URL" && !st.ready && !there(), "another channel and no address any more: the other channel's download is dropped", st);

  // (the config changed while a download is under way)
  const during = async (u, then) => { let asked; const on = new Promise((r) => { asked = r; }); let go; gate = { asked, go: new Promise((r) => { go = r; }) }; const p = u.check(); await on; then(); const q = u.check(); gate = null; go(); return [await p, await q]; };
  conf = { url: base, channel: "dev" };
  let [a, b] = await during(u, () => { conf = { url: base, channel: "stable" }; });
  ok([a, b].every((x) => !x.ready && /dev channel, not this one's stable/.test(x.status)) && !there(), "the channel changed during a download: it isn't offered, and the check goes on for the new channel", { a, b });
  // (0.1.3 ready, and then 0.1.4 on its way as the config breaks)
  conf = { url: base, channel: "dev" };
  await u.check();
  const exe4 = Buffer.from("#!/bin/sh\necho 0.1.4\n"), n = `sagebrush-host-${platformKey()}`, m4 = manifest("0.1.4", { [platformKey()]: entry(n, exe4) });
  Object.assign(release, { "manifest.json": m4, "manifest.sig": signed(m4), [n]: exe4 });
  [a, b] = await during(u, () => { conf = null; });
  ok([a, b].every((x) => !x.ready && /^error .*can't be read/.test(x.status)) && there() && there("0.1.4"), "the config unreadable during a download: nothing is offered, and nothing downloaded before is removed", { a, b });
  conf = { url: base, channel: "dev" };
  ok((await u.check()).ready === "0.1.4" && !there("0.1.3"), "…and once it can be read, the newest is offered");
  Object.assign(release, { "manifest.json": m3, "manifest.sig": signed(m3), [n]: exe3 });

  // (the version an install has just put there, and is waiting to start: with the other channel's manifest, or none)
  for (const kept of [true, false]) {
    const d = join(tempHome("sbinst-"), "h"), u = mk(d, { installed: () => "0.1.3" });
    await u.check();
    if (!kept) for (const x of ["manifest.json", "manifest.sig"]) rmSync(join(d, "versions", "0.1.3", x));
    conf = { url: base, channel: "stable" };
    st = await u.check();
    ok(!st.ready && existsSync(exeOf(d, "0.1.3")), `the version being installed, ${kept ? "downloaded from the channel before" : "with no manifest of its own"}: not offered, and not removed`, st);
    u.prune();
    ok(existsSync(exeOf(d, "0.1.3")), "…nor pruned");
    conf = { url: base, channel: "dev" };
  }
}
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
const exits = [], logsN = [];
const call = async (adm, path, body, auth) => {
  const a = JSON.parse(readFileSync(layout(A).admin, "utf8"));
  const res = await fetch(`http://host/admin/${path}`, { unix: a.socket, method: "POST", headers: { authorization: auth ?? `Bearer ${a.token}` }, body: JSON.stringify(body ?? {}) });
  return { status: res.status, json: res.ok ? await res.json() : null };
};
let adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: false, exit: (c) => exits.push(c) });
const af = layout(A).admin;
ok(existsSync(af) && (Bun.file(af).size > 0) && ((await import("node:fs")).statSync(af).mode & 0o077) === 0, "the admin endpoint's address and token are in a file only this user can read");
{
  const { statSync } = await import("node:fs"), j = JSON.parse(readFileSync(af, "utf8")), st = statSync(j.socket);
  ok(st.isSocket() && (st.mode & 0o777) === 0o600 && j.socket.startsWith(join(A, "state", "admin-")) && (statSync(join(A, "state")).mode & 0o077) === 0 && j.port === undefined, "…and it's a socket of this user's in the host's private state folder, never a TCP port", j);
}
ok((await call(adm, "status", {}, "Bearer wrong")).status === 403 && (await call(adm, "status", {}, "")).status === 403, "no token, or a wrong one: refused");
let a = await call(adm, "status");
ok(a.status === 200 && a.json.version === "0.1.2" && a.json.ready === "0.1.3" && a.json.service === false, "status: the version, what's ready, whether under a service", a.json);
ok(!("twice" in a.json), "…and nothing of another computer, as none asks to be this host");
a = await call(adm, "upgrade", { when: "idle" });
ok(a.json.ok === false && /service/.test(a.json.error) && chats.paused === null, "not under a service: an upgrade is refused (nothing would start the host again)", a.json);
adm.stop();
ok(!existsSync(af) && !readdirSync(join(A, "state")).some((n) => n.endsWith(".sock")), "stopping removes the admin file and the socket");
{
  let twice = true;
  const told = [], B = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: false, twice: () => twice, onStatus: (s) => told.push(s.twice) });
  const s = B.status().twice;
  B.changed(); twice = false; B.changed();
  ok(s === true && told.length === 2 && told[0] === true && told[1] === undefined && !("twice" in B.status()), "another computer that asks to be this host: in the status while it does, and told as it changes", [s, told]);
  B.stop();
}
adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: true, exit: (c) => exits.push(c) });
a = await call(adm, "upgrade", { when: "idle" });
ok(a.json.ok && a.json.to === "0.1.3" && a.json.waiting === 1 && /restarting/.test(chats.paused), "under a service: the upgrade starts, waits for the running turn, and begins no other", a.json);
ok(chats.refuses === false && (await call(adm, "status")).json.keeps === true, "…what's sent is kept for after it, and its status says so");
a = await call(adm, "upgrade", { cancel: true });
ok(a.json.ok && a.json.cancelled && chats.paused === null && linkVersion(layout(A).current) === "0.1.2", "cancelled: turns begin again, nothing switched");
// (everything on the computer is stopped: no turn runs, and a restart would end what stands still)
{
  adm.stop();
  let halted = true;
  const was = chats.n; chats.n = 0;
  adm = startAdmin({ dir: A, version: "0.1.2", chats, halted: () => halted, updater: { ...ready, releasable: () => false }, service: true, exit: (c) => exits.push(c) });
  const before = releasable; a = await call(adm, "upgrade", { when: "idle" }); await Bun.sleep(1200);
  const st = (await call(adm, "status")).json;
  ok(a.json.ok && a.json.stopped === true && st.draining?.stopped === true && chats.paused === null && !exits.length, "stopped: an upgrade that waits for the turns waits for all to go on too, and says so", [a.json, st.draining]);
  halted = false;
  ok(await until(async () => !(await call(adm, "status")).json.draining, 5000), "…and goes ahead once it does");
  halted = true; a = await call(adm, "upgrade", { when: "idle" }); await call(adm, "upgrade", { when: "now" });
  ok(await until(async () => !(await call(adm, "status")).json.draining, 9000), "…or when it's asked for now");
  releasable = before; chats.n = was; chats.paused = null;
}
// (notebooks that hold variables: waited for first, while turns still begin)
{
  adm.stop();
  let nbs = 2;
  const logsU = [];
  chats.n = 0;
  adm = startAdmin({ dir: A, version: "0.1.2", chats, notebooks: () => nbs, updater: { ...ready, releasable: () => false }, service: true, exit: (c) => exits.push(c), log: (l) => logsU.push(l) });
  a = await call(adm, "upgrade", { when: "idle" });
  await new Promise((r) => setTimeout(r, 700));
  let st = (await call(adm, "status")).json;
  ok(a.json.notebooks === 2 && st.notebooks === 2 && st.draining?.paused === false && chats.paused === null, "idle, with notebooks that hold variables: it waits, says how many, and turns still begin", st);
  const { adminCall } = await import("../src/release/ask.ts");
  st = await adminCall(A, "status");
  a = { json: await adminCall(A, "upgrade", { when: "idle" }) };
  ok(st?.notebooks === 2 && st.draining?.paused === false && a.json?.notebooks === 2, "and the command line is told so too", [st, a.json]);
  nbs = 0; chats.n = 1;
  ok(!!(await until(() => chats.paused, 3000)) && (await call(adm, "status")).json.draining?.waiting === 1, "once they're closed: no new turn, and it waits for the running one");
  // (one given something to run meanwhile)
  nbs = 1; chats.n = 0;
  ok(!!(await until(() => chats.paused === null, 3000)) && (await call(adm, "status")).json.notebooks === 1, "a notebook given something to run while the last turns end: waited for too, and turns begin again");
  await new Promise((r) => setTimeout(r, 700));
  ok(!logsU.some((l) => /no longer checks out/.test(l)), "…and the restart doesn't go on without it", logsU);
  nbs = 0;
  ok(!!(await until(() => logsU.some((l) => /no longer checks out/.test(l)), 4000)), "…but does once it's closed", logsU);
  nbs = 1;
  await call(adm, "upgrade", { when: "idle" });
  const free = chats.paused === null;
  await call(adm, "upgrade", { when: "now" });
  ok(free && /restarting/.test(chats.paused ?? ""), "now: it no longer waits for notebooks, and no turn begins from there on");
  await until(() => chats.paused === null, 5000);
  adm.stop();
  chats.n = 0;
  adm = startAdmin({ dir: A, version: "0.1.2", chats, notebooks: () => 1, notebooksMs: 300, updater: { ...ready, releasable: () => false }, service: true, exit: (c) => exits.push(c), log: (l) => logsN.push(l) });
  await call(adm, "upgrade", { when: "idle" });
  ok(!!(await until(() => logsN.some((l) => /new messages wait for it/.test(l)), 3000)), "it doesn't wait for them forever");
  await until(() => chats.paused === null, 3000);
  adm.stop();
  ok(exits.length === 0, "(nothing was restarted)");
  chats.n = 1; chats.interrupted = 0; chats.paused = null;
  adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: ready, service: true, exit: (c) => exits.push(c) });
}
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
ok(!existsSync(af), "the admin file is gone before the exit: nothing names a host that isn't there");
const p = readPending(A);
ok(p && p.from === "0.1.2" && p.to === "0.1.3" && p.attempts === 0, "the pending upgrade is recorded, for the new version's health check", p);
adm.stop();
adm = startAdmin({ dir: A, version: "0.1.3", chats: { ...chats, n: 0, paused: null, busy: () => 0, interruptAll() {} }, updater: null, service: true, exit: (c) => exits.push(c) });
a = await call(adm, "upgrade", { rollback: true, when: "idle" });
await until(() => exits.length > 1, 5000);
ok(a.json.ok && a.json.to === "0.1.2" && exits[1] === RESTART_CODE && linkVersion(layout(A).current) === "0.1.2", "a rollback goes to previous the same way", a.json);
adm.stop();
adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: null, service: true, exit: () => {} });
a = await call(adm, "upgrade", {});
ok(a.json.ok === false && /no new version/.test(a.json.error), "nothing downloaded: nothing to upgrade to", a.json);
adm.stop();
// (a pairing link, and an install's restart, through the same endpoint)
let made = 0;
chats.n = 0; chats.paused = null;
adm = startAdmin({ dir: A, version: "0.1.2", chats, updater: null, service: true, exit: (c) => exits.push(c), pair: () => (made++ ? { link: `L${made}`, expires: 1, relay: false, port: 5 } : null) });
ok((await call(adm, "pair", {}, "Bearer wrong")).status === 403 && made === 0, "pair without the token: refused, no link made");
ok((await call(adm, "pair")).status === 503, "pair before the host is up: no link");
a = await call(adm, "pair");
ok(a.json?.link === "L2" && a.json.port === 5, "pair: the new link, and what it goes through", a.json);
a = await call(adm, "restart", { to: "0.9.9" });
const a2 = await call(adm, "restart", {});
ok(a.json.ok === false && a2.json.ok === false && chats.paused === null, "restart into a version that isn't there, or none: refused", [a.json, a2.json]);
chats.n = 1;
a = await call(adm, "restart", { to: "0.1.3" });
ok(a.json.ok && a.json.waiting === 1 && (await call(adm, "status")).json.turns === 1 && /restarting/.test(chats.paused), "restart into the version installed waits for the running turn, as an upgrade does", a.json);
a = await call(adm, "restart", { to: "0.1.2" });
ok(a.json.ok === false && /0\.1\.3 is under way/.test(a.json.error), "…and isn't turned into a restart into another", a.json);
const e0 = exits.length;
chats.n = 0;
await until(() => exits.length > e0, 5000);
ok(exits.at(-1) === RESTART_CODE && linkVersion(layout(A).current) === "0.1.3" && readPending(A)?.to === "0.1.3", "once it ends: switched, with the upgrade's health check pending", readPending(A));
adm.stop();
chats.paused = null;
startupCheck(A, "0.1.2"); // (the pending record cleared)
adm = startAdmin({ dir: A, version: "0.1.3", chats, updater: null, service: true, exit: (c) => exits.push(c) });
a = await call(adm, "restart", { to: "0.1.3" });
await until(() => exits.length > e0 + 1, 5000);
ok(a.json.ok && exits.length === e0 + 2 && !readPending(A) && linkVersion(layout(A).previous) === "0.1.2", "the same version again (new options): restarted, with no upgrade pending and bin/previous as it was");
adm.stop();
chats.paused = null;

// ---- review round 1: what an upgrade under way, a failed release, and a second host may not break
{
  // (a release folder whose manifest the test changes)
  const rel = {};
  let blocked = new Set();
  const srv2 = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
    const n = new URL(req.url).pathname.slice(1);
    if (blocked.has(n)) return new Response("busy", { status: 503 });
    return n in rel ? new Response(rel[n]) : new Response("no", { status: 404 });
  } });
  const B2 = `http://127.0.0.1:${srv2.port}`, P = `sagebrush-host-${platformKey()}`;
  const publishV = (v, body = `#!/bin/sh\necho ${v}\n`) => { const b = Buffer.from(body), m = manifest(v, { [platformKey()]: entry(P, b) }); Object.assign(rel, { "manifest.json": m, "manifest.sig": signed(m), [P]: b }); };
  const host = (name) => { const d = join(tempHome(`sb${name}-`), "h"); mkdirSync(join(d, "versions", "0.1.1"), { recursive: true }); writeFileSync(exeOf(d, "0.1.1"), "#!/bin/sh\n", { mode: 0o755 }); switchTo(d, "0.1.1"); return d; };
  const upd = (d, extra = {}) => new Updater({ dir: d, version: "0.1.1", url: () => B2, keys: { active: K.raw, recovery: R.raw }, channel: "dev", ...extra });
  const busyChats = () => ({ n: 1, paused: null, busy() { return this.n; }, interruptAll() { this.n = 0; } });

  // (6) a newer download while an upgrade waits for a turn: the accepted target isn't pruned
  let H = host("hold"), u2 = upd(H), ex = [];
  publishV("0.1.2"); await u2.check();
  let ch = busyChats();
  let ad = startAdmin({ dir: H, version: "0.1.1", chats: ch, updater: u2, service: true, exit: (c) => ex.push(c) });
  let res = ad.upgrade({ when: "idle" });
  publishV("0.1.3"); await u2.check();
  let not = ad.upgrade({ when: "now", expect: "0.1.3" });
  ok(!not.ok && /0\.1\.2 is under way/.test(not.error) && ch.n === 1 && ad.upgrading?.when === "idle", "one under way, and another version meant: refused, no turn stopped", not);
  ok(res.ok && res.to === "0.1.2" && u2.ready === "0.1.3" && existsSync(exeOf(H, "0.1.2")), "an upgrade waiting for a turn: a newer download meanwhile doesn't prune its target", { res, ready: u2.ready });
  ch.n = 0;
  await until(() => ex.length > 0, 5000);
  ok(ex[0] === RESTART_CODE && linkVersion(layout(H).current) === "0.1.2", "…and once the turn ends, the host restarts into the version it accepted", ex);
  ad.stop();

  // (the version the person was shown isn't the one ready any more: refused; the one that is, taken)
  H = host("meant"); u2 = upd(H); publishV("0.1.2"); await u2.check(); publishV("0.1.3"); await u2.check();
  ch = busyChats();
  ad = startAdmin({ dir: H, version: "0.1.1", chats: ch, updater: u2, service: true, exit: () => {} });
  res = ad.upgrade({ when: "now", expect: "0.1.2" });
  ok(!res.ok && /0\.1\.3 is the version ready there now, not 0\.1\.2/.test(res.error) && ad.upgrading === null && ch.n === 1 && ch.paused === null, "another version than the one meant is ready: refused, nothing stopped", res);
  res = ad.upgrade({ when: "idle", expect: "0.1.3" });
  ok(res.ok && res.to === "0.1.3", "…and the one meant is installed", res);
  // (more turns run than the person agreed to stop: none is, whether it waits already or not)
  ch.n = 2;
  res = ad.upgrade({ when: "now", expect: "0.1.3", turns: 1 });
  ok(!res.ok && res.more === 2 && ch.n === 2 && ad.upgrading?.when === "idle", "now, while it waits, with more turns running than agreed to: none stopped, it goes on waiting", res);
  ad.upgrade({ cancel: true });
  res = ad.upgrade({ when: "now", expect: "0.1.3", turns: 1 });
  ok(!res.ok && res.more === 2 && ch.n === 2 && ad.upgrading === null && ch.paused === null, "…and nothing begun when nothing is under way", res);
  res = ad.upgrade({ when: "now", expect: "0.1.3", turns: 2 });
  ok(res.ok && ch.n === 0, "…as many as agreed to: stopped", res);
  ad.upgrade({ cancel: true });
  ad.stop();

  // (10) a rollback asked for while an upgrade drains (or the other way round): refused, never turned into the other
  H = host("conf"); u2 = upd(H); publishV("0.1.2"); await u2.check();
  mkdirSync(join(H, "versions", "0.1.0"), { recursive: true }); writeFileSync(exeOf(H, "0.1.0"), "#!/bin/sh\n", { mode: 0o755 });
  switchTo(H, "0.1.0"); switchTo(H, "0.1.1");
  ch = busyChats(); ex = [];
  ad = startAdmin({ dir: H, version: "0.1.1", chats: ch, updater: u2, service: true, exit: (c) => ex.push(c) });
  ok(ad.upgrade({ when: "idle" }).to === "0.1.2", "(an upgrade to 0.1.2 waits for a turn)");
  res = ad.upgrade({ when: "now", rollback: true });
  ok(!res.ok && /upgrade to 0\.1\.2 is under way/.test(res.error) && ad.upgrading?.to === "0.1.2" && ad.upgrading?.when === "idle" && ch.n === 1, "rollback --now during an upgrade: refused, and the upgrade isn't escalated", res);
  ad.upgrade({ cancel: true });
  ok(ad.upgrading === null && ch.paused === null && linkVersion(layout(H).current) === "0.1.1", "(cancelled: nothing switched)");
  ad.stop();

  // (8) the pending record can't be written: nothing is switched, turns begin again, no exit
  if (process.getuid?.() !== 0) {
    H = host("pend"); u2 = upd(H); publishV("0.1.2"); await u2.check();
    ch = { n: 0, paused: null, busy() { return 0; }, interruptAll() {} }; ex = [];
    const logs = [];
    ad = startAdmin({ dir: H, version: "0.1.1", chats: ch, updater: u2, service: true, exit: (c) => ex.push(c), log: (l) => logs.push(l) });
    chmodSync(H, 0o500); // (the folder's own entries can't be made; bin/ inside it can still be written)
    res = ad.upgrade({ when: "now" });
    await until(() => logs.some((l) => /couldn't record/.test(l)), 5000);
    chmodSync(H, 0o700);
    ok(res.ok && ex.length === 0 && linkVersion(layout(H).current) === "0.1.1" && !readPending(H) && ch.paused === null && ad.upgrading === null, "the pending upgrade can't be recorded: nothing switched, no exit, messages taken again", logs);
    ad.stop();
  }

  // (7) every version rolled back here is remembered, not only the last
  H = host("fail");
  for (const v of ["0.1.2", "0.1.3"]) {
    mkdirSync(join(H, "versions", v), { recursive: true }); writeFileSync(exeOf(H, v), "#!/bin/sh\n", { mode: 0o755 });
    switchTo(H, v); writePending(H, { from: "0.1.1", to: v, attempts: MAX_ATTEMPTS, at: Date.now() });
    ok(startupCheck(H, v).action === "rolled-back", `(${v} didn't come up healthy: rolled back)`);
  }
  ok(JSON.stringify(readFailed(H)) === '["0.1.2","0.1.3"]', "both failed versions are remembered", readFailed(H));
  publishV("0.1.2");
  const st2 = await upd(H, { failed: () => readFailed(H) }).check();
  ok(!st2.ready && /rolled back here/.test(st2.status), "an earlier failed version (0.1.2, after 0.1.3 failed too) isn't offered again", st2);
  ok(upd(H, { failed: () => readFailed(H) }).ready === undefined, "…nor found ready on disk", readFailed(H));
  // (a failed-releases file this host can't read (a newer host's, or malformed) is never replaced by a rollback: the
  //  rollback still happens, and its note says the failure wasn't recorded)
  for (const bad of [JSON.stringify({ v: 99, data: { future: true } }), "not json ["]) {
    H = host("failnewer");
    mkdirSync(join(H, "state"), { recursive: true }); writeFileSync(join(H, "state", "failed-versions.json"), bad);
    mkdirSync(join(H, "versions", "0.1.2"), { recursive: true }); writeFileSync(exeOf(H, "0.1.2"), "#!/bin/sh\n", { mode: 0o755 });
    switchTo(H, "0.1.2"); writePending(H, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
    let last; for (let i = 0; i <= MAX_ATTEMPTS; i++) last = startupCheck(H, "0.1.2");
    ok(last.action === "rolled-back" && linkVersion(layout(H).current) === "0.1.1" && readFileSync(join(H, "state", "failed-versions.json"), "utf8") === bad && /not recorded as failed/.test(readNote(H)?.text ?? ""), `a failed-releases file it can't read (${bad.slice(0, 10)}): rolled back, the file left as it was, the note says so`, { last, note: readNote(H) });
  }
  // (every failed release is remembered: no cap that would offer the oldest again)
  H = host("fail101");
  mkdirSync(join(H, "state"), { recursive: true });
  writeFileSync(join(H, "state", "failed-versions.json"), JSON.stringify({ v: 1, data: Array.from({ length: 101 }, (_, i) => `0.2.${i}`) }));
  mkdirSync(join(H, "versions", "0.3.0"), { recursive: true }); writeFileSync(exeOf(H, "0.3.0"), "#!/bin/sh\n", { mode: 0o755 });
  switchTo(H, "0.3.0"); writePending(H, { from: "0.1.1", to: "0.3.0", attempts: MAX_ATTEMPTS, at: Date.now() });
  startupCheck(H, "0.3.0");
  ok(readFailed(H).length === 102 && readFailed(H)[0] === "0.2.0", "past 100 failed releases, the oldest is still remembered", readFailed(H).length);

  // (13) a release reusing bin/previous's version number with other bytes, its download failing: previous is kept
  H = host("prev");
  mkdirSync(join(H, "versions", "0.1.2"), { recursive: true }); writeFileSync(exeOf(H, "0.1.2"), "#!/bin/sh\necho original\n", { mode: 0o755 });
  switchTo(H, "0.1.2"); switchTo(H, "0.1.1"); // (rolled back by the person: previous is 0.1.2)
  publishV("0.1.2", "#!/bin/sh\necho other bytes\n");
  blocked = new Set([P]);
  const st3 = await upd(H).check();
  blocked = new Set();
  ok(existsSync(exeOf(H, "0.1.2")) && readFileSync(exeOf(H, "0.1.2"), "utf8") === "#!/bin/sh\necho original\n" && !st3.ready && /not replaced/.test(st3.status), "bin/previous's executable isn't replaced by other bytes under its number (nor deleted when the download fails), and isn't offered", st3);

  // (12) a second host on the same folder leaves the first's admin file alone; a host removes only its own
  const S = host("two"), theirSock = join(S, "state", "admin-0000aaaa.sock");
  mkdirSync(join(S, "state"), { recursive: true, mode: 0o700 });
  const sleeper = Bun.spawn([process.execPath, "-e", `Bun.serve({ unix: ${JSON.stringify(theirSock)}, fetch: () => new Response("x") }); setInterval(() => {}, 1000)`]);
  await until(() => existsSync(theirSock), 5000);
  const theirs = JSON.stringify({ socket: theirSock, token: "theirs", pid: sleeper.pid }) + "\n";
  writeFileSync(layout(S).admin, theirs, { mode: 0o600 });
  const logs2 = [];
  ad = startAdmin({ dir: S, version: "0.1.1", chats: busyChats(), updater: null, service: true, exit: () => {}, log: (l) => logs2.push(l) });
  await until(() => logs2.length, 5000);
  ok(readFileSync(layout(S).admin, "utf8") === theirs && !ad.reachable && logs2.some((l) => /another sagebrush-host/.test(l)), "a second host on a folder whose host is alive doesn't take over its admin file, and says so", logs2);
  ad.stop();
  ok(existsSync(layout(S).admin) && readFileSync(layout(S).admin, "utf8") === theirs, "…and stopping it leaves the other's file");
  // (a file from before this computer started, left by a power cut: whatever has that pid now isn't the host)
  utimesSync(layout(S).admin, new Date(0), new Date(0));
  ad = startAdmin({ dir: S, version: "0.1.1", chats: busyChats(), updater: null, service: true, exit: () => {} });
  ok(ad.reachable, "an admin file from before the last boot is taken over, though its pid is some program's");
  ad.stop();
  // (a killed host's file, its pid some other program's since: in a container started again, say)
  for (const at of [{ socket: join(S, "state", "admin-0000bbbb.sock") }, { port: await freePort() }]) {
    writeFileSync(layout(S).admin, JSON.stringify({ ...at, token: "theirs", pid: sleeper.pid }) + "\n", { mode: 0o600 });
    ad = startAdmin({ dir: S, version: "0.1.1", chats: busyChats(), updater: null, service: true, exit: () => {} });
    ok(await until(() => ad.reachable, 5000) && (await adminCall(S, "status"))?.pid === process.pid, `a killed host's admin file (its ${Object.keys(at)[0]}), its pid another program's by now: taken over, since nothing listens there`);
    ad.stop();
  }
  writeFileSync(layout(S).admin, theirs, { mode: 0o600 });
  sleeper.kill();
  await sleeper.exited;
  ad = startAdmin({ dir: S, version: "0.1.1", chats: busyChats(), updater: null, service: true, exit: () => {} });
  ok(ad.reachable, "a dead host's admin file is taken over");
  writeFileSync(layout(S).admin, JSON.stringify({ socket: "/nowhere/y.sock", token: "newer", pid: process.pid }) + "\n", { mode: 0o600 });
  ad.stop();
  ok(existsSync(layout(S).admin), "a host stopping removes the admin file only if it's still its own");

  // (17) `upgrade` waiting for the restart, then the upgrade cancelled: it says so promptly, and fails
  H = host("cancel"); u2 = upd(H); publishV("0.1.2"); await u2.check();
  ch = busyChats();
  ad = startAdmin({ dir: H, version: "0.1.1", chats: ch, updater: u2, service: true, exit: () => {} });
  const said = [], log0 = console.log;
  console.log = (...x) => said.push(x.join(" "));
  const t0 = Date.now();
  const waiting = upgradeCli(["--dir", H, "--wait", "30"]);
  setTimeout(() => ad.upgrade({ cancel: true }), 1500);
  await waiting;
  console.log = log0;
  const code = process.exitCode;
  process.exitCode = 0;
  ok(Date.now() - t0 < 10_000 && code === 1 && said.some((l) => /didn't go ahead/.test(l)), "the upgrade cancelled while `upgrade` waits: it says so within seconds and exits 1, not at its timeout", { ms: Date.now() - t0, code, said });
  ad.stop();

  // (notebooks that hold variables: `upgrade` says it waits for them; with --now, how many it ends)
  H = host("nbsay"); u2 = upd(H); publishV("0.1.2"); await u2.check();
  ad = startAdmin({ dir: H, version: "0.1.1", chats: busyChats(), notebooks: () => 2, updater: u2, service: true, exit: () => {} });
  const says = async (...x) => { said.length = 0; console.log = (...y) => said.push(y.join(" ")); try { await upgradeCli(["--dir", H, "--no-wait", ...x]); } finally { console.log = log0; } ad.upgrade({ cancel: true }); return said.join("\n"); };
  const idleSays = await says(), nowSays = await says("--now");
  ok(/waiting, at most a day, for 2 notebook\(s\) that hold variables.*--now/s.test(idleSays) && /Upgrading 0\.1\.1 → 0\.1\.2\. 2 notebook\(s\) lose their variables\.$/.test(nowSays), "`upgrade` says it waits for notebooks that hold variables, and with --now how many it ends", [idleSays, nowSays]);
  said.length = 0; console.log = (...y) => said.push(y.join(" "));
  const exitCode = process.exitCode;
  try { await upgradeCli(["--dir", H, "--wait", "1"]); } finally { console.log = log0; process.exitCode = exitCode; }
  ok(/Not restarted yet: it still will, once 2 notebook\(s\) that hold variables are closed/.test(said.join("\n")), "…and when it stops waiting, what the restart still waits for", said);
  ad.stop();

  // (backlog) `upgrade --check` that fails exits non-zero
  H = host("chk");
  blocked = new Set(["manifest.json"]);
  ad = startAdmin({ dir: H, version: "0.1.1", chats: busyChats(), updater: upd(H), service: true, exit: () => {} });
  console.log = () => {};
  await upgradeCli(["--dir", H, "--check"]);
  console.log = log0;
  const code2 = process.exitCode;
  process.exitCode = 0;
  ok(code2 === 1, "upgrade --check whose check fails (HTTP 503) exits 1", code2);
  ad.stop();
  blocked = new Set();
  srv2.stop(true);

  // (why a start failed is in the note of the rollback, and how to install it anyway; a start that only waited for its
  //  port isn't counted)
  H = host("why");
  mkdirSync(join(H, "versions", "0.1.2"), { recursive: true }); writeFileSync(exeOf(H, "0.1.2"), "#!/bin/sh\n", { mode: 0o755 });
  switchTo(H, "0.1.2"); writePending(H, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
  for (let i = 0; i < 5; i++) { startupCheck(H, "0.1.2"); trialWaits(H, "0.1.2", true); }
  ok(readPending(H)?.attempts === 0 && linkVersion(layout(H).current) === "0.1.2", "starts that wait for something outside the version aren't counted against it", readPending(H));
  trialWaits(H, "0.1.2", false);
  ok(readPending(H)?.attempts === 1, "…and one that goes on is");
  startupCheck(H, "0.1.2"); startFailed(H, "0.1.2", "the disk is\n full");
  ok(startupCheck(H, "0.1.2").action === "rolled-back" && /failed: the disk is full; rolled back to 0\.1\.1/.test(readNote(H).text) && /install\.sh again installs it anyway/.test(readNote(H).text), "a rollback's note says why the last start failed, and that install.sh installs that version anyway", readNote(H));
}

// ---- asking the host: what the command line trusts, and what it does with an answer (ask.ts)
{
  const { statSync, symlinkSync } = await import("node:fs");
  const chat = { busy: () => 0, interruptAll() {}, paused: null };
  const KEY = "A".repeat(43), CODE = "A".repeat(26), link = `https://s.example/agents/#pair=${CODE}&host=h1&key=${KEY}&port=5000`;
  const D = join(tempHome("sbask-"), "h");
  let p = { link, expires: 1, relay: false, port: 5000 };
  const ad = startAdmin({ dir: D, version: "0.1.1", chats: chat, updater: null, service: true, port: () => 5000, pair: () => p, exit: () => {} });
  ok((await adminCall(D, "status"))?.port === 5000 && (await adminCall(D, "pair"))?.link === link, "asked: the status with its port, and a link");
  const esc = "\x1b]0;x\x07";
  for (const [what, x] of [["a port that's an option", { port: "-oProxyCommand=touch /tmp/x" }], ["a port out of range", { port: 70000 }], ["a port out of range, in the link too", { port: 70000, link: link.replace("port=5000", "port=70000") }], ["a port that isn't the link's", { port: 5001 }], ["a link with an escape code", { link: link + esc }], ["a link with a line break", { link: link + "\nssh" }], ["a link to run", { link: "javascript:alert(1)" }], ["a link with a name before the site", { link: link.replace("s.example", "s.example@evil.example") }], ["a link of another shape", { link: "https://s.example/" }]]) {
    p = { link, expires: 1, relay: false, port: 5000, ...x };
    ok((await adminCall(D, "pair")) === null, `an answer with ${what}: not taken`);
  }
  const st = { version: "0.1.1", dir: "/d", pid: 5, service: true, installed: true, status: "x", started: 1, turns: 0 };
  const no = (f, x) => { try { f(x); return false; } catch { return true; } };
  ok(no(checkStatus, { ...st, pid: "999" }) && no(checkStatus, { ...st, version: "0.1.1" + esc }) && no(checkStatus, { ...st, turns: -1 }) && no(checkStatus, { ...st, port: "-oProxyCommand=x" }) && no(checkStatus, { ...st, port: 0 }) && no(checkStatus, { ...st, draining: { to: "x", waiting: 0 } }) && no(checkDone, { ok: true, to: "$(x)" }) && no(checkStatus, []), "a status or a restart's answer with a field that can't be one: not taken");
  const s1 = checkStatus({ ...st, status: `up${esc} to\ndate`, note: { text: "a\u202eb" } });
  ok(!/[\p{Cc}\p{Cf}]/u.test(JSON.stringify(s1)) && /^up/.test(s1.status) && checkDone({ ok: false, error: `no${esc}` }).error.startsWith("no") && !/\x1b/.test(checkDone({ ok: false, error: `no${esc}` }).error), "texts in an answer: no control characters are left in them", s1);
  // (what the file and the socket must be)
  const file = layout(D).admin, was = readFileSync(file, "utf8"), j = JSON.parse(was);
  chmodSync(file, 0o644);
  const open = await adminCall(D, "status");
  chmodSync(file, 0o600); chmodSync(join(D, "state"), 0o755);
  const folder = await adminCall(D, "status");
  chmodSync(join(D, "state"), 0o700);
  ok(open === null && folder === null && (await adminCall(D, "status")) !== null, "an admin file others can read, or a socket in a folder others can enter: not used");
  const via = join(D, "..", "via");
  symlinkSync(join(D, "state"), via);
  writeFileSync(file, JSON.stringify({ ...j, socket: join(via, j.socket.split("/").at(-1)) }), { mode: 0o600 });
  ok((await adminCall(D, "status")) === null, "a socket in a folder that's a symlink: not used");
  // (a host from before the socket: a TCP port in the file. It's never sent anything)
  let asked = 0;
  const tcp = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { asked++; return Response.json(st); } });
  const child = Bun.spawn(["sleep", "30"]);
  writeFileSync(file, JSON.stringify({ port: tcp.port, token: "t", pid: child.pid }), { mode: 0o600 });
  ok((await adminCall(D, "status")) === null && (await adminCall(D, "pair")) === null && oldHost(D)?.pid === child.pid && asked === 0, "a host from before the socket: known from this user's own file alone, and never asked", { old: oldHost(D), asked });
  child.kill(); await child.exited;
  ok(oldHost(D) === null, "…and once its process is gone, there's none");
  tcp.stop(true);
  writeFileSync(file, was, { mode: 0o600 });
  ad.stop();
  // (a path too long for a socket: the user's private run folder, or their home; never TCP)
  // (short whatever TMPDIR is: the fallback folder has to be)
  const base = mkdtempSync("/tmp/sblong-"), long = join(base, "x".repeat(120), "h"), run = join(base, "run"), home = join(base, "home");
  mkdirSync(run, { mode: 0o700 }); mkdirSync(home);
  ok(socketFolders(long, { XDG_RUNTIME_DIR: run }, home).join() === [join(long, "state"), join(run, "sagebrush-host"), join(home, ".sagebrush-host-run")].join(), "where a host's socket may go");
  chmodSync(run, 0o755);
  ok(!socketFolders(long, { XDG_RUNTIME_DIR: run }, home).some((f) => f.startsWith(run)) && !socketFolders(long, { XDG_RUNTIME_DIR: "/etc" }, home).includes("/etc/sagebrush-host"), "…never under a run folder that isn't this user's alone");
  const inHome = join(home, ".sagebrush-host-run");
  let L = startAdmin({ dir: long, version: "0.1.1", chats: chat, updater: null, service: true, exit: () => {}, folders: [join(long, "state"), inHome] });
  ok(L.socket?.startsWith(inHome + "/") && (statSync(inHome).mode & 0o777) === 0o700 && (await adminCall(long, "status"))?.pid === process.pid, "a folder whose path is too long for a socket: it goes in the next, and the command line finds it", L.socket);
  L.stop();
  ok(!existsSync(inHome), "…which goes with the last socket in it");
  mkdirSync(join(base, "theirs"), { mode: 0o755 }); symlinkSync(join(base, "theirs"), inHome);
  chmodSync(join(base, "theirs"), 0o755);
  ok(makePrivateFolder(inHome) === false && (statSync(join(base, "theirs")).mode & 0o777) === 0o755, "a run folder that's a symlink: refused, and the folder it leads to keeps its mode");
  const theirMode = statSync(join(base, "theirs")).mode;
  const said = [];
  L = startAdmin({ dir: long, version: "0.1.1", chats: chat, updater: null, service: true, exit: () => {}, folders: [join(long, "state"), inHome], log: (x) => said.push(x) });
  process.on("exit", () => rmSync(base, { recursive: true, force: true }));
  ok(L.socket === null && !L.reachable && statSync(join(base, "theirs")).mode === theirMode && !existsSync(layout(long).admin) && said.some((x) => /no place for Sagebrush's own socket/.test(x)), "a run folder that's a symlink isn't used: no endpoint at all then, said, never a TCP one", said);
  L.stop();
  // (a socket left by a host that was killed goes at the next start; one in use stays)
  const D3 = join(tempHome("sbstale-"), "h"), sock = join(D3, "state", "admin-0123abcd.sock");
  mkdirSync(join(D3, "state"), { recursive: true, mode: 0o700 });
  const dead = Bun.spawn([process.execPath, "-e", `Bun.serve({ unix: ${JSON.stringify(sock)}, fetch: () => new Response("x") }); console.log("up"); setInterval(() => {}, 1000)`], { stdout: "pipe" });
  await until(() => existsSync(sock), 5000);
  let S3 = startAdmin({ dir: D3, version: "0.1.1", chats: chat, updater: null, service: true, exit: () => {} });
  await new Promise((r) => setTimeout(r, 200));
  const stays = existsSync(sock);
  S3.stop(); dead.kill("SIGKILL"); await dead.exited;
  const left = existsSync(sock);
  S3 = startAdmin({ dir: D3, version: "0.1.1", chats: chat, updater: null, service: true, exit: () => {} });
  ok(stays && left && await until(() => !existsSync(sock), 5000) && (await adminCall(D3, "status")) !== null, "a socket a killed host left is removed at the next start; another that's in use isn't");
  S3.stop();
  // (a host that waits for its port can be asked to restart)
  const W = startAdmin({ dir: D3, version: "0.1.1", chats: chat, updater: null, service: true, exit: () => {}, waiting: { why: "port 5 is taken", port: 5 } });
  ok((await adminCall(D3, "status"))?.waiting?.port === 5 && (await adminCall(D3, "pair")) === null, "a host that isn't up says what it waits for, and gives no link");
  W.stop();
}

done();
