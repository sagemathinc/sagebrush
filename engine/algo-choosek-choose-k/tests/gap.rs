mod common;
use common::*;
use choose_k::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * a.abs().max(b.abs()).max(1.0), "{a} {b}");
}

#[test]
fn w_equals_pairwise_formula() {
    let mut r = Rng(1);
    for t in 0..200 {
        let (n, p) = (1 + r.below(40), 1 + r.below(5));
        let x = uniform(&mut r, n, p);
        let k = 1 + r.below(n);
        let lab: Vec<u32> = (0..n).map(|_| (r.below(k) as u32).wrapping_mul(if t % 2 == 0 { 1 } else { 400_000_007 })).collect();
        let (w, _) = within_dispersion(&x, &lab, &go).unwrap();
        let mut want = 0.0;
        for i in 0..n {
            let size = lab.iter().filter(|&&l| l == lab[i]).count() as f64;
            for j in 0..n {
                if lab[i] == lab[j] {
                    want += (0..p).map(|c| (x.data()[i * p + c] - x.data()[j * p + c]).powi(2)).sum::<f64>() / (2.0 * size);
                }
            }
        }
        near(w.value(), want, 1e-13);
        if !w.is_zero() {
            near(w.ln(), want.ln(), 1e-12);
        }
    }
}

#[test]
fn w_zero_exactly_for_coinciding_points() {
    let one = |a: Vec<f64>| within_dispersion(&Matrix::new(a.len(), 1, a.clone()).unwrap(), &vec![7; a.len()], &go).unwrap().0;
    assert!(one(vec![0.1; 1000]).is_zero());
    assert!(one(vec![-1e270; 7]).is_zero());
    // One unit in the last place, the smallest subnormal, and a huge spread.
    let up = f64::from_bits(1f64.to_bits() + 1);
    let d = up - 1.0;
    near(one(vec![1.0, up]).value() / (d * d / 2.0), 1.0, 1e-12);
    let mut many = vec![up; 999];
    many.push(1.0);
    near(one(many).value() / (d * d * 0.999), 1.0, 1e-12);
    let tiny = one(vec![0.0, f64::from_bits(1)]);
    assert!(!tiny.is_zero() && tiny.value() == 0.0);
    near(tiny.ln(), -1074.0 * 2.0 * 2f64.ln(), 1e-3); // the centre 2^-1075 is not a number of the format
    let top = 2f64.powi(900);
    let big = one(vec![-top, top]);
    assert!(big.value().is_infinite());
    near(big.ln(), 1801.0 * 2f64.ln(), 1e-14);
}

#[test]
fn large_offset_keeps_w() {
    let mut r = Rng(5);
    let a: Vec<f64> = (0..1000).map(|_| (r.unit() * 1024.0).floor()).collect();
    let w = |o: f64| within_dispersion(&Matrix::new(1000, 1, a.iter().map(|v| v + o).collect()).unwrap(), &[0; 1000], &go).unwrap().0.value();
    near(w(0.0), w(1e15), 1e-13);
}

#[test]
fn curve_formulas() {
    let c = gap_from_ln_w(&[1.0, 0.5], &[vec![1.0, 1.0], vec![3.0, 1.0], vec![2.0, 1.0]]).unwrap();
    assert_eq!(c.gap, [1.0, 0.5]);
    near(c.sd[0], (2f64 / 3.0).sqrt(), 1e-15);
    near(c.s[0], (2f64 / 3.0 * 4.0 / 3.0).sqrt(), 1e-15);
    assert_eq!(c.sd[1], 0.0);
    let b1 = gap_from_ln_w(&[1.0], &[vec![4.0]]).unwrap();
    assert_eq!((b1.gap[0], b1.s[0]), (3.0, 0.0));
    let stop = gap_from_ln_w(&[1.0, 0.5, f64::NEG_INFINITY], &[vec![1.0, f64::NEG_INFINITY, 0.0]]).unwrap();
    assert_eq!(stop.stop, Some(Stop { k: 2, reason: StopReason::ReferenceZero(0) }));
    assert_eq!(stop.gap.len(), 1);
    assert!(gap_from_ln_w(&[f64::NAN], &[vec![1.0]]).is_err());
    assert!(gap_from_ln_w(&[1.0], &[]).is_err());
    assert!(gap_from_ln_w(&[1.0], &[vec![1.0, 2.0]]).is_err());
}

#[test]
fn rules_on_hand_made_curves() {
    use Rule::*;
    use Status::*;
    let t = |g: &[f64], s: &[f64], r, k, st| assert_eq!(choose(g, s, r).unwrap(), Choice { k, status: st }, "{g:?} {r:?}");
    // Rises to 3, falls, higher peak at 6.
    let g = [0.0, 0.5, 1.0, 0.8, 0.9, 1.4, 1.3];
    let z = [0.0; 7];
    t(&g, &z, Tibshirani, 3, Qualified);
    t(&g, &z, GlobalMax, 6, Qualified);
    t(&g, &z, FirstMax, 3, Qualified);
    t(&g, &[0.6; 7], Tibshirani, 1, Qualified);
    t(&g, &[0.6; 7], FirstSe, 2, Qualified);
    t(&g, &[0.45; 7], GlobalSe, 3, Qualified);
    // The s of the right place is used: s(k+1) for Tibshirani, s(k*) for the others.
    t(&g, &[0.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0], Tibshirani, 1, Qualified);
    t(&g, &[0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], Tibshirani, 3, Qualified);
    t(&g, &[9.0, 9.0, 0.0, 9.0, 9.0, 0.0, 9.0], GlobalSe, 6, Qualified);
    // Rising: no solution.
    t(&[0.0, 1.0, 2.0], &[0.1; 3], Tibshirani, 3, NoneQualified);
    t(&[0.0, 1.0, 2.0], &[0.1; 3], GlobalMax, 3, MaxAtEnd);
    t(&[0.0, 1.0, 2.0], &[1.0; 3], FirstSe, 2, MaxAtEnd);
    // Ties: the first. One point.
    t(&[1.0, 1.0, 1.0], &[0.0; 3], GlobalMax, 1, Qualified);
    t(&[1.0, 1.0, 1.0], &[0.0; 3], Tibshirani, 1, Qualified);
    t(&[1.0], &[0.0], Tibshirani, 1, NoneQualified);
    assert_eq!(choose(&[], &[], GlobalMax), Err(Error::EmptyCurve));
    assert!(choose(&[f64::NAN], &[0.0], GlobalMax).is_err());
    assert!(choose(&[1.0], &[-1.0], GlobalMax).is_err());
    assert!(choose(&[1.0], &[], GlobalMax).is_err());
}

#[test]
fn power_of_two_scaling_changes_no_bit() {
    let mut r = Rng(9);
    let x = blobs(&mut r, 3, 12, 3, 9.0);
    for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
        let a = gap_km(&x, 6, 8, scheme, 3).unwrap();
        for e in [-700, -1, 40, 850] {
            let y = Matrix::new(36, 3, x.data().iter().map(|v| v * 2f64.powi(e)).collect()).unwrap();
            let b = gap_km(&y, 6, 8, scheme, 3).unwrap();
            assert_eq!((a.curve.gap.clone(), a.curve.s.clone(), &a.short_refs), (b.curve.gap, b.curve.s, &b.short_refs));
        }
        let y = Matrix::new(36, 3, x.data().iter().map(|v| v * -0.3).collect()).unwrap();
        let b = gap_km(&y, 6, 8, scheme, 3).unwrap();
        if scheme == Scheme::PrincipalAxes {
            a.curve.gap.iter().zip(&b.curve.gap).for_each(|(a, b)| near(*a, *b, 1e-11));
        }
    }
}

#[test]
fn principal_box_turns_with_the_data() {
    let mut r = Rng(11);
    for (n, p) in [(40, 2), (30, 5), (300, 4), (6, 9)] {
        let x = Matrix::new(n, p, (0..n * p).map(|i| r.bell() * (1 + i % p) as f64 + 5.0).collect()).unwrap();
        let q = orthogonal(&mut r, p);
        let y = times(&x, &q);
        let u: Vec<f64> = (0..n * p).map(|_| r.unit()).collect();
        let (a, b) = (Reference::new(&x, Scheme::PrincipalAxes, &go).unwrap(), Reference::new(&y, Scheme::PrincipalAxes, &go).unwrap());
        let (za, zb) = (times(&a.sample(&u, 0, &go).unwrap(), &q), b.sample(&u, 0, &go).unwrap());
        za.data().iter().zip(zb.data()).for_each(|(a, b)| near(*a, *b, 1e-11));
        // Axes orthonormal; the data lie in the box and touch both ends; the draws lie in the box.
        let ax = a.axes();
        let k = ax.len() / p;
        assert_eq!(k, p.min(n - 1));
        let (lo, hi, e) = a.bounds();
        for i in 0..k {
            for j in 0..k {
                let d: f64 = (0..p).map(|c| ax[i * p + c] * ax[j * p + c]).sum();
                near(d, f64::from(u8::from(i == j)), 1e-13);
            }
            let score = |m: &Matrix, t: usize| (0..p).map(|c| (m.data()[t * p + c] - a.mean()[c]) * ax[i * p + c]).sum::<f64>() / 2f64.powi(e);
            let z = a.sample(&u, 0, &go).unwrap();
            let (mut l, mut h) = (f64::INFINITY, f64::NEG_INFINITY);
            for t in 0..n {
                l = l.min(score(&x, t));
                h = h.max(score(&x, t));
                assert!(score(&z, t) >= lo[i] - 1e-13 && score(&z, t) <= hi[i] + 1e-13);
            }
            near(l, lo[i], 1e-13);
            near(h, hi[i], 1e-13);
        }
        if n == 40 {
            let (g, h) = (gap_km(&x, 6, 6, Scheme::PrincipalAxes, 2).unwrap(), gap_km(&y, 6, 6, Scheme::PrincipalAxes, 2).unwrap());
            g.curve.gap.iter().zip(&h.curve.gap).for_each(|(a, b)| near(*a, *b, 1e-10));
            let (g, h) = (gap_km(&x, 6, 6, Scheme::Ranges, 2).unwrap(), gap_km(&y, 6, 6, Scheme::Ranges, 2).unwrap());
            assert!(g.curve.gap.iter().zip(&h.curve.gap).any(|(a, b)| (a - b).abs() > 1e-3));
        }
    }
}

#[test]
fn box_on_degenerate_and_badly_scaled_data() {
    let mut r = Rng(12);
    let u: Vec<f64> = (0..60).map(|_| r.unit()).collect();
    // Equal rows, one row, a line, columns of very different size, huge and tiny numbers.
    let equal = Matrix::new(20, 3, [3.0, -1.0, 0.1].repeat(20)).unwrap();
    let ref0 = Reference::new(&equal, Scheme::PrincipalAxes, &go).unwrap();
    assert!(ref0.axes().is_empty());
    assert_eq!(ref0.sample(&u, 0, &go).unwrap(), equal);
    let line = Matrix::new(20, 3, (0..20).flat_map(|i| [i as f64, 2.0 * i as f64, -i as f64]).collect()).unwrap();
    let l = Reference::new(&line, Scheme::PrincipalAxes, &go).unwrap();
    assert_eq!(l.axes().len(), 3);
    for z in l.sample(&u, 0, &go).unwrap().data().chunks(3) {
        near(z[1], 2.0 * z[0], 1e-14);
        near(z[2], -z[0], 1e-14);
    }
    for s in [[1.0, 1e-9, 1e9], [1e-200, 1.0, 1e200], [1e270, 1e270, 1e270], [5e-324, 1e-320, 1e-310]] {
        let m = Matrix::new(20, 3, (0..60).map(|i| (r.unit() - 0.5) * s[i % 3]).collect()).unwrap();
        for scheme in [Scheme::Ranges, Scheme::PrincipalAxes] {
            let g = gap_km(&m, 4, 5, scheme, 1).unwrap();
            assert!(g.curve.gap.iter().all(|v| v.is_finite()), "{s:?}");
        }
    }
    let one = Matrix::new(1, 3, vec![1.0, 2.0, 3.0]).unwrap();
    let g = gap_km(&one, 1, 2, Scheme::PrincipalAxes, 1).unwrap();
    assert_eq!(g.curve.stop, Some(Stop { k: 1, reason: StopReason::DataZero }));
    assert_eq!(choose(&g.curve.gap, &g.curve.s, Rule::Tibshirani), Err(Error::EmptyCurve));
}

#[test]
fn heaps_of_equal_points_stop_the_range() {
    let x = Matrix::new(30, 1, (0..30).map(|i| [0.0, 5.0, 11.0][i % 3]).collect()).unwrap();
    let g = gap_km(&x, 8, 10, Scheme::Ranges, 1).unwrap();
    assert_eq!(g.curve.stop, Some(Stop { k: 3, reason: StopReason::DataZero }));
    assert_eq!(g.curve.gap.len(), 2);
    assert!(g.w[2].is_zero() && g.w.len() == 3);
}

#[test]
fn planted_and_uniform() {
    let mut r = Rng(20);
    let mut right = 0;
    for c in 1..=5 {
        for seed in 0..8 {
            let x = blobs(&mut r, c, 25, 2, 60.0);
            let g = gap_km(&x, 8, 20, Scheme::PrincipalAxes, seed).unwrap();
            right += usize::from(choose(&g.curve.gap, &g.curve.s, Rule::Tibshirani).unwrap().k == c);
        }
    }
    let mut one = 0;
    for seed in 0..40 {
        let x = uniform(&mut r, 100, 2);
        let g = gap_km(&x, 6, 20, Scheme::Ranges, seed).unwrap();
        one += usize::from(choose(&g.curve.gap, &g.curve.s, Rule::Tibshirani).unwrap().k == 1);
    }
    println!("COUNT planted far blobs, right k: {right} of 40");
    println!("COUNT uniform square, k = 1: {one} of 40");
    assert!(right >= 38 && one >= 32, "{right} {one}");
}

#[test]
fn from_labels_agrees_and_errors_are_values() {
    let mut r = Rng(31);
    let x = uniform(&mut r, 20, 2);
    let rf = Reference::new(&x, Scheme::Ranges, &go).unwrap();
    let labels = |m: &Matrix| (1..=4).map(|k| if k == 1 { vec![9; 20] } else { km(m, k).unwrap() }).collect::<Vec<_>>();
    let refs: Vec<_> = (0..5)
        .map(|b| {
            let mut r = Rng(7000 + b);
            let z = rf.sample(&(0..40).map(|_| r.unit()).collect::<Vec<_>>(), 0, &go).unwrap();
            let l = labels(&z);
            (z, l)
        })
        .collect();
    let a = gap_from_labels(&x, &labels(&x), &refs, &go).unwrap();
    let b = gap_km(&x, 4, 5, Scheme::Ranges, 7).unwrap();
    assert_eq!(a, b);
    let run = |k, b, lab: Vec<u32>, u: f64| {
        gap_statistic(&x, k, b, Scheme::Ranges, &mut |_, _, _| Ok(lab.clone()), &mut |_, v| { v.fill(u); Ok(()) }, &go)
    };
    let ok = vec![0; 20];
    assert!(matches!(run(21, 1, ok.clone(), 0.5), Err(Error::BadParameter(_))));
    assert!(matches!(run(0, 1, ok.clone(), 0.5), Err(Error::BadParameter(_))));
    assert!(matches!(run(2, 0, ok.clone(), 0.5), Err(Error::BadParameter(_))));
    assert!(matches!(run(2, 1, vec![0; 19], 0.5), Err(Error::Length(..))));
    assert!(matches!(run(2, 1, (0..20).collect(), 0.5), Err(Error::TooManyClusters(2, 20))));
    for bad in [f64::NAN, -0.1, 1.5] {
        assert_eq!(run(2, 1, ok.clone(), bad), Err(Error::BadDraw(0)));
    }
    // All draws equal: the reference set is one repeated point.
    let g = run(2, 3, ok, 0.5).unwrap();
    assert_eq!(g.curve.stop, Some(Stop { k: 1, reason: StopReason::ReferenceZero(0) }));
    let stop = || true;
    assert_eq!(gap_statistic(&x, 3, 2, Scheme::PrincipalAxes, &mut |_, m, k| km(m, k), &mut |_, _| Ok(()), &stop), Err(Error::Cancelled));
    let fail = gap_statistic(&x, 3, 2, Scheme::Ranges, &mut |_, _, _| Err("no".into()), &mut |_, _| Ok(()), &go);
    assert_eq!(fail, Err(Error::Callback("no".into())));
    assert!(Matrix::new(1, 1, vec![f64::NAN]).is_err() && Matrix::new(1, 1, vec![f64::MAX]).is_err());
    assert!(Matrix::new(0, 1, vec![]).is_err() && Matrix::new(2, 1, vec![1.0]).is_err());
    assert!(Matrix::new(usize::MAX, usize::MAX, vec![]).is_err());
}

#[test]
fn kmeans_rules() {
    let mut r = Rng(40);
    // Far blobs are found.
    for c in 1..7 {
        let x = blobs(&mut r, c, 9, 3, 100.0);
        let l = km(&x, c).unwrap();
        for i in 0..x.rows() {
            for j in 0..x.rows() {
                assert_eq!(l[i] == l[j], i / 9 == j / 9);
            }
        }
    }
    // A converged result is a fixed point, uses k clusters, and equals the naive nearest-centre rule.
    for _ in 0..200 {
        let (n, p) = (2 + r.below(30), 1 + r.below(3));
        let x = uniform(&mut r, n, p);
        let k = 1 + r.below(n);
        let s = starts_from_uniforms(n, &(0..k).map(|_| r.unit()).collect::<Vec<_>>()).unwrap();
        let mut t = s.clone();
        t.sort();
        t.dedup();
        assert_eq!(t.len(), k);
        let m = lloyd(&x, &s, 1000, &go).unwrap();
        assert!(m.converged);
        let mut centre = vec![vec![0.0; p]; k];
        let size: Vec<usize> = (0..k).map(|c| m.labels.iter().filter(|&&l| l as usize == c).count()).collect();
        assert!(size.iter().all(|&s| s > 0));
        for i in 0..n {
            (0..p).for_each(|c| centre[m.labels[i] as usize][c] += x.data()[i * p + c] / size[m.labels[i] as usize] as f64);
        }
        for i in 0..n {
            let d = |c: usize| (0..p).map(|j| (x.data()[i * p + j] - centre[c][j]).powi(2)).sum::<f64>();
            assert!((0..k).all(|c| d(m.labels[i] as usize) <= d(c) + 1e-12));
        }
    }
    // Equal starts and equal points.
    let same = Matrix::new(6, 1, vec![2.0; 6]).unwrap();
    let m = lloyd(&same, &[0, 0, 5], 10, &go).unwrap();
    assert!(m.converged && m.labels == [0; 6]);
    let x = uniform(&mut r, 9, 2);
    let m = lloyd(&x, &[3, 3, 3], 100, &go).unwrap();
    assert_eq!((0..3).filter(|c| m.labels.contains(c)).count(), 3);
    assert_eq!(maximin_starts(&same, 6, 2, &go).unwrap().len(), 6);
    assert!(lloyd(&x, &[], 5, &go).is_err() && lloyd(&x, &[9], 5, &go).is_err() && lloyd(&x, &[0], 0, &go).is_err());
    assert!(maximin_starts(&x, 0, 0, &go).is_err() && maximin_starts(&x, 1, 9, &go).is_err());
    assert!(starts_from_uniforms(3, &[f64::NAN]).is_err() && starts_from_uniforms(3, &[0.0; 4]).is_err());
    assert_eq!(starts_from_uniforms(3, &[1.0; 3]).unwrap().len(), 3);
}
