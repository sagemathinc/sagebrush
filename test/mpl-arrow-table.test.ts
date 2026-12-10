import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Axes.arrow and Axes.table against Matplotlib 3.11.1: each line below is what CPython with Matplotlib 3.11.1
// (python3 -I, Agg) prints for the same program, except the refusals, marked, where Sagebrush raises
// NotImplementedError instead.
const root = join(__dirname, "..", "..");
const py = (code: string, env: Record<string, string> = {}) =>
  execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-c", code],
    { encoding: "utf8", cwd: root, env: { ...process.env, ...env } });
const pre = `
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt, numpy as np, io, warnings
warnings.simplefilter("ignore")
def tr(f):
    try: return repr(f())
    except Exception as e: return "%s: %s" % (type(e).__name__, e)
`;

test("Text font sizes: named sizes, at least 1 point; the aliases", () => {
  const out = py(pre + `
from matplotlib.text import Text
print(Text(text='sample', fontsize='large').get_text(), Text(fontsize='large').get_fontsize(), Text(fontsize=0.5).get_fontsize())
print(tr(lambda: Text(fontsize='huge')))
print(Text(size=3).get_fontsize(), Text(ha='right').get_ha(), Text(c='r').get_color())
`);
  assert.equal(out, [
    "sample 12.0 1.0",
    "ValueError: Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None",
    "3.0 right r", ""].join("\n"));
});

test("table font sizes: fontsize=, named sizes, the automatic size; a huge size refused, not a hang", () => {
  const out = py(pre + `
fig, ax = plt.subplots(); t = ax.table(cellText=[['x']], fontsize=23)
print(t[0, 0].get_fontsize(), (t.set_fontsize('small'), t[0, 0].get_fontsize())[1], (t.set_fontsize(.5), t[0, 0].get_fontsize())[1])
fig, ax = plt.subplots(); t = ax.table(cellText=[['x' * 30, 'y']]); t[0, 0].set_fontsize(30.5)
fig.canvas.draw(); print(t[0, 0].get_fontsize(), t[0, 1].get_fontsize())
fig, ax = plt.subplots(); t = ax.table(cellText=[['x']]); t[0, 0].set_fontsize(2**60)
print(tr(lambda: fig.canvas.draw()))  # (refusal: Matplotlib's FreeType raises)
print(tr(lambda: fig.savefig(io.StringIO(), format='svg')))
`);
  assert.equal(out, [
    "23.0 8.33 1.0",
    "7.5 7.5",
    "NotImplementedError: table text of font size 1.15292e+18 at 100 dpi is not in Sagebrush yet",
    "NotImplementedError: table text of font size 1.15292e+18 at 100 dpi is not in Sagebrush yet", ""].join("\n"));
});

test("tables: one Axes only, live artist lists, hidden ones not laid out, text positions, label checks", () => {
  const out = py(pre + `
fig, (a, b) = plt.subplots(2); t = a.table(cellText=[['x']]); print(tr(lambda: b.add_table(t)), len(a.tables), len(b.tables))
fig, ax = plt.subplots(); P, T = ax.patches, ax.tables; ax.arrow(0, 0, 1, 0); ax.table(cellText=[['x']])
P2, T2 = ax.patches, ax.tables; print(len(P), len(T), end=" "); ax.clear(); print(len(P2), len(T2), repr(P))
fig, ax = plt.subplots(); t = ax.table(cellText=[['1']], loc='center', visible=False); fig.canvas.draw(); print(t[0, 0].get_xy())
fig, ax = plt.subplots(); t = ax.table(cellText=[['text']], cellLoc='left', bbox=[.1, .2, .8, .5]); fig.canvas.draw()
print(tuple(round(float(v), 6) for v in t[0, 0].get_text().get_position()))
fig, ax = plt.subplots(); t = ax.table(cellText=[['text', 'r'], ['c', 'x']], cellLoc='center', colLabels=['a', 'b'], rowLabels=['p', 'q'], loc='upper left'); fig.canvas.draw()
print(sorted((k, tuple(round(float(v), 6) for v in c.get_text().get_position())) for k, c in t.get_celld().items() if k[1] >= 0))
t[1, 0].get_text().set_color((1, 0, 0, .25)); s = io.StringIO(); fig.savefig(s, format='svg'); print('fill-opacity="0.25"' in s.getvalue())
fig, ax = plt.subplots(); fig.clear(); print(tr(lambda: plt.sca(ax)))
fig, (a, b) = plt.subplots(2, sharex=True); a.set_xlim(1, 3, auto=False, emit=False); print(a.get_autoscalex_on(), b.get_autoscalex_on())
a.set_xlim(1, 3); print(a.get_autoscalex_on(), b.get_autoscalex_on())
`);
  assert.equal(out, [
    "ValueError: Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes which is not supported 1 0",
    "1 1 0 0 <Axes.ArtistList of 0 patches>",
    "(0, 0)",
    "(169.28, 219.12)",
    "[((0, 0), (213.92, 406.674667)), ((0, 1), (461.92, 406.674667)), ((1, 0), (213.92, 390.008)), ((1, 1), (461.92, 390.008)), ((2, 0), (213.92, 373.341333)), ((2, 1), (461.92, 373.341333))]",
    "True",
    "ValueError: Axes has not been added yet",
    "False True",
    "False False", ""].join("\n"));
});

test("tables of DataFrames: mixed dtypes, a subclass, the label conflict named as Matplotlib names it", () => {
  const out = py(pre + `
import sys; sys.path.insert(0, ${JSON.stringify(join(root, "optional", "pandas", "py"))})
import pandas as pd
cells = lambda t: sorted((k, c.get_text().get_text()) for k, c in t.get_celld().items())
fig, ax = plt.subplots()
print(cells(ax.table(cellText=pd.DataFrame({'name': ['a', 'b'], 'n': [1, 2]}))))
class D(pd.DataFrame): pass
print(cells(ax.table(cellText=D([[4, 5]], columns=['a', 'b'], index=['r']))))
print(cells(ax.table(cellText=pd.DataFrame({'a': [1, 2], 'b': [1.5, 2.0]}))))
print(tr(lambda: ax.table(cellText=pd.DataFrame({'a': [1]}), rowLabels=['x'], colLabels=['y'])))
`);
  assert.equal(out, [
    "[((0, 0), 'name'), ((0, 1), 'n'), ((1, -1), '0'), ((1, 0), 'a'), ((1, 1), '1'), ((2, -1), '1'), ((2, 0), 'b'), ((2, 1), '2')]",
    "[((0, 0), 'a'), ((0, 1), 'b'), ((1, -1), 'r'), ((1, 0), '4'), ((1, 1), '5')]",
    "[((0, 0), 'a'), ((0, 1), 'b'), ((1, -1), '0'), ((1, 0), '1.0'), ((1, 1), '1.5'), ((2, -1), '1'), ((2, 0), '2.0'), ((2, 1), '2.0')]",
    "ValueError: rowLabels cannot be used alongside Pandas DataFrame", ""].join("\n"));
});

test("arrows: NaN closes the path, set_data keeps the limits, get_xy is the path's, style arguments", () => {
  const out = py(pre + `
fig, ax = plt.subplots()
print(tr(lambda: ax.arrow(*[np.float32(v) for v in (.2, .3, .4, .5)], width=np.float32(.1))))  # (refusal)
print(ax.arrow(0, 0, float('nan'), 0).get_path().vertices.shape, ax.arrow(0, 0, 1, 0).get_path().vertices.shape)
fig, ax = plt.subplots(); a = ax.arrow(0, 0, 1, 0); l0 = ax.get_xlim(); a.set_data(x=10, dx=2); print(l0 == ax.get_xlim(), ax.get_xlim())
a = ax.arrow(0, 0, 1, 1); p = a.get_path(); a.get_xy()[0, 0] = 99; print(p.vertices[0, 0])
print(tr(lambda: ax.arrow(0, 0, 1, 0, alpha=2)), tr(lambda: ax.arrow(0, 0, 1, 0, alpha='x')))
print(ax.arrow(0, 0, 1, 0, linewidth=2, lw=3).get_linewidth(), ax.arrow(0, 0, 1, 0, ec='r', edgecolor='b').get_edgecolor(),
      ax.arrow(0, 0, 1, 0, color='g', facecolor='b').get_facecolor(), ax.arrow(0, 0, 1, 0, color='g', fc='b').get_facecolor())
a = ax.arrow(0, 0, 1, 0); a.set_edgecolor(None); print(a.get_edgecolor())
`);
  assert.equal(out, [
    "NotImplementedError: FancyArrow of float32 values is not in Sagebrush yet",
    "(9, 2) (8, 2)",
    "True (np.float64(-0.050225), np.float64(1.054725))",
    "99.0",
    "ValueError: alpha (2) is outside 0-1 range TypeError: alpha must be numeric or None, not <class 'str'>",
    "3.0 (1.0, 0.0, 0.0, 1) (0.0, 0.5, 0.0, 1) (0.0, 0.0, 1.0, 1)",
    "(0.0, 0.0, 0.0, 1.0)", ""].join("\n"));
});

test("arrows: a refused set_data leaves the arrow as it was (#4518)", () => {
  const out = py(pre + `
fig, ax = plt.subplots()
for kw in (dict(x=20, dx=np.float32(2)), dict(y=5, dy=np.array([1.])), dict(x=3, width=np.float32(.1)),
           dict(dx=4, head_width=np.array([.1, .2])), dict(dy=6, head_length=np.complex128(1)), dict(x=np.float32(1))):
    a = ax.arrow(0, 0, 1, 0); v0 = a.get_xy().tolist()
    print(tr(lambda: a.set_data(**kw)), a.get_xy().tolist() == v0, end=" ")  # (refusal)
    a.set_data(y=2); print(tuple(round(float(v), 5) for v in a.get_xy()[0]))
`);
  assert.equal(out, [
    "NotImplementedError: FancyArrow of float32 values is not in Sagebrush yet True (1.0045, 2.0)",
    "NotImplementedError: FancyArrow of float64 values is not in Sagebrush yet True (1.0045, 2.0)",
    "NotImplementedError: FancyArrow of float32 values is not in Sagebrush yet True (1.0045, 2.0)",
    "NotImplementedError: FancyArrow of float64 values is not in Sagebrush yet True (1.0045, 2.0)",
    "NotImplementedError: FancyArrow of complex128 values is not in Sagebrush yet True (1.0045, 2.0)",
    "NotImplementedError: FancyArrow of float32 values is not in Sagebrush yet True (1.0045, 2.0)", ""].join("\n"));
});

test("table pixels: partial edges unfilled, under plotted data, negative widths drawn", () => {
  {
    const out = py(pre + `
def png(fig):
    b = io.BytesIO(); fig.savefig(b, format='png'); b.seek(0); return plt.imread(b)
def pix(fig, name, pts):
    im = png(fig)
    return [tuple(int(round(float(v) * 255)) for v in im[y, x][:3]) for x, y in pts]
def mk():
    fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.25, .25, .5, .5]); return fig, ax
for e in ("horizontal", "open", "vertical", "closed", "BRT"):
    fig, ax = mk(); ax.table(cellColours=[['red']], bbox=[.2, .2, .6, .6], edges=e)
    print(e, pix(fig, "e" + e, [(200, 200), (150, 230), (230, 150)]))
fig, ax = mk(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.table(cellColours=[['red']], bbox=[.2, .2, .6, .6]); ax.plot([0, 1], [.5, .5], 'b', lw=6)
print("line", pix(fig, "z1", [(200, 200), (200, 180)]))
fig, ax = mk(); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
ax.table(cellColours=[['red']], bbox=[.2, .2, .6, .6]); ax.arrow(0, .5, 1, 0, width=.05, color='b')
print("arrow", pix(fig, "z2", [(200, 200), (200, 170)]))
fig, ax = mk(); ax.table(cellColours=[['red', 'lime']], colWidths=[-.5, .2], loc='center')
a = png(fig)[:, :, :3]
print("negative", int(((a[:, :, 0] > .9) & (a[:, :, 1] < .1) & (a[:, :, 2] < .1)).sum()) > 0)
`);
    assert.equal(out, [
      "horizontal [(255, 255, 255), (255, 255, 255), (255, 255, 255)]",
      "open [(255, 255, 255), (255, 255, 255), (255, 255, 255)]",
      "vertical [(255, 255, 255), (255, 255, 255), (255, 255, 255)]",
      "closed [(255, 0, 0), (255, 0, 0), (255, 0, 0)]",
      "BRT [(255, 0, 0), (255, 0, 0), (255, 0, 0)]",
      "line [(0, 0, 255), (255, 0, 0)]",
      "arrow [(0, 0, 255), (255, 0, 0)]",
      "negative True", ""].join("\n"));
  }
});

test("review rows: xkcd text colours kept, hidden table text, arrow vertices edited, ec=None, auto=None per Axes", () => {
  const out = py(pre + `
from matplotlib.text import Text
print(Text(text='sample', color='xkcd:azure').get_text(), tr(lambda: Text(color='notacolour')).split(':')[0])
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.5, .25, .3, .5])
t = ax.table(cellText=[['x']], colWidths=[.00999999999999998]); c = t[0, 0]; c.get_text().set_visible(False)
c.set_fontsize(2**60); fig.canvas.draw(); print(c.get_fontsize())
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.5, .25, .3, .5])
t = ax.table(cellText=[['x']], colWidths=[.009]); c = t[0, 0]; c.get_text().set_visible(False)
c.set_fontsize(30.5); fig.canvas.draw(); print(c.get_fontsize())
c.set_fontsize(2**60); print(tr(lambda: fig.canvas.draw()))  # (refusal, not a hang)
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.25, .25, .5, .5]); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
a = ax.arrow(.2, .3, .4, 0, width=.12, length_includes_head=True, color='r'); a.get_xy()[:, 1] += .4
b = io.BytesIO(); fig.savefig(b, format='png'); b.seek(0); im = plt.imread(b)
print([tuple(int(round(float(v) * 255)) for v in im[y, x][:3]) for x, y in ((160, 240), (160, 160))])
fig, ax = plt.subplots()
print(ax.arrow(0, 0, 1, 0, color='red', ec=None).get_edgecolor(), ax.arrow(0, 0, 1, 0, color='red', edgecolor=None).get_edgecolor(),
      ax.arrow(0, 0, 1, 0, color='red', fc=None).get_facecolor())
fig, (a, b) = plt.subplots(2, sharex=True); a.set_xlim(1, 3, auto=False, emit=False); b.set_xlim(2, 4, auto=None, emit=False)
print(a.get_autoscalex_on(), b.get_autoscalex_on())
`);
  assert.equal(out, [
    "sample ValueError",
    "1.152921504606847e+18",
    "1.0",
    "NotImplementedError: table text of font size 1.15292e+18 at 100 dpi is not in Sagebrush yet",
    "[(255, 255, 255), (255, 0, 0)]",
    "(0.0, 0.0, 0.0, 1.0) (1.0, 0.0, 0.0, 1.0) (0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1)",
    "False True", ""].join("\n"));
});

test("review rows: an arrow's CLOSEPOLY vertex not drawn; hidden table text of a huge size stepped down", () => {
  const out = py(pre + `
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.25, .25, .5, .5]); ax.set_xlim(0, 1); ax.set_ylim(0, 1)
a = ax.arrow(.2, .3, .4, 0, width=.12, length_includes_head=True, color='r'); a.get_xy()[-1] = [.5, .9]
b = io.BytesIO(); fig.savefig(b, format='png'); b.seek(0); im = plt.imread(b)
print([tuple(int(round(float(v) * 255)) for v in im[y, x][:3]) for x, y in ((180, 180), (160, 240))])
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.5, .25, .3, .5])
t = ax.table(cellText=[['x']], colWidths=[.009]); c = t[0, 0]; c.get_text().set_visible(False)
c.set_fontsize(24000); fig.canvas.draw(); print(c.get_fontsize())
c.set_fontsize(1e6 + 0.25); fig.canvas.draw(); print(c.get_fontsize())
`);
  assert.equal(out, ["[(255, 255, 255), (255, 0, 0)]", "1.0", "1.0", ""].join("\n"));
});

test("review rows: hidden table text from 2**53 and up stepped down in O(log n), not one point at a time", () => {
  const out = py(pre + `
import time
for size in (2**53, 2**53 + 2, 2**52 + 0.5, 1e9, 24000):
    fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.5, .25, .3, .5])
    t = ax.table(cellText=[['x']], colWidths=[.009]); c = t[0, 0]; c.get_text().set_visible(False)
    c.set_fontsize(size); t0 = time.time(); fig.canvas.draw(); print(c.get_fontsize(), time.time() - t0 < 1)
fig = plt.figure(figsize=(4, 4), dpi=100); ax = fig.add_axes([.5, .25, .3, .5])
t = ax.table(cellText=[['x']], colWidths=[.00999999999999998]); c = t[0, 0]; c.get_text().set_visible(False)
c.set_fontsize(2**60); t0 = time.time(); fig.canvas.draw(); print(c.get_fontsize(), time.time() - t0 < 1)
`);
  assert.equal(out, ["1.0 True", "1.0 True", "1.0 True", "1.0 True", "1.0 True", "1.152921504606847e+18 True", ""].join("\n"));
});

test("review rows: a Cell subclass's own get_required_width stepped one point at a time, as Matplotlib's loop", () => {
  const out = py(pre + `
from matplotlib.table import Cell
class C(Cell):
    def get_required_width(self, *args):
        return .09 if self.get_fontsize() == 9 else .11
fig, ax = plt.subplots(); t = ax.table(cellText=[['y']])
c = C((0, 0), .1, .2, text='x'); c.set_fontsize(10); t[0, 0] = c
fig.canvas.draw(); print(c.get_fontsize(), t[0, 0] is c)
class W(Cell):
    def get_width(self): return 0.0
fig, ax = plt.subplots(); t = ax.table(cellText=[['y']]); w = W((0, 0), .1, .2, text='x'); w.set_fontsize(2**60); t[0, 0] = w
print(tr(lambda: fig.canvas.draw()))  # (refusal, not a hang)
`);
  assert.equal(out, ["9.0 True",
    "NotImplementedError: table text of font size 1.15292e+18 at 100 dpi is not in Sagebrush yet", ""].join("\n"));
});

test("review rows: a descriptor raising on class access not raised from; a converging custom loop past 10**6 steps", () => {
  const out = py(pre + `
import time
from matplotlib.table import Cell
class D:
    def __get__(self, obj, cls=None):
        if obj is None: raise AttributeError("class access")
        return lambda *a: 0.05
class C(Cell): pass
fig, ax = plt.subplots(); t = ax.table(cellText=[['y']])
c = C((0, 0), .1, .2, text='x'); c.set_fontsize(10); t[0, 0] = c
C.get_required_width = D()
fig.canvas.draw(); print(c.get_fontsize())
class E(Cell):
    def get_required_width(self, *a): return .11
fig, ax = plt.subplots(); t = ax.table(cellText=[['y']])
e = E((0, 0), .1, .2, text='x'); e.get_text().set_visible(False); e.set_fontsize(1_000_002); t[0, 0] = e
t0 = time.time(); fig.canvas.draw(); print(e.get_fontsize(), time.time() - t0 < 30)
`);
  assert.equal(out, ["10.0", "1.0 True", ""].join("\n"));
});

test("review row: a measurement override in a class after Cell in the MRO (a mixin) stepped as matplotlib's loop", () => {
  const out = py(pre + `
from matplotlib.table import Cell
from matplotlib.patches import Rectangle
class W(Rectangle):
    def get_width(self): return .1 if self.get_fontsize() == 9 else .001
class C(Cell, W): pass
fig, ax = plt.subplots(); t = ax.table(cellText=[['y']])
c = C((0, 0), .1, .2, text='x'); c.set_fontsize(10); t[0, 0] = c
fig.canvas.draw(); print(c.get_fontsize())
`);
  assert.equal(out, ["9.0", ""].join("\n"));
});

test("review row: a non-Cell assigned to a table named as Matplotlib names it (#4397)", () => {
  const out = py(pre + `
from matplotlib.table import Table
fig, ax = plt.subplots(); t = Table(ax)
class D: pass
class DisplayModule(str):
    def __format__(self, spec): return "formatted_module"
class E: pass
E.__module__ = DisplayModule("display_module")
for v in ('x', None, 1.5, D(), E()):
    def f(): t[4, 4] = v
    print(tr(f))
`);
  assert.equal(out, [
    "TypeError: 'cell' must be an instance of matplotlib.table.Cell, not a str",
    "TypeError: 'cell' must be an instance of matplotlib.table.Cell, not a None",
    "TypeError: 'cell' must be an instance of matplotlib.table.Cell, not a float",
    "TypeError: 'cell' must be an instance of matplotlib.table.Cell, not a __main__.D",
    "TypeError: 'cell' must be an instance of matplotlib.table.Cell, not a formatted_module.E", ""].join("\n"));
});

test("tables and cells know their Axes and Figure; a standalone patch's figure is None (#4394)", () => {
  const out = py(pre + `
from matplotlib.table import Cell, Table
from matplotlib.patches import Rectangle, Circle
fig, ax = plt.subplots(); t = ax.table(cellText=[['x']], rowLabels=['r'], colLabels=['c'])
print(t.axes is ax, t.figure is fig, t.get_figure() is fig, t.get_figure(root=True) is fig)
c = Cell((0, 0), 1, 1); print(c.get_figure(), c.figure, c.axes)
print([(t[k].get_figure() is fig, t[k].axes) for k in ((0, 0), (1, 0), (1, -1))])
t2 = Table(ax); c2 = t2.add_cell(0, 0, 1, 1, text='a'); print(t2.axes is ax, t2.figure is fig, c2.figure is fig, c2.axes)
c3 = Cell((0, 0), 1, 1); t[5, 5] = c3; print(c3.figure is fig, c3.axes)
fig2, ax2 = plt.subplots(); t.axes = ax; print(tr(lambda: setattr(t, 'axes', ax2)), t.axes is ax)
r, o = Rectangle((0, 0), 1, 1), Circle((0, 0), 1); print(r.get_figure(), r.figure, r.get_figure(root=True), o.get_figure())
ax.add_patch(r); a = ax.arrow(0, 0, 1, 1); print(r.get_figure() is fig, r.figure is fig, a.get_figure() is fig)
`);
  assert.equal(out, [
    "True True True True",
    "None None None",
    "[(True, None), (True, None), (True, None)]",
    "True True True None",
    "True None",
    "ValueError: Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes which is not supported True",
    "None None None None",
    "True True True", ""].join("\n"));
});

test("figure ownership as Matplotlib's: refused on a second figure, read-only subclasses, cleared, not deletable (#4394)", () => {
  const out = py(pre + `
from matplotlib.table import Table, Cell
from matplotlib.patches import Rectangle
class R(Rectangle):
    @property
    def figure(self): return 'ro'
class T(Table):
    @property
    def figure(self): return 'ro'
fig, ax = plt.subplots()
r = R((0, 0), 1, 1); print(r.figure, r.get_figure(), ax.add_patch(r) is r, r.get_figure() is fig, r.figure)
t = T(ax); print(t.figure, t.get_figure() is fig)
f1, a1 = plt.subplots(); f2, a2 = plt.subplots()
t = Table(a1); t.axes = None; print(tr(lambda: a2.add_table(t)), len(a2.tables), t.get_figure() is f1, t.axes)
a = a1.table(cellText=[['x']]); b = a2.table(cellText=[['y']]); c = a[0, 0]
def f(): b[7, 7] = c
print(tr(f), c.get_figure() is f1, (7, 7) in b.get_celld())
p = Rectangle((0, 0), 1, 1); a1.add_patch(p); print(tr(lambda: a2.add_patch(p)), len(a2.patches), p.get_figure() is f1, p.axes is a1)
print(tr(lambda: a2.add_patch(c)), len(a2.patches), c.get_figure() is f1)
fig, ax = plt.subplots(); t = ax.table(cellText=[['x']]); p = ax.add_patch(Rectangle((0, 0), 1, 1))
ax.clear(); print(t.axes, t.get_figure(), p.axes, p.get_figure(), t[0, 0].get_figure() is fig, t.figure, p.figure)
print(ax.add_table(t) is t, t.axes is ax, t.get_figure() is fig)
fig, ax = plt.subplots(); t = ax.table(cellText=[['x']]); p = ax.add_patch(Rectangle((0, 0), 1, 1))
fig.clear(); print(t.axes, t.get_figure(), p.axes, p.get_figure(), t[0, 0].get_figure() is fig)
fig, ax = plt.subplots(); f2, _ = plt.subplots(); t = ax.table(cellText=[['x']]); p = ax.add_patch(Rectangle((0, 0), 1, 1))
for o in (p, t):
    print(tr(lambda: setattr(o, 'figure', None)), tr(lambda: setattr(o, 'figure', f2)), tr(lambda: setattr(o, 'figure', fig)), tr(lambda: delattr(o, 'figure')), o.get_figure() is fig)
q = Rectangle((0, 0), 1, 1); q.figure = fig; print(q.get_figure() is fig, tr(lambda: q.set_figure(None)))
class EA(type(ax)):
    def __eq__(self, o): return isinstance(o, EA)
    __hash__ = object.__hash__
e1, e2 = EA(fig, [.1, .1, .3, .3]), EA(fig, [.5, .5, .3, .3])
t = Table(e1); print(tr(lambda: setattr(t, 'axes', e2)), t.axes is e2, tr(lambda: setattr(t, 'axes', ax)), t.axes is e2)
`);
  assert.equal(out, [
    "ro None True True ro",
    "ro True",
    "RuntimeError: Can not put single artist in more than one figure 0 True None",
    "RuntimeError: Can not put single artist in more than one figure True False",
    "RuntimeError: Can not put single artist in more than one figure 0 True True",
    "RuntimeError: Can not put single artist in more than one figure 0 True",
    "None None None None True None None",
    "True True True",
    "None None None None True",
    "RuntimeError: Can not put single artist in more than one figure RuntimeError: Can not put single artist in more than one figure None AttributeError: property 'figure' of 'Rectangle' object has no deleter True",
    "RuntimeError: Can not put single artist in more than one figure RuntimeError: Can not put single artist in more than one figure None AttributeError: property 'figure' of 'Table' object has no deleter True",
    "True RuntimeError: Can not put single artist in more than one figure",
    "None True ValueError: Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes which is not supported True", ""].join("\n"));
});
