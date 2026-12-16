# AA arithmetic with rational numbers stays in AA (1/x, x^-1, 2 + x, 2*x, ...), as in Sage; QQbar elements make QQbar.
x = AA(2).sqrt(); y = AA(-3)
for tag, f in [("1/x", lambda: 1/x), ("x^-1", lambda: x^-1), ("x^-2", lambda: x^-2), ("y^-1", lambda: y^-1), ("1/y", lambda: 1/y), ("2+x", lambda: 2+x), ("x+2", lambda: x+2), ("2-x", lambda: 2-x), ("2*x", lambda: 2*x),
               ("QQ(1)/2/x", lambda: QQ(1)/2/x), ("ZZ(3)/x", lambda: ZZ(3)/x), ("int(3)/x", lambda: int(3)/x), ("x/2", lambda: x/2), ("1/AA(4)", lambda: 1/AA(4)), ("AA(4)^-1", lambda: AA(4)^-1),
               ("x^(-1/2)", lambda: x^(-1/2)), ("AA(4)^(-1/2)", lambda: AA(4)^(QQ(-1)/2)), ("AA(-8)^(-1/3)", lambda: AA(-8)^(QQ(-1)/3)), ("1/QQbar(2)", lambda: 1/QQbar(2)), ("QQbar(I)^-1", lambda: QQbar(I)^-1),
               ("~x", lambda: ~x)]:
    try:
        r = f(); print(tag, r, r.parent())
    except Exception as e:
        print(tag, type(e).__name__, e)
for a in [AA(2).sqrt(), AA(-3), AA(QQ(1)/4), AA(3).nth_root(3)]:
    for b in [2, -1, QQ(2)/3, ZZ(5), int(7), AA(2), QQbar(2), QQbar(I)]:
        rs = [a + b, b + a, a - b, b - a, a * b, b * a, a / b, b / a, a ^ 2, a ^ -3]
        print([str(r.parent())[:14] for r in rs], [CDF(r).real().n(30) for r in rs[:4]])
