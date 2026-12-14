// The Worker that web/cloud/fleet/test-fleet.mjs runs in Miniflare: the fleet routes on any host. A request may carry
// x-test-before-issue: the name of one change below, made after the handler's checks and immediately before the lease
// batch, so a test can move state between the handler's own reads and the batch's re-reads ("stall-<ms>" waits that
// long instead); x-test-issue-deadline: <ms> shortens the issue deadline; x-test-stall-chain: <ms> waits that long before
// the handler's chain read (a stall well before the batch). The person's routes take
// their session from x-test-account / x-test-session, and its re-authentication time from x-test-reauth-ms (ms, or
// "null"; absent is null) (the deployed mount resolves the real one). x-test-signer: 1 gives the person's routes the
// signer's deps (person.ts PersonDeps.signedWrites), as the site's SignerGate does through shareSession; without it they are
// the public path's, where the signed writes are signer_required. (Only this test entry reads it: deployed, the deps come
// from the context SignerGate alone makes, web/cloud/keys/signer-gate.ts, whose own rows are test-fleet-signer.mjs's.)
import { handleFleet, type FleetEnv } from "./server.ts";
import type { D1 } from "./store.ts";

const CHANGES: Record<string, (db: D1) => Promise<unknown>> = {
  "host-fleet": (db) => db.prepare("UPDATE fleet_hosts SET fleet = 'aaaaaaaaaaaaaaaaaaaaaaaaaa'").run(),
  "host-revoked": (db) => db.prepare("UPDATE fleet_hosts SET revoked = 1").run(),
  "host-repaired": (db) => db.prepare("UPDATE fleet_hosts SET fingerprint = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'").run(),
  "agent-gone": (db) => db.prepare("DELETE FROM fleet_agents").run(),
  "agent-moved": (db) => db.prepare("UPDATE fleet_agents SET host = 'bbbbbbbbbbbbbbbbbbbbbbbbbe'").run(),
};

export default {
  async fetch(req: Request, env: FleetEnv) {
    const name = req.headers.get("x-test-before-issue");
    const stall = name?.match(/^stall-([0-9]{1,6})$/);
    const change = stall ? () => new Promise((res) => setTimeout(res, Number(stall[1]))) : name ? CHANGES[name] : undefined;
    const deadline = r(req, "x-test-issue-deadline");
    const stallChain = r(req, "x-test-stall-chain");
    if (name && !change) return new Response("no such change", { status: 400 });
    // (the person's session, as the mounting Worker would resolve it: x-test-account names the account; x-test-session
    // may say "none", "unavailable" or "throw" instead)
    const person = {
      signedWrites: req.headers.get("x-test-signer") === "1",
      session: async (r: Request) => {
        const kind = r.headers.get("x-test-session");
        if (kind === "throw") throw new Error("the session store failed");
        if (kind === "unavailable") return { kind: "unavailable" as const };
        const account = r.headers.get("x-test-account");
        const rm = r.headers.get("x-test-reauth-ms");
        const reauthMs = rm === null || rm === "null" ? null : Number(rm);
        // (x-test-identity: "<issuer> <subject>", the session's own sign-in, as share's identities row would give it)
        const idh = r.headers.get("x-test-identity"), sp = idh?.indexOf(" ") ?? -1;
        const identity = async () => (idh && sp > 0 ? { issuer: idh.slice(0, sp), subject: idh.slice(sp + 1) } : null);
        // (x-test-fresh-until: the session's grant end (sessions.fresh_until); absent, the default grant, 15 minutes from
        //  reauth_ms, as every session before fresh-auth 1a had; "null", none)
        const fu = r.headers.get("x-test-fresh-until");
        const freshUntil = fu === "null" ? null : fu !== null ? Number(fu) : reauthMs === null ? null : reauthMs + 15 * 60_000;
        return kind === "none" || !account ? { kind: "none" as const } : { kind: "ok" as const, account, reauthMs, freshUntil, identity };
      },
    };
    // (the pairing routes' seams: x-test-now moves the Worker's clock; x-test-pairing-total lowers the live total;
    // x-test-pairing names a holder that dies after its claim or after pairing, or waits before claiming)
    const clock = r(req, "x-test-now"), total = r(req, "x-test-pairing-total"), seam = req.headers.get("x-test-pairing");
    // (x-test-advance-before-claim: <ms> moves this request's clock forward between an approve's checks and its claim)
    const advance = r(req, "x-test-advance-before-claim");
    let at = clock;
    const die = () => { throw new Error("the holder died (test seam)"); };
    // (x-test-attest-key: "<kid> <raw 32-byte key, base64url>", pinned in place of attest-keys.ts's)
    const akh = req.headers.get("x-test-attest-key"), ak = akh?.split(" ");
    const pairing = {
      ...(ak?.length === 2 ? { attestKeys: { [ak[0]!]: Uint8Array.from(atob(ak[1]!.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (ak[1]!.length % 4)) % 4)), (c) => c.charCodeAt(0)) } } : {}),
      ...(clock !== null ? { now: () => at! } : {}),
      ...(total !== null ? { liveTotal: total } : {}),
      ...(seam === "die-after-claim" ? { afterClaim: async () => die() } : {}),
      ...(seam === "die-after-pair" ? { afterPair: async () => die() } : {}),
      ...(seam?.startsWith("wait-before-claim:") ? { beforeClaim: () => new Promise<void>((res) => setTimeout(res, Number(seam.slice(18)))) } : {}),
      ...(advance !== null && clock !== null ? { beforeClaim: async () => { at = clock + advance; } } : {}),
      ...(seam?.startsWith("wait-after-claim:") ? { afterClaim: () => new Promise<void>((res) => setTimeout(res, Number(seam.slice(17)))) } : {}),
    };
    // (x-test-sweep: fail makes the liveness sweep's store fail; stall-<ms> makes it wait that long first)
    const sweep = req.headers.get("x-test-sweep"), sweepStall = sweep?.match(/^stall-([0-9]{1,6})$/);
    const beforeSweep = sweep === "fail" ? async () => { throw new Error("the store failed (test seam)"); }
      : sweepStall ? () => new Promise<void>((res) => setTimeout(res, Number(sweepStall[1]))) : undefined;
    return (await handleFleet(req, env, { ...(beforeSweep ? { beforeSweep } : {}), ...(change ? { beforeIssue: async (db) => { await change(db); } } : {}), ...(deadline !== null ? { issueDeadlineMs: deadline } : {}), ...(stallChain !== null ? { beforeChain: () => new Promise<void>((res) => setTimeout(res, stallChain)) } : {}), pairing }, person)) ?? new Response("not the fleet API", { status: 404 });
  },
};

/** A header's safe integer, or null. */
function r(req: Request, name: string): number | null {
  const v = req.headers.get(name);
  return v !== null && /^[0-9]{1,16}$/.test(v) ? Number(v) : null;
}
