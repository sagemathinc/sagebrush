import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

test("bar(log=), an Axes' properties where it is made, figure(num=), plot(drawstyle=) and contourf(origin=, extent=) as Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_wrong_5_cases.py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_wrong_5_cases.out"), "utf8").trimEnd().split("\n"));
});
