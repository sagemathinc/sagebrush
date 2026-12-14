// The browser half of test-host-session.mjs: host-session.ts and fleet-site-key.ts as the page loads them, the fleet
// core to build fixtures with, and a fake service Source over them.
import { fleetCore } from "../../workspace/fleet/install";
import * as hs from "./host-session";
import * as sk from "../../workspace/fleet-site-key";
import { hostFingerprintShown } from "../../workspace/fleet-verify";

const core = fleetCore();
const AUD = "https://dev.sagebrush.space";
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++));

/** A fleet whose device bound `siteRaw` (when given), and one host with a candidates list and an ack of grant gen 3. */
async function rig(siteRaw: Uint8Array | null, row: Record<string, unknown> = {}, fleetId?: string) {
  const fleet = fleetId ?? core.newId(), N = await key(), nId = core.newId(), R = await key(), now = Date.now();
  const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
  const entries: Uint8Array[] = [await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: 1, auth_time_ms: 1,
    device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "keys", tier: "browser" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N)];
  let chain = (await core.applyChainEntry(null, entries[0], { aud: AUD, fleet })).state;
  if (siteRaw) {
    const e = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 1, prev: chain.head, op: "bind", at_ms: now - 1000, auth_time_ms: now - 1000, binding: core.newId(), device: nId,
      bound: [{ purpose: "channel-sign", alg: "ed25519", key: core.b64(siteRaw) }], not_after_ms: now + 86_400_000, request: core.b64(core.random(32)) }, N);
    chain = (await core.applyChainEntry(chain, e, { aud: AUD, fleet })).state;
    entries.push(e);
  }
  const host = core.newId(), H = await key(), enc = await core.deriveKeyPair(core.random(32));
  const fp = core.b64(await core.hostFingerprint(host, H.raw, enc.raw));
  const certBytes = await core.seal("sb.host-cert.v1", sN, { fleet, aud: AUD, chain_seq: chain.seq, host, sign_key: core.b64(H.raw), enc_key: core.b64(enc.raw), fingerprint: fp, name: "pod-one", at_ms: now }, N);
  const cert = await core.verifyHostCert(certBytes, { aud: AUD, fleet, chain });
  const hostSigner = { kind: "host", id: host, alg: "ed25519", key: H.key };
  const list = await core.sealHostCandidates({ fleet, aud: AUD, host, cert: cert.hash, rev: 1, at_ms: now - 1000, not_after_ms: now + 3_600_000 },
    [{ audience: "browser", kind: "url", addr: "wss://pod-7780.proxy.runpod.net", proto: "wss" }], [], hostSigner, H);
  const ack = await core.seal("sb.grant-ack.v1", hostSigner, { fleet, aud: AUD, host, gen: 3, at_ms: now, narrowed: false, restarted: [] }, H);
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  const hostRow = { host, cert: text(certBytes), revocation: null, grant_gen: 3, ack: text(ack), revoked: false, stopped_ms: null, expired_ms: null, ...row };
  const src = {
    kind: "fixtures", fleet: async () => ({ fleet, aud: AUD }), chain: async () => entries.map(text), hosts: async () => [hostRow],
    candidates: async (h: string) => (h === host ? list : null), now: () => Date.now(),
  };
  return { fleet, host, src, encKey: core.b64(enc.raw), fp: await hostFingerprintShown(cert as never) };
}

/** A fleet id, this page's site key for it, and a rig binding that key. */
async function bound(row: Record<string, unknown> = {}) {
  const fleet = core.newId(), raw = await sk.siteKey(fleet);
  return { raw, ...(await rig(raw, row, fleet)) };
}
(window as any).t = { hs, sk, core, rig, bound };
(window as any).ready = true;
