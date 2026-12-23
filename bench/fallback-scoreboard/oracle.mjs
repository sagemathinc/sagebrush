// Run in an activated CPython 3.14 venv. --install installs wheels there first.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { dir, here, hash, pin, rows } from "./common.mjs";

const { values } = parseArgs({ options: { runtime: { type: "string" }, install: { type: "boolean" } } });
if (values.runtime !== "python" || !process.env.VIRTUAL_ENV) throw Error("Use --runtime python inside a CPython 3.14 venv");
const { base, file, integrity } = pin();
const response = await fetch(base + file, { signal: AbortSignal.timeout(30000) });
if (!response.ok) throw Error("Lock HTTP " + response.status);
const bytes = await response.bytes();
if ("sha384-" + createHash("sha384").update(bytes).digest("base64") !== integrity) throw Error("Pyodide lock pin mismatch");
const { packages, info } = JSON.parse(Buffer.from(bytes));
const versions = Object.fromEntries(["numpy", "pandas", "matplotlib", "scipy", "sympy"].map(p => [p, packages[p].version]));
const python = join(process.env.VIRTUAL_ENV, "bin/python");
if (values.install) execFileSync(python, ["-m", "pip", "install", "--only-binary=:all:", "jupyter_client", "ipykernel",
  ...Object.entries(versions).map(([p, v]) => p + "==" + v)], { stdio: "inherit" });
const corpus = rows();
const result = JSON.parse(execFileSync(python, [join(here, "native.py")], {
  input: JSON.stringify({ versions, corpus }), stdio: ["pipe", "pipe", "inherit"], encoding: "utf8",
  env: { ...process.env, MPLBACKEND: "Agg", OPENBLAS_NUM_THREADS: "1" },
}));
const oracle = { generated: new Date().toISOString(), integrity, pyodide: base.split("/").at(-3),
  browser_python: info.python, versions, corpus_sha256: hash(JSON.stringify(corpus)), ...result };
writeFileSync(join(dir, "ORACLE.json"), JSON.stringify(oracle, null, 2) + "\n");
