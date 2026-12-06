// Op identity for the step oracle (a reviewer's binding conditions for harness r4): the front's transcript redacts
// every long opaque string to its length (a sha256, an account id), so two different hashes look the same there.
// The front therefore keeps, in its IN-MEMORY log only (never the transcript, the result or any failure record), a
// keyed fingerprint per op and per hello: HMAC-SHA256 under a random key made for this run and never written, over
// the canonical JSON of the raw value.  Equal values give equal fingerprints within the run; a fingerprint says
// nothing about its value without the key.
import { createHmac, randomBytes } from "node:crypto";

/** JSON with every object's keys sorted, at any depth: one spelling per value. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** An index entry's client fields: the entry without what the server adds (seq, device). */
export function clientFields(e) {
  const { seq: _s, device: _d, ...rest } = e ?? {};
  return rest;
}

/** A fingerprinter for one run: fp(value) -> 32 hex chars, under a fresh random key. */
export function fingerprinter() {
  const key = randomBytes(32);
  return (v) => createHmac("sha256", key).update(canonical(v)).digest("hex").slice(0, 32);
}

/** The in-memory identity fields for a parsed frame `m` (out ops: each op; in index: each entry's client fields;
 *  hello: account, generation, device), or {} for any other frame. */
export function identityOf(fp, m, dir) {
  if (!m || typeof m !== "object") return {};
  if (m.t === "hello") return { id_fp: fp({ account: m.account, generation: m.generation, device: m.device }) };
  if (dir === "out" && m.t === "ops" && Array.isArray(m.ops)) return { fps: m.ops.map((o) => fp(o)) };
  if (dir === "in" && m.t === "index" && Array.isArray(m.ops)) return { fps: m.ops.map((e) => fp(clientFields(e))) };
  return {};
}
