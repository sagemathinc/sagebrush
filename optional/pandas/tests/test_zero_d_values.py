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
