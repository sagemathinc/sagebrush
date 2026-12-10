# Figure.update_traces on plotly express figures: each case prints the traces' figure JSON (plotly's
# Figure.to_json(), Sagebrush's figure JSON: nested keys sorted) or the exception, its message up
# to plotly's list of valid properties. update-traces-7.1.0.txt is this program's output under CPython 3.14.10
# with plotly 7.1.0 and NumPy 2.5.1; test/plotly-update-traces.test.ts compares Sagebrush's with it.
import numpy as np
import plotly.express as px

def figure(f):
    # (the figure JSON both write: plotly's to_json(), Sagebrush's figure JSON)
    import json
    d = json.loads(f.to_json())["data"] if hasattr(f, "to_json") else json.loads(json.dumps(f._figure(), allow_nan=False))["data"]
    def tidy(v):
        return {k: tidy(w) for k, w in sorted(v.items())} if isinstance(v, dict) else v
    return [tidy(t) for t in d]

def one():
    return px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3])

def two():
    return px.line_3d(dict(x=[0, 1, 2, 3], y=[0, 1, 2, 3], z=[0, 1, 2, 3], c=list("aabb")), x="x", y="y", z="z", color="c")

def case(cid, fn):
    print("== " + cid)
    try:
        print(fn())
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, str(e).split("\n\n    Valid properties")[0]))

def up(make, *a, **kw):
    f = make()
    r = f.update_traces(*a, **kw)
    assert r is f
    return figure(f)

def attrs(**kw):
    f = one(); f.update_traces(**kw); t = f.data[0]
    return [t.mode, t.name, t.opacity, t.line.width, t.line.color, t.line.dash, t.marker.size, t.marker.symbol, t.marker.color, t.visible, t.showlegend, t.connectgaps]

case("issue", lambda: up(one, line=dict(width=1), mode="lines+markers"))
case("magic", lambda: up(one, line_width=3, line_color="red", marker_size=4, marker_color="blue", marker_symbol="diamond", marker_opacity=0.5))
case("dotted-path", lambda: up(one, **{"line.width": 3, "marker.size": 2}))
case("patch", lambda: up(one, dict(mode="markers", opacity=0.3)))
case("patch-then-kwargs", lambda: up(one, {"mode": "markers"}, mode="lines+markers"))
case("merge-line", lambda: up(one, line=dict(dash="dot")))
case("overwrite-line", lambda: up(one, line=dict(width=2), overwrite=True))
case("line-none", lambda: up(one, line=None))
case("marker-none", lambda: up(one, marker=None))
case("unset-name", lambda: up(one, name=None, showlegend=None))
case("name-number", lambda: up(one, name=5))
case("name-float", lambda: up(one, name=2.5))
case("visible", lambda: up(two, visible="legendonly"))
case("visible-false", lambda: up(one, visible=False))
case("connectgaps", lambda: up(one, connectgaps=True))
case("legendgroup", lambda: up(one, legendgroup="g"))
case("hovertemplate", lambda: up(one, hovertemplate="%{x}"))
case("mode-spaces", lambda: up(one, mode=" lines + markers "))
case("mode-comma", lambda: up(one, mode="lines,markers"))
case("mode-none", lambda: up(one, mode="none"))
case("mode-text", lambda: up(one, mode="text+lines"))
case("mode-repeat", lambda: up(one, mode="lines+lines"))
case("colors", lambda: [up(one, line_color=c)[0]["line"]["color"] for c in ["#abc", "#abcd", "#aabbcc80", "rgb(1,2,3)", "RGB(1, 2, 3)", "rgba(1 2 3 / 0.5)", "hsl(0, 100%, 50%)", "hsl(0deg 100% 50%)", "hwb(0 0% 100%)", "oklch(0.7 0.15 180)", "color(display-p3 1 0 0)", "Red", " red ", "rebeccapurple", "var(--x)"]])
case("bool-number", lambda: up(one, line_width=True, opacity=False))
case("np-number", lambda: up(one, line_width=np.float64(2.5), marker_size=np.float64(3)))
case("x-list", lambda: up(one, x=[5, 6, 7]))
case("x-tuple", lambda: up(one, x=(5, 6, 7)))
case("x-array", lambda: up(one, x=np.array([1.5, 2.5, 3.5])))
case("attrs", lambda: attrs(line_width=2, marker_size=3, opacity=0.5, name="n"))
case("attrs-default", lambda: attrs())
case("selector-name", lambda: up(two, selector=dict(name="b"), opacity=0.5))
case("selector-magic", lambda: up(two, selector=dict(line_color="#EF553B"), opacity=0.5))
case("selector-line-full", lambda: up(two, selector=dict(line=dict(color="#EF553B", dash="solid")), opacity=0.5))
case("selector-line-part", lambda: up(two, selector=dict(line=dict(color="#EF553B")), opacity=0.5))
case("selector-unknown", lambda: up(two, selector=dict(foo=1), opacity=0.5))
case("selector-unset", lambda: up(two, selector=dict(opacity=None), opacity=0.5))
case("selector-text-unset", lambda: up(two, selector=dict(text=None), opacity=0.5))
case("selector-mode", lambda: up(two, selector=dict(mode="lines"), opacity=0.5))
case("selector-type", lambda: up(two, selector=dict(type="scatter3d"), opacity=0.5))
case("selector-type-other", lambda: up(two, selector=dict(type="scatter"), opacity=0.5))
case("selector-str", lambda: up(two, selector="scatter3d", opacity=0.5))
case("selector-str-other", lambda: up(two, selector="scatter", opacity=0.5))
case("selector-fn", lambda: up(two, selector=lambda t: t.name == "a", opacity=0.5))
case("selector-int", lambda: up(two, selector=1, opacity=0.5))
case("selector-neg", lambda: up(two, selector=-2, opacity=0.5))
case("selector-zero", lambda: up(two, selector=0, opacity=0.5))
case("selector-true", lambda: up(two, selector=True, opacity=0.5))
case("selector-0.0", lambda: up(two, selector=0.0, opacity=0.5))
case("selector-empty", lambda: up(two, selector={}, opacity=0.5))
case("selector-range", lambda: up(two, selector=5, opacity=0.5))
case("selector-list", lambda: up(two, selector=[1], opacity=0.5))
case("selector-then-chain", lambda: figure(two().update_traces(opacity=0.5, selector=0).update_traces(line_width=4, selector=dict(opacity=0.5))))
case("sequential", lambda: figure(one().update_traces(line_width=4).update_traces(line=dict(color="green"))))
case("row-col", lambda: up(two, row=1, col=1, opacity=0.5))
case("row", lambda: up(two, row=1, opacity=0.5))
case("secondary-true", lambda: up(two, secondary_y=True, opacity=0.5))
case("secondary-false", lambda: up(two, secondary_y=False, opacity=0.5))
case("row-2", lambda: up(two, row=2, opacity=0.5))
case("col-2", lambda: up(two, col=2, opacity=0.5))
case("no-args", lambda: up(two))
case("bad-name", lambda: up(one, foo=1))
case("bad-name-close", lambda: up(one, lin=1))
case("bad-nested", lambda: up(one, line_wdth=1))
case("bad-nested-dot", lambda: up(one, **{"line.wdth": 1}))
case("bad-nested-dict", lambda: up(one, line=dict(width=1, foo=2)))
case("bad-underscore-lead", lambda: up(one, _line=1))
case("bad-patch-key", lambda: up(one, {"foo": 1, "mode": "markers"}))
case("bad-mode", lambda: up(one, mode="bogus"))
case("bad-mode-none-lines", lambda: up(one, mode="none+lines"))
case("bad-mode-list", lambda: up(one, mode=["lines"]))
case("bad-name-list", lambda: up(one, name=[1]))
case("bad-showlegend", lambda: up(one, showlegend=1))
case("bad-opacity", lambda: up(one, opacity=2))
case("bad-opacity-str", lambda: up(one, opacity="0.5"))
case("bad-visible", lambda: up(one, visible="x"))
case("bad-dash", lambda: up(one, line_dash="dotted"))
case("bad-color", lambda: up(one, line_color="notacolor"))
case("bad-color-type", lambda: up(one, line_color={1}))
case("bad-width", lambda: up(one, line_width=-1))
case("bad-width-str", lambda: up(one, line_width="x"))
case("bad-msize", lambda: up(one, marker_size=-1))
case("bad-msymbol", lambda: up(one, marker_symbol="star"))
case("bad-mopacity-list", lambda: up(one, marker_opacity=[0.5, 1]))
case("bad-line", lambda: up(one, line=5))
case("bad-marker", lambda: up(one, marker="x"))
case("bad-type", lambda: up(one, type="scatter"))
case("bad-x", lambda: up(one, x=5))
case("bad-connectgaps", lambda: up(one, connectgaps="yes"))
def partial_mode():
    f = one()
    try:
        f.update_traces(mode="markers", opacity=5)
    except ValueError:
        pass
    return figure(f)
case("partial-applies-earlier", partial_mode)
def partial_patch():
    f = one()
    try:
        f.update_traces({"mode": "markers"}, foo=5)
    except ValueError:
        pass
    return figure(f)
case("partial-patch-kept", partial_patch)
def partial_check():
    f = one()
    try:
        f.update_traces(mode="markers", foo=5)
    except ValueError:
        pass
    return figure(f)
case("partial-check-first", partial_check)
def nested_check():
    f = one()
    try:
        f.update_traces(line=dict(width=1, foo=2))
    except ValueError:
        pass
    return figure(f)
case("nested-check-first", nested_check)

# (the Codex review's rows: colors through the colorscale and per point, a later path key after an overwritten
# compound, the trace's own copy of an array, selectors on compounds Sagebrush doesn't draw, NumPy and Decimal
# values, scene and type)
case("color-number-palette", lambda: figure(px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1], color_discrete_sequence=[5])))
case("color-array-palette", lambda: figure(px.line_3d(x=[0, 1, 2], y=[0, 1, 2], z=[0, 1, 2], color_discrete_sequence=[["red", "green", "blue"]])))
case("color-number", lambda: up(one, line_color=5, marker_color=0.5))
case("color-array", lambda: up(one, line_color=["red", "green", "blue"], marker_color=np.array([1.5, 2, 3])))
case("color-array-bad", lambda: up(one, line_color=["red", "nocolor", 3]))
def assigned_color():
    f = one()
    f.data[0].line.color = 5
    return figure(f)
case("color-assigned", assigned_color)
case("overwrite-then-path", lambda: up(one, {"line": {"color": "red"}, "line_width": 8}, overwrite=True))
case("overwrite-none-then-path", lambda: up(one, {"line": None, "line_width": 8}, overwrite=True))
case("overwrite-marker-then-path", lambda: up(one, {"marker": {"size": 3}, "marker.symbol": "x"}, overwrite=True))
def own_copy():
    f = one()
    a = np.array([4, 5, 6])
    f.update_traces(x=a)
    a[0] = 50
    return figure(f)
case("x-own-copy", own_copy)
case("selector-unset-compound", lambda: up(two, selector={"marker.line": {}}, opacity=0.5))
case("selector-unset-compound-bad-leaf", lambda: up(two, selector={"marker.line.zzz": None}, opacity=0.5))
case("selector-error-x", lambda: up(two, selector={"error_x": {}}, opacity=0.5))
case("selector-error-x-bad", lambda: up(two, selector={"error_x.zzz": None}, opacity=0.5))
case("selector-scene", lambda: up(two, selector=lambda t: t.scene == "scene", opacity=0.5))
case("bad-nested-unsupported", lambda: up(one, **{"marker.line.bogus": 7}))
case("bad-nested-error-x", lambda: up(one, **{"error_x.bogus": 7}))
case("bad-nested-marker-dict", lambda: up(one, marker={"line": {"bad": 2}}))
case("visible-np-bool", lambda: up(one, visible=np.bool_(True)))
case("width-np", lambda: up(one, line_width=np.float64(2.5), marker_size=np.float64(3)))
case("type-same", lambda: up(one, type="scatter3d"))
# (with overwrite, the path before its compound, in either dict, keeps its value, as plotly's batch)
case("overwrite-path-then-compound", lambda: up(one, {"line_width": 8, "line": {"color": "red"}}, overwrite=True))
case("overwrite-dotted-then-compound", lambda: up(one, {"line.width": 8, "line": {"color": "red"}}, overwrite=True))
case("overwrite-path-then-none", lambda: up(one, {"line_width": 8, "line": None}, overwrite=True))
case("overwrite-path-patch-compound-keyword", lambda: up(one, {"line_width": 8}, overwrite=True, line={"color": "red"}))
case("overwrite-keywords-path-first", lambda: up(one, overwrite=True, line_width=8, line={"color": "red"}))
case("overwrite-path-beats-compound-own", lambda: up(one, {"line_width": 8, "line": {"color": "red", "width": 3}}, overwrite=True))
case("overwrite-marker-path-first", lambda: up(one, {"marker_size": 4, "marker": {"color": "red"}}, overwrite=True))
case("merge-order-path-then-compound", lambda: up(one, {"line_width": 8, "line": {"width": 3}}))
case("merge-order-patch-then-keyword", lambda: up(one, {"line_width": 8}, line={"width": 3}))
# (a path set to the value it already has records nothing with overwrite: the compound's value stands; a color
# tuple stays a tuple, selectors compare it as plotly does; an unset compound array reads as ())
case("overwrite-path-none-compound", lambda: up(one, {"line_width": None, "line": {"width": 6}}, overwrite=True))
case("overwrite-marker-path-none-compound", lambda: up(one, {"marker.size": None, "marker": {"size": 4}}, overwrite=True))
def overwrite_same():
    f = one()
    f.update_traces(line_width=8)
    f.update_traces({"line_width": 8, "line": {"width": 6}}, overwrite=True)
    return figure(f)
case("overwrite-path-same-value", overwrite_same)
def color_tuple():
    f = one()
    f.data[0].line.color = (1., 0., 0.)
    return [f.data[0].line.color, f.data[0].line.color == (1., 0., 0.)]
case("color-tuple-kept", color_tuple)
def color_selector(sel):
    f = one()
    f.update_traces(line_color=[1, 2, 3])
    f.update_traces(selector={"line.color": sel}, opacity=0.5)
    return f.data[0].opacity
case("color-selector-tuple", lambda: color_selector((1, 2, 3)))
case("color-selector-list", lambda: color_selector([1, 2, 3]))
case("selector-unset-compound-array", lambda: up(one, selector={"line.colorbar.tickformatstops": ()}, opacity=0.5))
# (plotly's _vals_equal: an equal value of another numeric type, a bool for 1, a NumPy scalar is unchanged too)
def overwrite_equal(before, after):
    f = one()
    f.update_traces(line_width=before)
    f.update_traces({"line_width": after, "line": {"width": 6}}, overwrite=True)
    return [repr(f.data[0].line.width)] + figure(f)
for cid, before, after in [("int-float", 8, 8.0), ("float-int", 8.0, 8), ("int-true", 8, True), ("one-true", 1, True),
                           ("true-one", True, 1), ("int-int8", 8, np.int8(8)), ("int-float64", 8, np.float64(8.0))]:
    case("overwrite-path-equal-" + cid, lambda: overwrite_equal(before, after))
# (#5136: a per-point array with an element plotly refuses raises plotly's ValueError, not Sagebrush's refusal of
# a valid per-point array: non-numbers before numbers out of range, NaN out of range, a NumPy array of another kind
# refused whole, the first ten shown)
case("bad-msize-list", lambda: up(one, marker_size=[-1, 2]))
case("bad-msize-tuple", lambda: up(one, marker_size=(1, -0.5)))
case("bad-msize-str-first", lambda: up(one, marker_size=[-1, "a", None]))
case("bad-msize-nan", lambda: up(one, marker_size=[float("nan"), 1]))
case("bad-msize-np-bool-el", lambda: up(one, marker_size=[np.bool_(True), 1]))
case("bad-msize-np-scalar-el", lambda: up(one, marker_size=[np.float64(-1), np.int64(-3), 2]))
case("bad-msize-nested", lambda: up(one, marker_size=[[1, 2]]))
case("bad-msize-many", lambda: up(one, marker_size=list(range(-12, 0))))
case("bad-msize-np", lambda: up(one, marker_size=np.array([-1.5, 2.0, -3.0])))
case("bad-msize-np-int8", lambda: up(one, marker_size=np.array([-1, 2], dtype=np.int8)))
case("bad-msize-np-nan", lambda: up(one, marker_size=np.array([np.nan, 1.0])))
case("bad-msize-np-2d", lambda: up(one, marker_size=np.array([[-1, 2]])))
case("bad-msize-np-str", lambda: up(one, marker_size=np.array(["a", "b"])))
case("bad-msize-np-bool", lambda: up(one, marker_size=np.array([True, False])))
case("bad-msize-np-object", lambda: up(one, marker_size=np.array([1, -1], dtype=object)))
case("bad-msymbol-list", lambda: up(one, marker_symbol=["star"]))
case("bad-msymbol-mixed", lambda: up(one, marker_symbol=["x", "star", 3, None, True, "X", " x"]))
case("bad-msymbol-np", lambda: up(one, marker_symbol=np.array(["star", "x"])))
case("bad-msymbol-np-object", lambda: up(one, marker_symbol=np.array([None, "x"], dtype=object)))
case("bad-msymbol-np-int", lambda: up(one, marker_symbol=np.array([-1, 2], dtype=np.int8)))
case("bad-mcolor-list", lambda: up(one, marker_color=["gibberish"]))
# (PR #9684's review: a NumPy number is compared by its exact value, an integer past 2**53 too, and a NumPy complex
# number in NumPy's order, its real part and then its imaginary part; a Python complex number can't be ordered)
case("bad-msize-np-complex", lambda: up(one, marker_size=[np.complex64(-1j), 2]))
case("bad-msize-np-complex-nan", lambda: up(one, marker_size=[np.complex128(complex("nan")), np.complex128(-1 + 0j)]))
case("bad-msize-py-complex", lambda: up(one, marker_size=[1j]))
case("bad-msize-np-big-uint", lambda: up(one, marker_size=[np.uint64(2**53 + 1), -1]))
case("bad-msize-np-big-int", lambda: up(one, marker_size=[np.int64(2**63 - 1), np.int64(-2**63)]))
case("bad-msize-np-complex-scalar", lambda: up(one, marker_size=np.complex64(-1j)))
case("msize-np-big-uint-scalar", lambda: up(one, marker_size=np.uint64(2**53 + 1)))
case("width-np-big-int-scalar", lambda: up(one, line_width=np.int64(2**63 - 1)))
