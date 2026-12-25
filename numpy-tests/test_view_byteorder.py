"""ndarray.view in the other byte order: the same bytes read the other way, shared with the array (NumPy 2.5.1)."""
import numpy as np


def show(name, f):
    try:
        r = f()
    except Exception as e:
        r = "%s %s" % (type(e).__name__, e)
    print(name, "|", r)


def full(a):
    return a.dtype.str, a.shape, a.tolist(), a.tobytes().hex()


def write(a, v, change):
    change(v)
    return full(a), full(v)


writes = {"v[1] = 1": lambda v: v.__setitem__(1, 1), "v[:] = 7": lambda v: v.__setitem__(slice(None), 7), "flat = 7": lambda v: setattr(v, "flat", 7),
          "flat[1] = 3": lambda v: v.flat.__setitem__(1, 3), "fill": lambda v: v.fill(5), "v += 1": lambda v: v.__iadd__(1), "sort": lambda v: v.sort()}
reads = {"itself": lambda v: v, "copy": lambda v: v.copy(), "step": lambda v: v[::2], "reversed": lambda v: v[::-1], "index": lambda v: v[np.array([2, 0])],
         "mask": lambda v: v[np.array([True, False, True, False])], "array": lambda v: np.array(v), "native": lambda v: v.astype(v.dtype.newbyteorder("=")),
         "+ 1": lambda v: v + 1, "back": lambda v: v.view(v.dtype.newbyteorder()), "concatenate": lambda v: np.concatenate([v, v]), "reshape": lambda v: v.reshape(2, 2).T}

for d in ("f8", "f4", "i4", "u4", "i2", "u2", "c16", "c8", "i1", "u1", "?"):
    a = np.array([0, 1, 2, 3]).astype(d)
    for frm, to in ((d, ">" + d), (">" + d, d), (">" + d, "<" + d), (d, "<" + d), (">" + d, ">" + d)):
        make = lambda: a.astype(frm)
        name = "%s to %s " % (frm, to)
        for k, f in reads.items():
            show(name + k, lambda: full(f(make().view(to))) if not (d == "?" and k == "+ 1") else None)
        for k, f in writes.items():
            if d != "?" or k != "v += 1":
                show(name + k, lambda: write((b := make()), b.view(to), f))
        show(name + "shares", lambda: ((b := make()), v := b.view(to), np.shares_memory(b, v), v.base is b, v.flags.owndata)[2:])

# 64-bit integers made in the other byte order
for d in ("i8", "u8"):
    show(d + " swapped", lambda: full(np.array([0, 1, 2, 3], ">" + d).view(">" + d)))
    show(d + " swapped to native", lambda: full(np.array([0, 2 ** 56, 2 ** 57], ">" + d).view(d)))
    show(d + " bytes", lambda: full(np.frombuffer(bytes(range(7, -1, -1)) * 2, d)[:0].view(">" + d)))
    show(d + " empty", lambda: full(np.array([], d).view(">" + d)))
    show(d + " empty rows", lambda: full(np.zeros((3, 4), d)[3:].view(">" + d).copy()))
    show(d + " empty back", lambda: full(np.zeros(0, d).view(">" + d).view(d)))
    show(d + " from bytes", lambda: full(np.frombuffer(bytes([0] * 6 + [1, 2]), "<" + d).view(">" + d)))

# layouts, a slice, one element, none, a read-only array and buffers
b = np.arange(12, dtype="f8").reshape(3, 4)
for name, x in (("rows", b[1:]), ("columns", b[:, 1::2]), ("T", b.T), ("reversed", b[::-1, ::-1]), ("0-d", np.array(1.5)), ("empty", b[:0]), ("one", b[1:2, 1:2]), ("broadcast", np.broadcast_to(b[0], (2, 4)))):
    show(name, lambda: (full(x.view(">f8")), x.view(">f8").strides, x.view(">f8").flags.writeable))
r = np.arange(3, dtype="f4")
r.flags.writeable = False
show("read-only", lambda: r.view(">f4").__setitem__(0, 1))
buf = bytearray(np.arange(3, dtype="f4").tobytes())
v = np.frombuffer(buf, "f4").view(">f4")
buf[0] = 64
show("bytearray", lambda: full(v))
v[1] = 1
show("bytearray written", lambda: buf.hex())
show("unaligned", lambda: full(np.frombuffer(b"\0" + bytes(range(1, 9)), ">f4", offset=1).view("<f4")))
show("sum", lambda: (np.arange(3, dtype="i4").view(">i4").sum(), np.arange(3, dtype="i4").view(">i4").max(), np.arange(4, dtype="i4").view(">i4").argsort()))
show("matmul", lambda: np.arange(4, dtype="i4").reshape(2, 2).view(">i4") @ np.eye(2, dtype="i4"))
show("repr", lambda: repr(np.arange(3.0).view(">f8")))
