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
