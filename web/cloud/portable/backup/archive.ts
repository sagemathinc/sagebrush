// A backup's protection: age v1 (the `age-encryption` library, pinned; no crypto of ours) to an X25519 recipient, and
// a record (COMPLETE.json) authenticated with HMAC-SHA-256 under the site's backup MAC key.
//
// Who holds what: the server's data directory holds the recipient (public) and the MAC key; the operator's key file
// holds the identity (it decrypts) and the same MAC key.  The MAC is what an attacker who can write the bucket lacks:
// age alone authenticates a file against anyone without its file key, but anyone who knows the recipient can make a
// well-formed archive, and the recipient isn't a secret.  The record binds the archive's id, its creation time, the
// release and schema it came from, and the ciphertext's length and sha256, so restore checks the MAC over the whole
// ciphertext before decrypting a byte, and an old archive can't be relabelled as a new one.
import * as age from "age-encryption";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { EARLIER } from "../migrate.ts";
import { writeAll } from "../write-all.ts";

export class BackupError extends Error {}

// ---- keys

export interface BackupKey {
  /** AGE-SECRET-KEY-1… */
  identity: string;
  /** 32 bytes */
  mac: Uint8Array;
}
const MAC_PREFIX = "sagebrush-backup-mac:";
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");

/** A new identity, its recipient, and a MAC key */
export async function newKey(): Promise<BackupKey & { recipient: string }> {
  const identity = await age.generateX25519Identity();
  return { identity, recipient: await age.identityToRecipient(identity), mac: new Uint8Array(randomBytes(32)) };
}
export const macKeyText = (mac: Uint8Array) => b64u(mac);
export function macKeyFrom(text: string): Uint8Array {
  const b = /^[A-Za-z0-9_-]{43}$/.test(text) ? Buffer.from(text, "base64url") : null;
  if (!b || b.length !== 32) throw new BackupError("a backup MAC key is 32 bytes, base64url");
  return new Uint8Array(b);
}
export const recipientOf = (identity: string) => age.identityToRecipient(identity);

/** The key file's text: a comment, the identity, the MAC key */
export const keyFileText = (k: BackupKey) => `# sagebrush-server backup key: it decrypts this site's backups and checks they are its own. Keep it away from\n# the backups (not in the bucket, not on the server's disk alone).\n${k.identity}\n${MAC_PREFIX}${macKeyText(k.mac)}\n`;

/** Write a new key file: 0600, created exclusively (an existing file is never replaced), fsynced, its directory too */
export function writeKeyFile(path: string, k: BackupKey) {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeAll(fd, keyFileText(k));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const d = openSync(dirname(path), "r");
  fsyncSync(d);
  closeSync(d);
}

/** A key file's text, parsed strictly: exactly one identity and one MAC key; comments and blank lines aside */
export function parseKey(text: string): BackupKey {
  let identity: string | null = null, mac: Uint8Array | null = null;
  for (const raw of text.split("\n")) {
    const l = raw.replace(/\r$/, "").trim();
    if (!l || l.startsWith("#")) continue;
    if (/^AGE-SECRET-KEY-1[0-9A-Z]+$/.test(l)) {
      if (identity) throw new BackupError("the key file has two identities");
      identity = l;
    } else if (l.startsWith(MAC_PREFIX)) {
      if (mac) throw new BackupError("the key file has two MAC keys");
      mac = macKeyFrom(l.slice(MAC_PREFIX.length));
    } else throw new BackupError("the key file has a line that is neither an identity nor the MAC key");
  }
  if (!identity || !mac) throw new BackupError("the key file needs the identity (AGE-SECRET-KEY-1…) and the MAC key (sagebrush-backup-mac:…)");
  return { identity, mac };
}

/** A key file's most bytes */
export const KEY_MAX = 4096;
/** COMPLETE.json's most bytes: it is read before it is authenticated, so never more than this */
export const RECORD_MAX = 64 * 1024;

/**
 * At most `max` bytes of a stream: past that the stream is cancelled and this throws (nothing past the limit is
 * buffered).  `what` names it in the error.
 */
export async function readBounded(stream: ReadableStream<Uint8Array>, max: number, what: string): Promise<Uint8Array> {
  const r = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await r.cancel().catch(() => {});
      throw new BackupError(`${what} is larger than ${max} bytes: refused unread`);
    }
    parts.push(value);
  }
  return new Uint8Array(Buffer.concat(parts));
}

/** The key, from a file (ours, a regular file, not open to others) or from stdin ("-"); never from argv */
export async function readKey(where: string): Promise<BackupKey> {
  if (where === "-") return parseKey(new TextDecoder().decode(await readBounded(Bun.stdin.stream(), KEY_MAX, "the key on stdin")));
  const st = lstatSync(where);
  if (st.isSymbolicLink() || !st.isFile()) throw new BackupError(`${where} isn't a regular file`);
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new BackupError(`${where} isn't owned by this user`);
  if ((st.mode & 0o077) !== 0) throw new BackupError(`${where} is open to other users (chmod 600 it)`);
  if (st.size > KEY_MAX) throw new BackupError(`${where} is larger than ${KEY_MAX} bytes: not a key file`);
  return parseKey(readFileSync(where, "utf8"));
}

// ---- the record

export interface BackupSource {
  /** the installed release's assets n, server commits (MANIFEST.json); null from a source checkout */
  assets_n: number | null;
  cloud: string | null;
  core: string | null;
  /** the share database's recorded migrations, sorted */
  migrations: string[];
}
export interface BackupRecord {
  v: 1;
  id: string;
  created: string;
  source: BackupSource;
  /** the ciphertext's length and sha256 */
  bytes: number;
  sha256: string;
  /** made with --loopback-drill (an http endpoint on this machine) */
  drill: boolean;
  /** HMAC-SHA-256 (base64url) over everything above */
  mac: string;
}

export const ID = /^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$/;
const ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const HEX40 = /^[0-9a-f]{40}$/;
const MIGRATION = /^[a-z]+\/[0-9A-Za-z_.-]{1,120}$/;

/** A new backup's id: its UTC time and 32 random bits; and that time */
export function newId(now = new Date()): { id: string; created: string } {
  const created = now.toISOString();
  return { id: `${created.slice(0, 19).replace(/[-:]/g, "")}Z-${randomBytes(4).toString("hex")}`, created };
}

/** The problems with a source description, if any (each field's form) */
function sourceProblem(s: BackupSource): string | null {
  if (s.assets_n !== null && !(Number.isSafeInteger(s.assets_n) && s.assets_n >= 0)) return "assets_n";
  if (s.cloud !== null && !HEX40.test(s.cloud)) return "cloud";
  if (s.core !== null && !HEX40.test(s.core)) return "core";
  if (!Array.isArray(s.migrations) || !s.migrations.every((m) => typeof m === "string" && (MIGRATION.test(m) || EARLIER.includes(m)))) return "migrations";
  if (s.migrations.some((m, i) => i > 0 && s.migrations[i - 1] >= m)) return "migrations (unsorted or repeated)";
  return null;
}

/** The exact bytes the MAC covers: one field per line, each checked for its form first */
function macInput(r: Omit<BackupRecord, "mac">): string {
  if (r.v !== 1) throw new BackupError("an unknown record version");
  if (!ID.test(r.id)) throw new BackupError("a malformed backup id");
  if (!ISO.test(r.created)) throw new BackupError("a malformed creation time");
  const bad = sourceProblem(r.source);
  if (bad) throw new BackupError(`a malformed source (${bad})`);
  if (!Number.isSafeInteger(r.bytes) || r.bytes < 0) throw new BackupError("a malformed length");
  if (!/^[0-9a-f]{64}$/.test(r.sha256)) throw new BackupError("a malformed sha256");
  if (typeof r.drill !== "boolean") throw new BackupError("a malformed drill flag");
  return ["sagebrush-backup-v1", `id=${r.id}`, `created=${r.created}`, `assets_n=${r.source.assets_n ?? "none"}`, `cloud=${r.source.cloud ?? "none"}`, `core=${r.source.core ?? "none"}`, `migrations=${r.source.migrations.join(",")}`, `bytes=${r.bytes}`, `sha256=${r.sha256}`, `drill=${r.drill}`, ""].join("\n");
}
const hmac = (key: Uint8Array, s: string) => createHmac("sha256", key).update(s).digest();

export function sealRecord(r: Omit<BackupRecord, "mac">, macKey: Uint8Array): BackupRecord {
  return { ...r, mac: b64u(hmac(macKey, macInput(r))) };
}

/** A record read from storage: its form, then its MAC (in constant time); throws on either */
export function openRecord(text: string, macKey: Uint8Array): BackupRecord {
  let r: BackupRecord;
  try {
    r = JSON.parse(text);
  } catch {
    throw new BackupError("COMPLETE.json isn't JSON");
  }
  if (!r || typeof r !== "object") throw new BackupError("COMPLETE.json isn't a record");
  const { mac, ...rest } = r;
  const keys = Object.keys(r).sort().join(",");
  if (keys !== "bytes,created,drill,id,mac,sha256,source,v") throw new BackupError("COMPLETE.json has unexpected fields");
  if (Object.keys(r.source ?? {}).sort().join(",") !== "assets_n,cloud,core,migrations") throw new BackupError("COMPLETE.json's source has unexpected fields");
  const want = hmac(macKey, macInput(rest));
  // (only the one spelling sealRecord writes: the decoder ignores the last character's 2 unused bits, so 4 spellings
  // would otherwise give the same bytes)
  const decoded = typeof mac === "string" && /^[A-Za-z0-9_-]{43}$/.test(mac) ? Buffer.from(mac, "base64url") : Buffer.alloc(0);
  const got = b64u(decoded) === mac ? decoded : Buffer.alloc(0);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new BackupError("this backup's record isn't authenticated by this key: it was made for another site, or changed");
  return r;
}

// ---- age

/** The ciphertext, and its exact length for a plaintext of `n` bytes (age's own figure, header included) */
export async function encrypt(recipient: string, plaintext: ReadableStream<Uint8Array>, n: number): Promise<{ stream: ReadableStream<Uint8Array>; size: number }> {
  const e = new age.Encrypter();
  e.addRecipient(recipient);
  const stream = (await e.encrypt(plaintext)) as age.ReadableStreamWithSize;
  return { stream, size: stream.size(n) };
}
export function decrypt(identity: string, ciphertext: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const d = new age.Decrypter();
  d.addIdentity(identity);
  return d.decrypt(ciphertext) as Promise<ReadableStream<Uint8Array>>;
}
/**
 * Before any backup or restore: encrypt and decrypt 64 KiB + 1 under a fresh identity, and check that a flipped byte
 * and a cut stream both fail.  If the library is missing or wrong, backup and restore refuse; there is no fallback.
 */
export async function selfTest(): Promise<void> {
  try {
    const k = await newKey();
    const data = new Uint8Array(randomBytes(65537));
    const enc = await encrypt(k.recipient, new Response(data).body!, data.length);
    const ct = new Uint8Array(await new Response(enc.stream).arrayBuffer());
    if (ct.length !== enc.size) throw new Error(`the ciphertext is ${ct.length} bytes, not the ${enc.size} predicted`);
    const back = new Uint8Array(await new Response(await decrypt(k.identity, new Response(ct).body!)).arrayBuffer());
    if (Buffer.compare(Buffer.from(back), Buffer.from(data)) !== 0) throw new Error("a round trip changed the bytes");
    const flipped = ct.slice();
    flipped[flipped.length - 100] ^= 1;
    const fails = async (b: Uint8Array) => {
      try {
        await new Response(await decrypt(k.identity, new Response(b).body!)).arrayBuffer();
        return false;
      } catch {
        return true;
      }
    };
    if (!(await fails(flipped))) throw new Error("a flipped byte decrypted");
    if (!(await fails(ct.subarray(0, ct.length - 17)))) throw new Error("a cut stream decrypted");
  } catch (e) {
    throw new BackupError(`the encryption library failed its self-test, so backup and restore refuse: ${(e as Error).message}`);
  }
}
