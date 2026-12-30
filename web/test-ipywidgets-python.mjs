// ci: web-runner order=414
// Sagebrush's ipywidgets (lib/ipywidgets, lib/_interact.py), their state against the page's, under the host's CPython
// with a stand-in page (no browser): it holds each interact's controls as the page does, applies the "update" redraws,
// and moves a control or clicks a button the way the page sends it (every control's value). The semantics are
// ipywidgets 8.1's (the selection widgets also against ipywidgets 8.1.8's own traces of generated programs,
// test/fixtures/ipywidgets-selection-oracle.json): a button's clicks kept across a redraw; nested displays never redraw the wrong control; values
// clipped into bounds (a non-finite one too), progress bars' defaults, validation and style; new options select the
// first (unless they are the same, or nothing was selected); FloatRangeSlider's fractions kept; a widget given to interact
// (or as a parameter's default) stays the control's, both ways, its other views kept in step; an observer's correction drawn; a callback's change
// to another control of the same group not undone by that group's stale value; one widget shown twice kept in step.
//   node web/test-ipywidgets-python.mjs
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const lib = join(fileURLToPath(new URL(".", import.meta.url)), "..", "lib");
const setup = String.raw`
import builtins, datetime, decimal, fractions, json, sys  # (the host's, before lib, which has its own, is on the path; printing an error loads more)
import io, traceback
try:
    {}[0]
except KeyError as e:
    traceback.print_exception(e, file=io.StringIO())
sys.tracebacklimit = 0
sys.path.insert(0, sys.argv[1])
SHOWN = {"progress", "html", "text"}
class Page:
    def __init__(self):
        self.specs, self.vals = {}, {}
    def host(self, op, *a):
        if op == "interact":
            sp = json.loads(a[0]); self.specs[sp["id"]] = {c["name"]: c for c in sp["controls"]}
            self.vals[sp["id"]] = {c["name"]: c.get("value") for c in sp["controls"] if c["kind"] not in SHOWN}
        elif op == "update":
            u = json.loads(a[0])
            for name, c in u["controls"].items():
                self.specs[u["id"]][name] = c
                if c["kind"] not in SHOWN: self.vals[u["id"]][name] = c.get("value")
        elif op == "changed_names":
            self.changed.append(sorted(json.loads(a[0])))
        return True
    changed = []
    def move(self, iid, name, v):
        import _interact
        self.vals[iid][name] = v
        _interact._update(iid, json.dumps(self.vals[iid]))
    def click(self, iid, name):
        self.move(iid, name, (self.vals[iid][name] or 0) + 1)
page = Page()
builtins.__pyjs_host__ = page.host
import ipywidgets as w
def show(x, of=None):
    x._ipython_display_()
    return (of or x)._views[-1][0]
R = {}
`;
const checks = String.raw`
for kind in ("link", "dlink"):
    a, b = w.IntSlider(1), w.IntSlider(2)
    double = lambda v: 2*v
    binding = getattr(w, kind)((a, "value"), (b, "value"), transform=(double, lambda v: v//2) if kind == "link" else double)
    a.value = 7
    R[kind] = [b.value]
    b.value = 8
    R[kind].append(a.value)
    binding.unlink()
    a.value = 9
    R[kind].append(b.value)
# (a page move of a linked widget reports the target too, so the cells reading it rerun: ipywidgets' readers see
#  (4, 4) then (7, 7), not a stale target)
for kind in ("link", "dlink", "jslink"):
    la, lb = w.IntSlider(1), w.IntSlider(2)
    lbind = getattr(w, kind)((la, "value"), (lb, "value"))
    li = show(la); page.changed.clear()
    page.move(li, "_w0", 4); page.move(li, "_w0", 7)
    R["page_" + kind] = [page.changed[:], lb.value]
    lbind.unlink()
b = w.Button(description="Go"); rec = []; b.on_click(lambda x: rec.append(b.description)); i = show(b)
page.click(i, "_w0"); b.description = "Next"; page.click(i, "_w0"); R["button"] = rec
s = w.IntSlider(1); w.interactive_output(lambda x: w.Label("inside")._ipython_display_(), {"x": s}); i2 = show(s)
labels = [k for k in page.specs if k != i2 and page.specs[k].get("_w0", {}).get("kind") == "text"]
s.value = 8; R["nested"] = [page.vals[i2]["_w0"], sorted({page.specs[k]["_w0"]["kind"] for k in labels})]
x = w.FloatSlider(1, max=10); show(x)
try:
    x.value = float("inf"); R["inf"] = x.value
except Exception as e:
    R["inf"] = repr(e)
R["floatprogress_max"] = w.FloatProgress(5).max
q = w.IntProgress(value=20, max=10); r = [q.value]; q.value = -1; r.append(q.value); q.value = 4.9; r.append(q.value); q.max = 3; r.append(q.value); R["progress_clip"] = r
def err(f):
    try:
        f(); return "no error"
    except w.TraitError:
        return "TraitError"
R["progress_min_max"] = err(lambda: w.IntProgress(min=10, max=3))
p = w.IntProgress(); p.style.bar_color = "red"; R["style_attr"] = p.style.bar_color
p2 = w.IntProgress(bar_style="INFO", orientation="VERTICAL"); R["normalized"] = [p2.bar_style, p2.orientation]
R["bad_style"] = [err(lambda: w.IntProgress(bar_style="other")), err(lambda: w.IntProgress(orientation="diagonal"))]
p3 = w.IntProgress(style={"bar_color": "rgb(12, 34, 56)"}); i3 = show(p3); R["style_dict"] = page.specs[i3]["_w0"]["color"]
d = w.Dropdown(options=["a", "b"]); i8 = show(d); d.options = ["c", "d"]; v1 = d.value; page.move(i8, "_w0", 1); R["options"] = [v1, d.value]
n = w.IntSlider(8); i9 = show(n); n.max = 3; R["max_shrink"] = [n.value, page.vals[i9]["_w0"]]
n10 = w.IntSlider(2); seen = []; w.interact(lambda x: seen.append(x), x=n10); i10 = n10._views[-1][0]; n10.value = 7; R["interact_widget"] = [seen, page.vals[i10]["x"]]
n11 = w.IntSlider(1); n11.observe(lambda c: setattr(n11, "value", 5) if c["new"] > 5 else None, names="value"); i11 = show(n11); page.move(i11, "_w0", 9); R["correction"] = [n11.value, page.vals[i11]["_w0"]]
n12 = w.IntSlider(1); p12 = w.IntProgress(); w.interactive_output(lambda x: setattr(p12, "value", x), {"x": n12}); i12 = show(w.VBox([n12, p12]), n12); R["initial_linked"] = [p12.value, page.specs[i12]["_w1"]["value"]]
b13 = w.Button(description="B"); n13 = w.IntSlider(1); b13.on_click(lambda x: setattr(n13, "value", 8)); i13 = show(w.VBox([b13, n13]), b13); page.click(i13, "_w0"); R["stale_group"] = [n13.value, page.vals[i13]["_w1"]]
s2 = w.IntSlider(1); a = show(s2); bb = show(s2); page.move(a, "_w0", 4); R["two_views"] = [s2.value, page.vals[bb]["_w0"]]
ir = w.IntRangeSlider(min="2", max="10", step=1.5, value=("-3", "12"))
fr = w.FloatRangeSlider(min="2", max="10", step=None, value=("2.5", "12"))
R["range_cast"] = [repr((x.min, x.max, x.step, x.value)) for x in (ir, fr)]
ir.max = "6"
R["range_bounds"] = [err(lambda: setattr(ir, "min", "7")), ir.min, ir.max, ir.value,
    w.IntRangeSlider(min=-1.9, max=4.8, value=None).value, w.IntRangeSlider(value=(2.8, 2.3)).value,
    err(lambda: w.IntRangeSlider(min=10, max=2, value=(3, 4))), err(lambda: w.FloatRangeSlider(value=(110, 105))),
    err(lambda: w.IntRangeSlider(step=None)), err(lambda: setattr(fr, "value", ("bad", 3)))]
fr = w.FloatRangeSlider(value=(.25, .75), min=0, max=1, step=.05); fr1 = fr.value; fr.value = (.35, .9); R["float_range"] = [list(fr1), list(fr.value)]
d14 = w.Dropdown(options=["a", "b"], value="b"); d14.options = ["a", "b"]; e14 = w.Dropdown(options=[]); e14.options = ["e", "f"]; R["same_options"] = [d14.value, e14.value]
z15 = w.IntSlider(2); seen15 = []; w.interact(lambda x=z15: seen15.append(x)); z15.value = 6
y15 = w.IntSlider(4); w.interact(lambda x, scale=3: None, x=y15); i15 = y15._views[-1][0]; R["widget_default"] = [seen15, sorted(page.specs[i15])]
n16 = w.IntSlider(1); n16.observe(lambda c: setattr(n16, "value", 5) if c["new"] > 5 else None, names="value"); a16 = show(n16)
w.interact(lambda x: None, x=n16); b16 = n16._views[-1][0]; page.move(b16, "x", 9); r16 = [n16.value, page.vals[a16]["_w0"], page.vals[b16]["x"]]
page.move(b16, "x", 3); R["interact_views"] = r16 + [n16.value, page.vals[a16]["_w0"]]
d17 = w.Dropdown(options=["a", "b"]); d17.options = (x for x in "xyz"); R["options_iter"] = [d17.value, list(d17.options)]
r18 = w.FloatRangeSlider(value=(2, 5), min=0, max=10); R["reversed_range"] = [err(lambda: setattr(r18, "value", (6, 3))), list(r18.value), err(lambda: w.IntRangeSlider(value=(6, 3)))]
seen19 = []; L19 = w.FloatLogSlider(value=1000); w.interact(lambda x: seen19.append(x), x=L19); i19 = L19._views[-1][0]
page.move(i19, "x", page.vals[i19]["x"]); R["log_exact"] = [seen19, L19.value]
x20 = w.BoundedIntText(value=5, max=10); a20 = show(x20); w.interact(lambda v: None, v=x20); b20 = x20._views[-1][0]; page.move(b20, "v", "50")
R["bounded_interact"] = [x20.value, page.vals[a20]["_w0"], page.vals[b20]["v"]]
t21 = w.IntText(3); a21 = show(t21); page.move(a21, "_w0", "1.9"); R["int_text"] = [t21.value, page.vals[a21]["_w0"]]
x22 = w.FloatLogSlider(value=4, base=2); a22 = show(x22); x22.base = 10; page.move(a22, "_w0", 3); R["log_base"] = x22.value
f23 = w.FloatsInput(value=[float("nan"), 1.5]); a23 = show(f23); R["nan_tags"] = page.vals[a23]["_w0"]
R["password"] = [repr(w.Password(value="SECRET_MARKER")), "SECRET_MARKER" in repr(w.Password(value="SECRET_MARKER", description="p"))]
def ref(f):
    try:
        return repr(f())
    except w.TraitError:
        return "TraitError"
import io
R["reference"] = [ref(lambda: w.FloatLogSlider().value), ref(lambda: w.FloatLogSlider(base=.5, value=.5).value),
    ref(lambda: w.FloatRangeSlider(min=10, max=20).value), ref(lambda: w.IntRangeSlider(min=10, max=20).value),
    ref(lambda: w.SelectMultiple(options=["a", "b", "c"], index=(1, 2)).value), ref(lambda: w.Select(options=["a", "b"], index=-1)),
    ref(lambda: w.Dropdown(options=["a", "b"], value="z")), ref(lambda: w.Dropdown(options=["a", "b"], label="b").value),
    ref(lambda: w.SelectionSlider()), ref(lambda: w.TagsInput(value=["a", "z"], allowed_tags=["a", "b"])),
    ref(lambda: w.Combobox(options=["red"], ensure_option=True, value="blue").value), ref(lambda: w.Image(value=b"ab").value.tobytes()),
    ref(lambda: w.Image.from_file(io.BytesIO(b"ab"), format="png").value.tobytes()), ref(lambda: w.FileUpload(value=()).value),
    ref(lambda: w.BoundedIntText(min=5, max=3)), ref(lambda: w.Valid(value="False")), ref(lambda: w.ColorsInput(value=["not-a-color"])),
    ref(lambda: w.IntText().step), ref(lambda: w.FloatRangeSlider(value=(1, 3)).lower), ref(lambda: w.TimePicker().step),
    ref(lambda: (lambda x: (x.value, x.index))(w.SelectionRangeSlider(options=["a", "b", "c"], label=("b", "c"))))]
o24 = ["a", "b"]; d24 = w.Dropdown(options=o24, value="b"); a24 = show(d24); o24.append("c"); d24.options = o24
R["appended_options"] = [d24.value, page.specs[a24]["_w0"]["options"], page.specs[a24]["_w0"]["value"]]
e25 = w.Dropdown(options=[]); e25.options = ["e", "f"]; a25 = show(e25); seen25 = []; w.interact(lambda x: seen25.append(x), x=e25)
b25 = e25._views[-1][0]; R["empty_filled"] = [e25.value, page.specs[a25]["_w0"]["value"], page.specs[b25]["x"]["value"], list(seen25)]
page.move(a25, "_w0", 1); R["empty_filled"] += [e25.value, seen25]
d26 = w.Dropdown(options=[("All", None), ("B", "b")], value=None); a26 = show(d26); w.interact(lambda v: None, v=d26); b26 = d26._views[-1][0]
page.move(a26, "_w0", 0); r26 = [(d26.value, d26.label, d26.index), page.vals[a26]["_w0"], page.vals[b26]["v"]]
d26.options = ["a", "b"]; R["none_option"] = r26 + [(d26.value, d26.label, d26.index)]
d27 = w.Dropdown(options=[("A", 1), ("B", 1.0)]); a27 = show(d27); d27.index = 1; R["equal_values"] = [d27.index, d27.label, page.vals[a27]["_w0"]]
d28 = w.Dropdown(options=["a", "b"]); seen28 = []; d28.observe(lambda c: seen28.append(c["name"]), names=["index", "label", "value", "options"])
d28.index = 1; r28 = list(seen28); seen28.clear(); d28.options = ["c", "d"]; R["observers"] = [r28, list(seen28)]
def trait_error(f):
    try:
        f()
    except w.TraitError as e:
        return str(e)
R["multiple_errors"] = [trait_error(f) for f in (
    lambda: w.SelectionRangeSlider(), lambda: w.SelectionRangeSlider(options=["a"], index=[0]),
    lambda: w.SelectionRangeSlider(options=["a"], index=(1, 0)), lambda: w.SelectionRangeSlider(options=["a"], value=()),
    lambda: setattr(w.SelectionRangeSlider(options=["a"]), "value", ()),
    lambda: setattr(w.SelectionRangeSlider(options=["a"]), "options", []),
    lambda: w.SelectMultiple(value=None), lambda: w.SelectMultiple(index=["a"]), lambda: w.SelectMultiple(label=[1]),
    lambda: w.SelectMultiple(index=[0]), lambda: w.SelectMultiple(value=["z"]), lambda: w.SelectMultiple(label=["z"]))]
def selection_state(x):
    return [x.index, x.value, x.label]
class IgnoreCase:
    def __bool__(self):
        return False
    def __call__(self, a, b):
        return a.lower() == b.lower()
m29 = w.SelectMultiple(options=(("A", "red"), ("B", "blue")), equals=IgnoreCase(), value=["BLUE", "Red"])
r29 = [selection_state(m29)]; m29.index = [1.0, 1.0]; r29.append(selection_state(m29)); m29.label = [b"A"]
R["multiple_equals"] = r29 + [selection_state(m29), w.SelectMultiple(equals=None).equals is None]
s30 = w.SelectionRangeSlider(options=["a", "b"]); r30 = [selection_state(s30)]; s30.value = ()
s30 = w.SelectionRangeSlider(options=["a", "b"], index=(0, 0)); r30.append(selection_state(s30)); s30.options = ["c", "d"]
R["range_default"] = r30 + [selection_state(s30)]
d29 = w.Dropdown(options=["a", "b"]); e29 = w.Dropdown(options=["c", "d"], index=1); seen29 = []
d29.observe(lambda c: setattr(e29, "options", ["e", "f"]), names="index")
w.interact(lambda x, y: seen29.append((x, y)), x=d29, y=e29); i29 = d29._views[-1][0]
page.move(i29, "x", 1); R["dependent_dropdown"] = [seen29[-1], e29.index, page.vals[i29]["y"], page.specs[i29]["y"]["options"]]
c31 = w.Combobox(options=["red"], ensure_option=True); a31 = show(c31); c31.options = ["blue"]
R["combobox_options"] = [list(c31.options), page.specs[a31]["_w0"].get("options")]
R["combobox_late"] = []
for show31 in (show, lambda x: (w.interact(lambda v: None, v=x), x._views[-1][0])[1]):
    for ensure31 in (True, False):
        b31 = w.Combobox(value="NY", options=["NY", "SF"], ensure_option=ensure31); j31 = show31(b31); n31 = list(page.specs[j31])[0]
        b31.options = ["Paris", "Lyon"]; b31.value = "Paris"; page.move(j31, n31, "SF")
        got31 = [b31.value, page.vals[j31][n31]]; page.move(j31, n31, "Lyon"); R["combobox_late"].append(got31 + [b31.value])
ch32 = {"Jan": 1, "Feb": 2, "Mar": 3}; x32 = w.SelectMultiple(options=ch32, value=(2, 3)); ev32 = []
x32.observe(lambda c: ev32.append(c["name"]), names="value"); ch32["Apr"] = 4; x32.options = ch32
R["dict_updated"] = [x32.value, ev32]
d33 = w.Dropdown(options=["a", "b"]); e33 = w.Dropdown(options=["c", "d"], index=1); seen33 = []
d33.observe(lambda c: setattr(e33, "options", ["e", "f"]), names="index")
w.interact(lambda y, x: seen33.append((x, y)), y=e33, x=d33); i33 = d33._views[-1][0]
page.move(i33, "x", 1); R["dependent_first"] = seen33[-1]
# (interact(f, n=fixed(5)) with a widget as n's default: the argument wins)
s34 = w.IntSlider(3); seen34 = []
def f34(x, n=s34):
    seen34.append((x, n))
w.interact(f34, x=(0, 4), n=w.fixed(5)); s34.value = 9
R["default_overridden"] = [seen34, len(s34._views)]
# (an interact that can't be set up leaves no view: the next one, taking its number, isn't redrawn by that slider)
s35 = w.IntSlider(3); r35 = []
try:
    w.interact(lambda x, y: None, x=s35)
except Exception as e:
    r35.append(type(e).__name__)
t35 = w.IntSlider(1); w.interact(lambda x: None, x=t35); i35 = t35._views[-1][0]; s35.value = 77
R["failed_setup"] = r35 + [len(s35._views), page.vals[i35]["x"], page.specs[i35]["x"]["value"]]
# (each trait given is checked, and which one wins never depends on the hash seed)
R["both_given"] = [ref(lambda: selection_state(w.Dropdown(options=["a", "b"], index=0, value="b"))),
    ref(lambda: selection_state(w.Dropdown(options=["a", "b"], value="a", label="b"))), ref(lambda: w.Dropdown(options=["a", "b"], index=0, value="z")),
    ref(lambda: w.Dropdown(options=["a", "b"], index=7, value="a")), ref(lambda: w.Dropdown(options=["a", "b"], value="a", label="z"))]
x36 = w.FloatSlider(1, max=3); i36 = show(x36); x36.step = None; st36 = page.specs[i36]["_w0"]["step"]; page.move(i36, "_w0", 1.2345)
R["no_step"] = [st36, x36.value, err(lambda: setattr(w.IntSlider(), "step", None)), err(lambda: w.IntRangeSlider(step=None)), w.FloatLogSlider(step=None).step, w.IntSlider(step=None).step, w.Play(step=None).step, w.BoundedIntText(step=None).step]
# (index and label of a choice whose value is the same: a cell reading them reruns)
d37 = w.Dropdown(options=[("one", 1), ("uno", 1)]); i37 = show(d37); page.changed.clear(); page.move(i37, "_w0", 1)
R["label_moved"] = [d37.label, d37.index, page.changed[:]]
o38 = w.Dropdown(options=[("one", 1), ("uno", 1)]); b38 = w.Button(description="b"); b38.on_click(lambda _: setattr(o38, "index", 1)); show(o38)
i38 = show(b38); page.changed.clear(); page.click(i38, "_w0"); R["label_set"] = page.changed[:]
s39 = w.IntSlider(3, disabled=True); i39 = show(s39); r39 = [page.specs[i39]["_w0"].get("disabled"), s39.disabled]; s39.disabled = False
r39.append(page.specs[i39]["_w0"].get("disabled")); d39 = w.Dropdown(options=["a"], disabled=True); w.interact(lambda x: None, x=d39); r39.append(page.specs[d39._views[-1][0]]["x"].get("disabled"))
R["disabled"] = r39 + [err(lambda: w.IntSlider(disabled="x"))] + [k(disabled=True).disabled for k in (w.Text, w.Checkbox, w.Button, w.ColorPicker, w.DatePicker, w.IntText, w.Combobox)]
R["bounds"] = [err(lambda: w.IntSlider(min=10, max=5)), err(lambda: setattr(w.IntSlider(), "min", 200)), err(lambda: w.FloatSlider(min=2, max=1)), err(lambda: w.IntSlider(min="q")),
    ref(lambda: (lambda x: (x.min, x.max, x.step, x.value))(w.IntSlider(min="2", max=9.9, step="2", value=4))), ref(lambda: (lambda x: (x.min, x.max, x.value))(w.FloatLogSlider(min="1", max="3"))),
    ref(lambda: w.IntRangeSlider(min="2", max="10", value=(3, 4)).value), ref(lambda: (lambda x: (x.min, x.max))(w.BoundedIntText(min="1", max=7.5))), w.IntsInput(min=5, max=2).min]
import datetime as dt
p40 = w.DatePicker(value=dt.datetime(2020, 5, 6, 7, 8)); i40 = show(p40)
# (given together: the option that is all of them, whole, whatever the hash seed (ipywidgets 8.1.8, seeds 0, 1, 6, 42))
AA = [("A", 1), ("A", 2)]
R["agreeing"] = [selection_state(w.Dropdown(options=AA, value=2, label="A")), selection_state(w.Dropdown(options=[("A", 1), ("B", 1)], index=1, value=1)),
    selection_state(w.Dropdown(options=["a", "b"], value=None, index=None)), selection_state(w.SelectionSlider(options=["a", "b"], index=0, label="a")),
    selection_state(w.SelectionSlider(options=["a", "b"], index=0, value="a")), selection_state(w.SelectionSlider(options=["a", "b"], index=1, value="b"))]
# (a choice sent before the page has the new options, the same labels too, is dropped; one made among them counts; an
# observer replacing its own widget's options has them drawn)
o41 = w.Dropdown(options=[("small", 1), ("large", 2)]); i41 = show(o41); r0 = page.specs[i41]["_w0"]["rev"]
o41.options = [("small", 10), ("large", 20)]
def choose_at(rev, k):
    import _interact
    _interact._update(i41, json.dumps({"_w0": k, "$rev": {"_w0": rev}}))
choose_at(r0, 1); r41 = [o41.value]; choose_at(page.specs[i41]["_w0"]["rev"], 1); r41.append(o41.value)
s41 = w.Dropdown(options=["a", "b"]); s41.observe(lambda c: setattr(s41, "options", ["c", "d"]) if c["new"] == "b" else None, names="value"); i42 = show(s41)
# (…also when the redraw was lost to an observer's error, or the view is past the ones kept in step: that control is
# drawn again, and its next choice counts; and when the change that replaces them comes in the same event)
def choose(iid, name, k):
    import _interact
    _interact._update(iid, json.dumps({name: k, "$rev": {name: page.specs[iid][name]["rev"]}}))
T44 = {"b": ["c", "d"]}; r44 = []
for how in (show, lambda x: (w.interact(lambda v: None, v=x), x._views[-1][0])[1]):
    d44 = w.Dropdown(options=["a", "b"]); d44.observe(lambda c, d44=d44: setattr(d44, "options", T44[c["new"]]) if c["new"] in "bc" else None, names="value")
    i44 = how(d44); n44 = list(page.specs[i44])[0]
    for k in (1, 1, 1):
        try:
            choose(i44, n44, k)
        except KeyError:
            pass
    r44.append([d44.value, page.specs[i44][n44]["options"]])
d45 = w.Dropdown(options=["a", "b"]); i45 = show(d45); [show(d45) for _ in range(20)]; d45.options = ["c", "d"]
choose(i45, "_w0", 1); r44.append([d45.value, page.specs[i45]["_w0"]["options"]]); choose(i45, "_w0", 1); r44.append(d45.value)
c46 = w.Dropdown(options=["US", "FR"]); t46 = w.Dropdown(options=["NY", "LA", "SF"]); c46.observe(lambda _: setattr(t46, "options", ["Paris", "Lyon", "Nice"]), names="value")
i46 = show(w.HBox([c46, t46]), c46); import _interact as _i46
_i46._update(i46, json.dumps({"_w0": 1, "_w1": 2, "$rev": {"_w0": 0, "_w1": 0}})); r44.append(t46.value)
R["stale_redrawn"] = r44
page.move(i42, "_w0", 1); R["stale_choice"] = r41 + [s41.value, page.specs[i42]["_w0"]["options"], page.vals[i42]["_w0"]]
d43 = w.DatePicker(value=dt.datetime(2023, 5, 1))
try:
    d43.min = dt.date(2023, 4, 1)
except TypeError:
    pass
d43.value = dt.datetime(2023, 5, 2); R["refused_bound"] = [d43.min, d43.value.day]
def raised(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__
R["none_bounds"] = [raised(f) for f in (lambda: w.IntRangeSlider(min="2", max="10"), lambda: w.FloatRangeSlider(min="2", max="10"), lambda: w.IntSlider(min=None, max=None).max,
    lambda: w.BoundedIntText(min=None).min, lambda: w.IntProgress(max=None).max, lambda: w.Play(max=None).max, lambda: w.FloatSlider(min=None))]
R["dates"] = [repr(p40.value), page.specs[i40]["_w0"]["value"], err(lambda: w.DatePicker(min=dt.date(2021, 1, 2), max=dt.date(2020, 1, 1))), err(lambda: w.DatePicker(value=3))]
`;
const replay = String.raw`
# (ipywidgets 8.1.8's own traces of generated selection programs (test/ipywidgets_selection_oracle.py): options as
# lists (some holding None), (label, value) tuples or lists (an "All" of None; values that compare equal, 1, 1.0 and
# True), dicts; the same object changed and given again or a new one; value, index and label set, valid, None or
# invalid; a choice on the page; each trace the state after each line (value, index, label, the options' labels, every
# index/label/value/options observer event, and what the page shows: its index and labels), or the error's name)
import re
oracle = json.load(open(sys.argv[2]))
assert (oracle["reference"], oracle["traitlets"], oracle["python"], oracle["hash_seed"]) == ("ipywidgets 8.1.8", "5.16.1", "3.14.10", 0)
seed = sys.argv[3]
cases = oracle["cases"] if seed == str(oracle["hash_seed"]) else []
mism, ran = [], 0
for case in cases + oracle["constructors"][seed]:
    ran += 1
    env = {"w": w, "ev": []}
    def oshow(x, mode="display", env=env):
        if mode == "interact":
            w.interact(lambda v: None, v=x)
        else:
            x._ipython_display_()
        env["iid"], env["name"], _ = x._views[-1]
    def olabels(env=env):
        sp = page.specs[env["iid"]][env["name"]]
        return tuple(sp.get("options") or sp.get("labels") or ())
    def ochoose(k, env=env):
        if all(i < len(olabels()) for i in (k if isinstance(k, tuple) else (k,))):
            page.move(env["iid"], env["name"], list(k) if isinstance(k, tuple) else k)
    env.update(show=oshow, choose=ochoose)
    trace = []
    for line in case["code"]:
        try:
            exec(line, env)
            x = env.get("x")
            if x is None:
                trace.append("ok")
                continue
            if "iid" in env:
                index = page.vals[env["iid"]][env["name"]]
                view = (tuple(index) if isinstance(index, list) else index, olabels())
                if "check" in case:
                    view += (page.specs[env["iid"]][env["name"]]["label"],)
            else:
                view = (x.index, tuple(x._options_labels))
            trace.append(repr((x.value, x.index, x.label, tuple(x._options_labels), list(env["ev"]), view)))
        except Exception as e:
            message = re.sub(r"object at 0x[0-9a-f]+>", "object at 0x...>", str(e)) if "check" in case else ""
            trace.append("!" + type(e).__name__ + (": " + message if "check" in case else ""))
    if trace != case["trace"]:
        mism.append([case.get("check"), case["code"], case["trace"], trace])
R["oracle"] = [ran, len(mism), mism[:2]]
R["sage"] = sorted(m for m in sys.modules if m.startswith(("_sage", "sage")))
print(json.dumps(R))
`;
// -I ignores PYTHONHASHSEED. Keep the current directory and user site off the import path and
// pass only the seed and executable search path. Only the simultaneous constructors need reruns.
const fixture = join(lib, "..", "test", "fixtures", "ipywidgets-selection-oracle.json");
const run = (seed) => JSON.parse(execFileSync("python3", ["-B", "-P", "-s", "-c", setup + (seed === 0 ? checks : "") + replay, lib, fixture, String(seed)],
  { encoding: "utf8", timeout: 60000, env: { PATH: process.env.PATH, PYTHONHASHSEED: String(seed) } }).trim().split("\n").pop());
let r, seeded;
try {
  r = run(0);
  seeded = [1, 6, 42].map(seed => [seed, run(seed).oracle]);
} catch (e) {
  console.log("FAIL: the widgets didn't run under python3: " + String(e?.stderr ?? e).slice(0, 800));
  process.exit(1);
}
const J = JSON.stringify;
let fails = 0;
const check = (ok, what, got) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) { fails++; console.log("     " + J(got)); } };
check(J(r.button) === J(["Go", "Next"]), "a button's clicks are kept across a redraw (its description changed between them)", r.button);
check(J(r.nested) === J([8, ["text"]]), "a nested display (interactive_output's Label) is never redrawn as the slider: the slider's own control moves", r.nested);
check(r.inf === 10, "a non-finite value is clipped into the slider's bounds, never an error", r.inf);
check(r.floatprogress_max === 100, "FloatProgress's default max is 100", r.floatprogress_max);
check(J(r.progress_clip) === J([10, 0, 4, 3]), "a progress bar's value is an integer clipped into its bounds, also when they change", r.progress_clip);
check(r.progress_min_max === "TraitError", "a progress bar with min > max is a TraitError", r.progress_min_max);
check(r.style_attr === "red" && r.style_dict === "rgb(12, 34, 56)", "style takes attributes (style.bar_color) and a dict, an rgb() color kept", [r.style_attr, r.style_dict]);
check(J(r.normalized) === J(["info", "vertical"]) && J(r.bad_style) === J(["TraitError", "TraitError"]), "bar_style and orientation are normalized; other words are a TraitError", [r.normalized, r.bad_style]);
check(J(r.options) === J(["c", "d"]), "new options select the first; the page's next choice is among the new ones", r.options);
check(J(r.max_shrink) === J([3, 3]), "lowering max clips the value, in Python and on the page", r.max_shrink);
check(J([r.link, r.dlink]) === J([[14, 4, 8], [14, 7, 8]]), "link and dlink transforms, direction and unlink (ipywidgets 8.1.8)", [r.link, r.dlink]);
check(["link", "dlink", "jslink"].every((k) => J(r["page_" + k]) === J([[["la", "lb"], ["la", "lb"]], 7])), "a page move of a linked widget reports its target as changed too (regular Python)", [r.page_link, r.page_dlink, r.page_jslink]);
check(J(r.interact_widget) === J([[2, 7], 7]), "a widget given to interact: setting it runs the function again and moves the control", r.interact_widget);
check(J(r.correction) === J([5, 5]), "an observer's correction of a page move is drawn on the page", r.correction);
check(J(r.initial_linked) === J([1, 1]), "a change made by the first run of interactive_output is drawn", r.initial_linked);
check(J(r.stale_group) === J([8, 8]), "a click whose handler sets another control of its group isn't undone by that group's stale value", r.stale_group);
check(J(r.two_views) === J([4, 4]), "one widget shown twice: moving one view moves the other", r.two_views);
check(J(r.range_cast) === J(["(2, 10, 1, (2, 10))", "(2.0, 10.0, None, (2.5, 10.0))"]),
  "range sliders cast bounds, step and ends before clipping (ipywidgets 8.1.8)", r.range_cast);
check(J(r.range_bounds) === J(["TraitError", 2, 6, [2, 6], [0, 3], [2, 2], "TraitError", "TraitError", "TraitError", "TraitError"]),
  "quartiles use the original bounds, changes reclip, invalid bounds and reversed ends fail before clipping (ipywidgets 8.1.8)", r.range_bounds);
check(J(r.float_range) === J([[0.25, 0.75], [0.35, 0.9]]), "FloatRangeSlider keeps fractional values (ipywidgets 8.1.8)", r.float_range);
check(J(r.same_options) === J(["b", null]), "options equal to the current ones keep the selection; options filled in from empty select nothing (ipywidgets 8.1.8)", r.same_options);
check(J(r.widget_default) === J([[2, 6], ["scale", "x"]]), "a widget as a parameter's default is its control, the function getting its value; other defaults keep their controls", r.widget_default);
check(J(r.interact_views) === J([5, 5, 5, 3, 3]), "a move of interact's control is drawn on the widget's other views, an observer's correction on all of them", r.interact_views);
check(J(r.options_iter) === J(["x", ["x", "y", "z"]]), "options given as a generator are taken once, as a tuple (ipywidgets 8.1.8)", r.options_iter);
check(J(r.reversed_range) === J(["TraitError", [2, 5], "TraitError"]), "a range slider's value with lower > upper is a TraitError, the value kept (ipywidgets 8.1.8)", r.reversed_range);
check(J(r.log_exact) === J([[1000, 1000], 1000]), "a FloatLogSlider given to interact: the function gets its exact value (1000, never 999.999...), also when the page sends its control unchanged", r.log_exact);
check(J(r.bounded_interact) === J([10, "10", "10"]), "a BoundedIntText edited through interact: clipped, the clipped value drawn in both views", r.bounded_interact);
check(J(r.int_text) === J([3, "3"]), "IntText given 1.9: not an integer, the value kept and drawn again (never 1)", r.int_text);
check(r.log_base === 1000.0, "a FloatLogSlider's base set from Python is the one its control uses", r.log_base);
check(J(r.nan_tags) === J(["nan", 1.5]), "a FloatsInput holding nan is drawn (nan as text, never invalid JSON)", r.nan_tags);
check(J(r.password) === J(["Password()", false]), "a Password's value is never in its repr", r.password);
check(J(r.reference) === J(["1.0", "0.0625", "(12.5, 17.5)", "(12, 17)", "('b', 'c')", "TraitError", "TraitError", "'b'", "TraitError", "TraitError",
  "'blue'", "b'ab'", "b'ab'", "()", "TraitError", "TraitError", "TraitError", "1", "1.0", "60.0", "(('b', 'c'), (1, 2))"]), "values and errors as ipywidgets 8.1.8's, case by case", r.reference);
check(J(r.appended_options) === J(["a", ["a", "b", "c"], 0]), "the same options list appended to and given again: new options, the first selected and drawn (ipywidgets 8.1.8)", r.appended_options);
check(J(r.empty_filled) === J([null, null, null, [null], "f", [null, "f"]]), "an empty Dropdown filled: nothing selected in Python, on the page and for interact (None), until one is chosen", r.empty_filled);
check(J(r.none_option) === J([[null, "All", 0], 0, 0, ["a", "a", 0]]), "choosing a None-valued option on the page selects it (index 0, label All), in both views; new options then select the first", r.none_option);
check(J(r.equal_values) === J([1, "B", 1]), "index set from Python among values that compare equal (1, 1.0): the page shows that index", r.equal_values);
check(J(r.observers) === J([["label", "value", "index"], ["label", "value", "index", "options"]]), "index, label, value and options observers called in ipywidgets 8.1.8's order", r.observers);
check(J(r.multiple_errors) === J(["options must be nonempty", "Invalid selection: index must have two values, but is (0,)",
  "Invalid selection: index out of bounds: (1, 0)", "Invalid selection: index must have two values, but is ()",
  "Invalid selection: index must have two values, but is ()", "Option list must be nonempty",
  "The 'value' trait of a SelectMultiple instance expected a tuple, not the NoneType None.",
  "The 'index' trait of a SelectMultiple instance contains an Int of a TypedTuple which expected an int, not the str 'a'.",
  "The 'label' trait of a SelectMultiple instance contains an Unicode of a TypedTuple which expected a unicode string, not the int 1.",
  "Invalid selection: index out of bounds", "Invalid selection: value not found", "Invalid selection: label not found"]),
  "multiple selections give ipywidgets 8.1.8's TraitErrors, including an empty range value before its first read", r.multiple_errors);
check(J(r.multiple_equals) === J([[[1, 0], ["blue", "red"], ["B", "A"]], [[1, 1], ["blue", "blue"], ["B", "B"]], [[0], ["red"], ["A"]], true]),
  "SelectMultiple keeps even a falsey equals, finds the actual options and accepts lists for typed tuples", r.multiple_equals);
check(J(r.range_default) === J([[[0, 0], [], []], [[0, 0], ["a", "a"], ["a", "a"]], [[0, 0], ["a", "a"], ["a", "a"]]]),
  "a range's default index propagates only when explicitly given to the constructor, unchanged on replacing options", r.range_default);
check(r.oracle[0] === 834 && r.oracle[1] === 0, `selection widgets as ipywidgets 8.1.8's own traces, over ${r.oracle[0]} generated programs (options mutated in place or new, None and equal values, value, index, label, a choice on the page; every observer; the page's view)`, r.oracle);
check(J(r.dependent_dropdown) === J([["b", "e"], 0, 0, ["e", "f"]]), "a dependent dropdown with interact (an observer replacing the other's options): the function gets the new first option, and the page shows it (ipywidgets 8.1.8)", r.dependent_dropdown);
check(J(r.combobox_late) === J([["Paris", "Paris", "Lyon"], ["SF", "SF", "Lyon"], ["Paris", "Paris", "Lyon"], ["SF", "SF", "Lyon"]]), "a Combobox with ensure_option: text chosen from options since replaced isn't taken, and the page shows its value again; without it, any text is", r.combobox_late);
check(J(r.combobox_options) === J([["blue"], ["blue"]]), "a Combobox's options set from Python are its suggestions and its ensure_option list on the page", r.combobox_options);
check(J(r.dict_updated) === J([[2, 3], []]), "the same dict, updated and given again as options, is no change: the selection kept, no observer called (ipywidgets 8.1.8)", r.dict_updated);
check(J(r.dependent_first) === J(["b", "e"]), "a dependent dropdown given to interact before the one that changes it still gets its new value", r.dependent_first);
check(J(r.default_overridden) === J([[[2, 5]], 0]), "an argument given to interact wins over a widget as that parameter's default", r.default_overridden);
check(J(r.failed_setup.slice(1)) === J([0, 1, 1]) && r.failed_setup.length === 4, "an interact that failed leaves no view behind: its slider never redraws the next interact", r.failed_setup);
check(J(r.both_given) === J(["[1, 'b', 'b']", "[1, 'b', 'b']", "TraitError", "TraitError", "TraitError"]), "Dropdown given index, value or label together: each checked, the same one winning always", r.both_given);
check(J(r.no_step) === J(["any", 1.2345, "TraitError", "TraitError", null, 1, 1, 1]), "step=None: any value for a float slider, a TraitError when set on an integer one, 1 when given to its constructor (ipywidgets 8.1.8)", r.no_step);
check(J(r.label_moved) === J(["uno", 1, [["d37"]]]) && J(r.label_set) === J([["b38", "o38"]]), "a choice with an equal value but another label is a change for the cells reading it", [r.label_moved, r.label_set]);
check(J(r.disabled) === J([true, true, null, true, "TraitError", true, true, true, true, true, true, true]), "disabled is a trait: drawn as such, also in interact, and let go when set to False", r.disabled);
check(J(r.bounds) === J(["TraitError", "TraitError", "TraitError", "TraitError", "(2, 9, 2, 4)", "(1.0, 3.0, 10.0)", "(3, 4)", "(1, 7)", 5]), "bounds are made numbers, and min above max is a TraitError", r.bounds);
check(J(r.dates) === J(["datetime.datetime(2020, 5, 6, 7, 8)", "2020-05-06", "TraitError", "TraitError"]), "a DatePicker keeps a datetime, the page showing its day; bounds the wrong way round are a TraitError", r.dates);
check(J(r.agreeing) === J([[1, 2, "A"], [1, 1, "B"], [null, null, null], [0, "a", "a"], [0, "a", "a"], [1, "b", "b"]]), "index, value and label given together select the option that is all of them", r.agreeing);
check(J(r.stale_choice) === J([10, 20, "c", ["c", "d"], 0]), "a choice among options since replaced is dropped, one among the new ones counts, and options a widget's own observer replaces are drawn", r.stale_choice);
check(J(r.stale_redrawn) === J([["d", ["c", "d"]], ["d", ["c", "d"]], ["c", ["c", "d"]], "d", "Paris"]), "…such a control is drawn again and its next choice counts: after an observer's error, for an old view, and in one event with the change that replaced them", r.stale_redrawn);
check(J(r.refused_bound) === J([null, 2]), "a DatePicker bound that can't be compared with its value is refused and not kept", r.refused_bound);
check(J(r.sage) === "[]", "plain Python's widgets, interact and show load nothing of Sage's", r.sage);
check(J(r.none_bounds) === J(["TypeError", "TypeError", "100", "0", "100", "100", "TraitError"]), "text bounds without a value are a TypeError for a range; None bounds are the defaults of an integer widget (ipywidgets 8.1.8)", r.none_bounds);
check(seeded.every(([, [ran, mism]]) => ran === 12 && mism === 0), "simultaneous selection traits at PYTHONHASHSEED=1, 6 and 42", seeded);
console.log(fails ? `FAIL: ${fails} checks` : "ok: ipywidgets state, against a stand-in page");
process.exit(fails ? 1 : 0);
