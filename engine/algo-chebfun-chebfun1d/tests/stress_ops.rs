//! Degenerate, huge and badly scaled data. The first requirement is: a value or an error, never a panic or a hang.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    /// anything finite, often extreme
    fn wild(&mut self) -> f64 {
        match self.next() % 8 {
            0 => 0.0,
            1 => f64::MAX * self.unit(),
            2 => 5e-324 * (self.next() % 9) as f64,
            3 => 2f64.powi((self.next() % 2000) as i32 - 1000) * self.unit(),
            _ => self.unit(),
        }
    }
}

fn exercise(p: &Cheb<f64>, q: &Cheb<f64>) {
    let (a, b) = p.domain();
    let x = a / 2.0 + b / 2.0;
    let _ = p.eval(x);
    let _ = (p.eval_bound(a), p.eval_bound(b));
    let _ = (p.integral(), p.antiderivative(), p.norm2(GO), p.norm_inf(GO), p.norm1(GO));
    let _ = (p.add(q, GO), p.sub(q, GO), p.mul(q, GO), p.scale(1e300), p.scale(0.0));
    let _ = p.derivative().and_then(|d| d.roots(GO));
    if let (Ok(lo), Ok(hi)) = (p.min(GO), p.max(GO)) {
        assert!(lo.value <= hi.value && a <= lo.x && lo.x <= b && a <= hi.x && hi.x <= b);
    }
    if let Ok(r) = p.roots(GO) {
        for r in &r {
            assert!(a <= r.lo && r.lo <= r.x && r.x <= r.hi && r.hi <= b, "{r:?}");
        }
        assert!(r.windows(2).all(|w| w[0].x < w[1].x), "{r:?}");
    }
}

#[test]
fn wild_coefficients_1() {
    wild_coefficients(1);
}

#[test]
fn wild_coefficients_2() {
    wild_coefficients(2);
}

fn wild_coefficients(seed: u64) {
    let mut g = Rng(seed);
    let ends = [(-1.0, 1.0), (-f64::MAX, f64::MAX), (0.0, 1e-280), (1e6, 1e6 + 1.0), (-3.0, 1e300), (-5e-280, 1.0)];
    for i in 0..cases(750) {
        let n = 1 + (g.next() % [3, 20, 120][i % 3]) as usize;
        let mut v = |n: usize| (0..n).map(|_| if i % 5 == 0 { g.unit() } else { g.wild() }).collect::<Vec<_>>();
        let (c, d) = (v(n), v(1 + n / 2));
        let (a, b) = ends[i % ends.len()];
        let (p, q) = (Cheb::from_coeffs(a, b, c.clone()).unwrap(), Cheb::from_coeffs(a, b, d.clone()).unwrap());
        exercise(&p, &q);
        let _ = (cheb_to_monomial(&c, GO), monomial_to_cheb(&c, GO), cheb_to_legendre(&c, GO), legendre_to_cheb(&c, GO));
        standard_chop(&c, 1e-10);
        let z: Vec<C64> = c.iter().zip(d.iter().cycle()).map(|(x, y)| C64::new(*x, *y)).collect();
        let z = Cheb::from_coeffs(a, b, z).unwrap();
        let _ = (z.roots(GO), z.norm2(GO), z.norm_inf(GO), z.integral(), z.derivative(), z.mul(&z, GO));
    }
}

#[test]
fn scaling_by_powers_of_two_changes_nothing() {
    let mut g = Rng(5);
    for _ in 0..cases(100) {
        let c: Vec<f64> = (0..60).map(|k| g.unit() * 0.9f64.powi(k)).collect();
        let p = Cheb::from_coeffs(-1.0, 1.0, c.clone()).unwrap();
        for s in [2f64.powi(900), 2f64.powi(-900)] {
            let q = p.scale(s).unwrap();
            assert_eq!(p.roots(GO).unwrap(), q.roots(GO).unwrap());
            assert_eq!(p.max(GO).unwrap().value * s, q.max(GO).unwrap().value);
            assert_eq!(p.norm1(GO).unwrap() * s, q.norm1(GO).unwrap());
            assert_eq!(p.norm2(GO).unwrap() * s, q.norm2(GO).unwrap());
        }
    }
}

#[test]
fn bad_input() {
    assert_eq!(Cheb::<f64>::from_coeffs(0.0, 1.0, vec![]).err(), Some(Error::Empty));
    assert_eq!(Cheb::from_coeffs(0.0, 1.0, vec![1.0, f64::NAN]).err(), Some(Error::Overflow));
    for tol in [f64::NAN, -1.0, 0.0, 5e-324, 2.0, f64::INFINITY] {
        for n in [0usize, 1, 16, 17, 40] {
            assert!(standard_chop(&vec![1.0; n], tol) <= n);
            assert!(standard_chop(&vec![f64::NAN; n], tol) <= n);
        }
    }
    let p = Cheb::from_coeffs(0.0, 1.0, [vec![0.0; 1 << 20], vec![1.0]].concat()).unwrap();
    let q = p.mul(&p, GO).unwrap();
    assert_eq!(q.pieces()[0].coeffs().len(), (1 << 21) + 1);
}
