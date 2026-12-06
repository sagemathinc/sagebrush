// A notebook's shared kernel session on an agent host (design/shared-kernel-session.md §1): the key the page names it
// by when it opens a kernel stream, and the title it shows.
//
//   const key = await sessionKey("notebooks/Analysis.ipynb");   // the stream's open meta: {lang, session: key, title}
//
// The key is the full sha256 of the notebook's canonical path, in RFC 4648 base32, lowercase, without padding (52
// characters). The canonical path is well-formed Unicode (no lone surrogates), project-relative, NFC and `/`-separated, with no leading `/` or `./` and
// no `.` or `..` segments, encoded as UTF-8 before hashing. Two notebooks share a kernel only if their paths are the
// same; the title is a label and never finds a session.

export const SESSION_KEY_RE = /^[a-z2-7]{52}$/;
export const TITLE_MAX = 64;

// (a lone UTF-16 surrogate: TextEncoder would turn each into U+FFFD, so two paths that differ only there would collide)
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** The canonical form of a project-relative notebook path, or null if it can't be one (empty, with `..`, or not
 *  well-formed Unicode: a lone surrogate). */
export function canonicalPath(path) {
  if (typeof path !== "string" || LONE_SURROGATE.test(path)) return null;
  const parts = path.normalize("NFC").split("/").filter((s) => s !== "" && s !== ".");
  if (parts.length === 0 || parts.includes("..")) return null;
  return parts.join("/");
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
function base32(bytes) {
  let out = "", bits = 0, value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** The session key for a notebook path, or null if the path has no canonical form. */
export async function sessionKey(path, subtle = globalThis.crypto?.subtle) {
  const canon = canonicalPath(path);
  if (canon === null) return null;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(canon));
  return base32(new Uint8Array(digest));
}

// (what a host refuses in a title: C0 and C1 controls; a lone surrogate isn't well-formed Unicode)
const TITLE_DROP = new RegExp(`[\\u0000-\\u001f\\u007f-\\u009f]|${LONE_SURROGATE.source}`, "g");

/** The title shown for a session: the notebook's name with its spaces collapsed and no control characters, cut to at
 *  most TITLE_MAX UTF-16 code units (JS length, as the host counts) without splitting a surrogate pair.  It may be
 *  empty: a host refuses an empty title, so the caller leaves it out then. */
export function sessionTitle(name) {
  const t = String(name ?? "").replace(/\s+/g, " ").replace(TITLE_DROP, "").replace(/ {2,}/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  let cut = TITLE_MAX - 1; // (room for the one-unit "…")
  if (/[\uD800-\uDBFF]/.test(t[cut - 1])) cut--;
  return t.slice(0, cut) + "…";
}
