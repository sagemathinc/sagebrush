//! Bernoulli and Euler numbers as doubles, from exact tangent and secant numbers.

use crate::ints::{big_to_f64, ratio_to_f64};
use sagebrush_bigint::BigInt;
use std::sync::OnceLock;

/// |B_2m| < 2^1024 up to 2m = 258, |E_2m| up to 2m = 186.
const LAST: usize = 260;

/// (|B_2m|, |E_2m|) for 2m = 0, 2, ..., LAST.
fn table() -> &'static Vec<(f64, f64)> {
    static T: OnceLock<Vec<(f64, f64)>> = OnceLock::new();
    T.get_or_init(|| {
        // The n-th derivative of tan is P_n(tan), P_0 = u, P_(n+1) = (1+u^2) P_n'; that of sec is
        // sec Q_n(tan), Q_0 = 1, Q_(n+1) = (1+u^2) Q_n' + u Q_n. (SPEC.md, Bernoulli and Euler numbers)
        let zero = || BigInt::from(0);
        let mut p = vec![zero(), BigInt::from(1)];
        let mut q = vec![BigInt::from(1)];
        let mut out = vec![(1.0, 1.0)];
        for n in 1..=LAST {
            let step = |v: &[BigInt], extra: u64| {
                let mut w = vec![zero(); v.len() + 1];
                for (i, c) in v.iter().enumerate() {
                    if i > 0 {
                        w[i - 1] += c * i as u64;
                    }
                    w[i + 1] += c * (i as u64 + extra);
                }
                w
            };
            // here p = P_(n-1), so p[0] is the tangent number T_m for n = 2m
            if n % 2 == 0 {
                let four = BigInt::from(1) << n;
                let den = &four * (&four - 1);
                let b = ratio_to_f64(&(&p[0] * n as u64), &den);
                q = step(&q, 1);
                out.push((b, big_to_f64(&q[0])));
            } else {
                q = step(&q, 1);
            }
            p = step(&p, 0);
        }
        out
    })
}
/// B_0, ..., B_n with B_1 = -1/2, each correctly rounded; infinities of the right sign from B_260 on.
pub fn bernoulli(n: usize) -> Vec<f64> {
    let t = table();
    let value = |i: usize| match i {
        0 => 1.0,
        1 => -0.5,
        _ if i % 2 == 1 => 0.0,
        _ => {
            let b = t.get(i / 2).map_or(f64::INFINITY, |v| v.0);
            if i % 4 == 0 { -b } else { b }
        }
    };
    (0..=n).map(value).collect()
}
/// E_0, ..., E_n, each correctly rounded; infinities of the right sign from E_188 on.
pub fn euler(n: usize) -> Vec<f64> {
    let t = table();
    let value = |i: usize| {
        if i % 2 == 1 {
            return 0.0;
        }
        let e = t.get(i / 2).map_or(f64::INFINITY, |v| v.1);
        if i % 4 == 2 { -e } else { e }
    };
    (0..=n).map(value).collect()
}
