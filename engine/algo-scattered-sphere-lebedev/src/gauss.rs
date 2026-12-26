//! Gauss-Legendre nodes and weights and the longitudes 2 pi j/m, in double-double arithmetic, rounded once.

use crate::dd::Dw;
use crate::{poll, Cancel, Error, Result, Rule};
use std::f64::consts::PI;

/// pi - (the double nearest to pi), rounded.
pub const PI_LO: f64 = 1.2246467991473532e-16;
const PI_DW: Dw = Dw::new(PI, PI_LO);

/// A node z >= 0, (1 - z^2)^(1/2) and the weight.
#[derive(Clone, Copy)]
pub struct Node {
    pub z: Dw,
    s: Dw,
    pub w: Dw,
}

/// Steps of a recurrence between two polls: about 10 ms in WebAssembly.
const PIECE: usize = 1 << 16;

/// (P_n(x), P_(n-1)(x)) by (k+1) P_(k+1) = (2k+1) x P_k - k P_(k-1).
fn legendre(n: usize, x: f64, cancel: Cancel) -> Result<(f64, f64)> {
    let (mut p, mut q) = (x, 1.0);
    for from in (2..=n).step_by(PIECE) {
        if from > 2 {
            poll(cancel)?;
        }
        for k in from..=n.min(from + PIECE - 1) {
            let t = x * p;
            (p, q) = (t + (t - q) * ((k - 1) as f64 / k as f64), p);
        }
    }
    Ok((p, q))
}

fn legendre_dw(n: usize, x: Dw, cancel: Cancel) -> Result<(Dw, Dw)> {
    let (mut p, mut q) = (x, Dw::from_f64(1.0));
    for from in (2..=n).step_by(PIECE) {
        if from > 2 {
            poll(cancel)?;
        }
        for k in from..=n.min(from + PIECE - 1) {
            let t = x.mul(p);
            let d = t.sub(q);
            (p, q) = (t.add(d.sub(d.div_f64(k as f64))), p);
        }
    }
    Ok((p, q))
}

fn try_vec<T>(n: usize) -> Result<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    Ok(v)
}

/// Node k (counted from the one nearest to 1) of the n-point rule, 0 <= k < n/2 rounded up, 1 <= n <= POLAR_MAX.
fn node(n: usize, k: usize, cancel: Cancel) -> Result<Node> {
    let nf = n as f64;
    let one = Dw::from_f64(1.0);
    let mut x = Dw::from_f64(0.0);
    if 2 * k + 1 < n {
        // start: formula (3) of Gautschi and Giordano (PROVENANCE.md) for Legendre's polynomials; then Newton in doubles
        let c = (PI * (4 * k + 3) as f64 / (4 * n + 2) as f64).cos();
        let mut y = c * (1.0 - 0.125 / ((nf + 0.5) * (nf + 1.5)));
        for _ in 0..8 {
            let (p, q) = legendre(n, y, cancel)?;
            let step = p * (1.0 - y) * (1.0 + y) / (nf * (q - y * p));
            y = (y - step).clamp(0.0, 1.0 - f64::EPSILON / 2.0);
            if step.abs() * nf * nf < 1e-9 {
                break;
            }
        }
        x = Dw::from_f64(y);
    }
    let mut node = Node { z: x, s: one, w: Dw::from_f64(2.0) };
    for _ in 0..4 {
        let (p, q) = legendre_dw(n, x, cancel)?;
        let s2 = one.sub(x).mul(one.add(x));
        let d = q.sub(x.mul(p)).mul_f64(nf).div(s2); // P_n'
        let step = p.div(d).neg();
        // P_n'' from Legendre's equation, for P_n' at the corrected node
        let d2 = x.mul(d).mul_f64(2.0).sub(p.mul_f64(nf * (nf + 1.0))).div(s2);
        let d = d.add(step.mul(d2));
        let z = x.add(step);
        let s2 = one.sub(z).mul(one.add(z));
        node = Node { z, s: s2.sqrt(), w: Dw::from_f64(2.0).div(s2.mul(d.sqr())) };
        if step.to_f64().abs() * nf * nf < 1e-11 {
            break;
        }
        x = z;
    }
    Ok(node)
}

/// The nodes z >= 0 of the n-point rule, descending.  1 <= n <= POLAR_MAX.
pub fn half_rule(n: usize, cancel: Cancel) -> Result<Vec<Node>> {
    let count = n / 2 + n % 2;
    let mut out = try_vec(count)?;
    for k in 0..count {
        poll(cancel)?;
        out.push(node(n, k, cancel)?);
    }
    Ok(out)
}

/// Node i of n in ascending order, and its sign.
pub fn ring(half: &[Node], n: usize, i: usize) -> (Node, f64) {
    if i < half.len() {
        // the middle node of an odd rule is 0, not -0
        (half[i], if n % 2 == 1 && i + 1 == half.len() { 1.0 } else { -1.0 })
    } else {
        (half[n - 1 - i], 1.0)
    }
}

/// 1/k! for k = 0, 1, ..., 29
fn inverse_factorials() -> [Dw; 30] {
    let mut c = [Dw::from_f64(1.0); 30];
    for k in 1..30 {
        c[k] = c[k - 1].div_f64(k as f64);
    }
    c
}

/// (cos, sin) of 2 pi j/m, 0 <= j < m, exact at the multiples of a quarter turn and symmetric in every octant.
fn unit(j: usize, m: usize, c: &[Dw; 30]) -> (Dw, Dw) {
    let k = 4 * j; // j <= m/2, m <= AZIMUTHAL_MAX
    let (quarter, r) = (k / m, k % m);
    let swap = 2 * r > m;
    let r = if swap { m - r } else { r };
    let (mut co, mut si) = if 2 * r == m {
        let h = Dw::from_f64(0.5).sqrt();
        (h, h)
    } else {
        let a = PI_DW.mul_f64(0.5 * r as f64).div_f64(m as f64);
        let q = a.sqr().neg();
        let (mut co, mut si) = (c[28], c[29]);
        for i in (0..14).rev() {
            co = co.mul(q).add(c[2 * i]);
            si = si.mul(q).add(c[2 * i + 1]);
        }
        (co, si.mul(a))
    };
    if swap {
        (co, si) = (si, co);
    }
    match quarter {
        0 => (co, si),
        1 => (si.neg(), co),
        2 => (co.neg(), si.neg()),
        _ => (si, co.neg()),
    }
}

pub fn product(polar: usize, azimuthal: usize, n: usize, cancel: Cancel) -> Result<Rule> {
    let m = azimuthal;
    let degree = (2 * polar - 1).min(m - 1) as u32;
    let mut rule = Rule::with_capacity(degree, n)?;
    let half = half_rule(polar, cancel)?;
    let c = inverse_factorials();
    // j = 0..m/2; the other half is its mirror image
    let mut turn: Vec<(Dw, Dw)> = try_vec(m / 2 + 1)?;
    for j in 0..=m / 2 {
        if j % 1024 == 0 {
            poll(cancel)?;
        }
        turn.push(unit(j, m, &c));
    }
    for i in 0..polar {
        let (node, sign) = ring(&half, polar, i);
        let z = sign * node.z.to_f64();
        let w = node.w.mul(PI_DW).mul_f64(2.0).div_f64(m as f64).to_f64();
        for j in 0..m {
            if j % 4096 == 0 {
                poll(cancel)?;
            }
            let (t, up) = if j <= m / 2 { (turn[j], 1.0) } else { (turn[m - j], -1.0) };
            let x = node.s.mul(t.0).to_f64();
            let y = up * node.s.mul(t.1).to_f64();
            rule.push([x + 0.0, y + 0.0, z], w); // + 0.0: no negative zeros
        }
    }
    Ok(rule)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::POLAR_MAX;

    /// Single nodes of rules too large to compute whole, up to the largest: (n, k, z, weight), from tests/nodes.py (integers of
    /// 320 bits, rounded once).
    #[test]
    fn nodes_of_large_rules() {
        for line in include_str!("../tests/nodes.txt").lines() {
            let t: Vec<&str> = line.split(' ').collect();
            let (n, k) = (t[0].parse().unwrap(), t[1].parse().unwrap());
            let got = node(n, k, &mut || false).unwrap();
            assert_eq!((got.z.to_f64(), got.w.to_f64()), (t[2].parse().unwrap(), t[3].parse().unwrap()), "{line}");
        }
    }

    /// A recurrence alone can last a second: it polls too.
    #[test]
    fn one_node_polls() {
        for stop_at in [1, 40, 200] {
            let mut polls = 0;
            let got = node(POLAR_MAX, 5, &mut || {
                polls += 1;
                polls == stop_at
            });
            assert_eq!((got.err(), polls), (Some(Error::Cancelled), stop_at));
        }
    }
}
