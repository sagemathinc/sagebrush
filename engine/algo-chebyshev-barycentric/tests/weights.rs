//! Weights, differentiation matrix, Lebesgue function: against the certificate, identities, and cases known by hand.
mod common;
use common::*;
use int_barycentric::*;
use int_barycentric_check as check;

const TOLERANCE: f64 = 1.01 / 9007199254740992.0;

fn proved<T: Number>(x: &[T]) -> f64 {
    let n = nodes(x);
    let (m, e) = n.scaled_weights();
    // relative to the size of each
    let bounds: Vec<f64> = m.iter().map(|m| m.z()[0].hypot(m.z()[1]) * TOLERANCE).collect();
    assert!(m.iter().all(|m| (1.0..2.0).contains(&m.z()[0].abs().max(m.z()[1].abs()))));
    let r = check::check_weights(&check::exact(&zs(x)), &vec![1; x.len()], &zs(m), e, &bounds).unwrap();
    assert_eq!(r.proved, x.len());
    r.share
}

fn sets(r: &mut Rng) -> Vec<Vec<f64>> {
    let some = |n: usize, f: &mut dyn FnMut(usize) -> f64| (0..n).map(f).collect::<Vec<f64>>();
    vec![
        vec![0.1],
        vec![1.0, 1.0f64.next_up()],
        some(60, &mut |_| r.unit()),
        some(40, &mut |_| r.unit() * 1e300),
        some(40, &mut |j| (j as f64 - 20.0) * 1e-300),
        // the width of the range is above the largest number
        vec![-1.7e308, 1.7e308, f64::MAX, -f64::MAX, 0.0, 5e-324, -5e-324, 1.0, 1e-160],
        some(30, &mut |j| (j as f64) * 5e-324),
        // clusters
        some(48, &mut |j| (j % 4) as f64 + (j / 4) as f64 * 1e-15),
        some(40, &mut |j| 10f64.powi(15 * (j as i32 - 20))),
        some(200, &mut |j| -1.0 + j as f64 / 99.5),
    ]
}

#[test]
fn weights_are_right() {
    let mut r = Rng(1);
    for x in sets(&mut r) {
        proved(&x);
    }
    for n in [2, 7, 40] {
        let x: Vec<C64> = (0..n).map(|_| C64::random(&mut r)).collect();
        proved(&x);
        proved(&x.iter().map(|x| x.scaled(1e300)).collect::<Vec<_>>());
    }
    proved(&[C64::new(1e308, -1.7e308), C64::new(-1.7e308, 1e-320), C64::new(0.0, 1.7e308), C64::new(0.0, 0.0)]);
    // differences of the smallest size beside the largest numbers, in either component
    proved(&[C64::new(1.7e308, 0.0), C64::new(1.7e308, 5e-324), C64::new(1.7e308, -1e-323)]);
    proved(&[C64::new(0.0, -1.7e308), C64::new(5e-324, -1.7e308), C64::new(1.0, 1.0)]);
    // one component of the difference is formed at a quarter of its size, the other as it is
    proved(&[C64::new(1.0, 1.7e308), C64::new(3.0, -1.7e308), C64::new(2.0, 0.0)]);
    proved(&[C64::new(1.7e308, 1.0), C64::new(-1.7e308, 3.0), C64::new(0.0, 2.0)]);
}

#[test]
fn closed_forms() {
    for kind in FAMILIES {
        for n in [1, 2, 3, 4, 9, 64, 151] {
            for (a, b) in [(-1.0, 1.0), (0.0, 1e-200), (-3.0, 1e250), (1.0, 1.1)] {
                let nodes = family(kind, n, a, b);
                let (m, e) = nodes.scaled_weights();
                let bounds: Vec<f64> = m.iter().map(|m| m.abs() * TOLERANCE).collect();
                if n == 1 {
                    assert_eq!((m, e, nodes.points()[0]), (&[1.0][..], &[0][..], a / 2.0 + b / 2.0));
                    continue;
                }
                let exact = check::family(kind as u8, n, a, b);
                check::check_weights(&exact, &vec![1; n], &zs(m), e, &bounds).unwrap();
                // the rounded nodes: half a unit in the last place, and a little for nodes near 0 (which are sums of larger numbers)
                let far = |x: &f64| (x.abs() + a.abs().max(b.abs()) * 1e-14) * TOLERANCE;
                let case = |x: &[f64]| x.iter().map(far).collect::<Vec<_>>();
                let x = nodes.points();
                assert!(x.windows(2).all(|x| x[0] < x[1]) && x[0] >= a && x[n - 1] <= b);
                for (x, (z, f)) in x.iter().zip(exact(300).iter().zip(case(x))) {
                    assert!((z.re.to_f64_approx() - x).abs() <= f * 2.0);
                }
                if kind != Family::ChebyshevFirst {
                    assert_eq!((x[0], x[n - 1]), (a, b));
                }
            }
        }
    }
    let refused = |kind, n, a, b| Nodes::family(kind, n, a, b, ALL, &mut go()).err();
    for kind in FAMILIES {
        assert_eq!(refused(kind, 0, 0.0, 1.0), Some(Error::Empty));
        assert_eq!(refused(kind, MAX_FAMILY + 1, 0.0, 1.0), Some(Error::TooLarge));
        for (a, b) in [(1.0, 1.0), (1.0, 0.0), (f64::NAN, 1.0), (0.0, f64::INFINITY), (0.0, f64::NAN), (1.0, 1.0 + 1e-15), (0.0, 1e-300), (-1e300, 0.0)] {
            assert_eq!(refused(kind, 20, a, b), Some(Error::Interval), "{kind:?} {a} {b}");
        }
    }
    let mut closed = family(Family::Equispaced, 5, 0.0, 1.0);
    assert_eq!(closed.add(7.0, ALL, &mut go()), Err(Error::ClosedForm));
}

/// sum_j w_j x_j^k = 0 for k < n, 1 for k = n (n + 1 nodes, small integers: every product here is exact but for w).
#[test]
fn moments() {
    let x: Vec<f64> = vec![3.0, -2.0, 0.0, 5.0, 1.0, -4.0, 7.0];
    let w = nodes(&x).weights(ALL, &mut go()).unwrap();
    let scale = 2f64.powi(w.exponent as i32);
    for k in 0..7 {
        let terms: Vec<f64> = x.iter().zip(&w.mantissas).map(|(x, w)| w * scale * x.powi(k)).collect();
        let size: f64 = terms.iter().map(|t| t.abs()).sum();
        let want = if k == 6 { 1.0 } else { 0.0 };
        assert!((terms.iter().sum::<f64>() - want).abs() <= 4e-16 * size, "{k}");
    }
}

#[test]
fn common_exponent() {
    let spread = |n: usize| {
        let nodes = family(Family::Equispaced, n, 0.0, 1.0);
        let e = nodes.scaled_weights().1.to_vec();
        (nodes, *e.iter().min().unwrap(), *e.iter().max().unwrap())
    };
    // 1070: the exponents are 1060 apart, a little too far for the first rule
    for n in [30, 1000, 1070, 1500, 2001] {
        let (nodes, low, high) = spread(n);
        let w = nodes.weights(ALL, &mut go()).unwrap();
        assert_eq!(high - low <= 1022, w.exponent == high);
        assert!(w.mantissas.iter().all(|m| m.is_normal()));
        let (m, e) = nodes.scaled_weights();
        for j in 0..n {
            let back = w.mantissas[j].abs().log2() + w.exponent as f64;
            assert!((back - m[j].abs().log2() - e[j] as f64).abs() < 1e-9 && w.mantissas[j].signum() == m[j].signum());
        }
    }
    let (nodes, smallest, largest) = spread(2100);
    assert_eq!(nodes.weights(ALL, &mut go()), Err(Error::WeightRange { smallest, largest }));
    assert!(largest - smallest > 2044);
}

#[test]
fn matrix() {
    let mut r = Rng(5);
    for mut x in sets(&mut r) {
        x.truncate(48);
        match nodes(&x).matrix(ALL, &mut go()) {
            Ok(d) => {
                check::check_matrix(&check::exact(&zs(&x)), &zs(&d.entries), TOLERANCE).unwrap();
                assert_eq!(d.entries.len(), x.len() * x.len());
            }
            Err(e) => {
                // some entry, or a sum of entries, really is above the range
                let Error::MatrixRange { row, column } = e else { panic!("{e}") };
                assert!(row < x.len() && column < x.len());
                let gap = x.iter().flat_map(|a| x.iter().map(move |b| (a - b).abs())).filter(|d| *d > 0.0).fold(f64::MAX, f64::min);
                assert!(gap < 1e-250);
            }
        }
    }
    let x: Vec<C64> = (0..20).map(|_| C64::random(&mut r)).collect();
    let d = nodes(&x).matrix(ALL, &mut go()).unwrap();
    check::check_matrix(&check::exact(&zs(&x)), &zs(&d.entries), TOLERANCE).unwrap();
    for kind in FAMILIES {
        let d = family(kind, 33, -1.0, 2.0).matrix(ALL, &mut go()).unwrap();
        check::check_matrix(&check::family(kind as u8, 33, -1.0, 2.0), &zs(&d.entries), TOLERANCE).unwrap();
    }
    assert_eq!(nodes(&[4.0]).matrix(ALL, &mut go()).unwrap().entries, [0.0]);
    // both entries beside the diagonal have components of 2^1023, and their sum is above the range
    let h = f64::MIN_POSITIVE / 4.0;
    let corner = [C64::new(0.0, 0.0), C64::new(h, 0.0), C64::new(0.0, h)];
    assert_eq!(nodes(&corner).matrix(ALL, &mut go()), Err(Error::MatrixRange { row: 0, column: 0 }));
    // 1 / 1e-310 is above the range
    assert_eq!(nodes(&[0.0, 1.0, 1e-310]).matrix(ALL, &mut go()), Err(Error::MatrixRange { row: 0, column: 2 }));
}

/// Closed forms on intervals so narrow that the nodes' own uncertainty (2^-100 of their size) is felt in their differences: the matrix
/// keeps to 1.01 U all the same. The first three are the cases that showed the fault of the first version.
#[test]
fn matrix_on_narrow_intervals() {
    let mut cases = vec![
        (Family::Equispaced, 12, (1.455406993417308, 1.4554069934173117)),
        (Family::ChebyshevSecond, 12, (1.0977802206486205, 1.0977802206486273)),
        (Family::ChebyshevFirst, 5, (17326412663.90906, 17326412663.90908)),
    ];
    let mut r = Rng(31);
    for i in 0..300 {
        cases.push((FAMILIES[i % 3], 2 + r.below(12), narrow(&mut r)));
    }
    let mut done = 0;
    for (kind, n, (a, b)) in cases {
        match Nodes::family(kind, n, a, b, ALL, &mut go()) {
            Ok(nodes) => {
                let d = nodes.matrix(ALL, &mut go()).unwrap();
                let r = check::check_matrix(&check::family(kind as u8, n, a, b), &zs(&d.entries), TOLERANCE);
                assert!(r.is_ok(), "{kind:?} {n} {a:?} {b:?}: {r:?}");
                done += 1;
            }
            Err(e) => assert_eq!(e, Error::Interval),
        }
    }
    assert!(done > 150, "{done}");
}

/// Two to 66 points, wide and narrow intervals, both ends of the range: every place of the table of sines is used.
#[test]
fn matrix_of_closed_forms() {
    for kind in FAMILIES {
        for n in [2, 3, 4, 5, 6, 7, 31, 66] {
            // (the last one: b - a has 54 bits)
            for (a, b) in [(-1.0, 1.0), (-1.0, 3.0), (0.0, 1e-200), (-3.0, 1e250), (-1.0, 1.0f64.next_up())] {
                match family(kind, n, a, b).matrix(ALL, &mut go()) {
                    Ok(d) => drop(check::check_matrix(&check::family(kind as u8, n, a, b), &zs(&d.entries), TOLERANCE).unwrap()),
                    Err(e) => panic!("{kind:?} {n} {a} {b} {e}"),
                }
            }
        }
        assert_eq!(family(kind, 1, -1.0, 5.0).matrix(ALL, &mut go()).unwrap().entries, [0.0]);
    }
}

/// D on samples of x^k gives k x^(k-1).
#[test]
fn matrix_on_powers() {
    let nodes = family(Family::ChebyshevSecond, 17, -1.0, 1.0);
    let (x, d) = (nodes.points(), nodes.matrix(ALL, &mut go()).unwrap());
    for k in 0..17 {
        for i in 0..17 {
            let sum: f64 = (0..17).map(|j| d.entries[i * 17 + j] * x[j].powi(k)).sum();
            let want = if k == 0 { 0.0 } else { k as f64 * x[i].powi(k - 1) };
            assert!((sum - want).abs() < 2e-13, "{k} {i} {sum} {want}");
        }
    }
}

#[test]
fn lebesgue_is_a_lower_bound() {
    let mut r = Rng(9);
    for x in sets(&mut r) {
        let wide = x.iter().fold(0f64, |a, x| a.max(x.abs()));
        let at: Vec<f64> = (0..12).map(|_| r.unit() * wide).chain([x[0]]).collect();
        let best = nodes(&x).lebesgue(&at, ALL, &mut go()).unwrap();
        let share = check::check_lebesgue(&check::exact(&zs(&x)), at[best.point].z(), best.at_least).unwrap();
        assert!(share > 1.0 - 1e-14 || best.at_least == f64::MAX, "{share}");
        // and no other point has more
        for a in &at {
            assert!(nodes(&x).lebesgue(&[*a], ALL, &mut go()).unwrap().at_least <= best.at_least);
        }
    }
    // Higham's set: about 3e6 on a fine grid
    let grid: Vec<f64> = (0..2000).map(|i| -1.0 + i as f64 / 999.5).collect();
    let found = family(Family::Equispaced, 30, -1.0, 1.0).lebesgue(&grid, ALL, &mut go()).unwrap();
    assert!((2e6..4e6).contains(&found.at_least), "{found:?}");
    // Chebyshev points: at most 2 / pi log(n + 1) + 1
    for kind in [Family::ChebyshevFirst, Family::ChebyshevSecond] {
        let found = family(kind, 100, -1.0, 1.0).lebesgue(&grid, ALL, &mut go()).unwrap();
        assert!((3.0..2.0 / 3.1415 * 100f64.ln() + 1.0).contains(&found.at_least), "{found:?}");
    }
    assert_eq!(nodes(&[1.0, 2.0]).lebesgue(&[], ALL, &mut go()), Err(Error::Empty));
}

/// Thousands of nodes: the bound must stay below the function, whose terms are summed in 256 bits here. `nodes` are the exact ones,
/// `w` the weights over 2^e (each within 1.01 U, which the bound has room for), or without e exact up to a common factor.
fn stays_below<T: Number>(p: Nodes<T>, nodes: check::Points, w: &[Z], e: Option<i64>, at: &[T]) {
    let n = p.len();
    let exact = nodes(256);
    let ball = |z: Z| check::exact(&[z])(256).pop().unwrap();
    let p = Lagrange::new(p, &vec![T::from_real(1.0); n], 1, ALL, &mut go()).unwrap();
    let found = FORMS.map(|form| p.evaluate(at, form, ALL, &mut go()).unwrap().lebesgue);
    for (i, x) in at.iter().enumerate() {
        let x = ball(x.z());
        macro_rules! size {
            ($z:expr) => {
                $z.re.sqr(256).add(&$z.im.sqr(256), 256).sqrt(256).unwrap()
            };
        }
        // sum |w_j / (x - x_j)| times |prod (x - x_j)|, or by |sum w_j / (x - x_j)|, which only exact weights allow
        let (mut sum, mut sizes, mut l) = (ball([0.0; 2]), ball([0.0; 2]).re, ball([1.0, 0.0]).re);
        for (y, w) in exact.iter().zip(w) {
            let d = x.sub(y, 256);
            let q = ball(*w).div(&d, 256).unwrap();
            sizes = sizes.add(&size!(q), 256);
            sum = sum.add(&q, 256);
            l = l.mul(&size!(d), 256);
        }
        let truth = match e {
            Some(e) => sizes.mul(&l, 256).mul_2exp(e),
            None => sizes.div(&size!(sum), 256).unwrap(),
        };
        let single = p.nodes().lebesgue(&at[i..=i], ALL, &mut go()).unwrap().at_least;
        for v in [found[0][i], found[1][i], single] {
            let share = ball([v, 0.0]).re.div(&truth, 256).unwrap();
            assert!(matches!(share.cmp(&ball([1.0, 0.0]).re), Some(std::cmp::Ordering::Less)), "{:?}: {v} is above the function", at[i]);
            // (the second form loses some units times the function, up to 28 here)
            assert!(share.to_f64_approx() > 1.0 - 1e-13, "{:?}: {v} is too low", at[i]);
        }
    }
}

#[test]
fn lebesgue_of_thousands_of_nodes() {
    let mut r = Rng(41);
    // closed form, the case of the review first
    let n = 4096;
    let mut at: Vec<f64> = vec![-0.8390034941337803];
    at.extend((0..14).map(|_| r.unit()));
    let w: Vec<Z> = (0..n).map(|j| [if j == 0 || j == n - 1 { 0.5 } else { 1.0 } * if j % 2 == 0 { 1.0 } else { -1.0 }, 0.0]).collect();
    stays_below(family(Family::ChebyshevSecond, n, -1.0, 1.0), &check::family(1, n, -1.0, 1.0), &w, None, &at);
    // complex: rounded Chebyshev points on a line through 0, with the weights found for them (within 1.01 U, proved elsewhere)
    let n = 2000;
    let x: Vec<C64> = family(Family::ChebyshevSecond, n, -1.0, 1.0).points().iter().map(|x| C64::new(*x, *x)).collect();
    let p = nodes(&x);
    let w = p.weights(ALL, &mut go()).unwrap();
    let at: Vec<C64> = (0..14).map(|i| { let v = r.unit(); C64::new(v, v + if i % 2 == 0 { 0.0 } else { r.unit() * 1e-3 }) }).collect();
    stays_below(p, &check::exact(&zs(&x)), &zs(&w.mantissas), Some(w.exponent), &at);
    // 0 and the 100th roots of unity, next to 0: the function is 1 + 110 U
    let circle = (0..100).map(|j| j as f64 * std::f64::consts::PI / 50.0).map(|t| C64::new(t.cos(), t.sin()));
    let x: Vec<C64> = [C64::default()].into_iter().chain(circle).collect();
    let at = C64::new(110.0 * 2f64.powi(-53), 0.0);
    let v = nodes(&x).lebesgue(&[at], ALL, &mut go()).unwrap().at_least;
    check::check_lebesgue(&check::exact(&zs(&x)), at.z(), v).unwrap();
}
