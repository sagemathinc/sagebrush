# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    for k in (1,2,3,4,5,6,7,8,9,10,11,15):
        z = sqrt(-k^2)
        print(z, parent(z), z.is_real(), is_square(z), is_square(z, root=True))
    for z in (SR(I), SR(2*I), SR(-2*I), SR(I)/7, SR(3+4*I), I, 2*I):
        print(z, is_square(z), is_square(z, root=True))
except Exception as err:
    print(type(err).__name__, str(err))
