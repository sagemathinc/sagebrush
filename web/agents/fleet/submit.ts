// "Submit a signed entry" (fleet-key app flows d1 §2, approved Nov 30 2026): the desktop app signs a device-chain entry
// on its own, offline, and shows it as one line; the person pastes the line here, on their signed-in page. This module
// reads the line, verifies the entry against the fleet as this page knows it, and says what it is from its typed fields
// only. The page shows that and posts the exact bytes only after the person confirms (client.ts postEntry). Only signed
// public bytes come through here: no key, no code.
// Two entries can be submitted: a new fleet's genesis, and a lease key pinned by a native device. Anything else is
// refused here (the app signs nothing else yet).
import { fleetCore } from "../../workspace/fleet/install";
import type { Chain, FleetCtx } from "../../workspace/fleet-verify";

/** The line's one form: `entry <the entry's canonical bytes, base64url>`. */
export const LINE_PREFIX = "entry ";
/** A line longer than this is refused unread: an entry the app signs is a few hundred bytes. */
export const LINE_MAX = 8192;

export type Submittable =
  | Readonly<{ op: "genesis"; fleet: string; aud: string; deviceId: string; deviceName: string; tier: "native" | "browser"; deviceKey: string; recoveryId: string; fingerprint: string; signedAt: number; authTime: number; bytes: Uint8Array }>
  | Readonly<{ op: "lease-key"; fleet: string; aud: string; seq: number; leaseId: string; leaseKey: string; leaseKeyId: string; deviceName: string; tier: "native" | "browser"; signedAt: number; authTime: number; bytes: Uint8Array }>;

/** Why a line was refused: a reason this page names, or the core's own reason code. */
export class NotSubmittable extends Error {
  constructor(readonly code: string) { super(code); }
}
const no = (code: string): never => { throw new NotSubmittable(code); };
const codeOf = (e: unknown) => (e instanceof NotSubmittable ? e.code : e && typeof e === "object" && typeof (e as any).code === "string" && /^[a-z_]{1,40}$/.test((e as any).code) ? (e as any).code : "bad_form");

/** The entry's bytes from a pasted line (surrounding white space ignored), or a refusal (bad_line). */
export function readLine(line: string): Uint8Array {
  if (typeof line !== "string" || line.length > LINE_MAX) no("bad_line");
  const t = line.trim();
  if (!t.startsWith(LINE_PREFIX)) no("bad_line");
  const b = t.slice(LINE_PREFIX.length);
  if (!b || /\s/.test(b)) no("bad_line");
  try { return fleetCore().unb64(b); } catch { return no("bad_line"); }
}

/**
 * What a line's entry is, verified for this page's audience and the person's fleet (`mine`: the fleet and its verified,
 * pinned chain, or null when the person has none). A genesis needs no fleet yet; a lease key must extend `mine` by one
 * entry, signed by a native device. Its age is checked as the service will (stale_auth: more than 5 minutes).
 * `now` is this page's clock.
 */
export async function checkEntry(bytes: Uint8Array, aud: string, mine: { ctx: FleetCtx; chain: Chain } | null, now: number): Promise<Submittable> {
  const core = fleetCore();
  let env: any;
  try { env = core.parseCanonical(bytes); } catch (e) { return no(codeOf(e)); }
  // (the exact bytes the app signed: canonical, so what is shown is what is posted)
  if (!core.bytesEqual(core.enc(core.canonText(env)), bytes)) no("bad_form");
  if (env?.type !== "sb.device-chain.v1" || (env?.body?.op !== "genesis" && env?.body?.op !== "lease-key")) no("not_submittable");
  const body = env.body;
  if (body.aud !== aud) no("bad_audience");
  const ctx = { aud, fleet: body.fleet, now, checkAuthTime: true };
  if (body.op === "genesis") {
    if (mine) no("has_fleet");
    let state: any;
    try { ({ state } = await core.applyChainEntry(null, bytes, ctx)); } catch (e) { return no(codeOf(e)); }
    const fp = core.showFingerprint(await core.fleetFingerprint(body.fleet, bytes));
    return Object.freeze({
      op: "genesis", fleet: state.fleet, aud, deviceId: body.device.id, deviceName: body.device.name, tier: body.device.tier,
      deviceKey: await core.keyId("ed25519", core.unb64(body.device.key, 32)), recoveryId: await core.keyId("ed25519", core.unb64(body.recovery_key.key, 32)),
      fingerprint: fp, signedAt: body.at_ms, authTime: body.auth_time_ms, bytes,
    });
  }
  if (!mine) no("no_fleet");
  if (body.fleet !== mine!.ctx.fleet) no("another_fleet");
  let state: any;
  try { ({ state } = await core.applyChainEntry(mine!.chain, bytes, ctx)); } catch (e) { return no(codeOf(e)); }
  const d = state.devices.get(env.signer.id);
  return Object.freeze({
    op: "lease-key", fleet: body.fleet, aud, seq: state.seq, leaseId: body.lease_key.id, leaseKey: body.lease_key.key,
    leaseKeyId: await core.keyId("ed25519", core.unb64(body.lease_key.key, 32)), deviceName: d.name, tier: d.tier, signedAt: body.at_ms, authTime: body.auth_time_ms, bytes,
  });
}
