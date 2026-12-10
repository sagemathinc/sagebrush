import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

// Pure redaction checks of the NumPy/SciPy recorders' runtime reports: no
// reference library is imported and nothing is recorded.
test("recorders redact whole absolute paths, including paths with spaces", () => {
  execFileSync("python3", [join(__dirname, "../../test/conformance/test_recorder_redaction.py")],
    { timeout: 60_000, stdio: "pipe" });
});
