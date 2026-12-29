#![allow(dead_code)]
use rrqr_check as ck;
use strong_rrqr::*;

/// `cargo test` takes the small sizes; with RRQR_FULL=1 in the environment the tests take the large ones, which need minutes (RESULTS.md).
pub fn full<X>(large: X, small: X) -> X {
    if std::env::var_os("RRQR_FULL").is_some() {
        large
    } else {
        small
    }
}
pub fn never() -> bool {
    false
}
/// splitmix64
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    /// uniform in [-1, 1)
    pub fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(52) - 1.0
    }
    pub fn int(&mut self, k: i64) -> f64 {
        ((self.next() % (2 * k as u64 + 1)) as i64 - k) as f64
    }
    pub fn below(&mut self, k: usize) -> usize {
        (self.next() % k as u64) as usize
    }
}
pub fn mat<T: Scalar>(m: usize, n: usize, mut f: impl FnMut(usize, usize) -> T) -> Mat<T> {
    let mut d = Vec::new();
    for j in 0..n {
        for i in 0..m {
            d.push(f(i, j));
        }
    }
    Mat::new(m, n, d).unwrap()
}
pub fn random<T: Scalar>(r: &mut Rng, m: usize, n: usize) -> Mat<T> {
    mat(m, n, |_, _| T::from_parts(r.f(), r.f()))
}
pub fn times<T: Scalar>(a: &Mat<T>, b: &Mat<T>) -> Mat<T> {
    mat(a.rows(), b.cols(), |i, j| (0..a.cols()).fold(T::default(), |s, p| s + a.get(i, p).unwrap() * b.get(p, j).unwrap()))
}
/// 2^e x
pub fn two(x: f64, e: i32) -> f64 {
    let (a, b) = (e / 2, e - e / 2);
    x * 2f64.powi(a) * 2f64.powi(b)
}
pub fn scale<T: Scalar>(a: &Mat<T>, e: i32) -> Mat<T> {
    mat(a.rows(), a.cols(), |i, j| {
        let x = a.get(i, j).unwrap();
        T::from_parts(two(x.re(), e), two(x.im(), e))
    })
}
pub fn m<T: Scalar>(a: &Mat<T>) -> ck::M {
    let d: Vec<ck::Z> = a.data().iter().map(|x| (x.re(), x.im())).collect();
    ck::M::new(a.rows(), a.cols(), &d).unwrap()
}
/// Kahan's matrix diag(1, s, s^2, ...) (I - c N)
pub fn kahan(n: usize, c: f64) -> Mat<f64> {
    let s = (1.0 - c * c).sqrt();
    mat(n, n, |i, j| s.powi(i as i32) * if i == j { 1.0 } else if i < j { -c } else { 0.0 })
}
/// the same with column j times 1 - 1e-10 j, so that rounding can't change the order of the pivots
pub fn kahan_kept(n: usize, c: f64) -> Mat<f64> {
    let a = kahan(n, c);
    mat(n, n, |i, j| a.get(i, j).unwrap() * (1.0 - 1e-10 * j as f64))
}
pub fn tol(m: usize, n: usize) -> f64 {
    8.0 * (m.max(n) as f64 + 4.0) * f64::EPSILON
}
/// log2(k!)
pub fn log2_factorial(k: usize) -> f64 {
    (2..=k).map(|i| (i as f64).log2()).sum()
}
/// Matrices of many kinds; the kind's name for messages.
pub const KINDS: usize = 12;
pub fn family<T: Scalar>(r: &mut Rng, kind: usize, m: usize, n: usize) -> (Mat<T>, &'static str) {
    let l = m.min(n).max(1);
    let half = l.div_ceil(2);
    match kind {
        0 => (random(r, m, n), "random"),
        1 => {
            let (a, b): (Mat<T>, Mat<T>) = (mat(m, half, |_, _| T::from_parts(r.int(4), r.int(4))), mat(half, n, |_, _| T::from_parts(r.int(4), r.int(4))));
            (times(&a, &b), "integers of low rank")
        }
        2 => {
            let a: Mat<T> = random(r, m, n);
            (mat(m, n, |i, j| a.get(i, j % half).unwrap()), "repeated columns")
        }
        3 => {
            let a: Mat<T> = random(r, m, n);
            let s: Vec<i32> = (0..n).map(|_| r.below(120) as i32 - 60).collect();
            (mat(m, n, |i, j| a.get(i, j).unwrap().scale(two(1.0, s[j]))), "columns of any size")
        }
        4 => {
            let a: Mat<T> = random(r, m, n);
            (mat(m, n, |i, j| a.get(i, j).unwrap().scale(0.3f64.powi(i as i32))), "graded rows")
        }
        5 => (mat(m, n, |i, j| T::from_re(1.0 / (i + j + 1) as f64)), "Hilbert"),
        6 => (mat(m, n, |i, j| T::from_re((-((i as f64 / m as f64) - (j as f64 / n as f64)).abs()).exp())), "exp(-|x - y|)"),
        7 => {
            let a: Mat<T> = random(r, m, 1);
            let b: Mat<T> = random(r, m, n);
            (mat(m, n, |i, j| a.get(i, 0).unwrap() + b.get(i, j).unwrap().scale(1e-9)), "nearly equal columns")
        }
        8 => (mat(m, n, |_, _| T::from_parts(r.int(1), r.int(1))), "-1, 0, 1"),
        9 => {
            let c = 0.1 + 0.4 * (r.f() + 1.0);
            let s = (1.0 - c * c).sqrt();
            (mat(m, n, |i, j| T::from_re(s.powi(i as i32) * (1.0 - 1e-10 * j as f64) * if i == j { 1.0 } else if i < j { -c } else { 0.0 })), "Kahan")
        }
        10 => {
            // Two-scale: a small random part under a low rank
            let (a, b, e): (Mat<T>, Mat<T>, Mat<T>) = (random(r, m, half), random(r, half, n), random(r, m, n));
            let ab = times(&a, &b);
            (mat(m, n, |i, j| ab.get(i, j).unwrap() + e.get(i, j).unwrap().scale(1e-6)), "low rank and noise")
        }
        _ => (mat(m, n, |_, _| T::ONE), "ones"),
    }
}

/// Everything the checker can say of the factorization; the two inequalities if `sv`.
pub fn rrqr<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, sv: bool) -> StrongRrqr<T> {
    let (mm, n) = (a.rows(), a.cols());
    let t = tol(mm, n);
    let r = strong_rrqr(a, pick, opts, &never).unwrap();
    let k = r.k();
    let q = r.quality();
    let what = format!("{mm} x {n}, {pick:?}, f = {}, k = {k}, {q:?}", opts.f);
    let am = m(a);
    let (qm, r11, r12, r22) = (m(&r.q(mm, &never).unwrap()), m(&r.r11().unwrap()), m(&r.r12().unwrap()), m(&r.r22().unwrap()));
    ck::factorization(&am, &ck::Parts { q: &qm, r11: &r11, r12: &r12, r22: &r22, p: r.perm() }, t).unwrap_or_else(|e| panic!("{what}: {e}"));
    ck::coefficients(&am, r.perm(), k, &m(r.t()), if q.strong { opts.f } else { f64::INFINITY }, 4.0 * t).unwrap_or_else(|e| panic!("{what}: {e}"));
    let e = |x: f64| ck::Ext::new(x, 0);
    assert!((r22.norm().over(e(q.rest_fro.max(1e-300))) - 1.0).abs() < 1e-12 || q.rest_fro < 1e-290, "{what}");
    assert!(q.rest_norm_estimate <= q.rest_fro && q.rho >= r.t().data().iter().fold(0.0, |s: f64, x| s.max(x.re().hypot(x.im()) * (1.0 - 1e-14))), "{what}");
    assert!(!q.strong || q.rho <= opts.f * (1.0 + 1e-10), "{what}");
    if opts.max_swaps.is_none() {
        assert!(q.strong, "{what}");
    }
    if opts.f > 1.0 {
        // proved in exact arithmetic
        assert!(q.swaps as f64 <= log2_factorial(k) / opts.f.log2(), "{what}");
    }
    ck::bounded(&r11, &r12, &r22, ck::Bounded { strong: q.strong, rho: q.rho, g_measured: q.g_measured, sigma_low: q.sigma_low }, opts.f, t).unwrap_or_else(|e| panic!("{what}: {e}"));
    let pairs = (k * (n - k)) as f64;
    // the sum of all rho_ij^2, from T, R22 and sigma_low; and sigma_low itself, from R11's singular values where it is far from singular
    let sum = m(r.t()).norm().over(e(1.0)).hypot(if q.rest_fro == 0.0 { 0.0 } else { q.rest_fro / q.sigma_low });
    assert!((q.g_measured / 1f64.hypot(sum) - 1.0).abs() < 1e-9, "{what}: {sum:e}");
    if sv && k > 0 {
        let s = ck::singular_values(&r11).unwrap();
        if s[k - 1].over(s[0]) > 1e-7 {
            let low = s.iter().fold(0.0f64, |t, x| t.hypot(s[k - 1].over(*x)));
            assert!((s[k - 1].over(e(q.sigma_low)) / low - 1.0).abs() < 1e-6, "{what}: {low}");
        }
    }
    let g = (1.0 + (if q.strong { opts.f } else { q.rho }).powi(2) * pairs).sqrt();
    assert!(pairs == 0.0 && q.g == 1.0 || q.g == g || (q.g / g - 1.0).abs() < 1e-14, "{what}");
    assert!(q.g_measured >= 1.0 && q.g_measured <= (1.0 + q.rho.powi(2) * pairs).sqrt() * (1.0 + 1e-9), "{what}");
    if sv && opts.f.is_finite() {
        ck::bounds(&am, &r11, &r22, opts.f, t).unwrap_or_else(|e| panic!("{what}: {e}"));
        ck::bounds(&am, &r11, &r22, q.g_measured.max(1.0) / (k as f64 * (n - k) as f64).sqrt().max(1.0) + 1.0, t).unwrap_or_else(|e| panic!("{what}, measured: {e}"));
    }
    if let Pick::Tol(eps) = pick {
        assert!(q.rest_rel <= eps, "{what}");
    }
    r
}
pub fn claim(e: &Error) -> ck::Claim {
    ck::Claim { fro: e.fro, rel: e.rel, estimate: e.norm_estimate }
}
/// All decompositions of a, all checked.
pub fn decompositions<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, what: &str) {
    let (mm, n) = (a.rows(), a.cols());
    let t = tol(mm, n);
    let am = m(a);
    let what = format!("{what}, {mm} x {n}, {pick:?}, f = {}", opts.f);
    let d = interp(a, pick, opts, &never).unwrap_or_else(|e| panic!("{what}: {e}"));
    ck::coefficients(&am, &d.idx, d.k, &m(&d.t), opts.f, 4.0 * t).unwrap_or_else(|e| panic!("{what}: {e}"));
    ck::interp_error(&am, &d.idx, d.k, &m(&d.t), claim(&d.error), t).unwrap_or_else(|e| panic!("{what}: {e}"));
    // the ID's error is R22's size, but for rounding
    assert!((d.error.rel - d.quality.rest_rel).abs() <= 8.0 * (1.0 + opts.f * d.k as f64) * t, "{what}: {:?}", d);
    let d = interp_rows(a, pick, opts, &never).unwrap();
    let ah = am.adjoint();
    ck::coefficients(&ah, &d.idx, d.k, &m(&d.s).adjoint(), opts.f, 4.0 * t).unwrap_or_else(|e| panic!("{what}, rows: {e}"));
    ck::interp_error(&ah, &d.idx, d.k, &m(&d.s).adjoint(), claim(&d.error), t).unwrap_or_else(|e| panic!("{what}, rows: {e}"));
    let d = skeleton(a, pick, opts, &never).unwrap_or_else(|e| panic!("{what}, skeleton: {e}"));
    ck::skeleton(&am, &d.rows, &d.cols, &m(&d.core), &m(&d.s), &m(&d.t), opts.f, claim(&d.error), t).unwrap_or_else(|e| panic!("{what}, skeleton: {e}"));
    assert!((d.error.rel - d.col_quality.rest_rel).abs() <= 8.0 * (1.0 + opts.f * d.k as f64).powi(2) * t, "{what}: {:?}", d.error);
    // (a CUR of columns that are rounding errors can have a U over the range)
    let c = cur(a, pick, opts, &never);
    if let Ok(c) = &c {
        for q in [&c.col_quality, &c.row_quality] {
            assert!(q.strong && q.rho <= opts.f * (1.0 + 1e-10), "{what}, CUR: {q:?}");
        }
        ck::cur(&am, &c.cols, &c.rows, &m(&c.u), claim(&c.error), 4.0 * t).unwrap_or_else(|e| panic!("{what}, CUR: {e}"));
    } else {
        assert_eq!(c.unwrap_err(), RqError::Overflow, "{what}");
    }
}
pub type Z = C64;
