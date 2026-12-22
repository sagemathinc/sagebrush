# Sequences (bases, eigenvectors, eigenspaces) print one item per line in repr(), also nested in tuples and lists (Sage mode), as Sage gives them.
def show(label, f):
    try:
        r = f()
        print(label, "->", repr(r).replace(chr(10), " / "), flush=True)
    except Exception as e:
        print(label, "->", type(e).__name__, flush=True)
show('QQ^3 basis', lambda: (QQ^3).basis())
show('kernel basis GF(2)', lambda: matrix(GF(2), 2, 3, [1, 1, 0, 0, 1, 1]).right_kernel().basis())
show('kernel basis GF(7)', lambda: matrix(GF(7), 1, 3, [1, 2, 3]).right_kernel().basis())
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
import copy, pickle
show('copy of a GF basis', lambda: (lambda B: (len(copy.copy(B)), len(copy.deepcopy(B)), copy.copy(B) == B, copy.deepcopy(B) == B))(matrix(GF(7), 1, 3, [1, 2, 3]).right_kernel().basis()))
show('copy of a QQ^2 basis', lambda: (lambda B: (len(copy.copy(B)), len(copy.deepcopy(B)), copy.deepcopy(B) == B))((QQ^2).basis()))
show('repr of a copied basis', lambda: copy.copy((QQ^2).basis()))
show('QQ kernel basis mutation', lambda: (lambda K: (lambda B: (B.clear(), len(B))[1])(K.basis()))(matrix(QQ, [[1, 0]]).right_kernel()))
def gens_extend(K):
    G = K.gens()
    G += tuple(G)
    return len(G)
show('QQ kernel gens extend', lambda: gens_extend(matrix(QQ, [[1, 0]]).right_kernel()))
def ext_field_copy():
    F = GF(9, 'a', modulus=[1, 0, 1])
    B = matrix(F, [[1, -F.gen()]]).right_kernel().basis()
    v, w, u = B[0], copy.deepcopy(B)[0], copy.copy(B)[0]
    return (v*v, w*w, w.base_ring() == F, u*u, u.base_ring() == F)
show('deepcopy keeps the extension field', ext_field_copy)
show('GF(4)^2 basis deepcopy', lambda: (lambda B: copy.deepcopy(B) == B)((GF(4)^2).basis()))
