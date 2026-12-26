//! The problem: minimise c'x subject to rl <= A x <= ru, xl <= x <= xu.

use crate::num::{canonical, canonical_vec, cmp_q, dot, q_from_f64, Ctl, Error, Frac, Tick, Values, Q};
use num_traits::Zero;
use std::sync::atomic::{AtomicU64, Ordering};

/// A variable: a column x_j, or a row's activity r_i = (Ax)_i.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Var {
    Col(usize),
    Row(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Lower,
    Upper,
}

/// A linear program with exact data. A missing bound is an infinite one.
#[derive(Clone, Debug)]
pub struct Lp {
    /// Names these data: a new number for every `Lp::new`, kept by clones. An `Lp` never changes.
    pub(crate) id: u64,
    pub(crate) m: usize,
    pub(crate) n: usize,
    /// The entries by column: those of column j are colptr[j]..colptr[j+1], rows ascending.
    pub(crate) colptr: Vec<usize>,
    pub(crate) rowidx: Vec<u32>,
    pub(crate) val: Vec<Q>,
    /// The entries by row: column and position in `val`.
    pub(crate) rowptr: Vec<usize>,
    pub(crate) rowent: Vec<(u32, usize)>,
    pub(crate) c: Vec<Q>,
    pub(crate) rl: Vec<Option<Q>>,
    pub(crate) ru: Vec<Option<Q>>,
    pub(crate) xl: Vec<Option<Q>>,
    pub(crate) xu: Vec<Option<Q>>,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

fn bounds(v: Vec<Option<Q>>, what: &'static str, ctl: &Ctl) -> Result<Vec<Option<Q>>, Error> {
    let mut tick = Tick::new(ctl);
    v.into_iter()
        .map(|b| {
            b.map(|q| {
                tick.pair(q.numer(), q.denom())?;
                canonical(q, what)
            })
            .transpose()
        })
        .collect()
}

impl Lp {
    /// The LP with m = rl.len() rows, n = c.len() columns and the given entries (row, column, value) of A.
    pub fn new(
        c: Vec<Q>,
        entries: Vec<(usize, usize, Q)>,
        rl: Vec<Option<Q>>,
        ru: Vec<Option<Q>>,
        xl: Vec<Option<Q>>,
        xu: Vec<Option<Q>>,
        ctl: &Ctl,
    ) -> Result<Lp, Error> {
        crate::num::guarded(|| {
            let (m, n) = (rl.len(), c.len());
            if ru.len() != m {
                return Err(Error::Shape("ru"));
            }
            if xl.len() != n {
                return Err(Error::Shape("xl"));
            }
            if xu.len() != n {
                return Err(Error::Shape("xu"));
            }
            if m >= u32::MAX as usize || n >= u32::MAX as usize {
                return Err(Error::TooLarge("rows or columns"));
            }
            let c = canonical_vec(&c, n, "c", ctl)?;
            let mut tick = Tick::new(ctl);
            let mut e = Vec::with_capacity(entries.len());
            for (i, j, q) in entries {
                tick.pair(q.numer(), q.denom())?;
                if i >= m || j >= n {
                    return Err(Error::Index { row: i, col: j });
                }
                e.push((j as u32, i as u32, canonical(q, "A")?));
            }
            e.sort_unstable_by_key(|t| (t.0, t.1));
            for w in e.windows(2) {
                if (w[0].0, w[0].1) == (w[1].0, w[1].1) {
                    return Err(Error::Duplicate { row: w[0].1 as usize, col: w[0].0 as usize });
                }
            }
            e.retain(|t| !t.2.is_zero());
            let mut colptr = vec![0usize; n + 1];
            let mut rowptr = vec![0usize; m + 1];
            for (j, i, _) in &e {
                colptr[*j as usize + 1] += 1;
                rowptr[*i as usize + 1] += 1;
            }
            for j in 0..n {
                colptr[j + 1] += colptr[j];
            }
            for i in 0..m {
                rowptr[i + 1] += rowptr[i];
            }
            let mut next = rowptr.clone();
            let mut rowent = vec![(0u32, 0usize); e.len()];
            let mut rowidx = Vec::with_capacity(e.len());
            let mut val = Vec::with_capacity(e.len());
            for (k, (j, i, q)) in e.into_iter().enumerate() {
                rowent[next[i as usize]] = (j, k);
                next[i as usize] += 1;
                rowidx.push(i);
                val.push(q);
            }
            Ok(Lp {
                id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                m,
                n,
                colptr,
                rowidx,
                val,
                rowptr,
                rowent,
                c,
                rl: bounds(rl, "rl", ctl)?,
                ru: bounds(ru, "ru", ctl)?,
                xl: bounds(xl, "xl", ctl)?,
                xu: bounds(xu, "xu", ctl)?,
            })
        })
    }

    /// The LP whose data are the exact values of the floats; -inf and +inf are the missing lower and upper bounds.
    pub fn from_f64(
        c: &[f64],
        entries: &[(usize, usize, f64)],
        rl: &[f64],
        ru: &[f64],
        xl: &[f64],
        xu: &[f64],
        ctl: &Ctl,
    ) -> Result<Lp, Error> {
        fn side(v: &[f64], none: f64, what: &'static str) -> Result<Vec<Option<Q>>, Error> {
            v.iter().map(|&b| if b == none { Ok(None) } else { q_from_f64(b).map(Some).ok_or(Error::NotANumber(what)) }).collect()
        }
        let (lo, hi) = (f64::NEG_INFINITY, f64::INFINITY);
        Lp::new(
            c.iter().map(|&x| q_from_f64(x).ok_or(Error::NotANumber("c"))).collect::<Result<_, _>>()?,
            entries.iter().map(|&(i, j, x)| Ok((i, j, q_from_f64(x).ok_or(Error::NotANumber("A"))?))).collect::<Result<_, _>>()?,
            side(rl, lo, "rl")?,
            side(ru, hi, "ru")?,
            side(xl, lo, "xl")?,
            side(xu, hi, "xu")?,
            ctl,
        )
    }

    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }
    /// The number of nonzero entries of A.
    pub fn entries(&self) -> usize {
        self.val.len()
    }

    pub(crate) fn col(&self, j: usize) -> impl Iterator<Item = (usize, &Q)> + Clone {
        let r = self.colptr[j]..self.colptr[j + 1];
        self.rowidx[r.clone()].iter().map(|&i| i as usize).zip(&self.val[r])
    }
    pub(crate) fn row(&self, i: usize) -> impl Iterator<Item = (usize, &Q)> + Clone {
        self.rowent[self.rowptr[i]..self.rowptr[i + 1]].iter().map(|&(j, k)| (j as usize, &self.val[k]))
    }
    pub(crate) fn lower(&self, v: Var) -> Option<&Q> {
        match v {
            Var::Col(j) => self.xl[j].as_ref(),
            Var::Row(i) => self.rl[i].as_ref(),
        }
    }
    pub(crate) fn upper(&self, v: Var) -> Option<&Q> {
        match v {
            Var::Col(j) => self.xu[j].as_ref(),
            Var::Row(i) => self.ru[i].as_ref(),
        }
    }
    /// The variable with index k: the columns, then the rows.
    pub(crate) fn var(&self, k: usize) -> Var {
        if k < self.n {
            Var::Col(k)
        } else {
            Var::Row(k - self.n)
        }
    }

    /// (A x)_i. (Users take the rows one after the other: all of them together would hold the denominator of x m times.)
    pub(crate) fn activity(&self, i: usize, x: &Values, ctl: &Ctl) -> Result<Frac, Error> {
        ctl.check()?;
        dot(self.row(i), x, ctl)
    }

    /// The first variable with l > u.
    pub(crate) fn crossed(&self, ctl: &Ctl) -> Result<Option<Var>, Error> {
        let mut tick = Tick::new(ctl);
        for v in (0..self.n + self.m).map(|k| self.var(k)) {
            if let (Some(l), Some(u)) = (self.lower(v), self.upper(v)) {
                tick.rats(l, u)?;
                if cmp_q(l, u).is_gt() {
                    return Ok(Some(v));
                }
            }
        }
        Ok(None)
    }
}
