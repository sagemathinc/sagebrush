# Systems A x = A*v whose right side is computed, so rounded, with entries whose exponents spread over 2^-s to 2^s:
# as many equations as unknowns or more, every fifth with a dependent column. Every one has to have a solution.
import random
random.seed(int(7))

def entry(R, s):
    return R(random.randint(int(-10^6), int(10^6)))/R(random.randint(int(1), int(10^6)))*R(2)^random.randint(int(-s), int(s))

for name, R, spreads in (('RR', RR, (0, 20, 200, 1000, 8000, 30000)), ('100 bits', RealField(100), (0, 20, 200, 1000, 8000, 30000)),
                         ('20 bits', RealField(20), (0, 20, 200, 1000, 8000, 30000)), ('CC', CC, (0, 20, 200))):
    for s in spreads:
        solved = 0
        for k in range(30):
            m = random.randint(int(2), int(6))
            n = random.randint(int(1), int(m-1))
            if k % 5 == 4:
                m, n = 3, 3
            A = matrix(R, m, n, [entry(R, s) for _ in range(m*n)])
            if k % 5 == 3 and n > 1:
                A = matrix(R, m, n, [A[i,0]*3 if j == 1 else A[i,j] for i in range(m) for j in range(n)])
            b = A*vector(R, [entry(R, 0) for _ in range(n)])
            try:
                A.solve_right(b)
                solved += 1
            except ValueError:
                pass
        print(name, s, solved)
