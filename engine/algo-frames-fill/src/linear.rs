//! Linear interpolation: f64 results rounded once, i64 results with a chosen rounding.

use crate::exact::{line, Num, Side, Weights};
use crate::walk::{filled, validate, walk, Place, Poll, Sink};
use crate::{FillError, Filled, Groups, Index, Round, Rules, State, Values};

trait Value: Copy {
    fn double(self) -> f64;
    /// for a finite value
    fn num(self) -> Num;
}

impl Value for f64 {
    #[inline]
    fn double(self) -> f64 {
        self
    }
    #[inline]
    fn num(self) -> Num {
        Num::of(self)
    }
}

impl Value for i64 {
    #[inline]
    fn double(self) -> f64 {
        self as f64
    }
    #[inline]
    fn num(self) -> Num {
        Num::new(self < 0, self.unsigned_abs(), 0)
    }
}

/// May y0 + y1 be halved with only one rounding? (SPEC.md, section 7, 4)
#[inline]
fn plain(y: f64) -> bool {
    let y = y.abs();
    y == 0.0 || (1.1830521861667747e-271..=4.49423283715579e307).contains(&y) // 2^-900 to 2^1022
}

/// NaN where the formula has no value.
#[inline]
fn between<T: Value>(v0: T, v1: T, w: Weights) -> f64 {
    let (y0, y1) = (v0.double(), v1.double());
    if let Weights::Float { x0, x1, .. } = w {
        match (x0.is_finite(), x1.is_finite()) {
            (true, true) => {}
            (true, false) => return y0,
            (false, true) => return y1,
            (false, false) => return f64::NAN,
        }
    }
    if !y0.is_finite() || !y1.is_finite() {
        return y0 + y1; // one infinity, two equal ones, or NaN
    }
    if y0.to_bits() == y1.to_bits() {
        return y0;
    }
    line(v0.num(), v1.num(), w, Side::Between)
}

struct Doubles<'a, T> {
    v: &'a [T],
    exact_double: bool,
    out: Vec<f64>,
    state: Vec<State>,
}

impl<T: Value> Sink for Doubles<'_, T> {
    #[inline]
    fn put(&mut self, row: usize, place: Place) {
        let v = self.v;
        let y = match place {
            Place::At(r) => v[r].double(),
            Place::Between { lo, hi, w } => {
                let (y0, y1) = (v[lo].double(), v[hi].double());
                match w {
                    Weights::Int { a, b } if a == b && self.exact_double && plain(y0) && plain(y1) => (y0 + y1) * 0.5,
                    _ => between(v[lo], v[hi], w),
                }
            }
            Place::Line { lo, hi, w, side } => {
                let (y0, y1) = (v[lo].double(), v[hi].double());
                let index = match w {
                    Weights::Int { .. } => true,
                    Weights::Float { x0, x, x1 } => x0.is_finite() && x.is_finite() && x1.is_finite(),
                };
                if !(index && y0.is_finite() && y1.is_finite()) {
                    f64::NAN
                } else if self.exact_double && y0.to_bits() == y1.to_bits() {
                    y0
                } else {
                    line(v[lo].num(), v[hi].num(), w, side)
                }
            }
        };
        if !y.is_nan() {
            self.out[row] = y;
            self.state[row] = State::Filled;
        }
    }
}

fn doubles<T: Value, M: Fn(usize) -> bool>(
    v: &[T], exact_double: bool, missing: M, index: Index, groups: Option<Groups>, rules: &Rules, poll: &mut Poll,
) -> Result<Filled<f64>, FillError> {
    validate(v.len(), index, groups, rules, poll)?;
    let mut s = Doubles { v, exact_double, out: filled(v.len(), f64::NAN, poll)?, state: filled(v.len(), State::Missing, poll)? };
    for (r, ((o, st), y)) in s.out.iter_mut().zip(s.state.iter_mut()).zip(v).enumerate() {
        poll.tick()?;
        if !missing(r) && groups.is_none_or(|g| g.codes[r] >= 0) {
            (*o, *st) = (y.double(), State::Known);
        }
    }
    walk(v.len(), missing, index, groups, rules, &mut s, poll)?;
    Ok(Filled { values: s.out, state: s.state })
}

/// Linear interpolation, every filled value the double nearest the exact one. Without `missing`, NaN is missing.
pub fn fill_linear(
    values: Values, missing: Option<&[bool]>, index: Index, groups: Option<Groups>, rules: &Rules, cancel: &mut dyn FnMut() -> bool,
) -> Result<Filled<f64>, FillError> {
    let mut poll = Poll::new(cancel);
    let n = match values {
        Values::Float(v) => v.len(),
        Values::Int(v) => v.len(),
    };
    if missing.is_some_and(|m| m.len() != n) {
        return Err(FillError::Length);
    }
    match (values, missing) {
        (Values::Float(v), Some(m)) => doubles(v, true, |r| m[r], index, groups, rules, &mut poll),
        (Values::Float(v), None) => doubles(v, true, |r| v[r].is_nan(), index, groups, rules, &mut poll),
        (Values::Int(v), Some(m)) => doubles(v, false, |r| m[r], index, groups, rules, &mut poll),
        (Values::Int(v), None) => doubles(v, false, |_| false, index, groups, rules, &mut poll),
    }
}

struct Integers<'a> {
    v: &'a [i64],
    round: Round,
    out: Vec<i64>,
    state: Vec<State>,
}

/// base + (up ? 1 : -1) d w / c, for c > 0; None outside i64.
fn step(base: i64, up: bool, d: u64, w: u64, c: u64, round: Round) -> Option<i64> {
    let (p, c) = (u128::from(d) * u128::from(w), u128::from(c));
    let (q, r) = (p.checked_div(c)?, p.checked_rem(c)?);
    let q = i128::try_from(q).ok()?;
    let base = i128::from(base);
    // floor of the exact value, and what is left, in units of 1/c
    let (floor, rest) = if up {
        (base.checked_add(q)?, r)
    } else if r == 0 {
        (base.checked_sub(q)?, 0)
    } else {
        (base.checked_sub(q)?.checked_sub(1)?, c - r)
    };
    let more = match round {
        Round::Down => false,
        Round::TowardZero => floor < 0 && rest > 0,
        Round::NearestEven => 2 * rest > c || (2 * rest == c && floor & 1 == 1),
    };
    i64::try_from(floor + i128::from(more)).ok()
}

impl Sink for Integers<'_> {
    fn put(&mut self, row: usize, place: Place) {
        let v = self.v;
        let y = match place {
            Place::At(r) => Some(v[r]),
            Place::Between { lo, hi, w: Weights::Int { a, b } } => {
                let (y0, y1) = (v[lo], v[hi]);
                a.checked_add(b).and_then(|c| step(y0, y1 > y0, y1.abs_diff(y0), b, c, self.round))
            }
            Place::Line { lo, hi, w: Weights::Int { a, b }, side } => {
                let (y0, y1, c) = (v[lo], v[hi], a.abs_diff(b));
                match side {
                    Side::Below => step(y0, y1 < y0, y1.abs_diff(y0), b, c, self.round),
                    _ => step(y1, y1 > y0, y1.abs_diff(y0), a, c, self.round),
                }
            }
            _ => None,
        };
        if let Some(y) = y {
            self.out[row] = y;
            self.state[row] = State::Filled;
        }
    }
}

/// Linear interpolation of integers (timestamps) in exact arithmetic, on `Position` or an integer index.
#[allow(clippy::too_many_arguments)]
pub fn fill_linear_int(
    values: &[i64], missing: &[bool], index: Index, groups: Option<Groups>, rules: &Rules, round: Round, cancel: &mut dyn FnMut() -> bool,
) -> Result<Filled<i64>, FillError> {
    let mut poll = Poll::new(cancel);
    let n = values.len();
    if missing.len() != n {
        return Err(FillError::Length);
    }
    if matches!(index, Index::Float(_)) {
        return Err(FillError::FloatIndex);
    }
    validate(n, index, groups, rules, &mut poll)?;
    let mut s = Integers { v: values, round, out: filled(n, 0, &mut poll)?, state: filled(n, State::Missing, &mut poll)? };
    for (r, (o, st)) in s.out.iter_mut().zip(s.state.iter_mut()).enumerate() {
        poll.tick()?;
        if !missing[r] && groups.is_none_or(|g| g.codes[r] >= 0) {
            (*o, *st) = (values[r], State::Known);
        }
    }
    walk(n, |r| missing[r], index, groups, rules, &mut s, &mut poll)?;
    Ok(Filled { values: s.out, state: s.state })
}
