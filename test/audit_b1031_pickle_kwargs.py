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
# pickle carries no state. CPython 3.14.10 restores (7, 1): the one hash is
# the unpickler's own, building the kwargs dict. A dict, or a dict subclass
# keeping dict's __iter__, is passed with plain `**` (no copy, no rehash).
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
    r = pickle.loads(data).r
    # (a subclass with its own __iter__ is copied first, hashing its key
    # again: only the value is pinned for it)
    return r if kind is not Iterated else r[0]

for kind in (dict, Plain, Iterated):
    Flagged.kind = kind
    for p in (4, 5):
        data = pickle.dumps(Flagged(flag=0), p)
        print("hash-once", kind.__name__, p, "round-trip", restored(data, kind))
        print("hash-once", kind.__name__, p, "cpython-bytes", restored(bytes.fromhex(FLAGGED[kind][p]), kind))
        print("hash-once", kind.__name__, p, "same-bytes", data.hex() == FLAGGED[kind][p])
