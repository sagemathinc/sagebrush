# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    T, U = SR['t,u'].gens()
    a, b = SR.var('a b')
    F = ((a+1)*T^2*U+a)/(a*T^2*U+T^2+T*U)
    print(T/T, T*(1/T), T^2/T, T/T == 1, T^2/T == T)
    print(F+F, F*F, F-F, F/F, F+1/T, F*T, F^2, sep='\n')
    print(F+F == 2*F, F*F/F == F, bool(F-F), F(1,2), F(T,T))
    print((T/U).derivative(T), (T/U).derivative(U), (T+U)/(a*T^0))
    for q in ((T^2-U^2)/(T-U), (a*T+b*U)/(b*U+a*T), T^4/T^3,
              (T*U+U)/U, (T+U)/(2*T^0), (a*T+b*U)/(3*T^0),
              (U^2+T*U)/(T+U), (T^2+2*T+1)/(T+1), (T*U)/(T^2*U^2),
              (U-T)/(T-U), (T^3+U^3)/(T+U), (a*U+b*T)/(T*U+1),
              (T-T)/(T+2*U)):
        print(q.numerator(), q.denominator(), q == q+0, parent(q) == Frac(T.parent()))
    A = Frac(T.parent())
    for q in (A(T,2), A(0,T), A(T,a), A(T,2)+A(U,3), A(T,2)*A(U,3),
              T/U-T/U, (T/U)*A(0,T), A(0,T)/(T/U), A(0,T)+A(0,U),
              T/6+U/4, T/(a^2*T^0)+U/(a*T^0), T/(3*a*T^0)+U/(6*a*b*T^0)):
        print(q.numerator(), q.denominator(), bool(q))
    for K in (ZZ, QQ, GF(7)):
        r, s = K['r,s'].gens()
        print((r^3-r*s^2)/(r+s))
    # Lowest terms: no number stays in both parts.
    x, y, z = QQ['x,y,z'].gens()
    for q in (x/(3*y+1)+y/(3*y+1), (x/(2*y+1))*((2*y+1)/(3*x*y+1)), ((x+1)*(2*y+3))/((y+x)*(2*y+3)),
              (x*(2*y+1))/(z*(2*y+1)), (4*x^2-y^2)/((2*x+y)*z), x/(2*x+1)-y/(2*x+1),
              (2*x+y)^2/((2*x+y)*(x-y)), (x/2+y/3)*x/((x/2+y/3)*z), 2*x/(4*y), (1-3*x)*y/((1-3*x)*z)):
        print(q, numerator(q), denominator(q), sep=' | ')
except Exception as err:
    print(type(err).__name__, str(err))
