// The core's module, as a file this program carries: bun build --compile puts it into the executable (host/build.ts
// checks it against its pin first); from source it's the checkout's wasm/. Imported only by the saving process.
// @ts-ignore (a file, not a module)
import file from "../../../wasm/sagebrush-cloud-core.wasm" with { type: "file" };
import { useCoreModule, wasmCore } from "../../../web/workspace/cloud-core-wasm.ts";

/** Whether this core stores files over MAX_FILE_BYTES (Repo.parts): known without loading it. */
export const LARGE_FILES: boolean = true;

export async function loadCore() {
  useCoreModule(await Bun.file(file as unknown as string).arrayBuffer());
  return wasmCore;
}
