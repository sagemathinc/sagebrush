//! One polynomial: kind, degree, a linear change of variable and a constant
//! factor.  `Plan::real` and `Plan::complex` give its rounded values.
use crate::dd::{pow2, two_sum, Dd, Sd};
use crate::num::*;
use crate::poll::{stopping, stride};
use crate::Error;
use sagebrush_ball::{Ball, CBall};

/// Beyond this degree a value that double-double arithmetic doesn't decide relative to itself (next to a zero) is given with
/// the recurrence's absolute error.
pub const ROUGH_FROM: u64 = 20_000;
/// Up to this degree: there the estimate of that error, 16 (n+2)^2 2^-104 of the largest term, passes 2^-54.
pub const ROUGH_TO: u64 = 1 << 23;
/// The largest degree: whole numbers are exact in doubles up to it.
pub const DEGREE_MAX: u64 = 1 << 53;
/// Degrees whose coefficients a plan may keep.
const TABLE_MAX: u64 = 1 << 16;
/// The largest precision tried for a polynomial of degree n: a value that still isn't told from 0, or from a tie of two
/// doubles, is refused.  (The recurrence in balls loses up to about 2 bits a step.)  The memory of a call follows from it.
pub fn precision_max(n: u64) -> u64 {
    n.saturating_add(128).saturating_mul(8).max(1 << 21)
}

#[derive(Clone, Debug)]
pub enum Kind {
    Jac(Ball, Ball),
    Geg(Ball),
    Lag(Ball),
    H,
    He,
    T,
    U,
}

/// The variable of the kind as a function of the caller's x.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Map {
    Id,
    /// 2x - 1
    Shift,
    /// x / 2
    Half,
}

/// sign 2^two prod (x)_k over num / the same over den, x exact.
#[derive(Clone, Debug, Default)]
pub struct Fac {
    pub neg: bool,
    pub two: i64,
    pub num: Vec<(Ball, u64)>,
    pub den: Vec<(Ball, u64)>,
}
impl Fac {
    pub fn ball(&self, p: u64) -> Option<Ball> {
        let wp = p + 40;
        let mut v = Ball::one();
        // (many factors at a usual precision: Gamma(x+k)/Gamma(x))
        let rise = |x: &Ball, k: u64| match lgam(x, wp + 32) {
            Some((_, l)) if k > 1000 && wp < 2000 && x.is_positive() => lgam(&addi(x, k as i64), wp + 32)?.1.sub(&l, wp + 32).exp(wp),
            _ => Some(rising(x, k, wp)),
        };
        for (x, k) in &self.num {
            v = v.mul(&if *k > 1000 { rise(x, *k)? } else { rising(x, *k, wp) }, wp);
        }
        for (x, k) in &self.den {
            v = v.div(&if *k > 1000 { rise(x, *k)? } else { rising(x, *k, wp) }, wp)?;
        }
        let v = v.mul_2exp(self.two).rounded(p.max(64));
        Some(if self.neg { v.neg() } else { v })
    }
    /// A factor 0 in the denominator.
    fn pole(&self) -> bool {
        self.den.iter().any(|(x, k)| is_nonpos_int(x) && addi(x, *k as i64).is_positive())
    }
    /// The value with at least 110 correct bits, so that its midpoint may stand for it.  The logarithms of `ball` lose about
    /// log2(x log x) bits, up to 1034 for a double x: more precision, and from 2000 bits on the product, which loses next to none.
    fn sure(&self) -> Option<Ball> {
        [140, 280, 560, 1120, 2240].into_iter().take_while(|_| !stopping()).filter_map(|p| self.ball(p)).find(|b| is_zero(b) || b.rel_accuracy_bits() >= 110)
    }
}

/// p_k = (a x + b) p_(k-1) - c p_(k-2)
#[derive(Clone, Copy, Debug)]
struct Step {
    a: Dd,
    b: Dd,
    c: Dd,
}

/// The kind with double-double parameters, for the fast path.
#[derive(Clone, Copy, Debug)]
enum Fast {
    Jac { a: Dd, b: Dd, s: Dd, d: Dd },
    Geg(Dd),
    Lag(Dd),
    H,
    He,
    T,
    U,
}

impl Fast {
    /// DLMF 18.9.1, 18.9.2 (Jacobi, for k >= 2) and 18.9(i), Table 18.9.1.
    fn step(&self, k: u64) -> Step {
        self.step_at(Dd::new(k as f64), k == 1)
    }
    /// The step to degree kd; `first`: from degree 0 to 1.
    fn step_at(&self, kd: Dd, first: bool) -> Step {
        let k1 = kd.sub(Dd::ONE);
        let z = Dd::ZERO;
        match self {
            Fast::Jac { a, b, s, d } => {
                if first {
                    return Step { a: s.add(Dd::new(2.0)).scale(0.5), b: d.scale(0.5), c: z };
                }
                let t = s.add(kd.scale(2.0)); // 2k + s
                let t2 = t.sub(Dd::new(2.0));
                let den = kd.scale(2.0).mul(s.add(kd)).mul(t2);
                let t1 = t.sub(Dd::ONE);
                Step {
                    a: t1.mul(t).mul(t2).div(den),
                    b: t1.mul(s.mul(*d)).div(den),
                    c: a.add(k1).mul(b.add(k1)).mul(t).scale(2.0).div(den),
                }
            }
            Fast::Geg(l) => {
                let u = l.add(k1);
                Step { a: u.scale(2.0).div(kd), b: z, c: if first { z } else { u.add(*l).sub(Dd::ONE).div(kd) } }
            }
            Fast::Lag(a) => {
                let u = a.add(k1);
                Step { a: Dd::new(-1.0).div(kd), b: u.add(kd).div(kd), c: if first { z } else { u.div(kd) } }
            }
            Fast::H => Step { a: Dd::new(2.0), b: z, c: k1.scale(2.0) },
            Fast::He => Step { a: Dd::ONE, b: z, c: k1 },
            Fast::T => Step { a: if first { Dd::ONE } else { Dd::new(2.0) }, b: z, c: if first { z } else { Dd::ONE } },
            Fast::U => Step { a: Dd::new(2.0), b: z, c: if first { z } else { Dd::ONE } },
        }
    }
}

/// The recurrence of the Jacobi functions of degree r, r+1, r+2, ... (it holds for every real degree).
#[derive(Clone, Debug)]
pub struct Climb {
    steps: Vec<Step>,
    /// the last degree plus 2
    n: f64,
    /// b rounded up to 0, 1, 2, ...
    b: i32,
}
impl Climb {
    /// From degrees r and r+1 to r+count+1, 0 < r < 1, -1/2 <= a, -1 < b <= 4.
    pub fn new(a: &Ball, b: &Ball, r: &Ball, count: u64) -> Climb {
        let f = Fast::Jac { a: to_dd(a), b: to_dd(b), s: to_dd(&addx(a, b)), d: to_dd(&subx(a, b)) };
        Climb {
            steps: (0..count).map(|k| f.step_at(to_dd(&addi(r, k as i64 + 2)), false)).collect(),
            n: count as f64 + 4.0,
            b: (0i64..4).filter(|i| addi(b, -i).is_positive()).count() as i32,
        }
    }
    /// The last value and an estimate (not proved) of its relative error, given x, v = (1+x)/2, the first two values and e, a bound of
    /// their relative errors.  Next to x = -1, until N sqrt(v) reaches 1, the function behaves as N^-b and the recurrence's other
    /// solution as N^b; from there on both keep the same size; for x > 1 the function is the growing solution.  So an error grows by at most min(N, 1/sqrt(v))^(2b), and N steps add theirs.
    pub fn run(&self, x: Dd, v: f64, mut p0: Dd, mut p1: Dd, e: f64) -> (Sd, f64) {
        let ax = x.hi.abs();
        let mut ex = 0i64;
        let mut env = p0.hi.abs().max(p1.hi.abs());
        for s in &self.steps {
            let q = s.a.mul(x).add(s.b).mul(p1).sub(s.c.mul(p0));
            env = env.max((s.a.hi.abs() * ax + s.b.hi.abs()) * p1.hi.abs() + s.c.hi.abs() * p0.hi.abs());
            p0 = p1;
            p1 = q;
            if env > pow2(300) {
                (p0, p1, env) = (p0.scale(pow2(-300)), p1.scale(pow2(-300)), env * pow2(-300));
                ex += 300;
            }
        }
        let mut grow = self.n;
        for _ in 0..self.b {
            grow *= (self.n * self.n).min(1.0 / v).max(1.0);
        }
        let rel = if p1.is_zero() { f64::INFINITY } else { (e + self.n * pow2(-100)) * grow * env / p1.hi.abs() };
        (Sd::new(p1, ex), rel)
    }
}

#[derive(Clone, Debug)]
pub struct Plan {
    pub kind: Kind,
    pub n: u64,
    pub map: Map,
    pub fac: Fac,
    /// identically zero
    zero: bool,
    fast: Option<Fast>,
    fac_sd: Sd,
    table: Vec<Step>,
    /// a parity: p(-x) = (-1)^n p(x)
    sym: bool,
}

/// What the fast path found.
enum Got<T> {
    Done(T),
    /// not accurate enough relative to the value; this is it
    Rough(T),
    Fail,
}

/// 2^200 and 2^-400: the ranges of the fast path's arguments
const BIG: f64 = 1.6069380442589903e60;
const TINY: f64 = 3.872591914849318e-121;

/// What a recurrence in doubles loses beyond relative rounding, in the units of the envelope (2^-104 of it is the error):
/// products below 2^-969 keep fewer bits, an error of a few 2^-1074 times 1 or times the values; and an argument taken as 0.
struct Lost {
    /// the largest and the smallest size of two neighbouring values, each in its own scale
    top: f64,
    low: f64,
    /// the largest coefficient of x
    a: f64,
}
impl Lost {
    fn new() -> Lost {
        Lost { top: 1.0, low: 1.0, a: 0.0 }
    }
    #[inline(always)]
    fn see(&mut self, size: f64, a: f64) {
        self.top = self.top.max(size);
        self.low = self.low.min(size);
        self.a = self.a.max(a);
    }
    /// 2^-940 = 2^104 2^-1074 2^30; `drop`: the size of the argument left out.
    fn env(&self, drop: f64) -> f64 {
        let r = pow2(-940) * (1.0 + 1.0 / self.low) + self.a * drop * pow2(104);
        if r.is_finite() { r * self.top } else { f64::INFINITY }
    }
}
/// A recurrence's result: v 2^e, the envelope E 2^e, and `Lost::env` in the same scale.
struct Run {
    v: Dd,
    env: f64,
    lost: f64,
    e: i64,
}
/// Below this an argument is left out of the recurrence.
fn nothing(x: f64) -> bool {
    x.abs() < pow2(-900)
}

impl Plan {
    pub fn new(kind: Kind, n: u64, map: Map, fac: Fac, table: bool) -> Result<Plan, Error> {
        // (so that no exponent of the ball path passes 2^40)
        if fac.two.unsigned_abs() > 1 << 28 {
            return Err(Error::NotCovered("a constant factor beyond 2^(2^28)"));
        }
        let one = Ball::one();
        let half = one.mul_2exp(-1);
        let ok = |x: &Ball, lo: &Ball| addx(x, lo).is_positive() && x.to_f64_approx().abs() < BIG;
        let (fast, sym) = match &kind {
            Kind::Jac(a, b) => {
                let f = (ok(a, &one) && ok(b, &one)).then(|| Fast::Jac {
                    a: to_dd(a),
                    b: to_dd(b),
                    s: to_dd(&addx(a, b)),
                    d: to_dd(&subx(a, b)),
                });
                (f, is_zero(&subx(a, b)))
            }
            Kind::Geg(l) => {
                let v = l.to_f64_approx();
                ((ok(l, &half) && (v == 0.0 || v.abs() > TINY)).then(|| Fast::Geg(to_dd(l))), true)
            }
            Kind::Lag(a) => (ok(a, &one).then(|| Fast::Lag(to_dd(a))), false),
            Kind::H => (Some(Fast::H), true),
            Kind::He => (Some(Fast::He), true),
            Kind::T => (Some(Fast::T), true),
            Kind::U => (Some(Fast::U), true),
        };
        if fac.pole() {
            return Err(Error::Undefined);
        }
        let fb = fac.sure().ok_or(Error::NotCovered("a constant factor whose digits are lost"))?;
        let zero = is_zero(&fb) || n > 0 && matches!(&kind, Kind::Geg(l) if is_zero(l));
        let mut p = Plan { kind, n, map, fac, zero, fast, fac_sd: to_sd(&fb), table: Vec::new(), sym };
        if table && n <= TABLE_MAX && !zero && !matches!(p.kind, Kind::T | Kind::U) {
            if let Some(f) = p.fast {
                p.table = (1..=n).map(|k| f.step(k)).collect();
            }
        }
        Ok(p)
    }

    fn map_dd(&self, x: f64) -> Dd {
        match self.map {
            Map::Id => Dd::new(x),
            Map::Shift => two_sum(2.0 * x, -1.0),
            Map::Half => Dd::new(0.5 * x), // (exact: |x| > TINY here)
        }
    }
    fn map_ball(&self, x: f64) -> Ball {
        match self.map {
            Map::Id => fl(x),
            Map::Shift => addi(&fl(x).mul_2exp(1), -1),
            Map::Half => fl(x).mul_2exp(-1),
        }
    }

    /// The value at a real x (not NaN).
    pub fn real(&self, x: f64) -> Result<f64, Error> {
        if self.zero {
            return Ok(0.0);
        }
        if self.n == 0 {
            return self.settle(|_| Some(Ball::one()));
        }
        if x.is_infinite() {
            return self.at_infinity(x > 0.0);
        }
        let cheb = matches!(self.kind, Kind::T | Kind::U);
        let plain = x.abs() < BIG && x.abs() > TINY;
        if plain {
            // (the usual case, without big integers)
            let xd = self.map_dd(x);
            if self.sym && self.n % 2 == 1 && xd.is_zero() {
                return Ok(0.0);
            }
            if !cheb {
                if let Got::Done(v) = self.fast_real(x, Sd::new(xd, 0)) {
                    return Ok(sd_round(v.mul(self.fac_sd)));
                }
            } else if xd.hi.abs() <= 1.0 && self.n < 1 << 20 {
                if let Got::Done(v) = self.cheb_fast(Sd::new(xd, 0)) {
                    return Ok(sd_round(v.mul(self.fac_sd)));
                }
            }
        }
        let xb = self.map_ball(x);
        if self.sym && self.n % 2 == 1 && is_zero(&xb) {
            return Ok(0.0);
        }
        let xs = to_sd(&xb);
        if cheb {
            if let Some(v) = self.cheb_overflow(&xb) {
                return Ok(v);
            }
            if self.n < 1 << 20 {
                if let Got::Done(v) = self.cheb_fast(xs) {
                    return Ok(sd_round(v.mul(self.fac_sd)));
                }
            }
            return self.settle(|p| Some(self.cheb_ball(&xb, p)));
        }
        let got = if x.abs() < BIG && (!plain || self.rough()) { self.fast_real(x, xs) } else { Got::Fail };
        match got {
            Got::Done(v) => return Ok(sd_round(v.mul(self.fac_sd))),
            Got::Rough(v) if self.rough() => return Ok(sd_round(v.mul(self.fac_sd))),
            _ => {}
        }
        if self.fast.is_some() && x.abs() >= BIG && self.n >= 24 && self.fac_sd.e > -1000 && self.dominated(x) {
            return self.at_infinity(x > 0.0);
        }
        if let Some(q) = self.mirrored(xb.is_negative()) {
            let v = self.settle(|p| Some(q.ball(&xb.neg(), p)))?;
            return Ok(if self.n % 2 == 1 && v != 0.0 { -v } else { v });
        }
        self.settle(|p| Some(self.ball(&xb, p)))
    }

    /// Whether |x| is 2^100 times beyond the parameters and the degree, so that
    /// a polynomial of degree >= 24 is infinite in double precision: its leading
    /// term is at least (2^100)^24 times the smallest leading constant, 2^-1074.
    fn dominated(&self, x: f64) -> bool {
        let s = match &self.kind {
            Kind::Jac(a, b) => a.to_f64_approx().abs() + b.to_f64_approx().abs(),
            Kind::Geg(l) | Kind::Lag(l) => l.to_f64_approx().abs(),
            _ => 0.0,
        };
        x.abs() > pow2(100) * (s + self.n as f64 + 1.0)
    }

    fn at_infinity(&self, plus: bool) -> Result<f64, Error> {
        let lead = match (&self.fast, &self.kind) {
            (None, _) => 0,
            (_, Kind::Lag(_)) => if self.n % 2 == 1 { -1 } else { 1 },
            (_, Kind::Geg(l)) => if l.is_positive() { 1 } else { -1 },
            _ => 1,
        };
        let odd = !plus && self.n % 2 == 1;
        if lead != 0 {
            let s = (lead < 0) ^ odd ^ (self.fac_sd.v.hi < 0.0);
            return Ok(if s { f64::NEG_INFINITY } else { f64::INFINITY });
        }
        // (a polynomial whose leading coefficients may vanish: its value at a point
        // beyond all its zeros, whose size is then infinite or its constant)
        let big = Ball::one().mul_2exp(20000);
        let big = if plus { big } else { big.neg() };
        self.settle(|p| Some(self.ball(&big, p)))
    }

    fn rough(&self) -> bool {
        self.n > ROUGH_FROM && self.n <= ROUGH_TO
    }

    /// Precision doubling until the value times the factor is decided.
    fn settle(&self, f: impl Fn(u64) -> Option<Ball>) -> Result<f64, Error> {
        let trivial = self.fac.num.is_empty() && self.fac.den.is_empty();
        // (Chebyshev by doubling: a few bits a doubling)
        let n = if matches!(self.kind, Kind::T | Kind::U) { 0 } else { self.n };
        settle(128 + n, precision_max(n), |p| {
            let v = f(p)?;
            if trivial {
                let v = v.mul_2exp(self.fac.two);
                return Some(if self.fac.neg { v.neg() } else { v });
            }
            Some(v.mul(&self.fac.ball(p)?, p))
        })
    }

    #[inline(always)]
    fn step(&self, f: &Fast, k: u64) -> Step {
        match self.table.get(k as usize - 1) {
            Some(s) => *s,
            None => f.step(k),
        }
    }

    /// The factor of the error estimate: 16 (n+2)^2 2^-104, over 2^-62.
    fn slack(&self) -> f64 {
        let m = self.n as f64 + 2.0;
        16.0 * m * m * pow2(-42)
    }

    fn fast_real(&self, x: f64, xs: Sd) -> Got<Sd> {
        match self.recurrence(x, xs) {
            None => Got::Fail,
            Some(r) if (r.env + r.lost) * self.slack() <= r.v.hi.abs() => Got::Done(Sd::new(r.v, r.e)),
            Some(r) if r.lost * self.slack() <= r.v.hi.abs() => Got::Rough(Sd::new(r.v, r.e)),
            Some(_) => Got::Fail,
        }
    }
    /// The value with its factor, if double-double arithmetic decides it: x moderate, `Map::Id`.
    pub fn quick(&self, x: f64) -> Option<Sd> {
        if self.zero || self.n == 0 || x.abs() >= BIG || self.map != Map::Id || matches!(self.kind, Kind::T | Kind::U) {
            return None;
        }
        match self.fast_real(x, to_sd(&fl(x))) {
            Got::Done(v) => Some(v.mul(self.fac_sd)),
            _ => None,
        }
    }

    /// The recurrence in double-double arithmetic.
    fn recurrence(&self, x: f64, xs: Sd) -> Option<Run> {
        let f = self.fast?;
        let mut e = 0i64;
        // (xs.e: the size of the mapped x; an argument of 0 has size 0)
        let gone = !xs.v.is_zero() && xs.e < -900;
        let mut xd = if gone { Dd::ZERO } else { self.map_dd(x) };
        let mut drop = if gone { pow2(xs.e + 1).max(pow2(-1000)) } else { 0.0 };
        if !xs.v.is_zero() && xs.e <= -400 && self.sym && self.n % 2 == 1 {
            // p(x) = x r(x^2): p(x 2^s) 2^-s, with r constant to 2^-300 in between
            xd = xs.v.scale(pow2(-400));
            e = xs.e + 400;
            drop = 0.0;
        }
        let ax = xd.hi.abs();
        let (up, down) = (pow2(300), pow2(-300));
        let mut p0 = Dd::ZERO;
        let mut p1 = Dd::ONE;
        let mut env = 0.0f64;
        let mut lost = Lost::new();
        for k in 1..=self.n {
            if k % 4096 == 0 && stopping() {
                return None;
            }
            let s = self.step(&f, k);
            let t = s.a.mul(xd);
            let t = if self.sym { t } else { t.add(s.b) };
            let q = t.mul(p1).sub(s.c.mul(p0));
            let m = (s.a.hi.abs() * ax + s.b.hi.abs()) * p1.hi.abs() + s.c.hi.abs() * p0.hi.abs();
            env = env.max(m);
            p0 = p1;
            p1 = q;
            lost.see(p0.hi.abs().max(p1.hi.abs()), s.a.hi.abs());
            if env > up {
                p0 = p0.scale(down);
                p1 = p1.scale(down);
                env *= down;
                lost.top *= down;
                e += 300;
            } else if env < down && env > 0.0 {
                p0 = p0.scale(up);
                p1 = p1.scale(up);
                env *= up;
                lost.top *= up;
                e -= 300;
            }
        }
        if !p1.hi.is_finite() || !env.is_finite() {
            return None;
        }
        Some(Run { v: p1, env, lost: lost.env(drop), e })
    }

    /// Infinite for certain: |T_n(x)| >= e^(n acosh|x|)/2, |U_n| >= |T_n| for |x| > 1,
    /// acosh(1+d) >= 0.9 sqrt(2d) for d <= 1, >= 1.2 beyond.
    fn cheb_overflow(&self, x: &Ball) -> Option<f64> {
        let d = addi(&x.abs(), -1).to_f64_approx();
        if d <= 0.0 {
            return None;
        }
        let a = if d <= 1.0 { 0.9 * (2.0 * d).sqrt() } else { 1.2 };
        if self.n as f64 * a < 2000.0 || self.fac_sd.e < -1000 {
            return None;
        }
        let s = (x.is_negative() && self.n % 2 == 1) ^ (self.fac_sd.v.hi < 0.0);
        Some(if s { f64::NEG_INFINITY } else { f64::INFINITY })
    }

    /// (T_m, U_(m-1)) by doubling: T_2m = 2 T_m^2 - 1, U_(2m-1) = 2 T_m U_(m-1),
    /// T_(m+1) = x T_m - (1-x^2) U_(m-1), U_m = x U_(m-1) + T_m.
    fn cheb_fast(&self, x: Sd) -> Got<Sd> {
        let one = Sd::new(Dd::ONE, 0);
        let y = one.add(x.neg()).mul(one.add(x));
        let u = matches!(self.kind, Kind::U);
        let n = self.n + u as u64;
        let (mut t, mut v) = (one, Sd::new(Dd::ZERO, 0));
        for i in (0..64 - n.leading_zeros()).rev() {
            (t, v) = (t.mul(t).twice().add(one.neg()), t.mul(v).twice());
            if n >> i & 1 == 1 {
                (t, v) = (x.mul(t).add(y.mul(v).neg()), x.mul(v).add(t));
            }
        }
        let r = if u { v } else { t };
        // the envelope: 1 for T and min(n, 1/sqrt(1-x^2)) for U when |x| <= 1, else the value
        let mag = |s: Sd| s.v.hi.abs() * pow2(s.e);
        let env = if y.v.hi < 0.0 || y.v.is_zero() {
            if r.v.is_zero() { 1.0 } else { return if self.slack() < 0.25 { Got::Done(r) } else { Got::Rough(r) } }
        } else if u {
            (n as f64).min(1.0 / mag(y).sqrt())
        } else {
            1.0
        };
        if 4.0 * env * self.slack() <= mag(r) { Got::Done(r) } else { Got::Rough(r) }
    }

    fn cheb_ball(&self, x: &Ball, p: u64) -> Ball {
        let u = matches!(self.kind, Kind::U);
        let n = self.n + u as u64;
        let one = Ball::one();
        let y = subx(&one, x).mul(&addx(&one, x), p);
        let (mut t, mut v) = (one.clone(), Ball::zero());
        for i in (0..64 - n.leading_zeros()).rev() {
            let v2 = t.mul(&v, p).mul_2exp(1);
            t = t.sqr(p).mul_2exp(1).sub(&one, p);
            v = v2;
            if n >> i & 1 == 1 {
                let t2 = x.mul(&t, p).sub(&y.mul(&v, p), p);
                v = x.mul(&v, p).add(&t, p);
                t = t2;
            }
        }
        if u { v } else { t }
    }

    /// The polynomial (without the factor) at x, by exact formulas: every
    /// operation is rounded to p bits, and there is one division at the end.
    fn ball<E: Elt>(&self, x: &E, p: u64) -> E {
        let n = self.n as i64;
        let real = |b: Ball| E::real(b);
        let one = real(Ball::one());
        let ask = stride(p, 256) as i64;
        // q_k = (u_k) q_(k-1) - c_k q_(k-2)
        let run = |u: &dyn Fn(i64) -> E, c: &dyn Fn(i64) -> Ball| {
            let (mut q0, mut q1) = (real(Ball::zero()), one.clone());
            for k in 1..=n {
                if k % ask == 0 && stopping() {
                    break;
                }
                let mut q = u(k).times(&q1, p);
                if k > 1 {
                    q = q.minus(&q0.by(&c(k), p), p);
                }
                q0 = std::mem::replace(&mut q1, q);
            }
            q1
        };
        let x2 = x.by(&int(2), EXACT);
        let over = |q: E, d: Ball| Ball::one().div(&d, p).map_or_else(|| real(Ball::indeterminate()), |i| q.by(&i, p));
        match &self.kind {
            Kind::H => run(&|_| x2.clone(), &|k| int(2 * (k - 1))),
            Kind::He => run(&|_| x.clone(), &|k| int(k - 1)),
            Kind::T => run(&|k| if k == 1 { x.clone() } else { x2.clone() }, &|_| Ball::one()),
            Kind::U => run(&|_| x2.clone(), &|_| Ball::one()),
            // k! C_k = 2x (k+l-1) (k-1)! C_(k-1) - (k-1)(k+2l-2) (k-2)! C_(k-2)
            Kind::Geg(l) => {
                let l2 = l.mul_2exp(1);
                let q = run(&|k| x2.by(&addi(l, k - 1), p), &|k| addi(&l2, k - 2).mul_i64(k - 1, p));
                over(q, rising(&Ball::one(), self.n, p))
            }
            // k! L_k = (2k-1+a-x) (k-1)! L_(k-1) - (k-1)(k-1+a) (k-2)! L_(k-2)
            Kind::Lag(a) => {
                let q = run(&|k| real(addi(a, 2 * k - 1)).minus(x, p), &|k| addi(a, k - 1).mul_i64(k - 1, p));
                over(q, rising(&Ball::one(), self.n, p))
            }
            // F_l = G_l + N_l F_(l+1), G_l = D_l G_(l+1), D_l = (l+1)(a+l+1),
            // N_l = (n-l)(n+a+b+1+l)(x-1)/2: P_n = F_0 / n!^2 (DLMF 18.5.7)
            Kind::Jac(a, b) => {
                let w = x.minus(&one, EXACT).by(&Ball::one().mul_2exp(-1), EXACT);
                let s = addi(&addx(a, b), n + 1);
                let (mut f, mut g) = (one.clone(), Ball::one());
                for l in (0..n).rev() {
                    if l % ask == 0 && stopping() {
                        break;
                    }
                    g = g.mul(&addi(a, l + 1).mul_i64(l + 1, p), p);
                    let nl = addi(&s, l).mul_i64(n - l, p);
                    f = f.times(&w, p).by(&nl, p).plus(&real(g.clone()), p);
                }
                over(f, rising(&Ball::one(), self.n, p).sqr(p))
            }
        }
    }

    /// The unrounded value at an exact x of the caller's variable.
    pub fn value(&self, x: &Ball, p: u64) -> Ball {
        let v = match self.map {
            Map::Id => x.clone(),
            Map::Shift => addi(&x.mul_2exp(1), -1),
            Map::Half => x.mul_2exp(-1),
        };
        let r = if self.zero {
            Ball::zero()
        } else if let Some(q) = self.mirrored(v.is_negative()) {
            let r = q.ball(&v.neg(), p);
            if self.n % 2 == 1 { r.neg() } else { r }
        } else {
            self.ball(&v, p)
        };
        self.fac.ball(p).map_or_else(Ball::indeterminate, |c| r.mul(&c, p))
    }

    /// For Jacobi left of 0, P^(a,b)(x) = (-1)^n P^(b,a)(-x) loses less.
    fn mirrored(&self, left: bool) -> Option<Plan> {
        match &self.kind {
            Kind::Jac(a, b) if left => {
                let mut q = self.clone();
                q.kind = Kind::Jac(b.clone(), a.clone());
                Some(q)
            }
            _ => None,
        }
    }

    /// The value at a finite complex point.
    pub fn complex(&self, re: f64, im: f64) -> Result<(f64, f64), Error> {
        if self.zero {
            return Ok((0.0, 0.0));
        }
        if im == 0.0 || self.n == 0 {
            return Ok((self.real(re)?, 0.0));
        }
        let xb = CBall::new(self.map_ball(re), if self.map == Map::Shift { fl(im).mul_2exp(1) } else if self.map == Map::Half { fl(im).mul_2exp(-1) } else { fl(im) });
        // a polynomial with parity on the imaginary axis: i^n times a real number
        let axis = self.sym && is_zero(&xb.re);
        let zero = [axis && self.n % 2 == 1, axis && self.n % 2 == 0];
        let got = self.fast_complex(&xb);
        let mut out = [0.0; 2];
        for i in 0..2 {
            if zero[i] {
                continue;
            }
            let r = match &got {
                Some((v, good, _)) if good[i] => Some(sd_round(v[i].mul(self.fac_sd))),
                Some((v, _, sound)) if self.rough() && sound[i] => Some(sd_round(v[i].mul(self.fac_sd))),
                _ => None,
            };
            out[i] = match r {
                Some(r) => r,
                None => {
                    let flip = self.mirrored(xb.re.is_negative());
                    let (q, x) = match &flip {
                        Some(q) => (q, xb.neg()),
                        None => (self, xb.clone()),
                    };
                    let v = self.settle(|p| {
                        let v = q.ball(&x, p);
                        Some(if i == 0 { v.re } else { v.im })
                    })?;
                    if flip.is_some() && self.n % 2 == 1 { -v } else { v }
                }
            };
        }
        Ok((out[0], out[1]))
    }

    /// The two parts; whether each is accurate relative to itself; and whether nothing but rounding was lost in it.
    fn fast_complex(&self, x: &CBall) -> Option<([Sd; 2], [bool; 2], [bool; 2])> {
        let f = self.fast?;
        let (mut xr, mut xi) = (to_dd(&x.re), to_dd(&x.im));
        if !(xr.hi.abs() < BIG && xi.hi.abs() < BIG) {
            return None;
        }
        let mut drop = 0.0;
        if nothing(xr.hi) && !is_zero(&x.re) {
            drop = xr.hi.abs().max(pow2(-1000));
            xr = Dd::ZERO;
        }
        // An imaginary part y below 2^-400: p(x+iy) = p(x) + i y p'(x) up to a factor 1 + O(n^4 y^2) in each part, so
        // y is scaled to size 1, the imaginary parts are y p'(x) scaled alike, and products of two of them are left out.
        let small = xi.hi.abs() <= TINY;
        let mut shift = 0i64;
        if small {
            let s = to_sd(&x.im);
            (xi, shift) = (s.v, s.e);
        }
        let mul = |a: [Dd; 2], b: [Dd; 2]| {
            let r = a[0].mul(b[0]);
            [if small { r } else { r.sub(a[1].mul(b[1])) }, a[0].mul(b[1]).add(a[1].mul(b[0]))]
        };
        let abs = |a: [Dd; 2]| if small { a[0].hi.abs() } else { a[0].hi.abs() + a[1].hi.abs() };
        let ax = abs([xr, xi]);
        let (up, down) = (pow2(300), pow2(-300));
        let mut p0 = [Dd::ZERO; 2];
        let mut p1 = [Dd::ONE, Dd::ZERO];
        let (mut env, mut e) = (0.0f64, 0i64);
        let mut lost = Lost::new();
        for k in 1..=self.n {
            if k % 4096 == 0 && stopping() {
                return None;
            }
            let s = self.step(&f, k);
            let t = [s.a.mul(xr).add(s.b), s.a.mul(xi)];
            let q = mul(t, p1);
            let q = [q[0].sub(s.c.mul(p0[0])), q[1].sub(s.c.mul(p0[1]))];
            env = env.max((s.a.hi.abs() * ax + s.b.hi.abs()) * abs(p1) + s.c.hi.abs() * abs(p0));
            p0 = p1;
            p1 = q;
            lost.see(abs(p0).max(abs(p1)), s.a.hi.abs());
            lost.top = lost.top.max(p1[1].hi.abs());
            let r = if env > up { (down, 300) } else if env < down && env > 0.0 { (up, -300) } else { continue };
            p0 = p0.map(|d| d.scale(r.0));
            p1 = p1.map(|d| d.scale(r.0));
            env *= r.0;
            lost.top *= r.0;
            e += r.1;
        }
        if !p1.iter().all(|d| d.hi.is_finite()) || !env.is_finite() {
            return None;
        }
        let lost = lost.env(drop) * self.slack() * 4.0;
        let bar = env * self.slack() * 4.0 + lost;
        let good = p1.map(|d| d.hi != 0.0 && d.hi.abs() >= bar);
        let sound = p1.map(|d| d.hi != 0.0 && d.hi.abs() >= lost);
        // (the envelope doesn't speak for a scaled imaginary part)
        Some(([Sd::new(p1[0], e), Sd::new(p1[1], e.saturating_add(shift))], [good[0], good[1] && !small], sound))
    }
}

/// Runs f at 128, 256, ... bits until its ball decides the double: for polynomials.
pub fn settle(start: u64, end: u64, f: impl Fn(u64) -> Option<Ball>) -> Result<f64, Error> {
    settle_to(start, end, f)
}
/// The same up to 8192 bits, for formulas with elementary and gamma functions, where values stop being resolved
/// only when they are out of range.
pub fn settle_small(f: impl Fn(u64) -> Option<Ball>) -> Result<f64, Error> {
    settle_to(128, 8192, f)
}
fn settle_to(start: u64, end: u64, f: impl Fn(u64) -> Option<Ball>) -> Result<f64, Error> {
    let mut p = start.max(64);
    while p <= end {
        if stopping() {
            break;
        }
        if let Some(v) = f(p).as_ref().and_then(decide) {
            return Ok(v);
        }
        p *= 2;
    }
    Err(Error::NotCovered("a value not told from 0 or from a tie at the largest precision tried"))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Rng(u64);
    impl Rng {
        fn u(&mut self) -> f64 {
            // (splitmix64)
            self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            (z ^ (z >> 31)) as f64 / 18446744073709551616.0
        }
        fn log(&mut self, a: f64, b: f64) -> f64 {
            2f64.powf(a + (b - a) * self.u())
        }
    }

    /// The error estimate that accepts a double-double value is not proved: the largest measured
    /// ratio of the true error (against the ball path) to the estimate, over random problems of every kind.
    fn worst(seed: u64, count: usize, top: f64) -> f64 {
        let mut r = Rng(seed);
        let mut worst = 0.0f64;
        let mut at = String::new();
        for i in 0..count {
            let n = r.log(1.0, top) as u64;
            let par = |r: &mut Rng, lo: f64| match (r.u() * 6.0) as u32 {
                5 => r.log(-1074.0, 0.0),
                0 => lo + r.log(-50.0, 0.0),
                1 => if r.u() < 0.8 { r.log(0.0, 17.0) } else { r.log(17.0, 180.0) },
                2 => (r.u() * 4.0).floor(),
                _ => lo + 12.0 * r.u(),
            };
            let (a, b) = (par(&mut r, -1.0), par(&mut r, -1.0));
            let kind = match i % 7 {
                0 => Kind::Jac(fl(a), fl(b)),
                1 => Kind::Geg(fl(if a == 0.0 { 0.5 } else { a + 0.5 })),
                2 => Kind::Lag(fl(a)),
                3 => Kind::H,
                4 => Kind::He,
                5 => Kind::Jac(fl(a), fl(a)),
                _ => Kind::Geg(fl(0.5)),
            };
            let s = if r.u() < 0.5 { -1.0 } else { 1.0 };
            // the zeros lie within about this of 0 (or, Laguerre, of the middle)
            let nn = n as f64;
            let (mid, w) = match &kind {
                Kind::Lag(_) => (2.0 * nn + a, 2.0 * (nn * (nn + a + 1.0)).sqrt()),
                Kind::H => (0.0, (2.0 * nn).sqrt()),
                Kind::He => (0.0, 2.0 * nn.sqrt()),
                _ => (0.0, 1.0),
            };
            let y = match (r.u() * 6.0) as u32 {
                0 => s * (1.0 - r.log(-52.0, -1.0)),
                1 => s * (1.0 + r.log(-52.0, 3.0)),
                2 => {
                    let low = if r.u() < 0.5 { -60.0 } else { -1074.0 };
                    s * r.log(low, 0.0)
                }
                _ => s * r.u(),
            };
            let x = mid + w * y;
            let p = Plan::new(kind, n, Map::Id, Fac::default(), i % 2 == 0).unwrap();
            let xb = fl(x);
            let Some(Run { v, env, lost, e }) = p.recurrence(x, to_sd(&xb)) else { continue };
            let est = (env + lost) * p.slack() * pow2(-62);
            let q = p.mirrored(x < 0.0);
            let mut bits = 400 + 4 * n;
            let err = loop {
                let mut b = match &q {
                    Some(q) => q.ball(&xb.neg(), bits),
                    None => p.ball(&xb, bits),
                };
                if q.is_some() && n % 2 == 1 {
                    b = b.neg();
                }
                let err = b.mul_2exp(-e).sub(&addx(&fl(v.hi), &fl(v.lo)), 200);
                if err.is_finite() && err.rad_f64_approx() < est * 1e-6 {
                    break err;
                }
                bits *= 2;
                assert!(bits < 1 << 20, "the ball value doesn't settle: n={n} x={x:?}");
            };
            let q = err.to_f64_approx().abs() / est;
            if q > worst {
                worst = q;
                at = format!("kind {} n={n} x={x:?} {a} {b}", i % 7);
            }
        }
        println!("largest error / estimate {worst:.4} at {at}");
        worst
    }

    /// No steps, n = 4, (1+x)/2 = 1/9, b = 3.5: the estimate is (e + 4 2^-100) 4 min(16, 9)^4 times the larger value over the last.
    #[test]
    fn climb_counts_b() {
        let c = Climb::new(&fl(0.5), &fl(3.5), &fl(0.25), 0);
        let (v, rel) = c.run(Dd::new(-7.0 / 9.0), 1.0 / 9.0, Dd::new(2.0), Dd::ONE, 1e-20);
        assert_eq!(v.v.hi, 1.0);
        assert!((rel / (1e-20 * 4.0 * 6561.0 * 2.0) - 1.0).abs() < 1e-9, "{rel}");
    }

    #[test]
    fn estimate_small_degrees() {
        assert!(worst(1, 10_000, 8.0) < 0.1);
    }
    #[test]
    fn estimate_large_degrees() {
        assert!(worst(2, 250, 12.0) < 0.1);
    }
    #[test]
    fn estimate_chebyshev() {
        let mut r = Rng(3);
        let mut worst = 0.0f64;
        for i in 0..10_000 {
            let n = r.log(1.0, 20.0) as u64;
            let y = match i % 4 {
                0 => 1.0 - r.log(-52.0, -1.0),
                1 => 1.0 + r.log(-52.0, -1.0),
                2 => r.log(-80.0, 0.0),
                _ => r.u(),
            };
            let u = i % 8 >= 4;
            let p = Plan::new(if u { Kind::U } else { Kind::T }, n, Map::Id, Fac::default(), false).unwrap();
            let x = fl(y);
            if let Got::Done(v) = p.cheb_fast(to_sd(&x)) {
                let b = p.cheb_ball(&x, 400);
                let err = b.sub(&addx(&fl(v.v.hi), &fl(v.v.lo)).mul_2exp(v.e), 200).div(&b, 60).unwrap();
                worst = worst.max(err.to_f64_approx().abs() * pow2(62));
            }
        }
        println!("Chebyshev: {worst:.3}");
        assert!(worst < 0.1);
    }
}
