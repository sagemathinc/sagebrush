//! From an iterate to a statement about the caller's problem. Everything reported is recomputed here from the caller's
//! data and the returned vectors, with products and sums carried in double-double; s and z are first put inside the
//! cone, which `inside` decides with a rounding error bound.

use crate::dd::{dot, each, exponent, norm, pow2, worst, Dd};
use crate::{Cancel, Cone, Csc, Error, Options, Problem, Solution, Status, Stop, Watch};

/// kind 0: divide by tau; 1: certificate (y, z); 2: certificate (x, s).
pub(crate) struct Point {
    pub kind: usize,
    pub x: Vec<f64>,
    pub s: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub tau: f64,
}

/// True only if v is in the cone; may be false for points within about 1e-30 k^2 (relative) of the boundary.
fn inside(k: Cone, v: &[f64]) -> bool {
    let m = v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if v.iter().any(|x| !x.is_finite()) {
        return false;
    }
    let lead = match k {
        Cone::NonNeg(_) => return v.iter().all(|&x| x >= 0.0),
        Cone::Soc(_) => 1,
        Cone::Rotated(_) => 2,
    };
    if v[..lead].iter().any(|&x| x < 0.0) {
        return false;
    }
    if v[lead..].iter().all(|&x| x == 0.0) {
        return true;
    }
    // largest entry in [1, 2): no overflow, and what underflows is far below the bound
    let sc = pow2(-exponent(m));
    let (t, u) = (v[0] * sc, v[lead - 1] * sc);
    let mut d = Dd::default();
    d.add_prod(t, u);
    if lead == 2 {
        d.add_prod(t, u);
    }
    for &x in &v[lead..] {
        let x = x * sc;
        d.add_prod(-x, x);
    }
    let n = 2.0 * v.len() as f64 + 4.0;
    // |computed - exact| <= 8 (n u)^2 * (sum of absolute values), and that sum is below 4 t u if d >= 0
    d.value() > 8.0 * (n * f64::EPSILON).powi(2) * 4.0 * t * u + f64::MIN_POSITIVE
}

/// Moves v into the cone by raising its leading entries as little as rounding allows.
fn push_inside(cones: &[Cone], v: &mut [f64]) {
    let mut off = 0;
    for &k in cones {
        let v = &mut v[off..off + k.dim()];
        off += k.dim();
        match k {
            Cone::NonNeg(_) => v.iter_mut().for_each(|x| *x = if *x > 0.0 { *x } else { 0.0 }),
            Cone::Soc(_) if !inside(k, v) => {
                v[0] = v[0].max(norm(&v[1..]));
                let mut e = f64::EPSILON;
                while e < 1.0 && !inside(k, v) {
                    v[0] += v[0] * e;
                    e *= 2.0;
                }
            }
            Cone::Rotated(_) if !inside(k, v) => {
                // (u + a)(v + a) = ||w||^2 / 2, a >= 0
                let r = std::f64::consts::FRAC_1_SQRT_2 * norm(&v[2..]);
                let (p, q) = (v[0].max(0.0), v[1].max(0.0));
                let h = 0.5 * (p - q);
                let a = (norm(&[h, r]) - 0.5 * (p + q)).max(0.0);
                (v[0], v[1]) = (p + a, q + a);
                let mut e = f64::EPSILON;
                while e < 1.0 && !inside(k, v) {
                    let top = v[0].max(v[1]) * e;
                    v[0] += v[0] * e + top * 0.5 * e;
                    v[1] += v[1] * e + top * 0.5 * e;
                    e *= 2.0;
                }
            }
            _ => {}
        }
    }
}

fn all_inside(cones: &[Cone], v: &[f64]) -> bool {
    let mut off = 0;
    cones.iter().all(|&k| {
        off += k.dim();
        inside(k, &v[off - k.dim()..off])
    })
}

/// || f M v + s - t ||, squared parts collected in `out`
fn primal_rows(m: &Csc, v: &[f64], s: Option<&[f64]>, t: Option<&[f64]>, out: &mut Vec<f64>, watch: &mut Watch) -> Result<(), Error> {
    let mut acc = vec![Dd::default(); m.nrows];
    for j in 0..m.ncols {
        watch.tick(8 * (m.colptr[j + 1] - m.colptr[j]) + 1)?;
        for (i, a) in m.col(j) {
            acc[i].add_prod(a, v[j]);
        }
    }
    for (i, mut a) in acc.into_iter().enumerate() {
        if let Some(s) = s {
            a.add(s[i]);
        }
        if let Some(t) = t {
            a.add(-t[i]);
        }
        out.push(a.value());
    }
    Ok(())
}

/// G'z + A'y + c
fn dual_rows(p: &Problem, y: &[f64], z: &[f64], with_c: bool, watch: &mut Watch) -> Result<Vec<f64>, Error> {
    (0..p.c.len())
        .map(|j| {
            watch.tick(8 * (p.g.colptr[j + 1] - p.g.colptr[j] + p.a.colptr[j + 1] - p.a.colptr[j]) + 1)?;
            let mut d = Dd::default();
            p.g.col(j).for_each(|(i, a)| d.add_prod(a, z[i]));
            p.a.col(j).for_each(|(i, a)| d.add_prod(a, y[i]));
            if with_c {
                d.add(p.c[j]);
            }
            Ok(d.value())
        })
        .collect()
}

fn hzby(p: &Problem, y: &[f64], z: &[f64]) -> f64 {
    let mut d = dot(&p.h, z);
    for (&a, &b) in p.b.iter().zip(y) {
        d.add_prod(a, b);
    }
    d.value()
}

fn scale(v: &mut [f64], f: f64) {
    v.iter_mut().for_each(|x| *x *= f);
}

/// The solution for one candidate, with its largest error relative to 1 (compared with `tol`). The error is infinite if
/// any number that enters it is NaN or infinite, or if s or z is not in the cone.
fn measure(p: &Problem, mut c: Point, watch: &mut Watch) -> Result<(f64, Solution), Error> {
    let mut sol = Solution {
        status: Status::Stalled,
        stop: Stop::NoProgress,
        x: Vec::new(),
        s: Vec::new(),
        y: Vec::new(),
        z: Vec::new(),
        primal_objective: f64::NAN,
        dual_objective: f64::NAN,
        gap: f64::NAN,
        primal_residual: f64::NAN,
        dual_residual: f64::NAN,
        ray_value: f64::NAN,
        iterations: 0,
        factor_entries: 0,
        replaced_pivots: 0,
    };
    let err = match c.kind {
        0 => {
            for v in [&mut c.x, &mut c.s, &mut c.y, &mut c.z] {
                v.iter_mut().for_each(|x| *x /= c.tau);
            }
            push_inside(&p.cones, &mut c.s);
            push_inside(&p.cones, &mut c.z);
            let mut r = Vec::with_capacity(p.h.len() + p.b.len());
            primal_rows(&p.g, &c.x, Some(&c.s), Some(&p.h), &mut r, watch)?;
            primal_rows(&p.a, &c.x, None, Some(&p.b), &mut r, watch)?;
            sol.primal_residual = norm(&r);
            let rd = dual_rows(p, &c.y, &c.z, true, watch)?;
            sol.dual_residual = norm(&rd);
            // every row and column against its own number: against the norm of the data alone, one bound of 1e8 would
            // allow an error of 1 in all the other rows
            let own = worst(&[each(&r, p.h.iter().chain(&p.b)), each(&rd, p.c.iter())]);
            sol.primal_objective = dot(&p.c, &c.x).value();
            sol.dual_objective = 0.0 - hzby(p, &c.y, &c.z);
            sol.gap = dot(&c.s, &c.z).value();
            // the norm of the data can overflow as well, and a residual divided by infinity would look perfect
            let (nh, nc) = (norm(&[norm(&p.h), norm(&p.b)]), norm(&p.c));
            let g = worst(&[sol.gap, (sol.primal_objective - sol.dual_objective).abs()]);
            let size = sol.primal_objective.abs().max(sol.dual_objective.abs());
            let known = worst(&[g, size, sol.primal_residual, sol.dual_residual, nh, nc]).is_finite();
            if known && all_inside(&p.cones, &c.s) && all_inside(&p.cones, &c.z) {
                let g = if size > 1.0 { g / size } else { g };
                worst(&[sol.primal_residual / (1.0 + nh), sol.dual_residual / (1.0 + nc), own, g])
            } else {
                f64::INFINITY
            }
        }
        1 => {
            push_inside(&p.cones, &mut c.z);
            let t = -hzby(p, &c.y, &c.z);
            scale(&mut c.y, 1.0 / t);
            scale(&mut c.z, 1.0 / t);
            push_inside(&p.cones, &mut c.z);
            sol.ray_value = hzby(p, &c.y, &c.z);
            sol.dual_residual = norm(&dual_rows(p, &c.y, &c.z, false, watch)?);
            sol.primal_objective = f64::INFINITY;
            sol.dual_objective = f64::INFINITY;
            (c.x, c.s) = (Vec::new(), Vec::new());
            if t > 0.0 && (sol.ray_value + 1.0).abs() < 1e-9 && all_inside(&p.cones, &c.z) {
                worst(&[sol.dual_residual])
            } else {
                f64::INFINITY
            }
        }
        _ => {
            push_inside(&p.cones, &mut c.s);
            let t = -dot(&p.c, &c.x).value();
            scale(&mut c.x, 1.0 / t);
            scale(&mut c.s, 1.0 / t);
            push_inside(&p.cones, &mut c.s);
            sol.ray_value = dot(&p.c, &c.x).value();
            let mut r = Vec::with_capacity(p.h.len() + p.b.len());
            primal_rows(&p.g, &c.x, Some(&c.s), None, &mut r, watch)?;
            primal_rows(&p.a, &c.x, None, None, &mut r, watch)?;
            sol.primal_residual = norm(&r);
            sol.primal_objective = f64::NEG_INFINITY;
            sol.dual_objective = f64::NEG_INFINITY;
            (c.y, c.z) = (Vec::new(), Vec::new());
            if t > 0.0 && (sol.ray_value + 1.0).abs() < 1e-9 && all_inside(&p.cones, &c.s) {
                worst(&[sol.primal_residual])
            } else {
                f64::INFINITY
            }
        }
    };
    (sol.x, sol.s, sol.y, sol.z) = (c.x, c.s, c.y, c.z);
    Ok((err, sol))
}

/// `cand`: at most one point of each kind, with its merit in the iteration (scaled and unscaled errors).
pub(crate) fn assess(p: &Problem, opt: &Options, cand: Vec<(f64, Point)>, cancel: Cancel) -> Result<Solution, Error> {
    let mut watch = Watch::new(cancel);
    let mut done: Vec<(f64, usize, Solution)> = Vec::new();
    for (merit, c) in cand {
        let kind = c.kind;
        let (err, sol) = measure(p, c, &mut watch)?;
        // the scaled errors must be small as well: see SPEC.md, Section 5
        done.push((worst(&[err, 0.999 * merit]), kind, sol));
    }
    let table = [
        (opt.tol, [Status::Optimal, Status::PrimalInfeasible, Status::DualInfeasible]),
        (opt.nearly_tol, [Status::NearlyOptimal, Status::NearlyPrimalInfeasible, Status::NearlyDualInfeasible]),
    ];
    for (tol, names) in table {
        let hit = done.iter().enumerate().filter(|(_, d)| d.0 <= tol).min_by(|a, b| a.1 .0.total_cmp(&b.1 .0)).map(|(i, _)| i);
        if let Some(i) = hit {
            let (_, kind, mut sol) = done.swap_remove(i);
            sol.status = names[kind];
            return Ok(sol);
        }
    }
    // The optimal candidate, with whatever it reached. After an overflow there may be none, or its vectors may be
    // useless; a certificate must not take its place (it has no x or no z, and infinite objectives), so then it is 0.
    let usable = |s: &Solution| {
        s.x.iter().chain(&s.y).all(|v| v.is_finite()) && all_inside(&p.cones, &s.s) && all_inside(&p.cones, &s.z)
    };
    if let Some(i) = done.iter().position(|d| d.1 == 0 && usable(&d.2)) {
        return Ok(done.swap_remove(i).2);
    }
    let zero = Point { kind: 0, x: vec![0.0; p.c.len()], s: vec![0.0; p.h.len()], y: vec![0.0; p.b.len()], z: vec![0.0; p.h.len()], tau: 1.0 };
    Ok(measure(p, zero, &mut watch)?.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_measure(p: &Problem, c: Point) -> (f64, Solution) {
        measure(p, c, &mut Watch::new(&|| false)).unwrap()
    }

    #[test]
    fn membership_at_the_boundary() {
        let u = f64::EPSILON;
        // 2uv against ||w||^2 = 2, t against ||u||: just outside, on (refused: rounding), just inside
        for (k, base, i) in [(Cone::Rotated(4), vec![1.0, 1.0, 1.0, 1.0], 0), (Cone::Rotated(4), vec![2.0, 0.5, 1.0, 1.0], 1), (Cone::Soc(3), vec![5.0, 3.0, 4.0], 0)] {
            for (f, want) in [(1.0 - 1e-15, false), (1.0, false), (1.0 + 2.0 * u, true)] {
                let mut v = base.clone();
                v[i] *= f;
                assert_eq!(inside(k, &v), want, "{k:?} {v:?}");
            }
        }
        assert!(inside(Cone::Soc(1), &[0.0]) && inside(Cone::Rotated(2), &[0.0, 1.0]) && !inside(Cone::Rotated(2), &[-1.0, -1.0]));
        assert!(!inside(Cone::NonNeg(2), &[1.0, -1e-300]) && !inside(Cone::Soc(2), &[f64::INFINITY, 1.0]));
        // moved by a few units in the last place, not more: (u + a)(v + a) = 1 from u = v = 0 has a = 1
        let mut v = [0.0, 0.0, 1.0, 1.0, 1.0, 3.0, 4.0, -2.0];
        push_inside(&[Cone::Rotated(4), Cone::Soc(3), Cone::NonNeg(1)], &mut v);
        for (a, b) in v.iter().zip([1.0, 1.0, 1.0, 1.0, 5.0, 3.0, 4.0, 0.0]) {
            assert!((a - b).abs() < 1e-14, "{v:?}");
        }
    }

    /// The error of a hand-made point: each part of the definition of `Optimal` (SPEC.md, Section 2) is the largest once.
    #[test]
    fn each_error_by_hand() {
        let k = 400;
        let zeros = || vec![0.0; k];
        let eye: Vec<_> = (0..k).map(|i| (i, i, 1.0)).collect();
        let p = Problem { c: zeros(), g: Csc::from_triplets(k, k, &eye).unwrap(), h: zeros(), a: Csc::zeros(0, k), b: vec![], cones: vec![Cone::NonNeg(k)] };
        let pt = |x: Vec<f64>, s: Vec<f64>, z: Vec<f64>, tau: f64| Point { kind: 0, x, s, y: vec![], z, tau };
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-14, "{a} {b}");
        // 400 rows (columns) with 2^-10 each: the norm 20 / 1024 counts, not the largest entry; tau divides
        let d = vec![1.0 / 512.0; k];
        let (e, s) = test_measure(&p, pt(zeros(), d.clone(), zeros(), 2.0));
        near(e, 20.0 / 1024.0);
        near(s.primal_residual, 20.0 / 1024.0);
        let (e, s) = test_measure(&p, pt(zeros(), zeros(), d, 2.0));
        near(e, 20.0 / 1024.0);
        near(s.dual_residual, 20.0 / 1024.0);
        // against 1 + norm: h = (3, 0, ...), c = (0, 1, 0, ...). The column of c is wrong by 1, one row by 1/8
        let mut q = p.clone();
        (q.h[0], q.c[1]) = (3.0, 1.0);
        let mut s0 = zeros();
        (s0[0], s0[2]) = (3.0, 0.125);
        near(test_measure(&q, pt(zeros(), s0, zeros(), 1.0)).0, 1.0 / (1.0 + 1.0));
        // s = 2, z = 5 in one row, objectives 0: the gap 10 counts in full
        let (mut x0, mut s0, mut z0) = (zeros(), zeros(), zeros());
        (x0[2], s0[2], z0[2]) = (-2.0, 2.0, 5.0);
        let (e, s) = test_measure(&p, pt(x0.clone(), s0.clone(), z0.clone(), 1.0));
        near(e, 10.0);
        near(s.gap, 10.0);
        // the same with h = 50, c = -5, x = 48: c'x = -240, -h'z = -250, so 10 counts against 250
        let mut q = p.clone();
        (q.h[2], q.c[2], x0[2]) = (50.0, -5.0, 48.0);
        let (e, s) = test_measure(&q, pt(x0, s0, z0, 1.0));
        near(e, 10.0 / 250.0);
        assert_eq!((s.primal_objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual), (-240.0, -250.0, 10.0, 0.0, 0.0));
    }
}
