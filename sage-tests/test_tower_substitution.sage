# f(...) and f.subs(...) for f over a ring of polynomials: keywords and further arguments reach the inner variables.
# Over Z/6 the keywords were ignored
def go(n, f):
    try: r = f(); print(n, r, "|", r.parent())
    except Exception as e: print(n, type(e).__name__)
for n in (6,4):
    A=Zmod(n)['z']; z=A.gen(); B=A['t']; t=B.gen(); f=4*z*t^3+5; C=Zmod(n)['z,x']; Z,X=C.gens(); D=C['y']; y=D.gen(); h=X*y^2+Z*y+1
    go((n,1),lambda:f.subs(z=2)); go((n,2),lambda:f(z=2)); go((n,3),lambda:h.subs(x=2)); go((n,4),lambda:h(x=2)); go((n,5),lambda:f.subs(t=2)); go((n,6),lambda:f(t=2)); go((n,7),lambda:f(t=2,z=1)); go((n,8),lambda:f.subs(t=2,z=1)); go((n,9),lambda:h.subs(y=2)); go((n,10),lambda:h(x=1,z=2)); go((n,11),lambda:f.subs(w=2)); go((n,12),lambda:f(w=2)); go((n,13),lambda:f.subs({t:2})); go((n,14),lambda:f.subs({z:2})); go((n,15),lambda:f(1,z=2)); go((n,16),lambda:f(1)); go((n,17),lambda:f(1,2)); go((n,18),lambda:h(1,2)); go((n,20),lambda:h.subs({Z:1})); go((n,21),lambda:h.subs(2)); go((n,22),lambda:h.subs(z=z)); go((n,23),lambda:f.subs(z=t)); go((n,24),lambda:h(y=1,x=2,z=3)); go((n,25),lambda:f(z=t))
for n in (0,6):
    A=Zmod(6)['z'] if n else QQ['z']; z=A.gen(); B=A['t']; t=B.gen(); f=4*z*t^3+5*z+1; C=A.fraction_field() if not n else A
    go((n,30),lambda:f(1,t=2)); go((n,31),lambda:f.subs(1,t=2)); go((n,32),lambda:f.subs({t:2},z=1)); go((n,33),lambda:B(0)(z=2)); go((n,34),lambda:B(z)(z=2)); go((n,35),lambda:B(z)(5,z=2)); go((n,36),lambda:f(None)); go((n,37),lambda:f(t)); go((n,38),lambda:f(z=0)); go((n,39),lambda:f(z=0,t=0)); go((n,40),lambda:f.subs()); go((n,41),lambda:f()); go((n,42),lambda:f.substitute(z=3)); go((n,43),lambda:f(t+1,z=z+1)); go((n,44),lambda:f.subs(z=z+1)); go((n,45),lambda:B(0)(2)); go((n,46),lambda:B(3)(z=1))
R.<x>=Zmod(6)[]; go(50,lambda:(x^2+1)(y=2)); go(51,lambda:(x^2+1)(x=2,y=3)); go(52,lambda:(x^2+1).subs(y=2)); go(53,lambda:(x+1)(2,y=3)); go(56,lambda:(QQ['x'].gen()+1).subs(y=2)); go(57,lambda:(QQ['x'].gen()+1).subs(3,y=2))
