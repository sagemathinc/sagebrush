// Writes volume-key-put.json: the bytes a device signs to store a wrapped volume key (volume-key.mjs), and its
// Ed25519 signature, from fixed inputs. Its inputs are the sb cloud vectors' own (sagebrush-agent cloud/vectors at
// 5210ed6b29f3: chain-replay.json's account, generation and device A; volume-key-wrap.json's first case), so the CLI
// pins the same bytes. test-volume-keys.mjs checks the file against this code.
//   node test/e2e-vectors/gen-volume-key-put.mjs > web/workspace/e2e/vectors/volume-key-put.json
// (kept outside web/: page-side code reaches the fleet core only through its installer, and only signer-gate.ts
//  makes objects with a signer key in web/cloud; this dev script does both)
import { readFileSync } from "node:fs";
import { useCrypto, webCrypto } from "../../web/workspace/fleet/core/index.mjs";
import { keyFromSeed, verifyStrict } from "../../web/workspace/fleet/core/ed25519.mjs";
import { b64 } from "../../web/workspace/fleet/core/bytes.mjs";
import { createHash } from "node:crypto";
import { volumeKeyPutMessage, VOLUME_KEY_COMMIT_LABEL, VOLUME_KEY_PUT_DOMAIN } from "../../web/workspace/e2e/volume-key.mjs";

useCrypto(webCrypto());
const here = new URL("../../web/workspace/e2e/vectors/", import.meta.url).pathname;
const cases = JSON.parse(readFileSync(here + "volume-key-wrap.json", "utf8")).cases;
const wrap = cases[0];
// (the commitment: SHA-256(label || field(account) || field(volume) || field(keyId) || MK), base64url)
const field = (s) => { const b = Buffer.from(s, "utf8"); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const commitOf = (c) => createHash("sha256").update(Buffer.concat([Buffer.from(VOLUME_KEY_COMMIT_LABEL), field(c.account), field(c.volume), field(c.keyId), Buffer.from(c.mk, "hex")])).digest("base64url");
const hex = (s) => Uint8Array.from(Buffer.from(s, "hex"));
// (chain-replay.json: the account, the chain generation and device A, as the CLI replays them)
const input = {
  account: "lfwf2owrnworletd6okvdi7awi",
  chainGeneration: "jJc5jabfIYhKUoJ4sw84Sean1Dsfps6FC9P4WYWh1HU",
  volume: wrap.volume,
  keyId: wrap.keyId,
  epoch: wrap.epoch,
  wrapped: wrap.wrapped,
  // (the commitment of the first wrap case's MK, under this vector's account)
  commit: commitOf({ ...wrap, account: "lfwf2owrnworletd6okvdi7awi" }),
  signer: "w6e5vqp5frs44f7cckeozce46q",
};
const signSeed = "06500f28c90861a618b698fe13558d2064a6f287576808a903b04925bb6a8ffe";
const key = await keyFromSeed(hex(signSeed));
const msg = await volumeKeyPutMessage({ ...input, wrapped: hex(input.wrapped) });
const sig = await key.sign(msg);
if (!(await verifyStrict(key.raw, msg, sig))) throw new Error("the signature does not verify");
console.log(JSON.stringify({
  version: 1,
  description: "The bytes a device signs to PUT a wrapped volume key: utf8(domain) || canonText({account, chain_generation, volume, key_id, epoch, wrapped: base64url(SHA-256(wrapped)), commit, signer}); Ed25519 by the signer's chain key. commit = base64url(SHA-256(utf8(commitLabel) || field(account) || field(volume) || field(keyId) || MK)). Inputs from sagebrush-agent cloud/vectors (5210ed6b29f3).",
  commitLabel: VOLUME_KEY_COMMIT_LABEL,
  commits: cases.map((c) => ({ account: c.account, volume: c.volume, keyId: c.keyId, mk: c.mk, commit: commitOf(c) })),
  domain: VOLUME_KEY_PUT_DOMAIN,
  input,
  signSeed,
  signPublic: b64(key.raw),
  message: Buffer.from(msg).toString("hex"),
  messageText: new TextDecoder().decode(msg),
  sig: b64(sig),
}, null, 2));
