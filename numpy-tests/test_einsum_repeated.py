import numpy as np

# np.einsum with an index repeated in one operand: that operand's diagonal over it (a trace when the index is summed),
# for one or two operands, implicit and explicit output, every dtype kind, strided input, empty input, and NumPy's
# ValueError when the repeated axes' lengths differ (its wording for a lone operand that is only viewed)


def show(s, *ops, **kw):
    try:
        r = np.einsum(s, *ops, **kw)
        print(s, repr(r), getattr(r, "dtype", type(r).__name__))
    except Exception as e:
        print(s, type(e).__name__, e)


a2 = np.arange(9).reshape(3, 3)
a3 = np.arange(27).reshape(3, 3, 3)
f3 = np.arange(18.).reshape(3, 2, 3) - 4.5
c2 = (np.arange(4) + 1j * np.arange(4)[::-1]).reshape(2, 2)
show('ii->i', a2); show('ii', a2); show('ii->', a2)
show('iii->', a3); show('iii->i', a3); show('iij->j', a3); show('iji->j', a3); show('jii->ij', a3); show('iij', a3)
show('kik->ik', f3.transpose(2, 1, 0).copy()[:, :, :])
show('ii->i', c2); show('ii', c2)
show('ii,i->i', a2, np.array([1., 2., 3.]))
show('ij,jj->i', np.ones((2, 3)), a2)
show('ii->i', a2[:, ::-1]); show('ii', np.zeros((0, 0)))
show('ii->i', np.arange(6).reshape(2, 3))
show('iij->j', np.zeros((2, 3, 2)))
show('iji', np.zeros((2, 3, 4)))
show('ii,j->j', np.zeros((2, 3)), np.ones(2))
show('ijij->ij', np.arange(16).reshape(2, 2, 2, 2))
show('ii->i', np.array([[True, False], [False, True]]))

# (the operand and subscript counts, dtypes kept in sums and products, a length 1 broadcasting, and the error order)
show('i,j->ij', np.arange(2)); show('i->i', np.arange(2), np.arange(2)); show('ii->i', np.arange(2)); show('i->i', np.ones((2, 2)))
show('ii->', np.eye(2, dtype=bool)); show('ii->', np.diag(np.array([100, 100], dtype=np.int8))); show('ii->i', np.eye(2, dtype=bool))
show('ii,i,i->i', np.eye(2, dtype=np.int8) * 100, np.array([2, 2], dtype=np.int8), np.array([0.5, 0.5], dtype=np.float32))
show('ii,i->i', np.arange(9).reshape(3, 3), np.array([2])); show('ii,i->i', np.ones((1, 1)), np.arange(3.0))
show('iii->i', np.zeros((2, 2, 3))); show('ijji->ij', np.zeros((2, 3, 4, 5))); show('ii->i', np.zeros((2, 3)), optimize=True)
show('jii->ji', np.empty((0, 5, 5), dtype=np.uint8)); show('i,i->i', np.arange(2), np.arange(3)); show('ij,ij->ij', np.ones((2, 3)), np.ones((3, 2)))
show('ij->', np.array([[100, 100]], dtype=np.int8)); show('i,i->', np.array([True, True]), np.array([True, False]))
show('ij,jk->ik', np.ones((2, 2), dtype=np.int8) * 100, np.ones((2, 2), dtype=np.int8)); show('i,i->', np.ones(1), np.ones(3))
# (a lone operand's identity or transpose is a view of it; strings pass through; an empty operand gives an empty or
# zero result at its size)
a = np.arange(6).reshape(2, 3); b = np.einsum('ij->ji', a); b[0, 1] = 42; print(a[1, 0])
c = np.arange(3.); d = np.einsum('i->i', c); d[0] = 9; print(c[0])
show('i->i', np.array(['ab', 'c']))
show('i,j->ij', np.broadcast_to(np.uint8(1), (2**20 + 1,)), np.empty(0))
show('i,i->', np.ones(0), np.ones(0))
show('ij,j->i', np.ones((2, 0)), np.ones(0))
