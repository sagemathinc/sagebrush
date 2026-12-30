//! The proved part of the output: SPEC.md §2, T1 to T3.
use crate::dd::{cexp, frexp, ldexp, pow2, Ext, Poly, Val};
use crate::refine::moderate;
use crate::types::{poll, C64, Cancel, Error};

#[derive(Clone)]
pub(crate) struct Discs {
    pub radius: Vec<f64>,
    /// component numbers, by first appearance
    pub cluster: Vec<usize>,
    pub size: Vec<usize>,
    pub beta: f64,
    /// p at the values themselves (None for proved roots)
    pub val: Vec<Option<Val>>,
    /// the nodes r_i of T1: the values, except that coinciding ones are moved apart (read by a test)
    #[allow(dead_code)]
    pub node: Vec<C64>,
}

/// |a - b|, correct to 4u, without overflow: m 2^e
fn dist(a: C64, b: C64) -> Ext {
    if a.abs1() < 1e300 && b.abs1() < 1e300 {
        let d = a - b;
        let e = cexp(d);
        Ext::new(C64::new(ldexp(d.re, -e), ldexp(d.im, -e)).abs(), e)
    } else {
        let d = a.scale(0.5) - b.scale(0.5);
        Ext::new(d.scale(0.5).abs(), 2)
    }
}

/// prod over j != i of |v[i] - v[j]|
fn product(v: &[C64], i: usize, md: bool) -> Ext {
    let w = v[i];
    if !md {
        let mut p = Ext::new(1.0, 0);
        for (j, &q) in v.iter().enumerate() {
            if j != i {
                p = p.mul(dist(w, q));
            }
        }
        return p;
    }
    // squares of the distances are in [1e-150, 1e121] (smaller ones, which may have lost digits, are left to `dist`), the
    // running product in [1e-150, 1e150] before each step
    let (mut m, mut e) = (1.0f64, 0i64);
    for part in [&v[..i], &v[i + 1..]] {
        for q in part {
            let (dr, di) = (w.re - q.re, w.im - q.im);
            let q2 = dr * dr + di * di;
            if q2 < 1e-150 {
                let d = dist(w, *q);
                m *= d.m * d.m;
                e += 2 * d.e;
            } else {
                m *= q2;
            }
            if !(1e-150..=1e150).contains(&m) {
                let (f, k) = frexp(m);
                m = f;
                e += k;
            }
        }
    }
    Ext::new(m, e).sqrt()
}

/// Rounded up: at least the true value.
fn up(x: Ext) -> f64 {
    let v = x.to_f64();
    if x.m == 0.0 {
        0.0
    } else {
        v * (1.0 + 4.0 * f64::EPSILON) + pow2(-1074)
    }
}

/// `z`: approximations to the roots of p (ends nonzero); `exact[i]`: z[i] is a proved root, listed with its multiplicity.
pub(crate) fn discs(p: &Poly, z: &[C64], exact: &[bool], cancel: Cancel) -> Result<Discs, Error> {
    let n = z.len();
    let g = p.gamma();
    // relative errors of the products, quotients and S are below this
    let infl = 1.0 + (16.0 * n as f64 + 200.0) * pow2(-53);
    let lead = {
        let c = p.orig[p.deg()];
        let e = cexp(c);
        Ext::new(C64::new(ldexp(c.re, -e), ldexp(c.im, -e)).abs(), e)
    };
    // distinct nodes: coincident values that are not proved multiple are moved apart
    let mut node = z.to_vec();
    let mut ord: Vec<usize> = (0..n).filter(|&i| !exact[i]).collect();
    ord.sort_by(|&a, &b| z[a].re.total_cmp(&z[b].re).then(z[a].im.total_cmp(&z[b].im)).then(a.cmp(&b)));
    let mut k = 0;
    while k < ord.len() {
        let c = z[ord[k]];
        let mut e = k + 1;
        while e < ord.len() && z[ord[e]] == c {
            e += 1;
        }
        let m = e - k;
        if m >= 2 {
            poll(cancel)?;
            let v = p.eval(c);
            let mut q = Ext::new(v.abs_p() + g * v.s, v.e);
            for (j, &o) in z.iter().enumerate() {
                if o != c || exact[j] {
                    q = q.div(dist(c, o));
                }
            }
            q = q.div(lead);
            // the m-th root of the size of the local polynomial at c
            let lg = (q.m.max(1e-300).ln() + q.e as f64 * core::f64::consts::LN_2) / m as f64;
            let del = lg.exp().max(8.0 * f64::EPSILON * c.abs()).max(pow2(-1070)).min(1e300);
            for (t, &i) in ord[k..e].iter().enumerate() {
                let a = core::f64::consts::TAU * (t as f64 + 0.25) / m as f64;
                node[i] = c + C64::new(del * a.cos(), del * a.sin());
            }
        }
        k = e;
    }
    let md = moderate(&node);
    let count = ord.len() as f64;
    let mut radius = vec![0.0f64; n];
    let mut w = vec![Ext::new(0.0, 0); n];
    let (mut theta, mut grow) = (0.0f64, 1.0f64);
    let mut moved = vec![0.0f64; n];
    let mut val = vec![None; n];
    for i in 0..n {
        if exact[i] {
            continue;
        }
        poll(cancel)?;
        let v = p.eval(node[i]);
        val[i] = Some(if node[i] == z[i] { v } else { p.eval(z[i]) });
        let num = Ext::new((v.abs_p() + g * v.s) * infl, v.e);
        let den = product(&node, i, md).mul(lead);
        if den.m == 0.0 {
            radius[i] = f64::INFINITY;
            theta = f64::INFINITY;
            continue;
        }
        w[i] = num.div(den);
        w[i].m *= infl;
        let a = dist(node[i], C64::ZERO);
        if a.m == 0.0 {
            theta = f64::INFINITY;
        } else {
            theta += up(w[i].div(a));
            if node[i] != z[i] {
                let mv = dist(node[i], z[i]);
                moved[i] = up(mv);
                grow *= 1.0 + n as f64 * up(mv.div(a));
            }
        }
        radius[i] = up(Ext::new(w[i].m * count, w[i].e)) + moved[i];
        radius[i] *= 1.0 + f64::EPSILON;
    }
    let (mut cluster, mut size) = components(z, &radius, cancel)?;
    // T2: isolated discs lose the factor `count`
    let mut single = vec![false; n];
    for i in 0..n {
        single[i] = size[cluster[i]] == 1 && radius[i].is_finite();
    }
    if count > 1.0 && single.iter().any(|&x| x) && radius.iter().all(|r| r.is_finite()) {
        let mut groups: Vec<Vec<usize>> = vec![Vec::new(); size.len()];
        for i in 0..n {
            if !single[i] {
                groups[cluster[i]].push(i);
            }
        }
        groups.retain(|g| !g.is_empty());
        let rs: Vec<f64> = (0..n).map(|i| if single[i] { radius[i] } else { 0.0 }).collect();
        let mut better = Vec::new();
        for i in 0..n {
            if !single[i] || exact[i] {
                continue;
            }
            poll(cancel)?;
            // t = sum of radius_j / |z_i - z_j|: the product of 1/(1 - t_j) is at most 1/(1 - t)
            let mut t = [0.0f64; 4];
            if !md {
                for j in (0..n).filter(|&j| j != i && rs[j] > 0.0) {
                    let (f, k) = frexp(rs[j]);
                    t[0] += up(Ext::new(f, k).div(dist(z[i], z[j])));
                }
            }
            for part in [0..i, i + 1..n].into_iter().filter(|_| md) {
                let (zs, r) = (&z[part.clone()], &rs[part]);
                let (cz, cr) = (zs.chunks_exact(4), r.chunks_exact(4));
                for (a, b) in cz.remainder().iter().zip(cr.remainder()) {
                    if *b > 0.0 {
                        t[0] += b / (z[i] - *a).abs();
                    }
                }
                for (a, b) in cz.zip(cr) {
                    for k in 0..4 {
                        let (dr, di) = (z[i].re - a[k].re, z[i].im - a[k].im);
                        let m = dr * dr + di * di;
                        if m >= 1e-290 {
                            t[k] += b[k] / m.sqrt();
                        } else if b[k] > 0.0 {
                            // (the square has lost digits)
                            let (f, e) = frexp(b[k]);
                            t[k] += up(Ext::new(f, e).div(dist(z[i], a[k])));
                        }
                    }
                }
            }
            let mut t = t.iter().sum::<f64>();
            for g in &groups {
                // (z_i = r_i: a value that was moved apart is never alone. The other nodes may differ from z_k.)
                let far = |k: usize| dist(z[i], node[k]).to_f64();
                let low = g.iter().map(|&k| dist(z[i], z[k]).to_f64() * (1.0 - 1e-15) - radius[k]).fold(f64::INFINITY, f64::min);
                for &k in g {
                    if !exact[k] {
                        // (0 distances or overflow: no improvement)
                        let q = 1.0 - low / far(k);
                        t += if q.is_finite() { q.max(0.0) } else { 1.0 };
                    }
                }
            }
            t = t * infl + 1e-15 * n as f64;
            if t < 0.5 {
                let r = up(Ext::new(w[i].m / (1.0 - t), w[i].e)) * infl;
                if r < radius[i] {
                    better.push((i, r));
                }
            }
        }
        for (i, r) in better {
            radius[i] = r;
        }
        (cluster, size) = components(z, &radius, cancel)?;
    }
    let theta = (theta + (grow - 1.0) * infl) * infl;
    let nt = n as f64 * theta;
    let beta = if nt < 1.0 { theta / (1.0 - nt) * infl } else { f64::INFINITY };
    Ok(Discs { radius, cluster, size, beta, val, node })
}

/// Connected components of the union of the discs (touching counts, with a margin for rounding).
pub(crate) fn components(z: &[C64], r: &[f64], cancel: Cancel) -> Result<(Vec<usize>, Vec<usize>), Error> {
    let n = z.len();
    let mut parent: Vec<usize> = (0..n).collect();
    fn find(p: &mut [usize], mut i: usize) -> usize {
        while p[i] != i {
            p[i] = p[p[i]];
            i = p[i];
        }
        i
    }
    let pad = |i: usize| r[i] * (1.0 + 1e-14) + 1e-15 * z[i].re.abs();
    let mut o: Vec<usize> = (0..n).collect();
    let left: Vec<f64> = (0..n).map(|i| if r[i].is_finite() { z[i].re - pad(i) } else { f64::NEG_INFINITY }).collect();
    o.sort_by(|&a, &b| left[a].total_cmp(&left[b]));
    for (k, &i) in o.iter().enumerate() {
        poll(cancel)?;
        let right = z[i].re + pad(i);
        for &j in &o[k + 1..] {
            if left[j] > right {
                break;
            }
            let (a, b) = (find(&mut parent, i), find(&mut parent, j));
            if a == b {
                continue;
            }
            let d = dist(z[i], z[j]).to_f64();
            if !(d * (1.0 - 1e-14) > r[i] + r[j]) || (d == f64::INFINITY && r[i] + r[j] > 1e300) {
                parent[b] = a;
            }
        }
    }
    let mut id = vec![usize::MAX; n];
    let mut out = vec![0usize; n];
    let mut size = Vec::new();
    for i in 0..n {
        let a = find(&mut parent, i);
        if id[a] == usize::MAX {
            id[a] = size.len();
            size.push(0);
        }
        out[i] = id[a];
        size[id[a]] += 1;
    }
    Ok((out, size))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// T1, T2 and T3 for given values, against the formulas of SPEC.md §2 in 80 digits (`tools/refs_fixed.py`).
    #[test]
    fn fixed_discs() {
        let r = |v: &[f64]| v.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>();
        let near = |a: f64, b: f64| assert!((a / b - 1.0).abs() < 1e-11, "{a:e}, right value {b:e}");
        // (x-1)(x-2)(x-4): a component of two next to a single disc; three single ones; then 2x^2 + 2
        let p = r(&[-8.0, 14.0, -7.0, 1.0]);
        let i = |re: f64, im: f64| C64::new(re, im);
        let cases = [
            (&p, r(&[1.25, 1.9, 4.01]), vec![0.8622491638795988, 0.413415967918338, 0.03116680403873826], vec![2, 1], 3.5955825041763445),
            (&p, r(&[1.01, 2.02, 4.03]), vec![0.010656164538929888, 0.02149113374790827, 0.03164358777767674], vec![1; 3], 0.02938146540200973),
            (&r(&[2.0, 0.0, 2.0]), vec![i(0.1, 1.02), i(0.0, -1.01)], vec![0.10247649660352813, 0.010986589891570713], vec![1; 2], 0.13906961713486013),
        ];
        for (p, z, radius, size, beta) in cases {
            let d = discs(&Poly::new(p), &z, &vec![false; z.len()], None).unwrap();
            assert_eq!(d.size, size);
            near(d.beta, beta);
            d.radius.iter().zip(&radius).for_each(|(a, b)| near(*a, *b));
        }
        // two values that coincide are moved apart: 2|w| at the node and the way there
        let c = 1.5;
        let d = discs(&Poly::new(&r(&[2.0, -3.0, 1.0])), &r(&[c, c]), &[false; 2], None).unwrap();
        let (a, b) = (d.node[0], d.node[1]);
        let w = |a: C64| ((a - C64::ONE) * (a - C64::new(2.0, 0.0))).abs() / (d.node[0] - d.node[1]).abs();
        near(d.radius[0], 2.0 * w(a) + (a - C64::new(c, 0.0)).abs());
        near(d.radius[1], 2.0 * w(b) + (b - C64::new(c, 0.0)).abs());
    }
    #[test]
    fn fixed_overlaps_and_distances() {
        let z = [C64::ZERO, C64::new(3.0, 4.0), C64::new(20.0, 0.0)];
        // distance 5 against 2 + 3.01, 2 + 2.99
        assert_eq!(components(&z, &[2.0, 3.01, 1.0], None).unwrap(), (vec![0, 0, 1], vec![2, 1]));
        assert_eq!(components(&z, &[2.0, 2.99, 1.0], None).unwrap(), (vec![0, 1, 2], vec![1, 1, 1]));
        // a chain: 0 - 1 - 2
        assert_eq!(components(&z, &[2.0, 4.0, 13.5], None).unwrap(), (vec![0; 3], vec![3]));
        // distances whose squares are below 1e-150, by either way: 4.4897e-9 2^-420
        let v = [C64::new(1e-60, 0.0), C64::new(1e-60 * (1.0 + pow2(-50)), 0.0), C64::new(3e-60, 0.0)];
        for md in [true, false] {
            let d = product(&v, 0, md);
            assert!((ldexp(d.m, d.e + 420) / 4.489733029880534e-09 - 1.0).abs() < 1e-14, "{d:?}");
        }
    }
    /// `discs` on values that are far from the roots (known to 1e-12): every component has its number of roots, whether the
    /// values are isolated, next to a cluster, or coincide. T1 to T3 say so for any values.
    #[test]
    fn bad_values_have_true_discs() {
        let mut s = 5u64;
        let mut u = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s >> 11) as f64 / 4503599627370496.0 - 1.0
        };
        let (mut alone, mut same) = (0, 0);
        for t in 0..60000 {
            let n = 2 + t % 6;
            // roots in small groups
            let mut r: Vec<C64> = Vec::new();
            let mut c = C64::ZERO;
            for k in 0..n {
                if k == 0 || u() > -0.2 {
                    c = C64::new(2.0 * u(), 2.0 * u());
                }
                let w = 10f64.powf(-1.5 + 1.5 * u());
                r.push(c + C64::new(w * u(), w * u()));
            }
            let mut a = vec![C64::ONE];
            for &z in &r {
                a.insert(0, C64::ZERO);
                for k in 0..a.len() - 1 {
                    a[k] = a[k] - z * a[k + 1];
                }
            }
            // the roots of the rounded coefficients: within 1e-12 of r, or another polynomial (first order, 100 u S/|p'|)
            let moved = |i: usize| {
                let s = a.iter().rev().fold(0.0, |s, c| s * r[i].abs() + c.abs());
                let d: f64 = (0..n).filter(|&j| j != i).map(|j| (r[i] - r[j]).abs()).product();
                1e-14 * s / d
            };
            if a[0].abs() < 1e-3 || (0..n).any(|i| moved(i) > 1e-12) {
                continue;
            }
            let e = 10f64.powf(-2.5 + 1.5 * u());
            let mut z: Vec<C64> = r.iter().map(|&r| r + C64::new(e * u(), e * u())).collect();
            for k in 1..n {
                if t % 3 == 0 && u() > 0.0 {
                    z[k] = z[k - 1];
                    same += 1;
                }
            }
            let d = discs(&Poly::new(&a), &z, &vec![false; n], None).unwrap();
            let mut held = vec![0; d.size.len()];
            for q in &r {
                let k = (0..n).find(|&k| (*q - z[k]).abs() <= d.radius[k] * (1.0 + 1e-9) + 1e-11);
                held[d.cluster[k.unwrap_or_else(|| panic!("{t}: {q:?} is in no disc\n{r:?}\n{z:?}\n{:?}", d.radius))]] += 1;
            }
            assert_eq!(held, d.size, "{t}: {r:?}\n{z:?}\n{:?}", d.radius);
            alone += d.size.iter().filter(|&&m| m == 1).count();
        }
        assert!(alone > 5000 && same > 5000, "{alone} {same}");
    }
    /// T2 next to two coinciding values: their nodes are moved apart, and t_j is taken with the distance to the node
    /// (SPEC.md §2, T2). The isolated value is placed where the nodes are farther from it, on the whole, than the
    /// coinciding values are, so that the distance to the value would give a smaller radius than T2 allows. The radius is
    /// compared with T2's bound, recomputed here from the nodes and rounded down.
    #[test]
    fn t2_uses_the_distance_to_the_node() {
        for (h, d) in [(0.025, 1.0), (0.02, 0.7), (0.01, 0.3)] {
            // p = (x - a)(x - 1/2)^2 with a just off the value r; the two values c = 1/2 + h coincide
            let c = C64::new(0.5 + h, 0.0);
            let r = c + C64::new(-d * 0.5f64.sqrt(), d * 0.5f64.sqrt());
            let a = r - C64::new(1e-3 * d, 0.0);
            let mut low = vec![C64::ONE];
            for q in [a, C64::new(0.5, 0.0), C64::new(0.5, 0.0)] {
                low.insert(0, C64::ZERO);
                for k in 0..low.len() - 1 {
                    low[k] = low[k] - q * low[k + 1];
                }
            }
            let p = Poly::new(&low);
            let z = [r, c, c];
            let ds = discs(&p, &z, &[false; 3], None).unwrap();
            assert!(ds.size[ds.cluster[0]] == 1 && ds.cluster[1] == ds.cluster[2], "{:?}", ds.radius);
            assert!(ds.node[1] != c && ds.node[2] != c && ds.node[0] == r);
            // |w_0| from below: |p(r)| / (|a_n| prod |r - node_j|) (p(r) in binary64 is good to 1e-11 here)
            let pr = low.iter().rev().fold(C64::ZERO, |s, &q| s * r + q).abs();
            let w = pr * (1.0 - 1e-9) / ((r - ds.node[1]).abs() * (r - ds.node[2]).abs() * (1.0 + 1e-12));
            let lowest = (r - c).abs() * (1.0 + 1e-15) - ds.radius[1].max(ds.radius[2]);
            let t = |far: &dyn Fn(usize) -> f64| (1..3).map(|k| (1.0 - lowest / far(k)).max(0.0)).sum::<f64>();
            let tn = t(&|k| (r - ds.node[k]).abs() * (1.0 - 1e-15));
            let tv = t(&|_| (r - c).abs() * (1.0 + 1e-15));
            assert!(tn < 0.5 && (1.0 - tv) / (1.0 - tn) > 1.0 + 1e-6, "the case does not tell the two apart: {tn} {tv}");
            let bound = w / (1.0 - tn);
            assert!(ds.radius[0] >= bound, "{h} {d}: radius {:e} below T2's bound {bound:e}", ds.radius[0]);
            // and T2 was used: well below T1's 3 |w_0|
            assert!(ds.radius[0] < 2.0 * w, "{:e} {w:e}", ds.radius[0]);
        }
    }
}
