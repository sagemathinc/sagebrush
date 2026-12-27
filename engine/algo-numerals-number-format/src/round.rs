//! Rounding one double to decimals or significant digits.
use crate::{Basis, Dec, Error, Mode, MAX_PLACES};

/// How to round, and whether a rounded negative zero keeps its sign in the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Rounding {
    pub mode: Mode,
    pub basis: Basis,
    pub negative_zero: bool,
}

impl Rounding {
    /// The mode on the exact value, no negative zero.
    pub fn exact(mode: Mode) -> Rounding {
        Rounding { mode, basis: Basis::Exact, negative_zero: false }
    }

    /// The mode on the shortest decimal, no negative zero.
    pub fn as_printed(mode: Mode) -> Rounding {
        Rounding { mode, basis: Basis::AsPrinted, negative_zero: false }
    }
}

/// A rounded number.
#[derive(Debug, Clone, PartialEq)]
pub struct Rounded {
    /// Positional notation.
    pub text: String,
    /// The nearest double.
    pub value: f64,
    /// Nothing nonzero was cut off.
    pub exact: bool,
}

/// Decimals that show s significant digits of v (which has at most s), at least 0; a zero counts as one digit.
pub(crate) fn places_for(v: &Dec, s: usize) -> usize {
    (s as i32 - 1 - v.exponent()).max(0) as usize
}

pub(crate) fn check_digits(s: usize) -> Result<(), Error> {
    if (1..=MAX_PLACES).contains(&s) { Ok(()) } else { Err(Error::BadDigits) }
}

pub(crate) fn check_places(d: usize) -> Result<(), Error> {
    if d <= MAX_PLACES { Ok(()) } else { Err(Error::BadDigits) }
}

/// x to d decimals, |d| <= MAX_PLACES.
pub fn round_decimals(x: f64, d: i32, r: Rounding) -> Result<Rounded, Error> {
    if d.unsigned_abs() as usize > MAX_PLACES {
        return Err(Error::BadDigits);
    }
    let full = Dec::from_f64(x, r.basis)?;
    let v = full.round_places(d, r.mode);
    Ok(Rounded { text: v.to_fixed(d.max(0) as usize, r.negative_zero)?, value: v.to_f64(), exact: v == full })
}

/// x to s significant digits, 1 <= s <= MAX_PLACES.
pub fn round_significant(x: f64, s: usize, r: Rounding) -> Result<Rounded, Error> {
    check_digits(s)?;
    let full = Dec::from_f64(x, r.basis)?;
    let v = full.round_significant(s, r.mode);
    Ok(Rounded { text: v.to_fixed(places_for(&v, s), r.negative_zero)?, value: v.to_f64(), exact: v == full })
}
