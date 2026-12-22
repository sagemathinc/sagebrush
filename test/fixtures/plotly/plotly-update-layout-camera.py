# update_layout and Camera's properties (#16301): run under plotly 7.1.0 to record
# plotly-update-layout-camera-7.1.0.txt; Sagebrush's output must match it line for line.
import json
import plotly.express as px


def fig():
    return px.line_3d(x=[0], y=[1], z=[2])


def first(e):
    return "%s: %s" % (type(e).__name__, str(e).strip().splitlines()[0])


# the camera set by keyword paths and in a dict, its up vector too
f = fig().update_layout(scene_camera_eye_y=3, scene={"camera_up": {"z": 1}})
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
f = fig().update_layout(scene={"camera": {"projection": {"type": "perspective"}}})
print(f.layout.scene.camera.projection.type)
# the MIME layout of a figure update_layout never touched: plotly express's, its top margin included
for f in (fig(), px.line_3d(x=[0], y=[1], z=[2], title="T")):
    layout = json.loads(f.to_json())["layout"]
    del layout["template"]
    print(json.dumps(layout, sort_keys=True))
