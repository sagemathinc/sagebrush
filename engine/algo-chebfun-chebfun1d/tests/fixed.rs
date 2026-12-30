//! Fixed numbers for every public function and output field. Unless a comment says otherwise they were computed by
//! check/fixed.py (exact fractions or mpmath with 40 digits); it shares no code with src/.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;
const EPS: f64 = f64::EPSILON;

fn with(f: impl Fn(f64) -> f64, a: f64, b: f64, o: Options) -> Outcome<f64> {
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, &o, GO).unwrap()
}
fn fit(f: impl Fn(f64) -> f64, a: f64, b: f64) -> Cheb<f64> {
    with(f, a, b, Options::default()).resolved().unwrap()
}
fn at(breakpoints: Vec<f64>) -> Options {
    Options { breakpoints, ..Options::default() }
}
#[track_caller]
fn near(x: f64, want: f64, tol: f64) {
    assert!((x - want).abs() <= tol, "{x:?}, not {want:?}");
}
#[track_caller]
fn all(x: &[f64], want: &[f64], tol: f64) {
    assert!(x.len() == want.len() && x.iter().zip(want).all(|(x, w)| (x - w).abs() <= tol), "{x:?}, not {want:?}");
}
fn coeffs(p: &Cheb<f64>) -> &[f64] {
    assert_eq!(p.pieces().len(), 1);
    p.pieces()[0].coeffs()
}

/// Series on [0, 4]; dyadic, so that most results are exact.
fn c() -> Cheb<f64> {
    Cheb::from_coeffs(0.0, 4.0, vec![1.0, 2.0, 3.0]).unwrap()
}
fn d() -> Cheb<f64> {
    Cheb::from_coeffs(0.0, 4.0, vec![0.5, -1.0, 0.25, 2.0]).unwrap()
}
/// exp(x) cos(3x) on [1/2, 3]
fn u() -> Cheb<f64> {
    fit(|x| x.exp() * (3.0 * x).cos(), 0.5, 3.0)
}
/// x^2 - 1/2 left of 1, 3 - x right of it, on [0, 5]
fn v() -> Cheb<f64> {
    with(|x| if x < 1.0 { x * x - 0.5 } else { 3.0 - x }, 0.0, 5.0, at(vec![1.0])).resolved().unwrap()
}
/// (x - 5/4) (1 + ix) exp(2ix) on [1/2, 3]
fn z() -> Cheb<C64> {
    let f = |x: f64| {
        let (s, c) = (2.0 * x).sin_cos();
        C64::new((x - 1.25) * (c - x * s), (x - 1.25) * (s + x * c))
    };
    build(&mut |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), 0.5, 3.0, &Options::default(), GO)
        .unwrap().resolved().unwrap()
}

#[test]
fn arithmetic_on_series() {
    let (c, d) = (c(), d());
    // by hand
    assert_eq!(coeffs(&c.add(&d, GO).unwrap()), [1.5, 1.0, 3.25, 2.0]);
    assert_eq!(coeffs(&c.sub(&d, GO).unwrap()), [0.5, 3.0, 2.75, -2.0]);
    assert_eq!(coeffs(&d.scale(-1.5).unwrap()), [-0.75, 1.5, -0.375, -3.0]);
    assert_eq!(coeffs(&c.mul(&d, GO).unwrap()), [-0.125, 1.75, 2.75, 0.75, 2.375, 3.0]);
    assert_eq!(coeffs(&d.derivative().unwrap()), [2.5, 0.5, 6.0]);
    all(coeffs(&d.antiderivative().unwrap()), &[11.0 / 6.0, 0.75, -1.5, 1.0 / 12.0, 0.5], 1e-15);
    near(d.integral().unwrap(), 5.0 / 3.0, 1e-15);
    near(d.norm2(GO).unwrap(), 3.6177472601185448338, 1e-14);
    // long factors go through the cosine transform
    let line = |c: Vec<f64>| Cheb::from_coeffs(0.0, 4.0, c).unwrap();
    let e = line((0..20).map(|k| 1.0 / (k + 1) as f64).collect());
    let g = line((0..18).map(|k| [1.0, -1.0][k % 2] / (k + 2) as f64).collect());
    let r = e.mul(&g, GO).unwrap();
    let r: Vec<f64> = [0, 1, 2, 17, 18, 36].iter().map(|&k| coeffs(&r)[k]).collect();
    all(&r, &[0.4424556137017437327, -0.079287349983589936025, 0.27261358352689622039, -0.024571611094443911781, 0.0048245614035087719298, -0.0013157894736842105263], 1e-15);
    // coefficients below 2^-52 of the scale of the operation go, others stay (by hand)
    let t = line(vec![1.0, 0.0, 1.5 * EPS]);
    assert_eq!(t.add(&line(vec![1.0]), GO).unwrap().len(), 1);
    assert_eq!(t.sub(&line(vec![0.25]), GO).unwrap().len(), 3);
    assert_eq!(t.mul(&line(vec![1.0]), GO).unwrap().len(), 3);
    assert_eq!(line(vec![1.0, 0.0, 0.75 * EPS]).mul(&line(vec![2.0]), GO).unwrap().len(), 1);
}

#[test]
fn values_and_bounds() {
    // at x = 3, t = 1/2: b_2 = 3, b_1 = 5, p = 1/2, and the sizes of all products and sums add up to 21 (by hand)
    let c = c();
    assert_eq!(c.eval(3.0), Ok(0.5));
    assert_eq!(c.eval_many(&[3.0, 0.0, 4.0, 2.0], GO).unwrap(), [0.5, 2.0, 6.0, -2.0]);
    let (y, e) = c.eval_bound(3.0).unwrap();
    assert_eq!(y, 0.5);
    near(e / (21.0 * EPS / 2.0), 1.0, 1e-6);
    assert!(e >= 21.0 * EPS / 2.0);
    // more points than one block, both paths
    let x: Vec<f64> = (0..21).map(|i| 0.5 + 0.125 * i as f64).collect();
    let y = u().eval_many(&x, GO).unwrap();
    x.iter().zip(&y).for_each(|(x, y)| near(*y, x.exp() * (3.0 * x).cos(), 1e-13));
    // at a breakpoint the piece on the right
    let v = v();
    assert_eq!(v.eval(1.0), Ok(2.0));
    near(v.eval(1.0 - 1e-9).unwrap(), 0.5, 3e-9);
    assert_eq!(v.eval_many(&[4.0, 1.0, 0.0], GO).unwrap(), [-1.0, 2.0, -0.5]);
    assert_eq!((v.eval(5.5), v.eval_many(&[-0.1], GO)), (Err(Error::OutsideDomain), Err(Error::OutsideDomain)));
}

#[test]
fn shape_of_the_result() {
    let p = fit(f64::exp, 0.5, 3.0);
    all(&coeffs(&p)[..6], &[8.231779110944526921, 8.6926889422421347218, 2.5552559143016382872, 0.51587001647689220289, 0.079079835212555713266, 0.0097590711165356379902], 1e-14);
    near(p.eval(0.75).unwrap(), 2.1170000166126746685, 1e-14);
    near(p.eval(2.9).unwrap(), 18.174145369443059328, 3e-14);
    assert_eq!((p.domain(), p.is_empty(), p.breakpoints()), ((0.5, 3.0), false, vec![]));
    assert_eq!((p.pieces()[0].interval(), p.pieces()[0].tol(), p.len()), ((0.5, 3.0), EPS, coeffs(&p).len()));
    // the tolerance of a piece is relative to its own largest value
    let p = with(f64::exp, 0.0, 3.0, at(vec![1.0])).resolved().unwrap();
    near(p.pieces()[0].tol(), 1.6407000422559492819e-15, 1e-28);
    assert_eq!((p.pieces()[1].tol(), p.breakpoints()), (EPS, vec![1.0]));
    assert_eq!((p.pieces()[0].interval(), p.pieces()[1].interval()), ((0.0, 1.0), (1.0, 3.0)));
    assert_eq!((v().domain(), v().len(), v().pieces()[1].coeffs().len()), ((0.0, 5.0), 5, 2));
    assert_eq!(MAX_COEFFS, 1073741825);
}

#[test]
fn every_option_counts() {
    // eps: the length and the tolerance of the piece
    let f = |x: f64| 1.0 / (1.0 + 25.0 * x * x);
    let p = with(f, -1.0, 1.0, Options { eps: 1e-6, ..Options::default() }).resolved().unwrap();
    // the coefficients are below 1e-6 of the largest from degree 74 on (closed form in tests/basic.rs), 1e-8 from 98
    assert!((74..=100).contains(&p.len()) && p.pieces()[0].tol() == 1e-6, "{}", p.len());
    assert!((180..=230).contains(&fit(f, -1.0, 1.0).len()));
    // max_len: T_60 needs 65 samples or more, and 65 doesn't show a plateau
    let t = |x: f64| (60.0 * x.acos()).cos();
    for (max_len, ok) in [(65, false), (128, false), (129, true)] {
        assert_eq!(with(t, -1.0, 1.0, Options { max_len, ..Options::default() }).is_resolved(), ok, "{max_len}");
    }
    // split and max_pieces: floor has 4 pieces on [0, 4]
    for (split, max_pieces, pieces, ok) in [(false, 9, 1, false), (true, 3, 3, false), (true, 4, 4, true)] {
        let o = Options { split, max_pieces, max_len: 1025, ..Options::default() };
        let r = with(|x| x.min(3.5).floor(), 0.0, 4.0, o);
        assert_eq!(r.is_resolved(), ok);
        let (Outcome::Resolved(p) | Outcome::Unresolved(p)) = r;
        assert_eq!(p.pieces().len(), pieces);
        if ok {
            assert_eq!((p.breakpoints(), p.len()), (vec![1.0, 2.0, 3.0], 4));
            assert_eq!(p.eval_many(&[0.5, 1.5, 2.5, 3.5], GO).unwrap(), [0.0, 1.0, 2.0, 3.0]);
        }
    }
    let o = Options::default();
    assert_eq!((o.eps, o.max_len, o.breakpoints, o.split, o.max_pieces), (2f64.powi(-52), 65537, vec![], false, 1000));
}

#[test]
fn where_f_is_sampled() {
    // SPEC.md 2 by hand: cos(pi j/16), the two fixed points 2 {k (sqrt 5 - 1)/2} - 1, then the rest of cos(pi j/256)
    let points = |o: Options| {
        let mut x = Vec::new();
        let mut f = |t: &[f64], y: &mut [f64]| {
            x.extend_from_slice(t);
            y.copy_from_slice(t);
        };
        assert!(build(&mut f, -2.0, 6.0, &o, GO).unwrap().is_resolved());
        x
    };
    let x = points(Options::default());
    assert_eq!((x.len(), x[0], x[8], x[16]), (259, 6.0, 2.0, -2.0));
    near(x[4], 2.0 + 8f64.sqrt(), 1e-15);
    all(&x[17..19], &[2.0 + 4.0 * 0.23606797749978969641, 2.0 - 4.0 * 0.52786404500042060718], 4e-15);
    near(x[19], 2.0 + 4.0 * 0.99992470183914454092, 2e-15); // cos(pi/256)
    // beside a breakpoint e at a distance of 2^-51 max(|a|, |b|) of each piece
    let x = points(at(vec![1.0]));
    assert!(x.contains(&(1.0 - 2f64.powi(-50))) && x.contains(&(1.0 + 6.0 * 2f64.powi(-51))) && !x.contains(&1.0));
}

#[test]
fn what_the_acceptance_test_lets_pass() {
    // noise up to about (64 + 1024) 2^-52 = 2.4e-13 of the largest |f| (SPEC.md 2, step 4)
    for (h, ok) in [(3e-14, true), (1.8e-13, true), (3.6e-13, false)] {
        let f = |x: f64| (5.0 * x).sin() + h * (7e8 * x).sin();
        assert_eq!(with(f, -1.0, 1.0, Options { max_len: 1025, ..Options::default() }).is_resolved(), ok, "{h}");
    }
    // the same with values near 1000
    let f = |x: f64| 1000.0 * (5.0 * x).sin() + 1.8e-10 * (7e8 * x).sin();
    assert!(with(f, -1.0, 1.0, Options { max_len: 1025, ..Options::default() }).is_resolved());
    // (T_4 + T_12)/2 is 0 at 12 of the 17 samples and +-1 at the others, so the median is 0: at most 64 * 2^-52 = 1.42e-14
    for (h, ok) in [(1.2e-14, true), (1.7e-14, false)] {
        let f = |x: f64| 1.0 + 0.5 * h * ((4.0 * x.acos()).cos() + (12.0 * x.acos()).cos());
        assert_eq!(with(f, -1.0, 1.0, Options { max_len: 17, ..Options::default() }).is_resolved(), ok, "{h}");
    }
    // a constant and a small tail: what is dropped adds up to at most 32 * 2^-52 of the largest |f|, and aliasing can double it
    for (w, c, a, b) in [(11.0, 0.0, 1.3, 7.5), (6.2330676614499225, 0.6524269263667506, 2.4592795317892575, 7.6755160537643885)] {
        let f = |x: f64| (w * x).tanh() - c;
        let p = fit(f, a, b);
        let e = (0..1000).map(|i| a + (b - a) * i as f64 / 1000.0).map(|x| (p.eval(x).unwrap() - f(x)).abs()).fold(0.0, f64::max);
        assert!(e <= 66.0 * EPS * (1.0 - c), "{w}: {} {e:e}", p.len());
    }
    // far from 0 the second try allows for what rounding x does to the varying part, 1e-5 abs(x - e), not to the constant
    let f = |x: f64| 1000.0 + 1e-5 * (x - 1000.3).abs();
    assert!(!with(f, 1000.0, 1001.0, Options { max_len: 4097, ..Options::default() }).is_resolved());
    // splitting starts when 129 samples aren't enough; degree n shows a plateau from 1.25 (n+1) + 5 samples on
    for (n, one) in [(90.0, true), (100.0, false)] {
        let p = with(|x| (n * x.acos()).cos(), -1.0, 1.0, Options { split: true, ..Options::default() }).resolved().unwrap();
        assert_eq!(p.pieces().len() == 1, one, "{n}");
    }
}

#[test]
fn zeros_at_breakpoints() {
    use std::f64::consts::PI;
    let whole = |from: f64| -> Vec<f64> { (0..64).map(|k| k as f64 + from).collect() };
    let check = |p: Cheb<f64>, tol: f64| {
        let r = p.roots(GO).unwrap();
        assert!(r.len() == 64 && r.iter().zip(whole(1.0)).all(|(r, z)| (r.x - z).abs() < tol && r.count == 1 && !r.flat), "{r:?}");
    };
    let p = with(|x| (PI * x).sin(), 0.25, 64.25, at(whole(1.0))).resolved().unwrap();
    let q = with(|x| (PI * x).cos(), 0.25, 64.25, at(whole(1.0))).resolved().unwrap();
    let one = Cheb::from_coeffs(0.25, 64.25, vec![1.0]).unwrap();
    check(p.clone(), 1e-13);
    check(p.add(&one, GO).unwrap().sub(&one, GO).unwrap(), 1e-13);
    check(p.mul(&one, GO).unwrap(), 1e-13);
    check(p.scale(-3.0).unwrap(), 1e-13);
    check(q.derivative().unwrap(), 1e-11);
    // a jump of 1e-11 isn't a zero, two zeros 2e-7 apart are two, |x| has one
    let p = with(|x| if x < 0.3 { -1e-11 } else { 1e-11 * (1.0 + x) }, -1.0, 1.0, at(vec![0.3])).resolved().unwrap();
    assert!(p.roots(GO).unwrap().is_empty());
    let p = with(|x| x - 0.3 + if x < 0.3 { -1e-9 } else { 1e-9 }, -1.0, 1.0, at(vec![0.3])).resolved().unwrap();
    assert!(p.roots(GO).unwrap().is_empty());
    for d in [1e-6, 1e-7] {
        let r = with(|x| (x - 0.3 - d) * (x - 0.3 + d), -1.0, 1.0, at(vec![0.3])).resolved().unwrap().roots(GO).unwrap();
        assert!(r.len() == 2 && r[0].count == 1 && r[1].count == 1, "{d} {r:?}");
    }
    let r = with(f64::abs, -1.0, 1.0, at(vec![0.0])).resolved().unwrap().roots(GO).unwrap();
    assert!(r.len() == 1 && r[0].x == 0.0 && r[0].count == 1 && !r[0].flat, "{r:?}");
}

#[test]
fn calculus_with_scales() {
    let u = u();
    near(u.integral().unwrap(), 0.14819231047242134085, 1e-14);
    near(u.norm1(GO).unwrap(), 10.965786689644550797, 4e-14);
    near(u.norm2(GO).unwrap(), 9.1735033106842231632, 4e-14);
    near(u.norm_inf(GO).unwrap(), 18.300540516918328976, 4e-14);
    let (lo, hi) = (u.min(GO).unwrap(), u.max(GO).unwrap());
    assert_eq!(lo.x, 3.0);
    near(lo.value, -18.300540516918328976, 4e-14);
    near(hi.x, 2.2016452871920762234, 1e-7);
    near(hi.value, 8.5759779171261634573, 3e-14);
    near(u.antiderivative().unwrap().eval(1.3).unwrap(), -1.5284914747215738354, 1e-14);
    near(u.derivative().unwrap().eval(1.3).unwrap(), 4.9071932432663933262, 1e-12);
    // pieces of different widths
    let v = v();
    near(v.integral().unwrap(), -1.0 / 6.0, 1e-15);
    near(v.norm1(GO).unwrap(), 4.3047378541243650163, 1e-14);
    near(v.norm2(GO).unwrap(), 2.3345235059857504035, 1e-14);
    let a = v.antiderivative().unwrap();
    // x^3/3 - x/2 up to 1, then - 1/6 + (4 - (3-x)^2)/2 (by hand)
    all(&[0.0, 1.0, 3.0, 5.0].map(|x| a.eval(x).unwrap()), &[0.0, -1.0 / 6.0, 11.0 / 6.0, -1.0 / 6.0], 1e-15);
    all(&[0.5, 2.0].map(|x| v.derivative().unwrap().eval(x).unwrap()), &[1.0, -1.0], 1e-14);
}

#[test]
fn roots_field_by_field() {
    let r = u().roots(GO).unwrap();
    assert_eq!(r.len(), 3);
    for (r, z) in r.iter().zip([0.52359877559829887308, 1.5707963267948966192, 2.6179938779914943654]) {
        near(r.x, z, 3e-15);
        assert!(r.lo < z && z < r.hi && r.hi - r.lo < 2e-13, "{r:?}");
        assert_eq!((r.count, r.certified, r.flat), (1, true, false));
    }
    // a bracket is at least 4 units of the last place of the larger end wide on both sides (SPEC.md 4.3)
    assert!(r.iter().all(|r| r.x - r.lo >= 12.0 * EPS && r.hi - r.x >= 12.0 * EPS), "{r:?}");
    // and not much wider if p is well scaled: x - 1001 on [1000, 1002]
    let r = Cheb::from_coeffs(1000.0, 1002.0, vec![0.0, 1.0]).unwrap().roots(GO).unwrap();
    assert!(r.len() == 1 && r[0].x == 1001.0, "{r:?}");
    for d in [r[0].x - r[0].lo, r[0].hi - r[0].x] {
        assert!((3.7..6.0).contains(&(d / (1002.0 * EPS))), "{r:?}");
    }
    // (x - 2)^2 touches 0
    let r = Cheb::from_coeffs(0.0, 4.0, vec![1.5, 0.0, 0.5]).unwrap().sub(&Cheb::from_coeffs(0.0, 4.0, vec![1.0]).unwrap(), GO).unwrap();
    let r = r.roots(GO).unwrap();
    assert!(r.len() == 1 && r[0].count == 2 && !r[0].certified && !r[0].flat && (r[0].x - 2.0).abs() < 1e-15, "{r:?}");
    // zeros of order 2 and 3, some of which the eigenvalues show as one or two real numbers
    for z in [0.28941624304954705, 0.47685945108567274, -0.20429551838494475, -0.3199787520813775] {
        for m in [2, 3] {
            let r = fit(|x| (x - z).powi(m) * x.exp(), -1.0, 1.0).roots(GO).unwrap();
            assert!(r.len() == 1 && r[0].count == m as usize && r[0].certified == (m == 3) && !r[0].flat && (r[0].x - z).abs() < [1e-7, 5e-5][m as usize - 2], "{z} {m} {r:?}");
        }
    }
    // zero left of 1
    let r = with(|x| (x - 1.0).max(0.0) * (x - 3.0), 0.0, 4.0, at(vec![1.0])).resolved().unwrap().roots(GO).unwrap();
    assert!(r.len() == 2 && r[0].flat && !r[0].certified && r[0].count == 0 && r[0].lo == 0.0 && (r[0].hi - 1.0).abs() < 1e-14, "{r:?}");
    near(r[1].x, 3.0, 2e-15);
}

#[test]
fn complex_functions() {
    let z = z();
    let pair = |w: C64, re: f64, im: f64, tol: f64| {
        near(w.re, re, tol);
        near(w.im, im, tol);
    };
    pair(z.eval(2.0).unwrap(), 0.64497102731418344108, -1.5480673027763640605, 1e-14);
    pair(z.eval_many(&[2.0], GO).unwrap()[0], 0.64497102731418344108, -1.5480673027763640605, 1e-14);
    pair(z.integral().unwrap(), 2.9720307107471189945, -0.4444811291262541014, 1e-14);
    pair(z.derivative().unwrap().eval(2.0).unwrap(), 4.5236978467859188976, -1.2643803980544941345, 1e-12);
    pair(z.antiderivative().unwrap().eval(2.0).unwrap(), 0.11053442923876249792, -0.78293416393313797854, 1e-14);
    near(z.norm1(GO).unwrap(), 4.3668743952132074647, 1e-12);
    near(z.norm2(GO).unwrap(), 3.7325985139935244135, 1e-14);
    near(z.norm_inf(GO).unwrap(), 5.533985905294663831, 1e-14);
    // |w| = (x - 1/2)^2 (3 - x) is largest inside, at x = 13/6 (by hand)
    let m = |x: f64| (x - 0.5) * (x - 0.5) * (3.0 - x);
    let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = C64::new(m(x) * (2.0 * x).cos(), m(x) * (2.0 * x).sin()));
    let w = build(&mut f, 0.5, 3.0, &Options::default(), GO).unwrap().resolved().unwrap();
    near(w.norm_inf(GO).unwrap(), 125.0 / 54.0, 1e-14);
    let r = z.roots(GO).unwrap();
    assert!(r.len() == 1 && (r[0].count, r[0].certified, r[0].flat) == (1, false, false) && r[0].lo <= r[0].x && r[0].x <= r[0].hi, "{r:?}");
    near(r[0].x, 1.25, 1e-14);
    // far from 0 one part has nearly slope 0 at the first zero, and the other one gives the position
    let (k, z1, z2) = (-98.74618004222407, 100000.23732381717, 100000.60721774073);
    let m = |x: f64| (x - z1) * (x - z2);
    let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = C64::new(m(x) * (k * x).cos(), m(x) * (k * x).sin()));
    let r = build(&mut f, 1e5, 1e5 + 1.0, &Options::default(), GO).unwrap().resolved().unwrap().roots(GO).unwrap();
    assert!(r.len() == 2 && (r[0].x - z1).abs() < 1e-10 && (r[1].x - z2).abs() < 1e-10, "{r:?}");
    // z i, z^2, z + z, z - z/2
    let i = C64::new(0.0, 1.0);
    pair(z.scale(i).unwrap().eval(2.0).unwrap(), 1.5480673027763640605, 0.64497102731418344108, 1e-14);
    pair(z.mul(&z, GO).unwrap().eval(2.0).unwrap(), -1.9805247478505736752, -1.9969171172463371833, 2e-14);
    pair(z.add(&z, GO).unwrap().eval(2.0).unwrap(), 1.2899420546283669, -3.096134605552728, 2e-14);
    let half = z.scale(C64::new(0.5, 0.0)).unwrap();
    pair(z.sub(&half, GO).unwrap().eval(2.0).unwrap(), 0.32248551365709172, -0.77403365138818203, 1e-14);
    // |z|^2 as a real function of a complex one
    let q = z.compose(&mut |w: &[C64], y: &mut [f64]| w.iter().zip(y).for_each(|(w, y)| *y = w.re * w.re + w.im * w.im), &Options::default(), GO);
    near(q.unwrap().resolved().unwrap().eval(2.0).unwrap(), 0.5625 * 5.0, 1e-13);
}

#[test]
fn splitting_makes_progress() {
    // a steep but smooth step: the edge finder keeps cutting thin slices off, until the piece is halved. The budget is
    // from this version (22453 samples; 44035 if it is never halved), not from an independent source
    let mut n = 0;
    let mut f = |x: &[f64], y: &mut [f64]| {
        n += x.len();
        x.iter().zip(y).for_each(|(x, y)| *y = (1e4 * (x - 0.557563931596559)).tanh());
    };
    let o = Options { split: true, ..Options::default() };
    let p = build(&mut f, 0.0, 1.0, &o, GO).unwrap().resolved().unwrap();
    assert!(n < 30_000, "{n} {}", p.pieces().len());
    near(p.integral().unwrap(), 1.0 - 2.0 * 0.557563931596559, 1e-14); // ln cosh to within exp(-8000)
}

#[test]
fn what_operations_carry_along() {
    // the larger tolerance of the two operands
    let p = with(f64::exp, 0.0, 4.0, Options { eps: 1e-6, ..Options::default() }).resolved().unwrap();
    for r in [p.add(&c(), GO), c().add(&p, GO), p.sub(&c(), GO), p.mul(&c(), GO), c().mul(&p, GO), p.scale(2.0), p.antiderivative(), p.derivative()] {
        assert_eq!(r.unwrap().pieces()[0].tol(), 1e-6);
    }
    // the error estimate isn't public, but without it these zeros are lost: (x - 100.35) (x - 100.85) exp(ikx)
    let one = Cheb::from_coeffs(100.0, 101.0, vec![C64::new(1.0, 0.0)]).unwrap();
    for k in [60.0, 61.0, 62.0, 63.0, 64.0, 65.0, 66.0, 67.0, 68.0, 69.0] {
        let m = |x: f64| (x - 100.35) * (x - 100.85);
        let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = C64::new(m(x) * (k * x).cos(), m(x) * (k * x).sin()));
        let p = build(&mut f, 100.0, 101.0, &Options::default(), GO).unwrap().resolved().unwrap();
        for q in [p.clone(), p.add(&one, GO).unwrap().sub(&one, GO).unwrap(), p.mul(&one, GO).unwrap(), one.mul(&p, GO).unwrap(), p.scale(C64::new(0.0, 5.0)).unwrap()] {
            let r = q.roots(GO).unwrap();
            assert!(r.len() == 2 && (r[0].x - 100.35).abs() < 1e-11 && (r[1].x - 100.85).abs() < 1e-11, "{k} {r:?}");
        }
        // the antiderivative of the derivative, plus the value at 100
        let q = p.derivative().unwrap().antiderivative().unwrap().add(&one.scale(p.eval(100.0).unwrap()).unwrap(), GO).unwrap();
        assert_eq!(q.roots(GO).unwrap().len(), 2, "{k}");
    }
}

#[test]
fn composition_and_its_options() {
    let mut h = |y: &[f64], w: &mut [f64]| y.iter().zip(w).for_each(|(y, w)| *w = y * y + 1.0);
    let q = v().compose(&mut h, &at(vec![2.0]), GO).unwrap().resolved().unwrap();
    assert_eq!(q.breakpoints(), [1.0, 2.0]);
    all(&q.eval_many(&[0.0, 0.5, 1.0, 5.0], GO).unwrap(), &[1.25, 1.0625, 5.0, 5.0], 1e-14);
    // |y| has a kink at y = 0, x = 3
    let mut h = |y: &[f64], w: &mut [f64]| y.iter().zip(w).for_each(|(y, w)| *w = y.abs());
    let one = |o: &Options, h: &mut dyn FnMut(&[f64], &mut [f64])| v().compose(h, o, GO).unwrap();
    assert!(!one(&Options { max_len: 1025, ..Options::default() }, &mut h).is_resolved());
    let q = one(&Options { split: true, ..Options::default() }, &mut h).resolved().unwrap();
    assert!(q.pieces().len() == 4 && (q.breakpoints()[2] - 3.0).abs() < 1e-15, "{:?}", q.breakpoints());
    near(q.integral().unwrap(), 4.3047378541243650163, 1e-14);
    // operands with different breakpoints
    let w = v().mul(&q, GO).unwrap();
    assert_eq!(w.breakpoints().len(), 3);
    all(&[0.5, 2.0, 4.0].map(|x| w.eval(x).unwrap()), &[-0.0625, 1.0, -1.0], 1e-14);
}

#[test]
fn bases() {
    let c = [1.0, 2.0, 3.0, 4.0, -5.0, 6.0];
    let (a, _) = cheb_to_monomial(&c, GO).unwrap();
    assert_eq!(a, [-7.0, 20.0, 46.0, -104.0, -40.0, 96.0]);
    let (b, _) = monomial_to_cheb(&c, GO).unwrap();
    assert_eq!(b, [0.625, 8.75, -1.0, 2.875, -0.625, 0.375]);
    let l = [1.0 / 3.0, -44.0 / 35.0, 164.0 / 21.0, 16.0 / 15.0, -64.0 / 7.0, 256.0 / 21.0];
    all(&cheb_to_legendre(&c, GO).unwrap(), &l, 4e-15);
    all(&legendre_to_cheb(&c, GO).unwrap(), &[1.046875, 4.90625, 0.6875, 4.140625, -2.734375, 2.953125], 2e-15);
    // the bounds of 4.4 for n = 3 are 10 u M with M from the recurrences with plus signs (by hand)
    let (_, e) = cheb_to_monomial(&[1.0, -2.0, 3.0, -4.0], GO).unwrap();
    for (e, m) in e.iter().zip([4.0, 14.0, 6.0, 16.0]) {
        near(e / (5.0 * EPS * m), 1.0, 1e-5);
    }
    let (_, e) = monomial_to_cheb(&[1.0, -2.0, 3.0, -4.0], GO).unwrap();
    for (e, m) in e.iter().zip([2.5, 5.0, 1.5, 1.0]) {
        near(e / (5.0 * EPS * m), 1.0, 1e-5);
    }
    assert_eq!(monomial_to_cheb(&[f64::NAN], GO), Err(Error::Overflow));
    assert_eq!(legendre_to_cheb(&[], GO), Err(Error::Empty));
}

#[test]
fn chopping_rule() {
    // 10^(-r k) + s |cos (k+1)^2|, k < n; lengths by the second implementation in check/fixed.py
    let e = 2f64.powi(-52);
    for (n, r, s, tol, want) in [
        (40, 0.5, 0.0, e, 40), (60, 0.5, 1e-16, e, 32), (120, 0.25, 1e-15, e, 61), (120, 0.25, 3e-14, e, 55), (120, 0.25, 1e-12, e, 49),
        (200, 0.1, 1e-9, 1e-10, 93), (200, 0.1, 1e-8, 1e-10, 80), (200, 0.1, 3e-8, 1e-10, 74), (17, 1.0, 0.0, 1e-3, 5),
        (300, 0.05, 1e-5, 1e-5, 104), (90, 0.2, 0.0, 1e-6, 40),
        (200, 0.05, 0.0, 1e-6, 155), (60, 0.17, 1e-6, 1e-6, 35), (60, 0.17, 0.0, 1e-6, 47), (120, 0.17, 1e-14, e, 85), (90, 0.08, 1e-5, 1e-6, 68),
    ] {
        let c: Vec<f64> = (0..n).map(|k| 10f64.powf(-r * k as f64) + s * (((k + 1) * (k + 1)) as f64).cos().abs()).collect();
        assert_eq!(standard_chop(&c, tol), want, "{n} {r} {s} {tol}");
        let z: Vec<C64> = c.iter().map(|c| C64::new(0.0, -c)).collect();
        assert_eq!(standard_chop(&z, tol), want);
    }
}

#[test]
fn scalars() {
    let (w, z) = (C64 { re: 3.0, im: -4.0 }, C64::new(1.0, 2.0));
    assert_eq!((Scalar::add(w, z), Scalar::sub(w, z), Scalar::mul(w, z)), (C64::new(4.0, -2.0), C64::new(2.0, -6.0), C64::new(11.0, 2.0)));
    assert_eq!((w.scale(2.0), w.abs(), Scalar::re(w), Scalar::im(w)), (C64::new(6.0, -8.0), 5.0, 3.0, -4.0));
    assert!(w.finite() && !C64::new(0.0, f64::NAN).finite() && !C64::new(f64::INFINITY, 0.0).finite() && C64::COMPLEX && !f64::COMPLEX);
    assert_eq!((C64::from_parts(1.0, 2.0), f64::from_parts(1.0, 2.0), C64::default()), (z, 1.0, C64::new(0.0, 0.0)));
    let x = -3.0f64;
    assert_eq!((Scalar::add(x, 1.0), Scalar::sub(x, 1.0), Scalar::mul(x, 2.0), x.scale(3.0)), (-2.0, -4.0, -6.0, -9.0));
    assert_eq!((Scalar::abs(x), Scalar::re(x), Scalar::im(x), x.finite(), f64::NAN.finite()), (3.0, -3.0, 0.0, true, false));
}

#[test]
fn messages() {
    for (e, s) in [
        (Error::BadInterval, "the interval must satisfy a < b, finite, not too short"),
        (Error::BadOption("eps"), "option out of range: eps"),
        (Error::BadBreakpoints, "breakpoints must increase strictly inside the interval"),
        (Error::NonFinite { x: 0.5 }, "the function is not finite at 0.5"),
        (Error::OutsideDomain, "point outside the domain"),
        (Error::DomainMismatch, "the domains differ"),
        (Error::TooLarge, "too many coefficients"),
        (Error::Overflow, "overflow"),
        (Error::NoConvergence, "the eigenvalue iteration did not converge"),
        (Error::Unresolved, "an inner approximation was not resolved"),
        (Error::Empty, "empty input"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}
