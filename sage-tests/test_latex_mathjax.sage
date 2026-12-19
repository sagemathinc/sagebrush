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
