# B1031 review round: `f(**m)` honours a dict subclass's __iter__, keys() and
# __getitem__ (CPython's dict_merge slow path), but pickle's NEWOBJ_EX passes
# the constructor keywords as stored, as CPython's C unpickler does. Rows are
# CPython 3.14.10's (python3 -I); the hex strings are its protocol 4 and 5 bytes.
import copy, copyreg, pickle

class Options(dict):
    def __iter__(self):
        return iter(list(dict.keys(self)))
    def __getitem__(self, key):
        return dict.__getitem__(self, key).upper()

class Stored(list):
    def __new__(cls, *args, mode="stored"):
        self = super().__new__(cls)
        self.mode = mode
        return self
    def __init__(self, *args, **kw):
        super().__init__(*args)
    def extend(self, items):
        if self.mode != "stored":
            raise ValueError(f"unexpected mode: {self.mode}")
        super().extend(items)
    def append(self, item):
        self.extend([item])
    def __getnewargs_ex__(self):
        return (), Options(mode="stored")

def show(f):
    try:
        r = f()
        return repr((list(r), r.mode))
    except Exception as e:
        return repr(("error", type(e).__name__, str(e)))

x = Stored(["alpha", "beta"])
CPYTHON = {
    4: "80049555000000000000008c085f5f6d61696e5f5f948c0653746f7265649493942968008c074f7074696f6e739493942981948c046d6f6465948c0673746f72656494739294288c05616c706861948c046265746194657d946806680773622e",
    5: "80059555000000000000008c085f5f6d61696e5f5f948c0653746f7265649493942968008c074f7074696f6e739493942981948c046d6f6465948c0673746f72656494739294288c05616c706861948c046265746194657d946806680773622e",
}
for p in (4, 5):
    print("round-trip", p, show(lambda: pickle.loads(pickle.dumps(x, p))))
    print("cpython-bytes", p, show(lambda: pickle.loads(bytes.fromhex(CPYTHON[p]))))
    print("same-bytes", p, pickle.dumps(x, p).hex() == CPYTHON[p])
print("copy", show(lambda: copy.copy(x)))
print("deepcopy", show(lambda: copy.deepcopy(x)))
def f(**kw):
    return kw
print("call", f(**Options(mode="stored")))
print("newobj_ex", show(lambda: copyreg.__newobj_ex__(Stored, (), Options(mode="stored"))))

# Fix round: NEWOBJ_EX hashes no keyword key again. The key is a str subclass
# counting its __hash__ calls; the constructor records the count, and the
# pickle carries no state. CPython 3.14.10 restores (7, 1) for each kind: the
# one hash is the unpickler's own, building the kwargs dict; the keywords are
# read from the dict's storage, with no hash again (a subclass with its own
# __iter__ included).
hash_calls = []

class Keyword(str):
    def __hash__(self):
        hash_calls.append(1)
        return str.__hash__(self)

class Plain(dict):
    pass

class Iterated(dict):
    def __iter__(self):
        return iter(list(dict.keys(self)))

class Flagged:
    kind = dict
    def __new__(cls, *, flag):
        self = object.__new__(cls)
        self.r = (flag, len(hash_calls))
        return self
    def __getstate__(self):
        return None
    def __getnewargs_ex__(self):
        return (), Flagged.kind({Keyword("flag"): 7})

FLAGGED = {
    dict: {
        4: "80049539000000000000008c085f5f6d61696e5f5f948c07466c6167676564949394297d9468008c074b6579776f72649493948c04666c616794859481944b077392942e",
        5: "80059539000000000000008c085f5f6d61696e5f5f948c07466c6167676564949394297d9468008c074b6579776f72649493948c04666c616794859481944b077392942e",
    },
    Plain: {
        4: "80049546000000000000008c085f5f6d61696e5f5f948c07466c61676765649493942968008c05506c61696e94939429819468008c074b6579776f72649493948c04666c616794859481944b077392942e",
        5: "80059546000000000000008c085f5f6d61696e5f5f948c07466c61676765649493942968008c05506c61696e94939429819468008c074b6579776f72649493948c04666c616794859481944b077392942e",
    },
    Iterated: {
        4: "80049549000000000000008c085f5f6d61696e5f5f948c07466c61676765649493942968008c08497465726174656494939429819468008c074b6579776f72649493948c04666c616794859481944b077392942e",
        5: "80059549000000000000008c085f5f6d61696e5f5f948c07466c61676765649493942968008c08497465726174656494939429819468008c074b6579776f72649493948c04666c616794859481944b077392942e",
    },
}

def restored(data, kind):
    hash_calls.clear()
    return pickle.loads(data).r

for kind in (dict, Plain, Iterated):
    Flagged.kind = kind
    for p in (4, 5):
        data = pickle.dumps(Flagged(flag=0), p)
        print("hash-once", kind.__name__, p, "round-trip", restored(data, kind))
        print("hash-once", kind.__name__, p, "cpython-bytes", restored(bytes.fromhex(FLAGGED[kind][p]), kind))
        print("hash-once", kind.__name__, p, "same-bytes", data.hex() == FLAGGED[kind][p])

# Fix round 2: a dict subclass whose __iter__ is a descriptor giving
# dict.__iter__ on the class (so a class-level test takes it for dict's) but
# its own iterator on an instance, and whose __getitem__ uppercases. CPython
# 3.14.10 restores mode 'stored': the keywords are the stored ones.
class _IterDescriptor:
    def __get__(self, obj, cls=None):
        if obj is None:
            return dict.__iter__
        return lambda: iter(list(dict.keys(obj)))

class Disguised(dict):
    __iter__ = _IterDescriptor()
    def __getitem__(self, key):
        return dict.__getitem__(self, key).upper()

class DisguisedStored(Stored):
    def __getnewargs_ex__(self):
        return (), Disguised(mode="stored")

DISGUISED = {
    4: "80049560000000000000008c085f5f6d61696e5f5f948c0f44697367756973656453746f7265649493942968008c094469736775697365649493942981948c046d6f6465948c0673746f72656494739294288c05616c706861948c046265746194657d946806680773622e",
    5: "80059560000000000000008c085f5f6d61696e5f5f948c0f44697367756973656453746f7265649493942968008c094469736775697365649493942981948c046d6f6465948c0673746f72656494739294288c05616c706861948c046265746194657d946806680773622e",
}
y = DisguisedStored(["alpha", "beta"])
print("disguised class-iter", Disguised.__iter__ is dict.__iter__)
for p in (4, 5):
    print("disguised round-trip", p, show(lambda: pickle.loads(pickle.dumps(y, p))))
    print("disguised cpython-bytes", p, show(lambda: pickle.loads(bytes.fromhex(DISGUISED[p]))))
    print("disguised same-bytes", p, pickle.dumps(y, p).hex() == DISGUISED[p])

# dict.copy itself reuses each key's stored hash, as CPython 3.14.10's: no
# __hash__ (nor __eq__, for keys of equal hash) runs again, for a dict and a
# subclass keeping dict's __iter__.
eq_calls = []

class Colliding:
    def __init__(self, v):
        self.v = v
    def __hash__(self):
        hash_calls.append(1)
        return 42
    def __eq__(self, other):
        eq_calls.append(1)
        return isinstance(other, Colliding) and other.v == self.v

for kind in (dict, Plain):
    d = kind({Keyword("a"): 1, Keyword("b"): 2})
    hash_calls.clear()
    c = dict.copy(d)
    print("dict.copy", kind.__name__, "hashes", len(hash_calls), type(c).__name__, c)
    hash_calls.clear()
    c = d.copy()
    print("d.copy()", kind.__name__, "hashes", len(hash_calls), c)
    d = kind({Colliding(1): "x", Colliding(2): "y", 1: "one", True and 2: "two"})
    hash_calls.clear(); eq_calls.clear()
    c = dict.copy(d)
    print("dict.copy colliding", kind.__name__, "hashes", len(hash_calls), "eqs", len(eq_calls), [v for v in c.values()])
    hash_calls.clear(); eq_calls.clear()
    print("copy lookups", kind.__name__, c[Colliding(2)], c[1], c[2], len(hash_calls))

# Fix round 3: CPython 3.14.10's dict.copy (and d | {}, a copy updated with
# nothing) clones the table only of a compact dict: one whose keys are at
# least two thirds of its entries, counting deleted ones. Any other is rebuilt
# by inserting each key with its stored hash: no __hash__ runs, colliding keys
# are compared with __eq__, and a key made equal to an earlier one since it was
# stored merges into it. The keys below all hash to 23.
class Counted(str):
    def __hash__(self):
        hash_calls.append(1)
        return 23
    def __eq__(self, other):
        eq_calls.append(1)
        return str.__eq__(self, other)
    __ne__ = str.__ne__

class Label:
    def __init__(self, label):
        self.label = label
    def __hash__(self):
        return 23
    def __eq__(self, other):
        return isinstance(other, Label) and self.label == other.label

def churn(d, inserted, deleted):
    for i in range(inserted):
        d[i] = i
    for i in range(deleted):
        del d[i]
    return d

COPIES = {"d.copy()": lambda d: d.copy(), "dict.copy(d)": lambda d: dict.copy(d), "d | {}": lambda d: d | {}}
for inserted, deleted in ((0, 0), (40, 40), (4, 2), (4, 3)):
    for name, op in COPIES.items():
        d = churn({Counted("a"): 1, Counted("b"): 2}, inserted, deleted)
        hash_calls.clear(); eq_calls.clear()
        c = op(d)
        counts = (len(hash_calls), len(eq_calls), list(c.values()))
        first, second = Label("x"), Label("y")
        d = churn({first: "first", second: "second"}, inserted, deleted)
        second.label = "x"
        c = op(d)
        print("copy", inserted, deleted, name, counts, "relabelled", list(c.values()), c.get(Label("x")))
# popitem shortens the entries, leaving the dict compact; clear() empties them
first, second = Label("x"), Label("y")
d = churn({first: "first", second: "second"}, 4, 0)
for _ in range(4):
    d.popitem()
second.label = "x"
print("copy after popitem", list(d.copy().values()))
first, second = Label("x"), Label("y")
d = churn({}, 40, 40)
d.clear()
d[first] = "first"; d[second] = "second"
second.label = "x"
print("copy after clear", list(d.copy().values()))
# a sparse copy is compact: copying it again clones it
first, second = Label("x"), Label("y")
d = churn({first: "first", second: "second"}, 40, 40)
c = d.copy()
second.label = "x"
print("copy of a sparse copy", list(c.copy().values()), list(d.copy().values()))
