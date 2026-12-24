# In-place operators on vectors: v += w is v = v + w, a new vector, and other names of v keep their value.
import operator as op
def T(n, f):
    try: print(n, str(f()).replace("\n", ";"))
    except Exception as e: print(n, type(e).__name__)
x = SR.var('x'); u = QQ['u'].gen(); a = QuadraticField(2, 'a').gen()
V = {'ZZ': vector([1, 2]), 'QQ': vector(QQ, [1/2, 2]), 'SR': vector([x, 1]), 'QQ[u]': vector([u, 1]), 'GF(7)': vector(GF(7), [1, 2]), 'K': vector([a, 1]), 'QQ[[s]]': vector([QQ[['s']].gen(), 1]), 'three': vector([1, 2, 3]), 'empty': vector(ZZ, [])}
S = {'1': 1, 'half': 1/2, 'x': x, 'matrix': matrix([[1, 2], [3, 4]]), 'wide': matrix([[1, 2, 3], [4, 5, 6]])}
def run(f, v, o):
    v = copy(v); w = v; r = f(v, o)
    return r, w
for i, v in V.items():
    for j, o in list(V.items()) + list(S.items()):
        for n, f in (('+=', op.iadd), ('-=', op.isub), ('*=', op.imul)):
            if n != '*=' or j in S: T((i, n, j), lambda: run(f, v, o))
def f():
    v = vector([1, 2]); w = v; v += vector([3, 4]); v -= vector([1, 1]); v *= 2
    return v, w
T('statements', f)
s = vector(QQ, [0, 0])
for k in range(5): s += vector(QQ, [k, 1/2])
print(s, s.parent())
