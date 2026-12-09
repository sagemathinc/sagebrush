// ci: web-sync.1 order=16
// Tests for the pairing attestation's verifier (web/cloud/fleet/attestation.ts; P1', Open in Sagebrush on a GPU machine),
// on tokens made the way GPU control signs them (sagebrush-gpu packages/api src/jws.ts: the header's exact bytes, the
// payload's one serialization, Ed25519 over the ASCII signing input): the one valid token, then each refusal.
//   node web/cloud/fleet/test-fleet-attestation.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "fleet-attest-"));
writeFileSync(join(tmp, "a.mjs"), execFileSync("bun", ["build", join(here, "attestation.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
const A = await import(pathToFileURL(join(tmp, "a.mjs")).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 300)); } };
const b64u = (b) => Buffer.from(b).toString("base64url");
const enc = new TextEncoder();

// ---- control's signer, as jws.ts signs: header {"alg":"EdDSA","kid"}, payload JSON.stringify(claims)
const pair = async () => crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const rawOf = async (k) => new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
const K = await pair(), K2 = await pair(), X = await pair();
const KEYS = { k1: await rawOf(K), k2: await rawOf(K2) };
async function sign(claims, { key = K, kid = "k1", header } = {}) {
  const h = b64u(enc.encode(header ?? JSON.stringify({ alg: "EdDSA", kid })));
  const p = b64u(enc.encode(typeof claims === "string" ? claims : JSON.stringify(claims)));
  const s = b64u(new Uint8Array(await crypto.subtle.sign("Ed25519", key.privateKey, enc.encode(`${h}.${p}`))));
  return `${h}.${p}.${s}`;
}
const NOW = 1_796_660_000;
const AUD = "https://dev.sagebrush.space";
const claims = (over = {}) => ({ v: 1, kind: "pair-attestation", jti: b64u(crypto.getRandomValues(new Uint8Array(16))), iat: NOW - 30, exp: NOW + 570,
  mch: "m_8f2k", inc: 3, code: "ABCD-EFGH", hfp: "SHA256:qJ0m7P1x", sub: "user_01JABCDEFG", ...over });
const expect = (over = {}) => ({ code: "ABCD-EFGH", hfp: "SHA256:qJ0m7P1x", sub: "user_01JABCDEFG", aud: AUD, requireAud: false, nowS: NOW, ...over });
const check = async (t, e = expect(), keys = KEYS) => A.verifyAttestation(t, keys, e);
const reason = async (t, e, keys) => { const r = await check(t, e, keys); return r.ok ? "ok" : r.reason; };

// ---- A-1: the one valid token, and with aud
{
  const c = claims();
  const r = await check(await sign(c));
  ok(r.ok && r.claims.jti === c.jti && r.claims.mch === "m_8f2k" && r.claims.inc === 3, "A-1: control's token verifies; its claims come back", r);
  ok((await reason(await sign(claims({ aud: AUD })), expect({ requireAud: true }))) === "ok", "A-1: with aud, aud required: ok");
  ok((await reason(await sign(claims(), { key: K2, kid: "k2" }))) === "ok", "A-1: the second pinned kid verifies too");
}

// ---- A-2: the signature and the key: no claim is read before the signature holds
{
  ok((await reason(await sign(claims(), { key: X }))) === "signature", "A-2: another key under a pinned kid: signature");
  ok((await reason(await sign(claims(), { kid: "k9" }))) === "unknown kid", "A-2: an unpinned kid: unknown kid");
  ok((await reason(await sign(claims(), { key: K2, kid: "k1" }))) === "signature", "A-2: the other pinned key under k1's kid: signature");
  ok((await reason(await sign(claims()), expect(), {})) === "unknown kid", "A-2: nothing pinned: unknown kid");
  ok((await reason(await sign(claims()), expect(), { k1: new Uint8Array(31) })) === "unknown kid", "A-2: a pinned key that isn't 32 bytes: refused");
  const t = await sign(claims()), [h, p, s] = t.split(".");
  // (another payload under the same signature: the signature fails before the payload is read)
  const p2 = b64u(enc.encode(JSON.stringify(claims({ sub: "user_02OTHER" }))));
  ok((await reason(`${h}.${p2}.${s}`)) === "signature", "A-2: a payload swapped under the signature: signature");
  // (one bit of the signature's first byte flipped: always a change; overwriting its end with "AA" wasn't when the
  // last byte, S's top byte, was already 0, about one signature in 16)
  const s2 = Buffer.from(s, "base64url"); s2[0] ^= 1;
  ok((await reason(`${h}.${p}.${b64u(s2)}`)) === "signature", "A-2: a changed signature: signature");
}

// ---- A-3: the header: exactly {"alg":"EdDSA","kid":...}, nothing else
{
  ok((await reason(await sign(claims(), { header: '{"alg":"none","kid":"k1"}' }))) === "header", "A-3: alg none: header");
  ok((await reason(await sign(claims(), { header: '{"alg":"EdDSA","kid":"k1","typ":"JWT"}' }))) === "header", "A-3: an extra header field: header");
  ok((await reason(await sign(claims(), { header: '{"kid":"k1","alg":"EdDSA"}' }))) === "header", "A-3: the fields reordered: header");
  ok((await reason(await sign(claims(), { header: '{"alg": "EdDSA","kid":"k1"}' }))) === "header", "A-3: other whitespace: header");
}

// ---- A-4: the shape and the encodings, before anything is decoded
{
  ok((await reason(42)) === "not a string" && (await reason("a.b")) === "shape" && (await reason("a.b.c.d")) === "shape", "A-4: not a string, two or four parts: refused");
  ok((await reason("x".repeat(A.TOKEN_MAX_CHARS + 1))) === "too long", "A-4: over TOKEN_MAX_CHARS: too long");
  const [h, p, s] = (await sign(claims())).split(".");
  ok((await reason(`${h}=.${p}.${s}`)) === "header encoding", "A-4: padding: header encoding");
  ok((await reason(`${h}.${p}.${s}=`)) === "signature encoding", "A-4: a padded signature: signature encoding");
}

// ---- A-5: the claims: exactly control's set, one serialization, kind and v
{
  ok((await reason(await sign(claims({ extra: 1 })))) === "claims", "A-5: an extra claim: claims");
  const { hfp, ...noHfp } = claims();
  ok((await reason(await sign(noHfp))) === "claims", "A-5: a missing claim (hfp): claims");
  ok((await reason(await sign(claims({ kind: "agent" })))) === "kind", "A-5: another kind: kind");
  ok((await reason(await sign(claims({ v: 2 })))) === "kind", "A-5: another v: kind");
  ok((await reason(await sign(JSON.stringify(claims(), null, 1)))) === "payload", "A-5: the payload not in its one serialization: payload");
  ok((await reason(await sign(claims({ jti: "short" })))) === "jti", "A-5: a jti not of 22 base64url characters: jti");
}

// ---- A-6: the clock: at most ATTEST_LIFE_S long, ATTEST_SKEW_S of skew either way
{
  ok((await reason(await sign(claims({ iat: NOW, exp: NOW + 601 })))) === "lifetime", "A-6: longer than 600 s: lifetime");
  ok((await reason(await sign(claims({ iat: NOW, exp: NOW })))) === "lifetime", "A-6: exp not after iat: lifetime");
  ok((await reason(await sign(claims({ iat: NOW + 61, exp: NOW + 600 })))) === "issued in the future", "A-6: iat 61 s ahead: issued in the future");
  ok((await reason(await sign(claims({ iat: NOW + 60, exp: NOW + 600 })))) === "ok", "A-6: iat 60 s ahead: ok");
  ok((await reason(await sign(claims({ iat: NOW - 660, exp: NOW - 60 })))) === "expired", "A-6: expired 60 s ago: expired");
  ok((await reason(await sign(claims({ iat: NOW - 659, exp: NOW - 59 })))) === "ok", "A-6: expired 59 s ago: within the skew, ok");
}

// ---- A-7: what this approve is: the pairing's code and fingerprint, the approving person, this environment
{
  ok((await reason(await sign(claims()), expect({ code: "WXYZ-ABCD" }))) === "code", "A-7: another pairing's code: code");
  ok((await reason(await sign(claims()), expect({ hfp: "SHA256:other" }))) === "hfp", "A-7: another fingerprint: hfp");
  ok((await reason(await sign(claims()), expect({ sub: "user_02OTHER" }))) === "sub", "A-7: another person: sub");
  ok((await reason(await sign(claims({ sub: "user_01JABCDEFG " })))) === "sub", "A-7: sub compared exactly (a trailing space): sub");
  ok((await reason(await sign(claims({ aud: "https://sagebrush.space" })))) === "aud", "A-7: another environment's aud, even when not required: aud");
  ok((await reason(await sign(claims()), expect({ requireAud: true }))) === "aud", "A-7: no aud once aud is required: aud");
  ok((await reason(await sign(claims({ aud: AUD + "/" })))) === "aud", "A-7: aud compared exactly (a trailing slash): aud");
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
