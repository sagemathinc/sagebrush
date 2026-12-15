# Follow-up to #15900: update_traces(uid=None) clears a uid; a figure dict's marker/line checked a sub-property at a time and per-point arrays an element at a time, so write_json of an invalid one leaves the file alone. The output recorded from plotly 7.1.0 is plotly-io-followup-7.1.0.txt
import os, tempfile, json
import plotly.express as px, plotly.io as pio
p = os.path.join(tempfile.mkdtemp(), "f.json")
for m in ({"size": [5, 8], "opacity": 1.5}, {"opacity": 1.5, "size": [5, 8]}, {"size": [5, -2]}):
    open(p, "w").write("old")
    d = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).to_dict(); d["data"][0]["marker"] = m
    try: pio.write_json(d, p); print("written")
    except ValueError as e: print("ValueError", str(e).strip().split("\n")[0])
    print(open(p).read())
open(p, "w").write("old")
d = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).to_dict(); d["data"][0]["line"] = {"colorscale": "Viridis", "width": -1}
try: pio.write_json(d, p); print("written")
except ValueError as e: print("ValueError", str(e).strip().split("\n")[0])
print(open(p).read())
for v in ("abc", 5, 1.5, True):
    f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]); f.update_traces(uid=v); print(repr(v), repr(f.to_dict()["data"][0].get("uid")))
f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]); f.data[0].uid = "abc"; f.update_traces(uid=None)
print("cleared", "uid" in f.to_dict()["data"][0], "uid" in json.loads(f.to_json(remove_uids=False))["data"][0])
f.update_traces(opacity=.5); f.data[0].uid = "q"; print(list(f.to_dict()["data"][0])[-3:])
for m in ({"size": [5, "a", -3]}, {"opacity": [0.5, 2]}, {"color": ["red", "nocolor"]}):
    d = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).to_dict(); d["data"][0]["marker"] = m
    try: pio.to_json(d); print(m, "accepted")
    except ValueError as e: print(m, str(e).strip().split("\n")[0], str(e).strip().split("\n")[1].strip() if "\n" in str(e).strip() else "")
