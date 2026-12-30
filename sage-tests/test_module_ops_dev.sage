# Sums of a module over ZZ and a space over QQ; the basis of a saturated matrix
def ask(f):
    try: print(repr(f()))
    except Exception as e: print(type(e).__name__)
ask(lambda: (ZZ^2).span([[2,0]]) + (QQ^2).span([[0,3]]))
ask(lambda: (QQ^2).zero_submodule() + (ZZ^2).span([[6,-4],[1,-3]]))
ask(lambda: (ZZ^4).zero_submodule() + (QQ^4).zero_submodule())
ask(lambda: (QQ^2).zero_submodule().is_submodule((QQ^2).zero_submodule() + (ZZ^2).zero_submodule()))
ask(lambda: matrix(ZZ,[[2,4,6],[0,3,3]]).saturation())
ask(lambda: (ZZ^1).span([[1]]) + (QQ^1).span([[1]]))
