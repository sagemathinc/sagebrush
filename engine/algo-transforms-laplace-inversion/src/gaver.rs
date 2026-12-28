//! Inversion from real s: Gaver functionals with Salzer summation (Stehfest) or Wynn's rho algorithm.

use crate::dd::{Dd, LN2};
use crate::{c64, split_delay, unreached, Error, Inversion, Options};

/// How the Gaver functionals are accelerated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Acceleration {
    /// Stehfest's method.
    Salzer,
    WynnRho,
}

/// Values and the number of digits that the estimate supports.
#[derive(Debug, Clone, PartialEq)]
pub struct GaverResult {
    pub inversion: Inversion,
    /// Decimal digits per value, never more than -log10(estimate/|value|) and 0.45 N.
    pub digits: Vec<u32>,
    /// The number of terms N that was used per value.
    pub terms: Vec<usize>,
}

const MAX_N: usize = 30;
/// Least N that is chosen automatically: fewer have no five differences.
const LEAST: usize = 10;

fn gcd(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

fn binomial(n: usize, k: usize) -> i128 {
    let mut r: i128 = 1;
    for i in 0..k {
        r = r * (n - i) as i128 / (i + 1) as i128;
    }
    r
}

/// The Stehfest coefficients V_1..V_N as reduced fractions (numerator, denominator): Abate, Whitt (32), N = 2M.
pub fn stehfest_coefficients(n: usize) -> Result<Vec<(i128, i128)>, Error> {
    if n < 2 || n > MAX_N || n % 2 == 1 {
        return Err(Error::BadParameter("number of terms N: even, 2..=30"));
    }
    let m = n / 2;
    let fact: i128 = (1..=m as i128).product();
    let mut out = Vec::with_capacity(n);
    for k in 1..=n {
        let mut s: i128 = 0;
        for j in k.div_ceil(2)..=k.min(m) {
            let term = (j as i128)
                .checked_pow(m as u32 + 1)
                .and_then(|p| p.checked_mul(binomial(m, j)))
                .and_then(|p| p.checked_mul(binomial(2 * j, j)))
                .and_then(|p| p.checked_mul(binomial(j, k - j)))
                .and_then(|p| s.checked_add(p));
            s = term.ok_or(Error::TooLarge("Stehfest coefficient"))?;
        }
        if (m + k) % 2 == 1 {
            s = -s;
        }
        let g = gcd(s.unsigned_abs(), fact.unsigned_abs()) as i128;
        out.push((s / g, fact / g));
    }
    Ok(out)
}

/// The sum of w_k a F(k a) and the sum of |w_k a F(k a)|.
fn combine(w: &[Dd], v: &[Dd], a: Dd) -> (Dd, f64) {
    let (mut s, mut mag) = (Dd::ZERO, 0.0);
    for (&c, &x) in w.iter().zip(v) {
        let p = c * x * a;
        s = s + p;
        mag += p.hi.abs();
    }
    (s, mag)
}

struct Tables {
    salzer: Vec<Vec<Dd>>,
    gaver: Vec<Vec<Dd>>,
}

fn tables(n: usize, acc: Acceleration) -> Result<Tables, Error> {
    let (mut salzer, mut gaver) = (Vec::new(), Vec::new());
    for m in 1..=n / 2 {
        match acc {
            Acceleration::Salzer => {
                let c = stehfest_coefficients(2 * m)?;
                salzer.push(c.iter().map(|&(p, q)| Dd::from_i128(p) / Dd::from_i128(q)).collect());
            }
            Acceleration::WynnRho => {
                // f_m = m a C(2m, m) sum_k (-1)^k C(m, k) F((m + k) a): Abate, Whitt (28)
                let lead = m as i128 * binomial(2 * m, m);
                let mut row = vec![Dd::ZERO; 2 * m];
                for k in 0..=m {
                    let c = lead * binomial(m, k);
                    row[m + k - 1] = Dd::from_i128(if k % 2 == 1 { -c } else { c });
                }
                gaver.push(row);
            }
        }
    }
    Ok(Tables { salzer, gaver })
}

/// The even columns of Wynn's rho table for s_1, s_2, ...: for each length L >= 1 the entry rho_{2k}^{(1 or 2)} that uses
/// s_L last. Gives the last entry and the one before it (even columns, exact for sequences rational in the index).
/// The time grows like the square of the number of terms.
pub fn wynn_rho(s: &[Dd]) -> Result<(Dd, Dd), Error> {
    let Some(&last) = s.last() else {
        return Ok((Dd::ZERO, Dd::ZERO));
    };
    let (mut before, mut cur) = (vec![Dd::ZERO; s.len() + 1], s.to_vec());
    let mut best = (last, if s.len() > 1 { s[s.len() - 2] } else { last });
    let mut k = 1;
    while cur.len() > 1 {
        let mut next = Vec::with_capacity(cur.len() - 1);
        for i in 0..cur.len() - 1 {
            let d = cur[i + 1] - cur[i];
            next.push(before[i + 1] + Dd::new(k as f64) / d);
        }
        // equal neighbours (the limit is reached) or an overflow: keep the last good column
        if next.iter().any(|x| !x.is_finite()) {
            break;
        }
        if k % 2 == 0 {
            best = (next[next.len() - 1], best.0);
        }
        before = std::mem::replace(&mut cur, next);
        k += 1;
    }
    Ok(best)
}

fn run(f: &mut dyn FnMut(Dd) -> Dd, times: &[f64], acc: Acceleration, opts: &Options, eps: f64) -> Result<GaverResult, Error> {
    let s0 = opts.validate(times)?;
    let double = eps > 1e-20;
    let n = opts.n.unwrap_or(if double { 18 } else { 28 });
    if !(4..=MAX_N).contains(&n) || n % 2 == 1 {
        return Err(Error::BadParameter("number of terms N: even, 4..=30"));
    }
    let tab = tables(n, acc)?;
    let mut out = Inversion::blank(times.len());
    let (mut digits, mut terms) = (vec![0; times.len()], vec![0; times.len()]);
    let (ts, at) = split_delay(times, opts, &mut out);
    for (&t, &i) in ts.iter().zip(&at) {
        opts.check_cancel()?;
        let mut a = LN2 / Dd::new(t);
        if double {
            // 46 bits: k a is an exact double for k <= 30
            let x = a.hi;
            let c = x * 129.0;
            a = Dd::new(c - (c - x));
        }
        let mut v = Vec::with_capacity(n);
        for k in 1..=n {
            let s = a * Dd::new(k as f64) + Dd::new(s0);
            if !s.is_finite() {
                return Err(Error::BadTime { index: i });
            }
            out.evaluations += 1;
            let y = f(s);
            if !y.is_finite() {
                return Err(Error::NonFiniteTransform { node: c64(s.to_f64(), 0.0), time_index: i });
            }
            v.push(y);
        }
        // If f >= 0, F falls, so k F(k a) at most doubles when k does. If it rises more, F has the same shape as for an f
        // that oscillates, and the sums do not resolve that. F = 0 at all nodes may be underflow.
        let most = |r: std::ops::Range<usize>| r.map(|k| (k + 1) as f64 * v[k].hi.abs()).fold(0.0, f64::max);
        let unresolved = most(n / 2..n) >= 2.0 * most(0..n / 2);
        // relative error of F at a node: its own rounding, and that of s0 + k a
        let noise = 4.0 * eps * if s0 == 0.0 { 1.0 } else { 1.0 + s0.abs() / a.hi };
        // (value, rounding) for N = 2, 4, ...
        let mut seq: Vec<(Dd, f64)> = Vec::with_capacity(n / 2);
        match acc {
            Acceleration::Salzer => {
                for w in &tab.salzer {
                    let (s, mag) = combine(w, &v, a);
                    seq.push((s, mag * noise));
                }
            }
            Acceleration::WynnRho => {
                let (mut g, mut worst) = (Vec::with_capacity(n / 2), 0f64);
                for w in &tab.gaver {
                    let (s, mag) = combine(w, &v, a);
                    g.push(s);
                    worst = worst.max(mag * noise);
                    let (x, y) = wynn_rho(&g)?;
                    // the rounding error of the functionals grows in the table: the last change stands for it too
                    seq.push((x, worst + 0.1 * (x - y).hi.abs()));
                }
            }
        }
        // 0.45 N digits: a step of N by 2 gains a factor 8, so a difference that is much smaller than the ones before it is
        // an accident, and no estimate goes below that number of digits. Three values in a row can agree by accident, also for
        // smooth f: five differences count
        let pick = |k: usize| {
            let (x, r) = seq[k];
            let d = |j: usize| if k >= j { (x - seq[k - j].0).hi.abs() } else { 0.0 };
            (1..=5).map(|j| 0.5f64.powi(j as i32 - 1) * d(j)).fold(0.0, f64::max).max(x.hi.abs() * 10f64.powf(-0.9 * (k + 1) as f64)) + r + f64::MIN_POSITIVE
        };
        let mut k = seq.len() - 1;
        if opts.n.is_none() {
            for j in LEAST / 2 - 1..seq.len() {
                if pick(j) < pick(k) {
                    k = j;
                }
            }
        }
        let g = (Dd::new(s0) * Dd::new(t)).exp();
        let value = c64((seq[k].0 * g).to_f64(), 0.0);
        let e = if unresolved { f64::INFINITY } else { pick(k) * g.to_f64() + f64::EPSILON * value.re.abs() };
        terms[i] = 2 * (k + 1);
        out.set(i, value, e, opts, unreached(opts, s0, t, 0.15 * terms[i] as f64));
        out.unconfirmed(i);
        let d = -(out.errors[i] / value.abs()).log10();
        digits[i] = if d > 0.0 { d.min(0.45 * terms[i] as f64) as u32 } else { 0 };
    }
    Ok(GaverResult { inversion: out, digits, terms })
}

/// Inversion of a real f from F at real s in double precision: 5 to 7 digits at best.
/// `opts.n` is the number of terms N; otherwise the N in 10..=18 with the smallest estimate is taken. At best `Unverified`:
/// values at a few real s do not show a fast oscillation of f, whatever is listed.
pub fn stehfest(f: &mut dyn FnMut(f64) -> f64, times: &[f64], acc: Acceleration, opts: &Options) -> Result<GaverResult, Error> {
    run(&mut |s| Dd::new(f(s.to_f64())), times, acc, opts, f64::EPSILON)
}

/// The same with F in double-double arithmetic; up to N = 28 by default.
pub fn stehfest_dd(f: &mut dyn FnMut(Dd) -> Dd, times: &[f64], acc: Acceleration, opts: &Options) -> Result<GaverResult, Error> {
    run(f, times, acc, opts, 2.0 * crate::dd::DD_EPS)
}
