# arctanh and arccosh: complex and nested arguments, sums, tiny and huge exp() arguments, irrational arguments
# keep the evaluator they had, as Sage 10.10 (Codex's review of #9978)
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
show("arctanh(I)", lambda: arctanh(I).n())
show("arccosh(I)", lambda: arccosh(I).n())
show("tanh(arctanh(2))", lambda: tanh(arctanh(2)).n())
show("cosh(arccosh(-2))", lambda: cosh(arccosh(-2)).n())
show("arccosh(2)+erf(1)", lambda: (arccosh(2)+erf(1)).n())
show("arctanh(2)+arcsin(2)", lambda: (arctanh(2)+arcsin(2)).n())
show("tiny", lambda: (arctanh(exp(-50000))*exp(50000)).n(100))
show("arccosh(exp(10^6))", lambda: arccosh(exp(1000000)).n())
show("arctanh(exp(-10^6))", lambda: arctanh(exp(-1000000)).n())
show("arctanh(2)", lambda: arctanh(2).n())
show("arctanh(1+2^-53)", lambda: arctanh(1 + 2^-53).n())
show("arccosh(-2^1024)", lambda: arccosh(-2^1024).n())
show("-3*arctanh(-3)", lambda: (-3*arctanh(-3)).n())
show("arctanh(oo)", lambda: arctanh(oo).n())
show("arccosh(-2) 100", lambda: arccosh(-2).n(100))
show("arctanh(sqrt(2)) 100", lambda: arctanh(sqrt(2)).n(100))
show("arccosh(-sqrt(2)) 100", lambda: arccosh(-sqrt(2)).n(100))
