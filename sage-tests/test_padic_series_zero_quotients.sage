# Series over unramified extensions whose coefficients are all O(p^n), divided by series that start with a multiple of p.
def show(k, f):
    try: c = f(); print(k, "=", c, "in", str(parent(c)).split(" in ")[0], "over", "Field" if parent(c).base_ring().is_field() else "Ring")
    except (ValueError, TypeError, ArithmeticError) as e: print(k, "=", type(e).__name__)
for n, B in [("Zq", Zq(9,4,names='u')), ("Zq", Zq(25,4,names='u')), ("Qq", Qq(9,4,names='t'))]:
    p = B.prime()
    for l in [False, True]:
        R = (LaurentSeriesRing if l else PowerSeriesRing)(B, 'z', default_prec=4); z = R.gen(); g = B.gen(); o = B(0,1); o2 = B(0,2)
        N = [("O(p)", R(o)), ("O(p^2)", R(o2)), ("O(p)z", o*z), ("O(p)+O(p)z", R([o, o])), ("O(p)+O(p^2)z", R([o, o2])), ("O(p^2)z^2", R([0,0,o2])), ("O(p)+O(z^3)", R(o)+O(z^3))]
        D = [("p", R(p)), ("pz", p*z), ("p^2z", p^2*z), ("pz^2", p*z^2), ("pgz", p*g*z), ("pz+O(z^3)", p*z+O(z^3)), ("p+O(z^3)", p+O(z^3)), ("p+O(p)z", R([p, o])), ("pz+O(p)z^2", R([0, p, o])), ("p+pz", p+p*z), ("p+p^2z", p+p^2*z)]
        if l: D += [("p/z", p*z^-1), ("p/z+O(z^2)", p*z^-1+O(z^2))]
        for a, f in N:
            for b, h in D: show("%s(%s)%s (%s)/(%s)" % (n, p^2, "((z))" if l else "[[z]]", a, b), lambda: f/h)
