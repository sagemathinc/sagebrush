# NumPy 2.5.1 exhibits these upstream bugs. Guard Sagebrush's correct results
# independently of the reference, like the known rows in test_b86_roots_known.
from contextlib import redirect_stdout
from io import StringIO
import sys
import numpy as np

sys.tracebacklimit = 0


def check(issue, output, numpy_result, sagebrush_result):
    expected = numpy_result if sys.implementation.name == "cpython" else sagebrush_result
    assert output.getvalue() == expected + "\n", (issue, output.getvalue(), expected)
    print(issue, "as recorded")


# NumPy #33384: overlapping slices
with redirect_stdout(StringIO()) as output:
    try:
        x=np.arange(5,dtype=np.uint8)
        x[::2]=x[:3]
        print(x.tolist(),x.sum())
    except Exception as e:
        print(type(e).__name__, str(e))
check(33384, output, '[0, 1, 1, 3, 1] 6', '[0, 1, 1, 3, 2] 7')

# NumPy #33370: broadcast add.at
with redirect_stdout(StringIO()) as output:
    try:
        a=np.zeros(4,dtype=int)
        i=np.array([[0,1,2],[1,1,1],[0,0,0]])
        b=np.array([1,2,3,0,0,0,0,0,0])[:3]
        np.add.at(a,i,b)
        print(a)
    except Exception as e:
        print(type(e).__name__, str(e))
check(33370, output, '[1 2 3 0]', '[7 8 3 0]')

# NumPy #33275: add.at on a read-only array
with redirect_stdout(StringIO()) as output:
    try:
        a=np.arange(3.0)
        a.flags.writeable=False
        np.add.at(a,[0],1.0)
        print(a)
    except Exception as e:
        print(type(e).__name__, str(e))
check(33275, output, '[1. 1. 2.]', 'ValueError assignment destination is read-only')

# NumPy #33203: empty weighted bincount
with redirect_stdout(StringIO()) as output:
    try:
        print(np.bincount(np.array([],dtype=int),weights=np.array([],dtype=float),minlength=3).dtype)
    except Exception as e:
        print(type(e).__name__, str(e))
check(33203, output, 'int64', 'float64')

# NumPy #17463: split on a list
with redirect_stdout(StringIO()) as output:
    try:
        print(np.split([1,2,3,4],2))
    except Exception as e:
        print(type(e).__name__, str(e))
check(17463, output, "AttributeError 'list' object has no attribute 'shape'", '[array([1, 2]), array([3, 4])]')

# NumPy #21476: array_split on a nested list
with redirect_stdout(StringIO()) as output:
    try:
        print(np.array_split([[1,2,3],[4,5,6]],2,axis=1))
    except Exception as e:
        print(type(e).__name__, str(e))
check(21476, output, '[array([[1],\n       [4]]), array([[2],\n       [5]])]', '[array([[1, 2],\n       [4, 5]]), array([[3],\n       [6]])]')
