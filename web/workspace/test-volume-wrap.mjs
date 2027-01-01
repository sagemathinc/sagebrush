// ci: web-sync.1 order=65 runner=bun
// A volume's key on a device (web/workspace/e2e/volume-wrap.ts; the Cloud drive's interfaces, §7): the vector the page,
// the host and the CLI share, opened here with the page's own code; a key sealed for one epoch and again for the next;
// and what a device refuses, whatever the server answers: a key no epoch has asked for yet, a commitment other than the first
// seen, a wrap of another key, one made for another row, and the encoding before this one.
//   bun web/workspace/test-volume-wrap.mjs
import { readFileSync } from "node:fs";
import { deriveEpochKeys } from "./e2e/keys.ts";
import { openVolumeKey as openAt, storeVolumeKey, volumeKeyCommitment, volumeKeyContext, volumeKeyPut } from "./e2e/volume-wrap.ts";
import { openHostSecret } from "./e2e/host-secret.ts";
import { SEALED_VOLUME_KEY, volumeKeyPutMessage } from "./e2e/volume-key.mjs";
import { b64, unb64, verifyStrict } from "./e2e/core/sealed-prims.mjs";
import { keyFromSeed } from "./fleet/core/ed25519.mjs";
import { unwrapKey, wrapAad, wrapKey } from "../../host/src/protocol.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const hex = (b) => Buffer.from(b).toString("hex"), un = (s) => new Uint8Array(Buffer.from(s, "hex"));
const why = async (f) => { try { await f(); return "opened"; } catch (e) { return e.why ?? `${e.name}: ${e.message}`; } };
/** This device's record of first-seen commitments, in memory. */
const firstSeen = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async (v, n = 1) => m.get(at(v, n)) ?? null, keep: async (v, c, n = 1) => { if (!m.has(at(v, n))) m.set(at(v, n), c); return m.get(at(v, n)); } }; };
const at = (v, n) => (n === 1 ? v : `${v}/${n}`);

// (opened as the current epoch's, unless a case says which epoch is current)
const openVolumeKey = (p) => openAt({ currentEpoch: p.keys.n, ...p });

const V = JSON.parse(readFileSync(new URL("./e2e/vectors/volume-key.json", import.meta.url), "utf8"));
const rowOf = (c, over = {}) => ({ key_gen: c.keyGen, recipient_kind: "account-epoch", recipient_id: String(c.epoch), alg: 1, commitment: c.commitment, sealed: b64(un(c.sealed)), ...over });

// ---- the shared vector
for (const c of V.cases) {
  const keys = await deriveEpochKeys(un(c.epochSecret), c.account, c.epoch);
  const { alg, ...context } = c.context;
  ok(JSON.stringify(volumeKeyContext(c.account, c.vid, c.epoch)) === JSON.stringify(context) && hex(wrapAad(context, alg)) === c.aad, `vector, epoch ${c.epoch}: the context and its encoding`);
  ok(await volumeKeyCommitment(c.account, c.vid, un(c.mk)) === c.commitment, `vector, epoch ${c.epoch}: the commitment`);
  const seen = firstSeen();
  const mk = await openVolumeKey({ keys, vid: c.vid, rows: [rowOf(c)], seen });
  ok(hex(mk) === c.mk && seen.m.get(c.vid) === c.commitment, `vector, epoch ${c.epoch}: the row opens to the key, and its commitment is kept`);
}
const c0 = V.cases[0], c1 = V.cases[1], vid = c0.vid;
const k0 = await deriveEpochKeys(un(c0.epochSecret), c0.account, c0.epoch), k7 = await deriveEpochKeys(un(c1.epochSecret), c1.account, c1.epoch);
const { alg: _, ...x0 } = c0.context;
for (const n of V.negatives) {
  let opened = true;
  try { await unwrapKey(k0.wrap, x0, un(n.sealed)); } catch { opened = false; }
  const seen = firstSeen();
  const w = await why(() => openVolumeKey({ keys: k0, vid, rows: [rowOf(c0, { sealed: b64(un(n.sealed)) })], seen }));
  ok(!opened && (w === "wont_open" || w === "unknown_format") && seen.m.size === 0, `vector: refused when ${n.note} (${w}), and nothing is kept as seen`, { opened, w });
}
{
  const p = V.put, msg = await volumeKeyPutMessage({ ...p.input, sealed: un(p.input.sealed) });
  ok(hex(msg) === p.message && await verifyStrict(unb64(p.signPublic, 32), msg, unb64(p.sig, 64)), "vector: the PUT's signed bytes and their signature");
}

// ---- a device's own PUT, for one epoch and then the next
const dev = await keyFromSeed(un(V.put.signSeed));
const signer = { id: V.put.input.signer, sign: (m) => dev.sign(m) };
const put = (keys, mk, seen, o = {}) => volumeKeyPut({ keys, vid, mk, seen, chainGeneration: V.put.input.chainGeneration, signer, ...o });
const signed = async (account, b, over = {}) => verifyStrict(dev.raw, await volumeKeyPutMessage({ account, chainGeneration: V.put.input.chainGeneration, vid, keyGen: b.key_gen, recipientKind: b.recipient_kind, recipientId: b.recipient_id, alg: b.alg, sealed: unb64(b.sealed), commitment: b.commitment, signer: b.signer, ...over }), unb64(b.sig, 64));
{
  const mk = un(c0.mk), seen = firstSeen();
  const b = await put(k0, mk, seen);
  ok(seen.m.size === 0, "making a PUT keeps nothing as seen");
  await openVolumeKey({ keys: k0, vid, rows: [b], seen });
  ok(b.key_gen === 1 && b.recipient_kind === "account-epoch" && b.recipient_id === "0" && b.alg === 1 && unb64(b.sealed).length === SEALED_VOLUME_KEY && b.commitment === c0.commitment && await signed(c0.account, b), "a PUT for epoch 0: the row's columns, signed");
  ok(hex(mk) === c0.mk, "the caller's key is left as it was");
  // (the signature covers every column: change any one and it no longer verifies)
  for (const [col, over] of Object.entries({ account: { account: "x" }, "chain generation": { chainGeneration: "x" }, volume: { vid: "x" }, key_gen: { keyGen: 2 }, recipient_kind: { recipientKind: "device" }, recipient_id: { recipientId: "1" }, alg: { alg: 2 }, sealed: { sealed: new Uint8Array(93) }, commitment: { commitment: "x" }, signer: { signer: "x" } }))
    ok(!(await signed(c0.account, b, over)), `the signature covers the ${col}`);
  // (a caller that clears its key while the PUT is being made: the row still holds the key it was given, wrap and commitment)
  // (a Node Buffer too, whose slice() shares its memory; and one that is part of a larger buffer, the rest left alone)
  const within = () => { const all = Buffer.alloc(80, 0xee); all.set(un(c0.mk), 8); return all.subarray(8, 72); };
  for (const [what, make] of [["a Uint8Array", () => un(c0.mk)], ["a Buffer", () => Buffer.from(c0.mk, "hex")], ["part of a larger Buffer", within]]) for (const early of [false, true]) {
    const mine = make(), making = put(k0, mine, firstSeen());
    if (early) mine.fill(0);
    const whole = await making;
    ok(whole.commitment === c0.commitment && await why(async () => { if (hex(await openVolumeKey({ keys: k0, vid, rows: [whole], seen: firstSeen() })) !== c0.mk) throw new Error("another key"); }) === "opened", `the key given as ${what}${early ? ", cleared by its caller while the PUT is made" : ""}: the row is of that key`);
    ok(hex(mine) === (early ? "00".repeat(64) : c0.mk) && (what !== "part of a larger Buffer" || Buffer.from(mine.buffer, mine.byteOffset - 8, 80).filter((x) => x === 0xee).length >= 16), `…and the caller's own bytes (${what}${early ? ", cleared" : ""}) are left as they were`);
  }
  const again = await put(k7, await openVolumeKey({ keys: k0, vid, rows: [b], seen }), seen);
  ok(again.commitment === b.commitment && again.recipient_id === "7", "sealed again for a new epoch: the same commitment, its own row");
  // the old epoch's row survives: a device still on it opens the volume, and so does one on the new
  const rows = [b, again];
  ok(hex(await openVolumeKey({ keys: k0, vid, rows, seen: firstSeen() })) === c0.mk && hex(await openVolumeKey({ keys: k7, vid, rows, seen: firstSeen() })) === c0.mk, "with both rows kept, either epoch's keys open the volume");
  ok(await why(() => openVolumeKey({ keys: k7, vid, rows: [b], seen })) === "no_row_for_epoch", "no row for the new epoch yet: said as such");
  ok(await why(() => openVolumeKey({ keys: k0, vid, rows: [], seen })) === "no_row_for_epoch", "no rows at all: an error, never an empty volume");
}

// ---- a row of an epoch before the current one: whoever was removed as that epoch ended has its keys
{
  const open = (seen, o = {}) => why(() => openAt({ keys: k0, currentEpoch: 7, vid, rows: [rowOf(c0)], seen, ...o }));
  const never = firstSeen();
  ok(await open(never) === "older_epoch_unseen" && never.m.size === 0, "an older epoch's row, for a volume this device never saw: refused, nothing kept");
  ok(await open(firstSeen(), { heldSince: c0.epoch }) === "opened" && await open(firstSeen(), { heldSince: c0.epoch + 1 }) === "older_epoch_unseen" && await open(firstSeen(), { heldSince: Infinity }) === "older_epoch_unseen", "…but where nobody who had that epoch's keys has left since: it opens; an epoch too early for that is refused as before");
  ok(await open(firstSeen({ [vid]: c0.commitment })) === "opened", "(its control) a device that saw the volume before opens it, to seal it again");
  ok(await open(firstSeen({ [vid]: c0.commitment.replace(/^./, "_") })) === "other_commitment", "…unless it is another key than it saw");
  ok(await open(firstSeen(), { rows: [rowOf(c0), rowOf(c1)] }) === "older_epoch_unseen" && await open(firstSeen(), { keys: k7, rows: [rowOf(c0), rowOf(c1)] }) === "opened", "with the current epoch's row there too, that one opens and the older still doesn't");
  ok(await open(firstSeen(), { currentEpoch: undefined }) === "bad_input" && await open(firstSeen(), { keys: k7, currentEpoch: 0 }) === "bad_input", "the current epoch must be given, and none is after it");
}

// ---- storing: the PUT, then the stored row read back and opened
{
  const mine = un(c0.mk), theirs = new Uint8Array(64).fill(5);
  const server = (rows = [], spoil = (b) => b) => ({ stored: rows, put: async (v, b) => { if (rows.length) return "exists"; rows.push(spoil(b)); return "stored"; }, rows: async () => rows });
  const store = (o) => storeVolumeKey({ keys: k0, vid, mk: mine, chainGeneration: V.put.input.chainGeneration, signer, ...o });
  const s1 = firstSeen(), got = await store({ server: server(), seen: s1 });
  ok(hex(got) === c0.mk && s1.m.get(vid) === c0.commitment, "a key stored, read back and opened: only then is its commitment kept");
  // (another tab stored first, with a key of its own)
  const first = await put(k0, theirs, firstSeen()), s2 = firstSeen();
  const won = await store({ server: server([first]), seen: s2 });
  ok(hex(won) === hex(theirs) && s2.m.get(vid) === first.commitment, "another tab stored first: this one gets that key, and isn't locked out of the volume");
  const s3 = firstSeen();
  ok(await why(() => store({ seen: s3, server: { put: async () => { throw new Error("offline"); }, rows: async () => [] } })) === "Error: offline" && s3.m.size === 0, "a PUT that fails keeps nothing as seen");
  const s4 = firstSeen();
  ok(await why(() => store({ seen: s4, server: server([], (b) => ({ ...b, sealed: b64(new Uint8Array(93).fill(1)) })) })) === "wont_open" && s4.m.size === 0, "a stored row that doesn't open is found at once, nothing kept");
}

// ---- the next epochs' keys, each with its number
{
  const e1 = await deriveEpochKeys(new Uint8Array(32).fill(3), c0.account, 1), e2 = await deriveEpochKeys(new Uint8Array(32).fill(4), c0.account, 2);
  const one = un(c0.mk), two = new Uint8Array(64).fill(2), seen = firstSeen(), row = (keys, mk, number) => put(keys, mk, firstSeen(), { number });
  const rows = [rowOf(c0), await row(e1, one, 1), await row(e1, two, 2)], open = (number, keys = e1, r = rows, s = seen) => openVolumeKey({ keys, vid, rows: r, number, seen: s });
  ok(rows[2].key_gen === 2 && rows[2].commitment !== await volumeKeyCommitment(c0.account, vid, two), "the second key's row says its number, and its commitment is bound to it");
  ok(hex(await open(1)) === c0.mk && hex(await open(undefined)) === c0.mk && hex(await open(2)) === hex(two) && seen.m.size === 2, "each opens by its number, and each number's first commitment is kept by itself");
  ok(await why(() => row(k0, two, 2)) === "other_generation" && await why(() => row(e1, two, 3)) === "other_generation" && await why(() => row(e1, two, 0)) === "other_generation", "no key is made whose epoch hasn't begun");
  // (as whoever was removed when epoch 1 began could seal it, with the server)
  const early = { ...rows[2], recipient_id: "0" };
  ok(await why(() => open(2, e1, [rowOf(c0), early])) === "other_generation", "key 2 sealed for epoch 0 is refused, whatever else is in the answer");
  ok(await why(() => open(1, e1, [...rows, { ...rows[2], key_gen: 9, recipient_id: "9" }])) === "other_generation", "nor does an epoch that the chain doesn't have make a later number good");
  ok(await why(() => open(2, e1, [...rows.slice(0, 2), { ...rows[1], key_gen: 2 }], firstSeen())) === "wont_open", "the first key's row under the second's number doesn't open");
  const three = new Uint8Array(64).fill(6), other = await row(e1, three, 2), otherwise = other.commitment;
  ok(await why(() => open(2, e1, [...rows.slice(0, 2), other])) === "other_commitment" && await why(() => open(1, e1, [...rows, { ...other, recipient_id: "2" }])) === "other_commitment", "another key for a number already seen, or two for one number, is refused");
  // (this browser was once given another first or second key than the others have: a later key, which the chain asks for now, opens
  //  all the same, for its list says which was right; nothing else does)
  { const last = await row(e2, three, 3), of = { [vid]: c0.commitment, [`${vid}/2`]: otherwise }, all = [...rows, await row(e2, two, 2), last], late = (n, currentEpoch = 2) => why(() => openAt({ keys: e2, currentEpoch, vid, rows: all, number: n, seen: firstSeen(of) }));
    ok(await late(3) === "opened", "a later key opens where an earlier one isn't as this browser saw it first");
    ok(await late(2) === "other_commitment" && await late(1) === "other_commitment", "an earlier one doesn't, nor one beside it");
    ok(await why(() => openAt({ keys: e2, currentEpoch: 3, vid, rows: all, number: 3, seen: firstSeen({ ...of, [`${vid}/3`]: last.commitment }) })) === "other_commitment", "nor a later one that the chain has gone past"); }
  // (a removal since: the second key is known here, or it isn't)
  const later = (s) => why(() => openAt({ keys: e1, currentEpoch: 2, vid, rows, number: 2, seen: s }));
  ok(await later(seen) === "opened" && await later(firstSeen({ [vid]: c0.commitment })) === "older_epoch_unseen", "a key of an epoch that is over opens only where that very key was seen");
  ok(hex(await openVolumeKey({ keys: e2, vid, rows: [...rows, await row(e2, two, 2)], number: 2, seen: firstSeen() })) === hex(two), "sealed again for the next epoch it opens for a new browser too");
}

// ---- what a device refuses
const other = new Uint8Array(64).fill(9), otherCommit = await volumeKeyCommitment(c0.account, vid, other);
const otherRow = { ...rowOf(c0), sealed: b64(await wrapKey(k0.wrap, volumeKeyContext(c0.account, vid, 0), other)), commitment: otherCommit };
{
  const open = (rows, seen = firstSeen()) => why(() => openVolumeKey({ keys: k0, vid, rows, seen }));
  ok(await open([rowOf(c0, { key_gen: 2 })]) === "other_generation", "in epoch 0 a row of key 2 is refused");
  ok(await open([rowOf(c0), rowOf(c0, { key_gen: 2, recipient_id: "9" })]) === "other_generation", "and so is an answer that holds one beside a good row");
  ok(await open([rowOf(c0, { key_gen: "1" })]) === "other_generation", "a key generation that isn't a number is refused");
  const seen = firstSeen({ [vid]: c0.commitment });
  ok(await open([otherRow], seen) === "other_commitment" && seen.m.get(vid) === c0.commitment, "another key for a volume this device knows, well made and with its own commitment, is refused, the first kept");
  ok(await open([{ ...otherRow, recipient_id: "9" }], seen) === "other_commitment", "and it is refused as that, even where no row is for this device's epoch");
  ok(await open([otherRow]) === "opened", "(its control) a device that never saw the volume opens that row");
  ok(await open([rowOf(c0), { ...otherRow, recipient_id: "9" }]) === "other_commitment", "two commitments in one answer are refused");
  ok(await open([{ ...otherRow, commitment: c0.commitment }]) === "wrong_key", "a wrap of another key under this key's commitment is refused");
  ok(await open([rowOf(c0, { alg: 2 })]) === "unknown_format", "a row naming another format is refused");
  // (any epoch's row in another format, beside a good one: the whole answer is refused, and nothing is kept as seen)
  const old = b64(un(V.negatives.find((n) => n.sealed.length === 2 * 92).sealed));
  for (const [what, over] of [["in the encoding before this one", { sealed: old }], ["naming another format", { alg: 2 }], ["that isn't base64url", { sealed: "!" }]]) {
    const none = firstSeen();
    ok(await why(() => openVolumeKey({ keys: k0, vid, rows: [rowOf(c0), rowOf(c0, { recipient_id: "9", ...over })], seen: none })) === "unknown_format" && none.m.size === 0, `another epoch's row ${what}, beside a good one: refused, nothing kept`);
  }
  ok(await open([rowOf(c0), rowOf(c0, { recipient_kind: "foreign", alg: 2 })]) === "opened", "(its control) one for another kind of recipient isn't this device's to judge");
  ok(await open([rowOf(c0, { recipient_kind: "foreign" })]) === "no_row_for_epoch", "a row for another kind of recipient isn't this epoch's");
  ok(await open([rowOf(c0, { sealed: "!" })]) === "unknown_format", "a wrap that isn't base64url is refused");
  // two tabs at once: the one that keeps second, with another key, is refused
  const race = { get: async () => null, keep: async () => c0.commitment };
  ok(await open([otherRow], race) === "other_commitment", "a commitment kept meanwhile by another tab wins");
  // and storing: a device that knows the volume doesn't seal another key for it
  ok(await why(() => put(k0, other, firstSeen({ [vid]: c0.commitment }))) === "other_commitment", "a device doesn't store another key for a volume it knows");
  ok(await why(() => put(k0, new Uint8Array(63), firstSeen())) === "bad_input" && await why(() => put(k0, other, firstSeen(), { vid: "root" })) === "bad_input", "a key of 63 bytes, or a volume id of another form, is refused");
  const far = async (n) => why(async () => put(await deriveEpochKeys(un(c0.epochSecret), c0.account, n), other, firstSeen()));
  ok(await far(1e15) === "bad_input" && await far(1e15 - 1) === "opened", "an epoch of 16 digits, which the server refuses, is refused here too");
  ok(await why(() => openVolumeKey({ keys: { ...k0, n: 7 }, vid, rows: [rowOf(c0)], seen: firstSeen() })) !== "opened", "a copy of an epoch's keys naming another epoch is refused");
}
{
  // a host's saved copy (e2e/host-secret.ts): the same row, under a name of its own kind
  const hv = "v_" + "a".repeat(22), mk = crypto.getRandomValues(new Uint8Array(64)), seen = firstSeen();
  const b = await volumeKeyPut({ keys: k0, vid: hv, mk, seen, chainGeneration: V.put.input.chainGeneration, signer });
  const row = { ...b, sealed: b.sealed };
  ok(hex(await openVolumeKey({ keys: k0, vid: hv, rows: [row], seen: firstSeen() })) === hex(mk), "a host's copy: sealed and opened as the others");
  ok(await why(() => openVolumeKey({ keys: k0, vid, rows: [row], seen: firstSeen() })) !== "opened" && await why(() => openVolumeKey({ keys: k0, vid: "v_" + "b".repeat(22), rows: [row], seen: firstSeen() })) !== "opened", "never under another name, of either kind");
}
{
  // …and one that the site's first code for these sealed: accounts have such rows
  const x = JSON.parse(readFileSync(new URL("./e2e/vectors/host-secret.json", import.meta.url), "utf8")), keys = await deriveEpochKeys(un(x.epochSecret), x.account, x.epoch);
  const got = await openVolumeKey({ keys, vid: x.volume, rows: [x.row], seen: firstSeen() }).then((k) => openHostSecret(k, x.host)).catch((e) => e.why ?? String(e));
  ok(got === x.password, "a host's copy sealed by the first code that did so opens", got);
}
console.log(failures ? `${failures} of ${count} failed` : `all ${count} checks passed`);
process.exit(failures ? 1 : 0);
