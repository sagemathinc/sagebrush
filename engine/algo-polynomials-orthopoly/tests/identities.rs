//! Relations between the families (DLMF 18.7, 18.9) on random problems: no reference values needed.
use spf_orthopoly::{eval, Evaluator, Family};
use Family::*;

struct Rng(u64);
impl Rng {
    fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / 9007199254740992.0
    }
}
fn v(f: Family, n: f64, x: f64) -> f64 {
    eval(&f, n, x).unwrap_or_else(|e| panic!("{f:?} {n} {x}: {e}"))
}
/// |sum of the terms| against a few roundings of the largest
fn vanishes(t: &[f64], what: &str) {
    let m = t.iter().fold(0.0f64, |a, b| a.max(b.abs()));
    let s: f64 = t.iter().sum();
    assert!(s.abs() <= 3e-15 * m * t.len() as f64, "{what}: {s:e} against {m:e}");
}

#[test]
fn relations() {
    let mut r = Rng(5);
    for i in 0..300 {
        // integer and real degrees
        let n = if i % 2 == 0 { (r.u() * 80.0).floor() + 1.0 } else { r.u() * 40.0 + 1.0 };
        let (a, b, x) = (3.0 * r.u() - 0.9, 3.0 * r.u() - 0.9, 1.98 * r.u() - 0.99);
        let what = format!("n={n} a={a} b={b} x={x}");
        let j = |a: f64, b: f64, n: f64| v(Jacobi { a, b }, n, x);
        // 18.9.5: (2n+a+b+1) P_n^(a,b) = (n+a+b+1) P_n^(a,b+1) + (n+a) P_(n-1)^(a,b+1)
        vanishes(&[-(2.0 * n + a + b + 1.0) * j(a, b, n), (n + a + b + 1.0) * j(a, b + 1.0, n), (n + a) * j(a, b + 1.0, n - 1.0)], &what);
        // 18.9.7-type: (n+l) C_n^l = l (C_n^(l+1) - C_(n-2)^(l+1))
        let c = |l: f64, n: f64| v(Gegenbauer { l }, n, x);
        let l = a + 1.0;
        if n >= 2.0 {
            vanishes(&[(n + l) * c(l, n), -l * c(l + 1.0, n), l * c(l + 1.0, n - 2.0)], &what);
        }
        // 18.9.13: L_n^a = L_n^(a+1) - L_(n-1)^(a+1)
        let y = 30.0 * r.u();
        let g = |a: f64, n: f64| v(GenLaguerre { a }, n, y);
        vanishes(&[g(a, n), -g(a + 1.0, n), g(a + 1.0, n - 1.0)], &what);
        // T_n = U_n - x U_(n-1); C and S; the shifted families
        vanishes(&[v(ChebyshevT, n, x), -v(ChebyshevU, n, x), x * v(ChebyshevU, n - 1.0, x)], &what);
        assert_eq!(v(ChebyshevC, n, 2.0 * x), 2.0 * v(ChebyshevT, n, x));
        assert_eq!(v(ChebyshevS, n, 2.0 * x), v(ChebyshevU, n, x));
        let s = (r.u() * 1024.0).floor() / 1024.0;
        if s > 0.0 {
            assert_eq!(v(ShLegendre, n, s), v(Legendre, n, 2.0 * s - 1.0));
            assert_eq!(v(ShChebyshevU, n, s), v(ChebyshevU, n, 2.0 * s - 1.0));
        }
        assert_eq!(v(Legendre, n, x), j(0.0, 0.0, n));
    }
}

#[test]
fn differential_equations() {
    // (1-x^2) y'' + (b-a-(a+b+2)x) y' + n(n+a+b+1) y = 0, x y'' + (a+1-x) y' + n y = 0, y'' - 2x y' + 2n y = 0
    let mut r = Rng(9);
    for _ in 0..300 {
        let n = 2 + (r.u() * 60.0) as u64;
        let (a, b, x) = (4.0 * r.u() - 0.9, 4.0 * r.u() - 0.9, 2.4 * r.u() - 1.2);
        let m = n as f64;
        let d = |f: &Family, x: f64| [0, 1, 2].map(|k| Evaluator::new(f, n, k).unwrap().eval(x).unwrap());
        let y = d(&Jacobi { a, b }, x);
        vanishes(&[y[2], -x * x * y[2], (b - a) * y[1], -(a + b + 2.0) * x * y[1], m * (m + a + b + 1.0) * y[0]], "Jacobi");
        let t = 100.0 * r.u();
        let y = d(&GenLaguerre { a }, t);
        vanishes(&[t * y[2], (a + 1.0) * y[1], -t * y[1], m * y[0]], "Laguerre");
        let y = d(&Hermite, 5.0 * x);
        vanishes(&[y[2], -10.0 * x * y[1], 2.0 * m * y[0]], "Hermite");
        let y = d(&ShLegendre, 0.5 + 0.5 * x);
        let s = 0.5 + 0.5 * x;
        vanishes(&[s * y[2], -s * s * y[2], y[1], -2.0 * s * y[1], m * (m + 1.0) * y[0]], "shifted Legendre");
    }
}
