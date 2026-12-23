# arccos(2) beside special functions, in sums that use the whole-expression fallback (not in preparsed/: plain Python
# without NumPy or mpmath refuses them). Sage 10.10 prints (NaN, NaN) at both precisions. At 80 bits erf is refused here.
def check(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
for bits in (53, 80):
    check(lambda: (N(arccos(2)+zeta(3), bits), N(arccos(2)+erf(1), bits)))
