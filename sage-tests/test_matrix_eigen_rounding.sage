# Eigenvalues of matrices over RealField(p, rnd) in all five roundings, left
# and right.  An eigenvalue that is itself a number of the field is printed as
# that number in every rounding.  The printed lines are Sage 10.10's.
#
# The eigenvalues are sorted, and of the eigenvectors only A P = P D (right) or
# P A = D P (left) is checked, up to 2^(-p/4): Sage scales them in another way.
# For diagonal matrices they are printed.

def pair(F, n, L, side):
    A = matrix(F, n, L)
    D, P = getattr(A, 'eigenmatrix_' + side)()
    R = A*P - P*D if side == 'right' else P*A - D*P
    small = all(abs(t) < 2.0^(-F.precision()/4) for t in R.list())
    return sorted(D.diagonal()), small, P

modes = ['RNDN', 'RNDU', 'RNDD', 'RNDZ', 'RNDA']

print("whole and dyadic eigenvalues")
for rnd in modes:
    for p, cases in [(53, [(2, [2,1,1,2]), (2, [1/2,1,0,-3/4]), (3, [2,0,0,1,3,0,4,5,-6])]),
                     (100, [(2, [1,5,0,3])])]:
        F = RealField(p, rnd=rnd)
        for n, L in cases:
            for side in ['right', 'left']:
                print(rnd, p, L, side, *pair(F, n, L, side)[:2])

print("diagonal matrices")
for rnd in modes:
    for p in [7, 53]:
        F = RealField(p, rnd=rnd)
        for L in [[1/2,0,0,2]]:
            for side in ['right', 'left']:
                values, small, P = pair(F, 2, L, side)
                print(rnd, p, values, small, P.list())

print("irrational eigenvalues, in the rounding of the field")
for rnd, p, L in [('RNDN', 53, [1,2,3,4]), ('RNDU', 64, [1,1,1,0]), ('RNDD', 53, [2,1,1,3]),
                  ('RNDZ', 100, [0,2,1,0]), ('RNDA', 64, [3,1,1,0])]:
    side = 'right' if p == 53 else 'left'
    print(rnd, p, L, side, *pair(RealField(p, rnd=rnd), 2, L, side)[:2])
