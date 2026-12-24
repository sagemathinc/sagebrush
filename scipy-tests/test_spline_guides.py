# SciPy user guide, one session per page. Compare the data behind the
# plots at full precision, including extrapolated and parametric curves.
import sys
sys.tracebacklimit = 0

# The numeric CI oracle installs just NumPy and SciPy. Run plot statements
# wherever matplotlib is available, and always compare the spline data.
try:
    import matplotlib.pyplot as plt
except ImportError:
    plt = None

try:
    # [sp-interpolate.splines_and_polynomials:54]
    import numpy as np
    # [sp-interpolate.splines_and_polynomials:55]
    from scipy.interpolate import CubicSpline
    # [sp-interpolate.splines_and_polynomials:56]
    x = np.linspace(0, 10, 71)
    # [sp-interpolate.splines_and_polynomials:57]
    y = np.sin(x)
    # [sp-interpolate.splines_and_polynomials:58]
    spl = CubicSpline(x, y)
    # [sp-interpolate.splines_and_polynomials:62]
    dspl = spl.derivative()
    # [sp-interpolate.splines_and_polynomials:69]
    print(dspl(1.1), spl(1.1, nu=1))
    print(dspl(1.1).tolist(), spl(1.1, nu=1).tolist())
    # [sp-interpolate.splines_and_polynomials:75]
    print(dspl.roots() / np.pi)
    print(dspl.roots().tolist())
    # [sp-interpolate.splines_and_polynomials:86]
    print(dspl.roots(extrapolate=False) / np.pi)
    print(dspl.roots(extrapolate=False).tolist())
    # [sp-interpolate.splines_and_polynomials:93]
    print(dspl.solve(0.5, extrapolate=False) / np.pi)
    print(dspl.solve(.5, extrapolate=False).tolist())
    # [sp-interpolate.splines_and_polynomials:103]
    from scipy.special import ellipk
    # [sp-interpolate.splines_and_polynomials:104]
    m = 0.5
    # [sp-interpolate.splines_and_polynomials:105]
    ellipk(m)  # special is outside the spline comparison
    # [sp-interpolate.splines_and_polynomials:111]
    from scipy.interpolate import PchipInterpolator
    # [sp-interpolate.splines_and_polynomials:112]
    x = np.linspace(0, np.pi/2, 70)
    # [sp-interpolate.splines_and_polynomials:113]
    y = (1 - m*np.sin(x)**2)**(-1/2)
    # [sp-interpolate.splines_and_polynomials:114]
    spl = PchipInterpolator(x, y)
    # [sp-interpolate.splines_and_polynomials:118]
    print(spl.integrate(0, np.pi/2))
    # [sp-interpolate.splines_and_polynomials:133]
    from scipy.interpolate import PchipInterpolator
    # [sp-interpolate.splines_and_polynomials:134]
    m = np.linspace(0, 0.9, 11)
    # [sp-interpolate.splines_and_polynomials:135]
    x = np.linspace(0, np.pi/2, 70)
    # [sp-interpolate.splines_and_polynomials:136]
    y = 1 / np.sqrt(1 - m[:, None]*np.sin(x)**2)
    # [sp-interpolate.splines_and_polynomials:141]
    spl = PchipInterpolator(x, y, axis=1)  # the default is axis=0
    # [sp-interpolate.splines_and_polynomials:142]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.splines_and_polynomials:143]
    if plt is not None:
        plt.plot(m, spl.integrate(0, np.pi/2), '--')
    print(spl.integrate(0, np.pi/2).tolist())
    # [sp-interpolate.splines_and_polynomials:145]
    from scipy.special import ellipk
    # [sp-interpolate.splines_and_polynomials:146]
    if plt is not None:
        plt.plot(m, ellipk(m), 'o')
    # [sp-interpolate.splines_and_polynomials:147]
    if plt is not None:
        plt.legend(['`ellipk`', 'integrated piecewise polynomial'])
    # [sp-interpolate.splines_and_polynomials:148]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.splines_and_polynomials:160]
    x = np.linspace(0, 3/2, 7)
    # [sp-interpolate.splines_and_polynomials:161]
    y = np.sin(np.pi*x)
    # [sp-interpolate.splines_and_polynomials:162]
    from scipy.interpolate import make_interp_spline
    # [sp-interpolate.splines_and_polynomials:163]
    bspl = make_interp_spline(x, y, k=3)
    print(bspl.c.tolist())
    # [sp-interpolate.splines_and_polynomials:164]
    print(bspl.t)
    # [sp-interpolate.splines_and_polynomials:166]
    print(x)
    # [sp-interpolate.splines_and_polynomials:184]
    print(len(bspl.c))
    # [sp-interpolate.splines_and_polynomials:221]
    k = 3      # cubic splines
    # [sp-interpolate.splines_and_polynomials:222]
    t = [0., 1.4, 2., 3.1, 5.]   # internal knots
    # [sp-interpolate.splines_and_polynomials:223]
    t = np.r_[[0]*k, t, [5]*k]   # add boundary knots
    # [sp-interpolate.splines_and_polynomials:225]
    from scipy.interpolate import BSpline
    # [sp-interpolate.splines_and_polynomials:226]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.splines_and_polynomials:227]
    for j in [-2, -1, 0, 1, 2]:
        a, b = t[k+j], t[-k+j-1]
        xx = np.linspace(a, b, 101)
        bspl = BSpline.basis_element(t[k+j:-k+j])
        if plt is not None:
            plt.plot(xx, bspl(xx), label=f'j = {j}')
        print(j, bspl(xx).tolist())
    # [sp-interpolate.splines_and_polynomials:232]
    if plt is not None:
        plt.legend(loc='best')
    # [sp-interpolate.splines_and_polynomials:233]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.splines_and_polynomials:239]
    c = np.zeros(t.size - k - 1)
    # [sp-interpolate.splines_and_polynomials:240]
    c[-2] = 1
    # [sp-interpolate.splines_and_polynomials:241]
    b = BSpline(t, c, k)
    # [sp-interpolate.splines_and_polynomials:242]
    print(np.allclose(b(xx), bspl(xx)))
    # [sp-interpolate.splines_and_polynomials:268]
    t = [0., 0., 0., 0., 2., 3., 4., 6., 6., 6., 6.]
    # [sp-interpolate.splines_and_polynomials:272]
    xnew = [1, 2, 3]
    # [sp-interpolate.splines_and_polynomials:276]
    from scipy.interpolate import BSpline
except Exception as e:
    print(type(e).__name__, str(e))

try:
    # [sp-interpolate.1D:19]
    import numpy as np
    # [sp-interpolate.1D:20]
    x = np.linspace(0, 10, num=11)
    # [sp-interpolate.1D:21]
    y = np.cos(-x**2 / 9.0)
    # [sp-interpolate.1D:25]
    xnew = np.linspace(0, 10, num=1001)
    # [sp-interpolate.1D:26]
    ynew = np.interp(xnew, x, y)
    # [sp-interpolate.1D:30]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:31]
    if plt is not None:
        plt.plot(xnew, ynew, '-', label='linear interp')
    # [sp-interpolate.1D:32]
    if plt is not None:
        plt.plot(x, y, 'o', label='data')
    # [sp-interpolate.1D:33]
    if plt is not None:
        plt.legend(loc='best')
    # [sp-interpolate.1D:34]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:53]
    from scipy.interpolate import CubicSpline
    # [sp-interpolate.1D:54]
    spl = CubicSpline([1, 2, 3, 4, 5, 6], [1, 4, 8, 16, 25, 36])
    # [sp-interpolate.1D:55]
    print(spl(2.5))
    # [sp-interpolate.1D:64]
    from scipy.interpolate import CubicSpline
    # [sp-interpolate.1D:65]
    x = np.linspace(0, 10, num=11)
    # [sp-interpolate.1D:66]
    y = np.cos(-x**2 / 9.)
    # [sp-interpolate.1D:67]
    spl = CubicSpline(x, y)
    # [sp-interpolate.1D:69]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:70]
    if plt is not None:
        fig, ax = plt.subplots(4, 1, figsize=(5, 7))
    # [sp-interpolate.1D:71]
    xnew = np.linspace(0, 10, num=1001)
    # [sp-interpolate.1D:72]
    if plt is not None:
        ax[0].plot(xnew, spl(xnew))
    print(spl(xnew).tolist())
    # [sp-interpolate.1D:73]
    if plt is not None:
        ax[0].plot(x, y, 'o', label='data')
    # [sp-interpolate.1D:74]
    if plt is not None:
        ax[1].plot(xnew, spl(xnew, nu=1), '--', label='1st derivative')
    print(spl(xnew, nu=1).tolist())
    # [sp-interpolate.1D:75]
    if plt is not None:
        ax[2].plot(xnew, spl(xnew, nu=2), '--', label='2nd derivative')
    print(spl(xnew, nu=2).tolist())
    # [sp-interpolate.1D:76]
    if plt is not None:
        ax[3].plot(xnew, spl(xnew, nu=3), '--', label='3rd derivative')
    print(spl(xnew, nu=3).tolist())
    # [sp-interpolate.1D:77]
    if plt is not None:
        for j in range(4):
            ax[j].legend(loc='best')
    # [sp-interpolate.1D:79]
    if plt is not None:
        plt.tight_layout()
    # [sp-interpolate.1D:80]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:100]
    from scipy.interpolate import CubicSpline, PchipInterpolator, Akima1DInterpolator
    # [sp-interpolate.1D:101]
    x = np.array([1., 2., 3., 4., 4.5, 5., 6., 7., 8])
    # [sp-interpolate.1D:102]
    y = x**2
    # [sp-interpolate.1D:103]
    y[4] += 101
    # [sp-interpolate.1D:105]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:106]
    xx = np.linspace(1, 8, 51)
    # [sp-interpolate.1D:107]
    if plt is not None:
        plt.plot(xx, CubicSpline(x, y)(xx), '--', label='spline')
    print(CubicSpline(x, y)(xx).tolist())
    # [sp-interpolate.1D:108]
    if plt is not None:
        plt.plot(xx, Akima1DInterpolator(x, y)(xx), '-', label='Akima1D')
    print(Akima1DInterpolator(x, y)(xx).tolist())
    # [sp-interpolate.1D:109]
    if plt is not None:
        plt.plot(xx, PchipInterpolator(x, y)(xx), '-', label='pchip')
    print(PchipInterpolator(x, y)(xx).tolist())
    # [sp-interpolate.1D:110]
    if plt is not None:
        plt.plot(x, y, 'o')
    # [sp-interpolate.1D:111]
    if plt is not None:
        plt.legend()
    # [sp-interpolate.1D:112]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:125]
    x = np.linspace(0, 3/2, 7)
    # [sp-interpolate.1D:126]
    y = np.sin(np.pi*x)
    # [sp-interpolate.1D:131]
    from scipy.interpolate import make_interp_spline
    # [sp-interpolate.1D:132]
    bspl = make_interp_spline(x, y, k=3)
    # [sp-interpolate.1D:138]
    der = bspl.derivative()      # a BSpline representing the derivative
    # [sp-interpolate.1D:139]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:140]
    xx = np.linspace(0, 3/2, 51)
    # [sp-interpolate.1D:141]
    if plt is not None:
        plt.plot(xx, bspl(xx), '--', label=r'$\sin(\pi x)$ approx')
    print(bspl(xx).tolist())
    # [sp-interpolate.1D:142]
    if plt is not None:
        plt.plot(x, y, 'o', label='data')
    # [sp-interpolate.1D:143]
    if plt is not None:
        plt.plot(xx, der(xx)/np.pi, '--', label=r'$d \sin(\pi x)/dx / \pi$ approx')
    print((der(xx)/np.pi).tolist())
    # [sp-interpolate.1D:144]
    if plt is not None:
        plt.legend()
    # [sp-interpolate.1D:145]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:151]
    print(bspl.k, der.k)
    # [sp-interpolate.1D:173]
    from scipy.interpolate import make_interp_spline
    # [sp-interpolate.1D:174]
    x = np.linspace(0, 5, 11)
    # [sp-interpolate.1D:175]
    y = 2*x
    # [sp-interpolate.1D:176]
    spl = make_interp_spline(x, y, k=1)  # k=1: linear
    # [sp-interpolate.1D:177]
    print(spl([-1, 6]))
    # [sp-interpolate.1D:179]
    print(np.interp([-1, 6], x, y))
    # [sp-interpolate.1D:200]
    import numpy as np
    # [sp-interpolate.1D:201]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:202]
    from scipy.interpolate import make_interp_spline
    # [sp-interpolate.1D:203]
    n = 11
    # [sp-interpolate.1D:204]
    x = 2 * np.pi * np.arange(n) / n
    # [sp-interpolate.1D:205]
    print(x.shape)
    # [sp-interpolate.1D:207]
    y = np.stack((np.sin(x)**2, np.cos(x)), axis=1)
    # [sp-interpolate.1D:208]
    print(y.shape)
    # [sp-interpolate.1D:210]
    spl = make_interp_spline(x, y)
    # [sp-interpolate.1D:211]
    xv = np.linspace(0, 2*np.pi, 51)
    # [sp-interpolate.1D:212]
    if plt is not None:
        plt.plot(x, y, 'o')
    # [sp-interpolate.1D:213]
    if plt is not None:
        plt.plot(xv, spl(xv), '-')
    print(spl(xv).tolist())
    # [sp-interpolate.1D:214]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:267]
    x = [0, 1, 2, 3, 4, 5, 6]
    # [sp-interpolate.1D:268]
    y = [0, 0, 0, 9, 0, 0, 0]
    # [sp-interpolate.1D:269]
    p = np.stack((x, y))
    # [sp-interpolate.1D:270]
    print(p)
    # [sp-interpolate.1D:280]
    u_unif = x
    # [sp-interpolate.1D:293]
    dp = p[:, 1:] - p[:, :-1]      # 2-vector distances between points
    # [sp-interpolate.1D:294]
    l = (dp**2).sum(axis=0)        # squares of lengths of 2-vectors between points
    # [sp-interpolate.1D:295]
    u_chord = np.sqrt(l).cumsum()   # cumulative sums of 2-norms
    # [sp-interpolate.1D:296]
    u_chord = np.r_[0, u_chord]      # the first point is parameterized at zero
    # [sp-interpolate.1D:303]
    u_c = np.r_[0, np.cumsum((dp**2).sum(axis=0)**0.25)]
    # [sp-interpolate.1D:307]
    from scipy.interpolate import make_interp_spline
    # [sp-interpolate.1D:308]
    if plt is not None:
        import matplotlib.pyplot as plt
    # [sp-interpolate.1D:309]
    if plt is not None:
        fig, ax = plt.subplots(1, 3, figsize=(8, 3))
    # [sp-interpolate.1D:310]
    parametrizations = ['uniform', 'chord length', 'centripetal']
    # [sp-interpolate.1D:312]
    for j, u in enumerate([u_unif, u_chord, u_c]):
        spl = make_interp_spline(u, p, axis=1)    # note p is a 2D array

        uu = np.linspace(u[0], u[-1], 51)
        xx, yy = spl(uu)

        if plt is not None:
            ax[j].plot(xx, yy, '--')
            ax[j].plot(p[0, :], p[1, :], 'o')
            ax[j].set_title(parametrizations[j])
        print(xx.tolist(), yy.tolist())
    # [sp-interpolate.1D:321]
    if plt is not None:
        plt.close("all")  # keep CLI figure filenames out of stdout
        plt.show()
    # [sp-interpolate.1D:475]
    from scipy.interpolate import CubicSpline
    # [sp-interpolate.1D:476]
    import numpy as np
    # [sp-interpolate.1D:477]
    spl = CubicSpline([0, 1, 2], [0, 1, 0], extrapolate=False)
    # [sp-interpolate.1D:478]
    x_eval = np.array([-1, 0.5, 3])
    # [sp-interpolate.1D:479]
    print(spl(x_eval))
    # [sp-interpolate.1D:481]
    print(spl(x_eval, extrapolate=True))
except Exception as e:
    print(type(e).__name__, str(e))
