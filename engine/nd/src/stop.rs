//! Stopping a long factorization or solve (the browser's Stop, for the single-call entries `nd_solve` and
//! `nd_potrf`): a [`Poll`] is asked at coarse points of the work and, when it says yes, the computation
//! unwinds with [`Stopped`] and returns without finishing. What it has written by then (A, B, the pivots,
//! the workspace) is unspecified: the caller discards it.
//!
//! The poll points (each one call of the poll, so a cheap host import may answer it):
//! - every GEMM update made by the LU, the Cholesky and the triangular solves, before each MC x KC x NC
//!   block of the product ([`crate::gemm::Kernel::gemm_update_polled`]): at most 2 MC KC NC (about 25
//!   million) flops apart within a product;
//! - every node of the recursive LU ([`crate::lu`]), Cholesky ([`crate::chol`]) and triangular solves, before
//!   its work (so before each unblocked panel: an m x 64 LU panel is about 8192 m flops);
//! - the direct triangular substitutions, every [`cols_per_poll`] right-hand sides.
//!
//! The poll never changes what is computed or in what order: a poll that always says no gives the bits of the
//! unpolled entry (tested). [`Poll::NEVER`] (every unpolled entry: natively, and the threaded GEMM) asks
//! nothing and keeps each loop whole.

/// The outcome of a poll that said yes: the computation was abandoned at a poll point.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stopped;

/// Whether to stop: asked at the poll points ([`Poll::check`]). `None` is [`Poll::NEVER`].
#[derive(Clone, Copy)]
pub struct Poll<'a>(Option<&'a dyn Fn() -> bool>);

impl Poll<'static> {
    /// The poll that is never asked and never says yes (the unpolled entries).
    pub const NEVER: Poll<'static> = Poll(None);
}

impl<'a> Poll<'a> {
    /// A poll asking `stop` (true: a Stop is pending) at each poll point.
    pub fn new(stop: &'a dyn Fn() -> bool) -> Self {
        Poll(Some(stop))
    }

    /// Whether this poll is ever asked: the direct substitutions split their right-hand sides only then.
    pub fn active(self) -> bool {
        self.0.is_some()
    }

    /// A poll point: `Err(Stopped)` if the poll says yes.
    #[inline]
    pub fn check(self) -> Result<(), Stopped> {
        match self.0 {
            Some(stop) if stop() => Err(Stopped),
            _ => Ok(()),
        }
    }
}

impl Stopped {
    /// The value of a computation run with [`Poll::NEVER`], which has no poll point that can say yes.
    pub(crate) fn never<T>(r: Result<T, Stopped>) -> T {
        match r {
            Ok(v) => v,
            Err(Stopped) => unreachable!("Poll::NEVER never says yes"),
        }
    }
}

/// The right-hand sides a direct substitution with an n-row triangle does between two poll points while
/// `poll` is active: about 2^22 multiply-adds' worth (n^2 per column), a multiple of four (so the paired and
/// four-column loops group the columns as unsplit, though each column's bits don't depend on it) and at
/// least four; all of them (`usize::MAX`) when the poll is [`Poll::NEVER`].
pub(crate) fn cols_per_poll(poll: Poll, n: usize) -> usize {
    if !poll.active() {
        return usize::MAX;
    }
    ((1usize << 22) / n.saturating_mul(n).max(1)).max(4) & !3
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use core::cell::Cell;

    /// A poll counting its calls and saying yes from call `yes_from` on (1-based; 0: never yes).
    pub(crate) struct Counted {
        pub calls: Cell<usize>,
        pub yes_from: usize,
    }

    impl Counted {
        pub(crate) fn new(yes_from: usize) -> Self {
            Counted { calls: Cell::new(0), yes_from }
        }
        pub(crate) fn ask(&self) -> bool {
            self.calls.set(self.calls.get() + 1);
            self.yes_from != 0 && self.calls.get() >= self.yes_from
        }
    }

    #[test]
    fn polls_answer_as_told() {
        assert_eq!(Poll::NEVER.check(), Ok(()));
        assert!(!Poll::NEVER.active());
        let c = Counted::new(3);
        let f = || c.ask();
        let p = Poll::new(&f);
        assert!(p.active());
        assert_eq!([p.check(), p.check(), p.check(), p.check()], [Ok(()), Ok(()), Err(Stopped), Err(Stopped)]);
        assert_eq!(cols_per_poll(Poll::NEVER, 10), usize::MAX);
        for n in [0, 1, 7, 64, 65, 1000, 1 << 20, usize::MAX] {
            let c = cols_per_poll(p, n);
            assert!(c >= 4 && c % 4 == 0, "n={n}: {c}");
        }
    }
}
