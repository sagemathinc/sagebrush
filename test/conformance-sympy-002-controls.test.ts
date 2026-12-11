import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

// The reference-only preflight of observer-controls.py on read-only fixtures (#4279). A stand-in
// interpreter replays golden.json, so this needs neither SymPy nor the target runtime; the Python
// suite runs the preflight with normal and optimized Python and checks no fixture is written.
test("sympy-002 reference-only preflight accepts read-only fixtures and rejects altered ones", () => {
  execFileSync("python3", [join(__dirname, "../../test/conformance/sympy-002/test_observer_reference_only.py")],
    { timeout: 90_000, stdio: "pipe" });
});
