# // and % between numbers in a string are the integers' own (7//2 is 3, not 7/2), with a polynomial the ring's; and a
# string that begins with + in a field of fractions.  Each line: the string, then its value in each ring.
RINGS = [QQ['x,y'], ZZ['x,y'], GF(5)['x,y'], GF(4, 'a')['x,y'], Zmod(6)['x,y'], NumberField(QQ['t'].gen()^2 - 2, 'a')['x,y'], RR['x,y'],
         SR['x,y'], QQ['t']['x,y'], ZZ['t']['x,y'], Frac(QQ['t'])['x,y'], Frac(QQ['x,y']), Frac(ZZ['x,y']), Frac(GF(5)['x,y']), Frac(QQ['t']['x,y'])]
def read(R, t):
    try:
        v = R(t)
    except Exception as err:
        return type(err).__name__
    return str(v) if v.parent() == R else "another ring"
for t in ("7//2*x|(7//2)*x|x + 7//2|100//3|-7//2|7//-2|7%4|7%4*x|-7%4|x^(7//2)|2^(7//2)|x/y//2|1/x//2|(x/y)//(1/2)|6//3|5//5*x|0//3*x|1//0|1%0|1/0|5//7|x^-1|x^-1//y|2^(6//2)//3|10//3%2|10%4//2|x+1//2|+x|+1|x*+y|+2*x|x*(+2)|+x/y|+(x/y)|+7//2|(x+1)/2|2*x/4|10//3*x + 10%3*y|(-7)//2|- 7//2|1_0//3|0x10//3|7 // 2|7 %4").split("|"):
    print(t, "->", ", ".join(read(R, t) for R in RINGS))
print('QQ[x,y]', [read(RINGS[0], t) for t in ("7//2/3|7%2*x//3|x^(7//2/3)|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('ZZ[x,y]', [read(RINGS[1], t) for t in ("x^(7//2/3)|-7//2*x").split("|")])
print('GF(5)[x,y]', [read(RINGS[2], t) for t in ("7%2*x//3|x^(7//2/3)|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('GF(4,a)[x,y]', [read(RINGS[3], t) for t in ("7%2*x//3|x^(7//2/3)|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('NF[x,y]', [read(RINGS[5], t) for t in ("7//2/3|7%2*x//3|x^(7//2/3)|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('RR[x,y]', [read(RINGS[6], t) for t in ("7//2/3|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('SR[x,y]', [read(RINGS[7], t) for t in ("7//2/3|7%2*x//3|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('QQ[t][x,y]', [read(RINGS[8], t) for t in ("7//2/3|7%2*x//3").split("|")])
print('ZZ[t][x,y]', [read(RINGS[9], t) for t in ("7//2/3").split("|")])
print('Frac(QQ[t])[x,y]', [read(RINGS[10], t) for t in ("7//2/3|7%2*x//3|x^(7//2/3)|-(7//2)*x|-7//2*x").split("|")])
print('Frac(QQ[x,y])', [read(RINGS[11], t) for t in ("7//2/3|x//2/y|7%2*x//3|x^(7//2/3)|+1/3*y - x|-+x|x - +y|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('Frac(ZZ[x,y])', [read(RINGS[12], t) for t in ("7/2//1|(7/2)//(1/3)|7/2*x//1|x/2//y|x/3//2|x//2/y|4/2*x//3|x*y/2//y|x^(7//2/3)|+1/3*y - x|-+x|x - +y|-7//2*x").split("|")])
print('Frac(GF(5)[x,y])', [read(RINGS[13], t) for t in ("7//2/3|x//2/y|7%2*x//3|0/5*x|5/5*x|x^(7//2/3)|+1/3*y - x|-+x|x - +y|y*(9//2) - 1|-(7//2)*x|-7//2*x").split("|")])
print('Frac(QQ[t][x,y])', [read(RINGS[14], t) for t in ("7//2/3|x//2/y|7%2*x//3").split("|")])
x, y = QQ['x,y'].gens(); f = x/y
print(+f, +f == f, (+f).parent() == f.parent(), sum([f, f]))
