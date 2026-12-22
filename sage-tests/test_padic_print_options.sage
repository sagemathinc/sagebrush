# show_prec and print_sep (they were ignored), and print_pos=False over the 2-adics.
def show(label, f):
    try:
        print(label, '|', f())
    except (TypeError, ValueError) as e:
        print(label, '|', type(e).__name__, e)
for show_prec in (None, True, False, 'none', 'bigoh', 'dots', 'junk'):
    for mode in ('series', 'val-unit', 'terse', 'digits', 'bars'):
        def f():
            A = Qp(3, 4, print_mode=mode, show_prec=show_prec)
            return [A(5), A(9), A(1/3), A(5/9), A(0), A(0, 2), A(0, 0), A(0, -2), A(1, 1), A(-1), A(81*7)]
        show('%s %s' % (mode, show_prec), f)
show('bars', lambda: [str(Qp(3, 4, print_mode='bars', show_prec=False)(c)) for c in (1/9, 1/27, 1 + 1/9)])
show('separators', lambda: [str(Qp(3, 3, print_mode='bars', print_sep=s)(1/3)) for s in (':', '.', '|', '')])
show('terms', lambda: Qp(3, 2, print_mode='bars', print_max_terms=1)(4))
show('terms', lambda: Zp(2, 2, print_mode='digits', print_max_terms=1)(1))
A = Zp(3, 4, show_prec=False); B = Zp(3, 4)
print(A(1) + B(1), B(1) + A(1), A(1) + 1, A(1)*B(1), A == B, A.fraction_field()(1/3), A(9).add_bigoh(3))
print(PowerSeriesRing(A, 't')([1, 2]), latex(A(5)))
for mode in ('series', 'val-unit', 'terse'):
    for p in (2, 3, 5):
        R = Zp(p, 3, print_mode=mode, print_pos=False)
        print(mode, p, [R(k) for k in (0, 1, 2, 3, 4, 5, 6, 7, 62, 63, -62, 120, -1, -5)])
