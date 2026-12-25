// Writes volume-key.json, the one vector for a volume key's wrap, commitment and PUT, which the page, the host and the
// CLI all pin (the Cloud drive's interfaces, §7), from fixed inputs. The wrap is made here with Node's own HKDF and
// AES-GCM and the encodings of the context, the commitment and the signed PUT written out
// again, not with host/src/protocol.ts and volume-key.mjs, which the tests check against it.
//   node test/e2e-vectors/gen-volume-key.mjs > web/workspace/e2e/vectors/volume-key.json
// (kept outside web/: page-side code reaches the fleet core only through its installer, and only signer-gate.ts
//  makes objects with a signer key in web/cloud; this dev script does both)
import { createCipheriv, createHash, hkdfSync } from "node:crypto";
import { useCrypto, webCrypto } from "../../web/workspace/fleet/core/index.mjs";
import { keyFromSeed, verifyStrict } from "../../web/workspace/fleet/core/ed25519.mjs";
import { b64 } from "../../web/workspace/fleet/core/bytes.mjs";

useCrypto(webCrypto());
const EPOCH_WRAP = "sagebrush.e2e.epoch.wrap.v1", VOLUME_KEY_COMMIT_LABEL = "sagebrush.e2e.volume.key-commit.v1", VOLUME_KEY_PUT_DOMAIN = "sagebrush.e2e.volume-key-row.put.v1\n";
const hex = (s) => Buffer.from(s, "hex");
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
// (the key derivation's and the commitment's fields: a 4-byte length; the wrap context's: a 2-byte length)
const field = (s) => { const b = Buffer.from(s, "utf8"); return Buffer.concat([u32(b.length), b]); };
const part = (p) => { const b = typeof p === "string" ? Buffer.from(p, "utf8") : p; return Buffer.concat([u16(b.length), b]); };

const kWrapOf = (c) => Buffer.from(hkdfSync("sha256", hex(c.epochSecret), Buffer.alloc(0), Buffer.concat([Buffer.from(EPOCH_WRAP), field(c.account), u64(c.epoch)]), 32));
const aadOf = (x) => Buffer.concat(["sagebrush.wrap", Buffer.from([x.alg]), x.purpose, u32(x.version), x.account, x.key.kind, x.key.id, u32(x.key.generation), x.recipient.kind, x.recipient.id].map(part));
const contextOf = (c) => ({ alg: 1, purpose: "volume-key", version: 1, account: c.account, key: { kind: "volume", id: c.vid, generation: c.keyGen }, recipient: { kind: "account-epoch", id: String(c.epoch) } });
const seal = (kWrap, nonce, aad, mk) => { const e = createCipheriv("aes-256-gcm", kWrap, nonce); e.setAAD(aad); return Buffer.concat([Buffer.from([1]), nonce, e.update(mk), e.final(), e.getAuthTag()]); };
const commitOf = (c) => createHash("sha256").update(Buffer.concat([Buffer.from(VOLUME_KEY_COMMIT_LABEL), field(c.account), field(c.vid), field(String(c.keyGen)), hex(c.mk)])).digest("base64url");

const account = "lfwf2owrnworletd6okvdi7awi", vid = "k3v7qd2mxw5tjz4hbn6rcy2fgs";
const seq = (from, n) => Buffer.from(Array.from({ length: n }, (_, i) => (from + i) & 255)).toString("hex");
const base = { account, vid, keyGen: 1, mk: seq(0x10, 32) + seq(0x40, 16) + seq(0x60, 16) };
const cases = [
  { ...base, epoch: 0, epochSecret: seq(0, 32), nonce: seq(0xa0, 12) },
  { ...base, epoch: 7, epochSecret: seq(0x55, 32), nonce: seq(0x03, 12), note: "the same volume's key, sealed for a later epoch: the same commitment" },
  { ...base, vid: "aaaaaaaaaaaaaaaaaaaaaaaaaa", mk: seq(0x81, 64), epoch: 100000, epochSecret: seq(0xc0, 32), nonce: seq(0xf0, 12), note: "another volume, and an epoch of several digits" },
].map((c) => {
  const kWrap = kWrapOf(c), context = contextOf(c), aad = aadOf(context);
  return { ...c, context, kWrap: kWrap.toString("hex"), aad: aad.toString("hex"), sealed: seal(kWrap, hex(c.nonce), aad, hex(c.mk)).toString("hex"), commitment: commitOf(c) };
});

// each doesn't open where the first case's row is expected (its K_wrap and its context)
const c0 = cases[0], x0 = c0.context, k0 = hex(c0.kWrap), n0 = hex(c0.nonce), mk0 = hex(c0.mk);
const under = (x, k = k0) => seal(k, n0, aadOf(x), mk0).toString("hex");
const flipped = hex(c0.sealed); flipped[40] ^= 1;
const format2 = hex(c0.sealed); format2[0] = 2;
const older = (() => { // the encoding before this one: its own label, 4-byte lengths, no format byte
  const e = createCipheriv("aes-256-gcm", k0, n0);
  e.setAAD(Buffer.concat([Buffer.from("sagebrush.e2e.volume.key-wrap.v1"), field(account), field(vid), field("1"), u64(0)]));
  return Buffer.concat([n0, e.update(mk0), e.final(), e.getAuthTag()]);
})();
const negatives = [
  { note: "sealed for another account", sealed: under({ ...x0, account: "aaaaaaaaaaaaaaaaaaaaaaaaaa" }) },
  { note: "sealed for another volume", sealed: under({ ...x0, key: { ...x0.key, id: "aaaaaaaaaaaaaaaaaaaaaaaaaa" } }) },
  { note: "sealed for another key generation", sealed: under({ ...x0, key: { ...x0.key, generation: 2 } }) },
  { note: "sealed for another epoch's row, under this epoch's key", sealed: under({ ...x0, recipient: { ...x0.recipient, id: "7" } }) },
  { note: "sealed for another kind of recipient", sealed: under({ ...x0, recipient: { ...x0.recipient, kind: "device" } }) },
  { note: "sealed for another purpose", sealed: under({ ...x0, purpose: "volume-key-to-browser" }) },
  { note: "sealed under another epoch's key", sealed: under(x0, hex(cases[1].kWrap)) },
  { note: "one bit changed", sealed: flipped.toString("hex") },
  { note: "another format byte", sealed: format2.toString("hex") },
  { note: "the encoding before this one (92 bytes, no format byte)", sealed: older.toString("hex") },
  { note: "the encoding before this one, a format byte put in front", sealed: Buffer.concat([Buffer.from([1]), older]).toString("hex") },
];

const input = { account, chainGeneration: "jJc5jabfIYhKUoJ4sw84Sean1Dsfps6FC9P4WYWh1HU", vid, keyGen: 1, recipientKind: "account-epoch", recipientId: "0", alg: 1, sealed: c0.sealed, commitment: c0.commitment, signer: "w6e5vqp5frs44f7cckeozce46q" };
const signSeed = "06500f28c90861a618b698fe13558d2064a6f287576808a903b04925bb6a8ffe"; // (a test key, made for the vectors)
const key = await keyFromSeed(new Uint8Array(hex(signSeed)));
// (canonical JSON: the names in order, no spaces; none of these texts needs an escape)
const signedFields = [
  ["account", input.account], ["alg", input.alg], ["chain_generation", input.chainGeneration], ["commitment", input.commitment], ["key_gen", input.keyGen],
  ["recipient_id", input.recipientId], ["recipient_kind", input.recipientKind], ["sealed", createHash("sha256").update(hex(input.sealed)).digest("base64url")],
  ["signer", input.signer], ["vid", input.vid],
];
const msg = new Uint8Array(Buffer.from(VOLUME_KEY_PUT_DOMAIN + "{" + signedFields.map(([k, v]) => `"${k}":${typeof v === "number" ? v : `"${v}"`}`).join(",") + "}"));
const sig = await key.sign(msg);
if (!(await verifyStrict(key.raw, msg, sig))) throw new Error("the signature does not verify");
console.log(JSON.stringify({
  version: 1,
  description: "A volume's key. mk = encrypt(32) || mac.k(16) || mac.r(16). sealed = alg(1, 0x01) || nonce(12) || AES-256-GCM(kWrap, nonce, mk, aad), tag last: 93 bytes. kWrap = HKDF-SHA256(epochSecret, no salt, utf8(epochWrapLabel) || field(account) || u64(epoch)), 32 bytes. aad = each of [\"sagebrush.wrap\", byte alg, purpose, u32 version, account, key.kind, key.id, u32 key.generation, recipient.kind, recipient.id] as a u16 length and its bytes. commitment = base64url(SHA-256(utf8(commitLabel) || field(account) || field(vid) || field(decimal keyGen) || mk)). field = a u32 length and UTF-8 bytes; integers are big-endian. Each negative doesn't open with the first case's kWrap and context. put: the bytes a device signs to store the first case's row, utf8(domain) || canonical JSON, with sealed as base64url(SHA-256(sealed)), and their Ed25519 signature.",
  epochWrapLabel: EPOCH_WRAP, commitLabel: VOLUME_KEY_COMMIT_LABEL, cases, negatives,
  put: { domain: VOLUME_KEY_PUT_DOMAIN, input, signSeed, signPublic: b64(key.raw), message: Buffer.from(msg).toString("hex"), messageText: new TextDecoder().decode(msg), sig: b64(sig) },
}, null, 2));
