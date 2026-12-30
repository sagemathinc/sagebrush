# What counts as a size of a named graph, and De Bruijn digraphs: every row prints one line, the same in both runtimes
def row(text, f):
    try:
        r = f()
    except Exception as e:
        r = type(e).__name__
    print(text, '->', r)
def full(G):
    p = G.get_pos()
    return (str(G.name()), G.vertices(sort=False), G.edges(sort=True, labels=False), None if p is None else [(v, tuple(map(float, p[v]))) for v in G])
def short(G):
    return (str(G.name()), int(G.order()), int(G.size()))
x = SR.var('x')
sizes = [('CycleGraph(%s)', graphs.CycleGraph), ('CompleteGraph(%s)', graphs.CompleteGraph), ('StarGraph(%s)', graphs.StarGraph),
         ('PathGraph(%s)', graphs.PathGraph), ('WheelGraph(%s)', graphs.WheelGraph), ('Circuit(%s)', digraphs.Circuit),
         ('CompleteBipartiteGraph(%s, 3)', lambda a: graphs.CompleteBipartiteGraph(a, 3)),
         ('CompleteBipartiteGraph(3, %s)', lambda a: graphs.CompleteBipartiteGraph(3, a)),
         ('KneserGraph(%s, 1)', lambda a: graphs.KneserGraph(a, 1)), ('Grid2dGraph(%s, 2)', lambda a: graphs.Grid2dGraph(a, 2)),
         ('Grid2dGraph(2, %s)', lambda a: graphs.Grid2dGraph(2, a)), ('CubeGraph(%s)', graphs.CubeGraph),
         ('RandomGNP(%s, 0)', lambda a: graphs.RandomGNP(a, 0)), ('RandomDirectedGNC(%s)', digraphs.RandomDirectedGNC)]
# no sizes (Sage's KneserGraph takes 5/2, a difference)
for t, a in [('2.5', 2.5), ('3.0', 3.0), ('5/2', 5/2), ("'3'", '3'), ('None', None), ('float(3)', float(3)), ('RDF(3)', RDF(3)), ('[1, 2]', [1, 2]),
             ('x', x), ('SR(5/2)', SR(5/2)), ('pi', pi), ('sqrt(10)', sqrt(10)), ('oo', oo), ('float(nan)', float('nan')), ('RR(3)', RR(3)), ('AA(3)', AA(3))]:
    for text, f in sizes:
        if (text[:6], t) != ('Kneser', '5/2'):
            row(text % t, lambda: short(f(a)))
# sizes: the whole graph, as before
for text, f in sizes[:8]:
    for t, a in [('-1', -1), ('0', 0), ('1', 1), ('2', 2), ('3', 3), ('5', 5), ('int(4)', int(4))]:
        row(text % t, lambda: full(f(a)))
    if 'Path' not in text:
        for t, a in [('6/2', 6/2), ('SR(3)', SR(3)), ('(x + 1).subs(x=2)', (x + 1).subs(x=2)), ('GF(5)(3)', GF(5)(3))]:
            if (text[:12], t) != ('CompleteBipa', 'GF(5)(3)'):
                row(text % t, lambda: full(f(a)))
    row('order of ' + text % 'True', lambda: (int(f(True).order()), int(f(True).size())))
for text, f in sizes[9:12]:
    row(text % 'SR(3)', lambda: short(f(SR(3))))
row('KneserGraph(5, 2)', lambda: short(graphs.KneserGraph(5, 2)))
row('KneserGraph(5, 5/2)', lambda: short(graphs.KneserGraph(5, 5/2)))
row("KneserGraph(5, '2')", lambda: short(graphs.KneserGraph(5, '2')))
row('ClawGraph()', lambda: short(graphs.ClawGraph()))
# De Bruijn digraphs
def edges(*a, **k):
    return digraphs.DeBruijn(*a, **k).edges(sort=True)[:14]
def bruijn(k, n):
    D = digraphs.DeBruijn(k, n)
    return repr(D), D.vertices(sort=False)[:20], D.edges(sort=True)[:14]
for n in (0, 1, 2):
    for k in (0, 1, 2, 12):
        row('DeBruijn(%s, %s)' % (k, n), lambda: bruijn(k, n))
        row("DeBruijn(%s, %s, vertices='integers')" % (k, n), lambda: edges(k, n, vertices='integers'))
    for k in (True, False):
        row('edges of DeBruijn(%s, %s)' % (k, n), lambda: edges(k, n))
        row("DeBruijn(%s, %s, vertices='integers')" % (k, n), lambda: edges(k, n, vertices='integers'))
    for t, k in [('RDF(2)', RDF(2)), ('GF(5)(2)', GF(5)(2)), ('Zmod(6)(2)', Zmod(6)(2)), ('2.5', 2.5)]:
        row("DeBruijn(%s, %s, vertices='integers')" % (t, n), lambda: edges(k, n, vertices='integers'))
    for k in ('ab', ['AA', 'B'], [int(1), int(2)], range(3)):
        row('DeBruijn(%r, %s)' % (k, n), lambda: bruijn(k, n))
        row("DeBruijn(%r, %s, vertices='integers')" % (k, n), lambda: edges(k, n, vertices='integers'))
row("DeBruijn(-1, 1, vertices='integers')", lambda: edges(-1, 1, vertices='integers'))
row('DeBruijn(2, int(2))', lambda: bruijn(2, int(2)))
