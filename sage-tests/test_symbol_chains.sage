# Two and three operations in a row on Frac(SR[x]) beside polynomials and fractions over SR, over QQ, over Frac(SR[x])[y]
# and symbols: what one operation adds the next takes away, equality both ways, and hashes.  Output of Sage 10.10.
F = 1/SR['x'].gen(); X = SR['x'].gen(); W = F.parent()['y'].gen(); p = SR.var('p'); q = QQ['x,y'].gen(0)
OPS = [("+", lambda a, b: a + b), ("-", lambda a, b: a - b), ("*", lambda a, b: a*b)]

def chains(first, then):
    for n, a in first:
        for sign, op in OPS:
            s, row = op(a, F), []
            for m, c in then:
                row.append(m + ":" + "".join("ny"[bool(b)] for b in (
                    (s + c) - c == s, (s - c) + c == s, c - (c - s) == s, (s*c)/c == s, s*c == c*s, (s + c)*c == s*c + c*c, s + c - s - c == 0)))
            print(n, sign, s.parent() == op(F, a).parent(), {s: 1}[s], *row)

u, v = SR['x,y'].gens()
chains([("x", u), ("x/y", u/v), ("y + 1/x", v + 1/u)],
       [("y", v), ("x/y", u/v), ("F", F), ("X", X), ("p", p), ("1/W", 1/W), ("q", q)])
print(v + F == v + 1/u, v + 1/u == v + F, 1/(v + F) == 1/(v + 1/u), v + F == u + F, v + F != v + 1/u, v + F in [v + 1/u])

x, y, z = SR['x,y,z'].gens()
chains([("y*z", y*z), ("y/z", y/z)],
       [("x", x), ("y/z", y/z), ("F", F), ("X", X), ("p", p), ("W", W), ("q", q)])
print((y*z + F)*x - x*y*z - 1, ((y*z + F)*x - x*y*z).parent(), (x + F) - x == F, (y*z + F) - y*z == F, y*z + F == y*z + 1/x, y*z + 1/x == y*z + F)

# the x of SR[x] is that of SR[x, y]; the x of QQ[x, y] and the symbol x are constants
print(u*X, v*X, X*u, u - X, X == u, u + q, u == q, (u + q).degree(), u + SR.var('x') == 2*u, (u/v + p)*v == u + p*v, p - u + u == p)
