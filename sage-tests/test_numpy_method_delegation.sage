# NumPy functions on Sage objects: np.sum, round and cumsum hand an operand that isn't an ndarray to its own method of
# that name, if it has one (NumPy's _wrapreduction and _wrapfunc); Sage's vectors and numbers have none, or one taking
# other arguments (RDF's and QQ's round), so each is answered as its array would be
import numpy as np
def show(s, f):
    try:
        print(s, '|', repr(f()))
    except Exception as e:
        print(s, '| error', type(e).__name__)
show('np.round(RDF(2.5))', lambda: np.round(RDF(2.5)))
show('np.round(QQ(5/2))', lambda: np.round(QQ(5/2)))
show('np.sum([ZZ(1), ZZ(2)])', lambda: np.sum([ZZ(1), ZZ(2)]))
show('np.cumsum(ZZ vector)', lambda: np.cumsum(vector(ZZ, [1, 2, 3])))
