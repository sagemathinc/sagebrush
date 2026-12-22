import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A module that replaces its own sys.modules entry while it runs (the lazy-module idiom) is imported as the
// replacement: CPython's _load_unlocked returns sys.modules[name] once the module's code has run, so the import,
// importlib.import_module, a from-import and the parent's attribute all give the same object.  Before, a submodule
// loaded from a file was imported as the superseded module (audit B2055 item 5).  The expected output is
// CPython 3.14.10's (python3 -I test/import_replaced_entry_cases.py, Dec 12), written here, not computed when the
// test runs.
const CLI = __dirname + "/../src/cli.js";
const CASES = __dirname + "/../../test/";

test("import: a module that replaced its own sys.modules entry is imported as the replacement, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES + "import_replaced_entry_cases.py"], { encoding: "utf8" }), [
    "file import: True 42",
    "file import_module: True True 42",
    "file dotted import: True 42",
    "file from-import: True 42",
    "meta_path import_module: True 7",
    "meta_path dotted: True True 7",
    "replaced package from-import: 42",
    "",
  ].join("\n"));
});

// (Sagebrush's own: the library's private submodule is the one registered under its private name, never a user's
// local `sagebrush` package of the same public name)
test("import: a local sagebrush package doesn't replace the library's private submodule", () => {
  const dir = mkdtempSync(join(tmpdir(), "import-replaced-local-"));
  try {
    mkdirSync(join(dir, "sagebrush"));
    writeFileSync(join(dir, "sagebrush", "__init__.py"), "");
    writeFileSync(join(dir, "sagebrush", "poly.py"), "");
    const src = "import sys\nsys.path.insert(0, " + JSON.stringify(dir) + ")\nimport sagebrush.poly, _sagebrush_lib\nprint(_sagebrush_lib.poly is sys.modules['_sagebrush_lib.poly'], _sagebrush_lib.poly is sagebrush.poly)\n";
    assert.equal(execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8" }), "True False\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
