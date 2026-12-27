// The areas of the packs' kernels, and which of them have a kernel and so a wasm module: read by scripts/packs.mjs, which
// writes each area's table, and by scripts/build-algos.mjs, which builds the modules (so this file is part of their
// source: scripts/wasm-modules.mjs SOURCE_PATHS).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The areas, each with what it is, by name. */
export function areas(at = root) {
  const { "//": _, ...all } = JSON.parse(readFileSync(join(at, "engine/algo-host/areas.json"), "utf8"));
  return Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The kernels of an area: the files beside its lib.rs, and the constants in each. */
export function kernels(at, area) {
  const src = join(at, "engine", `algos-${area}`, "src");
  if (!existsSync(src)) return [];
  return readdirSync(src).filter((f) => f.endsWith(".rs") && f !== "lib.rs").sort().map((f) => ({
    mod: f.slice(0, -3),
    rows: [...readFileSync(join(src, f), "utf8").matchAll(/^pub\s+const\s+(\w+)\s*:\s*(?:algohost\s*::\s*)?Kernel\s*=/gm)].map((m) => m[1]),
  }));
}
/** The areas that have a kernel, and so a module. */
export const madeAreas = (at = root) => Object.keys(areas(at)).filter((a) => kernels(at, a).length > 0);
