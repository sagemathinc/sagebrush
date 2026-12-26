//! The choice of order and step, replayed from SPEC.md, "Order and step": given the values of an accepted list of steps, which
//! order, which times and how many refused tries should there have been? Written from the text, with D_j as the distance of the new f from the
//! polynomial through the last j values.
use crate::{integral, tolerance, Claim, Norm, F};

pub struct Options {
    pub first_step: Option<f64>,
    pub max_step: Option<f64>,
    pub max_order: usize,
}

#[derive(Debug, PartialEq)]
pub struct Replay {
    /// steps whose end or order isn't what the rules give: number, end and order by the rules. The replay goes on from the list
    pub off: Vec<(usize, f64, usize)>,
    /// the same, but where rounding decides: in this step or the one before an estimate is within 1000 times its own rounding, or two sizes compared are equal to 1e-5
    pub unsure: usize,
    /// those of `unsure` where no estimate is near its rounding: only two sizes compared are equal to 1e-5
    pub equal: usize,
    /// steps where that is so
    pub rounding: usize,
    pub rejected: usize,
    pub failed: usize,
    /// after the last step the smallest step was tried in vain
    pub stuck: bool,
}

/// |int_{-1}^0 s (s + 1) ... (s + j - 1) / j! ds|
fn moulton(j: usize) -> f64 {
    crate::exact::moulton(j)
}

struct Try {
    /// the times now -> to, values at the last points (the last first)
    u: Vec<f64>,
    h: f64,
}

/// `end`: tf, which the list may not have reached.
pub fn replay(f: &mut F, c: &Claim, end: f64, o: &Options) -> Replay {
    let (n, m) = (c.atol.len(), c.t.len());
    let span = end - c.t[0];
    let dir = span.signum();
    let spacing = |t: f64| 4.0 * (t.abs().next_up() - t.abs());
    let most = o.max_step.unwrap_or((0.1 * span.abs()).max(spacing(c.t[0].abs().max(end.abs())))).min(span.abs());
    let weights = |y: &[f64]| -> Vec<f64> { (0..n).map(|l| tolerance(c, y, l)).collect() };
    let size = |v: &[f64], w: &[f64]| {
        let r: Vec<f64> = v.iter().zip(w).map(|(v, w)| if *v == 0.0 { 0.0 } else { (v / w).abs() }).collect();
        match c.norm {
            Norm::Max => r.into_iter().fold(0.0, f64::max),
            Norm::Whole => r.iter().map(|x| x * x).sum::<f64>().sqrt(),
            Norm::Rms => (r.iter().map(|x| x * x).sum::<f64>() / n as f64).sqrt(),
        }
    };
    let finite = |v: &[f64]| v.iter().all(|x| x.is_finite());
    let mut values = vec![f(c.t[0], &c.y[0])];

    // the first step
    let w = weights(&c.y[0]);
    let rate = size(&values[0], &w);
    let least = spacing(c.t[0]);
    let h0 = if rate == 0.0 { 1e-6 * span.abs() } else { (1.0 / rate).min(1e-3 * span.abs()) }.max(least).min(most);
    let euler: Vec<f64> = (0..n).map(|l| c.y[0][l] + dir * h0 * values[0][l]).collect();
    let g = f(c.t[0] + dir * h0, &euler);
    let mut h = h0 / 4.0;
    if finite(&g) {
        let bend: Vec<f64> = g.iter().zip(&values[0]).map(|(a, b)| (a - b) / h0).collect();
        let bend = size(&bend, &w);
        h = (if bend > 0.0 { (0.2 / bend).sqrt() } else { f64::INFINITY }).min(100.0 * h0);
    }
    h = h.max(least).min(most).min(o.first_step.unwrap_or(f64::INFINITY));

    let mut r = Replay { off: vec![], unsure: 0, equal: 0, rounding: 0, rejected: 0, failed: 0, stuck: false };
    let (mut k, mut starting, mut equal, mut last, mut k_last) = (1, true, 0, 0.0, 0);
    let mut noisy_before = (false, false);
    for s in 1..=m {
        let now = c.t[s - 1];
        if now == end {
            break;
        }
        let left = (end - now).abs();
        let floor = spacing(now);
        let y = &c.y[s - 1];
        let w = weights(y);
        let mut fails = 0;
        // as they were before the first try, to do the step again with the order and end of the list
        let before = (starting, equal, last);
        let mut given = false;
        let (noisy, level) = (std::cell::Cell::new(false), std::cell::Cell::new(false));
        // two sizes compared for a decision
        let tie = |a: f64, b: f64| if (a - b).abs() <= 1e-5 * b { level.set(true) };
        loop {
            let mut step = h.min(most);
            if step < floor && step < left {
                if fails > 0 && last <= floor {
                    r.stuck = true;
                    return r;
                }
                step = floor;
            }
            let to = if given { c.t[s] } else if step >= left { step = left; end } else {
                if 2.0 * step > left { step = 0.5 * left; }
                now + dir * step
            };
            // (the step is a power of rounded sizes: where it is the list's but for that, the list's values belong to the list's time)
            let to = if s < m && (to - c.t[s]).abs() <= 1e-6 * step + spacing(now) { c.t[s] } else { to };
            let t = Try { u: (1..=s).map(|j| (c.t[s - j] - now) / (to - now)).collect(), h: to - now };
            // the interpolant through the last j values: its integral over the step, and its value at `to`
            let through = |j: usize, l: usize, extra: Option<f64>| {
                let mut u = t.u[..j].to_vec();
                let mut v: Vec<f64> = (1..=j).map(|i| values[s - i][l]).collect();
                if let Some(x) = extra { u.insert(0, 1.0); v.insert(0, x); }
                integral(&u, &v)
            };
            let same = step == last && fails == 0;
            equal = if same { (equal + 1).min(k_last + 1) } else { 1 };
            let p: Vec<f64> = (0..n).map(|l| y[l] + t.h * through(k, l, None).0).collect();
            let fp = if finite(&p) { f(to, &p) } else { p.clone() };
            // is the size e of d = v - (the polynomial through the last j values) at `to` far above rounding? By Lagrange's form
            let look = |j: usize, v: &[f64], d: &[f64]| {
                let r: Vec<f64> = (0..n).map(|l| (0..j).map(|i| {
                    let weight: f64 = (0..j).filter(|q| *q != i).map(|q| (1.0 - t.u[q]) / (t.u[i] - t.u[q])).product();
                    (weight * values[s - 1 - i][l]).abs()
                }).sum::<f64>() + v[l].abs()).map(|x| x * f64::EPSILON).collect();
                if size(d, &w) <= 1e3 * size(&r, &w) { noisy.set(true) }
            };
            // sigma_(j+1) = j! h^j / (psi_1 ... psi_j), psi_i the distance from `to` to the i-th point back
            let e_at = |j: usize, fp: &[f64]| {
                let d: Vec<f64> = (0..n).map(|l| fp[l] - through(j, l, None).1).collect();
                look(j, fp, &d);
                let sigma: f64 = (1..=j).map(|i| i as f64 / (1.0 - t.u[i - 1])).product();
                t.h.abs() * sigma * moulton(j) * size(&d, &w)
            };
            let mut finite_try = finite(&fp);
            let (mut e, mut lower, mut next) = (0.0, 0.0, k);
            let mut passed = false;
            if finite_try {
                e = e_at(k, &fp);
                if k > 1 { lower = e_at(k - 1, &fp); }
                if k == 2 && lower <= e / 2.0 || k > 2 && lower.max(e_at(k - 2, &fp)) <= e { next = k - 1; }
                let est: Vec<f64> = (0..n).map(|l| t.h * (through(k, l, Some(fp[l])).0 - through(k - 1, l, Some(fp[l])).0)).collect();
                let size_est = size(&est, &w);
                tie(size_est, 1.0);
                if k == 2 { tie(lower, e / 2.0) } else if k > 2 { tie(lower.max(e_at(k - 2, &fp)), e) }
                passed = size_est <= 1.0 || given;
                if passed {
                    let new: Vec<f64> = (0..n).map(|l| y[l] + t.h * through(k, l, Some(fp[l])).0).collect();
                    finite_try = finite(&new) && finite(&f(to, &new));
                    passed = finite_try;
                }
            }
            last = step;
            if passed {
                if s == m {
                    // (the list should have gone on)
                    r.off.push((s, to, k));
                    return r;
                }
                if to != c.t[s] || k != c.orders[s - 1] {
                    let near = noisy.get() || noisy_before.0;
                    if near || level.get() || noisy_before.1 {
                        r.unsure += 1;
                        r.equal += usize::from(!near);
                    } else {
                        r.off.push((s, to, k))
                    }
                    // go on from the list
                    k = c.orders[s - 1];
                    h = (c.t[s] - now).abs();
                    starting = before.0 && k == k_last + 1 && (h / before.2 - 2.0).abs() < 1e-6;
                    (equal, last) = (before.1, before.2);
                    if (h / last - 1.0).abs() < 1e-6 { h = last }
                    (fails, given) = (0, true);
                    continue;
                }
                let fnew = f(c.t[s], &c.y[s]);
                if next < k || k == o.max_order { starting = false; }
                k_last = k;
                if starting {
                    k += 1;
                    h = 2.0 * step;
                } else {
                    if next < k {
                        (k, e) = (next, lower);
                    } else if equal > k && k < o.max_order {
                        // equal steps: the difference one order higher is f - (the polynomial through k + 1 values)
                        let d: Vec<f64> = (0..n).map(|l| fnew[l] - through(k + 1, l, None).1).collect();
                        look(k + 1, &fnew, &d);
                        let higher = t.h.abs() * moulton(k + 1) * size(&d, &w);
                        tie(lower, e.min(higher));
                        tie(higher, if k == 1 { e / 2.0 } else { e });
                        if k > 1 && lower <= e.min(higher) {
                            (k, e) = (k - 1, lower);
                        } else if higher < if k == 1 { e / 2.0 } else { e } {
                            (k, e) = (k + 1, higher);
                        }
                    }
                    let q = k as i32 + 1;
                    tie(e, 0.5);
                    tie(e * 2f64.powi(q), 0.5);
                    h = step * if e * 2f64.powi(q) <= 0.5 { 2.0 } else if e <= 0.5 { 1.0 } else { (0.5 / e).powf(1.0 / q as f64).clamp(0.5, 0.9) };
                }
                values.push(fnew);
                noisy_before = (noisy.get(), level.get());
                r.rounding += usize::from(noisy_before.0 || noisy_before.1);
                break;
            }
            // refused
            starting = false;
            fails += 1;
            if finite_try { r.rejected += 1; k = next } else { r.failed += 1; }
            let mut cut = if finite_try { 0.5 } else { 0.25 };
            if fails >= 3 { k = 1; }
            if fails > 3 && finite_try { cut = (0.5 / e).sqrt().clamp(0.01, 0.5); }
            h = step * cut;
        }
    }
    r
}
