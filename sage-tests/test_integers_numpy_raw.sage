# Raw integers (3r), Python's int, beside Sage's Integers and NumPy's numbers, wherever one may stand; shifts by a number below 0; ints past 2^53.
import numpy as np
u = np.array([250], dtype='uint8')
def t(f):
    try: r = f(); print(type(r).__name__.replace('Integer','int'), getattr(r,'dtype',''), r)
    except Exception as e: print(type(e).__name__)
t(lambda: ~(+3)); t(lambda: ~+3); t(lambda: ~3r); t(lambda: ~(+3r)); t(lambda: ~(-3r))
t(lambda: 2r^np.int64(70)); t(lambda: 2r^np.int64(-3)); t(lambda: 2^np.int64(70)); t(lambda: 2^np.int64(-3)); t(lambda: -2r^np.int64(2))
t(lambda: u+1_0r); t(lambda: u+1_0); t(lambda: u+0x10); t(lambda: u + 10r); t(lambda: (u+10r)+10)
print(f"{np.uint8(250)+10r} {np.uint8(250)+10}", f"é😀{np.uint8(250)+10r}", "3r", '10r')
print(f"""a
{np.uint8(250)+10r}
{np.uint8(250)+10}""")
s = "é😀"; t(lambda: ("é😀", u+10r)[1])
match 1:
    case 1: print(u+10r, u+10)
match [2,3]:
    case [
      2r, y
      ]: print(y)
match 2:
    case 2r: print("two")
match -2:
    case -2r: print("mtwo")
match {1: 5}:
    case {1r: v}: print(v)
for op in ("a","b"):
    k = 8
    if op == "a": k <<= np.int64(-2)
    else: k >>= np.int64(-2)
    print(k)
k = 8; k <<= np.int64(2); print(k); k = 8; k >>= np.int64(1); print(k)
k = 8; k <<= -2; print(k); k = 8; k >>= -2; print(k)
t(lambda: 8 << -2); t(lambda: 8 >> -2)
def g(n):
    k = 8
    for i in range(3): k <<= n
    return k
t(lambda: g(np.int64(-1))); t(lambda: g(np.int64(1)))
t(lambda: u+ZZ('10',base=10)); t(lambda: u+Integer('10',base=8)); t(lambda: u+ZZ('10',10)); t(lambda: u+ZZ(10))
t(lambda: np.float32(16)+2^53-2^53); t(lambda: np.array([16],dtype='float32')+2^53-2^53)
t(lambda: np.float32(16)*2^60); t(lambda: np.array([1.5],dtype='float32')-9007199254740993)
t(lambda: np.array([16],dtype='complex64')+2^53-2^53)
t(lambda: 2^60*np.array([1.5],dtype='float32'));
t(lambda: u+[1r..3r][0]); t(lambda: u+(10r if True else 3)); t(lambda: (3r).bit_length()); t(lambda: 10r+u); t(lambda: 10+u)
x = 10r; t(lambda: u+x); t(lambda: u + 1_0r + 1); t(lambda: [10r, u+10][1]); t(lambda: u+10R)
# 3r in a comment
t(lambda: u + 5r); t(lambda: 1e1r + u); t(lambda: 1.5r+u)
a = 10r; b = a + 10; t(lambda: u + b); t(lambda: u + (3r+4r)); t(lambda: 7r//2r); t(lambda: 7/2r)
t(lambda: 8r << -2); t(lambda: 8r << 2); t(lambda: 8 << -2r); t(lambda: 8r << -2r); t(lambda: 2^100 << -3); t(lambda: 1 >> -100)
def h(n):
    s = 0
    for i in range(200):
        k = 1000
        s += k >> n
        k <<= n
        s += k
    return s
t(lambda: h(2)); t(lambda: h(-2)); t(lambda: h(np.int64(-2)))
def h2(n):
    s = 0
    for i in range(n):
        s += 2r^np.int64(3) + 100r//7
    return s
t(lambda: h2(100))
def h3(a):
    s = np.float32(0)
    for i in range(len(a)):
        s = a[i] + 3r
    return s
t(lambda: h3(np.array([1,2.5],dtype='float32')))
class C: v = 5r
t(lambda: u + C.v)
t(lambda: u + (lambda z=10r: z)()); t(lambda: u + {1r: 10r}[1])
t(lambda: u + sum([1r, 2r])); t(lambda: eval("u + 10r", {"u": u})); t(lambda: u + 10r + 1.5r)
# raw integers in odd places
u, f = np.array([250], dtype='uint8'), np.array([1.5], dtype='float32')
t(lambda: u + (10r)); t(lambda: u+(-10r)); t(lambda: u*3r^2); t(lambda: u*(3r^2r)); t(lambda: u**2r); t(lambda: u^2r); t(lambda: u^2)
t(lambda: [u + k for k in [1r, 6r]]); t(lambda: [u + k for k in [1, 6]])
t(lambda: (u + 10r, u + 10)); t(lambda: u - 251r); t(lambda: u - 251); t(lambda: u // 7r); t(lambda: u % 7)
print('''10r + 3r''', "a" + '3r' "0r", rb'10r', r"\10r")
print(f"{10r!r} {'3r'} {u + 10r} {u+10:} {(u+10r)[0]:03d} {(u+10)[0]:03d}")
print(f'{f"{u + 10r}"} {f"{u + 10}"}')
s = """
10r"""; t(lambda: u + 10r); t(lambda: repr(s))
v = u + \
  10r; t(lambda: v)
w = (u +
   10r +   # 3r
   10); t(lambda: w)
def q(a, b=10r, *, c=10): return a + b, a + c
z = 10r if u[0] else 10; t(lambda: u + z)
var('x'); g(x) = x^2 + 3r; print(g(2r), g(2))
R.<y> = ZZ[]; print((y + 3r)^2r, y^2)
t(lambda: u + 10r); L = [1r..5r]; print(L); L = [1r,3r..9r]; print(L)
t(lambda: 10r + 10); t(lambda: ~(1r + 2r)); t(lambda: ~(1 + 2r)); a = 5r; t(lambda: ~a); a2 = 5; t(lambda: ~a2)
t(lambda: np.float32(2)^2^3); t(lambda: f - 2^53)
t(lambda: np.array([1],dtype='int32') + 2^40); t(lambda: np.int32(1) + 2^40)
if u[0] == 250r: print("eq", 1r)
while True: raw = 3r; break
t(lambda: u + 253r - raw); assert u[0r] == 250; print(u[0r:1r])
@np.vectorize
def dd(p): return p + 1r
t(lambda: dd(u)); t(lambda: (lambda *a: a)(10r, u + 10)); print({3r: u + 3r}, {u[0] + 10r}, {u[0] + 10})
del raw; é = u + 10r; print(é); print(u + é, u + 10r, u + 10)
