// Marks: how a device proves its place in an account's index log, so that a server that went back to older data (a
// restore from a backup, a machine's snapshot) is noticed however it happened, also when its log is longer again.
//
// A mark is {seq, digest}: an entry the device has read, and the digest of the log from its first entry up to that one.
// So two logs that part at an entry have other digests from there on, also where a device then sends the same change
// again and it gets the same seq.  `hello` carries at most MAX_MARKS of them, the newest first; `welcome` answers
// `common`, the seq of the newest one this log has with the same digest, or 0, and `place`, the digest at the hello's
// `index_after` (a device that has a place and no marks starts from it).  `common` is the device's place: the log it
// read is this one.  Anything less: it isn't.  No `common`: the server can't tell yet, and nothing follows from it.
// A client that sends no marks gets neither.  A server from before marks refuses a hello that has them, so a client
// sends them only to one whose `status` says `marks`, how many it takes.
import { SyncError, fields, isNat } from "./protocol.ts";
import { sha256 } from "./doc-protocol.ts";

export type Mark = { seq: number; digest: string };
export const MAX_MARKS = 40;

/**
 * What the digest covers, in this order: every field of an entry as `index` pages give it, except a sealed op's `env`,
 * which its `sig` signs with everything else, so that a digest never costs an envelope's 64 KiB.  Never changed or
 * reordered: devices keep digests.  A field added to the log later isn't covered.
 */
const COVERED = ["device", "dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent", "head", "adds", "releases", "chain_gen", "signer", "sig"] as const;
const DOMAIN = "sagebrush sync mark 1\n";
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

/** The digest before the first entry */
export const EMPTY_LOG = "";
/** A server keeps the digest after every STEP entries, and reads the ones between: at most STEP for one digest */
export const STEP = 64;

/** A plain value with its objects' keys sorted: `adds` and `releases` read alike however they were stored */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
  : v;

/** The digest of the log up to its entry `o` (its `seq` included), from the digest up to the entry before: 64 hex digits */
export function nextDigest(before: string, o: Readonly<Record<string, unknown>>): string {
  const text = DOMAIN + before + "\n" + JSON.stringify([o.seq, ...COVERED.map((k) => sorted(o[k]) ?? null)]);
  return Array.from(sha256(new TextEncoder().encode(text)), (b) => HEX[b]).join("");
}

/** `hello`'s marks, checked: at most MAX_MARKS, each a seq and a digest, the newest first */
export function checkMarks(v: unknown): Mark[] {
  if (!Array.isArray(v)) throw new SyncError("invalid", "hello: marks");
  if (v.length > MAX_MARKS) throw new SyncError("limit", "hello: too many marks", { limit: "hello_marks", max: MAX_MARKS });
  let above = Infinity;
  return v.map((x) => {
    const m = fields(x, ["seq", "digest"], "hello mark");
    if (!isNat(m.seq) || m.seq < 1 || m.seq >= above) throw new SyncError("invalid", "hello: marks' seqs go down, from the newest");
    if (typeof m.digest !== "string" || !/^[0-9a-f]{64}$/.test(m.digest)) throw new SyncError("invalid", "hello: a mark's digest is 64 hex digits");
    above = m.seq;
    return { seq: m.seq, digest: m.digest };
  });
}

/**
 * The newest of `marks` (checked) that the log has too, `digestAt` giving the log's digest at a seq; 0: none.  A log that
 * has one has every older one, so a device in step costs one digest, and any other at most seven.
 */
export function commonOf(marks: readonly Mark[], digestAt: (seq: number) => string | undefined): number {
  const has = (m: Mark) => digestAt(m.seq) === m.digest;
  if (!marks.length) return 0;
  if (has(marks[0])) return marks[0].seq;
  // (marks[lo] isn't there; marks[hi] is, or hi is past the end)
  let lo = 0, hi = marks.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (has(marks[mid])) hi = mid;
    else lo = mid;
  }
  return hi < marks.length ? marks[hi].seq : 0;
}
