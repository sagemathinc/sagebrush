//! Problems whose answer is known from a formula.
mod common;
use common::*;
use nu_cone_socp_ipm::*;

#[test]
fn distance_to_an_affine_set() {
    // min ||x - p|| with a1'x = 1, a2'x = 2 in R^3; formula: r'(AA')^-1 r with r = b - Ap
    let (a1, a2, q) = ([1.0, 2.0, -1.0], [0.0, 1.0, 3.0], [3.0, -1.0, 2.0]);
    let d = |a: &[f64; 3], b: &[f64; 3]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
    let (r1, r2) = (1.0 - d(&a1, &q), 2.0 - d(&a2, &q));
    let (g11, g12, g22) = (d(&a1, &a1), d(&a1, &a2), d(&a2, &a2));
    let val = ((r1 * r1 * g22 - 2.0 * r1 * r2 * g12 + r2 * r2 * g11) / (g11 * g22 - g12 * g12)).sqrt();
    let p = prob(
        &[1.0, 0.0, 0.0, 0.0],
        &[&[-1.0, 0.0, 0.0, 0.0], &[0.0, -1.0, 0.0, 0.0], &[0.0, 0.0, -1.0, 0.0], &[0.0, 0.0, 0.0, -1.0]],
        &[0.0, -q[0], -q[1], -q[2]],
        &[Cone::Soc(4)],
        &[&[0.0, a1[0], a1[1], a1[2]], &[0.0, a2[0], a2[1], a2[2]]],
        &[1.0, 2.0],
    );
    assert_value(&run(&p), val, 1e-8);
}

#[test]
fn least_norm_on_a_hyperplane() {
    for n in [1usize, 2, 5, 49, 60, 400] {
        let a: Vec<f64> = (0..n).map(|i| ((i * 7 % 11) as f64) - 4.5).collect();
        let t: Vec<_> = (0..=n).map(|i| (i, i, -1.0)).collect();
        let e: Vec<_> = (0..n).map(|i| (0, i + 1, a[i])).collect();
        let mut c = vec![0.0; n + 1];
        c[0] = 1.0;
        let p = Problem {
            c,
            g: Csc::from_triplets(n + 1, n + 1, &t).unwrap(),
            h: vec![0.0; n + 1],
            a: Csc::from_triplets(1, n + 1, &e).unwrap(),
            b: vec![1.0],
            cones: vec![Cone::Soc(n + 1)],
        };
        assert_value(&run(&p), 1.0 / a.iter().map(|x| x * x).sum::<f64>().sqrt(), 1e-8);
    }
}

/// min sum of t_i with (t_i, x - p_i) in Q_3
fn fermat_weber(pts: &[[f64; 2]]) -> Problem {
    let k = pts.len();
    let (mut t, mut h) = (vec![], vec![]);
    for (i, p) in pts.iter().enumerate() {
        t.extend([(3 * i, i, -1.0), (3 * i + 1, k, -1.0), (3 * i + 2, k + 1, -1.0)]);
        h.extend([0.0, -p[0], -p[1]]);
    }
    let mut c = vec![1.0; k + 2];
    c[k..].fill(0.0);
    Problem { c, g: Csc::from_triplets(3 * k, k + 2, &t).unwrap(), h, a: Csc::zeros(0, k + 2), b: vec![], cones: vec![Cone::Soc(3); k] }
}

#[test]
fn fermat_weber_points() {
    let q = 3f64.sqrt();
    let s = run(&fermat_weber(&[[0.0, 0.0], [1.0, 0.0], [0.5, q / 2.0]]));
    assert_value(&s, q, 1e-8);
    assert!((s.x[3] - 0.5).abs() < 1e-5 && (s.x[4] - q / 6.0).abs() < 1e-5);
    // an angle above 120 degrees: the optimum is that vertex, where the cone's apex is active
    let s = run(&fermat_weber(&[[0.0, 0.0], [1.0, 0.1], [-1.0, 0.1]]));
    assert_value(&s, 2.0 * 1.01f64.sqrt(), 1e-8);
    // collinear points: every point between the middle two is optimal
    let s = run(&fermat_weber(&[[0.0, 0.0], [1.0, 1.0], [2.0, 2.0], [5.0, 5.0]]));
    assert_value(&s, 6.0 * 2f64.sqrt(), 1e-8);
}

#[test]
fn smallest_enclosing_circle() {
    // min r with (r, x - p_i) in Q_3
    let pts = [[0.0, 0.0], [4.0, 0.0], [0.0, 3.0], [1.0, 1.0], [2.0, 1.0]];
    let (mut t, mut h) = (vec![], vec![]);
    for (i, p) in pts.iter().enumerate() {
        t.extend([(3 * i, 0, -1.0), (3 * i + 1, 1, -1.0), (3 * i + 2, 2, -1.0)]);
        h.extend([0.0, -p[0], -p[1]]);
    }
    let p = Problem { c: vec![1.0, 0.0, 0.0], g: Csc::from_triplets(15, 3, &t).unwrap(), h, a: Csc::zeros(0, 3), b: vec![], cones: vec![Cone::Soc(3); 5] };
    let s = run(&p);
    assert_value(&s, 2.5, 1e-8); // the right angle: the hypotenuse is a diameter
    // the radius grows with the square of an error of the centre
    assert!((s.x[1] - 2.0).abs() < 1e-3 && (s.x[2] - 1.5).abs() < 1e-3);
}

#[test]
fn robust_linear_constraint() {
    // max x1 + x2 with a'x + r ||x|| <= 1, a = (1, 1): x = t(1, 1), 2t + r sqrt(2) t = 1
    let r = 0.5;
    let p = prob(&[-1.0, -1.0], &[&[1.0, 1.0], &[-r, 0.0], &[0.0, -r]], &[1.0, 0.0, 0.0], &[Cone::Soc(3)], &[], &[]);
    assert_value(&run(&p), -2.0 / (2.0 + r * 2f64.sqrt()), 1e-8);
}

#[test]
fn basis_pursuit_with_a_ball() {
    // min |x1| + |x2| with ||x - (3, 1)|| <= 1. Optimality: x - q = -(1, 1)/sqrt(2) if both stay positive.
    let mut g: Vec<Vec<f64>> = vec![];
    for i in 0..2 {
        for sg in [1.0, -1.0] {
            let mut r = vec![0.0; 4];
            (r[i], r[2 + i]) = (sg, -1.0);
            g.push(r);
        }
    }
    g.extend([vec![0.0; 4], vec![-1.0, 0.0, 0.0, 0.0], vec![0.0, -1.0, 0.0, 0.0]]);
    let g: Vec<&[f64]> = g.iter().map(|r| &r[..]).collect();
    let p = prob(&[0.0, 0.0, 1.0, 1.0], &g, &[0.0, 0.0, 0.0, 0.0, 1.0, -3.0, -1.0], &[Cone::NonNeg(4), Cone::Soc(3)], &[], &[]);
    assert_value(&run(&p), 4.0 - 2f64.sqrt(), 1e-8);
}

#[test]
fn rotated_cone_geometric_mean() {
    // min u + 3v with 2uv >= w^2, w = 2: 2 sqrt(3 * 2)
    let p = prob(&[1.0, 3.0, 0.0], &[&[-1.0, 0.0, 0.0], &[0.0, -1.0, 0.0], &[0.0, 0.0, -1.0]], &[0.0; 3], &[Cone::Rotated(3)], &[&[0.0, 0.0, 1.0]], &[2.0]);
    let s = run(&p);
    assert_value(&s, 2.0 * 6f64.sqrt(), 1e-8);
    assert!((s.x[0] - 6f64.sqrt()).abs() < 1e-4);
    // Rotated(2) is the quadrant
    let p = prob(&[1.0, 1.0], &[&[-1.0, 0.0], &[0.0, -1.0]], &[-2.0, -3.0], &[Cone::Rotated(2)], &[], &[]);
    assert_value(&run(&p), 5.0, 1e-8);
}

#[test]
fn complementary_pairs() {
    let mut r = Rng(2);
    for i in 0..1500 {
        let n = 1 + r.below(30);
        let m = n + r.below(2 * n + 2);
        let pa = r.below(n / 3 + 1);
        let (p, v) = known_pair(&mut r, n, m, pa, [0.15, 0.4, 1.0][i % 3]);
        let s = run(&p);
        if s.status != Status::Optimal {
            // allowed only as the honest weaker statement, and rarely: counted in RESULTS.md
            assert!(s.status == Status::NearlyOptimal, "{i}: {s:?}");
            eprintln!("{i}: {:?}", s.status);
        }
        assert!((s.primal_objective - v).abs() <= 1e-6 * (1.0 + v.abs()), "{i}: {} {v}", s.primal_objective);
    }
}
