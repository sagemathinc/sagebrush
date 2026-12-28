# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    from sage.misc.html import MathJax
    mj = MathJax()
    print(repr(mj.eval(3, None, None, 'plain')), repr(mj.eval('<', mode='plain')))
    for v in ('<', 'a<b&c>d', LatexExpr('a < b'), '<<', '<a><b>', 'x&y', '&lt;',
              ['m<n'], ('<', 'b|'), 'a<\nb<', LatexExpr('x<y<z'), '<tag/>'):
        print(repr(mj(v)))
    for mode in ('display', 'inline', 'display_left', 'plain'):
        print(repr(mj.eval((LatexExpr('a<b'), 5), {}, {}, mode, True)))
        print(repr(mj.eval('q<r', globals={}, locals={}, mode=mode)))
    latex.add_macro(r"\newcommand{\lt}{<}")
    print(repr(mj(1)), repr(mj.eval('x<y', mode='plain')))
    latex.extra_macros('')
    try:
        mj.eval(3, None, None, 'bad')
    except Exception as err:
        print(type(err).__name__, str(err))
except Exception as err:
    print(type(err).__name__, str(err))
