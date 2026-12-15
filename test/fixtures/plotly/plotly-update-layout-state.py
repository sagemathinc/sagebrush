# Figure.update_layout's state (#4160, Codex round 1 on the update_layout PR): nested merges in order, overwrite, None clearing a value or emptying a compound, an empty dict leaving nothing, aspect-ratio bounds, reads of fig.layout, a Decimal and non-finite numbers, what a refused value leaves set, errors' property paths, positional arguments, a compound's own key order, and repeated updates; Codex round 2: a fig.layout view kept from before an update (a view of a compound update_layout replaces keeping what it had), a number as a title, None on a path set in the same call, an empty compound inside an overwritten one, an equal number, and another figure's compound; Codex round 3: a property set on a view (fig.layout.width = 300) as update_layout sets it, and copy.deepcopy of a figure whose layout was read; Codex round 4: copy.copy of a figure as independent as a deep copy (plotly copies a figure whole). The output recorded from plotly 7.1.0 is plotly-update-layout-state-7.1.0.txt
import json, sys
from decimal import Decimal
import plotly.express as px
def F(): return px.line_3d(x=[0], y=[1], z=[2])
def lay(f): return {k: v for k, v in f.to_dict()["layout"].items() if k != "template"}
def err(fn):
    try: r = fn(); return "ok"
    except Exception as e: return "%s: %s" % (type(e).__name__, str(e).strip().split("\n")[0])
def show(label, fn):
    try: print(label, fn())
    except Exception as e: print(label, "%s: %s" % (type(e).__name__, str(e).strip().split("\n")[0]))
show("1a", lambda: lay(F().update_layout(scene_camera=dict(eye_x=1, eye=dict(y=2))))["scene"])
show("1b", lambda: lay(F().update_layout(scene_camera=dict(eye_x=1, eye=dict(x=2, y=2)), overwrite=True))["scene"])
show("2a", lambda: lay(F().update_layout(width=100).update_layout(width=None)))
show("2b", lambda: lay(F().update_layout(scene_camera_eye_x=1).update_layout(scene_camera=None))["scene"])
show("2c", lambda: lay(F().update_layout(scene_camera={}))["scene"])
show("2d", lambda: lay(F().update_layout(scene_camera={}, overwrite=True))["scene"])
show("2e", lambda: lay(F().update_layout(margin=None, legend=None)))
for a in "xyz":
    show("3" + a, lambda: err(lambda: F().update_layout(**{"scene_aspectratio_" + a: -1})))
show("3z0", lambda: lay(F().update_layout(scene_aspectratio=dict(x=0, y=0, z=0)))["scene"])
def reads():
    f = F().update_layout(title="T", legend_title_text="K", scene_xaxis_title="A", scene_camera_eye_x=3)
    l = f.layout
    return (l.title.text, l.legend.title.text, l.scene.xaxis.title.text, l.scene.yaxis.title.text, l.scene.camera.eye.x, l.scene.camera.eye.y, l.width)
show("4", reads)
show("4b", lambda: (F().layout.title.text, F().layout.scene.xaxis.title.text, F().layout.legend.title.text))
def mime(v):
    f = F().update_layout(scene_camera_eye_x=v)
    d = json.loads(f.to_json())
    return d["layout"]["scene"]["camera"], lay(f)["scene"]["camera"]
for v in (Decimal("0.25"), float("nan"), float("inf")):
    show("5 %r" % v, lambda: mime(v))
def partial(*a, **k):
    f = F()
    e = err(lambda: f.update_layout(*a, **k))
    l = lay(f)
    return e, l.get("width"), l.get("height")
show("6a", lambda: partial(width=300, height=4))
show("6b", lambda: partial({"width": 300}, height=4))
show("8a", lambda: err(lambda: F().update_layout(scene_camera=dict(eye=[1, 2, 3]))))
show("8b", lambda: err(lambda: F().update_layout(title=[])))
show("8c", lambda: err(lambda: F().update_layout(scene_camera_eye=[1, 2, 3])))
show("9a", lambda: err(lambda: F().update_layout(0, width=100)))
show("9b", lambda: err(lambda: F().update_layout(1)))
show("bk", lambda: lay(F().update_layout(scene_camera_eye=dict(z=1, y=2, x=3), overwrite=True))["scene"]["camera"])
show("t1", lambda: lay(F().update_layout(title=dict(text="A")).update_layout(title="B")))
show("t2", lambda: lay(F().update_layout(title="A").update_layout(title=None)))
show("m1", lambda: lay(F().update_layout(margin_l=1)))
show("seq", lambda: lay(F().update_layout(width=200).update_layout(width=None).update_layout(width=300)))
def saved():
    f = F(); l = f.layout; eye = f.layout.scene.camera.eye; xt = f.layout.scene.xaxis.title
    f.update_layout(width=640, title="Track", scene_camera_eye_x=2, scene_xaxis_title="A")
    r = (l.width, l.title.text, l.scene.camera.eye.x, eye.x, xt.text)
    f.update_layout(width=None, scene_camera=None)
    return r, (l.width, eye.x, l.scene.camera.eye.y)
show("saved", saved)
show("num", lambda: (lambda f: (f.layout.title.text, f.layout.scene.xaxis.title.text, f.layout.legend.title.text))(F().update_layout(title=2026, scene_xaxis_title=1.5, legend_title=3)))
show("bool", lambda: F().update_layout(title=True).layout.title.text)
show("b2", lambda: lay(F().update_layout(scene_camera_eye=dict(x=1), scene_camera_eye_x=None))["scene"].get("camera"))
show("b3", lambda: lay(F().update_layout(scene_camera=dict(eye={}, up=dict(z=1)), overwrite=True))["scene"].get("camera"))
show("b4", lambda: repr(F().update_layout(width=500).update_layout(width=500.0).layout.width))
def reuse():
    a, b = F(), F(); a.update_layout(scene_camera_eye_x=2); b.update_layout(scene_camera=a.layout.scene.camera); return b.layout.scene.camera.eye.x
show("b5", reuse)
import copy
def attr_then_update():
    f = F(); f.layout.width = 300; f.layout.scene.camera.eye.x = 1
    f.update_layout(width=640, scene_camera_eye_x=2)
    return f.layout.width, f.layout.scene.camera.eye.x, lay(f)["width"], lay(f)["scene"]["camera"]
show("attr", attr_then_update)
def attr_more():
    f = F(); l = f.layout
    l.title = "T"; l.scene.xaxis.title.text = "A"; l["height"] = 400; l.scene.camera = dict(up=dict(z=1)); l.width = None
    return lay(f), l.title.text, l.height
show("attr2", attr_more)
show("attr_bad", lambda: setattr(F().layout, "width", 5))
show("attr_bad2", lambda: setattr(F().layout.scene.camera.eye, "w", 5))
def deep():
    f = F(); _ = f.layout.scene.camera.eye.x
    g = copy.deepcopy(f)
    g.update_layout(width=700, scene_camera_eye_x=3)
    return lay(f).get("width"), lay(g).get("width"), f.layout.scene.camera.eye.x, g.layout.scene.camera.eye.x
show("deep", deep)
def deep2():
    f = F().update_layout(width=300); l = f.layout
    g = copy.deepcopy(f); g.layout.width = 400
    return l.width, f.layout.width, g.layout.width
show("deep2", deep2)
def shallow():
    f = F(); l = f.layout
    g = copy.copy(f); g.layout.width = 640; g.update_layout(height=300, scene_camera_eye_x=2); g.data[0].name = "Z"
    return f.layout.width, f.layout.height, l.width, f.layout.scene.camera.eye.x, f.data[0].name, g.layout.width, g.layout.height, g.layout.scene.camera.eye.x, g.data[0] is f.data[0]
show("shallow", shallow)
def shallow2():
    f = F().update_layout(width=300); g = copy.copy(f); f.layout.width = 500
    return f.layout.width, g.layout.width
show("shallow2", shallow2)
