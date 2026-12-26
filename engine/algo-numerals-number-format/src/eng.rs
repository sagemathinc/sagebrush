//! Exponents that are multiples of three, SI and binary prefixes.
use crate::round::{check_digits, check_places, places_for};
use crate::{Dec, Error, Mode, Rounding};
use std::cmp::Ordering;

/// Digits of the mantissa.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngDigits {
    /// Significant digits, 1..=MAX_PLACES.
    Significant(usize),
    /// Decimals, 0..=MAX_PLACES.
    Places(usize),
}

/// mantissa * 10^exponent (or 2^exponent for binary prefixes).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Scaled {
    pub mantissa: String,
    pub exponent: i32,
    /// The symbol, "" for exponent 0, `None` where no prefix exists.
    pub prefix: Option<&'static str>,
    /// 2 or 10.
    pub base: u32,
}

/// SI Brochure, 9th edition, table 7: 10^-30 to 10^30 in steps of 10^3.
const SI: [&str; 21] = [
    "q", "r", "y", "z", "a", "f", "p", "n", "µ", "m", "", "k", "M", "G", "T", "P", "E", "Z", "Y", "R", "Q",
];
/// IEC 80000-13 as quoted in the SI Brochure, section 3: 2^0 to 2^100 in steps of 2^10.
const BINARY: [&str; 11] = ["", "Ki", "Mi", "Gi", "Ti", "Pi", "Ei", "Zi", "Yi", "Ri", "Qi"];

impl Scaled {
    /// 1.000e+03: a sign and at least `exponent_digits` (up to 9) digits in the exponent. Binary: 1.5*2^10.
    pub fn e_notation(&self, exponent_digits: usize) -> String {
        if self.base == 2 {
            return format!("{}*2^{}", self.mantissa, self.exponent);
        }
        let sign = if self.exponent < 0 { '-' } else { '+' };
        format!("{}e{}{:0w$}", self.mantissa, sign, self.exponent.unsigned_abs(), w = exponent_digits.min(9))
    }

    /// Mantissa, gap, prefix and unit; without a prefix for the exponent: 1.000e33, gap, unit.
    pub fn with_unit(&self, gap: &str, unit: &str) -> String {
        match self.prefix {
            Some(p) => {
                let tail = format!("{p}{unit}");
                if tail.is_empty() { self.mantissa.clone() } else { format!("{}{gap}{tail}", self.mantissa) }
            }
            None if unit.is_empty() => format!("{}e{}", self.mantissa, self.exponent),
            None => format!("{}e{}{gap}{unit}", self.mantissa, self.exponent),
        }
    }
}

fn check(digits: EngDigits) -> Result<(), Error> {
    match digits {
        EngDigits::Significant(s) => check_digits(s),
        EngDigits::Places(d) => check_places(d),
    }
}

/// Decimals of a mantissa that is the unit 1 after a carry.
fn unit_places(digits: EngDigits) -> usize {
    match digits {
        EngDigits::Significant(s) => s - 1,
        EngDigits::Places(d) => d,
    }
}

/// x with an exponent that is a multiple of 3.
pub fn engineering(x: f64, digits: EngDigits, r: Rounding) -> Result<Scaled, Error> {
    check(digits)?;
    let full = Dec::from_f64(x, r.basis)?;
    let round = |v: &Dec, mode: Mode| match digits {
        EngDigits::Significant(s) => v.round_significant(s, mode),
        EngDigits::Places(d) => v.round_places(d as i32, mode),
    };
    let mut exponent = full.exponent().div_euclid(3) * 3;
    let mut v = round(&full.shift(-exponent), r.mode);
    if v.cmp_abs(&Dec::power_of_ten(3)) != Ordering::Less {
        v = v.shift(-3);
        exponent += 3;
    }
    let places = match digits {
        EngDigits::Significant(s) => places_for(&v, s),
        EngDigits::Places(d) => d,
    };
    let prefix = usize::try_from(exponent / 3 + 10).ok().and_then(|i| SI.get(i).copied());
    Ok(Scaled { mantissa: v.to_fixed(places, r.negative_zero)?, exponent, prefix, base: 10 })
}

fn binary(value: impl Fn(i32) -> Result<Dec, Error>, digits: EngDigits, r: Rounding) -> Result<Scaled, Error> {
    let kilo = Dec::from_i128(1024);
    let mut k = 0usize;
    let mut v = value(0)?;
    while k < 10 && v.cmp_abs(&kilo) != Ordering::Less {
        k += 1;
        v = value(-10 * k as i32)?;
    }
    let places_of = |v: &Dec| match digits {
        EngDigits::Significant(s) => places_for(v, s),
        EngDigits::Places(d) => d,
    };
    let places = places_of(&v);
    let mut w = v.round_places(places as i32, r.mode);
    let mut shown = places.min(places_of(&w));
    if k < 10 && w.cmp_abs(&kilo) != Ordering::Less {
        let one = Dec::power_of_ten(0);
        w = if w.is_negative() { Dec::new(true, one.digits().to_vec(), one.point()) } else { one };
        shown = unit_places(digits);
        k += 1;
    }
    Ok(Scaled { mantissa: w.to_fixed(shown, r.negative_zero)?, exponent: 10 * k as i32, prefix: Some(BINARY[k]), base: 2 })
}

/// x with a binary prefix. The exact value is used, whatever `r.basis` says.
pub fn binary_prefix(x: f64, digits: EngDigits, r: Rounding) -> Result<Scaled, Error> {
    check(digits)?;
    binary(|shift| Dec::scaled(x, shift), digits, r)
}

/// A count of bytes: "1023 B", "1.00 KiB" (binary) or "1.02 kB", s significant digits, ties to even.
pub fn format_bytes(n: u64, binary_units: bool, s: usize) -> Result<String, Error> {
    check_digits(s)?;
    let whole = Dec::from_i128(n as i128);
    if n < if binary_units { 1024 } else { 1000 } {
        return Ok(format!("{n} B"));
    }
    if binary_units {
        // (n / 2^j exactly: n * 5^j / 10^j)
        let value = |shift: i32| {
            let mut v = whole.clone();
            for _ in 0..shift.unsigned_abs() {
                v = v.times(5).shift(-1);
            }
            Ok(v)
        };
        return Ok(binary(value, EngDigits::Significant(s), Rounding::default())?.with_unit(" ", "B"));
    }
    let mut k = whole.exponent().div_euclid(3) * 3;
    let mut v = whole.shift(-k).round_significant(s, Mode::HalfEven);
    if v.cmp_abs(&Dec::power_of_ten(3)) != Ordering::Less {
        v = v.shift(-3);
        k += 3;
    }
    let prefix = SI.get((k / 3 + 10) as usize).copied().unwrap_or("");
    Ok(format!("{} {prefix}B", v.to_fixed(places_for(&v, s), false)?))
}
