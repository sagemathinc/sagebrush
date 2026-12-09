// One host's channel, for the notebook page's "Runs on: <host>" (Dec 12 GPU path, row 8). Everything the channel names
// comes from this page's own verification, never from the service's word or a URL:
// - the fleet's chain, synced and verified from this browser's pin (fleet-verify.ts syncChain);
// - the host's certificate in that chain (its enc_key is the Noise key the channel authenticates the host by), and no
//   verified revocation, and not gone by the service's word either;
// - the host's signed candidates list, verified against that certificate: its browser ways in (verifiedWayIns);
// - host_gen: the generation of the grant the host acknowledged, from its signed acknowledgement (verifyGrantAck);
// - the signer: this page's site key (fleet-site-key.ts), and its binding as the verified chain holds it (bindingFor).
//   With no live binding the page asks the person to Allow this browser (the signer origin's #bind page) first.
import { bindingFor, hostFingerprintShown, readChainPage, syncChain, PinMoved, verifiedWayIns, verifyGrantAck, verifyHostCert, verifyHostRevocation, type Chain, type FleetCtx, type HostCert } from "../../workspace/fleet-verify";
import { requestBind, siteKey, siteSigner } from "../../workspace/fleet-site-key";
import { serviceSource, type Source } from "./client";
import type { HostChannel } from "../../workspace/fleet-channel";
import { mountHostFiles, type HostFilesView } from "./host-files";
import { mountHostTerminal } from "../../notebook/remote-terminal-view";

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
export async function fleetAndBinding(src: Source = serviceSource(readChainPage), now = Date.now(), keyOf: (fleet: string) => Promise<Uint8Array> = siteKey) {
  const f = await src.fleet();
  if (!f) throw new HostOpenError("no_fleet");
  const ctx: FleetCtx = { aud: f.aud, fleet: f.fleet };
  const chain = await chainOf(src, ctx);
  const binding = bindingFor(chain, await keyOf(f.fleet), now);
  return { ctx, chain, binding };
}

/** A host reference from an address: its id, or its fingerprint as the card shows it (5 groups of 4, any case). */
export const isHostRef = (ref: string) => /^[a-z2-7]{25}[aeimquy4]$/.test(ref) || /^[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){4}$/.test(ref);
const norm = (fp: string) => fp.toLowerCase();

/** Host `ref` (an id, or the card's fingerprint) among the fleet's hosts whose certificate verifies: the newest such. */
async function resolve(ref: string, src: Source, now: number, keyOf?: (fleet: string) => Promise<Uint8Array>) {
  if (!isHostRef(ref)) throw new HostOpenError("no_host");
  const fb = await fleetAndBinding(src, now, keyOf);
  let found: { row: Awaited<ReturnType<Source["hosts"]>>[number]; cert: HostCert; id: string; name: string } | null = null;
  for (const row of await src.hosts()) {
    if (row.host !== ref && ref.includes("-") === false) continue;
    let cert: HostCert;
    try { cert = await verifyHostCert(fb.ctx, fb.chain, row.cert); } catch { continue; }
    const body = cert.body as { host: string; name: string; at_ms: number };
    if (body.host !== row.host) continue;
    if (ref.includes("-") && norm(await hostFingerprintShown(cert)) !== norm(ref)) continue;
    if (!found || body.at_ms > (found.cert.body as { at_ms: number }).at_ms) found = { row, cert, id: row.host, name: String(body.name ?? "") };
  }
  if (!found) throw new HostOpenError("no_host");
  return { ...fb, ...found };
}

/** What the notebook page shows before connecting: the machine's verified name, its fleet, and whether this browser is
 *  allowed (a live binding in the verified chain). */
export async function hostInfo(ref: string, src: Source = serviceSource(readChainPage)) {
  const r = await resolve(ref, src, Date.now());
  return { id: r.id, name: r.name, fleet: r.ctx.fleet, allowed: r.binding !== null };
}

/**
 * Allow this browser (call it from the click itself: the keys page's popup opens before anything is awaited). Resolves
 * "allowed" only once the fleet's chain, read again and verified, holds a binding of this browser's key made for this
 * very request; else the refusal's code.
 */
export async function allowThisBrowser(fleet: string, src: Source = serviceSource(readChainPage)): Promise<string> {
  const a = await requestBind(fleet);
  if ("refused" in a) return a.refused;
  const { ctx, chain } = await fleetAndBinding(src, Date.now());
  if (ctx.fleet !== fleet) return "another_fleet";
  return bindingFor(chain, await siteKey(fleet), Date.now(), a.request) ? "allowed" : "not_seen";
}

/** The channel to host `ref` (its id, or the card's fingerprint), every field verified here (see the head of this file). */
export async function hostChannelFor(ref: string, src: Source = serviceSource(readChainPage), keyOf?: (fleet: string) => Promise<Uint8Array>): Promise<HostChannel> {
  const now = Date.now();
  const { ctx, chain, binding, row, cert, id } = await resolve(ref, src, now, keyOf);
  if (row.revocation) { await verifyHostRevocation(ctx, chain, id, row.revocation); throw new HostOpenError("revoked"); }
  // (gone by the service's own word, as the hosts page greys it: revoked, revoked itself at stop, or expired after 24 h
  //  silent. The service can only take a host away this way, never vouch for one)
  if (row.revoked || row.stopped_ms !== null || row.expired_ms !== null) throw new HostOpenError("revoked");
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

/** The host's files in `el` (host-files.ts, the notebook page's Files on that machine): each open is a files stream on a
 *  channel verified as for the kernel. */
export function mountFilesFor(el: HTMLElement, ref: string): HostFilesView {
  return mountHostFiles(el, async () => {
    const h = await hostChannelFor(ref);
    const { openHostFiles } = await import("../../workspace/fleet-channel");
    return openHostFiles(h);
  });
}

/** A terminal on host `ref` in `el` (remote-terminal-view.ts mountHostTerminal): its channel verified as for the kernel. */
export function mountTerminalFor(el: HTMLElement, ref: string) {
  return mountHostTerminal(el, async () => {
    const h = await hostChannelFor(ref);
    const { openHostTerminal } = await import("../../workspace/fleet-channel");
    return openHostTerminal(h);
  });
}
