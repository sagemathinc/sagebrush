// The host's own command-line options, read in one place: by the host at its start (main.ts), and by `install` before it
// touches a running host (release/service.ts), so a host is never restarted with options it would then refuse.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { DirectMode } from "./link/direct-offer.ts";
import { pairingUrl } from "./link/pair-link.ts";
import { relayBase } from "./relay/address.ts";
import { CHANNELS, isChannel, type Channel } from "./release/key.ts";
import { defaultDir } from "./release/upgrade.ts";

export const DEFAULT_ORIGINS = ["https://sagebrush.space", "https://dev.sagebrush.space"];
const RUN_OPTIONS = {
  dir: { type: "string" }, name: { type: "string" }, work: { type: "string" }, port: { type: "string" },
  origin: { type: "string", multiple: true }, relay: { type: "string" }, site: { type: "string" }, "update-url": { type: "string" }, channel: { type: "string" },
  "open-models-strict": { type: "boolean" }, keepers: { type: "string" }, direct: { type: "string" },
} as const;

/** The host's folder from its arguments (--dir D or --dir=D), read before anything else is: a new version that rejects
 *  its options must still count the start (and so be rolled back). */
export function dirOf(argv: string[]): string {
  let d: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir" && i + 1 < argv.length) d = argv[++i];
    else if (argv[i].startsWith("--dir=")) d = argv[i].slice(6);
  }
  return resolve(d ?? defaultDir());
}
/** A page's origin as a browser sends it (https://Site.example/ is https://site.example), or null: not one. */
export function originOf(s: string): string | null {
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.pathname === "/" && !u.search && !u.hash ? u.origin : null; } catch { return null; }
}
/** A release channel given as --channel, or an Error. */
export const channelOf = (s: string): Channel => { if (isChannel(s)) return s; throw new Error(`--channel: ${CHANNELS.join(" or ")} (not ${JSON.stringify(s)})`); };
/** The options, or an Error saying which one is wrong. */
export function runOptions(argv: string[]) {
  const v = parseArgs({ args: argv, options: RUN_OPTIONS }).values;
  const port = v.port === undefined ? null : /^\d{1,5}$/.test(v.port) ? Number(v.port) : NaN;
  if (port !== null && !(port >= 0 && port <= 65535)) throw new Error(`--port: a port number (not ${JSON.stringify(v.port)})`);
  if (v.relay && !(/^wss?:\/\//.test(v.relay) && URL.canParse(v.relay))) throw new Error(`--relay: a ws:// or wss:// URL (not ${JSON.stringify(v.relay)})`);
  // (as the relay link will read it: a query, say, is refused there)
  if (v.relay) try { relayBase(v.relay); } catch (e: any) { throw new Error(`--relay ${v.relay}: ${e?.message ?? e}`); }
  // (its origin: an internationalized name as a browser sends it, and no path, which a pairing link has no place for)
  let site = v.site ?? DEFAULT_ORIGINS[0];
  try { pairingUrl(site, ""); site = new URL(site).origin; } catch { throw new Error(`--site: an https:// address (or http:// on this computer), not ${JSON.stringify(site)}`); }
  const direct = v.direct || "on";
  if (direct !== "on" && direct !== "local" && direct !== "off") throw new Error(`--direct: on, local or off (not ${JSON.stringify(v.direct)})`);
  // (the agents run on while this host is updated or dies. Under a service it's the environment that says so (SB_KEEPERS:
  //  release/service.ts PASS_ENV): a version from before it, gone back to, doesn't know the option, and wouldn't start)
  const keepers = v.keepers || process.env.SB_KEEPERS || "off";
  if (keepers !== "on" && keepers !== "off") throw new Error(`--keepers: on or off (not ${JSON.stringify(keepers)})`);
  return {
    dir: dirOf(argv), name: v.name, work: resolve(v.work ?? homedir()), port, site,
    // (one that isn't an origin matches no page's: kept as given here, refused by install)
    origins: v.origin?.length ? v.origin.map((o) => originOf(o) ?? o) : DEFAULT_ORIGINS,
    relay: v.relay || undefined, updateUrl: v["update-url"], channel: v.channel === undefined ? undefined : channelOf(v.channel), strict: v["open-models-strict"] === true, keepers: keepers === "on",
    // (direct connections with a browser, link/direct.ts; local: only over a network both are on, no STUN server asked)
    direct: direct === "off" ? undefined : direct as DirectMode,
  };
}
/** The site a pairing link opens isn't among the pages that may connect over loopback: its origin, or null. */
export const siteNotAllowed = (o: { site: string; origins: string[] }): string | null => { const s = new URL(o.site).origin; return o.origins.includes(s) ? null : s; };
