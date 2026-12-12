# Generates test/fixtures/ipywidgets-selection-oracle.json: random selection-widget programs and their traces under
# the reference ipywidgets 8.1.8 (run with the Python that has it):
#   python3 test/ipywidgets_selection_oracle.py 400 > test/fixtures/ipywidgets-selection-oracle.json
# web/test-ipywidgets-python.mjs replays every program on lib/ipywidgets and compares the traces.
import json, random, sys
import ipywidgets as w

rng = random.Random(20261212)
CLASSES = ["Dropdown", "RadioButtons", "ToggleButtons", "Select", "SelectionSlider"]
POOL = ["a", "b", "c", "d", "e"]

def opts_code(kind, n):
    vals = POOL[:n]
    if kind == "list":
        return repr(vals)
    if kind == "tuplepairs":
        return repr([(v.upper(), i) for i, v in enumerate(vals)])
    if kind == "listpairs":
        return repr([[v.upper(), i] for i, v in enumerate(vals)])
    return repr({v.upper(): i for i, v in enumerate(vals)})

def value_of(kind, n, k):
    return repr(POOL[k]) if kind == "list" else repr(k)

def label_of(kind, n, k):
    return repr(POOL[k] if kind == "list" else POOL[k].upper())

def program():
    cls = rng.choice(CLASSES)
    kind = rng.choice(["list", "tuplepairs", "listpairs", "dict"])
    n = rng.randint(0, 3) if cls != "SelectionSlider" else rng.randint(1, 3)
    lines = ["o = " + opts_code(kind, n)]
    ctor = rng.choice(["", "value", "valueNone", "index", "indexNone", "label"]) if n else rng.choice(["", "valueNone"])
    k = rng.randrange(n) if n else 0
    arg = {"": "", "value": ", value=" + value_of(kind, n, k), "valueNone": ", value=None", "index": ", index=%d" % k,
           "indexNone": ", index=None", "label": ", label=" + label_of(kind, n, k)}[ctor]
    lines.append("x = w.%s(options=o%s)" % (cls, arg))
    lines.append("x.observe(lambda ch: ev.append((ch['old'], ch['new'])), names='value')")
    for _ in range(rng.randint(1, 5)):
        op = rng.choice(["append", "insert", "delete", "new", "copy", "value", "valueNone", "valueBad", "index", "indexNone", "indexBad", "label"])
        m = rng.randint(4, 9)
        if op in ("append", "insert", "delete"):
            if kind == "dict":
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
    env = {"w": w, "ev": []}
    trace = []
    for line in lines:
        try:
            exec(line, env)
            x = env.get("x")
            trace.append(repr((x.value, x.index, x.label, tuple(x._options_labels), list(env["ev"]))) if x is not None else "ok")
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
    json.dump({"reference": "ipywidgets " + w.__version__, "seed": 20261212, "cases": cases}, sys.stdout, indent=0)
