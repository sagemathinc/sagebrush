//! The problem the iteration works on: rotated cones turned into standard ones, then rows, columns, the cost and the
//! right-hand side multiplied by powers of two (so that this step does not round).
//!
//! The row and column factors come from the simultaneous iteration of Ruiz (RAL-TR-2001-034, Algorithm 2.1) applied to
//! the matrix [A; G], with one common factor for all rows of a second-order cone.

use crate::cone::Block;
use crate::dd::{exponent, pow2};
use crate::{Cancel, Cone, Csc, Error, Problem, Watch};
use std::f64::consts::FRAC_1_SQRT_2;

pub(crate) struct Scaled {
    pub c: Vec<f64>,
    pub g: Csc,
    pub h: Vec<f64>,
    pub a: Csc,
    pub b: Vec<f64>,
    pub blocks: Vec<Block>,
    /// original x = dx * xhat, y = dy * yhat, z = dz * zhat, s = ds * shat (before the rotation back)
    pub dx: Vec<f64>,
    pub dy: Vec<f64>,
    pub dz: Vec<f64>,
    pub ds: Vec<f64>,
    /// original primal residual rows = rpb, rpg times the scaled ones; dual residual = rd times the scaled one
    pub rpb: Vec<f64>,
    pub rd: Vec<f64>,
    /// original objective = obj times the scaled one
    pub obj: f64,
}

/// G and h after the rotation; zeros are dropped.
fn rotate(p: &Problem, watch: &mut Watch) -> Result<(Csc, Vec<f64>), Error> {
    let m = p.g.nrows;
    let mut first = vec![false; m];
    let mut any = false;
    let mut off = 0;
    let mut h = p.h.clone();
    for k in &p.cones {
        if let Cone::Rotated(_) = k {
            first[off] = true;
            any = true;
            let (u, v) = (h[off] * FRAC_1_SQRT_2, h[off + 1] * FRAC_1_SQRT_2);
            h[off] = u + v;
            h[off + 1] = u - v;
        }
        off += k.dim();
    }
    let mut g = Csc::zeros(m, p.g.ncols);
    let nz = p.g.values.len() * if any { 2 } else { 1 };
    (g.rowidx, g.values) = (Vec::with_capacity(nz), Vec::with_capacity(nz));
    let longest = p.g.colptr.windows(2).map(|w| w[1] - w[0]).max().unwrap_or(0);
    let mut col: Vec<(usize, f64)> = Vec::with_capacity(longest);
    for j in 0..p.g.ncols {
        watch.tick(10 * (p.g.colptr[j + 1] - p.g.colptr[j]) + 10)?;
        col.clear();
        col.extend(p.g.col(j).filter(|e| e.1 != 0.0));
        col.sort_unstable_by_key(|e| e.0);
        let mut q = 0;
        while q < col.len() {
            let (i, v) = col[q];
            q += 1;
            let base = if !any {
                None
            } else if first[i] {
                Some(i)
            } else if i > 0 && first[i - 1] {
                Some(i - 1)
            } else {
                None
            };
            let mut push = |i: usize, v: f64| {
                if v != 0.0 {
                    g.rowidx.push(i);
                    g.values.push(v);
                }
            };
            match base {
                None => push(i, v),
                Some(b) => {
                    let (mut u, mut w) = if i == b { (v, 0.0) } else { (0.0, v) };
                    if i == b && q < col.len() && col[q].0 == b + 1 {
                        w = col[q].1;
                        q += 1;
                    }
                    u *= FRAC_1_SQRT_2;
                    w *= FRAC_1_SQRT_2;
                    push(b, u + w);
                    push(b + 1, u - w);
                }
            }
        }
        g.colptr[j + 1] = g.values.len();
    }
    Ok((g, h))
}

/// Maps a vector back; the rotation is its own inverse.
pub(crate) fn rotate_vec(cones: &[Cone], v: &mut [f64]) {
    let mut off = 0;
    for k in cones {
        if let Cone::Rotated(_) = k {
            let (u, w) = (v[off] * FRAC_1_SQRT_2, v[off + 1] * FRAC_1_SQRT_2);
            v[off] = u + w;
            v[off + 1] = u - w;
        }
        off += k.dim();
    }
}

pub(crate) fn build(p: &Problem, cancel: Cancel) -> Result<Scaled, Error> {
    let mut watch = Watch::new(cancel);
    let n = p.c.len();
    let (mut g, mut h) = rotate(p, &mut watch)?;
    let mut a = p.a.clone();
    // blocks: neighbouring half-lines are one block
    let mut blocks: Vec<Block> = Vec::with_capacity(p.cones.len());
    let mut off = 0;
    for k in &p.cones {
        let len = k.dim();
        let soc = !matches!(k, Cone::NonNeg(_)) && len > 1;
        if len > 0 {
            match blocks.last_mut() {
                Some(b) if !soc && !b.soc => b.len += len,
                _ => blocks.push(Block { off, len, soc }),
            }
        }
        off += len;
    }
    // exponents of the factors; magnitudes are handled as logarithms, so that nothing overflows
    let lg = |v: f64| if v == 0.0 { f64::NEG_INFINITY } else { v.abs().log2() };
    let mut logs = |values: &[f64]| -> Result<Vec<f64>, Error> {
        let mut l = Vec::with_capacity(values.len());
        for v in values.chunks(1 << 16) {
            watch.tick(10 * v.len())?;
            l.extend(v.iter().map(|&v| lg(v)));
        }
        Ok(l)
    };
    let (gl, al) = (logs(&g.values)?, logs(&a.values)?);
    let (mut ex, mut ea, mut eg) = (vec![0.0f64; n], vec![0.0f64; a.nrows], vec![0.0f64; g.nrows]);
    for _ in 0..12 {
        let mut cx = vec![f64::NEG_INFINITY; n];
        let mut ra = vec![f64::NEG_INFINITY; a.nrows];
        let mut rg = vec![f64::NEG_INFINITY; g.nrows];
        watch.tick(4 * (n + a.nrows + g.nrows))?;
        for j in 0..n {
            watch.tick(4 * (g.colptr[j + 1] - g.colptr[j] + a.colptr[j + 1] - a.colptr[j]))?;
            for q in g.colptr[j]..g.colptr[j + 1] {
                let i = g.rowidx[q];
                let v = gl[q] + ex[j] + eg[i];
                cx[j] = cx[j].max(v);
                rg[i] = rg[i].max(v);
            }
            for q in a.colptr[j]..a.colptr[j + 1] {
                let i = a.rowidx[q];
                let v = al[q] + ex[j] + ea[i];
                cx[j] = cx[j].max(v);
                ra[i] = ra[i].max(v);
            }
        }
        for b in blocks.iter().filter(|b| b.soc) {
            let r = &mut rg[b.off..b.off + b.len];
            let m = r.iter().fold(f64::NEG_INFINITY, |m, &x| m.max(x));
            r.iter_mut().for_each(|x| *x = m);
        }
        let mut worst = 0.0f64;
        for (e, r) in ex.iter_mut().zip(&cx).chain(ea.iter_mut().zip(&ra)).chain(eg.iter_mut().zip(&rg)) {
            if r.is_finite() {
                *e -= 0.5 * r;
                worst = worst.max(r.abs());
            }
        }
        if worst < 0.5 {
            break;
        }
    }
    let rnd = |e: &[f64]| -> Vec<i32> { e.iter().map(|x| x.round().clamp(-900.0, 900.0) as i32).collect() };
    let (ex, ea, eg) = (rnd(&ex), rnd(&ea), rnd(&eg));
    // two factors, so that an intermediate product stays in range
    let mul = |v: f64, k: i32| v * pow2(k / 2) * pow2(k - k / 2);
    for j in 0..n {
        watch.tick(4 * (g.colptr[j + 1] - g.colptr[j] + a.colptr[j + 1] - a.colptr[j]))?;
        for q in g.colptr[j]..g.colptr[j + 1] {
            g.values[q] = mul(g.values[q], ex[j] + eg[g.rowidx[q]]);
        }
        for q in a.colptr[j]..a.colptr[j + 1] {
            a.values[q] = mul(a.values[q], ex[j] + ea[a.rowidx[q]]);
        }
    }
    // cost and right-hand side to largest entry about 1
    let top = |it: &mut dyn Iterator<Item = (f64, i32)>| -> i32 {
        it.filter(|e| e.0 != 0.0).map(|(v, k)| exponent(v) + k).max().unwrap_or(0)
    };
    let kc = -top(&mut p.c.iter().copied().zip(ex.iter().copied()));
    let kh = -top(&mut h.iter().copied().zip(eg.iter().copied()).chain(p.b.iter().copied().zip(ea.iter().copied())));
    let c = p.c.iter().zip(&ex).map(|(&v, &k)| mul(v, k + kc)).collect();
    h.iter_mut().zip(&eg).for_each(|(v, &k)| *v = mul(*v, k + kh));
    let b = p.b.iter().zip(&ea).map(|(&v, &k)| mul(v, k + kh)).collect();
    let pw = |e: &[i32], s: i32, k: i32| -> Vec<f64> { e.iter().map(|&x| pow2(s * x + k)).collect() };
    Ok(Scaled {
        c,
        h,
        b,
        a,
        g,
        blocks,
        dx: pw(&ex, 1, -kh),
        dy: pw(&ea, 1, -kc),
        dz: pw(&eg, 1, -kc),
        ds: pw(&eg, -1, -kh),
        rpb: pw(&ea, -1, -kh),
        rd: pw(&ex, -1, -kc),
        obj: pow2(-kc - kh),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The second problem of check/trace.py, which computes the exponents of all factors in 60 digits:
    /// columns -4 -2 -6 -4, row of A -2, rows of G -4 -1, -6 (cone), 1 (cone), cost -7, right-hand side -4.
    #[test]
    fn factors_of_ruiz() {
        let g: [[f64; 4]; 9] = [
            [256.0, 48.0, 0.0, -208.0],
            [0.0, -1.75, 100.0, 0.0],
            [-288.0, 0.0, 2800.0, 0.0],
            [384.0, 26.0, 0.0, 0.0],
            [0.0, 28.0, -1200.0, 36.0],
            [0.0, 0.0, -34.375, 0.28125],
            [-2.75, 0.0, 0.0, -0.0625],
            [2.5, 0.0, 25.0, 0.0],
            [0.0, -0.171875, 0.0, 0.21875],
        ];
        let t: Vec<_> = (0..36).map(|q| (q / 4, q % 4, g[q / 4][q % 4])).collect();
        let a = [12.0, 1.0, 150.0, 2.0];
        let p = Problem {
            c: vec![1180.0, 133.0, -11650.0, -14.0],
            g: Csc::from_triplets(9, 4, &t).unwrap(),
            h: vec![-176.0, 52.75, 1176.0, 374.0, -524.0, -16.5, -2.5, 14.875, 0.796875],
            a: Csc::from_triplets(1, 4, &[(0, 0, a[0]), (0, 1, a[1]), (0, 2, a[2]), (0, 3, a[3])]).unwrap(),
            b: vec![90.0],
            cones: vec![Cone::NonNeg(2), Cone::Soc(3), Cone::Rotated(4)],
        };
        let q = build(&p, &|| false).unwrap();
        let two = |e: &[i32]| -> Vec<f64> { e.iter().map(|&e| 2f64.powi(e)).collect() };
        // x = 2^(e + 4) xhat; y, z = 2^(e + 7) times the scaled ones; s, the rows = 2^(4 - e); the columns = 2^(7 - e)
        assert_eq!(q.dx, two(&[0, 2, -2, 0]));
        assert_eq!(q.dy, two(&[5]));
        assert_eq!(q.dz, two(&[3, 6, 1, 1, 1, 8, 8, 8, 8]));
        assert_eq!(q.ds, two(&[8, 5, 10, 10, 10, 3, 3, 3, 3]));
        assert_eq!((q.rpb, q.rd, q.obj), (two(&[6]), two(&[11, 9, 13, 11]), 2048.0));
        assert_eq!((q.c[0], q.b[0], q.h[0], q.a.values[0], q.g.values[0]), (1180.0 / 2048.0, 90.0 / 64.0, -176.0 / 256.0, 12.0 / 64.0, 1.0));
        // Rotated(4): (u, v) = (-16.5, -2.5) becomes (-19, -14) / sqrt 2, times 2^(1 - 4)
        assert!((q.h[5] + 19.0 * 0.5f64.sqrt() / 8.0).abs() < 1e-15 && (q.h[6] + 14.0 * 0.5f64.sqrt() / 8.0).abs() < 1e-15);
    }
}
