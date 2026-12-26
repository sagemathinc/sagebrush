//! Checked allocation, loops with cancel checks, sorting and selection.
use crate::{Cancel, Cells, Column, Data, Error, Values};
use std::cmp::Ordering;

/// Steps between two cancel checks.
pub const STEP: usize = 1 << 16;
/// Slices up to this length go to the standard library's sort and selection in one piece.
const PIECE: usize = 1 << 16;

pub fn filled<T: Clone>(n: usize, v: T) -> Result<Vec<T>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    out.resize(n, v);
    Ok(out)
}

pub fn with_room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(out)
}

pub fn push<T>(v: &mut Vec<T>, x: T) -> Result<(), Error> {
    if v.len() == v.capacity() {
        v.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
    }
    v.push(x);
    Ok(())
}

/// f(0), ..., f(n-1) with cancel checks.
#[inline(always)]
pub fn rows(n: usize, cancel: Cancel, mut f: impl FnMut(usize)) -> Result<(), Error> {
    let mut a = 0;
    while a < n {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let b = n.min(a + STEP);
        for i in a..b {
            f(i);
        }
        a = b;
    }
    Ok(())
}

/// Counts work done in uneven portions and asks `cancel` when enough has piled up.
pub struct Ticker<'a> {
    left: usize,
    cancel: Cancel<'a>,
}

impl<'a> Ticker<'a> {
    pub fn new(cancel: Cancel<'a>) -> Self {
        Ticker { left: 0, cancel }
    }
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        if self.left < work {
            // the work about to be done counts as well
            self.left = STEP.saturating_sub(work);
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        } else {
            self.left -= work;
        }
        Ok(())
    }
}

/// Sorts by a total order; pieces by the standard library, then merges with cancel checks.
pub fn sort_by<T: Copy>(v: &mut [T], cmp: impl Fn(&T, &T) -> Ordering, cancel: Cancel) -> Result<(), Error> {
    let n = v.len();
    if n <= PIECE {
        v.sort_unstable_by(&cmp);
        return Ok(());
    }
    for c in v.chunks_mut(PIECE) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        c.sort_unstable_by(&cmp);
    }
    let mut buf: Vec<T> = with_room(n)?;
    let mut t = Ticker::new(cancel);
    let mut w = PIECE;
    while w < n {
        buf.clear();
        let mut a = 0;
        while a < n {
            let m = n.min(a.saturating_add(w));
            let b = n.min(m.saturating_add(w));
            let (mut i, mut j) = (a, m);
            while i < m && j < b {
                if cmp(&v[j], &v[i]) == Ordering::Less {
                    buf.push(v[j]);
                    j += 1;
                } else {
                    buf.push(v[i]);
                    i += 1;
                }
                t.tick(1)?;
            }
            buf.extend_from_slice(&v[i..m]);
            buf.extend_from_slice(&v[j..b]);
            a = b;
        }
        v.copy_from_slice(&buf);
        w = w.saturating_mul(2);
    }
    Ok(())
}

/// The k-th smallest (k < v.len()); afterwards everything before position k is <= it and everything after is >= it.
pub fn select(v: &mut [u64], k: usize, cancel: Cancel) -> Result<u64, Error> {
    let (mut lo, mut hi) = (0, v.len());
    let mut rounds = 0;
    while hi - lo > PIECE {
        rounds += 1;
        if rounds > 40 {
            sort_by(&mut v[lo..hi], |a, b| a.cmp(b), cancel)?;
            return Ok(v[k]);
        }
        // pivot: the median of 1001 cells spread evenly
        let step = (hi - lo) / 1001;
        let mut s = [0u64; 1001];
        for (i, x) in s.iter_mut().enumerate() {
            *x = v[lo + i * step];
        }
        let p = *s.select_nth_unstable(500).1;
        // [lo, a) < p, [a, i) == p, [b, hi) > p
        let (mut a, mut i, mut b) = (lo, lo, hi);
        let mut left = 0;
        while i < b {
            if left == 0 {
                if cancel() {
                    return Err(Error::Cancelled);
                }
                left = STEP;
            }
            left -= 1;
            match v[i].cmp(&p) {
                Ordering::Less => {
                    v.swap(a, i);
                    a += 1;
                    i += 1;
                }
                Ordering::Equal => i += 1,
                Ordering::Greater => {
                    b -= 1;
                    v.swap(i, b);
                }
            }
        }
        if k < a {
            hi = a;
        } else if k >= b {
            lo = b;
        } else {
            return Ok(p);
        }
    }
    Ok(*v[lo..hi].select_nth_unstable(k - lo).1)
}

/// A number type of a value column.
pub trait Num: Copy + PartialOrd {
    const ZERO: Self;
    fn missing(self) -> bool;
    /// An order preserving code; equal cells (-0.0 and 0.0) have equal codes.
    fn code(self) -> u64;
    fn decode(c: u64) -> Self;
    fn data(v: Vec<Self>) -> Data;
}

const TOP: u64 = 1 << 63;

impl Num for i64 {
    const ZERO: i64 = 0;
    fn missing(self) -> bool {
        false
    }
    #[inline]
    fn code(self) -> u64 {
        self as u64 ^ TOP
    }
    #[inline]
    fn decode(c: u64) -> i64 {
        (c ^ TOP) as i64
    }
    fn data(v: Vec<i64>) -> Data {
        Data::I64(v)
    }
}

impl Num for f64 {
    const ZERO: f64 = 0.0;
    #[inline]
    fn missing(self) -> bool {
        self.is_nan()
    }
    #[inline]
    fn code(self) -> u64 {
        if self == 0.0 {
            return TOP;
        }
        if self.is_nan() {
            return u64::MAX;
        }
        let b = self.to_bits();
        if b & TOP != 0 {
            !b
        } else {
            b | TOP
        }
    }
    #[inline]
    fn decode(c: u64) -> f64 {
        f64::from_bits(if c & TOP != 0 { c ^ TOP } else { !c })
    }
    fn data(v: Vec<f64>) -> Data {
        Data::F64(v)
    }
}

/// A typed view of a value column.
#[derive(Clone, Copy)]
pub struct View<'a, T> {
    pub x: &'a [T],
    pub ok: Option<&'a [bool]>,
}

impl<T: Num> View<'_, T> {
    #[inline(always)]
    pub fn get(&self, i: usize) -> Option<T> {
        if let Some(ok) = self.ok {
            if !ok[i] {
                return None;
            }
        }
        let v = self.x[i];
        if v.missing() {
            None
        } else {
            Some(v)
        }
    }
}

pub fn check_len(n: usize, got: usize) -> Result<(), Error> {
    if n == got {
        Ok(())
    } else {
        Err(Error::Length { expected: n, got })
    }
}

/// A value column with bool turned into 0/1.
pub enum Typed<'a> {
    I(std::borrow::Cow<'a, [i64]>, bool),
    F(&'a [f64]),
}

pub fn typed<'a>(v: &Values<'a>, n: usize, cancel: Cancel) -> Result<Typed<'a>, Error> {
    if let Some(ok) = v.valid {
        check_len(n, ok.len())?;
    }
    Ok(match v.cells {
        Cells::I64(x) => {
            check_len(n, x.len())?;
            Typed::I(x.into(), false)
        }
        Cells::F64(x) => {
            check_len(n, x.len())?;
            Typed::F(x)
        }
        Cells::Bool(x) => {
            check_len(n, x.len())?;
            let mut y = with_room(n)?;
            rows(n, cancel, |i| y.push(x[i] as i64))?;
            Typed::I(y.into(), true)
        }
    })
}

/// Runs `$body` with `$v` bound to the view of either type, giving back bools as bools.
macro_rules! with_view {
    ($values:expr, $n:expr, $cancel:expr, $v:ident => $body:expr) => {{
        let values = $values;
        match crate::util::typed(&values, $n, $cancel)? {
            crate::util::Typed::I(x, b) => {
                let $v = crate::util::View { x: &x[..], ok: values.valid };
                let c = $body;
                if b {
                    crate::util::back_to_bool(c, $cancel)?
                } else {
                    c
                }
            }
            crate::util::Typed::F(x) => {
                let $v = crate::util::View { x, ok: values.valid };
                $body
            }
        }
    }};
}
pub(crate) use with_view;

pub fn back_to_bool(c: Column, cancel: Cancel) -> Result<Column, Error> {
    let Data::I64(v) = &c.data else { return Ok(c) };
    let mut out = with_room(v.len())?;
    rows(v.len(), cancel, |i| out.push(v[i] != 0))?;
    Ok(Column { data: Data::Bool(out), valid: c.valid })
}

/// An f64 column: NaN is missing.
pub fn floats(v: Vec<f64>, cancel: Cancel) -> Result<Column, Error> {
    let mut valid = with_room(v.len())?;
    rows(v.len(), cancel, |i| valid.push(!v[i].is_nan()))?;
    Ok(Column { data: Data::F64(v), valid })
}

/// A column of cells and their flags, of the same length; missing floats become NaN.
pub fn column<T: Num>(v: Vec<T>, valid: Vec<bool>, cancel: Cancel) -> Result<Column, Error> {
    let mut data = T::data(v);
    if let Data::F64(v) = &mut data {
        rows(valid.len(), cancel, |i| {
            if !valid[i] {
                v[i] = f64::NAN;
            }
        })?;
    }
    Ok(Column { data, valid })
}
