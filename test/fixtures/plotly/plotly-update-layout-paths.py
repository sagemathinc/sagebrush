# update_layout's key paths and Camera's properties (#16301): run under plotly 7.1.0 to record
# plotly-update-layout-paths-7.1.0.txt; Sagebrush's output must match it line for line.
import json
import plotly.express as px


def fig():
    return px.line_3d(x=[0], y=[1], z=[2])


def first(e):
    return "%s: %s" % (type(e).__name__, str(e).strip().splitlines()[0])


# a path written with dots, brackets, a subplot's number or as a tuple: the camera eye's x each time
for key in ["scene.camera.eye.x", "scene[camera][eye][x]", "scene1_camera_eye_x", ("scene", "camera", "eye", "x"),
            "scene.camera_eye.x", "scene1.camera.eye.x", "margin[t]", "scene.aspectratio.z"]:
    f = fig().update_layout({key: 2})
    print(repr(key), f.layout.scene.camera.eye.x, f.layout.margin.t, f.layout.scene.aspectratio.z)
# as keywords and inside a dict
f = fig().update_layout(scene={"camera.eye.y": 3, "camera_up": {"z": 1}})
print(f.layout.scene.camera.eye.y, f.layout.scene.camera.up.z)
# Camera's properties, all of them: an unknown name is plotly's ValueError; its projection type
for kw in [dict(scene_camera_bad=1), dict(scene_camera_eye={"bad": 1}), dict(scene_camera_projection_type="bad"),
           dict(scene_camera_projection={"bad": 1}), dict(scene_camera_projection=5)]:
    try:
        fig().update_layout(**kw)
    except ValueError as e:
        print(first(e))
f = fig().update_layout(scene_camera_projection_type="orthographic")
print(f.layout.scene.camera.projection.type, f.to_dict()["layout"]["scene"]["camera"])
f = fig().update_layout({"scene.camera.projection": {"type": "perspective"}})
print(f.layout.scene.camera.projection.type)
# the MIME layout of a figure update_layout never touched: plotly express's, its top margin included
for f in (fig(), px.line_3d(x=[0], y=[1], z=[2], title="T")):
    layout = json.loads(f.to_json())["layout"]
    del layout["template"]
    print(json.dumps(layout, sort_keys=True))
