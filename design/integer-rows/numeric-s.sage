import numpy as np
rows = [
 ("~Integer(2)", lambda: ~Integer(2)), ("~int(2)", lambda: ~int(2)), ("-Integer(2)", lambda: -Integer(2)), ("abs(Integer(-2))", lambda: abs(Integer(-2))),
 ("int(2)**Integer(3)", lambda: int(2)**Integer(3)), ("Integer(2)**int(-1)", lambda: Integer(2)**int(-1)), ("int(2)**Integer(-1)", lambda: int(2)**Integer(-1)), ("int(2)**int(-1)", lambda: int(2)**int(-1)),
 ("Integer(2)**(1/2)", lambda: Integer(2)**(QQ(1)/2)), ("Integer(4)**(1/2)", lambda: Integer(4)**(QQ(1)/2)), ("Integer(2)**float(0.5)", lambda: Integer(2)**float(0.5)),
 ("pow(Integer(3),int(4),int(5))", lambda: pow(Integer(3), int(4), int(5))), ("divmod(Integer(-7),int(2))", lambda: divmod(Integer(-7), int(2))), ("Integer(-7)%int(3)", lambda: Integer(-7) % int(3)), ("int(-7)%Integer(3)", lambda: int(-7) % Integer(3)),
 ("Integer(-7)//int(2)", lambda: Integer(-7) // int(2)), ("Integer(7)//float(2)", lambda: Integer(7) // float(2)), ("Integer(7)/float(2)", lambda: Integer(7) / float(2)), ("Integer(7)+float(0.5)", lambda: Integer(7) + float(0.5)),
 ("True+Integer(1)", lambda: True + Integer(1)), ("Integer(1)+True", lambda: Integer(1) + True), ("True/Integer(2)", lambda: True / Integer(2)), ("Integer(3)/True", lambda: Integer(3) / True),
 ("Integer(1)<<int(70)", lambda: Integer(1) << int(70)), ("Integer(-8)>>int(1)", lambda: Integer(-8) >> int(1)), ("Integer(6)&int(3)", lambda: Integer(6) & int(3)), ("int(6)|Integer(3)", lambda: int(6) | Integer(3)), ("Integer(6).__xor__(int(3))", lambda: Integer(6).__xor__(int(3))),
 ("round(Integer(5))", lambda: round(Integer(5))), ("round(Integer(15),int(-1))", lambda: round(Integer(15), int(-1))), ("float(Integer(2)**1100)", lambda: float(Integer(2)**1100)), ("Integer(2)**1100/float(1)", lambda: Integer(2)**1100 / float(1)),
 ("Integer(1)/0", lambda: Integer(1) / 0), ("int(1)/Integer(0)", lambda: int(1) / Integer(0)), ("Integer(1)//0", lambda: Integer(1) // 0), ("Integer(0)**int(-1)", lambda: Integer(0)**int(-1)),
 ("np.int64(3)+Integer(2)", lambda: np.int64(3) + Integer(2)), ("Integer(2)+np.int64(3)", lambda: Integer(2) + np.int64(3)), ("Integer(3)/np.int64(2)", lambda: Integer(3) / np.int64(2)), ("np.int64(3)/Integer(2)", lambda: np.int64(3) / Integer(2)), ("Integer(2)*np.float64(1.5)", lambda: Integer(2) * np.float64(1.5)),
 ("sum([])", lambda: sum([])), ("sum([int(1)])", lambda: sum([int(1)])), ("sum([Integer(1)])", lambda: sum([Integer(1)])), ("max(int(1),Integer(1))", lambda: max(int(1), Integer(1))), ("max(Integer(1),int(1))", lambda: max(Integer(1), int(1))),
 ("list(factor(12))", lambda: [(type(p).__name__, type(e).__name__) for p, e in factor(12)]), ("[e/2 for p,e in factor(12)]", lambda: [e / 2 for p, e in factor(12)]), ("[e/int(2) for p,e in factor(12)]", lambda: [e / int(2) for p, e in factor(12)]),
 ("matrix lambda i", lambda: matrix(2, 2, lambda i, j: type(i).__name__)[0, 0]), ("matrix lambda i/j", lambda: matrix(QQ, 2, 2, lambda i, j: i / (j + int(2)))), ("Integer(12).digits()", lambda: type(Integer(12).digits()[0]).__name__),
 ("xgcd types", lambda: [type(v).__name__ for v in xgcd(Integer(4), Integer(6))]), ("dict exps", lambda: [type(k).__name__ for k in Integer(12).factor().radical_value().divisors()]),
 ("ZZ['x']([1,2]).dict()", lambda: [(type(k).__name__, type(v).__name__) for k, v in ZZ['x']([1, 2]).dict().items()]), ("ZZ['x']([1,2]).exponents()", lambda: [type(k).__name__ for k in ZZ['x']([1, 2]).exponents()]),
 ("Partitions(4)[0] parts", lambda: [type(k).__name__ for k in Partitions(4)[0]]), ("Integer(10).binary()", lambda: Integer(10).binary()), ("hash(Integer(-1))", lambda: hash(Integer(-1))), ("hash(Integer(2)**64)", lambda: hash(Integer(2)**64) == hash(int(2)**64)),
 ("int(5).__truediv__(Integer(2))", lambda: int(5).__truediv__(Integer(2))), ("Integer(5).__rtruediv__(int(2))", lambda: Integer(5).__rtruediv__(int(2))), ("bool(Integer(0))", lambda: bool(Integer(0))), ("Integer(3)==float(3)", lambda: Integer(3) == float(3)),
 ("str(Integer(7)/int(7))", lambda: Integer(7) / int(7)), ("[i/2 for i in range(3)]", lambda: [i / 2 for i in range(3)]), ("[i/int(2) for i in range(3)]", lambda: [i / int(2) for i in range(3)]), ("len([1,2,3])^2", lambda: len([1, 2, 3])^2), ("int(3)^int(2)", lambda: int(3)^int(2)), ("int(3)^^int(2)", lambda: int(3)^^int(2)),
]
for name, f in rows:
    try:
        v = f(); print(name, "->", type(v).__name__, repr(v), flush=True)
    except Exception as e:
        print(name, "-> EXC", type(e).__name__, flush=True)
