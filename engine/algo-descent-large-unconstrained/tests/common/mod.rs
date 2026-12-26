//! Test problems. Formulas and starts: Moré, Garbow and Hillstrom (numbers in brackets), Hock and Schittkowski.
#![allow(dead_code)]

use nu_opt_large_unconstrained::*;

/// A sum of squares of residuals with their gradients, or a direct formula.
pub struct Prob {
    pub name: &'static str,
    pub n: usize,
    pub x0: Vec<f64>,
    /// Known least value (published, or 0 by the form of f).
    pub fstar: Option<f64>,
    pub bounds: Option<Bounds>,
    #[allow(clippy::type_complexity)]
    pub fun: Box<dyn Fn(&[f64], &mut [f64], Option<&mut Vec<f64>>) -> f64>,
    pub second: bool,
}

impl Problem for Prob {
    fn dim(&self) -> usize {
        self.n
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        let mut g = vec![0.0; self.n];
        (self.fun)(x, &mut g, None)
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        (self.fun)(x, g, None);
    }
    fn value_gradient(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        (self.fun)(x, g, None)
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        if !self.second {
            return None;
        }
        let mut g = vec![0.0; self.n];
        let mut h = vec![0.0; self.n * self.n];
        (self.fun)(x, &mut g, Some(&mut h));
        Some(Hessian::Dense(h))
    }
}

/// Adds the square of a residual r with sparse gradient `d` and sparse second derivatives `dd` (i <= j).
pub struct Acc<'a> {
    pub f: f64,
    pub g: &'a mut [f64],
    pub h: Option<&'a mut Vec<f64>>,
}

impl Acc<'_> {
    pub fn sq(&mut self, r: f64, d: &[(usize, f64)], dd: &[(usize, usize, f64)]) {
        let n = self.g.len();
        self.f += r * r;
        for &(i, v) in d {
            self.g[i] += 2.0 * r * v;
        }
        if let Some(h) = self.h.as_mut() {
            for &(i, v) in d {
                for &(j, w) in d {
                    h[i * n + j] += 2.0 * v * w;
                }
            }
            for &(i, j, v) in dd {
                h[i * n + j] += 2.0 * r * v;
                if i != j {
                    h[j * n + i] += 2.0 * r * v;
                }
            }
        }
    }
}

type Resid = Box<dyn Fn(&[f64], &mut Acc)>;

fn sumsq(name: &'static str, x0: Vec<f64>, fstar: f64, r: Resid) -> Prob {
    let n = x0.len();
    Prob {
        name,
        n,
        x0,
        fstar: Some(fstar),
        bounds: None,
        second: true,
        fun: Box::new(move |x, g, h| {
            g.fill(0.0);
            let mut a = Acc { f: 0.0, g, h };
            r(x, &mut a);
            a.f
        }),
    }
}

fn rosen_pair(a: &mut Acc, x: &[f64], i: usize, j: usize, c: f64) {
    a.sq(c * (x[j] - x[i] * x[i]), &[(j, c), (i, -2.0 * c * x[i])], &[(i, i, -2.0 * c)]);
    a.sq(1.0 - x[i], &[(i, -1.0)], &[]);
}

/// (1), (21)
pub fn rosenbrock(n: usize) -> Prob {
    let x0 = (0..n).map(|i| if i % 2 == 0 { -1.2 } else { 1.0 }).collect();
    sumsq(
        "extended Rosenbrock",
        x0,
        0.0,
        Box::new(|x, a| (0..x.len() / 2).for_each(|k| rosen_pair(a, x, 2 * k, 2 * k + 1, 10.0))),
    )
}

/// (2)
pub fn freudenstein() -> Prob {
    sumsq(
        "Freudenstein-Roth",
        vec![0.5, -2.0],
        48.98425367924,
        Box::new(|x, a| {
            let y = x[1];
            a.sq(-13.0 + x[0] + ((5.0 - y) * y - 2.0) * y, &[(0, 1.0), (1, 10.0 * y - 3.0 * y * y - 2.0)], &[(1, 1, 10.0 - 6.0 * y)]);
            a.sq(-29.0 + x[0] + ((y + 1.0) * y - 14.0) * y, &[(0, 1.0), (1, 3.0 * y * y + 2.0 * y - 14.0)], &[(1, 1, 6.0 * y + 2.0)]);
        }),
    )
}

/// (4)
pub fn brown_scaled() -> Prob {
    sumsq(
        "Brown badly scaled",
        vec![1.0, 1.0],
        0.0,
        Box::new(|x, a| {
            a.sq(x[0] - 1e6, &[(0, 1.0)], &[]);
            a.sq(x[1] - 2e-6, &[(1, 1.0)], &[]);
            a.sq(x[0] * x[1] - 2.0, &[(0, x[1]), (1, x[0])], &[(0, 1, 1.0)]);
        }),
    )
}

/// (5)
pub fn beale() -> Prob {
    sumsq(
        "Beale",
        vec![1.0, 1.0],
        0.0,
        Box::new(|x, a| {
            for (k, y) in [(1, 1.5), (2, 2.25), (3, 2.625)] {
                let kf = k as f64;
                let p1 = kf * x[1].powi(k - 1);
                let p2 = if k > 1 { kf * (kf - 1.0) * x[1].powi(k - 2) } else { 0.0 };
                a.sq(y - x[0] * (1.0 - x[1].powi(k)), &[(0, x[1].powi(k) - 1.0), (1, x[0] * p1)], &[(0, 1, p1), (1, 1, x[0] * p2)]);
            }
        }),
    )
}

/// (7); the angle by atan2, which agrees with the paper's formula for x1 != 0 apart from whole turns
pub fn helical() -> Prob {
    sumsq(
        "helical valley",
        vec![-1.0, 0.0, 0.0],
        0.0,
        Box::new(|x, a| {
            let tau = 2.0 * std::f64::consts::PI;
            let mut th = x[1].atan2(x[0]) / tau;
            if th < -0.25 {
                th += 1.0;
            }
            let r2 = x[0] * x[0] + x[1] * x[1];
            let r = r2.sqrt();
            let (tx, ty) = (-x[1] / r2 / tau, x[0] / r2 / tau);
            let (txx, tyy) = (2.0 * x[0] * x[1] / (r2 * r2) / tau, -2.0 * x[0] * x[1] / (r2 * r2) / tau);
            let txy = (x[1] * x[1] - x[0] * x[0]) / (r2 * r2) / tau;
            a.sq(10.0 * (x[2] - 10.0 * th), &[(0, -100.0 * tx), (1, -100.0 * ty), (2, 10.0)], &[(0, 0, -100.0 * txx), (0, 1, -100.0 * txy), (1, 1, -100.0 * tyy)]);
            let r3 = r2 * r;
            a.sq(10.0 * (r - 1.0), &[(0, 10.0 * x[0] / r), (1, 10.0 * x[1] / r)], &[(0, 0, 10.0 * x[1] * x[1] / r3), (0, 1, -10.0 * x[0] * x[1] / r3), (1, 1, 10.0 * x[0] * x[0] / r3)]);
            a.sq(x[2], &[(2, 1.0)], &[]);
        }),
    )
}

/// (13), (22)
pub fn powell_singular(n: usize) -> Prob {
    let x0 = (0..n).map(|i| [3.0, -1.0, 0.0, 1.0][i % 4]).collect();
    sumsq(
        "extended Powell singular",
        x0,
        0.0,
        Box::new(|x, a| {
            for k in (0..x.len()).step_by(4) {
                let (s5, s10) = (5f64.sqrt(), 10f64.sqrt());
                a.sq(x[k] + 10.0 * x[k + 1], &[(k, 1.0), (k + 1, 10.0)], &[]);
                a.sq(s5 * (x[k + 2] - x[k + 3]), &[(k + 2, s5), (k + 3, -s5)], &[]);
                let t = x[k + 1] - 2.0 * x[k + 2];
                a.sq(t * t, &[(k + 1, 2.0 * t), (k + 2, -4.0 * t)], &[(k + 1, k + 1, 2.0), (k + 1, k + 2, -4.0), (k + 2, k + 2, 8.0)]);
                let t = x[k] - x[k + 3];
                a.sq(s10 * t * t, &[(k, 2.0 * s10 * t), (k + 3, -2.0 * s10 * t)], &[(k, k, 2.0 * s10), (k, k + 3, -2.0 * s10), (k + 3, k + 3, 2.0 * s10)]);
            }
        }),
    )
}

/// (14), repeated on overlapping blocks of four with step two for n > 4 ("chained Wood")
pub fn wood(n: usize) -> Prob {
    let x0 = (0..n).map(|i| if i % 2 == 0 { -3.0 } else { -1.0 }).collect();
    sumsq(
        "chained Wood",
        x0,
        0.0,
        Box::new(|x, a| {
            for k in (0..x.len() - 3).step_by(2) {
                rosen_pair(a, x, k, k + 1, 10.0);
                rosen_pair(a, x, k + 2, k + 3, 90f64.sqrt());
                let (s, t) = (10f64.sqrt(), 0.1f64.sqrt());
                a.sq(s * (x[k + 1] + x[k + 3] - 2.0), &[(k + 1, s), (k + 3, s)], &[]);
                a.sq(t * (x[k + 1] - x[k + 3]), &[(k + 1, t), (k + 3, -t)], &[]);
            }
        }),
    )
}

/// (16)
pub fn brown_dennis() -> Prob {
    sumsq(
        "Brown-Dennis",
        vec![25.0, 5.0, -5.0, -1.0],
        85822.20162635,
        Box::new(|x, a| {
            for i in 1..=20 {
                let t = i as f64 / 5.0;
                let (u, v) = (x[0] + t * x[1] - t.exp(), x[2] + t.sin() * x[3] - t.cos());
                let s = t.sin();
                a.sq(
                    u * u + v * v,
                    &[(0, 2.0 * u), (1, 2.0 * u * t), (2, 2.0 * v), (3, 2.0 * v * s)],
                    &[(0, 0, 2.0), (0, 1, 2.0 * t), (1, 1, 2.0 * t * t), (2, 2, 2.0), (2, 3, 2.0 * s), (3, 3, 2.0 * s * s)],
                );
            }
        }),
    )
}

/// (23); least value for n = 10
pub fn penalty1(n: usize) -> Prob {
    sumsq(
        "penalty I",
        (1..=n).map(|i| i as f64).collect(),
        7.08765e-5,
        Box::new(|x, a| {
            let c = 1e-5f64.sqrt();
            for (i, v) in x.iter().enumerate() {
                a.sq(c * (v - 1.0), &[(i, c)], &[]);
            }
            let r = x.iter().map(|v| v * v).sum::<f64>() - 0.25;
            let d: Vec<_> = x.iter().enumerate().map(|(i, v)| (i, 2.0 * v)).collect();
            let dd: Vec<_> = (0..x.len()).map(|i| (i, i, 2.0)).collect();
            a.sq(r, &d, &dd);
        }),
    )
}

/// (25)
pub fn variably_dimensioned(n: usize) -> Prob {
    sumsq(
        "variably dimensioned",
        (1..=n).map(|i| 1.0 - i as f64 / n as f64).collect(),
        0.0,
        Box::new(|x, a| {
            for (i, v) in x.iter().enumerate() {
                a.sq(v - 1.0, &[(i, 1.0)], &[]);
            }
            let r: f64 = x.iter().enumerate().map(|(i, v)| (i + 1) as f64 * (v - 1.0)).sum();
            let d: Vec<_> = (0..x.len()).map(|i| (i, (i + 1) as f64)).collect();
            a.sq(r, &d, &[]);
            let d2: Vec<_> = d.iter().map(|&(i, v)| (i, 2.0 * r * v)).collect();
            let mut dd = Vec::new();
            for i in 0..x.len() {
                for j in i..x.len() {
                    dd.push((i, j, 2.0 * ((i + 1) * (j + 1)) as f64));
                }
            }
            a.sq(r * r, &d2, &dd);
        }),
    )
}

/// (26)
pub fn trigonometric(n: usize) -> Prob {
    let mut p = sumsq(
        "trigonometric",
        vec![1.0 / n as f64; n],
        0.0,
        Box::new(|x, a| {
            let n = x.len();
            let c: f64 = x.iter().map(|v| v.cos()).sum();
            for i in 0..n {
                let k = (i + 1) as f64;
                let r = n as f64 - c + k * (1.0 - x[i].cos()) - x[i].sin();
                let mut d: Vec<_> = x.iter().enumerate().map(|(j, v)| (j, v.sin())).collect();
                d[i].1 += k * x[i].sin() - x[i].cos();
                let mut dd: Vec<_> = x.iter().enumerate().map(|(j, v)| (j, j, v.cos())).collect();
                dd[i].2 += k * x[i].cos() + x[i].sin();
                a.sq(r, &d, &dd);
            }
        }),
    );
    p.fstar = None; // it has several local minima
    p
}

/// Hock and Schittkowski's problems with bounds only.
pub fn hs(k: usize) -> Prob {
    let inf = f64::INFINITY;
    let mut p = match k {
        1 | 2 => rosenbrock(2),
        38 => wood(4),
        _ => rosenbrock(2),
    };
    let set = |p: &mut Prob, name, x0: &[f64], l: &[f64], u: &[f64], fs: f64| {
        p.name = name;
        p.n = x0.len();
        p.x0 = x0.to_vec();
        p.bounds = Some(Bounds { lower: l.to_vec(), upper: u.to_vec() });
        p.fstar = Some(fs);
    };
    match k {
        1 => set(&mut p, "HS1", &[-2.0, 1.0], &[-inf, -1.5], &[inf, inf], 0.0),
        2 => set(&mut p, "HS2", &[-2.0, 1.0], &[-inf, 1.5], &[inf, inf], 0.0504261879),
        3 => {
            set(&mut p, "HS3", &[10.0, 1.0], &[-inf, 0.0], &[inf, inf], 0.0);
            p.fun = Box::new(|x, g, h| {
                let t = x[1] - x[0];
                g[0] = -2e-5 * t;
                g[1] = 1.0 + 2e-5 * t;
                if let Some(h) = h {
                    h.copy_from_slice(&[2e-5, -2e-5, -2e-5, 2e-5]);
                }
                x[1] + 1e-5 * t * t
            });
        }
        4 => {
            set(&mut p, "HS4", &[1.125, 0.125], &[1.0, 0.0], &[inf, inf], 8.0 / 3.0);
            p.fun = Box::new(|x, g, h| {
                g[0] = (x[0] + 1.0) * (x[0] + 1.0);
                g[1] = 1.0;
                if let Some(h) = h {
                    h.copy_from_slice(&[2.0 * (x[0] + 1.0), 0.0, 0.0, 0.0]);
                }
                (x[0] + 1.0).powi(3) / 3.0 + x[1]
            });
        }
        5 => {
            let fs = -(3f64.sqrt() / 2.0 + std::f64::consts::PI / 3.0);
            set(&mut p, "HS5", &[0.0, 0.0], &[-1.5, -3.0], &[4.0, 3.0], fs);
            p.fun = Box::new(|x, g, h| {
                let (s, d) = (x[0] + x[1], x[0] - x[1]);
                g[0] = s.cos() + 2.0 * d - 1.5;
                g[1] = s.cos() - 2.0 * d + 2.5;
                if let Some(h) = h {
                    h.copy_from_slice(&[2.0 - s.sin(), -2.0 - s.sin(), -2.0 - s.sin(), 2.0 - s.sin()]);
                }
                s.sin() + d * d - 1.5 * x[0] + 2.5 * x[1] + 1.0
            });
        }
        38 => set(&mut p, "HS38", &[-3.0, -1.0, -3.0, -1.0], &[-10.0; 4], &[10.0; 4], 0.0),
        45 => {
            // from the middle of the box (the listed start 0 is a stationary point)
            set(&mut p, "HS45", &[0.5, 1.0, 1.5, 2.0, 2.5], &[0.0; 5], &[1.0, 2.0, 3.0, 4.0, 5.0], 1.0);
            p.fun = Box::new(|x, g, h| {
                let prod = |i: usize, j: usize| -> f64 { (0..5).filter(|&k| k != i && k != j).map(|k| x[k]).product() };
                for i in 0..5 {
                    g[i] = -prod(i, i) / 120.0;
                }
                if let Some(h) = h {
                    for i in 0..5 {
                        for j in 0..5 {
                            h[5 * i + j] = if i == j { 0.0 } else { -prod(i, j) / 120.0 };
                        }
                    }
                }
                2.0 - x.iter().product::<f64>() / 120.0
            });
        }
        _ => {
            set(&mut p, "HS110", &[9.0; 10], &[2.001; 10], &[9.999; 10], -45.77846971);
            p.fun = Box::new(|x, g, h| {
                let pr = x.iter().product::<f64>().powf(0.2);
                let mut f = -pr;
                for i in 0..10 {
                    let (a, b) = ((x[i] - 2.0).ln(), (10.0 - x[i]).ln());
                    f += a * a + b * b;
                    g[i] = 2.0 * a / (x[i] - 2.0) - 2.0 * b / (10.0 - x[i]) - 0.2 * pr / x[i];
                }
                if let Some(h) = h {
                    for i in 0..10 {
                        for j in 0..10 {
                            h[10 * i + j] = -0.04 * pr / (x[i] * x[j]);
                        }
                        let (a, b) = ((x[i] - 2.0).ln(), (10.0 - x[i]).ln());
                        h[11 * i] += 0.2 * pr / (x[i] * x[i])
                            + 2.0 * (1.0 - a) / (x[i] - 2.0).powi(2)
                            + 2.0 * (1.0 - b) / (10.0 - x[i]).powi(2);
                    }
                }
                f
            });
        }
    }
    p
}

/// Obstacle problem on an m x m grid of the unit square: least energy sum of (x_i - x_j)^2 / 2 over grid neighbours
/// (zero outside) minus h^2 c sum x_i, above two bumps of our own, max(0, sin(2 pi s) sin(3 pi t)) / 5.
pub struct Obstacle {
    pub m: usize,
    pub c: f64,
}

impl Obstacle {
    pub fn bounds(&self) -> Bounds {
        let h = 1.0 / (self.m + 1) as f64;
        let mut lower = Vec::new();
        for i in 1..=self.m {
            for j in 1..=self.m {
                let pi = std::f64::consts::PI;
                let v: f64 = (2.0 * pi * i as f64 * h).sin() * (3.0 * pi * j as f64 * h).sin();
                lower.push(0.2 * v.max(0.0));
            }
        }
        Bounds { upper: vec![2000.0; lower.len()], lower }
    }
    fn lap(&self, x: &[f64], g: &mut [f64]) {
        let m = self.m;
        for i in 0..m {
            for j in 0..m {
                let k = i * m + j;
                let mut t = 4.0 * x[k];
                if i > 0 {
                    t -= x[k - m];
                }
                if i + 1 < m {
                    t -= x[k + m];
                }
                if j > 0 {
                    t -= x[k - 1];
                }
                if j + 1 < m {
                    t -= x[k + 1];
                }
                g[k] = t;
            }
        }
    }
    fn load(&self) -> f64 {
        self.c / ((self.m + 1) * (self.m + 1)) as f64
    }
}

impl Problem for Obstacle {
    fn dim(&self) -> usize {
        self.m * self.m
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        let mut g = vec![0.0; x.len()];
        self.value_gradient(x, &mut g)
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.value_gradient(x, g);
    }
    fn value_gradient(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        self.lap(x, g);
        let q = self.load();
        let mut f = 0.0;
        for (gi, xi) in g.iter_mut().zip(x) {
            f += xi * (0.5 * *gi - q);
            *gi -= q;
        }
        f
    }
    fn hess_vec(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> bool {
        self.lap(v, out);
        true
    }
}

pub fn unconstrained() -> Vec<Prob> {
    vec![
        rosenbrock(2),
        freudenstein(),
        brown_scaled(),
        beale(),
        helical(),
        powell_singular(4),
        wood(4),
        brown_dennis(),
        penalty1(10),
        variably_dimensioned(10),
        trigonometric(10),
        rosenbrock(100),
        wood(100),
        powell_singular(100),
        trigonometric(100),
    ]
}

pub const ALL: [Method; 12] = [
    Method::TrustExact,
    Method::TrustSteihaug,
    Method::TrustLanczos,
    Method::TrustDogleg,
    Method::Cubic,
    Method::Bfgs,
    Method::Lbfgs,
    Method::NewtonCg,
    Method::CgHagerZhang,
    Method::CgPolakRibiere,
    Method::LbfgsB,
    Method::ProjectedNewton,
];

/// A quadratic x'Ax/2 - b'x with a dense A.
pub struct Quad {
    pub a: Vec<f64>,
    pub b: Vec<f64>,
    pub products: bool,
    pub matrix: bool,
}

impl Problem for Quad {
    fn dim(&self) -> usize {
        self.b.len()
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        let n = x.len();
        (0..n).map(|i| x[i] * (0.5 * (0..n).map(|j| self.a[i * n + j] * x[j]).sum::<f64>() - self.b[i])).sum()
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        let n = x.len();
        for i in 0..n {
            g[i] = (0..n).map(|j| self.a[i * n + j] * x[j]).sum::<f64>() - self.b[i];
        }
    }
    fn hessian(&mut self, _x: &[f64]) -> Option<Hessian> {
        self.matrix.then(|| Hessian::Dense(self.a.clone()))
    }
    fn hess_vec(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> bool {
        let n = v.len();
        for i in 0..n {
            out[i] = (0..n).map(|j| self.a[i * n + j] * v[j]).sum();
        }
        self.products
    }
}

/// Multiplies one component of the gradient by 1.1.
pub struct Wrong<'a> {
    pub p: &'a mut dyn Problem,
    pub bad: Option<usize>,
}

impl Problem for Wrong<'_> {
    fn dim(&self) -> usize {
        self.p.dim()
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        self.p.value(x)
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.p.gradient(x, g);
        if let Some(i) = self.bad {
            g[i] *= 1.1;
        }
    }
}
