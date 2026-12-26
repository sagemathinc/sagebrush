// SPDX-License-Identifier: MIT OR Apache-2.0
//! Prolate and oblate spheroidal wave functions of integer m, n and real c: characteristic values, angular functions
//! of the first kind, radial functions of the first and second kind, with first derivatives. Every value is computed as
//! an interval that is proved to contain it and is returned only when the interval rounds to one double. SPEC.md has
//! the definitions, the proofs and the limits.
//!
//! `Spheroidal::value` asks the caller in every long loop whether to stop. `need` says how much memory a value takes.

mod coef;
mod eval;
mod memory;
mod num;
mod round;
mod tables;

use coef::Mode;
use eval::Eval;
pub use memory::need;
use num::{Big, Fix, Num};
use round::settle;
use sagebrush_ball::Ball;

/// Largest n (and m): every product of two degrees must fit into 63 bits. Memory ends long before.
pub const N_MAX: i64 = 1 << 28;
/// Largest |c|, for the same reason.
pub const C_MAX: f64 = N_MAX as f64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Not 0 <= m <= n.
    Modes,
    /// n above `N_MAX` or |c| above `C_MAX`.
    TooLarge,
    /// x outside the function's interval, c < 0 for a radial function, or a NaN c in `Spheroidal::new`.
    Domain,
    /// The characteristic value handed in is not the one of (m, n, c).
    NotCharacteristic,
    /// The levels of precision that `Spheroidal::set_levels` allows aren't enough.
    NoConvergence,
    /// The caller asked to stop.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::Modes => "modes must satisfy 0 <= m <= n",
            Error::TooLarge => "n or c is too large",
            Error::Domain => "argument outside the domain",
            Error::NotCharacteristic => "not the characteristic value of this mode",
            Error::NoConvergence => "precision limit reached",
            Error::Cancelled => "stopped",
        })
    }
}
impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Prolate,
    Oblate,
}

/// A value and its derivative with respect to x.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value {
    pub value: f64,
    pub derivative: f64,
}

/// Which function `Spheroidal::value` gives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum What {
    /// The characteristic value (x is not used; the derivative is 0).
    Characteristic,
    Angular,
    Radial1,
    Radial2,
}

/// The caller's question whether to stop, asked about once a millisecond at most and never less than every 128 rows.
pub(crate) struct Poll<'a> {
    stop: &'a mut dyn FnMut() -> bool,
    left: i64,
}

impl<'a> Poll<'a> {
    /// Work between two questions, in rows of three words.
    const EVERY: i64 = 128;

    pub(crate) fn new(stop: &'a mut dyn FnMut() -> bool) -> Self {
        Poll { stop, left: 0 }
    }
    /// A row of a recurrence at p bits is done.
    #[inline]
    pub(crate) fn tick(&mut self, p: u64) -> Result<(), Error> {
        self.ticks(p / 192)
    }
    pub(crate) fn ticks(&mut self, rows: u64) -> Result<(), Error> {
        self.left -= rows as i64;
        if self.left < 0 {
            self.left = Self::EVERY;
            if (self.stop)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

const NAN: Value = Value { value: f64::NAN, derivative: f64::NAN };

/// What is asked of a level of precision.
#[derive(Clone, Copy)]
enum Ask {
    Cv,
    Angular(f64),
    AngularAtOne,
    /// m = 2: S'(1) = -2 phi(1). (Doubled here and not after rounding: twice a rounded subnormal number is not the nearest.)
    AngularSlopeAtOne,
    First(f64),
    /// m = 2, prolate: R1'(1) = 2 lim R1 x^2/(x^2-1).
    FirstSlopeAtOne,
    FirstAtZero,
    Second(f64),
}

fn answer<T: Num>(e: &mut Eval<T>, a: Ask, poll: &mut Poll) -> Result<(Ball, Ball), Error> {
    let zero = Ball::zero;
    let pair = |(s, d): (T, T)| (s.to_ball(), d.to_ball());
    Ok(match a {
        Ask::Cv => (e.co.mu.to_ball(), zero()),
        Ask::Angular(x) => pair(e.angular(x, poll)?),
        Ask::AngularAtOne => pair(e.angular_core(1.0, poll)?),
        Ask::AngularSlopeAtOne => (e.angular_core(1.0, poll)?.0.shl(1).neg().to_ball(), zero()),
        Ask::First(x) => pair(e.first(x, poll)?),
        Ask::FirstSlopeAtOne => (e.first_at_one(poll)?.shl(1).to_ball(), zero()),
        Ask::FirstAtZero => (e.first_at_zero(poll)?.to_ball(), zero()),
        Ask::Second(x) => pair(e.second(x, poll)?),
    })
}

/// Levels of working precision with words of 64 bits on the stack; above them the engine's balls, from 6144 bits on,
/// twice as many at each further level.
pub(crate) const WORDS: [u64; 5] = [3, 6, 12, 24, 48];
/// The bits of level i.
pub(crate) fn bits(i: usize) -> u64 {
    WORDS.get(i).map_or_else(|| 6144 << (i - WORDS.len()).min(40), |w| 64 * w)
}
/// The bits kept in what is cut off at level i.
pub(crate) fn tail(i: usize) -> i64 {
    [100, 340, 720, 1470, 3000].get(i).copied().unwrap_or_else(|| 6000 << (i - WORDS.len()).min(40))
}

#[derive(Default)]
struct Levels {
    a: Option<Box<Eval<Fix<3>>>>,
    b: Option<Box<Eval<Fix<6>>>>,
    c: Option<Box<Eval<Fix<12>>>>,
    d: Option<Box<Eval<Fix<24>>>>,
    e: Option<Box<Eval<Fix<48>>>>,
    big: Vec<Option<Box<Eval<Big>>>>,
}

/// One mode with everything that doesn't depend on x kept between calls: use it for many x.
pub struct Spheroidal {
    md: Mode,
    levels: Levels,
    /// The best characteristic value so far, to start the next level.
    best: Option<Ball>,
    /// The level that was enough last time, for each function.
    enough: [usize; 4],
    /// How many levels may be used.
    allowed: usize,
}

impl Spheroidal {
    /// Errors: `Modes`, `TooLarge`, and `Domain` for a NaN c (the plain functions return NaN for it).
    pub fn new(kind: Kind, m: i64, n: i64, c: f64) -> Result<Spheroidal, Error> {
        if m < 0 || n < m {
            return Err(Error::Modes);
        }
        if n > N_MAX || c.abs() > C_MAX {
            return Err(Error::TooLarge);
        }
        if c.is_nan() {
            return Err(Error::Domain);
        }
        Ok(Spheroidal { md: Mode { oblate: kind == Kind::Oblate, m, n, c }, levels: Levels::default(), best: None, enough: [0; 4], allowed: usize::MAX })
    }

    /// Use only the first `levels` levels of precision (each holds its own lists): `NoConvergence` if a value needs more.
    pub fn set_levels(&mut self, levels: usize) {
        self.allowed = levels;
    }

    fn level(&mut self, i: usize, a: Ask, poll: &mut Poll) -> Result<(Ball, Ball), Error> {
        fn run<T: Num>(s: &mut Option<Box<Eval<T>>>, best: &mut Option<Ball>, md: Mode, i: usize, a: Ask, poll: &mut Poll) -> Result<(Ball, Ball), Error> {
            let e = match s {
                Some(e) => e,
                None => {
                    let e = Eval::new(md, bits(i), tail(i) as f64, best.as_ref().map(|b| T::from_ball(b, bits(i))), poll)?;
                    let mu = e.co.mu.to_ball();
                    if mu.is_finite() {
                        *best = Some(mu);
                    }
                    s.insert(Box::new(e))
                }
            };
            answer(e, a, poll)
        }
        let (l, b, md) = (&mut self.levels, &mut self.best, self.md);
        match i {
            0 => run(&mut l.a, b, md, i, a, poll),
            1 => run(&mut l.b, b, md, i, a, poll),
            2 => run(&mut l.c, b, md, i, a, poll),
            3 => run(&mut l.d, b, md, i, a, poll),
            4 => run(&mut l.e, b, md, i, a, poll),
            _ => {
                let j = i - WORDS.len();
                if l.big.len() <= j {
                    l.big.resize_with(j + 1, || None);
                }
                run(&mut l.big[j], b, md, i, a, poll)
            }
        }
    }

    fn solve(&mut self, slot: usize, a: Ask, poll: &mut Poll) -> Result<(f64, f64), Error> {
        let mut i = self.enough[slot];
        while i < self.allowed {
            let (v, d) = self.level(i, a, poll)?;
            // a value that lost TAIL - accuracy bits needs a level with 64 more than those
            let need = |got: i64| tail(i) + 64 - got;
            if let (Some(x), Some(y)) = (settle(&v), settle(&d)) {
                // the next x starts at the lowest level that would have done here
                let got = [&v, &d].into_iter().filter(|b| b.is_finite()).map(|b| b.rel_accuracy_bits()).min().unwrap_or(0);
                self.enough[slot] = (0..i).find(|&j| tail(j) >= need(got.clamp(-10000, tail(i)))).unwrap_or(i);
                return Ok((x, y));
            }
            let got = [&v, &d].into_iter().filter(|b| settle(b).is_none() && b.is_finite()).map(|b| b.rel_accuracy_bits()).min();
            let need = need(got.unwrap_or(tail(i)).clamp(-10000, 64));
            i += 1;
            while i < WORDS.len() && tail(i) < need {
                i += 1;
            }
        }
        Err(Error::NoConvergence)
    }

    /// The function `what` at x. `stop` is asked in every long loop; after `Cancelled` the mode can be used again.
    pub fn value(&mut self, what: What, x: f64, stop: &mut dyn FnMut() -> bool) -> Result<Value, Error> {
        let poll = &mut Poll::new(stop);
        match what {
            What::Characteristic => Ok(Value { value: self.solve(0, Ask::Cv, poll)?.0, derivative: 0.0 }),
            What::Angular => self.angular_at(x, poll),
            What::Radial1 => self.first_at(x, poll),
            What::Radial2 => self.second_at(x, poll),
        }
    }

    /// The characteristic value lambda_mn(c) (prolate) or lambda_mn(-ic) (oblate).
    pub fn characteristic_value(&mut self) -> Result<f64, Error> {
        Ok(self.value(What::Characteristic, 0.0, &mut || false)?.value)
    }

    /// Angular function of the first kind in Flammer's normalisation, |x| <= 1.
    pub fn angular(&mut self, x: f64) -> Result<Value, Error> {
        self.value(What::Angular, x, &mut || false)
    }

    fn angular_at(&mut self, x: f64, poll: &mut Poll) -> Result<Value, Error> {
        if x.is_nan() {
            return Ok(NAN);
        }
        let a = x.abs();
        if a > 1.0 {
            return Err(Error::Domain);
        }
        let odd = self.md.odd() == 1;
        let (mut value, mut derivative) = if a < 1.0 {
            self.solve(1, Ask::Angular(a), poll)?
        } else {
            // (1-x^2)^(m/2) phi at x = 1; phi(1) > 0 (SPEC.md)
            match self.md.m {
                0 => self.solve(1, Ask::AngularAtOne, poll)?,
                1 => (0.0, f64::NEG_INFINITY),
                2 => (0.0, self.solve(1, Ask::AngularSlopeAtOne, poll)?.0),
                _ => (0.0, 0.0),
            }
        };
        if x < 0.0 {
            if odd { value = -value } else { derivative = -derivative }
        }
        Ok(Value { value: value + 0.0, derivative: derivative + 0.0 })
    }

    /// Checks of c and x that both radial functions share; Some = the answer is known.
    fn radial(&self, x: f64, at_c0: Value) -> Result<Option<Value>, Error> {
        if x.is_nan() {
            return Ok(Some(NAN));
        }
        if self.md.c < 0.0 {
            return Err(Error::Domain);
        }
        if x < if self.md.oblate { 0.0 } else { 1.0 } {
            return Err(Error::Domain);
        }
        if self.md.c == 0.0 {
            return Ok(Some(if x.is_infinite() { NAN } else { at_c0 }));
        }
        Ok(x.is_infinite().then_some(Value { value: 0.0, derivative: 0.0 }))
    }

    /// Radial function of the first kind; x >= 1 (prolate), x >= 0 (oblate, the function of argument ix).
    pub fn radial1(&mut self, x: f64) -> Result<Value, Error> {
        self.value(What::Radial1, x, &mut || false)
    }

    fn first_at(&mut self, x: f64, poll: &mut Poll) -> Result<Value, Error> {
        // c = 0: the limits for c -> 0+; the slope of (x^2-1)^(1/2) at x = 1 is infinite for every c > 0
        let steep = x == 1.0 && !self.md.oblate && self.md.m == 1;
        let limit = Value { value: if self.md.n == 0 { 1.0 } else { 0.0 }, derivative: if steep { f64::INFINITY } else { 0.0 } };
        if let Some(v) = self.radial(x, limit)? {
            return Ok(v);
        }
        let (value, derivative) = if x == 0.0 {
            let v = self.solve(2, Ask::FirstAtZero, poll)?.0;
            if self.md.odd() == 1 { (0.0, v) } else { (v, 0.0) }
        } else if x == 1.0 && !self.md.oblate && self.md.m > 0 {
            // ((x^2-1)/x^2)^(m/2) times a positive limit
            match self.md.m {
                1 => (0.0, f64::INFINITY),
                2 => (0.0, self.solve(2, Ask::FirstSlopeAtOne, poll)?.0),
                _ => (0.0, 0.0),
            }
        } else {
            self.solve(2, Ask::First(x), poll)?
        };
        Ok(Value { value, derivative })
    }

    /// Radial function of the second kind; x >= 1 (prolate; infinite at 1), x >= 0 (oblate).
    pub fn radial2(&mut self, x: f64) -> Result<Value, Error> {
        self.value(What::Radial2, x, &mut || false)
    }

    fn second_at(&mut self, x: f64, poll: &mut Poll) -> Result<Value, Error> {
        let ends = Value { value: f64::NEG_INFINITY, derivative: f64::INFINITY };
        if let Some(v) = self.radial(x, ends)? {
            return Ok(v);
        }
        if x == 1.0 && !self.md.oblate {
            return Ok(ends);
        }
        let (value, derivative) = self.solve(3, Ask::Second(x), poll)?;
        Ok(Value { value, derivative })
    }

    /// `NotCharacteristic` unless cv is this mode's characteristic value to within 10^-6 (1 + n(n+1) + c^2).
    pub fn accepts(&mut self, cv: f64, stop: &mut dyn FnMut() -> bool) -> Result<(), Error> {
        let v = self.value(What::Characteristic, 0.0, stop)?.value;
        let md = &self.md;
        if (cv - v).abs() <= 1e-6 * (1.0 + (md.n * (md.n + 1)) as f64 + md.c * md.c) { Ok(()) } else { Err(Error::NotCharacteristic) }
    }
}

macro_rules! family {
    ($kind:expr, $cv:ident, $seq:ident, $ang:ident, $ang_cv:ident, $r1:ident, $r1_cv:ident, $r2:ident, $r2_cv:ident) => {
        /// Characteristic value; NaN for a NaN c.
        pub fn $cv(m: i64, n: i64, c: f64) -> Result<f64, Error> {
            match open($kind, m, n, c)? {
                Some(mut s) => s.characteristic_value(),
                None => Ok(f64::NAN),
            }
        }
        /// The characteristic values for n' = m, ..., n.
        pub fn $seq(m: i64, n: i64, c: f64) -> Result<Vec<f64>, Error> {
            open($kind, m, n, c)?;
            (m..=n).map(|n| $cv(m, n, c)).collect()
        }
        /// Angular function of the first kind and its derivative.
        pub fn $ang(m: i64, n: i64, c: f64, x: f64) -> Result<Value, Error> {
            open($kind, m, n, c)?.map_or(Ok(NAN), |mut s| s.angular(x))
        }
        /// The same for a characteristic value computed before, which is checked.
        pub fn $ang_cv(m: i64, n: i64, c: f64, cv: f64, x: f64) -> Result<Value, Error> {
            let Some(mut s) = given($kind, m, n, c, cv, x)? else { return Ok(NAN) };
            s.angular(x)
        }
        /// Radial function of the first kind and its derivative.
        pub fn $r1(m: i64, n: i64, c: f64, x: f64) -> Result<Value, Error> {
            open($kind, m, n, c)?.map_or(Ok(NAN), |mut s| s.radial1(x))
        }
        /// The same for a characteristic value computed before, which is checked.
        pub fn $r1_cv(m: i64, n: i64, c: f64, cv: f64, x: f64) -> Result<Value, Error> {
            let Some(mut s) = given($kind, m, n, c, cv, x)? else { return Ok(NAN) };
            s.radial1(x)
        }
        /// Radial function of the second kind and its derivative.
        pub fn $r2(m: i64, n: i64, c: f64, x: f64) -> Result<Value, Error> {
            open($kind, m, n, c)?.map_or(Ok(NAN), |mut s| s.radial2(x))
        }
        /// The same for a characteristic value computed before, which is checked.
        pub fn $r2_cv(m: i64, n: i64, c: f64, cv: f64, x: f64) -> Result<Value, Error> {
            let Some(mut s) = given($kind, m, n, c, cv, x)? else { return Ok(NAN) };
            s.radial2(x)
        }
    };
}

/// None for a NaN c with good modes.
fn open(kind: Kind, m: i64, n: i64, c: f64) -> Result<Option<Spheroidal>, Error> {
    if c.is_nan() {
        return Spheroidal::new(kind, m, n, 0.0).map(|_| None);
    }
    Spheroidal::new(kind, m, n, c).map(Some)
}

/// The same for the functions that are handed a characteristic value: None for any NaN, an error for a wrong cv.
fn given(kind: Kind, m: i64, n: i64, c: f64, cv: f64, x: f64) -> Result<Option<Spheroidal>, Error> {
    let s = open(kind, m, n, c)?;
    if cv.is_nan() || x.is_nan() {
        return Ok(None);
    }
    s.map(|mut s| s.accepts(cv, &mut || false).map(|_| s)).transpose()
}

family!(Kind::Prolate, pro_cv, pro_cv_seq, pro_ang1, pro_ang1_cv, pro_rad1, pro_rad1_cv, pro_rad2, pro_rad2_cv);
family!(Kind::Oblate, obl_cv, obl_cv_seq, obl_ang1, obl_ang1_cv, obl_rad1, obl_rad1_cv, obl_rad2, obl_rad2_cv);
