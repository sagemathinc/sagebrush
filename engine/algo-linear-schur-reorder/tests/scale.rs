//! Large, small and mixed magnitudes.
mod common;
use common::*;
use reorder_check::reordered;
use schur_reorder::*;

fn times(t: &[f64], e: i32) -> Vec<f64> {
    // two exact steps
    t.iter().map(|x| x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)).collect()
}

/// 2^e T gives 2^e times the result for T, bit for bit, as long as nothing leaves the normal range; a norm that does is an error.
#[test]
fn powers_of_two() {
    let mut r = Rng(9);
    for i in 0..400 {
        let n = 1 + r.below(9);
        let kind = [0, 1, 2, 7, 9, 11][i % 6];
        let t = form::<f64>(&mut r, n, kind);
        let select: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let x = ordschur(&t, None, n, &select, &never).unwrap();
        let c = cluster_condition(&x.t, n, x.m, &never).unwrap();
        for e in [-930, -890, -500, -40, 7, 300, 700, 985, 1000, 1015] {
            if times(&t, e).iter().chain(&times(&x.t, e)).any(|x| x.is_infinite()) {
                continue;
            }
            let y = ordschur(&times(&t, e), None, n, &select, &never).unwrap();
            assert_eq!(y.t, times(&x.t, e), "{e}");
            assert_eq!((y.m, &y.from, y.backward_error, y.moved), (x.m, &x.from, x.backward_error, x.moved), "{e}");
            assert_eq!(y.q, x.q);
            let d = cluster_condition(&y.t, n, y.m, &never);
            if times(&[c.norm, c.sep], e).iter().any(|x| x.is_infinite()) {
                assert_eq!(d, Err(Error::Overflow));
                continue;
            }
            let d = d.unwrap();
            assert_eq!(d.s, c.s);
            if (-930..1000).contains(&e) && c.sep > 1e-20 {
                assert_eq!((d.sep, d.norm), (times(&[c.sep], e)[0], times(&[c.norm], e)[0]));
            }
        }
    }
}

#[test]
fn powers_of_ten() {
    let mut r = Rng(10);
    for s in [1e-300, 1e-160, 1e160, 1e300, 3e-306, 4e307] {
        for i in 0..200 {
            let n = 2 + r.below(8);
            let keys: Vec<f64> = (0..n).map(|_| r.below(3) as f64).collect();
            let (rl, cx) = (form::<f64>(&mut r, n, i % 3), form::<C64>(&mut r, n, i % 3));
            let big = |m: f64| if s > 1e300 { m.max(4.0) * n as f64 } else { 1.0 };
            let f = s / big(rl.iter().fold(0.0, |m, x| x.abs().max(m)));
            let t: Vec<f64> = rl.iter().map(|x| x * f).collect();
            let x = ordschur_clusters(&t, None, n, &keys, &never).unwrap();
            reordered(n, &t, None, &keys, &x.t, &x.q, 1e-14).unwrap_or_else(|e| panic!("{s} {e}"));
            let f = s / big(cx.iter().fold(0.0, |m, x| x.abs().max(m)));
            let t: Vec<C64> = cx.iter().map(|x| x.scale(f)).collect();
            let x = ordschur_clusters(&t, None, n, &keys, &never).unwrap();
            reordered(n, &complex(&t), None, &keys, &complex(&x.t), &complex(&x.q), 1e-14).unwrap_or_else(|e| panic!("{s} {e}"));
            // and from a full matrix
            let a: Vec<f64> = (0..n * n).map(|_| r.normal() * s / 100.0).collect();
            let x = schur_sorted(&a, n, &|z| z.re > 0.0, &never).unwrap();
            reorder_check::sorted(n, &a, &x.t, &x.q, x.m, &|x, _| x > 0.0, 1e-13).unwrap();
        }
    }
}

/// Entries from 1e-300 to 1e300 in one matrix: eigenvalues of order 1 blocks stay exact, tiny ones too.
#[test]
fn mixed() {
    let mut r = Rng(12);
    for i in 0..3000 {
        let n = 2 + r.below(5);
        let mut t = vec![0.0; n * n];
        for c in 0..n {
            for k in 0..=c {
                t[k + c * n] = r.power(-300.0, 300.0);
            }
        }
        if i % 2 == 0 && n > 2 {
            let (x, b, c) = (r.power(-300.0, 300.0), r.power(-300.0, 300.0), r.power(-300.0, 300.0));
            (t[0], t[n + 1], t[n], t[1]) = (x, x, b, -c.abs().copysign(b));
        }
        let keys: Vec<f64> = (0..n).map(|_| r.below(3) as f64).collect();
        let z: Vec<C64> = (0..n * n).map(|k| if k % n > k / n { C64::ZERO } else { C64::new(r.power(-323.0, 300.0), r.power(-323.0, 300.0)) }).collect();
        let x = ordschur_clusters(&z, None, n, &keys, &never).unwrap_or_else(|e| panic!("{e} {z:?}"));
        reordered(n, &complex(&z), None, &keys, &complex(&x.t), &complex(&x.q), 1e-14).unwrap_or_else(|e| panic!("{e} {z:?}"));
        match ordschur_clusters(&t, None, n, &keys, &never) {
            Ok(x) => {
                reordered(n, &t, None, &keys, &x.t, &x.q, 1e-14).unwrap_or_else(|e| panic!("{e} {t:?}"));
            }
            Err(Error::Refused { .. }) => assert!(i % 2 == 0),
            Err(e) => panic!("{e} {t:?}"),
        }
    }
}

/// Results that doubles can't hold are errors, not infinities or numbers without a correct digit.
#[test]
fn ends_of_the_range() {
    let m = f64::MAX;
    // the swap of [m m; 0 -m] keeps its size: entries stay m
    let x = ordschur(&[m, 0.0, m, -m], None, 2, &[false, true], &never).unwrap();
    assert_eq!(x.t, [-m, 0.0, m, m]);
    // a row (m, m) turned by 45 degrees has an entry sqrt(2) m
    let t = [1.0, 0.0, 0.0, m, 1.0, 0.0, m, 1.0, 2.0];
    let y = ordschur(&[t[0], 0.0, 0.0, m, 1.0, 0.0, m, 1.0, 2.0], None, 3, &[false, false, true], &never);
    assert!(matches!(y, Err(Error::Overflow)), "{y:?}");
    // subnormal numbers: exact swaps work, others are inaccurate and say so
    let d = 5e-324;
    let x = ordschur(&[d, 0.0, 0.0, 4.0 * d], None, 2, &[false, true], &never).unwrap();
    assert_eq!(x.t, [4.0 * d, 0.0, 0.0, d]);
    let mut r = Rng(4);
    let (mut good, mut bad) = (0, 0);
    for _ in 0..500 {
        let t: Vec<f64> = form::<f64>(&mut r, 5, 0).iter().map(|x| x * 1e-320).collect();
        match ordschur(&t, None, 5, &[false, true, false, true, true], &never) {
            Ok(x) => {
                good += 1;
                reordered(5, &t, None, &[0.0, 1.0, 0.0, 1.0, 1.0], &x.t, &x.q, 6e-14).unwrap();
            }
            Err(Error::Inaccurate { backward_error, .. }) => {
                assert!(backward_error > 5e-14);
                bad += 1;
            }
            // the blocks of a form this small may have lost their pairs
            Err(e) => panic!("{e}"),
        }
    }
    assert!(bad > 300, "{good} {bad}");
}

/// A pair whose entry b is lost to underflow on the way back becomes two equal real eigenvalues, in triangular form.
#[test]
fn pairs_that_underflow() {
    let mut r = Rng(6);
    let mut split = 0;
    for _ in 0..3000 {
        let s = 1e-290;
        let mut t = vec![0.0; 16];
        for c in 0..4 {
            for k in 0..=c {
                t[k + 4 * c] = s * r.normal();
            }
        }
        (t[0], t[5], t[4], t[1]) = (s, s, s * r.power(0.0, 1.0), -s * r.power(-34.0, -28.0));
        t[1] = -t[1].abs().copysign(t[4]);
        if r.below(2) == 0 {
            t.swap(1, 4);
        }
        t[8] = 0.0;
        t[9] = s * r.normal();
        if t[1] == 0.0 || t[4] == 0.0 {
            continue;
        }
        let x = ordschur(&t, None, 4, &[false, false, true, false], &never).unwrap();
        let c = reordered(4, &t, None, &[0.0, 0.0, 1.0, 0.0], &x.t, &x.q, 1e-14).unwrap();
        split += c.split;
    }
    assert!(split > 0);
}

/// Blocks of subnormal numbers beside numbers of size 1: the exchanges have a scale of their own.
#[test]
fn tiny_blocks_beside_large_ones() {
    let mut r = Rng(14);
    for i in 0..6000 {
        let d = [5e-324, 1e-320, 1e-310][i % 3];
        let mut v = || d * (1 + r.below(6)) as f64;
        let mut t = vec![0.0; 16];
        // (with 1e-280 the whole matrix is scaled, and a pair can lose an entry on the way back)
        let large = [1.0, 1e-280][i / 2 % 2];
        (t[0], t[4], t[5], t[15]) = (v(), v(), v(), large);
        if i % 2 == 0 {
            // a pair of tiny numbers instead of the first one, as positions 0 and 1; single at 2
            (t[5], t[1], t[8], t[9], t[10]) = (t[0], -v(), v(), v(), v());
        }
        t[12] = 0.5 * large;
        let keys = [0.0, if i % 2 == 0 { 0.0 } else { 2.0 }, 1.0, 3.0];
        let x = ordschur_clusters(&t, None, 4, &keys, &never).unwrap_or_else(|e| panic!("{i} {e} {t:?}"));
        reordered(4, &t, None, &keys, &x.t, &x.q, 1e-14).unwrap();
        let z: Vec<C64> = (0..16).map(|k| if k % 4 > k / 4 { C64::ZERO } else { C64::new(t[k], t[15 - k]) }).collect();
        let x = ordschur_clusters(&z, None, 4, &keys, &never).unwrap_or_else(|e| panic!("{i} {e} {z:?}"));
        reordered(4, &complex(&z), None, &keys, &complex(&x.t), &complex(&x.q), 1e-14).unwrap();
    }
}

/// At 2^-1024 the result is the one at scale 1, rounded once.
#[test]
fn one_rounding_at_the_small_end() {
    let mut r = Rng(15);
    for _ in 0..300 {
        let n = 2 + r.below(7);
        let t = form::<f64>(&mut r, n, 9);
        let select: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let x = ordschur(&t, None, n, &select, &never).unwrap();
        let y = ordschur(&times(&t, -1024), None, n, &select, &never).unwrap();
        let off = y.t.iter().zip(times(&x.t, -1024)).filter(|(a, b)| **a != *b).count();
        // (a pair whose two halves of b c are rounded stays as it is, so nothing is computed again)
        assert_eq!(off, 0);
        assert_eq!(y.q, x.q);
    }
}

/// Whether a block has real eigenvalues, and their order, don't depend on the scale.
#[test]
fn real_blocks_at_every_scale() {
    for t in [[1.0, 3.0, 2.0, 4.0], [-1.0, 2.0, 1.0, 1.0], [3.0, 1.0, 1.0, 3.0], [5.0, 1.0, -1.0, 1.0]] {
        let w = ordeig(&t, 2).unwrap();
        let x = ordschur(&t, None, 2, &[false, true], &never).unwrap();
        for e in [-900, -60, -30, 30, 60, 900] {
            let v = ordeig(&times(&t, e), 2).unwrap();
            assert_eq!([v[0].re, v[1].re, v[0].im], *times(&[w[0].re, w[1].re, w[0].im], e), "{e}");
            assert_eq!(ordschur(&times(&t, e), None, 2, &[false, true], &never).unwrap().q, x.q);
        }
    }
}

/// Diagonal entries that differ by the smallest number there is, beside b = -c: a pair like any other.
#[test]
fn blocks_that_are_nearly_standard() {
    let z = 5e-324;
    let p = |e: i32| 2f64.powi(e);
    for (t, im) in [
        ([z, -1.0, 1.0, 0.0], 1.0),
        ([-z, -1.0, 1.0, 0.0], 1.0),
        ([0.0, -1.0, 1.0, z], 1.0),
        ([0.0, 1.0, -1.0, z], 1.0),
        ([p(-74), -p(1000), p(1000), 0.0], p(1000)),
        ([0.0, p(1023), -p(1023), p(-51)], p(1023)),
    ] {
        let w = ordeig(&t, 2).unwrap();
        assert_eq!((w[0].re.abs() <= t[0].abs().max(t[3].abs()), w[0].im, w[1]), (true, im, w[0].conj()));
        let x = ordschur(&t, None, 2, &[true, true], &never).unwrap();
        assert_eq!((x.m, x.w[0].im, x.backward_error), (2, im, 0.0));
        reordered(2, &t, None, &[1.0, 1.0], &x.t, &x.q, 1e-15).unwrap();
        // in front of a real eigenvalue that is to come first
        let s = im;
        let b = [t[0], t[1], 0.0, t[2], t[3], 0.0, 0.5 * s, 0.25 * s, -s];
        let x = ordschur(&b, None, 3, &[false, false, true], &never).unwrap();
        assert_eq!((x.m, x.w[0]), (1, C64::new(-s, 0.0)));
        reordered(3, &b, None, &[0.0, 0.0, 1.0], &x.t, &x.q, 1e-14).unwrap();
    }
}

/// Nothing to reorder: T and Q come back bit for bit, also where the exchanges would work on a scaled copy.
#[test]
fn nothing_to_reorder_changes_nothing() {
    let same = |a: &[f64], b: &[f64]| a.iter().zip(b).all(|(a, b)| a.to_bits() == b.to_bits());
    let z = 5e-324;
    for t in [[1.0, -z, 1e300, 1.0], [1.0, -1e-300, 1e300, 1.0], [1.7e308, 0.0, z, 1.0], [-0.0, 0.0, 1.7e308, z], [z, 0.0, 1e-310, 3.0 * z]] {
        for select in [[true, true], [false, false], [true, false]] {
            for q in [[0.6, 0.8, -0.8, 0.6], [1.0, -0.0, 0.0, -1.0]] {
                let x = ordschur(&t, Some(&q), 2, &select, &never).unwrap();
                assert!(same(&x.t, &t) && same(&x.q, &q) && x.from == [0, 1], "{t:?} {x:?}");
            }
            let x = ordschur(&t, None, 2, &select, &never).unwrap();
            assert_eq!(x.w, ordeig(&t, 2).unwrap());
            assert_eq!((x.backward_error, x.moved), (0.0, 0.0));
            assert_eq!(x.m, if select == [false; 2] { 0 } else if select[1] || t[1] != 0.0 { 2 } else { 1 });
        }
    }
}

/// A pair not in standard form with an entry that vanishes when T is scaled down: brought into standard form, still a pair.
#[test]
fn pairs_that_vanish_in_the_scaling_are_kept() {
    let z = 5e-324;
    let t = [0.0, -z, 0.0, 1.0, z, 0.0, 0.0, 0.0, 1e300];
    let w = ordeig(&t, 3).unwrap();
    assert!((w[0].im / 2.2227587494850774e-162 - 1.0).abs() < 1e-14 && w[1] == w[0].conj());
    for select in [[true, true, false], [false; 3]] {
        let x = ordschur(&t, None, 3, &select, &never).unwrap();
        assert!(x.t[0] == x.t[4] && x.t[1] * x.t[3] == -z && x.w == w, "{x:?}");
    }
}

/// A pair that `ordeig` shows is moved as a pair, also if an entry vanishes when T is scaled down (it becomes two real
/// eigenvalues then): choosing one of the two chooses both.
#[test]
fn pairs_that_vanish_in_the_scaling_stay_together() {
    let z = 5e-324;
    let b = [1.0, -z, 1e300, 1.0];
    for select in [[true, false], [false, true]] {
        let x = ordschur(&b, None, 2, &select, &never).unwrap();
        assert_eq!((x.m, &x.t[..]), (2, &b[..]));
        let t = [7.0, 0.0, 0.0, 0.5, 1.0, -z, 0.25, 1e300, 1.0];
        let x = ordschur(&t, None, 3, &[false, select[0], select[1]], &never).unwrap();
        assert_eq!((x.m, &x.from[..]), (2, &[1, 2, 0][..]));
        reordered(3, &t, None, &[0.0, 1.0, 1.0], &x.t, &x.q, 1e-14).unwrap();
        // the same with the large entry below the diagonal
        let t = [7.0, 0.0, 0.0, 0.5, 1.0, 1e300, 0.25, -z, 1.0];
        let x = ordschur(&t, None, 3, &[false, select[0], select[1]], &never).unwrap();
        assert_eq!((x.m, &x.from[..]), (2, &[1, 2, 0][..]));
        reordered(3, &t, None, &[0.0, 1.0, 1.0], &x.t, &x.q, 1e-14).unwrap();
    }
}

/// Entries of all sizes up to 1e307: blocks that no exchange concerns, and the entries between two of them, keep their bits.
#[test]
fn what_isnt_concerned_keeps_its_bits() {
    let mut r = Rng(43);
    let (mut kept, mut below) = (0, 0);
    for i in 0..3000 {
        let n = if i % 100 == 0 { 70 } else { 3 + r.below(7) };
        let mut t = vec![0.0; n * n];
        for c in 0..n {
            (0..=c).for_each(|k| t[k + c * n] = if r.below(2) == 0 { r.power(-323.0, -290.0) } else { r.power(290.0, 306.0) });
        }
        let mut j = 0;
        while j + 1 < n {
            if r.below(3) == 0 {
                let x = t[j + (j + 1) * n];
                (t[(j + 1) * (n + 1)], t[j + 1 + j * n]) = (t[j * (n + 1)], -r.power(-323.0, 300.0).abs().copysign(x));
                j += 1;
            }
            j += 1;
        }
        // two rows in the middle change places, or a few
        let w = ordeig(&t, n).unwrap();
        let mut keys: Vec<f64> = (0..n).map(|i| -(i as f64)).collect();
        let at = r.below(n - 1);
        keys.swap(at, at + 1);
        let (from, _) = expected(&w, &keys);
        let x = match ordschur_clusters(&t, None, n, &keys, &never) {
            Ok(x) => x,
            Err(Error::Refused { .. }) => continue,
            Err(e) => panic!("{e} {t:?}"),
        };
        assert_eq!(x.from, from);
        let fixed: Vec<usize> = (0..n).filter(|i| x.from[*i] == *i).collect();
        for a in &fixed {
            for b in &fixed {
                let v = t[a + b * n];
                assert_eq!(x.t[a + b * n].to_bits(), v.to_bits());
                kept += 1;
                below += (v != 0.0 && v.abs() < 1e-300) as usize;
            }
        }
    }
    assert!(kept > 50000 && below > 5000, "{kept} {below}");
}
