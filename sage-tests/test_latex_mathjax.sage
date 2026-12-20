# The Sage tutorial's LaTeX page (plan80 latex-mathjax): sage.misc.html.MathJax, latex_extra_preamble and
# latex_examples, as Sage 10.10 shows them.  MathJax()(x) is latex(x) in <html>\[...\]</html>, after the \Bold macro
# (when the LaTeX uses \Bold; \mathbb with blackboard bold) and the extra macros; a string is \verb pieces.
from sage.misc.html import MathJax
from sage.misc.latex import latex_extra_preamble, latex_examples
mj = MathJax()
var('z x y')
for v in [z^12, sqrt(z^2 + 1/2), 'a string', QQ, ZZ['x'], matrix(QQ, 2, 3, [[2, 4, 6], [-1, -1, -1]]), 1/2, 3, [QQ, ZZ],
          latex(z^2), 'ab  cd', ' x ', 'a|b', 'a"b|c', '']:
    print(repr(mj(v)))
print(type(mj(z)).__name__, repr(mj.eval(z^2)), repr(mj([1, z], combine_all=True)))
latex.blackboard_bold(True)
print(repr(mj(QQ)))
latex.blackboard_bold(False)
latex.add_macro(r"\newcommand{\sqrt}[1]{(#1)^\frac{1}{2}}")
print(repr(latex.extra_macros()))
print(repr(mj(sqrt(x + y))), repr(mj(QQ)))
latex.extra_macros('')
latex.extra_preamble('')
print(latex_extra_preamble())
latex.add_macro("\\newcommand{\\foo}{bar}")
print(latex_extra_preamble())
latex.extra_macros('')
latex.add_to_preamble('\\usepackage{geometry}')
latex.add_to_preamble('\\geometry{letterpaper,total={8in,10in}}')
print(repr(latex.extra_preamble()))
print(latex_extra_preamble())
latex.extra_preamble('')
latex.blackboard_bold(True)
print(latex_extra_preamble().splitlines()[-1])
latex.blackboard_bold(False)
print(sorted(n for n in dir(latex_examples) if not n.startswith('_')))
# (the examples' help text and LaTeX are Sagebrush's own, not Sage's: what both share is which package each one
# needs, the add_to_preamble line naming it, and the kind of LaTeX; latex-058 of the tutorial corpus is a design
# divergence for the text itself)
pkgs = {'diagram': 'cmtip]{xy}', 'graph': '{tkz-graph}', 'pstricks': '{pstricks}', 'knot': 'knot,poly,curve]{xypic}'}
envs = {'diagram': '\\xymatrix', 'graph': '\\begin{tikzpicture}', 'pstricks': '\\begin{pspicture}', 'knot': '\\xygraph'}
for n in ['diagram', 'graph', 'pstricks', 'knot']:
    o = getattr(latex_examples, n)()
    print(n, 'latex.add_to_preamble(' in repr(o), pkgs[n] in repr(o), envs[n] in str(latex(o)))
# (HTML: '<' is escaped as &lt; everywhere, macros included; the standard macros the LaTeX uses, and those they and
# the extra macros use, come before \Bold and the extra macros; the four modes and combine_all; a str subclass with
# _latex_; MathJaxExpr joins with +; the \verb delimiter is the first of | " ' ` that the whole string lacks)
from sage.misc.html import MathJaxExpr
from sage.misc.latex import LatexExamples
for v in ['<', 'a<b&c>d', LatexExpr('a < b'), Zmod(6), GF(7), QQbar, 'a |', 'a|"\'']:
    print(repr(mj(v)))
latex.add_macro(r"\newcommand{\lt}{<}")
print(repr(mj(1)))
latex.extra_macros('')
latex.add_macro(r"\newcommand{\foo}{\Bold{X}}")
print(repr(mj(1)), repr(mj(ZZ)))
latex.extra_macros('')
latex.add_macro(r"\newcommand{\foo}{\QQ}")
print(repr(mj(1)))
latex.extra_macros('')
for m in ['display', 'inline', 'display_left', 'plain']:
    print(m, repr(mj.eval(3, mode=m)), repr(mj.eval(QQ, mode=m)))
print(repr(mj.eval(3, None, None, 'plain')), repr(mj.eval('<', mode='plain')))
try:
    mj.eval(3, mode='bad')
except ValueError as e:
    print('ValueError', e)
print(repr(mj((1, 2), combine_all=True)), repr(mj([1, 2], combine_all=True)), repr(mj(('a b', LatexExpr('c'), 2), combine_all=True)))
class _S(str):
    def _latex_(self):
        return 'X'
print(repr(mj(_S('a'))))
print(repr(MathJaxExpr('a') + MathJaxExpr('b')), repr(MathJaxExpr('a') + 'b'), repr('a' + MathJaxExpr('b')), str(MathJaxExpr(5)))
print(type(LatexExamples.graph()).__name__, isinstance(latex_examples.graph(), latex_examples.graph), type(latex_examples.diagram()).__name__)
for v in ['a\nb', 'a\nb\nc', 'a\n', '\na', 'a\n\nb', ['a'], ['a b'], [1, 'a'], ('a', 'b|'), {'a': 1}, ['a<b'], ['a\nb'], latex('a'), LatexExpr(r'x+\text{\texttt{a b}}')]:
    print(repr(mj(v)))
s = LatexExpr(r'\alpha') + LatexExpr('x')
print(type(s).__name__, repr(s), repr(mj(s)))
for a, b in [('a', 'b'), ('a ', 'b'), (' ', 'a'), ('a', ' b'), ('', 'a'), ('a', ''), ('a\n', 'b'), ('a', '\tb')]:
    print(repr(LatexExpr(a) + LatexExpr(b)), repr(LatexExpr(a) + b), repr(a + LatexExpr(b)), type(a + LatexExpr(b)).__name__)
print(repr(LatexExpr('a') + 1), repr(1 + LatexExpr('a')), repr(LatexExpr('a') + QQ), type(LatexExpr('a') * 2).__name__, type(LatexExpr('a').upper()).__name__)
