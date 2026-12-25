# Elimination with decimals over SR decides zeros exactly, on the binary numbers the decimals are, where Sage 10.10 takes
# rounding noise for a pivot (test_symbolic_decimals_better.deviations.md).  Every line checks itself.
def exact(M): return matrix(QQ, [[RR(a).exact_rational() for a in r] for r in M])
def near(a, b): return abs(RR(a) - RR(b)) <= 1e-14*max(1, abs(RR(b)))
B = matrix(SR, [[0.1, 0.3], [0.2, 0.6]])
print(B.rank(), exact(B).rank(), B.nullity(), bool(B.is_singular()))
v = B.right_kernel().basis()[0]; w = B.left_kernel().basis()[0]
print(bool(max(abs(a) for a in B*v) < 1e-16), bool(max(abs(a) for a in w*B) < 1e-16))
try: B.inverse()
except ZeroDivisionError as e: print(e)
A = matrix(SR, [[0.1, 0.3], [0.3, 0.9]])
print(all(near(a, b) for a, b in zip(A.inverse().list(), exact(A).inverse().list())))
print(all(matrix(SR, [[a/10, b/10], [2*a/10, 2*b/10]]).rank() == 1 == matrix(SR, [[RR(a/10), RR(b/10)], [2*RR(a/10), 2*RR(b/10)]]).rank() for a in range(1, 8) for b in range(1, 8)))
