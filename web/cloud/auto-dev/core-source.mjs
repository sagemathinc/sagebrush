// Core's own wasm source of a commit (scripts/wasm-modules.mjs sourceOf), computed by THIS checkout's core code, for
// pins.mjs.  Run as a child process with no secrets in its environment (pins.mjs's coreSourceOf): it reads git
// objects only, and prints the 64 hex digits or nothing.
//   node web/cloud/auto-dev/core-source.mjs <root> <rev>
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const [root, rev] = process.argv.slice(2);
if (!root || !isAbsolute(root) || !/^[0-9a-f]{40}$/.test(rev ?? "")) process.exit(2);
const { sourceOf } = await import(pathToFileURL(join(root, "scripts", "wasm-modules.mjs")).href);
const s = sourceOf(root, rev);
if (typeof s === "string" && /^[0-9a-f]{64}$/.test(s)) process.stdout.write(s + "\n");
else process.exit(1);
