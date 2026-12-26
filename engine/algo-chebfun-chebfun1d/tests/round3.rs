//! Findings of the second round of reviews; every test here failed on the version that was reviewed, except where noted.
use sagebrush_chebfun1d::*;
use std::f64::consts::PI;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn build_with(f: &dyn Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> Outcome<f64> {
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, o, GO).unwrap()
}

fn split() -> Options {
    Options { split: true, ..Options::default() }
}

fn at(breakpoints: Vec<f64>) -> Options {
    Options { breakpoints, ..Options::default() }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self, a: f64, b: f64) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((self.0 >> 11) as f64 / (1u64 << 53) as f64)
    }
}

/// The roots are the given simple zeros, each once with count 1.
fn simple(r: &[RootCluster], z: &[f64], tol: f64, what: &str) {
    assert!(r.len() == z.len(), "{what}: {} roots, {} zeros; {r:?}", r.len(), z.len());
    for (r, z) in r.iter().zip(z) {
        assert!((r.x - z).abs() <= tol && r.count == 1 && !r.flat, "{what}: {z} {r:?}");
        assert!(r.lo <= r.x && r.x <= r.hi && r.hi - r.lo <= 100.0 * tol, "{what}: {r:?}");
    }
}

#[test]
fn no_zero_is_lost_at_automatic_breakpoints() {
    let f = |x: f64| (PI * x).sin();
    for l in (1..200).step_by(10 / cases(10)) {
        let l = l as f64;
        for (a, b) in [(0.0, l), (-l, l), (0.5, l + 0.5)] {
            let p = build_with(&f, a, b, &split()).resolved().unwrap();
            let z: Vec<f64> = (a.ceil() as i64..=b.floor() as i64).map(|k| k as f64).collect();
            simple(&p.roots(GO).unwrap(), &z, 1e-15 * l.max(1.0) * 8.0, &format!("[{a},{b}]"));
        }
    }
}

#[test]
fn no_zero_is_lost_at_given_breakpoints() {
    let mut g = Rng(17);
    for i in 0..cases(1500) {
        let mut z: Vec<f64> = (0..8).map(|_| g.next(-0.95, 0.95)).collect();
        z.sort_by(f64::total_cmp);
        if z.windows(2).any(|w| w[1] - w[0] < 1e-2) {
            continue;
        }
        let k = g.next(-3.0, 3.0);
        let f = |x: f64| (k * x).exp() * z.iter().map(|z| x - z).product::<f64>();
        let p = build_with(&f, -1.0, 1.0, &at(z.clone())).resolved().unwrap();
        simple(&p.roots(GO).unwrap(), &z, 1e-6, &format!("{i}"));
    }
}

#[test]
fn no_zero_is_lost_after_operations() {
    // zeros of the derivative, the antiderivative, sums and products at breakpoints of the operands
    for l in [31.0, 64.0, 76.0, 100.0, 112.0, 137.0] {
        let whole = |from: f64| -> Vec<f64> { (0..l as usize).map(|k| k as f64 + from).collect() };
        let p = build_with(&|x| (PI * x).sin(), 0.25, l + 0.25, &at(whole(1.0))).resolved().unwrap();
        let q = build_with(&|x| (PI * x).cos(), 0.25, l + 0.25, &at(whole(1.0))).resolved().unwrap();
        simple(&q.derivative().unwrap().roots(GO).unwrap(), &whole(1.0), 1e-11, "derivative");
        let one = Cheb::from_coeffs(0.25, l + 0.25, vec![2.0]).unwrap();
        simple(&p.mul(&one, GO).unwrap().roots(GO).unwrap(), &whole(1.0), 1e-12, "product");
        simple(&p.scale(-3.0).unwrap().roots(GO).unwrap(), &whole(1.0), 1e-12, "multiple");
        simple(&p.add(&one, GO).unwrap().sub(&one, GO).unwrap().roots(GO).unwrap(), &whole(1.0), 1e-12, "sum");
        let c = Cheb::from_coeffs(0.25, l + 0.25, vec![0.5f64.sqrt() / PI]).unwrap();
        simple(&q.antiderivative().unwrap().add(&c, GO).unwrap().roots(GO).unwrap(), &whole(1.0), 1e-11, "antiderivative");
    }
}

#[test]
fn complex_zeros_at_breakpoints() {
    let mut f = |x: &[f64], y: &mut [C64]| {
        for (&x, y) in x.iter().zip(y) {
            let s = (PI * x).sin();
            *y = C64::new(s * (1.0 + x).cos(), s * (1.0 + x).sin());
        }
    };
    for l in (3..150).step_by(30 / cases(10)).chain([59, 70, 105, 116, 121]) {
        let z: Vec<f64> = (1..=l).map(|k| k as f64).collect();
        for o in [at(z.clone()), split()] {
            let p = build(&mut f, 0.5, l as f64 + 0.5, &o, GO).unwrap().resolved().unwrap();
            let r = p.roots(GO).unwrap();
            assert_eq!(r.len(), z.len(), "{l}");
            assert!(r.iter().zip(&z).all(|(r, z)| (r.x - z).abs() < 1e-12 && r.count == 1 && !r.certified), "{r:?}");
        }
    }
}

#[test]
fn zeros_at_kinks() {
    // lost one of 68 before; and |sin| has a kink a few units beside the breakpoint, which the test of the samples must allow
    for l in (2..150).step_by(30 / cases(10)).chain([68]) {
        let p = build_with(&|x| (PI * x).sin().abs(), 0.5, l as f64 + 0.5, &split()).resolved().unwrap();
        let r = p.roots(GO).unwrap();
        assert!(r.len() == l && r.iter().zip(1..).all(|(r, k)| (r.x - k as f64).abs() < 1e-12 && r.count == 1), "{l} {r:?}");
    }
}

#[test]
fn a_jump_isnt_a_zero_and_close_zeros_stay_apart() {
    // these passed before; they guard the new rule
    for h in [1.0, 1e-3, 1e-9, 1e-11] {
        let p = build_with(&|x| if x < 0.3 { -h } else { h * (1.0 + x) }, -1.0, 1.0, &at(vec![0.3])).resolved().unwrap();
        assert!(p.roots(GO).unwrap().is_empty(), "{h}");
    }
    for (e, d) in [(0.0, 1e-7), (0.3, 1e-7), (0.3, 1e-5)] {
        let p = build_with(&|x| (x - e - d) * (x - e + d), -1.0, 1.0, &at(vec![e])).resolved().unwrap();
        assert_eq!(p.roots(GO).unwrap().len(), 2, "{e} {d}");
    }
}

#[test]
fn roots_of_short_pieces_stay_apart() {
    // from 1 to -1 at u, to 1 at v, then constant
    for (b, u, v) in [(1.0, 1e-17, 1e-16), (1.0, 1e-16, 1e-15), (1.0, 1e-15, 2e-15), (1e6, 1e-9, 2e-9), (1.0, 1e-14, 1e-13), (1e-16, 1e-17, 5e-17)] {
        let f = |x: f64| if x < u { 1.0 - 2.0 * (x / u) } else if x < v { -1.0 + 2.0 * ((x - u) / (v - u)) } else { 1.0 };
        let p = build_with(&f, 0.0, b, &at(vec![u, v])).resolved().unwrap();
        let r = p.roots(GO).unwrap();
        assert!(r.len() == 2 && r.iter().all(|r| r.count == 1 && r.certified), "{u} {v} {r:?}");
        for (r, z) in r.iter().zip([0.5 * u, 0.5 * (u + v)]) {
            assert!((r.x - z).abs() < 1e-14 * v, "{u} {v} {r:?}");
            assert!(p.eval(r.lo).unwrap() * p.eval(r.hi).unwrap() < 0.0, "{u} {v} {r:?}");
        }
    }
}

#[test]
fn values_that_overflow_are_errors() {
    let p = |c: &[f64]| Cheb::from_coeffs(-1.0, 1.0, c.to_vec()).unwrap();
    for (c, x) in [(&[0.0, 0.0, 0.0, 1.7e308][..], 0.9), (&[0.0, 1e308, -1e308, 1e308], 1.0), (&[1e308, 1e308], 1.0)] {
        assert_eq!(p(c).eval(x), Err(Error::Overflow));
        assert_eq!(p(c).eval_many(&[0.0, x], GO), Err(Error::Overflow));
        assert_eq!(p(c).eval_bound(x), Err(Error::Overflow));
        let z = Cheb::from_coeffs(-1.0, 1.0, c.iter().map(|c| C64::new(0.0, *c)).collect()).unwrap();
        assert_eq!(z.eval(x), Err(Error::Overflow));
        let mut id = |v: &[f64], y: &mut [f64]| y.copy_from_slice(v);
        assert!(matches!(p(c).compose(&mut id, &Options::default(), GO), Err(Error::Overflow)));
    }
    assert_eq!(p(&[1e308, 1e307]).eval(1.0), Ok(1.1e308));
}

/// Largest error relative to the largest |f|, on a grid and at the given points.
fn error(p: &Cheb<f64>, f: &dyn Fn(f64) -> f64, at: &[f64]) -> f64 {
    let (a, b) = p.domain();
    let x: Vec<f64> = (0..=4000).map(|i| a + (b - a) * i as f64 / 4000.0).chain(at.iter().copied()).filter(|x| (a..=b).contains(x)).collect();
    let top = x.iter().fold(0.0f64, |m, x| m.max(f(*x).abs()));
    x.iter().map(|x| (p.eval(*x).unwrap() - f(*x)).abs()).fold(0.0, f64::max) / top
}

#[test]
fn a_pair_of_kinks_between_the_first_samples() {
    let f = |x: f64| ((x - 0.29).powi(2) - 0.008).abs();
    assert!(!build_with(&f, -1.0, 1.0, &Options::default()).is_resolved());
    let p = build_with(&f, -1.0, 1.0, &split()).resolved().unwrap();
    assert!(error(&p, &f, &[0.29]) < 1e-13 && p.min(GO).unwrap().value > -1e-14);
    let f = |x: f64| (2.6 * x).sin().max((11.8 * x).cos());
    let p = build_with(&f, -1.0, 1.0, &split()).resolved().unwrap();
    assert!(error(&p, &f, &[0.52945]) < 1e-13);
}

#[test]
fn close_pairs_of_kinks() {
    // SPEC.md 5: narrow stretches can still be missed. The numbers are those of RESULTS.md.
    let mut g = Rng(3);
    let n = cases(1000);
    for kind in 0..3 {
        let (mut small, mut large, mut worst, mut resolved) = (0, 0, 0.0f64, 0);
        for _ in 0..n {
            let e: Vec<f64> = (0..4).map(|_| g.next(-1.0, 1.0)).collect();
            let (w, v) = (g.next(1.0, 15.0), g.next(1.0, 15.0));
            let f = |x: f64| match kind {
                0 => ((x - e[0]) * (x - e[1])).abs(),
                1 => (w * x).sin().max((v * x).cos()),
                _ => e.iter().map(|e| x - e).product::<f64>().abs(),
            };
            if let Outcome::Resolved(p) = build_with(&f, -1.0, 1.0, &split()) {
                resolved += 1;
                let r = error(&p, &f, &[]);
                small += (r > 1e-10) as usize;
                large += (r > 1e-3) as usize;
                worst = worst.max(r);
            }
        }
        println!("pairs of kinks, kind {kind}: resolved {resolved}, error > 1e-10: {small}, > 1e-3: {large}, worst {worst:.1e}");
        assert!(large <= 1 && small <= 10 + n / 50 && resolved >= n - n / 100, "{kind}: {small} {large} {worst:e} {resolved}");
    }
}

#[test]
fn weak_kinks() {
    weak_edges(0);
}

#[test]
fn weak_jumps() {
    weak_edges(1);
}

#[test]
fn weak_jumps_of_the_second_derivative() {
    weak_edges(2);
}

fn weak_edges(kind: u64) {
    let mut g = Rng(4 + kind);
    {
        for split in [false, true] {
            let (mut resolved, mut worst) = (0, 0.0f64);
            for _ in 0..cases(400) {
                let (e, w, c, h) = (g.next(-0.9, 0.9), g.next(1.0, 20.0), g.next(0.0, 6.0), 10f64.powf(g.next(-11.0, -3.0)));
                let f = |x: f64| match kind {
                    0 => (w * x + c).sin() + h * (x - e).abs(),
                    1 => (w * x + c).sin() + if x > e { h } else { 0.0 },
                    _ => x.exp() + h * (x - e).max(0.0).powi(2),
                };
                if let Outcome::Resolved(p) = build_with(&f, -1.0, 1.0, &Options { split, ..Options::default() }) {
                    resolved += 1;
                    let near: Vec<f64> = (0..200).map(|i| e + 0.03 * ((i as f64 - 99.5) / 100.0).powi(3)).collect();
                    worst = worst.max(error(&p, &f, &near));
                }
            }
            println!("weak edges, kind {kind}, split {split}: resolved {resolved}, worst {worst:.1e}");
            assert!(worst < 2e-12, "{kind} {split} {worst:e}");
        }
    }
}

#[test]
fn one_weak_kink() {
    let f = |x: f64| x.sin() + 1e-7 * (x - 0.3).abs();
    let p = build_with(&f, -1.0, 1.0, &split()).resolved().unwrap();
    assert!(error(&p, &f, &[0.3]) < 1e-13 && p.pieces().len() == 2, "{:?}", p.breakpoints());
}

#[test]
fn number_of_samples() {
    // the bound of SPEC.md 7 without splitting (this one tests the sentence, not a repair)
    let count = |f: &dyn Fn(f64) -> f64, breakpoints: Vec<f64>| {
        let n = std::cell::Cell::new(0);
        let g = |x: f64| {
            n.set(n.get() + 1);
            f(x)
        };
        let p = build_with(&g, -1.0, 1.0, &at(breakpoints));
        (n.get(), p.is_resolved())
    };
    assert_eq!(count(&|x| x, vec![]), (259, true));
    let nine: Vec<f64> = (1..10).map(|i| -1.0 + 0.2 * i as f64).collect();
    let bound = |n: f64, pieces: f64| pieces * (n + 1.0 + 240.0 + 17.0 + 16.0 * n.log2());
    for (k, b) in [vec![], vec![0.1], nine].into_iter().enumerate() {
        let pieces = b.len() as f64 + 1.0;
        for (f, n) in [(&(|x: f64| x) as &dyn Fn(f64) -> f64, 16.0), (&|x: f64| x.abs(), 65536.0), (&|x: f64| (300.0 * x).sin(), 512.0)] {
            assert!((count(f, b.clone()).0 as f64) < bound(n, pieces), "{k} {n} {}", count(f, b.clone()).0);
        }
    }
}

#[test]
fn breakpoints_change_no_roots() {
    // the same function with and without breakpoints, some of them at zeros or extrema: same roots, same counts
    let mut g = Rng(23);
    for i in 0..cases(6000) {
        let (w, c, d) = (g.next(1.0, 30.0), g.next(0.0, 6.0), [0.0, 0.5, 1.0 - 1e-7, 1.0 + 1e-7][i % 4]);
        let a = [-1.0, 3.0, 100.0][i % 3];
        let f = |x: f64| (w * (x - a) + c).sin() - d;
        let whole = build_with(&f, a, a + 2.0, &Options::default()).resolved().unwrap().roots(GO).unwrap();
        let mut b: Vec<f64> = whole.iter().step_by(2).map(|r| r.x).collect();
        b.extend((0..7).map(|k| a + ((0.25 + k as f64) * 2.0 * PI - c) / w));
        b.extend((0..3).map(|_| g.next(a, a + 2.0)));
        b.retain(|x| (a + 1e-3..a + 2.0 - 1e-3).contains(x));
        b.sort_by(f64::total_cmp);
        b.dedup_by(|x, y| *x - *y < 1e-9);
        let cut = build_with(&f, a, a + 2.0, &at(b)).resolved().unwrap().roots(GO).unwrap();
        let inside = |r: &&RootCluster| (a + 1e-6..a + 2.0 - 1e-6).contains(&r.x);
        let n = |r: &[RootCluster]| r.iter().filter(inside).map(|r| r.count).sum::<usize>();
        assert_eq!(n(&whole), n(&cut), "{i} {w} {c} {d}\n{whole:?}\n{cut:?}");
        assert!(whole.iter().filter(inside).all(|r| cut.iter().any(|q| (q.x - r.x).abs() < 1e-6)), "{i}");
    }
}
