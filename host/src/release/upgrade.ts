// Upgrades: a new version downloads by itself, signed, and is installed only when the person asks; a version that doesn't
// come up healthy is rolled back by itself.
//
// - A release is <update url>/manifest.json, {format: "sagebrush-host-release", version: "0.1.N", created, files:
//   {"linux-x64": {name, sha256, size}, "linux-arm64": ..., "darwin-arm64": ..., "darwin-x64": ...}}, and manifest.sig:
//   an Ed25519 signature (base64) over manifest.json's exact bytes by the release key (key.ts holds its public half).
//   host/release/manifest.ts writes both. Fields a host doesn't know (a later release's `tools`, say) are checked for
//   shape and otherwise ignored, so an older host can read a newer manifest.
// - The updater: a minute after start, then hourly, it fetches the manifest and its signature, checks the signature,
//   refuses a version not newer than the running one (never a downgrade), and downloads this platform's executable to
//   <dir>/versions/<v>/sagebrush-host.part (timeouts, a size cap), checks size and sha256 while it comes and at the end,
//   and only then makes it executable and renames it into place. It never installs anything.
// - The install layout (service.ts lays it out): <dir>/versions/<v>/sagebrush-host, and <dir>/bin/current (what the
//   service runs) and <dir>/bin/previous, links to those, each switched atomically (a new link renamed over the old).
// - An upgrade (admin.ts) drains (no new turns; the running ones end, or with "now" are interrupted), switches current,
//   writes <dir>/upgrade-pending.json {from, to, attempts, at} and exits with RESTART_CODE for the service to start the
//   new one. At each start (startupCheck, before the host loads) the pending upgrade's attempts go up; the host being up
//   (its pairing link printed: markHealthy) ends it. A start past MAX_ATTEMPTS switches back to `from`, with a note.
import { createHash, createPublicKey, randomBytes, sign, verify, type KeyObject } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";

/** The exit code that asks the service (systemd's Restart=always, launchd's KeepAlive, the Docker entrypoint's loop) to
 *  start the host again. */
export const RESTART_CODE = 75;
export const FORMAT = "sagebrush-host-release";
export const EXE = "sagebrush-host";
/** No executable bigger than this is accepted. */
export const MAX_BYTES = 400 << 20;
export const MANIFEST_MAX = 64 << 10, SIG_MAX = 1 << 10;
export const VERSION_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,15})(?:-([A-Za-z0-9.]{1,30}))?$/;
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,79}$/;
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
export type Manifest = { format: typeof FORMAT; version: string; created: string; files: Record<string, FileEntry> };

/** A public key: an Ed25519 key's raw 32 bytes, base64 (as key.ts has it), or a KeyObject. */
export function publicKeyOf(k: string | KeyObject): KeyObject {
  if (typeof k !== "string") return k;
  const raw = Buffer.from(k, "base64");
  if (raw.length !== 32) throw new Error("an Ed25519 public key is 32 bytes");
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") }, format: "jwk" });
}
/** A manifest's signature (base64) by a private key (the release workflow's, or a test's own). */
export const signManifest = (bytes: Uint8Array, privateKey: KeyObject): string => sign(null, bytes, privateKey).toString("base64");

/** Not ok with `upToDate`: signed and well-formed, but not newer than the version running. */
export type Verdict = { ok: true; manifest: Manifest } | { ok: false; why: string; upToDate?: boolean };
function badEntry(label: string, e: any, maxBytes: number): string | null {
  if (!e || typeof e !== "object" || typeof e.name !== "string" || !NAME_RE.test(e.name)) return `${label}: not a plain file name`;
  if (typeof e.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(e.sha256)) return `${label}: no sha256`;
  if (!Number.isSafeInteger(e.size) || e.size <= 0) return `${label}: no size`;
  if (e.size > maxBytes) return `${label}: ${e.size} bytes, more than the ${maxBytes} accepted`;
  return null;
}
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/** The manifest's exact bytes and signature checked against `key`, then what it says: its format, well-formed entries
 *  (a plain file name, a sha256, a size up to `maxBytes`), and a version newer than `running`. */
export function verifyManifest(bytes: Uint8Array, sig: string, key: string | KeyObject, running: string, maxBytes = MAX_BYTES): Verdict {
  if (bytes.length > MANIFEST_MAX) return { ok: false, why: "the manifest is too big" };
  const t = sig.trim();
  if (!/^[A-Za-z0-9+/]{86}==$/.test(t)) return { ok: false, why: "the signature isn't an Ed25519 signature in base64" };
  let good = false;
  try { good = verify(null, bytes, publicKeyOf(key), Buffer.from(t, "base64")); } catch {}
  if (!good) return { ok: false, why: "the manifest's signature doesn't match the release key" };
  let m: any;
  try { m = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return { ok: false, why: "the manifest isn't JSON" }; }
  if (!isMap(m) || m.format !== FORMAT) return { ok: false, why: `the manifest's format isn't ${FORMAT}` };
  if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) return { ok: false, why: "the manifest's version isn't a version" };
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
  return { ok: true, manifest: { format: FORMAT, version: m.version, created: String(m.created ?? ""), files: m.files as Record<string, FileEntry> } };
}

// ---- the install layout
export const layout = (dir: string) => ({
  bin: join(dir, "bin"), current: join(dir, "bin", "current"), previous: join(dir, "bin", "previous"), versions: join(dir, "versions"),
  pending: join(dir, "upgrade-pending.json"), note: join(dir, "upgrade-note.json"), admin: join(dir, "state", "admin.json"),
});
export const exeOf = (dir: string, v: string) => join(dir, "versions", v, EXE);
const LINK_RE = new RegExp(`(?:^|/)versions/([^/]+)/${EXE}$`);
/** The version a link (bin/current, bin/previous) points at, or null. */
export function linkVersion(link: string): string | null {
  try { const m = LINK_RE.exec(readlinkSync(link)); return m && VERSION_RE.test(m[1]) ? m[1] : null; } catch { return null; }
}
export const isInstalled = (dir: string) => linkVersion(layout(dir).current) !== null;
export const isLink = (f: string) => { try { return lstatSync(f).isSymbolicLink(); } catch { return false; } };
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
  const from = linkVersion(L.current);
  if (from && from !== v) relink(`../versions/${from}/${EXE}`, L.previous);
  relink(`../versions/${v}/${EXE}`, L.current);
  return { from, to: v };
}

// ---- a pending upgrade, its health, and the note the person sees
export type Pending = { from: string; to: string; attempts: number; at: number };
export type Note = { kind: "upgraded" | "rolled-back" | "failed"; from: string; to: string; at: number; text: string };
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const writeJson = (f: string, v: unknown) => {
  mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, JSON.stringify(v, null, 1) + "\n", { mode: 0o600 });
  renameSync(tmp, f);
};
export const readPending = (dir: string) => readJson<Pending>(layout(dir).pending);
export const writePending = (dir: string, p: Pending) => writeJson(layout(dir).pending, p);
export const readNote = (dir: string) => readJson<Note>(layout(dir).note);
export const writeNote = (dir: string, n: Note) => writeJson(layout(dir).note, n);
/** How many starts a new version gets to come up healthy; the next one rolls it back. */
export const MAX_ATTEMPTS = 2;
export type Startup = { action: "none" } | { action: "trial"; attempts: number } | { action: "rolled-back"; from: string; to: string };
/** At the start of the host, before anything else: a pending upgrade to this version counts one more attempt; one more
 *  than MAX_ATTEMPTS switches bin/current back to the version it came from (the caller exits for the service to start
 *  that), with a note. A pending upgrade to another version is over (it was rolled back, or never switched). */
export function startupCheck(dir: string, running: string): Startup {
  const p = readPending(dir);
  if (!p) return { action: "none" };
  if (p.to !== running) { try { unlinkSync(layout(dir).pending); } catch {} return { action: "none" }; }
  const attempts = (Number.isSafeInteger(p.attempts) ? p.attempts : 0) + 1;
  if (attempts <= MAX_ATTEMPTS) { writePending(dir, { ...p, attempts }); return { action: "trial", attempts }; }
  try { unlinkSync(layout(dir).pending); } catch {}
  if (typeof p.from !== "string" || !VERSION_RE.test(p.from) || !existsSync(exeOf(dir, p.from))) {
    writeNote(dir, { kind: "failed", from: String(p.from), to: p.to, at: Date.now(), text: `the upgrade to ${p.to} didn't come up healthy, and ${p.from} isn't there to go back to` });
    return { action: "none" };
  }
  switchTo(dir, p.from);
  writeNote(dir, { kind: "rolled-back", from: p.from, to: p.to, at: Date.now(), text: `the upgrade to ${p.to} failed; rolled back to ${p.from}` });
  return { action: "rolled-back", from: p.from, to: p.to };
}
/** The host is up (its link printed): a pending upgrade to this version succeeded. */
export function markHealthy(dir: string, running: string): boolean {
  const p = readPending(dir);
  if (!p || p.to !== running) return false;
  try { unlinkSync(layout(dir).pending); } catch {}
  writeNote(dir, { kind: "upgraded", from: p.from, to: p.to, at: Date.now(), text: compareVersions(p.to, p.from) > 0 ? `upgraded from ${p.from} to ${p.to}` : `rolled back from ${p.from} to ${p.to}` });
  return true;
}

// ---- draining: no new turns; the running ones end ("idle"), or are interrupted and given a moment ("now")
export type When = "idle" | "now";
export class Drain {
  when: When;
  private result: Promise<"drained" | "cancelled">;
  private cancelled = false;
  private nowAt = 0;
  constructor(private o: { busy: () => number; when: When; interrupt?: () => void; pollMs?: number; graceMs?: number }) {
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
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const len = Number(res.headers.get("content-length") ?? NaN);
  if (len > max) throw new Error(`${len} bytes, more than ${max}`);
  const parts: Uint8Array[] = []; let n = 0;
  for await (const c of res.body as any as AsyncIterable<Uint8Array>) { n += c.length; if (n > max) throw new Error(`more than ${max} bytes`); parts.push(c); }
  return Buffer.concat(parts);
}
/** `url` downloaded to <dest>.part (0600), its size and sha256 checked against `e` while it comes and at the end, then
 *  made executable and renamed to `dest`. A failure throws and leaves `dest` as it was. */
export async function downloadVerified(url: string, e: FileEntry, dest: string, o: { maxBytes?: number; timeoutMs?: number; idleMs?: number } = {}) {
  const maxBytes = o.maxBytes ?? MAX_BYTES, part = `${dest}.part`;
  mkdirSync(join(dest, ".."), { recursive: true, mode: 0o700 });
  const ac = new AbortController();
  const all = setTimeout(() => ac.abort(new Error("the download took too long")), o.timeoutMs ?? 20 * 60_000);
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
  /** The release key (key.ts's), or a test's own. */
  publicKey: string | KeyObject;
  platform?: string; maxBytes?: number;
  /** A version rolled back here (the note's): never offered again; a newer one is. */
  failed?: () => string | undefined;
  timeoutMs?: number; idleMs?: number;
  log?: (s: string) => void; onStatus?: (s: UpdateStatus) => void;
};
export class Updater {
  status = "idle";
  ready?: string;
  checked?: number;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private busy: Promise<UpdateStatus> | null = null;
  constructor(private o: UpdaterOpts) {
    // (a newer version downloaded before: ready (only a verified download is ever named sagebrush-host))
    const have = installedVersions(o.dir).find((v) => compareVersions(v, o.version) > 0 && v !== o.failed?.());
    if (have) { this.ready = have; this.status = `ready ${have}`; }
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
  check(): Promise<UpdateStatus> { return (this.busy ??= this.run().finally(() => { this.busy = null; })); }
  private async run(): Promise<UpdateStatus> {
    const base = this.o.url()?.replace(/\/+$/, "");
    if (!base) { this.set("no update URL"); return this.snapshot(); }
    this.set("checking");
    try {
      const get = async (name: string, max: number) => {
        const res = await fetch(`${base}/${name}`, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
        if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
        return readCapped(res, max);
      };
      const [bytes, sig] = await Promise.all([get("manifest.json", MANIFEST_MAX), get("manifest.sig", SIG_MAX)]);
      this.checked = Date.now();
      const maxBytes = this.o.maxBytes ?? MAX_BYTES;
      const v = verifyManifest(bytes, new TextDecoder().decode(sig), this.o.publicKey, this.o.version, maxBytes);
      if (!v.ok) { this.set(v.upToDate ? (this.ready ? `ready ${this.ready}` : "up to date") : `error ${v.why}`); return this.snapshot(); }
      const m = v.manifest, plat = this.o.platform ?? platformKey(), e = m.files[plat];
      if (m.version === this.o.failed?.()) { this.set(`up to date (${m.version} was rolled back here; waiting for a newer one)`); return this.snapshot(); }
      if (!e) { this.set(`error ${m.version} has no build for ${plat}`); return this.snapshot(); }
      if (this.ready && compareVersions(this.ready, m.version) > 0) { this.set(`ready ${this.ready}`); return this.snapshot(); }
      const dest = exeOf(this.o.dir, m.version);
      if (!matches(dest, e)) {
        this.set(`downloading ${m.version}`);
        try { if (existsSync(dest)) unlinkSync(dest); } catch {}
        await downloadVerified(`${base}/${e.name}`, e, dest, { maxBytes, timeoutMs: this.o.timeoutMs, idleMs: this.o.idleMs });
      }
      this.ready = m.version;
      this.set(`ready ${m.version}`);
      this.prune();
    } catch (err: any) {
      this.set(`error ${String(err?.message ?? err).slice(0, 200)}`);
    }
    return this.snapshot();
  }
  /** Versions no longer needed: all but this one, current, previous, the one ready and a pending upgrade's. */
  prune() {
    const L = layout(this.o.dir), p = readPending(this.o.dir);
    const keep = new Set([this.o.version, linkVersion(L.current), linkVersion(L.previous), this.ready, p?.from, p?.to].filter(Boolean) as string[]);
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
