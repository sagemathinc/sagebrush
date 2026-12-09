// Opening a paired host from the fleet pages (Dec 12 GPU path): where the browser dials it. A host publishes its ways in
// as a signed sb.host-candidates.v1 list (sagebrush-agent candidates-publish.mjs; the fleet service holds the newest,
// GET /api/fleet/v1/hosts/<id>/candidates). The service is never trusted for it: the list is verified here against the
// host's certificate as this page verified it from its own pinned chain (core openHostCandidates: signed by that host's
// certified key, the certificate the list names, not revoked, inside its window), and only its browser wss ways in are
// used (core usableCandidates). The channel's path on the host's listener is BROWSER_PATH (listener.mjs).
import { fleetCore } from "../../workspace/fleet/install";
import type { HostCert } from "../../workspace/fleet-verify";

/** The host listener's browser path (sagebrush-agent lib/fleet/host/listener.mjs BROWSER_PATH). */
export const BROWSER_PATH = "/fleet/v1/channel";

/**
 * The channel URLs for a host, best first: each verified browser way in of its signed list, with the listener's path.
 * Empty when the host is revoked or the list names no browser way in. Throws the core's refusal when the list doesn't
 * verify (another host's, an old certificate's, expired, malformed): a list that fails is never partly used.
 */
export async function verifiedWayIns(bytes: Uint8Array, ctx: { aud: string; fleet: string }, cert: HostCert, revoked: boolean, now: number): Promise<string[]> {
  if (revoked) return [];
  const core = fleetCore();
  const list = await core.openHostCandidates(bytes, { aud: ctx.aud, fleet: ctx.fleet, cert, hostRevoked: () => revoked, now, current: null });
  return core.usableCandidates(list, { role: "browser" }).map((c: { addr: string }) => c.addr.replace(/\/+$/, "") + BROWSER_PATH);
}
