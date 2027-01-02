// End-to-end sync's code for the page, a chunk of its own (sagebrush-e2e.js, built by web/build.ts): this browser's E2E
// device (e2e/device-keys.ts) and the sealing kit the sync client takes (sync-seal.ts). Fetched only for an account whose
// sync is end-to-end encrypted (sync-e2e.ts), and for "Sign out everywhere…" (account.ts), whose dialog lists that
// account's command-line devices, so a page without them carries none of this code.
export { begunHere, DeviceKeys, DeviceKeysError, forgetKeys, forgetLost, resetDevice, startOverEnrollment } from "./e2e/device-keys";
export { AccountRecord, forgetRecord, keptRecord, RecordError } from "./e2e/account-record";
export { verifyStrict } from "./e2e/core/sealed-prims.mjs";
export { openAll, removeBrowser, sealAgain, TURNS, unfinished, VolumeKeys, waitsForRemoval } from "./e2e/volume-keys";
export { HOST_VOLUME_ID } from "./e2e/volume-key.mjs";
export { hostSecret, openHostSecret } from "./e2e/host-secret";
export { mintDocCek, unwrapDocCek } from "./e2e/doc-cek";
export { sealOps, sopsItem, envHashOf, verifyRow, PULL_START, SealedHalt, sealFile, openFile, sealedSize } from "./sync-seal";
export { openSignOutEverywhere } from "./sign-out-everywhere";
