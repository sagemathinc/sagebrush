#![allow(dead_code)]
//! Problem builders, a small generator, and a check of every claim of a result that uses nothing from the crate.
use nu_cone_socp_ipm::*;

pub fn never() -> bool {
    false
}

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    /// uniform in [-1, 1)
    pub fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
}

/// Rows as dense slices.
pub fn mat(rows: &[&[f64]], n: usize) -> Csc {
    let mut t = vec![];
    for (i, r) in rows.iter().enumerate() {
        assert_eq!(r.len(), n);
        for (j, &v) in r.iter().enumerate() {
            if v != 0.0 {
                t.push((i, j, v));
            }
        }
    }
    Csc::from_triplets(rows.len(), n, &t).unwrap()
}

pub fn prob(c: &[f64], g: &[&[f64]], h: &[f64], cones: &[Cone], a: &[&[f64]], b: &[f64]) -> Problem {
    Problem { c: c.to_vec(), g: mat(g, c.len()), h: h.to_vec(), a: mat(a, c.len()), b: b.to_vec(), cones: cones.to_vec() }
}

pub fn run(p: &Problem) -> Solution {
    let s = solve(p, &Options::default(), &never).unwrap();
    claims(p, &s, &Options::default());
    s
}

fn n2(v: &[f64]) -> f64 {
    let m = v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    v.iter().map(|x| (x / m).powi(2)).sum::<f64>().sqrt() * m
}

fn close(a: f64, b: f64, noise: f64) -> bool {
    a == b || (a.is_nan() && b.is_nan()) || (a - b).abs() <= 1e-9 * a.abs().max(b.abs()) + noise
}

fn in_cone(cones: &[Cone], v: &[f64]) {
    let mut o = 0;
    for k in cones {
        let v = &v[o..o + k.dim()];
        o += k.dim();
        let slack = 1e-15 * v.len() as f64;
        let ok = match k {
            Cone::NonNeg(_) => v.iter().all(|&x| x >= 0.0),
            Cone::Soc(_) => v[0] >= n2(&v[1..]) * (1.0 - slack),
            Cone::Rotated(_) => v[0] >= 0.0 && v[1] >= 0.0 && (2.0 * v[0]).sqrt() * v[1].sqrt() >= n2(&v[2..]) * (1.0 - slack),
        };
        assert!(ok, "{k:?} {v:?}");
    }
}

/// Recomputes everything reported; panics if a claim is false.
pub fn claims(p: &Problem, s: &Solution, o: &Options) {
    let (n, m, pa) = (p.c.len(), p.h.len(), p.b.len());
    let primal = !matches!(s.status, Status::PrimalInfeasible | Status::NearlyPrimalInfeasible);
    let dual = !matches!(s.status, Status::DualInfeasible | Status::NearlyDualInfeasible);
    assert_eq!((s.x.len(), s.s.len()), if primal { (n, m) } else { (0, 0) });
    assert_eq!((s.y.len(), s.z.len()), if dual { (pa, m) } else { (0, 0) });
    let ray = !(primal && dual);
    let tol = match s.status {
        Status::Optimal | Status::PrimalInfeasible | Status::DualInfeasible => o.tol,
        Status::Stalled => f64::INFINITY,
        _ => o.nearly_tol,
    } * (1.0 + 1e-9);
    let finite = s.x.iter().chain(&s.s).chain(&s.y).chain(&s.z).all(|v| v.is_finite());
    assert!(finite);
    let f = if ray { 0.0 } else { 1.0 };
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
    let ab = |a: &[f64], b: &[f64]| 1e-14 * a.iter().zip(b).map(|(x, y)| (x * y).abs()).sum::<f64>();
    let (mut pr, mut noise) = (vec![0.0; m + pa], 0.0);
    if primal {
        in_cone(&p.cones, &s.s);
        for i in 0..m {
            pr[i] = s.s[i] - f * p.h[i];
            noise += 1e-15 * (s.s[i].abs() + f * p.h[i].abs());
        }
        for i in 0..pa {
            pr[m + i] = -f * p.b[i];
            noise += 1e-15 * p.b[i].abs();
        }
        for j in 0..n {
            for (mm, off) in [(&p.g, 0), (&p.a, m)] {
                for q in mm.colptr[j]..mm.colptr[j + 1] {
                    pr[off + mm.rowidx[q]] += mm.values[q] * s.x[j];
                    noise += 1e-14 * (mm.values[q] * s.x[j]).abs();
                }
            }
        }
        let r = n2(&pr);
        assert!(close(r, s.primal_residual, noise), "primal residual {r} {}", s.primal_residual);
        let lim = if ray { 1.0 } else { 1.0 + n2(&[n2(&p.h), n2(&p.b)]) };
        assert!(tol == f64::INFINITY || s.primal_residual <= tol * lim, "{s:?}");
        if !ray {
            for (r, d) in pr.iter().zip(p.h.iter().chain(&p.b)) {
                assert!(tol == f64::INFINITY || r.abs() <= tol * (1.0 + d.abs()) + noise, "row {r} {d} {s:?}");
            }
        }
    }
    let mut hz = 0.0;
    if dual {
        in_cone(&p.cones, &s.z);
        let mut noise = 0.0;
        let dr: Vec<f64> = (0..n)
            .map(|j| {
                let mut r = f * p.c[j];
                noise += 1e-15 * r.abs();
                for (mm, v) in [(&p.g, &s.z), (&p.a, &s.y)] {
                    for q in mm.colptr[j]..mm.colptr[j + 1] {
                        r += mm.values[q] * v[mm.rowidx[q]];
                        noise += 1e-14 * (mm.values[q] * v[mm.rowidx[q]]).abs();
                    }
                }
                r
            })
            .collect();
        assert!(close(n2(&dr), s.dual_residual, noise), "dual residual {} {}", n2(&dr), s.dual_residual);
        let lim = if ray { 1.0 } else { 1.0 + n2(&p.c) };
        assert!(tol == f64::INFINITY || s.dual_residual <= tol * lim, "{s:?}");
        if !ray {
            for (r, d) in dr.iter().zip(&p.c) {
                assert!(tol == f64::INFINITY || r.abs() <= tol * (1.0 + d.abs()) + noise, "column {r} {d} {s:?}");
            }
        }
        hz = dot(&p.h, &s.z) + dot(&p.b, &s.y);
    }
    let nh = ab(&p.h, &s.z) + ab(&p.b, &s.y);
    let cx = dot(&p.c, &s.x);
    if ray {
        let v = if primal { cx } else { hz };
        let e = if primal { ab(&p.c, &s.x) } else { nh };
        assert!(close(v, s.ray_value, e) && (s.ray_value + 1.0).abs() < 1e-9, "{v} {}", s.ray_value);
        let inf = if primal { f64::NEG_INFINITY } else { f64::INFINITY };
        assert!(s.primal_objective == inf && s.dual_objective == inf && s.gap.is_nan());
    } else {
        assert!(close(cx, s.primal_objective, ab(&p.c, &s.x)) && close(-hz, s.dual_objective, nh));
        assert!(close(dot(&s.s, &s.z), s.gap, ab(&s.s, &s.z)));
        let g = s.gap.max((s.primal_objective - s.dual_objective).abs());
        assert!(tol == f64::INFINITY || g <= tol || g <= tol * s.primal_objective.abs().max(s.dual_objective.abs()), "{s:?}");
    }
}

pub fn assert_value(s: &Solution, v: f64, tol: f64) {
    assert_eq!(s.status, Status::Optimal, "{s:?}");
    let e = (s.primal_objective - v).abs().max((s.dual_objective - v).abs());
    assert!(e <= tol * (1.0 + v.abs()), "{} {} expected {v}", s.primal_objective, s.dual_objective);
}

/// A random problem with a known optimal value, from a complementary pair on the boundary of the cone.
pub fn known_pair(r: &mut Rng, n: usize, m: usize, pa: usize, density: f64) -> (Problem, f64) {
    let mut cones = vec![];
    let (mut s, mut z) = (vec![], vec![]);
    while s.len() < m {
        let k = (1 + r.below(7)).min(m - s.len());
        let kind = r.below(3);
        if kind == 0 || k == 1 {
            cones.push(Cone::NonNeg(k));
            for _ in 0..k {
                let v = r.f().abs() + 0.05;
                let on = r.below(2) == 0;
                s.push(if on { v } else { 0.0 });
                z.push(if on { 0.0 } else { v });
            }
            continue;
        }
        let u: Vec<f64> = (1..k).map(|_| r.f()).collect();
        let nu = n2(&u);
        let mut a: Vec<f64> = std::iter::once(nu).chain(u.iter().copied()).collect();
        let mut b: Vec<f64> = std::iter::once(nu).chain(u.iter().map(|x| -x)).collect();
        match r.below(6) {
            0 => (a[0], b) = (nu + 1.0, vec![0.0; k]),
            1 => (a, b[0]) = (vec![0.0; k], nu + 1.0),
            _ => {}
        }
        if kind == 2 {
            for v in [&mut a, &mut b] {
                let q = 0.5f64.sqrt();
                (v[0], v[1]) = (q * (v[0] + v[1]), q * (v[0] - v[1]));
            }
        }
        cones.push(if kind == 1 { Cone::Soc(k) } else { Cone::Rotated(k) });
        s.extend(a);
        z.extend(b);
    }
    let (mut tg, mut ta) = (vec![], vec![]);
    for j in 0..n {
        for i in 0..m {
            if r.f().abs() < density {
                tg.push((i, j, r.f()));
            }
        }
        for i in 0..pa {
            if r.f().abs() < density {
                ta.push((i, j, r.f()));
            }
        }
    }
    let x: Vec<f64> = (0..n).map(|_| r.f()).collect();
    let y: Vec<f64> = (0..pa).map(|_| r.f()).collect();
    let (mut h, mut b, mut c) = (s, vec![0.0; pa], vec![0.0; n]);
    for &(i, j, v) in &tg {
        h[i] += v * x[j];
        c[j] -= v * z[i];
    }
    for &(i, j, v) in &ta {
        b[i] += v * x[j];
        c[j] -= v * y[i];
    }
    let val = c.iter().zip(&x).map(|(a, b)| a * b).sum();
    (Problem { c, g: Csc::from_triplets(m, n, &tg).unwrap(), h, a: Csc::from_triplets(pa, n, &ta).unwrap(), b, cones }, val)
}
