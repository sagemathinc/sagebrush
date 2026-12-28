# indexing with arrays: the result's memory order, as NumPy 2.5.1's
import random
import numpy as np
def show(t, r):
    print(t, r.shape, r.strides, r.dtype, r.flags.c_contiguous, r.flags.f_contiguous, r.flags.owndata, r.ravel("K").tolist() if r.size < 300 else r.sum(), r.tolist() if r.size < 30 else "")
x = np.arange(24.).reshape(2, 3, 4); m = np.array([True, False, True])
for n, a in (("C", x), ("F", np.asfortranarray(x)), ("T", x.transpose(1, 0, 2)), ("neg", x[::-1, :, ::-1]), ("i4", x.astype("i4")), ("c8", x.astype("c8")), ("c16", x * 1j), ("?", x > 5), ("O", x.astype(object)), ("U", x.astype("U4")), ("S", np.broadcast_to(np.arange(4), (2, 3, 4)))):
    for t, k in dict(l0=([0, 1],), l1=(slice(None), [0, 1]), l2=(..., [0, 2]), l01=([0, 1], [0, 1]), l02=([0, 1], slice(None), [0, 1]), l12=(slice(None), [0, 1], [0, 1]), sl=(slice(None, None, -1), [0, 1], slice(1, 3)),
                     nw=(None, [0, 1]), nw1=([0, 1], None), nw2=(slice(None), None, [0, 1]), i=(0, [0, 1]), i2=([0, 1], 0), i3=(slice(None), [0, 1], 0), i4=([0, 1], slice(None), 0), two=([[0, 1], [1, 0]],), two1=(slice(None), [[0, 1], [1, 0]]),
                     one=(slice(0, 1), [[0, 1], [1, 0]], slice(1, 2)), F=(np.asfortranarray([[0, 1], [1, 0]]),), F1=(slice(0, 1), np.asfortranarray([[0, 1], [1, 0]]), slice(1, 2)), F3=(np.asfortranarray([[0, 1], [1, 0]]),) * 3, bc=(np.array([[0], [1]]), np.array([0, 1])), bcF=(np.array([[0], [1]]).T, np.array([[0], [1]]), 0),
                     em=([], slice(None)), step=(slice(None), slice(None, None, 2), [3, 0]), t3=(slice(None), slice(None), np.arange(8).reshape(2, 2, 2).T % 4)).items():
        try: show((n, t), a[k])
        except Exception as e: print((n, t), type(e).__name__, e)
    show((n, "m"), a[:, m if a.shape[1] == 3 else np.ones(a.shape[1], bool)])
    show((n, "mm"), a[np.ones(a.shape[:2], bool)]); show((n, "mm2"), a[:, np.ones(a.shape[1:], bool)]); show((n, "ix"), a[np.ix_([0, 1], [0, 1], [2, 0])]); show((n, "ma"), a[np.ones(a.shape, bool)])
v = np.arange(10); I = np.arange(6).reshape(2, 3)
for i in (I, I.T, np.asfortranarray(I), I[::-1], I[:, ::-1], np.arange(24).reshape(2, 3, 4).transpose(1, 2, 0) % 10, np.arange(24).reshape(2, 3, 4)[:, ::2] % 10, I.astype("i4").T, I.astype("u1").T, np.broadcast_to(np.arange(3), (2, 3))):
    show("v", v[i]); show("vc", (v * 1j)[i]); show("vo", v.astype(object)[i]); show("vs", v.astype("U2")[i])
R = random.Random(11)
for c in range(1500):
    nd = R.randint(1, 4); a = np.arange(5 ** nd).reshape((5,) * nd)[tuple(slice(R.randint(0, 1), R.choice([3, 4, 5, 2]), None) for _ in range(nd))].astype(R.choice(["i8", "f8", "f4", "c16", "O"]))
    a = a.transpose(R.sample(range(nd), nd))
    if R.random() < .3: a = a[tuple(slice(None, None, R.choice([1, -1, 2])) for _ in range(nd))]
    if R.random() < .2: a = np.asfortranarray(a)
    sh = tuple(R.randint(1, 3) for _ in range(R.randint(0, 2))); key = []
    for d in range(R.randint(1, nd)):
        w = R.random(); n = a.shape[d]
        if w < .45:
            s2 = tuple(q if R.random() < .8 else 1 for q in sh)[R.randint(0, 1) if len(sh) > 1 else 0:]
            i = np.array([R.randint(-n, n - 1) for _ in range(int(np.prod(s2)))], "i8").reshape(s2)
            key.append(i.T if R.random() < .3 and s2 == s2[::-1] else np.asfortranarray(i) if R.random() < .3 else i)
        elif w < .75: key.append(slice(None, None, R.choice([None, -1, 2])))
        elif w < .85: key.append(R.randint(0, n - 1))
        else: key.append(slice(R.randint(0, n - 1), n))
    if R.random() < .2: key.insert(R.randint(0, len(key)), None)
    if R.random() < .15: key.insert(R.randint(0, len(key)), Ellipsis)
    try: r = a[tuple(key)]
    except IndexError as e:
        print(c, e)
        continue
    if isinstance(r, np.ndarray) and any(isinstance(k, np.ndarray) and k.ndim for k in key): show(c, r)
