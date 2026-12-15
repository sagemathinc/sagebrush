# Sage 10.10 uses proof=False as the numerical reference. Sagebrush must
# certify by default. Print R to RR's 15 significant digits.
import sys
sys.tracebacklimit = 0
x = polygen(QQ, 'x')

def row(make):
    try:
        K = make()
        if hasattr(K, '_bnf_checked'):
            U = K.unit_group()
            print(K.class_group().invariants(), K.class_number(), K.regulator(),
                  U.rank(), U.torsion_generator_order())
        else:
            U = K.unit_group(proof=False)
            print(K.class_group(proof=False).invariants(), K.class_number(proof=False),
                  K.regulator(proof=False), U.rank(), U.torsion_generator().order())
    except Exception as e:
        print(type(e).__name__)

for d in [-1, -3, -5, -23, -84, -1067, -10007, -100003, -1000003, -9999991,
          2, 5, 10, 1066, 10007, 100003, 1000003, 9999991]:
    row(lambda: QuadraticField(d))
for f in [x**3-2, x**3-11, x**3-x-1, x**3-3*x+1, x**3-4*x+1,
          x**3-5*x-1, x**3+17*x+1, x**3-13*x-22, x**3-2*x-16, x**3-99*x-367,
          x**4-2, x**4+1, x**4-x-1, x**4-10*x**2+1, x**4-18*x-1,
          x**4-2*x**2-2*x-5, x**4-8*x**2-13*x-12, x**4-x**3+8*x**2-22*x+16,
          x**4-x**3-x**2-16*x-8, x**4-2*x**3+5*x**2+2*x+3]:
    row(lambda: NumberField(f, 'a'))
for n in [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 21, 22, 23, 24, 26, 28, 29, 30]:
    row(lambda: CyclotomicField(n))
