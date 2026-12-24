// The signer origin's one route table (signer-session-gate-d1.md §7 G2, §8 H1, §9 H3): every request the keys Worker
// forwards to the site's SignerGate, and every request SignerGate serves, is one of these, method, path and query.
// Both import this module (./keys.ts, and the site's SignerGate, ./signer-gate.ts), so the two can't drift; anything
// else, any method or path, is 404 in both. Adding a route here widens what the signer origin can reach on the site,
// so it is a change for its own review (E2E genesis, recovery and rotation through /api/sync/v1/* would be one).
//
// Each route has a closed query schema: an unknown key, a repeated key, a value over its bound, or a query over
// QUERY_MAX bytes is no match (404). The handlers parse the query again as they always have; this only narrows what
// reaches them.

/** One query key's rule: its value must pass `ok`. */
type Key = { ok: (v: string) => boolean };
/** A query schema: the key sets it accepts (each set exactly: every `required` key, any subset of `optional`). */
type Shape = { required: Record<string, Key>; optional: Record<string, Key> }[];
/** A route of the table. `signedWrite`: a signed fleet write, which the public site refuses (publicSignedWrite). A path
 * may hold one "{host}" segment: on the signer origin it matches exactly a fleet id (HOST_ID), nothing else. */
export type SignerRoute = { readonly method: "GET" | "POST"; readonly path: string; readonly query: "none" | "chain" | Shape; readonly signedWrite?: true };

const bytes = (s: string) => new TextEncoder().encode(s).length;
const upTo = (n: number): Key => ({ ok: (v) => bytes(v) >= 1 && bytes(v) <= n });

/** The whole query's bound (bytes, as sent). */
export const QUERY_MAX = 4096;
/** /auth/login's: a return path (still run through returnPath against SIGNER_ORIGIN by the handler), reauth=1,
 * which is accepted and ignored there (a signer sign-in is always a fresh one), and a fresh-auth grant asked for
 * (fresh-grant.ts; a signer session's grant ends with the session, at most 8 hours), and the id of the page's dialog that
 * waits for a sign-in in a window of its own (auth/confirmed.ts POPUP_ID: the callback answers with a page to close). */
const LOGIN: Shape = [{ required: {}, optional: { return: upTo(512), reauth: { ok: (v) => v === "1" }, fresh: { ok: (v) => v === "8h" || v === "24h" || v === "72h" }, popup: { ok: (v) => /^[A-Za-z0-9_-]{22}$/.test(v) } } }];
/** /auth/callback's: WorkOS's answer, a success or an error, never both. */
const CALLBACK: Shape = [
  { required: { code: upTo(512), state: upTo(256) }, optional: {} },
  { required: { error: { ok: (v) => /^[a-z_]{1,64}$/.test(v) }, state: upTo(256) }, optional: { error_description: { ok: (v) => bytes(v) <= 1024 } } },
];

/** G2's list, the whole of it. */
const ROUTES: SignerRoute[] = [
  { method: "GET", path: "/auth/login", query: LOGIN },
  { method: "GET", path: "/auth/callback", query: CALLBACK },
  { method: "POST", path: "/auth/logout", query: "none" },
  { method: "GET", path: "/api/fleet/v1/session", query: "none" },
  { method: "GET", path: "/api/fleet/v1/fleet", query: "none" },
  // (the public route's own grammar, core parseChainTarget, narrowed to a safe integer's 15 digits)
  { method: "GET", path: "/api/fleet/v1/chain", query: "chain" },
  { method: "GET", path: "/api/fleet/v1/hosts", query: "none" },
  { method: "POST", path: "/api/fleet/v1/chain", query: "none", signedWrite: true },
  { method: "POST", path: "/api/fleet/v1/pairings/lookup", query: "none" },
  { method: "POST", path: "/api/fleet/v1/pairings/approve", query: "none", signedWrite: true },
  // (a host's grant, signed on the keys page right after Approve: the Dec 11 path; web/cloud/fleet/person.ts postGrant)
  { method: "POST", path: "/api/fleet/v1/hosts/{host}/grants", query: "none", signedWrite: true },
];
export const SIGNER_ROUTES: readonly SignerRoute[] = Object.freeze(ROUTES.map((r) => Object.freeze(r)));

/**
 * A POST body's bound: the largest any forwarded route accepts, the pairing approval's (web/cloud/fleet/pairing.ts
 * APPROVE_BODY_MAX, 2 * 65536 + 1024: a person's approval and a host certificate, each at most SIGNED_MAX). The chain
 * append takes at most SIGNED_MAX (core CHAIN_ENTRY_MAX when the core has it), a lookup PAIRING_BODY_MAX (4096), and a
 * sign-out none it reads. Each route still applies its own bound; this one only stops a larger body at the edge.
 */
export const SIGNER_BODY_MAX = 2 * 65536 + 1024;

/** The query's keys and values, or null if it isn't a plain one: an empty piece, a piece without "=", a repeated key,
 * or an encoding that doesn't decode. (Form encoding, as URLSearchParams reads it: "+" is a space.) */
function pairs(search: string): Map<string, string> | null {
  const m = new Map<string, string>();
  if (search === "") return m;
  for (const piece of search.slice(1).split("&")) {
    const i = piece.indexOf("=");
    if (i <= 0) return null;
    let k: string, v: string;
    try {
      k = decodeURIComponent(piece.slice(0, i).replace(/\+/g, " "));
      v = decodeURIComponent(piece.slice(i + 1).replace(/\+/g, " "));
    } catch {
      return null;
    }
    if (m.has(k)) return null;
    m.set(k, v);
  }
  return m;
}

function queryOk(q: SignerRoute["query"], search: string): boolean {
  if (bytes(search) > QUERY_MAX + 1) return false;
  if (q === "none") return search === "";
  if (q === "chain") return search === "" || /^\?after=[0-9]{1,15}$/.test(search);
  const m = pairs(search);
  if (!m) return false;
  return q.some((s) => {
    for (const k of m.keys()) if (!Object.hasOwn(s.required, k) && !Object.hasOwn(s.optional, k)) return false;
    for (const k of Object.keys(s.required)) if (!m.has(k)) return false;
    for (const [k, v] of m) if (!(s.required[k] ?? s.optional[k]).ok(v)) return false;
    return true;
  });
}

/** A fleet id (core ID: 26 base32 characters), the only thing a "{host}" segment matches on the signer origin. */
const HOST_ID = "[a-z2-7]{25}[aeimquy4]";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether `pathname` is route path `p`: exactly, or with its "{host}" segment as `segment` (a regular expression). */
function pathIs(p: string, pathname: string, segment: string): boolean {
  if (!p.includes("{host}")) return p === pathname;
  return new RegExp("^" + p.split("{host}").map(escapeRe).join(segment) + "$").test(pathname);
}

/** The route a request is, method, path and query matched exactly, or null (404). */
export function signerRoute(method: string, url: URL): SignerRoute | null {
  for (const r of SIGNER_ROUTES) if (r.method === method && pathIs(r.path, url.pathname, HOST_ID) && queryOk(r.query, url.search)) return r;
  return null;
}

/** A path as a router might read it: dot segments already resolved by the URL parser, then repeated and trailing
 * slashes dropped, percent-escapes decoded (an undecodable one left as it is), and lower case. */
function loosePath(pathname: string): string {
  let p = pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    // (as sent)
  }
  return p.replace(/\/{2,}/g, "/").replace(/(.)\/+$/, "$1").toLowerCase();
}

/**
 * Whether a request is one of the table's signed writes (signedWrite: POST /api/fleet/v1/chain, POST
 * /api/fleet/v1/pairings/approve and POST /api/fleet/v1/hosts/<id>/grants), as the PUBLIC site's fetch must refuse it before anything else
 * (web/cloud/share/signer.ts publicSignedWriteRefusal, called first in web/cloud/site/src/index.ts). Unlike
 * signerRoute, it errs wide: any query, and any spelling of the path a router could take for it (repeated or trailing
 * slashes, escapes, case), so no spelling reaches the fleet's handlers on the public path.
 */
export function publicSignedWrite(method: string, url: URL): boolean {
  if (method.toUpperCase() !== "POST") return false;
  const p = loosePath(url.pathname);
  // (a "{host}" segment errs wide too: any non-empty run, slashes included, since loosePath has decoded %2F to "/")
  return SIGNER_ROUTES.some((r) => r.signedWrite === true && r.method === "POST" && pathIs(loosePath(r.path), p, ".+"));
}
