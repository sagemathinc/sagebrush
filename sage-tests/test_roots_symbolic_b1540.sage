# Roots of symbolic polynomials in RR, CC and QQbar: numeric coefficients, CC rounding of Gaussian coefficients, wide
# Gaussian roots, QQbar conjugate selection, from Sage 10.10 (Codex round-1 review of #13442)
def show(l, f):
    try:
        print(l, f())
    except Exception as e:
        print(l, type(e).__name__)
x = polygen(QQ)
s = var('s')
show("1 (x+I/10)^2 CC", lambda: ((x+I/10)**2).roots(ring=CC))
show("1 x^6(x+I/10)^2 CC", lambda: (x**6*(x+I/10)**2).roots(ring=CC))
show("1 (x+I)^2 CC", lambda: ((x+I)**2).roots(ring=CC))
show("1 (x-I)*(x+I) CC", lambda: ((x-I)*(x+I)).roots(ring=CC))
show("3 s^2-RR(0.5) RR", lambda: (s**2-RR(0.5)).roots(ring=RR))
show("3 s-sqrt(2) RR", lambda: (s-sqrt(2)).roots(ring=RR))
show("3 s-pi RR", lambda: (s-pi).roots(ring=RR))
show("3 s^2-2 RR", lambda: (s**2-2).roots(ring=RR))
show("3 s^2-sqrt(3) CC", lambda: (s**2-sqrt(3)).roots(ring=CC))
show("4 x+2^1100*I CC", lambda: (x+2**1100*I).roots(ring=CC))
show("4 2^300*x+I CC", lambda: (2**300*x+I).roots(ring=CC))
show("5 x^8(x+I/2^196) QQbar", lambda: [(r == 0, r == -I/2**196, m) for r, m in (x**8*(x+I/2**196)).roots(ring=QQbar)])
show("5 x^8(x+I/2^197) QQbar", lambda: [(r == 0, r == -I/2**197, m) for r, m in (x**8*(x+I/2**197)).roots(ring=QQbar)])
show("5 x+I CC", lambda: (x+I).roots(ring=CC))
show("5 x+I RR", lambda: (x+I).roots(ring=RR))
