//! Kernel for any symmetric tridiagonal matrix (SPEC.md, 3.2): solution vectors from both ends, joined where they fit best.

use crate::dd::Dw;
use crate::elem::{exponent, pow2};
use crate::fact::{norms, settled};
use crate::lanes::{acc1, BIG, C, L, W};
use crate::{ql, Error, Raw};

/// One direction: the recurrence p_{j+1} = t_j ((x - a_j) p_j - c_j p_{j-1}).
struct Run {
    a: Vec<Dw>,
    c: Vec<Dw>,
    cs: Vec<C>,
    t: Vec<f64>,
    om: Vec<f64>,
}

impl Run {
    fn new(a: &[Dw], b: &[Dw]) -> Run {
        let n = a.len();
        let (k, om) = norms(b);
        let c: Vec<Dw> = (0..n).map(|j| if j == 0 { Dw::ZERO } else { b[j] * pow2(k[j - 1] - k[j]) }).collect();
        Run {
            a: a.to_vec(),
            cs: c.iter().map(|&x| C::new(x)).collect(),
            c,
            t: (0..n).map(|j| if j + 1 < n { pow2(k[j] - k[j + 1]) } else { 1.0 }).collect(),
            om,
        }
    }
}

/// p_j = v[j] 2^(e[j]) for each of the L values of x
struct Store {
    v: Vec<W>,
    e: Vec<[i64; L]>,
}

fn run(f: &Run, x: &W, out: &mut Store, stop: &mut dyn FnMut() -> bool) -> Result<(), Error> {
    let n = f.a.len();
    let (mut p, mut o) = (W::one(), W::zero());
    let mut e = [0i64; L];
    out.v[0] = p;
    out.e[0] = e;
    for j in 0..n - 1 {
        if j % 16384 == 16383 && stop() {
            return Err(Error::Cancelled);
        }
        let a = f.a[j];
        let q = x.sub(W::from(|_| a)).split().mul(p.split()).sub(o.split().mul_c(f.cs[j]));
        o = p;
        p = q.times(f.t[j]);
        // (No scaling up: the place k of `join` has |p_k| >= 1 in both directions, p_0 = 1 being a smaller component. A vector that
        // falls below 1e-300 has its k before that, or belongs to nodes too close to tell apart.)
        let mut big = false;
        for l in 0..L {
            big |= p.h.0[l].abs() > BIG;
        }
        if big {
            for l in 0..L {
                if p.h.0[l].abs() > BIG {
                    let k = exponent(p.h.0[l]);
                    let c = pow2(-k);
                    p.scale(l, c);
                    o.scale(l, c);
                    e[l] += k;
                }
            }
        }
        out.v[j + 1] = p;
        out.e[j + 1] = e;
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct Out {
    d: f64,
    /// some eigenvalue lies within this distance of x (first order in the rounding errors)
    rad: f64,
    /// size of the terms in the residual
    size: f64,
    s: Dw,
    e: i64,
}

/// sum over j <= k of p_j^2 om_j
fn part(f: &Run, st: &Store, l: usize, k: usize) -> Dw {
    let ek = st.e[k][l];
    let mut s = (0.0, 0.0);
    let (mut e, mut c) = (ek, 1.0);
    for j in 0..=k {
        if st.e[j][l] != e {
            e = st.e[j][l];
            c = pow2(e - ek);
        }
        let z = st.v[j].h.0[l] * c;
        s = acc1(s, z * z * f.om[j]);
    }
    Dw::from_sum(s.0, s.1)
}

fn join(fw: &Run, bw: &Run, u: &Store, v: &Store, x: Dw, l: usize) -> Out {
    let n = fw.a.len();
    // the place where |u_k v_k| is largest: there the residual is smallest
    let (mut k, mut best, mut be) = (0, -1.0, 0i64);
    for j in 0..n {
        let i = n - 1 - j;
        let q = (u.v[j].h.0[l] * v.v[i].h.0[l]).abs();
        let e = u.e[j][l] + v.e[i][l];
        let better = if e == be { q > best } else { best < 0.0 || q * pow2(e - be) > best };
        if better && q > 0.0 {
            (k, best, be) = (j, q, e);
        }
    }
    let i = n - 1 - k;
    let side = |f: &Run, st: &Store, j: usize| {
        if j == 0 {
            Dw::ZERO
        } else {
            f.c[j] * st.v[j - 1].get(l) * pow2(st.e[j - 1][l] - st.e[j][l]) / st.v[j].get(l)
        }
    };
    let (g, h) = (side(fw, u, k), side(bw, v, i));
    let gamma = x - fw.a[k] - g - h;
    // the backward sum, brought to the scale of the forward one; the k-th term is in both
    let (tu, tv) = (u.v[k].get(l).sqr() * fw.om[k], v.v[i].get(l).sqr() * bw.om[i]);
    let s = part(fw, u, l, k) + part(bw, v, l, i) * (tu / tv) - tu;
    let z = (s / tu).hi;
    let d = gamma.hi / z;
    // (as d sqrt z, not gamma / sqrt z: a sum that overflowed gives NaN here, which no comparison in `solve` lets through)
    Out { d, rad: d.abs() * z.sqrt(), size: x.hi.abs().max(fw.a[k].hi.abs()).max(g.hi.abs()).max(h.hi.abs()), s, e: u.e[k][l] }
}

/// number of eigenvalues below x, by the signs of the pivots (a pivot 0 counts as positive, the next is minus infinity)
fn count(a: &[Dw], b: &[Dw], x: Dw) -> usize {
    let mut c = 0;
    let mut q = Dw::from_f64(1.0);
    for j in 0..a.len() {
        q = if j == 0 { a[0] - x } else { a[j] - x - b[j] / q };
        c += usize::from(q.hi < 0.0);
    }
    c
}

/// evaluations a node may take before bisection, and again after it
const ROUNDS: u32 = 12;

/// halvings of one bracket: from 8 `big` <= 2^203 to 4e-31 `unit`, unit >= 2^-399 (as b >= 1e-240), takes at most 703
const STEPS: u32 = 800;

/// Was the last correction d small enough for the distance to the next node? The sums belong to the place before it: they are wrong by about
/// d / distance, and a small weight beside a large one by more.
fn fine(d: f64, near: f64, floor: f64) -> bool {
    d.abs() <= (1.0e-24 * near).max(1000.0 * floor)
}

/// The error for the pair i-1, i, if its vectors can't be computed although the places are known: only a pair that is close is called so.
fn refusal(i: usize, gap: f64, size: f64) -> Error {
    if gap <= 1.0e-27 * size {
        Error::Coincide(i)
    } else {
        Error::NoConvergence
    }
}

/// All eigenvalues (with `half`: only those from index n/2 on, of a matrix with zero diagonal) with their sums.
/// b[0] is not used. `unit`: the largest of |a_j| and sqrt b_j, but for the entries changed for a prescribed node (at most 1);
/// `big`: the largest of all, the prescribed nodes included.
pub(crate) fn solve(a: &[Dw], b: &[Dw], fixed: &[(usize, Dw)], half: bool, unit: f64, big: f64, stop: &mut dyn FnMut() -> bool) -> Result<Vec<Raw>, Error> {
    let n = a.len();
    let fw = Run::new(a, b);
    let ra: Vec<Dw> = a.iter().rev().copied().collect();
    let rb: Vec<Dw> = (0..n).map(|j| if j == 0 { Dw::ZERO } else { b[n - j] }).collect();
    let bw = Run::new(&ra, &rb);
    let mut start: Vec<f64> = a.iter().map(|x| x.hi).collect();
    let mut off: Vec<f64> = b.iter().skip(1).map(|x| x.hi.sqrt()).collect();
    ql::eigenvalues(&mut start, &mut off, 1.0e-18 * unit, ql::LIMIT, stop)?;
    let first = if half { n / 2 } else { 0 };
    let floor = |x: Dw| 1.0e-32 * unit.max(x.hi.abs());
    let store = || Store { v: vec![W::zero(); n], e: vec![[0; L]; n] };
    let (mut u, mut v) = (store(), store());
    let mut x: Vec<Dw> = start.iter().map(|&x| Dw::from_f64(x)).collect();
    let mut out = vec![Out { d: 0.0, rad: 0.0, size: 0.0, s: Dw::ZERO, e: 0 }; n];
    let mut left = vec![ROUNDS; n];
    let mut last = vec![0.0; n];
    // has it converged? Has it been bisected (or is it known)?
    let (mut good, mut bisected) = (vec![false; n], vec![false; n]);
    let middle = [(first, Dw::ZERO)];
    for &(i, c) in middle.iter().filter(|_| half && n % 2 == 1).chain(fixed) {
        (x[i], start[i], left[i], good[i], bisected[i]) = (c, c.hi, 0, true, true);
    }
    // brackets for the bisection, shared by all nodes
    let (mut lo, mut hi) = (vec![Dw::from_f64(-4.0 * big); n], vec![Dw::from_f64(4.0 * big); n]);
    let mut place = x.clone();
    let mut todo: Vec<usize> = (first..n).rev().collect();
    loop {
        // refine what is on the list, L at a time
        let mut slot = [usize::MAX; L];
        loop {
            for s in slot.iter_mut() {
                if *s == usize::MAX {
                    *s = todo.pop().unwrap_or(usize::MAX);
                }
            }
            let Some(&some) = slot.iter().find(|&&i| i != usize::MAX) else { break };
            if stop() {
                return Err(Error::Cancelled);
            }
            let xs = W::from(|l| x[if slot[l] == usize::MAX { some } else { slot[l] }]);
            run(&fw, &xs, &mut u, stop)?;
            run(&bw, &xs, &mut v, stop)?;
            for l in 0..L {
                let i = slot[l];
                if i == usize::MAX {
                    continue;
                }
                let o = join(&fw, &bw, &u, &v, x[i], l);
                out[i] = o;
                if left[i] == 0 {
                    slot[l] = usize::MAX;
                    continue;
                }
                left[i] -= 1;
                x[i] = x[i] - o.d;
                let below = if i > 0 { start[i] - start[i - 1] } else { f64::INFINITY };
                let above = if i + 1 < n { start[i + 1] - start[i] } else { f64::INFINITY };
                let near = below.min(above);
                good[i] = settled(o.d, last[i], near, floor(x[i])) && fine(o.d, near, floor(x[i]));
                if good[i] || left[i] == 0 {
                    slot[l] = usize::MAX;
                }
                last[i] = o.d;
            }
        }
        // n disjoint intervals with an eigenvalue in each: every eigenvalue was found, in order
        let rad = |i: usize| out[i].rad + 1.0e-29 * unit.max(out[i].size);
        let gap = |i: usize| if i > first { x[i] - x[i - 1] } else if half && n % 2 == 0 { x[i].mul_pow2(1) } else { Dw::from_f64(f64::INFINITY) };
        let apart = |i: usize| gap(i).hi > rad(i) + if i > first { rad(i - 1) } else { rad(i) };
        let bad = |i: usize| !(good[i] && apart(i));
        let list: Vec<usize> = (first..n).filter(|&i| bad(i)).collect();
        if list.is_empty() {
            break;
        }
        // two starting values can lead to the same eigenvalue: bisection for both neighbours, once for each node
        let mut near: Vec<usize> = list.iter().flat_map(|&i| [i.max(first + 1) - 1, i]).filter(|&i| !bisected[i]).collect();
        near.dedup();
        if near.is_empty() {
            // all known by bisection now: the closest pair at one of these places
            let gap = |i: usize| if i > first { (place[i] - place[i - 1]).hi } else { 2.0 * place[i].hi };
            let from = if half && n % 2 == 0 { first } else { first + 1 };
            let pair = list.iter().flat_map(|&i| [i, i + 1]).filter(|&i| i >= from && i < n && bisected[i] && (i == first || bisected[i - 1]));
            let Some(i) = pair.min_by(|&i, &j| gap(i).total_cmp(&gap(j))) else { return Err(Error::NoConvergence) };
            return Err(refusal(i, gap(i), unit.max(place[i].hi.abs())));
        }
        for i in near {
            bisected[i] = true;
            let mut steps = STEPS;
            loop {
                let mid = (lo[i] + hi[i]).mul_pow2(-1);
                if (hi[i] - lo[i]).hi <= 4.0e-31 * unit.max(mid.hi.abs()) {
                    x[i] = mid;
                    break;
                }
                if steps == 0 {
                    return Err(Error::NoConvergence);
                }
                steps -= 1;
                if stop() {
                    return Err(Error::Cancelled);
                }
                // c eigenvalues lie below mid: that is news for all nodes whose bracket has mid inside
                let c = count(a, b, mid);
                for h in hi[..c].iter_mut().rev().take_while(|h| (mid - **h).hi < 0.0) {
                    *h = mid;
                }
                for l in lo[c..].iter_mut().take_while(|l| (mid - **l).hi > 0.0) {
                    *l = mid;
                }
            }
            place[i] = x[i];
            start[i] = x[i].hi;
            left[i] = ROUNDS;
            last[i] = 0.0;
            todo.push(i);
        }
    }
    Ok((first..n).map(|i| Raw { x: x[i], s: out[i].s, e: -2 * out[i].e }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counting() {
        // zeros of the Hermite polynomial of degree 4: x^2 = (3 -+ sqrt 6) / 2; the first pivot at 0 is 0
        let dw = Dw::from_f64;
        let (a, b) = ([Dw::ZERO; 4], [Dw::ZERO, dw(0.5), dw(1.0), dw(1.5)]);
        for (x, n) in [(-2.0, 0), (-1.6, 1), (-0.6, 1), (-0.5, 2), (0.0, 2), (0.5, 2), (0.6, 3), (1.6, 3), (1.7, 4)] {
            assert_eq!(count(&a, &b, dw(x)), n, "{x}");
        }
    }

    #[test]
    fn only_close_pairs_coincide() {
        assert_eq!((refusal(3, 1e-28, 1.0), refusal(3, 1e-26, 1.0), refusal(3, 1e-26, 100.0)), (Error::Coincide(3), Error::NoConvergence, Error::Coincide(3)));
    }

    #[test]
    fn a_correction_beside_a_close_node() {
        assert!(fine(1e-25, 1.0, 1e-32) && fine(-1e-25, 1.0, 1e-32) && !fine(1e-23, 1.0, 1e-32) && !fine(1e-25, 1e-3, 1e-32) && fine(1e-30, 1e-20, 1e-32));
    }
}
