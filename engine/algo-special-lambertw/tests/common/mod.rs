#![allow(dead_code)]
//! Conversions between the engine's balls and the check's intervals, and a generator of numbers.
pub mod table;
use lambertw_check::interval::{Dy, Iv};
use lambertw_check::{Box2, Root};
use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

pub fn never() -> bool {
    false
}
/// The number of random cases: LAMBERTW_MORE=20 in the environment multiplies it by 20.
pub fn times(n: usize) -> usize {
    n * std::env::var("LAMBERTW_MORE").ok().and_then(|s| s.parse().ok()).unwrap_or(1)
}
/// `few` for the short run that `cargo test` makes, `all` with LAMBERTW_MORE above 1.
pub fn either<T: Clone>(few: &[T], all: &[T]) -> Vec<T> {
    if times(1) > 1 { all.to_vec() } else { few.to_vec() }
}
/// The number of questions to `cancel`: the work done, whatever the load of the machine.
pub fn questions(f: impl FnOnce(&mut dyn FnMut() -> bool)) -> u64 {
    let mut n = 0u64;
    f(&mut || {
        n += 1;
        false
    });
    n
}
pub fn exact(m: i64, e: i64) -> Ball {
    Ball::exact(BigInt::from(m), e)
}
pub fn z(re: f64, im: f64) -> CBall {
    CBall::new(Ball::from_f64_exact(re).unwrap(), Ball::from_f64_exact(im).unwrap())
}
pub fn dy(b: &Ball) -> Dy {
    let (m, e) = b.mid();
    Dy::new(m, e)
}
pub fn point(z: &CBall) -> (Dy, Dy) {
    (dy(&z.re), dy(&z.im))
}
pub fn iv(b: &Ball) -> Iv {
    let ((a, e), (c, f)) = (b.lower(), b.upper());
    Iv::new(Dy::new(a, e), Dy::new(c, f))
}
pub fn boxed(w: &CBall) -> Box2 {
    Box2 { re: iv(&w.re), im: iv(&w.im) }
}
/// The proved root next to the centre of `w`.
pub fn root(k: i64, z: &CBall, w: &CBall, p: u64) -> Root {
    lambertw_check::root(k, &point(z), &point(w), p).unwrap_or_else(|e| panic!("{e:?} for k = {k}, z = {z}, w = {w}"))
}
/// The numbers that round to the double x: x - ulp/2 .. x + ulp/2.
pub fn cell(x: f64) -> Iv {
    let mid = |a: f64, b: f64| {
        let s = Ball::from_f64_exact(a).unwrap().add(&Ball::from_f64_exact(b).unwrap(), 3000).mul_2exp(-1);
        assert!(s.is_exact());
        dy(&s)
    };
    Iv::new(mid(x.next_down(), x), mid(x, x.next_up()))
}
pub fn with_radius(b: &Ball, r: f64) -> Ball {
    let (m, e) = Ball::from_f64_exact(r).unwrap().mid();
    b.add_error(Mag::from_bigint_up(&m, e))
}
/// e^x for a small integer x, within 2^-p: its series in integers (the engine's exponential takes seconds at 10^5 bits).
pub fn exp_int(x: i64, p: u64) -> Ball {
    let g = p + 60;
    let mut term: BigInt = BigInt::from(1) << g;
    let mut sum = term.clone();
    let mut j = 1i64;
    while term.bits() > 0 {
        term = term * BigInt::from(x) / BigInt::from(j);
        sum = sum + &term;
        j += 1;
    }
    Ball::exact(sum, -(g as i64))
}
/// An exact number within 2^-p of -1/e.
pub fn minus_inverse_e(p: u64) -> Ball {
    let (m, e) = exp_int(-1, p + 4).neg().rounded(p + 2).mid();
    Ball::exact(m, e)
}

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut x = self.0;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        x ^ (x >> 31)
    }
    /// 0 <= x < 1
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 9007199254740992.0
    }
    pub fn sign(&mut self) -> f64 {
        if self.next() & 1 == 0 { 1.0 } else { -1.0 }
    }
    /// A number of any size between 2^-a and 2^a, either sign.
    pub fn wide(&mut self, a: f64) -> f64 {
        self.sign() * ((2.0 * self.unit() - 1.0) * a).exp2() * (1.0 + self.unit())
    }
    pub fn branch(&mut self) -> i64 {
        match self.next() % 8 {
            0..=1 => 0,
            2 => 1,
            3 => -1,
            4 => 2 - (self.next() % 5) as i64,
            5 => (self.next() % 2001) as i64 - 1000,
            6 => (self.next() >> (self.next() % 64)) as i64,
            _ => -((self.next() >> (1 + self.next() % 63)) as i64),
        }
    }
    /// A double pair of an interesting kind.
    pub fn z(&mut self) -> (f64, f64) {
        let e = (-1f64).exp();
        match self.next() % 10 {
            0 => (self.wide(3.0), self.wide(3.0)),
            1 => (self.wide(1000.0), self.wide(1000.0)),
            2 => (self.wide(3.0), 0.0),
            3 => (self.wide(1000.0), 0.0),
            4 => (-e + self.wide(52.0) * 2f64.powi(-53), 0.0),
            5 => {
                let s = self.unit() * 1000.0;
                (-e + self.wide(52.0) * 2f64.powi(-53), self.sign() * (-s).exp2())
            }
            6 => (self.wide(3.0), self.wide(1000.0) * 1e-300),
            7 => (0.0, self.wide(1000.0)),
            8 => (self.wide(20.0), self.wide(20.0)),
            _ => {
                // near the curve Re W = 0: z = i y e^(i y)
                let y = self.sign() * self.unit() * 1.6;
                (-y * y.sin(), y * y.cos())
            }
        }
    }
}
