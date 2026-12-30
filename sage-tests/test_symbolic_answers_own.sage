# Symbolic answers that differ from Sage 10.10 on purpose; see test_symbolic_answers_own.deviations.md.
var('x y z a b k n t')

def T(name, f, *assumed):
    forget()
    try:
        for r in assumed:
            assume(*r) if isinstance(r, tuple) else assume(r)
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)
    forget()


# the sum of 1/k^s diverges for every real s <= 1 (Sage leaves these sums as they are)
T('assume(x==2) ;; sum(k^x,k,1,oo)', lambda: sum(k^x,k,1,oo), x==2)
T('assume(x<1) ;; sum(1/k^x,k,1,oo)', lambda: sum(1/k^x,k,1,oo), x<1)
T('assume(x>1) ;; sum(1/k^x,k,1,oo)', lambda: sum(1/k^x,k,1,oo), x>1)

# (x + y)^2 is x^2 + 2*x*y + y^2 (Sage: 0, 0 and 1: the terms as they are written)
T('((x+y)^2).coefficient(x)', lambda: ((x+y)^2).coefficient(x))
T('((x+1)^2).coefficient(x)', lambda: ((x+1)^2).coefficient(x))
T('((x+1)*(x+2)).coefficient(x)', lambda: ((x+1)*(x+2)).coefficient(x))
T('((x+1)^2).coefficients(x)', lambda: ((x+1)^2).coefficients(x))

# log(1/4)/log(2) = -2 (Sage: False)
T('(log(1/4)/log(2)).is_integer()', lambda: (log(1/4)/log(2)).is_integer())

# on a branch cut the compiled function gives the value of the function itself (Sage 10.10 gives two different ones)
T('fast_callable(arctanh(x),vars=[x],domain=CC)(2) == arctanh(CC(2))', lambda: fast_callable(arctanh(x),vars=[x],domain=CC)(2) == arctanh(CC(2)))
T('[fast_callable(f(x),vars=[x],domain=CC)(c) == f(CC(c)) for f in (arcsin,arccos,arctan,arcsinh,arccosh,arctanh,log,sqrt) for c in (2,-2,2*I,-2*I,1/2)]', lambda: [fast_callable(f(x),vars=[x],domain=CC)(c) == f(CC(c)) for f in (arcsin,arccos,arctan,arcsinh,arccosh,arctanh,log,sqrt) for c in (2,-2,2*I,-2*I,1/2)])
T('[fast_callable(f(x),vars=[x],domain=CDF)(c) == f(CDF(c)) for f in (arcsin,arccos,arctan,arcsinh,arccosh,arctanh,log,sqrt) for c in (2,-2,2*I,-2*I,1/2)]', lambda: [fast_callable(f(x),vars=[x],domain=CDF)(c) == f(CDF(c)) for f in (arcsin,arccos,arctan,arcsinh,arccosh,arctanh,log,sqrt) for c in (2,-2,2*I,-2*I,1/2)])
T('fast_callable(arctanh(x),vars=[x],domain=CC)(2)', lambda: fast_callable(arctanh(x),vars=[x],domain=CC)(2))

# nothing is known of a variable that may be complex: x^2 >= 0 fails at x = I (Sage: True)
T('bool(x^2>=0)', lambda: bool(x^2>=0))
T('bool(exp(x)>0)', lambda: bool(exp(x)>0))

# whether pi + e is rational isn't known: the solution stays (Sage: [])
T("assume(x,'rational') ;; list(solve(x==pi+e,x))", lambda: list(solve(x==pi+e,x)), (x,'rational'))

# the solutions keep their multiplicity in a factor; x == 0 is one of abs(x)*(x - 1)
T('list(solve(abs(x)*(x-1)==0,x))', lambda: list(solve(abs(x)*(x-1)==0,x)))
