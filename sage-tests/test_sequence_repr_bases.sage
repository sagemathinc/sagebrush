# Sequences (bases, eigenvectors, eigenspaces) print one item per line in repr(), also nested in tuples and lists (Sage mode), as Sage gives them.
def show(label, f):
    try:
        r = f()
        print(label, "->", repr(r).replace(chr(10), " / "), flush=True)
    except Exception as e:
        print(label, "->", type(e).__name__, flush=True)
show('QQ^3 basis', lambda: (QQ^3).basis())
show('kernel basis QQ', lambda: matrix(QQ, 2, 3, [1, 2, 3, 2, 4, 6]).right_kernel().basis())
show('kernel basis GF(2)', lambda: matrix(GF(2), 2, 3, [1, 1, 0, 0, 1, 1]).right_kernel().basis())
show('kernel basis GF(7)', lambda: matrix(GF(7), 1, 3, [1, 2, 3]).right_kernel().basis())
show('empty kernel basis', lambda: matrix(QQ, 2, [1, 0, 0, 1]).right_kernel().basis())
show('basis in a tuple', lambda: ((QQ^2).basis(), 5))
show('basis element', lambda: (QQ^2).basis()[1])
show('basis len', lambda: len(matrix(QQ, 1, 3, [1, 1, 1]).right_kernel().basis()))
show('basis list()', lambda: list((QQ^2).basis()))
show('eigenvectors_right QQ', lambda: matrix(QQ, 2, [4, 1, 2, 3]).eigenvectors_right())
show('eigenvectors_left QQ', lambda: matrix(QQ, 2, [4, 1, 2, 3]).eigenvectors_left())
show('eigenvectors_right repeated', lambda: matrix(QQ, 3, [2, 0, 0, 0, 2, 0, 0, 0, 1]).eigenvectors_right())
show('eigenvectors_right GF(5)', lambda: matrix(GF(5), 2, [1, 2, 0, 3]).eigenvectors_right())
show('eigenspaces_right QQ', lambda: matrix(QQ, 2, [1, 0, 0, 1]).eigenspaces_right())
show('eigenspaces_right two', lambda: matrix(QQ, 2, [2, 1, 0, 3]).eigenspaces_right())
show('eigenspaces_left QQ', lambda: matrix(QQ, 2, [2, 1, 0, 3]).eigenspaces_left())
show('print basis', lambda: str((QQ^2).basis()))
