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

test("review round 1: rc values read as Matplotlib's, the defaults kept from when the patch was made", () => {
  const out = py(`
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt, io, re
from matplotlib import cycler
from matplotlib.patches import Rectangle, FancyArrow
def stroke(p):
    fig, ax = plt.subplots(); ax.add_patch(p)
    b = io.StringIO(); fig.savefig(b, format='svg'); s = b.getvalue(); plt.close(fig)
    return re.findall(r'<path d="M[^"]*Z"[^>]*?(stroke="[^"]*" stroke-width="[^"]*")', s)
for off in ('off', 'false', '0'):
    with matplotlib.rc_context({'patch.force_edgecolor': off, 'patch.edgecolor': 'red'}):
        r = Rectangle((0, 0), 1, 1); print(off, r.get_edgecolor(), stroke(r))
with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': 'C0', 'axes.prop_cycle': cycler(color=['magenta'])}):
    r = Rectangle((0.2, 0.2), .5, .5)
print(r.get_edgecolor(), stroke(r))
lst = [1.0, 0.0, 0.0]
with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': lst}):
    r = Rectangle((0, 0), 1, 1)
lst[0], lst[2] = 0.0, 1.0; print(r.get_edgecolor())
for e in ('12c7a4', '0.1, 0.3, 0.7'):
    with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': e}):
        print(Rectangle((0, 0), 1, 1).get_edgecolor())
for f in (True, False):
    with matplotlib.rc_context({'patch.edgecolor': 'red', 'patch.force_edgecolor': f}):
        a = FancyArrow(0, 0, 1, 1); x = a.get_edgecolor(); a.set_edgecolor(None); print(f, x, a.get_edgecolor())
print(FancyArrow(0, 0, 1, 1).get_edgecolor(), FancyArrow(0, 0, 1, 1, ec=None).get_edgecolor())
fig, ax = plt.subplots(); r = Rectangle((0, 0), 1, 1, label='r'); ax.add_patch(r)
with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': 'lime'}):
    h = ax.legend().legend_handles[0]; print(r.get_edgecolor(), h.get_edgecolor())
with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': 'red', 'patch.linewidth': 0}):
    r = Rectangle((0.2, 0.2), .5, .5)
print(r.get_linewidth(), stroke(r), Rectangle((0, 0), 1, 1).get_linewidth())
`);
  assert.equal(out, [
    "off (0.0, 0.0, 0.0, 0.0) []",
    "false (0.0, 0.0, 0.0, 0.0) []",
    "0 (0.0, 0.0, 0.0, 0.0) []",
    "(1.0, 0.0, 1.0, 1.0) ['stroke=\"#ff00ff\" stroke-width=\"1\"']",
    "(1.0, 0.0, 0.0, 1)",
    "(0.07058823529411765, 0.7803921568627451, 0.6431372549019608, 1.0)",
    "(0.1, 0.3, 0.7, 1)",
    "True (1.0, 0.0, 0.0, 1.0) (1.0, 0.0, 0.0, 1.0)",
    "False (1.0, 0.0, 0.0, 1.0) (1.0, 0.0, 0.0, 1.0)",
    "(0.0, 0.0, 0.0, 1.0) (0.0, 0.0, 0.0, 1.0)",
    "(0.0, 0.0, 0.0, 0.0) (0.0, 0.0, 0.0, 0.0)",
    "0.0 ['stroke=\"red\" stroke-width=\"0\"'] 1.0", ""].join("\n"));
});

test("review round 2: numeric bools, rc color strings, a ('none', alpha) default, negative widths, legend widths", () => {
  const out = py(`
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt, io, re
from matplotlib.patches import Rectangle
def svg(p):
    fig, ax = plt.subplots(); ax.add_patch(p)
    b = io.StringIO(); fig.savefig(b, format='svg'); s = b.getvalue(); plt.close(fig)
    return re.findall(r'<path d="M[^"]*Z"([^>]*)/>', s)
for f in (0.0, 1.0):
    with matplotlib.rc_context({'patch.force_edgecolor': f}):
        print(f, Rectangle((0, 0), 1, 1, ec='lime').get_edgecolor(), Rectangle((0, 0), 1, 1).get_edgecolor())
for e in ('(0.1, 0.3, 0.7)', '[0.1, 0.3, 0.7]', 'xkcd:sky blue'):
    with matplotlib.rc_context({'patch.edgecolor': e}):
        print(repr(matplotlib.rcParams['patch.edgecolor']), Rectangle((0, 0), 1, 1, ec='lime').get_edgecolor())
with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': ('none', 0.4), 'patch.linewidth': 5}):
    r = Rectangle((0.2, 0.2), .5, .5, fc='white', alpha=0.5)
print(r.get_edgecolor(), svg(r))
with matplotlib.rc_context({'patch.linewidth': -5}):
    r = Rectangle((0.2, 0.2), .5, .5, fc='white', ec='red')
print(r.get_linewidth(), svg(r))
for e in ('001', 'C00'):
    with matplotlib.rc_context({'patch.force_edgecolor': True, 'patch.edgecolor': e}):
        print(e, Rectangle((0, 0), 1, 1).get_edgecolor())
fig, ax = plt.subplots()
with matplotlib.rc_context({'patch.linewidth': 4}):
    r = Rectangle((0, 0), 1, 1, label='r'); ax.add_patch(r)
with matplotlib.rc_context({'patch.linewidth': 7}):
    h = ax.legend().legend_handles[0]
print(r.get_linewidth(), h.get_linewidth(), (h.set_edgecolor('blue'), h.get_linewidth())[1])
`);
  assert.equal(out, [
    "0.0 (0.0, 1.0, 0.0, 1.0) (0.0, 0.0, 0.0, 0.0)",
    "1.0 (0.0, 1.0, 0.0, 1.0) (0.0, 0.0, 0.0, 1.0)",
    "(0.1, 0.3, 0.7) (0.0, 1.0, 0.0, 1.0)",
    "(0.1, 0.3, 0.7) (0.0, 1.0, 0.0, 1.0)",
    "'xkcd:sky blue' (0.0, 1.0, 0.0, 1.0)",
    "(0.0, 0.0, 0.0, 0.0) [' fill=\"white\" fill-opacity=\"0.5\" stroke=\"none\" stroke-width=\"5\" stroke-opacity=\"0.5\"']",
    "-5.0 [' fill=\"white\" stroke=\"red\" stroke-width=\"5\"']",
    "001 (1.0, 1.0, 1.0, 1.0)",
    "C00 (0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1.0)",
    "4.0 4.0 4.0", ""].join("\n"));
});
