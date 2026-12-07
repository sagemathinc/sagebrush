import numpy as np

# np.einsum with an index repeated in one operand: that operand's diagonal over it (a trace when the index is summed),
# for one or two operands, implicit and explicit output, every dtype kind, strided input, empty input, and NumPy's
# ValueError when the repeated axes' lengths differ (its wording for a lone operand that is only viewed)


def show(s, *ops):
    try:
        r = np.einsum(s, *ops)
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
