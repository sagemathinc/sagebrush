# a 0-d array where pandas takes one value: a[1, ...] of an array, np.array(2)
import numpy as np
import pandas as pd


def show(name, f):
    try:
        r = f()
    except Exception as e:
        print(name, type(e).__name__)
        return
    print(name, type(r).__name__, getattr(r, "dtype", ""))
    print(r)


s = pd.Series([10, 20, 30])
n = pd.Series([1.0, None, 3.0])
b = pd.Series([True, False, True])
i = pd.Series([1, 2, 3])
df = pd.DataFrame({"a": [1, 2, 3], "b": [1.5, 2.5, 3.5]})
d2 = pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6]})
one = np.array([2, 1])[1, ...]
half = np.array([0.5, 1.5])[0, ...]
yes = np.array([True, False])[0, ...]
CASES = {
    "v*df": lambda: half * df, "df*v": lambda: df * half, "v<df": lambda: one < df, "v+s": lambda: one + s,
    "s[v]": lambda: s[one], "iloc": lambda: s.iloc[one], "loc": lambda: s.loc[one], "df.iloc": lambda: df.iloc[one],
    "df.loc": lambda: df.loc[one, "b"], "Index[v]": lambda: pd.Index([1, 2, 3])[one], "fillna": lambda: n.fillna(half),
    "df.fillna": lambda: pd.DataFrame({"a": n}).fillna(half), "assign": lambda: df.assign(z=half),
    "Series": lambda: pd.Series(half, index=[1, 2]), "DataFrame": lambda: pd.DataFrame({"a": [1, 2], "b": one}),
    "take": lambda: s.take([one]), "isna": lambda: bool(pd.isna(half)), "sample": lambda: len(s.sample(one, random_state=one)),
    "v&b": lambda: one & b, "b|v": lambda: b | yes, "i&v": lambda: i & one, "yes&i": lambda: yes & i, "int^i": lambda: 3 ^ i,
    "arr&b": lambda: np.array([True, True, False]) & b, "b|arr": lambda: b | np.array([False, True, False]),
    "arr&i": lambda: np.array([1, 1, 2]) & i, "arr|b": lambda: np.array([1, 0, 2]) | b,
    "arr*df": lambda: np.arange(6).reshape(3, 2) * d2, "row+df": lambda: np.array([1, 2]) + d2,
    "arr@df": lambda: np.array([1, 2, 3]) @ d2, "arr2@df": lambda: np.arange(6).reshape(2, 3) @ d2,
    "arr&df": lambda: np.arange(6).reshape(3, 2) & d2, "arr<df": lambda: np.arange(6).reshape(3, 2) < d2}
for name, f in CASES.items():
    show(name, f)
q, r = divmod(one, s)
print(type(q).__name__, q.tolist(), r.tolist())
q, r = divmod(np.array([25, 45, 65]), s)
print(type(q).__name__, q.tolist(), r.tolist())
t = s.copy()
t.iloc[one] = np.array(5)
t[0] = one
u = df.copy()
u["c"] = one
u.loc[1, "a"] = np.array(9)
print(t, u, sep="\n")

# (an array's in-place operator with a frame writes into the array; a mask's length checked; np.bool_ with an Index)
import operator
for op in "iadd isub imul itruediv ifloordiv imod ipow iand ior ixor".split():
    a = np.arange(6).reshape(3, 2) + (0.5 if op == "itruediv" else 0)
    k = a
    getattr(operator, op)(a, pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6]}))
    print(op, k.tolist())
k = a = np.array([1, 2])
a @= pd.DataFrame({"a": [1, 2], "b": [3, 4]})
print("imatmul", k)
frame = pd.DataFrame({"a": [True, False], "b": [False, True]})
for mask in (np.array([True, False]), np.array([[True, True], [False, True]]), np.array([True]), np.array([True, False])[..., 0]):
    for f in (lambda: mask & frame, lambda: frame | mask, lambda: mask ^ frame):
        try:
            r = f()
            print(type(r).__name__, np.asarray(r).tolist())
        except Exception as e:
            print(type(e).__name__, e)
print(np.asarray(np.bool_(True) | pd.Index([True, False])).tolist())

# (a one-row frame written into a 1-D array; a mask of one row or one column stretched)
for op in "iadd isub imul ifloordiv imod ipow iand ior ixor".split():
    k = a = np.array([5, 7])
    a = getattr(operator, op)(a, pd.DataFrame({"a": [1], "b": [2]}))
    print(op, type(a).__name__, a is k, k.tolist())
tall = pd.DataFrame({"a": [True, False, True], "b": [False, False, True]})
for mask in (np.array([[True, False]]), np.array([[True], [False], [True]]), np.array([[1, 0]]), np.array([[True]])):
    for f in (lambda: mask & tall, lambda: tall | mask, lambda: mask ^ tall):
        try:
            r = f()
            print(type(r).__name__, np.asarray(r).tolist())
        except Exception as e:
            print(type(e).__name__, e)
