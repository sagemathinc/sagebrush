//! Edge cases, errors, conventions, and coefficients of any bit pattern.
mod common;
use common::*;
use polyroots::*;

fn go(a: &[f64]) -> Result<Roots, Error> {
    roots_real(a, Options::default(), None)
}
fn vals(r: &Roots) -> Vec<f64> {
    assert!(r.all_real());
    r.roots.iter().map(|z| z.re).collect()
}
#[test]
fn degenerate() {
    for a in [&[][..], &[0.0], &[0.0, 0.0, -0.0]] {
        let r = go(a).unwrap();
        assert!(r.roots.is_empty() && r.degree.is_none());
    }
    let r = go(&[0.0, 5.0]).unwrap();
    assert!(r.roots.is_empty() && r.degree == Some(0) && r.set_backward_error == 0.0);
    // leading zeros dropped, trailing zeros are roots at the end
    let r = go(&[0.0, 0.0, 1.0, -3.0, 2.0, 0.0, 0.0]).unwrap();
    assert_eq!(vals(&r), [2.0, 1.0, 0.0, 0.0]);
    assert_eq!((r.degree, &r.multiplicity[..]), (Some(4), &[1, 1, 2, 2][..]));
    assert_eq!((&r.radius[2..], &r.condition[2..]), (&[0.0, 0.0][..], &[0.0, 0.0][..]));
    let r = go(&[7.0, 0.0, 0.0]).unwrap();
    assert_eq!((vals(&r), r.set_backward_error), (vec![0.0, 0.0], 0.0));
    assert_eq!(vals(&go(&[2.0, -3.0]).unwrap()), [1.5]);
}
#[test]
fn not_finite() {
    for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(go(&[1.0, x, 2.0]), Err(Error::NonFinite { index: 1 }));
        assert_eq!(go(&[x]), Err(Error::NonFinite { index: 0 }));
        let c = [C64::ONE, C64::ZERO, C64::new(0.0, x)];
        assert_eq!(roots_complex(&c, Options::default(), None), Err(Error::NonFinite { index: 2 }));
        assert_eq!(numpy_polyroots(&c, None), Err(Error::NonFinite { index: 2 }));
        assert_eq!(r_polyroot(&c, None), Err(Error::NonFinite { index: 2 }));
        assert_eq!(poly_from_roots(&c, None), Err(Error::NonFinite { index: 2 }));
    }
}
#[test]
fn padding_and_cancel() {
    let big = vec![1.0; 200];
    // (leading zeros do not count as degree)
    let mut p = vec![0.0; 40000];
    p[50] = 1.0;
    p[51] = -4.0;
    p.truncate(52);
    assert_eq!(vals(&go(&p).unwrap()), [4.0]);
    for m in [Method::Dense, Method::Structured, Method::Polygon] {
        for stop in [0usize, 5, 200] {
            let k = std::cell::Cell::new(0usize);
            let f = || {
                k.set(k.get() + 1);
                k.get() > stop
            };
            assert_eq!(roots_real(&big, opts(m, true), Some(&f)), Err(Error::Cancelled));
            assert_eq!(k.get(), stop + 1);
        }
    }
}
#[test]
fn extreme_ranges() {
    // each root is right to rounding, where numpy.roots gives 0 or an error
    let near = |z: C64, w: f64| assert!((z.re / w - 1.0).abs() < 3e-16 && z.im == 0.0, "{z:?} {w:e}");
    let r = go(&[1.0, -1e200, 1e200, -1.0]).unwrap();
    near(r.roots[0], 1e200);
    near(r.roots[1], 1.0);
    near(r.roots[2], 1e-200);
    let r = go(&[1e-300, 1.0, 1.0]).unwrap();
    near(r.roots[0], -1e300);
    near(r.roots[1], -1.0);
    assert_eq!(go(&[1e-310, 1.0, -1.0]), Err(Error::RootOverflow));
    assert_eq!(go(&[1e-200, 1e200]), Err(Error::RootOverflow));
    // underflow: a root 1e-400 is 0, with a radius
    let r = go(&[1e200, 1e200, 1e-200]).unwrap();
    near(r.roots[0], -1.0);
    assert!(r.roots[1].is_zero() && r.radius[1] > 0.0 && r.radius[1] < 1e-320);
    // subnormal coefficients
    let r = go(&[5e-324, -15e-324, 10e-324]).unwrap();
    assert_eq!(vals(&r), [2.0, 1.0]);
    let r = go(&[f64::MAX, -f64::MAX, -f64::MAX]).unwrap();
    // (the order numpy.roots gives for [1, -1, -1])
    near(r.roots[0], 1.618033988749895);
    near(r.roots[1], -0.6180339887498949);
}
#[test]
fn numpy_and_matlab_order() {
    // our own polynomials: values by mpmath at 50 digits, the order that of numpy.roots 2.6.0, run
    let r = matlab_roots(&re(&[1.0, -2.0, 3.0, -4.0, 5.0]), None).unwrap();
    for (z, (a, b)) in r.roots.iter().zip([(1.2878154795576479889, 0.85789675832849028642), (1.2878154795576479889, -0.85789675832849028642), (-0.28781547955764798887, 1.4160930801719079387), (-0.28781547955764798887, -1.4160930801719079387)]) {
        assert!((z.re - a).abs() < 1e-15 && (z.im - b).abs() < 1e-15, "{z:?}");
    }
    assert_eq!(r.roots.len(), 4);
    let r = matlab_roots(&re(&[2.0, -3.0, -7.0]), None).unwrap();
    for (z, a) in vals(&r).iter().zip([2.7655644370746374131, -1.2655644370746374131]) {
        assert!((z - a).abs() < 1e-15, "{z:?}");
    }
    // numpy 2.5.1
    let r = numpy_roots(&re(&[1.0, -6.0, 11.0, -6.0]), None).unwrap();
    assert_eq!(vals(&r), [3.0, 2.0, 1.0]);
    // x^19 - 1 (needs LAPACK's exceptional shift): root i is exp(2 pi i k/19)
    let mut c = [0.0; 20];
    (c[0], c[19]) = (1.0, -1.0);
    let k: Vec<i64> = numpy_roots(&re(&c), None).unwrap().roots.iter().map(|z| (z.im.atan2(z.re) / std::f64::consts::TAU * 19.0).round() as i64).collect();
    assert_eq!(k.iter().map(|k| k.rem_euclid(19)).collect::<Vec<_>>(), [9, 10, 8, 11, 7, 12, 6, 13, 5, 14, 4, 15, 3, 16, 0, 1, 18, 2, 17]);
    let r = numpy_polyroots(&re(&[0.0, 0.0, 2.0, -3.0, 1.0]), None).unwrap();
    assert_eq!(vals(&r), [0.0, 0.0, 1.0, 2.0]);
    let r = numpy_polyroots(&re(&[1.0, 0.0, 1.0]), None).unwrap();
    assert_eq!(r.roots, [C64::new(0.0, -1.0), C64::new(0.0, 1.0)]);
    let r = r_polyroot(&re(&[6.0, -5.0, 1.0, 0.0]), None).unwrap();
    assert_eq!(vals(&r), [2.0, 3.0]);
    let r = r_polyroot(&re(&[0.0, 0.0, 2.0, 1.0]), None).unwrap();
    assert_eq!(vals(&r), [0.0, 0.0, -2.0]);
}
#[test]
fn roots_near_the_largest_number() {
    for p in [[0.850158362074998, 1.4873406897099687e308, 2.5e-323], [1.0, 1.79e308, 1.0], [1.0, -1.6e308, 1e10]] {
        let r = go(&p).unwrap();
        assert!(r.converged && (r.roots[0].re / (-p[1] / p[0]) - 1.0).abs() < 1e-15, "{r:?}");
    }
    // the last one fits, but nothing acceptable is found so near the limit
    assert_eq!(go(&[1.0, f64::MAX]), Err(Error::RootOverflow));
    // 2e308 does not fit
    assert_eq!(go(&[0.5, 1e308, 1.0]), Err(Error::RootOverflow));
}
/// A tiny real part that is not rounding stays.
#[test]
fn tiny_parts_are_kept() {
    let z = C64::new(1e-17, 1.0);
    let r = roots_complex(&[C64::ONE, -z], Options::default(), None).unwrap();
    assert_eq!(r.roots, [z]);
}
/// `cancel` is asked before every root update, from every start.
#[test]
fn polls() {
    let mut g = Rng(4);
    let c = re(&(0..=200).map(|_| g.sym()).collect::<Vec<_>>());
    for m in [Method::Dense, Method::Structured, Method::Polygon] {
        let count = |p: bool| {
            let k = std::cell::Cell::new(0usize);
            let f = || {
                k.set(k.get() + 1);
                false
            };
            roots_complex(&c, opts(m, p), Some(&f)).map(|_| k.get()).unwrap_or(0)
        };
        // (discs: up to three polls a root; with sweeps at least one more each time a root of a pair moves)
        assert!(count(true) >= 200 * 3 + 100, "{m:?} {} {}", count(true), count(false));
    }
    // in the sweeps themselves: stopped at any poll, the call says so, and there are many more from the polygon
    let k = std::cell::Cell::new(0usize);
    let f = || {
        k.set(k.get() + 1);
        false
    };
    let r = roots_complex(&c, opts(Method::Polygon, true), Some(&f)).unwrap();
    assert!(r.converged && k.get() > 1300, "{}", k.get());
}
#[test]
fn products_are_accurate() {
    use polyroots_check::rebuild_error;
    let mut g = Rng(12);
    let t = |v: &[C64]| v.iter().map(|c| (c.re, c.im)).collect::<Vec<_>>();
    for k in 0..40 {
        // not closed under conjugation; then closed
        let mut z: Vec<C64> = (0..30).map(|_| C64::new(g.sym(), g.sym())).collect();
        let c = poly_from_roots(&z, None).unwrap();
        assert!(c.iter().skip(1).all(|c| c.im != 0.0));
        let e = rebuild_error(&t(&c), &t(&z));
        assert!(e < 1.3e-16, "{k} {e:e}");
        z.extend(z.clone().iter().map(|z| z.conj()));
        let c = poly_from_roots(&z, None).unwrap();
        assert!(c.iter().all(|c| c.im == 0.0));
        let e = rebuild_error(&t(&c), &t(&z));
        assert!(e < 1.3e-16, "{k} {e:e}");
    }
}
#[test]
fn r_order() {
    for p in [[1e300, 1.0, 1e-300], [5.0, 2.0, 1.0]] {
        let r = r_polyroot(&re(&p), None).unwrap();
        assert!(r.roots[0].im > 0.0 && r.roots[1] == r.roots[0].conj(), "{:?}", r.roots);
    }
}
#[test]
fn poly() {
    assert_eq!(poly_from_roots(&[], None).unwrap(), [C64::ONE]);
    let i = C64::new(0.0, 1.0);
    assert_eq!(poly_from_roots(&[i, i.conj(), C64::new(2.0, 0.0)], None).unwrap(), re(&[1.0, -2.0, 1.0, -2.0]));
    assert_eq!(poly_from_roots(&[i], None).unwrap(), [C64::ONE, -i]);
    // zeros of both signs are the same number
    let z = |re: f64, im: f64| C64::new(re, im);
    let c = poly_from_roots(&[z(0.0, 0.3), z(-0.0, 0.7), z(-0.0, -0.3), z(0.0, -0.7), z(0.1, 0.9), z(0.1, -0.9)], None).unwrap();
    assert!(c.iter().all(|c| c.im == 0.0), "{c:?}");
    // no overflow on the way: (x - 1e200)(x - 1e200)(x - 1e-300)
    let c = poly_from_roots(&re(&[1e200, 1e200, 1e-300]), None).unwrap();
    assert!(c[1].re == -2e200 && c[2].re == f64::INFINITY && (c[3].re / -1e100 - 1.0).abs() < 1e-15);
}
#[test]
fn any_bits() {
    let mut g = Rng(77);
    let (mut ok, mut err) = (0, 0);
    // (20,000 cases, at which it was first run, take 15 s: POLYROOTS_CASES=20000)
    let cases = std::env::var("POLYROOTS_CASES").ok().and_then(|s| s.parse().ok()).unwrap_or(2000usize);
    for k in 0..cases {
        let n = 1 + g.below(9) as usize;
        let real = k % 2 == 0;
        let mut x = || loop {
            let v = match g.below(8) {
                0 => 0.0,
                1 => g.below(5) as f64 - 2.0,
                2 => f64::from_bits(g.below(4)),
                3 => f64::MAX,
                _ => f64::from_bits(g.next()),
            };
            if v.is_finite() {
                return v;
            }
        };
        let c: Vec<C64> = (0..=n).map(|_| C64::new(x(), if real { 0.0 } else { x() })).collect();
        for (m, p) in [(Method::Auto, true), (Method::Structured, true), (Method::Polygon, true), (Method::Auto, false), (Method::Structured, false)] {
            match roots_complex(&c, opts(m, p), None) {
                Ok(r) => {
                    ok += 1;
                    assert!(r.roots.iter().all(|z| z.is_finite()));
                    assert!(!real || conjugate(&r), "{c:?} {r:?}");
                    if k % 8 < 2 {
                        if let Err(e) = verify(&c, &r) {
                            panic!("{m:?} {p} {e}\n{c:?}\n{r:?}");
                        }
                    }
                }
                Err(Error::RootOverflow) => err += 1,
                Err(Error::NoConvergence) if !p => err += 1,
                Err(e) => panic!("{m:?} {p} {e} {c:?}"),
            }
        }
    }
    assert!(ok > cases, "{ok} {err}");
}
/// Every entry point, NaN and infinities included, degrees up to 100 (the structured start is used above 75).
/// The shared fuzz can't build calls of these seven functions, so this test does it. Cases: POLYROOTS_CASES.
#[test]
fn any_bits_every_entry() {
    let cases = std::env::var("POLYROOTS_CASES").ok().and_then(|s| s.parse().ok()).unwrap_or(1000usize);
    let mut g = Rng(78);
    let (mut ok, mut refused, mut nonfinite, mut slowest) = (0, 0, 0, 0.0f64);
    for k in 0..cases {
        let n = g.below(if k % 10 == 0 { 101 } else { 13 }) as usize;
        let wild = k % 3 == 0;
        let mut x = || match g.below(12) {
            0 => 0.0,
            1 => g.below(5) as f64 - 2.0,
            2 => f64::from_bits(g.below(4)),
            3 => -f64::MAX,
            4 if wild => [f64::NAN, f64::INFINITY, f64::NEG_INFINITY][g.below(3) as usize],
            5..=8 => g.below(2001) as f64 / 1000.0 - 1.0,
            _ => {
                let v = f64::from_bits(g.next());
                if v.is_finite() || wild { v } else { 1.0 }
            }
        };
        let c: Vec<C64> = (0..n).map(|_| C64::new(x(), if k % 2 == 0 { 0.0 } else { x() })).collect();
        let r: Vec<f64> = c.iter().map(|z| z.re).collect();
        let t = std::time::Instant::now();
        let d = Options::default();
        let fwd = c.iter().position(|z| !z.is_finite());
        let real = r.iter().position(|v| !v.is_finite());
        let last = c.iter().rposition(|z| !z.is_finite());
        let all = [
            (roots_complex(&c, d, None), fwd),
            (roots_real(&r, d, None), real),
            (numpy_roots(&c, None), fwd),
            (matlab_roots(&c, None), fwd),
            (numpy_polyroots(&c, None), last),
            (r_polyroot(&c, None), last),
        ];
        for (out, bad) in all {
            match (out, bad) {
                (Err(Error::NonFinite { index }), Some(i)) => {
                    assert_eq!(index, i);
                    nonfinite += 1;
                }
                (Ok(r), None) => {
                    assert!(r.roots.iter().all(|z| z.is_finite()) && r.radius.iter().all(|v| *v >= 0.0));
                    assert_eq!(r.roots.len(), r.degree.unwrap_or(0));
                    ok += 1;
                }
                (Err(Error::RootOverflow), None) => {
                    // allowed only if Fujiwara's bound 2 max |a_(n-k)/a_n|^(1/k) reaches 2^1022, from one end or the other
                    let bound = |v: &[C64]| {
                        let v: Vec<f64> = v.iter().map(|z| z.re.abs().max(z.im.abs()).log2()).skip_while(|l| *l == f64::NEG_INFINITY).collect();
                        (1..v.len()).map(|k| 1.5 + (v[k] - v[0]) / k as f64).fold(f64::NEG_INFINITY, f64::max)
                    };
                    let back: Vec<C64> = c.iter().rev().copied().collect();
                    let b = [bound(&c), bound(&back), bound(&re(&r))].into_iter().fold(f64::NEG_INFINITY, f64::max);
                    assert!(b >= 1022.0, "{b} {c:?}");
                    refused += 1;
                }
                (o, b) => panic!("{o:?} {b:?} {c:?}"),
            }
        }
        match (poly_from_roots(&c, None), fwd) {
            (Ok(p), None) => assert_eq!(p.len(), n + 1),
            (Err(Error::NonFinite { index }), Some(i)) => assert_eq!(index, i),
            (o, b) => panic!("{o:?} {b:?} {c:?}"),
        }
        slowest = slowest.max(t.elapsed().as_secs_f64());
    }
    println!("{cases} cases: {ok} answered, {refused} root overflow, {nonfinite} not finite, slowest case {slowest:.2} s");
    assert!(ok > cases);
}
