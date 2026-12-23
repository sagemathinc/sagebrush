// Marks: how a device proves its place in an account's index log, so that a server that went back to older data (a
// restore from a backup, a machine's snapshot) is noticed however it happened, also when its log is longer again.
//
// A mark is {seq, digest}: an entry the device has read, and the digest of that entry.  `hello` carries at most
// MAX_MARKS of them, the newest first; `welcome` answers `common`, the seq of the newest one whose entry this log has
// with the same digest, or 0.  `common` is the device's place: the log it read is this one.  Anything less: it isn't.
// A client that sends no marks gets no `common`.  A server from before marks refuses a hello that has them, so a client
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

/** A plain value with its objects' keys sorted: `adds` and `releases` read alike however they were stored */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
  : v;

/** The digest of the log's entry `o`, its `seq` included: 64 hex digits */
export function entryDigest(o: Readonly<Record<string, unknown>>): string {
  const text = DOMAIN + JSON.stringify([o.seq, ...COVERED.map((k) => sorted(o[k]) ?? null)]);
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

/** The newest of `marks` (checked) that the log has too, `entry` giving its entry at a seq; 0: none */
export function commonOf(marks: readonly Mark[], entry: (seq: number) => Record<string, unknown> | undefined): number {
  for (const m of marks) {
    const o = entry(m.seq);
    if (o && entryDigest(o) === m.digest) return m.seq;
  }
  return 0;
}
