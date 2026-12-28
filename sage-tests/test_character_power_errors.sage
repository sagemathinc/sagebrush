# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

for m, k in [(3,1/2), (5,1/2), (7,1/3), (4,-3/2), (6,2/3), (8,5/2),
             (9,1/4), (10,3/2), (11,-1/2), (12,1/7), (13,2/5),
             (15,1/3), (16,2/3), (20,1/3), (24,3/4), (30,5/3)]:
    try:
        print(m, DirichletGroup(m).gen(0)**k)
    except Exception as e:
        print(m, type(e).__name__, str(e))
