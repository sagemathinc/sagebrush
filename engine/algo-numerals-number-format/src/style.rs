//! Decimal mark, grouping, percent, currency, ordinals.
use crate::round::check_places;
use crate::{Dec, Error, Rounding};

/// The marks of a locale; the caller supplies them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Style {
    pub decimal_mark: String,
    /// Empty: no grouping.
    pub group_separator: String,
    /// Digits in the group next to the decimal mark.
    pub first_group: usize,
    /// Digits in the other groups (2 in Indian grouping).
    pub next_groups: usize,
    /// Integer parts with fewer digits are not grouped.
    pub min_grouped_digits: usize,
    /// Between groups of three decimals; empty: none.
    pub fraction_separator: String,
    pub minus: String,
}

impl Style {
    /// A point, no grouping, a hyphen as minus.
    pub fn plain() -> Style {
        Style {
            decimal_mark: ".".into(),
            group_separator: String::new(),
            first_group: 3,
            next_groups: 3,
            min_grouped_digits: 0,
            fraction_separator: String::new(),
            minus: "-".into(),
        }
    }

    /// Groups of three.
    pub fn grouped(separator: &str, decimal_mark: &str) -> Style {
        Style { decimal_mark: decimal_mark.into(), group_separator: separator.into(), ..Style::plain() }
    }

    /// Indian grouping: 12,34,567.
    pub fn indian(separator: &str, decimal_mark: &str) -> Style {
        Style { next_groups: 2, ..Style::grouped(separator, decimal_mark) }
    }

    /// SI Brochure 5.4.4: groups of three on both sides of the mark, not for four digits.
    pub fn si(separator: &str, decimal_mark: &str) -> Style {
        Style { min_grouped_digits: 5, fraction_separator: separator.into(), ..Style::grouped(separator, decimal_mark) }
    }

    pub(crate) fn check(&self) -> Result<(), Error> {
        let clean = |s: &str| {
            s.len() <= 8 && !s.chars().any(|c| c.is_alphanumeric() || matches!(c, '(' | ')' | '%' | '/' | '+'))
        };
        let apart = |a: &str, b: &str| b.is_empty() || !(a.contains(b) || b.contains(a));
        let marks = [&self.decimal_mark, &self.group_separator, &self.fraction_separator, &self.minus];
        let ok = marks.iter().all(|s| clean(s))
            && !self.decimal_mark.is_empty()
            && !self.minus.is_empty()
            && !self.minus.starts_with(char::is_whitespace) // (reading trims the text: a blank would be lost)
            && apart(&self.decimal_mark, &self.group_separator)
            && apart(&self.decimal_mark, &self.fraction_separator)
            && apart(&self.decimal_mark, &self.minus)
            && self.group_separator != self.minus
            && self.fraction_separator != self.minus
            && self.first_group > 0
            && self.next_groups > 0;
        if ok { Ok(()) } else { Err(Error::BadStyle) }
    }

    /// Whether a separator stands before the digit that has `after` integer digits from it to the mark.
    pub(crate) fn breaks_at(&self, after: usize) -> bool {
        after >= self.first_group && (after - self.first_group) % self.next_groups == 0
    }

    /// Restyles a plain numeral: -?digits(.digits)?(e[+-]?digits)?
    pub fn apply(&self, plain: &str) -> Result<String, Error> {
        self.check()?;
        let (neg, body) = match plain.strip_prefix('-') {
            Some(rest) => (true, rest),
            None => (false, plain),
        };
        let (mant, exp) = match body.find(['e', 'E']) {
            Some(i) => (&body[..i], Some(&body[i + 1..])),
            None => (body, None),
        };
        let (int, frac) = match mant.split_once('.') {
            Some((a, b)) => (a, Some(b)),
            None => (mant, None),
        };
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        let exp_ok = exp.is_none_or(|e| digits(e.strip_prefix(['+', '-']).unwrap_or(e)));
        if !digits(int) || !frac.is_none_or(digits) || !exp_ok {
            return Err(Error::BadNumeral);
        }
        let mut out = String::with_capacity(plain.len() + 16);
        if neg {
            out.push_str(&self.minus);
        }
        let group = !self.group_separator.is_empty() && int.len() >= self.min_grouped_digits;
        for (i, c) in int.chars().enumerate() {
            if i > 0 && group && self.breaks_at(int.len() - i) {
                out.push_str(&self.group_separator);
            }
            out.push(c);
        }
        if let Some(f) = frac {
            out.push_str(&self.decimal_mark);
            let group = !self.fraction_separator.is_empty() && f.len() >= self.min_grouped_digits;
            for (i, c) in f.chars().enumerate() {
                if i > 0 && group && i % 3 == 0 {
                    out.push_str(&self.fraction_separator);
                }
                out.push(c);
            }
        }
        if let Some(e) = exp {
            out.push('e');
            match e.strip_prefix('-') {
                Some(rest) => {
                    out.push_str(&self.minus);
                    out.push_str(rest);
                }
                None => out.push_str(e),
            }
        }
        Ok(out)
    }
}

/// x to `places` decimals in a style.
pub fn format_number(x: f64, places: usize, r: Rounding, style: &Style) -> Result<String, Error> {
    check_places(places)?;
    let v = Dec::from_f64(x, r.basis)?.round_places(places as i32, r.mode);
    style.apply(&v.to_fixed(places, r.negative_zero)?)
}

/// 100x to `places` decimals, followed by `suffix` (such as "%" or a blank and "%").
pub fn format_percent(x: f64, places: usize, r: Rounding, style: &Style, suffix: &str) -> Result<String, Error> {
    check_places(places)?;
    let v = Dec::from_f64(x, r.basis)?.shift(2).round_places(places as i32, r.mode);
    Ok(style.apply(&v.to_fixed(places, r.negative_zero)?)? + suffix)
}

/// Where a currency symbol stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SymbolPosition {
    Before,
    After,
}

/// How a negative amount is shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NegativeForm {
    /// The style's minus sign in front of everything.
    Minus,
    /// Accountants' parentheses around everything.
    Parentheses,
}

/// A currency; the caller supplies the data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Currency {
    pub symbol: String,
    pub position: SymbolPosition,
    /// Between symbol and digits.
    pub gap: String,
    /// Decimals of the minor unit, 0..=MAX_PLACES.
    pub minor_digits: usize,
    pub negative: NegativeForm,
}

fn currency_text(v: &Dec, c: &Currency, negative_zero: bool, style: &Style) -> Result<String, Error> {
    style.check()?;
    let digits = style.apply(&v.abs().to_fixed(c.minor_digits, false)?)?;
    let body = match c.position {
        SymbolPosition::Before => format!("{}{}{}", c.symbol, c.gap, digits),
        SymbolPosition::After => format!("{}{}{}", digits, c.gap, c.symbol),
    };
    if !v.is_negative() || (v.is_zero() && !negative_zero) {
        return Ok(body);
    }
    Ok(match c.negative {
        NegativeForm::Minus => format!("{}{}", style.minus, body),
        NegativeForm::Parentheses => format!("({body})"),
    })
}

/// An amount in major units, rounded to the minor unit.
pub fn format_currency(x: f64, c: &Currency, r: Rounding, style: &Style) -> Result<String, Error> {
    check_places(c.minor_digits)?;
    let v = Dec::from_f64(x, r.basis)?.round_places(c.minor_digits as i32, r.mode);
    currency_text(&v, c, r.negative_zero, style)
}

/// An amount counted in minor units (cents): no rounding at all.
pub fn format_currency_minor(units: i64, c: &Currency, style: &Style) -> Result<String, Error> {
    check_places(c.minor_digits)?;
    currency_text(&Dec::from_i128(units as i128).shift(-(c.minor_digits as i32)), c, false, style)
}

/// 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st ...
pub fn ordinal(n: i64) -> String {
    let a = n.unsigned_abs();
    let suffix = match (a % 100, a % 10) {
        (11..=13, _) => "th",
        (_, 1) => "st",
        (_, 2) => "nd",
        (_, 3) => "rd",
        _ => "th",
    };
    format!("{n}{suffix}")
}
