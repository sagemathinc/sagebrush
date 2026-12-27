# Strings over Zmod(n): a comparison is 0 or 1, and a power of the zero polynomial.
def val(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__

Ts = ['s<1', '1<2', '2<1', '1<=1', 's<=s', 's>1', '1>s', 's>=s', '1/2<1', '1/2>1/3', '1/2<s', 's<1/2', '7<s',
    's<s+1', 's+1<s', '2*s<s', 's^2<s', '8==0', '9==1', 's==1', 's-s==0', 's-s==8', 's==1/3', '1/3==s', 's!=1/3',
    '1/3==3', '4/2==2', '(s-s)^(-1)', '(s-s)^-2', '(s-s+1)^-1', '(8*s)^-1', '(s-s)^0', '(s-s)^(1/2)']
Rs = [Zmod(n)['s'] for n in (6, 8, 15, 2^64, 2^70)]
for t in Ts:
    print(repr(t), [val(lambda: R(t)) for R in Rs])

# One comparison, of two whole expressions; numbers compare as such, not modulo n.
Ts = ['0<s<2*s', '1<2<3', '(1<2)', 's*(1<2)', '(1<2)+1', '1==1==1', '1<>2', '1=2', 's=s', 'not 1', '1 and 2', '1 or 2', 'True', 'None', '1<2,3', '1<2+1',
    '-1==7', '2^2200000<1', '1<2^2200000', '9^9^2<1', '3^(-1)<1', '3^(-1)==1/3', '10^30==0', '(2^70)/3<2^69', '5/2<3', '8*s==0', 's<8', '8<s', 's*0==8', '-s<s',
    '(s-s)^(-2^31)', '(s-s)^(-4/2)+1', '0^(-1)', 's^(-1)', '3/(s-s)^(-1)']
for t in Ts:
    print(repr(t), [val(lambda: R(t)) for R in Rs])

# Below -2^63 a power of a constant polynomial is by its inverse.
for t in ['(s-s)^(-2^63)', '(s-s)^(-2^63-1)', '(s-s)^(-2^64)', '(s-s+1)^(-2^64)', '(s-s+3)^(-2^64)', '(s-s+2)^(-2^64)', 's^(-2^64)']:
    print(repr(t), [val(lambda: R(t)) for R in Rs[:3]])
