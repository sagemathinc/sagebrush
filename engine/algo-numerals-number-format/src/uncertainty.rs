//! A value with its standard uncertainty; p-values.
use crate::round::{check_digits, check_places};
use crate::{Basis, Dec, Error, Mode, Rounding, Style, MAX_PLACES};
use std::cmp::Ordering;

/// Digits kept of the uncertainty.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorDigits {
    /// Review of Particle Physics 2022, introduction, section 5.3 (the rule of 354 and 949).
    Pdg,
    /// So many significant digits, 1..=MAX_PLACES.
    Fixed(usize),
}

/// How the uncertainty is written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorForm {
    /// 0.83(12): in units of the last place.
    Parenthesis,
    /// 0.83(0.12).
    ParenthesisFull,
    /// 0.83 ± 0.12.
    PlusMinus,
}

/// A common power of ten.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exponent {
    Never,
    /// If the larger exponent is below -4 or at least 6, or digits left of the units are not significant.
    Auto,
    /// Always this one, within +-MAX_PLACES.
    Fixed(i32),
}

/// The parameters of an uncertainty.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UncertaintyOptions {
    pub digits: ErrorDigits,
    pub form: ErrorForm,
    pub exponent: Exponent,
    /// For the value.
    pub rounding: Rounding,
    /// For the uncertainty.
    pub error_mode: Mode,
    /// Between value and uncertainty in the plus-minus form.
    pub plus_minus: String,
    /// Before the exponent.
    pub exponent_mark: String,
    pub style: Style,
}

impl Default for UncertaintyOptions {
    fn default() -> Self {
        UncertaintyOptions {
            digits: ErrorDigits::Pdg,
            form: ErrorForm::Parenthesis,
            exponent: Exponent::Never,
            rounding: Rounding::as_printed(Mode::HalfEven),
            error_mode: Mode::HalfEven,
            plus_minus: " ± ".into(),
            exponent_mark: "e".into(),
            style: Style::plain(),
        }
    }
}

/// A rounded value with its uncertainty.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Uncertain {
    /// The value without the exponent.
    pub value: String,
    /// The (upper) uncertainty in full, without the exponent.
    pub error: String,
    /// The lower uncertainty if it is given separately.
    pub error_minus: Option<String>,
    /// The common exponent, 0 if none is written.
    pub exponent: i32,
    /// Everything together.
    pub text: String,
}

fn uncertainty(u: f64, basis: Basis) -> Result<Dec, Error> {
    if !(u.is_finite() && u > 0.0) {
        return Err(Error::BadUncertainty);
    }
    Dec::from_f64(u, basis)
}

/// The rounded uncertainty and its last place 10^-d.
fn round_error(u: &Dec, digits: ErrorDigits, mode: Mode) -> (Dec, i32) {
    let keep = match digits {
        ErrorDigits::Fixed(n) => n as i32,
        ErrorDigits::Pdg => {
            let lead = (0..3).fold(0u32, |t, i| 10 * t + u.digits().get(i).copied().unwrap_or(0) as u32);
            match lead {
                0..=354 => 2,
                355..=949 => 1,
                _ => {
                    let up = Dec::power_of_ten(u.exponent() + 1);
                    let d = 1 - up.exponent();
                    return (up, d);
                }
            }
        }
    };
    let v = u.round_significant(keep as usize, mode);
    let d = keep - 1 - v.exponent();
    (v, d)
}

fn assemble(value: &Dec, plus: &Dec, minus: Option<&Dec>, d: i32, o: &UncertaintyOptions) -> Result<Uncertain, Error> {
    let v = value.round_places(d, o.rounding.mode);
    let widest = minus.map_or(plus.exponent(), |m| plus.exponent().max(m.exponent()));
    let top = if v.is_zero() { widest } else { widest.max(v.exponent()) };
    let k = match o.exponent {
        Exponent::Never => 0,
        Exponent::Fixed(k) if k.unsigned_abs() as usize <= MAX_PLACES => k,
        Exponent::Fixed(_) => return Err(Error::BadDigits),
        Exponent::Auto if top < -4 || top >= 6 || d < 0 => top,
        Exponent::Auto => 0,
    };
    let places = (d + k).max(0) as usize;
    let show = |x: &Dec| x.shift(-k).to_fixed(places, o.rounding.negative_zero);
    let full = |x: &Dec| o.style.apply(&show(x)?);
    let in_units = |x: &Dec| o.style.apply(&x.shift(places as i32 - k).to_fixed(0, false)?);
    let (value, error) = (full(&v)?, full(plus)?);
    let error_minus = minus.map(full).transpose()?;
    let sign = &o.style.minus;
    let mut text = match (o.form, minus, &error_minus) {
        (ErrorForm::Parenthesis, Some(m), _) => format!("{value}(+{}{sign}{})", in_units(plus)?, in_units(m)?),
        (ErrorForm::Parenthesis, None, _) => format!("{value}({})", in_units(plus)?),
        (ErrorForm::ParenthesisFull, _, Some(m)) => format!("{value}(+{error}{sign}{m})"),
        (ErrorForm::ParenthesisFull, _, None) => format!("{value}({error})"),
        (ErrorForm::PlusMinus, _, Some(m)) => format!("{value} +{error} {sign}{m}"),
        (ErrorForm::PlusMinus, _, None) => format!("{value}{}{error}", o.plus_minus),
    };
    if k != 0 {
        if o.form == ErrorForm::PlusMinus {
            text = format!("({text})");
        }
        let sign = if k < 0 { sign.as_str() } else { "" };
        text = format!("{text}{}{sign}{}", o.exponent_mark, k.unsigned_abs());
    }
    Ok(Uncertain { value, error, error_minus, exponent: k, text })
}

fn check(o: &UncertaintyOptions) -> Result<(), Error> {
    if let ErrorDigits::Fixed(n) = o.digits {
        check_digits(n)?;
    }
    o.style.check()
}

/// A value and its uncertainty, both ending in the same place.
pub fn format_uncertainty(value: f64, error: f64, o: &UncertaintyOptions) -> Result<Uncertain, Error> {
    check(o)?;
    let v = Dec::from_f64(value, o.rounding.basis)?;
    let (u, d) = round_error(&uncertainty(error, o.rounding.basis)?, o.digits, o.error_mode);
    assemble(&v, &u, None, d, o)
}

/// A value with an upper and a lower uncertainty (both positive).
pub fn format_uncertainty_asymmetric(
    value: f64,
    plus: f64,
    minus: f64,
    o: &UncertaintyOptions,
) -> Result<Uncertain, Error> {
    check(o)?;
    let v = Dec::from_f64(value, o.rounding.basis)?;
    let (p, m) = (uncertainty(plus, o.rounding.basis)?, uncertainty(minus, o.rounding.basis)?);
    if o.digits == ErrorDigits::Pdg {
        // |p - m| < (p + m)/20: the average replaces both.
        let sum = p.combine_abs(&m, false);
        if p.combine_abs(&m, true).times(20).cmp_abs(&sum) == Ordering::Less {
            let (u, d) = round_error(&sum.times(5).shift(-1), o.digits, o.error_mode);
            return assemble(&v, &u, None, d, o);
        }
    }
    let p_narrow = p.cmp_abs(&m) != Ordering::Greater;
    let (narrow, d) = round_error(if p_narrow { &p } else { &m }, o.digits, o.error_mode);
    let wide = if p_narrow { &m } else { &p }.round_places(d, o.error_mode);
    if p_narrow {
        assemble(&v, &narrow, Some(&wide), d, o)
    } else {
        assemble(&v, &wide, Some(&narrow), d, o)
    }
}

/// The parameters of a p-value.
#[derive(Debug, Clone, PartialEq)]
pub struct PValueOptions {
    /// Decimals, 0..=MAX_PLACES.
    pub places: usize,
    /// Smaller p-values are shown as "< limit"; at least 10^-places.
    pub limit: f64,
    /// Show "> 0.999" for p < 1 that would round to 1.
    pub near_one: bool,
    /// 0.032 or .032.
    pub leading_zero: bool,
    pub rounding: Rounding,
    pub style: Style,
}

impl Default for PValueOptions {
    fn default() -> Self {
        PValueOptions {
            places: 3,
            limit: 0.001,
            near_one: true,
            leading_zero: true,
            rounding: Rounding::as_printed(Mode::HalfEven),
            style: Style::plain(),
        }
    }
}

/// "0.032", "< 0.001", "> 0.999".
pub fn format_p_value(p: f64, o: &PValueOptions) -> Result<String, Error> {
    check_places(o.places)?;
    if !(0.0..=1.0).contains(&p) || !(o.limit > 0.0 && o.limit <= 1.0) {
        return Err(Error::BadProbability);
    }
    let places = o.places as i32;
    let unit = Dec::power_of_ten(-places);
    let limit = Dec::from_f64(o.limit, o.rounding.basis)?;
    if limit.cmp_abs(&unit) == Ordering::Less {
        return Err(Error::BadProbability);
    }
    let show = |v: &Dec, places: usize| -> Result<String, Error> {
        let t = v.to_fixed(places, false)?;
        let t = if o.leading_zero || !t.starts_with("0.") { &t } else { &t[1..] };
        // (the style wants an integer part)
        if t.starts_with('.') { Ok(o.style.apply(&format!("0{t}"))?.split_off(1)) } else { o.style.apply(t) }
    };
    let full = Dec::from_f64(p, o.rounding.basis)?;
    if full.cmp_abs(&limit) == Ordering::Less {
        // (The shortest decimal reads back as the limit, so every double below the limit is below that decimal too.)
        let limit = Dec::from_f64(o.limit, Basis::AsPrinted)?;
        return Ok(format!("< {}", show(&limit, limit.places() as usize)?));
    }
    let one = Dec::power_of_ten(0);
    let v = full.round_places(places, o.rounding.mode);
    if o.near_one && v.cmp_abs(&one) == Ordering::Equal && full.cmp_abs(&one) == Ordering::Less {
        return Ok(format!("> {}", show(&one.combine_abs(&unit, true), o.places)?));
    }
    show(&v, o.places)
}
