# a number of a relative number field beside a fraction over that field, and a vector over QQ times an
# element of a quotient of GF(p)[x]
def t(s, f):
    try: r = f(); print(s, "|", r, "|", r.parent() if s[0] in "b1(a" else [e.parent() for e in r])
    except Exception as e: print(s, "|", type(e).__name__)
z = polygen(QQ, 'z'); T = NumberField([z^2 - 3, z^2 - 2], 'b,a'); b, a = T.gens(); t0 = T['t'].gen(); g = 1/t0
for s, f in (("1/t + b", lambda: g + b), ("b + 1/t", lambda: b + g), ("1/t - b", lambda: g - b), ("b - 1/t", lambda: b - g), ("b*(1/t)", lambda: b*g), ("(1/t)*b", lambda: g*b), ("(1/t)/b", lambda: g/b),
             ("b/(1/t)", lambda: b/g), ("(t + b)/t + b", lambda: (t0 + b)/t0 + b), ("1/t + a", lambda: g + a), ("a*(1/t)", lambda: a*g), ("1/(t + a) + b", lambda: 1/(t0 + a) + b), ("1/t + 2", lambda: g + 2), ("1/t + 1/2", lambda: g + 1/2)):
    t(s, f)
x = GF(7)['x'].gen(); u = GF(7)['x'].quotient(x^3 + x + 1, 'u').gen(); v = vector(QQ, [1, 3]); w = vector(QQ, [1/2, 3]); m = vector(ZZ, [1, 9])
for s, f in (("v*u", lambda: v*u), ("u*v", lambda: u*v), ("v/u", lambda: v/u), ("w*u", lambda: w*u), ("u*w", lambda: u*w), ("w*(u + 1)", lambda: w*(u + 1)), ("m*u", lambda: m*u), ("u*m", lambda: u*m),
             ("1/7", lambda: vector(QQ, [1/7, 1])*u), ("Zmod(6)", lambda: v*Zmod(6)['x'].quotient(Zmod(6)['x'].gen()^2 + 1, 'c').gen())):
    t(s, f)
