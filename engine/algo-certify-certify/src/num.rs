//! Errors, limits, cancellation, and the rational arithmetic the other modules share.

use num_integer::Integer;
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::{add_mul_assign, rational, BigInt, BigRational};
use std::borrow::Cow;
use std::cmp::Ordering;

/// An exact rational number: `num_rational::Ratio`. Its own `==`, `<` and hash recurse along the continued fraction, so on
/// two unequal numbers of thousands of bits that are very close they can overflow the stack; this library doesn't use them.
pub type Q = BigRational;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// A NaN, or an infinite value where a finite one is needed.
    NotANumber(&'static str),
    /// A rational number with denominator zero.
    BadRational(&'static str),
    /// A vector of the wrong length, or float data that were made from another LP.
    Shape(&'static str),
    /// A matrix entry outside the matrix.
    Index { row: usize, col: usize },
    /// Two entries for one place of the matrix.
    Duplicate { row: usize, col: usize },
    /// Not a basis: the number of basic variables isn't m, or a status names an infinite bound.
    BadStatus(&'static str),
    /// A limit of [`Limits`] would be exceeded.
    TooLarge(&'static str),
    Cancelled,
    /// A self-check failed; no result is given.
    Internal(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NotANumber(w) => write!(f, "{w}: not a finite number"),
            Error::BadRational(w) => write!(f, "{w}: a rational number with denominator zero"),
            Error::Shape(w) => write!(f, "{w}: wrong length"),
            Error::Index { row, col } => write!(f, "entry ({row}, {col}) is outside the matrix"),
            Error::Duplicate { row, col } => write!(f, "entry ({row}, {col}) is given twice"),
            Error::BadStatus(w) => write!(f, "malformed basis: {w}"),
            Error::TooLarge(w) => write!(f, "over the size limit: {w}"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Internal(w) => write!(f, "internal self-check failed: {w}"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// Most bits in one structure that is computed: a scaled matrix, a factorisation, the p-adic digits, a vector of exact
    /// numbers, a running sum. Several of them exist at a time. Copies of the caller's data are not counted.
    /// A caller's choice (the wasm kernel sets it from the memory it was admitted with); no limit by default.
    pub max_bits: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { max_bits: u64::MAX }
    }
}

fn never() -> bool {
    false
}

/// Limits and the cancel callback of a call. The callback returns true to stop.
#[derive(Clone, Copy)]
pub struct Ctl<'a> {
    pub limits: Limits,
    pub cancel: &'a dyn Fn() -> bool,
}

impl Default for Ctl<'_> {
    fn default() -> Self {
        Ctl { limits: Limits::default(), cancel: &never }
    }
}

impl Ctl<'_> {
    pub(crate) fn check(&self) -> Result<(), Error> {
        if (self.cancel)() || sagebrush_interrupt::requested() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }

    /// Refuse `count` numbers of `bits` bits each if they are over the limit.
    pub(crate) fn admit(&self, count: usize, bits: u64, what: &'static str) -> Result<(), Error> {
        if (count as u64).saturating_mul(bits) > self.limits.max_bits {
            Err(Error::TooLarge(what))
        } else {
            Ok(())
        }
    }
}

/// Run a public function's body. The engine's big products stop by unwinding with a private payload when its Stop flag
/// is set; that becomes a value here.
pub(crate) fn guarded<T>(f: impl FnOnce() -> Result<T, Error>) -> Result<T, Error> {
    match sagebrush_interrupt::catch(f) {
        Ok(r) => r,
        Err(_) => Err(Error::Cancelled),
    }
}

/// Counts work and asks for cancellation about every 2^14 units.
pub(crate) struct Tick<'c, 'a> {
    ctl: &'c Ctl<'a>,
    n: usize,
}

impl<'c, 'a> Tick<'c, 'a> {
    pub(crate) fn new(ctl: &'c Ctl<'a>) -> Self {
        Tick { ctl, n: 0 }
    }
    #[inline]
    pub(crate) fn add(&mut self, work: usize) -> Result<(), Error> {
        self.n = self.n.saturating_add(work);
        if self.n >= 1 << 14 {
            self.n = 0;
            self.ctl.check()
        } else {
            Ok(())
        }
    }
    /// Work with two long numbers that is at most quadratic: a gcd, a division, a product, a comparison of fractions.
    #[inline]
    pub(crate) fn pair(&mut self, a: &BigInt, b: &BigInt) -> Result<(), Error> {
        self.add(words(a).saturating_mul(words(b)))
    }
    /// Work with two fractions: any of the products and gcds that their product, sum or comparison takes.
    #[inline]
    pub(crate) fn rats(&mut self, a: &Q, b: &Q) -> Result<(), Error> {
        let w = |q: &Q| words(q.numer()) + words(q.denom());
        self.add(w(a).saturating_mul(w(b)))
    }
}

/// Counts the bits of a vector of exact numbers while it is built, against [`Limits::max_bits`].
pub(crate) struct Room<'c, 'a> {
    ctl: &'c Ctl<'a>,
    used: u64,
    what: &'static str,
}

impl<'c, 'a> Room<'c, 'a> {
    pub(crate) fn new(ctl: &'c Ctl<'a>, what: &'static str) -> Self {
        Room { ctl, used: 0, what }
    }
    pub(crate) fn add(&mut self, x: &BigInt) -> Result<(), Error> {
        self.used = self.used.saturating_add(x.bits() + 64);
        self.ctl.admit(1, self.used, self.what)
    }
    pub(crate) fn add_q(&mut self, q: &Q) -> Result<(), Error> {
        self.add(q.numer())?;
        self.add(q.denom())
    }
}

/// The canonical form of a caller's rational (`Ratio::new_raw` lets anything in).
pub(crate) fn canonical(q: Q, what: &'static str) -> Result<Q, Error> {
    if q.denom().is_zero() {
        return Err(Error::BadRational(what));
    }
    if q.denom().is_one() || (q.denom().is_positive() && q.numer().gcd(q.denom()).is_one()) {
        return Ok(q);
    }
    let (n, d) = q.into_raw();
    Ok(Q::new(n, d))
}

/// Check and normalise a caller's vector.
pub(crate) fn canonical_vec(v: &[Q], len: usize, what: &'static str, ctl: &Ctl) -> Result<Vec<Q>, Error> {
    if v.len() != len {
        return Err(Error::Shape(what));
    }
    let mut tick = Tick::new(ctl);
    v.iter()
        .map(|q| {
            tick.pair(q.numer(), q.denom())?;
            canonical(q.clone(), what)
        })
        .collect()
}

pub(crate) fn words(x: &BigInt) -> usize {
    (x.bits() / 64) as usize + 1
}

/// a compared with b (both with positive denominators), by cross products. `Ratio`'s own `<`, `>` and `==` must not be
/// used on data: they call themselves once for every term that the continued fractions have in common, and two long
/// fractions that are close overflow the stack.
pub(crate) fn cmp_q(a: &Q, b: &Q) -> Ordering {
    if a.denom() == b.denom() {
        return a.numer().cmp(b.numer());
    }
    (a.numer() * b.denom()).cmp(&(b.numer() * a.denom()))
}

/// The exact value of a finite float.
pub fn q_from_f64(x: f64) -> Option<Q> {
    if !x.is_finite() {
        return None;
    }
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let frac = b & ((1 << 52) - 1);
    let (mut m, mut s) = if e == 0 { (frac, -1074) } else { (frac | 1 << 52, e - 1075) };
    if m == 0 {
        return Some(Q::zero());
    }
    let t = m.trailing_zeros();
    m >>= t;
    s += t as i64;
    let mut n = BigInt::from(m);
    if x < 0.0 {
        n = -n;
    }
    Some(if s >= 0 {
        Q::from_integer(n << (s as usize))
    } else {
        // (m is odd, so the fraction is reduced)
        Q::new_raw(n, BigInt::one() << ((-s) as usize))
    })
}

/// Floats lo <= q <= hi, equal when q is a float. A raw q with denominator zero is no number: (-inf, inf).
pub fn q_to_interval(q: &Q) -> (f64, f64) {
    if q.denom().is_zero() {
        return (f64::NEG_INFINITY, f64::INFINITY);
    }
    if q.numer().is_zero() {
        return (0.0, 0.0);
    }
    let (lo, hi) = pos_interval(&q.numer().abs(), &q.denom().abs());
    if q.is_negative() {
        (-hi, -lo)
    } else {
        (lo, hi)
    }
}

/// [`q_to_interval`] for n/d > 0.
fn pos_interval(n: &BigInt, d: &BigInt) -> (f64, f64) {
    let e = n.bits() as i64 - d.bits() as i64; // 2^(e-1) < n/d < 2^(e+1)
    if e > 1100 {
        return (f64::MAX, f64::INFINITY);
    }
    if e < -1200 {
        return (0.0, f64::from_bits(1));
    }
    // the unit in the last place: 53 bits of n/d, but never below 2^-1074
    let mut s = (e - 54).max(-1074); // n/d / 2^s < 2^55
    let quot = |s: i64| {
        if s >= 0 {
            n.div_rem(&(d << (s as usize)))
        } else {
            (n << ((-s) as usize)).div_rem(d)
        }
    };
    let (q, r) = quot(s);
    let mut m = u64::try_from(q).unwrap_or(u64::MAX);
    let mut exact = r.is_zero();
    while m >= 1 << 53 {
        exact &= m & 1 == 0;
        m >>= 1;
        s += 1;
    }
    // now m < 2^53, and m >= 2^52 unless s = -1074 (a subnormal number)
    let lo = if m >= 1 << 52 {
        let be = s + 1075;
        if be >= 2047 {
            return (f64::MAX, f64::INFINITY);
        }
        f64::from_bits(((be as u64) << 52) | (m & ((1 << 52) - 1)))
    } else {
        f64::from_bits(m)
    };
    (lo, if exact { lo } else { lo.next_up() })
}

/// n / d with d > 0, not reduced.
#[derive(Clone, Debug)]
pub(crate) struct Frac {
    pub n: BigInt,
    pub d: BigInt,
}

impl Frac {
    pub fn cmp_q(&self, q: &Q) -> Ordering {
        if q.denom().is_one() && self.d.is_one() {
            return self.n.cmp(q.numer());
        }
        (&self.n * q.denom()).cmp(&(q.numer() * &self.d))
    }
    pub fn to_q(&self) -> Q {
        if self.d.is_one() || self.n.is_zero() {
            Q::from_integer(self.n.clone())
        } else {
            Q::new(self.n.clone(), self.d.clone())
        }
    }
    /// |self| compared with |o|.
    pub fn cmp_abs(&self, o: &Frac) -> Ordering {
        if self.d == o.d {
            return self.n.magnitude().cmp(&o.n.magnitude());
        }
        (&self.n.abs() * &o.d).cmp(&(&o.n.abs() * &self.d))
    }
}

/// The fractions, reduced: one gcd each, with a question before it.
pub(crate) fn reduced(it: impl Iterator<Item = Result<Frac, Error>>, ctl: &Ctl) -> Result<Vec<Q>, Error> {
    let mut tick = Tick::new(ctl);
    let mut room = Room::new(ctl, "a vector of reduced fractions");
    let mut v = Vec::with_capacity(it.size_hint().0);
    for f in it {
        let f = f?;
        tick.pair(&f.n, &f.d)?;
        let q = f.to_q();
        room.add_q(&q)?;
        v.push(q);
    }
    Ok(v)
}

/// A running sum that adds in pairs of similar size: the partial sums on the stack are over 2^level terms each, levels
/// falling, so that the terms themselves are not kept.
pub(crate) struct Sum<'c, 'a> {
    ctl: &'c Ctl<'a>,
    tick: Tick<'c, 'a>,
    stack: Vec<(u32, Q)>,
    /// Bits on the stack.
    held: u64,
}

impl<'c, 'a> Sum<'c, 'a> {
    pub(crate) fn new(ctl: &'c Ctl<'a>) -> Self {
        Sum { ctl, tick: Tick::new(ctl), stack: vec![], held: 0 }
    }
    fn bits(q: &Q) -> u64 {
        q.numer().bits() + q.denom().bits()
    }
    fn plus(&mut self, a: &Q, b: &Q) -> Result<Q, Error> {
        self.tick.rats(a, b)?;
        Ok(rational::add(a, b))
    }
    pub(crate) fn add(&mut self, mut q: Q) -> Result<(), Error> {
        if q.is_zero() {
            return Ok(());
        }
        let mut level = 0;
        while self.stack.last().is_some_and(|t| t.0 == level) {
            let Some((_, a)) = self.stack.pop() else { break };
            self.held -= Self::bits(&a);
            q = self.plus(&a, &q)?;
            level += 1;
        }
        self.held += Self::bits(&q);
        self.ctl.admit(1, self.held, "a sum of fractions")?;
        self.stack.push((level, q));
        Ok(())
    }
    pub(crate) fn finish(mut self) -> Result<Q, Error> {
        let mut s = Q::zero();
        while let Some((_, a)) = self.stack.pop() {
            s = self.plus(&a, &s)?;
        }
        Ok(s)
    }
}

/// The least common multiple of the denominators, or None once it has more than `cap` bits.
pub(crate) fn common_den<'q>(it: impl Iterator<Item = &'q Q>, cap: u64, ctl: &Ctl) -> Result<Option<BigInt>, Error> {
    let mut l = BigInt::one();
    let mut tick = Tick::new(ctl);
    for q in it {
        let d = q.denom();
        tick.add(words(d))?;
        if d.is_one() || *d == l {
            continue;
        }
        tick.pair(&l, d)?;
        let g = l.gcd(d);
        if g != *d {
            l = l * (d / g);
            if l.bits() > cap {
                return Ok(None);
            }
        }
    }
    Ok(Some(l))
}

/// A rational vector over one common denominator (positive, not always the least).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Vector {
    pub(crate) num: Vec<BigInt>,
    pub(crate) den: BigInt,
}

impl Vector {
    pub fn len(&self) -> usize {
        self.num.len()
    }
    pub fn is_empty(&self) -> bool {
        self.num.is_empty()
    }
    /// Component i as a reduced fraction.
    pub fn get(&self, i: usize) -> Option<Q> {
        self.num.get(i).map(|n| if n.is_zero() { Q::zero() } else { Q::new(n.clone(), self.den.clone()) })
    }
    /// All components as reduced fractions: one gcd each, which for long numbers costs more than the proof did. It takes no
    /// callback, so it can't be cancelled: call [`Vector::get`] in a loop of your own for that.
    pub fn to_vec(&self) -> Vec<Q> {
        (0..self.len()).filter_map(|i| self.get(i)).collect()
    }
    pub fn numerators(&self) -> &[BigInt] {
        &self.num
    }
    pub fn denominator(&self) -> &BigInt {
        &self.den
    }
    /// [`Vector::to_vec`] inside the library: cancellable, and within the limit.
    pub(crate) fn reduced(&self, ctl: &Ctl) -> Result<Vec<Q>, Error> {
        reduced(self.num.iter().map(|n| Ok(Frac { n: n.clone(), d: self.den.clone() })), ctl)
    }
    /// Component i compared with q.
    pub(crate) fn cmp_at(&self, i: usize, q: &Q) -> Ordering {
        if q.numer().is_zero() {
            return self.num[i].cmp(q.numer());
        }
        (&self.num[i] * q.denom()).cmp(&(q.numer() * &self.den))
    }
}

/// A rational vector prepared for many dot products: over one common denominator when that stays small.
pub(crate) enum Values<'q> {
    Common(Cow<'q, Vector>),
    Each(&'q [Q]),
}

impl<'q> Values<'q> {
    pub fn new(x: &'q [Q], ctl: &Ctl) -> Result<Values<'q>, Error> {
        let mx = x.iter().map(|q| q.denom().bits()).max().unwrap_or(0);
        let cap = (4 * mx + 4096).min(ctl.limits.max_bits / (x.len() as u64 + 1));
        let Some(den) = common_den(x.iter(), cap, ctl)? else {
            return Ok(Values::Each(x));
        };
        let mut tick = Tick::new(ctl);
        let mut num = Vec::with_capacity(x.len());
        let mut used = 0u64;
        for q in x {
            let v = scaled(q, &den, &mut tick)?;
            used = used.saturating_add(v.bits() + 64);
            if used > ctl.limits.max_bits {
                return Ok(Values::Each(x));
            }
            num.push(v);
        }
        Ok(Values::Common(Cow::Owned(Vector { num, den })))
    }
}

/// q l, for l a multiple of q's denominator.
pub(crate) fn scaled(q: &Q, l: &BigInt, tick: &mut Tick) -> Result<BigInt, Error> {
    // a division of l and a product with the quotient
    tick.add(words(l).saturating_mul(words(q.numer()) + words(q.denom())))?;
    Ok(if q.numer().is_zero() {
        BigInt::zero()
    } else if q.denom() == l {
        q.numer().clone()
    } else if q.denom().is_one() {
        q.numer() * l
    } else {
        q.numer() * (l / q.denom())
    })
}

/// The sum of a_k x[i_k] over the sparse vector `a` (all indices are inside x).
pub(crate) fn dot<'e>(a: impl Iterator<Item = (usize, &'e Q)> + Clone, x: &Values, ctl: &Ctl) -> Result<Frac, Error> {
    match x {
        Values::Common(v) => {
            let Vector { num, den } = v.as_ref();
            let live = a.filter(|(i, _)| !num[*i].is_zero());
            let mx = live.clone().map(|(_, q)| q.denom().bits()).max().unwrap_or(0);
            let mut tick = Tick::new(ctl);
            if let Some(l) = common_den(live.clone().map(|(_, q)| q), 4 * mx + 4096, ctl)? {
                let mut s = BigInt::zero();
                for (i, q) in live {
                    if *q.denom() == l {
                        tick.pair(q.numer(), &num[i])?;
                        add_mul_assign(&mut s, q.numer(), &num[i]);
                    } else {
                        let t = scaled(q, &l, &mut tick)?;
                        tick.pair(&t, &num[i])?;
                        add_mul_assign(&mut s, &t, &num[i]);
                    }
                }
                return Ok(Frac { n: s, d: l * den });
            }
            let mut t = Sum::new(ctl);
            for (i, q) in live {
                let v = Q::from_integer(num[i].clone());
                tick.rats(q, &v)?;
                t.add(rational::mul(q, &v))?;
            }
            let (n, d) = t.finish()?.into_raw();
            Ok(Frac { n, d: d * den })
        }
        Values::Each(x) => {
            let mut tick = Tick::new(ctl);
            let mut t = Sum::new(ctl);
            for (i, q) in a {
                if !x[i].is_zero() {
                    tick.rats(&x[i], q)?;
                    t.add(rational::mul(q, &x[i]))?;
                }
            }
            let (n, d) = t.finish()?.into_raw();
            Ok(Frac { n, d })
        }
    }
}
