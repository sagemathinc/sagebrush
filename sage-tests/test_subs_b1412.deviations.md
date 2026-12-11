# test_subs_b1412: recorded deviations from Sage 10.10

- Line 2, `(len({p: 1, x: 2}), x.subs({p: 1, x: 2}))` with `p = polygen(QQ, 'x')`: Sage 10.10 gives `(2, 1)`. Ours
  gives `(1, 2)`. In Sage, `p == x` is True but the two hash differently, so the dict keeps both keys; Python's rule
  that equal objects hash alike, which Sagebrush keeps on purpose (`t == SR(t)` with equal hashes, an earlier review's
  fix), makes them one key whose value is the last one, 2.
- Line 5, `integral(y*f(x), x, 0, 1, hold=True).subs({y: x})`: Sage 10.10 gives `integrate(x*f(x), x, 0, 1)`, which
  captures the substituted x as the bound variable (a different integral). Ours renames the bound variable first:
  `integrate(x*f(x1), x1, 0, 1)`, the same integral with x free.
- Line 18, `gamma(x).subs({x: RDF(0.5)})`: Sage 10.10 gives `1.772453850905516` (GSL's gamma); ours gives
  `1.7724538509055159`, the double nearest $\sqrt{\pi}$. They differ in the last bit.
