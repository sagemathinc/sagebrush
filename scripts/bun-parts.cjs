// In the executable that Bun makes (scripts/build-cli.mjs --bun), at the top of its entry and of its bundle, so in each
// of its threads: where the files in it are, the native engine it carries, and the memory a program may take.
{
  // (they can be required and read whole, but not opened, and have no real path)
  const { join } = require("node:path"), parts = process.platform === "win32" ? "B:\\~BUN\\root" : "/$bunfs/root";
  globalThis.__SAGEBRUSH_PARTS__ = parts;
  // (its own engine only, whatever the environment says: src/runtime/native-load.ts loadCarriedAddon)
  globalThis.__SAGEBRUSH_ADDON_PIN__ = {};
  globalThis.__SAGEBRUSH_ADDON_BYTES__ = () => require("node:fs").readFileSync(join(parts, "sagebrush.node"));
  // (all of the computer's memory, or a container's limit where there is one, as the launcher gives it on Node; less where
  // the person set --max-old-space-size or --max-heap-size, as Node takes them from NODE_OPTIONS)
  const total = require("node:os").totalmem(), cap = Number(process.constrainedMemory?.() || 0);
  const mine = cap > 0 ? Math.min(total, cap) : total;
  const set = [...String(process.env.NODE_OPTIONS ?? "").matchAll(/(?:^|\s)--max[-_](?:old[-_]space|heap)[-_]size[=\s](\d+)(?=\s|$)/g)].at(-1);
  globalThis.__SAGEBRUSH_MEMORY__ = Number(set?.[1]) > 0 ? Math.min(mine, Number(set[1]) * 2 ** 20) : mine;
}
