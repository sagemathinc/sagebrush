# Generates test/fixtures/ipywidgets-selection-oracle.json: random selection-widget programs and their traces under
# ipywidgets 8.1.8 and traitlets 5.16.1 on CPython 3.14.10. The generator pins PYTHONHASHSEED=0 for the
# original traces (including None-valued options) and runs the simultaneous constructors at several seeds.
#   python3 test/ipywidgets_selection_oracle.py 800 > test/fixtures/ipywidgets-selection-oracle.json
# web/test-ipywidgets-python.mjs replays every program on lib/ipywidgets, with its stand-in page, and compares the traces.
import contextlib, io, json, os, random, re, subprocess, sys
import traitlets
import ipywidgets as w

sys.tracebacklimit = 0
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

def multiple_items(name, kind, n, indices):
    if name == "index":
        return repr(tuple(indices))
    item = value_of if name == "value" else label_of
    return "(" + "".join(item(kind, n, k) + "," for k in indices) + ")"

def program(multiple=False):
    cls = rng.choice(["SelectMultiple", "SelectionRangeSlider"] if multiple else CLASSES)
    kind = rng.choice(["list", "tuplepairs", "listpairs", "dict", "nonelist", "nonepairs", "equal"])
    slider = cls in ("SelectionSlider", "SelectionRangeSlider")
    n = rng.randint(1 if slider else 0, 3)
    lines = ["o = " + opts_code(kind, n)]
    if multiple:
        ctor = rng.choice(["", "value", "index", "label"]) if n else ""
        indices = [rng.randrange(n) for _ in range(2 if slider else rng.randrange(4))] if n else []
        arg = ", %s=%s" % (ctor, multiple_items(ctor, kind, n, indices)) if ctor else ""
    else:
        ctor = rng.choice(["", "value", "valueNone", "index", "indexNone", "label"]) if n else rng.choice(["", "valueNone"])
        k = rng.randrange(n) if n else 0
        arg = {"": "", "value": ", value=" + value_of(kind, n, k), "valueNone": ", value=None", "index": ", index=%d" % k,
               "indexNone": ", index=None", "label": ", label=" + label_of(kind, n, k)}[ctor]
    lines.append("x = w.%s(options=o%s)" % (cls, arg))
    lines.append("x.observe(lambda ch: ev.append((ch['name'], ch['old'], ch['new'])), names=['index', 'label', 'value', 'options'])\nshow(x)")
    ops = ["append", "insert", "delete", "new", "copy", "value", "valueNone", "valueBad", "index", "indexNone", "indexBad", "label", "choose", "choose"]
    if multiple:
        ops += ["labelNone", "labelBad", "short", "empty", "value", "index", "label"]
    for _ in range(rng.randint(3 if multiple else 1, 7 if multiple else 5)):
        op = rng.choice(ops)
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
        elif multiple:
            if op in ("value", "index", "label", "choose"):
                indices = [rng.randrange(n) for _ in range(2 if slider else rng.randrange(4))] if n else []
                if op == "choose":
                    lines.append("choose(%r)" % (tuple(indices),))
                else:
                    lines.append("x.%s = %s" % (op, multiple_items(op, kind, n, indices)))
            elif op.endswith("None"):
                lines.append("x.%s = None" % op[:-4])
            elif op == "empty":
                lines.append("x.options = []")
            elif op == "short":
                lines.append("x.index = (0,)")
            else:
                lines.append("x.index = (0, 7)" if op == "indexBad" else "x.%s = ('zz', 'zz')" % op[:-3])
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

def examples():
    for cls in ("SelectMultiple", "SelectionRangeSlider"):
        slider = cls == "SelectionRangeSlider"
        make = "x = w.%s(options=['a', 'b']" % cls
        selected = make + (", index=(0, 1))" if slider else ", index=(1,))")
        reset, again = ("choose((0, 0))", "choose((1, 1))") if slider else ("choose(())", "choose((0,))")
        for mode in ("display", "interact"):
            for trait, new in (("options", "['c', 'd']"), ("description", "'New'")):
                yield "observer-" + mode + "-" + trait, [
                    selected,
                    "def changed(c):\n"
                    "    if not c['new'] or c['new'] == ('a', 'a'):\n"
                    "        x.%s = %s\n"
                    "x.observe(changed, names='value')" % (trait, new),
                    "show(x, %r)" % mode, reset, again]
        yield "bool-index", [make + ", index=(False, True))", "show(x)", "x.index = (True, True)"]
        yield "options-none", [selected, "x.observe(lambda c: ev.append((c['name'], c['old'], c['new'])))",
                               "show(x)", "x.options = None", "ev.append(x.options)", again, "x.options = ['e']"]
        if slider:
            yield "options-none-after-empty", [selected, "x.options = []", "x.options = None", "x.options = ['a', 'b']"]
        yield "wildcard", [make + ")", "x.observe(lambda c: ev.append((c['name'], c['old'], c['new'])))",
                           "x.options = ['c', 'd']", "x.options = [('c', 1), ('d', 2)]"]
        yield "tuple-missing", [make + ", value=[(1, 2)])", make + ")", "x.value = [()]", "x.value = [(1,)]",
                                "x.value = [(1, 2)]", "x.options = [('pair', (1, 2))]", "x.value = [(1, 2), (1, 2)]"]
        yield "bytes", [make + r", label=[b'\xff'])", make + ")", r"x.label = [b'\xfe']", "x.label = [b'a', b'b']"]
        yield "validation", [make + ", index=('a', 'a'), value=None)", make + ", value=None, index=('a', 'a'))",
                             make + ", index=(2, 3), label=None)", make + ", label=None, value=None)"]
    yield "equals-none", ["x = w.Dropdown(options=['a'], equals=None)"]


def constructors():
    for cls in ("SelectMultiple", "SelectionRangeSlider"):
        make = "x = w.%s(" % cls
        options = "options=[('A', 1), ('B', 1.0)]"
        value = "value=(1.0,)" if cls == "SelectMultiple" else "value=(1, 1.0)"
        label = "label=('B',)" if cls == "SelectMultiple" else "label=('A', 'B')"
        index = "index=(0,)" if cls == "SelectMultiple" else "index=(1, 1)"
        for args in [(options, value, label), (label, value, options), (options, index, value, label),
                     (index, value, label, options), (label, options, value, index, "description='Equal'"),
                     (options, "index=(8, 9)", "value=('x',)", "label=('z',)")]:
            yield "constructor", [make + ", ".join(args) + ")"]


def run(lines, w, detailed=False):
    # (the reference has no page: what its front end would show is the synced state, the index and the labels; a
    # choice on the page sets the index, as the front end syncs it)
    def show(x, mode="display"):
        if mode == "interact":
            env["interaction"] = w.interactive(lambda v: None, v=x)
        # Page indices are numbers, including when the Python index holds bools.
        if detailed:
            env["view"] = lambda: (tuple(map(int, x.index)), tuple(x._options_labels), x.description)
    env = {"w": w, "ev": [], "show": show}
    def choose(k):
        x = env["x"]
        if all(i < len(x._options_labels) for i in (k if isinstance(k, tuple) else (k,))):
            x.index = k
    env["choose"] = choose
    env["view"] = lambda: (env["x"].index, tuple(env["x"]._options_labels))
    trace = []
    for line in lines:
        try:
            # Suppress interactive's terminal clear-output sequences.
            with contextlib.redirect_stdout(io.StringIO()):
                exec(line, env)
            x = env.get("x")
            trace.append(repr((x.value, x.index, x.label, tuple(x._options_labels), list(env["ev"]), env["view"]())) if x is not None else "ok")
        except Exception as e:
            message = re.sub(r"object at 0x[0-9a-f]+>", "object at 0x...>", str(e)) if detailed else ""
            trace.append("!" + type(e).__name__ + (": " + message if detailed else ""))
    return trace

def records(programs):
    return [{"check": check, "code": lines, "trace": run(lines, w, True)} for check, lines in programs]


if __name__ == "__main__":
    if sys.argv[1] == "--constructors":
        json.dump(records(constructors()), sys.stdout)
        sys.exit()
    if sys.flags.hash_randomization or os.environ.get("PYTHONHASHSEED") != "0":
        os.execve(sys.executable, [sys.executable, *sys.argv], dict(os.environ, PYTHONHASHSEED="0"))
    cases = []
    seen = set()
    while len(cases) < int(sys.argv[1]):
        # Keep the original 500 single-selection programs unchanged.
        lines = program(multiple=len(cases) >= 500)
        key = "\n".join(lines)
        if key in seen:
            continue
        seen.add(key)
        cases.append({"code": lines, "trace": run(lines, w)})
    cases.extend(records(examples()))
    seeded = {}
    for seed in ("0", "1", "6", "42"):
        seeded[seed] = json.loads(subprocess.check_output([sys.executable, __file__, "--constructors"],
                                                        env=dict(os.environ, PYTHONHASHSEED=seed)))
    json.dump({"reference": "ipywidgets " + w.__version__, "traitlets": traitlets.__version__,
               "python": sys.version.split()[0], "hash_seed": 0, "seed": 20261212, "format": 3,
               "cases": cases, "constructors": seeded}, sys.stdout, indent=0)
