# Generated from ../test_integers_numpy_raw.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_250 = Integer(250); _sage_const_3 = Integer(3); _sage_const_70 = Integer(70); _sage_const_2 = Integer(2); _sage_const_1_0 = Integer(1_0); _sage_const_0x10 = Integer(0x10); _sage_const_10 = Integer(10); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_8 = Integer(8); _sage_const_16 = Integer(16); _sage_const_53 = Integer(53); _sage_const_60 = Integer(60); _sage_const_1p5 = RealNumber('1.5'); _sage_const_9007199254740993 = Integer(9007199254740993); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_100 = Integer(100); _sage_const_200 = Integer(200); _sage_const_1000 = Integer(1000); _sage_const_2p5 = RealNumber('2.5'); _sage_const_6 = Integer(6); _sage_const_251 = Integer(251); _sage_const_40 = Integer(40)# Raw integers (3r), Python's int, beside Sage's Integers and NumPy's numbers, wherever one may stand; shifts by a number below 0; ints past 2^53.
import numpy as np
u = np.array([_sage_const_250 ], dtype='uint8')
def t(f):
    try: r = f(); print(type(r).__name__.replace('Integer','int'), getattr(r,'dtype',''), r)
    except Exception as e: print(type(e).__name__)
t(lambda: ~(+_sage_const_3 )); t(lambda: ~+_sage_const_3 ); t(lambda: ~3 ); t(lambda: ~(+3 )); t(lambda: ~(-3 ))
t(lambda: 2 **np.int64(_sage_const_70 )); t(lambda: 2 **np.int64(-_sage_const_3 )); t(lambda: _sage_const_2 **np.int64(_sage_const_70 )); t(lambda: _sage_const_2 **np.int64(-_sage_const_3 )); t(lambda: -2 **np.int64(_sage_const_2 ))
t(lambda: u+1_0 ); t(lambda: u+_sage_const_1_0 ); t(lambda: u+_sage_const_0x10 ); t(lambda: u + 10 ); t(lambda: (u+10 )+_sage_const_10 )
print(f"{np.uint8(_sage_const_250 )+10 } {np.uint8(_sage_const_250 )+_sage_const_10 }", f"é😀{np.uint8(_sage_const_250 )+10 }", "3r", '10r')
print(f"""a
{np.uint8(_sage_const_250 )+10 }
{np.uint8(_sage_const_250 )+_sage_const_10 }""")
s = "é😀"; t(lambda: ("é😀", u+10 )[_sage_const_1 ])
match _sage_const_1 :
    case _sage_const_1 : print(u+10 , u+_sage_const_10 )
match [_sage_const_2 ,_sage_const_3 ]:
    case [
      2 , y
      ]: print(y)
match _sage_const_2 :
    case 2 : print("two")
match -_sage_const_2 :
    case -2 : print("mtwo")
match {_sage_const_1 : _sage_const_5 }:
    case {1 : v}: print(v)
for op in ("a","b"):
    k = _sage_const_8
    if op == "a": k <<= np.int64(-_sage_const_2 )
    else: k >>= np.int64(-_sage_const_2 )
    print(k)
k = _sage_const_8 ; k <<= np.int64(_sage_const_2 ); print(k); k = _sage_const_8 ; k >>= np.int64(_sage_const_1 ); print(k)
k = _sage_const_8 ; k <<= -_sage_const_2 ; print(k); k = _sage_const_8 ; k >>= -_sage_const_2 ; print(k)
t(lambda: _sage_const_8  << -_sage_const_2 ); t(lambda: _sage_const_8  >> -_sage_const_2 )
def g(n):
    k = _sage_const_8
    for i in range(_sage_const_3 ): k <<= n
    return k
t(lambda: g(np.int64(-_sage_const_1 ))); t(lambda: g(np.int64(_sage_const_1 )))
t(lambda: u+ZZ('10',base=_sage_const_10 )); t(lambda: u+Integer('10',base=_sage_const_8 )); t(lambda: u+ZZ('10',_sage_const_10 )); t(lambda: u+ZZ(_sage_const_10 ))
t(lambda: np.float32(_sage_const_16 )+_sage_const_2 **_sage_const_53 -_sage_const_2 **_sage_const_53 ); t(lambda: np.array([_sage_const_16 ],dtype='float32')+_sage_const_2 **_sage_const_53 -_sage_const_2 **_sage_const_53 )
t(lambda: np.float32(_sage_const_16 )*_sage_const_2 **_sage_const_60 ); t(lambda: np.array([_sage_const_1p5 ],dtype='float32')-_sage_const_9007199254740993 )
t(lambda: np.array([_sage_const_16 ],dtype='complex64')+_sage_const_2 **_sage_const_53 -_sage_const_2 **_sage_const_53 )
t(lambda: _sage_const_2 **_sage_const_60 *np.array([_sage_const_1p5 ],dtype='float32'));
t(lambda: u+(ellipsis_range(1 ,Ellipsis,3 ))[_sage_const_0 ]); t(lambda: u+(10  if True else _sage_const_3 )); t(lambda: (3 ).bit_length()); t(lambda: 10 +u); t(lambda: _sage_const_10 +u)
x = 10 ; t(lambda: u+x); t(lambda: u + 1_0  + _sage_const_1 ); t(lambda: [10 , u+_sage_const_10 ][_sage_const_1 ]); t(lambda: u+10 )
# 3r in a comment
t(lambda: u + 5 ); t(lambda: 1e1  + u); t(lambda: 1.5 +u)
a = 10 ; b = a + _sage_const_10 ; t(lambda: u + b); t(lambda: u + (3 +4 )); t(lambda: 7 //2 ); t(lambda: _sage_const_7 /2 )
t(lambda: 8  << -_sage_const_2 ); t(lambda: 8  << _sage_const_2 ); t(lambda: _sage_const_8  << -2 ); t(lambda: 8  << -2 ); t(lambda: _sage_const_2 **_sage_const_100  << -_sage_const_3 ); t(lambda: _sage_const_1  >> -_sage_const_100 )
def h(n):
    s = _sage_const_0
    for i in range(_sage_const_200 ):
        k = _sage_const_1000
        s += k >> n
        k <<= n
        s += k
    return s
t(lambda: h(_sage_const_2 )); t(lambda: h(-_sage_const_2 )); t(lambda: h(np.int64(-_sage_const_2 )))
def h2(n):
    s = _sage_const_0
    for i in range(n):
        s += 2 **np.int64(_sage_const_3 ) + 100 //_sage_const_7
    return s
t(lambda: h2(_sage_const_100 ))
def h3(a):
    s = np.float32(_sage_const_0 )
    for i in range(len(a)):
        s = a[i] + 3
    return s
t(lambda: h3(np.array([_sage_const_1 ,_sage_const_2p5 ],dtype='float32')))
class C: v = 5
t(lambda: u + C.v)
t(lambda: u + (lambda z=10 : z)()); t(lambda: u + {1 : 10 }[_sage_const_1 ])
t(lambda: u + sum([1 , 2 ])); t(lambda: eval("u + 10r", {"u": u})); t(lambda: u + 10  + 1.5 )
# raw integers in odd places
u, f = np.array([_sage_const_250 ], dtype='uint8'), np.array([_sage_const_1p5 ], dtype='float32')
t(lambda: u + (10 )); t(lambda: u+(-10 )); t(lambda: u*3 **_sage_const_2 ); t(lambda: u*(3 **2 )); t(lambda: u**2 ); t(lambda: u**2 ); t(lambda: u**_sage_const_2 )
t(lambda: [u + k for k in [1 , 6 ]]); t(lambda: [u + k for k in [_sage_const_1 , _sage_const_6 ]])
t(lambda: (u + 10 , u + _sage_const_10 )); t(lambda: u - 251 ); t(lambda: u - _sage_const_251 ); t(lambda: u // 7 ); t(lambda: u % _sage_const_7 )
print('''10r + 3r''', "a" + '3r' "0r", rb'10r', r"\10r")
print(f"{10 !r} {'3r'} {u + 10 } {u+_sage_const_10 :} {(u+10 )[_sage_const_0 ]:03d} {(u+_sage_const_10 )[_sage_const_0 ]:03d}")
print(f'{f"{u + 10 }"} {f"{u + _sage_const_10 }"}')
s = """
10r"""; t(lambda: u + 10 ); t(lambda: repr(s))
v = u +   10 ; t(lambda: v)
w = (u +
   10  +   # 3r
   _sage_const_10 ); t(lambda: w)
def q(a, b=10 , *, c=_sage_const_10 ): return a + b, a + c
z = 10  if u[_sage_const_0 ] else _sage_const_10 ; t(lambda: u + z)
var('x'); __tmp__=var("x"); g = symbolic_expression(x**_sage_const_2  + 3 ).function(x); print(g(2 ), g(_sage_const_2 ))
R = ZZ['y']; (y,) = R._first_ngens(1); print((y + 3 )**2 , y**_sage_const_2 )
t(lambda: u + 10 ); L = (ellipsis_range(1 ,Ellipsis,5 )); print(L); L = (ellipsis_range(1 ,3 ,Ellipsis,9 )); print(L)
t(lambda: 10  + _sage_const_10 ); t(lambda: ~(1  + 2 )); t(lambda: ~(_sage_const_1  + 2 )); a = 5 ; t(lambda: ~a); a2 = _sage_const_5 ; t(lambda: ~a2)
t(lambda: np.float32(_sage_const_2 )**_sage_const_2 **_sage_const_3 ); t(lambda: f - _sage_const_2 **_sage_const_53 )
t(lambda: np.array([_sage_const_1 ],dtype='int32') + _sage_const_2 **_sage_const_40 ); t(lambda: np.int32(_sage_const_1 ) + _sage_const_2 **_sage_const_40 )
if u[_sage_const_0 ] == 250 : print("eq", 1 )
while True: raw = 3 ; break
t(lambda: u + 253  - raw); assert u[0 ] == _sage_const_250 ; print(u[0 :1 ])
@np.vectorize
def dd(p): return p + 1
t(lambda: dd(u)); t(lambda: (lambda *a: a)(10 , u + _sage_const_10 )); print({3 : u + 3 }, {u[_sage_const_0 ] + 10 }, {u[_sage_const_0 ] + _sage_const_10 })
del raw; é = u + 10 ; print(é); print(u + é, u + 10 , u + _sage_const_10 )