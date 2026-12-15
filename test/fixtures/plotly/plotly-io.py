# Figure.to_dict and plotly.io (to_json, write_json): the output recorded from plotly 7.1.0 is plotly-io-7.1.0.txt
import io, json, os, tempfile
import plotly, plotly.express as px, plotly.io as pio
for kw in ({}, dict(color=["a", "b"], title="T <x/y>")):
    fig = px.line_3d(x=[0, 1], y=[0.5, 1], z=[1, 2], **kw)
    d = fig.to_dict()
    print(sorted(d), list(d["layout"]), [list(t) for t in d["data"]])
    print(json.dumps({k: v for k, v in d["layout"].items() if k != "template"}, sort_keys=False))
    print(json.dumps(d["data"]))
    s = pio.to_json(fig)
    print(type(s).__name__, len(s), s == fig.to_json(), s[:160])
    print(pio.to_json(fig, pretty=True)[:200])
    print(json.loads(s) == d, d["layout"]["template"] == px.line_3d(x=[0], y=[0], z=[0]).to_dict()["layout"]["template"])
d["layout"]["title"]["text"] = "changed"; print(fig.to_dict()["layout"]["title"])
b = io.StringIO(); pio.write_json(fig, b); print(b.getvalue() == pio.to_json(fig))
p = os.path.join(tempfile.mkdtemp(), "f.json"); fig.write_json(p, pretty=True); print(open(p).read() == pio.to_json(fig, pretty=True))
print(pio.to_json(d) == pio.to_json(fig), hasattr(plotly, "io"))
for bad in (lambda: pio.to_json(3), lambda: pio.to_json(fig, engine="x")):
    try: bad()
    except Exception as e: print(type(e).__name__, str(e).split("\n")[0])
