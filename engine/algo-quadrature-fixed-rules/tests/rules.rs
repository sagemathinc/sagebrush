//! Published values, long lines, options, errors, limits. Where no source is named, the number is exact by hand, or was computed with
//! mpmath (40 digits) by check/check.py's functions.
use quad_fixed_rules::*;
use std::cell::Cell;

const NO: &dyn Fn() -> bool = &|| false;
const INF: f64 = f64::INFINITY;

fn one<'a>(y: &'a [f64], n: &'a [usize; 1]) -> Samples<'a> {
    Samples::line(y, n)
}
fn simp(y: &[f64], x: &[f64], r: Repeated) -> Result<Vec<f64>, Error> {
    simpson(&one(y, &[y.len()]), Spacing::Points(x), r, NO)
}
fn near(a: f64, b: f64, rel: f64) {
    assert!(a == b || (a - b).abs() <= rel * b.abs(), "{a:?} {b:?}");
}

#[test]
fn matlab_documentation() {
    // MathWorks, documentation of trapz and cumtrapz, R2026b: the examples
    let y = [1.0, 4.0, 9.0, 16.0, 25.0];
    assert_eq!(matlab::trapz(None, &y, &[1, 5], None, NO).unwrap(), (vec![42.0], vec![1, 1]));
    assert_eq!(matlab::cumtrapz(None, &y, &[1, 5], None, NO).unwrap(), (vec![0.0, 2.5, 9.0, 21.5, 42.0], vec![1, 5]));
    let x = [1.0, 2.5, 7.0, 10.0];
    let rows = [[5.2, 7.7, 9.6, 13.2], [4.8, 7.0, 10.5, 14.5], [4.9, 6.5, 10.2, 13.8]];
    let y: Vec<f64> = (0..4).flat_map(|j| (0..3).map(move |i| rows[i][j])).collect();
    let (q, size) = matlab::trapz(Some(&x), &y, &[3, 4], Some(2), NO).unwrap();
    assert_eq!(size, [3, 1]);
    for (q, w) in q.iter().zip([82.8, 85.725, 82.125]) {
        near(*q, w, 3e-16);
    }
    let (q, size) = matlab::cumtrapz(Some(&x), &y, &[3, 4], Some(2), NO).unwrap();
    assert_eq!(size, [3, 4]);
    for (q, w) in q.iter().zip([0.0, 0.0, 0.0, 9.675, 8.85, 8.55, 48.6, 48.225, 46.125, 82.8, 85.725, 82.125]) {
        near(*q, w, 3e-16);
    }
}

#[test]
fn matlab_dimensions() {
    let y: Vec<f64> = (1..=24).map(|k| (k * k) as f64).collect();
    // (the first size that isn't 1; a scalar X multiplies)
    let (q, s) = matlab::trapz(Some(&[2.0]), &y, &[1, 2, 3, 4], None, NO).unwrap();
    assert_eq!((s, q[0], q[1], q.len()), (vec![1, 1, 3, 4], 5.0, 25.0, 12));
    // third dimension, by hand: (1 + 2 * 9 + 25)/2 = 22
    let (q, s) = matlab::trapz(None, &y, &[1, 2, 3, 4], Some(3), NO).unwrap();
    assert_eq!((s, q[0], q.len()), (vec![1, 2, 1, 4], 22.0, 8));
    let (q, s) = matlab::cumtrapz(None, &y, &[1, 2, 3, 4], Some(3), NO).unwrap();
    assert_eq!((s, &q[..6]), (vec![1, 2, 3, 4], &[0.0, 0.0, 5.0, 10.0, 22.0, 36.0][..]));
    // beyond the array's dimensions: zeros of Y's size
    assert_eq!(matlab::trapz(None, &y, &[4, 6], Some(3), NO).unwrap(), (vec![0.0; 24], vec![4, 6]));
    assert_eq!(matlab::cumtrapz(None, &y, &[4, 6], Some(9), NO).unwrap(), (vec![0.0; 24], vec![4, 6]));
    // there X can only be one number (or one point)
    assert_eq!(matlab::trapz(Some(&[3.0]), &[1.0, 2.0], &[1, 2], Some(5), NO).unwrap(), (vec![0.0; 2], vec![1, 2]));
    for x in [&[1.0, 2.0][..], &[]] {
        assert_eq!(matlab::trapz(Some(x), &[1.0, 2.0], &[1, 2], Some(5), NO), Err(Error::Shape));
        assert_eq!(matlab::cumtrapz(Some(x), &[1.0, 2.0], &[1, 2], Some(5), NO), Err(Error::Shape));
    }
    assert_eq!(matlab::trapz(None, &[7.0], &[1, 1], None, NO).unwrap(), (vec![0.0], vec![1, 1]));
    assert_eq!(matlab::trapz(None, &[], &[0, 3], None, NO).unwrap(), (vec![0.0; 3], vec![1, 3]));
    assert_eq!(matlab::cumtrapz(None, &[], &[0, 3], None, NO).unwrap(), (vec![], vec![0, 3]));
    // 0-by-0: our reading of the documentation's rule (SPEC.md), not asked of MATLAB
    assert_eq!(matlab::trapz(None, &[], &[0, 0], None, NO).unwrap(), (vec![], vec![1, 0]));
    assert_eq!(matlab::cumtrapz(None, &[], &[0, 0], None, NO).unwrap(), (vec![], vec![0, 0]));
    assert_eq!(matlab::trapz(None, &y, &[4, 6], Some(0), NO), Err(Error::Shape));
    assert_eq!(matlab::trapz(None, &y, &[24], None, NO), Err(Error::Shape));
    assert_eq!(matlab::cumtrapz(None, &y, &[4, 5], None, NO), Err(Error::Shape));
    assert_eq!(matlab::trapz(Some(&[1.0, 2.0]), &y, &[4, 6], None, NO), Err(Error::Shape));
    assert_eq!(matlab::cumtrapz(Some(&[1.0, 2.0]), &[], &[0, 3], None, NO), Err(Error::Shape));
}

#[test]
fn long_lines() {
    // whole numbers: every term and every sum is exact, so the answers are too
    let f = |k: i64| (k * 37 % 101 - 50) as f64;
    for n in [4097usize, 10000, 40003] {
        let y: Vec<f64> = (0..n as i64).map(f).collect();
        let x: Vec<f64> = (0..n as i64).map(|k| (3 * k + k % 2) as f64).collect();
        let shape = [n];
        let s = Samples { y: &y, shape: &shape, axis: -1 };
        let twice = |i: usize, points: bool| ((if points { x[i + 1] - x[i] } else { 1.0 }) * (y[i] + y[i + 1])) as i64;
        for points in [false, true] {
            let sp = if points { Spacing::Points(&x) } else { Spacing::Step(1.0) };
            let sums: Vec<f64> = (0..n - 1).scan(0i64, |t, i| { *t += twice(i, points); Some(*t as f64 / 2.0) }).collect();
            assert_eq!(trapezoid(&s, sp, NO).unwrap(), [sums[n - 2]]);
            assert_eq!(cumulative_trapezoid(&s, sp, false, NO).unwrap(), sums);
        }
        // Simpson with step 12: 4 (y0 + 4 y1 + y2) for a pair, 5 a + 8 b - c for one interval
        let pair = |i: usize| 4 * (y[i] + 4.0 * y[i + 1] + y[i + 2]) as i64;
        let mut t: i64 = (0..(n - 1) / 2).map(|i| pair(2 * i)).sum();
        if n % 2 == 0 {
            t += (5.0 * y[n - 1] + 8.0 * y[n - 2] - y[n - 3]) as i64;
        }
        assert_eq!(simpson(&s, Spacing::Step(12.0), Repeated::Refuse, NO).unwrap(), [t as f64]);
        let c = cumulative_simpson(&s, Spacing::Step(12.0), None, NO).unwrap();
        assert_eq!((c.len(), c[n - 2], c[4095]), (n - 1, t as f64, (0..2048).map(|i| pair(2 * i)).sum::<i64>() as f64));
        // the same through points
        let x: Vec<f64> = (0..n).map(|k| 12.0 * k as f64).collect();
        assert_eq!(simpson(&s, Spacing::Points(&x), Repeated::Refuse, NO).unwrap(), [t as f64]);
        near(cumulative_simpson(&s, Spacing::Points(&x), None, NO).unwrap()[n - 2], t as f64, 0.0);
    }
    // Romberg is exact for x^3 from the second column on
    let y: Vec<f64> = (0..=16384).map(|k| (k as f64).powi(3)).collect();
    let t = romb_table(&y, 0.5, NO).unwrap();
    let want = 2f64.powi(53);
    assert_eq!((t.len(), t[1][1], t[14][3], t[14][14]), (15, want, want, want));
    assert_eq!(t[0][0], 2f64.powi(54));
    assert_eq!(romb(&one(&y, &[16385]), &[0.5], NO).unwrap(), [want]);
    // steps for each line, along the first axis: 0, 1, 8 and 1, 1, 1
    let r = romb(&Samples { y: &[0.0, 1.0, 1.0, 1.0, 8.0, 1.0], shape: &[3, 2], axis: 0 }, &[1.0, 0.25], NO);
    assert_eq!(r.unwrap(), [4.0, 0.5]);
}

#[test]
fn cancellation_and_size() {
    // 1e16 + 1 - 1e16: a plain sum of doubles gives 0 or 2
    let y = [1e16, 1e16, 1.0, -1e16, -1e16, 0.0];
    assert_eq!(trapezoid(&one(&y, &[6]), Spacing::Step(1.0), NO).unwrap(), [1.0 - 5e15]);
    // sums and products beyond the doubles, results inside
    let y = [1.7e308, 1.7e308, 1.7e308];
    let t = |h: f64| trapezoid(&one(&y, &[3]), Spacing::Step(h), NO).unwrap()[0];
    near(t(0.25), 0.85e308, 2e-16);
    assert_eq!(t(0.6), INF);
    let far = [-1.7e308, 1.7e308];
    near(trapezoid(&one(&[1e-10, 1e-10], &[2]), Spacing::Points(&far), NO).unwrap()[0], 3.4e298, 2e-16);
    near(simp(&[1e-10; 3], &[-1.7e308, 0.0, 1.7e308], Repeated::Refuse).unwrap()[0], 3.4e298, 2e-16);
    let c = cumulative_trapezoid(&one(&y, &[3]), Spacing::Step(1.0), true, NO).unwrap();
    assert_eq!(c, [0.0, 1.7e308, INF]);
    // a result among the subnormals: 3 units, and 1.5 units rounded to even
    let u = f64::from_bits(1);
    assert_eq!(trapezoid(&one(&[u, 5.0 * u], &[2]), Spacing::Step(1.0), NO).unwrap(), [3.0 * u]);
    assert_eq!(trapezoid(&one(&[u, 2.0 * u], &[2]), Spacing::Step(1.0), NO).unwrap(), [2.0 * u]);
    // steps so different that the parabola's terms are beyond the doubles
    let r = simp(&[1.0, 0.0, 0.0], &[0.0, 1e-305, 1.0], Repeated::Refuse).unwrap()[0];
    near(r, -1.0 / 6.0 * 1e305, 3e-16);
    // steps beyond 2^100 either way
    for h in [1e200, 1e-200] {
        assert_eq!(trapezoid(&one(&[1.0, 1.0, 1.0], &[3]), Spacing::Step(h), NO).unwrap(), [2.0 * h]);
        assert_eq!(cumulative_simpson(&one(&[1.0; 3], &[3]), Spacing::Step(h), None, NO).unwrap(), [h, 2.0 * h]);
    }
}

#[test]
fn both_ends_of_the_doubles() {
    // (more of these, with answers by exact fractions, are in fixed.txt)
    let refuse = Repeated::Refuse;
    // y = 3 x, so the integral is 3/2 4^500; a step of 1.4 2^-574 beside it
    let (t, b) = (1.4 * 2f64.powi(-574), 2f64.powi(500));
    assert_eq!(simp(&[0.0, 3.0 * t, 3.0 * b], &[0.0, t, b], refuse).unwrap(), [1.5 * b * b]);
    // different points stay different, whatever stands beside them (LikeScipy)
    for d in [1e-30, 1e-20, 5e-324] {
        assert_eq!(simp(&[1.0; 5], &[0.0, d, 1e300, 1e300, 1e300], Repeated::LikeScipy).unwrap(), [1e300]);
    }
    // almost back at the start: -1e305/12 (exact fractions: -8.33..e303)
    assert_eq!(simp(&[1.0, 1.0, 2.0, 1.5], &[-1.0, 0.0, 1.0, 1e-305], refuse).unwrap(), [-8.333333333333333e303]);
    // `initial` brings the sum back among the doubles: equal steps, points, a cumulative line of 2, and where nothing brings it back
    let c = |y: &[f64], sp: Spacing, i: f64| cumulative_simpson(&one(y, &[y.len()]), sp, Some(&[i]), NO).unwrap();
    let m = 1.5e308;
    assert_eq!(c(&[m; 3], Spacing::Step(1.0), -m), [-m, 0.0, m]);
    assert_eq!(c(&[m; 3], Spacing::Points(&[0.0, 1.0, 2.0]), -m), [-m, 0.0, m]);
    assert_eq!(c(&[m; 2], Spacing::Step(1.5), -m), [-m, 0.5 * m]);
    assert_eq!(c(&[1e308; 5], Spacing::Step(0.5), -1e308), [-1e308, -5e307, 0.0, 5e307, 1e308]);
    assert_eq!(c(&[m; 3], Spacing::Step(1.0), 0.0), [0.0, m, INF]);
    // MAX + half its last place less a little is MAX, not infinity: the low word counts
    let h = 2f64.powi(970);
    assert_eq!(c(&[h * (1.0 - f64::EPSILON); 2], Spacing::Step(1.0), f64::MAX), [f64::MAX; 2]);
    assert_eq!(c(&[h; 2], Spacing::Step(1.0), f64::MAX), [f64::MAX, INF]);
    // an infinite `initial`, also beside a sum that is beyond the doubles
    assert_eq!(c(&[m; 3], Spacing::Step(3.0), -INF), [-INF; 3]);
    assert!(c(&[m; 3], Spacing::Step(3.0), f64::NAN).iter().all(|v| v.is_nan()));
    // tiny first steps in a cumulative line: 7/6 and 16/3
    let r = cumulative_simpson(&one(&[1.0, 2.0, 7.0, 3.0], &[4]), Spacing::Points(&[0.0, 1e-170, 2e-170, 1.0]), None, NO).unwrap();
    near(r[0], 7.0 / 6.0 * 1e-170, 3e-16);
    near(r[1], 16.0 / 3.0 * 1e-170, 3e-16);
    // Romberg: 4/3 of a small number between two huge ones that cancel, and beside a huge step
    assert_eq!(romb(&one(&[1e308, 3e-300, -1e308], &[3]), &[1.0], NO).unwrap(), [4e-300]);
    assert_eq!(romb(&one(&[f64::MAX; 3], &[3]), &[0.25], NO).unwrap(), [0.5 * f64::MAX]);
    assert_eq!(romb_table(&[1e-300, 1e-300], 1e300, NO).unwrap(), [[1.0]]);
}

#[test]
fn far_below_one() {
    // samples of about 2^-386 on steps of 2^-152 beside 2^92: the parabola's term is about 2^-1021, products on the way are smaller,
    // and in plain double-words lose bits that count. The values: exact fractions (check/check.py), rounded; the plain way gives the
    // next double
    let p = |k: i32| 2f64.powi(k);
    let x = [1.3125930035505464 * p(-100), 1.3125930035505475 * p(-100), 1.6053880060762464 * p(91)];
    let y = 1.0003820614598047 * p(-386);
    let want = -1.0108219011964705 * p(-1021);
    let c = cumulative_simpson(&one(&[0.0, 0.0, y], &[3]), Spacing::Points(&x), None, NO).unwrap();
    assert_eq!(c[0], want);
    // the same term as the last interval of `simpson`, after a pair that goes there and back
    assert_eq!(simp(&[0.0, -y, 0.0, 0.0], &[x[0], x[2], x[0], x[1]], Repeated::Refuse).unwrap(), [-want]);
}

#[test]
fn one_sample() {
    // no interval: 0, and never -0, whatever the sample and the step are
    for v in [3.0, INF, f64::NAN] {
        for h in [1.0, f64::NAN, INF] {
            for r in [trapezoid(&one(&[v], &[1]), Spacing::Step(h), NO), simpson(&one(&[v], &[1]), Spacing::Step(h), Repeated::Refuse, NO)] {
                assert_eq!(r.unwrap()[0].to_bits(), 0);
            }
        }
    }
}

#[test]
fn one_sample_of_an_array() {
    // 0 for each line, whatever the array's shape is (SciPy 1.18.1's simpson gives an empty array for the shapes (1, 1) and (1, 1, 1)
    // with x along the last axis: SPEC.md, "Differences")
    for shape in [&[1usize][..], &[1, 1], &[1, 1, 1]] {
        let s = Samples { y: &[5.0], shape, axis: -1 };
        for sp in [Spacing::Step(2.0), Spacing::Steps(&[2.0]), Spacing::Points(&[2.0]), Spacing::PointsEach(&[2.0])] {
            assert_eq!(simpson(&s, sp, Repeated::Refuse, NO).unwrap(), [0.0]);
            assert_eq!(simpson(&s, sp, Repeated::LikeScipy, NO).unwrap(), [0.0]);
            assert_eq!(trapezoid(&s, sp, NO).unwrap(), [0.0]);
            assert_eq!(cumulative_simpson(&s, sp, Some(&[7.0]), NO).unwrap(), [7.0]);
            assert_eq!(cumulative_trapezoid(&s, sp, true, NO).unwrap(), [0.0]);
            assert!(cumulative_trapezoid(&s, sp, false, NO).unwrap().is_empty());
        }
    }
    // two samples: no parabola, so points may descend or be equal
    let s = Samples { y: &[1.0, 3.0], shape: &[2], axis: 0 };
    for (x, w) in [([5.0, 2.0], -6.0), ([5.0, 5.0], 0.0)] {
        assert_eq!(cumulative_simpson(&s, Spacing::Points(&x), None, NO).unwrap(), [w]);
        assert_eq!(cumulative_trapezoid(&s, Spacing::Points(&x), false, NO).unwrap(), [w]);
    }
}

#[test]
fn infinite_and_nan() {
    // as SciPy 1.18.1 (asked)
    let x = [0.0, 1.0, 2.5, 4.0];
    for (y, trap, simpson) in [([INF, 1.0, 2.0, 0.0], INF, INF), ([1.0, INF, 2.0, 0.0], INF, f64::NAN), ([1.0, 2.0, INF, -INF], f64::NAN, f64::NAN), ([f64::NAN, 1.0, 1.0, 1.0], f64::NAN, f64::NAN)] {
        let t = trapezoid(&one(&y, &[4]), Spacing::Points(&x), NO).unwrap()[0];
        let s = simp(&y, &x, Repeated::Refuse).unwrap()[0];
        assert!(t == trap || t.is_nan() && trap.is_nan());
        assert!(s == simpson || s.is_nan() && simpson.is_nan(), "{y:?} {s}");
    }
    // the first weight, 2 - 3, is negative
    assert_eq!(simp(&[INF, 1.0, 2.0], &[0.0, 1.0, 4.0], Repeated::Refuse).unwrap(), [-INF]);
    // so is the last one here; an infinite middle sample, steps either way; the last interval of an even number
    assert_eq!(simp(&[1.0, 2.0, INF], &[0.0, 3.0, 4.0], Repeated::Refuse).unwrap(), [-INF]);
    for h in [1.0, -1.0] {
        assert_eq!(simpson(&one(&[1.0, INF, 2.0], &[3]), Spacing::Step(h), Repeated::Refuse, NO).unwrap(), [h * INF]);
    }
    assert_eq!(simp(&[1.0, 1.0, INF, 1.0], &[0.0, 1.0, 2.0, 3.0], Repeated::Refuse).unwrap(), [INF]);
    let c = cumulative_trapezoid(&one(&[1.0, 3.0, INF, 0.0], &[4]), Spacing::Step(1.0), false, NO).unwrap();
    assert_eq!(c, [2.0, INF, INF]);
    let c = cumulative_simpson(&one(&[1.0, 2.0, 4.0, 1.0, INF], &[5]), Spacing::Step(3.0), Some(&[1.0]), NO).unwrap();
    assert_eq!(c[..3], [1.0, 1.0 + 17.0 / 4.0, 14.0]);
    assert!(c[3] == -INF && c[4].is_nan());
    // finite data with unequal steps beside a NaN: Cartwright's (8) in doubles; x^2 on 0, 1, 3
    let c = cumulative_simpson(&one(&[0.0, 1.0, 9.0, f64::NAN, 1.0], &[5]), Spacing::Points(&[0.0, 1.0, 3.0, 4.0, 5.0]), None, NO).unwrap();
    near(c[0], 1.0 / 3.0, 1e-15);
    near(c[1], 9.0, 1e-15);
    assert!(c[2].is_nan() && c[3].is_nan());
    let t = romb_table(&[1.0, INF, 1.0], 2.0, NO).unwrap();
    assert_eq!((t[0][0], t[1][0], t[1][1]), (4.0, INF, INF));
    assert!(romb(&one(&[1.0, 2.0], &[2]), &[f64::NAN], NO).unwrap()[0].is_nan());
    // the finite entries of a table with an infinite sample, by hand: 2 * 4 (0 + 4)/2, 2 * 2 ((0 + 4)/2 + 2), (4 * 16 - 16)/3
    let t = romb_table(&[0.0, INF, 2.0, 3.0, 4.0], 2.0, NO).unwrap();
    assert_eq!((t[0][0], t[1][0], t[1][1]), (16.0, 16.0, 16.0));
    // the same with 1 for 0 and 5 for 2: 20, 2 * 2 (5/2 + 5) = 30, (4 * 30 - 20)/3 = 100/3
    let t = romb_table(&[1.0, INF, 5.0, 3.0, 4.0], 2.0, NO).unwrap();
    assert_eq!((t[0][0], t[1][0]), (20.0, 30.0));
    near(t[1][1], 100.0 / 3.0, 3e-16);
    assert!(t[2].iter().all(|v| *v == INF));
}

#[test]
fn equal_points() {
    // SciPy 1.18.1's values (asked): 2/3 and 1/3; the others by SPEC.md's rule
    let l = Repeated::LikeScipy;
    near(simp(&[1.0; 3], &[0.0, 0.0, 1.0], l).unwrap()[0], 2.0 / 3.0, 2e-16);
    near(simp(&[1.0; 4], &[0.0, 0.0, 0.0, 1.0], l).unwrap()[0], 1.0 / 3.0, 2e-16);
    near(simp(&[1.0, 5.0, 2.0], &[0.0, 2.0, 2.0], l).unwrap()[0], 2.0, 2e-16);
    // a sound pair, 3 y = 0 .. 6 of x^2 on 0, 1, 3 = 9, then the last interval: of no length, and x_1 = x_3
    near(simp(&[0.0, 1.0, 9.0, 5.0], &[0.0, 1.0, 3.0, 3.0], l).unwrap()[0], 9.0, 2e-16);
    near(simp(&[0.0, 1.0, 9.0, 5.0], &[0.0, 1.0, 3.0, 1.0], l).unwrap()[0], 9.0 - 6.0, 4e-16);
    for x in [[0.0, 0.0, 1.0, 2.0], [0.0, 1.0, 1.0, 2.0], [0.0, 1.0, 2.0, 2.0], [0.0, 1.0, 2.0, 1.0]] {
        assert_eq!(simp(&[1.0; 4], &x, Repeated::Refuse), Err(Error::RepeatedPoints(0)));
    }
    // the same infinity twice: refused all the same; SciPy's rule makes NaN of it
    assert_eq!(simp(&[1.0, 2.0, 3.0], &[0.0, INF, INF], Repeated::Refuse), Err(Error::RepeatedPoints(0)));
    assert!(simp(&[1.0, 2.0, 3.0], &[0.0, INF, INF], l).unwrap()[0].is_nan());
    let s = [1.0, 2.0, 3.0];
    assert_eq!(cumulative_simpson(&one(&s, &[3]), Spacing::Points(&[0.0, INF, INF]), None, NO), Err(Error::NotIncreasing(0)));
    // a step 0 is no equal point: 0
    assert_eq!(simpson(&one(&s, &[3]), Spacing::Step(0.0), Repeated::Refuse, NO).unwrap(), [0.0]);
    assert_eq!(cumulative_simpson(&one(&s, &[3]), Spacing::Step(0.0), None, NO).unwrap(), [0.0; 2]);
    // no special case: there and back
    assert_eq!(simp(&[1.0, 2.0, 1.0], &[0.0, 1.0, 0.0], Repeated::Refuse).unwrap(), [0.0]);
    assert_eq!(simp(&[1.0, 2.0], &[1.0, 1.0], Repeated::Refuse).unwrap(), [0.0]);
    let two = Samples { y: &[1.0; 6], shape: &[2, 3], axis: 1 };
    let x = [0.0, 1.0, 2.0, 0.0, 1.0, 1.0];
    assert_eq!(simpson(&two, Spacing::PointsEach(&x), Repeated::Refuse, NO), Err(Error::RepeatedPoints(1)));
    assert_eq!(cumulative_simpson(&two, Spacing::PointsEach(&x), None, NO), Err(Error::NotIncreasing(1)));
    // equal points in one line only: the sound line keeps its parabola (SciPy 1.18.1, asked: 2 and 2/3)
    let r = simpson(&two, Spacing::PointsEach(&[0.0, 1.0, 2.0, 0.0, 0.0, 1.0]), l, NO).unwrap();
    assert_eq!(r[0], 2.0);
    near(r[1], 2.0 / 3.0, 2e-16);
}

#[test]
fn many_lines() {
    // y = i^2 j on 3 x 40 (and twice behind each other): along i the trapezoid is 3 j, with the points 0, 1, 3 it is 5.5 j
    let y: Vec<f64> = (0..240).map(|k| ((k / 40 % 3) * (k / 40 % 3) * (k % 40)) as f64).collect();
    let s = Samples { y: &y, shape: &[2, 3, 40], axis: 1 };
    let each: Vec<f64> = (0..240).map(|k| [0.0, 1.0, 3.0][k / 40 % 3]).collect();
    for (sp, f) in [(Spacing::Step(1.0), 3.0), (Spacing::Points(&[0.0, 1.0, 3.0]), 5.5), (Spacing::PointsEach(&each), 5.5)] {
        let t = trapezoid(&s, sp, NO).unwrap();
        assert_eq!(t, (0..80).map(|k| f * (k % 40) as f64).collect::<Vec<f64>>());
        let c = cumulative_trapezoid(&s, sp, false, NO).unwrap();
        assert_eq!(c, (0..160).map(|k| if k / 40 % 2 == 0 { 0.5 } else { f } * (k % 40) as f64).collect::<Vec<f64>>());
    }
}

#[test]
fn shapes_and_errors() {
    let y = [1.0; 6];
    let s = |shape: &'static [usize], axis| Samples { y: &y, shape, axis };
    let step = Spacing::Step(1.0);
    let trap = |s: Samples, sp| trapezoid(&s, sp, NO);
    for bad in [s(&[2, 3], 2), s(&[2, 3], -3), s(&[2, 2], 0), s(&[], 0), s(&[usize::MAX, 0], 0), s(&[6], isize::MIN)] {
        assert_eq!(trap(bad, step), Err(Error::Shape));
    }
    assert_eq!(trap(s(&[usize::MAX, 2, 3], 0), step), Err(Error::Shape));
    assert_eq!(trap(s(&[3, usize::MAX, 2], 0), step), Err(Error::TooLarge));
    assert_eq!(trap(s(&[2, 3], 1), Spacing::Steps(&[1.0])), Err(Error::Shape));
    assert_eq!(trap(s(&[2, 3], 1), Spacing::Points(&[1.0, 2.0])), Err(Error::Shape));
    assert_eq!(trap(s(&[2, 3], 1), Spacing::PointsEach(&[1.0; 5])), Err(Error::Shape));
    let none = |shape: &'static [usize], axis| Samples { y: &[], shape, axis };
    assert_eq!(trap(none(&[2, 0], 1), step).unwrap(), [0.0, 0.0]);
    for (shape, axis) in [(&[2usize, 0][..], 0), (&[0, 2, 3], 1), (&[4, 0, 2, 0], -2)] {
        let s = Samples { y: &[], shape, axis };
        assert!(trap(s, step).unwrap().is_empty());
        assert!(simpson(&s, step, Repeated::Refuse, NO).unwrap().is_empty());
        assert!(cumulative_simpson(&s, step, Some(&[1.0]), NO).unwrap().is_empty());
    }
    // a size 0 beside the axis: nothing, however large the others are; without it their product is too large
    let vast: &'static [usize] = &[usize::MAX, usize::MAX, 5, 0];
    assert!(trap(none(vast, 2), step).unwrap().is_empty());
    assert!(cumulative_simpson(&none(vast, 2), step, None, NO).unwrap().is_empty());
    assert!(romb(&none(vast, 2), &[1.0], NO).unwrap().is_empty());
    assert_eq!(matlab::trapz(None, &[], vast, Some(3), NO).unwrap(), (vec![], vec![usize::MAX, usize::MAX, 1, 0]));
    assert_eq!(trap(none(vast, 3), step), Err(Error::TooLarge));
    assert_eq!(trap(s(vast, 2), step), Err(Error::Shape));
    assert!(romb(&none(&[3, 0], 0), &[1.0], NO).unwrap().is_empty());
    assert_eq!(trap(none(&[0, (1 << 24) + 1], 0), step).map(|v| (v.len(), v.iter().all(|&x| x == 0.0))), Ok(((1 << 24) + 1, true)));
    assert_eq!(trap(none(&[0, usize::MAX, 9], 0), step), Err(Error::TooLarge));
    assert_eq!(simpson(&none(&[2, 0], 1), step, Repeated::Refuse, NO), Err(Error::Empty));
    assert_eq!(cumulative_trapezoid(&none(&[0], 0), step, true, NO), Err(Error::Empty));
    assert_eq!(cumulative_simpson(&none(&[0], 0), step, None, NO), Err(Error::Empty));
    assert_eq!(cumulative_simpson(&s(&[2, 3], 1), step, Some(&[1.0; 3]), NO), Err(Error::Shape));
    assert_eq!(cumulative_simpson(&s(&[6, 1], 1), step, Some(&[4.0]), NO).unwrap(), [4.0; 6]);
    for n in [0usize, 1, 4, 6] {
        assert_eq!(romb_table(&vec![1.0; n], 1.0, NO), Err(Error::Domain));
        assert_eq!(romb(&one(&vec![1.0; n], &[n]), &[1.0], NO), Err(Error::Domain));
    }
    assert_eq!(romb(&s(&[2, 3], 1), &[1.0; 3], NO), Err(Error::Shape));
    assert_eq!(Error::RepeatedPoints(3).to_string(), "RepeatedPoints(3)");
}

#[test]
fn newton_cotes_published() {
    // Hu, "Newton-Cotes quadrature": trapezoid, Simpson, 3/8, Boole; the rule of degree 11 from SciPy's table (Maxima)
    let t = |n: usize, f: f64, w: &[f64], degree: usize, c: f64| {
        let r = newton_cotes(n, NO).unwrap();
        assert_eq!(r.degree, degree);
        near(r.constant, c, 3e-16);
        for (a, b) in r.w.iter().zip(w) {
            near(*a, f * b, 4e-16);
        }
    };
    t(1, 0.5, &[1.0, 1.0], 1, -1.0 / 12.0);
    t(2, 1.0 / 3.0, &[1.0, 4.0, 1.0], 3, -1.0 / 90.0);
    t(3, 0.375, &[1.0, 3.0, 3.0, 1.0], 3, -3.0 / 80.0);
    t(4, 2.0 / 45.0, &[7.0, 32.0, 12.0, 32.0, 7.0], 5, -8.0 / 945.0);
    t(10, 5.0 / 299376.0, &[16067.0, 106300.0, -48525.0, 272400.0, -260550.0, 427368.0], 11, -673175.0 / 163459296.0);
    // the two Gauss nodes scaled to doubles are no Gauss rule: degree 1; the three of 0, +-1/2 with another ratio either
    let g = 1.0 / 3f64.sqrt();
    assert_eq!(weights_on(&[-g, g], -1.0, 1.0, NO).unwrap().degree, 1);
    // a rule that is exact beyond symmetry: Radau's nodes -1, 1/3 (as 0, 2 on [0, 3])
    let r = weights_on(&[0.0, 2.0], 0.0, 3.0, NO).unwrap();
    assert_eq!((r.w, r.degree, r.constant), (vec![0.75, 2.25], 2, 0.375));
}

#[test]
fn weight_limits() {
    let w = |x: &[f64], a, b| weights_on(x, a, b, NO);
    assert_eq!(w(&[], 0.0, 1.0), Err(Error::Empty));
    assert_eq!(w(&[1.0], 1.0, 1.0), Err(Error::Domain));
    assert_eq!(w(&[1.0], 2.0, 1.0), Err(Error::Domain));
    assert_eq!(w(&[f64::NAN], 0.0, 1.0), Err(Error::NonFinite));
    assert_eq!(w(&[1.0], 0.0, INF), Err(Error::NonFinite));
    assert_eq!(w(&[1.0, 2.0, 1.0], 0.0, 1.0), Err(Error::RepeatedPoints(2)));
    assert_eq!(w(&[0.0, -0.0], 0.0, 1.0), Err(Error::RepeatedPoints(1)));
    let many: Vec<f64> = (0..=1001).map(f64::from).collect();
    // (exact fractions, rounded)
    let r = w(&many, 0.0, 1.0).unwrap();
    assert_eq!([r.w[0], r.w[1], r.w[2], r.w[1001]], [0.1290769463416415, 22.483023108964417, -4584.60009538869, 1.5998988060517473e-05]);
    let fine: Vec<f64> = (0..70).map(|k| 2f64.powi(-15 * k)).collect();
    // (two weights are beyond the doubles)
    assert_eq!(w(&fine, 0.0, 1.0), Err(Error::Overflow));
    // nodes of more than a thousand bits after the shift to a = 0
    let wide = |top: i32| (0..63).map(f64::from).chain([2f64.powi(top)]).collect::<Vec<f64>>();
    let r = w(&wide(1023), 0.0, 1.0).unwrap();
    // (the rule with the node 2^1023 differs from the one without it by less than any double shows)
    assert_eq!((r.w[..63].to_vec(), r.w[63]), (w(&wide(1023)[..63], 0.0, 1.0).unwrap().w, 0.0));
    let low = |e: i32| (0..62).map(f64::from).chain([62.0 + 2f64.powi(e), 2f64.powi(1000)]).collect::<Vec<f64>>();
    assert_eq!(w(&low(-23), 0.0, 1.0).map(|r| r.w.len()), Ok(64));
    assert_eq!(w(&low(-40), 0.0, 1.0).map(|r| r.w.len()), Ok(64));
    // the same rule far from 0
    let far: Vec<f64> = (0..64).map(|k| 2f64.powi(1000) + f64::from(k) * 2f64.powi(950)).collect();
    let near0: Vec<f64> = (0..64).map(f64::from).collect();
    let (r, z) = (w(&far, far[0], far[63]).unwrap(), w(&near0, 0.0, 63.0).unwrap());
    assert!(r.w.iter().zip(&z.w).all(|(a, b)| *a == b * 2f64.powi(950)) && r.degree == 63);
    // the largest numbers: weights inside, the constant beyond the doubles
    let r = w(&[-f64::MAX, f64::MAX], -f64::MAX, f64::MAX);
    assert_eq!(r.map(|r| (r.w, r.constant)), Ok((vec![f64::MAX; 2], -INF)));
    let r = w(&[0.0, f64::from_bits(1)], 0.0, f64::MAX);
    assert_eq!(r, Err(Error::Overflow));
    for (p, e) in [(&[0.0][..], Error::Domain), (&[0.0, 1.0, 3.0], Error::Domain), (&[0.5, 1.0], Error::Domain), (&[], Error::Domain)] {
        assert_eq!(newton_cotes_at(p, NO), Err(e));
    }
    assert_eq!(newton_cotes(0, NO), Err(Error::Domain));
    // the last sizes whose weights are doubles
    let r = newton_cotes(1010, NO).unwrap();
    assert_eq!([r.w[0], r.w[1], r.w[2], r.w[505], r.w[1010]], [0.12890223200842787, 22.787860644491527, -4650.307544127681, 1.7413298971168764e298, 0.12890223200842787]);
    assert_eq!(newton_cotes(1100, NO), Err(Error::Overflow));
}

#[test]
fn large_chebyshev_rules() {
    // (rule, nodes, number from the right end, node, weight): mpmath, 45 digits, Waldvogel's sums
    type Make = fn(usize, &dyn Fn() -> bool) -> Result<Rule, Error>;
    // (above 65538 nodes 4 j^2 needs more than 32 bits)
    let list: [(Make, usize, &[(usize, f64, f64)]); 9] = [
        (clenshaw_curtis, 5001, &[(0, 1.0, 4.000000160000006e-08), (1, 0.9999998026079184, 3.8544251843240557e-07), (1700, 0.48175367410171527, 0.0005505997256718269), (2500, 0.0, 0.0006283185307243587)]),
        (clenshaw_curtis, 4097, &[(0, 1.0, 5.960464832810452e-08), (1, 0.9999997058628822, 5.743540889533592e-07), (1700, 0.2637546789748314, 0.0007398311055638508)]),
        (clenshaw_curtis, 131073, &[(0, 1.0, 5.820766091685554e-11), (40000, 0.5745533550477158, 1.961738831706386e-05)]),
        (fejer1, 131072, &[(0, 0.9999999999281892, 2.5066409476685535e-10), (40000, 0.5745435463122983, 1.9617553351629426e-05)]),
        (fejer2, 131071, &[(0, 0.9999999997127567, 6.773080486987647e-10), (40000, 0.574533737494364, 1.9617834799946264e-05)]),
        (fejer1, 4096, &[(0, 0.9999999264657179, 2.566800286141899e-07), (1, 0.9999993381915255, 9.035201458049116e-07), (1700, 0.2633847440361133, 0.0007399086232425333), (2047, 0.00038349518757139556, 0.0007669903375538937)]),
        (fejer1, 5000, &[(0, 0.9999999506519784, 1.722550522959943e-07), (1, 0.9999995558678348, 6.063421510880669e-07), (1700, 0.4814783504698213, 0.000550694784065037)]),
        (fejer2, 4095, &[(0, 0.9999997058628822, 6.935633856095682e-07), (1, 0.9999988234517019, 1.0622150015567453e-06), (1700, 0.263014770361779, 0.0007401052572927209), (2047, 0.0, 0.0007668711846603752)]),
        (fejer2, 5000, &[(0, 0.9999998026868516, 4.652563846933628e-07), (1, 0.9999992107474843, 7.125555355607048e-07), (1700, 0.48139030955127743, 0.0005506535506061131), (2499, 0.000314096440905152, 0.0006281928360341854)]),
    ];
    for (make, m, nodes) in list {
        let r = make(m, NO).unwrap();
        assert_eq!((r.x.len(), r.w.len()), (m, m));
        for &(k, x, w) in nodes {
            assert_eq!((r.x[m - 1 - k], r.w[m - 1 - k]), (x, w), "{m} {k}");
            assert_eq!((r.x[k], r.w[k]), (-x, w), "{m} {k}");
        }
        assert_eq!(make(0, NO), Err(Error::Domain));
        assert_eq!(make(usize::MAX, NO), Err(Error::TooLarge));
    }
}
#[test]
fn chebyshev_past_a_million() {
    // with M = m - 1 even the end weight is 1/(M^2 - 1) and the weights add up to 2
    let big = (1u64 << 21) as f64;
    let r = clenshaw_curtis((1 << 21) + 1, NO).unwrap();
    assert_eq!(r.w[0], 1.0 / (big * big - 1.0));
    near(r.w.iter().sum(), 2.0, 1e-13);
    near(r.x.iter().zip(&r.w).map(|(x, w)| w * x * x).sum(), 2.0 / 3.0, 1e-13);
}

#[test]
fn functions() {
    // t^12 and 1/(1 + t^2) on [-1/2, 9/4]: the rules' own values, and the smallest point (mpmath, 40 digits)
    let first = Cell::new(0.0);
    let mut f = |t: &[f64]| {
        first.set(t[0]);
        t.iter().map(|t| t.powi(12)).chain(t.iter().map(|t| 1.0 / (1.0 + t * t))).collect()
    };
    for (family, n, p, q, least) in [
        (Family::ClenshawCurtis, 5, 2701.248654405407, 1.6041199617673805, -0.5),
        (Family::Fejer1, 5, 3071.5253026792984, 1.6199250957056175, -0.43270270990583615),
        (Family::Fejer2, 5, 2700.311543022392, 1.6112891213260037, -0.31578493020360315),
        (Family::Fejer1, 4, 3512.0473388310816, 1.6223869069212236, -0.3953343572030193),
    ] {
        let r = fixed_quad(&mut f, -0.5, 2.25, n, family, NO).unwrap();
        assert_eq!(r.len(), 2);
        near(first.get(), least, 4e-16);
        near(r[0], p, 4e-15);
        near(r[1], q, 1e-15);
        let back = fixed_quad(&mut f, 2.25, -0.5, n, family, NO).unwrap();
        near(back[0], -p, 4e-15);
        near(back[1], -q, 1e-15);
        assert_eq!(fixed_quad(&mut f, 0.25, 0.25, n, family, NO).unwrap(), [0.0, 0.0]);
        // (0 times infinity)
        let r = fixed_quad(&mut |_| [vec![INF; n], vec![3.0; n], vec![f64::NAN; n]].concat(), 1.0, 1.0, n, family, NO).unwrap();
        assert!(r[0].is_nan() && r[1] == 0.0 && r[2].is_nan());
        assert_eq!(fixed_quad(&mut |t| vec![1e300; t.len()], -1e308, 1e308, n, family, NO).unwrap(), [INF]);
    }
    // sizes at the ends of the doubles: the integral of 1e-10 over the longest interval, of 1e308 over a short one
    near(fixed_quad(&mut |t| vec![1e-10; t.len()], -f64::MAX, f64::MAX, 3, Family::ClenshawCurtis, NO).unwrap()[0], 2e-10 * f64::MAX, 4e-16);
    near(fixed_quad(&mut |t| vec![1e308; t.len()], 0.0, 0.5, 3, Family::Fejer2, NO).unwrap()[0], 5e307, 4e-16);
    assert_eq!(fixed_quad(&mut |t| vec![INF; t.len()], 0.0, 0.5, 3, Family::ClenshawCurtis, NO).unwrap(), [INF]);
    assert!(fixed_quad(&mut |t| vec![f64::NAN; t.len()], 0.0, 0.5, 3, Family::ClenshawCurtis, NO).unwrap()[0].is_nan());
    // the shortest intervals: half of 2^-1074 is no double, but the interval isn't empty
    let u = f64::from_bits(1);
    for (a, b, w) in [(0.0, u, INF), (u, 0.0, -INF), (-u, 0.0, INF), (1.0, 1.0 + f64::EPSILON, INF), (-f64::MAX, f64::MAX, INF)] {
        for family in [Family::ClenshawCurtis, Family::Fejer1, Family::Fejer2] {
            assert_eq!(fixed_quad(&mut |t| vec![INF; t.len()], a, b, 3, family, NO).unwrap(), [w]);
        }
    }
    let mut none = |_: &[f64]| Vec::new();
    assert!(fixed_quad(&mut none, 0.0, 1.0, 3, Family::ClenshawCurtis, NO).unwrap().is_empty());
    assert_eq!(fixed_quad(&mut |_| vec![1.0; 4], 0.0, 1.0, 3, Family::ClenshawCurtis, NO), Err(Error::Values));
    assert_eq!(fixed_quad(&mut none, 0.0, INF, 3, Family::ClenshawCurtis, NO), Err(Error::NonFinite));
    for family in [Family::ClenshawCurtis, Family::Fejer1, Family::Fejer2] {
        assert_eq!(fixed_quad(&mut none, 0.0, 1.0, 0, family, NO), Err(Error::Domain));
    }
}

#[test]
fn stops() {
    // every function is stopped at its first question, and at a later one if it has more
    let y = vec![1.0; 65537];
    let x: Vec<f64> = (0..65537).map(f64::from).collect();
    let square = Samples { y: &y[..65536], shape: &[256, 256], axis: 0 };
    type Call<'a> = (usize, Box<dyn Fn(&dyn Fn() -> bool) -> Option<Error> + 'a>);
    let calls: Vec<Call> = vec![
        (8, Box::new(|c| trapezoid(&one(&y, &[65537]), Spacing::Step(1.0), c).err())),
        (256, Box::new(|c| trapezoid(&square, Spacing::Step(1.0), c).err())),
        (8, Box::new(|c| cumulative_trapezoid(&one(&y, &[65537]), Spacing::Points(&x), true, c).err())),
        (8, Box::new(|c| simpson(&one(&y, &[65537]), Spacing::Points(&x), Repeated::Refuse, c).err())),
        (8, Box::new(|c| cumulative_simpson(&one(&y, &[65537]), Spacing::Points(&x), None, c).err())),
        (8, Box::new(|c| romb(&one(&y, &[65537]), &[1.0], c).err())),
        (8, Box::new(|c| romb_table(&y, 1.0, c).err())),
        (60, Box::new(|c| newton_cotes(60, c).err())),
        (2, Box::new(|c| newton_cotes_at(&[0.0, 1.0], c).err())),
        (2, Box::new(|c| weights_on(&[0.0, 1.0], 0.0, 1.0, c).err())),
        (30, Box::new(|c| clenshaw_curtis(5000, c).err())),
        (20, Box::new(|c| fejer1(4096, c).err())),
        (30, Box::new(|c| fejer2(5000, c).err())),
        (2, Box::new(|c| fixed_quad(&mut |t| t.to_vec(), 0.0, 1.0, 9, Family::ClenshawCurtis, c).err())),
        (1, Box::new(|c| matlab::trapz(None, &y, &[1, 65537], None, c).err())),
        (1, Box::new(|c| matlab::cumtrapz(None, &y, &[1, 65537], None, c).err())),
    ];
    for (i, (least, call)) in calls.iter().enumerate() {
        let asked = Cell::new(0usize);
        let count = || {
            asked.set(asked.get() + 1);
            false
        };
        assert_eq!(call(&count), None, "{i}");
        let all = asked.get();
        assert!(all >= *least, "{i}: {all}");
        for stop in [1, all / 2 + 1, all] {
            asked.set(0);
            let c = || {
                asked.set(asked.get() + 1);
                asked.get() >= stop
            };
            assert_eq!(call(&c), Some(Error::Cancelled), "{i}");
            assert_eq!(asked.get(), stop, "{i}");
        }
    }
}
