// Writes web/cloud/linux/sdk-surface.json: what the SDK that /linux/frame runs has, by name, from its package as published:
//   npm pack unkernel@VERSION && tar xzf unkernel-VERSION.tgz && bun web/cloud/linux/gen-sdk-surface.mjs package
// The tests hold the frame to it: test-linux-origin.mjs that each thing the frame asks of the SDK is there (and that this list is of the
// very file that is served, by its checksum), test-linux-frame.mjs that its stand-in for the SDK has nothing else. A call of something
// that isn't there, made with "?.", does nothing and says nothing.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "."), file = join(dir, "dist/web.mjs");
const sdk = await import(file), types = readFileSync(join(dir, "dist/_chunks/index.d.mts"), "utf8");
/** The members of an exported interface, in the package's own types. */
const members = (name) => {
  const from = types.indexOf(`export interface ${name} `), body = types.slice(types.indexOf("{\n", from) + 2, types.indexOf("\n}", from));
  if (from < 0) throw new Error(`no interface ${name}`);
  return [...body.replace(/\/\*\*[\s\S]*?\*\//g, "").matchAll(/^  (?:readonly )?([A-Za-z]\w*)[?(:]/gm)].map((m) => m[1]).sort();
};
const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
writeFileSync(new URL("./sdk-surface.json", import.meta.url), "{\n" + Object.entries({
  version,
  sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
  module: Object.keys(sdk).sort(),
  kernel: [...new Set([...Object.getOwnPropertyNames(sdk.WorkerKernel.prototype).filter((k) => k !== "constructor"), "exited", "started", "memoryMiB"])].sort(),
  pty: members("Pty"),
  process: members("Subprocess"),
  mount: members("Mount"),
}).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`).join(",\n") + "\n}\n");
console.log("wrote web/cloud/linux/sdk-surface.json");
