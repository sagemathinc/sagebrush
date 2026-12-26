//! Independent checks for ode-rosenbrock. Nothing here comes from the pack's src/.
//! 1. [`violations`]: the order conditions of a set of coefficients, exact doubles taken to
//!    fixed point with 2^-256.
//! 2. [`recheck`]: every accepted step of a run made again in the k form of Steinebach's
//!    equation (1.2), with its error estimate.
//! 3. [`amplification`]: R(z), and [`ode23s_step`]: the formulas as Shampine and Reichelt print them.

pub mod fixed;
use fixed::Fx;

/// The coefficients as the pack states them (its SPEC.md, "The common form"), s stages.
#[derive(Clone, Debug)]
pub struct Coefficients {
    pub gamma: f64,
    pub a: Vec<Vec<f64>>,
    pub c: Vec<Vec<f64>>,
    pub d: Vec<f64>,
    pub alpha: Vec<f64>,
    pub m: Vec<f64>,
    pub e: Vec<Vec<f64>>,
    pub dense: Vec<Vec<f64>>,
    pub order: usize,
    pub estimate_order: usize,
    pub dense_order: usize,
    /// order of the companion y1 + first estimate, if one is claimed (else 0)
    pub companion_order: usize,
    /// the stage that must sit at y1
    pub last: Option<usize>,
    /// the stage that must sit at the embedded result y1 - first estimate
    pub embedded: Option<usize>,
}

/// alpha_ij, gamma_ij (with gamma on the diagonal) and the weights of the k form.
struct KForm {
    al: Vec<Vec<Fx>>,
    ga: Vec<Vec<Fx>>,
    b: Vec<Fx>,
    e: Vec<Vec<Fx>>,
    dense: Vec<Vec<Fx>>,
}

/// With C strictly lower triangular and gamma K = Gamma k one has Gamma = gamma (I - C)^-1, so a
/// row w of weights of the K is w (I - C)^-1 for the k.
fn k_form(q: &Coefficients) -> KForm {
    let s = q.d.len();
    let c: Vec<Vec<Fx>> = q.c.iter().map(|r| r.iter().map(|x| Fx::from_f64(*x)).collect()).collect();
    // x (I - C) = w, from the last column back
    let to_k = |w: &[Fx]| -> Vec<Fx> {
        let mut x = vec![Fx::zero(); s];
        for j in (0..s).rev() {
            let mut v = w[j].clone();
            for i in j + 1..s {
                v = v.add(&x[i].mul(&c[i][j]));
            }
            x[j] = v;
        }
        x
    };
    let row = |r: &Vec<f64>| to_k(&r.iter().map(|x| Fx::from_f64(*x)).collect::<Vec<_>>());
    let g = Fx::from_f64(q.gamma);
    let ga = (0..s).map(|i| to_k(&(0..s).map(|j| if i == j { g.clone() } else { Fx::zero() }).collect::<Vec<_>>())).collect();
    KForm { al: q.a.iter().map(row).collect(), ga, b: row(&q.m), e: q.e.iter().map(row).collect(), dense: q.dense.iter().map(row).collect() }
}

/// The trees up to order 5: name, order, weight vector Phi, and what sum b_i Phi_i must be.
/// Table 2 of Steinebach (2023), numbers 1 to 17; Hairer and Wanner II, section IV.7.
fn trees(k: &KForm) -> Vec<(&'static str, usize, Vec<Fx>, i64)> {
    let s = k.b.len();
    let one = vec![Fx::one(); s];
    let mv = |m: &Vec<Vec<Fx>>, v: &[Fx]| -> Vec<Fx> { m.iter().map(|r| r.iter().zip(v).fold(Fx::zero(), |t, (a, b)| t.add(&a.mul(b)))).collect() };
    let be: Vec<Vec<Fx>> = k.al.iter().zip(&k.ga).map(|(a, g)| a.iter().zip(g).map(|(a, g)| a.add(g)).collect()).collect();
    let x = |u: &[Fx], v: &[Fx]| -> Vec<Fx> { u.iter().zip(v).map(|(a, b)| a.mul(b)).collect() };
    let a = mv(&k.al, &one);
    let b = mv(&be, &one);
    let (a2, bb, ab) = (x(&a, &a), mv(&be, &b), mv(&k.al, &b));
    let a3 = x(&a2, &a);
    let (ba2, bbb) = (mv(&be, &a2), mv(&be, &bb));
    vec![
        ("1", 1, one, 1),
        ("2", 2, b.clone(), 2),
        ("3", 3, a2.clone(), 3),
        ("4", 3, bb.clone(), 6),
        ("5", 4, a3.clone(), 4),
        ("6", 4, x(&a, &ab), 8),
        ("7", 4, ba2.clone(), 12),
        ("8", 4, bbb.clone(), 24),
        ("9", 5, x(&a3, &a), 5),
        ("10", 5, x(&a2, &ab), 10),
        ("11", 5, x(&ab, &ab), 20),
        ("12", 5, x(&a, &mv(&k.al, &a2)), 15),
        ("13", 5, x(&a, &mv(&k.al, &bb)), 30),
        ("14", 5, mv(&be, &a3), 20),
        ("15", 5, mv(&be, &x(&a, &ab)), 40),
        ("16", 5, mv(&be, &ba2), 60),
        ("17", 5, mv(&be, &bbb), 120),
    ]
}

/// Every condition that is off by more than `limit`: its name and by how much.
/// Empty for a correct set with a limit of a few rounding errors of its largest numbers.
pub fn violations(q: &Coefficients, limit: f64) -> Vec<(String, f64)> {
    let k = k_form(q);
    let s = q.d.len();
    let mut out = vec![];
    let mut test = |name: String, r: Fx| {
        let r = r.to_f64();
        if !(r.abs() <= limit) {
            out.push((name, r));
        }
    };
    let sum = |r: &[Fx]| r.iter().fold(Fx::zero(), |t, x| t.add(x));
    for i in 0..s {
        for j in i..s {
            test(format!("a, c lower triangular {i} {j}"), Fx::from_f64(q.a[i][j].abs() + q.c[i][j].abs()));
        }
        test(format!("alpha_{i}"), sum(&k.al[i]).sub(&Fx::from_f64(q.alpha[i])));
        test(format!("gamma_{i}"), sum(&k.ga[i]).sub(&Fx::from_f64(q.d[i])));
    }
    let dot = |w: &[Fx], v: &[Fx]| w.iter().zip(v).fold(Fx::zero(), |t, (a, b)| t.add(&a.mul(b)));
    for (name, order, phi, inverse) in trees(&k) {
        let want = Fx::one().div_int(inverse);
        if order <= q.order {
            test(format!("tree {name}"), dot(&k.b, &phi).sub(&want));
        }
        if order <= q.companion_order {
            test(format!("companion, tree {name}"), dot(&k.b, &phi).add(&dot(&k.e[0], &phi)).sub(&want));
        }
        for (i, e) in k.e.iter().enumerate() {
            if order < q.estimate_order {
                test(format!("estimate {i}, tree {name}"), dot(e, &phi));
            }
        }
        // sum_i b_i(theta) Phi_i = theta^order / inverse, coefficient by coefficient
        for (p, d) in k.dense.iter().enumerate() {
            if order <= q.dense_order {
                let w = if p + 1 == order { want.clone() } else { Fx::zero() };
                test(format!("dense power {}, tree {name}", p + 1), dot(d, &phi).sub(&w));
            }
        }
    }
    for i in 0..s {
        if let Some(l) = q.last {
            test(format!("stage {l} at y1, {i}"), Fx::from_f64(q.a[l][i] - q.m[i]));
        }
        if let Some(l) = q.embedded {
            test(format!("stage {l} at the embedded result, {i}"), Fx::from_f64(q.m[i]).sub(&Fx::from_f64(q.e[0][i])).sub(&Fx::from_f64(q.a[l][i])));
        }
        let end = k.dense.iter().fold(Fx::zero(), |t, d| t.add(&d[i]));
        test(format!("dense at 1, weight {i}"), end.sub(&k.b[i]));
    }
    out
}

/// sum e_i Phi_i for the trees whose order is `order`: what the estimate sees first.
pub fn estimate_leading(q: &Coefficients, order: usize) -> Vec<Vec<f64>> {
    let k = k_form(q);
    let t = trees(&k);
    k.e.iter().map(|e| t.iter().filter(|t| t.1 == order).map(|t| e.iter().zip(&t.2).fold(Fx::zero(), |s, (a, b)| s.add(&a.mul(b))).to_f64()).collect()).collect()
}

/// sum b_i alpha_i - 1/2, and the same for the estimates (without 1/2): the error at h^2 (J - f_y) f
/// with an inexact Jacobian.
pub fn inexact_jacobian(q: &Coefficients) -> (f64, Vec<f64>) {
    let k = k_form(q);
    let al: Vec<Fx> = k.al.iter().map(|r| r.iter().fold(Fx::zero(), |t, x| t.add(x))).collect();
    let f = |w: &[Fx]| w.iter().zip(&al).fold(Fx::zero(), |t, (a, b)| t.add(&a.mul(b))).to_f64();
    (f(&k.b) - 0.5, k.e.iter().map(|e| f(e)).collect())
}

type C = (f64, f64);
fn mul(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}
fn div(a: C, b: C) -> C {
    let s = b.0.abs().max(b.1.abs());
    let c = (b.0 / s, b.1 / s);
    let n = (c.0 * c.0 + c.1 * c.1) * s;
    let t = mul(a, (c.0, -c.1));
    (t.0 / n, t.1 / n)
}

/// y1 and the estimates for y' = z y, y = 1, h = 1.
pub fn amplification(q: &Coefficients, z: C) -> (C, Vec<C>) {
    let w = (1.0 - q.gamma * z.0, -q.gamma * z.1);
    let mut k: Vec<C> = vec![];
    let comb = |r: &[f64], k: &[C]| r.iter().zip(k).fold((0.0, 0.0), |t, (r, k)| (t.0 + r * k.0, t.1 + r * k.1));
    for i in 0..q.d.len() {
        let u = comb(&q.a[i], &k);
        let v = comb(&q.c[i], &k);
        let f = mul(z, (1.0 + u.0, u.1));
        k.push(div((f.0 + v.0, f.1 + v.1), w));
    }
    let y = comb(&q.m, &k);
    ((1.0 + y.0, y.1), q.e.iter().map(|e| comb(e, &k)).collect())
}

/// Gauss-Jordan elimination with complete pivoting; m is n rows. None: singular.
pub fn linear_solve(mut m: Vec<Vec<f64>>, mut b: Vec<f64>) -> Option<Vec<f64>> {
    let n = b.len();
    let mut free: Vec<usize> = (0..n).collect();
    let mut place = vec![0; n];
    for k in 0..n {
        let (mut best, mut at) = (0.0, (k, 0));
        for (i, r) in m.iter().enumerate().skip(k) {
            for (q, &j) in free.iter().enumerate() {
                if r[j].abs() > best {
                    best = r[j].abs();
                    at = (i, q);
                }
            }
        }
        if !(best > 0.0 && best.is_finite()) {
            return None;
        }
        let j = free.swap_remove(at.1);
        m.swap(k, at.0);
        b.swap(k, at.0);
        place[k] = j;
        let p = m[k].clone();
        for i in 0..n {
            if i != k && m[i][j] != 0.0 {
                let l = m[i][j] / p[j];
                for (x, y) in m[i].iter_mut().zip(&p) {
                    *x -= l * y;
                }
                m[i][j] = 0.0;
                b[i] -= l * b[k];
            }
        }
    }
    let mut x = vec![0.0; n];
    for k in 0..n {
        x[place[k]] = b[k] / m[k][place[k]];
    }
    Some(x)
}

/// A problem with exact derivatives, for [`recheck`].
pub struct Problem<'a> {
    pub f: &'a dyn Fn(f64, &[f64]) -> Vec<f64>,
    /// rows of f_y
    pub fy: &'a dyn Fn(f64, &[f64]) -> Vec<Vec<f64>>,
    pub ft: &'a dyn Fn(f64, &[f64]) -> Vec<f64>,
    /// rows of M
    pub mass: Option<Vec<Vec<f64>>>,
    pub rtol: f64,
    pub atol: Vec<f64>,
}

/// One step in the k form: y1 and the weighted error.
pub fn step(q: &Coefficients, p: &Problem, t: f64, y: &[f64], h: f64) -> Option<(Vec<f64>, f64)> {
    let f64s = |m: &[Vec<Fx>]| -> Vec<Vec<f64>> { m.iter().map(|r| r.iter().map(|x| x.to_f64()).collect()).collect() };
    let form = k_form(q);
    let (al, ga, e) = (f64s(&form.al), f64s(&form.ga), f64s(&form.e));
    let b: Vec<f64> = form.b.iter().map(|x| x.to_f64()).collect();
    let n = y.len();
    let (fy, ft) = ((p.fy)(t, y), (p.ft)(t, y));
    let w: Vec<Vec<f64>> = (0..n)
        .map(|i| (0..n).map(|j| p.mass.as_ref().map_or(if i == j { 1.0 } else { 0.0 }, |m| m[i][j]) - h * q.gamma * fy[i][j]).collect())
        .collect();
    let mut k: Vec<Vec<f64>> = vec![];
    let comb = |r: &[f64], k: &[Vec<f64>], i: usize| r.iter().zip(k).map(|(r, k)| r * k[i]).sum::<f64>();
    for i in 0..b.len() {
        let u: Vec<f64> = (0..n).map(|l| y[l] + comb(&al[i], &k, l)).collect();
        let v: Vec<f64> = (0..n).map(|l| comb(&ga[i][..i], &k, l)).collect();
        let f = (p.f)(t + al[i].iter().sum::<f64>() * h, &u);
        let gi: f64 = ga[i].iter().sum();
        let r = (0..n).map(|l| h * f[l] + h * fy[l].iter().zip(&v).map(|(a, b)| a * b).sum::<f64>() + h * h * gi * ft[l]).collect();
        k.push(linear_solve(w.clone(), r)?);
    }
    let y1: Vec<f64> = (0..n).map(|l| y[l] + comb(&b, &k, l)).collect();
    let mut worst = 0.0f64;
    for e in &e {
        for l in 0..n {
            let x = comb(e, &k, l).abs();
            if x > 0.0 {
                worst = worst.max(x / (p.atol[l] + p.rtol * y[l].abs().max(y1[l].abs())));
            }
        }
    }
    Some((y1, worst))
}

/// A run to be judged: the points of all steps and the errors it reported.
pub struct Run<'a> {
    pub t: &'a [f64],
    pub y: &'a [Vec<f64>],
    pub error: &'a [f64],
}

/// Accepts a run from t0 to tf only if the steps join up, every y1 is found again to `slack` times its
/// tolerance, every reported error is the recomputed one to `slack`, and none is above 1.
/// The largest deviation found is returned.
pub fn recheck(q: &Coefficients, p: &Problem, t0: f64, tf: f64, y0: &[f64], run: &Run, slack: f64) -> Result<f64, String> {
    let steps = run.error.len();
    if run.t.len() != steps + 1 || run.y.len() != steps + 1 || run.t[0] != t0 || run.t[steps] != tf || run.y[0] != y0 {
        return Err("not a run from t0 to tf".into());
    }
    let mut largest = 0.0f64;
    for i in 0..steps {
        let h = run.t[i + 1] - run.t[i];
        if !((h > 0.0) == (tf > t0) && h != 0.0) {
            return Err(format!("step {i} goes the wrong way"));
        }
        let (y1, e) = step(q, p, run.t[i], &run.y[i], h).ok_or(format!("step {i}: singular matrix"))?;
        let mut off = 0.0f64;
        for l in 0..y1.len() {
            let w = p.atol[l] + p.rtol * run.y[i][l].abs().max(y1[l].abs());
            let x = (y1[l] - run.y[i + 1][l]).abs();
            if !(x <= slack * w) {
                return Err(format!("step {i}: y_{l} differs by {x:e}, {:e} of the tolerance", x / w));
            }
            off = off.max(x / w);
        }
        if !(e <= 1.0 + slack) {
            return Err(format!("step {i}: the error is {e} times the tolerance"));
        }
        if !((e - run.error[i]).abs() <= slack) {
            return Err(format!("step {i}: error {} reported, {e} found", run.error[i]));
        }
        largest = largest.max(off).max((e - run.error[i]).abs());
    }
    Ok(largest)
}

/// Section 3.1 of The MATLAB ODE Suite as printed there: y1, the error vector, and the value at t + s h.
pub fn ode23s_step(p: &Problem, t: f64, y: &[f64], h: f64, s: f64) -> Option<(Vec<f64>, Vec<f64>, Vec<f64>)> {
    let (d, e32) = (1.0 / (2.0 + 2f64.sqrt()), 6.0 + 2f64.sqrt());
    let n = y.len();
    let (jac, tt) = ((p.fy)(t, y), (p.ft)(t, y));
    let w: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 } - h * d * jac[i][j]).collect()).collect();
    let v = |g: &dyn Fn(usize) -> f64| -> Vec<f64> { (0..n).map(g).collect() };
    let f0 = (p.f)(t, y);
    let k1 = linear_solve(w.clone(), v(&|i| f0[i] + h * d * tt[i]))?;
    let f1 = (p.f)(t + 0.5 * h, &v(&|i| y[i] + 0.5 * h * k1[i]));
    let r = linear_solve(w.clone(), v(&|i| f1[i] - k1[i]))?;
    let k2 = v(&|i| r[i] + k1[i]);
    let y1 = v(&|i| y[i] + h * k2[i]);
    let f2 = (p.f)(t + h, &y1);
    let k3 = linear_solve(w, v(&|i| f2[i] - e32 * (k2[i] - f1[i]) - 2.0 * (k1[i] - f0[i]) + h * d * tt[i]))?;
    let q = 1.0 - 2.0 * d;
    let mid = v(&|i| y[i] + h * (s * (1.0 - s) / q * k1[i] + s * (s - 2.0 * d) / q * k2[i]));
    Some((y1, v(&|i| h / 6.0 * (k1[i] - 2.0 * k2[i] + k3[i])), mid))
}

/// Table 5.1 of Lang and Verwer (2001), three stages, in the form of this file (their U_i = h gamma K_i).
pub fn ros3p_published() -> Coefficients {
    let g = 7.886751345948129e-01;
    let r = |v: [f64; 3]| v.map(|x| g * x).to_vec();
    Coefficients {
        gamma: g,
        a: vec![r([0.0; 3]), r([1.267949192431123, 0.0, 0.0]), r([1.267949192431123, 0.0, 0.0])],
        c: vec![r([0.0; 3]), r([-1.607695154586736, 0.0, 0.0]), r([-3.464101615137755, -1.732050807568877, 0.0])],
        d: vec![g, -2.113248654051871e-01, -1.077350269189626],
        alpha: vec![0.0, 1.0, 1.0],
        m: r([2.0, 5.773502691896258e-01, 4.226497308103742e-01]),
        e: vec![r([2.0 - 2.113248654051871, 5.773502691896258e-01 - 1.0, 0.0])],
        dense: vec![r([2.0, 5.773502691896258e-01, 4.226497308103742e-01])],
        order: 3,
        estimate_order: 3,
        dense_order: 0,
        companion_order: 0,
        last: None,
        embedded: None,
    }
}
