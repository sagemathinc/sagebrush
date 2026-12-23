import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = __dirname + "/../../";

/** The source of a top-level function of a Python file. */
function pyFunction(source: string, name: string): string {
  const m = source.match(new RegExp(`^def ${name}\\(.*\\n(?:(?:[ \\t].*)?\\n)*`, "m"));
  assert.ok(m, `no function ${name}`);
  return m[0];
}

// The MCP server runs on CPython with the native extension (engine/py/test_mcp.py). Its factor tool reads the
// Sage layer's Factorization, which is the same Python here: run the function's own source on it.
test("the MCP server's factor data: the unit and the factors of the Sage layer's Factorization", () => {
  const server = readFileSync(ROOT + "engine/py/python/sagebrush/mcp_server.py", "utf8");
  const dir = mkdtempSync(join(tmpdir(), "mcp-factor-"));
  try {
    const script = join(dir, "case.py");
    writeFileSync(script, [
      "import json, sys, types, sage_all",
      "sys.modules['sagebrush'] = types.ModuleType('sagebrush')",
      "sys.modules['sagebrush.sage'] = sage_all",
      "def unproven(assumes): return assumes",
      pyFunction(server, "_status"),
      pyFunction(server, "_factor_data"),
      "for n in (-12, 360, 1, -1, 7, -(2**61 - 1)):",
      "    print(json.dumps(_factor_data(n)))",
    ].join("\n") + "\n");
    const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", script], { encoding: "utf8" });
    const rows = out.trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(rows.map((r) => [r.result.n, r.result.unit, r.result.factors, r.text, r.status]), [
      ["-12", -1, [["2", 2], ["3", 1]], "-1 * 2^2 * 3", "proven"],
      ["360", 1, [["2", 3], ["3", 2], ["5", 1]], "2^3 * 3^2 * 5", "proven"],
      ["1", 1, [], "1", "proven"],
      ["-1", -1, [], "-1", "proven"],
      ["7", 1, [["7", 1]], "7", "proven"],
      ["-2305843009213693951", -1, [["2305843009213693951", 1]], "-1 * 2305843009213693951", "proven"],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
