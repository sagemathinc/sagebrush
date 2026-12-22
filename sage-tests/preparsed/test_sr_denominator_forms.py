# Generated from ../test_sr_denominator_forms.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_256 = Integer(256); _sage_const_303 = Integer(303); _sage_const_350 = Integer(350); _sage_const_397 = Integer(397); _sage_const_3 = Integer(3); _sage_const_247 = Integer(247); _sage_const_2 = Integer(2); _sage_const_248 = Integer(248); _sage_const_249 = Integer(249); _sage_const_250 = Integer(250); _sage_const_251 = Integer(251); _sage_const_252 = Integer(252); _sage_const_253 = Integer(253); _sage_const_254 = Integer(254); _sage_const_255 = Integer(255); _sage_const_257 = Integer(257); _sage_const_258 = Integer(258); _sage_const_259 = Integer(259); _sage_const_260 = Integer(260); _sage_const_262 = Integer(262); _sage_const_264 = Integer(264); _sage_const_265 = Integer(265); _sage_const_266 = Integer(266); _sage_const_279 = Integer(279); _sage_const_4 = Integer(4); _sage_const_280 = Integer(280); _sage_const_285 = Integer(285); _sage_const_286 = Integer(286); _sage_const_289 = Integer(289); _sage_const_290 = Integer(290); _sage_const_294 = Integer(294); _sage_const_295 = Integer(295); _sage_const_296 = Integer(296); _sage_const_297 = Integer(297); _sage_const_298 = Integer(298); _sage_const_299 = Integer(299); _sage_const_300 = Integer(300); _sage_const_301 = Integer(301); _sage_const_302 = Integer(302); _sage_const_304 = Integer(304); _sage_const_305 = Integer(305); _sage_const_306 = Integer(306); _sage_const_307 = Integer(307); _sage_const_309 = Integer(309); _sage_const_311 = Integer(311); _sage_const_312 = Integer(312); _sage_const_313 = Integer(313); _sage_const_326 = Integer(326); _sage_const_327 = Integer(327); _sage_const_332 = Integer(332); _sage_const_333 = Integer(333); _sage_const_336 = Integer(336); _sage_const_337 = Integer(337); _sage_const_341 = Integer(341); _sage_const_6 = Integer(6); _sage_const_342 = Integer(342); _sage_const_343 = Integer(343); _sage_const_344 = Integer(344); _sage_const_345 = Integer(345); _sage_const_346 = Integer(346); _sage_const_347 = Integer(347); _sage_const_348 = Integer(348); _sage_const_349 = Integer(349); _sage_const_351 = Integer(351); _sage_const_352 = Integer(352); _sage_const_353 = Integer(353); _sage_const_354 = Integer(354); _sage_const_356 = Integer(356); _sage_const_358 = Integer(358); _sage_const_359 = Integer(359); _sage_const_360 = Integer(360); _sage_const_373 = Integer(373); _sage_const_374 = Integer(374); _sage_const_379 = Integer(379); _sage_const_380 = Integer(380); _sage_const_383 = Integer(383); _sage_const_384 = Integer(384); _sage_const_388 = Integer(388); _sage_const_389 = Integer(389); _sage_const_390 = Integer(390); _sage_const_391 = Integer(391); _sage_const_392 = Integer(392); _sage_const_393 = Integer(393); _sage_const_394 = Integer(394); _sage_const_395 = Integer(395); _sage_const_396 = Integer(396); _sage_const_398 = Integer(398); _sage_const_399 = Integer(399); _sage_const_400 = Integer(400); _sage_const_401 = Integer(401); _sage_const_403 = Integer(403); _sage_const_405 = Integer(405); _sage_const_406 = Integer(406); _sage_const_407 = Integer(407); _sage_const_430 = Integer(430); _sage_const_431 = Integer(431); _sage_const_435 = Integer(435); _sage_const_437 = Integer(437); _sage_const_438 = Integer(438); _sage_const_439 = Integer(439); _sage_const_440 = Integer(440); _sage_const_8 = Integer(8)# Variable rows of test_sweep_basics, numbered by original stdout line.
# Each tuple records a frequency and the simultaneous Sage 10.10 results
# from five fresh processes. Count modes per matrix, since reversing a
# pair changes the row fold but cannot change the input to the sum.
# When both frequency and content tie, list the version retaining
# the expanded multivariate sum without residual divisions first.
try:
    import _capacity
except ImportError:
    deterministic = False
else:
    deterministic = True

x, y = var('x y')
R = QQ['x,y']
K = R.fraction_field()
X, Y = R.gens()

def rational_function(s):
    # Work in QQ(x,y), independently of SR denominator and factor.
    return K(sage_eval(s, locals=dict(x=K(X), y=K(Y))))

def clears(D, entries):
    return all((D*m).denominator() == _sage_const_1  for m in entries)

def verify(row, result, observations, expect_missing_x):
    counts = {}
    for n, form in observations:
        counts[form] = counts.get(form, _sage_const_0 ) + n
    entries = [rational_function(str(m)) for m in row]
    D = rational_function(result)
    if not clears(D, entries):
        return False
    rank = {}
    for form, n in counts.items():
        f = rational_function(form)
        ratio = D / f
        # Run 2 dropped one x in both folds on four reverse rows. Keep
        # the samples and verify that the missing factor is exactly x.
        if expect_missing_x and not ratio.numerator().is_constant():
            if n != _sage_const_1  or clears(f, entries) or not clears(X*f, entries):
                return False
            expect_missing_x = False
            ratio = ratio / X
        if ratio.denominator() != _sage_const_1  or not ratio.numerator().is_constant() or ratio == _sage_const_0 :
            return False
        # For proportional polynomials |D/f| is the ratio of contents.
        rank[form] = (n, abs(ratio.numerator().constant_coefficient()))
    return not expect_missing_x and (not deterministic or result == max(rank, key=rank.get))

def check(line, matrices, *observed):
    try:
        # Sage validates the recorded samples against their first tuple.
        # Only Sagebrush must reproduce a deterministic choice.
        results = observed[_sage_const_0 ][_sage_const_1 :]
        if deterministic:
            results = tuple(str(matrix(SR, [row]).denominator()) for row in matrices)
        ok = results in [obs[_sage_const_1 :] for obs in observed]
        for j, row in enumerate(matrices):
            observations = [(obs[_sage_const_0 ], obs[j+_sage_const_1 ]) for obs in observed]
            missing_x = j > _sage_const_0  and line in (_sage_const_256 , _sage_const_303 , _sage_const_350 , _sage_const_397 )
            ok = ok and verify(row, results[j], observations, missing_x)
        print(line, "PASS" if ok else "FAIL " + repr(results))
    except Exception as err:
        print(line, "FAIL", type(err).__name__, str(err))

def grid(line, p, q, *observed):
    u, v = _sage_const_1 /p, _sage_const_1 /q
    check(line, [[u+v], [u, v], [u, v, _sage_const_1 /(_sage_const_3 *x)]], *observed)

grid(_sage_const_247 , _sage_const_2 *x, _sage_const_2 *(x**_sage_const_2 +x),
    (_sage_const_3 , '4*(x + 1)*x', '4*x^2 + 4*x', '12*x^2 + 12*x'),
    (_sage_const_2 , '2*x^2 + 2*x', '4*x^2 + 4*x', '12*x^2 + 12*x'))
grid(_sage_const_248 , _sage_const_2 *(x**_sage_const_2 +x), _sage_const_2 *x,
    (_sage_const_3 , '4*(x + 1)*x', '4*x^2 + 4*x', '12*x^2 + 12*x'),
    (_sage_const_2 , '2*x^2 + 2*x', '4*x^2 + 4*x', '12*x^2 + 12*x'))
grid(_sage_const_249 , _sage_const_2 *x**_sage_const_2 , _sage_const_2 *(x**_sage_const_2 +x),
    (_sage_const_3 , '4*(x + 1)*x^2', '4*(x^2 + x)*x', '12*(x^2 + x)*x'),
    (_sage_const_2 , '4*(x^2 + x)*x', '4*(x^2 + x)*x', '12*(x^2 + x)*x'))
grid(_sage_const_250 , _sage_const_2 *(x**_sage_const_2 +x), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_3 , '4*(x + 1)*x^2', '4*(x^2 + x)*x', '12*(x^2 + x)*x'),
    (_sage_const_2 , '4*(x^2 + x)*x', '4*(x^2 + x)*x', '12*(x^2 + x)*x'))
grid(_sage_const_251 , _sage_const_2 *x**_sage_const_2 , _sage_const_2 *(x**_sage_const_3 +x**_sage_const_2 ),
    (_sage_const_3 , '4*(x + 1)*x^2', '4*x^3 + 4*x^2', '12*x^3 + 12*x^2'),
    (_sage_const_2 , '2*x^3 + 2*x^2', '4*x^3 + 4*x^2', '12*x^3 + 12*x^2'))
grid(_sage_const_252 , _sage_const_2 *(x**_sage_const_3 +x**_sage_const_2 ), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_3 , '4*(x + 1)*x^2', '4*x^3 + 4*x^2', '12*x^3 + 12*x^2'),
    (_sage_const_2 , '2*x^3 + 2*x^2', '4*x^3 + 4*x^2', '12*x^3 + 12*x^2'))
grid(_sage_const_253 , _sage_const_2 *x, _sage_const_2 *(x*y+x),
    (_sage_const_2 , '2*x*y + 2*x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '2*x*(y + 1)', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '2*(x*y + x)^2/(x*(y + 1))', '2*x*y + 2*x', '6*x*y + 6*x'),
    (_sage_const_1 , '2*x*(y + 1)', '2*x*y + 2*x', '6*x*y + 6*x'))
grid(_sage_const_254 , _sage_const_2 *(x*y+x), _sage_const_2 *x,
    (_sage_const_2 , '2*x*y + 2*x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '2*x*(y + 1)', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '2*(x*y + x)^2/(x*(y + 1))', '2*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '2*x*(y + 1)', '2*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'))
grid(_sage_const_255 , _sage_const_2 *x**_sage_const_2 , _sage_const_2 *(x*y+x),
    (_sage_const_2 , '2*(x*y + x)*x', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_2 , '2*x^2*(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '4*(x*y + x)^2/(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'))
grid(_sage_const_256 , _sage_const_2 *(x*y+x), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_2 , '2*(x*y + x)*x', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '2*x^2*(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '4*(x*y + x)^2/(y + 1)', '2*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '2*x^2*(y + 1)', '2*(x*y + x)^2/(y + 1)', '6*(x*y + x)^2/(y + 1)'))
grid(_sage_const_257 , _sage_const_2 *x**_sage_const_2 , _sage_const_2 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '4*x^2*(y + 1)', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_2 , '2*x^2*y + 2*x^2', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'))
grid(_sage_const_258 , _sage_const_2 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_2 , '2*x^2*y + 2*x^2', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '4*x^2*(y + 1)', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '4*x^2*(y + 1)', '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_259 , _sage_const_2 *x, _sage_const_2 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '2*x^2*y + 2*x^2', '2*x^2*y + 2*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_2 , '2*x^2*(y + 1)', '2*x^2*y + 2*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '2*x^2*y + 2*x^2', '6*x^2*y + 6*x^2'))
grid(_sage_const_260 , _sage_const_2 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_2 *x,
    (_sage_const_2 , '2*x^2*y + 2*x^2', '2*x^2*y + 2*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '2*x^2*(y + 1)', '2*x^2*y + 2*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '2*x^2*(y + 1)', '2*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_262 , _sage_const_2 *(x**_sage_const_2 *y+x*y), _sage_const_2 *x*y,
    (_sage_const_3 , '2*(x + 1)*x*y', '2*x^2*y + 2*x*y', '6*x^2*y + 6*x*y'),
    (_sage_const_2 , '2*(x + 1)*x*y', '2*(x^2*y + x*y)^2/((x^2 + x)*y)', '6*(x^2*y + x*y)^2/((x^2 + x)*y)'))
grid(_sage_const_264 , _sage_const_2 *(x*y+x), _sage_const_2 *x*y,
    (_sage_const_3 , '2*x*(y + 1)*y', '2*(x*y + x)*y', '6*(x*y + x)*y'),
    (_sage_const_2 , '2*x*(y + 1)*y', '2*(x*y + x)^2*y/(x*(y + 1))', '6*(x*y + x)^2*y/(x*(y + 1))'))
grid(_sage_const_265 , _sage_const_2 *x, _sage_const_2 *(x**_sage_const_2 +x*y),
    (_sage_const_2 , '2*x^2 + 2*x*y', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '2*(x + y)*x', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '2*x^2 + 2*x*y', '2*x^2 + 2*x*y', '6*x^2 + 6*x*y'),
    (_sage_const_1 , '2*(x + y)*x', '2*x^2 + 2*x*y', '6*x^2 + 6*x*y'))
grid(_sage_const_266 , _sage_const_2 *(x**_sage_const_2 +x*y), _sage_const_2 *x,
    (_sage_const_2 , '2*x^2 + 2*x*y', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '2*(x + y)*x', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '2*x^2 + 2*x*y', '4*x^2 + 4*x*y', '12*x^2 + 12*x*y'),
    (_sage_const_1 , '2*(x + y)*x', '4*x^2 + 4*x*y', '12*x^2 + 12*x*y'))
grid(_sage_const_279 , _sage_const_2 *x*y, _sage_const_2 *x*(y+_sage_const_1 ),
    (_sage_const_4 , '4*x*(y + 1)*y', '4*x*(y + 1)*y', '12*x*(y + 1)*y'),
    (_sage_const_1 , '2*x*(y + 1)*y', '4*x*(y + 1)*y', '12*x*(y + 1)*y'))
grid(_sage_const_280 , _sage_const_2 *x*(y+_sage_const_1 ), _sage_const_2 *x*y,
    (_sage_const_4 , '4*x*(y + 1)*y', '2*x*(y + 1)*y', '6*x*(y + 1)*y'),
    (_sage_const_1 , '2*x*(y + 1)*y', '2*x*(y + 1)*y', '6*x*(y + 1)*y'))
grid(_sage_const_285 , _sage_const_2 *(x+_sage_const_1 ), _sage_const_2 *(x+y),
    (_sage_const_3 , '4*(x + y)*(x + 1)', '4*(x + y)*(x + 1)', '12*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '2*(x + y)*(x + 1)', '4*(x + y)*(x + 1)', '12*(x + y)*(x + 1)*x'))
grid(_sage_const_286 , _sage_const_2 *(x+y), _sage_const_2 *(x+_sage_const_1 ),
    (_sage_const_2 , '4*(x + y)*(x + 1)', '4*(x + y)*(x + 1)', '12*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '2*(x + y)*(x + 1)', '2*(x + y)*(x + 1)', '6*(x + y)*(x + 1)*x'),
    (_sage_const_1 , '4*(x + y)*(x + 1)', '2*(x + y)*(x + 1)', '6*(x + y)*(x + 1)*x'))
grid(_sage_const_289 , _sage_const_2 *(x*y+x), _sage_const_2 *(x*y+x),
    (_sage_const_3 , 'x*y + x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_2 , '(x*y + x)^2/(x*(y + 1))', '2*(x*y + x)^3/(x^2*(y + 1)^2)', '6*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_290 , _sage_const_2 *(x*y+x), _sage_const_2 *(x*y+x),
    (_sage_const_3 , 'x*y + x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_2 , '(x*y + x)^2/(x*(y + 1))', '2*(x*y + x)^3/(x^2*(y + 1)^2)', '6*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_294 , _sage_const_2 *x, _sage_const_4 *(x**_sage_const_2 +x),
    (_sage_const_3 , '8*(x + 1)*x', '8*x^2 + 8*x', '24*x^2 + 24*x'),
    (_sage_const_2 , '4*x^2 + 4*x', '8*x^2 + 8*x', '24*x^2 + 24*x'))
grid(_sage_const_295 , _sage_const_4 *(x**_sage_const_2 +x), _sage_const_2 *x,
    (_sage_const_3 , '8*(x + 1)*x', '8*x^2 + 8*x', '24*x^2 + 24*x'),
    (_sage_const_2 , '4*x^2 + 4*x', '8*x^2 + 8*x', '24*x^2 + 24*x'))
grid(_sage_const_296 , _sage_const_2 *x**_sage_const_2 , _sage_const_4 *(x**_sage_const_2 +x),
    (_sage_const_3 , '8*(x + 1)*x^2', '8*(x^2 + x)*x', '24*(x^2 + x)*x'),
    (_sage_const_2 , '8*(x^2 + x)*x', '8*(x^2 + x)*x', '24*(x^2 + x)*x'))
grid(_sage_const_297 , _sage_const_4 *(x**_sage_const_2 +x), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_3 , '8*(x + 1)*x^2', '8*(x^2 + x)*x', '24*(x^2 + x)*x'),
    (_sage_const_2 , '8*(x^2 + x)*x', '8*(x^2 + x)*x', '24*(x^2 + x)*x'))
grid(_sage_const_298 , _sage_const_2 *x**_sage_const_2 , _sage_const_4 *(x**_sage_const_3 +x**_sage_const_2 ),
    (_sage_const_3 , '8*(x + 1)*x^2', '8*x^3 + 8*x^2', '24*x^3 + 24*x^2'),
    (_sage_const_2 , '4*x^3 + 4*x^2', '8*x^3 + 8*x^2', '24*x^3 + 24*x^2'))
grid(_sage_const_299 , _sage_const_4 *(x**_sage_const_3 +x**_sage_const_2 ), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_3 , '8*(x + 1)*x^2', '8*x^3 + 8*x^2', '24*x^3 + 24*x^2'),
    (_sage_const_2 , '4*x^3 + 4*x^2', '8*x^3 + 8*x^2', '24*x^3 + 24*x^2'))
grid(_sage_const_300 , _sage_const_2 *x, _sage_const_4 *(x*y+x),
    (_sage_const_2 , '4*x*y + 4*x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '4*x*(y + 1)', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '4*(x*y + x)^2/(x*(y + 1))', '2*x*y + 2*x', '6*x*y + 6*x'),
    (_sage_const_1 , '4*x*(y + 1)', '2*x*y + 2*x', '6*x*y + 6*x'))
grid(_sage_const_301 , _sage_const_4 *(x*y+x), _sage_const_2 *x,
    (_sage_const_2 , '4*x*y + 4*x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '4*x*(y + 1)', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_1 , '4*(x*y + x)^2/(x*(y + 1))', '4*(x*y + x)^2/(x*(y + 1))', '12*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '4*x*(y + 1)', '4*(x*y + x)^2/(x*(y + 1))', '12*(x*y + x)^2/(x*(y + 1))'))
grid(_sage_const_302 , _sage_const_2 *x**_sage_const_2 , _sage_const_4 *(x*y+x),
    (_sage_const_2 , '4*(x*y + x)*x', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_2 , '4*x^2*(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '8*(x*y + x)^2/(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'))
grid(_sage_const_303 , _sage_const_4 *(x*y+x), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_2 , '4*(x*y + x)*x', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '4*x^2*(y + 1)', '2*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '8*(x*y + x)^2/(y + 1)', '4*(x*y + x)^2/(x*(y + 1))', '12*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '4*x^2*(y + 1)', '4*(x*y + x)^2/(y + 1)', '12*(x*y + x)^2/(y + 1)'))
grid(_sage_const_304 , _sage_const_2 *x**_sage_const_2 , _sage_const_4 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '8*x^2*(y + 1)', '8*x^2*y + 8*x^2', '24*x^2*y + 24*x^2'),
    (_sage_const_2 , '4*x^2*y + 4*x^2', '8*x^2*y + 8*x^2', '24*x^2*y + 24*x^2'),
    (_sage_const_1 , '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '8*x^2*y + 8*x^2', '24*x^2*y + 24*x^2'))
grid(_sage_const_305 , _sage_const_4 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_2 *x**_sage_const_2 ,
    (_sage_const_2 , '4*x^2*y + 4*x^2', '8*x^2*y + 8*x^2', '24*x^2*y + 24*x^2'),
    (_sage_const_1 , '8*x^2*(y + 1)', '8*x^2*y + 8*x^2', '24*x^2*y + 24*x^2'),
    (_sage_const_1 , '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '12*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '8*x^2*(y + 1)', '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '12*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_306 , _sage_const_2 *x, _sage_const_4 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '4*x^2*y + 4*x^2', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_2 , '4*x^2*(y + 1)', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'))
grid(_sage_const_307 , _sage_const_4 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_2 *x,
    (_sage_const_2 , '4*x^2*y + 4*x^2', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '4*x^2*(y + 1)', '4*x^2*y + 4*x^2', '12*x^2*y + 12*x^2'),
    (_sage_const_1 , '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '12*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '4*x^2*(y + 1)', '4*(x^2*y + x^2)^2/(x^2*(y + 1))', '12*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_309 , _sage_const_4 *(x**_sage_const_2 *y+x*y), _sage_const_2 *x*y,
    (_sage_const_3 , '4*(x + 1)*x*y', '2*x^2*y + 2*x*y', '6*x^2*y + 6*x*y'),
    (_sage_const_2 , '4*(x + 1)*x*y', '4*(x^2*y + x*y)^2/((x^2 + x)*y)', '12*(x^2*y + x*y)^2/((x^2 + x)*y)'))
grid(_sage_const_311 , _sage_const_4 *(x*y+x), _sage_const_2 *x*y,
    (_sage_const_3 , '4*x*(y + 1)*y', '2*(x*y + x)*y', '6*(x*y + x)*y'),
    (_sage_const_2 , '4*x*(y + 1)*y', '4*(x*y + x)^2*y/(x*(y + 1))', '12*(x*y + x)^2*y/(x*(y + 1))'))
grid(_sage_const_312 , _sage_const_2 *x, _sage_const_4 *(x**_sage_const_2 +x*y),
    (_sage_const_2 , '4*x^2 + 4*x*y', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '4*(x + y)*x', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '4*x^2 + 4*x*y', '2*x^2 + 2*x*y', '6*x^2 + 6*x*y'),
    (_sage_const_1 , '4*(x + y)*x', '2*x^2 + 2*x*y', '6*x^2 + 6*x*y'))
grid(_sage_const_313 , _sage_const_4 *(x**_sage_const_2 +x*y), _sage_const_2 *x,
    (_sage_const_2 , '4*x^2 + 4*x*y', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '4*(x + y)*x', '2*x^2 + 2*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '4*x^2 + 4*x*y', '8*x^2 + 8*x*y', '24*x^2 + 24*x*y'),
    (_sage_const_1 , '4*(x + y)*x', '8*x^2 + 8*x*y', '24*x^2 + 24*x*y'))
grid(_sage_const_326 , _sage_const_2 *x*y, _sage_const_4 *x*(y+_sage_const_1 ),
    (_sage_const_4 , '8*x*(y + 1)*y', '8*x*(y + 1)*y', '24*x*(y + 1)*y'),
    (_sage_const_1 , '4*x*(y + 1)*y', '8*x*(y + 1)*y', '24*x*(y + 1)*y'))
grid(_sage_const_327 , _sage_const_4 *x*(y+_sage_const_1 ), _sage_const_2 *x*y,
    (_sage_const_4 , '8*x*(y + 1)*y', '4*x*(y + 1)*y', '12*x*(y + 1)*y'),
    (_sage_const_1 , '4*x*(y + 1)*y', '4*x*(y + 1)*y', '12*x*(y + 1)*y'))
grid(_sage_const_332 , _sage_const_2 *(x+_sage_const_1 ), _sage_const_4 *(x+y),
    (_sage_const_3 , '8*(x + y)*(x + 1)', '8*(x + y)*(x + 1)', '24*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '4*(x + y)*(x + 1)', '8*(x + y)*(x + 1)', '24*(x + y)*(x + 1)*x'))
grid(_sage_const_333 , _sage_const_4 *(x+y), _sage_const_2 *(x+_sage_const_1 ),
    (_sage_const_2 , '8*(x + y)*(x + 1)', '8*(x + y)*(x + 1)', '24*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '4*(x + y)*(x + 1)', '4*(x + y)*(x + 1)', '12*(x + y)*(x + 1)*x'),
    (_sage_const_1 , '8*(x + y)*(x + 1)', '4*(x + y)*(x + 1)', '12*(x + y)*(x + 1)*x'))
grid(_sage_const_336 , _sage_const_2 *(x*y+x), _sage_const_4 *(x*y+x),
    (_sage_const_3 , '4*x*y + 4*x', '4*x*y + 4*x', '3*x*y + 3*x'),
    (_sage_const_2 , '4*(x*y + x)^2/(x*(y + 1))', '2*(x*y + x)^3/(x^2*(y + 1)^2)', '6*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_337 , _sage_const_4 *(x*y+x), _sage_const_2 *(x*y+x),
    (_sage_const_3 , '4*x*y + 4*x', '2*x*y + 2*x', '3*x*y + 3*x'),
    (_sage_const_2 , '4*(x*y + x)^2/(x*(y + 1))', '4*(x*y + x)^3/(x^2*(y + 1)^2)', '12*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_341 , _sage_const_6 *x, _sage_const_3 *(x**_sage_const_2 +x),
    (_sage_const_3 , '18*(x + 1)*x', '18*x^2 + 18*x', '54*x^2 + 54*x'),
    (_sage_const_2 , '6*x^2 + 6*x', '18*x^2 + 18*x', '54*x^2 + 54*x'))
grid(_sage_const_342 , _sage_const_3 *(x**_sage_const_2 +x), _sage_const_6 *x,
    (_sage_const_3 , '18*(x + 1)*x', '18*x^2 + 18*x', '54*x^2 + 54*x'),
    (_sage_const_2 , '6*x^2 + 6*x', '18*x^2 + 18*x', '54*x^2 + 54*x'))
grid(_sage_const_343 , _sage_const_6 *x**_sage_const_2 , _sage_const_3 *(x**_sage_const_2 +x),
    (_sage_const_3 , '18*(x + 1)*x^2', '18*(x^2 + x)*x', '18*(x^2 + x)*x'),
    (_sage_const_2 , '18*(x^2 + x)*x', '18*(x^2 + x)*x', '18*(x^2 + x)*x'))
grid(_sage_const_344 , _sage_const_3 *(x**_sage_const_2 +x), _sage_const_6 *x**_sage_const_2 ,
    (_sage_const_3 , '18*(x + 1)*x^2', '18*(x^2 + x)*x', '18*(x^2 + x)*x'),
    (_sage_const_2 , '18*(x^2 + x)*x', '18*(x^2 + x)*x', '18*(x^2 + x)*x'))
grid(_sage_const_345 , _sage_const_6 *x**_sage_const_2 , _sage_const_3 *(x**_sage_const_3 +x**_sage_const_2 ),
    (_sage_const_3 , '18*(x + 1)*x^2', '18*x^3 + 18*x^2', '54*x^3 + 54*x^2'),
    (_sage_const_2 , '6*x^3 + 6*x^2', '18*x^3 + 18*x^2', '54*x^3 + 54*x^2'))
grid(_sage_const_346 , _sage_const_3 *(x**_sage_const_3 +x**_sage_const_2 ), _sage_const_6 *x**_sage_const_2 ,
    (_sage_const_3 , '18*(x + 1)*x^2', '18*x^3 + 18*x^2', '54*x^3 + 54*x^2'),
    (_sage_const_2 , '6*x^3 + 6*x^2', '18*x^3 + 18*x^2', '54*x^3 + 54*x^2'))
grid(_sage_const_347 , _sage_const_6 *x, _sage_const_3 *(x*y+x),
    (_sage_const_2 , '6*x*y + 6*x', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*x*(y + 1)', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(x*(y + 1))', '6*x*y + 6*x', '18*x*y + 18*x'),
    (_sage_const_1 , '6*x*(y + 1)', '6*x*y + 6*x', '18*x*y + 18*x'))
grid(_sage_const_348 , _sage_const_3 *(x*y+x), _sage_const_6 *x,
    (_sage_const_2 , '6*x*y + 6*x', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*x*(y + 1)', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '6*x*(y + 1)', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'))
grid(_sage_const_349 , _sage_const_6 *x**_sage_const_2 , _sage_const_3 *(x*y+x),
    (_sage_const_2 , '6*(x*y + x)*x', '6*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_2 , '6*x^2*(y + 1)', '6*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '18*(x*y + x)^2/(y + 1)', '6*(x*y + x)*x', '6*(x*y + x)*x'))
grid(_sage_const_350 , _sage_const_3 *(x*y+x), _sage_const_6 *x**_sage_const_2 ,
    (_sage_const_2 , '6*(x*y + x)*x', '6*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x*y + x)*x', '6*(x*y + x)*x'),
    (_sage_const_1 , '18*(x*y + x)^2/(y + 1)', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x*y + x)^2/(y + 1)', '6*(x*y + x)^2/(y + 1)'))
grid(_sage_const_351 , _sage_const_6 *x**_sage_const_2 , _sage_const_3 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '18*x^2*(y + 1)', '18*x^2*y + 18*x^2', '18*x^2*y + 18*x^2'),
    (_sage_const_2 , '6*x^2*y + 6*x^2', '18*x^2*y + 18*x^2', '18*x^2*y + 18*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '18*x^2*y + 18*x^2', '18*x^2*y + 18*x^2'))
grid(_sage_const_352 , _sage_const_3 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_6 *x**_sage_const_2 ,
    (_sage_const_2 , '6*x^2*y + 6*x^2', '18*x^2*y + 18*x^2', '18*x^2*y + 18*x^2'),
    (_sage_const_1 , '18*x^2*(y + 1)', '18*x^2*y + 18*x^2', '18*x^2*y + 18*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '18*x^2*(y + 1)', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_353 , _sage_const_6 *x, _sage_const_3 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_2 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'))
grid(_sage_const_354 , _sage_const_3 *(x**_sage_const_2 *y+x**_sage_const_2 ), _sage_const_6 *x,
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_356 , _sage_const_3 *(x**_sage_const_2 *y+x*y), _sage_const_6 *x*y,
    (_sage_const_3 , '6*(x + 1)*x*y', '6*x^2*y + 6*x*y', '18*x^2*y + 18*x*y'),
    (_sage_const_2 , '6*(x + 1)*x*y', '6*(x^2*y + x*y)^2/((x^2 + x)*y)', '6*(x^2*y + x*y)^2/((x^2 + x)*y)'))
grid(_sage_const_358 , _sage_const_3 *(x*y+x), _sage_const_6 *x*y,
    (_sage_const_3 , '6*x*(y + 1)*y', '6*(x*y + x)*y', '6*(x*y + x)*y'),
    (_sage_const_2 , '6*x*(y + 1)*y', '6*(x*y + x)^2*y/(x*(y + 1))', '6*(x*y + x)^2*y/(x*(y + 1))'))
grid(_sage_const_359 , _sage_const_6 *x, _sage_const_3 *(x**_sage_const_2 +x*y),
    (_sage_const_2 , '6*x^2 + 6*x*y', '6*x^2 + 6*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*(x + y)*x', '6*x^2 + 6*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*x^2 + 6*x*y', '6*x^2 + 6*x*y', '18*x^2 + 18*x*y'),
    (_sage_const_1 , '6*(x + y)*x', '6*x^2 + 6*x*y', '18*x^2 + 18*x*y'))
grid(_sage_const_360 , _sage_const_3 *(x**_sage_const_2 +x*y), _sage_const_6 *x,
    (_sage_const_2 , '6*x^2 + 6*x*y', '6*x^2 + 6*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*(x + y)*x', '6*x^2 + 6*x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*x^2 + 6*x*y', '18*x^2 + 18*x*y', '54*x^2 + 54*x*y'),
    (_sage_const_1 , '6*(x + y)*x', '18*x^2 + 18*x*y', '54*x^2 + 54*x*y'))
grid(_sage_const_373 , _sage_const_6 *x*y, _sage_const_3 *x*(y+_sage_const_1 ),
    (_sage_const_4 , '18*x*(y + 1)*y', '18*x*(y + 1)*y', '18*x*(y + 1)*y'),
    (_sage_const_1 , '6*x*(y + 1)*y', '18*x*(y + 1)*y', '18*x*(y + 1)*y'))
grid(_sage_const_374 , _sage_const_3 *x*(y+_sage_const_1 ), _sage_const_6 *x*y,
    (_sage_const_4 , '18*x*(y + 1)*y', '6*x*(y + 1)*y', '6*x*(y + 1)*y'),
    (_sage_const_1 , '6*x*(y + 1)*y', '6*x*(y + 1)*y', '6*x*(y + 1)*y'))
grid(_sage_const_379 , _sage_const_6 *(x+_sage_const_1 ), _sage_const_3 *(x+y),
    (_sage_const_3 , '18*(x + y)*(x + 1)', '18*(x + y)*(x + 1)', '18*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '6*(x + y)*(x + 1)', '18*(x + y)*(x + 1)', '18*(x + y)*(x + 1)*x'))
grid(_sage_const_380 , _sage_const_3 *(x+y), _sage_const_6 *(x+_sage_const_1 ),
    (_sage_const_2 , '18*(x + y)*(x + 1)', '18*(x + y)*(x + 1)', '18*(x + y)*(x + 1)*x'),
    (_sage_const_2 , '6*(x + y)*(x + 1)', '6*(x + y)*(x + 1)', '6*(x + y)*(x + 1)*x'),
    (_sage_const_1 , '18*(x + y)*(x + 1)', '6*(x + y)*(x + 1)', '6*(x + y)*(x + 1)*x'))
grid(_sage_const_383 , _sage_const_6 *(x*y+x), _sage_const_3 *(x*y+x),
    (_sage_const_3 , '2*x*y + 2*x', '3*x*y + 3*x', '3*x*y + 3*x'),
    (_sage_const_2 , '2*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^3/(x^2*(y + 1)^2)', '6*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_384 , _sage_const_3 *(x*y+x), _sage_const_6 *(x*y+x),
    (_sage_const_3 , '2*x*y + 2*x', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_2 , '2*(x*y + x)^2/(x*(y + 1))', '3*(x*y + x)^3/(x^2*(y + 1)^2)', '3*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_388 , x, _sage_const_6 *(x**_sage_const_2 +x),
    (_sage_const_3 , '6*(x + 1)*x', '6*x^2 + 6*x', '18*x^2 + 18*x'),
    (_sage_const_2 , '6*x^2 + 6*x', '6*x^2 + 6*x', '18*x^2 + 18*x'))
grid(_sage_const_389 , _sage_const_6 *(x**_sage_const_2 +x), x,
    (_sage_const_3 , '6*(x + 1)*x', '6*x^2 + 6*x', '18*x^2 + 18*x'),
    (_sage_const_2 , '6*x^2 + 6*x', '6*x^2 + 6*x', '18*x^2 + 18*x'))
grid(_sage_const_390 , x**_sage_const_2 , _sage_const_6 *(x**_sage_const_2 +x),
    (_sage_const_3 , '6*(x + 1)*x^2', '6*(x^2 + x)*x', '6*(x^2 + x)*x'),
    (_sage_const_2 , '6*(x^2 + x)*x', '6*(x^2 + x)*x', '6*(x^2 + x)*x'))
grid(_sage_const_391 , _sage_const_6 *(x**_sage_const_2 +x), x**_sage_const_2 ,
    (_sage_const_3 , '6*(x + 1)*x^2', '6*(x^2 + x)*x', '6*(x^2 + x)*x'),
    (_sage_const_2 , '6*(x^2 + x)*x', '6*(x^2 + x)*x', '6*(x^2 + x)*x'))
grid(_sage_const_392 , x**_sage_const_2 , _sage_const_6 *(x**_sage_const_3 +x**_sage_const_2 ),
    (_sage_const_3 , '6*(x + 1)*x^2', '6*x^3 + 6*x^2', '18*x^3 + 18*x^2'),
    (_sage_const_2 , '6*x^3 + 6*x^2', '6*x^3 + 6*x^2', '18*x^3 + 18*x^2'))
grid(_sage_const_393 , _sage_const_6 *(x**_sage_const_3 +x**_sage_const_2 ), x**_sage_const_2 ,
    (_sage_const_3 , '6*(x + 1)*x^2', '6*x^3 + 6*x^2', '18*x^3 + 18*x^2'),
    (_sage_const_2 , '6*x^3 + 6*x^2', '6*x^3 + 6*x^2', '18*x^3 + 18*x^2'))
grid(_sage_const_394 , x, _sage_const_6 *(x*y+x),
    (_sage_const_2 , '6*x*y + 6*x', 'x*y + x', '3*x*y + 3*x'),
    (_sage_const_2 , '6*x*(y + 1)', 'x*y + x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(x*(y + 1))', 'x*y + x', '3*x*y + 3*x'))
grid(_sage_const_395 , _sage_const_6 *(x*y+x), x,
    (_sage_const_2 , '6*x*y + 6*x', 'x*y + x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*x*(y + 1)', 'x*y + x', '3*x*y + 3*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '6*x*(y + 1)', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'))
grid(_sage_const_396 , x**_sage_const_2 , _sage_const_6 *(x*y+x),
    (_sage_const_2 , '6*(x*y + x)*x', '(x*y + x)*x', '3*(x*y + x)*x'),
    (_sage_const_2 , '6*x^2*(y + 1)', '(x*y + x)*x', '3*(x*y + x)*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(y + 1)', '(x*y + x)*x', '3*(x*y + x)*x'))
grid(_sage_const_397 , _sage_const_6 *(x*y+x), x**_sage_const_2 ,
    (_sage_const_2 , '6*(x*y + x)*x', '(x*y + x)*x', '3*(x*y + x)*x'),
    (_sage_const_1 , '6*x^2*(y + 1)', '(x*y + x)*x', '3*(x*y + x)*x'),
    (_sage_const_1 , '6*(x*y + x)^2/(y + 1)', '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^2/(x*(y + 1))'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x*y + x)^2/(y + 1)', '6*(x*y + x)^2/(y + 1)'))
grid(_sage_const_398 , x**_sage_const_2 , _sage_const_6 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_2 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'))
grid(_sage_const_399 , _sage_const_6 *(x**_sage_const_2 *y+x**_sage_const_2 ), x**_sage_const_2 ,
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_400 , x, _sage_const_6 *(x**_sage_const_2 *y+x**_sage_const_2 ),
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_2 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'))
grid(_sage_const_401 , _sage_const_6 *(x**_sage_const_2 *y+x**_sage_const_2 ), x,
    (_sage_const_2 , '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*x^2*y + 6*x^2', '6*x^2*y + 6*x^2'),
    (_sage_const_1 , '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'),
    (_sage_const_1 , '6*x^2*(y + 1)', '6*(x^2*y + x^2)^2/(x^2*(y + 1))', '6*(x^2*y + x^2)^2/(x^2*(y + 1))'))
grid(_sage_const_403 , _sage_const_6 *(x**_sage_const_2 *y+x*y), x*y,
    (_sage_const_3 , '6*(x + 1)*x*y', 'x^2*y + x*y', '3*x^2*y + 3*x*y'),
    (_sage_const_2 , '6*(x + 1)*x*y', '6*(x^2*y + x*y)^2/((x^2 + x)*y)', '6*(x^2*y + x*y)^2/((x^2 + x)*y)'))
grid(_sage_const_405 , _sage_const_6 *(x*y+x), x*y,
    (_sage_const_3 , '6*x*(y + 1)*y', '(x*y + x)*y', '3*(x*y + x)*y'),
    (_sage_const_2 , '6*x*(y + 1)*y', '6*(x*y + x)^2*y/(x*(y + 1))', '6*(x*y + x)^2*y/(x*(y + 1))'))
grid(_sage_const_406 , x, _sage_const_6 *(x**_sage_const_2 +x*y),
    (_sage_const_3 , '6*x^2 + 6*x*y', 'x^2 + x*y', '3*x^2 + 3*x*y'),
    (_sage_const_2 , '6*(x + y)*x', 'x^2 + x*y', '3*x^2 + 3*x*y'))
grid(_sage_const_407 , _sage_const_6 *(x**_sage_const_2 +x*y), x,
    (_sage_const_2 , '6*x^2 + 6*x*y', 'x^2 + x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*(x + y)*x', 'x^2 + x*y', '3*x^2 + 3*x*y'),
    (_sage_const_1 , '6*x^2 + 6*x*y', '6*x^2 + 6*x*y', '18*x^2 + 18*x*y'),
    (_sage_const_1 , '6*(x + y)*x', '6*x^2 + 6*x*y', '18*x^2 + 18*x*y'))
grid(_sage_const_430 , x*y+x, _sage_const_6 *(x*y+x),
    (_sage_const_3 , '6*x*y + 6*x', '6*x*y + 6*x', '3*x*y + 3*x'),
    (_sage_const_2 , '6*(x*y + x)^2/(x*(y + 1))', '(x*y + x)^3/(x^2*(y + 1)^2)', '3*(x*y + x)^3/(x^2*(y + 1)^2)'))
grid(_sage_const_431 , _sage_const_6 *(x*y+x), x*y+x,
    (_sage_const_3 , '6*x*y + 6*x', 'x*y + x', '3*x*y + 3*x'),
    (_sage_const_2 , '6*(x*y + x)^2/(x*(y + 1))', '6*(x*y + x)^3/(x^2*(y + 1)^2)', '6*(x*y + x)^3/(x^2*(y + 1)^2)'))
check(_sage_const_435 , [[_sage_const_1 /(_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x**_sage_const_3 +_sage_const_4 *x**_sage_const_2 )]],
    (_sage_const_3 , '8*(x^2 + x)*x'),
    (_sage_const_2 , '4*x^3 + 4*x^2'))
check(_sage_const_437 , [[_sage_const_1 /(_sage_const_4 *x*y+_sage_const_6 *x), _sage_const_1 /(_sage_const_2 *x)]],
    (_sage_const_3 , '4/3*x*y + 2*x'),
    (_sage_const_2 , '2*(2*x*y + 3*x)^2/(x*(2*y + 3))'))
grid(_sage_const_438 , _sage_const_2 *x*y, _sage_const_4 *x*y**_sage_const_2 +_sage_const_4 *x*y,
    (_sage_const_3 , '8*x*(y + 1)*y', '8*x*y^2 + 8*x*y', '24*x*y^2 + 24*x*y'),
    (_sage_const_2 , '4*x*(y + 1)*y', '2*x*y^2 + 2*x*y', '3*x*y^2 + 3*x*y'))
check(_sage_const_439 , [[_sage_const_1 /(_sage_const_2 *x**_sage_const_2 +_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x*y+_sage_const_4 *x)]],
    (_sage_const_2 , '4*(x*y + x)*(x + 1)'),
    (_sage_const_2 , '4*(x*y + x)^2*(x + 1)/(x*(y + 1))'),
    (_sage_const_1 , '4*(x^2 + x)*(y + 1)'))
check(_sage_const_440 , [[_sage_const_1 /(_sage_const_2 *x*y+_sage_const_2 *x) + _sage_const_1 /(_sage_const_4 *x*y+_sage_const_8 *x)]],
    (_sage_const_3 , '4*(x*y + 2*x)*(y + 1)'),
    (_sage_const_2 , '4*(x*y + 2*x)^2*(y + 1)/(x*(y + 2))'))