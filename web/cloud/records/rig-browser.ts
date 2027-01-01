// What a browser has of the site's own code for keys, for the second copy's test (test-second-copy.mjs): nothing here is served
import { e2eCore } from "../../workspace/e2e/core-ready.ts";
import { hpke } from "../../workspace/e2e/hpke.ts";
import { deriveEpochKeys } from "../../workspace/e2e/keys.ts";
import { openVolumeKey, volumeKeyPut } from "../../workspace/e2e/volume-wrap.ts";
import { fleetCore } from "../../workspace/fleet/install.ts";
import { E2EStore } from "../../sync/e2e-chain.ts";

export { deriveEpochKeys, E2EStore, e2eCore, fleetCore, hpke, openVolumeKey, volumeKeyPut };
export { keyFromSeed } from "../../workspace/fleet/core/ed25519.mjs";
export { b64, idOfBytes, newId, random, unb64 } from "../../workspace/fleet/core/bytes.mjs";
