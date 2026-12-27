# Roots and radicals where Sage 10.10 differs (design/sage-deviations.md, Roots and radicals of polynomials with real or complex coefficients).
R.<r> = RR[]; D.<d> = RDF[]; C.<c> = CC[]
print(((r + 1)^2*(r + 3)).radical())
print(((d + 1)^2*(d + 3)).radical())
print(((c - I)^2*(c + 3)).radical())
print(((r - 3)^2).nth_root(2))
try: print(CC['x,y'](-8).nth_root(5/2))
except ValueError as e: print(type(e).__name__)
for A in (ZZ['t'], QQ['s,t']):
    x = A['x'].gen(); t = A.gen(0)
    print(((x + 1)^2).radical(), (6*t^2*(x + t)^3).radical())
