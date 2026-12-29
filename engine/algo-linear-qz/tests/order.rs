//! Reordering: ordqz, reorder (clusters), and what is reported when an exchange is refused.
mod common;
use common::*;
use qz::*;

const REGIONS: [Region; 8] =
    [Region::Lhp, Region::Rhp, Region::Iuc, Region::Ouc, Region::MatlabLhp, Region::MatlabRhp, Region::MatlabUdi, Region::MatlabUdo];

/// the predicate on the final eigenvalues, a conjugate pair in when one of its two is (rounding can part them)
fn inside(alpha: &[C64], beta: &[f64], real: bool, g: Region) -> Vec<bool> {
    let mut f: Vec<bool> = alpha.iter().zip(beta).map(|(&x, &y)| g.holds(x, y)).collect();
    for i in 1..f.len() {
        if real && alpha[i].im < 0.0 {
            let both = f[i] || f[i - 1];
            (f[i - 1], f[i]) = (both, both);
        }
    }
    f
}

/// each computed pair near a pair of the other list: the largest chordal distance of a greedy matching
fn apart(a: &Schur<f64>, b: &Schur<f64>) -> f64 {
    let n = a.n;
    let mut used = vec![false; n];
    let mut worst = 0.0f64;
    let big = |x: &[f64]| x.iter().fold(0.0f64, |m, v| m.max(v.abs())).max(f64::MIN_POSITIVE);
    let (sa, sb) = (big(&a.s), big(&a.t));
    for i in 0..n {
        let d = |j: usize| {
            let (p, q) = ((a.alpha[i].re / sa, a.alpha[i].im / sa, a.beta[i] / sb), (b.alpha[j].re / sa, b.alpha[j].im / sa, b.beta[j] / sb));
            let h = |x: (f64, f64, f64)| x.0.hypot(x.1).hypot(x.2);
            (p.0 * q.2 - q.0 * p.2).hypot(p.1 * q.2 - q.1 * p.2) / (h(p) * h(q))
        };
        let j = (0..n).filter(|&j| !used[j]).min_by(|&x, &y| d(x).total_cmp(&d(y))).unwrap();
        used[j] = true;
        worst = worst.max(d(j));
    }
    worst
}

#[test]
fn regions_on_all_families() {
    let (mut total, mut refused, mut drifted) = (0, 0, 0);
    for k in 0..FAMILIES {
        for n in [1, 2, 3, 4, 5, 7, 10, 16, 25] {
            for t in 0..8 {
                let mut r = Rng((k * 7919 + n * 104729 + t) as u64);
                let (a, b) = family(k, n, &mut r);
                let g = REGIONS[t];
                let ctx = format!("family {k}, n {n}, {g:?}");
                let sel = |x: C64, y: f64| g.holds(x, y);
                let o = ordqz(&a, &b, n, &sel, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
                check_real(&a, &b, &o.schur).unwrap_or_else(|e| panic!("{ctx}: {e}"));
                let flags = inside(&o.schur.alpha, &o.schur.beta, true, g);
                assert_eq!(o.complete, o.failed.is_none() && qz_check::sorted(&flags, o.selected).is_ok(), "{ctx}");
                total += 1;
                refused += usize::from(o.failed.is_some());
                drifted += usize::from(o.failed.is_none() && !o.complete);
                if [0, 1, 2, 13].contains(&k) {
                    assert!(o.complete, "{ctx}: {:?}", o.failed);
                    let s = qz::qz(&a, &b, n, &never).unwrap();
                    let d = apart(&s, &o.schur);
                    assert!(k == 2 || d < 1e-9, "{ctx}: eigenvalues moved by {d:e}");
                }
                // complex
                let (a, b) = (complexify(n, &a, &mut r), complexify(n, &b, &mut r));
                let o = zordqz(&a, &b, n, &sel, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
                check_complex(&a, &b, &o.schur).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
                let flags = inside(&o.schur.alpha, &o.schur.beta, false, g);
                assert_eq!(o.complete, o.failed.is_none() && qz_check::sorted(&flags, o.selected).is_ok(), "{ctx}");
                total += 1;
                refused += usize::from(o.failed.is_some());
                drifted += usize::from(o.failed.is_none() && !o.complete);
            }
        }
    }
    println!("{total} orderings, {refused} with a refused exchange, {drifted} where eigenvalues crossed the boundary");
}

#[test]
fn clusters_descend_and_keep_their_order() {
    for seed in 0..300u64 {
        let mut r = Rng(seed + 5000);
        let n = 2 + r.below(12);
        let (a, b) = family([0, 1, 15][seed as usize % 3], n, &mut r);
        let s = qz::qz(&a, &b, n, &never).unwrap();
        // eigenvalues that belong together share a number here; the next test takes them apart
        let mut c: Vec<usize> = (0..n).map(|_| 1 + r.below(4)).collect();
        for i in 1..n {
            if s.alpha[i].im < 0.0 {
                c[i] = c[i - 1];
            }
        }
        let o = reorder(&s.s, &s.t, &s.q, &s.z, n, &c, &never).unwrap();
        assert!(o.complete && o.failed.is_none(), "seed {seed}");
        check_real(&a, &b, &o.schur).unwrap_or_else(|e| panic!("seed {seed}: {e}"));
        let top = c.iter().max().unwrap();
        assert_eq!(o.selected, c.iter().filter(|x| *x == top).count());
        // the expected list: stable, descending
        let mut idx: Vec<usize> = (0..n).collect();
        idx.sort_by_key(|&i| std::cmp::Reverse(c[i]));
        for (i, &j) in idx.iter().enumerate() {
            let (x, y) = (o.schur.alpha[i], s.alpha[j]);
            let (u, v) = (x.re / o.schur.beta[i], y.re / s.beta[j]);
            let (p, q) = (x.im / o.schur.beta[i], y.im / s.beta[j]);
            assert!((u - v).hypot(p - q) <= 1e-7 * (1.0 + v.hypot(q)).powi(2), "seed {seed}: position {i}: {u} {p}, expected {v} {q}");
        }
    }
}

#[test]
fn a_pair_with_two_numbers_takes_the_larger() {
    // eigenvalues 1; +-i; 2
    let s = [1.0, 0.0, 0.0, 0.0, 0.5, 0.0, -1.0, 0.0, 0.25, 1.0, 0.0, 0.0, 3.0, 1.0, 2.0, 2.0];
    let mut t = vec![0.0; 16];
    let mut i4 = vec![0.0; 16];
    for i in 0..4 {
        t[i * 5] = 1.0;
        i4[i * 5] = 1.0;
    }
    for c in [[1, 1, 3, 2], [1, 3, 1, 2]] {
        let o = reorder(&s, &t, &i4, &i4, 4, &c, &never).unwrap();
        let w = values(&o.schur.alpha, &o.schur.beta);
        let near = |i: usize, re: f64, im: f64| (w[i].re - re).hypot(w[i].im - im) < 1e-13;
        assert!(near(0, 0.0, 1.0) && near(1, 0.0, -1.0) && near(2, 2.0, 0.0) && near(3, 1.0, 0.0), "{w:?}");
        assert_eq!((o.selected, o.complete), (2, true));
    }
}

#[test]
fn a_zero_pair_is_not_moved() {
    // (0, 0) in the second place of a singular pencil: an exchange would claim something arbitrary
    let (s, t) = ([1.0, 0.0, 2.0, 0.0], [1.0, 0.0, 3.0, 0.0]);
    let i2 = [1.0, 0.0, 0.0, 1.0];
    let o = reorder(&s, &t, &i2, &i2, 2, &[0, 1], &never).unwrap();
    assert_eq!((o.failed, o.complete), (Some(0), false));
    assert!(o.schur.regularity.singular);
    assert_eq!((o.schur.s, o.schur.t), (s.to_vec(), t.to_vec()));
    let o = zordqz(&s.map(|x| C64::new(x, 0.0)), &t.map(|x| C64::new(x, 0.0)), 2, &|a, b| b == 0.0 && a == C64::ZERO, &never).unwrap();
    assert!(o.schur.regularity.singular);
    // beside a 2 x 2 block
    let s = [0.0, 1.0, 0.0, -1.0, 0.0, 0.0, 1.0, 1.0, 0.0];
    let t = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 1.0, 0.0];
    let i3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let o = reorder(&s, &t, &i3, &i3, 3, &[0, 0, 1], &never).unwrap();
    assert_eq!((o.failed, o.complete), (Some(0), false));
}

/// Blocks with close eigenvalues and couplings of all sizes: an exchange either succeeds with small residuals or is
/// refused and reported.
#[test]
fn hard_exchanges() {
    let (mut done, mut refused) = (0, 0);
    for seed in 0..20_000u64 {
        let mut r = Rng(seed);
        let (n1, n2) = (1 + r.below(2), 1 + r.below(2));
        let n = n1 + n2;
        let (mut s, mut t) = (vec![0.0; n * n], vec![0.0; n * n]);
        let (x, y) = (r.normal(), r.unit() + 0.1);
        let close = 10f64.powf(-16.0 * r.unit());
        let mut block = |at: usize, k: usize, f: f64, r: &mut Rng| {
            let g = 10f64.powf(6.0 * r.unit() - 3.0);
            for i in 0..k {
                t[(at + i) * (n + 1)] = g;
                s[(at + i) * (n + 1)] = g * x * f;
            }
            if k == 2 {
                let h = 10f64.powf(4.0 * r.unit() - 2.0);
                s[at + (at + 1) * n] = g * y * f * h;
                s[at + 1 + at * n] = -g * y * f / h;
            }
        };
        block(0, n1, 1.0, &mut r);
        block(n1, n2, 1.0 + close, &mut r);
        let size = 10f64.powf(12.0 * r.unit() - 6.0);
        for c in n1..n {
            for i in 0..n1 {
                s[i + c * n] = size * r.normal();
                t[i + c * n] = size * r.normal();
            }
        }
        let mut id = vec![0.0; n * n];
        (0..n).for_each(|i| id[i * (n + 1)] = 1.0);
        let key: Vec<usize> = (0..n).map(|i| usize::from(i >= n1)).collect();
        let o = reorder(&s, &t, &id, &id, n, &key, &never).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        check_real(&s, &t, &o.schur).unwrap_or_else(|e| panic!("seed {seed}: {e}"));
        assert_eq!(o.complete, o.failed.is_none());
        if o.complete {
            done += 1;
        } else {
            refused += 1;
        }
    }
    println!("{done} exchanged, {refused} refused");
}

#[test]
fn not_a_schur_form() {
    let id = [1.0, 0.0, 0.0, 1.0];
    let id3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let bad = Err(QzError::BadArgument);
    let full = [1.0, 1.0, 1.0, 1.0];
    assert_eq!(reorder(&id, &full, &id, &id, 2, &[0, 1], &never), bad);
    assert_eq!(ordeig(&id, &full, 2, &never).err(), Some(QzError::BadArgument));
    let hess = [1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
    assert_eq!(reorder(&hess, &id3, &id3, &id3, 3, &[0, 1, 1], &never), bad);
    let low = [1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0];
    assert_eq!(reorder(&low, &id3, &id3, &id3, 3, &[0, 1, 1], &never), bad);
    // Q not orthogonal
    assert_eq!(reorder(&id, &id, &[1.0, 0.0, 0.5, 1.0], &id, 2, &[0, 1], &never), bad);
    assert_eq!(reorder(&id, &id, &id, &[2.0, 0.0, 0.0, 1.0], 2, &[0, 1], &never), bad);
    assert_eq!(reorder(&id, &id, &id, &id, 2, &[0], &never), Err(QzError::BadLength));
    // a complex triangular pair has no blocks
    let z = |x: &[f64]| x.iter().map(|&v| C64::new(v, 0.0)).collect::<Vec<_>>();
    assert_eq!(zreorder(&z(&full), &z(&id), &z(&id), &z(&id), 2, &[0, 1], &never).err(), Some(QzError::BadArgument));
    assert_eq!(zordeig(&z(&full), &z(&id), 2, &never).err(), Some(QzError::BadArgument));
}

#[test]
fn infinite_and_zero_eigenvalues_stay_exact() {
    for seed in 0..400u64 {
        let mut r = Rng(seed + 600);
        let n = 2 + r.below(8);
        // upper triangular with exact zeros on the diagonals, never both at one place
        let (mut s, mut t, mut id) = (vec![0.0; n * n], vec![0.0; n * n], vec![0.0; n * n]);
        for j in 0..n {
            for i in 0..=j {
                s[i + j * n] = r.normal();
                t[i + j * n] = if i == j { r.unit() + 0.1 } else { r.normal() };
            }
            id[j * (n + 1)] = 1.0;
        }
        for (i, p) in [(r.below(n), true), (r.below(n), false)] {
            if p {
                t[i * (n + 1)] = 0.0;
            } else if t[i * (n + 1)] != 0.0 {
                s[i * (n + 1)] = 0.0;
            }
        }
        let count = |o: &Schur<f64>| (o.beta.iter().filter(|x| **x == 0.0).count(), o.alpha.iter().filter(|x| **x == C64::ZERO).count());
        let before = ((0..n).filter(|i| t[i * (n + 1)] == 0.0).count(), (0..n).filter(|i| s[i * (n + 1)] == 0.0).count());
        let key: Vec<usize> = (0..n).map(|_| r.below(3)).collect();
        let o = reorder(&s, &t, &id, &id, n, &key, &never).unwrap();
        check_real(&s, &t, &o.schur).unwrap_or_else(|e| panic!("seed {seed}: {e}"));
        assert!(o.complete && count(&o.schur) == before, "seed {seed}: {:?} {:?}", o.schur.alpha, o.schur.beta);
        // the infinite one is where its number puts it
        for i in 0..n {
            if t[i * (n + 1)] == 0.0 {
                let to = (0..n).filter(|&k| key[k] > key[i] || (key[k] == key[i] && k < i)).count();
                assert!(o.schur.beta[to] == 0.0, "seed {seed}");
            }
        }
    }
}

/// Pairs so close to the real line that rounding splits them on their way up: both halves have to arrive.
#[test]
fn blocks_that_split_on_the_way() {
    let mut split = 0;
    for seed in 0..3000u64 {
        let mut r = Rng(seed + 40);
        let n = 6;
        let (mut s, mut t, mut id) = (vec![0.0; n * n], vec![0.0; n * n], vec![0.0; n * n]);
        for j in 0..n {
            for i in 0..j {
                s[i + j * n] = r.normal();
                t[i + j * n] = r.normal();
            }
            s[j * (n + 1)] = -2.0 - j as f64;
            t[j * (n + 1)] = 1.0;
            id[j * (n + 1)] = 1.0;
        }
        // rows 4, 5: 1 +- i d
        let d = 10f64.powf(-6.0 - 3.0 * r.unit());
        (s[28], s[35], s[34], s[29]) = (1.0, 1.0, 1.0, -d * d);
        t[34] = 0.0;
        let o = reorder(&s, &t, &id, &id, n, &[0, 0, 0, 0, 1, 1], &never).unwrap();
        check_real(&s, &t, &o.schur).unwrap_or_else(|e| panic!("seed {seed}: {e}"));
        assert!(o.complete);
        let w = values(&o.schur.alpha, &o.schur.beta);
        for (i, w) in w.iter().enumerate() {
            assert_eq!(w.re > 0.0, i < 2, "seed {seed}: {w:?} at {i}");
        }
        split += usize::from(w[0].im == 0.0);
    }
    assert!(split > 100, "only {split} blocks split");
}
