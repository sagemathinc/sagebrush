// The ledger's server: a Worker of its own in front of the one Durable Object (ledger-do.mjs).  It has one route, POST / with a
// relay's message (ledger.mjs), and answers only who has its key.
//
// LEDGER_KEY: the key, 32 to 1,024 random bytes, base64, sent as "Authorization: Bearer".  LEDGER_KEY_NEXT: a second one that is
// good as well, for changing the key without stopping a relay (README.md).  With neither, or with one that is malformed, there
// is no route.  LEDGER_LIMITS: ledger-do.mjs's.
//
// The key and the length are checked before the body is read as JSON, and before the object wakes.  Nothing here is logged.
export { RelayLedger } from "./ledger-do.mjs";

/** The most bytes of a message.  asks.mjs's stay far below it: at most 100 connections and 1,000 that closed. */
const MOST = 256 * 1024;

const no = (status, headers = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });
/** a key's bytes, or null for what is none */
const bytes = (text) => {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]{43,1368}={0,2}$/.test(text.trim())) return null;
  let b;
  try { b = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0)); } catch { return null; }
  return b.length >= 32 && b.length <= 1024 ? b : null;
};
const hash = async (b) => new Uint8Array(await crypto.subtle.digest("SHA-256", b));
/** (their hashes are compared, all bytes of them, so the time says nothing of the key) */
const same = (x, y) => { let d = 0; for (let i = 0; i < 32; i++) d |= x[i] ^ y[i]; return d === 0; };

/** the body as text, or null when it is longer than MOST, whatever its content-length said */
async function text(req) {
  const parts = [];
  let n = 0;
  for await (const b of req.body ?? []) {
    if ((n += b.length) > MOST) return null;
    parts.push(b);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const b of parts) { all.set(b, at); at += b.length; }
  return new TextDecoder().decode(all);
}

export default {
  async fetch(req, env) {
    const set = [env.LEDGER_KEY, env.LEDGER_KEY_NEXT].filter((k) => k !== undefined && k !== ""), keys = set.map(bytes);
    if (!keys.length || keys.includes(null) || new URL(req.url).pathname !== "/") return no(404);
    if (req.method !== "POST") return no(405, { allow: "POST" });
    // (no page asks this)
    if (req.headers.has("origin") || req.headers.has("sec-fetch-site")) return no(403);
    const said = bytes(/^Bearer ([A-Za-z0-9+/=]{1,1370})$/.exec(req.headers.get("authorization") ?? "")?.[1]);
    if (!said) return no(401);
    const [s, ...good] = await Promise.all([said, ...keys].map(hash));
    if (!good.map((g) => same(s, g)).includes(true)) return no(401);
    if (Number(req.headers.get("content-length") ?? 0) > MOST) return no(413);
    let message;
    try {
      const t = await text(req);
      if (t === null) return no(413);
      message = JSON.parse(t);
    } catch { return no(400); }
    let answer;
    // (its error isn't passed on: the relay says only the number)
    try { answer = await env.LEDGER.get(env.LEDGER.idFromName("all")).tell(message); } catch { return no(503); }
    return answer ? Response.json(answer, { headers: { "cache-control": "no-store" } }) : no(400);
  },
};
