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
