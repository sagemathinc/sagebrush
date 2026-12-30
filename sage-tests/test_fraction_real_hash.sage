# Equal fractions have one hash, reduced or not
y = QQ['y'].gen(); r = RR['y'].gen(); F = Frac(RR['y']); T = SR['y'].gen()
fs = [r + 1, (r^2 - 1)/(r - 1), F(2*r + 2, 2), (r + 1)/r*r, Frac(QQ['y'])(y + 1)]
print(all(a == b and hash(a) == hash(b) and {a: 7}.get(b) == 7 for a in fs for b in fs), len(set(fs)))
gs = [1/y, 1/r, F(2*r, 2*r^2), F(3, 3*r)]
print(all(a == b and hash(a) == hash(b) for a in gs for b in gs), len(set(gs)))
zs = [F(0), r*0/r, 1/r - 1/r, (r^2 - 1)/(r - 1) - (r + 1), y - y, (T - T)/(T + 1)]
print(all(hash(a) == hash(0) and a == 0 for a in zs), len(set(zs[:5])))
z = ZZ["y"].gen(); S = [3/(2*z), 3/(2*y), 3/(2*r), F(3, 2*r), (-3)/(-2*z)]
print(all(a == b for a in S for b in S), len(set(S)))
