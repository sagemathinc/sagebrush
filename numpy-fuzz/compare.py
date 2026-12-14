"""C5 observations -> C6 fields. All comparisons, including the gate, use the same equality."""
import hashlib
import json
import math
import re
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ABSENT = "<absent>"
PRIORITY = ("crash", "data loss", "silent wrong", "error vs value",
            "exception/warning", "metadata", "printing")
ALLOWED = frozenset("""
    ValueError TypeError IndexError KeyError OverflowError ZeroDivisionError
    FloatingPointError ArithmeticError MemoryError LinAlgError AxisError
    DTypePromotionError NotImplementedError
""".split())
PRINTING = {"print", "repr", "str", "format", "array2string"}
FORMATS = {"float16": "e", "float32": "f", "float64": "d",
           "complex64": "f", "complex128": "d"}
BOUNDS = {(op, dtype): row["bound"]
          for row in json.loads((ROOT / "tolerance.json").read_text())
          for op in row["ops"]
          for dtype in ([row["dtype"]] if isinstance(row["dtype"], str) else row["dtype"])}
# The sign of a NaN counts only where NumPy defines it (README.md, NaN signs).
NAN_RULE = "nan-sign-unspecified"
NAN_DEFINED = json.loads((ROOT / "noise.json").read_text()).get(NAN_RULE, {}).get("defined", {})
NANS = ("nan", "-nan")
STMT = re.compile(r"s(\d+)\.")
FINAL = re.compile(r"final\.([^.[]+)\.")
# One array element: a statement's result, its snapshot of a written variable, or a final variable.
ELEMENT = re.compile(r"(?:s(\d+)\.(?:result|writes\.([^.[]+))|final\.([^.[]+))"
                     r"((?:\.items\[\d+\])?)\.bits\[(\d+)\](?:\[[01]\])?$")


def flatten(obs):
    fields, types = {}, {}

    def walk(value, path, dtype=None):
        if isinstance(value, dict):
            t = value.get("t", "")
            scalar = {"float": "float64", "complex": "complex128"}.get(t, t.removeprefix("numpy."))
            for key, child in value.items():
                numeric = None
                if t == "ndarray" and key == "bits":
                    numeric = value.get("dtype")
                elif key == "v":
                    numeric = scalar
                walk(child, f"{path}.{key}" if path else key, numeric)
        elif isinstance(value, list):
            for i, child in enumerate(value):
                walk(child, f"{path}[{i}]", dtype)
        else:
            fields[path] = value
            if dtype in FORMATS:
                types[path] = dtype

    for k, v in obs.items():
        if k == "stmts":
            for sid, stmt in v.items():
                walk(stmt, f"s{sid}")
        elif k == "final":
            for var, enc in v.get("vars", {}).items():
                walk(enc, "final." + var)
            for pair, shared in v.get("alias", {}).items():
                walk(shared, f"final.alias[{pair}]")
        else:
            walk(v, k)
    return fields, types


def order(path):
    if path.startswith(("process.", "fatal.", "observer_errors[", "order.")):
        return (-1, 0, 0, path)
    m = STMT.match(path)
    if m:
        tail = path[m.end():]
        rank = {"status": 0, "exc.type": 1, "exc.msg": 2}.get(tail, 3)
        return (1, int(m[1]), rank, re.sub(r"\d+", lambda x: x[0].zfill(12), tail))
    return (2 if path.startswith("final.") else 0, 0, 0,
            re.sub(r"\d+", lambda x: x[0].zfill(12), path))


def owner(info, path):
    m = STMT.match(path)
    if m:
        return int(m[1])
    m = FINAL.match(path)
    names = [m[1]] if m else []
    if path.startswith("final.alias["):
        names = path[12:-1].split(",")
    for sid in sorted(info, reverse=True):
        stmt = info[sid]
        if any(stmt["target"] == v or v in stmt["writes"] for v in names):
            return sid
    return None


def element(info, path):
    """(element key, last statement that can have written it) for an array element path.

    None when the path is not an element or the info has no element model.
    """
    m = ELEMENT.match(path)
    if not m or not all("elems" in st for st in info.values()):
        return None
    sid, snap, var, item, k = m.groups()
    name = snap or var
    if name:
        made = [i for i, st in info.items() if st["target"] == name]
        elems = info[made[0]]["elems"].get(item.lstrip(".")) if made else None
    else:
        elems = info.get(int(sid), {}).get("elems", {}).get(item.lstrip("."))
    if elems is None or int(k) >= len(elems):
        return None
    return elems[int(k)], (int(sid) if sid is not None else None)


def writer(info, path):
    """The statement whose computation produced this element's value (by element, not
    by variable): masked-out and pass-through elements belong to an earlier writer."""
    found = element(info, path)
    if found is None:
        return owner(info, path)
    key, limit = found
    for sid in sorted(info, reverse=True):
        if (limit is None or sid <= limit) and key in info[sid]["wrote"]:
            return sid
    return None


def operation(info, path):
    return info.get(owner(info, path), {}).get("op", "<process>")


def tolerance_op(info, path):
    stmt = info.get(writer(info, path), {})
    if stmt.get("op", "").split(".")[-1] in {
        "reduce", "accumulate", "reduceat", "sum", "prod", "min", "max", "mean",
        "std", "var", "argmin", "argmax", "cumsum", "cumprod", "any", "all", "ptp",
        "nansum", "nanmean", "nanmax", "median", "percentile", "quantile", "average",
        "count_nonzero",
    }:
        return None
    return stmt.get("tolerance_op")


def decode(value, dtype, path):
    fmt = "<" + FORMATS[dtype]
    if value in ("nan", "-nan"):
        return math.copysign(math.nan, -1.0 if value == "-nan" else 1.0)
    if re.search(r"\.bits\[\d+\](?:\[\d+\])?$", path):
        return struct.unpack(fmt, bytes.fromhex(value))[0]
    return float.fromhex(value)


def ulps(a, b, dtype, path):
    """Return None across value classes. Distances are in the storage precision."""
    try:
        x, y = decode(a, dtype, path), decode(b, dtype, path)
        if a == b:
            return 0
        if not (math.isfinite(x) and math.isfinite(y)) or not x or not y or (x < 0) != (y < 0):
            return None
        fmt = "<" + FORMATS[dtype]
        # A value the storage precision cannot hold (a float32 scalar carrying an
        # unrounded double) is a different value, not a nearby one: packing would
        # round it and hide the difference.
        if any(struct.unpack(fmt, struct.pack(fmt, v))[0] != v for v in (x, y)):
            return None
        return abs(int.from_bytes(struct.pack(fmt, x), "little")
                   - int.from_bytes(struct.pack(fmt, y), "little"))
    except (ValueError, TypeError, OverflowError, struct.error):
        return None


def exact(a, b):
    return type(a) is type(b) and a == b


def equal(info, path, left, right):
    a, b = left[0].get(path, ABSENT), right[0].get(path, ABSENT)
    if exact(a, b):
        return True
    dtype = left[1].get(path)
    if dtype and dtype == right[1].get(path):
        bound = BOUNDS.get((tolerance_op(info, path), dtype))
        if bound is not None:
            distance = ulps(a, b, dtype, path)
            return distance is not None and distance <= bound
    return False


def element_values(info, obs):
    """{element key: {sid: [field values]}} from one observation: the element's value after each
    statement that snapshots it (sid None: the final state)."""
    vals = {}
    for p, v in flatten(obs)[0].items():
        found = element(info, p)
        if found is not None:
            vals.setdefault(found[0], {}).setdefault(found[1], []).append(v)
    return vals


def nan_taint(info, n, s):
    """Where a NaN's sign is one NumPy leaves unspecified: {"stmt": {sid: tainted},
    "elem": {element key: [(sid, tainted after sid)]}, "var": {name: tainted}}.

    A listed op (noise.json, nan-sign-unspecified) passes on the taint of the operands it takes
    the sign from. Any other op is tainted when either engine saw a NaN in its fields: it may
    have made the NaN fresh (log(-1)) or carried one through arithmetic, and neither IEEE 754
    nor NumPy defines that sign. A statement that did not complete in both engines still counts
    as the writer of its elements, which then hold whatever its variables held: it takes the
    taint of everything it reads or writes.

    Taint is kept per element. An element a statement writes takes that statement's taint and
    loses its old one; an element it leaves alone (where=False) keeps its old one. A mask the
    AST does not fix is resolved from NumPy's values: an element that changed was written, and
    a fresh element has no other writer. An unresolved element is tainted only when both
    candidate writers are: a missed sign bug costs more than noise.
    """
    nan_stmts = set()
    for obs in (n, s):
        for p, v in flatten(obs)[0].items():
            m = STMT.match(p)
            if m and v in NANS:
                nan_stmts.add(int(m[1]))
    model = bool(info) and all("elems" in st for st in info.values())
    vals = element_values(info, n) if model else {}
    made = {}
    for sid in sorted(info):
        if info[sid]["target"] and info[sid]["target"] not in made:
            made[info[sid]["target"]] = sid
    cur, hist, var, taint = {}, {}, {}, {}

    def keys(name):
        sid = made.get(name)
        return info[sid]["elems"].get("", []) if model and sid is not None else []

    def tainted(name):
        ks = keys(name)
        return any(cur.get(k, False) for k in ks) if ks else var.get(name, False)

    def before(k, sid):
        seen = [i for i in vals.get(k, {}) if i is not None and i < sid]
        return vals[k][max(seen)] if seen else None

    def nan_free(names, sid):
        """Every element of these variables is known to NumPy before sid and none is a NaN."""
        ks = [k for name in names for k in keys(name)]
        got = [before(k, sid) for k in ks]
        return bool(ks) and all(g is not None and not set(g) & set(NANS) for g in got)

    for sid in sorted(info):
        st = info[sid]
        rule = NAN_DEFINED.get(st["op"])
        ops = st.get("operands")
        failed = any(stmt(o, sid).get("status", "ok") != "ok" for o in (n, s))
        if failed:
            t = sid in nan_stmts or any(tainted(v) for names in ops or [] for v in names) \
                or any(tainted(w) for w in st["writes"])
        elif rule is None or ops is None or \
                (rule.get("real_only") and str(st.get("loop_dt") or "").startswith("complex")):
            t = sid in nan_stmts
        else:
            frm = rule["from"]
            if frm == "first_nan":
                # maximum/minimum return the first NaN: the second operand supplies the sign
                # only where the first has none.
                frm = "x2" if not ops[:1] or not ops[0] or nan_free(ops[0], sid) else "x1"
            src = {"all": ops, "x1": ops[:1], "x2": ops[1:2], "none": []}[frm]
            t = any(tainted(v) for names in src for v in names)
        taint[sid] = t
        if model:
            wrote = set(st["wrote"])
            for k in dict.fromkeys(st["wrote"] + st["touched"]):
                if failed:
                    new = cur.get(k, False) or t
                elif k in wrote:
                    new = t
                else:
                    old, after = before(k, sid), vals.get(k, {}).get(sid)
                    if k not in cur or (old is not None and after is not None and old != after):
                        new = t
                    else:
                        new = cur[k] and t
                cur[k] = new
                hist.setdefault(k, []).append((sid, new))
        for w in st["writes"]:
            var[w] = var.get(w, False) or t
        if st["target"]:
            # An out= result is the out array: it keeps the elements a mask left alone.
            var[st["target"]] = t or any(var[w] for w in st["writes"])
    return {"stmt": taint, "elem": hist}


def nan_sign_noise(info, path, a, b, taint):
    """A NaN-sign difference whose element was written where the sign is unspecified."""
    if {a, b} != set(NANS):
        return False
    found = element(info, path)
    if found is not None and found[0] in taint["elem"]:
        key, limit = found
        last = [t for sid, t in taint["elem"][key] if limit is None or sid <= limit]
        return bool(last) and last[-1]
    if found is not None:
        return False
    sid = writer(info, path)
    return sid is not None and taint["stmt"].get(sid, False)


def gate(info, n, m, h):
    """Per-field head-vs-master gate against NumPy.

    A field whose only difference from NumPy is a NaN sign NumPy leaves unspecified matches it,
    as in differences(): head's such fields are counted under the rule in "noise", never failed.
    """
    taint = {"m": nan_taint(info, n, m), "h": nan_taint(info, n, h)}
    n, m, h = map(flatten, (n, m, h))
    result = {"fail": [], "changed": [], "fix": [], "noise": {}}

    def matches(p, side, obs):
        if equal(info, p, n, obs):
            return True, False
        noise = nan_sign_noise(info, p, n[0].get(p, ABSENT), obs[0].get(p, ABSENT), taint[side])
        return noise, noise

    for p in sorted(n[0].keys() | m[0].keys() | h[0].keys(), key=order):
        master, _ = matches(p, "m", m)
        head, noise = matches(p, "h", h)
        if noise:
            result["noise"][NAN_RULE] = result["noise"].get(NAN_RULE, 0) + 1
        if master:
            if not head:
                result["fail"].append(p)
        elif head:
            result["fix"].append(p)
        elif not equal(info, p, m, h):
            result["changed"].append(p)
    return result


def absent_names(registry):
    names = set()
    for entry in registry.values():
        cat = entry.get("catalog", entry)
        while isinstance(cat, dict) and "via" in cat:
            cat = cat["via"]
        if isinstance(cat, dict) and "absent" in cat:
            names.add(cat["absent"].removeprefix("numpy."))
    return names


def refusal(exc, absent):
    msg = exc.get("msg", "")
    if exc.get("type") == "NotImplementedError":
        return "not supported" in msg or "not in Sagebrush yet" in msg
    if exc.get("type") == "AttributeError":
        for name in absent:
            if msg == f"module 'numpy' has no attribute '{name}'":
                return True
            if "is not in Sagebrush yet" in msg and re.search(
                    rf"(?<!\w){re.escape(name)}['\"]? is not in Sagebrush yet", msg):
                return True
    return False


def signature(kind, ops, tags, diff):
    def mask(value):
        return re.sub(r"\d", "#", json.dumps(value, sort_keys=True))
    parts = [kind, sorted(set(ops)), sorted(set(tags)), diff["path"],
             mask(diff["numpy"]), mask(diff["sagebrush"])]
    return hashlib.sha1(json.dumps(parts, separators=(",", ":")).encode()).hexdigest()


def stmt(obs, sid):
    return obs.get("stmts", {}).get(str(sid), {})


def refusals(info, n, s, absent):
    skipped, missing, gaps = set(), set(), []
    for sid in sorted(info):
        st = stmt(s, sid)
        if refusal(st.get("exc", {}), absent):
            result = stmt(n, sid).get("result", {})
            dtype = result.get("dtype", result.get("t", "unknown").removeprefix("numpy."))
            gaps.append({"op": info[sid]["op"], "dtype": dtype, "id": sid})
        elif st.get("status") != "skipped" or st.get("skipped_by") not in skipped:
            continue
        skipped.add(sid)
        missing.add(info[sid]["target"])
    return skipped, missing, gaps


def final_owner(info, p, n, s, skipped):
    """The statement a final field's difference comes from: the one that defined a variable
    present on one side only, else the latest writer of its variables that was not refused."""
    m = FINAL.match(p)
    names = p[12:-1].split(",") if p.startswith("final.alias[") else [m[1]] if m else []
    have = [o.get("final", {}).get("vars", {}) for o in (n, s)]
    for v in names:
        if (v in have[0]) != (v in have[1]):
            return next((i for i, st in info.items() if st["target"] == v), None)
    for sid in sorted(info, reverse=True):
        st = info[sid]
        if sid not in skipped and any(st["target"] == v or v in st["writes"] for v in names):
            return sid
    return None


def field_class(p, info, n, s, skipped=()):
    # An element is classed by the statement that wrote it, not by a later one that left it
    # alone; no final field is blamed on a refused statement.
    sid = writer(info, p) if element(info, p) else None
    if sid is None:
        sid = final_owner(info, p, n, s, skipped) if p.startswith("final.") else owner(info, p)
    a, b = stmt(n, sid), stmt(s, sid)
    if p.startswith(("process.", "fatal.", "observer_errors[", "order.")):
        return "crash"
    if b.get("status") == "error":
        exc = b["exc"]
        if (exc["type"] != a.get("exc", {}).get("type") and
                a.get("status") in ("ok", "error") and not ALLOWED.intersection(exc["mro"])):
            return "crash"
    if a.get("status") != b.get("status"):
        return "error vs value"
    if ".warnings[" in p or ".exc." in p or ".skipped_by" in p:
        return "exception/warning"
    if any(k in p for k in (".strides[", ".flags.", ".shares.", "final.alias[")):
        return "metadata"
    if operation(info, p) in PRINTING:
        return "printing"
    m = FINAL.match(p)
    if m and any(m[1] in st["writes"] and
                 stmt(n, k).get("status") == stmt(s, k).get("status") == "ok"
                 for k, st in info.items()):
        return "data loss"
    return "silent wrong"


def evidence(obs, state):
    """Only failures add synthetic paths to the C5 record."""
    result = dict(obs)
    if state.get("status", "ok") != "ok":
        result["process"] = {"status": state["status"]}
    if state.get("order"):
        result["order"] = {"dependence": state["order"]["path"]}
    return result


def differences(info, n, s, absent=()):
    skipped, missing, gaps = refusals(info, n, s, absent)
    left, right = flatten(n), flatten(s)
    taint = nan_taint(info, n, s)
    diffs = []
    for p in sorted(left[0].keys() | right[0].keys(), key=order):
        if p == "id":
            continue
        if equal(info, p, left, right):
            continue
        found = element(info, p) if p.startswith("final.") else None
        if found is not None:
            # A refused (or skipped) statement hides only the elements it would have written.
            if any(found[0] in info[k]["touched"] for k in skipped):
                continue
        elif p.startswith("final.") and all("elems" in st for st in info.values()):
            pass  # A refusal never changes another variable's metadata.
        elif owner(info, p) in skipped:
            continue
        if p.startswith("final.alias[") and missing.intersection(p[12:-1].split(",")):
            continue
        if (m := FINAL.match(p)) and m[1] in missing and p not in right[0]:
            continue
        d = {"path": p, "numpy": left[0].get(p, ABSENT), "sagebrush": right[0].get(p, ABSENT),
             "class": field_class(p, info, n, s, skipped)}
        if nan_sign_noise(info, p, d["numpy"], d["sagebrush"], taint):
            d["noise"] = NAN_RULE  # counted, never dropped: the noise-jump alarm watches it
        diffs.append(d)
    return diffs, gaps


def classify(info, ops, tags, diffs, gaps, known, noise, actual=None):
    """KNOWN.observed is the exact C6 projection {path: Sagebrush leaf}.

    A full C5 observation also works. Only explicitly recorded leaves are covered.
    Keep matching fields after the first one, even when their signatures collide.
    """
    remaining, seen, drift, counts = [], set(), set(), {}
    covered = {}
    actual_fields = flatten(actual)[0] if known and actual is not None else None
    overall = min((d["class"] for d in diffs if d["path"] not in noise and "noise" not in d),
                  key=PRIORITY.index, default=None)
    for d in diffs:
        p = d["path"]
        rule = noise.get(p, d.get("noise"))
        if rule:
            counts[rule] = counts.get(rule, 0) + 1
            continue
        if not known:
            remaining.append(d)
            continue
        key = signature(d["class"], ops, tags, d)
        if key not in known:
            key = signature(overall, ops, tags, d)
        if key in known:
            observed = known[key]["observed"]
            if "stmts" in observed or "final" in observed:
                observed = flatten(observed)[0]
            if p in observed and exact(observed[p], d["sagebrush"]):
                if actual_fields is not None and any(
                    not exact(actual_fields.get(path, ABSENT), value)
                    for path, value in observed.items() if path != "id"
                ):
                    drift.add(key)
                else:
                    seen.add(key)
                covered.update(observed)
            else:
                drift.add(key)
        if p in covered and exact(covered[p], d["sagebrush"]):
            continue
        remaining.append(d)
    result = {"refusals": gaps, "known": sorted(seen), "drift": sorted(drift), "noise": counts}
    if remaining:
        kind = min((d["class"] for d in remaining), key=PRIORITY.index)
        # The case is filed under its most severe class; sign it by that class's first field,
        # so an earlier, milder difference can't stand in for a blocker in the signature or draft.
        first = next(d for d in remaining if d["class"] == kind)
        op_path = first["sagebrush"] if first["path"] == "order.dependence" else first["path"]
        result.update(first=first, op=operation(info, op_path),
                      signature=signature(kind, ops, tags, first),
                      priority="blocker" if not tags and kind in PRIORITY[:3] else "backlog")
    else:
        kind = "known" if seen else "noise" if counts else "refusal" if gaps else "match"
    result["class"] = kind
    return result
