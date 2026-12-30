// The door of the relay's own Workers (ledger-worker.mjs, switch-worker.mjs): one route, POST, for whoever has the key.
// The key and the length are checked before the body is read as JSON, and before any object wakes.  Nothing here is logged.

export const no = (status, headers = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });
/** a key's bytes (32 to 1,024, base64), or null for what is none */
const bytes = (text) => {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]{43,1368}={0,2}$/.test(text.trim())) return null;
  let b;
  try { b = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0)); } catch { return null; }
  return b.length >= 32 && b.length <= 1024 ? b : null;
};
const hash = async (b) => new Uint8Array(await crypto.subtle.digest("SHA-256", b));
/** (their hashes are compared, all bytes of them, so the time says nothing of the key) */
const same = (x, y) => { let d = 0; for (let i = 0; i < 32; i++) d |= x[i] ^ y[i]; return d === 0; };

/** the body as text, or null when it is longer than `most`, whatever its content-length said */
async function text(req, most) {
  const parts = [];
  let n = 0;
  for await (const b of req.body ?? []) {
    if ((n += b.length) > most) return null;
    parts.push(b);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const b of parts) { all.set(b, at); at += b.length; }
  return new TextDecoder().decode(all);
}

/**
 * {message}: the JSON that somebody with one of `keys` sent to `path`; or {refused}: the answer for anybody else.
 * keys: base64; one that is undefined or empty isn't set.  With none set, or with one that is malformed, there is no route.
 */
export async function knock(req, { keys: given, most, path = "/" }) {
  const refused = (...a) => ({ refused: no(...a) });
  const keys = given.filter((k) => k !== undefined && k !== "").map(bytes);
  if (!keys.length || keys.includes(null) || new URL(req.url).pathname !== path) return refused(404);
  if (req.method !== "POST") return refused(405, { allow: "POST" });
  // (no page asks this)
  if (req.headers.has("origin") || req.headers.has("sec-fetch-site")) return refused(403);
  const said = bytes(/^Bearer ([A-Za-z0-9+/=]{1,1370})$/.exec(req.headers.get("authorization") ?? "")?.[1]);
  if (!said) return refused(401);
  const [s, ...good] = await Promise.all([said, ...keys].map(hash));
  if (!good.map((g) => same(s, g)).includes(true)) return refused(401);
  if (Number(req.headers.get("content-length") ?? 0) > most) return refused(413);
  try {
    const t = await text(req, most);
    return t === null ? refused(413) : { message: JSON.parse(t) };
  } catch { return refused(400); }
}
