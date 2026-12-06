import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

// Plain node-tests CI discovers this wrapper; no target runtime or reference
// installation is needed for the AST gate and recorder guard simulations.
test("conformance operational scripts retain validation under optimized Python", () => {
  execFileSync("python3", [join(__dirname, "../../test/conformance_asserts.py")], { timeout: 30_000 });
  execFileSync("python3", [join(__dirname, "../../test/conformance_asserts_test.py")],
    { timeout: 90_000, stdio: "pipe" });
});
