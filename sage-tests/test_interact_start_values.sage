# The value a control gives its function first. The answers are Sage 10.10's: a slider starts at 0 where its range contains
# it, else at the end nearest to it; an input box evaluates its text; a vector is one value. (Sage evaluates in its shell,
# so there each line runs in one.)
LINES = """slider(-1,1)
slider(-5,5)
slider(-7,-3)
slider(3,7)
slider(0,10)
slider(-1.0,1.0)
slider(-1,1,1/10)
slider(-1,1,default=1/2)
(-1,1)
(-5,5)
(0,10)
input_box("2^3")
input_box("2^3",type=str)
input_box("x^2")
input_box("[1,2]")
input_box(2^3)
"2^3"
vector([1,2])
vector([1/2,2,3])
vector(RR,[1,2])
[1,2,3]
True""".split("\n")

GOT = """
def got(c):
    values = []
    def f(x):
        values.append(x)
    interact(f, x=c)
    return values
"""
try:
    from sage.repl.interpreter import get_test_shell
    shell = get_test_shell()
    run = shell.run_cell
    run("from sage.repl.ipython_kernel.all_jupyter import *")
    run(GOT)
    value = lambda line: (run("_values = got(%s)" % line), shell.user_ns["_values"])[1]
except ImportError:
    exec(GOT, globals())
    value = lambda line: got(sage_eval(line, locals=globals()))
import contextlib, io
for line in LINES:
    with contextlib.redirect_stdout(io.StringIO()):     # (the control's own picture)
        v = value(line)
    print(line, "=>", v)
