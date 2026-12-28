//! Bounds that are theorems: exact sums over the given data, for any vector y of row multipliers.

use crate::exact::Sum;
use lp_dual::{Options as LpOptions, Problem, Status, solve};

const INF: f64 = f64::INFINITY;
/// 2^-968: products from here on are exact in `Sum`.
const LEAST_PRODUCT: f64 = f64::from_bits((1023 - 968) << 52);
/// 2^-46
const NOISE: f64 = f64::from_bits((1023 - 46) << 52);
/// Multipliers below this are set to 0.
const TINY: f64 = 1e-60;

/// Work space and result of one evaluation.
#[derive(Default)]
pub struct Eval {
    total: Sum,
    s: Sum,
    /// z = c - A'y rounded.
    pub z: Vec<f64>,
    /// What rounding errors in y can have cost the last bound: the terms of z_j that are 0 up to rounding, and 2^-46 of
    /// the size of all other terms. An estimate; it decides when a gap is closed, never whether a bound is valid.
    pub noise: f64,
    dust: f64,
}

/// A lower bound of an exact sum: `value` errs by less than two units in the last place.
fn below(s: &Sum) -> f64 {
    let v = s.value();
    if !v.is_finite() {
        -INF
    } else if s.parts().len() <= 1 {
        v
    } else {
        v.next_down().next_down()
    }
}

impl Eval {
    /// A number that is at most c'x (or 0'x when `cost` is false) for every x with rl <= Ax <= ru, l <= x <= u:
    /// sum(y+ rl - y- ru) + sum(z+ l - z- u), z = c - A'y, rounded down. Multipliers that meet an infinite side are set
    /// to 0 in `y`. Minus infinity when a z_j meets an infinite bound or a sum leaves the range of f64.
    pub fn lower(&mut self, p: &Problem, l: &[f64], u: &[f64], y: &mut [f64], cost: bool) -> f64 {
        self.total.clear();
        (self.noise, self.dust) = (0.0, 0.0);
        let mut rounded = 0u32; // products that were rounded, by at most 2^-1075 each
        for i in 0..p.m {
            let v = y[i];
            let b = if v > 0.0 { p.rl[i] } else { p.ru[i] };
            if !(v.abs() >= TINY) || v.is_infinite() || b.is_infinite() {
                y[i] = 0.0;
                continue;
            }
            self.total.add_product(v, b);
            self.noise += (v * b).abs();
            rounded += (b != 0.0 && (v * b).abs() < LEAST_PRODUCT) as u32;
        }
        self.z.resize(p.n, 0.0);
        let mut good = true;
        for j in 0..p.n {
            self.s.clear();
            let mut size = 0.0;
            if cost {
                self.s.add(p.c[j]);
                size = p.c[j].abs();
            }
            for k in p.colptr[j]..p.colptr[j + 1] {
                let (a, v) = (p.values[k], y[p.rowind[k]]);
                if a != 0.0 && v != 0.0 {
                    self.s.add_product(-a, v);
                    good &= (a * v).abs() >= LEAST_PRODUCT;
                    size += (a * v).abs();
                }
            }
            let z = self.s.value();
            self.z[j] = z;
            if z == 0.0 {
                continue;
            }
            let b = if z > 0.0 { l[j] } else { u[j] };
            if !z.is_finite() || b.is_infinite() {
                good = false;
            } else if b != 0.0 {
                if z.abs() <= size * NOISE {
                    self.dust += (z * b).abs();
                } else {
                    self.noise += size * b.abs();
                }
                for &t in self.s.parts() {
                    self.total.add_product(t, b);
                    rounded = rounded.saturating_add(((t * b).abs() < LEAST_PRODUCT) as u32);
                }
            }
        }
        self.noise = self.noise * NOISE + self.dust;
        if !good || rounded == u32::MAX {
            return -INF;
        }
        if rounded > 0 {
            self.total.add(-(rounded as f64) * f64::from_bits(1));
        }
        below(&self.total)
    }

    /// Exact largest violation of the bounds and rows by x, rounded up.
    pub fn violation(&mut self, p: &Problem, rows: &mut Vec<Sum>, x: &[f64]) -> f64 {
        rows.resize(p.m, Sum::default());
        rows.iter_mut().for_each(Sum::clear);
        let mut worst = 0.0f64;
        let mut rounded = 0usize; // products that were rounded, by at most 2^-1075 each
        let mut over = |s: &Sum| {
            let v = s.value();
            // NaN and infinities count as a violation
            if !(v <= 0.0) {
                worst = if v.is_finite() { worst.max(if s.parts().len() > 1 { v.next_up().next_up() } else { v }) } else { INF };
            }
        };
        for j in 0..p.n {
            for (b, sign) in [(p.l[j], 1.0), (p.u[j], -1.0)] {
                if b.is_finite() {
                    self.s.clear();
                    self.s.add(sign * b);
                    self.s.add(-sign * x[j]);
                    over(&self.s);
                }
            }
            if x[j] != 0.0 {
                for k in p.colptr[j]..p.colptr[j + 1] {
                    rows[p.rowind[k]].add_product(p.values[k], x[j]);
                    rounded += (p.values[k] != 0.0 && (p.values[k] * x[j]).abs() < LEAST_PRODUCT) as usize;
                }
            }
        }
        for (i, s) in rows.iter_mut().enumerate() {
            for (b, sign) in [(p.rl[i], 1.0), (p.ru[i], -1.0)] {
                if b.is_finite() {
                    self.s.clear();
                    self.s.add(sign * b);
                    s.parts().iter().for_each(|t| self.s.add(-sign * t));
                    over(&self.s);
                }
            }
            if !s.value().is_finite() {
                self.s.clear();
                self.s.add(INF);
                over(&self.s);
            }
        }
        if rounded > 0 { (worst + rounded as f64 * f64::from_bits(1)).next_up() } else { worst }
    }

    /// c'x and the sum of |c_j x_j|.
    pub fn objective(&mut self, c: &[f64], x: &[f64]) -> (f64, f64) {
        self.s.clear();
        c.iter().zip(x).for_each(|(&c, &x)| self.s.add_product(c, x));
        (self.s.value(), c.iter().zip(x).map(|(c, x)| (c * x).abs()).sum())
    }
}

/// When only integer variables have costs and these are multiples of one number: the objective is a multiple of `step`,
/// which is g / 2^e with integers g < 2^53 and e <= 20; `unit` is 2^-e.
pub struct Grid {
    step: f64,
    unit: f64,
}

impl Grid {
    pub fn new(c: &[f64], integer: &[bool]) -> Option<Grid> {
        let most = (1u64 << 53) as f64;
        let mut scale = 1.0;
        for (&c, &i) in c.iter().zip(integer) {
            if c != 0.0 && !i {
                return None;
            }
            while (c * scale).fract() != 0.0 {
                scale *= 2.0;
                if scale > 1048576.0 {
                    return None;
                }
            }
        }
        let mut g = 0u64;
        for &c in c {
            let v = (c * scale).abs();
            if v >= most {
                return None;
            }
            let (mut a, mut b) = (g, v as u64);
            while b != 0 {
                (a, b) = (b, a % b);
            }
            g = a;
        }
        (g > 0).then(|| Grid { step: g as f64 / scale, unit: 1.0 / scale })
    }

    /// Multiples near v are doubles, so `up` works there.
    pub fn holds(&self, v: f64) -> bool {
        (v / self.unit).abs() + self.step / self.unit < (1u64 << 52) as f64
    }

    /// Every number above this one is rounded up to v or more, when v is a multiple of `step`.
    pub fn below(&self, v: f64) -> f64 {
        self.up(v) - self.step
    }

    /// The smallest multiple of `step` that is at least v; v itself where multiples are not all doubles.
    pub fn up(&self, v: f64) -> f64 {
        if !self.holds(v) {
            return v;
        }
        // Rounding is monotone, so k is not too large. It is too small when the quotient underflows to 0.
        let mut k = (v / self.step).ceil();
        while k * self.step < v {
            k += 1.0;
        }
        k * self.step + 0.0
    }
}

/// Rounds entries that are within 1e-9 of a multiple of 2^-20. Often y is such a vector up to rounding errors, and the
/// rounding makes z_j exactly 0 where it has to be.
pub fn snap(y: &[f64]) -> Vec<f64> {
    let s = 1048576.0;
    let near = |v: f64| (v * s).round() / s;
    y.iter().map(|&v| if (v - near(v)).abs() <= 1e-9 * v.abs().max(1.0) { near(v) } else { v }).collect()
}

/// Without bounds on x_j the bound needs z_j = 0 exactly. Rounds y to a grid, where the sums z_j are doubles for integral
/// columns, and moves z_j of each such column into the multiplier of a row where the entry is a power of two. Only a
/// heuristic: whether it worked shows in the bound.
pub fn balance(p: &Problem, l: &[f64], u: &[f64], y: &mut [f64], cost: bool) {
    let top = y.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    if !(top > 0.0 && top < 1e300) {
        return;
    }
    let q = 2f64.powi(top.log2().ceil().max(-900.0) as i32 - 40);
    y.iter_mut().for_each(|v| *v = (*v / q).round() * q);
    let mut s = Sum::default();
    for j in (0..p.n).filter(|&j| l[j].is_infinite() && u[j].is_infinite()) {
        s.clear();
        if cost {
            s.add(p.c[j]);
        }
        let mut best: Option<(f64, usize)> = None;
        for k in p.colptr[j]..p.colptr[j + 1] {
            let (i, a) = (p.rowind[k], p.values[k]);
            s.add_product(-a, y[i]);
            let power = a.is_normal() && a.to_bits() & ((1 << 52) - 1) == 0;
            if power && y[i] != 0.0 && best.is_none_or(|(b, _)| y[i].abs() > b) {
                best = Some((y[i].abs(), k));
            }
        }
        let z = s.value();
        if let (Some((_, k)), true) = (best, z != 0.0 && z.is_finite()) {
            y[p.rowind[k]] += z / p.values[k];
        }
    }
}

/// Bounds from here on count as missing when y is repaired: rounding dust in z_j times such a bound is no dust.
pub fn far(b: f64) -> bool {
    b.abs() >= 1e6
}

/// A vector w of row multipliers with z_j = c_j - A_j'w >= t > 0 where only u_j is infinite (or far) and <= -t where only
/// l_j is (c = 0 when `cost` is false). A little of it added to an optimal y moves z off the wrong side of 0.
///
/// It is the dual solution of the relaxation with the costs c_j - t resp. c_j + t on these columns. As the shift is the only
/// change, w is nearly optimal as well, and the bound loses little.
pub fn interior(p: &Problem, l: &[f64], u: &[f64], cost: bool, cancel: &mut dyn FnMut() -> bool) -> Option<Vec<f64>> {
    let mut q = Problem { l: l.to_vec(), u: u.to_vec(), ..p.clone() };
    if !cost {
        // Without costs only the signs of w and z count, so the rows are relaxed until a point of the box satisfies them.
        q.c.fill(0.0);
        let mut row = vec![0.0; p.m];
        for j in 0..p.n {
            let x = 0f64.max(l[j]).min(u[j]);
            (p.colptr[j]..p.colptr[j + 1]).for_each(|k| row[p.rowind[k]] += p.values[k] * x);
        }
        if row.iter().any(|v| !v.is_finite()) {
            return None;
        }
        for i in 0..p.m {
            (q.rl[i], q.ru[i]) = (q.rl[i].min(row[i]), q.ru[i].max(row[i]));
        }
    }
    let c = q.c.clone();
    let most = c.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    let most = if most > 0.0 { most } else { 1.0 };
    for t in [1e-2, 1e-4, 1e-6] {
        for j in 0..p.n {
            q.c[j] = match (far(l[j]), far(u[j])) {
                (false, true) => c[j] - t * most,
                (true, false) => c[j] + t * most,
                _ => c[j],
            };
        }
        let s = solve(&q, &LpOptions::default(), None, cancel).ok()?;
        match s.status {
            Status::Optimal => return Some(s.y),
            Status::Unbounded | Status::NearUnbounded => {}
            _ => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multiples() {
        let g = Grid::new(&[6.0, -9.0, 0.0], &[true, true, false]).unwrap();
        assert_eq!((g.step, g.unit), (3.0, 1.0));
        for (v, w) in [(0.0, 0.0), (0.1, 3.0), (5e-324, 3.0), (3.0, 3.0), (3.0000000000000004, 6.0), (-0.5, 0.0), (-3.5, -3.0), (1e300, 1e300)] {
            assert_eq!(g.up(v), w);
        }
        assert_eq!(g.up(-INF), -INF);
        for s in (1..4000).map(|s| s as f64 * 2.0 + 1.0) {
            let g = Grid::new(&[s], &[true]).unwrap();
            for v in [s, -s, 77.0 * s, 1001.0 * s, 123456789.0 * s] {
                assert_eq!((g.up(v), g.up(v.next_down()), g.up(v.next_up())), (v, v, v + s));
            }
        }
        assert!(Grid::new(&[1.0, 1.0], &[true, false]).is_none());
        assert!(Grid::new(&[0.1], &[true]).is_none());
        assert!(Grid::new(&[0.0], &[true]).is_none());
        assert!(Grid::new(&[1e300], &[true]).is_none());
        assert_eq!(Grid::new(&[0.75, 0.5], &[true, true]).unwrap().up(0.3), 0.5);
    }

    #[test]
    fn free_columns_are_balanced() {
        // min t, t >= x_i + i, t free: y is a convex combination, here with rounding errors
        let n = 3;
        let p = Problem {
            m: 3, n: 1, colptr: vec![0, n], rowind: vec![0, 1, 2], values: vec![1.0; 3], c: vec![1.0],
            rl: vec![1.0, 2.0, 3.0], ru: vec![INF; 3], l: vec![-INF], u: vec![INF],
        };
        let mut y = [0.1, 0.2, 0.7000000000000002];
        let mut e = Eval::default();
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut y, true), -INF);
        balance(&p, &p.l, &p.u, &mut y, true);
        let b = e.lower(&p, &p.l, &p.u, &mut y, true);
        assert!((b - 2.6).abs() < 1e-9, "{b}");
    }

    #[test]
    fn the_bound_is_rounded_down() {
        // min x, 3 x >= 1: y = 1/3 rounded; the exact optimum 1/3 is above the nearest double
        let p = Problem {
            m: 1, n: 1, colptr: vec![0, 1], rowind: vec![0], values: vec![3.0], c: vec![1.0],
            rl: vec![1.0], ru: vec![INF], l: vec![0.0], u: vec![10.0],
        };
        let mut e = Eval::default();
        let b = e.lower(&p, &p.l, &p.u, &mut [1.0 / 3.0], true);
        assert!(b <= 1.0 / 3.0 && b > 0.333333333333333, "{b}");
        let b = e.lower(&p, &p.l, &p.u, &mut [0.34], true);
        assert!(b <= 0.34 - 0.2 + 1e-15 && b > 0.1399999, "{b}"); // 0.34 - 10 (3 0.34 - 1)
        assert_eq!(e.lower(&p, &p.l, &[INF], &mut [0.34], true), -INF);
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [f64::NAN], true), 0.0);
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [-1.0], true), 0.0); // ru is infinite: y becomes 0
    }

    #[test]
    fn violations_are_exact() {
        let p = Problem {
            m: 1, n: 2, colptr: vec![0, 1, 2], rowind: vec![0, 0], values: vec![1e16, 1.0], c: vec![0.0; 2],
            rl: vec![-INF], ru: vec![1e16], l: vec![0.0; 2], u: vec![1.0; 2],
        };
        let mut e = Eval::default();
        assert_eq!(e.violation(&p, &mut Vec::new(), &[1.0, 0.0]), 0.0);
        assert_eq!(e.violation(&p, &mut Vec::new(), &[1.0, 1.0]), 1.0);
        assert_eq!(e.violation(&p, &mut Vec::new(), &[1.0, -0.25]), 0.25);
        assert_eq!(e.violation(&p, &mut Vec::new(), &[f64::NAN, 0.0]), INF);
        assert_eq!(e.violation(&p, &mut Vec::new(), &[f64::MAX, 0.0]), INF);
    }

    // The numbers from here on are worked out by hand.

    fn one_row(values: &[f64], c: &[f64], rl: f64, l: f64, u: f64) -> Problem {
        let n = c.len();
        Problem {
            m: 1, n, colptr: (0..=n).collect(), rowind: vec![0; n], values: values.to_vec(), c: c.to_vec(),
            rl: vec![rl], ru: vec![INF], l: vec![l; n], u: vec![u; n],
        }
    }

    #[test]
    fn a_bound_and_its_noise() {
        let mut e = Eval::default();
        // 0.5 * 3 + 4 (2 - 0.5 * 8) + 0 = -6.5 with z = (-2, 0); terms 1.5 and 4 (2 + 4)
        let p = one_row(&[8.0, 2.0], &[2.0, 1.0], 3.0, 0.0, 4.0);
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [0.5], true), -6.5);
        assert_eq!((&e.z[..], e.noise), (&[-2.0, 0.0][..], 25.5 / 2f64.powi(46)));
        // without costs: 1.5 - 4 * 4 - 4 * 1
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [0.5], false), -18.5);
        // z = 1 - 3 (1/3 rounded) = 2^-54 is dust, here times 7
        let p = one_row(&[3.0], &[1.0], 1.0, 7.0, 9.0);
        let y = 1.0 / 3.0;
        e.lower(&p, &p.l, &p.u, &mut [y], true);
        assert_eq!(e.z, [2f64.powi(-54)]);
        assert!((e.noise / (y * 2f64.powi(-46) + 7.0 * 2f64.powi(-54)) - 1.0).abs() < 1e-15);
        // small multipliers count, but for those below 1e-60
        let p = one_row(&[1.0], &[1e-5], 2.0, 0.0, 4.0);
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [1e-5], true), 2e-5);
        let mut y = [1e-61];
        assert_eq!((e.lower(&p, &p.l, &p.u, &mut y, true), y), (0.0, [0.0]));
    }

    #[test]
    fn products_near_the_underflow() {
        let mut e = Eval::default();
        // 2^-90 * 2^-900 is below 2^-968, where products may be rounded: the bound has to be below the product
        let p = one_row(&[0.0], &[0.0], 2f64.powi(-900), 0.0, 1.0);
        let b = e.lower(&p, &p.l, &p.u, &mut [2f64.powi(-90)], true);
        assert!(b < 2f64.powi(-990) && b > 0.999 * 2f64.powi(-990), "{b:e}");
        // 2^-60 * 2^-900 is not
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [2f64.powi(-60)], true), 2f64.powi(-960));
        // in z it is given up
        let p = one_row(&[2f64.powi(-980)], &[1.0], 0.0, 0.0, 1.0);
        assert_eq!(e.lower(&p, &p.l, &p.u, &mut [1.0], true), -INF);
    }

    #[test]
    fn objective_and_size() {
        assert_eq!(Eval::default().objective(&[3.0, -2.0, 1e16, -1e16], &[4.0, 5.0, 1.0, 1.0]), (2.0, 2e16 + 22.0));
    }

    #[test]
    fn limits_of_the_grid() {
        let e = 2f64.powi(-20);
        let g = Grid::new(&[3.0 * e, 1.0], &[true, true]).unwrap();
        assert_eq!((g.step, g.unit), (e, e));
        assert!(Grid::new(&[e / 2.0], &[true]).is_none());
        let g = Grid::new(&[6.0, 9.0], &[true, true]).unwrap();
        let top = 2f64.powi(52);
        assert!(g.holds(top - 4.0) && !g.holds(top - 3.0) && g.holds(4.0 - top) && !g.holds(-top));
        // every number above 6 is rounded up to 9 or more
        assert_eq!((g.below(9.0), g.below(7.5)), (6.0, 6.0));
        assert_eq!((g.up(6.0), g.up(6.5)), (6.0, 9.0));
    }

    #[test]
    fn repairs_of_y() {
        let e = 2f64.powi(-20);
        assert_eq!(snap(&[0.25 + 1e-10, 5.0 * e - 1e-12, 0.3, 0.25 + 1e-8, 5e5 + 3e-7]), [0.25, 5.0 * e, 0.3, 0.25 + 1e-8, 5e5]);
        assert!(far(1e6) && far(-INF) && !far(999999.0));
        // x free with entries 1 and -2 and cost 1: y is rounded to multiples of 2^-40, then z goes to the row of the largest
        // multiplier with a power of two
        let p = Problem {
            m: 2, n: 1, colptr: vec![0, 2], rowind: vec![0, 1], values: vec![1.0, -2.0], c: vec![1.0],
            rl: vec![0.0; 2], ru: vec![INF; 2], l: vec![-INF], u: vec![INF],
        };
        let mut y = [0.4, 0.7];
        balance(&p, &p.l, &p.u, &mut y, true);
        let q = 2f64.powi(40);
        let first = (0.4 * q).round() / q;
        assert_eq!(y, [first, (first - 1.0) / 2.0]);
    }

    #[test]
    fn a_vector_inside() {
        // min c x, x >= 1 or x <= -1 as a row, x without the other bound: w = c -+ t max |c| with t = 0.01
        let p = one_row(&[1.0], &[4.0], 1.0, 0.0, INF);
        let w = interior(&p, &p.l, &p.u, true, &mut || false).unwrap();
        assert!((w[0] - 3.96).abs() < 1e-12, "{w:?}");
        let p = Problem { rl: vec![-INF], ru: vec![-1.0], ..one_row(&[1.0], &[-4.0], 0.0, -INF, 0.0) };
        let w = interior(&p, &p.l, &p.u, true, &mut || false).unwrap();
        assert!((w[0] + 3.96).abs() < 1e-12, "{w:?}");
        assert!(interior(&p, &p.l, &p.u, true, &mut || true).is_none());
    }
}
