# update_traces and uid, as plotly 7.1.0's: uid=None clears it; any value its str, an invalid one plotly's ValueError; selectors, batches and overwrite through the same path as the other properties; a refused value reserves no place in the key order; a property cleared and set again comes last. The output recorded from plotly 7.1.0 is plotly-uid-7.1.0.txt
import json
import plotly.express as px
def F():
    return px.line_3d(x=[1, 2], y=[3, 4], z=[5, 6])
def show(f):
    d = f.to_dict()["data"][0]
    return repr(f.data[0].uid), "uid" in json.loads(f.to_json(remove_uids=False))["data"][0], list(d)[-2:]
def err(fn):
    try: fn(); return "ok"
    except Exception as e: return "%s: %s" % (type(e).__name__, str(e).strip().split("\n")[0])
f = F(); f.data[0].uid = "abc"; f.update_traces(uid=None); print(1, show(f))
for v in ("abc", 5, 1.5, True, [1, 2], b"x", 1j, {}, (1,)):
    f = F(); print(2, repr(v), err(lambda: f.update_traces(uid=v)), repr(f.data[0].uid))
f = F(); f.data[0].uid = "a"; f.update_traces(selector={"uid": None}, uid=None); print(3, show(f))
f = F(); f.data[0].uid = "a"; f.update_traces(selector={"uid": "a"}, uid=None); print(3, show(f), f.data[0]["uid"])
f = F(); f.data[0].uid = "a"; f.update_traces(uid=None, overwrite=True); print(4, show(f))
f = F(); f.update_traces({"uid": "a"}, uid=None); print(5, show(f))
f = F(); f.data[0].uid = "a"; f.update_traces({"uid": "b"}, uid="a"); print(5, show(f))
f = F(); print(6, err(lambda: f.update_traces(opacity=2, uid="x"))); f.update_traces(visible=False).update_traces(uid="b"); print(6, show(f))
f = F(); f.update_traces(opacity=.5); f.update_traces(uid="q"); f.update_traces(opacity=None); f.update_traces(opacity=.2); print(7, list(f.to_dict()["data"][0])[-3:])
