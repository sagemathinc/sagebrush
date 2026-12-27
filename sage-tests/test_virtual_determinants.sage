# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for n in range(-6, 7):
    if n == -1:
        continue
    try:
        G = SymmetricGroup(3)
        f = G.character([2,0,-1]) + n*G.character([1,-1,1])
        d = f.determinant_character()
        print(n, d.values(), d == 0, d == None)
    except Exception as e:
        print(n, type(e).__name__)
