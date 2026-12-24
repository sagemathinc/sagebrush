# MATLAB's text functions, number and index conversions, in a chunk of their own in the browser (matlab-text, web/lib-chunks.mts):
# MATLAB mode's start doesn't import _matlab_more, and each built-in's first call, through _matlab's stub, imports
# it and behaves as the direct call does: the same results (nargout), the same error messages, and exist/which the
# same before and after.  One MATLAB program per process (argv[1]): run twice, the first through the stub, the
# second direct.  Run by test/matlab-lazy-text.test.ts; each check prints one "ok ..." line.
import sys
import _matlab
import _matlab_examples as ex

assert "_matlab_more" not in sys.modules, "MATLAB's start imports _matlab_more"
print("ok MATLAB's start doesn't import _matlab_more")
code = sys.argv[1]
first = ex.run(code)
assert "_matlab_more" in sys.modules, "not imported by: " + code
second = ex.run(code)
assert first == second, "through the stub %r, direct %r" % (first, second)
print("ok the first call imports it, and through the stub it is the direct call: %s" % first.strip().replace("\n", " | "))
