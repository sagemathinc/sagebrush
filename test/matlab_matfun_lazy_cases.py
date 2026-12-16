# MATLAB's matrix functions, their own chunk in the browser (matlab-matfun, web/lib-chunks.mts): MATLAB mode's
# start and ordinary code don't import _matlab_matfun, so the browser fetches no matlab-matfun; each of sqrtm, logm,
# funm and expm imports it on its first call.  One MATLAB statement per process (argv[1], or none for only the cold
# checks): nothing may have imported _matlab_matfun before.  Run by test/matlab-matfun-lazy.test.ts; each check
# prints one "ok ..." line.
import sys
import _matlab
import _matlab_numeric
import _matlab_examples as ex

assert "_matlab_matfun" not in sys.modules, "MATLAB's start modules import _matlab_matfun"
print("ok importing _matlab, _matlab_numeric and _matlab_examples doesn't import _matlab_matfun")
out = ex.run("A = [4 1; 2 3]; B = A*A' + inv(A); disp(det(B) > 0)")
assert out.strip() == "1", out
assert "_matlab_matfun" not in sys.modules, "ordinary code imported _matlab_matfun"
print("ok ordinary code (products, inv, det) doesn't import it")
if len(sys.argv) > 1:
    code = sys.argv[1]
    out = ex.run(code)
    assert "_matlab_matfun" in sys.modules, "not imported by: " + code
    print("ok %s imports it on its first call: %s" % (code, out.strip()))
