//! Ruiz equilibration of [P A'; A 0] with cost scaling (Stellato et al. 2020, Algorithm 2), rounded to powers of two.

use crate::poll::Poll;
use crate::sparse::Csc;

/// Passes of the geometric scaling.
const GEOMETRIC: usize = 8;

pub struct Scaling {
    /// x = d * x^
    pub d: Vec<f64>,
    /// row i is multiplied by e[i]
    pub e: Vec<f64>,
    /// the cost is multiplied by c
    pub c: f64,
}

fn pow2(x: f64) -> f64 {
    if x.is_finite() && x > 0.0 {
        x.log2().round().clamp(-300.0, 300.0).exp2()
    } else {
        1.0
    }
}

/// The power of two at or above |x|, from the exponent of x: a factor 2^k in x is the same factor in the result.
pub fn above(x: f64) -> f64 {
    if x.is_finite() && x != 0.0 {
        let e = |v: f64| (v.to_bits() >> 52 & 0x7ff) as i32 - 1022;
        let k = if x.abs() < f64::MIN_POSITIVE { e(x * 600f64.exp2()) - 600 } else { e(x) };
        (k.clamp(-1000, 1000) as f64).exp2()
    } else {
        1.0
    }
}

/// `stop` is asked between the passes; after a cancel the result is of no use.
pub fn ruiz(p: &Csc, q: &[f64], a: &Csc, stop: &Poll) -> Scaling {
    let (n, m) = (a.ncols, a.nrows);
    let mut d = vec![1.0f64; n];
    let mut e = vec![1.0f64; m];
    let mut c = 1.0f64;
    // first the units of the rows and of the cost, so that they have no influence on the result
    let mut r0 = vec![0f64; m];
    for (&i, v) in a.rowind.iter().zip(&a.values) {
        r0[i] = r0[i].max(v.abs());
    }
    r0.iter_mut().for_each(|t| *t = 1.0 / above(*t));
    let c0 = 1.0 / above(q.iter().chain(&p.values).fold(0f64, |t, v| t.max(v.abs())));
    let pv: Vec<f64> = p.values.iter().map(|v| (c0 * v).abs()).collect();
    let av: Vec<f64> = a.rowind.iter().zip(&a.values).map(|(&i, v)| (r0[i] * v).abs()).collect();
    let work = 8 * (pv.len() + av.len()) + n + m;
    // calls f(row or column, scaled entry) for both places of each entry; rows count from n
    let each = |c: f64, d: &[f64], e: &[f64], rows: bool, f: &mut dyn FnMut(usize, usize, f64)| {
        for j in 0..n {
            for k in p.colptr[j]..p.colptr[j + 1] {
                f(p.rowind[k], j, c * pv[k] * d[p.rowind[k]] * d[j]);
            }
            if rows {
                for k in a.colptr[j]..a.colptr[j + 1] {
                    f(n + a.rowind[k], j, e[a.rowind[k]] * av[k] * d[j]);
                }
            }
        }
    };
    // Ruiz's equilibration stops at the first scaling whose largest entries are all 1, whatever the others are. So first the
    // geometric mean of the smallest and the largest entry of each row and column, a few times over.
    for _ in 0..GEOMETRIC {
        if stop.tick(work) {
            break;
        }
        let mut t = vec![[f64::INFINITY, 0f64]; n + m];
        each(1.0, &d, &e, true, &mut |i, j, v| {
            if v > 0.0 {
                for k in [i, j] {
                    t[k] = [t[k][0].min(v), t[k][1].max(v)];
                }
            }
        });
        let mut most = 1f64;
        for (s, [lo, hi]) in d.iter_mut().chain(e.iter_mut()).zip(t) {
            let g = lo.sqrt() * hi.sqrt();
            if g > 0.0 && g.is_finite() {
                *s /= g.sqrt();
                most = most.max(g).max(1.0 / g);
            }
        }
        if most < 1.5 {
            break;
        }
    }
    let inv = |t: f64| if t > 0.0 && t.is_finite() { 1.0 / t.sqrt() } else { 1.0 };
    for _ in 0..15 {
        if stop.tick(work) {
            break;
        }
        let mut t = vec![0f64; n + m];
        each(c, &d, &e, true, &mut |i, j, v| {
            t[i] = t[i].max(v);
            t[j] = t[j].max(v);
        });
        let mut worst = 0f64;
        for (s, t) in d.iter_mut().chain(e.iter_mut()).zip(&t) {
            worst = worst.max((1.0 - inv(*t)).abs());
            *s *= inv(*t);
        }
        let mut np = vec![0f64; n];
        each(c, &d, &e, false, &mut |i, j, v| {
            np[i] = np[i].max(v);
            np[j] = np[j].max(v);
        });
        let mean = np.iter().sum::<f64>() / n.max(1) as f64;
        let top = q.iter().zip(&d).fold(mean, |t, (v, s)| t.max((c * (c0 * v) * s).abs()));
        if top > 0.0 && top.is_finite() {
            c /= top;
        }
        if worst < 0.05 {
            break;
        }
    }
    for t in d.iter_mut().chain(e.iter_mut()) {
        *t = pow2(*t);
    }
    e.iter_mut().zip(&r0).for_each(|(t, r)| *t *= r);
    Scaling { d, e, c: pow2(c) * c0 }
}
