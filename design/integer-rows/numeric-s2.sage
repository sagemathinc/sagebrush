R = ZZ['x']; x = R.gen(); f = 3*x^5 + x + 2; M = matrix(ZZ, [[1, 2], [3, 4]]); v = vector(ZZ, [1, 2, 3]); n = Integer(360)
rows = [("f.degree()", lambda: f.degree()), ("f.exponents()[0]", lambda: f.exponents()[0]), ("list(f)[0]", lambda: list(f)[0]), ("f[5]", lambda: f[5]), ("f.dict() key", lambda: list(f.dict())[0]),
 ("M.nrows()", lambda: M.nrows()), ("M.ncols()", lambda: M.ncols()), ("M.rank()", lambda: M.rank()), ("M.det()", lambda: M.det()), ("M[0,1]", lambda: M[0, 1]), ("M.dimensions()[0]", lambda: M.dimensions()[0]),
 ("v.degree()", lambda: v.degree()), ("len(v)", lambda: len(v)), ("v[0]", lambda: v[0]), ("n.nbits()", lambda: n.nbits()), ("n.bit_length()", lambda: n.bit_length()), ("n.ndigits()", lambda: n.ndigits()), ("n.valuation(2)", lambda: n.valuation(2)),
 ("n.digits()[0]", lambda: n.digits()[0]), ("n.number_of_digits()", lambda: n.ndigits()), ("n.popcount()", lambda: n.popcount()), ("n.trailing_zero_bits()", lambda: n.trailing_zero_bits()), ("n.multiplicative_order? mod", lambda: Mod(3, 7).multiplicative_order()),
 ("Mod(3,7).lift()", lambda: Mod(3, 7).lift()), ("GF(7)(3).lift()", lambda: GF(7)(3).lift()), ("Partition([3,1]).size()", lambda: Partition([3, 1]).size()), ("Partition([3,1])[0]", lambda: Partition([3, 1])[0]), ("Permutation([2,1,3])(1)", lambda: Permutation([2, 1, 3])(1)),
 ("Permutation([2,1,3])[0]", lambda: Permutation([2, 1, 3])[0]), ("SymmetricGroup(3).order()", lambda: SymmetricGroup(3).order()), ("QQ(3/4).numerator()", lambda: QQ(3) / 4), ("srange(3)[1]", lambda: srange(3)[1]), ("prime_range(10)[0]", lambda: prime_range(10)[0]),
 ("primes_first_n(2)[0]", lambda: primes_first_n(2)[0]), ("euler_phi(10)", lambda: euler_phi(10)), ("n.divisors()[1]", lambda: n.divisors()[1]), ("binomial(5,2)", lambda: binomial(5, 2)), ("fibonacci(10)", lambda: fibonacci(10)), ("Integer(10).sqrtrem()[0]", lambda: Integer(10).sqrtrem()[0]),
 ("Integer(10).isqrt()", lambda: Integer(10).isqrt()), ("randint(1,1)", lambda: randint(1, 1)), ("ZZ.random_element(1,2)", lambda: ZZ.random_element(1, 2)), ("len(SymmetricGroup(3).list())", lambda: len(SymmetricGroup(3).list())), ("SymmetricGroup(3).degree()", lambda: SymmetricGroup(3).degree()),
 ("Graph(3).order()", lambda: graphs.PathGraph(3).order()), ("graphs.PathGraph(3).vertices()[0]", lambda: graphs.PathGraph(3).vertices(sort=True)[0]), ("graphs.PathGraph(3).degree(0)", lambda: graphs.PathGraph(3).degree(0)), ("Set([1,2]).cardinality()", lambda: Set([1, 2]).cardinality()), ("len(Set([1,2]))", lambda: len(Set([1, 2])))]
for name, g in rows:
    try:
        r = g(); print(name, "->", type(r).__name__, repr(r), flush=True)
    except Exception as e:
        print(name, "-> EXC", type(e).__name__, flush=True)
