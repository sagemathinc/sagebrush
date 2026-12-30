use sagebrush_chebfun1d::*;
use std::cell::Cell;
use std::f64::consts::PI;

const GO: Cancel = &|| false;

fn real(f: impl Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> Outcome<f64> {
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, o, GO).unwrap()
}
fn fit(f: impl Fn(f64) -> f64, a: f64, b: f64) -> Cheb<f64> {
    real(f, a, b, &Options::default()).resolved().expect("resolved")
}
fn split() -> Options {
    Options { split: true, ..Options::default() }
}
fn complex(f: impl Fn(f64) -> C64, a: f64, b: f64) -> Cheb<C64> {
    build(&mut |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, &Options::default(), GO)
        .unwrap().resolved().unwrap()
}
fn err(p: &Cheb<f64>, f: impl Fn(f64) -> f64) -> f64 {
    let (a, b) = p.domain();
    (0..2000).map(|i| a + (b - a) * ((i as f64 * 0.6180339887498949) % 1.0)).map(|x| (p.eval(x).unwrap() - f(x)).abs()).fold(0.0, f64::max)
}
/// Bessel I_k(1) by its series.
fn bessel_i1(k: usize) -> f64 {
    let mut t = (1..=k).fold(1.0, |t, j| t * 0.5 / j as f64);
    let mut s = 0.0;
    for m in 1..30 {
        s += t;
        t *= 0.25 / (m * (m + k)) as f64;
    }
    s
}

#[test]
fn chop_examples_printed_in_the_paper() {
    let c: Vec<f64> = (1..=50).map(|k| 10f64.powi(-k)).collect();
    let with = |s: f64| -> Vec<f64> { c.iter().enumerate().map(|(i, c)| c + s * (((i + 1) * (i + 1)) as f64).cos()).collect() };
    let e = f64::EPSILON;
    assert_eq!(standard_chop(&c, e), 18);
    assert_eq!(standard_chop(&with(1e-16), e), 15);
    assert_eq!(standard_chop(&with(1e-13), e), 13);
    assert_eq!(standard_chop(&with(1e-10), e), 50);
    assert_eq!(standard_chop(&with(1e-10), 1e-10), 10);
}

#[test]
fn lengths_printed_in_the_paper() {
    let f = |x: f64| if x <= -1.0 { 0.0 } else { 3.0 * (-1.0 / (x + 1.0)).exp() - (x + 1.0) };
    let p = fit(f, -1.0, 1.0);
    // the paper prints 166; range from check/chop_noise.py
    assert!((143..=207).contains(&p.len()), "{}", p.len());
    // by mpmath; the paper prints 0.108671573231256, which is wrong from the 11th digit on
    let m = p.max(GO).unwrap();
    assert!((m.value - 0.10867157324127973).abs() < 1e-14);
    let r = p.roots(GO).unwrap();
    // the triple-flat end at -1 plus two simple roots
    assert!(r.len() >= 3 && (r[0].x + 1.0).abs() < 1e-12, "{r:?}");
    assert!((r[r.len() - 2].x + 0.338683188672833).abs() < 1e-14 && (r[r.len() - 1].x - 0.615348950784159).abs() < 1e-14);
    assert_eq!(fit(|x| (128.0 * x.acos()).cos(), -1.0, 1.0).len(), 129);
    for s in [500, -500] {
        assert_eq!(fit(|x| 2f64.powi(s) * f(x), -1.0, 1.0).len(), p.len());
    }
}

#[test]
fn closed_coefficients() {
    let p = fit(f64::exp, -1.0, 1.0);
    let c = p.pieces()[0].coeffs();
    for (k, c) in c.iter().enumerate() {
        let want = if k == 0 { 1.0 } else { 2.0 } * bessel_i1(k);
        assert!((c - want).abs() < 1e-15, "{k}");
    }
    let p = fit(|x| 1.0 / (1.0 + 25.0 * x * x), -1.0, 1.0);
    // 1/(1+25x^2) = sum' 2(-1)^j rho^(2j)/sqrt(26) T_2j, rho = (sqrt(26)-1)/5
    let rho = (26f64.sqrt() - 1.0) / 5.0;
    for (k, c) in p.pieces()[0].coeffs().iter().enumerate() {
        let want = match k {
            0 => 1.0 / 26f64.sqrt(),
            k if k % 2 == 1 => 0.0,
            k => 2.0 / 26f64.sqrt() * rho.powi(k as i32) * if k % 4 == 0 { 1.0 } else { -1.0 },
        };
        assert!((c - want).abs() < 2e-15, "{k} {c} {want}");
    }
    for n in [0usize, 1, 2, 5, 16, 17, 31, 64, 100] {
        let c = [vec![0.0; n], vec![1.0]].concat();
        let t = Cheb::from_coeffs(-1.0, 1.0, c).unwrap();
        let p = fit(|x| t.eval(x).unwrap(), -1.0, 1.0);
        let c = p.pieces()[0].coeffs();
        assert_eq!(c.len(), n + 1);
        assert!(c.iter().enumerate().all(|(k, c)| (c - if k == n { 1.0 } else { 0.0 }).abs() < 2e-14), "{n}");
    }
}

#[test]
fn unresolved_and_split() {
    assert!(!real(f64::abs, -1.0, 1.0, &Options::default()).is_resolved());
    let sign = |x: f64| if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 };
    assert!(!real(sign, -1.0, 1.0, &Options::default()).is_resolved());
    let p = real(f64::abs, -1.0, 1.0, &split()).resolved().unwrap();
    assert_eq!((p.breakpoints(), p.len()), (vec![0.0], 4));
    let p = real(sign, -1.0, 1.0, &split()).resolved().unwrap();
    assert_eq!((p.breakpoints(), p.len()), (vec![0.0], 2));
    assert!(p.roots(GO).unwrap().is_empty());
    for e in [1.0 / 3.0, 1e-7, -0.7123, 0.999] {
        let f = |x: f64| if x < e { x.sin() } else { 2.0 + x.cos() };
        let p = real(f, -1.0, 1.0, &split()).resolved().unwrap();
        assert_eq!(p.pieces().len(), 2, "{e}");
        assert!((p.breakpoints()[0] - e).abs() < 1e-15 && err(&p, f) < 1e-14);
        let f = |x: f64| (x - e).abs() + x.exp();
        let p = real(f, -1.0, 1.0, &split()).resolved().unwrap();
        assert!(err(&p, f) < 1e-14 && p.pieces().len() == 2, "{e} {:?}", p.breakpoints());
    }
    let p = real(f64::sqrt, 0.0, 1.0, &split());
    let q = match &p { Outcome::Resolved(q) | Outcome::Unresolved(q) => q };
    assert!((q.integral().unwrap() - 2.0 / 3.0).abs() < 1e-14, "{} {}", p.is_resolved(), q.pieces().len());
    let o = Options { breakpoints: vec![0.0], ..Options::default() };
    assert_eq!(real(f64::abs, -1.0, 1.0, &o).resolved().unwrap().len(), 4);
}

#[test]
fn calculus() {
    let p = fit(|x| (3.0 * x).sin() * x.exp(), -2.0, 5.0);
    let anti = |x: f64| x.exp() * ((3.0 * x).sin() - 3.0 * (3.0 * x).cos()) / 10.0;
    let s = p.norm_inf(GO).unwrap();
    assert!((p.integral().unwrap() - (anti(5.0) - anti(-2.0))).abs() < 1e-14 * s);
    let q = p.antiderivative().unwrap();
    assert!(q.eval(-2.0).unwrap().abs() < 1e-14 * s);
    assert!(err(&q, |x| anti(x) - anti(-2.0)) < 2e-14 * s);
    assert!(err(&q.derivative().unwrap(), |x| p.eval(x).unwrap()) < 1e-13 * s);
    let g = fit(f64::cos, -2.0, 5.0);
    assert!(err(&p.mul(&g, GO).unwrap(), |x| (3.0 * x).sin() * x.exp() * x.cos()) < 1e-14 * s);
    assert!(err(&p.add(&g, GO).unwrap(), |x| (3.0 * x).sin() * x.exp() + x.cos()) < 1e-14 * s);
    assert_eq!(p.sub(&p, GO).unwrap().len(), 1);
    let h = g.compose(&mut |v: &[f64], y: &mut [f64]| v.iter().zip(y).for_each(|(v, y)| *y = v.exp()), &Options::default(), GO);
    assert!(err(&h.unwrap().resolved().unwrap(), |x| x.cos().exp()) < 1e-14);
    // different breakpoints
    let u = real(|x| (x - 0.5).abs(), -1.0, 1.0, &split()).resolved().unwrap();
    let v = real(|x| (x + 0.25).abs(), -1.0, 1.0, &split()).resolved().unwrap();
    let w = u.mul(&v, GO).unwrap();
    assert_eq!(w.breakpoints(), vec![-0.25, 0.5]);
    assert!(err(&w, |x| (x - 0.5).abs() * (x + 0.25).abs()) < 1e-15);
}

#[test]
fn norms() {
    let p = fit(|x| (5.0 * PI * x).sin(), -1.0, 1.0);
    assert!((p.norm1(GO).unwrap() - 4.0 / PI).abs() < 1e-14);
    assert!((p.norm2(GO).unwrap() - 1.0).abs() < 1e-14);
    assert!((p.norm_inf(GO).unwrap() - 1.0).abs() < 1e-14);
    let z = complex(|x| C64::new((3.0 * x).cos(), (3.0 * x).sin()), -1.0, 1.0);
    for (n, w) in [(z.norm1(GO), 2.0), (z.norm2(GO), 2f64.sqrt()), (z.norm_inf(GO), 1.0)] {
        assert!((n.unwrap() - w).abs() < 1e-13);
    }
    let z = complex(|x| C64::new(x - 0.25, 2.0 * x - 0.5), -1.0, 1.0);
    let r = z.roots(GO).unwrap();
    assert!(r.len() == 1 && (r[0].x - 0.25).abs() < 1e-15, "{r:?}");
    assert!((z.norm1(GO).unwrap() - 5f64.sqrt() * (0.75f64.powi(2) + 1.25f64.powi(2)) / 2.0).abs() < 1e-13);
}

#[test]
fn roots_known() {
    let p = fit(|x| (PI * x).sin(), -20.0, 20.0);
    let r = p.roots(GO).unwrap();
    assert_eq!(r.len(), 41, "{r:?}");
    for (i, r) in r.iter().enumerate() {
        assert!((r.x - (i as f64 - 20.0)).abs() < 4e-14 && r.count == 1 && r.lo <= r.x && r.x <= r.hi, "{r:?}");
        assert!(r.certified || i == 0 || i == 40);
    }
    // cos(n acos x): degree far above the subdivision limit
    for n in [51usize, 300, 2000] {
        let r = Cheb::from_coeffs(-1.0, 1.0, [vec![0.0; n], vec![1.0]].concat()).unwrap().roots(GO).unwrap();
        assert_eq!(r.len(), n);
        for (k, r) in r.iter().rev().enumerate() {
            let x = (PI * (2 * k + 1) as f64 / (2 * n) as f64).cos();
            assert!((r.x - x).abs() < 2e-15 && r.certified && r.count == 1, "{n} {k} {r:?} {x}");
        }
    }
    // no roots, multiple roots, a constant, zero
    assert!(fit(|x| x * x + 1e-10, -1.0, 1.0).roots(GO).unwrap().is_empty());
    for (m, tol) in [(2, 1e-9), (3, 1e-9), (4, 1e-4), (5, 1e-3)] {
        let r = fit(|x| (x - 0.3).powi(m), -1.0, 1.0).roots(GO).unwrap();
        assert!(r.len() == 1 && (r[0].x - 0.3).abs() < tol, "{m} {r:?}");
        assert!(r[0].flat || r[0].count == m as usize, "{m} {r:?}");
        assert_eq!(r[0].certified, m % 2 == 1);
    }
    assert!(fit(|_| 3.0, 0.0, 1.0).roots(GO).unwrap().is_empty());
    let r = fit(|_| 0.0, 0.0, 4.0).roots(GO).unwrap();
    assert!(r.len() == 1 && r[0].flat && (r[0].lo, r[0].hi) == (0.0, 4.0));
    let r = fit(|x| (-x * x).exp(), -20.0, 20.0).roots(GO).unwrap();
    assert!(r.len() == 2 && r.iter().all(|r| r.flat), "{r:?}");
    // a root at a breakpoint is reported once
    let o = Options { breakpoints: vec![0.0, 0.5], ..Options::default() };
    let r = real(|x| x * (x - 0.5), -1.0, 1.0, &o).resolved().unwrap().roots(GO).unwrap();
    assert!(r.len() == 2 && r[0].x.abs() < 1e-15 && (r[1].x - 0.5).abs() < 1e-15, "{r:?}");
}

#[test]
fn conversions() {
    let (a, e) = cheb_to_monomial(&[0.0, 0.0, 0.0, 0.0, 0.0, 1.0], GO).unwrap();
    assert_eq!(a, [0.0, 5.0, 0.0, -20.0, 0.0, 16.0]);
    assert!(e.iter().all(|e| *e < 1e-12));
    let (c, _) = monomial_to_cheb(&a, GO).unwrap();
    assert_eq!(c, [0.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    // T_4 = -1/15 P_0 - 16/21 P_2 + 64/35 P_4;  P_3 = 3/8 T_1 + 5/8 T_3
    let l = cheb_to_legendre(&[0.0, 0.0, 0.0, 0.0, 1.0], GO).unwrap();
    for (l, w) in l.iter().zip([-1.0 / 15.0, 0.0, -16.0 / 21.0, 0.0, 64.0 / 35.0]) {
        assert!((l - w).abs() < 1e-15);
    }
    assert_eq!(legendre_to_cheb(&[0.0, 0.0, 0.0, 1.0], GO).unwrap(), [0.0, 0.375, 0.0, 0.625]);
    let c: Vec<f64> = (0..3000).map(|k| ((k * k) as f64).sin() / (1.0 + k as f64)).collect();
    let d = legendre_to_cheb(&cheb_to_legendre(&c, GO).unwrap(), GO).unwrap();
    assert!(c.iter().zip(&d).all(|(x, y)| (x - y).abs() < 1e-13));
    assert_eq!(cheb_to_monomial(&vec![1.0; 2000], GO), Err(Error::Overflow));
    assert_eq!(cheb_to_monomial(&[], GO), Err(Error::Empty));
}

#[test]
fn errors() {
    let o = Options::default();
    let mut f = |x: &[f64], y: &mut [f64]| y.copy_from_slice(x);
    for (a, b) in [(1.0, 1.0), (1.0, 0.0), (f64::NAN, 1.0), (0.0, f64::INFINITY), (1.0, 1.0 + 1e-15), (0.0, 1e-300)] {
        assert_eq!(build(&mut f, a, b, &o, GO).err(), Some(Error::BadInterval));
    }
    for eps in [0.0, 1e-17, 1.0, f64::NAN] {
        assert!(matches!(build(&mut f, 0.0, 1.0, &Options { eps, ..o.clone() }, GO), Err(Error::BadOption(_))));
    }
    for breakpoints in [vec![0.0], vec![2.0], vec![0.5, 0.5], vec![0.6, 0.5], vec![f64::NAN]] {
        assert_eq!(build(&mut f, 0.0, 1.0, &Options { breakpoints, ..o.clone() }, GO).err(), Some(Error::BadBreakpoints));
    }
    let mut g = |x: &[f64], y: &mut [f64]| y.iter_mut().zip(x).for_each(|(y, x)| *y = 1.0 / x);
    assert_eq!(build(&mut g, 0.0, 1.0, &o, GO).err(), Some(Error::NonFinite { x: 0.0 }));
    let p = fit(f64::sin, 0.0, 1.0);
    assert_eq!(p.eval(1.5), Err(Error::OutsideDomain));
    assert_eq!(p.eval(f64::NAN), Err(Error::OutsideDomain));
    assert_eq!(p.add(&fit(f64::sin, 0.0, 2.0), GO).err(), Some(Error::DomainMismatch));
    assert_eq!(fit(|_| 1e308, 0.0, 1e10).integral(), Err(Error::Overflow));
}

#[test]
fn cancel_everywhere() {
    // stop at the k-th question, for every k until the call goes through
    fn all<T>(name: &str, mut run: impl FnMut(Cancel) -> Result<T, Error>) {
        let mut k = 0u64;
        loop {
            let left = Cell::new(k);
            let r = run(&|| {
                let l = left.get();
                left.set(l.saturating_sub(1));
                l == 0
            });
            match r {
                Ok(_) => break,
                Err(e) => assert_eq!(e, Error::Cancelled, "{name}"),
            }
            k += 1 + k / 8;
            assert!(k < 1_000_000);
        }
        assert!(k > 0, "{name} never asked");
    }
    let c: Vec<f64> = (0..400).map(|k| 1.0 / (1.0 + k as f64)).collect();
    let p = Cheb::from_coeffs(-1.0, 1.0, c.clone()).unwrap();
    all("build", |g| build(&mut |x: &[f64], y: &mut [f64]| y.iter_mut().zip(x).for_each(|(y, x)| *y = x.abs().sqrt()), -1.0, 1.0, &split(), g));
    all("roots", |g| p.roots(g));
    all("max", |g| p.max(g));
    all("mul", |g| p.mul(&p, g));
    all("norm1", |g| p.norm1(g));
    all("mono", |g| cheb_to_monomial(&c, g));
    all("leg", |g| cheb_to_legendre(&c, g));
}
