# Sage 10.10 sweep rows and neighbours. Preserve repr, including line breaks.
def check(label, f):
    try:
        print(label, repr(f()))
    except Exception as err:
        print(label, type(err).__name__, str(err))

check("Z05", lambda: ZZ(-275).digits(3))
check("Z09", lambda: ZZ(-45).bits())
check("Z45", lambda: sum(d*10^i for i,d in enumerate(ZZ(-742).digits())))
check("Z46", lambda: ZZ(-100).digits())
check("digits", lambda: [ZZ(n).digits(b) for n in [-20,0,31] for b in [2,10,16]])
check("bits", lambda: [ZZ(n).bits() for n in [-8,0,1,18]])
check("padding", lambda: ZZ(-23).digits(10, padto=5))
check("symbols", lambda: (ZZ(-23).digits(10, digits="0123456789"), ZZ(-5).digits(2, digits="abc")))
check("list alphabet", lambda: ZZ(-12).digits(10, digits=list(range(12))))
check("bad base", lambda: ZZ(-5).digits(1))
check("Z17", lambda: ZZ(-864).odd_part())
check("odd", lambda: [ZZ(n).odd_part() for n in [-3,0,1,12,7*2^120]])
check("Z37", lambda: (48/175).prime_to_S_part([2,5]))
check("remove", lambda: [QQ(q).prime_to_S_part([2,7]) for q in [0,-60/49,7/16,1/5]])
check("Z38", lambda: (10/27).additive_order())
check("orders", lambda: [QQ(q).additive_order() for q in [0,1,-2/3]])
check("Z42", lambda: (10/3).mod_ui(7))
check("mod", lambda: [QQ(q).mod_ui(5) for q in [-12,3/2,0,-2/3]])
check("nonunit", lambda: (1/10).mod_ui(4))
check("unsigned", lambda: (4/5).mod_ui(-7))
check("N42", lambda: (987/610).continued_fraction().value())
check("cf", lambda: [(QQ(q).continued_fraction(),QQ(q).continued_fraction().value()) for q in [-7/3,0,5,1/7]])

check("R05", lambda: RR(-14/5).frac())
check("frac", lambda: [RR(q).frac() for q in [-3,0,3/4,11/4]])
check("R17", lambda: RR(pi).nearby_rational(max_denominator=100))
check("bounded", lambda: [RR(x).nearby_rational(max_denominator=10) for x in [-pi,1/2,0,sqrt(2)]])
check("ties", lambda: [RR(x).nearby_rational(max_denominator=1) for x in [-3/2,-1/2,1/2,3/2]])
check("error", lambda: RR(pi).nearby_rational(max_error=0.001))
check("endpoint", lambda: RR(1.1).nearby_rational(max_error=1/10))
check("zero error", lambda: RR(1/3).nearby_rational(max_error=0))
check("no bound", lambda: RR(pi).nearby_rational())
check("R25", lambda: RealField(40)(11/2).str(base=2))
check("binary", lambda: [RealField(10)(x).str(base=2) for x in [-1,0,1/2,1/32,1/64,32,64,1/3]])
check("round", lambda: [RealField(8,rnd=r)(31/16).str(2,digits=4) for r in ['RNDN','RNDZ','RNDU','RNDD']])
check("scientific", lambda: RR(-3/2).str(2,5,no_sci=False))
check("short binary", lambda: [RealField(10)(x).str(2,skip_zeroes=True) for x in [-3/2,0,64,1/64,32]])
check("R41", lambda: CC(0,-1).multiplicative_order())
check("complex", lambda: [CC(x).multiplicative_order() for x in [1,-1,I,0,2+I]])
check("unknown", lambda: CC(0.6,0.8).multiplicative_order())

P.<s> = ZZ[]
check("P23", lambda: (4*s^3+8*s).primitive_part())
Q.<y> = QQ[]
check("rational polynomial", lambda: y.primitive_part())
F.<a> = GF(8)
check("F23", lambda: (a+1).vector())
G.<b> = GF(9)
check("other field", lambda: b.vector())

A = matrix(ZZ,[[2,4,-2],[1,2,-1],[3,0,3]])
check("M03", lambda: A.kernel().basis())
check("M04", lambda: A.right_kernel().basis())
check("empty basis", lambda: matrix(ZZ,[[1]]).kernel().basis())
check("two vectors", lambda: matrix(QQ,[[1,2,3]]).right_kernel().basis())
check("M15", lambda: matrix(ZZ,[[4,1],[2,3]]).adjugate())
check("singular", lambda: matrix(QQ,[[1/2,1],[1,2]]).adjugate())
check("adjugates", lambda: [matrix(ZZ,k,k).adjugate() for k in [0,1,2]])
check("adjugate3", lambda: A.adjugate())
check("rectangular", lambda: matrix(ZZ,2,3).adjugate())
check("M23", lambda: matrix(QQ,[[1/2,1,0],[0,1/3,1],[2,0,-1]]).denominator())
check("denominators", lambda: [M.denominator() for M in [matrix(QQ,0,3),matrix(ZZ,[[1,2]]),matrix(QQ,[[1/4,1/6]])]])
check("M31", lambda: matrix(GF(7),[[2,3,1],[4,1,0],[1,2,3]]).eigenvalues())
check("quadratics", lambda: [matrix(GF(p),[[0,-1],[1,0]]).eigenvalues() for p in [3,7]])
# Use fresh matrices, since Sage caches eigenvalues.
rows = [[0,-1,0],[1,0,0],[0,0,4]]
check("mixed", lambda: matrix(GF(7),rows).eigenvalues())
check("ground field", lambda: matrix(GF(7),rows).eigenvalues(extend=False))
check("repeated", lambda: matrix(GF(7),[[0,-1,0,0],[1,0,0,0],[0,0,0,-1],[0,0,1,0]]).eigenvalues())
B = matrix(RDF,[[4,1],[1,3]])
check("M41", lambda: B.charpoly())
check("M43", lambda: B.is_positive_definite())
check("M44", lambda: B.cholesky())
check("unit coefficient", lambda: matrix(RDF,[[1,0],[0,0]]).charpoly())
check("positive", lambda: matrix(RDF,[[9,-3],[-3,5]]).cholesky())
check("monic", lambda: [matrix(RDF,k,k).charpoly() for k in [0,1,2]])
for C in [matrix(RDF,[[1,2],[0,1]]),matrix(RDF,[[1,2],[2,1]]),matrix(RDF,2,3),matrix(RDF,0,0)]:
    check("definite", lambda: C.is_positive_definite())
    check("factor", lambda: C.cholesky())

check("bad curve algorithm", lambda: EllipticCurve(GF(5),[1,1]).cardinality(algorithm="bogus"))
E = EllipticCurve(GF(17),[2,2])
check("E42", lambda: E.cardinality(extension_degree=2))
check("extensions", lambda: [E.order(extension_degree=k) for k in [1,3,4,1]])
check("another curve", lambda: EllipticCurve(GF(5),[1,1]).cardinality(extension_degree=3))
R.<t> = PowerSeriesRing(QQ,default_prec=8)
check("T08", lambda: (t+O(t^8)).sin())
check("T09", lambda: (t+O(t^8)).cos())
for f in [2*t^2+O(t^7),t+t^2+O(t^6),O(t^4),1+t]:
    check("sin", lambda: f.sin())
    check("cos", lambda: f.cos())
check("zero", lambda: R(0).sin())
check("precision", lambda: (t.sin(5), (t+O(t^4)).cos(prec=3), (t^2).cos()))
U.<u> = PowerSeriesRing(ZZ,default_prec=6)
check("promote", lambda: (u.sin(),u.cos()))
V.<v> = PowerSeriesRing(GF(5))
check("characteristic", lambda: (v^2+O(v^7)).sin())
check("nonunit factorial", lambda: (v+O(v^5)).sin())
S.<z> = LaurentSeriesRing(QQ,default_prec=7)
check("T33", lambda: (z^-3+4/z+z).residue())
check("residues", lambda: ((z^-2+z).residue(),(-2/z+O(z^2)).residue()))
check("unknown coefficient", lambda: O(z^-1).residue())

# Alphabet lookup depends on zero, radix, and whether the alphabet is empty.
check("zero symbols", lambda: (ZZ(0).digits(2,[1]), ZZ(0).digits(2,"a",padto=3)))
check("empty binary", lambda: (ZZ(-5).digits(2,[],padto=4), ZZ(5).digits(2,"")))
check("empty zero", lambda: ZZ(0).digits(2,[]))
check("empty ternary", lambda: ZZ(-5).digits(3,[]))
check("short binary", lambda: ZZ(-5).digits(2,[7]))
check("alphabet padding", lambda: [ZZ(-5).digits(b,"abcd",padto=4) for b in [2,3]])
check("bad factor", lambda: QQ(4/3).prime_to_S_part([1]))
check("string factor", lambda: QQ(4/3).prime_to_S_part(["2"]))
check("string modulus", lambda: QQ(3/7).mod_ui("5"))
check("largest modulus", lambda: QQ(1).mod_ui(2^31-1))
check("modulus overflow", lambda: QQ(1).mod_ui(2^31))
check("long overflow", lambda: QQ(1).mod_ui(2^63))
check("two bounds", lambda: RR(1).nearby_rational(max_error=1/10,max_denominator=10))
for rnd in ["RNDN","RNDZ","RNDU","RNDD"]:
    check(rnd, lambda: [RealField(53,rnd=rnd)(q).nearby_rational(max_error=1/10) for q in [-11/10,11/10,-9/10,9/10]])
check("special binary", lambda: [RR(q).str(2,skip_zeroes=True) for q in ["NaN","+infinity","-infinity"]])
check("complex precision", lambda: ComplexField(100)(0,-1).multiplicative_order())

check("binary pair", lambda: matrix(GF(2),[[0,1],[1,1]]).eigenvalues())
check("large field pair", lambda: matrix(GF(257),[[0,-3],[1,6]]).eigenvalues(algorithm="sage"))
check("large field shift", lambda: matrix(GF(257),[[0,-10],[1,8]]).eigenvalues())
check("binary cubic", lambda: matrix(GF(2),[[0,0,1],[1,0,1],[0,1,0]]).eigenvalues())
check("ternary cubic", lambda: matrix(GF(3),[[0,0,-1],[1,0,1],[0,1,0]]).eigenvalues())
check("bad eigen algorithm", lambda: matrix(GF(2),[[0,1],[1,1]]).eigenvalues(algorithm="bogus"))
check("real degree", lambda: EllipticCurve(GF(5),[1,1]).cardinality(extension_degree=2.0))
check("integer degree", lambda: EllipticCurve(GF(5),[1,1]).cardinality(extension_degree=QQ(2)))
for delta in [1e-12,1.00000000000001e-12,2e-12]:
    check("near symmetric", lambda: matrix(RDF,[[1,0],[delta,1]]).is_positive_definite())
    check("near factor", lambda: matrix(RDF,[[1,0],[delta,1]]).cholesky().list())
check("immutable factor", lambda: matrix(RDF,[[4,2],[2,5]]).cholesky().is_immutable())
check("small coefficient", lambda: [matrix(RDF,[[q,0],[0,1]]).charpoly().list() for q in [1/10^16,2/10^16]])
check("symbolic denominators", lambda: [matrix(SR,[[q,2],[3,4]]).denominator() for q in [1,1/6]])
K = matrix(ZZ,[[1,2],[2,4]]).kernel()
check("generators", lambda: (K.gens(),matrix(QQ,[[1]]).kernel().gens()))
check("immutable basis", lambda: (K.basis().is_immutable(),K.basis().is_mutable(),K.basis()[0].is_immutable()))
check("basis slice", lambda: (K.gens()[0][:],K.gens()[0][:].is_immutable()))
check("append basis", lambda: K.basis().append(K.basis()[0]))
def change_vector():
    K.gens()[0][0] = ZZ(5)
check("change vector", change_vector)

D = ZZ["a"]
w = PowerSeriesRing(D,"w",default_prec=7).gen()
check("polynomial sine", lambda: (w.sin(),w.sin().parent().base_ring()))
check("polynomial cosine", lambda: (w.cos(),w.cos().parent().base_ring()))
check("polynomial coefficient", lambda: (w*D.gen()).sin(5))
check("fractional sin", lambda: t.sin(3/2))
check("fractional cos", lambda: t.cos(prec=5/2))
check("integral rational", lambda: t.cos(QQ(4)))
check("Laurent sine", lambda: z.sin())
check("Laurent cosine", lambda: z.cos())
check("power residue", lambda: t.residue())
check("real precision", lambda: t.sin(3.0))
check("clamped precision", lambda: (t+O(t^2)).cos(5/2))
check("small trace", lambda: matrix(RDF,[[1/10^16,0],[0,2/3]]).charpoly().list())
check("symbolic parent", lambda: matrix(SR,[[var("q")/2,1/3]]).denominator().parent())
H = matrix(GF(2),[[1,2],[2,4]]).kernel()
check("finite generators", lambda: (H.gens(),H.gens()[0].is_immutable(),H.basis().is_mutable()))
check("rational factor", lambda: QQ(4/3).prime_to_S_part([QQ(2)]))

# Sagebrush-only refusals. Use a small heap figure so a missed guard
# would still allocate only a few symbols. Sage's zero modulus emits a
# native diagnostic as well as the RuntimeError, so check it here too.
try:
    import _capacity
except ImportError:
    pass
else:
    def refusal(f, exc):
        try:
            f()
        except exc as err:
            return err
        raise AssertionError("expected refusal")
    assert str(refusal(lambda: QQ(3/7).mod_ui(0), RuntimeError)) == "Aborted"
    L = GF(4,"c")
    N = matrix(L,[[0,L.gen()],[1,1]])
    assert N.eigenvalues(extend=False) == []
    refusal(lambda: N.eigenvalues(), NotImplementedError)
    heap = _capacity.heap_figure
    try:
        _capacity.heap_figure = lambda: int(1600)
        assert len(ZZ(1).digits(2,padto=10)) == int(10)
        assert refusal(lambda: ZZ(1).digits(2,padto=11), MemoryError).allowance_for == "one list"
        assert RR(1).str(2,digits=100)
        assert refusal(lambda: RR(1).str(2,digits=101), MemoryError).allowance_for == "one string"
    finally:
        _capacity.heap_figure = heap

def clear_kernel_basis():
    basis = matrix(QQ,[[1,0]]).right_kernel().basis()
    basis.clear()
    return len(basis), basis.is_immutable()
check("kernel clear", clear_kernel_basis)
def replace_basis_vector():
    basis = matrix(ZZ,[[1,0]]).right_kernel().basis()
    basis[0] = basis[0]
check("kernel replace", replace_basis_vector)

# Copying a vector, a basis and a pickle exercise separate constructors.
import copy, pickle
for base in [ZZ, QQ, GF(5), GF(9,"a")]:
    basis = matrix(base,[[1,2],[2,4]]).kernel().basis()
    vec = basis[0]
    def vector_info(v):
        return v, v.is_immutable(), v.base_ring() == base
    check("shallow vector", lambda: vector_info(copy.copy(vec)))
    check("deep vector", lambda: vector_info(copy.deepcopy(vec)))
    if base in [ZZ, QQ]:
        check("pickled vector", lambda: vector_info(pickle.loads(pickle.dumps(vec))))
    check("deep basis", lambda: vector_info(copy.deepcopy(basis)[0]))

x, y = var("x y")
for entries in [[x/2+1], [x/2+1/3], [1/x], [1/(2*x),1/(3*x)], [1/x+1/y], [1/x,1/x^2],
                [1/(x+1),1/(x^2-1)], [1/(x+1),1/(x-1)], [1/(2*x+2),1/(3*x+3)]]:
    check("symbolic lcm", lambda: matrix(SR,[entries]).denominator())
check("coarse error", lambda: RealField(20,rnd="RNDD")(-11/10).nearby_rational(max_error=RealField(6)(1/10)))
check("double error", lambda: RealField(100)(1/3).nearby_rational(max_error=RR("1e-20")))
D = GF(5)["a"]
w = PowerSeriesRing(D,"t").gen()
check("finite polynomial sine", lambda: w.sin(4))
check("finite polynomial cosine", lambda: w.cos(4))
check("finite coefficient", lambda: (D.gen()*w).sin(4))
check("finite factorial", lambda: w.sin(5))
for p in [257,269]:
    check("large field cubic", lambda: matrix(GF(p),[[0,0,1],[1,0,1],[0,1,0]]).eigenvalues())
check("prime divisors", lambda: QQ(12).prime_to_S_part(ZZ(6).prime_divisors()))
check("prime range", lambda: QQ(12).prime_to_S_part(prime_range(5)))
for entries in [[[float("nan")]], [[float("inf")]], [[1,float("inf")],[0,1]]]:
    M = matrix(RDF,entries)
    check("nonfinite definite", lambda: M.is_positive_definite())
    check("nonfinite factor", lambda: M.cholesky())
for padding in [QQ(4),RR(4)]:
    check("padding type", lambda: ZZ(1).digits(3,padto=padding))
check("unused padding", lambda: ZZ(12).digits(3,padto=QQ(2)))
check("zero padding", lambda: ZZ(0).digits(3,padto=RR(0)))

# Within one entry, reduce with roots and exponentials as independent terms.
for entry in [sqrt(x)/2+1, 1/sqrt(x)+1, exp(x)/2+1/3, 1/sqrt(x)+1/x,
              1/(sqrt(x)/2+1), 1/(2*sqrt(x))+1/3, x^(1/3)/2+1/6, sqrt(1/x)+1]:
    check("symbolic entry", lambda: matrix(SR,[[entry]]).denominator())
# Across entries the symbolic LCM distinguishes a sum from a product.
for entries in [[1/2,1/(2*x+2)], [1/(2*x+2),1/2], [1/2,1/(2*x)],
                [1/(3*x+3),1/(2*x+2)], [1/(2*x+2),1/(2*x+4)],
                [1/sqrt(x),1/x], [1/x,1/sqrt(x)], [1/sqrt(x),1/x^2],
                [1/(2*sqrt(x)),1/(3*x)], [1/(2*sqrt(x)+2),1/(3*sqrt(x)+3)]]:
    check("symbolic pair", lambda: matrix(SR,[entries]).denominator())
for rnd in ["RNDD","RNDU","RNDZ"]:
    center = RealField(100,rnd=rnd)
    for bound in [RDF(0.1),float(0.1),RR(0.1)]:
        check("directed " + rnd, lambda: [center(q).nearby_rational(max_error=bound) for q in [9/10,-9/10,11/10,-11/10]])
check("mixed sum", lambda: matrix(SR,[[1/(2*sqrt(x))+1/(2*x+2)]]).denominator())
check("function pair", lambda: matrix(SR,[[1/(2*sin(x)+2),1/(2*cos(x)+2)]]).denominator())
check("repeated factor", lambda: matrix(SR,[[1/(x^2+2*x+1),1/(x+1)]]).denominator())
check("three entries", lambda: matrix(SR,[[1/2,1/(2*x+2),1/2]]).denominator())
if "_capacity" in globals():
    refusal(lambda: matrix(SR,[[x^(-y)]]).denominator(), NotImplementedError)

# Integer content is common to a symbolic LCM only with a shared symbolic factor.
x, y = var('x y')
print(matrix(SR, [[1/(2*x), 1/(2*x*y + 2*x)]]).denominator())
print(matrix(SR, [[1/(6*x), 1/(4*x^2)]]).denominator(), matrix(SR, [[1/(x + 1), 1/(2*x + 2)]]).denominator())
print(matrix(SR, [[1/2, 1/(2*x + 2)]]).denominator())

# The first column combines two terms inside one entry. The next two
# fold their denominators across a row, then extend the row by 1/(3*x).
def denominator_row(u, v):
    return (matrix(SR, [[u + v]]).denominator(),
            matrix(SR, [[u, v]]).denominator(),
            matrix(SR, [[u, v, 1/(3*x)]]).denominator())

for a, b in [(2, 2), (2, 4), (6, 3), (1, 6)]:
    for p, q in [(x, x^2+x), (x^2, x^2+x), (x^2, x^3+x^2),
                 (x, x*y+x), (x^2, x*y+x), (x^2, x^2*y+x^2),
                 (x, x^2*y+x^2), (x*y, x^2*y+x*y), (x*y, x*y+x),
                 (x, x^2+x*y), (x*y, x^2+x), (x, x+1), (x, x+y),
                 (x, x^2), (x, y), (x, x*(x+1)), (x*y, x*(y+1)),
                 (x+1, x+2), (x+1, y+1), (x+1, x+y), (x+1, x+1),
                 (x*y+x, x*y+x), (x^2+x, x^3+x^2)]:
        u, v = 1/(a*p), 1/(b*q)
        check("forward", lambda: denominator_row(u, v))
        check("reverse", lambda: denominator_row(v, u))
    check("cofactor", lambda: matrix(SR, [[1/(a*(x^2+x)) + 1/(b*(x^2+2*x))]]).denominator())

check("partial power", lambda: matrix(SR, [[1/(2*x) + 1/(4*x^3+4*x^2)]]).denominator())
check("linear coefficient", lambda: matrix(SR, [[1/(2*x), 1/(4*x*y+6*x)]]).denominator())
check("linear coefficient", lambda: matrix(SR, [[1/(4*x*y+6*x), 1/(2*x)]]).denominator())
check("independent factor", lambda: denominator_row(1/(2*x*y), 1/(4*x*y^2+4*x*y)))
check("mixed cofactor", lambda: matrix(SR, [[1/(2*x^2+2*x) + 1/(4*x*y+4*x)]]).denominator())
check("mixed cofactor", lambda: matrix(SR, [[1/(2*x*y+2*x) + 1/(4*x*y+8*x)]]).denominator())
