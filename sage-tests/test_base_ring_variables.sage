# Polynomials and fractions in x and y whose base ring has variables of its own (QQ[t], Frac(QQ[t]), QQ[t,s]) with
# elements of that base ring, with numbers, and with the x of A[t][x]: Sage 10.10's answers.
def t(label, f):
    try:
        r = f()
        print(label, r, "::", parent(r))
    except Exception as e:
        print(label, type(e).__name__)

N = [("q", QQ), ("z", ZZ), ("f", GF(7)), ("k", QuadraticField(2, 's')), ("c", CyclotomicField(5))]
print("--- a fraction and a coefficient")
for n, A in N:
    P = A['t']; T = P.gen(); F = P.fraction_field(); R = F['x,y']; x, y = R.gens(); g = x/y
    for m, f in (("g*t", lambda: g*T), ("t*g", lambda: T*g), ("g+t", lambda: g + T), ("t+g", lambda: T + g), ("g/t", lambda: g/T), ("t/g", lambda: T/g),
                 ("g*F(t)", lambda: g*F(T)), ("g+1/t", lambda: g + 1/T), ("1/t*g", lambda: 1/T*g), ("g-g*t", lambda: g*T - T*g), ("g==t", lambda: g == T),
                 ("t*x/x==t", lambda: (T*x)/x == T), ("t==t*x/x", lambda: T == (T*x)/x), ("(1/y,x)", lambda: (x*y)(1/y, x)), ("+t(1/y,x)", lambda: (x*y + T)(1/y, x)),
                 ("subs", lambda: (T*x*y).subs(x=1/y)), ("sum", lambda: sum([g, T, 1])), ("g*3", lambda: g*3), ("x*t", lambda: x*T), ("x/t", lambda: x/T), ("t/x", lambda: T/x)):
        t(n + " " + m, f)
    S = P['x,y']; u = S.gen(0)/S.gen(1); X = P['x'].gen()
    for m, f in (("P g*t", lambda: u*T), ("P g+1/t", lambda: u + 1/T), ("P u*g", lambda: u*g), ("P u==g", lambda: u == g), ("X+u", lambda: X + u), ("u*X", lambda: u*X), ("X/u", lambda: X/u),
                 ("X+g", lambda: X + g), ("g/X", lambda: g/X), ("X==x/1", lambda: X == x/1)):
        t(n + " " + m, f)
print("--- lowest terms over A[t]")
for n, A in N:
    P = A['t']; T = P.gen(); R = P['x,y']; x, y = R.gens(); F = R.fraction_field()
    for m, f in (("x/(t*y)", lambda: x/(T*y)), ("(x+1/t*y)", lambda: x/y + F(1, T)), ("(t*x+y)/(t*y)", lambda: (T*x + y)/(T*y)), ("t*x/(t^2*y)", lambda: (T*x)/(T^2*y)), ("(t^2*x+t)/(t*x+t*y)", lambda: (T^2*x + T)/(T*x + T*y)),
                 ("(x+t)/(2*x+2*t)", lambda: (x + T)/(2*x + 2*T)), ("1/t", lambda: F(1)/R(T)), ("den", lambda: (F(1)/R(T)).denominator()), ("3*t+1", lambda: x/(3*T*y + y)), ("1/t*t", lambda: F(1, T)*T == 1),
                 ("(t*x+y)/t", lambda: (T*x + y)/R(T) == x + y/T), ("(2*x+4*y)/(2*x)", lambda: (2*x + 4*y)/(2*x))):
        t(n + " " + m, f)
print("--- the base ring's fractions beside x and y")
for n, A in N[:4]:
    Q = A['t,s']; T, s = Q.gens(); X = Q['x,y']; x, y = X.gens(); z = A['x'].gen()
    for m, f in (("1/t==x", lambda: 1/T == x), ("x==1/t", lambda: x == 1/T), ("1/t!=x", lambda: 1/T != x), ("t/t==Q(1)", lambda: T/T == Q(1)), ("Q(1)==t/t", lambda: Q(1) == T/T),
                 ("t/t==X(1)", lambda: T/T == X(1)), ("X(1)==t/t", lambda: X(1) == T/T), ("X(t)==t/1", lambda: X(T) == T/1), ("t/t==x/x", lambda: T/T == x/x), ("x/x==t/t", lambda: x/x == T/T),
                 ("t^2/t==t", lambda: T^2/T == T), ("1/x==1/t", lambda: 1/x == 1/T), ("1/x==x", lambda: 1/x == x), ("x/t==x/t", lambda: x/T == x/T), ("x/t*t==x", lambda: x/T*T == x),
                 ("1/t==s", lambda: 1/T == s), ("1/t==1/2", lambda: 1/T == 1/2 if A is not GF(7) else 0), ("t/t==1", lambda: T/T == 1), ("t/t=='a'", lambda: T/T == 'a'), ("t/t==None", lambda: T/T == None),
                 ("X(t)", lambda: X(T)), ("X(s)", lambda: X(s)), ("t in X", lambda: T in X), ("1/t in X", lambda: 1/T in X), ("X(A[x])", lambda: X(z)), ("1/t==z", lambda: 1/T == z), ("x/t+1/s", lambda: x/T + 1/s), ("1/s-1/s*x", lambda: 1/s*x*s)):
        t(n + " " + m, f)
print("--- numbers")
for n, A in N:
    P = A['t']['x,y']; x, y = P.gens(); T = P.base_ring().gen()
    for m, f in (("==1.5", lambda: x == 1.5), ("1.5==", lambda: 1.5 == x), ("P(1)==1.0", lambda: P(1) == 1.0), ("==1/2", lambda: x == 1/2), ("+1.5", lambda: x + 1.5), ("(1,RR)", lambda: x(1, RR(0.5))),
                 ("(1,CC)", lambda: x(1, CC(1))), ("(1,1/2)", lambda: x(1, 1/2)), ("t*x(1,1/2)", lambda: (T*x)(1, 1/2)), ("(1/2,1)", lambda: x(1/2, 1)), ("(3,x)", lambda: x(3, x)), ("(1,QQbar)", lambda: x(1, QQbar(2).sqrt()))):
        if n != "f" or m not in ("==1.5", "1.5==", "P(1)==1.0", "+1.5"):
            t(n + " " + m, f)
print("change", QuadraticField(2, 's')['t'].change_ring(CC))
print("--- x of A[t][x] and of D[x,y]")
for a, A in N[:3]:
    for d, D in N[:3]:
        if (a, d) in (("q", "f"), ("f", "q")):
            continue
        X = A['t']['x'].gen(); T = A['t'].gen(); S = D['x,y']; x, y = S.gens()
        for m, f in (("X==x", lambda: X == x), ("x==X", lambda: x == X), ("X!=y", lambda: X != y), ("X in S", lambda: X in S), ("x in", lambda: x in X.parent()), ("t*X in S", lambda: T*X in S),
                     ("X+y", lambda: X + y), ("y+X", lambda: y + X), ("X*x", lambda: X*x), ("X-x", lambda: X - x), ("t*X+y", lambda: T*X + y), ("gcd(X,x)", lambda: gcd(X, x)), ("gcd(x,X)", lambda: gcd(x, X)),
                     ("X/y", lambda: X/y), ("y/X", lambda: y/X == 1/(X/y)), ("x/y+X", lambda: x/y + X), ("X*(x/y)", lambda: X*(x/y)), ("x/y==X", lambda: x/y == X), ("X^2%x", lambda: (X^2) % x), ("S(X)", lambda: S(X)), ("t+x", lambda: T + x)):
            t(a + d + " " + m, f)
print("--- rational numbers in characteristic p")
for n, P in (("7", GF(7)['t']), ("9", GF(9, 'a')['t']), ("7s", GF(7)['s,t']), ("big", GF(10007)['t'])):
    F = P.fraction_field(); T = F.gen(0); R = F['x,y']; x, y = R.gens(); p = T*x + 3*y + 5; h = P.base_ring()(1/2)
    for m, f in (("x+1/2", lambda: x + 1/2 == x + h), ("1/2+x", lambda: 1/2 + x == x + h), ("x-1/2", lambda: x - 1/2 == x - h), ("1/2-x", lambda: 1/2 - x == h - x), ("1/2*x", lambda: 1/2*x == h*x), ("x/(1/2)", lambda: x/(1/2) == 2*x),
                 ("x+QQ(3)", lambda: x + QQ(3) == x + 3), ("p(1/2,1)", lambda: p(1/2, 1) == h*T + 8), ("p(t,1/2)", lambda: p(T, 1/2) == T^2 + 3*h + 5), ("subs", lambda: p.subs(x=1/2) == h*T + 3*y + 5), ("parent", lambda: (x + 1/2).parent() is R),
                 ("sum", lambda: sum([x, 1/2, y]) == x + y + h), ("R(h)==1/2", lambda: R(h) == 1/2), ("1/2==R(h)", lambda: 1/2 == R(h)), ("R(h)==1/5", lambda: R(h) == 1/5), ("in", lambda: 1/2 in R), ("R(1/2)", lambda: R(1/2) == R(h)),
                 ("x/y+1/2", lambda: x/y + 1/2 == (x + h*y)/y), ("(x/y)(1/2,1)", lambda: (x/y)(1/2, 1) == h), ("x==1/2", lambda: x == 1/2)):
        t(n + " " + m, f)
print("--- 1/p in characteristic p: no such number (Sage 10.10 crashes on these)")
F = GF(7)['t'].fraction_field(); T = F.gen(); R = F['x,y']; x, y = R.gens(); p = T*x + 3*y + 5
for m, f in (("x+1/7", lambda: x + 1/7), ("==1/7", lambda: R(1) == 1/7), ("1/7 in", lambda: 1/7 in R), ("R(1/7)", lambda: R(1/7)), ("p(1/7,1)", lambda: p(1/7, 1))):
    t(m, f)
