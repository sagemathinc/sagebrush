// Made-up people for the second copy's test: their browsers, key chains and recovery codes by the site's own code, and
// volumes of files that only those keys open.  A browser that opens a site here has what it is given, and nothing else.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { load, sqlOf } from "./rig.mjs";

const { E2EStore, b64, deriveEpochKeys, e2eCore, hpke, idOfBytes, keyFromSeed, newId, openVolumeKey, random, unb64, volumeKeyPut } = await load("rig-browser.ts");
const E = e2eCore(), text = (b) => new TextDecoder().decode(b), utf8 = (s) => new TextEncoder().encode(s), sha = (b) => createHash("sha256").update(b).digest("hex");
const AUD = "https://dev.sagebrush.space", ctxOf = (account) => ({ aud: AUD, account: idOfBytes(createHash("sha256").update(account).digest().subarray(0, 16)) });
const seen = () => { const m = new Map(); return { get: async (v) => m.get(v) ?? null, keep: async (v, c) => (m.has(v) || m.set(v, c), m.get(v)) }; };
const storeOf = (db, ctx) => new E2EStore(sqlOf(db), (f) => { db.exec("BEGIN"); try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } }, ctx);
const aesOf = (mk, use) => crypto.subtle.importKey("raw", mk.slice(0, 32), "AES-GCM", false, [use]);
async function seal(mk, bytes) { const iv = crypto.getRandomValues(new Uint8Array(12)); return Buffer.concat([iv, Buffer.from(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesOf(mk, "encrypt"), bytes))]); }
const unseal = async (mk, b) => Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, await aesOf(mk, "decrypt"), b.subarray(12)));

/** A person of the site `s` (rig.mjs), with one browser and a recovery code */
export async function person(s, account) {
  await s.account(account);
  const ctx = ctxOf(account), store = () => storeOf(s.objects.get(`acct:${account}`), ctx), secrets = new Map(), volumes = new Map();
  let state = null, devices = [], me;
  const device = async (name) => { const id = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem(); return { id, sign, kem, rec: { id, name, kind: "browser", sign: b64(sign.raw), kem: b64(kem.publicRaw) }, signer: E.deviceSigner(id, sign) }; };
  const epoch = async () => {
    const n = state ? state.epoch.n + 1 : 0, S = E.newEpochSecret();
    const ring = n ? await E.sealKeyring({ S, account: ctx.account, meta: { epoch: n, generation: state.generation, suite: 1, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: secrets.get(n - 1) }) : null;
    secrets.set(n, S);
    return { n, S, ring, epoch: { n, suite: 1, commit: await E.epochCommit(S, ctx.account, n), keyring: ring && { hash: ring.hash } } };
  };
  const append = async (entry, by, who, n, ring = null, more = {}) => {
    const next = (await E.applyChainEntry(state, entry, ctx)).state, wrappers = [];
    for (const recipient of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: by, recipient, n, S: secrets.get(n) })));
    await store().append({ entry: text(entry), keyring: ring && b64(ring.bytes), wrappers, fresh: true, ...more });
    state = next;
  };
  const recovery = { kind: "recovery", id: ctx.account }, to = (d) => ({ kind: "device", id: d.id });
  const seed = E.newRecoverySeed(), code = E.showCode(E.codeOfSeed(seed)), rk = await E.recoveryKeys(seed, ctx.account, ctx.aud);
  { me = await device("first"); devices = [me]; const e = await epoch(); await append(await E.sealEntry(me.signer, E.nextBody(null, ctx, "genesis", { device: me.rec, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: e.epoch }), me.sign, { recovery: rk.sign }), me, [to(me), recovery], 0); }
  const keysOf = (n) => deriveEpochKeys(secrets.get(n), ctx.account, n);
  const p = {
    account, code, volumes,
    async browser(name) {
      const nd = await device(name), draft = E.nextBody(state, ctx, "add", { device: nd.rec, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, nd.kem.publicRaw, pre), mac = await E.respond(hpke, nd.kem, ch.enc, pre);
      await append(await E.sealEntry(me.signer, { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, me.sign, { device: nd.sign }), me, [to(nd)], state.epoch.n);
      devices.push(nd); return nd;
    },
    /** a browser removed: a new epoch, and (unless told not to) every volume's key sealed for it after: the removal says that it brings none */
    async remove(d, reseal = true) {
      devices = devices.filter((x) => x !== d);
      const e = await epoch();
      await append(await E.sealEntry(me.signer, E.nextBody(state, ctx, "remove", { remove: d.id, epoch: e.epoch }), me.sign), me, [...devices.map(to), recovery], e.n, e.ring, { volume_keys: [] });
      if (reseal) for (const v of volumes.keys()) await p.key(v);
    },
    async key(v) { await store().volumeKeyPut(v, await volumeKeyPut({ keys: await keysOf(state.epoch.n), vid: v, mk: volumes.get(v).mk, seen: seen(), chainGeneration: state.generation, signer: { id: me.id, sign: (m) => me.sign.sign(m) } })); },
    async volume(v, begin = true) {
      volumes.set(v, { mk: new Uint8Array(randomBytes(64)), files: {}, packs: new Map(), n: 0 });
      if (begin) { await s.begin(account, v); await s.create(account, v); }
      await p.key(v);
    },
    /** Files saved as a push does it: packs, an index, a snapshot, and HEAD last.  A file is its text's bytes; null takes it away */
    async save(v, changes) {
      const vol = volumes.get(v), at = `v/${v}/`, put = async (dir, bytes) => { const id = sha(bytes); s.files.set(at + (dir === "data" ? `data/${id.slice(0, 2)}/${id}` : `${dir}/${id}`), bytes); return id; };
      for (const [name, body] of Object.entries(changes)) { if (body === null) { delete vol.files[name]; vol.packs.delete(name); } else { vol.files[name] = Buffer.from(body); vol.packs.set(name, await put("data", await seal(vol.mk, vol.files[name]))); } }
      const index = await put("index", await seal(vol.mk, utf8(JSON.stringify([...vol.packs])))), snapshot = await put("snapshots", await seal(vol.mk, utf8(JSON.stringify({ index, n: ++vol.n }))));
      s.files.set(at + "HEAD", Buffer.from(JSON.stringify({ v: 1, snapshot, generation: vol.n, device: me.id, time_ms: 1, declared_bytes: 1, index: [index], locator: null, sealed_meta: "" })));
    },
    /** What no HEAD needs any more, taken from the bucket as a clean-up would */
    free(v, only = () => true) {
      const at = `v/${v}/`, h = JSON.parse(s.files.get(at + "HEAD").toString()), needs = new Set([...volumes.get(v).packs.values(), ...h.index, h.snapshot]), gone = [];
      for (const k of [...s.files.keys()]) if (/\/(data\/..|index|snapshots)\/[^/]+$/.test(k) && k.startsWith(at) && !needs.has(k.split("/").at(-1)) && only(k)) { s.files.delete(k); gone.push(k); }
      return gone;
    },
  };
  return p;
}

/**
 * A new browser with nothing but the account's name and its recovery code, before a site of which there are the account's object
 * (`db`) and the bucket (`files`): every file of each volume, as bytes.  Throws in the site's own words where it can't.
 */
export async function openByCode({ db, files }, account, code, volumes) {
  const ctx = ctxOf(account), store = storeOf(db, ctx), chain = store.chain(0);
  let state = null; for (const e of chain.entries) state = (await E.applyChainEntry(state, utf8(e), ctx)).state;
  assert.equal(state.head, chain.head.hash);
  const { n, S } = await E.openRecovery({ hpke, state, ctx, typed: code, wrapper: utf8(store.wrapper("recovery").wrapper), seen: () => false });
  // (and back to the first epoch, through every keyring)
  await E.walkBack({ S, n, expect: state.epoch.keyring?.hash ?? "", to: 0, account: ctx.account, row: async (e) => { const r = store.keyring(e); return r && { epoch: e, generation: r.generation, suite: r.suite, prev: r.prev, prev_ring: r.prev_ring, bytes: unb64(r.keyring) }; } });
  const keys = await deriveEpochKeys(S, ctx.account, n), out = {};
  for (const v of volumes) {
    const mk = await openVolumeKey({ keys, currentEpoch: n, vid: v, rows: store.volumeKeys(v).keys, seen: seen() }), at = `v/${v}/`, get = (k) => { const b = files.get(at + k); if (!b) throw new Error(`${k} isn't there`); return b; };
    const head = JSON.parse(get("HEAD").toString()); JSON.parse(text(await unseal(mk, get(`snapshots/${head.snapshot}`))));
    out[v] = {}; for (const [name, id] of JSON.parse(text(await unseal(mk, get(`index/${head.index[0]}`))))) out[v][name] = await unseal(mk, get(`data/${id.slice(0, 2)}/${id}`));
  }
  return out;
}
