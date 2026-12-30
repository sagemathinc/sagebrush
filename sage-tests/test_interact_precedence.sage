# rewritten from public sources: Sage 10.10 printed answers.
# An abbreviation with a start of its own, (3, (0, 10)): the function's own default replaces that start
# where it fits the control, and a start the choices don't have is refused.
import sys
local = sys.implementation.name == "pyjs"
if not local:
    import contextlib, io
    from sage.repl.ipython_kernel.interact import sage_interactive
def show(default, ab):
    seen = []
    def f(z=default):
        seen.append(z)
    try:
        if local:
            interact(f,z=ab)
        else:
            with contextlib.redirect_stdout(io.StringIO()):
                sage_interactive(f,z=ab)
        print(repr(default), repr(ab), seen)
    except Exception as e:
        print(repr(default), repr(ab), 'refused')
for d in [2, 20, -5, 'hello', 5/2, 2.5, 7, [1,2], (1,2), True]:
    for ab in [(3,(0,10)), (3,(0,10,2)), (3,(0.0,10.0)), (20,(0,10)), (1,[1,2,3]), (9,[1,2,3]), ('b',['a','b']), ('lab',(3,(0,10))), ('lab',(1,[1,2,3])), (1/2,(0,1)), (3,(1/2,10))]:
        show(d, ab)
