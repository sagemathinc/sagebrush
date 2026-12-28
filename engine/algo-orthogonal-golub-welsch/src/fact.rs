//! Kernel for matrices T = L L^T with known positive factors (SPEC.md, 3.1): nodes y >= 0 to high relative accuracy.

use crate::dd::Dw;
use crate::elem::{exponent, pow2};
use crate::lanes::{acc, all, BIG, C, L, V, W};
use crate::{ql, Error, Raw};

/// T has the diagonal r[j] + g[j] (g[0] = 0) and the squared off-diagonals g[j] r[j-1]. r[m-1] = 0 makes 0 an eigenvalue.
pub(crate) struct Fact {
    pub r: Vec<Dw>,
    pub g: Vec<Dw>,
}

struct Scaled {
    r: Vec<C>,
    g: Vec<C>,
    /// powers of two that keep the squared norms of the polynomials in [1/2, 2]
    t: Vec<f64>,
    /// 1 / squared norm after that
    om: Vec<f64>,
}

#[derive(Clone, Copy)]
struct Out {
    /// Rayleigh correction: y - d is the better value
    d: f64,
    /// how much of the last polynomial's value is left after cancellation, 0 to 1: small at an eigenvalue of T. (At an eigenvalue of
    /// T without its last row and column d is 0 as well, but nothing cancels.)
    rest: f64,
    /// number of eigenvalues of T without its last row and column below y
    below: u64,
    /// sum of squares of the orthonormal polynomials, times 2^(2e)
    s: Dw,
    e: i64,
}

/// Running normalisation shared with twist.rs: from the squared off-diagonals b[1..] (b[0] unused) the exponents k_j, with
/// b_1 ... b_j = 2^(2 k_j) / om_j and om_j in (1/2, 2].
pub(crate) fn norms(b: &[Dw]) -> (Vec<i64>, Vec<f64>) {
    let (mut k, mut om) = (vec![0i64; b.len()], vec![1.0f64; b.len()]);
    let mut h = Dw::from_f64(1.0);
    for j in 1..b.len() {
        h = h * b[j];
        let half = exponent(h.hi).div_euclid(2);
        h = h * pow2(-half) * pow2(-half); // h in [1, 4)
        k[j] = k[j - 1] + half;
        if h.hi >= 2.0 {
            h = h * 0.25;
            k[j] += 1;
        }
        om[j] = 1.0 / h.hi;
    }
    (k, om)
}

fn eval(f: &Scaled, y: &W, stop: &mut dyn FnMut() -> bool) -> Result<[Out; L], Error> {
    let m = f.r.len();
    let y = y.split();
    let (mut p, mut w, mut s) = (W::one(), W::zero(), W::one());
    let mut below = [0.0f64; L];
    let mut e = [0i64; L];
    for j in 0..m - 1 {
        if j % 16384 == 16383 && stop() {
            return Err(Error::Cancelled);
        }
        let t = f.t[j];
        let v = p.sub(w.split().mul_c(f.g[j]));
        let q = y.mul(v.split()).sub(p.split().mul_c(f.r[j])).times(t);
        let mut big = false;
        for l in 0..L {
            // Sturm: one for every place where the sign stays; a value 0 has the sign opposite to the one before it
            below[l] += if (q.h.0[l] * p.h.0[l] > 0.0) | (p.h.0[l] == 0.0) { 1.0 } else { 0.0 };
            big |= q.h.0[l].abs() > BIG;
        }
        w = v.times(t);
        p = q;
        if big {
            for l in 0..L {
                if p.h.0[l].abs() > BIG {
                    let k = exponent(p.h.0[l]);
                    let c = pow2(-k);
                    p.scale(l, c);
                    w.scale(l, c);
                    s.scale(l, c);
                    s.scale(l, c);
                    e[l] += k;
                }
            }
        }
        s = acc(s, p.h * p.h * all(f.om[j + 1]));
    }
    let gw = w.split().mul_c(f.g[m - 1]);
    let yv = y.mul(p.sub(gw).split());
    let rp = p.split().mul_c(f.r[m - 1]);
    let q = yv.sub(rp);
    let all_of_it = |l: usize| y.high(l) * (p.h.0[l].abs() + gw.h.0[l].abs()) + rp.h.0[l].abs();
    let V(d) = q.h * p.h * all(f.om[m - 1]);
    Ok(std::array::from_fn(|l| Out { d: d[l] / s.h.0[l], rest: q.h.0[l].abs() / all_of_it(l), below: below[l] as u64, s: s.get(l), e: e[l] }))
}

struct Node {
    y: Dw,
    lo: Dw,
    hi: Dw,
    step: f64,
    /// the last correction (0: none yet)
    last: f64,
    left: u32,
    out: Out,
    done: bool,
}

fn scaled(r: &[Dw], g: &[Dw], c: f64) -> Scaled {
    let m = r.len();
    let b: Vec<Dw> = (0..m).map(|j| if j == 0 { Dw::ZERO } else { g[j] * r[j - 1] * c * c }).collect();
    let (k, om) = norms(&b);
    Scaled {
        r: r.iter().map(|&x| C::new(x * c)).collect(),
        g: g.iter().map(|&x| C::new(x * c)).collect(),
        t: (0..m).map(|j| if j + 1 < m { pow2(k[j] - k[j + 1]) } else { 1.0 }).collect(),
        om,
    }
}

/// Nodes y (ascending) and sums for all eigenvalues of T. `fixed`: (index, value) of eigenvalues known exactly.
/// Every node returned was found with exactly its index many eigenvalues of the leading block below it.
pub(crate) fn solve(f: &Fact, fixed: &[(usize, Dw)], stop: &mut dyn FnMut() -> bool) -> Result<Vec<Raw>, Error> {
    let m = f.r.len();
    // T / 2^(2k), entries at most 1
    let top = (0..m).fold(0.0f64, |x, j| x.max(f.r[j].hi + f.g[j].hi)).max(fixed.iter().fold(0.0, |x, v| x.max(v.1.hi)));
    let up = (exponent(top) + 2).div_euclid(2) * 2;
    let c = pow2(-up);
    let sc = scaled(&f.r, &f.g, c);
    let mut start: Vec<f64> = (0..m).map(|j| (f.r[j] + f.g[j]).hi * c).collect();
    let mut off: Vec<f64> = (1..m).map(|j| (f.g[j] * f.r[j - 1]).hi.sqrt() * c).collect();
    ql::eigenvalues(&mut start, &mut off, 1.0e-18, ql::LIMIT, stop)?;
    let mut nodes: Vec<Node> = start
        .iter()
        .map(|&y| Node {
            // below the accuracy of the starting values: from 0, where the Rayleigh correction is a good start
            y: if y < 1.0e-14 { Dw::ZERO } else { Dw::from_f64(y) },
            lo: Dw::ZERO,
            hi: Dw::from_f64(4.0),
            step: 1.0e-15,
            last: 0.0,
            left: ROUNDS,
            out: Out { d: 0.0, rest: 0.0, below: 0, s: Dw::ZERO, e: 0 },
            done: false,
        })
        .collect();
    for &(i, v) in fixed {
        nodes[i].y = v * c;
        nodes[i].left = 0;
    }
    let gap = |i: usize| {
        let a = if i > 0 { start[i] - start[i - 1] } else { f64::INFINITY };
        a.min(if i + 1 < m { start[i + 1] - start[i] } else { f64::INFINITY }).min(1.0)
    };
    // L unfinished nodes at a time; a place that gets free is given to the next node
    let mut slot: [usize; L] = std::array::from_fn(|l| l.min(m - 1));
    let mut next = L;
    let mut open = m;
    while open > 0 {
        if stop() {
            return Err(Error::Cancelled);
        }
        let outs = eval(&sc, &W::from(|l| nodes[slot[l]].y), stop)?;
        for l in 0..L {
            let i = slot[l];
            if nodes[i].done || slot[..l].contains(&i) {
                continue;
            }
            if advance(&mut nodes[i], &outs[l], i, gap(i))? {
                nodes[i].done = true;
                open -= 1;
                if next < m {
                    slot[l] = next;
                    next += 1;
                }
            }
        }
    }
    let back = pow2(up);
    Ok(nodes.iter().map(|n| Raw { x: n.y * back, s: Dw::from_sum(n.out.s.hi, n.out.s.lo), e: -2 * n.out.e }).collect())
}

/// evaluations a node may take
const ROUNDS: u32 = 400;

/// Is the value after the correction d good enough? The corrections converge quadratically, d' = C d^2, with C seen in the last two;
/// C d^2 is about gap theta^2, theta the angle between the vector at hand and the eigenvector, and the sums are wrong by about theta.
pub(crate) fn settled(d: f64, last: f64, gap: f64, floor: f64) -> bool {
    let (d, last) = (d.abs(), last.abs());
    let q = d / last;
    let next = d * q * q; // = C d^2, with C = d / last^2
    // or rounding errors are all that is left: below the floor, or near it and no longer falling
    d <= floor || (last != 0.0 && ((next <= floor && next <= gap * 1.0e-37) || (d <= 1000.0 * floor && d > 0.5 * last)))
}

/// One step for one node; true when it is finished.
fn advance(n: &mut Node, o: &Out, i: usize, gap: f64) -> Result<bool, Error> {
    n.out = *o;
    if n.left == 0 {
        return Ok(true); // a prescribed node: only its sum was wanted
    }
    n.left -= 1;
    if n.left == 0 {
        return Err(Error::NoConvergence);
    }
    let new = if o.below == i as u64 {
        // between the right two eigenvalues of the leading block: the correction has the sign of y - (eigenvalue);
        // it is 0 at the right end of this interval, too, which `below` still counts as inside
        if o.d >= 0.0 {
            n.hi = n.y;
        } else {
            n.lo = n.y;
        }
        let new = n.y - o.d;
        // (outside the bracket by rounding errors only: the bracket has closed)
        let closed = !(new > n.lo && new < n.hi) && o.d.abs() <= n.y.hi * 1.0e-29;
        if o.rest < 1.0e-6 && (closed || settled(o.d, n.last, gap, n.y.hi * 1.0e-32)) {
            n.y = new;
            return Ok(true);
        }
        n.last = o.d;
        new // (at the right end of the interval, where d = 0, this isn't inside it, and the interval is halved)
    } else {
        n.step *= 8.0;
        n.last = 0.0;
        if o.below > i as u64 {
            n.hi = n.y;
            n.y - n.step
        } else {
            n.lo = n.y;
            n.y + n.step
        }
    };
    n.y = if new > n.lo && new < n.hi {
        new
    } else {
        n.last = 0.0;
        (n.lo + n.hi).mul_pow2(-1)
    };
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dw(x: f64) -> Dw {
        Dw::from_f64(x)
    }

    #[test]
    fn a_node_has_only_so_many_rounds() {
        let out = Out { d: 0.1, rest: 0.5, below: 0, s: dw(1.0), e: 0 };
        let mut n = Node { y: dw(1.0), lo: dw(0.0), hi: dw(4.0), step: 1e-15, last: 0.0, left: 3, out, done: false };
        assert_eq!(advance(&mut n, &out, 0, 1.0), Ok(false));
        assert_eq!(advance(&mut n, &out, 0, 1.0), Ok(false));
        assert_eq!(advance(&mut n, &out, 0, 1.0), Err(Error::NoConvergence));
        // a prescribed node stays where it is
        n.left = 0;
        n.y = dw(2.0);
        assert_eq!((advance(&mut n, &out, 0, 1.0), n.y), (Ok(true), dw(2.0)));
    }

    #[test]
    fn a_closed_bracket_ends_the_search() {
        // the correction, a rounding error, points out of a bracket that has no room left
        let y = dw(1.0);
        let mut out = Out { d: 5e-30, rest: 1e-29, below: 0, s: dw(1.0), e: 0 };
        let start = out;
        let new = || Node { y, lo: y, hi: y + 1e-31, step: 1e-15, last: 0.0, left: 9, out: start, done: false };
        assert_eq!(advance(&mut new(), &out, 0, 1.0), Ok(true));
        // a large one doesn't end it, nor one that comes without cancellation
        out.d = 1e-20;
        assert_eq!(advance(&mut new(), &out, 0, 1.0), Ok(false));
        out.d = 5e-30;
        out.rest = 0.5;
        assert_eq!(advance(&mut new(), &out, 0, 1.0), Ok(false));
    }

    #[test]
    fn when_a_correction_is_the_last() {
        // quadratic: the first correction is never the last, unless it is below the floor
        assert!(!settled(1e-15, 0.0, 1.0, 1e-32) && settled(1e-33, 0.0, 1.0, 1e-32));
        assert!(settled(1e-28, 1e-14, 1.0, 1e-32) && settled(-1e-28, 1e-14, 1.0, 1e-32));
        // slow convergence isn't mistaken for it; nor is a small next correction in a much smaller gap
        assert!(!settled(1e-16, 1e-15, 1.0, 1e-32) && !settled(1e-20, 1e-14, 1e-3, 1e-32) && settled(1e-20, 1e-14, 1e6, 1e-32));
        // rounding errors
        assert!(settled(2e-31, 2e-31, 1.0, 1e-32) && !settled(2e-31, 2e-30, 1e-9, 1e-32) && !settled(2e-28, 2e-28, 1.0, 1e-32));
    }

    #[test]
    fn a_start_anywhere_finds_the_right_node() {
        // T for Laguerre, N = 6: from every start in (0, 4), advance() leads to the node with the wanted index
        let f = |j: usize| (dw(j as f64 + 1.0), dw(j as f64));
        let t = Fact { r: (0..6).map(|j| f(j).0).collect(), g: (0..6).map(|j| f(j).1).collect() };
        let good = solve(&t, &[], &mut || false).unwrap();
        let sc = scaled(&t.r, &t.g, 1.0 / 16.0);
        let mut most = 0;
        for i in 0..6 {
            for k in 0..60 {
                let mut n = Node { y: dw(k as f64 / 15.0), lo: dw(0.0), hi: dw(4.0), step: 1e-15, last: 0.0, left: ROUNDS, out: eval(&sc, &W::one(), &mut || false).unwrap()[0], done: false };
                let mut rounds = 0;
                loop {
                    rounds += 1;
                    let o = eval(&sc, &W::from(|_| n.y), &mut || false).unwrap()[0];
                    if advance(&mut n, &o, i, 0.01).unwrap_or_else(|e| panic!("{e} node {i} from {k}/15: {:?} {:?} {:?} d {:e} rest {:e} below {}", n.lo, n.y, n.hi, o.d, o.rest, o.below)) {
                        break;
                    }
                }
                let e = (n.y * 16.0 - good[i].x) / good[i].x;
                assert!(e.hi.abs() < 1e-29 && rounds < 120, "node {i} from {k}/15: {:e} after {rounds}", e.hi);
                most = most.max(rounds);
            }
        }
        println!("at most {most} rounds");
    }
}
