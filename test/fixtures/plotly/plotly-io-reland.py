# Codex review of the plotly.io re-land: integers that fit neither int64 nor uint64 together stay exact (an object
# column); a trace's uid kept by to_dict and to_json(remove_uids=False). The output recorded from plotly 7.1.0 is
# plotly-io-reland-7.1.0.txt
import json, plotly.express as px
for x in ([-1, 2**63 + 1, None], [-1, 2**63], [0, 2**63 + 1, None], [-1, 2**63 - 1, None]):
    print(1, json.loads(px.line_3d(x=x, y=[0, 1, 2][:len(x)], z=[0, 1, 2][:len(x)]).to_json())["data"][0]["x"])
f = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5])
f.data[0].uid = "abc"
d = f.to_dict(); print(8, d["data"][0].get("uid"), list(d["data"][0])[-2:])
print(8, "uid" in json.loads(f.to_json(remove_uids=False))["data"][0], "uid" in json.loads(f.to_json())["data"][0])
