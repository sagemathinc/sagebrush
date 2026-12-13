// Fleet protocol (r2.2 §1.2): the canonical bytes of a signed object. The encoder is canon.mjs beside this file
// (lib/canon.mjs re-exports it), with the two restrictions signatures need: no lone surrogates (Python and Rust can't
// round-trip them), and verification by byte equality (JSON.parse silently keeps the last of two duplicate keys, so the
// received bytes must be exactly what canon makes of what they parse to).

import { canon } from "./canon.mjs";
import { enc, refuse, utf8 } from "./bytes.mjs";

/** The Worker's store (Cloudflare D1) holds every signed object as one value of one row: a string, BLOB or row is at
 * most 2,000,000 bytes there. */
export const STORE_VALUE_MAX = 2_000_000;
// One signed object's bytes, for every type: half the store's value bound, leaving the row's other columns and any
// re-encoding room. Each type's schema still bounds its fields; this bounds the whole. A host-grant's agents, and so
// the host's agent bound, follow from it (GRANT_AGENTS_MAX in agent-bounds.mjs, 2,077 at this size); and a chain page
// holds one entry at it (CHAIN_PAGE_BYTES). Measured at this size (a 1 MB grant of 2,077 agents):
// parse 26-54 ms and a full verify 81-200 ms in workerd and Node, and 0.5 s in the Python reference verifier
// (test/fixtures/host/signed-max-measured.json).
export const SIGNED_MAX = STORE_VALUE_MAX / 2;
export const SIGNED_DEPTH = 32;

const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** The canonical text of a value for signing (at most `max` bytes), or a `bad_form`/`limit` refusal. */
export function canonText(value, max = SIGNED_MAX) {
  const r = canon(value, max);
  if (!r.ok) refuse(r.reason === "too large" ? "limit" : "bad_form", r.reason);
  if (LONE.test(r.text)) refuse("bad_form", "a lone surrogate");
  // (canon writes a lone surrogate as an escape; a string holding one is refused whichever way it is written)
  if (hasLone(r.value)) refuse("bad_form", "a lone surrogate");
  return r.text;
}

function hasLone(v) {
  if (typeof v === "string") return LONE.test(v);
  if (Array.isArray(v)) return v.some(hasLone);
  if (v && typeof v === "object") return Object.keys(v).some((k) => LONE.test(k) || hasLone(v[k]));
  return false;
}

export const canonBytes = (value, max) => enc(canonText(value, max));

/**
 * Parse received bytes that must be canonical: valid UTF-8, JSON, and byte-identical to canon of what they parse to
 * (§1.2's verify rule). Returns the parsed value.
 */
export function parseCanonical(bytes, max = SIGNED_MAX) {
  if (bytes.length > max) refuse("limit", "too large");
  const text = utf8(bytes);
  let v;
  try { v = JSON.parse(text); } catch { refuse("bad_form", "not JSON"); }
  if (canonText(v, max) !== text) refuse("bad_form", "not canonical");
  return v;
}
