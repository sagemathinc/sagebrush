//! The second look at columns that the nucleus leaves without a pivot.
//!
//! The magnitudes g_ij of the elimination only grow, so after many pivots they can reject sound entries. Here a rejected
//! entry s = a_ic is judged by B itself. With the pivots found so far let z be the combination of slot c (z_c = 1) and the pivoted
//! slots, and y the one of row i (y_i = 1) and the pivoted rows, for which Bz is 0 in the pivoted rows and y'B in the pivoted slots.
//! Then s = y'Bz, and a relative change of size w in the entries of B moves s by w |y|'|B||z| at most, to first order.

use crate::factor::Build;
use crate::lines::Lines;
use crate::{Error, Ticker, NONE};
use std::collections::BinaryHeap;

/// A vector with the list of the places that may be nonzero.
#[derive(Default)]
struct Sparse {
    val: Vec<f64>,
    on: Vec<bool>,
    pat: Vec<u32>,
}

impl Sparse {
    fn new(m: usize) -> Self {
        Sparse { val: vec![0.0; m], on: vec![false; m], pat: Vec::new() }
    }
    fn add(&mut self, i: u32, v: f64) {
        if !std::mem::replace(&mut self.on[i as usize], true) {
            self.pat.push(i);
        }
        self.val[i as usize] += v;
    }
    fn clear(&mut self) {
        for i in self.pat.drain(..) {
            self.val[i as usize] = 0.0;
            self.on[i as usize] = false;
        }
    }
    fn iter(&self) -> impl Iterator<Item = (u32, f64)> + '_ {
        self.pat.iter().map(|&i| (i, self.val[i as usize]))
    }
}

/// Positions to visit, each once, in increasing order or (`down`) in decreasing order.
struct Agenda {
    heap: BinaryHeap<u32>,
    seen: Vec<bool>,
}

impl Agenda {
    fn push(&mut self, k: u32, down: bool) {
        if !std::mem::replace(&mut self.seen[k as usize], true) {
            self.heap.push(if down { k } else { !k });
        }
    }
    fn pop(&mut self, down: bool) -> Option<u32> {
        let k = self.heap.pop().map(|k| if down { k } else { !k })?;
        self.seen[k as usize] = false;
        Some(k)
    }
}

pub(crate) struct Second<'a> {
    bcol: &'a Lines,
    brow: &'a Lines,
    /// The position of the pivot of each row and slot.
    row_at: Vec<u32>,
    slot_at: Vec<u32>,
    /// U by slots and L by rows; the entries are named by pivot position.
    ucol: Lines,
    lrow: Lines,
    known: usize,
    agenda: Agenda,
    /// Input and work space of the solves, by rows or by slots.
    rhs: Sparse,
    /// z by slots, r = Bz and t = |B||z| by rows, y by rows, q = y'B by slots.
    z: Sparse,
    r: Sparse,
    t: Sparse,
    y: Sparse,
    q: Sparse,
}

impl<'a> Second<'a> {
    pub fn new(m: usize, bcol: &'a Lines, brow: &'a Lines, b: &Build, t: &mut Ticker) -> Result<Self, Error> {
        let new = || Sparse::new(m);
        let mut s = Second {
            bcol,
            brow,
            row_at: vec![NONE; m],
            slot_at: vec![NONE; m],
            ucol: b.u.transpose(m, t)?,
            lrow: b.l.transpose(m, t)?,
            known: b.pivots.len(),
            agenda: Agenda { heap: BinaryHeap::new(), seen: vec![false; m] },
            rhs: new(),
            z: new(),
            r: new(),
            t: new(),
            y: new(),
            q: new(),
        };
        (0..s.known).for_each(|k| s.name(b, k));
        Ok(s)
    }

    fn name(&mut self, b: &Build, k: usize) {
        self.row_at[b.pivots[k].0 as usize] = k as u32;
        self.slot_at[b.pivots[k].1 as usize] = k as u32;
    }

    /// Takes in the pivots made since the last call.
    pub fn update(&mut self, b: &Build) {
        for k in self.known..b.pivots.len() {
            self.name(b, k);
            b.u.iter(k).for_each(|(c, v)| self.ucol.push(c as usize, k as u32, v));
            b.l.iter(k).for_each(|(r, v)| self.lrow.push(r as usize, k as u32, v));
        }
        self.known = b.pivots.len();
    }

    /// `rhs` <- L^-1 `rhs`; an entry in a row i without a pivot becomes y'`rhs` with the y of row i. Returns the pivots used.
    fn forward(&mut self, b: &Build, t: &mut Ticker) -> Result<Vec<u32>, Error> {
        let mut met = Vec::new();
        for &i in &self.rhs.pat {
            if self.row_at[i as usize] != NONE {
                self.agenda.push(self.row_at[i as usize], false);
            }
        }
        while let Some(k) = self.agenda.pop(false) {
            met.push(k);
            let x = self.rhs.val[b.pivots[k as usize].0 as usize];
            if x != 0.0 {
                for (i, l) in b.l.iter(k as usize) {
                    self.rhs.add(i, -l * x);
                    if self.row_at[i as usize] != NONE {
                        self.agenda.push(self.row_at[i as usize], false);
                    }
                }
                t.tick(b.l.len(k as usize))?;
            }
            t.tick(1)?;
        }
        Ok(met)
    }

    /// z -= (the solution of B x = `rhs` in the pivoted rows and slots); empties `rhs`.
    fn correct_z(&mut self, b: &Build, t: &mut Ticker) -> Result<(), Error> {
        let met = self.forward(b, t)?;
        met.into_iter().for_each(|k| self.agenda.push(k, true));
        while let Some(k) = self.agenda.pop(true) {
            let (r, c, p) = b.pivots[k as usize];
            let x = self.rhs.val[r as usize] / p;
            if x != 0.0 {
                self.z.add(c, -x);
                for (j, u) in self.ucol.iter(c as usize) {
                    self.rhs.add(b.pivots[j as usize].0, -u * x);
                    self.agenda.push(j, true);
                }
                t.tick(self.ucol.len(c as usize))?;
            }
            t.tick(1)?;
        }
        self.rhs.clear();
        Ok(())
    }

    /// y -= (the solution of B'x = `rhs` in the pivoted slots and rows); empties `rhs`.
    fn correct_y(&mut self, b: &Build, t: &mut Ticker) -> Result<(), Error> {
        let mut met = Vec::new();
        for &c in &self.rhs.pat {
            if self.slot_at[c as usize] != NONE {
                self.agenda.push(self.slot_at[c as usize], false);
            }
        }
        while let Some(k) = self.agenda.pop(false) {
            met.push(k);
            let (_, c, p) = b.pivots[k as usize];
            let x = self.rhs.val[c as usize] / p;
            self.rhs.val[c as usize] = x;
            if x != 0.0 {
                for (j, u) in b.u.iter(k as usize) {
                    self.rhs.add(j, -u * x);
                    if self.slot_at[j as usize] != NONE {
                        self.agenda.push(self.slot_at[j as usize], false);
                    }
                }
                t.tick(b.u.len(k as usize))?;
            }
            t.tick(1)?;
        }
        met.into_iter().for_each(|k| self.agenda.push(k, true));
        while let Some(k) = self.agenda.pop(true) {
            let (r, c, _) = b.pivots[k as usize];
            let x = self.rhs.val[c as usize];
            if x != 0.0 {
                self.y.add(r, -x);
                for (j, l) in self.lrow.iter(r as usize) {
                    self.rhs.add(b.pivots[j as usize].1, -l * x);
                    self.agenda.push(j, true);
                }
                t.tick(self.lrow.len(r as usize))?;
            }
            t.tick(1)?;
        }
        self.rhs.clear();
        Ok(())
    }

    /// r = Bz and t = |B||z|.
    fn times_z(&mut self, t: &mut Ticker) -> Result<(), Error> {
        self.r.clear();
        self.t.clear();
        for (c, z) in self.z.iter() {
            for (i, a) in self.bcol.iter(c as usize) {
                self.r.add(i, a * z);
                self.t.add(i, (a * z).abs());
            }
            t.tick(self.bcol.len(c as usize) + 1)?;
        }
        Ok(())
    }

    /// q = y'B.
    fn times_y(&mut self, t: &mut Ticker) -> Result<(), Error> {
        self.q.clear();
        for (i, y) in self.y.iter() {
            for (c, a) in self.brow.iter(i as usize) {
                self.q.add(c, a * y);
            }
            t.tick(self.brow.len(i as usize) + 1)?;
        }
        Ok(())
    }

    /// Looks at slot c without a pivot; `rows` are those where the elimination has an entry for it. Returns these entries, computed
    /// anew from B, with the row that is to be the pivot row, or nothing if all are noise.
    #[allow(clippy::type_complexity)]
    pub fn look(&mut self, b: &Build, c: u32, rows: Vec<u32>, tol: f64, t: &mut Ticker) -> Result<Option<(u32, Vec<f64>)>, Error> {
        self.z.clear();
        self.z.add(c, 1.0);
        // the second round is one step of refinement
        for _ in 0..2 {
            self.times_z(t)?;
            self.r.iter().filter(|e| self.row_at[e.0 as usize] != NONE).for_each(|(i, v)| self.rhs.add(i, v));
            self.correct_z(b, t)?;
        }
        self.times_z(t)?;
        // y'r for all rows at once
        self.r.iter().for_each(|(i, v)| self.rhs.add(i, v));
        self.forward(b, t)?;
        let new: Vec<f64> = rows.iter().map(|&i| self.rhs.val[i as usize]).collect();
        self.rhs.clear();
        if !new.iter().all(|s| s.is_finite()) {
            return Ok(None);
        }
        // y'v for v = +-t with random signs is at most |y|'t: this tells most of the noise without a solve for y
        let mut signs = 0x9e37_79b9_7f4a_7c15u64;
        for (i, v) in self.t.iter() {
            signs ^= signs << 13;
            signs ^= signs >> 7;
            signs ^= signs << 17;
            self.rhs.add(i, if signs >> 63 == 0 { v } else { -v });
        }
        self.forward(b, t)?;
        let least = |i: u32| self.rhs.val[i as usize].abs().max(self.t.val[i as usize]);
        let mut left: Vec<(u32, f64)> = rows.iter().copied().zip(new.iter().copied()).filter(|&(i, s)| s.abs() > tol * least(i)).collect();
        self.rhs.clear();
        left.sort_unstable_by(|a, b| b.1.abs().total_cmp(&a.1.abs()).then(a.0.cmp(&b.0)));
        for (i, s) in left {
            self.y.clear();
            self.y.add(i, 1.0);
            for _ in 0..2 {
                self.times_y(t)?;
                self.q.iter().filter(|e| self.slot_at[e.0 as usize] != NONE).for_each(|(c, v)| self.rhs.add(c, v));
                self.correct_y(b, t)?;
            }
            self.times_y(t)?;
            let size: f64 = self.y.iter().map(|(i, y)| y.abs() * self.t.val[i as usize]).sum();
            // s = y'r is exact for exact y; the error of y counts with that of z
            let off: f64 = self.q.iter().filter(|e| self.slot_at[e.0 as usize] != NONE).map(|(c, q)| (q * self.z.val[c as usize]).abs()).sum();
            if size.is_finite() && s.abs() > tol * size && off <= 0.5 * s.abs() {
                return Ok(Some((i, new)));
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Rows (2 1 1 0), (4 5 4 1), (2 7 8 1), (-4 1 b 1), with pivots in (0, 0) and (1, 1): L has the rows (1), (2 1), (1 2), (-2 1), and U has
    /// (2 1 1 0), (3 2 1). For slot 2 the entries 8 - 5 = 3 and b are left, z = (-1/6, -2/3, 1, 0), and with b = -4 t = |B||z| = (2, 8, 13, 16/3).
    /// The second pivot, 3, the multiplier 2 above and the two
    /// below it are changed by a factor 1 + `off`. Both pivots are taken in by `update`.
    fn look_at(rows: &[u32], b: f64, off: f64, tol: f64) -> Option<(u32, Vec<f64>)> {
        let mut bcol = Lines::default();
        for c in [[2.0, 4.0, 2.0, -4.0], [1.0, 5.0, 7.0, 1.0], [1.0, 4.0, 8.0, b], [0.0, 1.0, 1.0, 1.0]] {
            bcol.add_line((0..4).zip(c).filter(|e| e.1 != 0.0));
        }
        let never = || false;
        let mut t = Ticker::new(&never).unwrap();
        let brow = bcol.transpose(4, &mut t).unwrap();
        let mut f = Build { pivots: vec![], l: Lines::default(), u: Lines::default() };
        let mut s = Second::new(4, &bcol, &brow, &f, &mut t).unwrap();
        f.pivots.push((0, 0, 2.0));
        f.l.add_line([(1, 2.0 * (1.0 + off)), (2, 1.0), (3, -2.0)].into_iter());
        f.u.add_line([(1, 1.0), (2, 1.0)].into_iter());
        f.pivots.push((1, 1, 3.0 * (1.0 + off)));
        f.l.add_line([(2, 2.0 * (1.0 + off)), (3, 1.0 + off)].into_iter());
        f.u.add_line([(2, 2.0), (3, 1.0)].into_iter());
        s.update(&f);
        s.look(&f, 2, rows.to_vec(), tol, &mut t).unwrap()
    }

    fn look(b: f64, off: f64, tol: f64) -> Option<(u32, Vec<f64>)> {
        look_at(&[2, 3], b, off, tol)
    }

    /// y = (4, -1, 0, 1) for row 3 and (3, -2, 1, 0) for row 2, so |y|'t is 64/3 and 35, and the ratios are 3/16 and 3/35.
    #[test]
    fn the_largest_entry_that_is_no_noise() {
        let near = |got: Option<(u32, Vec<f64>)>, row: u32, b: f64, eps: f64| {
            let (i, new) = got.unwrap();
            assert!(i == row && (new[0] - 3.0).abs() < eps && (new[1] - b).abs() < eps, "{i} {new:?}");
        };
        near(look(-4.0, 0.0, 0.1874), 3, -4.0, 1e-14);
        assert_eq!(look(-4.0, 0.0, 0.1876), None);
        // the larger entry is taken, also if it has the smaller ratio
        near(look(2.0, 0.0, 0.01), 2, 2.0, 1e-14);
        near(look(2.0, 0.0, 0.0857), 2, 2.0, 1e-14);
    }

    /// Errors of 0.1 %: one step of refinement each is needed, and enough. With errors of 60 % it diverges, and
    /// nothing is taken.
    #[test]
    fn inaccurate_factors() {
        let (row, new) = look(-4.0, 1e-3, 1e-13).unwrap();
        assert!(row == 3 && (new[0] - 3.0).abs() < 2e-8 && (new[1] + 4.0).abs() < 2e-8, "{new:?}");
        // for so small an entry the errors of y and z show, unless y is refined too
        let (row, new) = look_at(&[3], 1e-4, 1e-3, 1e-13).unwrap();
        assert!(row == 3 && (new[0] - 1e-4).abs() < 1e-8, "{new:?}");
        assert_eq!(look(-4.0, -0.6, 1e-13), None);
    }
}
