# assignment through index arrays, lists and masks: every kind of index, value and memory layout, as NumPy 2.5.1's
import random
import numpy as np
x = np.arange(24.).reshape(2, 3, 4); m = np.array([True, False, True])
F = np.array([[0, 1], [1, 0]], order="F")
keys = dict(l0=([0, 1],), l1=(slice(None), [0, 1]), l2=(..., [0, 2]), l01=([0, 1], [0, 1]), l02=([0, 1], slice(None), [0, 1]), l12=(slice(None), [0, 1], [0, 1]), sl=(slice(None, None, -1), [0, 1], slice(1, 3)),
            nw=(None, [0, 1]), nw1=([0, 1], None), nw2=(slice(None), None, [0, 1]), i=(0, [0, 1]), i2=([0, 1], 0), i3=(slice(None), [0, 1], 0), i4=([0, 1], slice(None), 0), rep=([1, 0, 1, 0, 0],), rep1=(slice(None), [[0, 1], [1, 0]]),
            F2=(F, F.T[::-1]), em=([], slice(None)), step=(slice(None), slice(None, None, 2), [3, 0]), m=(slice(None), m), mm=(np.ones((2, 3), bool), [0, 1, 2, 3, 0, 1]), ma=(x > 7,), ix=np.ix_([1, 0], [2, 0], [3, 1]), t=(True, [0, 1]), f=(False, [0, 1]))
for n, a in (("C", x), ("F", np.asfortranarray(x)), ("T", x.transpose(1, 0, 2).copy("F").transpose(1, 0, 2)), ("neg", x[::-1, :, ::-1]), ("i1", x.astype("i1")), ("f4", x.astype("f4")), ("c8", x.astype("c8")), ("c16", x * 1j), ("?", x > 5), ("u8", x.astype("u8")), ("O", x.astype(object)), ("U", x.astype("U4"))):
    for t, k in keys.items():
        for w in ("scalar", "full", "rows", "one", "bad"):
            b = a.copy("K")
            try:
                s = b[k].shape; c = int(np.prod(s))
                v = {"scalar": 1, "full": (np.arange(c) + 30).reshape(s), "rows": (np.arange(c) + 30).reshape(s)[..., :1], "one": [7], "bad": np.arange(5 * 7).reshape(5, 7)}[w]
                b[k] = v
                print(n, t, w, b.tolist() if w == "full" else b.astype("U5").tolist()[1])
            except Exception as e: print(n, t, w, type(e).__name__, e)
a = np.arange(10); a[[3, 4, 5]] = a[2:5]; print(a); a[a > 4] = a[a > 4][::-1]; print(a); a[::-1][[0, 1]] = a[:2]; print(a)
a = np.arange(12).reshape(3, 4); a[:, [0, 1]] = a[:, [1, 0]]; print(a); a[[0, 1, 2]] = a[::-1]; print(a); a[[2, 0]] = a[0]; print(a)
a = np.array([2, 0, 1]); a[a] = [10, 20, 30]; print(a)
a = np.zeros(3, "f4"); a[[0, 1]] = np.frombuffer(bytes([1, 0, 0xa0, 0x7f, 0x45, 0x23, 0xc1, 0xff]), "f4"); print(a.tobytes())
a = np.zeros((4, 40)); a[[3, 1]] = np.arange(80).reshape(2, 40); print(a.tolist()); a[:, ::-1][[0, 3]] = np.arange(40); print(a.tolist())
a = np.array(["", "", ""], "U2"); a[[2, 0]] = ["long", "b"]; print(a); a[np.array([True, True, False])] = 12345; print(a)
a = np.empty((2, 2), object); a[:, [1, 0]] = [[(1,), "x"], [None, 2.5]]; print(a.tolist())
a = np.zeros((3, 3)); a[[0, 1, 2], [0, 1, 2]] += 1; print(a); a[:, [0, 0]] += 1; print(a)
a = np.zeros(4)
a.flags.writeable = False
try: a[[0, 1]] = 1
except ValueError as e: print(e)
R = random.Random(12)
for c in range(2500):
    nd = R.randint(1, 4); a = np.arange(5 ** nd).reshape((5,) * nd)[tuple(slice(R.randint(0, 1), R.choice([3, 4, 5, 2]), None) for _ in range(nd))].astype(R.choice(["i8", "f8", "f4", "c16", "O", "U5"]))
    a = a.transpose(R.sample(range(nd), nd))
    if R.random() < .3: a = a[tuple(slice(None, None, R.choice([1, -1, 2])) for _ in range(nd))]
    if R.random() < .2: a = np.asfortranarray(a)
    sh = tuple(R.randint(1, 3) for _ in range(R.randint(0, 2))); key = []; plain = True
    for d in range(R.randint(1, nd)):
        w = R.random(); n = a.shape[d]
        if w < .45:
            s2 = tuple(q if R.random() < .8 else 1 for q in sh)[R.randint(0, 1) if len(sh) > 1 else 0:]
            i = np.array([R.randint(-n, n - 1) for _ in range(int(np.prod(s2)))], "i8").reshape(s2)
            if R.random() < .3: i, plain = np.asfortranarray(i)[..., ::-1] if i.ndim else i, False
            key.append(i)
        elif w < .75: key.append(slice(None, None, R.choice([None, -1, 2])))
        elif w < .85: key.append(R.randint(0, n - 1))
        else: key.append(slice(R.randint(0, n - 1), n))
    if R.random() < .2: key.insert(R.randint(0, len(key)), None)
    if R.random() < .15: key.insert(R.randint(0, len(key)), Ellipsis)
    key = tuple(key)
    try: at = np.arange(a.size).reshape(a.shape)[key]
    except IndexError: continue
    s = np.shape(at)
    v = np.arange(100, 100 + int(np.prod(s))).reshape(s)
    w = R.random()
    if w < .2 and s: v = v[tuple(slice(0, 1) if R.random() < .5 else slice(None) for _ in s)]
    elif w < .3 and s: v = v[0]
    elif w < .5: v, plain = np.asfortranarray(v), False
    elif w < .6 and s: v, plain = v[..., ::-1], False
    # (a repeated index among arrays that don't lie in C order: NumPy keeps the last value of its own memory order)
    if not plain and len(set(np.ravel(at).tolist())) < np.size(at): continue
    if R.random() < .3: v = v.astype(R.choice(["f4", "i2", "O"]))
    try: a[key] = v
    except Exception as e: print(c, type(e).__name__, e, a.dtype, np.asarray(v).dtype, np.shape(v), s)
    else: print(c, a.ravel().tolist())
