# rewritten from public sources: Sage 10.10 printed answers
import sys, operator
sys.tracebacklimit = 0

def show(op, a, b):
    try:
        v = op(a, b)
        if type(v) is bool:
            return 'T' if v else 'F'
        return str(v)
    except Exception as e:
        return type(e).__name__

def probe(label, a, b):
    ops = (operator.eq, operator.ne, operator.lt, operator.le, operator.gt, operator.ge)
    def row(x, y):
        return ' '.join(show(op, x, y) for op in ops)
    print(label, row(a, b), '|', row(b, a))

P, Z = QQ['x'], ZZ['x']
x, z = P.gen(), Z.gen()
probe('QQ-degree', -x^2, 100*x)
probe('QQ-equal', (x-1)^2, x^2-2*x+1)
probe('QQ-middle', x^3-2, x^3+x)
probe('QQ-leading', x/2+3, 2*x/3-7)
probe('QQ-tail', x^12+x/3-1/7, x^12+x/3-1/8)
probe('QQ-zero', P(0), P(0))
probe('QQ-negative', P(0), P(-1/2))
probe('QQ-positive', P(0), P(1/2))
probe('QQ-linear', P(0), -x)
probe('ZZ-negative', Z(-1), Z(0))
probe('ZZ-linear', Z(0), -z)
probe('ZZ-middle', z^5-3*z+10, z^5-2*z-10)
probe('ZZ-tie', z^4+9, Z([9,0,0,0,1]))
probe('mixed-bases', x^2, z^2)
probe('other-variable', P(0), QQ['u'](0))
probe('scalar', P(-1/5), -1/5)
probe('reduction', 5*z+1, GF(5)['x'](1))

q = 1/3
probe('reduced', q, QQ((3,9)))
probe('opposite', -q, q)
probe('cross', q, 2/7)
probe('negative', -1/3, -1/4)
probe('integer-tie', QQ(3), 3)
probe('integer-miss', q, 1)
probe('zero', QQ(0), 0)
probe('bool', QQ(1), True)
probe('close', q, q+2^-1000)
probe('huge', QQ(2^400)+q, 2^400)

probe('RR-literal', RR(1.5), RR(3/2))
probe('RR-signed', RR('-0.0'), RR(0))
nan = RR('NaN')
probe('RR-nan', nan, nan)
probe('QQ-nan', q, nan)
probe('RR-infinities', RR('-inf'), RR('inf'))
probe('QQ-infinity', q, RR('-inf'))
probe('QQ-oo', q, oo)
probe('RR-wide', RR(2)^1100, RR('inf'))
probe('QQ-rounded', q, RR(q))

s = AA(2).sqrt()
probe('AA-generator', s, q)
probe('AA-negative', -s, -1)
probe('AA-point', AA(q), q)
probe('AA-zero', AA(0), 0)
probe('AA-disjoint', 3*s-4, 1/5)
probe('AA-tie', s, AA(8).sqrt()/2)
probe('AA-near', s, s+2^-200)
probe('AA-lower', s, QQ(1414213562373095048801688724209698078569671875376948073176679)/10^60)
probe('AA-upper', s, QQ(1414213562373095048801688724209698078569671875376948073176680)/10^60)
probe('AA-NaN', s, nan)
probe('AA-infinity', s, oo)
probe('AA-symbolic', s, pi+I)
probe('QQ-symbolic', q, SR(1/3))
probe('QQ-I', q, I)
probe('QQbar-imaginary', QQbar(-1).sqrt(), QQbar(0))
probe('QQbar-tie', QQbar(s), QQbar(2).sqrt())
probe('interval', q, RIF(0,1))
