//! Checks a filled column against SPEC.md, section 2, by looking at every row on its own (quadratic).
//! Interpolated values are not recomputed: the claimed double is accepted if the exact value lies between the midpoints
//! to its two neighbours, decided by exact multiplication. Nothing here is shared with the kernel.

use std::cmp::Ordering;

/// An exact dyadic number: (-1)^neg * mag * 2^e, mag little endian in base 2^32.
#[derive(Clone, Debug)]
pub struct Dy {
    neg: bool,
    mag: Vec<u32>,
    e: i64,
}

fn strip(v: &mut Vec<u32>) {
    while v.last() == Some(&0) {
        v.pop();
    }
}
fn cmp_mag(a: &[u32], b: &[u32]) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
}
fn add_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut r = vec![];
    let mut c = 0u64;
    for i in 0..a.len().max(b.len()) + 1 {
        c += *a.get(i).unwrap_or(&0) as u64 + *b.get(i).unwrap_or(&0) as u64;
        r.push(c as u32);
        c >>= 32;
    }
    strip(&mut r);
    r
}
fn sub_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut r = vec![];
    let mut c = 0i64;
    for (i, x) in a.iter().enumerate() {
        c += *x as i64 - *b.get(i).unwrap_or(&0) as i64;
        r.push(c as u32);
        c >>= 32;
    }
    strip(&mut r);
    r
}

impl Dy {
    pub fn int(v: i128) -> Dy {
        let mut m = v.unsigned_abs();
        let mut mag = vec![];
        while m > 0 {
            mag.push(m as u32);
            m >>= 32;
        }
        Dy { neg: v < 0, mag, e: 0 }
    }
    pub fn float(v: f64) -> Dy {
        assert!(v.is_finite());
        let b = v.to_bits();
        let field = (b >> 52 & 2047) as i64;
        let m = b & ((1 << 52) - 1);
        let mut d = Dy::int(if field == 0 { m } else { m + (1 << 52) } as i128);
        d.e = field.max(1) - 1075;
        d.neg = v < 0.0;
        d
    }
    fn zero(&self) -> bool {
        self.mag.is_empty()
    }
    fn minus(&self) -> Dy {
        Dy { neg: !self.neg, ..self.clone() }
    }
    fn abs(&self) -> Dy {
        Dy { neg: false, ..self.clone() }
    }
    fn at(&self, e: i64) -> Vec<u32> {
        let s = (self.e - e) as usize;
        let mut r = vec![0; s / 32];
        let mut c = 0u64;
        for x in &self.mag {
            c |= (*x as u64) << (s % 32);
            r.push(c as u32);
            c >>= 32;
        }
        r.push(c as u32);
        strip(&mut r);
        r
    }
    pub fn add(&self, o: &Dy) -> Dy {
        if self.zero() {
            return o.clone();
        }
        if o.zero() {
            return self.clone();
        }
        let e = self.e.min(o.e);
        let (a, b) = (self.at(e), o.at(e));
        if self.neg == o.neg {
            return Dy { neg: self.neg, mag: add_mag(&a, &b), e };
        }
        match cmp_mag(&a, &b) {
            Ordering::Less => Dy { neg: o.neg, mag: sub_mag(&b, &a), e },
            _ => Dy { neg: self.neg, mag: sub_mag(&a, &b), e },
        }
    }
    pub fn sub(&self, o: &Dy) -> Dy {
        self.add(&o.minus())
    }
    pub fn mul(&self, o: &Dy) -> Dy {
        let mut r = vec![0u32; self.mag.len() + o.mag.len() + 1];
        for (i, x) in self.mag.iter().enumerate() {
            let mut c = 0u64;
            for (j, y) in o.mag.iter().enumerate() {
                c += *x as u64 * *y as u64 + r[i + j] as u64;
                r[i + j] = c as u32;
                c >>= 32;
            }
            r[i + o.mag.len()] = c as u32;
        }
        strip(&mut r);
        Dy { neg: self.neg != o.neg, mag: r, e: self.e + o.e }
    }
    pub fn compare(&self, o: &Dy) -> Ordering {
        let d = self.sub(o);
        if d.zero() {
            Ordering::Equal
        } else if d.neg {
            Ordering::Less
        } else {
            Ordering::Greater
        }
    }
}

/// An index entry in the extended reals.
#[derive(Clone, Debug)]
enum Ext {
    Low,
    At(Dy),
    High,
}
impl Ext {
    fn rank(&self) -> i32 {
        match self {
            Ext::Low => -1,
            Ext::At(_) => 0,
            Ext::High => 1,
        }
    }
    fn cmp(&self, o: &Ext) -> Ordering {
        match (self, o) {
            (Ext::At(a), Ext::At(b)) => a.compare(b),
            _ => self.rank().cmp(&o.rank()),
        }
    }
}
/// v - u for u <= v; None is infinity
fn dist(u: &Ext, v: &Ext) -> Option<Dy> {
    match (u, v) {
        (Ext::At(u), Ext::At(v)) => Some(v.sub(u)),
        _ if u.cmp(v) == Ordering::Equal => Some(Dy::int(0)),
        _ => None,
    }
}

#[derive(Clone, Debug)]
pub enum Axis {
    Position,
    Int(Vec<i64>),
    Float(Vec<f64>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Gap {
    None,
    Rows(u64),
    Span(u64),
    SpanFloat(f64),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Beyond {
    Leave,
    Hold,
    Extrapolate,
}

/// The question that was asked. No groups: `group` all 0.
#[derive(Clone, Debug)]
pub struct Task {
    pub missing: Vec<bool>,
    pub axis: Axis,
    pub group: Vec<i64>,
    pub limit: Option<u64>,
    pub forward: bool,
    pub backward: bool,
    pub inside: bool,
    pub outside: bool,
    pub gap: Gap,
    pub below: Beyond,
    pub above: Beyond,
    pub last_duplicate: bool,
}

/// Where the value of a row must come from.
#[derive(Clone, Debug)]
pub enum Origin {
    Nothing,
    Row(usize),
    Between(usize, usize),
    Line(usize, usize),
}

impl Task {
    fn members(&self, r: usize) -> Vec<usize> {
        (0..self.missing.len()).filter(|s| self.group[*s] == self.group[r]).collect()
    }
    fn x(&self, r: usize) -> Ext {
        match &self.axis {
            Axis::Position => Ext::At(Dy::int((0..r).filter(|s| self.group[*s] == self.group[r]).count() as i128)),
            Axis::Int(v) => Ext::At(Dy::int(v[r] as i128)),
            Axis::Float(v) if v[r] == f64::INFINITY => Ext::High,
            Axis::Float(v) if v[r] == f64::NEG_INFINITY => Ext::Low,
            Axis::Float(v) => Ext::At(Dy::float(v[r])),
        }
    }
    fn allowed(&self, r: usize) -> bool {
        let g = self.members(r);
        let before = g.iter().copied().filter(|s| *s < r && !self.missing[*s]).max();
        let after = g.iter().copied().filter(|s| *s > r && !self.missing[*s]).min();
        let run: Vec<usize> = g.iter().copied().filter(|s| before.is_none_or(|b| *s > b) && after.is_none_or(|a| *s < a)).collect();
        let ordinal = run.iter().filter(|s| **s <= r).count() as u64;
        let size = run.len() as u64;
        if before.is_none() && after.is_none() {
            return false;
        }
        let enclosed = before.is_some() && after.is_some();
        if (enclosed && !self.inside) || (!enclosed && !self.outside) {
            return false;
        }
        let limit = self.limit.unwrap_or(u64::MAX);
        let f = self.forward && before.is_some() && ordinal <= limit;
        let b = self.backward && after.is_some() && size + 1 - ordinal <= limit;
        if !f && !b {
            return false;
        }
        let bound = match self.gap {
            Gap::None => return true,
            Gap::Rows(k) => return size <= k,
            Gap::Span(d) => Dy::int(d as i128),
            Gap::SpanFloat(d) if d == f64::INFINITY => return true,
            Gap::SpanFloat(d) => Dy::float(d),
        };
        if !enclosed && size == 1 {
            return true;
        }
        let (u, v) = (before.unwrap_or(run[0]), after.unwrap_or(run[run.len() - 1]));
        dist(&self.x(u), &self.x(v)).is_some_and(|d| d.compare(&bound) != Ordering::Greater)
    }
    /// The definition, for one missing row.
    pub fn origin(&self, r: usize) -> Origin {
        if self.group[r] < 0 {
            return Origin::Nothing;
        }
        if !self.missing[r] {
            return Origin::Row(r);
        }
        if !self.allowed(r) {
            return Origin::Nothing;
        }
        let x = self.x(r);
        let known: Vec<(usize, Ext)> = self.members(r).into_iter().filter(|s| !self.missing[*s]).map(|s| (s, self.x(s))).collect();
        let equal = |y: &Ext| known.iter().filter(|k| k.1.cmp(y) == Ordering::Equal).map(|k| k.0).collect::<Vec<_>>();
        let same = equal(&x);
        if !same.is_empty() {
            return Origin::Row(if self.last_duplicate { same[same.len() - 1] } else { same[0] });
        }
        let largest_below = |y: &Ext| known.iter().filter(|k| k.1.cmp(y) == Ordering::Less).map(|k| &k.1).max_by(|a, b| a.cmp(b)).cloned();
        let smallest_above = |y: &Ext| known.iter().filter(|k| k.1.cmp(y) == Ordering::Greater).map(|k| &k.1).min_by(|a, b| a.cmp(b)).cloned();
        let last = |y: &Ext| *equal(y).last().unwrap();
        let first = |y: &Ext| equal(y)[0];
        match (largest_below(&x), smallest_above(&x)) {
            (Some(l), Some(h)) => Origin::Between(last(&l), first(&h)),
            (None, Some(h)) => match self.below {
                Beyond::Leave => Origin::Nothing,
                Beyond::Hold => Origin::Row(first(&h)),
                Beyond::Extrapolate => smallest_above(&h).map_or(Origin::Nothing, |hh| Origin::Line(last(&h), first(&hh))),
            },
            (Some(l), None) => match self.above {
                Beyond::Leave => Origin::Nothing,
                Beyond::Hold => Origin::Row(last(&l)),
                Beyond::Extrapolate => largest_below(&l).map_or(Origin::Nothing, |ll| Origin::Line(last(&ll), first(&l))),
            },
            (None, None) => Origin::Nothing,
        }
    }
    /// x - x0 against x1 - x
    fn nearer(&self, l: usize, r: usize, h: usize) -> Ordering {
        match (dist(&self.x(l), &self.x(r)), dist(&self.x(r), &self.x(h))) {
            (Some(a), Some(b)) => a.compare(&b),
            (None, None) => Ordering::Equal,
            (None, _) => Ordering::Greater,
            _ => Ordering::Less,
        }
    }
    /// (numerator, denominator > 0) of the line through the rows l and h at r; None if an index is infinite
    fn ratio(&self, l: usize, r: usize, h: usize, y0: &Dy, y1: &Dy) -> Option<(Dy, Dy)> {
        let (Ext::At(x0), Ext::At(x), Ext::At(x1)) = (self.x(l), self.x(r), self.x(h)) else { return None };
        Some((y0.mul(&x1.sub(&x)).add(&y1.mul(&x.sub(&x0))), x1.sub(&x0)))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Copy {
    Previous,
    Next,
    NearestLower,
    NearestUpper,
}

pub fn check_source(t: &Task, copy: Copy, out: &[i64]) -> Result<(), String> {
    if out.len() != t.missing.len() {
        return Err("length".into());
    }
    for (r, got) in out.iter().enumerate() {
        let want = match t.origin(r) {
            Origin::Nothing => -1,
            Origin::Row(s) => s as i64,
            Origin::Between(l, h) => {
                let low = match copy {
                    Copy::Previous => true,
                    Copy::Next => false,
                    Copy::NearestLower => t.nearer(l, r, h) != Ordering::Greater,
                    Copy::NearestUpper => t.nearer(l, r, h) == Ordering::Less,
                };
                (if low { l } else { h }) as i64
            }
            Origin::Line(..) => return Err("a copy cannot extrapolate".into()),
        };
        if want != *got {
            return Err(format!("row {r}: source {got}, must be {want}"));
        }
    }
    Ok(())
}

/// Is z the double nearest num / den (den > 0), ties to even, zeros signed as SPEC.md says?
pub fn is_rounded(num: &Dy, den: &Dy, z: f64) -> bool {
    if z.is_nan() {
        return false;
    }
    if num.zero() {
        return z.to_bits() == 0;
    }
    if z.is_sign_negative() != num.neg {
        return false;
    }
    let (n, bits) = (num.abs(), z.abs().to_bits());
    let two = Dy::int(2);
    // The double after the last one would be 2^1024.
    let value = |b: u64| if f64::from_bits(b).is_infinite() { Dy::float(2f64.powi(1023)).mul(&two) } else { Dy::float(f64::from_bits(b)) };
    let twice = n.mul(&two);
    let mid = |b: u64| value(b).add(&value(b + 1)).mul(den);
    let even = bits & 1 == 0;
    let above = bits == 0 || matches!((twice.compare(&mid(bits - 1)), even), (Ordering::Greater, _) | (Ordering::Equal, true));
    let below = z.is_infinite() || matches!((twice.compare(&mid(bits)), even), (Ordering::Less, _) | (Ordering::Equal, true));
    above && below
}

#[derive(Clone, Debug)]
pub enum Column {
    Float(Vec<f64>),
    Int(Vec<i64>),
}
impl Column {
    fn f(&self, r: usize) -> f64 {
        match self {
            Column::Float(v) => v[r],
            Column::Int(v) => v[r] as f64,
        }
    }
    fn exact(&self, r: usize) -> Dy {
        match self {
            Column::Float(v) => Dy::float(v[r]),
            Column::Int(v) => Dy::int(v[r] as i128),
        }
    }
}

/// `state`: 0 known, 1 filled, 2 missing
pub fn check_linear(t: &Task, y: &Column, out: &[f64], state: &[u8]) -> Result<(), String> {
    if out.len() != t.missing.len() || state.len() != out.len() {
        return Err("length".into());
    }
    for r in 0..out.len() {
        let bad = |w: &str| Err(format!("row {r}: {:?} (state {}): {w}", out[r], state[r]));
        let nothing = state[r] == 2 && out[r].is_nan();
        if t.group[r] >= 0 && !t.missing[r] {
            let same = out[r].to_bits() == y.f(r).to_bits() || (out[r].is_nan() && y.f(r).is_nan());
            if state[r] != 0 || !same {
                return bad("a known value changed");
            }
            continue;
        }
        let exactly = |v: f64| if v.is_nan() { nothing } else { state[r] == 1 && out[r].to_bits() == v.to_bits() };
        let (l, h, line) = match t.origin(r) {
            Origin::Nothing => {
                if !nothing {
                    return bad("must stay missing");
                }
                continue;
            }
            Origin::Row(s) => {
                if !exactly(y.f(s)) {
                    return bad("must be a copy");
                }
                continue;
            }
            Origin::Between(l, h) => (l, h, false),
            Origin::Line(l, h) => (l, h, true),
        };
        let (y0, y1) = (y.f(l), y.f(h));
        let finite = |r| matches!(t.x(r), Ext::At(_));
        if line && !(finite(l) && finite(r) && finite(h) && y0.is_finite() && y1.is_finite()) {
            if !nothing {
                return bad("no line, must stay missing");
            }
            continue;
        }
        let special = if !finite(l) && !finite(h) {
            Some(f64::NAN)
        } else if !finite(h) {
            Some(y0)
        } else if !finite(l) {
            Some(y1)
        } else if y0.is_nan() || y1.is_nan() || (y0.is_infinite() && y1 == -y0) {
            Some(f64::NAN)
        } else if y0.is_infinite() {
            Some(y0)
        } else if y1.is_infinite() {
            Some(y1)
        } else if y0.to_bits() == y1.to_bits() && matches!(y, Column::Float(_)) {
            Some(y0)
        } else {
            None
        };
        let ok = match special {
            Some(v) => exactly(v),
            None => {
                let (n, d) = t.ratio(l, r, h, &y.exact(l), &y.exact(h)).ok_or("index")?;
                state[r] == 1 && is_rounded(&n, &d, out[r])
            }
        };
        if !ok {
            return bad("not the nearest double");
        }
    }
    Ok(())
}

/// `round`: 0 down, 1 toward zero, 2 nearest with ties to even
pub fn check_int(t: &Task, y: &[i64], round: u8, out: &[i64], state: &[u8]) -> Result<(), String> {
    if out.len() != t.missing.len() || state.len() != out.len() {
        return Err("length".into());
    }
    for r in 0..out.len() {
        let known = t.group[r] >= 0 && !t.missing[r];
        let ok = match t.origin(r) {
            Origin::Nothing => state[r] == 2 && out[r] == 0,
            Origin::Row(s) => state[r] == u8::from(!known) && out[r] == y[s],
            Origin::Between(l, h) | Origin::Line(l, h) => {
                let (n, d) = t.ratio(l, r, h, &Dy::int(y[l] as i128), &Dy::int(y[h] as i128)).ok_or("index")?;
                let two = Dy::int(2);
                // Is z the wanted integer?
                let fits = |z: i128| {
                    let floor = |n: &Dy, z: i128| Dy::int(z).mul(&d).compare(n) != Ordering::Greater && n.compare(&Dy::int(z + 1).mul(&d)) == Ordering::Less;
                    match round {
                        0 => floor(&n, z),
                        1 => floor(&n.abs(), z.abs()) && (z == 0 || (z < 0) == n.neg),
                        _ => {
                            let (n2, lo, hi) = (n.mul(&two), Dy::int(2 * z - 1).mul(&d), Dy::int(2 * z + 1).mul(&d));
                            let (a, b) = (lo.compare(&n2), n2.compare(&hi));
                            a != Ordering::Greater && b != Ordering::Greater && (z % 2 == 0 || (a == Ordering::Less && b == Ordering::Less))
                        }
                    }
                };
                match state[r] {
                    1 => fits(out[r] as i128),
                    // Only extrapolation can leave i64, and then the exact value is beyond one of its ends.
                    2 => {
                        out[r] == 0
                            && (n.compare(&Dy::int(i64::MAX as i128).mul(&d)) == Ordering::Greater || n.compare(&Dy::int(i64::MIN as i128).mul(&d)) == Ordering::Less)
                            && !fits(i64::MAX as i128)
                            && !fits(i64::MIN as i128)
                    }
                    _ => false,
                }
            }
        };
        if !ok {
            return Err(format!("row {r}: {} (state {}) is wrong", out[r], state[r]));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task(m: &[u8]) -> Task {
        Task {
            missing: m.iter().map(|b| *b == 1).collect(),
            axis: Axis::Position,
            group: vec![0; m.len()],
            limit: None,
            forward: true,
            backward: false,
            inside: true,
            outside: true,
            gap: Gap::None,
            below: Beyond::Hold,
            above: Beyond::Hold,
            last_duplicate: true,
        }
    }

    #[test]
    fn copies_by_hand_and_every_single_change() {
        let mut t = task(&[1, 0, 1, 1, 1, 0, 1, 1]);
        t.limit = Some(2);
        for (copy, want) in [(Copy::Previous, [-1, 1, 1, 1, -1, 5, 5, 5]), (Copy::Next, [-1, 1, 5, 5, -1, 5, 5, 5]), (Copy::NearestUpper, [-1, 1, 1, 5, -1, 5, 5, 5])] {
            check_source(&t, copy, &want).unwrap();
            for i in 0..want.len() {
                for v in -2..9 {
                    let mut w = want;
                    w[i] = v;
                    assert_eq!(check_source(&t, copy, &w).is_ok(), v == want[i]);
                }
            }
            assert!(check_source(&t, copy, &want[..7]).is_err());
        }
    }

    #[test]
    fn lines_by_hand_and_broken_ones() {
        let t = task(&[0, 1, 1, 0, 1]);
        let y = Column::Float(vec![0.0, f64::NAN, f64::NAN, 1.0, f64::NAN]);
        let (good, state) = ([0.0, 1.0 / 3.0, 2.0 / 3.0, 1.0, 1.0], [0, 1, 1, 0, 1]);
        check_linear(&t, &y, &good, &state).unwrap();
        for i in 0..5 {
            for d in [1u64, u64::MAX, 1 << 63] {
                let mut w = good;
                w[i] = f64::from_bits(w[i].to_bits().wrapping_add(d));
                assert!(check_linear(&t, &y, &w, &state).is_err(), "{i} {d}");
            }
            for s in 0..3 {
                let mut st = state;
                st[i] = s;
                assert_eq!(check_linear(&t, &y, &good, &st).is_ok(), s == state[i]);
            }
        }
    }

    #[test]
    fn integers_by_hand_and_broken_ones() {
        let t = task(&[0, 1, 1, 0]);
        for (round, want) in [(0, [0, -2, -4, -5]), (1, [0, -1, -3, -5]), (2, [0, -2, -3, -5])] {
            check_int(&t, &[0, 9, 9, -5], round, &want, &[0, 1, 1, 0]).unwrap();
            for i in 0..4 {
                for d in [-1, 1] {
                    let mut w = want;
                    w[i] += d;
                    assert!(check_int(&t, &[0, 9, 9, -5], round, &w, &[0, 1, 1, 0]).is_err());
                }
            }
        }
    }

    #[test]
    fn rounding_at_the_ends() {
        let q = |a: f64, b: f64, z: f64| is_rounded(&Dy::float(a), &Dy::float(b), z);
        assert!(q(5e-324, 2.0, 0.0) && !q(5e-324, 2.0, 5e-324) && !q(5e-324, 2.0, -0.0));
        assert!(q(1.5e-323, 2.0, 1e-323) && !q(1.5e-323, 2.0, 5e-324)); // a tie between 1 and 2 units
        assert!(q(-5e-324, 4.0, -0.0) && !q(-5e-324, 4.0, 0.0));
        assert!(q(f64::MAX, 0.5, f64::INFINITY) && !q(f64::MAX, 0.5, f64::MAX) && !q(f64::MAX, 1.0, f64::INFINITY) && q(f64::MAX, 1.0, f64::MAX));
        assert!(q(1.0, 3.0, 1.0 / 3.0) && !q(1.0, 3.0, f64::from_bits((1.0f64 / 3.0).to_bits() + 1)));
    }
}
