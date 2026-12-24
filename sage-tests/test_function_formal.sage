# function(name) is a function of its own whatever its name (#11072), and latex_name is its LaTeX (#10028), as
# Sage 10.10. (Left out: what Sage hands to Maxima by name, where function('sin') is sin again.)
S = dict(sin=sin, cos=cos, exp=exp, log=log, gamma=gamma, floor=floor, abs=abs, sqrt=sqrt, factorial=factorial, zeta=zeta, erf=erf,
         arctanh=arctanh, psi=psi)
y, t1 = var('y, z')
def show(label, f):
    try:
        print(label, '|', f())
    except Exception as e:
        print(label, '| ERR', type(e).__name__, str(e))
x0 = x
for n in S:
    f = function(n)
    for a in [0, 1, -1, 1/2, 2.0, pi, x0]:
        show('%s %s' % (n, a), lambda: f(a))
    show(n + ' built-in', lambda: S[n](1))
    show(n + ' two arguments', lambda: f(x0, y))
    show(n + ' equal to the built-in', lambda: f == S[n])
    show(n + ' its operator', lambda: f(x0).operator() == f)
    show(n + ' name', lambda: (f.name(), str(f)))
    show(n + ' derivative', lambda: (f(x0).diff(x0), f(x0^2).diff(x0), f(x0).diff(x0, 2)))
    show(n + ' latex', lambda: latex(f(x0)))
f = function('sin'); sin = S['sin']
show('at 0', lambda: (f(x0).subs(x=0), f(0) + 1, sin(f(0)), f(sin(0))))
show('not the same term', lambda: (len((f(x0) - sin(x0)).operands()), hash(f(x0)) == hash(sin(x0))))
show('same term', lambda: f(x0) - function('sin')(x0))
show('substituted', lambda: (f(x0).subs({f(x0): 3}), f(x0).subs({sin(x0): 3}), sin(x0).subs({f(x0): 3})))
show('keyword', lambda: f(x0, foo=1))
show('nargs', lambda: function('g', nargs=1)(x0, y))
show('nargs right', lambda: function('g', nargs=2)(x0, y))
show('not a string', lambda: function(3))
# latex_name
F = function('F', latex_name=r'\Phi')
for label, e in [('call', lambda: F(x0)), ('two', lambda: F(x0, y)), ('power', lambda: F(x0)^2 + 1), ('half', lambda: F(x0)/2),
                 ('relation', lambda: F(x0) == 0), ('list', lambda: [F(x0), F(y)]), ('matrix', lambda: matrix([[F(x0)]])), ('function', lambda: F),
                 ('operator', lambda: F(x0).operator()), ('no arguments', lambda: F()),
                 ('d1', lambda: F(x0).diff(x0)), ('d2', lambda: F(x0).diff(x0, 2)), ('d3', lambda: F(x0, y).diff(x0, 2, y)),
                 ('d5', lambda: F(x0, y).diff(x0, 2, y, 3)), ('at a point', lambda: F(x0).diff(x0).subs(x=2)), ('chain', lambda: F(x0^2).diff(x0)),
                 ('two chain', lambda: F(x0, 2*y).diff(x0, y)), ('product', lambda: F(x0)*F(x0).diff(x0)), ('quotient', lambda: 1/F(x0).diff(x0))]:
    show('latex ' + label, lambda: latex(e()))
show('printed', lambda: (F(x0), F(x0).diff(x0), F, F.name()))
G = function('F')
show('another function', lambda: (G == F, G(x0) == F(x0), len((G(x0) - F(x0)).operands()), latex(G(x0)), latex(F(x0))))
show('sin renamed', lambda: latex(function('sin', latex_name='S')(x0) + sin(x0)))
show('several', lambda: latex([g(x0) for g in function('a b', latex_name='P')]))
show('empty', lambda: latex(function('h', latex_name='')(x0)))
show('not a string', lambda: function('h', latex_name=2.0r))
for n in ['alpha', 'Phi', 'varphi', 'foo', 'f1', 'f_1', 'foo_bar', 'a1b', 'foo12', 'ab_cd3', 'f_ab_c', '_f', 'f_', 'a_b_1', 'hbar']:
    show(n, lambda: latex(function(n)(y)))
    show(n + "'", lambda: latex(function(n)(y).diff(y)))
