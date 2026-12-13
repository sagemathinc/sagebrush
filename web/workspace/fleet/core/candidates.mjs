// Fleet reachability: sb.host-candidates.v1, a host's signed list of the ways to reach it (like ICE candidates).
// Browsers and the fleet's other hosts try the candidates in order, then run the Noise IK handshake. The responder's
// static key always comes from the host's certificate in the pinned chain, never from a candidate: a candidate only
// says where to dial, so a wrong or hostile one yields a failed handshake, never another responder.
//
//   body = { fleet, aud, host, cert, rev, at_ms, not_after_ms, candidates: [...], sealed: [{ to, enc, ct }] }
//
// - Signed by the host's own sign key (signer kind "host", its certified key id), as its other signed objects are.
//   `cert` is the SHA-256 of the host certificate's signed bytes, as a grant names it: a list under another
//   certificate is refused.
// - `rev` rises strictly per host: a newer list supersedes an older one, and a replayed old one loses (the same bytes
//   again is a re-delivery, as for grants).
// - not_after_ms - at_ms is at most 24 hours.
// - `candidates` holds the browser-audience entries, in plaintext: wss only (a tunnel or a URL).
// - `sealed` holds the host-audience entries (private, tailnet, and host tunnels), never in plaintext: per peer host,
//   the candidate array HPKE-sealed (hpke.mjs) to the X25519 enc_key of that peer's certificate, with
//   info = "sagebrush.host-candidates.v1\n" + canon({ fleet, aud, host, cert, rev, to }). The signature covers every
//   sealed blob, so a changed ciphertext fails the signature.
//
// Each candidate is { audience, kind, addr, net?, proto }, closed:
//   audience  "browser" (plaintext section) or "host" (sealed section).
//   kind      "tunnel" | "private" | "tailnet" | "url".
//   addr      an absolute URL of at most 256 bytes: scheme://host[:port][/path], no userinfo, query or fragment, in one
//             canonical spelling (lowercase names, RFC 5952 IPv6, no default port, no empty, "." or ".." segment).
//             Its host is a DNS name or an IP literal:
//               private   an RFC 1918, RFC 4193 (fc00::/7) or CGNAT (100.64.0.0/10) address;
//               tailnet   a DNS name, or a CGNAT or RFC 4193 address;
//               tunnel    a DNS name or a public address;
//               url       a DNS name or a public address; for browsers also a private, CGNAT or RFC 4193 address
//                         (never in the sealed host section, where such a literal is kind private): a VPN may serve
//                         wss://agents.corp.internal:8443 or wss://10.1.2.3 under its own internal CA. The browser must
//                         trust that CA; nothing in the fleet checks TLS, since Noise pins the host's key.
//             Loopback (127.0.0.0/8, ::1, localhost, *.localhost), unspecified, link-local, multicast, reserved and
//             IPv4-mapped addresses are refused in every kind.
//   proto     "wss": WebSocket over TLS the browser trusts (addr wss://), Noise inside as on every path; the only browser
//             proto. "wss+noise": a WebSocket authenticated by Noise and the pinned host key (ws://, or wss:// whose
//             certificate is still verified as defence in depth, never relied on); hosts only. "tcp+noise": Noise over raw TCP (tcp://host:port, the port required); hosts only,
//             never kind url. ws:// is only for kind private.
//   net       required for kind private (the network's id, e.g. "gcp:projects/p/networks/n" or "lan:<hash>"),
//             forbidden otherwise.
// At most 16 candidates per section and no addr twice in one; at most 32 sealed entries, one per peer, never the host.
//
// Browser localhost (a device-scoped forward, e.g. an SSH -L to this host's listener) is NOT a candidate here: it lives
// only in that browser's own storage on the page side, never uploaded or signed, and the signed list refuses loopback.
// Notes for that page-side path (to state in the pull request's body, not asserted by any test here):
// - an https page may open ws://localhost or ws://127.0.0.1: secure-context rules treat loopback as potentially
//   trustworthy, so it isn't blocked as mixed content;
// - Chrome's Local Network Access asks the person for permission the first time a public origin reaches localhost or
//   a private address; Firefox allows loopback; Safari's behaviour is still to be tested and is not asserted;
// - so a forward is expected to work in Chrome and Firefox after a one-time permission, with Noise and the pinned host
//   key still authenticating whatever answers.

import { b64, bytesEqual, enc, refuse, unb64, sha256b64 } from "./bytes.mjs";
import { canonText, parseCanonical } from "./canonical.mjs";
import { keyId } from "./ed25519.mjs";
import { open, seal } from "./envelope.mjs";
import { open as hpkeOpen, seal as hpkeSeal } from "./hpke.mjs";
import { bodyValidator } from "./schemas.mjs";

export const HOST_CANDIDATES_TYPE = "sb.host-candidates.v1";
/** The fixed port of the fleet listener (the host listener's default `listen` address is 127.0.0.1:7780): the only port a private candidate is dialed on. */
export const FLEET_LISTEN_PORT = 7780;
export const CANDIDATES_MAX = 16;
export const SEALED_RECIPIENTS_MAX = 32;
export const ADDR_MAX = 256;
export const CANDIDATES_LIFE_MS = 24 * 3600_000;
/** One sealed section's plaintext (the canonical candidate array). */
export const SEALED_PLAIN_MAX = 8192;
/** A whole list's bytes: 32 sealed sections at their bound, 16 plaintext candidates, and the header. */
export const HOST_CANDIDATES_MAX = 384 * 1024;
const SKEW = 5 * 60_000;
const DEFAULT_PORT = Object.freeze({ ws: 80, wss: 443 });

// ---- addresses

const SEG = /^[A-Za-z0-9._~-]+$/;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const NUMERIC_LAST = /^(0x[0-9a-f]*|[0-9]+)$/;

function ipv4(s) {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const p = parts[i];
    if (!/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255) return null;
    out[i] = Number(p);
  }
  return out;
}

/** Parse IPv6 text (no brackets, no zone, no embedded IPv4) to 16 bytes, or null. */
function ipv6Bytes(s) {
  if (!/^[0-9a-f:]+$/.test(s) || s.length > 39) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const groups = (h) => (h === "" ? [] : h.split(":"));
  const head = groups(halves[0]), tail = halves.length === 2 ? groups(halves[1]) : [];
  for (const g of [...head, ...tail]) if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
  const n = head.length + tail.length;
  if (halves.length === 1 ? n !== 8 : n > 7) return null;
  const words = [...head, ...Array(8 - n).fill("0"), ...tail].map((g) => parseInt(g, 16));
  const out = new Uint8Array(16);
  words.forEach((w, i) => { out[2 * i] = w >> 8; out[2 * i + 1] = w & 255; });
  return out;
}

/** RFC 5952 text of 16 bytes: lowercase, no leading zeros, the longest run of two or more zero groups (the first of equals) as "::". */
function ipv6Text(b) {
  const w = Array.from({ length: 8 }, (_, i) => (b[2 * i] << 8) | b[2 * i + 1]);
  let best = -1, bestLen = 1;
  for (let i = 0; i < 8;) {
    if (w[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && w[j] === 0) j++;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j;
  }
  const hex = (xs) => xs.map((x) => x.toString(16)).join(":");
  return best < 0 ? hex(w) : `${hex(w.slice(0, best))}::${hex(w.slice(best + bestLen))}`;
}

function classOf4(b) {
  const [a, c] = b;
  if (a === 127) return "loopback";
  if (a === 0) return "unspecified";
  if (a === 10 || (a === 172 && c >= 16 && c <= 31) || (a === 192 && c === 168)) return "private";
  if (a === 100 && c >= 64 && c <= 127) return "cgnat";
  if (a === 169 && c === 254) return "link-local";
  if (a >= 224) return "reserved";
  return "public";
}

function classOf6(b) {
  const zero = (from, to) => b.subarray(from, to).every((x) => x === 0);
  if (zero(0, 16)) return "unspecified";
  if (zero(0, 15) && b[15] === 1) return "loopback";
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return "mapped";
  if (zero(0, 12)) return "reserved";
  // (translation prefixes reach IPv4 space, loopback and private included: NAT64 64:ff9b::/96 and its local-use
  // 64:ff9b:1::/48, and 6to4 2002::/16)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && (zero(4, 12) || (b[4] === 0 && b[5] === 1))) return "nat64";
  if (b[0] === 0x20 && b[1] === 0x02) return "6to4";
  if ((b[0] & 0xfe) === 0xfc) return "ula";
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return "link-local";
  if (b[0] === 0xff) return "reserved";
  return "public";
}

/**
 * Parse a candidate's addr, strictly and in its one canonical spelling. Returns { scheme, host, ip (bytes or null),
 * cls, port (number or null), path }, where cls is "name", "loopback", "unspecified", "private" (RFC 1918), "cgnat",
 * "ula" (RFC 4193), "link-local", "reserved" (multicast included), "mapped", "nat64", "6to4" or "public". Refuses bad_form.
 */
export function parseAddr(addr) {
  const bad = (why) => refuse("bad_form", `a candidate addr: ${why}`);
  if (typeof addr !== "string" || addr.length > ADDR_MAX) bad("at most 256 bytes");
  if (!/^[\x21-\x7e]+$/.test(addr)) bad("printable ASCII only");
  const m = /^(ws|wss|tcp):\/\/([^/]*)(.*)$/.exec(addr);
  if (!m) bad("scheme://host");
  const [, scheme, authority, path] = m;
  if (/[@?#]/.test(addr)) bad("no userinfo, query or fragment");
  if (path !== "" && (scheme === "tcp" || !path.slice(1).split("/").every((s) => SEG.test(s) && s !== "." && s !== ".."))) bad("a path of plain, non-empty segments");
  let host, rest;
  if (authority.startsWith("[")) {
    const end = authority.indexOf("]");
    if (end < 0) bad("an unclosed IPv6 literal");
    host = authority.slice(0, end + 1);
    rest = authority.slice(end + 1);
  } else {
    const c = authority.indexOf(":");
    host = c < 0 ? authority : authority.slice(0, c);
    rest = c < 0 ? "" : authority.slice(c);
  }
  let port = null;
  if (rest !== "") {
    if (!/^:[1-9][0-9]{0,4}$/.test(rest) || Number(rest.slice(1)) > 65535) bad("a port of 1 to 65535, no leading zero");
    port = Number(rest.slice(1));
    if (DEFAULT_PORT[scheme] === port) bad("the scheme's default port is left out");
  }
  if (scheme === "tcp" && port === null) bad("tcp needs a port");
  let ip = null, cls;
  if (host.startsWith("[")) {
    ip = ipv6Bytes(host.slice(1, -1));
    if (!ip || ipv6Text(ip) !== host.slice(1, -1)) bad("an IPv6 literal in RFC 5952 form");
    cls = classOf6(ip);
  } else if (/^[0-9.]+$/.test(host)) {
    ip = ipv4(host);
    if (!ip) bad("a dotted-quad IPv4 literal");
    cls = classOf4(ip);
  } else {
    if (host === "localhost" || host.endsWith(".localhost")) cls = "loopback";
    else {
      const labels = host.split(".");
      if (host.length > 253 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || NUMERIC_LAST.test(labels[labels.length - 1])) bad("a lowercase DNS name of two or more labels");
      cls = "name";
    }
  }
  return { scheme, host, ip, cls, port, path };
}

// (which host classes each kind accepts; every other class, loopback included, is refused in every kind)
const KIND_HOSTS = Object.freeze({
  private: ["private", "cgnat", "ula"],
  tailnet: ["name", "cgnat", "ula"],
  tunnel: ["name", "public"],
  url: ["name", "public", "private", "cgnat", "ula"],
});

/** One candidate's cross-field rules, for its section's audience (the schema has checked its shape). Returns its parsed addr. */
function checkCandidate(c, audience) {
  const bad = (why) => refuse("bad_form", why);
  if (c.audience !== audience) bad(`a ${c.audience} candidate in the ${audience} section`);
  const a = parseAddr(c.addr);
  // (a private, CGNAT or RFC 4193 address is a url only for browsers, on an organization's VPN; in the sealed host
  // section such a literal is kind private, with its net, so the dial rule's net and CIDR checks always apply)
  const hosts = audience === "host" && c.kind === "url" ? ["name", "public"] : KIND_HOSTS[c.kind];
  if (!hosts.includes(a.cls)) bad(a.cls === "loopback" ? "a loopback address is never a signed candidate" : `a ${a.cls} host in a ${c.kind} candidate`);
  if ((c.kind === "private") !== (c.net !== undefined)) bad("net exactly on a private candidate");
  if (c.proto === "wss" && a.scheme !== "wss") bad("proto wss is a wss:// addr");
  if (c.proto === "wss+noise" && a.scheme === "tcp") bad("proto wss+noise is a ws:// or wss:// addr");
  if (c.proto === "tcp+noise" && (a.scheme !== "tcp" || c.kind === "url")) bad("proto tcp+noise is a tcp:// addr, never a url candidate");
  if (a.scheme === "ws" && c.kind !== "private") bad("ws:// only on a private network");
  if (audience === "browser" && (c.proto !== "wss" || !(c.kind === "tunnel" || c.kind === "url"))) bad("a browser tries only wss tunnels and URLs");
  return a;
}

function checkSection(list, audience) {
  if (list.length > CANDIDATES_MAX) refuse("bad_form", "at most 16 candidates");
  const seen = new Set();
  for (const c of list) {
    checkCandidate(c, audience);
    if (seen.has(c.addr)) refuse("bad_form", "an addr twice");
    seen.add(c.addr);
  }
}

/** The browser section's rules (every candidate's form, kind, audience and address, at most 16, no addr twice), as the list's signer applies them; throws. */
export const checkBrowserCandidates = (list) => checkSection(list, "browser");

const sealInfo = (b, to) => enc("sagebrush.host-candidates.v1\n" + canonText({ fleet: b.fleet, aud: b.aud, host: b.host, cert: b.cert, rev: b.rev, to }));

function checkHeader(b) {
  if (!(b.at_ms < b.not_after_ms && b.not_after_ms - b.at_ms <= CANDIDATES_LIFE_MS)) refuse("bad_form", "a list lives at most 24 hours");
  checkSection(b.candidates, "browser");
  const to = new Set();
  for (const s of b.sealed) {
    if (s.to === b.host) refuse("bad_form", "a host seals nothing to itself");
    if (to.has(s.to)) refuse("bad_form", "a peer twice");
    to.add(s.to);
  }
}

/**
 * Sign a list (the host). `header`: { fleet, aud, host, cert, rev, at_ms, not_after_ms }. `browser`: the plaintext
 * candidates. `peers`: [{ to, encRaw (the X25519 enc_key of that peer's verified certificate), candidates }]. `signer`
 * and `key` as for seal(). `ephemeral(to)` is for the fixtures only (a pair, or a promise of one, from deriveKeyPair). Returns the bytes.
 */
export async function sealHostCandidates(header, browser, peers, signer, key, { ephemeral = null } = {}) {
  const sealed = [];
  const b = { ...header, candidates: browser, sealed };
  for (const p of peers) {
    bodyValidator("host_candidate_list")(p.candidates);
    checkSection(p.candidates, "host");
    const pt = enc(canonText(p.candidates, SEALED_PLAIN_MAX));
    const { enc: encapsulated, ct } = await hpkeSeal(p.encRaw, sealInfo(b, p.to), new Uint8Array(0), pt, ephemeral ? await ephemeral(p.to) : null);
    pt.fill(0);
    sealed.push({ to: p.to, enc: b64(encapsulated), ct: b64(ct) });
  }
  bodyValidator("host-candidates")(b);
  checkHeader(b);
  const bytes = await seal(HOST_CANDIDATES_TYPE, signer, b, key);
  if (bytes.length > HOST_CANDIDATES_MAX) refuse("limit", "a list over its bound");
  return bytes;
}

/**
 * Open a host's list against the pinned chain. ctx: { aud, fleet, cert (verifyHostCert's result for the publishing
 * host), hostRevoked(cert) -> bool, now, current: { rev, bytes } | null (the newest list held for that host),
 * self?: { host, encKey } (a reading host's own id and X25519 pair: its sealed section is opened) }. In order: the
 * size; the form, fleet and audience; the type; the schema; the signer is that host by its certified key; the
 * certificate is the one the list names and isn't revoked; the window; rev; every plaintext candidate; the sealed
 * entries; and, with self, its own section. Returns { body, browser, host, hash }: browser the plaintext candidates,
 * host the opened section's (empty without self or without an entry for it), hash the SHA-256 of the signed bytes.
 */
export async function openHostCandidates(bytes, ctx) {
  if (bytes.length > HOST_CANDIDATES_MAX) refuse("limit", "a list over its bound");
  const cert = ctx.cert;
  const env = await open(bytes, {
    aud: ctx.aud, fleet: ctx.fleet,
    resolveKey: async (signer, t, body) => {
      if (t !== HOST_CANDIDATES_TYPE) refuse("bad_form", "another type");
      bodyValidator("host-candidates")(body);
      if (signer.kind !== "host" || signer.id !== cert.body.host || body.host !== signer.id) refuse("bad_signature");
      if (signer.key !== (await keyId("ed25519", cert.signRaw))) refuse("bad_signature", "not the certified host key");
      return cert.signRaw;
    },
  });
  const b = env.body;
  if (b.cert !== cert.hash) refuse("not_granted", "a list under another certificate than the host's current one");
  if (ctx.hostRevoked(cert) !== false) refuse("host_revoked", "the host's certificate is revoked");
  checkHeader(b);
  if (ctx.now < b.at_ms - SKEW || ctx.now >= b.not_after_ms) refuse("grant_expired", "outside the list's window");
  const cur = ctx.current;
  if (cur && (b.rev < cur.rev || (b.rev === cur.rev && !bytesEqual(bytes, cur.bytes)))) refuse("stale_generation", "not above the list held");
  let host = [];
  const mine = ctx.self ? b.sealed.find((s) => s.to === ctx.self.host) : undefined;
  if (mine) {
    const ct = unb64(mine.ct);
    if (ct.length > SEALED_PLAIN_MAX + 16) refuse("limit", "a sealed section over its bound");
    const pt = await hpkeOpen(ctx.self.encKey, unb64(mine.enc, 32), sealInfo(b, mine.to), new Uint8Array(0), ct);
    try {
      host = parseCanonical(pt, SEALED_PLAIN_MAX);
    } finally {
      pt.fill(0);
    }
    bodyValidator("host_candidate_list")(host);
    checkSection(host, "host");
  }
  return { body: b, browser: b.candidates, host, hash: await sha256b64(env.signed) };
}

// ---- which candidates one dialer tries

function parseCidr(s) {
  const bad = () => refuse("bad_form", "a CIDR is <address>/<bits>");
  if (typeof s !== "string") bad();
  const m = /^([0-9a-f.:]+)\/(0|[1-9][0-9]{0,2})$/.exec(s);
  if (!m) bad();
  let ip = null;
  if (m[1].includes(":")) {
    const b = ipv6Bytes(m[1]);
    if (b && ipv6Text(b) === m[1]) ip = b;
  } else ip = ipv4(m[1]);
  const bits = Number(m[2]);
  if (!ip || bits > ip.length * 8) bad();
  return { ip, bits };
}

function inCidr(ip, { ip: net, bits }) {
  if (ip.length !== net.length) return false;
  for (let i = 0; i < bits; i++) if (((ip[i >> 3] ^ net[i >> 3]) >> (7 - (i & 7))) & 1) return false;
  return true;
}

// (the tailnet's own ranges: a tailnet candidate's CGNAT or RFC 4193 literal must be inside them)
const TAILNET = Object.freeze([parseCidr("100.64.0.0/10"), parseCidr("fd7a:115c:a1e0::/48")]);
const LOCAL_CLASSES = new Set(["private", "cgnat", "ula"]);
const NEVER_DIAL = new Set(["loopback", "unspecified", "link-local", "reserved", "mapped", "nat64", "6to4"]);

/**
 * The SSRF rule for one address a host would dial, by its ADDRESS CLASS, never by the candidate's kind alone: a
 * private (RFC 1918), CGNAT or RFC 4193 address only on FLEET_LISTEN_PORT; under kind tailnet, only inside the
 * tailnet's ranges (100.64.0.0/10, fd7a:115c:a1e0::/48); under any other kind, only on the dialer's own `net` (the
 * candidate's) and inside one of its `cidrs`. Public addresses pass; every
 * class in NEVER_DIAL fails.
 */
function addressAllowed(c, ip, port, opts, cidrs) {
  const cls = ip.length === 4 ? classOf4(ip) : classOf6(ip);
  if (NEVER_DIAL.has(cls)) return false;
  if (!LOCAL_CLASSES.has(cls)) return cls === "public";
  if (port !== FLEET_LISTEN_PORT) return false;
  if (c.kind === "tailnet") return TAILNET.some((n) => inCidr(ip, n));
  return typeof opts.net === "string" && c.net === opts.net && cidrs.some((n) => inCidr(ip, n));
}

const portOf = (a) => a.port ?? DEFAULT_PORT[a.scheme] ?? null;

/**
 * The ordered candidates one dialer may try, from openHostCandidates' result; never reordered. opts: { role:
 * "browser" | "host", net?, cidrs? }.
 * - A browser tries the plaintext wss entries only (never a host entry, never a private or tailnet address).
 * - A host tries its opened sealed section, each IP literal under the SSRF rule (addressAllowed: by address class,
 *   port, net and CIDR). A DNS name passes here, and its resolution is checked by dialAllowed before connecting.
 * Dials are the caller's: bounded in parallel and time, and every failure before Noise looks the same.
 */
export function usableCandidates(list, opts) {
  if (opts?.role === "browser") return list.browser.filter((c) => c.audience === "browser" && c.proto === "wss" && parseAddr(c.addr).scheme === "wss");
  if (opts?.role !== "host") refuse("bad_form", "a role is browser or host");
  const cidrs = (opts.cidrs ?? []).map(parseCidr);
  return list.host.filter((c) => {
    if (c.audience !== "host") return false;
    const a = parseAddr(c.addr);
    return a.ip === null ? c.kind !== "private" : addressAllowed(c, a.ip, portOf(a), opts, cidrs);
  });
}

/**
 * Whether a host may connect to `ip` (4 or 16 bytes) for candidate `c`: the host wiring calls it on the address it
 * ACTUALLY CONNECTS TO, after DNS resolution, for every candidate (an IP literal must resolve to itself). opts:
 * { net?, cidrs? }. Refused (false): loopback, unspecified, link-local (169.254/16, fe80::/10), multicast, reserved,
 * IPv4-mapped, NAT64 (64:ff9b::/96) and 6to4 (2002::/16); a private, CGNAT or RFC 4193 address gets the same rule as
 * a literal (FLEET_LISTEN_PORT, the tailnet ranges, or the dialer's net and CIDRs). The caller must connect to exactly
 * the checked address, with no second lookup: a second resolution could answer differently (DNS rebinding).
 */
export function dialAllowed(c, ip, opts = {}) {
  if (!(ip instanceof Uint8Array) || (ip.length !== 4 && ip.length !== 16)) refuse("bad_form", "an address is 4 or 16 bytes");
  const a = parseAddr(c.addr);
  if (a.ip !== null && !bytesEqual(a.ip, ip)) return false;
  return addressAllowed(c, ip, portOf(a), opts, (opts.cidrs ?? []).map(parseCidr));
}

/** An address's canonical text (dotted quad, or RFC 5952 IPv6 without brackets) to its bytes; refuses bad_form. */
export function parseIp(text) {
  const b = typeof text === "string" && text.includes(":") ? ipv6Bytes(text) : typeof text === "string" ? ipv4(text) : null;
  if (!b || (b.length === 16 && ipv6Text(b) !== text)) refuse("bad_form", "an address in canonical text");
  return b;
}
