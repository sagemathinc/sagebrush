//! QR that keeps the columns in their order, but for those that depend on earlier ones: they go to the right end. The rule is that of R's `qr(x, tol)`, as its
//! outputs show it (SPEC.md, "Observed"; tools/r_rule.R): a column is dependent if what the columns kept before it leave of it is shorter than tol times the whole column.
//!
//! Every column is decided once, in the order given: what is left of it only gets shorter, so a dependent one stays dependent. The columns lie in three parts,
//! kept | dependent | undecided, and a window of at most NB undecided ones is decided at a time, each on a copy that is brought up to date by the window's own
//! reflectors. A kept column changes places with the first dependent one (one exchange for each column kept, however many are dependent). Then all columns not kept get the window's
//! reflectors in one block. The columns are put in their final order at the end.

use crate::house::{larfg, Block, Reflectors};
use crate::scalar::{axpy, dotc, exponent, greater, ldexp, nrm2, Ctx, Scalar};
use crate::types::{zeros, LsError};

const NB: usize = 32;

/// R's sign, as observed: the diagonal entry is minus the sign of the pivot entry (+ for 0) times the norm, also when the column
/// is already zero below it, except in the matrix's last row, which is left alone.
fn reflect<T: Scalar>(c: &mut [T]) -> T {
    if c.len() < 2 {
        return T::default();
    }
    let (h, t) = c.split_at_mut(1);
    let zero = T::default();
    let (beta, tau) = if h[0].im() == 0.0 && t.iter().all(|x| *x == zero) {
        if h[0] == zero {
            (0.0, zero)
        } else {
            (-h[0].re(), T::from_re(2.0))
        }
    } else {
        larfg(h[0], t)
    };
    h[0] = T::from_re(beta);
    tau
}

/// Is a column dependent, of whose norm `whole` the part `left` remains? Strictly less than tol times the norm; so never for tol <= 0. (Where the
/// two are equal in exact arithmetic, the rounding errors of `left` decide: SPEC.md, "What outputs could not settle".) A zero column has no
/// direction, and nothing to compare with: it is dependent for every tol > 0.
fn dependent(left: f64, whole: f64, tol: f64) -> bool {
    if whole == 0.0 || tol <= 0.0 {
        return tol > 0.0;
    }
    // (the product is rounded once, whatever the size of tol)
    let e = exponent(tol);
    greater(ldexp(tol, -e) * whole, e, left, 0)
}

struct Work<'a> {
    a: &'a mut [f64],
    m: usize,
    n: usize,
    tau: Vec<f64>,
    /// label[j]: which column of the matrix given is at place j
    label: Vec<usize>,
    /// how many columns are in R so far, at the places 0..done
    done: usize,
    /// a column brought up to date
    z: Vec<f64>,
}

impl Work<'_> {
    fn exchange(&mut self, i: usize, j: usize) {
        if i != j {
            let (m, lo, hi) = (self.m, i.min(j), i.max(j));
            let (l, r) = self.a.split_at_mut(hi * m);
            l[lo * m..(lo + 1) * m].swap_with_slice(&mut r[..m]);
            self.label.swap(i, j);
        }
    }

    /// Decides the columns at the places from..to, which are up to date but for this call's reflectors: `keep(label, norm of what is left)`. Returns the first place not
    /// decided: `to`, unless R has all its rows before.
    fn window(&mut self, cx: &mut Ctx, from: usize, to: usize, mut keep: impl FnMut(usize, f64) -> bool) -> Result<usize, LsError> {
        let (m, n, start) = (self.m, self.n, self.done);
        let mut j = from;
        while j < to && self.done < self.tau.len() {
            cx.check()?;
            let d = self.done;
            self.z[start..].copy_from_slice(&self.a[j * m + start..(j + 1) * m]);
            for i in start..d {
                let v = &self.a[i * m + i + 1..(i + 1) * m];
                let (head, tail) = self.z[i..].split_at_mut(1);
                let s = self.tau[i] * (head[0] + dotc(v, tail));
                head[0] -= s;
                axpy(tail, -s, v);
            }
            if keep(self.label[j], nrm2(&self.z[d..])) {
                self.tau[d] = reflect(&mut self.z[d..]);
                self.exchange(d, j);
                self.a[d * m + start..(d + 1) * m].copy_from_slice(&self.z[start..]);
                self.done += 1;
            }
            j += 1;
        }
        let (d, k) = (self.done, self.done - start);
        if k > 0 && d < n {
            let mut b = Block::new(m - start, k)?;
            let (l, r) = self.a.split_at_mut(d * m);
            b.load(cx, &Reflectors { a: l, lda: m, m, off: 0, tau: &self.tau }, start, k)?;
            b.apply(cx, true, &mut r[start..], m, n - d)?;
        }
        Ok(j)
    }
}

/// A P = Q R in place, as `crate::qrcp::geqp3`; returns tau, the pivots, and the rank (the number of columns kept). P: the columns kept, in their order; then those not
/// looked at, because the kept ones fill all rows; then the dependent ones, in their order. R is triangular in the dependent columns too, by reflectors after the first `rank`.
pub(crate) fn qr_dependent_last(cx: &mut Ctx, a: &mut [f64], m: usize, n: usize, tol: f64) -> Result<(Vec<f64>, Vec<usize>, usize), LsError> {
    let k = m.min(n);
    let (mut whole, mut label) = (zeros::<f64>(n)?, zeros::<usize>(n)?);
    for j in 0..n {
        cx.ask(j, m)?;
        whole[j] = nrm2(&a[j * m..(j + 1) * m]);
        label[j] = j;
    }
    let mut w = Work { a, m, n, tau: zeros(k)?, label, done: 0, z: zeros(m)? };
    let (mut sent, mut count, mut next) = (zeros::<usize>(n)?, 0, 0);
    while next < n && w.done < k {
        next = w.window(cx, next, n.min(next + NB), |j, left| {
            let out = dependent(left, whole[j], tol);
            if out {
                sent[count] = j;
                count += 1;
            }
            !out
        })?;
    }
    let rank = w.done;
    // the final order; place[j]: where column j is
    let mut place = zeros::<usize>(n)?;
    w.label.iter().enumerate().for_each(|(p, j)| place[*j] = p);
    for (to, j) in (rank..n).zip((next..n).chain(sent[..count].iter().copied())) {
        cx.ask(to, m)?;
        let from = place[j];
        place[w.label[to]] = from;
        w.exchange(to, from);
    }
    // the dependent columns' own triangle: only where rows are left, and then every column was looked at
    while w.done < k {
        let d = w.done;
        w.window(cx, d, k.min(d + NB), |_, _| true)?;
    }
    Ok((w.tau, w.label, rank))
}
