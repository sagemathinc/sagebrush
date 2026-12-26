# Determinant, inverse and solve_right of matrices with entries far beyond
# the doubles, over RR and over RealField(64).  The output is Sage 10.10's.

def show(name, f):
    try:
        print(name, '->', str(f()).replace('\n', '; '))
    except Exception as e:
        print(name, '->', type(e).__name__, e)

for F in [RR, RealField(64)]:
    for k in [2^21, 10^9, 2^45]:
        x = F(2)^k
        print(F, k)
        show('singular: inverse', lambda: matrix(F, 2, [x,1,x,1]).inverse())
        show('singular: det', lambda: matrix(F, 2, [x,1,x,1]).det())
        show('singular 3 x 3: inverse', lambda: matrix(F, 3, [x,1,1/x,x,1,1/x,1,2,3]).inverse())
        show('regular: det', lambda: matrix(F, 2, [x,1,1,1]).det())
        show('regular: inverse', lambda: matrix(F, 2, [x,1,1,1]).inverse())
        show('regular: solve_right', lambda: matrix(F, 2, [x,1,1,1]).solve_right(vector(F, [1,2])))
        show('singular: solve_right', lambda: matrix(F, 2, [x,1,x,1]).solve_right(vector(F, [1,1])))
        show('2 x 1: solve_right', lambda: matrix(F, 2, 1, [x,x]).solve_right(vector(F, [1,1])))
        show('1 x 2: solve_right', lambda: matrix(F, 1, 2, [x,1]).solve_right(vector(F, [1])))
