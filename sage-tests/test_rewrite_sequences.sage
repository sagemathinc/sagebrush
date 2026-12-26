# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    import pickle
    for z in (sqrt(-1)/5, SR(I)/5, -sqrt(-1)/5, sqrt(-4)/3, sqrt(-9)/7, -sqrt(-16)/3,
              sqrt(-25)/11, sqrt(-36)/13, -sqrt(-49)/9, sqrt(-64)/5, sqrt(-81)/8,
              -sqrt(-100)/17, sqrt(-121)/19, sqrt(-144)/23, I/5, -I, 1+I, I^2):
        for w in (z, pickle.loads(pickle.dumps(z))):
            print(Sequence([1.0,w]).universe(), Sequence([w,1.0]).universe(),
                  Sequence([1.0,w,w.conjugate()]).universe())
except Exception as err:
    print(type(err).__name__, str(err))
