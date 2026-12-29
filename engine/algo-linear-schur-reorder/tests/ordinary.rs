//! Reordering judged by check/: many kinds of forms, sizes on both sides of the window size, both number types.
mod common;
use common::*;
use reorder_check::{reordered, sorted, Entry};
use schur_reorder::*;

const U: f64 = f64::EPSILON / 2.0;

/// Bounds seen in long runs are 31 u (backward) and 40 u (orthogonality) for n <= 14; both grow slowly.
fn limit(n: usize) -> f64 {
    (50.0 + 3.0 * n as f64) * U
}

fn one<T: Field, E: Entry>(r: &mut Rng, n: usize, kind: usize, clusters: usize, plain: fn(&[T]) -> Vec<E>, with_q: bool) -> bool {
    let t = form::<T>(r, n, kind);
    let keys: Vec<f64> = (0..n).map(|_| r.below(clusters) as f64).collect();
    let q = if with_q { Some(unitary::<T>(r, n)) } else { None };
    let x = match ordschur_clusters(&t, q.as_deref(), n, &keys, &never) {
        Ok(x) => x,
        Err(Error::Refused { left, .. }) if left > 10.0 * f64::EPSILON => return false,
        Err(e) => panic!("{} n {n}: {e}", NAMES[kind]),
    };
    let qp = q.as_ref().map(|q| plain(q));
    let c = reordered(n, &plain(&t), qp.as_deref(), &keys, &plain(&x.t), &plain(&x.q), limit(n) + if with_q { 20.0 * n as f64 * U } else { 0.0 })
        .unwrap_or_else(|e| panic!("{} n {n}: {e}", NAMES[kind]));
    // what the pack says about its result is what is true
    assert_eq!(c.leading, x.m);
    assert!((c.orthogonality - x.orthogonality).abs() <= limit(n), "{} {}", c.orthogonality, x.orthogonality);
    assert!((c.backward - x.backward_error).abs() <= 2.0 * c.orthogonality + limit(n));
    assert!((c.moved - x.moved).abs() <= 1e-6 * c.moved + 10.0 * U, "{} {}", c.moved, x.moved);
    assert_eq!(x.w, ordeig(&x.t, n).unwrap());
    if !T::COMPLEX {
        assert_eq!((x.from.clone(), x.m), expected(&ordeig(&t, n).unwrap(), &keys));
    } else {
        let mut from: Vec<usize> = (0..n).collect();
        from.sort_by(|a, b| keys[*b].total_cmp(&keys[*a]));
        assert_eq!(x.from, from);
    }
    // real and complex eigenvalues of order 1 blocks are the old ones, bit for bit
    for (i, f) in x.from.iter().enumerate() {
        let single = |t: &[T], i: usize| (i == 0 || t[i + (i - 1) * n] == T::default()) && (i + 1 == n || t[i + 1 + i * n] == T::default());
        if single(&t, *f) {
            assert_eq!(x.t[i + i * n], t[f + f * n]);
        }
    }
    true
}

fn small_forms(kinds: std::ops::Range<usize>) {
    let mut refused = 0;
    for kind in kinds {
        let mut r = Rng(kind as u64 + 1);
        for i in 0..1500 {
            let n = i % 13;
            let k = 1 + r.below(5);
            refused += !one(&mut r, n, kind, k, |t: &[f64]| t.to_vec(), i % 3 == 0) as usize;
            refused += !one(&mut r, n, kind, k, complex, i % 3 == 0) as usize;
        }
    }
    assert!(refused <= 2, "{refused} refused");
}
#[test]
fn small_forms_first_kinds() {
    small_forms(0..KINDS / 2);
}
#[test]
fn small_forms_last_kinds() {
    small_forms(KINDS / 2..KINDS);
}

/// Chunks of 32 rows, windows of 64: sizes around their multiples. In four parts, which run side by side.
fn across_windows(part: std::ops::Range<usize>) {
    let sizes = [31, 32, 33, 63, 64, 65, 66, 67, 95, 96, 97, 98, 128, 129, 130, 161];
    for (i, n) in sizes.into_iter().enumerate().filter(|(i, _)| part.contains(i)) {
        let mut r = Rng(n as u64);
        for k in [2, 3, 40] {
            assert!(one(&mut r, n, i % 3, k, |t: &[f64]| t.to_vec(), k == 2));
            assert!(one(&mut r, n, [0, 1, 9][i % 3], k, complex, k == 3));
        }
    }
}

#[test]
fn across_windows_to_98() {
    across_windows(0..12);
}
#[test]
fn across_windows_128_129() {
    across_windows(12..14);
}
#[test]
fn across_windows_130() {
    across_windows(14..15);
}
#[test]
fn across_windows_161() {
    across_windows(15..16);
}

#[test]
fn every_selection_of_a_small_form() {
    let mut r = Rng(77);
    for n in 1..8 {
        let t = form::<f64>(&mut r, n, 0);
        for bits in 0..1u32 << n {
            let select: Vec<bool> = (0..n).map(|i| bits >> i & 1 == 1).collect();
            let x = ordschur(&t, None, n, &select, &never).unwrap();
            let keys: Vec<f64> = select.iter().map(|s| *s as u8 as f64).collect();
            let c = reordered(n, &t, None, &keys, &x.t, &x.q, limit(n)).unwrap();
            assert_eq!(x.m, if bits == 0 { 0 } else { c.leading });
            // nothing to do: nothing is touched
            if x.from.iter().copied().eq(0..n) {
                assert_eq!(x.t, t);
                assert!((0..n * n).all(|i| x.q[i] == (i % (n + 1) == 0) as u8 as f64));
            }
        }
    }
}

/// One run of random matrices in three parts, which run side by side: each makes all and judges every third one.
fn full_matrices(part: usize) {
    let mut r = Rng(5);
    let regions: [(Region, fn(f64, f64) -> bool); 6] = [
        (Region::LeftHalfPlane, |x, _| x < 0.0),
        (Region::RightHalfPlane, |x, _| x >= 0.0),
        (Region::ClosedUnitDisk, |x, y| x.hypot(y) <= 1.0),
        (Region::OutsideClosedUnitDisk, |x, y| x.hypot(y) > 1.0),
        (Region::OpenUnitDisk, |x, y| x.hypot(y) < 1.0),
        (Region::OutsideOpenUnitDisk, |x, y| x.hypot(y) >= 1.0),
    ];
    for i in 0..600 {
        let n = if i < 590 { i % 12 } else { 60 + i % 90 };
        let (g, f) = regions[i % 6];
        let s = r.power(-1.0, 0.5).abs() / (n as f64 + 1.0).sqrt();
        let a: Vec<f64> = (0..n * n).map(|_| s * r.normal()).collect();
        let b: Vec<C64> = (0..n * n).map(|_| C64::new(s * r.normal(), s * r.normal())).collect();
        if i % 3 != part {
            continue;
        }
        let x = schur_sorted(&a, n, &|z| g.contains(z), &never).unwrap();
        sorted(n, &a, &x.t, &x.q, x.m, &f, 100.0 * (n + 1) as f64 * U).unwrap();
        // the backward error is that of the full matrix: ||A Q - Q T||_F / ||A||_F by the definition
        let (mut e, mut size) = (0.0f64, 0.0f64);
        for c in 0..n {
            for k in 0..n {
                let d: f64 = (0..n).map(|j| a[k + j * n] * x.q[j + c * n] - x.q[k + j * n] * x.t[j + c * n]).sum();
                (e, size) = (e.hypot(d), size.hypot(a[k + c * n]));
            }
        }
        if n > 4 {
            assert!((e / size / x.backward_error - 1.0).abs() < 0.5, "{n}: {} {}", e / size, x.backward_error);
        }
        let x = schur_sorted(&b, n, &|z| g.contains(z), &never).unwrap();
        sorted(n, &complex(&b), &complex(&x.t), &complex(&x.q), x.m, &f, 100.0 * (n + 1) as f64 * U).unwrap();
    }
}

#[test]
fn full_matrices_0() {
    full_matrices(0);
}
#[test]
fn full_matrices_1() {
    full_matrices(1);
}
#[test]
fn full_matrices_2() {
    full_matrices(2);
}

/// More than 256 rows, the width of the blocks of the products, with a pair across that border before and after.
#[test]
fn across_product_blocks() {
    let mut r = Rng(6);
    let n = 262;
    let mut t = vec![0.0; n * n];
    for c in 0..n {
        (0..=c).for_each(|i| t[i + c * n] = r.normal());
    }
    for j in [255, 259] {
        (t[j * (n + 1)], t[(j + 1) * (n + 1)], t[j + 1 + j * n], t[j + (j + 1) * n]) = (0.5, 0.5, -2.0, 1.0);
    }
    for select in [[254, 257], [3, 259], [3, 4]] {
        let s: Vec<bool> = (0..n).map(|i| select.contains(&i)).collect();
        let x = ordschur(&t, None, n, &s, &never).unwrap();
        let keys: Vec<f64> = s.iter().map(|s| *s as u8 as f64).collect();
        let c = reordered(n, &t, None, &keys, &x.t, &x.q, limit(n)).unwrap();
        assert!(c.backward < 40.0 * U && x.backward_error < 40.0 * U);
    }
}

#[test]
fn borders_of_regions() {
    use Region::*;
    let z = |x, y| C64::new(x, y);
    let points = [z(0.0, 1.0), z(-0.0, -1.0), z(-5e-324, 0.6), z(0.6, 0.8), z(-1.0, 0.0), z(1.0 + 2.3e-16, 0.0), z(1.0 - 1.2e-16, 0.0), z(-1e308, 1.7e308)];
    let table = [
        (LeftHalfPlane, [0, 0, 1, 0, 1, 0, 0, 1]),
        (RightHalfPlane, [1, 1, 0, 1, 0, 1, 1, 0]),
        (ClosedUnitDisk, [1, 1, 1, 1, 1, 0, 1, 0]),
        (OutsideClosedUnitDisk, [0, 0, 0, 0, 0, 1, 0, 1]),
        (OpenUnitDisk, [0, 0, 1, 0, 0, 0, 1, 0]),
        (OutsideOpenUnitDisk, [1, 1, 0, 1, 1, 1, 0, 1]),
    ];
    for (g, row) in table {
        assert_eq!(points.map(|z| g.contains(z) as i32), row, "{g:?}");
    }
}

/// The residual of a full matrix takes all its rows, also beyond the width of a product block.
#[test]
fn a_larger_full_matrix() {
    let mut r = Rng(7);
    let n = 270;
    let a: Vec<f64> = (0..n * n).map(|_| r.normal()).collect();
    let x = schur_sorted(&a, n, &|z| z.re < 0.0, &never).unwrap();
    assert!(x.backward_error < 3e-14 && x.m > 100 && x.m < 170);
}

/// Pairs with equal real parts, or equal imaginary parts, or both nearly equal: the ones asked for must stand first, which
/// is seen from the eigenvalues themselves, without the pack's `from` and `moved`.
#[test]
fn pairs_with_a_part_in_common() {
    let mut r = Rng(41);
    for i in 0..4000 {
        let k = 2 + r.below(4);
        let n = 2 * k;
        let gap = [1.0, 0.25, 1e-3][i % 3];
        let mut t = vec![0.0; n * n];
        for c in 0..n {
            (0..c).for_each(|j| t[j + c * n] = r.normal());
        }
        // the pairs a + i y: one part takes the values 1 + gap j in random order, the other one is 1
        let mut v: Vec<f64> = (0..k).map(|j| 1.0 + gap * j as f64).collect();
        (1..k).for_each(|j| v.swap(j, r.below(j + 1)));
        for (j, v) in v.iter().enumerate() {
            let (x, y) = if i % 2 == 0 { (1.0, *v) } else { (*v, 1.0) };
            let f = r.power(-0.3, 0.3);
            let p = 2 * j;
            (t[p * (n + 1)], t[(p + 1) * (n + 1)], t[p + (p + 1) * n], t[p + 1 + p * n]) = (x, x, y * f, -y / f);
        }
        let keys: Vec<f64> = v.iter().flat_map(|v| [*v, *v]).collect();
        let x = ordschur_clusters(&t, None, n, &keys, &never).unwrap();
        let mut last = f64::INFINITY;
        for w in x.w.chunks(2) {
            let part = if i % 2 == 0 { w[0].im } else { w[0].re };
            assert!(part < last - 0.5 * gap, "{:?}", x.w);
            last = part;
        }
        reordered(n, &t, None, &keys, &x.t, &x.q, limit(n)).unwrap();
    }
}
