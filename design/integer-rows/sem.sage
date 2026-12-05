def show(label, f):
    try:
        v = f(); print(label, "|", repr(v), "|", type(v).__name__)
    except Exception as e:
        print(label, "| ERR", type(e).__name__, e)
for l, f in [("int(2)/int(3)", lambda: int(2)/int(3)), ("len([1,2,3])/2", lambda: len([1,2,3])/2),
             ("len([1,2,3])/int(2)", lambda: len([1,2,3])/int(2)), ("2/3", lambda: 2/3),
             ("factorial(5)/7", lambda: factorial(5)/7), ("factorial(5)/int(7)", lambda: factorial(5)/int(7)),
             ("type(factorial(5))", lambda: type(factorial(5))), ("type(ZZ(2))", lambda: type(ZZ(2))),
             ("type(binomial(5,2))", lambda: type(binomial(5,2))), ("type(gcd(4,6))", lambda: type(gcd(4,6))),
             ("type(len([1]))", lambda: type(len([1]))), ("type(sum([1,2]))", lambda: type(sum([1,2]))),
             ("type(Partitions(5).cardinality())", lambda: type(Partitions(5).cardinality())),
             ("type(matrix(ZZ,[[1,2],[3,4]]).det())", lambda: type(matrix(ZZ,[[1,2],[3,4]]).det())),
             ("type(ZZ['x']([1,2])[0])", lambda: type(ZZ['x']([1,2])[0])),
             ("int(7)//int(2), int(7)^int(2)", lambda: (int(7)//int(2), int(7)^int(2))),
             ("isinstance(ZZ(2), int)", lambda: isinstance(ZZ(2), int)), ("type(next_prime(10))", lambda: type(next_prime(10))),
             ("type(divisors(6)[0])", lambda: type(divisors(6)[0])), ("type(srange(3)[0])", lambda: type(srange(3)[0])),
             ("type([1,2][0])", lambda: type([1,2][0])), ("type(range(3)[0])", lambda: type(range(3)[0])),
             ("type(x.degree(x))", lambda: type(x.degree(x))), ("type(QQ(4).numerator())", lambda: type(QQ(4).numerator()))]:
    show(l, f)
