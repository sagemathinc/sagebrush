# Generated from ../test_plot_counts.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_11 = Integer(11); _sage_const_9 = Integer(9); _sage_const_3 = Integer(3); _sage_const_1000 = Integer(1000); _sage_const_8 = Integer(8); _sage_const_5 = Integer(5); _sage_const_12 = Integer(12); _sage_const_4 = Integer(4); _sage_const_0p2 = RealNumber('0.2'); _sage_const_20 = Integer(20); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p4 = RealNumber('0.4'); _sage_const_3p00001 = RealNumber('3.00001'); _sage_const_3p000011 = RealNumber('3.000011'); _sage_const_3000001 = Integer(3000001); _sage_const_1000000 = Integer(1000000); _sage_const_0p5 = RealNumber('0.5')# Sage 10.10. Count the primitives and check the data they actually plot.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def row(label, fn):
    try:
        print(label, fn())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def grid(fill):
    g = contour_plot(lambda a, b: a*b, (-_sage_const_1 , _sage_const_1 ), (-_sage_const_2 , _sage_const_2 ),
                     plot_points=(_sage_const_11 , _sage_const_9 ), contours=[-_sage_const_1 , _sage_const_0 , _sage_const_1 ], fill=fill)
    return (g, g[_sage_const_0 ], len(g + g))

row("bands", lambda: grid(True))
row("lines", lambda: grid(False))
row("empty level", lambda: contour_plot(lambda a,b: a+b, (_sage_const_0 ,_sage_const_1 ), (_sage_const_0 ,_sage_const_1 ), contours=[_sage_const_3 ], fill=False))

def phase():
    z = var('z')
    g = complex_plot(z, (-_sage_const_1 ,_sage_const_1 ), (-_sage_const_1 ,_sage_const_1 ), plot_points=_sage_const_3 )
    data = g[_sage_const_0 ].rgb_data
    return (g, g[_sage_const_0 ], g.aspect_ratio(), [[int(_sage_const_1000 *t) for t in data[i,j]]
            for i,j in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 )]])

row("phase", phase)
row("pole", lambda: list(map(int, complex_plot(lambda z: _sage_const_1 /z, (-_sage_const_1 ,_sage_const_1 ), (-_sage_const_1 ,_sage_const_1 ), plot_points=_sage_const_3 )[_sage_const_0 ].rgb_data[_sage_const_1 ,_sage_const_1 ])))
row("complex cos", lambda: complex_plot(abs(cos(x**_sage_const_2 )), (-_sage_const_1 ,_sage_const_1 ), (_sage_const_0 ,_sage_const_2 ), plot_points=(_sage_const_8 ,_sage_const_5 ))[_sage_const_0 ])
row("zero width", lambda: complex_plot(x, (_sage_const_0 ,_sage_const_0 ), (-_sage_const_1 ,_sage_const_1 )))

def polar():
    g = polar_plot([_sage_const_2 , _sage_const_1 +_sage_const_2 *cos(x)], (x,_sage_const_0 ,pi), plot_points=_sage_const_12 )
    return g, g.aspect_ratio(), [int(p.xdata[_sage_const_0 ]) for p in g]

row("polar", polar)
row("polar fill", lambda: polar_plot((x,x**_sage_const_2 ), (_sage_const_0 ,_sage_const_1 ), fill=True))
row("polar empty", lambda: polar_plot([], (_sage_const_0 ,_sage_const_1 )))

def frames():
    a = animate([[x, x**k] for k in (_sage_const_2 ,_sage_const_3 )], xmin=-_sage_const_2 , xmax=_sage_const_3 , ymin=-_sage_const_1 , ymax=_sage_const_4 , figsize=[_sage_const_5 ,_sage_const_3 ])
    print(a, a[_sage_const_1 ])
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
    __tmp__=var("x"); low = symbolic_expression(-_sage_const_1 ).function(x)
    __tmp__=var("x"); high = symbolic_expression(_sage_const_1 ).function(x)
    f = piecewise([((-pi,_sage_const_0 ),low), ((_sage_const_0 ,pi),high)])
    s = f.fourier_series_partial_sum(_sage_const_4 , pi)
    return f(-_sage_const_1 ), f(_sage_const_1 ), (s*pi).subs(x=pi/_sage_const_2 ), plot(s, (-_sage_const_2 ,_sage_const_2 )) + plot(sin(x), (-_sage_const_2 ,_sage_const_2 ))

row("Fourier", fourier)

def solutions():
    v = function('v')(x)
    eq = (x*diff(v,x) == _sage_const_2 *v + x**_sage_const_3 )
    curves = [desolve(eq, [v,x], ics=[_sage_const_1 ,b]) for b in srange(-_sage_const_2 ,_sage_const_2 ,_sage_const_0p2 )]
    return desolve(eq,[v,x]), curves[_sage_const_0 ], curves[_sage_const_11 ], desolve(eq,[v,x],ics=[-_sage_const_1 ,_sage_const_0 ]), plot(curves,(-_sage_const_1 ,_sage_const_1 ))

row("initial values", solutions)

def family():
    u = function('u')(x)
    assume(x > _sage_const_0 )
    try:
        eq = x**_sage_const_2 *diff(u,x) == sqrt(x**_sage_const_2 *u**_sage_const_2  + x**_sage_const_2 )
        a = desolve(eq,u)
        c = a.variables()[_sage_const_0 ]
        b = a._maxima_().ev(logarc=True).sage().solve(u)[_sage_const_0 ]
        q = ((x-b*c)**_sage_const_2 ).solve(u)[_sage_const_0 ].rhs()
        return a, (x*q).subs({x:_sage_const_3 ,c:_sage_const_1 }), sum(plot((x*q).subs({c:k}), (x,_sage_const_1 ,_sage_const_3 )) for k in range(_sage_const_1 ,_sage_const_20 ))
    finally:
        forget(x > _sage_const_0 )

row("family", family)

def endpoints():
    return (srange(_sage_const_0p1 ,_sage_const_0p4 ,_sage_const_0p1 ), list(xsrange(_sage_const_0p1 ,_sage_const_0p4 ,_sage_const_0p1 )),
            list(xsrange(_sage_const_0p4 ,_sage_const_0p1 ,-_sage_const_0p1 )), len(srange(_sage_const_0 ,_sage_const_1 ,_sage_const_0p1 )),
            [len(srange(_sage_const_0 ,b,_sage_const_1 )) for b in (_sage_const_3p00001 ,_sage_const_3p000011 ,_sage_const_3000001 /_sage_const_1000000 )])

row("open ranges", endpoints)

def reversed_grid():
    z = var('z')
    return [tuple(int(d[k]) for k in ('xmin','xmax','ymin','ymax'))
            for fill in (False, True)
            for d in [contour_plot(x+z,(x,_sage_const_1 ,_sage_const_0 ),(z,_sage_const_2 ,-_sage_const_1 ),plot_points=(_sage_const_3 ,_sage_const_5 ),
                                   contours=[_sage_const_1 ],fill=fill).get_minmax_data()]]

row("reversed grid", reversed_grid)

def periods():
    return ([piecewise([((-b,b),_sage_const_1 )],var=x).fourier_series_partial_sum(_sage_const_2 ,_sage_const_1 )
             for b in (_sage_const_2 ,_sage_const_3 )], piecewise([((-_sage_const_2 ,_sage_const_2 ),x)],var=x).fourier_series_partial_sum(_sage_const_1 ,_sage_const_1 ))

row("periods", periods)
row("default period", lambda: piecewise([((-_sage_const_1 ,_sage_const_1 ),x)],var=x).fourier_series_partial_sum(_sage_const_1 ))
row("invalid period", lambda: piecewise([((-_sage_const_1 ,_sage_const_1 ),_sage_const_1 )],var=x).fourier_series_partial_sum(_sage_const_2 ,_sage_const_2 ))

def harmonic():
    h = piecewise([((-pi,pi),sin(x))],var=x)
    s = h.fourier_series_partial_sum(_sage_const_1 ,pi)
    return s, len(plot(s,(-_sage_const_3 ,_sage_const_3 ),plot_points=_sage_const_11 )), h.fourier_series_partial_sum(_sage_const_2 )

row("harmonic", harmonic)

def definite():
    h = piecewise([((-_sage_const_1 ,_sage_const_1 ),x**_sage_const_2 )],var=x)
    j = piecewise([((-_sage_const_1 ,_sage_const_0 ),_sage_const_1 ),((_sage_const_0 ,_sage_const_1 ),x)],var=x)
    return integrate(h,x,_sage_const_0 ,_sage_const_1 /_sage_const_2 ), h.integral(x,_sage_const_0 ,_sage_const_1 /_sage_const_2 ), j.integral(x,_sage_const_1 /_sage_const_2 ,-_sage_const_1 /_sage_const_2 )

row("piece integrals", definite)
row("open boundary", lambda: piecewise([((-_sage_const_1 ,_sage_const_1 ),x)],var=x).integral(x,_sage_const_0 ,_sage_const_1 ))
row("callable piece", lambda: piecewise([((_sage_const_0 ,_sage_const_2 ),lambda t:t+_sage_const_1 )])(_sage_const_1 ))
row("named point", lambda: piecewise([((-_sage_const_1 ,_sage_const_1 ),x)],var=x)(x=_sage_const_1 /_sage_const_2 ))
row("nested logarc", lambda: 'arcsinh' in str(arcsinh(arcsinh(x))._maxima_().ev(logarc=True).sage()))

def pixels(f):
    data = complex_plot(f,(-_sage_const_1 ,_sage_const_1 ),(-_sage_const_1 ,_sage_const_1 ),plot_points=_sage_const_3 )[_sage_const_0 ].rgb_data
    return [[int(_sage_const_1000 *t+_sage_const_1 /_sage_const_2 ) for t in data[i,j]] for i,j in [(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_0 )]]

z = var('z')
row("argument", lambda: pixels(arg(z)))
row("shifted argument", lambda: pixels(arg(z+_sage_const_1 )+_sage_const_1 ))
row("complex callable", lambda: pixels(lambda t:t.real()))
row("callback error", lambda: pixels(lambda t:float('invalid')))
row("duplicate ranges", lambda: complex_plot(z,(z,-_sage_const_1 ,_sage_const_1 ),(z,-_sage_const_1 ,_sage_const_1 ),plot_points=_sage_const_3 ))

def polar_styles():
    g = polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),color=(_sage_const_1 ,_sage_const_0 ,_sage_const_0 ),legend_label="curve",linestyle=['-','--'])
    return [(p.options()['rgbcolor'], p.options()['legend_label'], p.options()['linestyle']) for p in g]

row("polar styles", polar_styles)

def indexed():
    g = polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),fill={_sage_const_0 :[_sage_const_1 ]},plot_points=_sage_const_2 ,adaptive_recursion=_sage_const_0 ,randomize=False)
    h = polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),color=['red'],legend_label=['red'])
    return len(g), list(g[_sage_const_0 ].xdata), len(h), [p.options()['legend_label'] for p in h]

row("polar indices", indexed)
row("frame sums", lambda: ((animate([x])+animate([x**_sage_const_2 ]))[_sage_const_0 ],
                           (animate([[x]])+animate([[x**_sage_const_2 ]]))[_sage_const_0 ]))
row("float period", lambda: piecewise([((-_sage_const_1 ,_sage_const_1 ),x)],var=x).fourier_series_partial_sum(_sage_const_1 ,_sage_const_0p5 ))

def branch(f):
    data = complex_plot(f,(_sage_const_0 ,_sage_const_2 ),(-_sage_const_1 ,_sage_const_1 ),plot_points=_sage_const_3 )[_sage_const_0 ].rgb_data
    return [[int(_sage_const_1000 *t+_sage_const_1 /_sage_const_2 ) for t in data[i,j]] for i,j in [(_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_0 ),(_sage_const_2 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_1 )]]

row("negative magnitude", lambda: branch(arg(-abs(z))))
row("shifted square root", lambda: branch(sqrt(z**_sage_const_2 -_sage_const_1 )))
row("square phase", lambda: branch(arg(z**_sage_const_2 )))
row("fourth power phase", lambda: branch(arg(-z**_sage_const_4 )))
row("product phase", lambda: branch(arg(-z*abs(z))))
row("negative coefficient", lambda: branch(arg(-_sage_const_2 *abs(z))))
row("nested phase", lambda: branch(arg(arg(-abs(z)))))

def automatic_polar():
    g = polar_plot([_sage_const_1 ,_sage_const_2 ,x,x**_sage_const_2 ,sin(x)],(x,_sage_const_0 ,pi),legend_label='automatic',
                   color='automatic',linestyle='automatic',plot_points=_sage_const_3 )
    return [(p.options()['legend_label'], p.options()['rgbcolor'].html_color(),
             p.options()['linestyle']) for p in g]

row("automatic polar", automatic_polar)
row("automatic labels", lambda: [p.options()['legend_label'] for p in
    polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),legend_label='automatic')])

def polar_thickness():
    import tempfile
    g = polar_plot([_sage_const_1 ,_sage_const_2 ],(x,_sage_const_0 ,pi),thickness=[_sage_const_1 ,_sage_const_2 ])
    print(len(g), [p.options()['thickness'] for p in g])
    with tempfile.TemporaryDirectory() as d:
        try:
            g.save(d + '/thick.svg')
        except TypeError as e:
            return type(e).__name__

row("polar thickness", polar_thickness)