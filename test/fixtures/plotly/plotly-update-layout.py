# Figure.update_layout on a plotly express figure (#4160): scene_camera (the course's call), magic-underscore paths, dict1 with keywords, overwrite, the title/size/legend/margin keywords, and plotly's errors. The output recorded from plotly 7.1.0 is plotly-update-layout-7.1.0.txt
import json
import plotly.express as px
def lay(f):
    return json.dumps({k: v for k, v in f.to_dict()["layout"].items() if k != "template"})
def err(fn):
    try: fn(); return "accepted"
    except Exception as e: return "%s: %s" % (type(e).__name__, str(e).strip().split("\n")[0])
f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5])
print(f.update_layout(scene_camera=dict(eye=dict(x=-1.5, y=1.25, z=0.8))) is f)
print(lay(f))
f.update_layout(scene_camera_eye_z=2, title="T", width=500); print(lay(f))
f.update_layout(scene_camera=dict(up=dict(z=1)), overwrite=True); print(json.dumps(f.to_dict()["layout"]["scene"]))
f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]); f.update_layout({"scene": {"camera": {"eye": {"x": 2}}}}, scene_camera_eye_y=1)
print(json.dumps(f.to_dict()["layout"]["scene"]["camera"]), json.loads(f.to_json())["layout"]["scene"]["camera"])
g = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5], color=["a", "b"])
g.update_layout(title="T", width=600, height=400, scene_xaxis_title="a", scene=dict(yaxis_title="b"), legend_title_text="L", showlegend=False, margin=dict(l=0, r=0, b=0, t=30))
print(lay(g))
for kw in (dict(scene_camera_eye_x="a"), dict(width=5), dict(scene_camera=dict(eye=dict(w=1))), dict(scene_camera_eye=[1, 2, 3])):
    print(kw, err(lambda: px.line_3d(x=[0], y=[0], z=[0]).update_layout(**kw)))
m = json.loads(px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).update_layout(scene_camera=dict(eye=dict(x=-1.5, y=1.25, z=0.8))).to_json())
print(m["layout"]["scene"]["camera"])
