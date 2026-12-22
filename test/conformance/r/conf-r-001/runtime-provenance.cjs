// Read only the loader's in-memory record of sources it actually executed.
// No source files are reread and no Git, network or environment profile is consulted.
const { createHash } = require("node:crypto");
const { dirname, join } = require("node:path");
const { R } = require(join(dirname(process.argv[1]), "compile.js"));
process.on("exit", () => {
  const modules = {};
  let invalid = false;
  for (const info of R.scripts.values()) {
    if (!info.module) continue;
    const mod = info.globals?.deref();
    const name = mod?.__name__;
    if (typeof name !== "string" || (name !== "_rill" && !name.startsWith("_rill."))) continue;
    if (!Array.isArray(info.lines) || !info.lines.every(s => typeof s === "string") || modules[name]) {
      invalid = true;
      continue;
    }
    modules[name] = createHash("sha256").update(info.lines.join("\n")).digest("hex");
  }
  process.stdout.write("CONF_R_RUNTIME " + JSON.stringify({ schema: 1, invalid, modules }) + "\n");
});
