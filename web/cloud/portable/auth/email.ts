// The one canonical form of an email address on a self-hosted site, version 1 (ASCII only): the key of
// selfhost_accounts, and what WorkOS admission compares a verified address with.  Nothing is transformed beyond this:
// no Unicode, no IDN, no provider folding (dots, "+tags"); a form outside it is refused, never retried another way.

/** The local part's characters (RFC 5322 atext, ASCII, lowercase) and dots between them */
const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
/** One domain label: letters, digits and hyphens, not starting or ending with a hyphen */
const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * An address's canonical form, or null if it has none: ASCII edge whitespace trimmed, then the whole address
 * lowercased; exactly one "@"; a local part of 1-64 characters (atext and single dots); a domain of 1-253 characters
 * in at least two labels of 1-63; 254 characters in all at most.  Any other byte (non-ASCII, a control character, a
 * quote, a backslash, a space inside) fails.
 */
export function canonEmail(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 1024) return null;
  const s = input.replace(/^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g, "").toLowerCase();
  if (s.length === 0 || s.length > 254 || !/^[\x21-\x7e]+$/.test(s)) return null;
  const at = s.indexOf("@");
  if (at < 0 || s.indexOf("@", at + 1) >= 0) return null;
  const local = s.slice(0, at), domain = s.slice(at + 1);
  if (local.length < 1 || local.length > 64 || !LOCAL.test(local)) return null;
  if (domain.length < 1 || domain.length > 253) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((l) => l.length >= 1 && l.length <= 63 && LABEL.test(l))) return null;
  return s;
}
