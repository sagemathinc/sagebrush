# Ends of real intervals: the signs of zero ends through sums, products and powers; ends beside NaN; numbers with large
# exponents; symbolic numbers next to an end; infinities in the order; what is no interval.
Z = RIF(0, 0); N = -Z; O = RIF(0); M = RIF(-1, 0); W = RIF(0, 1); NN = float('nan')

def f(s):
    name = s if len(s) < 100 else s[:20] + '...'
    try:
        v = eval(s, globals())
        print(name, *((v.endpoints(), v.absolute_diameter()) if hasattr(v, 'endpoints') else (v,)))
    except Exception as e:
        print(name, type(e).__name__)

names = ['Z', 'N', 'O', 'M', 'W', '-M', '-W', 'RIF(1)', 'RIF(-1)', 'RIF(-1,1)', 'RIF(-2,-1)']
for a in names:
    for b in names[:7]:
        f(a + '+' + b); f(a + '-' + b); f('(%s)*(%s)' % (a, b))

zeros = [
    'RIF(1)+RIF(-1)', 'RIF(1)-1', '1-RIF(1)', 'Z*2', 'Z*0', 'O*2', 'N*2', 'M*0', 'Z/2', 'N/2', 'O/2', 'M/2',
    'M/-2', 'W/-2', 'Z/-2', 'Z.sqrt()', 'O.sqrt()', 'N.sqrt()', 'RIF(N)', 'RIF(N,0)', 'RIF(M)', '-(-Z)',
    'RIF(3)-3', 'M+1', 'Z+0', '0+Z', 'Z-0', '0-Z', 'RealIntervalField(100)(N)', 'N.str(style="brackets")',
    '(-M).str(style="brackets")', 'Z**2', 'Z**3', 'N**3', 'N**2', 'O**2', 'O**3', 'M**2', 'M**3', 'W**2', 'W**3',
    '(-M)**2', '(-M)**3', '(-W)**2', '(-W)**3', 'RIF(-1,1)**2', 'Z**1', 'N**0', 'Z-1', '1+Z', 'int(1)*M',
    'sum([Z,Z])', '2*Z', 'Z/2', 'RIF(pi)-RIF(pi)', 'RIF(sqrt(2)**2).endpoints()',
    'RIF(sin(1)**2+cos(1)**2).endpoints()', '1 in RIF(sin(1)**2+cos(1)**2)', 'sin(1)**2+cos(1)**2 in RIF(1)',
    'RR(2)**(-2000000) in RIF(0,1)', 'RR(2)**(10**12) in RIF(0,oo)', 'RIF(N,1)', 'RIF(N,-1)', 'RIF(-1,N)']
for s in zeros:
    f(s)

ends = [
    'bool(RIF(RIF(pi).lower()) == pi)', 'bool(RIF(RIF(pi).lower()) != pi)', 'bool(RealIntervalField(2)(3) == pi)',
    'bool(RealIntervalField(2)(3) != pi)', 'bool(RIF(3,4)==pi)', 'bool(RIF(3,4)!=pi)',
    'bool(RIF(3)==log(8)/log(2))', 'bool(RIF(3)!=log(8)/log(2))', 'bool(RIF(3,4)==log(8)/log(2))',
    'bool(RIF(3,4)!=log(8)/log(2))', 'bool(RIF(1,2)==SR(1))', 'bool(RIF(1,2)!=SR(1))', 'bool(RIF(1)==SR(1))',
    'bool(RIF(1)!=SR(1))', 'bool(RIF(5)==SR(1))', 'bool(RIF(5)!=SR(1))', 'bool(RIF(5,6)==SR(1))',
    'bool(RIF(5,6)!=SR(1))', 'bool(RIF(pi)==pi)', 'bool(RIF(pi)!=pi)', 'log(8)/log(2) in RIF(3)',
    'RIF(0,log(8)/log(2)).upper().exact_rational()', 'RIF(log(8)/log(2)).endpoints()', '1e-400000 in RIF(0,1)',
    'bool(RIF(1e400000))', 'RIF(1e-400000)', "RIF('1e-400000')", "RIF('1e400000')", 'RIF(1e-400000).lower() > 0',
    '1e400000 in RIF(0,1)', 'RIF(1e-400000)!=0', 'RIF(0,1e-400000).diameter()', 'RIF((1,None))', 'RIF([1,None])',
    '(1,None) in RIF(0,2)', 'RIF(1,None)', 'RIF((None,1))', 'RIF(None,1)', '(None,1) in RIF(0,2)',
    "RIF('[1,NaN]').endpoints()", "RIF('[NaN,1]').endpoints()", "RIF('[1,NaN]') != RIF(0)",
    "RIF('[1,NaN]') != RIF(1)", "RIF('[1,NaN]')", "RIF('[1,NaN]') == RIF(1)", 'RIF(1,NN).endpoints()',
    'RIF(NN,1).endpoints()', "RIF('[1,NaN]').diameter()", "1 in RIF('[1,NaN]')", "RIF('[NaN,1]') != RIF(0)",
    "RIF('[NaN,1]') != RIF(2)", "bool(RIF('[0,NaN]'))", "RIF('[NaN,oo]').endpoints()", "RIF('[-inf,NaN]')!=RIF(0)",
    "RIF('[0,-0]').diameter()", "RIF('[-1,-0]').upper()", "RIF('[-1,-0]').lower()", "RIF('[-0,-0]').endpoints()",
    "RIF('[-0,0]').endpoints()", "RIF('[0,0]').endpoints()", "RIF('[-1,0]').upper()", "RIF('-0').endpoints()",
    "RIF('[-0,1]').endpoints()", "RIF('-0.0').endpoints()", "RIF('[-1,-1e-400]').upper()", 'RIF(1,oo) >= oo',
    'RIF(-oo,0) <= -oo', 'RIF(1,oo) > oo', 'RIF(1,oo) <= oo', 'RIF(1,oo) < oo', 'RIF(1,2) < oo', 'RIF(1,2) >= oo',
    'RIF(-oo,0) >= -oo', 'RIF(-oo,0) < -oo', 'RIF(-oo,0) > -oo', 'RIF(1,2) > -oo', 'oo <= RIF(1,oo)',
    'oo >= RIF(1,oo)', '-oo >= RIF(-oo,0)', 'RIF(-oo,oo) >= oo', 'RIF(-oo,oo) <= -oo', 'RIF(-oo,oo) >= -oo',
    'RIF(-oo,oo)<oo', 'RIF(NN) < oo', 'RIF(NN) >= oo', 'RIF(NN) <= oo', 'RIF(NN) > -oo', 'RIF(1,oo) >= RIF(oo)',
    'RIF(1,oo) == oo', 'RIF(1,oo) < -oo', 'RIF(1,oo) > -oo', 'RealIntervalField(0)', 'RealIntervalField(-1)',
    'RealIntervalField(1)', 'RealIntervalField(1)(3)', 'RealIntervalField(int(0))', 'RIF(RR(2)**(3*10**6)).lower() > 1', 'RR(2)**(10**9) in RIF(0,1)',
    'RR(2)**(-10**12) in RIF(0,1)', 'RR(2)**(-10**12) in RIF(1,2)', 'sum([Z,Z]).diameter()', "RIF('1'*16000+'z')",
    "RIF('1.'+'1'*16000+'z')"]
for s in ends:
    f(s)
