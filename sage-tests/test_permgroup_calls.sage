# A permutation called with a point, a list, a tuple or a text; points that
# are numbers of other rings.
from collections import namedtuple

def row(text, f):
    try:
        r = repr(f())
    except Exception as x:
        r = "!" + type(x).__name__
    print(str(text) + " -> " + r)

class L(list): pass
class S(str): pass
N = namedtuple("N", "a b c")
S3 = SymmetricGroup(3)
elements = [("(1,2,3)", S3('(1,2,3)')), ("(1,2)", S3('(1,2)')), ("letters", PermutationGroup([('a','b','c')]).gen(0)),
            ("(0,2)", PermutationGroup([(0,2)]).gen(0)), ("on 3,1,2", PermutationGroup([(3,1)], domain=[3,1,2]).gen(0)),
            ("no group", PermutationGroupElement([2,3,1])), ("degree 5", PermutationGroup([(1,3)], domain=[1..5]).gen(0))]
y = polygen(ZZ, 'y')
arguments = [("[5,6,7]", [5,6,7]), ("(5,6,7)", (5,6,7)), ("'abc'", 'abc'), ("'abcd'", 'abcd'), ("[5,6]", [5,6]), ("'ab'", 'ab'), ("[5,6,7,8]", [5,6,7,8]),
             ("[]", []), ("()", ()), ("''", ''), ("'a'", 'a'), ("'1'", '1'), ("[5..9]", [5..9]), ("'abcde'", 'abcde'), ("a list class", L([5,6,7])), ("a str class", S('abc')), ("a named tuple", N(5,6,7)),
             ("1", 1), ("0", 0), ("4", 4), ("-1", -1), ("10^30", 10^30), ("True", True), ("1.0", 1.0), ("2.0", 2.0), ("1.5", 1.5), ("float(1)", float(1)), ("QQ(1)", QQ(1)), ("1/2", 1/2),
             ("GF(5)(1)", GF(5)(1)), ("GF(5)(4)", GF(5)(4)), ("GF(7)(6)", GF(7)(6)), ("SR(1)", SR(1)), ("CC(1)", CC(1)), ("complex(1)", complex(1)), ("RDF(1)", RDF(1)), ("CDF(1)", CDF(1)),
             ("ZZ[y](1)", y - y + 1), ("Q(i)(1)", QuadraticField(-1)(1)), ("Zp(5)(1)", Zp(5)(1)), ("None", None), ("x", x), ("pi", pi), ("range(3)", range(3)), ("a set", {1,2,3}),
             ("a dictionary", {0:5,1:6,2:7}), ("a vector", vector([5,6,7])), ("a sequence", Sequence([5,6,7])), ("a Permutation", Permutation([3,2,1])), ("a Partition", Partition([3,2,1])),
             ("a matrix", matrix([[1,2],[3,4],[5,6]])), ("a word", Word('abc')), ("bytes", b'abc')]
for name, g in elements:
    for text, a in arguments:
        row("%s at %s" % (name, text), lambda: g(a))
g = elements[0][1]
row("types", lambda: [type(g(a)).__name__ for a in ([5,6,7], (5,6,7), 'abc', L([5,6,7]), S('abc'), N(5,6,7))])
for n in (0, 1):
    e = SymmetricGroup(n).identity()
    row("the identity of S%d" % n, lambda: (e([]) if n == 0 else e([7]), e('q'), e(1), e([7,8])))

# points as arguments
S5 = SymmetricGroup(5)
for a in [1.0, QQ(2), GF(7)(3), GF(3)(2), float(2), SR(2), CC(2), y - y + 4, 9, 0, 2.5, '1', [1]]:
    row("orbit of %r" % (a,), lambda: S5.orbit(a))
    row("stabilizer of %r" % (a,), lambda: S5.stabilizer(a).order())

# elements of groups on 1.0, 2.0, ... in other groups (last: Sage keeps
# such a domain, and prints its points for later groups on 1, 2, 3, 4)
for R in (float, CC):
    G = PermutationGroup([(1,2,3,4),(1,2)], domain=[R(i) for i in [1..4]])
    row("in S4", lambda: (G.gen(0) in SymmetricGroup(4), SymmetricGroup(4)((1,2)) in G, G.is_subgroup(SymmetricGroup(4)), G == PermutationGroup([(1,2,3,4),(1,2)]), G.gen(0) == PermutationGroup([(1,2)]).gen(0)))
