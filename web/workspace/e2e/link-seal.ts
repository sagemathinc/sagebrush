// A private link (design: e2e-encryption.md §5, "A link share"): files anybody with the link can read, and our servers
// can't. The link is /s/<id>#k=<key>: 32 random bytes that never leave the browsers that have it, for a browser never
// sends what follows the #. What is uploaded, each an ordinary file of an ordinary share:
//
//   "m"        the sealed manifest: the title, the license, who it's by, when, and each file's path, id, size and hash
//   "0", "1"…  the files, sealed, in the manifest's order
//
// Each is one sealObject (chunks.ts) under the link's key, an HKDF content key: a fresh key of its own for every sealing,
// all chunks bound to what they are of, in which order, and how long. One sealed file is its seal id (32 bytes) and its
// chunks one after the other; the plaintext's length follows from its size. A file is bound to its random id, which only
// the manifest names, so another file of the link put in its place doesn't open.
//
// What the server learns: how many files, their sizes, and when. What it can still do: serve an older version of the
// same link as the newest one, or nothing.
import { CHUNK, TAG, importCek, openObject, sealObject } from "./chunks.ts";
import { pinnedCodec } from "./codecs.ts";
import { wellFormed } from "./bytes.ts";
import type { ObjectHeader } from "./chunks.ts";

export type LinkFile = Readonly<{ path: string; /** the name its sealing is bound to */ id: string; size: number; sha256: string }>;
export type LinkManifest = Readonly<{ title: string; license?: string; author?: string; created: string; files: readonly LinkFile[] }>;

/** the sealed manifest's name among the uploaded files */
export const MANIFEST = "m";
const FORMAT = "sagebrush-link", VERSION = 1, SEAL = 32, STORE = pinnedCodec("store.1"), ID = /^[0-9a-f]{32}$/, HEX64 = /^[0-9a-f]{64}$/, MANIFEST_MAX = 64 << 20;
const bad = (what: string): never => { throw new Error(what); };
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** A new link's key: as it stands in the link (43 characters), and to seal with. */
export async function newLinkKey(): Promise<{ text: string; key: CryptoKey }> {
  const raw = random(32);
  try { return { text: btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), key: await importCek(raw) }; } finally { raw.fill(0); }
}
/** The key a link has, or null: it isn't one. */
export async function linkKey(text: unknown): Promise<CryptoKey | null> {
  // (the last of the 43 characters has two bits of nothing: only one way to write each key)
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(text)) return null;
  const raw = Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
  try { return await importCek(raw); } finally { raw.fill(0); }
}

const header = (kind: "link-manifest" | "link-file", object: string, length: number): ObjectHeader =>
  ({ account: "link", kind, object, version: String(VERSION), codec: STORE.name, plaintextLength: length, compressedLength: length });
async function seal(key: CryptoKey, kind: "link-manifest" | "link-file", object: string, bytes: Uint8Array): Promise<Uint8Array> {
  const { sealId, chunks } = await sealObject(key, header(kind, object, bytes.length), bytes);
  const out = new Uint8Array(sealedSize(bytes.length));
  out.set(sealId);
  let at = SEAL;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
async function open(key: CryptoKey, kind: "link-manifest" | "link-file", object: string, sealed: Uint8Array): Promise<Uint8Array> {
  const length = plainSize(sealed.length);
  if (length === null) return bad("it isn't whole");
  const chunks: Uint8Array[] = [];
  for (let at = SEAL; at < sealed.length; at += CHUNK + TAG) chunks.push(sealed.subarray(at, Math.min(sealed.length, at + CHUNK + TAG)));
  const max = Math.max(1, length);
  return openObject(key, header(kind, object, length), { sealId: sealed.slice(0, SEAL), chunks }, STORE.inflate, { maxPlaintext: max, maxCompressed: max, maxRatio: 1 });
}
/** The size of `n` bytes sealed. */
export const sealedSize = (n: number) => SEAL + n + TAG * Math.max(1, Math.ceil(n / CHUNK));
/** The size of what is in `n` sealed bytes; null: nothing sealed has that size. */
export function plainSize(n: number): number | null {
  const count = Math.ceil((n - SEAL) / (CHUNK + TAG)), length = n - SEAL - TAG * count;
  return count >= 1 && length >= 0 && sealedSize(length) === n ? length : null;
}

/** A file, sealed for the link: what is uploaded, and its line in the manifest. */
export async function sealFile(key: CryptoKey, path: string, bytes: Uint8Array): Promise<{ sealed: Uint8Array; file: LinkFile }> {
  const own = new Uint8Array(bytes), id = hex(random(16)); // (its own copy: hash and sealing are of the same bytes)
  const sha256 = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", own)));
  return { sealed: await seal(key, "link-file", id, own), file: { path, id, size: own.length, sha256 } };
}
/** The file `f` of the manifest, from what was uploaded for it. */
export async function openFile(key: CryptoKey, f: LinkFile, sealed: Uint8Array): Promise<Uint8Array> {
  const bytes = await open(key, "link-file", f.id, sealed);
  if (bytes.length !== f.size || hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource))) !== f.sha256) return bad("it isn't the file this link was made with");
  return bytes;
}

export function sealManifest(key: CryptoKey, m: LinkManifest): Promise<Uint8Array> {
  const { title, license, author, created, files } = m;
  const text = JSON.stringify({ format: FORMAT, v: VERSION, title, license, author, created, files: files.map(({ path, id, size, sha256 }) => ({ path, id, size, sha256 })) });
  check(JSON.parse(text)); // (nothing is sealed that couldn't be opened)
  return seal(key, "link-manifest", MANIFEST, new TextEncoder().encode(text));
}
/** The manifest, from what was uploaded as "m". Throws: another link's key, or not whole. */
export async function openManifest(key: CryptoKey, sealed: Uint8Array): Promise<LinkManifest> {
  if (sealed.length > MANIFEST_MAX) return bad("its list of files is too long");
  return check(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await open(key, "link-manifest", MANIFEST, sealed))));
}

// (as the server takes a public share's: who has the key can write anything into a manifest, a path out of its folder too)
export const okPath = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= 512 && wellFormed(p) && !/[\u0000-\u001f\u007f\\]/.test(p) && p.split("/").every((s) => s !== "" && s !== "." && s !== "..");
export const TITLE_MAX = 200, AUTHOR_MAX = 200, LICENSE_MAX = 64;
const okText = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
function check(m: any): LinkManifest {
  if (m?.format !== FORMAT) return bad("it isn't a private link's list of files");
  if (m.v !== VERSION) return bad("it was made by a newer version of this page");
  if (!okText(m.title, TITLE_MAX) || !m.title || !okText(m.created, 40) || !(m.license === undefined || okText(m.license, LICENSE_MAX)) || !(m.author === undefined || okText(m.author, AUTHOR_MAX)) || !Array.isArray(m.files) || !m.files.length) return bad("its list of files isn't whole");
  const paths = new Set<string>(), ids = new Set<string>();
  const files = m.files.map((f: any): LinkFile => {
    if (!okPath(f?.path) || !ID.test(f.id) || !HEX64.test(f.sha256) || !Number.isSafeInteger(f.size) || f.size < 0 || paths.has(f.path) || ids.has(f.id)) return bad("its list of files isn't whole");
    paths.add(f.path); ids.add(f.id);
    return { path: f.path, id: f.id, size: f.size, sha256: f.sha256 };
  });
  return { title: m.title, created: m.created, files, ...(m.license !== undefined ? { license: m.license } : {}), ...(m.author !== undefined ? { author: m.author } : {}) };
}
