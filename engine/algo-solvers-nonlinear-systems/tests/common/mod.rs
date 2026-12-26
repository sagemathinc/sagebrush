//! The 14 systems of More, Garbow and Hillstrom (1981) with their standard starts.
#![allow(dead_code)]

use nu_opt_nonlinear_systems::*;
use std::f64::consts::PI;

pub const NAMES: [&str; 14] = [
    "rosenbrock", "powell_singular", "powell_badly_scaled", "wood", "helical_valley", "watson", "chebyquad",
    "brown_almost_linear", "discrete_boundary", "discrete_integral", "trigonometric", "variably_dimensioned",
    "broyden_tridiagonal", "broyden_banded",
];

pub fn mgh(k: usize, x: &[f64], f: &mut [f64]) {
    let n = x.len();
    match k {
        0 => {
            f[0] = 1.0 - x[0];
            f[1] = 10.0 * (x[1] - x[0] * x[0]);
        }
        1 => {
            f[0] = x[0] + 10.0 * x[1];
            f[1] = 5f64.sqrt() * (x[2] - x[3]);
            f[2] = (x[1] - 2.0 * x[2]).powi(2);
            f[3] = 10f64.sqrt() * (x[0] - x[3]).powi(2);
        }
        2 => {
            f[0] = 1e4 * x[0] * x[1] - 1.0;
            f[1] = (-x[0]).exp() + (-x[1]).exp() - 1.0001;
        }
        3 => {
            let (a, b) = (x[1] - x[0] * x[0], x[3] - x[2] * x[2]);
            f[0] = -200.0 * x[0] * a - (1.0 - x[0]);
            f[1] = 200.0 * a + 20.2 * (x[1] - 1.0) + 19.8 * (x[3] - 1.0);
            f[2] = -180.0 * x[2] * b - (1.0 - x[2]);
            f[3] = 180.0 * b + 20.2 * (x[3] - 1.0) + 19.8 * (x[1] - 1.0);
        }
        4 => {
            let t = if x[0] > 0.0 {
                (x[1] / x[0]).atan() / (2.0 * PI)
            } else if x[0] < 0.0 {
                (x[1] / x[0]).atan() / (2.0 * PI) + 0.5
            } else {
                0.25f64.copysign(x[1])
            };
            f[0] = 10.0 * (x[2] - 10.0 * t);
            f[1] = 10.0 * (x[0].hypot(x[1]) - 1.0);
            f[2] = x[2];
        }
        5 => {
            f.fill(0.0);
            for i in 1..=29 {
                let t = i as f64 / 29.0;
                let (mut s1, mut s2, mut p) = (0.0, 0.0, 1.0);
                for j in 0..n {
                    if j > 0 {
                        s1 += j as f64 * p / t * x[j];
                    }
                    s2 += p * x[j];
                    p *= t;
                }
                let r = s1 - s2 * s2 - 1.0;
                let mut p = 1.0 / t;
                for (k, fk) in f.iter_mut().enumerate() {
                    *fk += p * (k as f64 - 2.0 * t * s2) * r;
                    p *= t;
                }
            }
            let r = x[1] - x[0] * x[0] - 1.0;
            f[0] += x[0] * (1.0 - 2.0 * r);
            f[1] += r;
        }
        6 => {
            f.fill(0.0);
            for xj in x {
                let (mut a, mut b) = (1.0, 2.0 * xj - 1.0);
                let t = 2.0 * b;
                for fi in f.iter_mut() {
                    *fi += b;
                    (a, b) = (b, t * b - a);
                }
            }
            for (i, fi) in f.iter_mut().enumerate() {
                *fi /= n as f64;
                if i % 2 == 1 {
                    *fi += 1.0 / (((i + 1) * (i + 1)) as f64 - 1.0);
                }
            }
        }
        7 => {
            let s = x.iter().sum::<f64>() - (n + 1) as f64;
            f.iter_mut().zip(x).for_each(|(f, x)| *f = x + s);
            f[n - 1] = x.iter().product::<f64>() - 1.0;
        }
        8 => {
            let h = 1.0 / (n + 1) as f64;
            for i in 0..n {
                let l = if i > 0 { x[i - 1] } else { 0.0 };
                let r = if i + 1 < n { x[i + 1] } else { 0.0 };
                f[i] = 2.0 * x[i] - l - r + h * h * (x[i] + (i + 1) as f64 * h + 1.0).powi(3) / 2.0;
            }
        }
        9 => {
            let h = 1.0 / (n + 1) as f64;
            let c = |j: usize| (x[j] + (j + 1) as f64 * h + 1.0).powi(3);
            let mut right: f64 = (0..n).map(|j| (1.0 - (j + 1) as f64 * h) * c(j)).sum();
            let mut left = 0.0;
            for i in 0..n {
                let t = (i + 1) as f64 * h;
                left += t * c(i);
                right -= (1.0 - t) * c(i);
                f[i] = x[i] + h * ((1.0 - t) * left + t * right) / 2.0;
            }
        }
        10 => {
            let s: f64 = x.iter().map(|v| v.cos()).sum();
            for i in 0..n {
                f[i] = n as f64 - s + (i + 1) as f64 * (1.0 - x[i].cos()) - x[i].sin();
            }
        }
        11 => {
            let s: f64 = x.iter().enumerate().map(|(j, v)| (j + 1) as f64 * (v - 1.0)).sum();
            let t = s * (1.0 + 2.0 * s * s);
            for i in 0..n {
                f[i] = x[i] - 1.0 + (i + 1) as f64 * t;
            }
        }
        12 => {
            for i in 0..n {
                let l = if i > 0 { x[i - 1] } else { 0.0 };
                let r = if i + 1 < n { x[i + 1] } else { 0.0 };
                f[i] = (3.0 - 2.0 * x[i]) * x[i] - l - 2.0 * r + 1.0;
            }
        }
        _ => {
            for i in 0..n {
                let mut s = 0.0;
                for j in i.saturating_sub(5)..(i + 2).min(n) {
                    if j != i {
                        s += x[j] * (1.0 + x[j]);
                    }
                }
                f[i] = x[i] * (2.0 + 5.0 * x[i] * x[i]) + 1.0 - s;
            }
        }
    }
}

/// The standard start times `factor` (Watson's is 0; there every entry is `factor` when it is not 1).
pub fn start(k: usize, n: usize, factor: f64) -> Vec<f64> {
    let h = 1.0 / (n + 1) as f64;
    let x: Vec<f64> = match k {
        0 => vec![-1.2, 1.0],
        1 => vec![3.0, -1.0, 0.0, 1.0],
        2 => vec![0.0, 1.0],
        3 => vec![-3.0, -1.0, -3.0, -1.0],
        4 => vec![-1.0, 0.0, 0.0],
        5 => return vec![if factor == 1.0 { 0.0 } else { factor }; n],
        6 => (1..=n).map(|j| j as f64 * h).collect(),
        7 => vec![0.5; n],
        8 | 9 => (1..=n).map(|j| j as f64 * h * (j as f64 * h - 1.0)).collect(),
        10 => vec![1.0 / n as f64; n],
        11 => (1..=n).map(|j| 1.0 - j as f64 / n as f64).collect(),
        _ => vec![-1.0; n],
    };
    x.iter().map(|v| v * factor).collect()
}

pub fn pattern(k: usize, n: usize) -> Option<Pattern> {
    match k {
        8 | 12 => Pattern::banded(n, 1, 1).ok(),
        13 => Pattern::banded(n, 5, 1).ok(),
        _ => None,
    }
}

pub fn problem(k: usize) -> impl Problem {
    from_fn(move |x: &[f64], f: &mut [f64]| mgh(k, x, f))
}

pub fn never() -> bool {
    false
}

/// CPU seconds of this thread (Linux); elsewhere the time since `begin`.
pub fn cpu(begin: std::time::Instant) -> f64 {
    let ns = std::fs::read_to_string("/proc/thread-self/schedstat").ok();
    let ns = ns.and_then(|t| t.split_whitespace().next().and_then(|v| v.parse::<f64>().ok()));
    ns.map_or_else(|| begin.elapsed().as_secs_f64(), |v| v * 1e-9)
}
