# Generates test/fixtures/ipywidgets-selection-oracle.json: random selection-widget programs and their traces under
# the reference ipywidgets 8.1.8 (run with the Python that has it):
#   python3 test/ipywidgets_selection_oracle.py 500 > test/fixtures/ipywidgets-selection-oracle.json
# web/test-ipywidgets-python.mjs replays every program on lib/ipywidgets, with its stand-in page, and compares the traces.
import json, random, sys
import ipywidgets as w

rng = random.Random(20261212)
CLASSES = ["Dropdown", "RadioButtons", "ToggleButtons", "Select", "SelectionSlider"]
POOL = ["a", "b", "c", "d", "e"]

def opts_code(kind, n):
    vals = POOL[:n]
    if kind == "list":
        return repr(vals)
    if kind == "nonelist":
        return repr([None] + vals[:max(0, n - 1)])
    if kind == "nonepairs":
        return repr([("All", None)] + [(v.upper(), v) for v in vals[:max(0, n - 1)]])
    if kind == "equal":
        return repr([("A", 1), ("B", 1.0), ("C", True), ("D", 2)][:n])
    if kind == "tuplepairs":
        return repr([(v.upper(), i) for i, v in enumerate(vals)])
    if kind == "listpairs":
        return repr([[v.upper(), i] for i, v in enumerate(vals)])
    return repr({v.upper(): i for i, v in enumerate(vals)})

def value_of(kind, n, k):
    if kind == "list":
        return repr(POOL[k])
    if kind == "nonelist":
        return repr(([None] + POOL)[k])
    if kind == "nonepairs":
        return repr(([None] + POOL)[k])
    if kind == "equal":
        return repr([1, 1.0, True, 2][k])
    return repr(k)

def label_of(kind, n, k):
    if kind == "list":
        return repr(POOL[k])
    if kind == "nonelist":
        return repr((["None"] + POOL)[k])
    if kind == "nonepairs":
        return repr((["All"] + [p.upper() for p in POOL])[k])
    if kind == "equal":
        return repr("ABCD"[k])
    return repr(POOL[k].upper())

def program():
    cls = rng.choice(CLASSES)
    kind = rng.choice(["list", "tuplepairs", "listpairs", "dict", "nonelist", "nonepairs", "equal"])
    n = rng.randint(0, 3) if cls != "SelectionSlider" else rng.randint(1, 3)
    lines = ["o = " + opts_code(kind, n)]
    ctor = rng.choice(["", "value", "valueNone", "index", "indexNone", "label"]) if n else rng.choice(["", "valueNone"])
    k = rng.randrange(n) if n else 0
    arg = {"": "", "value": ", value=" + value_of(kind, n, k), "valueNone": ", value=None", "index": ", index=%d" % k,
           "indexNone": ", index=None", "label": ", label=" + label_of(kind, n, k)}[ctor]
    lines.append("x = w.%s(options=o%s)" % (cls, arg))
    lines.append("x.observe(lambda ch: ev.append((ch['name'], ch['old'], ch['new'])), names=['index', 'label', 'value', 'options'])\nshow(x)")
    for _ in range(rng.randint(1, 5)):
        op = rng.choice(["append", "insert", "delete", "new", "copy", "value", "valueNone", "valueBad", "index", "indexNone", "indexBad", "label", "choose", "choose"])
        m = rng.randint(4, 9)
        if op in ("append", "insert", "delete"):
            if kind in ("nonelist", "nonepairs", "equal"):
                kind2 = "list" if kind == "nonelist" else "tuplepairs"
                item = repr("v%d" % m) if kind2 == "list" else repr(("K%d" % m, m))
                if op == "append":
                    lines.append("o.append(%s)\nx.options = o" % item)
                elif op == "insert":
                    lines.append("o.insert(0, %s)\nx.options = o" % item)
                else:
                    lines.append("o.pop(0) if o else None\nx.options = o")
            elif kind == "dict":
                if op == "delete":
                    lines.append("o.pop(next(iter(o)), None) if o else None\nx.options = o")
                else:
                    lines.append("o[%r] = %d\nx.options = o" % ("K%d" % m, m))
            else:
                item = repr("v%d" % m) if kind == "list" else repr(("K%d" % m, m)) if kind == "tuplepairs" else repr(["K%d" % m, m])
                if op == "append":
                    lines.append("o.append(%s)\nx.options = o" % item)
                elif op == "insert":
                    lines.append("o.insert(0, %s)\nx.options = o" % item)
                else:
                    lines.append("o.pop(0) if o else None\nx.options = o")
        elif op == "new":
            lines.append("o = " + opts_code(kind, rng.randint(0, 4) if cls != "SelectionSlider" else rng.randint(1, 4)) + "\nx.options = o")
        elif op == "copy":
            lines.append("o = type(o)(o)\nx.options = o")
        elif op == "value":
            lines.append("x.value = x.options[0] if isinstance(x.options, (list, tuple)) and x.options and not isinstance(x.options[0], (list, tuple)) else 0")
        elif op == "choose":
            lines.append("choose(%d)" % rng.randint(0, 3))
        elif op == "valueNone":
            lines.append("x.value = None")
        elif op == "valueBad":
            lines.append("x.value = 'zz'")
        elif op == "index":
            lines.append("x.index = %d" % rng.randint(0, 2))
        elif op == "indexNone":
            lines.append("x.index = None")
        elif op == "indexBad":
            lines.append("x.index = 7")
        else:
            lines.append("x.label = %r" % rng.choice(["a", "B", "v5", "K6", "zz"]))
    return lines

def run(lines, w):
    # (the reference has no page: what its front end would show is the synced state, the index and the labels; a
    # choice on the page sets the index, as the front end syncs it)
    env = {"w": w, "ev": [], "show": lambda x: None}
    env["choose"] = lambda k: setattr(env["x"], "index", k) if k < len(env["x"]._options_labels) else None
    env["view"] = lambda: (env["x"].index, tuple(env["x"]._options_labels))
    trace = []
    for line in lines:
        try:
            exec(line, env)
            x = env.get("x")
            trace.append(repr((x.value, x.index, x.label, tuple(x._options_labels), list(env["ev"]), env["view"]())) if x is not None else "ok")
        except Exception as e:
            trace.append("!" + type(e).__name__)
    return trace

if __name__ == "__main__":
    cases = []
    seen = set()
    while len(cases) < int(sys.argv[1]):
        lines = program()
        key = "\n".join(lines)
        if key in seen:
            continue
        seen.add(key)
        cases.append({"code": lines, "trace": run(lines, w)})
    json.dump({"reference": "ipywidgets " + w.__version__, "seed": 20261212, "format": 2, "cases": cases}, sys.stdout, indent=0)
