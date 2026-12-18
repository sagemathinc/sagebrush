# Calling a registered symbolic function with the wrong number of arguments or an unknown
# keyword, as Sage 10.10 (backlog #18360): a TypeError with Sage's message, never a silent
# answer (exp(1, 2) was exp(1, 2), sin(1, foo=True) was sin(1)). hold, coerce and
# dont_call_method_on_arg are Sage's own keywords (coerce=False rows are left out: Sage
# itself raises for some functions there). floor and ceil take any keyword, as Sage's
# Function_floor and Function_ceil do, and report a wrong count in their own words. (ln is left out:
# Sagebrush's ln is log(v, b=None, base=None) in the recorded Core API, Sage's the one-argument
# symbolic log; changing it is a separate, reviewed signature change.)
names = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'asin', 'arccos', 'arctan', 'atan', 'arccot', 'arcsec',
         'arccsc', 'arctan2', 'atan2', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch', 'arcsinh', 'arccosh', 'arctanh',
         'exp', 'floor', 'ceil', 'sgn', 'sign', 'heaviside', 'arg']
var('x')
for n in names:
    f = eval(n)
    k = 2 if n in ('arctan2', 'atan2') else 1
    rows = [('none', (), {}), ('one more', (x,) * (k + 1), {}), ('one more, numbers', (1.5,) * (k + 1), {}),
            ('one less', (x,) * (k - 1), {}), ('foo', (x,) * k, {'foo': True}), ('foo, numbers', (2,) * k, {'foo': 1}),
            ('dont_call_method_on_arg', (x,) * k, {'dont_call_method_on_arg': True}), ('hold', (x,) * k, {'hold': True})]
    for label, a, kw in rows:
        if label == 'one less' and k == 1:
            continue
        try:
            print(n, label, '|', f(*a, **kw))
        except Exception as ex:
            print(n, label, '| ERR', type(ex).__name__, str(ex))
# floor and ceil bind their argument as Sage's Function_floor.__call__(self, x, **kwds), also through
# floor(x).operator() (Codex r1 on #18806: the operator took the generic check; floor(x=3/2) and
# floor(3, x=2) were wrong)
for name, f in [('floor op foo', lambda: floor(x).operator()(x, foo=True)), ('ceil op foo', lambda: ceil(x).operator()(x, foo=True)),
                ('floor op two', lambda: floor(x).operator()(x, x)), ('floor op none', lambda: floor(x).operator()()),
                ('floor op x=3/2', lambda: floor(x).operator()(x=3/2)), ('floor op 3, x=2', lambda: floor(x).operator()(3, x=2)),
                ('floor op 1.5', lambda: floor(x).operator()(1.5)), ('floor op 1, self=2', lambda: floor(x).operator()(1, self=2)),
                ('floor x=3/2', lambda: floor(x=3/2)), ('ceil x=3/2', lambda: ceil(x=3/2)), ('floor 3, x=2', lambda: floor(3, x=2)),
                ('ceil 1, self=3', lambda: ceil(1, self=3)), ('floor self=3', lambda: floor(self=3)), ('floor x=1, self=2', lambda: floor(x=1, self=2)),
                ('floor 1, 2, x=3', lambda: floor(1, 2, x=3)), ('floor x=x', lambda: floor(x=x)), ('floor x=1, foo=2', lambda: floor(x=1, foo=2)),
                ('floor 1, 2, self=3', lambda: floor(1, 2, self=3)),
                # function() of a registered name with another count is a new function of that name (last: function()
                # rebinds the name in __main__, in Sage and here)
                ('function exp (x, x)', lambda: function('exp')(x, x)), ('function exp nargs=2', lambda: function('exp', nargs=2)(x, x)),
                ('function exp foo', lambda: function('exp')(x, foo=1))]:
    try:
        print(name, '|', f())
    except Exception as ex:
        print(name, '| ERR', type(ex).__name__, str(ex))
# function() of a registered name compares equal to the expression's operator, so filtering terms by
# operator keeps them (Codex r2 on #18806: a wrapper had made psi(x)'s term drop out)
for name, f in [('collect psi', lambda: (lambda g: sum(t for t in (g(x) + 1).operands() if t.operator() == g))(function('psi'))),
                ('collect gamma', lambda: (lambda g: sum(t for t in (g(x) + 1).operands() if t.operator() == g))(function('gamma'))),
                ('collect exp (x, x)', lambda: (lambda g: sum(t for t in (g(x, x) + 1).operands() if t.operator() == g))(function('exp'))),
                ('collect sin', lambda: (lambda g: sum(t for t in (g(x) + 1).operands() if t.operator() == g))(function('sin'))),
                ('exp operator == function', lambda: (lambda g: (g(x).operator() == g, g == g(x).operator()))(function('exp'))),
                ('sin operator == function', lambda: (lambda g: (g(x).operator() == g, g == g(x).operator()))(function('sin'))),
                ('function psi', lambda: function('psi')(x))]:
    try:
        print(name, '|', f())
    except Exception as ex:
        print(name, '| ERR', type(ex).__name__, str(ex))
