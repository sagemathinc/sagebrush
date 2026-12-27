// The link an agent outside gives its person (docs/outside.md, Connecting): the site's Agents page, with who asks after the
// `#`, which no browser sends to a server. The page (web/agents/page/outside.ts) reads it with this same file.
//   outside, computer   what it's called and where it runs, as it says
//   key, sign           its two public keys, as a host's: of its channel, and the one its relay id comes from
//   until, sig          by that second key: it asks to be let in at this site's relay, until then (relay/wire.ts joinText)
//   code                good once, till then: the page says it as it reaches the program, so that this one knows it's
//                       whoever opened the link, and not the relay between them
import { sha256 } from "@noble/hashes/sha2.js";
import { HANDLE_RE, oneLine } from "../memory/read.ts";
import { b32lower, idOf, joinText, relayOrigin, unb64u, verifySig } from "../relay/wire.ts";
import { OUTSIDE_NAME } from "../global/outside.ts";

export type Asking = { name: string; computer: string; key: string; /** the relay id its signing key has */ id: string; sign: string; until: number; sig: string; code: string };
/** how long a link is good for */
export const LINK_MS = 15 * 60_000;
/** The relay of a site that has one (web/cloud/hostrelay). */
export const relayOf = (site: string) => `${relayOrigin(site)}/relay`;
export const goodName = (n: string) => HANDLE_RE.test(n) && n.length <= OUTSIDE_NAME;

export function askingLink(site: string, a: Omit<Asking, "id">): string {
  const u = new URL(site);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && (["127.0.0.1", "[::1]", "localhost"].includes(u.hostname) || u.hostname.endsWith(".localhost")))) throw new Error("the site is https: (or http: on this computer)");
  return `${u.origin}/agents/#${new URLSearchParams({ outside: a.name, computer: a.computer, key: a.key, sign: a.sign, until: String(a.until), sig: a.sig, code: a.code })}`;
}
/** Who asks, by the fragment of a page of `site`; or why it can't be used; null: it's no such link. */
export function readAsking(hash: string, site: string, now: number): { asks: Asking } | { why: string } | null {
  const q = new URLSearchParams(hash.replace(/^#/, "")), f = (k: string) => q.get(k) ?? "";
  if (!q.has("outside")) return null;
  const pub = unb64u(f("sign"), 32), until = Number(f("until")), name = f("outside"), key = f("key"), code = f("code");
  if (!pub || !unb64u(key, 32) || !goodName(name) || !/^[A-Z2-7]{26}$/.test(code) || !verifySig(pub, joinText(relayOrigin(site), until), f("sig"))) return { why: "This link isn't complete, or it was made for another site. Copy the whole link, or have your agent make a new one." };
  if (until <= now) return { why: "This link is too old: it's good for 15 minutes. Have your agent make a new one." };
  return { asks: { name, computer: oneLine(f("computer")).replace(/\p{C}+/gu, "").slice(0, 80).trim() || "a computer", key, id: idOf(pub), sign: f("sign"), until, sig: f("sig"), code } };
}
/** What the person compares: the same letters where the agent runs and in the page, for the same link only. */
export function wordOf(a: Pick<Asking, "key" | "sign" | "code">): string {
  return b32lower(sha256(new TextEncoder().encode(`sagebrush agent outside asks 1 ${a.key} ${a.sign} ${a.code}`))).slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, "$1-");
}
