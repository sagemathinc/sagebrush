import { createHash } from "node:crypto";
import { join } from "node:path";
import { algosParts } from "../scripts/algos-archive.mjs";
import { lazyCode } from "./lazy-code.mts";

/** The library files that are the packs' own (lib/_packs/), in no list a page starts with. */
export const isPack = (path: string) => path.startsWith("_packs/");

/** What a page fetches of the packs, each when it is first used: their index (lib/algos/index-<sha256>.json), which has the
 * code of `_algos` and `_skltree` and the SHA-256 of each area's module and of each Python file; and those,
 * lib/algos/<sha256>.wasm and .json.  The worker, and the page that fetches for the isolated runner, know the
 * index alone (its name and SHA-256), so that a pack adds nothing to them. */
export async function algosFiles(archive: Uint8Array, lib: Record<string, string>) {
  const here = import.meta.dir, files = new Map<string, Uint8Array>(), names: Record<string, string> = {};
  const put = (bytes: Uint8Array, type: string) => {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    files.set(`lib/algos/${sha256}.${type}`, bytes);
    return sha256;
  };
  const areas: Record<string, string> = {}, python: Record<string, string> = {};
  for (const [area, bytes] of Object.entries(algosParts(archive))) names[areas[area] = put(bytes, "wasm")] = area;
  for (const path of Object.keys(lib).filter(isPack).sort()) names[python[path] = put(Buffer.from(JSON.stringify(lib[path])), "json")] = path;
  const code = await lazyCode({
    entry: join(here, "../src/runtime/algos-chunk.ts"), host: join(here, "algos-host.ts"), name: "algosHost",
    outside: /^\.\/(?!algos$|skltree$)/, own: /(^|\/)src\/runtime\/(?:algos|algos-chunk|skltree)\.ts$/, what: "the packs' code",
  });
  const index = Buffer.from(JSON.stringify({ format: "sagebrush-algos", areas, python, code }));
  const sha256 = createHash("sha256").update(index).digest("hex"), file = `lib/algos/index-${sha256}.json`;
  files.set(file, index);
  return { files, ref: { file, sha256, size: index.length }, names };
}
