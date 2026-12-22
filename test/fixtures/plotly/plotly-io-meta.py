# Codex final round on #15215: only a trace data array (x, y, z, customdata, ids) is a typed array; meta stays a list a hover template indexes. The output recorded from plotly 7.1.0 is plotly-io-meta-7.1.0.txt
import json
import numpy as np
import plotly.express as px, plotly.io as pio
x = [0, 1, 2, 3, 4]
d = px.line_3d(x=x, y=x, z=x).to_dict()
d["data"][0].update(meta=np.percentile(x, [25, 75]), hovertemplate="Q1=%{meta[0]} Q3=%{meta[1]}")
j = json.loads(pio.to_json(d))["data"][0]
print(j["meta"], j["hovertemplate"])
d["data"][0]["customdata"] = np.array([[1, 2], [3, 4]]); print(json.loads(pio.to_json(d))["data"][0]["customdata"])
d["data"][0]["x"] = np.array([1, 2]); print(json.loads(pio.to_json(d))["data"][0]["x"])
