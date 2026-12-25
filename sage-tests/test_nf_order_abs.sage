# abs of number field and order elements, with and without a precision and an embedding index.
def _r(t, f):
    try: v = f(); v = '%s   %s' % (v, parent(v))
    except Exception as e: v = type(e).__name__
    print(t, ' => ', v)
x = polygen(QQ)
Ks = [('Q2', QuadraticField(2, 'r')), ('Qm5', QuadraticField(-5, 'a')), ('nf', NumberField(x^2+5, 'a')), ('nf2', NumberField(x^2-2, 'a')), ('cub', NumberField(x^3-2, 'c', embedding=1.26)), ('cub0', NumberField(x^3-2, 'c')), ('cyc', CyclotomicField(5))]
for n, K in Ks:
    O = K.maximal_order(); g = K.gen()
    for m, e in (('1-g', 1-g), ('1+g', 1+g), ('-3', K(-3)), ('0', K(0))):
        for k, w in (('K', e), ('O', O(e))):
            for s, f in (('abs()', lambda: w.abs()), ('prec=80', lambda: w.abs(prec=80)), ('prec=53', lambda: w.abs(prec=53)), ('80', lambda: w.abs(80)), ('i=0', lambda: w.abs(i=0)), ('i=1', lambda: w.abs(i=1)), ('80,1', lambda: w.abs(80, 1)), ('80,None', lambda: w.abs(80, None)), ('prec=0', lambda: w.abs(prec=0)), ('i=9', lambda: w.abs(i=9))):
                if (k, s) != ('O', 'abs()'): _r('%s %s(%s) %s' % (n, k, m, s), f)
for n, K in Ks[:2] + Ks[3:4]:
    for e in (1 - K.gen(), K(-3)): _r('%s abs(O(%s))' % (n, e), lambda: abs(K.maximal_order()(e)))
for n, K in Ks[:2] + Ks[4:5]: _r('%s O(1-g).n(80)' % n, lambda: K.maximal_order()(1 - K.gen()).n(80))
