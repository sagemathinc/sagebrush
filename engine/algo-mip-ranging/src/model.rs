//! The linear program, the basis, the options and the errors.

use crate::num::{Num, Rat, Scalar};
use std::fmt;

/// A number or an infinity.
#[derive(Clone, Debug, PartialEq)]
pub enum Ext<T> {
    NegInf,
    Fin(T),
    PosInf,
}

impl<T> Ext<T> {
    pub fn fin(&self) -> Option<&T> {
        match self {
            Ext::Fin(x) => Some(x),
            _ => None,
        }
    }

    pub(crate) fn map<U>(&self, f: impl Fn(&T) -> U) -> Ext<U> {
        match self {
            Ext::NegInf => Ext::NegInf,
            Ext::Fin(x) => Ext::Fin(f(x)),
            Ext::PosInf => Ext::PosInf,
        }
    }
}

/// A column (structural variable) or a row (its activity). Columns come first in the order used for ties.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Var {
    Col(usize),
    Row(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Status {
    Basic,
    /// nonbasic at the lower bound
    Lower,
    /// nonbasic at the upper bound
    Upper,
    /// nonbasic at zero, both bounds infinite
    Free,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Side {
    Lower,
    Upper,
    /// both bounds together; only where they are equal
    Both,
}

/// minimise c'x subject to rl <= A x <= ru, l <= x <= u; A by columns: column j has the entries `idx[k], val[k]` for
/// `ptr[j] <= k < ptr[j + 1]`, no row twice in a column.
#[derive(Clone, Debug)]
pub struct Lp<T> {
    pub rows: usize,
    pub c: Vec<T>,
    pub ptr: Vec<usize>,
    pub idx: Vec<usize>,
    pub val: Vec<T>,
    pub rl: Vec<Ext<T>>,
    pub ru: Vec<Ext<T>>,
    pub l: Vec<Ext<T>>,
    pub u: Vec<Ext<T>>,
}

impl<T: Scalar> Lp<T> {
    /// From a dense matrix given by rows.
    pub fn dense(c: Vec<T>, a: &[Vec<T>], rl: Vec<Ext<T>>, ru: Vec<Ext<T>>, l: Vec<Ext<T>>, u: Vec<Ext<T>>) -> Result<Lp<T>, Error> {
        let n = c.len();
        if a.iter().any(|r| r.len() != n) {
            return Err(Error::Dimension("a row of A has the wrong length"));
        }
        let (mut ptr, mut idx, mut val) = (vec![0], vec![], vec![]);
        for j in 0..n {
            for (i, r) in a.iter().enumerate() {
                if let Some(x) = r.get(j).filter(|x| !x.up().is_zero()) {
                    idx.push(i);
                    val.push(x.clone());
                }
            }
            ptr.push(idx.len());
        }
        Ok(Lp { rows: a.len(), c, ptr, idx, val, rl, ru, l, u })
    }

    /// The same program in the arithmetic used inside.
    pub(crate) fn up(&self) -> Lp<T::Work> {
        let vec = |v: &[T]| v.iter().map(T::up).collect();
        let ext = |v: &[Ext<T>]| v.iter().map(|x| x.map(T::up)).collect();
        Lp {
            rows: self.rows,
            c: vec(&self.c),
            ptr: self.ptr.clone(),
            idx: self.idx.clone(),
            val: vec(&self.val),
            rl: ext(&self.rl),
            ru: ext(&self.ru),
            l: ext(&self.l),
            u: ext(&self.u),
        }
    }
}

impl Lp<f64> {
    /// The same program over the rationals: every finite f64 is taken at its exact value.
    pub fn to_exact(&self) -> Result<Lp<Rat>, Error> {
        let one = |x: &f64| Rat::from_f64(*x).ok_or(Error::BadNumber);
        let vec = |v: &[f64]| v.iter().map(one).collect::<Result<Vec<_>, _>>();
        let ext = |v: &[Ext<f64>]| {
            v.iter()
                .map(|x| {
                    Ok(match x {
                        Ext::NegInf => Ext::NegInf,
                        Ext::PosInf => Ext::PosInf,
                        Ext::Fin(x) => Ext::Fin(one(x)?),
                    })
                })
                .collect::<Result<Vec<_>, Error>>()
        };
        Ok(Lp {
            rows: self.rows,
            c: vec(&self.c)?,
            ptr: self.ptr.clone(),
            idx: self.idx.clone(),
            val: vec(&self.val)?,
            rl: ext(&self.rl)?,
            ru: ext(&self.ru)?,
            l: ext(&self.l)?,
            u: ext(&self.u)?,
        })
    }
}

/// The status of every column and row.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Basis {
    pub cols: Vec<Status>,
    pub rows: Vec<Status>,
}

#[derive(Clone, Debug)]
pub struct Options {
    /// f64 only: relative tolerance for the bounds
    pub primal_tol: f64,
    /// f64 only: relative tolerance for the reduced costs
    pub dual_tol: f64,
    /// name the exchange at each finite end (one more solve per end)
    pub exchange: bool,
    /// most pivots of one call for a curve (both directions from t = 0 together), for derivatives (both sides together)
    /// or for uniqueness (primal and dual together); no limit unless the caller sets one
    pub max_pivots: usize,
    /// most entries of the LU factors with their updates, and, counted apart, of all bases kept for one curve; no limit unless
    /// the caller sets one
    pub max_fill: usize,
}

impl Default for Options {
    fn default() -> Options {
        Options { primal_tol: 1e-9, dual_tol: 1e-9, exchange: true, max_pivots: usize::MAX, max_fill: usize::MAX }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    Dimension(&'static str),
    BadIndex,
    /// a NaN or an infinite f64 where a number is expected
    BadNumber,
    /// L > U, L = +inf or U = -inf
    BadBounds(Var),
    /// the number of basic variables is not the number of rows
    BasisSize { basic: usize, rows: usize },
    /// nonbasic at an infinite bound, or `Free` with a finite one
    BadStatus(Var),
    /// the basis matrix is singular, or for f64 so near to it (a pivot below 1e-28 of its column) that it cannot be told
    Singular,
    /// the basic solution violates this bound
    PrimalInfeasible(Var, Side),
    /// the reduced cost of this variable has the wrong sign
    DualInfeasible(Var),
    BadRequest(&'static str),
    /// f64: a number is not finite; or products that underflowed led to a verdict against the basis, which then says nothing
    Overflow,
    TooLarge,
    /// `Options::max_pivots` is used up, or for f64 a curve cannot go on because rounding hides which condition blocks
    PivotLimit,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Dimension(s) => write!(f, "dimension mismatch: {s}"),
            Error::BadIndex => write!(f, "an index is out of range or repeated"),
            Error::BadNumber => write!(f, "a number is NaN or infinite"),
            Error::BadBounds(v) => write!(f, "the bounds of {v:?} are not in order"),
            Error::BasisSize { basic, rows } => write!(f, "{basic} basic variables for {rows} rows"),
            Error::BadStatus(v) => write!(f, "the status of {v:?} does not fit its bounds"),
            Error::Singular => write!(f, "the basis matrix is singular (f64: or too near to it)"),
            Error::PrimalInfeasible(v, s) => write!(f, "basis not optimal: {v:?} violates its bound ({s:?})"),
            Error::DualInfeasible(v) => write!(f, "basis not optimal: the reduced cost of {v:?} has the wrong sign"),
            Error::BadRequest(s) => write!(f, "bad request: {s}"),
            Error::Overflow => write!(f, "floating point overflow or underflow"),
            Error::TooLarge => write!(f, "the size limit is exceeded"),
            Error::PivotLimit => write!(f, "the pivot limit is reached (f64: or rounding stops the progress)"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}
