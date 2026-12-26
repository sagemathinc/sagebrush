// Upgrades: a new version downloads by itself, signed, and is installed only when the person asks; a version that doesn't
// come up healthy is rolled back by itself.
//
// - Key statements first (key.ts): <update url>/keys.json + keys.sig, if there, signed by the RECOVERY key: {format:
//   "sagebrush-host-keys", seq, active: [keys], revoked: [keys]}. A valid one with a higher seq than the host's replaces
//   which active keys it accepts (kept in <dir>/state/release-keys.json, 0600); without one, the built-in active key.
// - A release is <update url>/manifest.json + manifest.sig, an Ed25519 signature over the manifest's exact bytes by an
//   accepted ACTIVE key: {format: "sagebrush-host-release", channel: "dev" | "stable", version: "0.1.N", created,
//   valid_until, files: {"linux-x64": {name, sha256, size}, ...}}. A host refuses a manifest for another channel, one
//   past its valid_until (releases are re-signed before then: a replayed or frozen manifest expires), and any version
//   not newer than its own (never a downgrade). Fields a host doesn't know (a later release's `tools`, say) are checked
//   for shape and otherwise ignored, so an older host can read a newer manifest.
// - The updater: a minute after start, then hourly, it checks the key statement and the manifest, and downloads this
//   platform's executable to <dir>/versions/<v>/sagebrush-host.part (timeouts, a size cap), checks size and sha256
//   while it comes and at the end, and only then makes it executable and renames it into place. It never installs.
// - The install layout (service.ts lays it out): <dir>/versions/<v>/sagebrush-host, and <dir>/bin/current (what the
//   service runs) and <dir>/bin/previous, links to those, each switched atomically (a new link renamed over the old).
// - An upgrade (admin.ts) drains (no new turns; the running ones end, or with "now" are interrupted), switches current,
//   writes <dir>/upgrade-pending.json {from, to, attempts, at} and exits with RESTART_CODE for the service to start the
//   new one. At each start (startupCheck, before the host loads) the pending upgrade's attempts go up; the host being up
//   (listening, its verbs ready: markHealthy) ends it. A start past MAX_ATTEMPTS switches back to `from`, with a note.
import { createHash, createPublicKey, randomBytes, sign, verify, type KeyObject } from "node:crypto";
import { chmodSync, closeSync, constants, existsSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { isChannel, isKey, type Channel } from "./key.ts";

/** The exit code that asks the service (systemd's Restart=always, launchd's KeepAlive, the Docker entrypoint's loop) to
 *  start the host again. */
export const RESTART_CODE = 75;
export const FORMAT = "sagebrush-host-release", KEYS_FORMAT = "sagebrush-host-keys";
export const EXE = "sagebrush-host";
/** No executable bigger than this is accepted. */
export const MAX_BYTES = 400 << 20;
export const MANIFEST_MAX = 64 << 10, SIG_MAX = 1 << 10;
/** Whether `text` has a signature's form (kept as it came, with its newline). */
export const isSignature = (text: string) => SIG_RE.test(text.trim());
/** A manifest may claim to be valid at most this long (a bound on what one signing can promise). */
export const MAX_VALIDITY_MS = 400 * 86_400_000;
export const VERSION_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,15})(?:-([A-Za-z0-9.]{1,30}))?$/;
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,79}$/, SIG_RE = /^[A-Za-z0-9+/]{86}==$/;
const PLAT_RE = /^[a-z0-9]{1,20}-[a-z0-9]{1,20}$/, TOOL_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** This computer's key in a manifest's files: linux-x64, linux-arm64, darwin-arm64, darwin-x64, windows-x64. */
export const platformKey = (platform: string = process.platform, arch: string = process.arch) => `${platform === "win32" ? "windows" : platform}-${arch}`;

/** <0, 0, >0 as a is older than, the same as, newer than b; NaN if either isn't a version. A pre-release (0.1.0-dev)
 *  is older than the same version without one. */
export function compareVersions(a: string, b: string): number {
  const x = VERSION_RE.exec(a), y = VERSION_RE.exec(b);
  if (!x || !y) return NaN;
  for (let i = 1; i <= 3; i++) { const d = Number(x[i]) - Number(y[i]); if (d) return Math.sign(d); }
  if (!x[4] !== !y[4]) return x[4] ? -1 : 1;
  return x[4] === y[4] ? 0 : x[4]! < y[4]! ? -1 : 1;
}

export type FileEntry = { name: string; sha256: string; size: number };
export type Manifest = { format: typeof FORMAT; channel: Channel; version: string; created: string; valid_until: string; files: Record<string, FileEntry>;
  /** For who publishes it (release/publish.mjs), not looked at by a host: its programs follow the channel their install
   *  names, its install.sh's sha256, and the commit of master it was built from. */
  channel_by_install?: boolean; install_sh?: string; commit?: string };
export type KeyStatement = { format: typeof KEYS_FORMAT; seq: number; active: string[]; revoked: string[] };

/** A public key: an Ed25519 key's raw 32 bytes, base64 (as key.ts has it), or a KeyObject. */
export function publicKeyOf(k: string | KeyObject): KeyObject {
  if (typeof k !== "string") return k;
  const raw = Buffer.from(k, "base64");
  if (raw.length !== 32) throw new Error("an Ed25519 public key is 32 bytes");
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") }, format: "jwk" });
}
/** A signature (base64) over `bytes` by a private key (in tests; releases are signed by host/release/sign.sh). */
export const signBytes = (bytes: Uint8Array, privateKey: KeyObject): string => sign(null, bytes, privateKey).toString("base64");
export const signManifest = signBytes;
const signedBy = (bytes: Uint8Array, sig: string, keys: ReadonlyArray<string | KeyObject>) => {
  const t = sig.trim();
  if (!SIG_RE.test(t)) return false;
  const b = Buffer.from(t, "base64");
  return keys.some((k) => { try { return verify(null, bytes, publicKeyOf(k), b); } catch { return false; } });
};
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const parse = (bytes: Uint8Array): any => { try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return undefined; } };

// ---- key statements (by the recovery key), and the active keys a host accepts
export type KeyVerdict = { ok: true; statement: KeyStatement } | { ok: false; why: string };
/** keys.json's exact bytes and keys.sig checked against the recovery key, then what it says. */
export function verifyKeyStatement(bytes: Uint8Array, sig: string, recovery: string | KeyObject): KeyVerdict {
  if (bytes.length > MANIFEST_MAX) return { ok: false, why: "the key statement is too big" };
  if (!recovery || !signedBy(bytes, sig, [recovery])) return { ok: false, why: "the key statement isn't signed by the recovery key" };
  const k = parse(bytes);
  if (!isMap(k) || k.format !== KEYS_FORMAT) return { ok: false, why: `the key statement's format isn't ${KEYS_FORMAT}` };
  if (!Number.isSafeInteger(k.seq) || (k.seq as number) < 1) return { ok: false, why: "the key statement has no sequence number" };
  const list = (x: unknown) => (Array.isArray(x) && x.length <= 8 && x.every(isKey) ? (x as string[]) : null);
  const active = list(k.active), revoked = list(k.revoked ?? []);
  if (!active || !active.length || !revoked) return { ok: false, why: "the key statement's keys aren't a list of keys" };
  if (active.some((a) => revoked.includes(a))) return { ok: false, why: "the key statement both accepts and revokes a key" };
  // (the recovery key never signs releases: a statement naming it as active would merge the two roles)
  const rec = typeof recovery === "string" ? recovery : Buffer.from(recovery.export({ format: "jwk" }).x!, "base64url").toString("base64");
  if (active.includes(rec)) return { ok: false, why: "the key statement names the recovery key as an active key" };
  return { ok: true, statement: { format: KEYS_FORMAT, seq: k.seq as number, active, revoked } };
}
// (the accepted statement is kept as it came, keys.json and keys.sig verbatim, and verified again against the built-in
//  recovery key at every read: anything else running as this user could otherwise add an active key or drop a revocation)
const keysFiles = (dir: string) => ({ json: join(dir, "state", "release-keys.json"), sig: join(dir, "state", "release-keys.sig") });
/** The key statement this host accepted last, verified again now; null if there's none, or if what's kept doesn't
 *  verify (then the built-in active key is used, and `log` says so loudly). */
export function savedStatement(dir: string, recovery: string, log?: (s: string) => void): KeyStatement | null {
  const f = keysFiles(dir);
  if (!existsSync(f.json) && !existsSync(f.sig)) return null;
  let v: KeyVerdict;
  try { v = verifyKeyStatement(readFileSync(f.json), readFileSync(f.sig, "utf8"), recovery); } catch (e: any) { v = { ok: false, why: String(e?.message ?? e) }; }
  if (v.ok) return v.statement;
  log?.(`[upgrade] WARNING: the kept release-key statement (${f.json}) doesn't verify against the recovery key (${v.why}): it's ignored, and only the built-in active key is accepted`);
  return null;
}
/** A statement (keys.json's exact bytes and keys.sig) kept, if it verifies and is newer than the one kept (a replayed
 *  older statement changes nothing). The statement kept, or null. */
export function acceptStatement(dir: string, bytes: Uint8Array, sig: string, recovery: string, log?: (s: string) => void): KeyStatement | null {
  const v = verifyKeyStatement(bytes, sig, recovery);
  if (!v.ok) return null;
  const have = savedStatement(dir, recovery, log);
  if (have && have.seq >= v.statement.seq) return null;
  const f = keysFiles(dir);
  mkdirSync(join(f.json, ".."), { recursive: true, mode: 0o700 });
  for (const [file, data] of [[f.sig, sig.trim() + "\n"], [f.json, bytes]] as const) {
    const tmp = `${file}.tmp-${randomBytes(4).toString("hex")}`;
    writeFileSync(tmp, data, { mode: 0o600 });
    renameSync(tmp, file);
  }
  return v.statement;
}
/** The active keys this host accepts now: the kept statement's (verified again), else the built-in one; never a
 *  revoked one, never the recovery key. */
export function acceptedKeys(dir: string, builtIn: { active: string; recovery: string }, log?: (s: string) => void): string[] {
  const st = builtIn.recovery ? savedStatement(dir, builtIn.recovery, log) : null;
  const keys = st ? st.active : builtIn.active ? [builtIn.active] : [];
  return keys.filter((k) => !st?.revoked.includes(k) && k !== builtIn.recovery);
}

// ---- the manifest
/** Not ok with `upToDate`: signed, current and well-formed, but not newer than the version running. */
export type Verdict = { ok: true; manifest: Manifest } | { ok: false; why: string; upToDate?: boolean };
export type Keys = string | KeyObject | ReadonlyArray<string | KeyObject>;
export type VerifyOptions = { channel: Channel; maxBytes?: number; now?: number };
function badEntry(label: string, e: any, maxBytes: number): string | null {
  if (!e || typeof e !== "object" || typeof e.name !== "string" || !NAME_RE.test(e.name)) return `${label}: not a plain file name`;
  if (typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) return `${label}: no sha256`;
  if (!Number.isSafeInteger(e.size) || e.size <= 0) return `${label}: no size`;
  if (e.size > maxBytes) return `${label}: ${e.size} bytes, more than the ${maxBytes} accepted`;
  return null;
}
/** The manifest's exact bytes and signature checked against the accepted active keys, then what it says: its format,
 *  this host's channel, its validity (not expired), well-formed entries, and a version newer than `running`. */
export function verifyManifest(bytes: Uint8Array, sig: string, keys: Keys, running: string, o: VerifyOptions): Verdict {
  const maxBytes = o.maxBytes ?? MAX_BYTES, now = o.now ?? Date.now();
  if (bytes.length > MANIFEST_MAX) return { ok: false, why: "the manifest is too big" };
  const list: ReadonlyArray<string | KeyObject> = Array.isArray(keys) ? keys : [keys as string | KeyObject];
  if (!list.length) return { ok: false, why: "this host has no release key built in" };
  if (!signedBy(bytes, sig, list)) return { ok: false, why: "the manifest's signature doesn't match an accepted release key" };
  const m = parse(bytes);
  if (m === undefined) return { ok: false, why: "the manifest isn't JSON" };
  if (!isMap(m) || m.format !== FORMAT) return { ok: false, why: `the manifest's format isn't ${FORMAT}` };
  if (!isChannel(m.channel)) return { ok: false, why: "the manifest names no channel" };
  if (m.channel !== o.channel) return { ok: false, why: `the manifest is for the ${m.channel} channel, not this host's ${o.channel} (to change it, run the ${m.channel} channel's install line)` };
  if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) return { ok: false, why: "the manifest's version isn't a version" };
  const created = typeof m.created === "string" ? Date.parse(m.created) : NaN, until = typeof m.valid_until === "string" ? Date.parse(m.valid_until) : NaN;
  if (!Number.isFinite(created) || !Number.isFinite(until) || until <= created) return { ok: false, why: "the manifest has no valid time span (created, valid_until)" };
  if (until - created > MAX_VALIDITY_MS) return { ok: false, why: "the manifest claims to be valid for too long" };
  if (now > until) return { ok: false, why: `the manifest expired ${m.valid_until} (an old release replayed, or updates frozen)` };
  if (!isMap(m.files)) return { ok: false, why: "the manifest has no files" };
  for (const [plat, e] of Object.entries(m.files)) {
    if (!PLAT_RE.test(plat)) return { ok: false, why: `a strange platform ${JSON.stringify(plat).slice(0, 40)}` };
    const bad = badEntry(plat, e, maxBytes);
    if (bad) return { ok: false, why: bad };
  }
  // (a later release's programs beside the host: their shape checked, their contents not this host's business)
  if (m.tools !== undefined) {
    if (!isMap(m.tools)) return { ok: false, why: "the manifest's tools aren't a map" };
    for (const [tool, plats] of Object.entries(m.tools)) {
      if (!TOOL_RE.test(tool) || !isMap(plats)) return { ok: false, why: `a strange tool ${JSON.stringify(tool).slice(0, 40)}` };
      for (const [plat, e] of Object.entries(plats)) {
        if (!PLAT_RE.test(plat)) return { ok: false, why: `${tool}: a strange platform` };
        const bad = badEntry(`${tool} ${plat}`, e, maxBytes);
        if (bad) return { ok: false, why: bad };
      }
    }
  }
  const c = compareVersions(m.version, running);
  if (!(c > 0)) return { ok: false, why: c === 0 ? `${m.version} is the version running` : `${m.version} is older than ${running} (never downgraded)`, upToDate: true };
  return { ok: true, manifest: { format: FORMAT, channel: m.channel, version: m.version, created: m.created, valid_until: m.valid_until, files: m.files as Record<string, FileEntry> } };
}

// ---- the install layout
export const layout = (dir: string) => ({
  bin: join(dir, "bin"), current: join(dir, "bin", "current"), previous: join(dir, "bin", "previous"), versions: join(dir, "versions"),
  pending: join(dir, "upgrade-pending.json"), note: join(dir, "upgrade-note.json"), admin: join(dir, "state", "admin.json"),
});
export const exeOf = (dir: string, v: string) => join(dir, "versions", v, EXE);
const LINK_RE = new RegExp(`(?:^|/)versions/([^/]+)/${EXE}$`);
/** The version a link (bin/current, bin/previous) points at, or null: also for a link into another folder's versions. */
export function linkVersion(link: string): string | null {
  try {
    const to = resolve(dirname(link), readlinkSync(link)), m = LINK_RE.exec(to), dir = dirname(dirname(resolve(link)));
    if (!m || !VERSION_RE.test(m[1])) return null;
    if (to === exeOf(dir, m[1])) return m[1];
    // (written with the folder's other name: a symlink to it, say)
    return realpathSync(dirname(dirname(dirname(to)))) === realpathSync(dir) ? m[1] : null;
  } catch { return null; }
}
export const isInstalled = (dir: string) => linkVersion(layout(dir).current) !== null;
export const isLink = (f: string) => { try { return lstatSync(f).isSymbolicLink(); } catch { return false; } };
/** The host's folder when none is named: the one this executable is installed in (<dir>/versions/<v>/sagebrush-host, which
 *  bin/current is a link to), so a second host's own commands act on that host; else $SB_HOST_DIR, else the usual one. */
export function defaultDir(exe: string = process.execPath): string {
  let real = exe;
  try { real = realpathSync(exe); } catch {}
  const v = dirname(real), versions = dirname(v);
  if (basename(real) === EXE && VERSION_RE.test(basename(v)) && basename(versions) === "versions") return dirname(versions);
  return process.env.SB_HOST_DIR || join(homedir(), ".sagebrush-host");
}
/** The versions there's an executable of in <dir>/versions, newest first. */
export function installedVersions(dir: string): string[] {
  let names: string[] = [];
  try { names = readdirSync(layout(dir).versions); } catch {}
  return names.filter((v) => VERSION_RE.test(v) && existsSync(exeOf(dir, v))).sort((a, b) => compareVersions(b, a));
}
const relink = (target: string, link: string) => {
  const tmp = `${link}.tmp-${randomBytes(4).toString("hex")}`;
  symlinkSync(target, tmp);
  try { renameSync(tmp, link); } catch (e) { try { unlinkSync(tmp); } catch {} throw e; }
};
/** bin/current to version `v` (a relative link, so the folder can move), bin/previous to what current was; each atomic. */
export function switchTo(dir: string, v: string): { from: string | null; to: string } {
  if (!VERSION_RE.test(v)) throw new Error(`not a version: ${v}`);
  const L = layout(dir);
  if (!existsSync(exeOf(dir, v)) || !statSync(exeOf(dir, v)).isFile()) throw new Error(`there's no version ${v} in ${L.versions}`);
  mkdirSync(L.bin, { recursive: true, mode: 0o700 });
  // (never another host's links: own.ts folderProblem has the words for an install)
  const real = realpathSync(L.bin);
  if (real !== join(realpathSync(dir), "bin")) throw new Error(`${L.bin} leads to ${real}, not a folder of its own: left as it is`);
  for (const l of [L.current, L.previous]) if (linkVersion(l) === null && (isLink(l) || existsSync(l))) throw new Error(`${l} isn't a link sagebrush-host made: left as it is (move it away first)`);
  const from = linkVersion(L.current);
  if (from && from !== v) relink(`../versions/${from}/${EXE}`, L.previous);
  relink(`../versions/${v}/${EXE}`, L.current);
  return { from, to: v };
}

// ---- a pending upgrade, its health, and the note the person sees
export type Pending = {
  from: string; to: string; attempts: number; at: number;
  /** why the last start failed, when the host could say (startFailed) */
  why?: string;
};
export type Note = { kind: "upgraded" | "rolled-back" | "failed"; from: string; to: string; at: number; text: string };
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const text = (v: unknown) => JSON.stringify(v, null, 1) + "\n";
/** A small file of this host's own, whole or as it was (0600). Where no new file can be made (a full disk: an upgrade may be
 *  what filled it), it's written over the old one, which takes no more room. Throws when that can't be either. */
export function put(f: string, t: string) {
  const tmp = `${f}.tmp-${randomBytes(4).toString("hex")}`;
  try {
    mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 });
    // (nothing of it stays when it can't be written)
    try { writeFileSync(tmp, t, { mode: 0o600 }); renameSync(tmp, f); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  } catch (e) { if (!over(f, t)) throw e; }
}
/** (only this user's own private file, never what a link leads to; a write that stops half way is taken back) */
function over(f: string, t: string): boolean {
  let fd: number;
  try { fd = openSync(f, constants.O_RDWR | constants.O_NOFOLLOW); } catch { return false; }
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.nlink !== 1 || s.uid !== process.getuid?.() || (s.mode & 0o077) !== 0 || s.size > 65_536) return false;
    const was = Buffer.alloc(s.size), now = Buffer.from(t), all = Buffer.concat([now, Buffer.alloc(Math.max(0, s.size - now.length), "\n")]);
    if (readSync(fd, was, 0, was.length, 0) !== was.length) return false;
    let n = 0;
    try { n = writeSync(fd, all, 0, all.length, 0); fsyncSync(fd); } catch { n = -1; }
    if (n === all.length) return true;
    try { writeSync(fd, was, 0, was.length, 0); ftruncateSync(fd, was.length); } catch {}
    return false;
  } catch { return false; } finally { closeSync(fd); }
}
export const readPending = (dir: string) => readJson<Pending>(layout(dir).pending);
export const writePending = (dir: string, p: Pending) => put(layout(dir).pending, text(p));
export const readNote = (dir: string) => readJson<Note>(layout(dir).note);
export const writeNote = (dir: string, n: Note) => put(layout(dir).note, text(n));
// (the versions rolled back here because they didn't come up healthy: never offered again, however many there are)
const FAILED: StateFormat<string[]> = {
  name: "failed releases", version: 1, initial: () => [],
  check: (d) => { if (!Array.isArray(d) || !d.every((v) => typeof v === "string" && VERSION_RE.test(v))) throw new Error("a list of versions"); return d as string[]; },
};
const failedFile = (dir: string) => join(dir, "state", "failed-versions.json");
/** The versions rolled back here (startupCheck); none if the file can't be read (said in `log`). */
export function readFailed(dir: string, log?: (s: string) => void): string[] {
  try { return readState(failedFile(dir), FAILED); } catch (e: any) { log?.(`[upgrade] ${e?.message ?? e}`); return []; }
}
/** `v` added to the failed releases; a file this host can't read (malformed, or a newer host's) is never replaced: it
 *  throws (a StateFileError), and the file stays as it was. */
export function addFailed(dir: string, v: string) {
  const have = readState(failedFile(dir), FAILED);
  if (have.includes(v)) return;
  mkdirSync(join(dir, "state"), { recursive: true, mode: 0o700 });
  writeState(failedFile(dir), FAILED, [...have, v]);
}
/** How many starts a new version gets to come up healthy; the next one rolls it back. */
export const MAX_ATTEMPTS = 2;
export type Startup = { action: "none" } | { action: "trial"; attempts: number } | { action: "rolled-back"; from: string; to: string; text: string };
/** A record that can't be written stops nothing: it's left as it was. */
const count = (dir: string, p: Pending) => { try { writePending(dir, p); } catch {} };
/** A note for the person, and what it says. Where it can't be written an older one goes: it would be taken for this one. */
const note = (dir: string, n: Note): string => { try { writeNote(dir, n); } catch { try { unlinkSync(layout(dir).note); } catch {} } return n.text; };
/** bin/current back to `from`. Where no new link can be made (a disk with no room for one), bin/previous, which is that
 *  version's, takes its place: that needs none. */
function switchBack(dir: string, from: string, to: string) {
  try { switchTo(dir, from); return; } catch (e) {
    const L = layout(dir);
    if (linkVersion(L.previous) !== from || linkVersion(L.current) !== to) throw e;
    renameSync(L.previous, L.current);
    try { relink(`../versions/${to}/${EXE}`, L.previous); } catch {}
  }
}
/** At the start of the host, before anything else: a pending upgrade to this version counts one more attempt; one more
 *  than MAX_ATTEMPTS switches bin/current back to the version it came from (the caller exits for the service to start
 *  that), with a note. Where it can't be switched back the record stays: this start goes on, and the next one tries again.
 *  A pending upgrade to another version is over (it was rolled back, or never switched). */
export function startupCheck(dir: string, running: string): Startup {
  const p = readPending(dir);
  if (!p) return { action: "none" };
  if (p.to !== running) { try { unlinkSync(layout(dir).pending); } catch {} return { action: "none" }; }
  const attempts = (Number.isSafeInteger(p.attempts) ? p.attempts : 0) + 1;
  if (attempts <= MAX_ATTEMPTS) { count(dir, { ...p, attempts }); return { action: "trial", attempts }; }
  const done = () => { try { unlinkSync(layout(dir).pending); } catch {} };
  if (typeof p.from !== "string" || !VERSION_RE.test(p.from) || !existsSync(exeOf(dir, p.from))) {
    done();
    note(dir, { kind: "failed", from: String(p.from), to: p.to, at: Date.now(), text: `the upgrade to ${p.to} didn't come up healthy, and ${p.from} isn't there to go back to` });
    return { action: "none" };
  }
  try { switchBack(dir, p.from, p.to); } catch { return { action: "trial", attempts }; }
  done();
  // (a failed-releases file this host can't read is left as it is; the rollback still happens, and the note says the
  //  failure wasn't recorded)
  let unrecorded = "";
  try { addFailed(dir, p.to); } catch (e: any) { unrecorded = ` (not recorded as failed: ${e?.message ?? e})`; }
  const why = typeof p.why === "string" && p.why ? `: ${p.why}` : ` (it started ${MAX_ATTEMPTS} times without coming up; its log says more)`;
  const said = note(dir, { kind: "rolled-back", from: p.from, to: p.to, at: Date.now(), text: `the upgrade to ${p.to} failed${why}; rolled back to ${p.from}${unrecorded}. ${p.to} isn't offered again by itself; running install.sh again installs it anyway` });
  return { action: "rolled-back", from: p.from, to: p.to, text: said };
}
const onPending = (dir: string, running: string, f: (p: Pending) => Pending) => {
  // (a record that can't be written, on a full disk say, is left as it was: never a reason of its own not to start)
  try { const p = readPending(dir); if (p?.to === running) writePending(dir, f(p)); } catch {}
};
/** Why a start of a version on trial failed, for the note if it's rolled back. */
export const startFailed = (dir: string, running: string, why: string) => onPending(dir, running, (p) => ({ ...p, why: why.replace(/\s+/g, " ").trim().slice(0, 300) }));
/** The host waits for something outside its version (its port, say: main.ts): this start isn't counted while it does, and
 *  is again (`waiting` false) once it goes on. */
export const trialWaits = (dir: string, running: string, waiting: boolean) => onPending(dir, running, (p) => ({ ...p, attempts: Math.max(0, p.attempts + (waiting ? -1 : 1)) }));
/** The host is up: a pending upgrade to this version succeeded, and what the person is told of it; null: there was none. */
export function markHealthy(dir: string, running: string): string | null {
  const p = readPending(dir);
  if (!p || p.to !== running) return null;
  // (a record that can't be taken away counts from the start again: this version did come up)
  try { unlinkSync(layout(dir).pending); } catch { count(dir, { ...p, attempts: 0 }); }
  return note(dir, { kind: "upgraded", from: p.from, to: p.to, at: Date.now(), text: compareVersions(p.to, p.from) > 0 ? `upgraded from ${p.from} to ${p.to}` : `rolled back from ${p.from} to ${p.to}` });
}

// ---- draining: no new turns; the running ones end ("idle"), or are interrupted and given a moment ("now")
export type When = "idle" | "now";
export class Drain {
  when: When;
  private result: Promise<"drained" | "cancelled">;
  private cancelled = false;
  private nowAt = 0;
  // (no parameter property: plain Node, which runs release/publish.mjs, only strips types)
  private o: { busy: () => number; when: When; interrupt?: () => void; pollMs?: number; graceMs?: number };
  constructor(o: { busy: () => number; when: When; interrupt?: () => void; pollMs?: number; graceMs?: number }) {
    this.o = o;
    this.when = o.when;
    if (o.when === "now") this.escalate();
    this.result = new Promise((resolve) => {
      const tick = () => {
        if (this.cancelled) return resolve("cancelled");
        if (this.o.busy() === 0) return resolve("drained");
        if (this.when === "now" && Date.now() - this.nowAt >= (this.o.graceMs ?? 5000)) return resolve("drained");
        setTimeout(tick, this.o.pollMs ?? 500);
      };
      tick();
    });
  }
  wait() { return this.result; }
  /** "now", for a drain waiting for idle: the running turns are interrupted. */
  escalate() { if (this.nowAt) return; this.when = "now"; this.nowAt = Date.now(); try { this.o.interrupt?.(); } catch {} }
  cancel() { this.cancelled = true; }
  get isCancelled() { return this.cancelled; }
}

// ---- downloads
/** A response's body, or an error past `max` bytes. */
export async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const len = Number(res.headers.get("content-length") ?? NaN);
  if (len > max) throw new Error(`${len} bytes, more than ${max}`);
  const parts: Uint8Array[] = []; let n = 0;
  for await (const c of res.body as any as AsyncIterable<Uint8Array>) { n += c.length; if (n > max) throw new Error(`more than ${max} bytes`); parts.push(c); }
  return Buffer.concat(parts);
}
/** How long a download may take: a slow line is let be, one that brings nothing is stopped by its own, shorter time. */
export const DOWNLOAD_MS = 6 * 3_600_000;
/** `url` downloaded to <dest>.part (0600), its size and sha256 checked against `e` while it comes and at the end, then
 *  made executable and renamed to `dest`. A failure throws and leaves `dest` as it was. */
export async function downloadVerified(url: string, e: FileEntry, dest: string, o: { maxBytes?: number; timeoutMs?: number; idleMs?: number } = {}) {
  const maxBytes = o.maxBytes ?? MAX_BYTES, part = `${dest}.part`;
  mkdirSync(join(dest, ".."), { recursive: true, mode: 0o700 });
  const ac = new AbortController();
  const all = setTimeout(() => ac.abort(new Error("the download took too long")), o.timeoutMs ?? DOWNLOAD_MS);
  let idle: ReturnType<typeof setTimeout> | undefined;
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(new Error("the download stalled")), o.idleMs ?? 60_000); };
  const fd = openSync(part, "w", 0o600);
  try {
    poke();
    const res = await fetch(url, { signal: ac.signal, redirect: "follow" });
    if (!res.ok || !res.body) throw new Error(`${e.name}: HTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") ?? NaN);
    if (len > e.size || len > maxBytes) throw new Error(`${e.name} is ${len} bytes, not the ${e.size} the manifest says`);
    const h = createHash("sha256"); let n = 0;
    for await (const c of res.body as any as AsyncIterable<Uint8Array>) {
      poke();
      n += c.length;
      if (n > e.size || n > maxBytes) throw new Error(`${e.name} is bigger than the ${e.size} bytes the manifest says`);
      h.update(c);
      for (let off = 0; off < c.length;) off += writeSync(fd, c, off);
    }
    fsyncSync(fd);
    if (n !== e.size) throw new Error(`${e.name} is ${n} bytes, not the ${e.size} the manifest says`);
    const got = h.digest("hex");
    if (got !== e.sha256) throw new Error(`${e.name}'s sha256 is ${got.slice(0, 12)}…, not the manifest's ${e.sha256.slice(0, 12)}…`);
    closeSync(fd);
    chmodSync(part, 0o755);
    renameSync(part, dest);
  } catch (err) {
    try { closeSync(fd); } catch {}
    try { unlinkSync(part); } catch {}
    throw ac.signal.aborted && ac.signal.reason instanceof Error ? ac.signal.reason : err;
  } finally { clearTimeout(all); clearTimeout(idle); }
}

export type UpdateStatus = { version: string; status: string; ready?: string; checked?: number; url: boolean };
export type UpdaterOpts = {
  dir: string; version: string; url: () => string | undefined;
  /** The keys built in (key.ts builtInKeys), or a test's own. */
  keys: { active: string; recovery: string };
  /** The channel this host follows, read again at each check (an install can change it); null: not known now. */
  channel: Channel | (() => Channel | null);
  platform?: string; maxBytes?: number;
  /** The versions rolled back here (readFailed): never offered again; a newer one is. */
  failed?: () => string | ReadonlyArray<string> | undefined;
  /** The version the last install put here (config.json): never removed, as that install may still be waiting to start it. */
  installed?: () => string | undefined;
  timeoutMs?: number; idleMs?: number;
  log?: (s: string) => void; onStatus?: (s: UpdateStatus) => void;
};
const NO_URL = "no update URL";
export class Updater {
  status: string;
  ready?: string;
  checked?: number;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** Versions an upgrade under way is going to (admin.ts): never pruned while held. */
  private held = new Set<string>();
  hold(v: string) { this.held.add(v); }
  unhold(v: string) { this.held.delete(v); }
  private isFailed(v: string) { const f = this.o.failed?.(); return typeof f === "string" ? f === v : !!f?.includes(v); }
  private busy: Promise<UpdateStatus> | null = null;
  private o: UpdaterOpts;
  constructor(o: UpdaterOpts) {
    this.o = o;
    this.status = o.url() ? "idle" : NO_URL;
    this.followed = this.channel();
    // (a newer version downloaded before: ready only if its kept manifest still checks out: recheck)
    this.recheck();
  }
  /** The channel `ready` was last checked for. */
  private followed: Channel | null;
  private channel(): Channel | null { const c = this.o.channel; return typeof c === "function" ? c() : c; }
  /** Is downloaded version `v` still one to install: its kept manifest (versions/<v>/manifest.json + .sig, as it came)
   *  verifies against the keys accepted NOW (a later statement may have revoked its signer), is for this host's channel,
   *  hasn't expired, names `v`, and its executable is the one it names. A version without them isn't. */
  releasable(v: string): boolean {
    const channel = this.channel();
    if (!channel) return false;
    try {
      const d = join(this.o.dir, "versions", v), bytes = readFileSync(join(d, "manifest.json")), sig = readFileSync(join(d, "manifest.sig"), "utf8");
      const r = verifyManifest(bytes, sig, acceptedKeys(this.o.dir, this.o.keys, this.o.log), "0.0.0", { channel, maxBytes: this.o.maxBytes });
      const e = r.ok ? r.manifest.files[this.o.platform ?? platformKey()] : undefined;
      return r.ok && r.manifest.version === v && !!e && matches(exeOf(this.o.dir, v), e);
    } catch { return false; }
  }
  /** Which downloaded version is ready, checked again (at start, after a key statement, before an upgrade): newer ones
   *  that no longer check out are removed (never the one bin/current runs, nor bin/previous: what a rollback runs). */
  recheck(): string | undefined {
    const L = layout(this.o.dir), current = linkVersion(L.current), previous = linkVersion(L.previous);
    this.ready = undefined;
    // (with no channel known nothing is ready, and nothing is removed for it)
    const known = this.channel() !== null;
    for (const v of installedVersions(this.o.dir)) {
      if (!(compareVersions(v, this.o.version) > 0) || v === current) continue;
      if (!this.isFailed(v) && this.releasable(v)) { this.ready ??= v; continue; }
      if (!known || this.isFailed(v) || this.held.has(v) || v === previous || v === this.o.installed?.()) continue;
      try { rmSync(join(layout(this.o.dir).versions, v), { recursive: true, force: true }); this.o.log?.(`[upgrade] ${v} no longer checks out (its signing key, channel or validity): removed`); } catch {}
    }
    if (this.ready) this.status = `ready ${this.ready}`;
    else if (/^ready /.test(this.status)) this.status = "up to date";
    return this.ready;
  }
  snapshot(): UpdateStatus { return { version: this.o.version, status: this.status, ...(this.ready ? { ready: this.ready } : {}), ...(this.checked ? { checked: this.checked } : {}), url: !!this.o.url() }; }
  private set(s: string) { this.status = s; this.o.log?.(`[upgrade] ${s}`); try { this.o.onStatus?.(this.snapshot()); } catch {} }
  /** Once `firstMs` after start, then every `everyMs`. */
  start(firstMs = 60_000, everyMs = 3_600_000) {
    const t = setTimeout(() => { void this.check(); const i = setInterval(() => void this.check(), everyMs); (i as any).unref?.(); this.timers.push(i); }, firstMs);
    (t as any).unref?.();
    this.timers.push(t);
  }
  stop() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } this.timers = []; }
  /** Check now (one check at a time: a second call while one runs gets that one). */
  check(): Promise<UpdateStatus> { return (this.busy ??= this.settled().finally(() => { this.busy = null; })); }
  /** A check, and another when the channel changed under it: what it found was for the channel before. */
  private async settled(): Promise<UpdateStatus> {
    let s = await this.run();
    for (let i = 0; i < 4 && this.channel() !== this.followed; i++) s = await this.run();
    return s;
  }
  private async run(): Promise<UpdateStatus> {
    // (the channel before the address: a config that can't be read has neither, and an install can change the one and
    //  drop the other)
    const channel = this.channel(), base = this.o.url()?.replace(/\/+$/, "");
    // (one downloaded before an install changed the channel is dropped)
    if (channel !== this.followed) { this.followed = channel; this.recheck(); }
    if (channel && !base) { if (this.status !== NO_URL) this.set(NO_URL); return this.snapshot(); }
    if (!channel) { this.set("error config.json can't be read, so which releases this host follows isn't known"); return this.snapshot(); }
    this.set("checking");
    try {
      const get = async (name: string, max: number) => {
        const res = await fetch(`${base}/${name}`, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
        if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
        return readCapped(res, max);
      };
      // (the key statement first: a 404 means there's none; anything else that doesn't verify stops the check)
      const ks = await fetch(`${base}/keys.json`, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
      if (ks.ok) {
        const kb = await readCapped(ks, MANIFEST_MAX), sig = new TextDecoder().decode(await get("keys.sig", SIG_MAX));
        const kv = verifyKeyStatement(kb, sig, this.o.keys.recovery);
        if (!kv.ok) { this.set(`error ${kv.why}`); return this.snapshot(); }
        if (acceptStatement(this.o.dir, kb, sig, this.o.keys.recovery, this.o.log)) { this.o.log?.(`[upgrade] release keys: statement ${kv.statement.seq} accepted`); this.recheck(); }
      } else if (ks.status !== 404) throw new Error(`keys.json: HTTP ${ks.status}`);
      const [bytes, sig] = await Promise.all([get("manifest.json", MANIFEST_MAX), get("manifest.sig", SIG_MAX)]);
      this.checked = Date.now();
      const maxBytes = this.o.maxBytes ?? MAX_BYTES;
      const v = verifyManifest(bytes, new TextDecoder().decode(sig), acceptedKeys(this.o.dir, this.o.keys, this.o.log), this.o.version, { channel, maxBytes });
      if (!v.ok) { this.set(v.upToDate ? (this.ready ? `ready ${this.ready}` : "up to date") : `error ${v.why}`); return this.snapshot(); }
      const m = v.manifest, plat = this.o.platform ?? platformKey(), e = m.files[plat];
      if (this.isFailed(m.version)) { this.set(`up to date (${m.version} was rolled back here; waiting for a newer one, or for install.sh to be run again)`); return this.snapshot(); }
      if (!e) { this.set(`error ${m.version} has no build for ${plat}`); return this.snapshot(); }
      if (this.ready && compareVersions(this.ready, m.version) > 0) { this.set(`ready ${this.ready}`); return this.snapshot(); }
      const dest = exeOf(this.o.dir, m.version), L = layout(this.o.dir);
      if (!matches(dest, e)) {
        // (a version bin/current or bin/previous runs is never replaced in place: a failed download would leave nothing
        //  to run or to roll back to; other bytes under its number aren't this release's)
        if (existsSync(dest) && [linkVersion(L.current), linkVersion(L.previous)].includes(m.version)) {
          this.set(`error ${m.version} is already here (bin/current or bin/previous) with other bytes than the release's: not replaced`);
          return this.snapshot();
        }
        this.set(`downloading ${m.version}`);
        // (downloaded beside it and renamed over it only once verified: a failure leaves what was there)
        await downloadVerified(`${base}/${e.name}`, e, dest, { maxBytes, timeoutMs: this.o.timeoutMs, idleMs: this.o.idleMs });
      }
      // (its manifest kept beside it, as it came, so it's checked again before it's installed)
      for (const [name, data] of [["manifest.sig", sig], ["manifest.json", bytes]] as const) {
        const f = join(this.o.dir, "versions", m.version, name), tmp = `${f}.tmp-${randomBytes(4).toString("hex")}`;
        writeFileSync(tmp, data, { mode: 0o600 });
        renameSync(tmp, f);
      }
      // (another channel now, or none known: not offered, and nothing pruned for it; settled looks again)
      if (this.channel() !== channel) return this.snapshot();
      this.ready = m.version;
      this.set(`ready ${m.version}`);
      this.prune();
    } catch (err: any) {
      this.set(`error ${String(err?.message ?? err).slice(0, 200)}`);
    }
    return this.snapshot();
  }
  /** Versions no longer needed: all but this one, current, previous, the one ready, a pending upgrade's, the last
   *  install's and the one an upgrade under way is going to. */
  prune() {
    const L = layout(this.o.dir), p = readPending(this.o.dir);
    const keep = new Set([this.o.version, linkVersion(L.current), linkVersion(L.previous), this.ready, p?.from, p?.to, this.o.installed?.(), ...this.held].filter(Boolean) as string[]);
    let names: string[] = [];
    try { names = readdirSync(L.versions); } catch {}
    for (const v of names) if (VERSION_RE.test(v) && !keep.has(v)) { try { rmSync(join(L.versions, v), { recursive: true, force: true }); this.o.log?.(`[upgrade] removed version ${v}`); } catch {} }
  }
}
const sha256File = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
/** Is `f` a file with this entry's size and sha256? */
export function matches(f: string, e: FileEntry): boolean {
  try { const s = statSync(f); return s.isFile() && s.size === e.size && sha256File(f) === e.sha256; } catch { return false; }
}
