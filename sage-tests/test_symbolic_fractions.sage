# Fractions of polynomials in several variables over the symbolic ring: nothing is cancelled,
# as in Sage, so that no arithmetic waits for a common factor of symbolic expressions.
T, U = SR['t, u'].gens(); a, b, t = SR.var('a b t'); x = polygen(QQ, 'x')
F0 = ((a+1)*T^2*U + a)/(a*T^2*U + T^2 + T*U)
for F in (F0, T/(T+U), (a*T+1)/(b*T+U), T/U, (a*T+b)/U, (T^2-a^2)/(T-a), ((a+1)*T+U)/((a+1)*T^2+U*T), (T^2+2*a*T*U+a^2*U^2)/(T+a*U),
          (sqrt(2)*T+1)/(T^2-2*U), (sin(a)^2*T+cos(a)^2*T+U)/(T+U)):
    print(F)
    for r in (F+F, F*F, F-F, F/F, F+1/T, F*T, F^2):
        print("   ", r, parent(r) == Frac(T.parent()))
    print("   ", F == F+F, F+F == 2*F, F*F/F == F, bool(F-F), bool(F+F))
print(T/T, T*(1/T), T^2/T, T/T == 1, T^2/T == T, T/T-1, 0*F0, (T^2/T).subs(t=2), F0(1,2), F0(T,T))
print((T/U).derivative(T), (T/U).derivative(U), (T+U)/(a*T^0), F0^-2)
print(vector([((a+1)*T^2*U + t)/(a*T^2*U + T^2 + T*U), 1])*(x+1))
for M in (matrix([[T/U, a], [1, T]]), matrix([[F0, 1], [a, T]])):
    print(M.det()); print(M*M); print(M+M); print(M.rank(), M*M.inverse() == 1); print(M/T); print(M*vector([T, 1/U])); print(M(t=2)); print(M.echelon_form().rank())
