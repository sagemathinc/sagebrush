# The arguments of GF: name, names, prefix, modulus and impl; which fields are one object, and which embed.
def t(s):
    try: r = str(eval(s, globals()))
    except Exception as e: r = type(e).__name__
    print(s, '->', r)
R.<x> = GF(2)[]
print('--- the name')
for s in ["GF(4)", "GF(4,'a')", "GF(4,name='a')", "GF(4,names='a')", "GF(4,names=('a',))", "GF(4,'a',names='b')", "GF(4,names=('a','b'))", "GF(4,'1a')",
          "GF(4,prefix='w')", "GF(4,'a',prefix='w')", "GF(4,prefix='')", "GF(4,prefix=5)", "GF(2,2)", "GF(3,2,'c')", "GF(6)", "GF(6,'a')", "GF(7,'a')"]: t(s)
print('--- the modulus needs a name')
for s in ["GF(4,modulus=x**2+x+1)", "GF(4,modulus='conway')", "GF(8,prefix='w',modulus=x**3+x+1)", "GF(8,'a',modulus=x**3+x**2+1).modulus()",
          "GF(8,'a',modulus='conway').modulus()", "GF(8,'a',modulus=[1,0,1,1]).modulus()", "GF(8,'a',modulus=x**3+1)"]: t(s)
print('--- one object')
for s in ["GF(4) is GF(4)", "GF(4) is GF(4,'z2')", "GF(4) == GF(4,'z2')", "GF(4) is GF(4,prefix='z')", "GF(4) is GF(4,'z2',prefix='z')", "GF(4,'a') is GF(4,'a',modulus=x**2+x+1)",
          "GF(8,'a') is GF(8,'a',modulus='conway')", "GF(8,'a') is GF(8,'a',modulus=x**3+x**2+1)", "GF(8,'a') == GF(8,'a',modulus=x**3+x**2+1)", "GF(4,'a') is GF(4,'a',impl='givaro')",
          "GF(4,'a') == GF(4,'a',impl='pari_ffelt')"]: t(s)
import pickle
p = lambda K: pickle.loads(pickle.dumps(K))
print('pickles', p(GF(4)) is GF(4), p(GF(4,'a',prefix='z')) is GF(4,'a',prefix='z'), p(GF(4,'a')) is GF(4,'a'), p(GF(4,'a')) is GF(4))
print('--- maps')
F = [("GF(2)",GF(2)), ("GF(4)",GF(4)), ("GF(4,'z2')",GF(4,'z2')), ("GF(4,prefix='w')",GF(4,prefix='w')), ("GF(4,'a',prefix='z')",GF(4,'a',prefix='z')), ("GF(16)",GF(16)),
     ("GF(16,'b')",GF(16,'b')), ("GF(16,'b',prefix='z')",GF(16,'b',prefix='z')), ("GF(8)",GF(8)), ("GF(9)",GF(9))]
for m,A in F:
    for n,B in F:
        try: v = B(A.gen())
        except Exception as e: v = type(e).__name__
        try: w = A.gen()+B.gen(); w = (w, w.parent())
        except Exception as e: w = type(e).__name__
        print(m, '=>', n, ':', B.has_coerce_map_from(A), ';', v, ';', w)
print('--- down')
z = GF(64).gen()
t("GF(8)(z**9)"); t("GF(8)(z)"); t("GF(4)(z**21) == GF(4).gen()"); t("GF(8)(z**9) == GF(8).gen()"); t("GF(8,'c')(z**9)")
t("GF(64).coerce_map_from(GF(8))(GF(8).gen()) == z**9")
print('--- triangles')
for p in (2,3):
    print(p, all(GF(p^12)(GF(p^m)(GF(p^k).gen())) == GF(p^12)(GF(p^k).gen()) for m in (2,4,6) for k in (1,2) if m % k == 0))
