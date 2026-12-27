//! The reference: every window is collected and sorted anew, straight from SPEC.md.
#![allow(dead_code)]
use roll_order::*;

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let z = (self.0 ^ self.0 >> 30).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let z = (z ^ z >> 27).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ z >> 31
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    /// A number below one of the given bounds.
    pub fn upto(&mut self, bounds: &[usize]) -> usize {
        let b = bounds[self.below(bounds.len())];
        self.below(b)
    }
}

#[derive(Clone, Copy, Debug)]
pub enum Op {
    Min,
    Max,
    Median,
    Quantile(f64, Interpolation),
    Rank(RankOptions),
}

pub fn run(x: &[f64], w: &Windows, op: Op, o: &Options) -> Result<Vec<f64>, Error> {
    let c = &mut || false;
    match op {
        Op::Min => rolling_min(x, w, o, c),
        Op::Max => rolling_max(x, w, o, c),
        Op::Median => rolling_median(x, w, o, c),
        Op::Quantile(q, i) => rolling_quantile(x, w, q, i, o, c),
        Op::Rank(r) => rolling_rank(x, w, &r, o, c),
    }
}

/// `between` gives a + (b - a) f; the tests use data where plain arithmetic is exact.
pub fn direct(x: &[f64], w: &Windows, op: Op, o: &Options) -> Vec<f64> {
    direct_all(x, w, &[op], o).remove(0)
}

/// The same for several operations: each window is sorted once.
pub fn direct_all(x: &[f64], w: &Windows, ops: &[Op], o: &Options) -> Vec<Vec<f64>> {
    let missing = |v: f64| v.is_nan() || (o.infinite_is_missing && v.is_infinite());
    let mut out = vec![Vec::new(); ops.len()];
    for r in 0..w.len() {
        let (s, e) = w.bounds(r).unwrap();
        let mut v: Vec<f64> = x[s..e].iter().copied().filter(|&v| !missing(v)).collect();
        if v.is_empty() || v.len() < o.min_periods || (o.missing == Missing::Propagate && v.len() < e - s) {
            out.iter_mut().for_each(|c| c.push(f64::NAN));
            continue;
        }
        v.sort_by(f64::total_cmp);
        for (c, &op) in out.iter_mut().zip(ops) {
            c.push(value(x, w, r, &v, op, &missing));
        }
    }
    out
}

fn value(x: &[f64], w: &Windows, r: usize, v: &[f64], op: Op, missing: &impl Fn(f64) -> bool) -> f64 {
    let ((s, e), m) = (w.bounds(r).unwrap(), v.len());
    match op {
        Op::Min => v[0],
        Op::Max => v[m - 1],
        Op::Median => mean(v[(m - 1) / 2], v[m / 2]),
        Op::Quantile(q, how) => {
            let h = q * (m - 1) as f64;
            let (i, j, f) = (h.floor() as usize, h.ceil() as usize, h - h.floor());
            match how {
                Interpolation::Lower => v[i],
                Interpolation::Higher => v[j],
                Interpolation::Midpoint => mean(v[i], v[j]),
                Interpolation::Nearest => v[h.round_ties_even() as usize],
                Interpolation::Linear if i == j || v[i] == v[j] => mean(v[i], v[j]),
                Interpolation::Linear if v[i].is_infinite() || v[j].is_infinite() => v[i] + v[j],
                Interpolation::Linear => v[i] + (v[j] - v[i]) * f,
            }
        }
        Op::Rank(k) => {
            let i = if k.of == RankOf::Last { e - 1 } else { w.row(r).unwrap() };
            if i < s || i >= e || missing(x[i]) {
                return f64::NAN;
            }
            let mut first = v.iter().position(|&y| y == x[i]).unwrap() + 1;
            let mut last = v.iter().rposition(|&y| y == x[i]).unwrap() + 1;
            if !k.ascending {
                (first, last) = (m + 1 - last, m + 1 - first);
            }
            let k1 = match k.ties {
                Ties::Min => first as f64,
                Ties::Max => last as f64,
                Ties::Average => (first + last) as f64 / 2.0,
            };
            if k.pct { k1 / m as f64 } else { k1 }
        }
    }
}

fn mean(a: f64, b: f64) -> f64 {
    if a.to_bits() == b.to_bits() { a } else { a / 2.0 + b / 2.0 }
}

pub fn same(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan()))
}

pub const HOW: [Interpolation; 5] = [Interpolation::Linear, Interpolation::Lower, Interpolation::Higher, Interpolation::Midpoint, Interpolation::Nearest];
pub const TIES: [Ties; 3] = [Ties::Average, Ties::Min, Ties::Max];
pub const CLOSED: [Closed; 4] = [Closed::Right, Closed::Left, Closed::Both, Closed::Neither];

pub fn all_ops() -> Vec<Op> {
    let mut v = vec![Op::Min, Op::Max, Op::Median];
    for q in [0.0, 0.25, 0.5, 0.625, 1.0] {
        v.extend(HOW.map(|i| Op::Quantile(q, i)));
    }
    for ties in TIES {
        for k in 0..8 {
            v.push(Op::Rank(RankOptions { ties, ascending: k & 1 == 0, pct: k & 2 != 0, of: if k & 4 == 0 { RankOf::Last } else { RankOf::Row } }));
        }
    }
    v
}
