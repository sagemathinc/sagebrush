// ci: none (the helper test-cloud-device and test-cloud-feed import)
// An account's key chain for tests, made with the E2E core as its devices make it: genesis, a device added, one removed.
import { createHash } from "node:crypto";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as b64u, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
export { b64u };
const text = (b) => new TextDecoder().decode(b);
export const hashOf = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
export const e2eIdOf = (id) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(id).slice(0, 32), "hex")));

/** The chain of E2E account `account`: `post` sends an append's JSON and gives {status}; `ok` is the test's check. */
export async function chainOf(account, post, ok) {
  const ctx = { aud: "https://dev.sagebrush.space", account };
  const secrets = new Map();
  const device = async (name) => {
    const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem();
    return { id, sign, kem, rec: { id, name, kind: "browser", sign: b64u(sign.raw), kem: b64u(kem.publicRaw) }, signer: E.deviceSigner(id, sign) };
  };
  const epoch = async (state) => {
    const n = state ? state.epoch.n + 1 : 0, S = E.newEpochSecret();
    const ring = n ? await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation: state.generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: secrets.get(n - 1) }) : null;
    return { n, S, ring, epoch: { n, suite: 1, commit: await E.epochCommit(S, ctx.account, n), keyring: ring ? { hash: ring.hash } : null } };
  };
  let state = null;
  let rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
  const append = async (entry, by, who, S, n, ring = null, more = {}) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers = [];
    for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient: r, n, S })));
    const r = await post({ entry: text(entry), keyring: ring ? b64u(ring.bytes) : null, wrappers, ...more });
    ok(r.status === 201, `chain append: ${r.status} ${JSON.stringify(r)}`);
    secrets.set(n, S);
    state = next;
  };
  const toRecovery = { kind: "recovery", id: ctx.account };
  const genesis = async (d) => {
    const ep = await epoch(null);
    await append(await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64u(rk.sign.raw), kem: b64u(rk.kem.publicRaw) }, epoch: ep.epoch }), d.sign, { recovery: rk.sign }), d, [{ kind: "device", id: d.id }, toRecovery], ep.S, 0);
  };
  const add = async (by, d) => {
    const draft = E.nextBody(state, ctx, "add", { device: d.rec, pop: null }), pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, d.kem.publicRaw, pre), mac = await E.respond(hpke, d.kem, ch.enc, pre);
    await append(await E.sealEntry(by.signer, { ...draft, pop: { enc: b64u(ch.enc), mac: b64u(mac) } }, by.sign, { device: d.sign }), by, [{ kind: "device", id: d.id }], secrets.get(state.epoch.n), state.epoch.n);
  };
  /** …which says that it brings no volume's key. */
  const remove = async (by, d) => {
    const ep = await epoch(state);
    await append(await E.sealEntry(by.signer, E.nextBody(state, ctx, "remove", { remove: d.id, epoch: ep.epoch }), by.sign), by, [{ kind: "device", id: by.id }, toRecovery], ep.S, ep.n, ep.ring, { volume_keys: [] });
  };
  /** Device `d` comes in by the recovery code, which is replaced. */
  const recover = async (d) => {
    const next = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud), ep = await epoch(state);
    const body = E.nextBody(state, ctx, "recover", { device: d.rec, recovery: { sign: b64u(next.sign.raw), kem: b64u(next.kem.publicRaw) }, epoch: ep.epoch });
    const others = [...state.devices.values()].filter((x) => x.removed === null).map((x) => ({ kind: "device", id: x.id }));
    await append(await E.sealEntry(E.recoverySigner(ctx.account, rk.sign), body, rk.sign, { device: d.sign, recovery: next.sign }), d, [...others, { kind: "device", id: d.id }, toRecovery], ep.S, ep.n, ep.ring);
    rk = next;
  };
  /** a new epoch with nobody removed, for the devices of `who` */
  const turn = async (by, who = [by]) => {
    const ep = await epoch(state);
    await append(await E.sealEntry(by.signer, E.nextBody(state, ctx, "epoch", { epoch: ep.epoch }), by.sign), by, [...who.map((d) => ({ kind: "device", id: d.id })), toRecovery], ep.S, ep.n, ep.ring);
  };
  return { ctx, device, genesis, add, remove, turn, recover, state: () => state };
}
