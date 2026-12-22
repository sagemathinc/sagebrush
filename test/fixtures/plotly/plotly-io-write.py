# Ruling on the re-land's review: write_json of an invalid figure dict is plotly's ValueError and leaves an existing file unchanged. The output recorded from plotly 7.1.0 is plotly-io-write-7.1.0.txt
import os, tempfile, json
import plotly.express as px, plotly.io as pio
p = os.path.join(tempfile.mkdtemp(), "f.json")
for k, v in (("opacity", 1.5), ("bogus", 1)):
    open(p, "w").write("old")
    d = px.line_3d(x=[0, 1], y=[2, 3], z=[4, 5]).to_dict(); d["data"][0][k] = v
    try: pio.write_json(d, p); print("written")
    except ValueError as e: print("ValueError", str(e).strip().split("\n")[0])
    print(open(p).read())
d = px.line_3d(x=[0, 1.5], y=[2, 3], z=[4, 5], color=["a", "b"], title="T").to_dict()
pio.write_json(d, p); print(json.loads(open(p).read()) == json.loads(pio.to_json(d)))
d["data"][0]["opacity"] = .5; print(len(pio.to_json(d)) > 0)
