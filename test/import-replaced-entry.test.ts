import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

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
    "meta_path import: True 7",
    "",
  ].join("\n"));
});
