//! Centre of a symmetric signal or image (SPEC.md section 7).

use crate::error::{all_finite, poll, Cancel, Error};
use crate::fft::{mul, Fft};
use crate::special::C;
use std::f64::consts::PI;

/// Points per sample of the twofold centre in the coarse search.
const STEPS: usize = 8;
/// Most hills compared by the full sum.
const HILLS_MAX: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Center {
    /// Position in samples; the first sample is at 0.
    pub position: f64,
    /// `sum (p(x) - p(2c - x))^2 / (2 sum p^2)`: 0 for a symmetric signal.
    pub asymmetry: f64,
}

/// Position of the best mirror point of a signal that vanishes at both ends.
pub fn find_center_1d(signal: &[f64], cancel: Cancel<'_>) -> Result<Center, Error> {
    find(signal, 1, signal.len(), cancel, true)
}

/// (row centre, column centre) of a `rows x cols` image stored by rows. The column centre is the common mirror point of all rows.
pub fn find_center_2d(image: &[f64], rows: usize, cols: usize, cancel: Cancel<'_>) -> Result<(Center, Center), Error> {
    let r = find(image, rows, cols, cancel, false)?;
    let c = find(image, rows, cols, cancel, true)?;
    Ok((r, c))
}

fn find(image: &[f64], rows: usize, cols: usize, cancel: Cancel<'_>, along_rows: bool) -> Result<Center, Error> {
    if rows.checked_mul(cols) != Some(image.len()) {
        return Err(Error::Length);
    }
    let (lines, n) = if along_rows { (rows, cols) } else { (cols, rows) };
    if n < 3 || lines == 0 {
        return Err(Error::Length);
    }
    let m = n.checked_mul(2).and_then(usize::checked_next_power_of_two).filter(|m| m.checked_mul(STEPS).is_some()).ok_or(Error::TooLarge)?;
    all_finite(image)?;
    poll(cancel)?;
    let top = image.iter().fold(0.0_f64, |m, v| m.max(v.abs()));
    if top == 0.0 {
        return Err(Error::Domain("the signal is zero"));
    }
    let fft = Fft::new(m, cancel)?;
    // S_j = sum over the lines of P_j^2, for frequencies 0..=m/2
    let mut s: Vec<C> = vec![(0.0, 0.0); m / 2 + 1];
    let mut energy = vec![0.0; m / 2 + 1];
    let mut line: Vec<C> = vec![(0.0, 0.0); m];
    for l in 0..lines {
        poll(cancel)?;
        for (i, v) in line.iter_mut().enumerate() {
            let p = if i >= n { 0.0 } else if along_rows { image[l * cols + i] } else { image[i * cols + l] };
            *v = (p / top, 0.0);
        }
        fft.forward(&mut line, cancel)?;
        for ((s, e), p) in s.iter_mut().zip(&mut energy).zip(&line) {
            let q = mul(*p, *p);
            *s = (s.0 + q.0, s.1 + q.1);
            *e += p.0 * p.0 + p.1 * p.1;
        }
    }
    let weight = |j: usize| if j == 0 || j == m / 2 { 1.0 } else { 2.0 };
    let total: f64 = energy.iter().enumerate().map(|(j, e)| e * weight(j)).sum();
    // C(s) = Re sum weight S_j e^(2 pi i j s/m) at the multiples of 1/STEPS: one transform of length m for each remainder
    let mut wide = vec![0.0; STEPS * m];
    for shift in 0..STEPS {
        poll(cancel)?;
        line.fill((0.0, 0.0));
        for (j, v) in s.iter().enumerate() {
            if j % 65536 == 65535 {
                poll(cancel)?;
            }
            let (si, co) = (2.0 * PI * j as f64 / m as f64 * (shift as f64 / STEPS as f64)).sin_cos();
            // the conjugate: same real part of the sum
            let c = mul(*v, (co, si));
            line[j] = (c.0 * weight(j), -c.1 * weight(j));
        }
        fft.forward(&mut line, cancel)?;
        poll(cancel)?;
        for (i, v) in line.iter().enumerate() {
            wide[STEPS * i + shift] = v.0;
        }
    }
    // C, C', C'' at any s
    let eval = |x: f64| -> Result<(f64, f64, f64), Error> {
        let (mut c, mut d, mut e) = (0.0, 0.0, 0.0);
        for (j, v) in s.iter().enumerate() {
            if j % 65536 == 0 {
                poll(cancel)?;
            }
            let w = 2.0 * PI * j as f64 / m as f64;
            let (si, co) = (w * x).sin_cos();
            let g = weight(j);
            let (re, im) = (g * (v.0 * co - v.1 * si), g * (v.0 * si + v.1 * co));
            c += re;
            d -= w * im;
            e -= w * w * re;
        }
        Ok((c, d, e))
    };
    // a hill can lie between two multiples of 1/STEPS: its height is compared, not the largest value found
    let last = STEPS * (2 * n - 2);
    let highest = wide[..=last].iter().fold(f64::NEG_INFINITY, |m, v| m.max(*v));
    // the highest hills, falling; of equal ones the first first
    let mut hills: Vec<(f64, f64)> = Vec::with_capacity(HILLS_MAX + 1);
    for i in 0..=last {
        if i % 4096 == 0 {
            poll(cancel)?;
        }
        // the top is less than pi^2/(8 STEPS^2) of the energy above the nearest grid point (Bernstein: abs C'' <= pi^2 E)
        let low = wide[i] < highest - 1.25 / (STEPS * STEPS) as f64 * total;
        if low || (i > 0 && wide[i] < wide[i - 1]) || (i < last && wide[i] < wide[i + 1]) {
            continue;
        }
        let (t, v) = top_of_hill(&wide, i);
        let at = hills.partition_point(|h| h.1.total_cmp(&v).is_ge());
        if at < HILLS_MAX {
            hills.insert(at, ((i as f64 + t) / STEPS as f64, v));
            hills.truncate(HILLS_MAX);
        }
    }
    // the hills that are equal to the best up to the error of the interpolation, by the full sum
    let bar = hills.first().map_or(0.0, |h| h.1 - 1e-8 * total);
    let mut found: Option<(f64, f64)> = None;
    for &(start, _) in hills.iter().take_while(|h| h.1 >= bar) {
        let (x, c) = climb(&eval, start, n)?;
        if found.is_none_or(|f| c > f.1) {
            found = Some((x, c));
        }
    }
    let (x, c) = found.ok_or(Error::NonFinite)?;
    Ok(Center { position: 0.5 * x, asymmetry: ((total - c) / total).max(0.0) })
}

/// Largest value of the polynomial through the 13 grid points around `i`, at most one step away: (offset, value).
fn top_of_hill(wide: &[f64], i: usize) -> (f64, f64) {
    let n = wide.len();
    // barycentric weights of equally spaced points: (-1)^j binomial(12, j)
    const W: [f64; 13] = [1.0, -12.0, 66.0, -220.0, 495.0, -792.0, 924.0, -792.0, 495.0, -220.0, 66.0, -12.0, 1.0];
    let at = |t: f64| {
        let (mut p, mut q) = (0.0, 0.0);
        for (j, w) in W.iter().enumerate() {
            let y = wide[(i + n + j - 6) % n];
            let d = t - (j as f64 - 6.0);
            if d == 0.0 {
                return y;
            }
            p += w / d * y;
            q += w / d;
        }
        p / q
    };
    // golden section
    let g = 0.5 * (5.0_f64.sqrt() - 1.0);
    let (mut lo, mut hi) = (-1.0, 1.0);
    let (mut a, mut b) = (hi - g * (hi - lo), lo + g * (hi - lo));
    let (mut fa, mut fb) = (at(a), at(b));
    for _ in 0..36 {
        if fa >= fb {
            (hi, b, fb) = (b, a, fa);
            a = hi - g * (hi - lo);
            fa = at(a);
        } else {
            (lo, a, fa) = (a, b, fb);
            b = lo + g * (hi - lo);
            fb = at(b);
        }
    }
    if fa >= fb { (a, fa) } else { (b, fb) }
}

/// Newton's method for the top of the hill at `start`; `eval` gives C, C', C''. Returns the place and C there.
fn climb(eval: &dyn Fn(f64) -> Result<(f64, f64, f64), Error>, start: f64, n: usize) -> Result<(f64, f64), Error> {
    let mut x = start;
    let mut now = eval(x)?;
    for _ in 0..40 {
        if !(now.2 < 0.0) {
            break;
        }
        let mut step = (-now.1 / now.2).clamp(-0.5, 0.5);
        let mut moved = false;
        for _ in 0..30 {
            let next = x + step;
            let v = eval(next)?;
            // near the top C is flat to rounding: a small step is taken by the derivative alone
            if (next - start).abs() <= 0.5 && (v.0 >= now.0 || step.abs() < 1e-6) {
                x = next;
                now = v;
                moved = true;
                break;
            }
            step *= 0.5;
        }
        if !moved || step.abs() < 1e-13 * n as f64 {
            break;
        }
    }
    Ok((x, now.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_top_of_a_hill_between_grid_points() {
        // cos(3 s) at multiples of 1/8, with its top 0.37 steps beyond point 20 and across the end of the list
        for (at, i) in [(20.37, 20), (-0.37, 0)] {
            let wide: Vec<f64> = (0..64).map(|j| if j < 40 { f64::from(j) } else { f64::from(j) - 64.0 }).map(|j| (3.0 * (j - at) / 8.0).cos()).collect();
            let (t, v) = top_of_hill(&wide, i);
            assert!((v - 1.0).abs() < 1e-9 && (i as f64 + t - at).abs() < 1e-4, "{t} {v}");
        }
    }
}
