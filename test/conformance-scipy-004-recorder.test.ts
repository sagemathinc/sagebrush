import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

// Pure guard simulations: this test neither imports reference libraries nor runs
// the target runtime. The Python suite launches the actual recorder in all four
// normal/optimized modes and checks both saved captures after each rejection.
test("scipy-004 recorder guards preserve captures under optimized Python", () => {
  execFileSync("python3", [join(__dirname, "../../test/conformance/scipy-004/test_record_guards.py")],
    { timeout: 90_000, stdio: "pipe" });
});
