// What this computer signs for its saved copy, with the key that its id is made of (link/keys.ts), so that what a browser
// handed over (the grant) is of no use to anybody else. One line each, single spaces between its parts:
//   access       sb-drive/1 access <site> <host> <volume> <sha256 of "hk_…", hex> <challenge>
//   room         sb-drive/1 room <site> <host> <volume> <sha256 of "hk_…", hex> <challenge>
//   remove-old   sb-drive/1 remove-old <site> <host> <volume> <sha256 of "hk_…", hex> <generation> <etag> <sha256 of the list, hex> <challenge>
//   held-<step>  sb-drive/1 held-hold <site> <host> <volume> <sha256 of "hk_…", hex> <challenge> <hold> <etag of HEAD> <the yes> <its days>; held-take and held-look with "-" at the end;
//                held-final with <sum of what the second copy read> <epoch>:<sum of what the account keeps>
// The site, the host and the volume are the ones this computer holds itself, never ones out of an answer: a site that is
// asked by another address, or one that hands on another's challenge, gets a signature that is good nowhere else. A part
// that isn't in its own form is signed by nobody.
import { siteOrigin } from "./site.ts";

/** The key's public half and what signs with it; `sig` is unpadded base64url. */
export type HostKey = { pub: string; sign: (text: string) => string };
/** What is signed for: the site's address, this host's id, the copy, and the grant as a browser gave it ("hd_…"). */
export type Holds = { site: string; host: string; volume: string; grant: string };

const HOST_RE = /^[a-z2-7]{26}$/, VOLUME_RE = /^[A-Za-z0-9_-]{1,64}$/, GRANT_RE = /^hd_[A-Za-z0-9_-]{43}$/, ETAG_RE = /^[A-Za-z0-9_-]{1,200}$/, HEX_RE = /^[0-9a-f]{64}$/;
export const CHALLENGE_RE = /^\d{1,16}\.[0-9a-f]{64}$/;
const sha = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");
/** The grant as a host that signs shows it: a site that knows nothing of signatures doesn't know it. */
export const keyed = (grant: string) => grant.replace(/^hd_/, "hk_");

function line(what: string, h: Holds, rest: [string | number, RegExp][]): string {
  if (siteOrigin(h.site) !== h.site) throw new Error("not signed: the site's address");
  const parts: [string | number, RegExp][] = [[h.host, HOST_RE], [h.volume, VOLUME_RE], [h.grant, GRANT_RE], ...rest];
  if (!parts.every(([v, re]) => re.test(String(v)))) throw new Error(`not signed: a part of "${what}" isn't in its form`);
  return ["sb-drive/1", what, h.site, h.host, h.volume, sha(keyed(h.grant)), ...rest.map(([v]) => v)].join(" ");
}
export const accessLine = (h: Holds, challenge: string) => line("access", h, [[challenge, CHALLENGE_RE]]);
/** To be told how much room there is for one more folder (cloud-room.ts): no access comes of it */
export const roomLine = (h: Holds, challenge: string) => line("room", h, [[challenge, CHALLENGE_RE]]);
/** For the site to delete what the list names, right after trim.ts lastLook() found by this HEAD that all which stays is whole.
 *  (Nothing calls it yet: drive.ts OLD_VERSIONS) */
export const removeOldLine = (h: Holds, look: { generation: number; etag: string; id: string }, challenge: string) =>
  line("remove-old", h, [[look.generation, /^(0|[1-9]\d{0,15})$/], [look.etag, ETAG_RE], [look.id, HEX_RE], [challenge, CHALLENGE_RE]]);
/** A copy that is held before its folder leaves the disk (away-site.ts): each step with its own parts */
export type HeldStep = "hold" | "final" | "take" | "look";
export function heldLine(step: HeldStep, h: Holds, o: { hold: string; head?: string; yes?: string; days?: number; read?: string; sealed?: { epoch: number; sum: string } }, challenge: string): string {
  const last: [string, RegExp][] = step === "hold" ? [[o.head ?? "", ETAG_RE], ...(o.yes === undefined && o.days === undefined ? [] : [[o.yes ?? "", /^[0-9a-f]{32}$/], [String(o.days), /^[1-9]\d{0,4}$/]] as [string, RegExp][])] : step === "final" ? [[o.read ?? "", HEX_RE], [o.sealed ? `${o.sealed.epoch}:${o.sealed.sum}` : "", /^(0|[1-9]\d{0,14}):[0-9a-f]{64}$/]] : [["-", /^-$/]];
  return line(`held-${step}`, h, [[challenge, CHALLENGE_RE], [o.hold, /^[0-9a-f]{32}$/], ...last]);
}
