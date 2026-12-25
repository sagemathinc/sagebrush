// The fleet core's pure functions that sealed ops and volume keys use (e2e/sealed-op.mjs, e2e/volume-key.mjs, volume-wrap.ts, and the sync server's check of a sealed op's
// signature and hash), named here so that nothing outside e2e/core/ names the fleet core itself. A caller outside the
// E2E code installs the core's backend first, through e2e/core-ready.ts.
import { canonText, parseCanonical } from "../../fleet/core/canonical.mjs";
import { b64, enc, idOfBytes, random, sha256, sha256b64, unb64 } from "../../fleet/core/bytes.mjs";
import { crypto } from "../../fleet/core/crypto.mjs";
import { verifyStrict } from "../../fleet/core/ed25519.mjs";

export { b64, canonText, enc, idOfBytes, parseCanonical, random, sha256, sha256b64, unb64, verifyStrict };
/** The installed backend's HKDF-SHA256 and HMAC-SHA256 (cli-join.mjs). */
export const hkdf = (ikm, salt, info, length) => crypto().hkdf(ikm, salt, info, length);
export const hmacSha256 = (key, data) => crypto().hmacSha256(key, data);
