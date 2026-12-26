//! The checks on their own: known good and broken inputs.
use rosenbrock_check::*;

#[test]
fn the_published_ros3p_passes_and_one_wrong_digit_does_not() {
    let q = ros3p_published();
    assert_eq!(violations(&q, 1e-13), vec![]);
    // its estimate sees only one of the two trees of order 3: nothing for y' = J y
    let lead = estimate_leading(&q, 3);
    assert!((lead[0][0].abs() - 1.0 / 3.0).abs() < 1e-14 && lead[0][1].abs() < 1e-14, "{lead:?}");
    for z in [-0.01, -1.0, -1e5, 0.5] {
        assert!(amplification(&q, (z, 0.0)).1[0].0.abs() < 1e-14);
    }
    let mut n = 0;
    for part in 0..5 {
        for i in 0..3 {
            for j in 0..3 {
                for digit in [1e-1, 1e-6, 1e-11] {
                    let mut b = q.clone();
                    let x = match part {
                        0 => &mut b.a[i][j],
                        1 => &mut b.c[i][j],
                        2 if i == 0 => &mut b.d[j],
                        3 if i == 0 => &mut b.m[j],
                        4 if i + j == 0 => &mut b.gamma,
                        _ => continue,
                    };
                    *x += digit;
                    assert!(!violations(&b, 1e-13).is_empty(), "{part} {i} {j} {digit}");
                    n += 1;
                }
            }
        }
    }
    assert_eq!(n, 75);
}

/// y' = -2 t y, one step by the formulas of the paper, then a run of two steps with errors planted.
#[test]
fn a_broken_run_is_refused() {
    let q = ros3p_published();
    let p = Problem {
        f: &|t, y| vec![-2.0 * t * y[0]],
        fy: &|t, _| vec![vec![-2.0 * t]],
        ft: &|_, y| vec![-2.0 * y[0]],
        mass: None,
        rtol: 1e-2,
        atol: vec![1e-2],
    };
    let (y1, e1) = step(&q, &p, 0.0, &[1.0], 0.1).unwrap();
    assert!((y1[0] - (-0.01f64).exp()).abs() < 1e-4);
    let (y2, e2) = step(&q, &p, 0.1, &y1, 0.125).unwrap();
    let t = [0.0, 0.1, 0.225];
    let y = vec![vec![1.0], y1, y2];
    let e = [e1, e2];
    let judge = |p: &Problem, t: &[f64], y: &[Vec<f64>], e: &[f64]| recheck(&q, p, 0.0, 0.225, &[1.0], &Run { t, y, error: e }, 1e-9);
    assert!(judge(&p, &t, &y, &e).is_ok());
    let mut bad = y.clone();
    bad[1][0] += 1e-9;
    assert!(judge(&p, &t, &bad, &e).is_err());
    assert!(judge(&p, &t, &y, &[e1, e2 * 1.001]).is_err());
    assert!(judge(&p, &t[..2], &y[..2], &e[..1]).is_err());
    assert!(judge(&p, &[0.0, 0.3, 0.225], &y, &e).is_err());
    // the same steps judged by a tolerance they don't meet
    let strict = Problem { rtol: 1e-6, atol: vec![1e-6], ..p };
    let e = [e1 * 1e4, e2 * 1e4];
    assert!(judge(&strict, &t, &y, &e).unwrap_err().contains("times the tolerance"));
    assert!(linear_solve(vec![vec![1.0, 2.0], vec![2.0, 4.0]], vec![1.0, 1.0]).is_none());
}
