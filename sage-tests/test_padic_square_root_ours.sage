# rewritten from public sources: Sage p-adic generic element manual, Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def call(f, *args):
    try:
        return f(*args)
    except Exception as e:
        return type(e).__name__ + " " + str(e)

try:
    # Two bits distinguish the signs. The default in Sage 10.10 gives one.
    for a in [Zp(2, 3)(1), Qp(2, 8)(9/16, -1), Zp(2, 8)(4, 5)]:
        print(a, a.sqrt(), a.sqrt(all=True), a.square_root(all=True))
        for alg in [None, 'sage', 'pari']:
            print(alg, call(a.sqrt, False, True, alg), call(a.square_root, False, True, alg))

    # These are impossible even before the third bit. Sage 10.10
    # reports PrecisionError on extraction despite is_square being False.
    for a in [Qp(2, 1)(1/2), Zp(2, 2)(2), Zp(2, 2)(3), Qp(2, 2)(3/4)]:
        print(a, a.is_square())
        for f in [a.sqrt, a.square_root]:
            print(call(f), call(f, True, True), call(f, False), call(f, False, True))

    # Both spellings reject unknown algorithms before inspecting the input.
    # Sage 10.10 may ignore one or report a nonsquare for a known square.
    for alg in ['generic', 'newton', 'bad', 'PARI', False]:
        a = Qp(5, 3)(1)
        print(alg, call(a.sqrt, False, True, alg), call(a.square_root, False, True, alg))
    for a in [Zp(3)(0), Qp(3)(0, 1), Zp(2, 1)(1), Zp(3)(2)]:
        print(a, call(a.sqrt, True, False, 'other'), call(a.square_root, False, False, 'other'))

    # O(5^4) holds 5^4, a square, and 5^5, which is none, so nothing can be said. Sage 10.10
    # says False for the first number, and yet gives two roots, O(5) and O(5).
    for K in [Qp(5, 3), Zp(5, 3)]:
        a = K(0, 1) % K(5)
        print(a, call(a.is_square), call(a.sqrt, False, True), call(a.square_root, False, True, 'sage'))
        a = K(0, 2) % K(25)
        print(a, call(a.is_square), call(a.sqrt, False, True), call(a.square_root, False, True, 'sage'))
except Exception as e:
    print(type(e).__name__, str(e))
