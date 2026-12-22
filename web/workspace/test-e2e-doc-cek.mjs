// ci: web-runner order=359 runner=bun
// A document key generation's wrapped content key (e2e/doc-cek.ts; design e2e-encryption.md §3.1 and notes
// e2e-doc-key-declarations r2), with the runtime's own WebCrypto (no page: nothing here is a browser behaviour): a
// wrapped key opens only for its own account, document, cekId and epoch, under that epoch's keys, and only whole (K-7,
// moved here with the file from the document keys' suite).
//   bun web/workspace/test-e2e-doc-cek.mjs
import * as C from "./e2e/doc-cek.ts";
import * as e2e from "./e2e/index.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const code = async (f) => { try { await f(); return "ok"; } catch (e) { return e?.code ?? String(e?.message ?? e); } };
const ACCT = "e2e-acct-1";
// (an account's epoch keys: each epoch's secret a fill byte)
const epochKeys = (fills, account = ACCT) => async (n) => e2e.deriveEpochKeys(new Uint8Array(32).fill(fills[n]), account, n);
const DOC = "6f1c2a9e-0d3b-4c1e-9a7f-2b8d4e6f0a11", DOC2 = "6f1c2a9e-0d3b-4c1e-9a7f-2b8d4e6f0a12";
const FILLS = { 1: 0x11, 2: 0x22 };

try {
  // ---- K-7: a wrapped key opens only for its own place, and only whole
  {
    const keysOf = epochKeys(FILLS), k1 = await keysOf(1), k2 = await keysOf(2);
    const P0 = { account: ACCT, document: DOC, cekId: "g-1", keyEpoch: 1 };
    const { wrapped } = await C.mintDocCek(k1, P0), r = {};
    r.length = wrapped.length;
    r.home = await code(() => C.unwrapDocCek(k1, P0, wrapped));
    r.otherDoc = await code(() => C.unwrapDocCek(k1, { ...P0, document: DOC2 }, wrapped));
    r.otherId = await code(() => C.unwrapDocCek(k1, { ...P0, cekId: "g-2" }, wrapped));
    r.otherAccountPlace = await code(() => C.unwrapDocCek(k1, { ...P0, account: "e2e-acct-2" }, wrapped));
    const edited = wrapped.slice(); edited[20] ^= 1;
    r.edited = await code(() => C.unwrapDocCek(k1, P0, edited));
    r.short = await code(() => C.unwrapDocCek(k1, P0, wrapped.slice(0, 59)));
    r.otherEpochKeys = await code(() => C.unwrapDocCek(k2, P0, wrapped));
    const ko = await epochKeys(FILLS, "e2e-acct-2")(1);
    r.otherAccountKeys = await code(() => C.unwrapDocCek(ko, P0, wrapped));
    r.forged = await code(() => C.mintDocCek({ ...k1 }, P0));
    const refused = ["otherDoc", "otherId", "otherAccountPlace", "edited", "short", "otherEpochKeys", "otherAccountKeys", "forged"].filter((k) => r[k] !== "bad_form");
    ok(r.home === "ok" && r.length === 60 && refused.length === 0, "K-7: a wrapped key (60 bytes) opens for its own document, id and epoch; moved to another document, id or account, edited, cut short, or given another epoch's, another account's or a copied bundle of keys, it is refused (bad_form)", r);
  }

  // ---- K-7b: two wraps of one place differ (a random nonce and key), and each opens to its own key
  {
    const k1 = await epochKeys(FILLS)(1), P0 = { account: ACCT, document: DOC, cekId: "g-1", keyEpoch: 1 };
    const a = await C.mintDocCek(k1, P0), b = await C.mintDocCek(k1, P0);
    // (a CEK is an HKDF key: compared by a key each derives with the same inputs, used once on the same bytes)
    const iv = new Uint8Array(12), msg = new TextEncoder().encode("x");
    const enc = async (k) => {
      const d = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("test") }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
      return new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, d, msg)).join(",");
    };
    const oa = await C.unwrapDocCek(k1, P0, a.wrapped), ob = await C.unwrapDocCek(k1, P0, b.wrapped);
    const r = { differ: a.wrapped.join(",") !== b.wrapped.join(","), nonces: a.wrapped.slice(0, 12).join(",") !== b.wrapped.slice(0, 12).join(","), sameA: (await enc(a.cek)) === (await enc(oa)), sameB: (await enc(b.cek)) === (await enc(ob)), distinct: (await enc(oa)) !== (await enc(ob)) };
    ok(r.differ && r.nonces && r.sameA && r.sameB && r.distinct, "K-7b: two generations of one place wrap differently (each its own random nonce), and each wrap opens to exactly its own key", r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
