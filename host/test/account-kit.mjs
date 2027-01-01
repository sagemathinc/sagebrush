// An account's key chain, as its browsers make it (web/workspace/e2e): begun, a browser added or removed, a new recovery code,
// used to add one, and begun anew by it. For the suites that show a host one.
import { randomBytes } from "node:crypto";
import { b32lower, b64u, signer } from "../src/relay/wire.ts";
import { b64 as fleetB64 } from "../../web/workspace/fleet/core/bytes.mjs";
import { keyFromSeed } from "../../web/workspace/fleet/core/ed25519.mjs";
import { e2eCore } from "../../web/workspace/e2e/core-ready.ts";
import { hpkeDouble } from "../../web/workspace/e2e/hpke-double.mjs";

export const id26 = () => `${b32lower(randomBytes(20)).slice(0, 25)}a`;
export async function account(id = id26(), aud = "https://sagebrush.space") {
  const E = e2eCore(), ctx = { aud, account: id }, text = (b) => new TextDecoder().decode(b);
  const dev = async (name) => { const seed = randomBytes(32), id = id26(), sign = await keyFromSeed(new Uint8Array(seed)), kem = await E.newKem(), s = signer(seed); return { name, id: b64u(s.pub), sign: s.sign, dev: { id, sign, kem, rec: { id, name, kind: "browser", sign: fleetB64(sign.raw), kem: fleetB64(kem.publicRaw) }, signer: E.deviceSigner(id, sign) } }; };
  const x = { ctx, dev, chain: [], secrets: new Map(), state: null };
  const put = async (bytes) => { x.state = (await E.applyChainEntry(x.state, bytes, ctx)).state; x.chain.push(text(bytes)); };
  const epoch = async (gen) => { const n = x.state ? x.state.epoch.n + 1 : 0, S = E.newEpochSecret(), commit = await E.epochCommit(S, ctx.account, n); let keyring = null; if (n) { const ring = await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation: gen ?? x.state.generation, suite: 1, prev: x.state.head, prev_ring: x.state.epoch.keyring?.hash ?? "" }, secret: x.secrets.get(n - 1) }); keyring = { hash: ring.hash }; x.ring = fleetB64(ring.bytes); } x.secrets.set(n, S); return { n, suite: 1, commit, keyring }; };
  x.start = async (d) => { const rec = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud); x.recovery = b64u(rec.sign.raw); x.code = rec; await put(await E.sealEntry(d.dev.signer, E.nextBody(null, ctx, "genesis", { device: d.dev.rec, recovery: { sign: fleetB64(rec.sign.raw), kem: fleetB64(rec.kem.publicRaw) }, epoch: await epoch() }), d.dev.sign, { recovery: rec.sign })); x.of = { site: ctx.aud, account: ctx.account, generation: x.state.generation }; };
  x.add = async (by, d) => { const draft = E.nextBody(x.state, ctx, "add", { device: d.dev.rec, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpkeDouble, d.dev.kem.publicRaw, pre), mac = await E.respond(hpkeDouble, d.dev.kem, ch.enc, pre); await put(await E.sealEntry(by.dev.signer, { ...draft, pop: { enc: fleetB64(ch.enc), mac: fleetB64(mac) } }, by.dev.sign, { device: d.dev.sign })); };
  x.newCode = async (by) => { const rec = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), draft = E.nextBody(x.state, ctx, "replace-recovery", { recovery: { sign: fleetB64(rec.sign.raw), kem: fleetB64(rec.kem.publicRaw) }, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpkeDouble, rec.kem.publicRaw, pre), mac = await E.respond(hpkeDouble, rec.kem, ch.enc, pre); await put(await E.sealEntry(by.dev.signer, { ...draft, pop: { enc: fleetB64(ch.enc), mac: fleetB64(mac) } }, by.dev.sign, { recovery: rec.sign })); x.recovery = b64u(rec.sign.raw); };
  x.remove = async (by, d) => put(await E.sealEntry(by.dev.signer, E.nextBody(x.state, ctx, "remove", { remove: d.dev.id, epoch: await epoch() }), by.dev.sign));
  /** The last entry as `by` gives it to a site, with the keys it brings: what POST …/e2e/chain takes (genesis, add, remove). */
  x.sent = async (by) => {
    const entry = x.chain.at(-1), body = JSON.parse(entry).body, n = x.state.epoch.n, now = [...x.state.devices.values()].filter((d) => d.removed === null), anew = body.op !== "add";
    const to = anew ? [...now.map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: ctx.account }] : [{ kind: "device", id: body.device.id }];
    const wrappers = [];
    for (const recipient of to) wrappers.push(text(await E.wrapEpoch({ hpke: hpkeDouble, state: x.state, ctx, sender: { id: by.dev.id, sign: by.dev.sign }, recipient, n, S: x.secrets.get(n) })));
    return { entry, keyring: anew && n ? x.ring : null, wrappers };
  };
  /** The recovery code used, as the page does it: it adds `d`, with a new code, and takes nobody off. */
  x.recover = async (d) => { const rec = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud); await put(await E.sealEntry(E.recoverySigner(ctx.account, x.code.sign), E.nextBody(x.state, ctx, "recover", { device: d.dev.rec, recovery: { sign: fleetB64(rec.sign.raw), kem: fleetB64(rec.kem.publicRaw) }, epoch: await epoch() }), x.code.sign, { device: d.dev.sign, recovery: rec.sign })); x.recovery = b64u(rec.sign.raw); x.code = rec; };
  /** Begun anew with the recovery code, by `d` alone: what went before is gone from the chain. */
  x.anew = async (d) => { const rec = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), generation = id26(); const bytes = await E.sealEntry(E.recoverySigner(ctx.account, x.code.sign), E.nextBody(x.state, ctx, "reset", { generation, device: d.dev.rec, recovery: { sign: fleetB64(rec.sign.raw), kem: fleetB64(rec.kem.publicRaw) }, epoch: await epoch(generation), min_suite: 1 }), x.code.sign, { device: d.dev.sign, recovery: rec.sign }); x.state = (await E.applyChainEntry(x.state, bytes, ctx)).state; x.chain = [text(bytes)]; x.of = { site: ctx.aud, account: ctx.account, generation }; };
  return x;
}
