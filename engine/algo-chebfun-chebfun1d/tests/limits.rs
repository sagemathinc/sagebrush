//! Limits that SPEC.md names and formulas that no other test holds fixed. The expected numbers are worked out by hand in the comments.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

fn line(a: f64, b: f64, c: Vec<f64>) -> Cheb<f64> {
    Cheb::from_coeffs(a, b, c).unwrap()
}
fn pieces(f: impl Fn(f64) -> f64, a: f64, b: f64, breakpoints: Vec<f64>) -> Cheb<f64> {
    let o = Options { breakpoints, ..Options::default() };
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, &o, GO).unwrap().resolved().unwrap()
}
fn id(x: &[f64], y: &mut [f64]) {
    y.copy_from_slice(x)
}

/// SPEC.md 3.1: far from 0 one complex zero at a breakpoint can be listed twice, never certified. The zeros are 1001, ..., 1007.
#[test]
fn a_complex_zero_at_a_breakpoint_can_be_listed_twice() {
    let k = 11.716913014016058;
    let m = |x: f64| (1001..=1007).map(|j| x - j as f64).product::<f64>();
    let mut f = |x: &[f64], y: &mut [C64]| {
        x.iter().zip(y).for_each(|(&x, y)| *y = C64::new(m(x) * (k * (x - 1000.0)).cos(), m(x) * (k * (x - 1000.0)).sin()))
    };
    for (breakpoints, most) in [(vec![], 1), (vec![1003.0], 2)] {
        let o = Options { breakpoints, ..Options::default() };
        let r = build(&mut f, 1000.25, 1007.75, &o, GO).unwrap().resolved().unwrap().roots(GO).unwrap();
        for z in 1001..=1007 {
            let n = r.iter().filter(|r| (r.x - z as f64).abs() < 1e-9 && r.count == 1 && !r.certified).count();
            assert!(1 <= n && n <= if z == 1003 { most } else { 1 }, "{z} {r:?}");
        }
        assert!(r.iter().all(|r| (r.x - r.x.round()).abs() < 1e-9), "{r:?}");
    }
}

/// SPEC.md 3.1: t^2 + h has no real root, but if h is below 4B(0) + 2 tol V, about 2^-50, it is "numerically zero" at 0.
#[test]
fn a_tiny_minimum_is_listed_uncertified() {
    // t^2 + h = (1/2 + h) + T_2/2
    let r = |h: f64| line(-1.0, 1.0, vec![0.5 + h, 0.0, 0.5]).roots(GO).unwrap();
    assert!(r(2f64.powi(-47)).is_empty());
    let r = r(2f64.powi(-52));
    assert!(r.len() == 1 && r[0].x == 0.0 && (r[0].count, r[0].certified, r[0].flat) == (2, false, false), "{r:?}");
}

/// A series longer than 2^21 + 1, once the most: T_n integrates to T_{n+1}/(2(n+1)) - T_{n-1}/(2(n-1)). T_n times T_1 has half of T_{n+1}
/// and of T_{n-1}, and 1 is the value of each at the right end. (`MAX_COEFFS` itself would take 8 GB.)
#[test]
fn a_long_series() {
    let n = (1 << 21) + 1;
    let p = line(-1.0, 1.0, [vec![0.0; n], vec![1.0]].concat());
    let q = p.antiderivative().unwrap();
    assert_eq!((p.len(), q.len()), (n + 1, n + 2));
    let c = q.pieces()[0].coeffs();
    assert_eq!((c[n + 1], c[n - 1]), (0.5 / (n + 1) as f64, -0.5 / (n - 1) as f64));
    assert!(Cheb::from_coeffs(-1.0, 1.0, c.to_vec()).is_ok());
    let r = p.mul(&line(-1.0, 1.0, vec![0.0, 1.0]), GO).unwrap();
    let c = r.pieces()[0].coeffs();
    assert_eq!((c.len(), c[n + 1], c[n], c[n - 1]), (n + 2, 0.5, 0.0, 0.5));
    // by the transforms: with 20 coefficients on the other side
    let r = p.mul(&line(-1.0, 1.0, [vec![0.0; 19], vec![1.0]].concat()), GO).unwrap();
    let c = r.pieces()[0].coeffs();
    assert!(c.len() == n + 20 && (c[n + 19] - 0.5).abs() < 1e-14 && c[n].abs() < 1e-14 && (c[n - 19] - 0.5).abs() < 1e-14);
}

/// More than 65536 coefficients, once the most: P_n is 1 at the right end, and so is the sum of its Chebyshev coefficients;
/// The way back gives P_n again. (The other two conversions check their input by the same function.)
#[test]
fn long_conversions() {
    let n = (1 << 16) + 1;
    let unit = [vec![0.0; n], vec![1.0]].concat();
    let c = legendre_to_cheb(&unit, GO).unwrap();
    assert!(c.len() == n + 1 && (c.iter().sum::<f64>() - 1.0).abs() < 1e-11, "{}", c.iter().sum::<f64>());
    let l = cheb_to_legendre(&c, GO).unwrap();
    assert!((l[n] - 1.0).abs() < 1e-11 && l[..n].iter().all(|x| x.abs() < 1e-9));
}

/// A series taken apart and put together again is the same, and parts that don't fit are refused.
#[test]
fn parts() {
    let mut f = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(x, y)| *y = (3.0 * x).sin());
    let p = build(&mut f, 0.0, 2.0, &Options { breakpoints: vec![0.5], ..Options::default() }, GO).unwrap().resolved().unwrap();
    let part = |i: usize| {
        let q: &Piece<f64> = &p.pieces()[i];
        Piece::from_parts(q.interval().0, q.interval().1, q.coeffs().to_vec(), q.tol(), q.err())
    };
    assert_eq!(Cheb::from_pieces(vec![part(0), part(1)]), Ok(p.clone()));
    assert_eq!(Cheb::from_pieces(vec![part(1), part(0)]), Err(Error::BadBreakpoints));
    assert_eq!(Cheb::<f64>::from_pieces(vec![]), Err(Error::Empty));
    assert_eq!(Cheb::from_pieces(vec![Piece::from_parts(0.0, 1.0, vec![f64::NAN], 1e-16, 0.0)]), Err(Error::Overflow));
    assert_eq!(Cheb::from_pieces(vec![Piece::from_parts(0.0, 1.0, vec![1.0], f64::NAN, 0.0)]), Err(Error::Overflow));
}

/// c_1 = 3 units of 2^-1074 at t = 1/2: the product 1.5 units is rounded by half a unit, and u times the sizes underflows to 0,
/// so the bound is the term for underflow alone, one unit per coefficient.
#[test]
fn the_bound_covers_underflow() {
    assert_eq!(line(-1.0, 1.0, vec![0.0, f64::from_bits(3)]).eval_bound(0.5), Ok((f64::from_bits(2), f64::from_bits(2))));
    // the halvings: 4 n^2 units, n = 3
    let (a, e) = monomial_to_cheb(&[0.0, 0.0, f64::from_bits(1)], GO).unwrap();
    assert!(a[2] <= f64::from_bits(1) && e[2] == f64::from_bits(36), "{a:?} {e:?}");
}

/// 10^(-2k), k < 18, tol = 1e-17: the plateau starts at degree 9 (level 18/17) and ends at round(1.25 * 10 + 5) - 1 = 17, the last
/// coefficient there is. The depth min(2k, 19)/17 - k/51 is largest at k = 10: 0.9216, against 0.8824 at 9 and 0.9020 at 11.
#[test]
fn a_plateau_that_ends_with_the_series() {
    let c: Vec<f64> = (0..18).map(|k| 10f64.powi(-2 * k)).collect();
    assert_eq!(standard_chop(&c, 1e-17), 10);
    assert_eq!(standard_chop(&c[..17], 1e-17), 17);
    // tol >= 1 keeps one coefficient
    assert_eq!((standard_chop(&c, 1.0), standard_chop::<f64>(&[], 1.0)), (1, 0));
}

/// SPEC.md 3: of breakpoints closer than 2^-40 max(|x|,|y|), here 7.7e-13, the leftmost stays.
#[test]
fn breakpoints_that_nearly_agree() {
    let e = 0.85;
    let p = pieces(f64::sin, 0.0, 1.0, vec![e]);
    for (d, want) in [(5e-13, vec![e]), (1e-12, vec![e, e + 1e-12])] {
        let q = pieces(f64::cos, 0.0, 1.0, vec![e + d]);
        assert_eq!((p.add(&q, GO).unwrap().breakpoints(), q.mul(&p, GO).unwrap().breakpoints()), (want.clone(), want));
        let o = Options { breakpoints: vec![e + d], ..Options::default() };
        let r = p.compose(&mut id, &o, GO).unwrap().resolved().unwrap();
        assert_eq!(r.breakpoints().len(), if d < 7e-13 { 1 } else { 2 });
    }
}

/// The limits of SPEC.md 2 and 6, from both sides.
#[test]
fn what_is_refused() {
    let run = |a: f64, b: f64, o: Options| build(&mut id, a, b, &o, GO).map(|r| r.is_resolved());
    let d = Options::default;
    // the interval: at least 2^-40 of its larger end and 2^-960
    let p = |k: i32| 2f64.powi(k);
    assert_eq!((run(1.0 - p(-40), 1.0, d()), run(1.0 - p(-41), 1.0, d())), (Ok(true), Err(Error::BadInterval)));
    assert_eq!((run(0.0, p(-960), d()), run(0.0, p(-961), d())), (Ok(true), Err(Error::BadInterval)));
    assert_eq!(Cheb::from_coeffs(0.0, p(-961), vec![1.0]).err(), Some(Error::BadInterval));
    // breakpoints
    for (x, ok) in [(0.5 + p(-40), true), (0.5 + p(-42), false)] {
        assert_eq!(run(0.0, 1.0, Options { breakpoints: vec![0.5, x], ..d() }).is_ok(), ok);
    }
    // more than 10000 pieces, once the most
    let breakpoints: Vec<f64> = (1..12_000).map(f64::from).collect();
    let r = build(&mut id, 0.0, 12e3, &Options { breakpoints, max_pieces: 12_000, max_len: 17, ..d() }, GO).unwrap().resolved().unwrap();
    assert!(r.pieces().len() == 12_000 && (r.integral().unwrap() - 72e6).abs() < 1e-6, "{:?}", r.integral());
    // eps
    for (eps, ok) in [(p(-52), true), (0.99, true), (p(-52) * 0.75, false), (1.0, false)] {
        assert_eq!(run(0.0, 1.0, Options { eps, ..d() }), if ok { Ok(true) } else { Err(Error::BadOption("eps")) });
    }
    for (max_len, ok) in [(17, true), ((1 << 20) + 2, true), (MAX_COEFFS, true), (16, false), (MAX_COEFFS + 1, false)] {
        assert_eq!(run(0.0, 1.0, Options { max_len, ..d() }), if ok { Ok(true) } else { Err(Error::BadOption("max_len")) });
    }
    for (max_pieces, ok) in [(1, true), (10_001, true), (usize::MAX, true), (0, false)] {
        assert_eq!(run(0.0, 1.0, Options { max_pieces, ..d() }), if ok { Ok(true) } else { Err(Error::BadOption("max_pieces")) });
    }
}

/// SPEC.md 2, splitting: an edge at an end of the domain is replaced by the point at 1 % of the width. x^(5/2) needs one such cut.
#[test]
fn an_edge_at_an_end() {
    let run = |f: fn(f64) -> f64| {
        let o = Options { split: true, ..Options::default() };
        build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), 0.0, 1.0, &o, GO).unwrap().resolved().unwrap()
    };
    let (p, q) = (run(|x| x.powf(2.5)), run(|x| (1.0 - x).powf(2.5)));
    assert_eq!((p.breakpoints(), q.breakpoints()), (vec![0.01], vec![0.99]));
    for r in [p, q] {
        assert!((r.integral().unwrap() - 2.0 / 7.0).abs() < 1e-15);
    }
}

/// The last Legendre coefficient of T_n is 4^n/(2 binom(2n, n)), here from mpmath with 40 digits. A plain product for the binomial
/// coefficients is off by 2e-15 of it.
#[test]
fn legendre_coefficients_of_high_degree() {
    for (n, want) in [(3000, 48.542670383011927163), (4000, 56.05166375109825611)] {
        let l = cheb_to_legendre(&[vec![0.0; n], vec![1.0]].concat(), GO).unwrap();
        assert!((l[n] / want - 1.0).abs() < 7e-16, "{n} {:?}", l[n]);
    }
}

/// SPEC.md 4.3: |p| is above its bound at both ends of a certified bracket, with opposite signs. Widening the bracket by 4 units
/// afterwards can cost a little of that, so half of the bound is asked for here. Nine roots up to 1e-2 apart or in one point.
#[test]
fn ends_of_certified_brackets() {
    let mut s = 77u64;
    let mut unit = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    };
    let mut seen = 0;
    for i in 0..400 {
        let z = 0.9 * unit();
        let step = if i % 2 == 0 { 0.0 } else { 10f64.powf(3.0 * unit() - 5.0) };
        let mut p = line(-1.0, 1.0, (0..3 + i % 9).map(|_| unit()).collect());
        for j in 0..9 {
            p = p.mul(&line(-1.0, 1.0, vec![-(z + step * j as f64), 1.0]), GO).unwrap();
        }
        for r in p.roots(GO).unwrap().iter().filter(|r| r.certified) {
            let ((l, dl), (h, dh)) = (p.eval_bound(r.lo).unwrap(), p.eval_bound(r.hi).unwrap());
            assert!(l * h < 0.0 && l.abs() > 0.5 * dl && h.abs() > 0.5 * dh, "{i} {r:?} {l:e} {dl:e} {h:e} {dh:e}");
            seen += 1;
        }
    }
    assert!(seen > 300, "{seen}");
}
