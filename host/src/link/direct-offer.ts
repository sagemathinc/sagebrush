// What a page and a host tell each other to connect directly (direct.ts): each side's part of a WebRTC data channel's
// setup, as a few checked fields, never as SDP. Each side writes the SDP for its own browser or library from them, so
// nothing that's sent can put a line of its own in it. Sent over a connection that is up already, encrypted end to end;
// and who the other side is still comes from the Noise handshake inside the data channel, never from here.
// Platform-neutral: the page takes this file as it is.

/** Where a side asks how it's seen from outside, so that two networks can meet ("on"; "local" never asks). */
export const STUN = "stun:stun.cloudflare.com:3478";
/** "on"; "local": only over a network both are on, nobody else asked. (Held to by both: the page sends its checks to private
 *  addresses only, and the host neither sends any to, nor takes any from, a network it isn't on itself.) */
export type DirectMode = "on" | "local";
/** …as hello's answer says it over the relay; null: this host takes none. */
export const directOf = (hello: { result?: unknown }): DirectMode | null => { const d = (hello.result as { direct?: unknown } | undefined)?.direct; return d === "on" || d === "local" ? d : null; };

export type Candidate = { ip: string; port: number; priority: number; type: "host" | "srflx" };
/** `ufrag` and `pwd`: ICE's, for this one attempt; `fingerprint`: of the certificate the other side will see. */
export type Side = { ufrag: string; pwd: string; fingerprint: string; candidates: Candidate[] };

/** Addresses taken from the other side, at most; and the largest message, as on the other ways (a Noise message). */
export const MAX_CANDIDATES = 8, MAX_MESSAGE = 65_535;
const UFRAG = /^[A-Za-z0-9+/]{4,64}$/, PWD = /^[A-Za-z0-9+/]{22,128}$/, FINGERPRINT = /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/;

/** An address as numbers: 4 bytes, or 8 groups of 16 bits; null: it isn't one. (A name, `x.local` too, never is.) */
export function ipOf(s: string): number[] | null {
  const four = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (four) { const b = four.slice(1).map(Number); return b.every((x, i) => x < 256 && String(x) === four[i + 1]) ? b : null; }
  if (!/^[0-9a-fA-F:]{2,39}$/.test(s) || !s.includes(":")) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const [a, b] = halves.map((h) => (h ? h.split(":") : []));
  const all = b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return all.length === 8 && (!b || a.length + b.length < 8) && all.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g)) ? all.map((g) => parseInt(g, 16)) : null;
}

/** What came as the other side's part: checked, or an Error that says what's wrong. */
export function readSide(v: unknown): Side {
  const o = v as Partial<Record<keyof Side, unknown>> | null;
  if (!o || typeof o !== "object") throw new Error("an offer is {ufrag, pwd, fingerprint, candidates}");
  const text = (k: "ufrag" | "pwd" | "fingerprint", re: RegExp) => { const s = o[k]; if (typeof s !== "string" || !re.test(s)) throw new Error(`${k}: not one`); return s; };
  if (!Array.isArray(o.candidates) || o.candidates.length > MAX_CANDIDATES) throw new Error(`candidates: at most ${MAX_CANDIDATES}`);
  const candidates = o.candidates.map((x: Partial<Candidate> | null): Candidate => {
    if (!x || typeof x !== "object" || typeof x.ip !== "string" || !ipOf(x.ip) || !Number.isInteger(x.port) || x.port! < 1 || x.port! > 65535
      || !Number.isInteger(x.priority) || x.priority! < 0 || x.priority! > 0x7fffffff || (x.type !== "host" && x.type !== "srflx")) throw new Error("candidates: {ip, port, priority, type}, each an address and not a name");
    return { ip: x.ip, port: x.port!, priority: x.priority!, type: x.type };
  });
  return { ufrag: text("ufrag", UFRAG), pwd: text("pwd", PWD), fingerprint: text("fingerprint", FINGERPRINT), candidates };
}

/** A side's part, out of the SDP its own browser or library made: only UDP addresses, and no names. */
export function sideOf(sdp: string): Side {
  const line = (re: RegExp) => re.exec(sdp)?.[1] ?? "";
  const candidates: Candidate[] = [];
  for (const m of sdp.matchAll(/^a=candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ (host|srflx)\b/gim)) {
    const c: Candidate = { ip: m[2], port: Number(m[3]), priority: Math.min(0x7fffffff, Number(m[1])), type: m[4].toLowerCase() as Candidate["type"] };
    if (ipOf(c.ip) && !candidates.some((x) => x.ip === c.ip && x.port === c.port)) candidates.push(c);
  }
  // (those seen from outside first: they're few, and all that another network has)
  candidates.sort((a, b) => Number(b.type === "srflx") - Number(a.type === "srflx") || b.priority - a.priority);
  return readSide({
    ufrag: line(/^a=ice-ufrag:(\S+)/m), pwd: line(/^a=ice-pwd:(\S+)/m), fingerprint: line(/^a=fingerprint:sha-256 (\S+)/im).toUpperCase(),
    candidates: candidates.slice(0, MAX_CANDIDATES),
  });
}

/** The SDP of a side's part: the page's (an offer) or the host's (an answer: it begins the DTLS). */
export function sdpOf(type: "offer" | "answer", s: Side): string {
  return [
    "v=0", "o=- 1 1 IN IP4 0.0.0.0", "s=-", "t=0 0", "a=group:BUNDLE 0",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0", "a=mid:0",
    `a=ice-ufrag:${s.ufrag}`, `a=ice-pwd:${s.pwd}`, `a=fingerprint:sha-256 ${s.fingerprint}`, `a=setup:${type === "offer" ? "actpass" : "active"}`,
    "a=sctp-port:5000", `a=max-message-size:${MAX_MESSAGE}`,
    ...s.candidates.map((c, i) => `a=candidate:${i + 1} 1 udp ${c.priority} ${c.ip} ${c.port} typ ${c.type}${c.type === "srflx" ? " raddr 0.0.0.0 rport 0" : ""}`),
    "a=end-of-candidates", "",
  ].join("\r\n");
}

/** An address of a network of one's own, not of the internet: 10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7. */
export function isPrivate(ip: string): boolean {
  const a = ipOf(ip);
  if (!a) return false;
  if (a.length === 8) return (a[0] & 0xfe00) === 0xfc00;
  return a[0] === 10 || (a[0] === 172 && (a[1] & 0xf0) === 16) || (a[0] === 192 && a[1] === 168) || (a[0] === 100 && (a[1] & 0xc0) === 64);
}

export type Net = { address: string; netmask: string };
/** Is `ip` on one of these networks? */
export function onNet(ip: string, nets: readonly Net[]): boolean {
  const a = ipOf(ip.replace(/^::ffff:(?=\d+\.)/i, ""));
  return !!a && nets.some((n) => { const own = ipOf(n.address), mask = ipOf(n.netmask); return !!own && !!mask && own.length === a.length && mask.length === a.length && a.every((x, i) => (x & mask[i]) === (own[i] & mask[i])); });
}
/** May this host send its connection checks to `ip`? A public address; or a private one on a network this host is on
 *  itself (`nets`: its interfaces). So an offer can't have it knock on the doors of networks behind it, nor on its own:
 *  never loopback, link-local, multicast or broadcast, nor an address that stands for another (6to4, Teredo). The same rule
 *  is the page's, for what a host gives it; a page isn't told its device's networks (`nets` null), so there any private
 *  address may be one of them. */
export function mayReach(ip: string, nets: readonly Net[] | null): boolean {
  const a = ipOf(ip);
  if (!a) return false;
  const on = (test: (own: number[], mask: number[]) => boolean) => !!nets && nets.some((n) => { const own = ipOf(n.address), mask = ipOf(n.netmask); return !!own && !!mask && own.length === a.length && mask.length === a.length && test(own, mask); });
  const beside = () => !nets || onNet(ip, nets);
  if (a.length === 8) {
    if (isPrivate(ip)) return beside();
    return (a[0] & 0xe000) === 0x2000 && a[0] !== 0x2002 && !(a[0] === 0x2001 && (a[1] === 0 || a[1] === 0xdb8));
  }
  if (a[0] === 0 || a[0] === 127 || a[0] >= 224 || (a[0] === 169 && a[1] === 254) || (a[0] === 192 && a[1] === 0 && a[2] === 0) || (a[0] === 198 && (a[1] & 0xfe) === 18)) return false;
  // (the first and the last address of a network of its own are everybody on it)
  if (on((own, mask) => a.every((x, i) => (x & mask[i]) === (own[i] & mask[i])) && mask[3] < 254 && (a.every((x, i) => (x & ~mask[i] & 255) === (~mask[i] & 255)) || a.every((x, i) => (x & ~mask[i] & 255) === 0)))) return false;
  return isPrivate(ip) ? beside() : true;
}
/** …and to this port, either side: nothing well-known (a name server, a time server) is ever sent anything. */
export const mayUse = (port: number) => port >= 1024;
