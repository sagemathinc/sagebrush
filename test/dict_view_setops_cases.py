# dict keys and items views as set operands on either side: |, -, ^ and & with a set, a frozenset, another view and
# any iterable on the left (the view's reflected operator, as CPython's dictviews_* slots called with it second).
# The .out is CPython 3.14.10's (python3 -I); results are printed sorted, set order being the hash table's.
d = {1: "a", 3: "b", 5: "c"}
e = {3: "x", 7: "y"}
K, I = d.keys(), d.items()


def show(label, f):
    try:
        r = f()
        print(label, type(r).__name__, sorted(r, key=repr))
    except Exception as ex:
        print(label, "!", type(ex).__name__, ex)


lefts = [("set", {0, 1, 7}), ("frozenset", frozenset({3, 9})), ("keys", e.keys()), ("range", range(4)),
         ("list", [1, 2]), ("tuple", (5,)), ("dict", {1: 0, 8: 0}), ("str", "ab")]
for name, left in lefts:
    show(f"{name} | K", lambda: left | K)
    show(f"{name} - K", lambda: left - K)
    show(f"{name} ^ K", lambda: left ^ K)
    show(f"{name} & K", lambda: left & K)
    show(f"K | {name}", lambda: K | left)
    show(f"K - {name}", lambda: K - left)
    show(f"K ^ {name}", lambda: K ^ left)
    show(f"K & {name}", lambda: K & left)
for name, left in [("set", {(1, "a"), (9, "z")}), ("items", e.items()), ("list", [(3, "b")])]:
    show(f"{name} | I", lambda: left | I)
    show(f"{name} - I", lambda: left - I)
    show(f"{name} ^ I", lambda: left ^ I)
    show(f"{name} & I", lambda: left & I)
show("K | I", lambda: K | I)
show("I - K", lambda: I - K)
# (errors: a left operand that isn't iterable, an unhashable element, a values view)
show("1 | K", lambda: 1 | K)
show("None - K", lambda: None - K)
show("[[1]] | K", lambda: [[1]] | K)
show("[[1]] & K", lambda: [[1]] & K)
show("{0} | values", lambda: {0} | d.values())
show("K.__ror__", lambda: K.__ror__({4}))
show("K.__rsub__", lambda: K.__rsub__({1, 4}))
show("K.__rxor__", lambda: K.__rxor__({1, 4}))
show("K.__rand__", lambda: K.__rand__({1, 4}))
print(hasattr(d.values(), "__ror__"), hasattr(K, "__ror__"), hasattr(I, "__rsub__"))
# (a set subclass on the left keeps its own operators; one without them falls to the view's)


class S(set):
    pass


show("S | K", lambda: S({0}) | K)
show("S - K", lambda: S({1, 2}) - K)
# (& as CPython's _PyDictView_Intersect: a larger set, a larger view, items against non-pairs)
show("big set & K", lambda: set(range(10)) & K)
show("K & big set", lambda: K & set(range(10)))
show("K & big keys", lambda: K & dict.fromkeys(range(10)).keys())
show("I & odd", lambda: I & [(1, "a"), (1,), "ab", (3, "b", 0), [5, "c"]])
show("odd & I", lambda: [(1, "a"), 7, (5, "c")] & I)
show("I & [[1]]", lambda: I & [[1], (3, "b")])
