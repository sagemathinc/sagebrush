// ci: none (the core choice of the cloud drive's fault rows, test-cloud-two-tabs.mjs; tested by test-cloud-core-pick.mjs;
// not shipped)
// Which core the fault rows run on, from what the run sees: no file system and no git here, so every case is a test.
//   - CLOUD_CORE=<module> when set (any module: a stand-in, the Wasm core, or one that re-exports it);
//   - else the Wasm core when wasm/sagebrush-cloud-core.wasm is:
//       its pin's bytes (length and SHA-256);
//       or, under CI with the pins pending (they record another source's build: every pull request that changes the
//       core, and master until its pin commit), this run's fresh build, the case scripts/wasm-artifact.mjs's pin policy
//       installs and labels "fresh" (CI's wasm-modules step installs only a verified artifact or the published pins);
//       or a local build whose sidecar matches, under SAGEBRUSH_WASM_LOCAL=1 (scripts/wasm-modules.mjs runMode);
//   - else the stand-in (cloud-core-mock.ts), outside CI only, and not when SAGEBRUSH_WASM_LOCAL=1 asks for a local build
//     that isn't there or has no matching sidecar (node scripts/wasm-pins.mjs --mark-local): that fails the run. Under CI a missing module, or bytes that are neither the
//     pin's nor a fresh build under pending pins, fail the run.
// `bytes` is { sha256, bytes } of the module as read once by the runner (null when missing); `pin` is pins.json's entry
// (undefined when a pending pin omits the module); `pinsState` is "current" or "pending" (wasm-modules.mjs readPins);
// `local` says whether a local build's sidecar matches these bytes.

export const WASM_NAME = "sagebrush-cloud-core.wasm";

/** { core: "override" | "wasm" | "stand-in" | null, label }; core null means the run must fail. */
export function pickCore({ env = {}, bytes = null, pin, pinsState = "pending", local = false }) {
  if (env.CLOUD_CORE) return { core: "override", label: `CLOUD_CORE=${env.CLOUD_CORE}` };
  const ci = env.CI === "true";
  const short = bytes ? bytes.sha256.slice(0, 16) : "";
  if (bytes && pin && bytes.sha256 === pin.sha256 && bytes.bytes === pin.bytes) {
    return { core: "wasm", label: `the Wasm core, the pinned wasm/${WASM_NAME} (sha256 ${short})` };
  }
  if (bytes && ci && pinsState === "pending") {
    return { core: "wasm", label: `the Wasm core, this run's fresh build of wasm/${WASM_NAME} (sha256 ${short}; the pins are pending: ${pin ? "another source's build" : "no pin yet"})` };
  }
  if (bytes && local && env.SAGEBRUSH_WASM_LOCAL === "1" && !ci) {
    return { core: "wasm", label: `the Wasm core, a local build of wasm/${WASM_NAME} (sha256 ${short}, SAGEBRUSH_WASM_LOCAL=1)` };
  }
  const why = !bytes ? "missing (node scripts/wasm-fetch.mjs gets it)"
    : !pin ? "not pinned yet, and the run isn't CI's fresh build"
    : "not its pin (node scripts/wasm-fetch.mjs --force)";
  if (ci) return { core: null, label: `none: under CI the Wasm core is required (pinned, or this run's fresh build under pending pins), and wasm/${WASM_NAME} is ${why}` };
  if (env.SAGEBRUSH_WASM_LOCAL === "1") return { core: null, label: `none: SAGEBRUSH_WASM_LOCAL=1 asks for a local build, and wasm/${WASM_NAME} is ${bytes && pin ? "neither its pin nor marked as one (node scripts/wasm-pins.mjs --mark-local)" : why}` };
  return { core: "stand-in", label: `the stand-in (cloud-core-mock.ts): wasm/${WASM_NAME} is ${why}` };
}
