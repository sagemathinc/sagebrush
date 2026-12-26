// The host's protocol basics (host/src/protocol.ts): version negotiation at hello, method families, and the bound
// contexts of wrapped keys (a wrap made for one recipient, key, purpose or version never opens as another).
//   bun host/test/test-protocol.mjs
// ci: checks.1 order=50 runner=bun
import { familyOf, negotiate, PROTOCOL, rangeOf, unwrapKey, wrapAad, wrapKey, WRAP_ALGS, WrapContextError } from "../src/protocol.ts";
import { readFileSync } from "node:fs";
import { check } from "./kit.mjs";

const { ok, done } = check("protocol");

// ---- versions
ok(negotiate(1) === 1, "the prototype's bare `protocol: 1` negotiates version 1");
ok(negotiate({ min: 1, max: 7 }) === PROTOCOL.max, "a client speaking newer versions too gets the host's highest");
ok(negotiate({ min: 2, max: 3 }) === null, "no version in common: none (the host refuses and closes)");
for (const bad of [0, -1, 1.5, "1", null, {}, { min: 2, max: 1 }, { min: 1 }]) ok(rangeOf(bad) === null && negotiate(bad) === null, `a malformed protocol field is refused: ${JSON.stringify(bad)}`);

// ---- families
ok(familyOf("hello") === "P1" && familyOf("chat.message") === "P2" && familyOf("memory.gardener.log") === "P6" && familyOf("drive.ls") === "P10", "methods belong to their slices' families");
for (const bad of ["nope.x", "chat", "Chat.message", "chat..x", "chat.", "", "chat.message ", "__proto__", "constructor", "toString", "hasOwnProperty.x", "constructor.x", "hello.x"]) ok(familyOf(bad) === null, `no family for ${JSON.stringify(bad)}`);

// ---- wrapped keys
const base = { purpose: "volume-key-to-browser", version: 1, account: "acct-1", key: { kind: "volume", id: "vol-a", generation: 1 }, recipient: { kind: "device", id: "dev-1" } };
const variants = [
  ["another purpose", { ...base, purpose: "share" }],
  ["another version", { ...base, version: 2 }],
  ["another account", { ...base, account: "acct-2" }],
  ["another key kind", { ...base, key: { ...base.key, kind: "share" } }],
  ["another key", { ...base, key: { ...base.key, id: "vol-b" } }],
  ["another generation", { ...base, key: { ...base.key, generation: 2 } }],
  ["another recipient kind", { ...base, recipient: { kind: "recovery", id: "dev-1" } }],
  ["another recipient", { ...base, recipient: { kind: "device", id: "dev-2" } }],
  // (no two encodings alike even when fields' text could be shifted between neighbours)
  ["text moved between fields", { ...base, account: "acct-1v", key: { ...base.key, kind: "volume", id: "ol-a" } }],
];
const hex = (b) => Buffer.from(b).toString("hex");
const aads = new Set([hex(wrapAad(base)), ...variants.map(([, c]) => { try { return hex(wrapAad(c)); } catch { return "ERR"; } })]);
ok(aads.size === variants.length + 1, "every changed field gives different associated data");
ok(hex(wrapAad(base)) === hex(wrapAad(structuredClone(base))), "the same context always encodes alike");

const wrapping = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const secret = crypto.getRandomValues(new Uint8Array(32));
const sealed = await wrapKey(wrapping, base, secret);
ok(hex(await unwrapKey(wrapping, base, sealed)) === hex(secret), "a wrapped key opens under its own context");
for (const [what, ctx] of variants) {
  let opened = false;
  try { await unwrapKey(wrapping, ctx, sealed); opened = true; } catch {}
  ok(!opened, `…and never under ${what}`);
}
ok(sealed[0] === WRAP_ALGS.AES256GCM_V1 && sealed.length === 1 + 12 + 32 + 16, "a wrap says its format in its first byte (AES-256-GCM v1), then nonce, ciphertext and tag", sealed.length);
for (const b of [0x00, 0x02, 0xff]) {
  const other = sealed.slice(); other[0] = b;
  let e = null; try { await unwrapKey(wrapping, base, other); } catch (x) { e = x; }
  ok(e instanceof WrapContextError && /unknown wrap format/.test(e.message), `an unknown format byte (${b}) is refused before decrypting`, e?.message);
}
{ let e = null; try { wrapAad(base, 0x7f); } catch (x) { e = x; } ok(e instanceof WrapContextError, "no associated data for an unknown format"); }
ok(hex(wrapAad(base)).includes("0e" + Buffer.from("sagebrush.wrap").toString("hex") + "0001" + "01"), "the format byte is bound in the associated data, right after the label");
const tampered = sealed.slice(); tampered[20] ^= 1;
let t = false; try { await unwrapKey(wrapping, base, tampered); t = true; } catch {} ok(!t, "a tampered wrap doesn't open");

for (const [what, ctx] of [
  ["an unknown purpose", { ...base, purpose: "anything" }],
  ["an empty account", { ...base, account: "" }],
  ["a control character", { ...base, recipient: { kind: "device", id: "dev\n1" } }],
  ["a negative generation", { ...base, key: { ...base.key, generation: -1 } }],
  ["a fractional version", { ...base, version: 1.5 }],
  ["an unknown recipient kind", { ...base, recipient: { kind: "anyone", id: "x" } }],
  ["a missing key", { ...base, key: undefined }],
]) { let e = null; try { wrapAad(ctx); } catch (x) { e = x; } ok(e instanceof WrapContextError, `refused: ${what}`, e?.message); }
// boundaries (a mutation sweep, Dec 20)
ok(familyOf("ping") === "P1" && familyOf("pong") === null && familyOf("chat") === null, "a name with no dot that isn't a family itself: none");
{ let e = null; try { await unwrapKey(wrapping, base, sealed.slice(0, 28)); } catch (x) { e = x; } ok(e instanceof WrapContextError && /too short/.test(e.message), "28 bytes: too short to be a wrap", e?.message); }
{ let e = null; try { await unwrapKey(wrapping, base, sealed.slice(0, 29)); } catch (x) { e = x; } ok(e && !(e instanceof WrapContextError), "29 bytes (format, nonce, tag): long enough to try, and then fails to open", e?.message); }
// (review #4: ill-formed Unicode is refused, never encoded as U+FFFD)
{ let e = null; try { wrapAad({ ...base, account: "\ud800" }); } catch (x) { e = x; } ok(e instanceof WrapContextError && /well-formed/.test(e.message), "a lone surrogate in a field is refused", e?.message); }
// (review #14: format 0x01 is AES-256-GCM: a 128- or 192-bit key is refused, wrapping and opening)
for (const bits of [128, 192]) {
  const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: bits }, false, ["encrypt", "decrypt"]);
  let e1 = null; try { await wrapKey(k, base, secret); } catch (x) { e1 = x; }
  let e2 = null; try { await unwrapKey(k, base, sealed); } catch (x) { e2 = x; }
  ok(e1 instanceof WrapContextError && e2 instanceof WrapContextError, `a ${bits}-bit AES-GCM key is refused for format 0x01 (wrap and unwrap)`, [e1?.message, e2?.message]);
}
// ---- the volume key's vector, shared with the page and the CLI (made by Node's crypto: test/e2e-vectors/gen-volume-key.mjs)
{
  const V = JSON.parse(readFileSync(new URL("../../web/workspace/e2e/vectors/volume-key.json", import.meta.url), "utf8"));
  const un = (s) => new Uint8Array(Buffer.from(s, "hex"));
  const keyOf = (c) => crypto.subtle.importKey("raw", un(c.kWrap), "AES-GCM", false, ["encrypt", "decrypt"]);
  for (const c of V.cases) {
    const { alg, ...ctx } = c.context;
    ok(hex(wrapAad(ctx, alg)) === c.aad && hex(await unwrapKey(await keyOf(c), ctx, un(c.sealed))) === c.mk, `the volume-key vector, epoch ${c.epoch}: its context's encoding, and the key opens`);
  }
  const k = await keyOf(V.cases[0]), { alg: _, ...ctx } = V.cases[0].context;
  for (const n of V.negatives) { let opened = false; try { await unwrapKey(k, ctx, un(n.sealed)); opened = true; } catch {} ok(!opened, `the volume-key vector: doesn't open when ${n.note}`); }
}

done();
