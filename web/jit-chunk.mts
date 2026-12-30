import { createHash } from "node:crypto";
import { join } from "node:path";
import { lazyCode } from "./lazy-code.mts";

// Bundle only the compiler, its imports from outside the chunk being the worker's bindings (web/jit-host.ts).
export async function jitChunk() {
  const here = import.meta.dir;
  const code = await lazyCode({
    entry: join(here, "../src/jit/compiler.ts"), host: join(here, "jit-host.ts"), name: "jitHost",
    outside: /^(?:\.\.\/|\.\/state$)/, own: /(^|\/)jit\/[\w-]+\.ts$/, what: "the JIT compiler",
  });
  // A pre chunk in the Other Python modules offline item. Its reference
  // lives outside the Python import table, so no mode or import preloads it.
  const bytes = Buffer.from(JSON.stringify(code));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, ref: { file: `lib/mod-jit.pre.${sha256.slice(0, 16)}.json`, sha256, size: bytes.length } };
}
