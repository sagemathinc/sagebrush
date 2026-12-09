// One host's channel, for the notebook page's "Runs on: <host>" (Dec 12 GPU path, row 8). Everything the channel names
// comes from this page's own verification, never from the service's word or a URL:
// - the fleet's chain, synced and verified from this browser's pin (fleet-verify.ts syncChain);
// - the host's certificate in that chain (its enc_key is the Noise key the channel authenticates the host by), and no
//   verified revocation, and not gone by the service's word either;
// - the host's signed candidates list, verified against that certificate: its browser ways in (verifiedWayIns);
// - host_gen: the generation of the grant the host acknowledged, from its signed acknowledgement (verifyGrantAck);
// - the signer: this page's site key (fleet-site-key.ts), and its binding as the verified chain holds it (bindingFor).
//   With no live binding the page asks the person to Allow this browser (the signer origin's #bind page) first.
import { bindingFor, readChainPage, syncChain, PinMoved, verifiedWayIns, verifyGrantAck, verifyHostCert, verifyHostRevocation, type Chain, type FleetCtx } from "../../workspace/fleet-verify";
import { siteKey, siteSigner } from "../../workspace/fleet-site-key";
import { serviceSource, type Source } from "./client";
import type { HostChannel } from "../../workspace/fleet-channel";

/** Why a host can't be opened: a code the page words. */
export class HostOpenError extends Error {
  constructor(readonly code: "no_fleet" | "no_host" | "revoked" | "no_way_in" | "not_allowed" | "no_grant") { super(code); }
}

async function chainOf(src: Source, ctx: FleetCtx): Promise<Chain> {
  for (let i = 0; ; i++) {
    try { return await syncChain(ctx, await src.chain()); } catch (e) { if (e instanceof PinMoved && i === 0) continue; throw e; }
  }
}

/** The verified fleet and chain, and this page's live binding (null when the browser isn't allowed yet). */
export async function fleetAndBinding(src: Source = serviceSource(readChainPage), now = Date.now()) {
  const f = await src.fleet();
  if (!f) throw new HostOpenError("no_fleet");
  const ctx: FleetCtx = { aud: f.aud, fleet: f.fleet };
  const chain = await chainOf(src, ctx);
  const binding = bindingFor(chain, await siteKey(f.fleet), now);
  return { ctx, chain, binding };
}

/** The channel to host `id`, every field verified here (see the head of this file). */
export async function hostChannelFor(id: string, src: Source = serviceSource(readChainPage)): Promise<HostChannel> {
  const now = Date.now();
  const { ctx, chain, binding } = await fleetAndBinding(src, now);
  const row = (await src.hosts()).find((h) => h.host === id);
  if (!row) throw new HostOpenError("no_host");
  const cert = await verifyHostCert(ctx, chain, row.cert);
  if ((cert.body as { host: string }).host !== id) throw new HostOpenError("no_host");
  if (row.revocation) { await verifyHostRevocation(ctx, chain, id, row.revocation); throw new HostOpenError("revoked"); }
  if (row.revoked) throw new HostOpenError("revoked");
  const list = await src.candidates(id);
  if (!list) throw new HostOpenError("no_way_in");
  const urls = await verifiedWayIns(list, ctx, cert, false, now);
  if (!urls.length) throw new HostOpenError("no_way_in");
  if (!row.ack || row.grant_gen === null) throw new HostOpenError("no_grant");
  const gen = ((await verifyGrantAck(ctx, cert, row.ack, row.grant_gen)) as { gen: number }).gen;
  if (!binding) throw new HostOpenError("not_allowed");
  const signer = await siteSigner(ctx.fleet);
  return {
    url: urls[0], aud: ctx.aud, fleet: ctx.fleet, host: id, hostKey: (cert.body as { enc_key: string }).enc_key, host_gen: gen,
    chain_seq: (chain as unknown as { seq: number }).seq, device: { id: binding.device, signer },
    binding: { id: binding.id, at_ms: binding.at_ms, not_after_ms: binding.not_after_ms },
  };
}

/** A python kernel on host `id`, as hostStarter's openKernelSocket wants it: a WebSocket-shaped text socket. */
export async function openHostKernelSocket(id: string): Promise<unknown> {
  const h = await hostChannelFor(id);
  const { openHostKernel } = await import("../../workspace/fleet-channel");
  return (await openHostKernel(h, "python")).socket;
}
