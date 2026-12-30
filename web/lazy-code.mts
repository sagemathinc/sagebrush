import { readFileSync } from "node:fs";
import { assertNoCloudInputs } from "../scripts/check-no-server-imports.mjs";

/** A part of the runtime as code to fetch when it is first used: `entry` bundled by itself, what it imports from outside
 * (`outside`, a path as it is written) replaced by the bindings of the worker that `host` names and web/lib-lazy.ts passes
 * as one argument, `name`.  No module loader, global registration or second copy of the runtime.  `own`: the files that may
 * be in it. */
export async function lazyCode({ entry, host, name, outside, own, what }: { entry: string; host: string; name: string; outside: RegExp; own: RegExp; what: string }): Promise<string> {
  const names = new Bun.Transpiler({ loader: "ts" }).scan(readFileSync(host)).exports;
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "cjs",
    minify: true,
    metafile: true,
    plugins: [{
      name: "host",
      setup(build) {
        build.onResolve({ filter: outside }, () => ({ path: "host", namespace: "worker" }));
        build.onLoad({ filter: /.*/, namespace: "worker" }, () => ({
          contents: names.map((n) => `export const ${n} = ${name}.${n};`).join("\n"), loader: "js",
        }));
      },
    }],
  } as any);
  const inputs = Object.keys((result as any).metafile.inputs);
  assertNoCloudInputs(inputs, what);
  for (const f of inputs) if (f !== "worker:host" && !own.test(f)) throw new Error(`unexpected dependency of ${what}: ${f}`);
  return result.outputs[0].text();
}
