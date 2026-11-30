// The lease-key line: the one line the lease-seed command prints and the desktop app's "Pin lease key" takes (the
// fleet-key app flows, d1; SEC's H1: the line names the audience, so a DEV lease key can't be pinned in the PROD fleet).
//
//   sb-lease-key v1 <aud> <id> ed25519 <key>
//
// - ASCII only, at most LEASE_LINE_MAX UTF-8 bytes (checked first), with one final LF or CRLF allowed and nothing else:
//   no other whitespace, control character or second line.
// - Exactly six tokens, separated by single spaces.
// - <aud>: exactly one of the core's AUDIENCES, and the caller's own: every caller passes the audience of the fleet the
//   key is for (taken from that fleet's chain, never from the line), and any other audience is refused (bad_audience).
//   It's required, so no caller can skip it; leaseKeyOf, which drops it for the chain entry, compares it again.
// - <id>: the core's id grammar (isId: 26 characters, [a-z2-7]{25}[aeimquy4]).
// - <key>: canonical unpadded base64url of exactly 32 bytes (unb64), and a public key the protocol accepts
//   (checkPublicKey: a canonical point, not of small order).
// Refusals are the core's FleetErrors: limit (too long), bad_form (anything else in the form), bad_audience, and
// bad_signature for an unacceptable key (checkPublicKey's own code).
//
// Outside fleet/ (fleet/ is a byte-for-byte mirror of sagebrush-agent's fleet core and its schemas, plus
// install.ts, pinned by test-fleet-core.mjs): it takes the loaded core as its first argument (fleetCore() on a page,
// the mirror in Node). fleet-lease-line-fixtures.json holds the cases; the app's Rust parser and the fleet page
// test against the same file.

export const LEASE_LINE_MAX = 200;
const PREFIX = "sb-lease-key";
const VERSION = "v1";
const ALG = "ed25519";

/**
 * Parse a lease-key line for the fleet of audience `expectAud` (required: the fleet's own, from its chain). A line for
 * any other audience refuses. Returns { aud, id, alg, key, raw } (frozen), or throws the core's FleetError.
 */
export function parseLeaseLine(core, text, expectAud) {
  const no = (code, message) => { throw new core.FleetError(code, message); };
  if (!core.AUDIENCES.includes(expectAud)) no("bad_audience", "no fleet audience to check the line against");
  if (typeof text !== "string") no("bad_form", "a lease-key line is text");
  // (the limit is in UTF-8 bytes, as a byte-level parser counts: the length in UTF-16 units first, which bounds the
  //  encoding's cost, then the bytes)
  if (text.length > LEASE_LINE_MAX || new TextEncoder().encode(text).length > LEASE_LINE_MAX) no("limit", "a lease-key line is too long");
  const body = text.endsWith("\r\n") ? text.slice(0, -2) : text.endsWith("\n") ? text.slice(0, -1) : text;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) no("bad_form", "a lease-key line is one line of printable ASCII");
  }
  const t = body.split(" ");
  // (an empty token, from a doubled, leading or trailing space, fails its own exact check below)
  if (t.length !== 6) no("bad_form", "a lease-key line has six tokens, one space apart");
  const [prefix, version, aud, id, alg, key] = t;
  if (prefix !== PREFIX || version !== VERSION) no("bad_form", "not a v1 lease-key line");
  if (aud !== expectAud) no("bad_audience", "a lease key for another audience");
  if (!core.isId(id)) no("bad_form", "not an id");
  if (alg !== ALG) no("bad_form", "not an ed25519 key");
  const raw = core.checkPublicKey(core.unb64(key, 32));
  return Object.freeze({ aud, id, alg, key, raw });
}

/** The line for a lease key ({ aud, id, key }: the key as base64url), checked by parseLeaseLine; no final newline. */
export function formatLeaseLine(core, { aud, id, key }) {
  const line = [PREFIX, VERSION, aud, id, ALG, key].join(" ");
  parseLeaseLine(core, line, aud);
  return line;
}

/**
 * The chain's lease_key object for a parsed line (the body of a "lease-key" entry: { lease_key }), for the fleet of
 * audience `fleetAud` (required, as for parseLeaseLine): the object carries no audience, so it's compared here, where
 * the audience is dropped.
 */
export function leaseKeyOf(core, parsed, fleetAud) {
  if (!core.AUDIENCES.includes(fleetAud) || parsed?.aud !== fleetAud) throw new core.FleetError("bad_audience", "a lease key for another audience");
  return { id: parsed.id, alg: parsed.alg, key: parsed.key };
}
