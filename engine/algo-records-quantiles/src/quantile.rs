//! The nine types and the five-number summary.

use crate::exact::{lerp, ratio, Dd, Den, Fraction, HALF};
use crate::select::{keys, select, sort, unkey};
use crate::{ask, filled, room, Cancel, Error, NanPolicy, Prob, Status, BLOCK, MAX_LEN};

/// Hyndman and Fan's definitions 1 to 9.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuantileType(u8);

impl QuantileType {
    pub fn new(t: u8) -> Result<QuantileType, Error> {
        if (1..=9).contains(&t) {
            Ok(QuantileType(t))
        } else {
            Err(Error::BadType)
        }
    }

    pub fn number(self) -> u8 {
        self.0
    }

    /// (A, B, D) with n p + m = (A p + B)/D.
    fn line(self, n: i128) -> (i128, i128, i128) {
        match self.0 {
            3 => (2 * n, -1, 2),
            5 => (2 * n, 1, 2),
            6 => (n + 1, 0, 1),
            7 => (n - 1, 1, 1),
            8 => (3 * n + 1, 1, 3),
            9 => (8 * n + 2, 3, 8),
            _ => (n, 0, 1),
        }
    }
}

impl Default for QuantileType {
    /// Type 7, the default of R and NumPy.
    fn default() -> Self {
        QuantileType(7)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Options {
    pub kind: QuantileType,
    /// Take n p + m as an integer if it is nearer to one than 4 eps max(1, n p).
    pub fuzz: bool,
    pub nan: NanPolicy,
}

/// Where a quantile lies: (1 - weight) x_lower + weight x_upper, 1-based ranks.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Position {
    pub lower: u64,
    pub upper: u64,
    pub weight: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Quantiles {
    /// One per probability, in the order given.
    pub values: Vec<f64>,
    /// Data used.
    pub n: usize,
    pub dropped_nan: usize,
    pub status: Status,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Weight {
    Lower,
    Upper,
    Between(Dd),
}

#[derive(Debug, Clone, Copy)]
struct Place {
    /// 0-based ranks
    lower: u64,
    upper: u64,
    weight: Weight,
}

/// The place of the quantile p among n values, 1 <= n <= MAX_LEN.
fn place(n: u64, p: Fraction, kind: QuantileType, fuzz: bool) -> Place {
    let nn = n as i128;
    let (a, b, d) = kind.line(nn);
    let num = p.num as i128;
    let den = match p.den {
        Den::Int(q) => q as i128,
        Den::Pow2(s) if s <= 110 => 1i128 << s,
        Den::Pow2(s) => {
            // p < 2^-57, so a p < 2^-6: only type 7 leaves x_1
            let near = Place { lower: 0, upper: 0, weight: Weight::Lower };
            if kind.0 != 7 || n < 2 {
                return near;
            }
            // (n - 1) p, below 2^-50 or not (n p <= 1 here)
            let top = (a * num) as u128; // below 2^111, so a shift by 127 leaves 0
            if fuzz && top >> (s - 50).min(127) == 0 {
                return Place { upper: 1, ..near };
            }
            let g = ratio(top, 0, 1, s as i64);
            return Place { lower: 0, upper: 1, weight: Weight::Between(g) };
        }
    };
    let whole = d * den;
    let top = a * num + b * den;
    let (mut j, mut r) = (top.div_euclid(whole), top.rem_euclid(whole));
    if fuzz {
        // the distance to an integer is r/whole or 1 - r/whole; compared with 2^-50 max(1, n p)
        let tol = d * den.max(nn * num);
        let near = (tol >> 50) + (tol & ((1 << 50) - 1) != 0) as i128;
        if r < near {
            r = 0;
        } else if whole - r < near {
            j += 1;
            r = 0;
        }
    }
    let weight = match (kind.0, r == 0) {
        (1, true) => Weight::Lower,
        (2, true) => Weight::Between(HALF),
        (3, true) if j.rem_euclid(2) == 0 => Weight::Lower,
        (1..=3, _) => Weight::Upper,
        (_, true) => Weight::Lower,
        _ => Weight::Between(ratio(r as u128, 0, whole as u128, 0)),
    };
    let clamp = |i: i128| (i.clamp(1, nn) - 1) as u64;
    Place { lower: clamp(j), upper: clamp(j + 1), weight }
}

/// Where the quantile p of n values lies.
pub fn position(n: u64, p: Prob, kind: QuantileType, fuzz: bool) -> Result<Position, Error> {
    if n == 0 {
        return Err(Error::Empty);
    }
    if n > MAX_LEN {
        return Err(Error::TooLarge);
    }
    let p = Fraction::new(p).ok_or(Error::BadProbability(0))?;
    let pl = place(n, p, kind, fuzz);
    let weight = match pl.weight {
        Weight::Lower => 0.0,
        Weight::Upper => 1.0,
        Weight::Between(w) => w.hi,
    };
    Ok(Position { lower: pl.lower + 1, upper: pl.upper + 1, weight })
}

/// The values at the places, by selection in `a`.
fn at_places(a: &mut [i64], places: &[Place], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut ranks: Vec<usize> = room(places.len().saturating_mul(2))?;
    for (i, p) in places.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        if p.weight != Weight::Upper {
            ranks.push(p.lower as usize);
        }
        if p.weight != Weight::Lower {
            ranks.push(p.upper as usize);
        }
    }
    sort(&mut ranks, cancel)?;
    select(a, &ranks, cancel)?;
    let mut out = room(places.len())?;
    for (i, p) in places.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        out.push(match p.weight {
            Weight::Lower => unkey(a[p.lower as usize]),
            Weight::Upper => unkey(a[p.upper as usize]),
            Weight::Between(w) => lerp(unkey(a[p.lower as usize]), unkey(a[p.upper as usize]), w).ok_or(Error::OppositeInfinities(i))?,
        });
    }
    Ok(out)
}

pub(crate) fn fractions(p: &[Prob], cancel: Cancel) -> Result<Vec<Fraction>, Error> {
    ask(cancel)?;
    let mut out = room(p.len())?;
    for (i, &q) in p.iter().enumerate() {
        if i % BLOCK == 0 {
            ask(cancel)?;
        }
        out.push(Fraction::new(q).ok_or(Error::BadProbability(i))?);
    }
    Ok(out)
}

/// The quantiles of x at the probabilities p.
pub fn quantiles(x: &[f64], p: &[Prob], options: &Options, cancel: Cancel) -> Result<Quantiles, Error> {
    let ps = fractions(p, cancel)?;
    let (mut a, dropped_nan) = keys(x, options.nan, cancel)?;
    let n = a.len();
    if n == 0 {
        return Ok(Quantiles { values: filled(p.len(), f64::NAN, cancel)?, n, dropped_nan, status: Status::Empty });
    }
    let mut places = room(ps.len())?;
    for part in ps.chunks(BLOCK) {
        ask(cancel)?;
        places.extend(part.iter().map(|&q| place(n as u64, q, options.kind, options.fuzz)));
    }
    let values = at_places(&mut a, &places, cancel)?;
    Ok(Quantiles { values, n, dropped_nan, status: Status::Ok })
}

/// Tukey's five numbers.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FiveNumber {
    pub min: f64,
    pub lower_hinge: f64,
    pub median: f64,
    pub upper_hinge: f64,
    pub max: f64,
    pub n: usize,
    pub dropped_nan: usize,
    pub status: Status,
}

/// Minimum, lower hinge, median, upper hinge, maximum.
pub fn five_number(x: &[f64], nan: NanPolicy, cancel: Cancel) -> Result<FiveNumber, Error> {
    let (mut a, dropped_nan) = keys(x, nan, cancel)?;
    let n = a.len();
    let v = if n == 0 {
        filled(5, f64::NAN, cancel)?
    } else {
        // twice the depths: the median's is n + 1, the hinge's floor((n + 1)/2) + 1
        let hinge = n.div_ceil(2) + 1;
        let twice = [2, hinge, n + 1, 2 * (n + 1) - hinge, 2 * n];
        let places = twice.map(|t| Place {
            lower: t as u64 / 2 - 1,
            upper: t.div_ceil(2) as u64 - 1,
            weight: if t % 2 == 0 { Weight::Lower } else { Weight::Between(HALF) },
        });
        at_places(&mut a, &places, cancel)?
    };
    let status = if n == 0 { Status::Empty } else { Status::Ok };
    Ok(FiveNumber { min: v[0], lower_hinge: v[1], median: v[2], upper_hinge: v[3], max: v[4], n, dropped_nan, status })
}
