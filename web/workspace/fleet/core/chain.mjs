// Fleet protocol (r2.3 §2, §1.7): the person's device chain, verified entry by entry. Pure: state in, state out.
//
// A chain state is what a verifier pins and persists: the fleet, the head (seq and hash), every device ever enrolled
// (its key, tier, and the seqs it was added and removed at), the recovery key, the service keys and the lease keys
// (r2.5 §1.7a) with the seq each came in at, the policy, and the device bindings (device-binding-and-browser-channel-d1.md
// §2): `bindings`, every binding ever made by id ({ device, account, bound, at_ms, not_after_ms, seq_added, seq_ended,
// supersedes, request }; seq_ended null while live), and `boundKeys`, every raw key ever bound (base64url) to
// { binding, purpose } (the latest binding to bind it). And `repos` (pod-e2e-backup.md K1): each machine's one live
// backup repo binding, by "<project>/<machine>", { repo_id, key_fp, seq }, so a host can tell "no repo yet" from "a
// repo control withheld". The unit of saved work is a student's machine in a project (William, Dec 2): two machines
// are two repos, and nothing merges between them. replay() verifies a whole chain from genesis against an
// optional pin; apply() adds one entry, into a copy, so the state it was given never changes. Objects outside the chain
// ask deviceKey(), serviceKeyAt() and leaseKeyAt() which keys count (§2.3, §2.4, §1.7, §1.7a), and a bound key's
// record asks `bindings` (verify.mjs openByBound).
// apply() and replay() are async (signatures and hashes go through the installed backend); the key lookups aren't.

import { b64, concat, isId, refuse, sha256, sha256b64, unb64 } from "./bytes.mjs";
import { checkPublicKey, keyId, verifyStrict } from "./ed25519.mjs";
import { open } from "./envelope.mjs";
import { bodyValidator } from "./schemas.mjs";

const RANK = { browser: 1, native: 2 };
// (a signed write's sign-in: at most AUTH_MAX_AGE_MS old, 15 minutes, cocalc-ai's default fresh-auth window (William,
//  Dec 9 2026), and at most AUTH_SKEW_MS, the clock skew, ahead. The service checks it; hosts and apps can't know it)
const AUTH_MAX_AGE_MS = 15 * 60_000;
const AUTH_SKEW_MS = 5 * 60_000;

const rawKey = (k) => checkPublicKey(unb64(k.key, 32));
/** The tier of a signer, from its own enrolled entry; the recovery key counts as native (§2.1). */
const tierOf = (state, signer) => (signer.kind === "recovery" ? "native" : state.devices.get(signer.id).tier);

const DAY = 24 * 3600_000;
// (each purpose's one alg, §2 rule 2: an e2e-kem key is X25519, so it never signs)
const PURPOSE_ALG = Object.freeze({ "channel-sign": "ed25519", "e2e-sign": "ed25519", "e2e-kem": "x25519" });
// (a published state's binding maps: their own mutators throw, so a holder of a state can't change it in place; apply()
// edits fresh copies)
const NO_WRITE = () => { throw new TypeError("a chain state's binding maps are read-only"); };
const readOnly = (m) => Object.freeze(Object.assign(m, { set: NO_WRITE, delete: NO_WRITE, clear: NO_WRITE }));

function copy(s) {
  return { ...s, devices: new Map(s.devices), serviceKeys: [...s.serviceKeys], leaseKeys: [...s.leaseKeys], hashes: [...s.hashes],
    bindings: new Map(s.bindings), boundKeys: new Map(s.boundKeys), repos: new Map(s.repos) };
}

/**
 * Verify one entry's bytes against `state` (null before genesis). `ctx`: { aud, fleet, now?, checkAuthTime? }
 * (the service checks auth_time; hosts and apps can't know it). Returns { state, entry }.
 */
export async function apply(state, bytes, ctx) {
  // (a chain is one fleet in one audience: a context that isn't the state's own is refused before anything else, so
  // a valid signature for another fleet or audience can never extend this chain; a security review finding)
  if (state && state.aud !== ctx.aud) refuse("bad_audience", "not this chain's audience");
  if (state && state.fleet !== ctx.fleet) refuse("bad_form", "not this chain's fleet");
  const resolveKey = async (signer, type, body) => {
    if (type !== "sb.device-chain.v1") refuse("bad_form", "not a chain entry");
    if (!state) {
      if (body?.op !== "genesis" || signer.kind !== "device" || signer.id !== body.device?.id) refuse("bad_form", "a chain starts with genesis");
      bodyValidator("device-chain")(body);
      const raw = rawKey(body.device);
      if ((await keyId("ed25519", raw)) !== signer.key) refuse("bad_signature");
      return raw;
    }
    // (the predecessor rule: an entry's signer is checked against the chain just before it, §2.4)
    if (signer.kind === "recovery") {
      if (signer.id !== state.fleet || signer.key !== state.recovery.keyId) refuse("recovery_key_mismatch");
      return state.recovery.raw;
    }
    if (signer.kind !== "device") refuse("bad_signature");
    const d = state.devices.get(signer.id);
    if (!d || d.removed !== null || d.keyId !== signer.key) refuse("device_unknown");
    return d.raw;
  };
  const env = await open(bytes, { aud: ctx.aud, fleet: ctx.fleet, resolveKey });
  const { body, signer } = env;
  bodyValidator("device-chain")(body);
  if (ctx.checkAuthTime && !(ctx.now - body.auth_time_ms <= AUTH_MAX_AGE_MS && body.auth_time_ms <= ctx.now + AUTH_SKEW_MS)) refuse("stale_auth");

  const seq = state ? state.seq + 1 : 0;
  if (state && body.op === "genesis") refuse("bad_form", "one genesis");
  if (body.seq !== seq || body.prev !== (state ? state.head : "")) refuse("chain_fork", "not the next entry");

  const next = state ? copy(state) : {
    fleet: ctx.fleet, aud: ctx.aud, seq: -1, head: "", devices: new Map(), recovery: null, serviceKeys: [], leaseKeys: [],
    policy: Object.freeze({ require_native_for_widening: false }), hashes: [], bindings: new Map(), boundKeys: new Map(),
    repos: new Map(),
  };
  const enroll = async (dev) => {
    if (next.devices.has(dev.id)) refuse("bad_form", "a device id twice"); // (never reused, even after removal)
    const raw = rawKey(dev);
    next.devices.set(dev.id, Object.freeze({ id: dev.id, raw, keyId: await keyId("ed25519", raw), tier: dev.tier, name: dev.name, added: seq, removed: null }));
  };
  const setRecovery = async (rk) => {
    const raw = rawKey(rk);
    const id = await keyId("ed25519", raw);
    if (next.recovery && next.recovery.keyId === id) refuse("bad_form", "the same recovery key");
    next.recovery = Object.freeze({ raw, keyId: id });
  };
  // (a service or lease key: an id unique across both lists, and key material never shared between them, §1.7a)
  const pinned = async (k, what) => {
    const raw = rawKey(k);
    const all = [...next.serviceKeys, ...next.leaseKeys];
    if (!isId(k.id) || all.some((x) => x.id === k.id)) refuse("bad_form", `a ${what} key id twice`);
    const other = what === "service" ? next.leaseKeys : next.serviceKeys;
    if (other.some((x) => x.raw.length === raw.length && x.raw.every((b, i) => b === raw[i]))) refuse("bad_form", `a ${what} key that is also a ${what === "service" ? "lease" : "service"} key`);
    return Object.freeze({ id: k.id, raw, keyId: await keyId("ed25519", raw), seq });
  };
  const deviceSigner = () => { if (signer.kind !== "device") refuse("device_unknown"); };
  const endBinding = (id) => next.bindings.set(id, Object.freeze({ ...next.bindings.get(id), seq_ended: seq }));
  const liveOf = (id, device) => { const b = next.bindings.get(id); return b && b.seq_ended === null && b.device === device ? b : null; };
  const needNative = () => { if (tierOf(state, signer) !== "native") refuse("device_tier"); };
  let regrants = undefined;

  switch (body.op) {
    case "genesis":
      await enroll(body.device);
      await setRecovery(body.recovery_key);
      break;
    case "add":
      deviceSigner();
      if (RANK[tierOf(state, signer)] < RANK[body.device.tier]) refuse("device_tier");
      await enroll(body.device);
      if (!(await verifyStrict(next.devices.get(body.device.id).raw, env.signed, env.sig2))) refuse("bad_signature", "the new device's countersignature");
      break;
    case "remove": {
      deviceSigner();
      const t = next.devices.get(body.remove);
      if (!t || t.removed !== null) refuse("device_unknown");
      if (body.remove === signer.id) refuse("bad_form", "a device can't remove itself");
      if (RANK[tierOf(state, signer)] < RANK[t.tier]) refuse("device_tier");
      next.devices.set(t.id, Object.freeze({ ...t, removed: seq }));
      // (removing a device ends every live binding of it, at this seq: device-binding-and-browser-channel-d1.md §2)
      for (const [id, b] of next.bindings) if (b.device === t.id && b.seq_ended === null) endBinding(id);
      regrants = body.regrants;
      break;
    }
    case "recover":
      if (signer.kind !== "recovery") refuse("recovery_key_mismatch");
      await enroll(body.device);
      await setRecovery(body.recovery_key); // (the rotation in the same entry: the old key is spent at once)
      break;
    case "rotate-recovery":
      deviceSigner();
      needNative();
      await setRecovery(body.recovery_key);
      break;
    case "service-key": {
      deviceSigner();
      next.serviceKeys.push(await pinned(body.service_key, "service"));
      break;
    }
    case "lease-key": {
      // (r2.5 §1.7a, SEC's Q4: only a native device pins or rotates the lease key; a browser one runs the origin's code)
      deviceSigner();
      needNative();
      next.leaseKeys.push(await pinned(body.lease_key, "lease"));
      break;
    }
    case "policy":
      deviceSigner();
      if (!body.policy.require_native_for_widening) needNative(); // (on: any device; off: native only)
      next.policy = Object.freeze({ ...body.policy });
      break;
    case "bind": {
      // (device-binding-and-browser-channel-d1.md §2, the chain rules: the root device binds its own keys, at any tier;
      // the device-add class's delays are the service's and the hosts', not this check's)
      deviceSigner();
      if (body.device !== signer.id) refuse("bad_form", "a device binds its own keys");
      if (next.bindings.has(body.binding)) refuse("bad_form", "a binding id twice"); // (never reused)
      for (const b of next.bindings.values()) if (b.request === body.request) refuse("replay", "this binding request was bound before");
      if (!(body.at_ms < body.not_after_ms && body.not_after_ms <= body.at_ms + 30 * DAY)) refuse("bad_form", "a binding lives at most 30 days after at_ms");
      const account = body.account ?? null;
      const old = body.supersedes === undefined ? null : liveOf(body.supersedes, body.device);
      if (body.supersedes !== undefined && !old) refuse("bad_form", "a renewal names a live binding of the same device");
      const purposes = new Set(), raws = new Set(), bound = [];
      for (const k of body.bound) {
        if (purposes.has(k.purpose)) refuse("bad_form", "a purpose twice");
        purposes.add(k.purpose);
        if (k.alg !== PURPOSE_ALG[k.purpose]) refuse("bad_form", "a bound key's alg isn't its purpose's");
        const raw = unb64(k.key, 32);
        if (k.alg === "ed25519") checkPublicKey(raw);
        else if (raw.every((x) => x === 0)) refuse("bad_form", "an X25519 key of zero");
        const r64 = b64(raw);
        if (raws.has(r64)) refuse("bad_form", "one key twice in a binding");
        raws.add(r64);
        // (key separation, SEC B H4: a key bound before, live or ended, comes back only in a renewal of the very binding
        // it was last bound in (boundKeys names the latest), for the same purpose, device and account. So a key whose
        // binding was unbound, or superseded by a binding without it, never returns; a chain A -> B -> C may keep it)
        const prior = next.boundKeys.get(r64);
        if (prior) {
          const pb = next.bindings.get(prior.binding);
          if (prior.purpose !== k.purpose || pb.device !== body.device) refuse("bad_form", "a key already bound for another purpose or device");
          if (!old || prior.binding !== body.supersedes || pb.account !== account) refuse("bad_form", "a key bound before is reused only by a renewal of its own binding, for the same account");
        }
        bound.push(Object.freeze({ purpose: k.purpose, alg: k.alg, raw, keyId: await keyId(k.alg, raw) }));
      }
      const e2e = purposes.has("e2e-sign") || purposes.has("e2e-kem");
      if (e2e !== (account !== null)) refuse("bad_form", "account exactly when an e2e purpose is bound");
      if (old) endBinding(body.supersedes);
      next.bindings.set(body.binding, Object.freeze({ device: body.device, account, bound: Object.freeze(bound), at_ms: body.at_ms, not_after_ms: body.not_after_ms,
        seq_added: seq, seq_ended: null, supersedes: body.supersedes ?? null, request: body.request }));
      for (const k of bound) next.boundKeys.set(b64(k.raw), Object.freeze({ binding: body.binding, purpose: k.purpose }));
      break;
    }
    case "unbind": {
      // (any enrolled, non-removed device, at any tier: a narrowing, at once)
      deviceSigner();
      const b = next.bindings.get(body.binding);
      if (!b || b.seq_ended !== null) refuse("bad_form", "an unbind names a live binding");
      endBinding(body.binding);
      break;
    }
    case "repo": {
      // (pod-e2e-backup.md K1: a machine's backup repo and the fingerprint of its key, so a host never takes a "first
      // key" or starts an empty repo for a machine whose repo is named here. Any live device, at any tier: the person's
      // own devices are the only signers. A binding is replaced only by naming the live binding's seq (the entry that
      // set it), so a device holding an old view can't overwrite a newer binding by accident, even one that kept the
      // same key: each binding has its own seq, where a key_fp can repeat)
      deviceSigner();
      const at = repoKey(body.project, body.machine);
      const cur = next.repos.get(at);
      if (cur ? body.replaces !== cur.seq : body.replaces !== undefined) refuse("bad_form", "a repo binding replaces the live one, by its seq, or none");
      if (cur && cur.repo_id === body.repo_id && cur.key_fp === body.key_fp) refuse("bad_form", "the same repo binding again");
      next.repos.set(at, Object.freeze({ repo_id: body.repo_id, key_fp: body.key_fp, seq }));
      break;
    }
    default:
      refuse("bad_form", "an unknown op");
  }
  next.seq = seq;
  next.head = await sha256b64(env.signed);
  next.hashes.push(next.head);
  readOnly(next.bindings);
  readOnly(next.boundKeys);
  readOnly(next.repos);
  return { state: Object.freeze(next), entry: Object.freeze({ op: body.op, seq, signer, body, regrants }) };
}

/**
 * Verify a whole chain from genesis. A `pin` ({ fleet, aud, seq, hash }), when given, must be on it: another hash at the pin's
 * seq is a fork, and a chain shorter than the pin is a rollback; both refuse with chain_fork (§2.4).
 */
export async function replay(entries, ctx, pin = null) {
  if (pin && ((pin.fleet !== undefined && pin.fleet !== ctx.fleet) || (pin.aud !== undefined && pin.aud !== ctx.aud))) refuse("chain_fork", "a pin of another chain");
  let state = null;
  for (const bytes of entries) state = (await apply(state, bytes, ctx)).state;
  if (!state) refuse("bad_form", "an empty chain");
  if (pin && (pin.seq > state.seq || state.hashes[pin.seq] !== pin.hash)) refuse("chain_fork");
  return state;
}

/**
 * The device behind a signature on an object outside the chain that names `chainSeq` (§2.3, §2.4): enrolled at
 * chainSeq, and still enrolled at the pinned head. A chainSeq past the head means "fetch the chain first".
 */
export function deviceKey(state, signer, chainSeq) {
  if (signer.kind !== "device") refuse("bad_signature");
  if (!Number.isSafeInteger(chainSeq) || chainSeq < 0 || chainSeq > state.seq) refuse("device_unknown", "fetch the chain first");
  const d = state.devices.get(signer.id);
  if (!d || d.keyId !== signer.key || d.added > chainSeq) refuse("device_unknown");
  if (d.removed !== null) refuse(d.removed <= chainSeq ? "device_unknown" : "device_removed");
  return d;
}

/** Refuse a browser-tier signature on a widening object while the fleet requires native ones (§2.1). */
export function requireTier(state, device, widening) {
  if (widening && state.policy.require_native_for_widening && device.tier !== "native") refuse("device_tier");
}

/**
 * The service key in force at an ack's chainSeq (§1.7, r2.3): the latest service-key entry at or before it, so a key
 * K counts over [seq(K), seq(K')). Historical acks stay verifiable; a replaced key never signs a newer ack.
 */
export function serviceKeyAt(state, signer, chainSeq) {
  return keyAt(state, state.serviceKeys, "service", signer, chainSeq);
}

/**
 * The lease key in force at an execution lease's chainSeq (r2.5 §1.7a): the same half-open rule over the lease-key
 * entries alone. Only signer kind "lease", and never a service key.
 */
export function leaseKeyAt(state, signer, chainSeq) {
  return keyAt(state, state.leaseKeys, "lease", signer, chainSeq);
}

function keyAt(state, keys, kind, signer, chainSeq) {
  if (signer.kind !== kind) refuse("bad_signature");
  if (!Number.isSafeInteger(chainSeq) || chainSeq < 0 || chainSeq > state.seq) refuse("device_unknown", "fetch the chain first");
  let k = null;
  for (const s of keys) if (s.seq <= chainSeq) k = s;
  if (!k || k.id !== signer.id || k.keyId !== signer.key) refuse("bad_signature");
  return k.raw;
}

// ---- backup repo bindings (pod-e2e-backup.md K1)

/** A project or machine id as the chain names it: an opaque id from the GPU control plane. */
export const REPO_ID_PART = /^[A-Za-z0-9_-]{1,64}$/;

/** The map key of a machine's binding, "<project>/<machine>" (neither part can hold "/"). */
function repoKey(project, machine) {
  if (typeof project !== "string" || !REPO_ID_PART.test(project)) refuse("bad_form", "a project id");
  if (typeof machine !== "string" || !REPO_ID_PART.test(machine)) refuse("bad_form", "a machine id");
  return `${project}/${machine}`;
}

/** The machine's live repo binding at this chain state, { repo_id, key_fp, seq }, or null when the chain names none. */
export function repoBinding(state, project, machine) {
  return state.repos.get(repoKey(project, machine)) ?? null;
}

/**
 * A repo key's fingerprint: SHA-256 over "sagebrush.fp.v1\nrepo-key\n" || fleet || "\n" || project || "\n" || machine
 * || "\n" || key, in base64url. Domain-separated and bound to the fleet and machine; the key is 32 random bytes.
 */
export async function repoKeyFp(fleet, project, machine, key) {
  if (!isId(fleet)) refuse("bad_form", "a fleet id");
  repoKey(project, machine);
  if (!(key instanceof Uint8Array) || key.length !== 32) refuse("bad_form", "a repo key is 32 bytes");
  return b64(await sha256(concat("sagebrush.fp.v1\nrepo-key\n", fleet, "\n", project, "\n", machine, "\n", key)));
}

/**
 * Check an offered repo and key against the chain (K1). With a binding, the offer must be exactly it (else
 * not_granted): no other repo, no other key. Returns "bound" (open the named repo with this key), or "unbound": the
 * chain names no repo for the machine, and a host may start one only while its chain head is verified fresh (r2 §5's
 * receipt or a verifying push; the host's freshness state decides, not this check).
 */
export function checkRepoKey(state, project, machine, offer) {
  const b = repoBinding(state, project, machine);
  if (!b) return "unbound";
  if (offer?.repo_id !== b.repo_id || offer?.key_fp !== b.key_fp) refuse("not_granted", "not this machine's bound repo and key");
  return "bound";
}
