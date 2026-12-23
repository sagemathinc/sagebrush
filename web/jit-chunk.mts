import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertNoCloudInputs } from "../scripts/check-no-server-imports.mjs";

// Bundle only the compiler. Substitute its imports from outside the chunk
// with the worker's bindings, passed as a single argument (web/lib-lazy.ts).
// No module loader, global registration or second copy of the runtime.
export async function jitChunk() {
  const here = import.meta.dir;
  const names = new Bun.Transpiler({ loader: "ts" }).scan(readFileSync(join(here, "jit-host.ts"))).exports;
  const result = await Bun.build({
    entrypoints: [join(here, "../src/jit/compiler.ts")],
    target: "browser",
    format: "cjs",
    minify: true,
    metafile: true,
    plugins: [{
      name: "jit-host",
      setup(build) {
        build.onResolve({ filter: /^(?:\.\.\/|\.\/state$)/ }, () => ({ path: "host", namespace: "jit" }));
        build.onLoad({ filter: /.*/, namespace: "jit" }, () => ({
          contents: names.map(n => `export const ${n} = jitHost.${n};`).join("\n"), loader: "js",
        }));
      },
    }],
  });
  const inputs = Object.keys(result.metafile.inputs);
  assertNoCloudInputs(inputs, "JIT compiler");
  for (const f of inputs) {
    if (f !== "jit:host" && !/(^|\/)jit\/[\w-]+\.ts$/.test(f))
      throw new Error(`unexpected compiler dependency: ${f}`);
  }
  // A pre chunk in the Other Python modules offline item. Its reference
  // lives outside the Python import table, so no mode or import preloads it.
  const bytes = Buffer.from(JSON.stringify(await result.outputs[0].text()));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, ref: { file: `lib/mod-jit.pre.${sha256.slice(0, 16)}.json`, sha256, size: bytes.length } };
}
