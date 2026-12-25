import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Two course-track gaps (#13136): Axes.legend(ncols=/ncol=) and Figure.patch, as matplotlib 3.11.1 has them.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("legend(ncols=/ncol=): matplotlib's column count (ncol when ncols is 1) and its error for 0; entries fill columns top to bottom, the first len % n one longer", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots()",
    "for i in range(5):",
    "    ax.plot([0, 1], [i, i + 1], label=f's{i}')",
    "for kw in (dict(ncol=2), dict(ncols=3), dict(ncol=2, ncols=3), dict(ncols=0), dict(ncols=10)):",
    "    try:",
    "        print(kw, ax.legend(**kw)._ncols)",
    "    except Exception as e: print(kw, type(e).__name__, e)",
    "def cols(fig):",
    "    s = fig._svg(); g = s[s.index('sb-legend'):]; g = g[:g.index('</g>')]",
    "    xs = {}",
    "    for x, y, t in re.findall(r'<text x=\"([^\"]*)\" y=\"([^\"]*)\"[^>]*>(s\\d)<', g): xs.setdefault(x, []).append(t)",
    "    return [xs[x] for x in sorted(xs, key=float)]",
    "ax.legend(ncol=2); print(cols(fig))",
    "ax.legend(ncols=3, loc='upper left'); print(cols(fig))",
    "ax.legend(); print(cols(fig))",
    "plt.close('all'); fig, ax = plt.subplots(); [ax.plot([0, 1], [i, i], label=f's{i}') for i in range(4)]; fig.legend(ncol=2); print(cols(fig))",
  ].join("\n"));
  assert.equal(out, [
    "{'ncol': 2} 2",
    "{'ncols': 3} 3",
    "{'ncol': 2, 'ncols': 3} 3",
    "{'ncols': 0} ValueError number sections must be larger than 0.",
    "{'ncols': 10} 10",
    "[['s0', 's1', 's2'], ['s3', 's4']]",
    "[['s0', 's1'], ['s2', 's3'], ['s4']]",
    "[['s0', 's1', 's2', 's3', 's4']]",
    "[['s0', 's1'], ['s2', 's3']]",
    "",
  ].join("\n"));
});

test("Figure.patch: the figure's background rectangle, its face the figure's facecolor (set_facecolor, set_alpha, set_visible), as matplotlib's", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots(); p = fig.patch",
    "print(type(p).__name__, p.get_facecolor(), p.get_edgecolor(), p.get_linewidth(), p.get_visible())",
    "p.set_facecolor('lightgray'); print(p.get_facecolor())",
    "print(re.findall(r'<rect[^>]*fill=\"(#d3d3d3)\"', fig._svg())[:1])",
    "p.set_alpha(0.5); print(p.get_facecolor())",
    "p.set_visible(False); print('#d3d3d3' in fig._svg(), p.get_visible())",
    "try: p.set_facecolor('notacolor')",
    "except ValueError: print('ValueError')",
  ].join("\n"));
  assert.equal(out, [
    "Rectangle (1.0, 1.0, 1.0, 1.0) (1.0, 1.0, 1.0, 1.0) 0.0 True",
    "(0.8274509803921568, 0.8274509803921568, 0.8274509803921568, 1.0)",
    "['#d3d3d3']",
    "(0.8274509803921568, 0.8274509803921568, 0.8274509803921568, 0.5)",
    "False False",
    "ValueError",
    "",
  ].join("\n"));
});

test("Codex review of #13138: Figure.patch's state as matplotlib 3.11.1 keeps it (one Rectangle; hidden in saves; alpha on face and edge, None restoring the color's own; colors copied; None resets; validation; the edge as made) and legend columns 2 font sizes apart, ncols=2.0 as 2", () => {
  // (each line matplotlib's value, an alpha of 1 printed as 1.0)
  const out = run("import io, matplotlib, matplotlib.pyplot as plt\nfrom matplotlib.patches import Rectangle\ndef corner(f, **kw):\n    b = io.BytesIO(); f.savefig(b, format='png', **kw); b.seek(0)\n    import matplotlib.image as mi; a = mi.imread(b); return tuple(int(round(v * 255)) for v in a[0][0])\nf = plt.figure(); p = f.patch; p.set_facecolor('red'); p.set_visible(False); print(1, corner(f))\nf = plt.figure(); p = f.patch; p.set_alpha(.5); print(2, corner(f, facecolor='blue'))\nf = plt.figure(); p = f.patch; p.set_facecolor((0, 1, 0, .7)); p.set_alpha(.25); p.set_alpha(None); print(3, p.get_facecolor())\nf = plt.figure(); p = f.patch; p.set_facecolor('none'); p.set_alpha(.5); p.set_alpha(.4); print(4, p.get_facecolor(), corner(f))\nf = plt.figure(); p = f.patch; p.set_edgecolor('red'); p.set_alpha(.25); print(5, p.get_edgecolor())\nf = plt.figure(); p = f.patch\nfor a in (1.5, '0.4'):\n    try: p.set_alpha(a)\n    except Exception as e: print(6, type(e).__name__)\nprint(6, p.get_alpha(), p.get_facecolor())\nf = plt.figure(); p = f.patch; c = [1, 0, 0]; p.set_facecolor(c); c[:] = [0, 1, 0]; print(7, p.get_facecolor(), corner(f))\nf = plt.figure(); p = f.patch; p.set_facecolor(None); p.set_edgecolor(None); print(8, p.get_facecolor(), p.get_edgecolor())\nf = plt.figure(); print(9, f.patch is f.patch, isinstance(f.patch, Rectangle))\nprint(10, plt.figure(edgecolor='red').patch.get_edgecolor())\nf = plt.figure(); plt.rcParams['figure.edgecolor'] = 'blue'; print(10, f.patch.get_edgecolor()); plt.rcParams['figure.edgecolor'] = 'white'\nplt.close('all'); fig, ax = plt.subplots(); [ax.plot([0, 1], [i, i], label=f's{i}') for i in range(5)]\nL = ax.legend(ncols=2.0); print(13, L._ncols)\n");
  assert.equal(out, "1 (255, 255, 255, 0)\n2 (0, 0, 255, 128)\n3 (0.0, 1.0, 0.0, 0.7)\n4 (0.0, 0.0, 0.0, 0.0) (255, 255, 255, 0)\n5 (1.0, 0.0, 0.0, 0.25)\n6 ValueError\n6 TypeError\n6 None (1.0, 1.0, 1.0, 1.0)\n7 (1.0, 0.0, 0.0, 1) (255, 0, 0, 255)\n8 (0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1.0) (0.0, 0.0, 0.0, 0.0)\n9 True True\n10 (1.0, 0.0, 0.0, 1.0)\n10 (1.0, 1.0, 1.0, 1.0)\n13 2.0\n");
  const gap = run("import re, matplotlib.pyplot as plt\nfor fs in (10, 20):\n    plt.close('all'); fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1]); ax.plot([0, 1], [1, 0])\n    ax.legend(['', 'b'], ncols=2, fontsize=fs, loc='upper left')\n    s = fig._svg(); g = s[s.index('sb-legend'):]; g = g[:g.index('</g>')]\n    xs = [float(x) for x in re.findall(r'<path d=\"M([-\\d.]+) ', g)]\n    tx = [float(x) for x in re.findall(r'<text x=\"([-\\d.]+)\"', g)]\n    print(fs, abs(xs[1] - tx[0] - 2 * fs * 100 / 72) < .02)\n");
  assert.equal(gap, "10 True\n20 True\n"); // (coordinates are written to 0.01)
});

test("Codex final review of #13138: a hidden patch saves transparent whatever facecolor; rcParams' savefig.facecolor takes the patch's alpha; set_fill(False) leaves no background; the Rectangle's own getters; the figure's edgecolor= from subplots, checked and copied; colors read as set", () => {
  // (each line matplotlib 3.11.1's value, an alpha printed as a float)
  const out = run("import io, matplotlib, matplotlib.pyplot as plt\nfrom matplotlib import cycler\ndef corner(f, **kw):\n    b = io.BytesIO(); f.savefig(b, format='png', **kw); b.seek(0)\n    import matplotlib.image as mi; a = mi.imread(b); return tuple(int(round(v * 255)) for v in a[0][0])\nf = plt.figure(); f.patch.set_visible(False); print(1, corner(f, facecolor='blue'))\nf = plt.figure(); f.patch.set_alpha(.5)\nwith matplotlib.rc_context({'savefig.facecolor': 'blue'}): print(2, corner(f))\nf = plt.figure(facecolor='red'); f.patch.set_fill(False); print(3, f.patch.get_fill(), f.patch.get_facecolor()[3], corner(f))\np = plt.figure().patch; print(4, p, p.get_xy(), p.get_width(), p.get_height(), p.get_fill())\nprint(5, plt.subplots(edgecolor='red')[0].patch.get_edgecolor())\ntry: plt.figure(edgecolor='badcolor'); print(6, 'ok')\nexcept ValueError: print(6, 'ValueError')\nc = [1, 0, 0]; f = plt.figure(edgecolor=c); c[:] = [0, 1, 0]; print(7, f.patch.get_edgecolor())\np = plt.figure().patch; p.set_alpha(False); print(8, p.get_facecolor())\np = plt.figure().patch; p.set_facecolor('C0')\nwith matplotlib.rc_context({'axes.prop_cycle': cycler(color=['red', 'blue'])}): print(9, p.get_facecolor())\nf = plt.figure(); f.patch.set_facecolor('none'); f.patch.set_alpha(.4); print(10, corner(f))\n");
  assert.equal(out, "1 (255, 255, 255, 0)\n2 (0, 0, 255, 128)\n3 False 0 (255, 255, 255, 0)\n4 Rectangle(xy=(0, 0), width=1, height=1, angle=0) (0, 0) 1 1 True\n5 (1.0, 0.0, 0.0, 1.0)\n6 ValueError\n7 (1.0, 0.0, 0.0, 1.0)\n8 (1.0, 1.0, 1.0, 0.0)\n9 (0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1.0)\n10 (255, 255, 255, 0)\n");
});
