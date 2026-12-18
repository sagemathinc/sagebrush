import { join, resolve } from "node:path";

const loader = join(import.meta.dir, "workspace", "cloud-core-wasm.ts");

// Without CLOUD_CORE_DEFINE the loader falls back to unverified bytes. Check each build's own
// outputs (including split chunks) before returning it, even for bundles outside the notices list.
export async function checkCloudCoreDefine(what: string, inputs: string[], outputs: Blob[], sha256: string): Promise<void> {
  if (!inputs.some((p) => resolve(p.split("?")[0]) === loader)) return;
  for (const output of outputs) if ((await output.text()).includes(sha256)) return;
  throw new Error(`${what} includes web/workspace/cloud-core-wasm.ts without the pinned SHA-256 (missing CLOUD_CORE_DEFINE)`);
}
