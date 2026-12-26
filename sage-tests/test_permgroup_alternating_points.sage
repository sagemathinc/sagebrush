# the alternating group on given points
def row(text, f):
    try:
        r = repr(f())
    except Exception as x:
        r = "!" + type(x).__name__
    print(str(text) + " -> " + r)

for D in [['a','b','c','d'], [2,3,5], [2,3,5,7,11,13], [2,3], [7], [], (2,3,5), range(4), [4,3,2,1]]:
    row("A on %s" % (D,), lambda: (AlternatingGroup(D), AlternatingGroup(D).order(), AlternatingGroup(D).gens(), AlternatingGroup(D).an_element()))
row("A on 1..4", lambda: AlternatingGroup([1,2,3,4]) is AlternatingGroup(4))
row("A on 2,3,5,7", lambda: AlternatingGroup([2,3,5,7]).conjugacy_classes_representatives())
row("A on a set", lambda: AlternatingGroup({2,3,5}))
row("A on a text", lambda: AlternatingGroup('abc'))
