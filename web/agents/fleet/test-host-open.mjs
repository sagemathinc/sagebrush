// ci: web-runner order=603 runner=bun
// Where the fleet pages dial a paired host (fleet-verify.ts verifiedWayIns, Dec 12 GPU path): the host's signed candidates list verified
// against its certificate as the page verified it from its own chain, and only its browser ways in used, each with the
// host listener's browser path. A list that doesn't verify is never partly used.
//   bun web/agents/fleet/test-host-open.mjs
import { fleetCore } from "../../workspace/fleet/install.ts";
import { BROWSER_PATH, bindingFor, verifiedWayIns } from "../../workspace/fleet-verify.ts";

const core = fleetCore();
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const AUD = "https://dev.sagebrush.space";
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++));
const refusal = async (p) => { try { await p; return "no refusal"; } catch (e) { return e?.code ?? String(e?.message ?? e); } };

// ---- a fleet (genesis), and hosts certified by its device, as the page holds them after verifying
const fleet = core.newId(), N = await key(), nId = core.newId(), R = await key();
const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
const genesis = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: 1, auth_time_ms: 1,
  device: { id: nId, alg: "ed25519", key: core.b64(N.raw), name: "browser", tier: "browser" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, N);
const chain = (await core.applyChainEntry(null, genesis, { aud: AUD, fleet })).state;
async function hostOf() {
  const id = core.newId(), H = await key(), encKey = await core.deriveKeyPair(core.random(32));
  const fp = core.b64(await core.hostFingerprint(id, H.raw, encKey.raw));
  const bytes = await core.seal("sb.host-cert.v1", sN, { fleet, aud: AUD, chain_seq: 0, host: id, sign_key: core.b64(H.raw), enc_key: core.b64(encKey.raw), fingerprint: fp, name: "pod", at_ms: 1 }, N);
  const cert = await core.verifyHostCert(bytes, { aud: AUD, fleet, chain });
  return { host: id, H, cert, signer: { kind: "host", id, alg: "ed25519", key: H.key } };
}
const pod = { audience: "browser", kind: "url", addr: "wss://abc123-7780.proxy.runpod.net", proto: "wss" };
const tunnel = { audience: "browser", kind: "tunnel", addr: "wss://h1.agents.sagebrush.dev", proto: "wss" };
const listOf = (h, { browser = [pod], signer = h.signer, k = h.H, cert = h.cert.hash, at_ms = Date.now() - 1_000, not_after_ms = Date.now() + 3_600_000 } = {}) =>
  core.sealHostCandidates({ fleet, aud: AUD, host: h.host, cert, rev: 1, at_ms, not_after_ms }, browser, [], signer, k);
const ctx = { aud: AUD, fleet };
const now = () => Date.now();

const a = await hostOf(), b = await hostOf();
ok(BROWSER_PATH === "/fleet/v1/channel", "H-0: the listener's browser path is sagebrush-agent's BROWSER_PATH");
const urls = await verifiedWayIns(await listOf(a, { browser: [pod, tunnel] }), ctx, a.cert, false, now());
ok(JSON.stringify(urls) === JSON.stringify(["wss://abc123-7780.proxy.runpod.net/fleet/v1/channel", "wss://h1.agents.sagebrush.dev/fleet/v1/channel"]), "H-1: a host's verified list gives its browser ways in, in order, each with the listener's path (the RunPod proxy URL first)", urls);
ok(JSON.stringify(await verifiedWayIns(await listOf(a), ctx, a.cert, true, now())) === "[]", "H-2: a revoked host: no way in, whatever its list says");
ok(JSON.stringify(await verifiedWayIns(await listOf(a, { browser: [] }), ctx, a.cert, false, now())) === "[]", "H-3: a list with no browser way in: none (the page says the host can't be reached from a browser)");
ok((await refusal(verifiedWayIns(await listOf(a, { signer: b.signer, k: b.H }), ctx, a.cert, false, now()))) === "bad_signature", "H-4: a list for this host signed by another host's key: refused, nothing used (bad_signature)");
ok((await refusal(verifiedWayIns(await listOf(b), ctx, a.cert, false, now()))) === "bad_signature", "H-4: another host's own list given for this host: refused (bad_signature)");
ok((await refusal(verifiedWayIns(await listOf(a, { cert: b.cert.hash }), ctx, a.cert, false, now()))) === "not_granted", "H-5: a list naming a certificate other than this host's current one: refused (not_granted)");
ok((await refusal(verifiedWayIns(await listOf(a, { at_ms: Date.now() - 7_200_000, not_after_ms: Date.now() - 3_600_000 }), ctx, a.cert, false, now()))) === "grant_expired", "H-6: an expired list: refused (grant_expired)");
ok((await refusal(verifiedWayIns(await listOf(a), { aud: "https://sagebrush.space", fleet }, a.cert, false, now()))) === "bad_audience", "H-7: a list read under another audience (PROD for a DEV fleet): refused (bad_audience)");

// ---- this page's site key's binding, read only from the verified chain (fleet-verify.ts bindingFor)
{
  const T = 1_800_000_000_000, DAY = 86_400_000;
  let reqN = 1, c = chain;
  const bind = async (raw, { at = T - 1000, end = T + 7 * DAY, purpose = "channel-sign", supersedes } = {}) => {
    const binding = core.newId(), request = core.b64(new Uint8Array(32).fill(reqN++));
    const e = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: c.seq + 1, prev: c.head, op: "bind", at_ms: at, auth_time_ms: at, binding, device: nId,
      bound: [{ purpose, alg: purpose === "channel-sign" ? "ed25519" : "x25519", key: core.b64(raw) }], not_after_ms: end, request, ...(supersedes ? { supersedes } : {}) }, N);
    c = (await core.applyChainEntry(c, e, { aud: AUD, fleet })).state;
    return { binding, request };
  };
  const S = await key(), other = await key();
  ok(bindingFor(c, S.raw, T) === null, "B-1: no binding in the chain: null");
  const b1 = await bind(S.raw);
  const got = bindingFor(c, S.raw, T);
  ok(got && got.id === b1.binding && got.device === nId && got.at_ms === T - 1000 && got.not_after_ms === T + 7 * DAY && got.request === b1.request, "B-2: the live binding of this key, from the chain: its id, root device, window and request", got);
  ok(bindingFor(c, other.raw, T) === null, "B-3: another key's binding isn't this key's");
  ok(bindingFor(c, S.raw, T - 1001) === null && bindingFor(c, S.raw, T + 7 * DAY) === null && bindingFor(c, S.raw, T + 7 * DAY - 1)?.id === b1.binding, "B-4: only inside [at_ms, not_after_ms)");
  ok(bindingFor(c, S.raw, T, b1.request)?.id === b1.binding && bindingFor(c, S.raw, T, core.b64(new Uint8Array(32).fill(99))) === null, "B-5: with a request, only the binding made for it");
  const b2 = await bind(S.raw, { supersedes: b1.binding, at: T, end: T + 2 * DAY });
  ok(bindingFor(c, S.raw, T)?.id === b2.binding, "B-6: a renewal supersedes: the newest live binding, the old one ended");
  const e = await core.seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: c.seq + 1, prev: c.head, op: "unbind", at_ms: T, auth_time_ms: T, binding: b2.binding }, N);
  try { c = (await core.applyChainEntry(c, e, { aud: AUD, fleet })).state; ok(bindingFor(c, S.raw, T) === null, "B-7: unbound: null"); }
  catch (err) { ok(false, "B-7: an unbind entry applies", err?.message); }
}
console.log(failures ? `${failures} FAILED` : `${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
