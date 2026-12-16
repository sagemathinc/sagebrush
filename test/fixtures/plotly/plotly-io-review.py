# Codex review of #15215: grouped columns, strict JSON, conversions, key order, uids, figure recognition, engines, files and renderers; the output recorded from plotly 7.1.0 is plotly-io-review-7.1.0.txt
import io, json, os, tempfile, datetime, pathlib
import numpy as np
import plotly.express as px, plotly.io as pio
def r(f):
    try: return f()
    except Exception as e: return "%s: %s" % (type(e).__name__, str(e).strip().split("\n")[0])
# 1, 6: grouped columns
for x in ([0.5, 2**70 + 1], [0.5, 2**63], [0.5, 1, None], [0, 1, None]):
    g = px.line_3d(x=x, y=list(range(len(x))), z=list(range(len(x))), color=[str(i) for i in range(len(x))])
    print(1, json.loads(g.to_json())["data"][1]["x"], [json.loads(g.to_json())["data"][i]["x"] for i in range(len(x))])
g = px.line_3d(x=[0, 1, None], y=[0, 1, 2], z=[0, 1, 2]); print(6, json.loads(g.to_json())["data"][0]["x"])
f = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1])
# 3: non-finite
d = f.to_dict(); d["data"][0]["x"] = [float("inf"), float("nan")]
print(3, json.loads(pio.to_json(d))["data"][0]["x"], pio.to_json(d, pretty=True).count("null"))
b = io.StringIO(); pio.write_json(d, b); print(3, json.loads(b.getvalue())["data"][0]["x"])
# 4: arrays and dates
d = f.to_dict(); d["data"][0]["x"] = np.array([1, 2]); print(4, json.loads(pio.to_json(d))["data"][0]["x"], json.loads(pio.to_json(d, validate=False))["data"][0]["x"])
d = f.to_dict(); d["data"][0]["x"] = [datetime.date(2023, 1, 1), datetime.datetime(2023, 1, 1, 5)]; print(4, json.loads(pio.to_json(d))["data"][0]["x"])
# 8: empty title; keys set later
print(8, sorted(px.line_3d(x=[0], y=[0], z=[0], title="").to_dict()["layout"]) )
f2 = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1]); f2.update_traces(opacity=.5); f2.update_traces(connectgaps=True); f2.update_traces(name="n", visible=True)
print(8, list(f2.to_dict()["data"][0]))
f3 = px.line_3d(x=[0, 1], y=[0, 1], z=[0, 1]); f3.update_traces(visible=True, connectgaps=True, opacity=.5); print(8, list(f3.to_dict()["data"][0]))
# 9: a dict's order; uids
d = f.to_dict(); j = json.loads(pio.to_json(d)); print(9, list(j["layout"]), list(j["data"][0]))
d2 = f.to_dict(); d2["data"][0]["uid"] = "u"; pio.to_json(d2, validate=False); print(9, "uid" in d2["data"][0])
d3 = f.to_dict(); d3["data"][0]["uid"] = "u"; pio.to_json(d3); print(9, "uid" in d3["data"][0])
# 10: what is a figure
print(10, pio.to_json(f.data[0].line))
class O:
    def to_dict(self): return {"x": [1]}
print(10, r(lambda: pio.to_json(O())))
# 11, 12: engines, files
print(11, r(lambda: pio.to_json(f, engine="orjson")), r(lambda: pio.to_json(f, engine="x")), pio.to_json(f, engine="json") == pio.to_json(f))
print(12, r(lambda: pio.write_json(f, 9)))
t = tempfile.mkdtemp(); p = os.path.join(t, "p.json")
print(12, r(lambda: pio.write_json(f, pathlib.PurePath(p))).replace(p, "<p>"), os.path.exists(p))
pio.write_json(f, pathlib.Path(p)); print(12, open(p).read() == pio.to_json(f))
# 5: show
print(5, r(lambda: pio.show(f, renderer="nonexistent")), r(lambda: f.show(renderer="json+bogus")))
