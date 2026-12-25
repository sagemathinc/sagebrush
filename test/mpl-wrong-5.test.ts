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

test("the view kept when autoscaling is turned off, contours on reversed log axes and of arrays changed later, as Matplotlib 3.11.1's", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, "mpl_wrong_5_view_cases.py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(got.trimEnd().split("\n"), readFileSync(join(TEST, "mpl_wrong_5_view_cases.out"), "utf8").trimEnd().split("\n"));
});

test("what is not supported among them is refused by name, never drawn as something else", () => {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", `
import matplotlib.pyplot as plt
def refused(f):
    try: f()
    except NotImplementedError as e: print("refused", e)
for style in ("default", "steps", "steps-post"):
    refused(lambda: plt.plot(b"12", [3], ds=style))
    refused(lambda: plt.plot([3], b"12", ds=style))
for name, value in (("zmargin", .2), ("zinverted", True), ("zbound", (2, 3)), ("proj_type", "ortho"), ("autoscalez_on", False), ("focal_length", 2)):
    refused(lambda: plt.figure().add_subplot(projection="3d", **{name: value}))
print("done")
`], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, 13);
  got.slice(0, 6).forEach((line) => assert.match(line, /^refused plot: bytes as x or y/));
  got.slice(6, 12).forEach((line, i) => assert.ok(line.startsWith("refused " + ["Axes3D.set_zmargin", "Axes3D.set_zinverted", "Axes3D.set_zbound", "Axes3D.set_proj_type", "Axes3D.set_autoscalez_on", "focal_length="][i]), line));
});
