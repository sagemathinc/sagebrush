//! Quasi-Newton approximations of the Hessian of the Lagrangian: damped BFGS, as a dense matrix or with
//! limited memory. The formulas are proved in SPEC.md, "Quasi-Newton matrices".

pub(crate) enum Qn {
    /// `c` with B = C C' (by rows), and B itself: SPEC.md, "Dense BFGS".
    Dense { n: usize, c: Vec<f64>, b: Vec<f64>, fresh: bool },
    Limited { n: usize, mem: usize, sigma: f64, s: Vec<Vec<f64>>, y: Vec<Vec<f64>>, nm: Vec<f64> },
}

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

impl Qn {
    pub fn new(n: usize, mem: Option<usize>) -> Qn {
        match mem {
            None => {
                let mut b = vec![0.0; n * n];
                for i in 0..n {
                    b[i * n + i] = 1.0;
                }
                Qn::Dense { n, c: b.clone(), b, fresh: true }
            }
            Some(mem) => Qn::Limited { n, mem, sigma: 1.0, s: vec![], y: vec![], nm: vec![] },
        }
    }

    /// out = B v
    pub fn mul(&self, v: &[f64], out: &mut [f64]) {
        match self {
            Qn::Dense { n, b, .. } => {
                for (i, o) in out.iter_mut().enumerate().take(*n) {
                    *o = dot(&b[i * n..(i + 1) * n], v);
                }
            }
            Qn::Limited { sigma, s, y, .. } => {
                for (o, x) in out.iter_mut().zip(v) {
                    *o = sigma * x;
                }
                // B v by the updates one after another: B+ v = B v - Bs (s'Bv)/(s'Bs) + y (y'v)/(y's)
                let k = s.len();
                let mut bs: Vec<Vec<f64>> = Vec::with_capacity(k);
                let mut sbs = Vec::with_capacity(k);
                for i in 0..k {
                    let mut t: Vec<f64> = s[i].iter().map(|x| sigma * x).collect();
                    for j in 0..i {
                        let (c1, c2) = (dot(&bs[j], &s[i]) / sbs[j], dot(&y[j], &s[i]) / dot(&y[j], &s[j]));
                        for ((t, u), w) in t.iter_mut().zip(&bs[j]).zip(&y[j]) {
                            *t += c2 * w - c1 * u;
                        }
                    }
                    let q = dot(&t, &s[i]);
                    let (c1, c2) = (dot(&t, v) / q, dot(&y[i], v) / dot(&y[i], &s[i]));
                    for ((o, u), w) in out.iter_mut().zip(&t).zip(&y[i]) {
                        *o += c2 * w - c1 * u;
                    }
                    bs.push(t);
                    sbs.push(q);
                }
            }
        }
    }

    /// B with limited memory in full, by rows: SPEC.md, "The returned matrix with limited memory".
    /// `mul` subtracts pair by pair, and where s'Bs is lost to rounding it divides by that rounding.
    /// None: cancelled.
    pub fn product(&self, cancelled: &mut dyn FnMut() -> bool) -> Option<Vec<f64>> {
        let Qn::Limited { n, sigma, s, y, .. } = self else { return Some(vec![]) };
        let (n, root) = (*n, sigma.sqrt());
        // C = root I + sum of q v', by the dense update for one pair after another
        let mut qv: Vec<(Vec<f64>, Vec<f64>)> = Vec::with_capacity(s.len());
        for (s, r) in s.iter().zip(y) {
            let mut v: Vec<f64> = s.iter().map(|x| root * x).collect();
            for (q, w) in &qv {
                let a = dot(q, s);
                v.iter_mut().zip(w).for_each(|(v, w)| *v += a * w);
            }
            let t = (dot(s, r) / dot(&v, &v)).sqrt();
            v.iter_mut().for_each(|x| *x *= t);
            let mut q: Vec<f64> = r.iter().zip(&v).map(|(r, v)| r - root * v).collect();
            for (p, w) in &qv {
                let a = dot(w, &v);
                q.iter_mut().zip(p).for_each(|(q, p)| *q -= a * p);
            }
            let vv = dot(&v, &v);
            q.iter_mut().for_each(|x| *x /= vv);
            qv.push((q, v));
        }
        // P: orthonormal columns that span the v (Householder); C is root times the identity on what is left
        let m = qv.len().min(n);
        let mut h: Vec<Vec<f64>> = Vec::with_capacity(m);
        let reflect = |h: &[f64], x: &mut [f64]| {
            let a = 2.0 * dot(h, x);
            x.iter_mut().zip(h).for_each(|(x, h)| *x -= a * h);
        };
        for (j, (_, v)) in qv.iter().take(m).enumerate() {
            let mut x = v.clone();
            h.iter().for_each(|h| reflect(h, &mut x));
            x[..j].fill(0.0);
            let norm = dot(&x, &x).sqrt();
            x[j] += norm.copysign(x[j]);
            let norm = dot(&x, &x).sqrt();
            if norm > 0.0 {
                x.iter_mut().for_each(|x| *x /= norm);
            }
            h.push(x);
        }
        // B = sigma (I - P P') + G G' with G = C P; the first term is 0 if the v span everything
        let rest = if m < n { *sigma } else { 0.0 };
        let mut b = vec![0.0; n * n];
        for i in 0..n {
            b[i * n + i] = rest;
        }
        for j in 0..m {
            let mut p = vec![0.0; n];
            p[j] = 1.0;
            h.iter().rev().for_each(|h| reflect(h, &mut p));
            let mut g: Vec<f64> = p.iter().map(|x| root * x).collect();
            for (q, v) in &qv {
                let a = dot(v, &p);
                g.iter_mut().zip(q).for_each(|(g, q)| *g += a * q);
            }
            let mut work = 0;
            for i in 0..n {
                work += i;
                if work > 1 << 24 {
                    work = 0;
                    if cancelled() {
                        return None;
                    }
                }
                for (k, b) in b[i * n..=i * n + i].iter_mut().enumerate() {
                    *b += g[i] * g[k] - rest * p[i] * p[k];
                }
            }
        }
        for i in 0..n {
            for j in 0..i {
                b[j * n + i] = b[i * n + j];
            }
        }
        Some(b)
    }

    /// A step `s` and the change `y` of the Lagrangian's gradient along it.
    pub fn update(&mut self, st: &[f64], yt: &[f64]) {
        let ss = dot(st, st);
        if !(ss.is_finite() && ss > 1e-300) || yt.iter().any(|v| !v.is_finite()) {
            return;
        }
        let sy = dot(st, yt);
        let yy = dot(yt, yt);
        if !yy.is_finite() {
            return;
        }
        if let Qn::Dense { n, c, b, fresh } = self {
            if *fresh && sy > 1e-8 * (ss * yy).sqrt() {
                let g = yy / sy;
                if g.is_finite() && g > 0.0 {
                    // (updates with a smaller s'y may have come before: they are dropped, off the diagonal as well)
                    b.fill(0.0);
                    c.fill(0.0);
                    for i in 0..*n {
                        b[i * *n + i] = g;
                        c[i * *n + i] = g.sqrt();
                    }
                }
                *fresh = false;
            }
        }
        let mut bs = vec![0.0; st.len()];
        self.mul(st, &mut bs);
        let sbs = dot(st, &bs);
        if !(sbs.is_finite() && sbs > 0.0) {
            return;
        }
        let th = if sy >= 0.2 * sbs { 1.0 } else { 0.8 * sbs / (sbs - sy) };
        let r: Vec<f64> = yt.iter().zip(&bs).map(|(y, b)| th * y + (1.0 - th) * b).collect();
        let sr = dot(st, &r);
        if !(sr.is_finite() && sr > 0.0) {
            return;
        }
        match self {
            Qn::Dense { n, c, b, .. } => {
                // C+ = C + (r - C v) v' / v'v with v = sqrt(s'r / s'Bs) C's
                let n = *n;
                let mut v = vec![0.0; n];
                for i in 0..n {
                    for (v, c) in v.iter_mut().zip(&c[i * n..(i + 1) * n]) {
                        *v += c * st[i];
                    }
                }
                let t = (sr / dot(&v, &v)).sqrt();
                if !(t.is_finite() && t > 0.0) {
                    return;
                }
                v.iter_mut().for_each(|x| *x *= t);
                let vv = dot(&v, &v);
                for i in 0..n {
                    let row = &mut c[i * n..(i + 1) * n];
                    let q = (r[i] - dot(row, &v)) / vv;
                    for (c, v) in row.iter_mut().zip(&v) {
                        *c += q * v;
                    }
                }
                for i in 0..n {
                    for j in 0..=i {
                        let x = dot(&c[i * n..(i + 1) * n], &c[j * n..(j + 1) * n]);
                        b[i * n + j] = x;
                        b[j * n + i] = x;
                    }
                }
            }
            Qn::Limited { mem, sigma, s, y, nm, .. } => {
                if s.len() == *mem {
                    s.remove(0);
                    y.remove(0);
                }
                let rr = dot(&r, &r);
                let g = rr / sr;
                if g.is_finite() && g > 0.0 {
                    *sigma = g;
                }
                s.push(st.to_vec());
                y.push(r);
                // N = [ sigma S'S, L; L', -D ], L strictly lower part of S'Y, D its diagonal
                let k = s.len();
                nm.clear();
                nm.resize(4 * k * k, 0.0);
                for i in 0..k {
                    for j in 0..k {
                        nm[i * 2 * k + j] = *sigma * dot(&s[i], &s[j]);
                        if i > j {
                            let l = dot(&s[i], &y[j]);
                            nm[i * 2 * k + k + j] = l;
                            nm[(k + j) * 2 * k + i] = l;
                        }
                    }
                    nm[(k + i) * 2 * k + k + i] = -dot(&s[i], &y[i]);
                }
            }
        }
    }

    pub fn border(&self) -> usize {
        match self {
            Qn::Dense { .. } => 0,
            Qn::Limited { mem, .. } => 2 * mem,
        }
    }

    /// The border's values, in the order: for each of the 2 mem border columns its n entries, then the lower
    /// triangle by rows. Unused places are +1 (first half) or -1 (second half) on the diagonal, so the border
    /// always adds mem positive and mem negative eigenvalues.
    pub fn border_vals(&self, out: &mut Vec<f64>) {
        let Qn::Limited { n, mem, sigma, s, y, nm } = self else { return };
        let k = s.len();
        for i in 0..2 * mem {
            let (h, second) = (i % mem, i >= *mem);
            if h < k {
                if second {
                    out.extend(y[h].iter());
                } else {
                    out.extend(s[h].iter().map(|x| sigma * x));
                }
            } else {
                out.extend(std::iter::repeat_n(0.0, *n));
            }
        }
        let at = |i: usize| if i % mem < k { Some(if i >= *mem { i - mem + k } else { i }) } else { None };
        for i in 0..2 * mem {
            for j in 0..=i {
                out.push(match (at(i), at(j)) {
                    (Some(p), Some(q)) => nm[p * 2 * k + q],
                    _ if i == j => {
                        if i >= *mem {
                            -1.0
                        } else {
                            1.0
                        }
                    }
                    _ => 0.0,
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Both kinds of matrix from the same pairs, more and fewer of them than variables. `mul` agrees as well here.
    #[test]
    fn the_product_form_is_the_updates_one_by_one() {
        let mut seed = 1u64;
        let mut u = move || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as f64 / (1u64 << 30) as f64 - 1.0
        };
        // (the last two: a step almost along -e_1, and two steps along the same axis)
        for (k, (n, pairs)) in [(1, 1), (1, 4), (2, 3), (5, 5), (6, 5), (40, 1), (40, 10), (3, 1), (3, 2)].into_iter().enumerate() {
            let mut q = Qn::new(n, Some(pairs));
            for _ in 0..pairs + 3 {
                let s: Vec<f64> = match k {
                    7 => vec![-1.0, 1e-9, 0.0],
                    8 => vec![u(), 0.0, 0.0],
                    _ => (0..n).map(|_| u()).collect(),
                };
                let y: Vec<f64> = s.iter().map(|x| 3.0 * x + 0.5 * u()).collect();
                q.update(&s, &y);
            }
            let Qn::Limited { sigma, s, y, .. } = &q else { unreachable!() };
            assert_eq!(s.len(), pairs);
            let mut b = vec![0.0; n * n];
            (0..n).for_each(|i| b[i * n + i] = *sigma);
            for (s, r) in s.iter().zip(y) {
                let bs: Vec<f64> = (0..n).map(|i| dot(&b[i * n..(i + 1) * n], s)).collect();
                let (sbs, sr) = (dot(s, &bs), dot(s, r));
                for i in 0..n {
                    for j in 0..n {
                        b[i * n + j] += r[i] * r[j] / sr - bs[i] * bs[j] / sbs;
                    }
                }
            }
            let got = q.product(&mut || false).unwrap();
            let mut e = vec![0.0; n];
            let mut row = vec![0.0; n];
            for i in 0..n {
                e[i] = 1.0;
                q.mul(&e, &mut row);
                e[i] = 0.0;
                for j in 0..n {
                    let (g, w) = (got[i * n + j], b[i * n + j]);
                    assert!((g - w).abs() < 1e-10 && (row[j] - w).abs() < 1e-10, "{n} {pairs}: {g} {} for {w}", row[j]);
                    assert_eq!(g, got[j * n + i]);
                }
            }
        }
    }

    /// SPEC.md, "A quasi-Newton `hess`": one variable, a first pair of curvature 1 and a last one of 10^e (so sigma = 10^e).
    /// The matrix is 10^e by hand; above about 1e32 the first pair cancels C to exactly 0 and the product is NaN, never a
    /// wrong number. A curvature that falls instead does no harm.
    #[test]
    fn a_curvature_lost_beside_sigma() {
        let run = |first: f64, last: f64| {
            let mut q = Qn::new(1, Some(4));
            q.update(&[1.0], &[first]);
            q.update(&[1.0], &[last]);
            q.product(&mut || false).unwrap()[0]
        };
        for e in [0, 10, 20, 28, 31] {
            let w = 10f64.powi(e);
            assert!((run(1.0, w) / w - 1.0).abs() < 1e-12, "{e}: {}", run(1.0, w));
        }
        for e in [33, 40, 100] {
            assert!(run(1.0, 10f64.powi(e)).is_nan(), "{e}: {}", run(1.0, 10f64.powi(e)));
        }
        // (damped: a fifth of what was there)
        for e in [34, 40, 100] {
            let w = 10f64.powi(e);
            assert!((run(w, 1.0) / (0.2 * w) - 1.0).abs() < 1e-12, "{e}: {}", run(w, 1.0));
        }
    }

    #[test]
    #[ignore = "a measurement"]
    fn time_of_the_product_form() {
        for n in [200, 500, 1000, 2000] {
            let mut q = Qn::new(n, Some(10));
            for k in 0..10 {
                let s: Vec<f64> = (0..n).map(|i| ((i * (k + 3) + k) % 17) as f64 - 8.0).collect();
                let y: Vec<f64> = s.iter().enumerate().map(|(i, x)| x * (1.0 + (i % 5) as f64)).collect();
                q.update(&s, &y);
            }
            let t = std::time::Instant::now();
            let b = q.product(&mut || false).unwrap();
            println!("{n}: {:?} ({})", t.elapsed(), b[0]);
            let t = std::time::Instant::now();
            let (mut e, mut o) = (vec![0.0; n], vec![0.0; n * n]);
            for i in 0..n {
                e[i] = 1.0;
                q.mul(&e, &mut o[i * n..(i + 1) * n]);
                e[i] = 0.0;
            }
            println!("  by unit vectors: {:?} ({})", t.elapsed(), o[0]);
        }
    }
}
