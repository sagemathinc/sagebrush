import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Patch edges under rcParams patch.force_edgecolor and patch.edgecolor (issue #3968), as Matplotlib 3.11 gives them:
// the default edge is read when the patch is made (or its edge, fill or alpha set), so a patch made inside an
// rc_context keeps it after.
const root = join(__dirname, "..", "..");
const py = (code: string) =>
  execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", code],
    { encoding: "utf8", cwd: root });

test("patch.force_edgecolor: the default edge is rcParams' patch.edgecolor, got and drawn", () => {
  const out = py(`
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt, io
from matplotlib.patches import Rectangle, Circle
with matplotlib.rc_context({"patch.force_edgecolor": True, "patch.edgecolor": "red"}):
    r = Rectangle((0, 0), 1, 1); print(r.get_edgecolor())
    print(Rectangle((0, 0), 1, 1, alpha=0.5).get_edgecolor(), Rectangle((0, 0), 1, 1, ec='b').get_edgecolor())
print(r.get_edgecolor(), Rectangle((0, 0), 1, 1).get_edgecolor(), Rectangle((0, 0), 1, 1, fill=False).get_edgecolor())
with matplotlib.rc_context({"patch.edgecolor": "green"}):
    print(Rectangle((0, 0), 1, 1).get_edgecolor(), Circle((0, 0), 1, fill=False).get_edgecolor())
fig, ax = plt.subplots(); ax.add_patch(r)
b = io.StringIO(); fig.savefig(b, format='svg'); print('stroke="red"' in b.getvalue())
r.set_fill(False); print(r.get_edgecolor())
`);
  assert.equal(out, [
    "(1.0, 0.0, 0.0, 1.0)",
    "(1.0, 0.0, 0.0, 0.5) (0.0, 0.0, 1.0, 1)",
    "(1.0, 0.0, 0.0, 1.0) (0.0, 0.0, 0.0, 0.0) (0.0, 0.0, 0.0, 1.0)",
    "(0.0, 0.0, 0.0, 0.0) (0.0, 0.5019607843137255, 0.0, 1.0)",
    "True",
    "(0.0, 0.0, 0.0, 1.0)", ""].join("\n"));
});
