//! Every result goes through the independent checker.
#![allow(dead_code)]
use aaa::{aaa, never, Fit, Options, Poles, Rational, Scalar, Zeros, C64};
use aaa_check::{check_fit, check_poles, check_zeros, FitReport, RootReport, P};

pub fn pairs<T: Scalar>(v: &[T]) -> Vec<P> {
    v.iter().map(|x| (x.re(), x.im())).collect()
}

pub fn pole_list(p: &Poles) -> Vec<RootReport> {
    let c = |x: C64| (x.re, x.im);
    p.list.iter().map(|p| RootReport { value: c(p.value), support: p.support, offset: c(p.offset), radius: p.radius, isolated: p.isolated, residue: Some(c(p.residue)) }).collect()
}

pub fn zero_list(p: &Zeros) -> Vec<RootReport> {
    let c = |x: C64| (x.re, x.im);
    p.list.iter().map(|p| RootReport { value: c(p.value), support: p.support, offset: c(p.offset), radius: p.radius, isolated: p.isolated, residue: None }).collect()
}

pub fn checked_roots<T: Scalar>(r: &Rational<T>, tag: &str) -> (Poles, Zeros) {
    let (p, q) = (r.poles(&never).unwrap_or_else(|e| panic!("{tag}: poles: {e}")), r.zeros(&never).unwrap_or_else(|e| panic!("{tag}: zeros: {e}")));
    let (z, f, w) = (pairs(r.points()), pairs(r.values()), pairs(r.weights()));
    check_poles(&z, &f, &w, &pole_list(&p), p.at_infinity).unwrap_or_else(|e| panic!("{tag}: poles: {e}"));
    check_zeros(&z, &f, &w, &zero_list(&q), q.at_infinity).unwrap_or_else(|e| panic!("{tag}: zeros: {e}"));
    if T::REAL {
        // real numbers and exact conjugate pairs
        let mut upper: Vec<_> = p.list.iter().filter(|p| p.value.im > 0.0).map(|p| (p.value, p.residue)).collect();
        for l in p.list.iter().filter(|p| p.value.im < 0.0) {
            let k = upper.iter().position(|(v, r)| *v == l.value.conj() && *r == l.residue.conj()).unwrap_or_else(|| panic!("{tag}: no conjugate"));
            upper.remove(k);
        }
        assert!(upper.is_empty(), "{tag}: a pole without its conjugate");
        assert!(p.list.iter().all(|p| p.value.im != 0.0 || p.residue.im == 0.0), "{tag}");
        let (a, b) = (q.list.iter().filter(|z| z.value.im > 0.0).count(), q.list.iter().filter(|z| z.value.im < 0.0).count());
        assert_eq!(a, b, "{tag}");
    }
    (p, q)
}

pub fn checked<T: Scalar>(z: &[T], f: &[T], o: Options, tag: &str) -> Fit<T> {
    let fit = aaa(z, f, o, &never).unwrap_or_else(|e| panic!("{tag}: {e}"));
    let (points, values, weights) = (pairs(fit.r.points()), pairs(fit.r.values()), pairs(fit.r.weights()));
    let report = FitReport {
        support: &fit.support,
        dropped: &fit.dropped,
        points: &points,
        values: &values,
        weights: &weights,
        tol: o.tol,
        max_error: fit.max_error,
        relative_error: fit.relative_error,
        error_bound: fit.error_bound,
        converged: fit.converged,
    };
    check_fit(&pairs(z), &pairs(f), &report).unwrap_or_else(|e| panic!("{tag}: {e}"));
    fit
}

pub fn everything<T: Scalar>(z: &[T], f: &[T], o: Options, tag: &str) -> (Fit<T>, Poles, Zeros) {
    let fit = checked(z, f, o, tag);
    let (p, q) = checked_roots(&fit.r, tag);
    (fit, p, q)
}

pub fn line(a: f64, b: f64, n: usize) -> Vec<f64> {
    (0..n).map(|i| a + (b - a) * i as f64 / (n - 1) as f64).collect()
}

pub fn circle(n: usize) -> Vec<C64> {
    (0..n).map(|i| polar(1.0, 2.0 * std::f64::consts::PI * i as f64 / n as f64)).collect()
}

pub fn polar(r: f64, t: f64) -> C64 {
    C64::new(r * t.cos(), r * t.sin())
}

pub fn cexp(z: C64) -> C64 {
    polar(z.re.exp(), z.im)
}

pub fn clog(z: C64) -> C64 {
    C64::new(z.abs().ln(), z.im.atan2(z.re))
}

/// tan z = sin z / cos z
pub fn ctan(z: C64) -> C64 {
    let s = C64::new(z.re.sin() * z.im.cosh(), z.re.cos() * z.im.sinh());
    let c = C64::new(z.re.cos() * z.im.cosh(), -z.re.sin() * z.im.sinh());
    s.div(c)
}

/// A linear congruential generator modulo 2^64 with the high bits used; only variety matters.
pub struct Rng(pub u64);
impl Rng {
    pub fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(0xd1342543de82ef95).wrapping_add(0x9e3779b97f4a7c15);
        ((self.0 >> 11) as f64) / (1u64 << 53) as f64
    }
    pub fn sym(&mut self) -> f64 {
        2.0 * self.unit() - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.unit() * n as f64) as usize).min(n - 1)
    }
}
