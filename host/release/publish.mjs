// The signed release's publisher: the only thing that runs beside the bucket's credential (.github/workflows/
// host-release.yml's publish job; plain Node, nothing installed, never in the job with the signing key):
//   node host/release/publish.mjs DIR dev VERSION COMMIT ITS_INSTALL_SH OVER
//   node host/release/publish.mjs DIR stable VERSION
// (COMMIT: the one it was built from; OVER: the version of the release dev had as that commit was checked, or "none".)
// DIR is the signing job's folder. It goes to host/<channel>/ in R2's sagebrush-releases, served at
// https://get.sagebrush.space/host/<channel>/.
// - Checked before any request: DIR holds exactly a release's files; the manifest passes the host's own check
//   (upgrade.ts: signature, channel, validity) and is VERSION's; each executable's sha256 and size are the manifest's;
//   install.sh is this commit's (in stable, dev's: below), with its signature and sha256, and the one the manifest names.
// - Checked before any write: the version published there is older (or this very release: a run being finished); no
//   object of this version's executables is there with other bytes; and the hosts installed from there accept this
//   release's key (the published install.sh says which keys they have: a new active key needs a key statement, and a new
//   recovery key is refused: there's no path for that yet).
// - Dev still has the release that the commit was checked against (commit.mjs: not older than the one it was built from),
//   or this very one. A run whose publishing is repeated after another release was published would else go back to an
//   older commit with nobody having said so.
// - Stable takes only what dev has (release/promote.mjs makes such a release): each executable of VERSION is in host/dev/,
//   the same bytes, and one of two things holds. Either dev publishes exactly this release now, checked as dev's own hosts
//   check it (devRelease). Or stable's folder has an executable of this release already: a run that passed that check
//   stopped half way, and the signed files it was given are finished, whatever dev has by then. So no program gets into
//   stable that wasn't published in dev, whatever the job before this one was given.
// - Executables are named by version (sagebrush-host-<version>-<platform>), written only where nothing is, and never
//   replaced or deleted: an earlier manifest's stay, and a reader holding that manifest still gets its bytes.
// - The order: executables, a key statement if one is given, install.sh and what checks it, then manifest.sig and
//   manifest.json, each read back before the next. So a published manifest always has its files. (Between the last two
//   writes, the old manifest is beside the new signature: a host refuses that pair and asks again an hour later.)
// - The key statement (keys.json, keys.sig) is signed offline by the recovery key, never here: one is given by putting
//   both files in host/release/keys/. Without them, and whenever the published one is as new, that one is left alone.
// - A run that stopped halfway is finished by running the publish job again, on the same signed files, or superseded by
//   a newer version. (For stable, one that stopped before its first write is a new one: dev must still have that release.)
// Prints names, versions and counts, never a credential.
import { createHash, verify } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { makeS3 } from "../../scripts/engine-s3.mjs";
import { CHANNELS, PRODUCTION } from "../src/release/key.ts";
import { FORMAT, MANIFEST_MAX, SIG_MAX, VERSION_RE, compareVersions, publicKeyOf, verifyKeyStatement, verifyManifest } from "../src/release/upgrade.ts";
import { installScript } from "./install-sh.ts";

export const BUCKET = "sagebrush-releases";
export const PLATFORMS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"];
export const KEYS = /^host\/(?:dev|stable)\/(?:sagebrush-host-\d{1,6}\.\d{1,6}\.\d{1,15}-(?:linux|darwin)-(?:x64|arm64)|install\.sh(?:\.sig|\.sha256)?|(?:manifest|keys)\.(?:json|sig))$/;
export const exeName = (version, platform) => `sagebrush-host-${version}-${platform}`;
const SCRIPT_MAX = 256 << 10;
const SMALL = ["install.sh", "install.sh.sha256", "install.sh.sig", "manifest.json", "manifest.sig"];
const typeOf = (name) => (name.startsWith("sagebrush-host-") ? "application/octet-stream" : name.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const same = (a, b) => !!a && !!b && Buffer.compare(a, b) === 0;

/** The keys an install.sh of a release has filled in, or null: not one. */
export function keysIn(script) {
  const of = (name) => new RegExp(`^${name}="([A-Za-z0-9+/]{43}=)"$`, "m").exec(script.toString("utf8"))?.[1];
  const k = { active: of("ACTIVE_KEY"), recovery: of("RECOVERY_KEY") };
  return k.active && k.recovery ? k : null;
}
const signedBy = (bytes, sig, accepted) => { const s = Buffer.from(sig.toString("utf8").trim(), "base64"); return accepted.some((k) => verify(null, bytes, publicKeyOf(k), s)); };
/** The manifest and install.sh are signed by one of `accepted`, and the manifest is one a host takes; returns it. */
function checkSigned(files, { channel, accepted, now }) {
  const v = verifyManifest(files.get("manifest.json"), files.get("manifest.sig").toString("utf8"), accepted, "0.0.0", { channel, now });
  if (!v.ok) throw new Error(`the manifest: ${v.why}`);
  if (!signedBy(files.get("install.sh"), files.get("install.sh.sig"), accepted)) throw new Error("install.sh's signature doesn't match an accepted release key");
  return v.manifest;
}

/** The release in `dir`, checked: its files' bytes by name. `accepted`: the active keys it may be signed by. For dev,
 *  `built`: the commit it was built from and that commit's install.sh, as {commit, script, over} (none: this checkout's;
 *  over: for publish). */
export function readRelease(dir, { channel, version, accepted, built = null, keys = PRODUCTION, now = Date.now() }) {
  if (!CHANNELS.includes(channel)) throw new Error(`not a channel: ${channel}`);
  if (!VERSION_RE.test(version) || version.includes("-")) throw new Error(`not a release version: ${version}`);
  const want = [...PLATFORMS.map((p) => exeName(version, p)), ...SMALL].sort(), names = readdirSync(dir).sort();
  if (JSON.stringify(names) !== JSON.stringify(want)) throw new Error(`the folder isn't exactly a release's files: ${names.filter((n) => !want.includes(n)).join(", ") || "-"} extra, ${want.filter((n) => !names.includes(n)).join(", ") || "-"} missing`);
  const files = new Map();
  for (const n of names) {
    if (!lstatSync(join(dir, n)).isFile()) throw new Error(`${n} isn't a regular file`);
    files.set(n, readFileSync(join(dir, n)));
  }
  const script = files.get("install.sh");
  if (channel === "stable") { const k = keysIn(script); if (k?.active !== keys.active || k?.recovery !== keys.recovery) throw new Error("install.sh doesn't have this commit's release keys"); }
  else if (!same(script, Buffer.from(installScript(keys, built?.script)))) throw new Error("install.sh isn't this commit's, with the release keys filled in");
  if (files.get("install.sh.sha256").toString("utf8") !== `${sha(script)}  install.sh\n`) throw new Error("install.sh.sha256 isn't install.sh's");
  const m = checkSigned(files, { channel, accepted, now });
  if (m.version !== version) throw new Error(`the manifest is ${m.version}'s, not ${version}'s`);
  const said = JSON.parse(files.get("manifest.json").toString("utf8"));
  if (said.channel_by_install !== true || said.install_sh !== sha(script)) throw new Error("the manifest doesn't name this install.sh, or doesn't say that its programs follow their install's channel");
  if (built && said.commit !== built.commit) throw new Error(`the manifest says it was built from ${said.commit}, not ${built.commit}`);
  // (nothing here would publish a `tools` entry's files)
  if (said.tools !== undefined) throw new Error("the manifest lists tools, which this doesn't publish");
  if (JSON.stringify(Object.keys(m.files).sort()) !== JSON.stringify(PLATFORMS)) throw new Error(`the manifest's platforms aren't ${PLATFORMS.join(", ")}`);
  for (const p of PLATFORMS) {
    const e = m.files[p], b = files.get(exeName(version, p));
    if (e.name !== exeName(version, p)) throw new Error(`the manifest's ${p} is ${e.name}, not ${exeName(version, p)}`);
    if (b.length !== e.size || sha(b) !== e.sha256) throw new Error(`${e.name} isn't the one the manifest names (sha256 or size)`);
  }
  return files;
}

/** The key statement in `dir` (both files, or neither: null). */
export function givenStatement(dir) {
  const f = ["keys.json", "keys.sig"].map((n) => join(dir, n)), there = f.filter((p) => existsSync(p));
  if (!there.length) return null;
  if (there.length === 1) throw new Error(`${dir}: keys.json and keys.sig go together`);
  return { json: readFileSync(f[0]), sig: readFileSync(f[1]) };
}

/** What dev publishes now, judged as dev's own hosts judge it, and refused unless all of it is `version`'s: the key
 *  statement there (by the recovery key; the keys it names are the ones accepted, not the ones stable's hosts have), the
 *  manifest, install.sh and what checks it. So a folder that a publication stopped half way left in between is refused,
 *  wherever it stopped. `read(name, max)`: an object of dev's folder, or null. For promote.mjs, and here before stable is
 *  written. The executables are the caller's to compare with `manifest.files`. */
export async function devRelease(read, { version, keys = PRODUCTION, now = Date.now() }) {
  const no = (why) => { throw new Error(`host/dev/: ${why}`); };
  const got = {};
  for (const [n, max] of [["keys.json", MANIFEST_MAX], ["keys.sig", SIG_MAX], ["manifest.json", MANIFEST_MAX], ["manifest.sig", SIG_MAX], ["install.sh", SCRIPT_MAX], ["install.sh.sig", SIG_MAX], ["install.sh.sha256", SIG_MAX]]) {
    got[n] = await read(n, max);
    if (!got[n] && !n.startsWith("keys.")) no(`it has no ${n}`);
  }
  let accepted = [keys.active];
  if (got["keys.json"] || got["keys.sig"]) {
    if (!got["keys.json"] || !got["keys.sig"]) no("it has one of keys.json and keys.sig without the other");
    const v = verifyKeyStatement(got["keys.json"], got["keys.sig"].toString("utf8"), keys.recovery);
    if (!v.ok) no(v.why);
    accepted = v.statement.active;
  }
  // (its date too: a release dev itself no longer offers doesn't go on)
  const v = verifyManifest(got["manifest.json"], got["manifest.sig"].toString("utf8"), accepted, "0.0.0", { channel: "dev", now });
  if (!v.ok) no(v.why);
  const m = v.manifest, script = got["install.sh"], said = JSON.parse(got["manifest.json"].toString("utf8"));
  if (m.version !== version) no(`it publishes ${m.version}, not ${version}: only the version dev has now can go to stable`);
  if (said.channel_by_install !== true) no(`${version} is from before a host's channel came from its install: its programs would follow dev wherever they're installed from`);
  if (JSON.stringify(Object.keys(m.files).sort()) !== JSON.stringify(PLATFORMS)) no(`the manifest's platforms aren't ${PLATFORMS.join(", ")}`);
  for (const p of PLATFORMS) if (m.files[p].name !== exeName(version, p)) no(`the manifest's ${p} is ${m.files[p].name}, not ${exeName(version, p)}`);
  if (!signedBy(script, got["install.sh.sig"], accepted)) no("install.sh's signature doesn't match an accepted release key");
  if (got["install.sh.sha256"].toString("utf8") !== `${sha(script)}  install.sh\n`) no("install.sh.sha256 isn't install.sh's");
  if (said.install_sh !== sha(script)) no("install.sh isn't the one its manifest names");
  return { manifest: m, script, commit: said.commit };
}

/** Refuses unless `files`, a stable release of `version`, are the release dev has now, byte for byte. */
async function checkInDev(read, files, { version, now, keys }) {
  const { manifest, script, commit } = await devRelease(read, { version, keys, now }), said = JSON.parse(files.get("manifest.json").toString("utf8"));
  if (said.commit !== commit) throw new Error("the manifest doesn't name the commit dev's does");
  if (!isDeepStrictEqual(said.files, manifest.files)) throw new Error("the manifest doesn't name the files dev's does");
  if (!same(script, files.get("install.sh"))) throw new Error("install.sh isn't the one in host/dev/");
}

export async function publish({ dir, channel, version, s3, built = null, statement = null, keys = PRODUCTION, now = Date.now(), log = console.log }) {
  const key = (n) => `host/${channel}/${n}`;
  let given = null;
  if (statement) {
    const v = verifyKeyStatement(statement.json, statement.sig.toString("utf8"), keys.recovery);
    if (!v.ok) throw new Error(`the key statement given: ${v.why}`);
    given = v.statement;
  }
  // (signed by the built-in key or one the given statement names; which of them hosts accept is decided below, once it's
  //  known which statement they'll see)
  const files = readRelease(dir, { channel, version, accepted: [keys.active, ...(given?.active ?? [])], built, keys, now });

  // the bucket, read before any write
  const readIn = (ch) => async (n) => {
    const k = `host/${ch}/${n}`, g = await s3.get(k);
    if (g.status === 404) return null;
    if (g.status !== 200) throw new Error(`couldn't tell whether ${k} is there (GET ${g.status})`);
    return g.body;
  };
  const read = readIn(channel);
  const there = new Map();
  for (const n of ["keys.json", "keys.sig", ...SMALL, ...PLATFORMS.map((p) => exeName(version, p))]) there.set(n, await read(n));
  // (the hosts installed from there have the keys of the install.sh there. They stop at a key statement their own recovery
  //  key didn't sign, before they look at the manifest: one signed by another would end their updates for good)
  const theirs = there.get("manifest.json") && there.get("install.sh") ? keysIn(there.get("install.sh")) : null;
  if (!theirs && there.get("manifest.json") && there.get("install.sh")) throw new Error("the published install.sh doesn't say which keys its hosts have");
  if (theirs && theirs.recovery !== keys.recovery) throw new Error(`the hosts installed from ${key("")} have another recovery key than this release: changing the recovery key has no path yet`);
  // (the statement hosts will see: the given one, unless the published one is as new)
  let effective = given && { ...statement, active: given.active }, putKeys = !!given;
  const pub = { json: there.get("keys.json"), sig: there.get("keys.sig") };
  if (pub.json || pub.sig) {
    const v = pub.json && pub.sig ? verifyKeyStatement(pub.json, pub.sig.toString("utf8"), keys.recovery) : { ok: false, why: "one of its two files is missing" };
    if (v.ok) {
      const st = v.statement;
      if (given && given.seq === st.seq && !same(statement.json, pub.json)) throw new Error(`the key statement given has the published one's sequence number (${st.seq}) but says something else`);
      if (!given || given.seq <= st.seq) {
        putKeys = false;
        effective = { ...pub, active: st.active };
      }
    } else {
      // (a run stopped between the two files, say: hosts refuse the pair, so a given statement replaces it, unless what's
      //  there says it's newer)
      let seq = 0;
      try { seq = JSON.parse(pub.json.toString("utf8")).seq; } catch {}
      if (!given || seq > given.seq) throw new Error(`the key statement published in ${key("")} can't be used: ${v.why}`);
    }
  }
  checkSigned(files, { channel, accepted: effective ? effective.active : [keys.active], now });
  if (channel === "stable") {
    const dev = readIn("dev"), exes = PLATFORMS.map((p) => exeName(version, p));
    for (const n of exes) if (!same(await dev(n), files.get(n))) throw new Error(`${n} isn't in host/dev/ with these bytes: stable takes only a release published in dev, as it is`);
    // (only this program writes there, after this check, and the executables first)
    if (!exes.some((n) => same(there.get(n), files.get(n)))) await checkInDev(dev, files, { version, now, keys });
  }
  if (built && !there.get("manifest.json") && built.over !== "none") throw new Error(`the commit was checked when dev had ${built.over}, and now it has no release: start a new release`);
  if (there.get("manifest.json")) {
    let m = null;
    try { m = JSON.parse(there.get("manifest.json").toString("utf8")); } catch {}
    if (!m || m.format !== FORMAT || m.channel !== channel || typeof m.version !== "string" || !VERSION_RE.test(m.version)) throw new Error(`${key("manifest.json")} isn't a ${channel} release's manifest: refusing to replace it`);
    const c = compareVersions(version, m.version);
    if (c < 0) throw new Error(`${version} is older than ${m.version}, published in ${key("")}`);
    if (c === 0 && !same(there.get("manifest.json"), files.get("manifest.json"))) throw new Error(`${version} is published already, with another manifest`);
    if (built && c !== 0 && m.version !== built.over) throw new Error(`the commit was checked when dev had ${built.over === "none" ? "no release" : built.over}, and now it has ${m.version}, which may be from a newer commit: start a new release`);
    if (!theirs) throw new Error(`${key("")} has a manifest.json but no install.sh, which says which keys its hosts have`);
    // (they accept the statement's keys, checked above, or with no statement the active key they have)
    if (!effective && theirs.active !== keys.active) throw new Error(`the hosts installed from ${key("")} wouldn't accept this release's key: a new active key needs a key statement, signed by the recovery key`);
  }
  // (a manifest.sig with no manifest.json is a first release that stopped before its last write: nothing is published yet)
  for (const p of PLATFORMS) {
    const n = exeName(version, p);
    if (there.get(n) && !same(there.get(n), files.get(n))) throw new Error(`${key(n)} is in the bucket with OTHER bytes: refusing to write anything (release a new version)`);
  }

  // the writes
  const put = [];
  const write = async (n, bytes, onlyIfAbsent = false) => {
    if (same(there.get(n), bytes)) return;
    const r = await s3.put(key(n), bytes, typeOf(n), { onlyIfAbsent });
    // (412: something put it there since the read; the read back decides whether it's the same)
    if (r.status !== 200 && !(onlyIfAbsent && r.status === 412)) throw new Error(`PUT ${key(n)}: ${r.status}`);
    if (!same(await read(n), bytes)) throw new Error(`${key(n)} didn't read back as written`);
    put.push(n);
  };
  for (const p of PLATFORMS) await write(exeName(version, p), files.get(exeName(version, p)), true);
  if (putKeys) { await write("keys.sig", statement.sig); await write("keys.json", statement.json); }
  for (const n of ["install.sh.sha256", "install.sh.sig", "install.sh", "manifest.sig", "manifest.json"]) await write(n, files.get(n));
  log(`sagebrush-host ${version} is in ${BUCKET}/${key("")}: ${put.length} written and read back (${put.join(", ") || "none"})`);
  return { put };
}

export function s3FromEnv(env = process.env, fetchImpl = globalThis.fetch) {
  for (const k of ["R2_ACCOUNT_ID", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) if (!env[k]) throw new Error(`${k} isn't set`);
  if (!/^[0-9a-f]{32}$/.test(env.R2_ACCOUNT_ID)) throw new Error("R2_ACCOUNT_ID isn't an account id");
  return makeS3({ endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/`, bucket: BUCKET, accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, fetch: fetchImpl, keys: KEYS });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, channel, version, commit, script, over, ...rest] = process.argv.slice(2);
  try {
    if (!dir || !channel || !version || rest.length || (channel === "dev" ? !/^[0-9a-f]{40}$/.test(commit ?? "") || !script || !(over === "none" || VERSION_RE.test(over ?? "")) : commit !== undefined)) throw new Error("usage: node host/release/publish.mjs DIR dev VERSION COMMIT ITS_INSTALL_SH OVER, or DIR stable VERSION");
    await publish({ dir, channel, version, built: commit ? { commit, script: readFileSync(script, "utf8"), over } : null, statement: givenStatement(fileURLToPath(new URL("./keys", import.meta.url))), s3: s3FromEnv() });
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
