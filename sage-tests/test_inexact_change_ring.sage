# Polynomials and matrices over RR, RDF and CC converted into ZZ and QQ: exactly or refused, never truncated (Sage mode), as Sage gives them.
x = polygen(RR); z = polygen(CC); d = polygen(RDF)
A = matrix(RR, [[1.5, 2], [3, 4]])
def show(label, f):
    try:
        r = f()
        P = "" if isinstance(r, bool) or parent(r) in (int, ZZ) or repr(r) == '+Infinity' else " | " + str(parent(r))
        print(label, "->", repr(r).replace("\n", "; ") + P, flush=True)
    except Exception as e:
        print(label, "->", type(e).__name__, flush=True)
show('A.charpoly().change_ring(QQ)', lambda: A.charpoly().change_ring(QQ))
show('A.charpoly().change_ring(ZZ)', lambda: A.charpoly().change_ring(ZZ))
show('(x^2 + 2*x).change_ring(ZZ)', lambda: (x^2 + 2*x).change_ring(ZZ))
show('(x^2 + x/2).change_ring(QQ)', lambda: (x^2 + x/2).change_ring(QQ))
show('(x^2 + x/2).change_ring(ZZ)', lambda: (x^2 + x/2).change_ring(ZZ))
show('A.change_ring(QQ)', lambda: A.change_ring(QQ))
show('A.change_ring(ZZ)', lambda: A.change_ring(ZZ))
show('matrix(RR, [[1, 2], [3, 4]]).change_ring(ZZ)', lambda: matrix(RR, [[1, 2], [3, 4]]).change_ring(ZZ))
show('matrix(RDF, [[0.5, 2]]).change_ring(QQ)', lambda: matrix(RDF, [[0.5, 2]]).change_ring(QQ))
show('matrix(RDF, [[0.5, 2]]).change_ring(ZZ)', lambda: matrix(RDF, [[0.5, 2]]).change_ring(ZZ))
show('matrix(CC, [[1.5, 2]]).change_ring(QQ)', lambda: matrix(CC, [[1.5, 2]]).change_ring(QQ))
show('matrix(CC, [[I, 2]]).change_ring(QQ)', lambda: matrix(CC, [[I, 2]]).change_ring(QQ))
