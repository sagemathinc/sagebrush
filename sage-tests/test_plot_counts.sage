# Sage 10.10. Count the primitives and check the data they actually plot.
import sys
sys.tracebacklimit = int(0)

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def grid(fill):
    g = contour_plot(lambda a, b: a*b, (-1, 1), (-2, 2),
                     plot_points=(11, 9), contours=[-1, 0, 1], fill=fill)
    return (g, g[0], len(g + g))

row("bands", lambda: grid(True))
row("lines", lambda: grid(False))
row("empty level", lambda: contour_plot(lambda a,b: a+b, (0,1), (0,1), contours=[3], fill=False))

def phase():
    z = var('z')
    g = complex_plot(z, (-1,1), (-1,1), plot_points=3)
    data = g[0].rgb_data
    return (g, g[0], g.aspect_ratio(), [[int(1000*t) for t in data[i,j]]
            for i,j in [(1,1),(1,2),(2,1),(1,0),(0,1),(0,2)]])

row("phase", phase)
row("pole", lambda: list(map(int, complex_plot(lambda z: 1/z, (-1,1), (-1,1), plot_points=3)[0].rgb_data[1,1])))
row("complex cos", lambda: complex_plot(abs(cos(x^2)), (-1,1), (0,2), plot_points=(8,5))[0])
row("zero width", lambda: complex_plot(x, (0,0), (-1,1)))

def polar():
    g = polar_plot([2, 1+2*cos(x)], (x,0,pi), plot_points=12)
    return g, g.aspect_ratio(), [int(p.xdata[0]) for p in g]

row("polar", polar)
row("polar fill", lambda: polar_plot((x,x^2), (0,1), fill=True))
row("polar empty", lambda: polar_plot([], (0,1)))

def frames():
    a = animate([[x, x^k] for k in (2,3)], xmin=-2, xmax=3, ymin=-1, ymax=4, figsize=[5,3])
    print(a, a[1])
    # The CLI also prints the saved SVG path on show(), tested with the renderer.
    # Sage's GIF save also prints its converter's message (with an absolute
    # path) to stdout: keep only the exception class.
    import contextlib, io
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            a.save('missing-directory/frames.gif')
    except OSError as e:
        return type(e).__name__

row("frames", frames)

def fourier():
    low(x) = -1
    high(x) = 1
    f = piecewise([((-pi,0),low), ((0,pi),high)])
    s = f.fourier_series_partial_sum(4, pi)
    return f(-1), f(1), (s*pi).subs(x=pi/2), plot(s, (-2,2)) + plot(sin(x), (-2,2))

row("Fourier", fourier)

def solutions():
    v = function('v')(x)
    eq = (x*diff(v,x) == 2*v + x^3)
    curves = [desolve(eq, [v,x], ics=[1,b]) for b in srange(-2,2,0.2)]
    return desolve(eq,[v,x]), curves[0], curves[11], desolve(eq,[v,x],ics=[-1,0]), plot(curves,(-1,1))

row("initial values", solutions)

def family():
    u = function('u')(x)
    assume(x > 0)
    try:
        eq = x^2*diff(u,x) == sqrt(x^2*u^2 + x^2)
        a = desolve(eq,u)
        c = a.variables()[0]
        b = a._maxima_().ev(logarc=True).sage().solve(u)[0]
        q = ((x-b*c)^2).solve(u)[0].rhs()
        return a, (x*q).subs({x:3,c:1}), sum(plot((x*q).subs({c:k}), (x,1,3)) for k in range(1,20))
    finally:
        forget(x > 0)

row("family", family)

def endpoints():
    return (srange(0.1,0.4,0.1), list(xsrange(0.1,0.4,0.1)),
            list(xsrange(0.4,0.1,-0.1)), len(srange(0,1,0.1)),
            [len(srange(0,b,1)) for b in (3.00001,3.000011,3000001/1000000)])

row("open ranges", endpoints)

def reversed_grid():
    z = var('z')
    return [tuple(int(d[k]) for k in ('xmin','xmax','ymin','ymax'))
            for fill in (False, True)
            for d in [contour_plot(x+z,(x,1,0),(z,2,-1),plot_points=(3,5),
                                   contours=[1],fill=fill).get_minmax_data()]]

row("reversed grid", reversed_grid)

def periods():
    return ([piecewise([((-b,b),1)],var=x).fourier_series_partial_sum(2,1)
             for b in (2,3)], piecewise([((-2,2),x)],var=x).fourier_series_partial_sum(1,1))

row("periods", periods)
row("default period", lambda: piecewise([((-1,1),x)],var=x).fourier_series_partial_sum(1))
row("invalid period", lambda: piecewise([((-1,1),1)],var=x).fourier_series_partial_sum(2,2))

def harmonic():
    h = piecewise([((-pi,pi),sin(x))],var=x)
    s = h.fourier_series_partial_sum(1,pi)
    return s, len(plot(s,(-3,3),plot_points=11)), h.fourier_series_partial_sum(2)

row("harmonic", harmonic)

def definite():
    h = piecewise([((-1,1),x^2)],var=x)
    j = piecewise([((-1,0),1),((0,1),x)],var=x)
    return integrate(h,x,0,1/2), h.integral(x,0,1/2), j.integral(x,1/2,-1/2)

row("piece integrals", definite)
row("open boundary", lambda: piecewise([((-1,1),x)],var=x).integral(x,0,1))
row("callable piece", lambda: piecewise([((0,2),lambda t:t+1)])(1))
row("named point", lambda: piecewise([((-1,1),x)],var=x)(x=1/2))
row("nested logarc", lambda: 'arcsinh' in str(arcsinh(arcsinh(x))._maxima_().ev(logarc=True).sage()))

def pixels(f):
    data = complex_plot(f,(-1,1),(-1,1),plot_points=3)[0].rgb_data
    return [[int(1000*t+1/2) for t in data[i,j]] for i,j in [(1,2),(2,1),(1,0)]]

z = var('z')
row("argument", lambda: pixels(arg(z)))
row("shifted argument", lambda: pixels(arg(z+1)+1))
row("complex callable", lambda: pixels(lambda t:t.real()))
row("callback error", lambda: pixels(lambda t:float('invalid')))
row("duplicate ranges", lambda: complex_plot(z,(z,-1,1),(z,-1,1),plot_points=3))

def polar_styles():
    g = polar_plot([1,2],(x,0,pi),color=(1,0,0),legend_label="curve",linestyle=['-','--'])
    return [(p.options()['rgbcolor'], p.options()['legend_label'], p.options()['linestyle']) for p in g]

row("polar styles", polar_styles)

def indexed():
    g = polar_plot([1,2],(x,0,pi),fill={0:[1]},plot_points=2,adaptive_recursion=0,randomize=False)
    h = polar_plot([1,2],(x,0,pi),color=['red'],legend_label=['red'])
    return len(g), list(g[0].xdata), len(h), [p.options()['legend_label'] for p in h]

row("polar indices", indexed)
row("frame sums", lambda: ((animate([x])+animate([x^2]))[0],
                           (animate([[x]])+animate([[x^2]]))[0]))
row("float period", lambda: piecewise([((-1,1),x)],var=x).fourier_series_partial_sum(1,0.5))

def branch(f):
    data = complex_plot(f,(0,2),(-1,1),plot_points=3)[0].rgb_data
    return [[int(1000*t+1/2) for t in data[i,j]] for i,j in [(0,0),(1,0),(2,0),(1,1)]]

row("negative magnitude", lambda: branch(arg(-abs(z))))
row("shifted square root", lambda: branch(sqrt(z^2-1)))
row("square phase", lambda: branch(arg(z^2)))
row("fourth power phase", lambda: branch(arg(-z^4)))
row("product phase", lambda: branch(arg(-z*abs(z))))
row("negative coefficient", lambda: branch(arg(-2*abs(z))))
row("nested phase", lambda: branch(arg(arg(-abs(z)))))

def automatic_polar():
    g = polar_plot([1,2,x,x^2,sin(x)],(x,0,pi),legend_label='automatic',
                   color='automatic',linestyle='automatic',plot_points=3)
    return [(p.options()['legend_label'], p.options()['rgbcolor'].html_color(),
             p.options()['linestyle']) for p in g]

row("automatic polar", automatic_polar)
row("automatic labels", lambda: [p.options()['legend_label'] for p in
    polar_plot([1,2],(x,0,pi),legend_label='automatic')])

def polar_thickness():
    import tempfile
    g = polar_plot([1,2],(x,0,pi),thickness=[1,2])
    print(len(g), [p.options()['thickness'] for p in g])
    with tempfile.TemporaryDirectory() as d:
        try:
            g.save(d + '/thick.svg')
        except TypeError as e:
            return type(e).__name__

row("polar thickness", polar_thickness)
