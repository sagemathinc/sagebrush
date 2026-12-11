# Laplace transforms (audit B1889, the first review): a variable named like the inverse's own, a Dirac
# derivative, delays of different kinds, algorithm=, the methods' arguments, steps and spikes of known sign
def t_(label, f):
    try:
        print(label, f())
    except Exception as ex:
        print(label, type(ex).__name__ + ": " + str(ex).split("\n")[0])
t, s = var('t s')
p = var('_ilt_u')
t_("a constant named _ilt_u", lambda: inverse_laplace(p/s, s, t))
t_("a Dirac derivative", lambda: laplace(diff(dirac_delta(t-2), t), t, s))
t_("a step's derivative", lambda: laplace(diff(heaviside(t-2), t), t, s))
t_("an unknown algorithm", lambda: laplace(sin(t), t, s, algorithm='nope'))
t_("maxima", lambda: (laplace(sin(t), t, s, algorithm='maxima'), inverse_laplace(1/(s^2+1), s, t, algorithm='maxima')))
t_("the method's arguments by name", lambda: (1/(s^2+1)).inverse_laplace(t=s, s=t))
t_("the method's arguments", lambda: ((1/(s^2+1)).inverse_laplace(s, t), sin(t).laplace(t, s)))
def no_algorithm():
    try:
        sin(t).laplace(t, s, algorithm='maxima')
    except TypeError:
        return "TypeError"
t_("the method takes no algorithm", no_algorithm)
a, c = var('a c')
assume(a > 0)
t_("a step of positive slope a", lambda: laplace(heaviside(a*t), t, s))
t_("a step of slope pi", lambda: laplace(heaviside(pi*t-pi), t, s))
assume(c < 0)
t_("a spike at c < 0", lambda: laplace(dirac_delta(t-c), t, s))
forget()
