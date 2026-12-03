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
