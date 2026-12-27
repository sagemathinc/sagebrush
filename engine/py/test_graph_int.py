"""De Bruijn digraphs with a Python int for the alphabet: the letters 1, ..., k,
and no digraph of integers, as in Sage 10.10; an Integer gives 0, ..., k - 1.
Only this package tells the two types apart, so sage-tests has no row for it.

    python engine/py/test_graph_int.py
"""
from sagebrush.sage import ZZ, digraphs


def words(k, n):
    return digraphs.DeBruijn(k, n).vertices(sort=True)


# (what Sage 10.10 prints)
assert words(2, 1) == ["1", "2"] and words(ZZ(2), 1) == ["0", "1"]
assert words(2, 2) == ["11", "12", "21", "22"] and words(ZZ(2), ZZ(2)) == ["00", "01", "10", "11"]
assert words(True, 2) == ["11"] and words(0, 2) == []
assert digraphs.DeBruijn(2, 1).edges(sort=True) == [("1", "1", "1"), ("1", "2", "2"), ("2", "1", "1"), ("2", "2", "2")]
assert words(12, 2)[:3] == ["1,10", "1,11", "1,12"]
assert digraphs.DeBruijn(ZZ(2), 1, vertices="integers").vertices(sort=True) == [0, 1]
for k in (0, 1, 2, 12, True):
    try:
        digraphs.DeBruijn(k, 1, vertices="integers")
    except TypeError:
        continue
    raise AssertionError(k)
print("test_graph_int: ok")
