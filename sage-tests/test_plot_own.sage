import math
import sys
sys.tracebacklimit = 0

def family(kind, a, lib):
    if kind == "wave":
        return lambda t: lib.sin(a*t)
    if kind == "bend":
        return lambda t: lib.cos(a*t*t)
    if kind == "steep":
        return lambda t: lib.tanh(a*t)
    if kind == "step":
        return lambda t: (t >= a)*1.0
    if kind == "pole":
        return lambda t: 1.0/(t-a)
    if kind == "root":
        return lambda t: lib.sqrt(t-a)
    if kind == "peak":
        return lambda t: lib.exp(-a*(t-0.137)*(t-0.137))
    if kind == "cusp":
        return lambda t: abs(t-a)
    if kind == "flat":
        return lambda t: 0.0*t+a
    if kind == "void":
        return lambda t: lib.sqrt(-abs(t)-a)
    raise ValueError(kind)

cases = [
    ("wave", [1, 3, 7, 13, 27, 59]),
    ("bend", [1, 2, 5, 10, 19, 39]),
    ("steep", [3, 8, 20, 50, 125, 300]),
    ("step", [-0.8, -0.31, -0.03, 0.17, 0.45, 0.93]),
    ("pole", [-0.67, -0.25, 0, 0.11, 0.44, 0.75]),
    ("root", [-0.99, -0.5, -0.1, 0, 0.3, 0.75]),
    ("peak", [50, 250, 1500, 5000, 20000, 90000]),
    ("cusp", [-0.77, -0.4, -0.23, 0.15, 0.33, 0.95]),
    ("flat", [-100, -1, 0, 0.1, 1, 5000]),
    ("void", [0.01, 0.1, 1, 3, 7, 100])
]
def picture(kind, a):
    return plot(family(kind, float(a), math), (-1, 1), plot_points=65,
                randomize=False, adaptive_recursion=5, adaptive_tolerance=0.01,
                detect_poles=(kind == "pole"))

import numpy as np

grid = np.linspace(-1., 1., 100000)

def measure(kind, a, segments):
    # Compare at abscissas covered by each polyline, never across a cut.
    error = 0.0
    covered = 0
    count = 0
    low, high = float("inf"), -float("inf")
    f = family(kind, float(a), lib=np)
    for xs, ys in segments:
        xs, ys = list(map(float,xs)), list(map(float,ys))
        count += len(xs)
        low = min(low, min(ys))
        high = max(high, max(ys))
        inside = grid[(grid >= xs[0]) & (grid <= xs[-1])]
        covered += len(inside)
        if len(inside):
            actual = f(inside)
            chord = np.interp(inside, xs, ys)
            error = max(float(error), float(np.max(abs(actual - chord))))
    height = high - low if high > low else 2.0
    return int(count), float(error)/float(height), int(covered)

from sage_plot_fields import _matrix_rgba
from sage_plot import _plot_value
from matplotlib.colors import Normalize

def xs(g):
    return list(g[0].xdata)

assert _plot_value(lambda t: float("inf"), 1.) is None
assert _plot_value(lambda t: 1/t, 0.) is None
assert _plot_value(lambda t: 0., 1.) == 0
K = dict(plot_points=5, adaptive_recursion=0)
identity = lambda t: t
assert xs(plot(identity, (0,1), **K)) == [0.,0.25,0.5,0.75,1.]
set_random_seed(17)
random_mesh = xs(plot(identity,(0,1),randomize=True,**K))
set_random_seed(17)
assert random_mesh == xs(plot(identity,(0,1),randomize=True,**K))
assert random_mesh != xs(plot(identity,(0,1),**K))
assert all(abs(v - i*0.25) <= 0.125 for i,v in enumerate(random_mesh))
assert abs(xs(plot(identity,(1,100),scale="semilogx",**K))[2]-10.) < 1e-12
assert xs(plot(identity,(1,100),scale="semilogx",**K))[-1] == 100.
assert len(plot(identity,(0,1),exclude=(x==1/2))) == 2
peak = plot(lambda t: math.exp(-100000*(t-0.125)**2),(0,1),plot_points=2)
assert max(peak[0].ydata) == 1.
assert len(plot(lambda t:math.tanh(t*100),(-1,1),detect_poles=True)) == 1
for power in (1,2):
    f = lambda t: 1/(t-float(0.123))**int(power)
    g = plot(f,(-1,1),detect_poles=True,plot_points=12)
    assert len(g) == 2 and max(g[0].xdata) < 0.123 < min(g[1].xdata)
    marker = plot(f,(-1,1),detect_poles="show",plot_points=12)
    assert len(marker) == 3 and len(set(marker[1].xdata)) == 1
p = parametric_plot((lambda t:t*t,identity),(-1,1),**K)
assert list(p[0].xdata) == [1.,0.25,0.,0.25,1.]
assert list(p[0].ydata) == [-1.,-0.5,0.,0.5,1.]
p = polar_plot(2,(0,math.pi),**K)
assert abs(p[0].xdata[0]-2.) < 1e-12 and abs(p[0].ydata[2]-2.) < 1e-12
assert p[0].xdata[-1] == -2.
try:
    plot(identity, (0,1), plot_points=10**12)
    raise AssertionError("sample allocation should fail")
except MemoryError:
    pass
print("Curves and mesh checks passed")

g = graphics_array([[p,p],[p,p]],figsize=(6,4))
assert g.position(0) == (0.,0.5,0.5,0.5)
assert g.position(-1) == (0.5,0.,0.5,0.5)
assert g._size() == (6.,4.)
assert g._with(figsize=4)._size() == (4.,3.)
assert g._sagebrush_svg_().count("<svg") == 1
print("Array checks passed")

data = [[0.,0.5,1.],[float("nan"),float("inf"),-2.]]
rgba = _matrix_rgba(data,"Greys",-2.,1.)
assert rgba.shape == (2,3,4)
assert list(rgba.tobytes()) == [104,104,104,255,51,51,51,255,0,0,0,255,0,0,0,0,0,0,0,0,255,255,255,255]
assert list(_matrix_rgba([[0.,0.5]],["red","blue"],0.,1.).tobytes()) == [255,0,0,255,0,0,255,255]
g = matrix_plot(data, colorbar=True)
assert g._svg().count("<image") == 2
assert 'matrix(1 0 0 -1' not in g._svg()
assert 'matrix(1 0 0 -1' in matrix_plot(data,flip_y=False)._svg()
assert matrix_plot([[0.,1.]],norm=Normalize(0,2))[0]._inner.href == matrix_plot([[0.,0.5]],norm="value")[0]._inner.href
m = matrix(ZZ,2,2,[1,2,3,4])
m.subdivide([1],[1])
g = matrix_plot(m,subdivisions=True,xrange=(1,3),yrange=(2,6))
assert list(g[0].dividers[0].ydata) == [4.,4.]
assert list(g[0].dividers[1].xdata) == [2.,2.]
class Sparse:
    def is_sparse(self): return True
    def nrows(self): return 1000000
    def ncols(self): return 1000000
    def dict(self): return {(5,9): 2}
sp = matrix_plot(Sparse(),xrange=(1,3),colorbar=True)
assert sp.xmax() == 999999.5 and list(sp[0]._inner.xdata) == [9.]
assert list(_matrix_rgba([[0.]],"gray",-1e308,1e308).tobytes()) == [128,128,128,255]
assert matrix_plot([[0.,1.]],norm=Normalize(0,2),colorbar=True)._svg().count("<image") == 2
print("Matrix rendering checks passed")

# rewritten from public sources: Sage 10.10 grid observations.
# (vertex count, peak vertical error / height, covered grid sites)
reference = [
    (65, 6.0414334017416896e-05, 100000),  # wave 1
    (119, 0.00015310024205161555, 100000),  # wave 3
    (319, 0.00016242998445720292, 100000),  # wave 7
    (539, 0.00036687506991899156, 100000),  # wave 13
    (1245, 0.00015783612427036484, 100000),  # wave 27
    (1907, 0.0004980388572355529, 100000),  # wave 59
    (85, 0.0006631564331380763, 100000),  # bend 1
    (101, 0.00021884755417490596, 100000),  # bend 2
    (253, 0.0001525458088256606, 100000),  # bend 5
    (449, 0.00015287291743097838, 100000),  # bend 10
    (895, 0.0001540220184955782, 100000),  # bend 19
    (1375, 0.00037880269667840206, 100000),  # bend 39
    (95, 0.00015143851340580655, 100000),  # steep 3
    (135, 0.00015135574369306285, 100000),  # steep 8
    (151, 0.00015346127452475766, 100000),  # steep 20
    (153, 0.00014073501462003035, 100000),  # steep 50
    (117, 0.0007158311531301198, 100000),  # steep 125
    (93, 0.004061770784211327, 100000),  # steep 300
    (70, 0.7815678156781587, 100000),  # step -0.8
    (70, 0.546585465854605, 100000),  # step -0.31
    (70, 0.71006710067104, 100000),  # step -0.03
    (70, 0.9080190801907975, 100000),  # step 0.17
    (70, 0.79436794367939, 100000),  # step 0.45
    (70, 0.6602366023660124, 100000),  # step 0.93
    (515, 0.0499694989833441, 99854),  # pole -0.67
    (487, 0.00010975028401172433, 96778),  # pole -0.25
    (492, 0.00010975115277872538, 96778),  # pole 0
    (556, 0.031717611249181175, 99854),  # pole 0.11
    (543, 0.027933313950787256, 99854),  # pole 0.44
    (435, 0.0001097312866474541, 96777),  # pole 0.75
    (89, 0.004565387376572465, 99500),  # root -0.99
    (71, 0.006378859701452726, 75000),  # root -0.5
    (53, 0.0003210645719728911, 54687),  # root -0.1
    (55, 0.00781138735757635, 50000),  # root 0
    (37, 0.0004213141814138772, 34375),  # root 0.3
    (31, 0.015622072124830667, 12500),  # root 0.75
    (153, 0.00030577143487521243, 100000),  # peak 50
    (169, 0.0002984866238376722, 100000),  # peak 250
    (168, 0.0003575081664977052, 100000),  # peak 1500
    (131, 0.001190983194356329, 100000),  # peak 5000
    (103, 0.004751780257351376, 100000),  # peak 20000
    (87, 0.021130754136077227, 100000),  # peak 90000
    (70, 0.00027414490480442847, 100000),  # cusp -0.77
    (70, 0.00033148531317853894, 100000),  # cusp -0.4
    (70, 0.00039048045836916344, 100000),  # cusp -0.23
    (70, 0.0004018320849195708, 100000),  # cusp 0.15
    (69, 0.00011238554493279145, 100000),  # cusp 0.33
    (70, 0.00016016988778524779, 100000),  # cusp 0.95
    (65, 0.0, 100000),  # flat -100
    (65, 0.0, 100000),  # flat -1
    (65, 0.0, 100000),  # flat 0
    (65, 0.0, 100000),  # flat 0.1
    (65, 0.0, 100000),  # flat 1
    (65, 0.0, 100000),  # flat 5000
    (0, 0.0, 0),  # void 0.01
    (0, 0.0, 0),  # void 0.1
    (0, 0.0, 0),  # void 1
    (0, 0.0, 0),  # void 3
    (0, 0.0, 0),  # void 7
    (0, 0.0, 0),  # void 100
]

row = 0
for kind, args in cases:
    for a in args:
        result = picture(kind, a)
        f = family(kind, float(a), math)
        segments = [(list(p.xdata),list(p.ydata)) for p in result]
        for xx, yy in segments:
            assert all(left < right for left,right in zip(xx,xx[1:]))
            assert all(f(t) == v for t,v in zip(xx,yy))
        if kind == "pole":
            assert len(segments) == 2 and segments[0][0][-1] < a < segments[1][0][0]
        if kind == "void":
            assert not segments
        elif kind == "root":
            assert segments[0][0][0] >= a and segments[-1][0][-1] == 1.
        else:
            assert segments[0][0][0] == -1. and segments[-1][0][-1] == 1.
        count, error, covered = measure(kind, a, segments)
        ref_count, ref_error, ref_covered = reference[row]
        assert 3*count <= 4*ref_count, (kind, a, count, ref_count)
        assert error <= float(ref_error) + 1e-13, (kind, a, error, ref_error)
        assert ref_covered - 100 <= covered <= 100000
        row += 1
assert row == 60
print("60 grid checks passed")

t = var('t')
# poles: a marker at the place where the curve runs off, on both sides, and
# nowhere else
def markers(g):
    return [(sorted({round(float(v), 9) for v in q.xdata}), sorted({round(float(v), 9) for v in q.ydata}))
            for q in g if q.options["linestyle"] == "--"]
S = dict(detect_poles="show", randomize=False)
def places(f, n, **kw):
    return [xs[0] for xs, ys in markers(plot(f, (-1, 1), plot_points=n, **S, **kw)) if len(xs) == 1]
for n in (5, 12, 50, 100, 101, 200):
    for f, at in ((lambda t: 1/t, [0.]), (lambda t: -1/t, [0.]), (lambda t: 1/t**int(2), [0.]), (lambda t: -1/t**int(2), [0.]),
                  (lambda t: 1000 - 1/t, [0.]), (lambda t: math.log(abs(t)), [0.]), (lambda t: 1/abs(t)**0.5, [0.]),
                  (lambda t: float("nan") if t == 0 else 1.0, []), (lambda t: float("inf") if t == 0 else t, []),
                  (lambda t: math.sin(t)/t, []), (lambda t: math.copysign(1., t) if t else 1/0, []),
                  (lambda t: 1/t if t >= 0 else 1.0, []), (lambda t: 1/t if t >= 0 else -1.0, []),
                  (lambda t: 1/t if t > 0 else 0.0, []), (lambda t: 1/t if t > 0 else float("nan"), []), (lambda t: math.exp(-t*t*1e9), [])):
        got = places(f, n)
        assert [abs(a - b) < 1e-9 for a, b in zip(got, at)] == [True]*len(at) == [True]*len(got), (n, at, got)
assert abs(places(lambda t: 1/(t - 0.123), 101)[0] - 0.123) < 1e-9
# a pole at 0, which is neither a sample nor halfway between two: next to it
# the functions' own rounding ends the growth, or they have no value
m = math
rounded = [lambda t: 1/(m.exp(t) - 1), lambda t: 1/m.log(1 + t), lambda t: 1/(m.sqrt(1 + t) - 1), lambda t: 1/(2.**t - 1),
           lambda t: m.exp(t)/(m.exp(t) - 1), lambda t: 1/(m.exp(2*t) - m.exp(t)), lambda t: 1/((t + 1)**2 - 1),
           lambda t: 1/((t - 1)**3 + 1), lambda t: t/(m.cos(t) - 1), lambda t: 1/(m.cos(t) - 1), lambda t: m.tan(t + 1.570796326795),
           lambda t: 1/m.cos(t - 1.570796326795), lambda t: m.sin(t)/(1 - m.cos(t)), lambda t: 1/(t - m.sin(t)),
           lambda t: t**2/(t - m.sin(t)), lambda t: 1/(m.exp(t) - 1 - t), lambda t: 1/((t + 100) - 100), lambda t: 1/(1/(1 + t) - 1),
           lambda t: 1/t, lambda t: 1/t**2, lambda t: 1/m.sin(t), lambda t: m.log(abs(t)), lambda t: 1000 + 1/t]
# no pole: a smooth or a cut-off peak however high, a hole, a jump, rounding noise
bounded = [lambda t: 1/(t*t + 1e-18), lambda t: t/(t*t + 1e-18), lambda t: 1/(abs(t) + 1e-6), lambda t: max(-1e9, min(1/t if t else 0., 1e9)),
           lambda t: m.atan(1/t), lambda t: m.atan(1e9*t), lambda t: m.sin(t)/t, lambda t: (1 - m.cos(t))/t**2, lambda t: (t - m.sin(t))/t**3,
           lambda t: ((1 + t) - 1)/t, lambda t: m.sin(1/t), lambda t: 1/t if t > 0 else -1., lambda t: t*m.log(abs(t))]
for ends in ((-.7, 1), (-.65, .8), (-.31, .77)):
    for k, f in enumerate(rounded):
        g = plot(f, ends, detect_poles=True, randomize=False)
        assert [min(q.xdata) > 0 for q in g] == [False, True] and max(g[0].xdata) < 0, (ends, k, len(g))
    for k, f in enumerate(bounded):
        assert not markers(plot(f, ends, **S)), (ends, k)
# the curve's own coordinates, not the parameter
[(xs, ys)] = markers(parametric_plot((lambda t: 10 + t, lambda t: 1/t), (-1, 1), plot_points=5, **S))
assert xs == [10.] and len(ys) == 2 and ys[0] < 0 < ys[1]
[(xs, ys)] = markers(parametric_plot((lambda t: 1/t, lambda t: 20 + t), (-1, 1), plot_points=5, **S))
assert ys == [20.] and len(xs) == 2
[(xs, ys)] = markers(parametric_plot((lambda t: 10 + t, lambda t: 1/(t - 0.123)), (-1, 1), plot_points=50, **S))
assert abs(xs[0] - 10.123) < 1e-6
nan = float("nan")
for f in (lambda t: nan if t == 0 else 1.0, lambda t: 1.0 if t > 0.1 else -1.0, lambda t: math.sin(t)/t):
    for n in (5, 101, 200):
        assert not markers(parametric_plot((lambda t: 10 + t, f), (-1, 1), plot_points=n, **S))
        assert not markers(polar_plot(lambda t: 2 + f(t), (-1, 1), plot_points=n, **S))
# both coordinates run off along a slanted line: cut, without a marker
g = parametric_plot((lambda t: 1/t, lambda t: 1/t + t), (-1, 1), plot_points=5, **S)
assert len(g) == 2 and not markers(g)
# next to a pole that is a sample or an end of the range, or that a sample
# hits but for rounding, the refinement doesn't climb: the picture is as high
# as the evenly spaced samples make it, and an L or a flat line no more
x = SR.var("x")
def height(f, a, b, **kw):
    d = plot(f, (x, a, b), **kw).get_minmax_data()
    return float(d["ymin"]), float(d["ymax"])
for f, a, b, low, high in (
        (1/x, 0, 2, .5, 100), (1/x, -2, 0, -100, -.5), (1/x, -1, 1, -200, 200), (1/x^2, 0, 2, .25, 1e4), (1/x^2, -1, 1, 1, 4e4),
        (log(x), 0, 2, -4.7, .7), (log(x - 1), 0, 3, -5.4, .7), (1/(x - 1), 1, 2, 1, 200), (1/sqrt(1 - x^2), -1, 1, 1, 7.2),
        (cot(x), 0, pi, -64, 64), (tan(x), -pi/2, pi/2, -64, 64), (sec(x), -2*pi, 2*pi, -130, 130), (log(abs(x)), -1, 1, -5.4, 0), (1/(x - 1000001), 1000000, 1000002, -200, 200), (1000 - 1/x, 0, 2, 900, 999.5)):
    for kw in ({}, {"detect_poles": True}, {"plot_points": 201}):
        lo, hi = height(f, a, b, **kw)
        assert low - 1e-9 <= lo and hi <= high + 1e-9, (f, a, b, kw, lo, hi)
assert all(max(map(abs, height(1/x, 0, 2, randomize=True))) < 401 for _ in range(5))
assert [len(plot(1/x, (x, -1, 1), plot_points=n)) for n in (200, 201)] == [2, 2]
g = parametric_plot((x, 1/x), (x, 0, 2))
assert max(g[0].ydata) < 100
# where the function stays bounded, the curve goes on to the end of its domain
for f, a, b, end in ((sqrt(x - 1), 0, 2, 1), (arcsin(x), -2, 2, -1), (x*log(x), 0, 1, 0), (sin(x)/x, 0, 3, 0), (sin(1/x), 0, 1, 0)):
    assert abs(min(plot(f, (x, a, b))[0].xdata) - end) < 5e-4, f
# neither a spike nor a high function is a pole
assert max(plot(lambda t: 1e13 if t == 1 else 0, (0, 2), plot_points=201)[0].ydata) == 1e13
assert max(plot(1e15*x^2, (x, -1, 1))[0].ydata) == 1e15
for e in (1e-6, 1e-12, 1e-20, 1e-26):
    g = plot(1/(x^2 + e), (x, -1, 1), plot_points=201)
    assert len(g) == 1 and abs(max(g[0].ydata)*e - 1) < 1e-3, e
print("Pole checks passed")

# aspect ratio and fills of several curves
assert parametric_plot((t^2, t), (t, 1, 2), aspect_ratio=1, scale="semilogx").aspect_ratio() == "automatic"
assert parametric_plot((t^2, t), (t, 1, 2), aspect_ratio=2).aspect_ratio() == 2
def fills(g):
    return [q.options["color"] for q in g if type(q).__name__ == "Polygon"]
near = lambda a, b: all(abs(u - v) < 1e-3 for u, v in zip(a, b))
want = [(0.7, 0.7, 1), (0.7875, 1, 0.7), (1, 0.7, 0.8751), (0.7, 0.9626, 1)]
for draw in (plot, polar_plot):
    got = fills(draw([identity]*4, (0, 1), fill=True))
    assert len(got) == 4 and all(near(a, b) for a, b in zip(got, want)), got
    assert fills(draw([identity]*2, (0, 1), fill=True, color="red")) == ["gray"]*2
    assert fills(draw([identity]*2, (0, 1), fill=True, fillcolor=["red", "green"])) == ["red", "green"]
print("Fill checks passed")
