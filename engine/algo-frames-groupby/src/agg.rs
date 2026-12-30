//! One value per group.
use crate::group::{distinct_pairs, scatter, Grouping, NO_ROW};
use crate::num::{frexp, ldexp, lerp, pow2, ratio, split_int, two_prod, two_sum, Acc, Dd};
use crate::util::{back_to_bool, column, filled, floats, rows, select, sort_by, with_room, with_view, Num, Ticker, View};
use crate::{Cancel, Column, Data, Error, Values};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Agg {
    /// Rows, missing or not.
    Size,
    /// Valid cells.
    Count,
    Sum,
    Prod,
    Mean,
    Var { ddof: u32 },
    Sd { ddof: u32 },
    Min,
    Max,
    IdxMin,
    IdxMax,
    First,
    Last,
    /// The k-th valid cell from 0, or from the end for k < 0.
    Nth(i64),
    /// The cell in the k-th row of the group, missing or not.
    NthRow(i64),
    Any,
    All,
    Median,
    /// Type 7: linear interpolation at (count - 1) p.
    Quantile(f64),
    Nunique,
    Mode,
    /// The adjusted Fisher-Pearson coefficient G1.
    Skew,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct AggOptions {
    /// A missing cell makes the group's result missing.
    pub propagate: bool,
    /// Fewer valid cells than this make the group's result missing.
    pub min_count: usize,
}

/// What a pass over the rows collects for a group.
#[derive(Clone, Copy)]
pub(crate) struct State<S> {
    /// valid cells
    pub c: u32,
    pub miss: bool,
    pub s: S,
}

impl<S> State<S> {
    pub fn allowed(&self, o: &AggOptions) -> bool {
        !(o.propagate && self.miss) && self.c as usize >= o.min_count
    }
}

/// One pass in row order; `step(state, value, row, valid cells before it)`.
pub(crate) fn fold<T: Num, S: Clone>(g: &Grouping, v: View<T>, init: S, cancel: Cancel, mut step: impl FnMut(&mut S, T, usize, u32)) -> Result<Vec<State<S>>, Error> {
    let mut st = filled(g.groups(), State { c: 0, miss: false, s: init })?;
    let ids = g.ids();
    rows(ids.len(), cancel, |i| {
        let k = ids[i];
        if k >= 0 {
            let a = &mut st[k as usize];
            match v.get(i) {
                Some(x) => {
                    step(&mut a.s, x, i, a.c);
                    a.c += 1;
                }
                None => a.miss = true,
            }
        }
    })?;
    Ok(st)
}

/// A column from the states; `f` gives None for missing.
fn finish<S, T: Num>(st: &[State<S>], o: &AggOptions, cancel: Cancel, mut f: impl FnMut(&State<S>, usize) -> Option<T>) -> Result<Column, Error> {
    let mut out = with_room(st.len())?;
    let mut valid = with_room(st.len())?;
    rows(st.len(), cancel, |g| {
        let r = if st[g].allowed(o) { f(&st[g], g).filter(|x| !x.missing()) } else { None };
        valid.push(r.is_some());
        out.push(r.unwrap_or(T::ZERO));
    })?;
    column(out, valid, cancel)
}

/// Neumaier's sum with infinite cells kept apart; cells are multiplied by `f`.
#[derive(Clone, Copy, Default)]
pub(crate) struct Run {
    acc: Acc,
    pos: bool,
    neg: bool,
}

/// 2^-64, for groups whose partial sums overflow.
pub(crate) const DOWN: f64 = 1.0 / 18446744073709551616.0;

impl Run {
    #[inline(always)]
    pub fn step(&mut self, x: f64, f: f64) {
        if x.is_infinite() {
            self.pos |= x > 0.0;
            self.neg |= x < 0.0;
        } else {
            self.acc.add(x * f);
        }
    }
    pub fn infinite(&self) -> bool {
        self.pos || self.neg
    }
    #[inline(always)]
    pub fn value(&self) -> f64 {
        match (self.pos, self.neg) {
            (false, false) => self.acc.value(),
            (true, true) => f64::NAN,
            (true, false) => f64::INFINITY,
            (false, true) => f64::NEG_INFINITY,
        }
    }
    #[inline(always)]
    pub fn overflowed(&self) -> bool {
        !self.infinite() && !self.acc.value().is_finite()
    }
}

/// Runs the groups whose partial sums overflowed again, on cells times [`DOWN`]; tells which.
fn rescue<S: Clone>(g: &Grouping, v: View<f64>, st: &mut [State<S>], run: impl Fn(&mut S) -> &mut Run, cancel: Cancel) -> Result<Option<Vec<bool>>, Error> {
    let mut bad = None;
    let mut t = Ticker::new(cancel);
    for (k, s) in st.iter_mut().enumerate() {
        t.tick(1)?;
        let r = run(&mut s.s);
        if r.overflowed() {
            *r = Run::default();
            if bad.is_none() {
                bad = Some(filled(g.groups(), false)?);
            }
            if let Some(b) = &mut bad {
                b[k] = true;
            }
        }
    }
    if let Some(b) = &bad {
        rows(g.rows(), cancel, |i| {
            let k = g.ids()[i];
            if k >= 0 && b[k as usize] {
                if let Some(x) = v.get(i) {
                    run(&mut st[k as usize].s).step(x, DOWN);
                }
            }
        })?;
    }
    Ok(bad)
}

fn up(bad: &Option<Vec<bool>>, g: usize) -> f64 {
    if bad.as_ref().is_some_and(|b| b[g]) {
        1.0 / DOWN
    } else {
        1.0
    }
}

/// A product as (h + l) 2^e, with zeros and infinities kept apart.
#[derive(Clone, Copy)]
pub(crate) struct Prod {
    h: f64,
    l: f64,
    e: i64,
    zero: bool,
    inf: bool,
}

impl Prod {
    pub const ONE: Prod = Prod { h: 1.0, l: 0.0, e: 0, zero: false, inf: false };
    #[inline]
    pub fn step(&mut self, x: f64) {
        if x == 0.0 || x.is_infinite() {
            self.zero |= x == 0.0;
            self.inf |= x != 0.0;
            self.h *= x.signum();
            self.l *= x.signum();
            return;
        }
        let (m, e) = frexp(x);
        let (p, q) = two_prod(self.h, m);
        self.l = self.l * m + q;
        self.h = p;
        self.e += e;
        if p.abs() >= 2.0 {
            self.h *= 0.5;
            self.l *= 0.5;
            self.e += 1;
        }
    }
    pub fn value(&self) -> f64 {
        match (self.zero, self.inf) {
            (true, true) => f64::NAN,
            (true, false) => 0f64.copysign(self.h),
            (false, true) => f64::INFINITY.copysign(self.h),
            (false, false) => ldexp(self.h + self.l, self.e),
        }
    }
}

/// An integer product; sizes never shrink without a 0, so once it is above 2^63 it stays outside i64.
#[derive(Clone, Copy)]
pub(crate) struct IntProd {
    p: i128,
    zero: bool,
}

impl IntProd {
    pub const ONE: IntProd = IntProd { p: 1, zero: false };
    #[inline]
    pub fn step(&mut self, x: i64) {
        if x == 0 {
            self.zero = true;
        } else if self.p.unsigned_abs() <= 1 << 63 {
            self.p *= x as i128;
        }
    }
    /// None: outside i64.
    pub fn value(&self) -> Option<i64> {
        if self.zero {
            Some(0)
        } else {
            i64::try_from(self.p).ok()
        }
    }
}

/// Sums, products and moments, which differ between integers and floats.
pub(crate) trait Arith: Num {
    type Centre: Copy + Default;
    fn sum(g: &Grouping, v: View<Self>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error>;
    fn mean(g: &Grouping, v: View<Self>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error>;
    fn prod(g: &Grouping, v: View<Self>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error>;
    fn centres(g: &Grouping, v: View<Self>, cancel: Cancel) -> Result<Vec<State<Mid<Self::Centre>>>, Error>;
    /// (x - centre) times the scale, exactly as a sum of two doubles.
    fn dev(self, c: &Self::Centre) -> (f64, f64);
    /// (a + b)/2 for a <= b.
    fn mid(a: Self, b: Self) -> f64;
    /// a + t (b - a) for a <= b.
    fn between(a: Self, b: Self, t: f64) -> f64;
}

/// A centre near the mean, and what is known about the group.
#[derive(Clone, Copy, Default)]
pub(crate) struct Mid<C> {
    pub at: C,
    /// all cells equal
    pub constant: bool,
    /// has an infinite cell
    pub infinite: bool,
    /// deviations are multiplied by 2^-k
    pub k: i64,
}

/// The smallest group with an integer overflow, if any.
fn no_overflow(bad: Option<usize>, c: Column) -> Result<Column, Error> {
    match bad {
        Some(group) => Err(Error::Overflow { group }),
        None => Ok(c),
    }
}

impl Arith for i64 {
    type Centre = i64;
    fn sum(g: &Grouping, v: View<i64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let st = fold(g, v, 0i128, cancel, |s, x, _, _| *s += x as i128)?;
        let mut bad = None;
        let c = finish(&st, o, cancel, |s, k| {
            let r = i64::try_from(s.s).ok();
            if r.is_none() {
                bad = bad.or(Some(k));
            }
            r
        })?;
        no_overflow(bad, c)
    }
    fn mean(g: &Grouping, v: View<i64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let st = fold(g, v, 0i128, cancel, |s, x, _, _| *s += x as i128)?;
        finish(&st, o, cancel, |s, _| (s.c > 0).then(|| ratio(s.s, s.c as u64)))
    }
    fn prod(g: &Grouping, v: View<i64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let st = fold(g, v, IntProd::ONE, cancel, |s, x, _, _| s.step(x))?;
        let mut bad = None;
        let c = finish(&st, o, cancel, |s, k| {
            let r = s.s.value();
            if r.is_none() {
                bad = bad.or(Some(k));
            }
            r
        })?;
        no_overflow(bad, c)
    }
    fn centres(g: &Grouping, v: View<i64>, cancel: Cancel) -> Result<Vec<State<Mid<i64>>>, Error> {
        let st = fold(g, v, (0i128, i64::MAX, i64::MIN), cancel, |s, x, _, _| *s = (s.0 + x as i128, s.1.min(x), s.2.max(x)))?;
        let mut out = with_room(st.len())?;
        rows(st.len(), cancel, |k| {
            let s = &st[k];
            let at = s.s.0.div_euclid(s.c.max(1) as i128) as i64;
            out.push(State { c: s.c, miss: s.miss, s: Mid { at, constant: s.s.1 == s.s.2, infinite: false, k: 0 } });
        })?;
        Ok(out)
    }
    #[inline(always)]
    fn dev(self, c: &i64) -> (f64, f64) {
        match self.checked_sub(*c) {
            Some(d) if d.unsigned_abs() < 1 << 53 => (d as f64, 0.0),
            _ => split_int(self as i128 - *c as i128),
        }
    }
    fn mid(a: i64, b: i64) -> f64 {
        ratio(a as i128 + b as i128, 2)
    }
    fn between(a: i64, b: i64, t: f64) -> f64 {
        let (h, l) = split_int(b as i128 - a as i128);
        let (p, q) = two_prod(h, t);
        let (x, y) = split_int(a as i128);
        Dd::new(x, y).add(Dd::new(p, q + l * t)).value()
    }
}

impl Arith for f64 {
    /// scale 2^-k, scaled centre
    type Centre = (f64, f64);
    fn sum(g: &Grouping, v: View<f64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let mut st = fold(g, v, Run::default(), cancel, |s, x, _, _| s.step(x, 1.0))?;
        let bad = rescue(g, v, &mut st, |s| s, cancel)?;
        finish(&st, o, cancel, |s, k| Some(s.s.value() * up(&bad, k)))
    }
    fn mean(g: &Grouping, v: View<f64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let mut st = fold(g, v, Run::default(), cancel, |s, x, _, _| s.step(x, 1.0))?;
        let bad = rescue(g, v, &mut st, |s| s, cancel)?;
        finish(&st, o, cancel, |s, k| (s.c > 0).then(|| s.s.value() / s.c as f64 * up(&bad, k)))
    }
    fn prod(g: &Grouping, v: View<f64>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
        let st = fold(g, v, Prod::ONE, cancel, |s, x, _, _| s.step(x))?;
        finish(&st, o, cancel, |s, _| Some(s.s.value()))
    }
    fn centres(g: &Grouping, v: View<f64>, cancel: Cancel) -> Result<Vec<State<Mid<(f64, f64)>>>, Error> {
        let init = (Run::default(), f64::INFINITY, f64::NEG_INFINITY);
        let mut st = fold(g, v, init, cancel, |s, x, _, _| {
            s.0.step(x, 1.0);
            s.1 = s.1.min(x);
            s.2 = s.2.max(x);
        })?;
        let bad = rescue(g, v, &mut st, |s| &mut s.0, cancel)?;
        let mut out = with_room(st.len())?;
        rows(st.len(), cancel, |j| {
            let State { c, miss, s: (run, lo, hi) } = st[j];
            let mut mid = Mid { at: (1.0, 0.0), constant: lo == hi, infinite: run.infinite(), k: 0 };
            let top = lo.abs().max(hi.abs());
            if c > 0 && !mid.infinite && top > 0.0 {
                let k = frexp(top).1.clamp(-1000, 1000);
                let f = pow2(-k as i32);
                let mean = (run.value() / c as f64 * up(&bad, j)).max(lo).min(hi);
                mid.k = k;
                mid.at = (f, mean * f);
            }
            out.push(State { c, miss, s: mid });
        })?;
        Ok(out)
    }
    #[inline(always)]
    fn dev(self, c: &(f64, f64)) -> (f64, f64) {
        two_sum(self * c.0, -c.1)
    }
    fn mid(a: f64, b: f64) -> f64 {
        let s = a + b;
        if s.is_finite() || a.is_infinite() || b.is_infinite() {
            s / 2.0
        } else {
            a / 2.0 + b / 2.0
        }
    }
    fn between(a: f64, b: f64, t: f64) -> f64 {
        lerp(a, b, t)
    }
}

/// Scaled central moments of a group.
#[derive(Clone, Copy, Default)]
pub(crate) struct Moments<C> {
    pub mid: Mid<C>,
    /// sum of the deviations from the centre over the count
    pub shift: Dd,
    /// sum (x - mean)^2
    pub s2: Dd,
    /// sum (x - mean)^3
    pub s3: Dd,
}

impl<C> Moments<C> {
    pub fn usable(&self) -> bool {
        !self.mid.infinite
    }
    /// S/(c - ddof), scaled by 4^-k.
    pub fn var(&self, c: u32, ddof: u32) -> Option<f64> {
        (self.usable() && c > ddof).then(|| self.s2.div((c - ddof) as f64).value().max(0.0))
    }
}

/// Chan, Golub and LeVeque (1.7) on deviations held as pairs of doubles.
pub(crate) fn moments<T: Arith>(g: &Grouping, v: View<T>, third: bool, cancel: Cancel) -> Result<Vec<State<Moments<T::Centre>>>, Error> {
    let mids = T::centres(g, v, cancel)?;
    let ids = g.ids();
    let mut sums = filled(g.groups(), [Acc::default(); 3])?;
    rows(ids.len(), cancel, |i| {
        let k = ids[i];
        if k < 0 {
            return;
        }
        if let Some(x) = v.get(i) {
            let k = k as usize;
            if mids[k].s.infinite {
                return;
            }
            let (d, e) = x.dev(&mids[k].s.at);
            let (p, q) = two_prod(d, d);
            let low = q + (2.0 * d + e) * e;
            let a = &mut sums[k];
            a[0].add2(d, e);
            a[1].add2(p, low);
            if third {
                let (c, r) = two_prod(p, d);
                a[2].add2(c, r + (p * e + low * d));
            }
        }
    })?;
    let mut out = with_room(g.groups())?;
    rows(g.groups(), cancel, |j| {
        let State { c, miss, s: mid } = mids[j];
        let mut m = Moments { mid, shift: Dd::default(), s2: Dd::default(), s3: Dd::default() };
        if c > 0 && !mid.infinite && !mid.constant {
            let n = Dd::new(c as f64, 0.0);
            let [a, b, t] = sums[j].map(Acc::dd);
            m.shift = a.div(c as f64);
            let sq = m.shift.mul(m.shift).mul(n);
            m.s2 = b.add(sq.neg());
            // sum (y - h)^3 = sum y^3 - 3 h sum y^2 + 2 c h^3, h the mean of y
            let three = m.shift.mul(b).mul(Dd::new(3.0, 0.0));
            m.s3 = t.add(three.neg()).add(sq.mul(m.shift).mul(Dd::new(2.0, 0.0)));
        }
        out.push(State { c, miss, s: m });
    })?;
    Ok(out)
}

/// The value at a target position among the valid cells.
fn at_position<T: Num>(g: &Grouping, v: View<T>, k: i64, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    let back = if k < 0 { Some(fold(g, v, (), cancel, |_, _, _, _| ())?) } else { None };
    let mut cur = with_room(g.groups())?;
    rows(g.groups(), cancel, |j| {
        cur.push(match &back {
            None => k,
            Some(b) => b[j].c as i64 + k.max(-(1 << 40)),
        })
    })?;
    let ids = g.ids();
    let st = fold(g, v, T::ZERO, cancel, |s, x, i, c| {
        if cur[ids[i] as usize] == c as i64 {
            *s = x;
        }
    })?;
    finish(&st, o, cancel, |s, j| (cur[j] >= 0 && cur[j] < s.c as i64).then_some(s.s))
}

fn at_row<T: Num>(g: &Grouping, v: View<T>, k: i64, cancel: Cancel) -> Result<Column, Error> {
    let r = crate::group::ragged(g, cancel)?;
    let mut out = with_room(g.groups())?;
    let mut valid = with_room(g.groups())?;
    rows(g.groups(), cancel, |j| {
        let slice = &r.perm[r.offsets[j]..r.offsets[j + 1]];
        let at = if k < 0 { (slice.len() as i64).checked_add(k) } else { Some(k) };
        let x = at.and_then(|a| usize::try_from(a).ok()).and_then(|a| slice.get(a)).and_then(|&i| v.get(i as usize));
        valid.push(x.is_some());
        out.push(x.unwrap_or(T::ZERO));
    })?;
    column(out, valid, cancel)
}

/// The groups with a missing cell and their counts of valid ones.
fn plain<T: Num>(g: &Grouping, v: View<T>, cancel: Cancel) -> Result<Vec<State<()>>, Error> {
    fold(g, v, (), cancel, |_, _, _, _| ())
}

fn gather<T: Num>(g: &Grouping, v: View<T>, cancel: Cancel) -> Result<(Vec<usize>, Vec<u64>), Error> {
    scatter(g, |i| v.get(i).map(T::code), cancel)
}

/// Sorts each group's cells.
fn sort_groups<T: Copy>(offsets: &[usize], cells: &mut [T], cmp: impl Fn(&T, &T) -> std::cmp::Ordering, cancel: Cancel) -> Result<(), Error> {
    let mut t = Ticker::new(cancel);
    for w in offsets.windows(2) {
        t.tick(w[1] - w[0] + 1)?;
        if w[1] - w[0] > 1 {
            sort_by(&mut cells[w[0]..w[1]], &cmp, cancel)?;
        }
    }
    Ok(())
}

/// Where the p-quantile of c > 0 cells lies: position and weight of the next one.
fn place(c: usize, p: f64) -> (usize, f64) {
    let h = (c - 1) as f64 * p;
    let j = (h.floor() as usize).min(c - 1);
    (j, h - j as f64)
}

/// a + t (b - a) for the cells with these codes; a zero is +0.0, also when a negative value underflows.
fn blend<T: Arith>(a: u64, b: u64, t: f64) -> f64 {
    let (a, b) = (T::decode(a), T::decode(b));
    let x = if t == 0.5 { T::mid(a, b) } else { T::between(a, b, t) };
    x + 0.0
}

fn good_p(p: f64) -> Result<(), Error> {
    if (0.0..=1.0).contains(&p) {
        Ok(())
    } else {
        Err(Error::BadProbability)
    }
}

fn quantile<T: Arith>(g: &Grouping, v: View<T>, p: f64, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    good_p(p)?;
    let st = plain(g, v, cancel)?;
    let (off, mut cells) = gather(g, v, cancel)?;
    let mut out = filled(g.groups(), f64::NAN)?;
    let mut t = Ticker::new(cancel);
    for (k, r) in out.iter_mut().enumerate() {
        let s = &mut cells[off[k]..off[k + 1]];
        t.tick(s.len() + 1)?;
        if s.is_empty() || !st[k].allowed(o) {
            continue;
        }
        let (j, w) = place(s.len(), p);
        let a = select(s, j, cancel)?;
        let mut b = a;
        if w > 0.0 {
            // everything after position j is at least a: the next order statistic is the least of it
            b = u64::MAX;
            rows(s.len() - j - 1, cancel, |i| b = b.min(s[j + 1 + i]))?;
        }
        *r = blend::<T>(a, b, w);
    }
    floats(out, cancel)
}

/// Quantiles (type 7) for several probabilities, one column each, from one sort.
pub fn quantiles(g: &Grouping, v: Values, ps: &[f64], o: &AggOptions, cancel: Cancel) -> Result<Vec<Column>, Error> {
    let mut t = Ticker::new(cancel);
    for &p in ps {
        t.tick(1)?;
        good_p(p)?;
    }
    match crate::util::typed(&v, g.rows(), cancel)? {
        crate::util::Typed::I(x, _) => many(g, View { x: &x, ok: v.valid }, ps, o, cancel),
        crate::util::Typed::F(x) => many(g, View { x, ok: v.valid }, ps, o, cancel),
    }
}

fn many<T: Arith>(g: &Grouping, v: View<T>, ps: &[f64], o: &AggOptions, cancel: Cancel) -> Result<Vec<Column>, Error> {
    let st = plain(g, v, cancel)?;
    let (off, mut cells) = gather(g, v, cancel)?;
    sort_groups(&off, &mut cells, u64::cmp, cancel)?;
    let mut all = with_room(ps.len())?;
    let mut t = Ticker::new(cancel);
    for &p in ps {
        t.tick(1)?;
        let mut out = filled(g.groups(), f64::NAN)?;
        rows(g.groups(), cancel, |k| {
            let s = &cells[off[k]..off[k + 1]];
            if !s.is_empty() && st[k].allowed(o) {
                let (j, w) = place(s.len(), p);
                out[k] = blend::<T>(s[j], s[(j + 1).min(s.len() - 1)], w);
            }
        })?;
        all.push(floats(out, cancel)?);
    }
    Ok(all)
}

/// The most frequent value of each group (the smallest among ties) and how often it occurs (0 where missing).
pub fn mode(g: &Grouping, v: Values, o: &AggOptions, cancel: Cancel) -> Result<(Column, Vec<i64>), Error> {
    let mut counts = filled(g.groups(), 0i64)?;
    let c = with_view!(v, g.rows(), cancel, v => modes(g, v, o, &mut counts, cancel)?);
    Ok((c, counts))
}

fn modes<T: Num>(g: &Grouping, v: View<T>, o: &AggOptions, counts: &mut [i64], cancel: Cancel) -> Result<Column, Error> {
    let st = plain(g, v, cancel)?;
    let (off, mut cells) = gather(g, v, cancel)?;
    sort_groups(&off, &mut cells, u64::cmp, cancel)?;
    let mut t = Ticker::new(cancel);
    let mut best = filled(g.groups(), 0u64)?;
    for k in 0..g.groups() {
        let s = &cells[off[k]..off[k + 1]];
        t.tick(s.len() + 1)?;
        if !st[k].allowed(o) {
            continue;
        }
        let mut run = 0;
        for (j, &x) in s.iter().enumerate() {
            run = if j > 0 && s[j - 1] == x { run + 1 } else { 1 };
            if run > counts[k] {
                counts[k] = run;
                best[k] = x;
            }
            if j % (1 << 16) == (1 << 16) - 1 && cancel() {
                return Err(Error::Cancelled);
            }
        }
    }
    finish(&st, o, cancel, |s, k| (s.c > 0).then(|| T::decode(best[k])))
}

/// One value per group.
pub fn aggregate(g: &Grouping, v: Values, agg: Agg, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    if agg == Agg::Mode {
        return Ok(mode(g, v, o, cancel)?.0);
    }
    // these keep the column's type (bool stays bool)
    if matches!(agg, Agg::Min | Agg::Max | Agg::First | Agg::Last | Agg::Nth(_) | Agg::NthRow(_)) {
        return Ok(with_view!(v, g.rows(), cancel, v => pick(g, v, agg, o, cancel)?));
    }
    match crate::util::typed(&v, g.rows(), cancel)? {
        crate::util::Typed::I(x, _) => numeric(g, View { x: &x, ok: v.valid }, agg, o, cancel),
        crate::util::Typed::F(x) => numeric(g, View { x, ok: v.valid }, agg, o, cancel),
    }
}

/// The first row with the smallest (or largest) cell of each group.
fn extreme<T: Num>(g: &Grouping, v: View<T>, largest: bool, cancel: Cancel) -> Result<Vec<State<(T, u32)>>, Error> {
    fold(g, v, (T::ZERO, NO_ROW), cancel, |s, x, i, _| {
        if s.1 == NO_ROW || if largest { x > s.0 } else { x < s.0 } {
            *s = (x, i as u32);
        }
    })
}

fn pick<T: Num>(g: &Grouping, v: View<T>, agg: Agg, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    match agg {
        Agg::NthRow(k) => at_row(g, v, k, cancel),
        Agg::Nth(k) => at_position(g, v, k, o, cancel),
        Agg::First | Agg::Last => {
            let last = agg == Agg::Last;
            let st = fold(g, v, T::ZERO, cancel, |s, x, _, c| {
                if last || c == 0 {
                    *s = x;
                }
            })?;
            finish(&st, o, cancel, |s, _| (s.c > 0).then_some(s.s))
        }
        _ => {
            let st = extreme(g, v, agg == Agg::Max, cancel)?;
            finish(&st, o, cancel, |s, _| (s.c > 0).then_some(s.s.0))
        }
    }
}

fn numeric<T: Arith>(g: &Grouping, v: View<T>, agg: Agg, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    let all = AggOptions::default();
    match agg {
        Agg::Size => {
            let mut size = filled(g.groups(), 0i64)?;
            rows(g.rows(), cancel, |i| {
                if g.ids()[i] >= 0 {
                    size[g.ids()[i] as usize] += 1;
                }
            })?;
            let valid = filled(size.len(), true)?;
            Ok(Column { data: Data::I64(size), valid })
        }
        Agg::Count => finish(&plain(g, v, cancel)?, &all, cancel, |s, _| Some(s.c as i64)),
        Agg::Sum => T::sum(g, v, o, cancel),
        Agg::Prod => T::prod(g, v, o, cancel),
        Agg::Mean => T::mean(g, v, o, cancel),
        Agg::Var { ddof } => {
            let st = moments(g, v, false, cancel)?;
            finish(&st, o, cancel, |s, _| s.s.var(s.c, ddof).map(|x| ldexp(x, 2 * s.s.mid.k)))
        }
        Agg::Sd { ddof } => {
            let st = moments(g, v, false, cancel)?;
            finish(&st, o, cancel, |s, _| s.s.var(s.c, ddof).map(|x| ldexp(x.sqrt(), s.s.mid.k)))
        }
        Agg::Skew => {
            let st = moments(g, v, true, cancel)?;
            finish(&st, o, cancel, |s, _| {
                let m = &s.s;
                if s.c < 3 || !m.usable() || m.mid.constant {
                    return None;
                }
                let (c, s2) = (s.c as f64, m.s2.value());
                Some(c * (c - 1.0).sqrt() / (c - 2.0) * (m.s3.value() / (s2 * s2.sqrt())))
            })
        }
        Agg::IdxMin | Agg::IdxMax => {
            let st = extreme(g, v, agg == Agg::IdxMax, cancel)?;
            finish(&st, o, cancel, |s, _| (s.c > 0).then_some(s.s.1 as i64))
        }
        Agg::Any | Agg::All => {
            let any = agg == Agg::Any;
            let st = fold(g, v, !any, cancel, |s, x, _, _| if any { *s |= x != T::ZERO } else { *s &= x != T::ZERO })?;
            back_to_bool(finish(&st, o, cancel, |s, _| Some(s.s as i64))?, cancel)
        }
        Agg::Median => quantile(g, v, 0.5, o, cancel),
        Agg::Quantile(p) => quantile(g, v, p, o, cancel),
        Agg::Nunique => {
            let mut count = filled(g.groups(), 0i64)?;
            let reps = distinct_pairs(g, |i| v.get(i).map(T::code), cancel)?;
            rows(reps.len(), cancel, |j| count[g.ids()[reps[j] as usize] as usize] += 1)?;
            finish(&plain(g, v, cancel)?, o, cancel, |_, k| Some(count[k]))
        }
        _ => pick(g, v, agg, o, cancel),
    }
}

/// Sample covariance over the rows where both cells are valid; missing with ddof pairs or fewer.
pub fn covariance(g: &Grouping, x: Values, y: Values, ddof: u32, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    pairs(g, x, y, Some(ddof), o, cancel)
}

/// Pearson's correlation over the rows where both cells are valid.
pub fn correlation(g: &Grouping, x: Values, y: Values, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    pairs(g, x, y, None, o, cancel)
}

fn pairs(g: &Grouping, x: Values, y: Values, ddof: Option<u32>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    let n = g.rows();
    Ok(with_view!(x, n, cancel, x => with_view!(y, n, cancel, y => pair(g, x, y, ddof, o, cancel)?)))
}

fn pair<A: Arith, B: Arith>(g: &Grouping, x: View<A>, y: View<B>, ddof: Option<u32>, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    let mut both = filled(g.rows(), false)?;
    rows(g.rows(), cancel, |i| both[i] = x.get(i).is_some() && y.get(i).is_some())?;
    let (x, y) = (View { x: x.x, ok: Some(&both) }, View { x: y.x, ok: Some(&both) });
    let (a, b) = (moments(g, x, false, cancel)?, moments(g, y, false, cancel)?);
    let mut cross = filled(g.groups(), Acc::default())?;
    rows(g.rows(), cancel, |i| {
        let k = g.ids()[i];
        if k >= 0 && both[i] {
            let k = k as usize;
            if a[k].s.usable() && b[k].s.usable() {
                let (d, e) = x.x[i].dev(&a[k].s.mid.at);
                let (f, h) = y.x[i].dev(&b[k].s.mid.at);
                let (p, q) = two_prod(d, f);
                cross[k].add2(p, q + (d * h + e * f));
            }
        }
    })?;
    finish(&a, o, cancel, |s, k| {
        let (a, b) = (&s.s, &b[k].s);
        if !a.usable() || !b.usable() {
            return None;
        }
        let constant = a.mid.constant || b.mid.constant;
        let means = a.shift.mul(b.shift).mul(Dd::new(s.c as f64, 0.0));
        let c = if constant { Dd::default() } else { cross[k].dd().add(means.neg()) };
        match ddof {
            Some(ddof) => (s.c > ddof).then(|| ldexp(c.div((s.c - ddof) as f64).value(), a.mid.k + b.mid.k)),
            None if constant || s.c < 2 => None,
            None => Some((c.value() / (a.s2.value().sqrt() * b.s2.value().sqrt())).clamp(-1.0, 1.0)),
        }
    })
}
