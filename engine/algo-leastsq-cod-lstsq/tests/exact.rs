//! Solutions of least norm against exact rational ones (tests/exact_cases.txt, written by tools/gen_exact.py), at five scales.
mod common;
use common::*;
use cod_lstsq::*;
use lstsq_check as ck;

fn numbers(l: &str) -> Vec<f64> {
    l.split_whitespace().map(|x| f64::from_bits(u64::from_str_radix(x, 16).unwrap())).collect()
}
#[test]
fn against_exact_solutions() {
    let text = include_str!("exact_cases.txt");
    let mut it = text.lines().filter(|l| !l.starts_with('#'));
    let mut count = 0;
    let mut worst = 0.0f64;
    while let Some(h) = it.next() {
        let h: Vec<&str> = h.split_whitespace().collect();
        let [mm, n, r] = [1, 2, 3].map(|i| h[i].parse::<usize>().unwrap());
        let (a, b, x) = (numbers(it.next().unwrap()), numbers(it.next().unwrap()), numbers(it.next().unwrap()));
        let a = Mat::new(mm, n, a).unwrap();
        let b = Mat::new(mm, 1, b).unwrap();
        // the condition of the solution (Wedin): kappa + kappa^2 ||r|| / (||A|| ||x||), from the checker's singular values
        let s = ck::singular_values(&m(&a));
        let k = s[0].over(s[r - 1]);
        let xn = m(&Mat::new(n, 1, x.clone()).unwrap()).norm();
        for e in [0, -960, -500, 500, 960] {
            let two = |x: f64| x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
            let rule = if r < mm.min(n) { RankRule::Condition(1e-10) } else { RankRule::Condition(0.0) };
            let (y, rank) = lstsq_min_norm(&map(&a, two), &map(&b, two), rule, &never).unwrap();
            assert_eq!(rank.rank, r, "{h:?} 2^{e}");
            let d = m(&real(n, 1, |i, _| y.x.data()[i] - x[i])).norm();
            let res = ck::Ext::new(y.residual_norms[0], -e as i64);
            let cond = if xn == ck::Ext::ZERO { k } else { k + k * k * res.over(s[0].times(xn)) };
            let scale = if xn == ck::Ext::ZERO { m(&b).norm().times(ck::Ext::new(1.0 / s[0].over(ck::Ext::new(1.0, 0)), 0)) } else { xn };
            let err = d.over(scale) / (cond * f64::EPSILON);
            worst = worst.max(err);
            assert!(err < 20.0, "{h:?} 2^{e}: {err:e}, condition {cond:e}");
            count += 1;
        }
        // the pseudoinverse times b is the same solution
        let c = cod(&a, RankRule::Fixed(r), &never).unwrap();
        let p = c.pinv(&never).unwrap();
        let y = real(n, 1, |i, _| (0..mm).map(|j| p.get(i, j).unwrap() * b.data()[j]).sum());
        let d = m(&real(n, 1, |i, _| y.data()[i] - x[i])).norm();
        assert!(d.over(m(&p).norm().times(m(&b).norm())) < 50.0 * k * f64::EPSILON, "{h:?}");
    }
    println!("{count} solutions, worst error {worst:.2} of condition x 2^-52");
    assert!(count >= 500);
}
#[test]
fn the_entrys_cases() {
    let solve = |mm, n, a: &[f64], b: &[f64]| {
        let (x, r) = lstsq_min_norm(&Mat::from_row_major(mm, n, a).unwrap(), &Mat::new(mm, 1, b.to_vec()).unwrap(), RankRule::default_for(mm, n), &never).unwrap();
        (x.x.into_data(), r.rank)
    };
    let near = |x: &[f64], y: &[f64]| x.iter().zip(y).all(|(x, y)| (x - y).abs() < 1e-14);
    let (x, r) = solve(2, 2, &[1.0, 1.0, 1.0, 1.0], &[1.0, 3.0]);
    assert!(r == 1 && near(&x, &[1.0, 1.0]));
    let (x, r) = solve(1, 3, &[1.0, 2.0, 2.0], &[9.0]);
    assert!(r == 1 && near(&x, &[1.0, 2.0, 2.0]));
}
#[test]
fn penrose() {
    let mut g = Rng(6);
    for (mm, n, r) in [(6, 4, 4), (6, 4, 2), (4, 7, 3), (45, 38, 34), (5, 5, 0)] {
        let a = int_rank::<Z>(&mut g, mm, n, r);
        let p = cod(&a, RankRule::default_for(mm, n), &never).unwrap().pinv(&never).unwrap();
        let mul = |a: &Mat<Z>, b: &Mat<Z>| mat(a.rows(), b.cols(), |i, j| (0..a.cols()).fold(Z::default(), |s, k| s + a.get(i, k).unwrap() * b.get(k, j).unwrap()));
        let close = |x: &Mat<Z>, y: &Mat<Z>| {
            let d = mat(x.rows(), x.cols(), |i, j| x.get(i, j).unwrap() - y.get(i, j).unwrap());
            let (d, s) = (m(&d).norm(), m(y).norm());
            d.over(s) < 1e-11
        };
        let h = |x: &Mat<Z>| mat(x.cols(), x.rows(), |i, j| x.get(j, i).unwrap().conj());
        let (ap, pa) = (mul(&a, &p), mul(&p, &a));
        assert!(close(&mul(&ap, &a), &a) && close(&mul(&pa, &p), &p) && close(&h(&ap), &ap) && close(&h(&pa), &pa));
    }
}
