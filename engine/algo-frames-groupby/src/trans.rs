//! One value per row.
use crate::agg::{aggregate, moments, Agg, AggOptions, Arith, IntProd, Prod, Run, DOWN};
use crate::group::{ragged, scatter, Grouping, NO_ROW};
use crate::util::{column, filled, floats, rows, sort_by, typed, with_view, Num, Ticker, Typed, View};
use crate::{Cancel, Column, Data, Error, Values};

/// Running functions.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cum {
    Sum,
    Prod,
    Min,
    Max,
}

/// What tied cells get.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RankMethod {
    Average,
    Min,
    Max,
    Dense,
    Ordinal,
}

/// Sends a column with one cell per group to the rows; rows without a group get a missing cell.
pub fn broadcast(g: &Grouping, c: &Column, cancel: Cancel) -> Result<Column, Error> {
    let v = c.as_values();
    Ok(with_view!(v, g.groups(), cancel, v => spread(g, v, cancel)?))
}

fn spread<T: Num>(g: &Grouping, v: View<T>, cancel: Cancel) -> Result<Column, Error> {
    let mut out = Out::new(g.rows())?;
    rows(g.rows(), cancel, |i| {
        if g.ids()[i] >= 0 {
            out.put(i, v.get(g.ids()[i] as usize));
        }
    })?;
    out.done(cancel)
}

/// An aggregate, returned to the rows.
pub fn transform(g: &Grouping, v: Values, agg: Agg, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    broadcast(g, &aggregate(g, v, agg, o, cancel)?, cancel)
}

/// Cells filled in any order; the others are missing.
struct Out<T> {
    x: Vec<T>,
    ok: Vec<bool>,
}

impl<T: Num> Out<T> {
    fn new(n: usize) -> Result<Self, Error> {
        Ok(Out { x: filled(n, T::ZERO)?, ok: filled(n, false)? })
    }
    #[inline(always)]
    fn put(&mut self, i: usize, v: Option<T>) {
        if let Some(v) = v {
            if !v.missing() {
                self.x[i] = v;
                self.ok[i] = true;
            }
        }
    }
    fn done(self, cancel: Cancel) -> Result<Column, Error> {
        column(self.x, self.ok, cancel)
    }
}

/// (x - mean)/sd of each valid cell; missing where sd is 0 or missing.
pub fn zscore(g: &Grouping, v: Values, ddof: u32, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    match typed(&v, g.rows(), cancel)? {
        Typed::I(x, _) => zscores(g, View { x: &x, ok: v.valid }, ddof, o, cancel),
        Typed::F(x) => zscores(g, View { x, ok: v.valid }, ddof, o, cancel),
    }
}

fn zscores<T: Arith>(g: &Grouping, v: View<T>, ddof: u32, o: &AggOptions, cancel: Cancel) -> Result<Column, Error> {
    let st = moments(g, v, false, cancel)?;
    let mut sd = filled(g.groups(), f64::NAN)?;
    rows(g.groups(), cancel, |k| {
        let s = &st[k];
        if !s.s.mid.constant && s.allowed(o) {
            sd[k] = s.s.var(s.c, ddof).map_or(f64::NAN, f64::sqrt);
        }
    })?;
    let mut out = filled(g.rows(), f64::NAN)?;
    rows(g.rows(), cancel, |i| {
        let k = g.ids()[i];
        if k >= 0 {
            let k = k as usize;
            if let (Some(x), false) = (v.get(i), sd[k].is_nan()) {
                let m = &st[k].s;
                let (d, e) = x.dev(&m.mid.at);
                out[i] = ((d - m.shift.h) + (e - m.shift.l)) / sd[k];
            }
        }
    })?;
    floats(out, cancel)
}

/// Running sum, product, minimum or maximum of each group in row order.
pub fn cumulative(g: &Grouping, v: Values, f: Cum, cancel: Cancel) -> Result<Column, Error> {
    if matches!(f, Cum::Min | Cum::Max) {
        return Ok(with_view!(v, g.rows(), cancel, v => run_extreme(g, v, f == Cum::Max, cancel)?));
    }
    match typed(&v, g.rows(), cancel)? {
        Typed::I(x, _) => {
            let v = View { x: &x, ok: v.valid };
            if f == Cum::Sum {
                run_int(g, v, 0i128, |s, x| *s += x as i128, |s| i64::try_from(*s).ok(), cancel)
            } else {
                run_int(g, v, IntProd::ONE, |s, x| s.step(x), IntProd::value, cancel)
            }
        }
        Typed::F(x) => {
            let v = View { x, ok: v.valid };
            if f == Cum::Sum {
                run_sum(g, v, cancel)
            } else {
                let mut out = Out::new(g.rows())?;
                running(g, v, Prod::ONE, cancel, |s, x, i, _| {
                    s.step(x);
                    out.put(i, Some(s.value()));
                })?;
                out.done(cancel)
            }
        }
    }
}

/// `step(state, value, row, group)` on the valid cells in row order.
fn running<T: Num, S: Clone>(g: &Grouping, v: View<T>, init: S, cancel: Cancel, mut step: impl FnMut(&mut S, T, usize, usize)) -> Result<(), Error> {
    let mut st = filled(g.groups(), init)?;
    rows(g.rows(), cancel, |i| {
        let k = g.ids()[i];
        if k >= 0 {
            if let Some(x) = v.get(i) {
                step(&mut st[k as usize], x, i, k as usize);
            }
        }
    })
}

fn run_int<S: Clone>(g: &Grouping, v: View<i64>, init: S, step: impl Fn(&mut S, i64), value: impl Fn(&S) -> Option<i64>, cancel: Cancel) -> Result<Column, Error> {
    let mut out = Out::new(g.rows())?;
    let mut bad: Option<usize> = None;
    running(g, v, init, cancel, |s, x, i, k| {
        step(s, x);
        let r = value(s);
        if r.is_none() {
            bad = Some(bad.map_or(k, |b| b.min(k)));
        }
        out.put(i, r);
    })?;
    match bad {
        Some(group) => Err(Error::Overflow { group }),
        None => out.done(cancel),
    }
}

fn run_sum(g: &Grouping, v: View<f64>, cancel: Cancel) -> Result<Column, Error> {
    let mut out = filled(g.rows(), f64::NAN)?;
    let mut over = false;
    running(g, v, Run::default(), cancel, |s, x, i, _| {
        s.step(x, 1.0);
        out[i] = s.value();
        over |= s.overflowed();
    })?;
    if over {
        // only the rows from the overflow on are replaced
        running(g, v, (Run::default(), Run::default()), cancel, |s, x, i, _| {
            s.0.step(x, 1.0);
            s.1.step(x, DOWN);
            if s.0.overflowed() {
                out[i] = s.1.value() / DOWN;
            }
        })?;
    }
    floats(out, cancel)
}

fn run_extreme<T: Num>(g: &Grouping, v: View<T>, largest: bool, cancel: Cancel) -> Result<Column, Error> {
    let mut out = Out::new(g.rows())?;
    running(g, v, None::<T>, cancel, |s, x, i, _| {
        let y = match *s {
            Some(y) if !(if largest { x > y } else { x < y }) => y,
            _ => x,
        };
        *s = Some(y);
        out.put(i, *s);
    })?;
    out.done(cancel)
}

/// The number of earlier rows of the same group.
pub fn cumcount(g: &Grouping, cancel: Cancel) -> Result<Column, Error> {
    let mut seen = filled(g.groups(), 0i64)?;
    let mut out = Out::new(g.rows())?;
    rows(g.rows(), cancel, |i| {
        let k = g.ids()[i];
        if k >= 0 {
            out.put(i, Some(seen[k as usize]));
            seen[k as usize] += 1;
        }
    })?;
    out.done(cancel)
}

/// `f(row, the row k earlier in the group)` for every row of a group.
fn with_earlier(g: &Grouping, k: i64, cancel: Cancel, mut f: impl FnMut(usize, usize, usize)) -> Result<(), Error> {
    let w = k.unsigned_abs() as usize;
    if (1..=8).contains(&k.unsigned_abs()) {
        // the last |k| rows of each group in a ring, in row order (backwards for k < 0)
        let mut ring = filled(g.groups().checked_mul(w).ok_or(Error::OutOfMemory)?, NO_ROW)?;
        let mut at = filled(g.groups(), 0u8)?;
        let n = g.rows();
        return rows(n, cancel, |j| {
            let i = if k > 0 { j } else { n - 1 - j };
            if g.ids()[i] >= 0 {
                let gr = g.ids()[i] as usize;
                let slot = &mut ring[gr * w + at[gr] as usize];
                if *slot != NO_ROW {
                    f(i, *slot as usize, gr);
                }
                *slot = i as u32;
                at[gr] = if at[gr] as usize + 1 == w { 0 } else { at[gr] + 1 };
            }
        });
    }
    let r = ragged(g, cancel)?;
    let mut t = Ticker::new(cancel);
    for (gr, w) in r.offsets.windows(2).enumerate() {
        t.tick(1)?;
        let s = &r.perm[w[0]..w[1]];
        for (j, &i) in s.iter().enumerate() {
            t.tick(1)?;
            let from = (j as i64).checked_sub(k).and_then(|a| usize::try_from(a).ok());
            if let Some(&e) = from.and_then(|a| s.get(a)) {
                f(i as usize, e as usize, gr);
            }
        }
    }
    Ok(())
}

/// The value k rows earlier in the group (k < 0: later).
pub fn shift(g: &Grouping, v: Values, k: i64, cancel: Cancel) -> Result<Column, Error> {
    Ok(with_view!(v, g.rows(), cancel, v => shifted(g, v, k, cancel)?))
}

fn shifted<T: Num>(g: &Grouping, v: View<T>, k: i64, cancel: Cancel) -> Result<Column, Error> {
    let mut out = Out::new(g.rows())?;
    with_earlier(g, k, cancel, |i, e, _| out.put(i, v.get(e)))?;
    out.done(cancel)
}

/// x - shift(x, k).
pub fn diff(g: &Grouping, v: Values, k: i64, cancel: Cancel) -> Result<Column, Error> {
    match typed(&v, g.rows(), cancel)? {
        Typed::I(x, _) => {
            let v = View { x: &x, ok: v.valid };
            let mut out = Out::new(g.rows())?;
            let mut bad: Option<usize> = None;
            with_earlier(g, k, cancel, |i, e, gr| {
                if let (Some(a), Some(b)) = (v.get(i), v.get(e)) {
                    let d = a.checked_sub(b);
                    if d.is_none() {
                        bad = Some(bad.map_or(gr, |b| b.min(gr)));
                    }
                    out.put(i, d);
                }
            })?;
            match bad {
                Some(group) => Err(Error::Overflow { group }),
                None => out.done(cancel),
            }
        }
        Typed::F(x) => {
            let v = View { x, ok: v.valid };
            let mut out = Out::new(g.rows())?;
            with_earlier(g, k, cancel, |i, e, _| {
                if let (Some(a), Some(b)) = (v.get(i), v.get(e)) {
                    out.put(i, Some(a - b));
                }
            })?;
            out.done(cancel)
        }
    }
}

/// (x - y)/y with y = shift(x, k).
pub fn pct_change(g: &Grouping, v: Values, k: i64, cancel: Cancel) -> Result<Column, Error> {
    let t = typed(&v, g.rows(), cancel)?;
    let mut out = filled(g.rows(), f64::NAN)?;
    match &t {
        Typed::I(x, _) => {
            let v = View { x: &x[..], ok: v.valid };
            with_earlier(g, k, cancel, |i, e, _| {
                if let (Some(a), Some(b)) = (v.get(i), v.get(e)) {
                    out[i] = (a as i128 - b as i128) as f64 / b as f64;
                }
            })?;
        }
        Typed::F(x) => {
            let v = View { x, ok: v.valid };
            with_earlier(g, k, cancel, |i, e, _| {
                if let (Some(a), Some(b)) = (v.get(i), v.get(e)) {
                    // (+ 0.0 turns -0.0 into 0.0)
                    let (d, b) = (a - b, b + 0.0);
                    out[i] = if d.is_infinite() && a.is_finite() && b.is_finite() { (a / 4.0 - b / 4.0) / (b / 4.0) } else { d / b };
                }
            })?;
        }
    }
    floats(out, cancel)
}

/// Ranks from 1 of the valid cells within their group.
pub fn rank(g: &Grouping, v: Values, method: RankMethod, descending: bool, cancel: Cancel) -> Result<Column, Error> {
    match typed(&v, g.rows(), cancel)? {
        Typed::I(x, _) => ranks(g, View { x: &x, ok: v.valid }, method, descending, cancel),
        Typed::F(x) => ranks(g, View { x, ok: v.valid }, method, descending, cancel),
    }
}

fn ranks<T: Num>(g: &Grouping, v: View<T>, method: RankMethod, descending: bool, cancel: Cancel) -> Result<Column, Error> {
    let key = |i: usize| v.get(i).map(|x| (if descending { !x.code() } else { x.code() }, i as u32));
    let (off, mut cells) = scatter(g, key, cancel)?;
    // twice the rank, so that averages are integers
    let mut twice = filled(g.rows(), 0i64)?;
    let mut t = Ticker::new(cancel);
    for w in off.windows(2) {
        t.tick(1)?;
        let s = &mut cells[w[0]..w[1]];
        t.tick(s.len())?;
        sort_by(s, |a, b| a.cmp(b), cancel)?;
        let (mut a, mut dense) = (0, 0);
        while a < s.len() {
            let mut b = a + 1;
            while b < s.len() && s[b].0 == s[a].0 {
                b += 1;
                t.tick(1)?;
            }
            dense += 1;
            for (j, c) in s.iter().enumerate().take(b).skip(a) {
                t.tick(1)?;
                twice[c.1 as usize] = match method {
                    RankMethod::Average => (a + 1 + b) as i64,
                    RankMethod::Min => 2 * (a as i64 + 1),
                    RankMethod::Max => 2 * b as i64,
                    RankMethod::Dense => 2 * dense,
                    RankMethod::Ordinal => 2 * (j as i64 + 1),
                };
            }
            a = b;
        }
    }
    let mut valid = filled(g.rows(), false)?;
    rows(g.rows(), cancel, |i| valid[i] = twice[i] > 0)?;
    if method == RankMethod::Average {
        let mut out = filled(g.rows(), 0.0)?;
        rows(g.rows(), cancel, |i| out[i] = twice[i] as f64 / 2.0)?;
        return column(out, valid, cancel);
    }
    rows(g.rows(), cancel, |i| twice[i] /= 2)?;
    Ok(Column { data: Data::I64(twice), valid })
}
