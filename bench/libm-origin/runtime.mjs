// Loads our TypeScript straight from src/runtime: its imports name no file extension, and the package's type is
// commonjs, so Node has to be told both.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = new URL("../../", import.meta.url);
const RUNTIME = new URL("src/runtime/", ROOT).href;
registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.startsWith(RUNTIME) && name.startsWith(".")) {
      const url = new URL(name + ".ts", context.parentURL);
      if (existsSync(fileURLToPath(url))) name = url.href;
    }
    const found = next(name, context);
    return found.url.startsWith(RUNTIME) && found.url.endsWith(".ts") ? { ...found, format: "module-typescript" } : found;
  },
});
export const load = (name) => import(new URL(name + ".ts", RUNTIME).href);
