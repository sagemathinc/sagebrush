# Title-like text given as something other than a string: plotly's string validator makes a number its string and
# refuses the rest (NumPy's own integers too); plotly express's labels= must be strings. A line per value;
# plotly-title-text-7.1.0.txt is what plotly 7.1.0 prints for this program.
import json
from decimal import Decimal
import numpy as np
import plotly.express as px


def line(**kw):
    return px.line_3d(x=[0, 1], y=[1, 2], z=[2, 3], **kw)


def case(label, f, message=True):
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, " ".join(str(e).split())) if message else type(e).__name__
    print(label, out)


def layout(f):
    d = f.to_dict()["layout"]
    return [d.get("title"), d.get("margin"), f.layout.title.text]


values = [7, 2024, 2.5, 0, 0.0, "", None, "a", True, False, float("nan"), float("inf"), 1e20, -3, 10**30, np.float64(2.5),
          np.int64(7), np.float32(2.5), Decimal("1.5"), 1j, b"x", [1], (1,), {"text": "a"}, {}, []]
for v in values:
    case("title=%r" % (v,), lambda: layout(line(title=v)))
print(json.loads(line(title=7).to_json())["layout"]["title"])
for path in ("title", "title_text", "legend_title", "scene_xaxis_title", "scene_zaxis_title_text"):
    for v in (7, 2.5, True, np.float64(2.5), np.int64(7), [1]):
        def updated():
            d = line().update_layout(**{path: v}).to_dict()["layout"]
            return [d.get("title"), d["legend"].get("title"), d["scene"]["xaxis"]["title"], d["scene"]["zaxis"]["title"]]
        case("update_layout(%s=%r)" % (path, v), updated)
for name in ("name", "hovertemplate", "legendgroup"):
    for v in (7, 2.5, True, np.int64(7)):
        case("update_traces(%s=%r)" % (name, v), lambda: line().update_traces(**{name: v}).to_dict()["data"][0][name])
# (plotly express joins the labels into the hover text: TypeError for a number, unused ones aside)
for key in ("x", "y", "z", "color", "unused"):
    for v in (7, 2.5, None, "p"):
        case("labels={%r: %r}" % (key, v),
             lambda: line(color=["u", "v"], labels={key: v}).data[0].hovertemplate, message=False)
# (against no recorded value: a title given is the one update_layout sets, a number's its str)
for v in (7, 2.5, True, 1e20, -3):
    print(v, line(title=v).layout.title.text == line().update_layout(title_text=v).layout.title.text == str(v))
