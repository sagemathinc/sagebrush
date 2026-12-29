//! Random matrices and the calls of the independent checker.
#![allow(dead_code)]
use mateq::*;
use mateq_check as ck;

/// Marsaglia's 64-bit xorshift (shifts 13, 7, 17), the output multiplied by a constant of Vigna's paper (PROVENANCE.md).
pub struct Rng(pub u64);
impl Rng {
    pub fn unit(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 11) as f64 * 2f64.powi(-53)
    }
    /// uniform in (-1, 1)
    pub fn sym(&mut self) -> f64 {
        2.0 * self.unit() - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        ((self.unit() * n as f64) as usize).min(n.saturating_sub(1))
    }
}

/// What the tests need of f64 and C64.
pub trait Num: Copy + PartialEq + std::fmt::Debug + Default + std::ops::Add<Output = Self> + std::ops::Mul<Output = Self> {
    type Ck: ck::Num + PartialEq + std::fmt::Debug;
    fn ck(self) -> Self::Ck;
    fn cj(self) -> Self;
    fn of(x: f64) -> Self;
    fn rnd(g: &mut Rng) -> Self;
    fn call(eq: &str, a: &[Self], m: usize, b: &[Self], n: usize, c: &[Self], cancel: Cancel) -> Result<Linear<Self>, Error>;
    fn ric(discrete: bool, p: &RiccatiInput<Self>, cancel: Cancel) -> Result<Riccati<Self>, Error>;
}
impl Num for f64 {
    type Ck = f64;
    fn ck(self) -> f64 {
        self
    }
    fn cj(self) -> f64 {
        self
    }
    fn of(x: f64) -> f64 {
        x
    }
    fn rnd(g: &mut Rng) -> f64 {
        g.sym()
    }
    fn call(eq: &str, a: &[f64], m: usize, b: &[f64], n: usize, c: &[f64], cancel: Cancel) -> Result<Linear<f64>, Error> {
        match eq {
            "sylvester" => sylvester(a, m, b, n, c, cancel),
            "stein" => stein(a, m, b, n, c, cancel),
            "lyap" => lyap(a, m, c, cancel),
            _ => dlyap(a, m, c, cancel),
        }
    }
    fn ric(discrete: bool, p: &RiccatiInput<f64>, cancel: Cancel) -> Result<Riccati<f64>, Error> {
        if discrete { dare(p, cancel) } else { care(p, cancel) }
    }
}
impl Num for C64 {
    type Ck = (f64, f64);
    fn ck(self) -> (f64, f64) {
        (self.re, self.im)
    }
    fn cj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
    fn of(x: f64) -> C64 {
        C64 { re: x, im: 0.0 }
    }
    fn rnd(g: &mut Rng) -> C64 {
        C64 { re: g.sym(), im: g.sym() }
    }
    fn call(eq: &str, a: &[C64], m: usize, b: &[C64], n: usize, c: &[C64], cancel: Cancel) -> Result<Linear<C64>, Error> {
        match eq {
            "sylvester" => zsylvester(a, m, b, n, c, cancel),
            "stein" => zstein(a, m, b, n, c, cancel),
            "lyap" => zlyap(a, m, c, cancel),
            _ => zdlyap(a, m, c, cancel),
        }
    }
    fn ric(discrete: bool, p: &RiccatiInput<C64>, cancel: Cancel) -> Result<Riccati<C64>, Error> {
        if discrete { zdare(p, cancel) } else { zcare(p, cancel) }
    }
}

pub fn never_() -> bool {
    false
}
pub fn random<T: Num>(g: &mut Rng, m: usize, n: usize) -> Vec<T> {
    (0..m * n).map(|_| T::rnd(g)).collect()
}
pub fn eye<T: Num>(n: usize, d: f64) -> Vec<T> {
    (0..n * n).map(|p| if n > 0 && p % n == p / n { T::of(d) } else { T::default() }).collect()
}
pub fn mul<T: Num>(a: &[T], b: &[T], m: usize, k: usize, n: usize) -> Vec<T> {
    let mut c = vec![T::default(); m * n];
    for j in 0..n {
        for p in 0..k {
            for i in 0..m {
                c[i + j * m] = c[i + j * m] + a[i + p * m] * b[p + j * k];
            }
        }
    }
    c
}
pub fn ct<T: Num>(a: &[T], m: usize, n: usize) -> Vec<T> {
    (0..m * n).map(|p| a[p / n + (p % n) * m].cj()).collect()
}
pub fn plus<T: Num>(a: &[T], b: &[T]) -> Vec<T> {
    a.iter().zip(b).map(|(&x, &y)| x + y).collect()
}
/// W W^H made exactly Hermitian (n x n, rank at most k)
pub fn psd<T: Num>(g: &mut Rng, n: usize, k: usize) -> Vec<T> {
    let w = random::<T>(g, n, k);
    let p = mul(&w, &ct(&w, n, k), n, k, n);
    let h = T::of(0.5);
    plus(&p, &ct(&p, n, n)).iter().map(|&x| x * h).collect()
}
pub fn conv<T: Num>(a: &[T]) -> Vec<T::Ck> {
    a.iter().map(|x| x.ck()).collect()
}

/// Solves and checks one linear equation; the error value is passed on.
pub fn linear<T: Num>(eq: &str, a: &[T], m: usize, b: &[T], n: usize, c: &[T], tol: f64) -> Result<Linear<T>, Error> {
    let s = T::call(eq, a, m, b, n, c, &never_)?;
    let bb = if eq == "lyap" || eq == "dlyap" { ct(a, m, m) } else { b.to_vec() };
    let kind = if eq == "sylvester" || eq == "lyap" { ck::Eq::Sylvester } else { ck::Eq::Stein };
    let herm = (eq == "lyap" || eq == "dlyap") && c == &ct(c, m, m)[..];
    let r = ck::linear(kind, &conv(a), m, &conv(&bb), n, &conv(c), &conv(&s.x), herm, tol);
    assert!(r.is_ok(), "{eq} {m} x {n}: {r:?}, claimed {:e}, rcond {:e}", s.residual, s.rcond);
    Ok(s)
}

/// Solves and checks one Riccati equation.
pub fn riccati<T: Num>(discrete: bool, p: &RiccatiInput<T>, tol: f64, gain: f64) -> Result<Riccati<T>, Error> {
    let s = T::ric(discrete, p, &never_)?;
    let v = |x: Option<&[T]>| x.map(conv);
    let (e, es) = (v(p.e), v(p.s));
    let c = ck::Case { discrete, n: p.n, m: p.m, a: &conv(p.a), b: &conv(p.b), q: &conv(p.q), r: &conv(p.r), e: e.as_deref(), s: es.as_deref(), x: &conv(&s.x), k: &conv(&s.k) };
    let r = ck::riccati(&c, tol, gain);
    assert!(r.is_ok(), "discrete {discrete} n {} m {}: {r:?}; {:e} {:e} {:e}", p.n, p.m, s.residual, s.error_bound, s.kappa);
    assert!(s.kappa < 1.0 && s.error_bound <= 1e-3);
    Ok(s)
}
