// What this browser verifies about an Autonomous fleet before it shows or acts on any of it (app pairing r4 §2, F7,
// F8): the device list (the chain) entry by entry, then against this browser's pin, which moves only after the whole
// chain verified; a host's certificate against that chain; and the current grant against both. All of it goes
// through the fleet core (fleet/install.ts); this module only connects it to the pin kept beside the device key
// (fleet-device.ts). It verifies and refuses, nothing else: nothing here signs, and it holds no key.
import { fleetCore } from "./fleet/install";
import { advancePin, advancePinOnChain, pin as storedPin } from "./fleet-device";

/** The audience (the Sagebrush origin's id for the fleet's objects) and the fleet a page works in. */
export type FleetCtx = Readonly<{ aud: string; fleet: string }>;
/** A chain as the core verified it (opaque here; the core's own state). */
export type Chain = Awaited<ReturnType<ReturnType<typeof fleetCore>["replayChain"]>>;
/** A host certificate as the core verified it. */
export type HostCert = Awaited<ReturnType<ReturnType<typeof fleetCore>["verifyHostCert"]>>;
/** The grant a new one is checked against: its generation, its signed bytes and its body. */
export type CurrentGrant = Readonly<{ gen: number; bytes: Uint8Array; body: unknown }>;

const utf8 = (s: string) => new TextEncoder().encode(s);
// (advancePin's own refusal of a fork; it throws it only after its fork mark is committed)
const isFork = (e: unknown) => e instanceof Error && e.message === "chain_fork";
/** This browser couldn't record what it saw (IndexedDB refused or lost the write): never reported as a fork. */
export class StorageFailed extends Error {
  readonly code = "storage_failed";
  constructor(cause?: unknown) { super("storage_failed", { cause }); }
}

/** Another tab pinned a later entry while this chain was checked: fetch the chain again and sync that (not a fork). */
export class PinMoved extends Error {
  readonly code = "pin_moved";
  constructor() { super("pin_moved"); }
}

/** A fork is claimed only once it is durable: the stored pin, read back, says forked. */
async function forkRecorded(fleet: string, cause?: unknown): Promise<void> {
  if (!(await storedPin(fleet))?.forked) throw new StorageFailed(cause);
}

/**
 * The fleet's chain, verified: every entry against its predecessor's signer, then against this browser's pin. A chain
 * that doesn't contain the pinned entry (another history at the pinned seq, or a chain shorter than the pin) is a
 * fork: it is recorded, for good, and refused with chain_fork, as is every later sync of a fleet already forked here
 * (the only way out is Reset this device). Otherwise the pin moves to the chain's head, by a compare-and-set that
 * requires the stored pin to still be one of this chain's entries, and the chain is returned. If another tab pinned
 * another branch meanwhile, that is a fork too; if it pinned a later entry, the sync fails with PinMoved (pin_moved):
 * fetch the chain again.
 * Bad entries refuse with the core's own reason, and the pin stays where it was. When this browser can't store the
 * pin or the fork mark, the sync fails with StorageFailed (storage_failed), never with a fork it didn't record.
 */
export async function syncChain(ctx: FleetCtx, entries: readonly string[]): Promise<Chain> {
  const core = fleetCore();
  const was = await storedPin(ctx.fleet);
  if (was?.forked) core.refuse("chain_fork", "this device was shown conflicting device lists");
  // (verified on its own first: a pin moves only for a chain whose every entry verified)
  const chain = await core.replayChain(entries.map(utf8), { aud: ctx.aud, fleet: ctx.fleet });
  const head = { seq: chain.seq, hash: chain.hashes[chain.seq] };
  if (was && (was.seq > chain.seq || chain.hashes[was.seq] !== was.hash)) {
    // (what fleet-device records as a fork: another hash at the pinned seq, or a head behind it)
    const seen = was.seq > chain.seq ? head : { seq: was.seq, hash: chain.hashes[was.seq] };
    let cause: unknown;
    try { await advancePin(ctx.fleet, seen); } catch (e) { if (!isFork(e)) throw new StorageFailed(e); cause = e; }
    await forkRecorded(ctx.fleet, cause);
    core.refuse("chain_fork", was.seq > chain.seq ? "a device list behind this device's" : "a device list that conflicts with this device's");
  }
  // (a compare-and-set in the pin's own transaction: the pin moves only from one of this chain's entries, so another
  //  tab that pinned another branch meanwhile is a fork, and one that pinned further is a sync to redo, never a reason
  //  to return this shorter chain)
  let moved: "moved" | "same" | "behind";
  try {
    moved = await advancePinOnChain(ctx.fleet, chain.hashes, head);
  } catch (e) {
    if (!isFork(e)) throw new StorageFailed(e);
    await forkRecorded(ctx.fleet, e);
    core.refuse("chain_fork", "this device's pin changed while the list was checked");
  }
  if (moved === "behind") throw new PinMoved();
  // (and the chain is returned only once its head is durably pinned: read back, at the head or past it, since another
  //  tab may since have moved it further, through its own compare-and-set from this head)
  const now = await storedPin(ctx.fleet);
  if (now?.forked) core.refuse("chain_fork", "this device's pin changed while the list was checked");
  if (!now || now.seq < head.seq || (now.seq === head.seq && now.hash !== head.hash)) throw new StorageFailed();
  return chain;
}

/** A host's certificate (sb.host-cert.v1, F7), verified against a chain from syncChain. */
export async function verifyHostCert(ctx: FleetCtx, chain: Chain, cert: string): Promise<HostCert> {
  return fleetCore().verifyHostCert(utf8(cert), { aud: ctx.aud, fleet: ctx.fleet, chain });
}

/**
 * A grant (F8), verified against the chain, the host's certificate and the grant it follows (`current`, or null for a
 * host's first): its signer, its generation, its lifetime at `now` (ms), and the device tier a widening needs.
 */
export async function verifyGrant(ctx: FleetCtx, chain: Chain, cert: HostCert, grant: string, current: CurrentGrant | null, now: number): Promise<unknown> {
  return fleetCore().verifyGrant(utf8(grant), { aud: ctx.aud, fleet: ctx.fleet, chain, cert, current: current ?? undefined, now });
}

/**
 * A host's acknowledgement of a grant (sb.grant-ack.v1, §3.3), verified against the host's certificate: signed by that
 * host, about that host, and not ahead of `currentGen`, the generation of the grant this page holds for it.
 */
export async function verifyGrantAck(ctx: FleetCtx, cert: HostCert, ack: string, currentGen: number): Promise<unknown> {
  return fleetCore().verifyGrantAck(utf8(ack), { aud: ctx.aud, fleet: ctx.fleet, cert, currentGen });
}

/**
 * What a person compares for a host (§3.1): the first 100 bits of its fingerprint, recomputed from the verified
 * certificate's keys (never taken from the object), as 20 base32 characters in groups of 4.
 */
export async function hostFingerprintShown(cert: HostCert): Promise<string> {
  const core = fleetCore();
  return core.showFingerprint(await core.hostFingerprint(cert.body.host, cert.signRaw, cert.encRaw));
}

/**
 * A host's revocation (sb.revocation.v1, §2.3), verified against the chain: signed by a device of the fleet (one since
 * removed still counts: obeying a revocation only narrows), and about this very host. The verified body, or a refusal.
 */
export async function verifyHostRevocation(ctx: FleetCtx, chain: Chain, host: string, revocation: string): Promise<unknown> {
  const core = fleetCore();
  const b = (await core.verifyRevocation(utf8(revocation), { aud: ctx.aud, fleet: ctx.fleet, chain })) as { what?: unknown; id?: unknown };
  if (b.what !== "host" || b.id !== host) core.refuse("bad_form", "a revocation of something else");
  return b;
}

/**
 * One page of the device chain as the service serves it ({ entries, head }, canonical, bounded), read by the core's own
 * reader for a request with `after` (-1: from genesis): each entry's text, the head, and the `after` of the next page.
 * The entries are still unverified: syncChain verifies them, all together, against this browser's pin.
 */
export function readChainPage(bytes: Uint8Array, after: number): { entries: string[]; head: number; next: number } {
  const p = fleetCore().parseChainPage(bytes, after);
  const dec = new TextDecoder("utf-8", { fatal: true });
  return { entries: p.entries.map((e: Uint8Array) => dec.decode(e)), head: p.head, next: p.next };
}

/**
 * What the person types into a host being paired (`sagebrush-agent host pair --fleet`, F7): this fleet's fingerprint,
 * from this device's OWN verified chain, never from the service. `genesis` is the chain's seq-0 entry as synced; it is
 * replayed on its own and must give the very entry the verified chain starts with, or it is refused. The core's one
 * definition (fleetFingerprint over the entry's exact bytes), shown as 20 base32 characters in groups of 4.
 */
export async function fleetFingerprintShown(ctx: FleetCtx, chain: Chain, genesis: string): Promise<string> {
  const core = fleetCore();
  const g = utf8(genesis);
  const alone = await core.replayChain([g], { aud: ctx.aud, fleet: ctx.fleet });
  if (alone.hashes[0] !== chain.hashes[0]) core.refuse("bad_form", "not this chain's genesis");
  return core.showFingerprint(await core.fleetFingerprint(ctx.fleet, g));
}

// ---- "Submit a signed entry" (fleet-key app flows d1 §2, approved Nov 30 2026): the desktop app signs a device-chain
// entry on its own, offline, and shows it as one line; the person pastes the line on their signed-in page. This reads
// the line and verifies the entry against the fleet as the page knows it, and returns what it is from its typed fields
// only. The page shows that and posts the exact bytes only after the person confirms (agents/fleet/client.ts
// postEntry). Only signed public bytes come through here: no key, no code. Two entries can be submitted, a new fleet's
// genesis and a lease key pinned by a native device; anything else is refused (the app signs nothing else yet).
// (here, not in a module of the page's own, because only this verifier uses the fleet core: test-fleet-core.mjs N-1)

/** The line's one form: `entry <the entry's canonical bytes, base64url>`. */
const LINE_PREFIX = "entry ";
/** A line longer than this is refused unread: an entry the app signs is a few hundred bytes. */
const LINE_MAX = 8192;

export type Submittable =
  | Readonly<{ op: "genesis"; fleet: string; aud: string; deviceId: string; deviceName: string; tier: "native" | "browser"; deviceKey: string; recoveryId: string; fingerprint: string; madeAt: number; authTime: number; bytes: Uint8Array }>
  | Readonly<{ op: "lease-key"; fleet: string; aud: string; seq: number; leaseId: string; leaseKey: string; leaseKeyId: string; deviceName: string; tier: "native" | "browser"; madeAt: number; authTime: number; bytes: Uint8Array }>;

/** Why a line was refused: a reason this page names, or the core's own reason code. */
export class NotSubmittable extends Error {
  constructor(readonly code: string) { super(code); }
}
const refuseEntry = (code: string): never => { throw new NotSubmittable(code); };
const entryCode = (e: unknown) => (e instanceof NotSubmittable ? e.code : e && typeof e === "object" && typeof (e as any).code === "string" && /^[a-z_]{1,40}$/.test((e as any).code) ? (e as any).code : "bad_form");

/** The entry's bytes from a pasted line (surrounding white space ignored), or a refusal (bad_line). */
export function readLine(line: string): Uint8Array {
  if (typeof line !== "string" || line.length > LINE_MAX) refuseEntry("bad_line");
  const t = line.trim();
  if (!t.startsWith(LINE_PREFIX)) refuseEntry("bad_line");
  const b = t.slice(LINE_PREFIX.length);
  if (!b || /\s/.test(b)) refuseEntry("bad_line");
  try { return fleetCore().unb64(b); } catch { return refuseEntry("bad_line"); }
}

/**
 * What a line's entry is, verified for this page's audience and the person's fleet (`mine`: the fleet and its verified,
 * pinned chain, or null when the person has none). A genesis needs no fleet yet; a lease key must extend `mine` by one
 * entry, signed by a native device. Its age is checked as the service will, both ways: the entry was made (at_ms)
 * within ENTRY_SKEW_MS of `now` (entry_time; the service's writers.ts ENTRY_SKEW_MS, refused there as bad_form), and
 * its sign-in (auth_time_ms) is at most `freshMs` old (stale_auth): how long the session's own sign-in counts, 15 minutes to
 * 72 hours, or 0 when that was ended (GET /api/fleet/v1/session's fresh_ms). `now` is this page's clock.
 * `latest` (default `now`) is the latest the service's clock can be, from a slow session read: an entry made just before
 * it isn't refused as ahead of time, while its age is still judged on the lenient `now` (Codex r2).
 */
/** How far an entry's at_ms may be from the service's clock: the service's writers.ts ENTRY_SKEW_MS (5 minutes). */
export const ENTRY_SKEW_MS = 5 * 60_000;
/** How far ahead of the service's clock a sign-in time may be (its AUTH_SKEW_MS, 5 minutes). */
const AUTH_SKEW_MS = 5 * 60_000;

export async function checkEntry(bytes: Uint8Array, aud: string, mine: { ctx: FleetCtx; chain: Chain } | null, now: number, latest: number = now, freshMs: number = 15 * 60_000): Promise<Submittable> {
  const core = fleetCore();
  let env: any;
  try { env = core.parseCanonical(bytes); } catch (e) { return refuseEntry(entryCode(e)); }
  // (the exact bytes the app signed: canonical, so what is shown is what is posted)
  if (!core.bytesEqual(core.enc(core.canonText(env)), bytes)) refuseEntry("bad_form");
  if (env?.type !== "sb.device-chain.v1" || (env?.body?.op !== "genesis" && env?.body?.op !== "lease-key")) refuseEntry("not_submittable");
  const body = env.body;
  if (body.aud !== aud) refuseEntry("bad_audience");
  if (typeof body.at_ms !== "number" || now - body.at_ms > ENTRY_SKEW_MS || body.at_ms - Math.max(now, latest) > ENTRY_SKEW_MS) refuseEntry("entry_time");
  // (the core's own check knows only the default 15 minutes: the sign-in's age is judged here, once the core has found the
  //  entry well formed)
  const ctx = { aud, fleet: body.fleet, now };
  const judgeAge = () => { if (!(freshMs > 0 && now - body.auth_time_ms <= freshMs && body.auth_time_ms <= now + AUTH_SKEW_MS)) refuseEntry("stale_auth"); };
  if (body.op === "genesis") {
    if (mine) refuseEntry("has_fleet");
    let state: any;
    try { ({ state } = await core.applyChainEntry(null, bytes, ctx)); } catch (e) { return refuseEntry(entryCode(e)); }
    judgeAge();
    const fp = core.showFingerprint(await core.fleetFingerprint(body.fleet, bytes));
    return Object.freeze({
      op: "genesis", fleet: state.fleet, aud, deviceId: body.device.id, deviceName: body.device.name, tier: body.device.tier,
      deviceKey: await core.keyId("ed25519", core.unb64(body.device.key, 32)), recoveryId: await core.keyId("ed25519", core.unb64(body.recovery_key.key, 32)),
      fingerprint: fp, madeAt: body.at_ms, authTime: body.auth_time_ms, bytes,
    });
  }
  if (!mine) refuseEntry("no_fleet");
  if (body.fleet !== mine!.ctx.fleet) refuseEntry("another_fleet");
  let state: any;
  try { ({ state } = await core.applyChainEntry(mine!.chain, bytes, ctx)); } catch (e) { return refuseEntry(entryCode(e)); }
  judgeAge();
  const d = state.devices.get(env.signer.id);
  return Object.freeze({
    op: "lease-key", fleet: body.fleet, aud, seq: state.seq, leaseId: body.lease_key.id, leaseKey: body.lease_key.key,
    leaseKeyId: await core.keyId("ed25519", core.unb64(body.lease_key.key, 32)), deviceName: d.name, tier: d.tier, madeAt: body.at_ms, authTime: body.auth_time_ms, bytes,
  });
}

// Opening a paired host from the fleet pages (Dec 12 GPU path): where the browser dials it. A host publishes its ways in
// as a signed sb.host-candidates.v1 list (sagebrush-agent candidates-publish.mjs; the fleet service holds the newest,
// GET /api/fleet/v1/hosts/<id>/candidates). The service is never trusted for it: the list is verified here against the
// host's certificate as this page verified it from its own pinned chain (core openHostCandidates: signed by that host's
// certified key, the certificate the list names, not revoked, inside its window), and only its browser wss ways in are
// used (core usableCandidates). The channel's path on the host's listener is BROWSER_PATH (listener.mjs).
/** The host listener's browser path (sagebrush-agent lib/fleet/host/listener.mjs BROWSER_PATH). */
export const BROWSER_PATH = "/fleet/v1/channel";

/**
 * The channel URLs for a host, best first: each verified browser way in of its signed list, with the listener's path.
 * Empty when the host is revoked or the list names no browser way in. Throws the core's refusal when the list doesn't
 * verify (another host's, an old certificate's, expired, malformed): a list that fails is never partly used.
 */
export async function verifiedWayIns(bytes: Uint8Array, ctx: FleetCtx, cert: HostCert, revoked: boolean, now: number): Promise<string[]> {
  if (revoked) return [];
  const core = fleetCore();
  const list = await core.openHostCandidates(bytes, { aud: ctx.aud, fleet: ctx.fleet, cert, hostRevoked: () => revoked, now, current: null });
  return core.usableCandidates(list, { role: "browser" }).map((c: { addr: string }) => c.addr.replace(/\/+$/, "") + BROWSER_PATH);
}

/** A live binding of this page's site key, as the page's own verified chain holds it (fleet-site-key.ts). */
export type SiteBinding = Readonly<{ id: string; device: string; at_ms: number; not_after_ms: number; request: string }>;

/**
 * The binding the verified `chain` holds for the site key `publicRaw` (its channel-sign key), live at `now`: not ended,
 * its root device in the chain and not removed, now inside [at_ms, not_after_ms). The newest such, or null. When
 * `request` is given (a 'done' just answered this page's own request), only a binding made for that request counts.
 * Nothing here comes from the signer page's message: only the chain, verified from this device's pin.
 */
export function bindingFor(chain: Chain, publicRaw: Uint8Array, now: number, request?: string): SiteBinding | null {
  const c = chain as unknown as { bindings: Map<string, any>; devices: Map<string, { removed: number | null }> };
  let best: (SiteBinding & { seq: number }) | null = null;
  for (const [id, b] of c.bindings) {
    if (b.seq_ended !== null) continue;
    const root = c.devices.get(b.device);
    if (!root || root.removed !== null) continue;
    if (!(now >= b.at_ms && now < b.not_after_ms)) continue;
    if (request !== undefined && b.request !== request) continue;
    const k = (b.bound as { purpose: string; raw: Uint8Array }[]).find((x) => x.purpose === "channel-sign");
    if (!k || k.raw.length !== publicRaw.length || k.raw.some((x, i) => x !== publicRaw[i])) continue;
    if (!best || b.seq_added > best.seq) best = { id, device: b.device, at_ms: b.at_ms, not_after_ms: b.not_after_ms, request: b.request, seq: b.seq_added };
  }
  if (!best) return null;
  const { seq: _seq, ...out } = best;
  return Object.freeze(out);
}
