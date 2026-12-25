// ci: checks.3 order=164 runner=bun
// The notebook factory keeps its public types (factory-types.ts): createNotebook takes an HTMLElement and returns a
// Notebook. Its JSDoc must stand right before it: with a helper in between, any argument is taken.
//   bun web/notebook/test-factory-types.mjs
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const r = spawnSync(fileURLToPath(new URL("../../node_modules/.bin/tsc", import.meta.url)), ["--ignoreConfig", "--noEmit", "--allowJs", "--checkJs", "false", "--strict", "false", "--skipLibCheck", "--target", "es2023", "--module", "nodenext", "--moduleResolution", "nodenext",
  "--allowImportingTsExtensions", "--types", "node", fileURLToPath(new URL("factory-types.ts", import.meta.url))], { encoding: "utf8", timeout: 120000 });
// (only this file: the notebook imports the whole page, whose own errors are other checks\x27)
const errors = `${r.stdout}${r.stderr}`.split("\n").filter((l) => /factory-types\.ts|^error/.test(l));
const ran = r.status === 0 || /error TS/.test(r.stdout);
console.log(ran && !errors.length ? "ok: the notebook factory\x27s types hold" : "FAIL: " + (errors.join("\n") || r.stderr || "tsc did not run"));
process.exit(ran && !errors.length ? 0 : 1);
