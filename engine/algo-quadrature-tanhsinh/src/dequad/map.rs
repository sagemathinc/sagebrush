//! The four maps x(t), their weights dx/dt, and tables of both at t = k 2^-level.
//!
//! In the tables an end point is 0 and the interval has length 1 (or is infinite): `q` is the distance to the end
//! point, `ln` its logarithm, `w` = dx/dt. The caller's limits come in only in lib.rs.

use super::num::{exp, ln, Xd, Xf, HALF_PI};
use super::dd::Dw;
use super::{Budget, Error};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Map {
    /// q = 1/(1 + exp(pi sinh |t|)), the distance to the end on t's side, as a part of the interval's length
    TanhSinh,
    /// q = exp((pi/2) sinh t)
    ExpSinh,
    /// q = sinh((pi/2) sinh |t|)
    SinhSinh,
    /// q = exp(t - exp(-t))
    ExpDecay,
}

/// No table goes beyond |t| = FAR.
pub(crate) const FAR: i64 = 14;
/// Enough for every distance that is an f64.
pub(crate) const NEAR: i64 = 7;
/// Nodes made between two questions to the cancel check.
const ASK: usize = 64;

#[derive(Clone, Copy, Debug)]
pub(crate) struct Node {
    pub q: Xf,
    pub w: Xf,
    pub ln: Dw,
}

impl Map {
    /// t and -t have the same node.
    fn even(self) -> bool {
        matches!(self, Map::TanhSinh | Map::SinhSinh)
    }

    /// 4t between these is where an integrand of ordinary scale lives: x from 1e-9 to 1e9 or so (ExpDecay: to 1e3).
    pub fn window(self) -> [i64; 2] {
        if self == Map::ExpDecay { [-12, 28] } else { [-13, 13] }
    }

    pub fn node(self, t: f64) -> Node {
        let one = Xd { d: Dw::ONE, e: 0 };
        let half = |x: Xd| Xd { d: x.d, e: x.e - 1 };
        let t = if self.even() { t.abs() } else { t };
        let up = exp(Dw::from_f64(t));
        let down = up.recip();
        if self == Map::ExpDecay {
            let ln = Dw::from_f64(t).sub(flat(down));
            let q = exp(ln);
            return Node { q: q.round(), w: q.mul(one.plus(1.0, down)).round(), ln };
        }
        let quarter_pi = half(Xd::new(HALF_PI, 0));
        // u = (pi/2) sinh t, v = du/dt = (pi/2) cosh t
        let v = up.plus(1.0, down).mul(quarter_pi);
        if t == 0.0 {
            return match self {
                Map::TanhSinh => Node { q: Xf::new(0.5, 0), w: half(v).round(), ln: ln(half(one)) },
                Map::SinhSinh => Node { q: Xf::ZERO, w: v.round(), ln: Dw::from_f64(f64::NEG_INFINITY) },
                _ => Node { q: Xf::new(1.0, 0), w: v.round(), ln: Dw::ZERO },
            };
        }
        let u = flat(up.plus(-1.0, down).mul(quarter_pi));
        match self {
            Map::TanhSinh => {
                let big = exp(u.mul_pow2(1));
                let q = one.plus(1.0, big).recip();
                // dq/du = 2 q (1 - q), and 1 - q = big q
                let w = q.mul(q).mul(big).mul(v);
                Node { q: q.round(), w: Xf::new(w.d.hi, w.e + 1), ln: ln(q) }
            }
            Map::SinhSinh => {
                let big = exp(u);
                let small = big.recip();
                let q = half(big.plus(-1.0, small));
                Node { q: q.round(), w: half(big.plus(1.0, small)).mul(v).round(), ln: ln(q) }
            }
            _ => {
                let q = exp(u);
                Node { q: q.round(), w: q.mul(v).round(), ln: u }
            }
        }
    }
}

/// A number of moderate size as a plain pair.
fn flat(x: Xd) -> Dw {
    x.d.mul_pow2(x.e.clamp(-1000, 1000) as i32)
}

/// The nodes of one map made so far. `rows[0]` holds t = j/4 (levels 0 to 2), `rows[i]` the odd multiples of 2^-(i+2).
/// `gaps[n]` holds one node for each gap between neighbours of the grid of level n: see [`within`].
#[derive(Debug, Default)]
pub(crate) struct Table {
    zero: Option<Node>,
    rows: Vec<[Vec<Node>; 2]>,
    gaps: Vec<[Vec<Node>; 2]>,
}

/// The points of the second opinion are (2j +- SHIFT) h for all whole j. The golden ratio, because its multiples stay away
/// from whole numbers better than those of other numbers (SPEC.md, "The second opinion"). From tools/constants.py.
const SHIFT: f64 = 0.6180339887498949;
/// cos(pi SHIFT)
pub(crate) const TURN: f64 = -0.3623748900804801;

/// The place in the gap from i to i + 1, i >= 0; the gaps below 0 mirror these.
fn within(i: usize) -> f64 {
    if i % 2 == 0 { i as f64 + SHIFT } else { (i + 1) as f64 - SHIFT }
}

/// (row, place in it) of t = k 2^-level, k > 0; on levels above 2, k is odd.
fn place(level: u32, k: usize) -> (usize, usize) {
    if level <= 2 {
        (0, k - 1)
    } else {
        (level as usize - 2, k / 2)
    }
}

/// Makes list `row` longer: `want` nodes on the two sides, number j at t = place(j) 2^-level.
#[allow(clippy::too_many_arguments)]
fn extend(rows: &mut Vec<[Vec<Node>; 2]>, row: usize, map: Map, level: u32, want: [usize; 2], place: &dyn Fn(usize) -> f64, budget: &mut Budget, cancel: &mut dyn FnMut() -> bool) -> Result<(), Error> {
    while rows.len() <= row {
        rows.push([Vec::new(), Vec::new()]);
    }
    // (an even map keeps one list for both sides)
    let want = if map.even() { [0, want[0].max(want[1])] } else { want };
    let step = 1.0 / (1u64 << level) as f64;
    for (side, want) in want.into_iter().enumerate() {
        let list = &mut rows[row][side];
        if want > list.len() {
            budget.room(list, want - list.len())?;
        }
        while list.len() < want {
            if list.len() % ASK == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let t = place(list.len()) * step;
            list.push(map.node(if side == 0 { -t } else { t }));
        }
    }
    Ok(())
}

impl Table {
    /// Makes the nodes of `level` for |k| <= reach on both sides.
    pub fn grow(&mut self, map: Map, level: u32, reach: [i64; 2], budget: &mut Budget, cancel: &mut dyn FnMut() -> bool) -> Result<(), Error> {
        if self.zero.is_none() {
            self.zero = Some(map.node(0.0));
        }
        let (row, _) = place(level, 1);
        let count = |k: i64| if k <= 0 { 0 } else if level <= 2 { k as usize } else { (k as usize).div_ceil(2) };
        let place = |j: usize| if level <= 2 { j + 1 } else { 2 * j + 1 } as f64;
        extend(&mut self.rows, row, map, level, reach.map(count), &place, budget, cancel)
    }

    /// Makes the nodes in the gaps of `level`'s grid, on both sides up to `reach` steps from 0.
    pub fn grow_gaps(&mut self, map: Map, level: u32, reach: [i64; 2], budget: &mut Budget, cancel: &mut dyn FnMut() -> bool) -> Result<(), Error> {
        extend(&mut self.gaps, level as usize, map, level, reach.map(|k| k.max(0) as usize), &within, budget, cancel)
    }

    /// The node in the gap from k 2^-level to (k + 1) 2^-level.
    pub fn gap(&self, map: Map, level: u32, k: i64) -> Option<&Node> {
        let i = if k < 0 { -1 - k } else { k };
        self.gaps.get(level as usize)?[usize::from(k >= 0 || map.even())].get(i as usize)
    }

    pub fn get(&self, map: Map, level: u32, k: i64) -> Option<&Node> {
        if k == 0 {
            return self.zero.as_ref();
        }
        let (row, j) = place(level, k.unsigned_abs() as usize);
        self.rows.get(row)?[usize::from(k > 0 || map.even())].get(j)
    }

    /// The bytes held.
    pub fn bytes(&self) -> usize {
        self.rows.iter().chain(&self.gaps).flatten().map(|v| v.capacity() * std::mem::size_of::<Node>()).sum()
    }
}
