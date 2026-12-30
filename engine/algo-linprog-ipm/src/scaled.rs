//! The program in the form the iteration works on: min c'x, A x = b, l <= x <= u, with slacks, without fixed
//! columns and free rows, and scaled by powers of two.

use crate::measure::{times, Sum};
use crate::Lp;

pub struct Scaled {
    pub m: usize,
    pub n: usize,
    pub ptr: Vec<usize>,
    pub row: Vec<usize>,
    pub val: Vec<f64>,
    pub b: Vec<f64>,
    pub c: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
    /// the caller's objective is this times the scaled one, up to a constant
    pub unit: f64,
    cols: Vec<usize>,
    rows: Vec<usize>,
    /// x = xs * (scaled x), y = ys * (scaled y)
    xs: Vec<f64>,
    ys: Vec<f64>,
}

/// 2^e with e the rounded binary logarithm of v, kept in a range where products of three stay finite.
fn power(v: f64) -> f64 {
    if v > 0.0 && v.is_finite() {
        2f64.powi(v.log2().round().clamp(-300.0, 300.0) as i32)
    } else {
        1.0
    }
}

/// The two limits of [`Scaled::new`]: none, and 2^6. Without a limit one entry of 1e-17 beside entries of 1 (a rounding error, or
/// a high power) gives its row or column a factor of 1e8. With it Netlib's greenbea, greenbeb and scfxm3 fail. So the second
/// one is only for programs that the first one doesn't solve.
pub const WIDE: f64 = f64::INFINITY;
pub const NARROW: f64 = 6.0;

impl Scaled {
    /// `spread`: in the geometric scaling, an entry less than 2^-spread times the largest of its row or column counts as that much.
    pub fn new(lp: &Lp, spread: f64) -> Scaled {
        let fixed: Vec<f64> = (0..lp.n).map(|j| if lp.l[j] == lp.u[j] { lp.l[j] } else { 0.0 }).collect();
        let shift = times(lp, &fixed);
        let cols: Vec<usize> = (0..lp.n).filter(|&j| lp.l[j] < lp.u[j]).collect();
        let mut used = vec![false; lp.m];
        for &j in &cols {
            for p in lp.ptr[j]..lp.ptr[j + 1] {
                used[lp.row[p]] |= lp.val[p] != 0.0;
            }
        }
        let rows: Vec<usize> = (0..lp.m).filter(|&i| used[i] && (lp.rl[i].is_finite() || lp.ru[i].is_finite())).collect();
        let mut place = vec![usize::MAX; lp.m];
        for (t, &i) in rows.iter().enumerate() {
            place[i] = t;
        }
        let (m, k) = (rows.len(), cols.len());
        let (mut ptr, mut row, mut val) = (vec![0], Vec::new(), Vec::new());
        for &j in &cols {
            for p in lp.ptr[j]..lp.ptr[j + 1] {
                if lp.val[p] != 0.0 && place[lp.row[p]] != usize::MAX {
                    row.push(place[lp.row[p]]);
                    val.push(lp.val[p]);
                }
            }
            ptr.push(row.len());
        }
        let (rs, cs) = equilibrate(m, &ptr, &row, &val, spread);
        for j in 0..k {
            for p in ptr[j]..ptr[j + 1] {
                val[p] = val[p] * rs[row[p]] * cs[j];
            }
        }
        let mut c: Vec<f64> = cols.iter().zip(&cs).map(|(&j, s)| lp.c[j] * s).collect();
        let mut l: Vec<f64> = cols.iter().zip(&cs).map(|(&j, s)| lp.l[j] / s).collect();
        let mut u: Vec<f64> = cols.iter().zip(&cs).map(|(&j, s)| lp.u[j] / s).collect();
        let mut b = vec![0.0; m];
        for t in 0..m {
            let i = rows[t];
            let (lo, hi) = ((lp.rl[i] - shift[i]) * rs[t], (lp.ru[i] - shift[i]) * rs[t]);
            if lp.rl[i] == lp.ru[i] {
                b[t] = lo;
            } else {
                // row t: (A x)_t - s = 0, lo <= s <= hi
                row.push(t);
                val.push(-1.0);
                ptr.push(row.len());
                c.push(0.0);
                l.push(lo);
                u.push(hi);
            }
        }
        let n = c.len();
        // sizes of the right-hand side and of the costs
        let largest = |v: &mut dyn Iterator<Item = f64>| v.filter(|t| t.is_finite()).fold(0.0f64, |a, t| a.max(t.abs()));
        let near = |lo: f64, hi: f64| if lo.abs() < hi.abs() { lo } else { hi };
        let xb = power(largest(&mut b.iter().copied().chain(l.iter().zip(&u).map(|(&a, &b)| near(a, b)))));
        let yb = power(largest(&mut c.iter().copied()));
        b.iter_mut().chain(l.iter_mut()).chain(u.iter_mut()).for_each(|t| *t /= xb);
        c.iter_mut().for_each(|t| *t /= yb);
        Scaled {
            m,
            n,
            ptr,
            row,
            val,
            b,
            c,
            l,
            u,
            unit: xb * yb,
            cols,
            rows,
            xs: cs.iter().map(|s| s * xb).collect(),
            ys: rs.iter().map(|s| s * yb).collect(),
        }
    }

    /// Whether both have the same factors.
    pub fn same(&self, other: &Scaled) -> bool {
        self.xs == other.xs && self.ys == other.ys
    }

    /// The caller's x of a scaled x, moved into [l, u].
    pub fn x(&self, lp: &Lp, x: &[f64]) -> Vec<f64> {
        let mut r: Vec<f64> = lp.l.iter().zip(&lp.u).map(|(&l, &u)| if l == u { l } else { 0.0 }).collect();
        for (t, &j) in self.cols.iter().enumerate() {
            r[j] = (x[t] * self.xs[t]).max(lp.l[j]).min(lp.u[j]);
        }
        r
    }

    /// The caller's direction of a scaled direction, with wrong signs set to 0.
    pub fn direction(&self, lp: &Lp, d: &[f64]) -> Vec<f64> {
        let mut r = vec![0.0; lp.n];
        for (t, &j) in self.cols.iter().enumerate() {
            let v = d[t] * self.xs[t];
            r[j] = if (v < 0.0 && lp.l[j].is_finite()) || (v > 0.0 && lp.u[j].is_finite()) { 0.0 } else { v };
        }
        r
    }

    /// The caller's y of a scaled y, with parts on an infinite bound set to 0.
    pub fn y(&self, lp: &Lp, y: &[f64]) -> Vec<f64> {
        let mut r = vec![0.0; lp.m];
        for (t, &i) in self.rows.iter().enumerate() {
            let v = y[t] * self.ys[t];
            r[i] = if (v > 0.0 && lp.rl[i].is_infinite()) || (v < 0.0 && lp.ru[i].is_infinite()) { 0.0 } else { v };
        }
        r
    }

    /// r += s A x
    pub fn add_ax(&self, s: f64, x: &[f64], r: &mut [f64]) {
        for (j, &t) in x.iter().enumerate() {
            let t = s * t;
            for p in self.ptr[j]..self.ptr[j + 1] {
                r[self.row[p]] += t * self.val[p];
            }
        }
    }

    /// b - A x, each entry summed without rounding errors of the first order.
    pub fn residual(&self, x: &[f64]) -> Vec<f64> {
        let mut r: Vec<Sum> = self.b.iter().map(|&b| Sum::from(b)).collect();
        for (j, &t) in x.iter().enumerate() {
            for p in self.ptr[j]..self.ptr[j + 1] {
                r[self.row[p]].add_product(-self.val[p], t);
            }
        }
        r.iter().map(|s| s.get()).collect()
    }

    /// (A'y)_j
    pub fn aty(&self, j: usize, y: &[f64]) -> f64 {
        let (a, b) = (self.ptr[j], self.ptr[j + 1]);
        self.row[a..b].iter().zip(&self.val[a..b]).map(|(&i, &v)| v * y[i]).sum()
    }
}

/// Row and column factors, powers of two: passes of 1 / sqrt(smallest * largest) over rows and columns, then
/// 1 / largest over columns.
fn equilibrate(m: usize, ptr: &[usize], row: &[usize], val: &[f64], spread: f64) -> (Vec<f64>, Vec<f64>) {
    let n = ptr.len() - 1;
    // logarithms: no overflow
    let lg: Vec<f64> = val.iter().map(|v| v.abs().log2()).collect();
    let (mut r, mut c) = (vec![0.0f64; m], vec![0.0f64; n]);
    let (least, most) = lg.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &v| (a.min(v), b.max(v)));
    if most - least > 4.0 || most > 4.0 || least < -4.0 {
        for _ in 0..5 {
            let (mut lo, mut hi) = (vec![f64::INFINITY; m], vec![f64::NEG_INFINITY; m]);
            for j in 0..n {
                for p in ptr[j]..ptr[j + 1] {
                    let v = lg[p] + c[j];
                    lo[row[p]] = lo[row[p]].min(v);
                    hi[row[p]] = hi[row[p]].max(v);
                }
            }
            for i in 0..m {
                if lo[i].is_finite() {
                    r[i] = -0.5 * (lo[i].max(hi[i] - spread) + hi[i]);
                }
            }
            for j in 0..n {
                let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
                for p in ptr[j]..ptr[j + 1] {
                    let v = lg[p] + r[row[p]];
                    lo = lo.min(v);
                    hi = hi.max(v);
                }
                if lo.is_finite() {
                    c[j] = -0.5 * (lo.max(hi - spread) + hi);
                }
            }
        }
    }
    for j in 0..n {
        let hi = (ptr[j]..ptr[j + 1]).map(|p| lg[p] + r[row[p]]).fold(f64::NEG_INFINITY, f64::max);
        if hi.is_finite() {
            c[j] = -hi;
        }
    }
    let p2 = |v: &f64| 2f64.powi(v.round().clamp(-300.0, 300.0) as i32);
    (r.iter().map(p2).collect(), c.iter().map(p2).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::numbers;

    /// What goes back to the caller, by hand: x is moved into its bounds; a direction loses its parts against a finite bound, and y those on an infinite one.
    #[test]
    fn the_way_back() {
        let inf = f64::INFINITY;
        let p = Lp { m: 2, n: 4, ptr: vec![0, 1, 2, 3, 4], row: vec![0, 1, 0, 1], val: vec![1.0; 4], c: vec![1.0; 4], rl: vec![1.0, -inf], ru: vec![inf, 1.0], l: vec![0.0, -inf, -1.0, -inf], u: vec![inf, 1.0, 1.0, inf] };
        let s = Scaled::new(&p, WIDE);
        assert_eq!((&s.xs[..], &s.ys[..]), (&[1.0; 4][..], &[1.0; 2][..]));
        for (t, x, d) in [(3.0, [3.0, 1.0, 1.0, 3.0], [3.0, 0.0, 0.0, 3.0]), (-3.0, [0.0, -3.0, -1.0, -3.0], [0.0, -3.0, 0.0, -3.0])] {
            assert_eq!((s.x(&p, &[t; 6]), s.direction(&p, &[t; 6])), (x.to_vec(), d.to_vec()));
        }
        assert_eq!((s.y(&p, &[2.0, 2.0]), s.y(&p, &[-2.0, -2.0])), (vec![2.0, 0.0], vec![0.0, -2.0]));
    }

    /// One equation a x1 + b x2 = 1; the factors of x, by hand. (1, 16) is within the factor of 16, so only the columns get factors, 1 and 1/16. (1, 24)
    /// has an entry above 16 and (1/3, 8) a ratio of 24, so the row gets a factor too. For (1, 24): the row 2^-2.29, the columns 2^2.29 and 2^-2.29, rounded
    /// 1/4, 4 and 1/4, and the right-hand side is 1/4. For (1/3, 8): 2^-0.71, 2^2.29 and 2^-2.29, so 1/2, 4, 1/4 and 1/2. (By the columns' maxima alone these
    /// two would have (1, 1/32) and (4, 1/8).)
    #[test]
    fn when_the_rows_are_scaled() {
        for (a, x) in [([1.0, 16.0], [1.0, 0.0625]), ([1.0, 24.0], [1.0, 0.0625]), ([1.0 / 3.0, 8.0], [2.0, 0.125])] {
            let p = Lp { m: 1, n: 2, ptr: vec![0, 1, 2], row: vec![0, 0], val: a.to_vec(), c: vec![1.0; 2], rl: vec![1.0], ru: vec![1.0], l: vec![0.0; 2], u: vec![f64::INFINITY; 2] };
            assert_eq!(Scaled::new(&p, WIDE).xs, x, "{a:?}");
        }
    }

    /// The program SPREAD of check/fixed.py, with the factors computed there.
    #[test]
    fn the_scaling_factors() {
        let inf = f64::INFINITY;
        let p = Lp {
            m: 4,
            n: 5,
            ptr: vec![0, 3, 5, 8, 11, 12],
            row: vec![1, 2, 3, 1, 3, 0, 2, 3, 0, 2, 3, 0],
            val: vec![3072.0, 32768.0, 18.0, 40.0, 0.140625, 20.0, 0.00439453125, 0.00054931640625, 10.0, 192.0, 1792.0, 16.0],
            c: vec![1.0, 8.0, 6.0, 4.0, 6.0],
            rl: vec![3.0, 2.0, -inf, -5.0],
            ru: vec![3.0, inf, 7.0, 60.0],
            l: vec![0.0, 0.0, -inf, 1.5, 0.5],
            u: vec![inf, 3.0, inf, 1.5, inf],
        };
        let s = Scaled::new(&p, WIDE);
        assert_eq!((&s.xs[..], &s.ys[..], s.unit), (&numbers::SPREAD_X[..], &numbers::SPREAD_Y[..], numbers::SPREAD_UNIT[0]));
        let t = Scaled::new(&p, NARROW);
        assert_eq!((&t.xs[..], &t.ys[..], t.unit), (&numbers::NARROW_X[..], &numbers::NARROW_Y[..], numbers::NARROW_UNIT[0]));
        assert!(!s.same(&t) && s.same(&Scaled::new(&p, WIDE)));
    }
}
