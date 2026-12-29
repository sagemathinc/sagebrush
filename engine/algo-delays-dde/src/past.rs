//! Earlier values of the solution, from the history, the steps done, or the step being made.

use crate::dense::{cubic, Store};
use crate::tree::same;
use crate::{Error, History};

/// The step being made: its start, and the current guess of its end (none before the first stage).
pub(crate) struct Current {
    pub a: f64,
    pub b: f64,
    pub y: Vec<f64>,
    pub k: Vec<f64>,
    pub y1: Vec<f64>,
    pub k1: Vec<f64>,
}

pub(crate) struct Ctx<'a, E> {
    pub n: usize,
    pub lags: Vec<f64>,
    pub history: History<'a, E>,
    pub history_calls: usize,
    pub store: Store,
    /// For each lag, the two neighbouring breaks between which t - lag stays until the next break.
    pub range: Vec<(f64, f64)>,
    pub hints: Vec<usize>,
    pub cur: Current,
    /// A value inside the current step was used.
    pub implicit: bool,
    pub future: Option<(f64, f64)>,
}

impl<E> Ctx<'_, E> {
    /// phi(s).
    pub fn phi(&mut self, s: f64, out: &mut [f64]) -> Result<(), Error<E>> {
        match &mut self.history {
            History::Constant(c) => out.iter_mut().zip(*c).for_each(|(o, v)| *o = *v),
            History::Function(f) => {
                self.history_calls += 1;
                f(s, out).map_err(Error::User)?;
            }
        }
        Ok(())
    }

    fn at(&mut self, s: f64, (lo, hi): (f64, f64), slot: usize, out: &mut [f64]) -> Result<(), Error<E>> {
        let s = s.max(lo).min(hi);
        let left = s == hi;
        let root = self.store.root;
        if s < root || (s == root && left) {
            // At a jump of phi, the limit from inside the range.
            let s = if s == lo { s.next_up() } else if left && s < root { s.next_down() } else { s };
            return self.phi(s.min(self.store.phi_end), out);
        }
        let c = &self.cur;
        if s > c.a {
            self.implicit = true;
            cubic(c.a, c.b, [&c.y, &c.k, &c.y1, &c.k1], s, Some(out), None);
        } else if s == c.a && !left {
            out.iter_mut().zip(&c.y).for_each(|(o, v)| *o = *v);
        } else if let Some(h) = self.hints.get_mut(slot) {
            self.store.eval(s, left, h, Some(out), None);
        }
        Ok(())
    }
}

pub(crate) trait Source<E> {
    fn sizes(&self) -> (usize, usize);
    fn lag(&mut self, t: f64, j: usize, out: &mut [f64]) -> Result<(), Error<E>>;
    fn value(&mut self, t: f64, s: f64, out: &mut [f64]) -> Result<(), Error<E>>;
}

impl<E> Source<E> for Ctx<'_, E> {
    fn sizes(&self) -> (usize, usize) {
        (self.n, self.lags.len())
    }
    fn lag(&mut self, t: f64, j: usize, out: &mut [f64]) -> Result<(), Error<E>> {
        match (self.lags.get(j), self.range.get(j)) {
            (Some(&l), Some(&r)) => self.at(t - l, r, j, out),
            _ => Ok(()),
        }
    }
    fn value(&mut self, t: f64, s: f64, out: &mut [f64]) -> Result<(), Error<E>> {
        if !s.is_finite() {
            self.future.get_or_insert((t, s));
            out.fill(f64::NAN);
            return Ok(());
        }
        // (a declared lag, up to the rounding of the caller's lag and of both differences: at most 5.5 eps of this)
        let scale = t.abs().max(s.abs());
        if let Some(j) = self.lags.iter().position(|&l| same(t - s, l, scale)) {
            return self.lag(t, j, out);
        }
        // (at a declared jump the caller was told a time one double later)
        if s <= t.next_up() || same(s, t.next_up(), scale) {
            return self.at(s.min(t), (f64::NEG_INFINITY, f64::INFINITY), self.lags.len(), out);
        }
        self.future.get_or_insert((t, s));
        out.fill(f64::NAN);
        Ok(())
    }
}

/// Access to y before the current time, for `Rhs::Past`.
pub struct Past<'c, E> {
    pub(crate) from: &'c mut dyn Source<E>,
    pub(crate) t: f64,
    pub(crate) error: Option<Error<E>>,
}

impl<E> Past<'_, E> {
    /// y(s) for any finite s <= t, into the first entries of `out`. If s is t minus one of the declared lags, up to
    /// rounding, the value is taken on the right side of every jump. If s > t, or s isn't finite, `out` is filled with NaN
    /// and the run ends with `Error::Future`; if the history function fails, with its error.
    pub fn value(&mut self, s: f64, out: &mut [f64]) {
        let k = out.len().min(self.from.sizes().0);
        let r = if k == out.len() && k == self.from.sizes().0 {
            self.from.value(self.t, s, out)
        } else {
            // (the history function always gets a slice of length n)
            let mut all = vec![f64::NAN; self.from.sizes().0];
            let r = self.from.value(self.t, s, &mut all);
            out[..k].copy_from_slice(&all[..k]);
            r
        };
        if let Err(e) = r {
            out.fill(f64::NAN);
            self.error.get_or_insert(e);
        }
    }
}
