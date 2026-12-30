//! Fixed numbers for every output field, without the crate in check/: these tests need nothing but the solver.
//!
//! Where nothing else is said the numbers were computed by tools/fixed_values.py from the definitions in SPEC.md, in fractions and with 50
//! digits for the roots. The counts of steps, and the points after a few products, are this program's own (no other source can have them): they
//! hold the way to the answer fixed, and may be replaced after a deliberate change of the iteration.
use qp_box::*;
use std::cell::Cell;

const INF: f64 = f64::INFINITY;

fn near(name: &str, a: f64, b: f64, rel: f64) {
    assert!(a == b || (a - b).abs() <= rel * b.abs(), "{name}: {a:e}, expected {b:e}");
}

/// objective, start_objective, pg_norm, start_pg_norm, reference, scaled_pg_norm, scaled_reference, gap
fn numbers(s: &Solution, want: [f64; 8]) {
    let have = [s.objective, s.start_objective, s.pg_norm, s.start_pg_norm, s.reference, s.scaled_pg_norm, s.scaled_reference, s.gap];
    let names = ["objective", "start_objective", "pg_norm", "start_pg_norm", "reference", "scaled_pg_norm", "scaled_reference", "gap"];
    for k in 0..8 {
        near(names[k], have[k], want[k], 2e-13);
    }
}

/// One product only: x is the projected start, and it is measured.
fn at_start() -> Options<'static> {
    Options { max_products: 1, ..Options::default() }
}

fn times(h: &[f64], v: &[f64], out: &mut [f64]) {
    out.iter_mut().zip(h.chunks(v.len())).for_each(|(o, r)| *o = r.iter().zip(v).map(|(a, b)| a * b).sum());
}

const A: [f64; 25] = [4., -1., 0., 1., 0., -1., 5., 1., 0., 0., 0., 1., 3., -1., 0., 1., 0., -1., 6., 1., 0., 0., 0., 1., 2.];
const A_NUMBERS: [f64; 8] = [16.5, 16.5, 14.168627315304754, 14.168627315304754, 10.559356040971438, 7.29583214353692945, 5.83987728181566044, 42.6875];

/// Free, fixed, held at a bound, free near its bounds, and at a bound with the wrong sign: all fields, and what `curvature`, `diagonal` and
/// `error` change in them.
#[test]
fn every_number_of_a_point() {
    let p = Problem { h: Hessian::Dense(&A), g: &[1.0, -2.0, 7.0, 3.5, 1.0], l: &[-INF, 2.0, -1.0, -0.5, -3.0], u: &[INF, 2.0, 4.0, 0.75, 3.0], x0: Some(&[1.0, 7.0, -9.0, 0.5, 3.0]) };
    let s = solve(&p, &at_start()).unwrap();
    assert_eq!((s.status, &s.convexity, s.gap_promised, s.ray.is_none()), (Status::IterationLimit, &Convexity::Proved, false, true));
    assert_eq!((&s.x[..], &s.projected_gradient[..]), (&[1.0, 2.0, -1.0, 0.5, 3.0][..], &[3.5, 0.0, 0.0, 11.5, 7.5][..]));
    numbers(&s, A_NUMBERS);
    // a promise: the smaller gap counts, and c is cut to the least h_jj
    for (c, gap) in [(1.5, 34.3333333333333333), (100.0, 28.625)] {
        let s = solve(&p, &Options { curvature: Some(c), ..at_start() }).unwrap();
        let mut want = A_NUMBERS;
        want[7] = gap;
        numbers(&s, want);
        assert!(s.gap_promised && s.convexity == Convexity::Proved);
    }
    // as a function nothing is known of the gap and the units; with the diagonal, an error and a promise there is
    let apply = |v: &[f64], out: &mut [f64]| times(&A, v, out);
    let f = Product { apply: &apply, diagonal: None, error: None };
    let s = solve(&Problem { h: Hessian::Product(f), ..p }, &at_start()).unwrap();
    let mut want = A_NUMBERS;
    want[5..].copy_from_slice(&[0.0, 0.0, INF]);
    numbers(&s, want);
    assert_eq!((s.convexity, s.gap_promised), (Convexity::Unknown, false));
    let f = Product { diagonal: Some(&[4.0, 5.0, 3.0, 6.0, 2.0]), error: Some(1.0 / 1024.0), ..f };
    let s = solve(&Problem { h: Hessian::Product(f), ..p }, &Options { curvature: Some(1.5), ..at_start() }).unwrap();
    numbers(&s, [16.5, 16.5, 14.1732798493046959, 14.1732798493046959, 10.559356040971438, 7.29845905740415708, 5.83987728181566044, 34.3577531178792318]);
    assert_eq!((s.convexity, s.gap_promised), (Convexity::Promised, true));
}

/// Variables with h_jj <= 0 have the unit of the largest |h_ij|; the vector of negative curvature by hand.
#[test]
fn numbers_of_an_indefinite_problem() {
    let h = [-1.0, 3.0, 0.0, 3.0, 2.0, 0.5, 0.0, 0.5, 0.0];
    let p = Problem { h: Hessian::Dense(&h), g: &[1.0, 1.0, -2.0], l: &[-2.0; 3], u: &[2.0; 3], x0: Some(&[1.0, 0.5, -1.0]) };
    let s = solve(&p, &Options { curvature: Some(0.0), ..at_start() }).unwrap();
    numbers(&s, [4.5, 4.5, 5.05593710403917109, 5.05593710403917109, 3.5443617196894563, 4.12310562561766055, 2.97209241668783465, INF]);
    assert_eq!((s.convexity, &s.projected_gradient[..]), (Convexity::Negative { v: vec![1.0, 0.0, 0.0], value: -1.0 }, &[1.5, 4.5, -1.75][..]));
    // [0 1; 1 5]: with v = (-5, 1) it is 5 - 10
    let p = Problem { h: Hessian::Dense(&[0.0, 1.0, 1.0, 5.0]), g: &[0.0; 2], l: &[-1.0; 2], u: &[1.0; 2], x0: None };
    assert_eq!(solve(&p, &at_start()).unwrap().convexity, Convexity::Negative { v: vec![-5.0, 1.0], value: -5.0 });
    // the least value on [-1, 1]^2 is that of x_1 = 1, x_2 = -1/5, or of the point opposite: -1/10
    let s = solve(&p, &Options::default()).unwrap();
    assert_eq!(s.status, Status::KktPoint);
    near("objective", s.objective, -0.1, 1e-12);
}

/// The reference where rounding decides: 1e-15 / tol of the terms, for a matrix and a function; and the floor for a linear term of 0.
#[test]
fn references() {
    let c = [2.0, 1.0, 1.0, 2.0];
    let apply = |v: &[f64], out: &mut [f64]| times(&c, v, out);
    let (free, low) = ([INF; 2], [1e15, -INF]);
    let p = Problem { h: Hessian::Dense(&c), g: &[0.0, -1e9 - 1.0], l: &[1e9, -INF], u: &[1e9, INF], x0: None };
    numbers(&solve(&p, &at_start()).unwrap(), [1e18, 1e18, 1.0, 1.0, 200.000000099999996, 0.707106781186547524, 141.42135630802018, 0.5]);
    let p = Problem { g: &[-2e15, -1e15 - 1.0], l: &low, u: &free, ..p };
    let want = [-1e30, -1e30, 1.0, 1.0, 447213595.499957975, 0.707106781186547524, 316227766.016837958, 0.5];
    numbers(&solve(&p, &at_start()).unwrap(), want);
    let s = solve(&p, &Options { tol: 1e-4, ..at_start() }).unwrap();
    near("reference", s.reference, 44721.3595499957963, 1e-13);
    near("scaled_reference", s.scaled_reference, 31622.776601683795, 1e-13);
    let f = Hessian::Product(Product { apply: &apply, diagonal: Some(&[2.0, 2.0]), error: None });
    let mut want = want;
    want[7] = INF;
    numbers(&solve(&Problem { h: f, ..p }, &at_start()).unwrap(), want);
    // g = 0, started at (3, 1): the least point is 0, the size 1e-16 of the first projected gradient (74^(1/2))
    let p = Problem { h: Hessian::Dense(&c), g: &[0.0; 2], l: &[-INF; 2], u: &free, x0: Some(&[3.0, 1.0]) };
    let s = solve(&p, &Options { tol_abs: 1e-9, ..Options::default() }).unwrap();
    assert!(s.objective.abs() < 1e-18 && s.start_objective == 13.0 && s.status == Status::Converged || s.status == Status::Optimal, "{s:?}");
    near("start_pg_norm", s.start_pg_norm, 8.60232526704262677, 1e-13);
    // H = 1 from 3: one step ends at 0 exactly, and only the floor 3e-16 is left as the size
    let one = solve(&Problem { h: Hessian::Dense(&[1.0]), g: &[0.0], l: &[-INF], u: &[INF], x0: Some(&[3.0]) }, &Options::default()).unwrap();
    assert_eq!((one.status, one.x[0]), (Status::Optimal, 0.0));
    near("reference", one.reference, 3e-16, 1e-13);
    near("scaled_reference", one.scaled_reference, 3e-16, 1e-13);
    let s = solve(&Problem { x0: None, ..p }, &Options::default()).unwrap();
    assert_eq!((s.status, s.x, s.objective, s.gap, s.pg_norm, s.reference), (Status::Optimal, vec![0.0; 2], 0.0, 0.0, 0.0, 0.0));
}

/// Each tolerance just above and just below what the point has: by hand from the numbers of the point A (size 77/2, gap 683/16) and of
/// H = 1, g = -1 at x = 1/2 (projected gradient 1/2, reference 1, gap 1/8, size 5/8).
#[test]
fn where_each_tolerance_begins() {
    let (e, none) = (1e-9, [INF]);
    let p = Problem { h: Hessian::Dense(&A), g: &[1.0, -2.0, 7.0, 3.5, 1.0], l: &[-INF, 2.0, -1.0, -0.5, -3.0], u: &[INF, 2.0, 4.0, 0.75, 3.0], x0: Some(&[1.0, 2.0, -1.0, 0.5, 3.0]) };
    let status = |p: &Problem, o: Options| solve(p, &Options { max_products: 1, ..o }).unwrap().status;
    let o = Options { tol: 0.0, gap_rel: 0.0, ..Options::default() };
    let pg = A_NUMBERS[2];
    assert_eq!(status(&p, Options { tol_abs: pg * (1.0 - e), ..o }), Status::IterationLimit);
    assert_eq!(status(&p, Options { tol_abs: pg * (1.0 + e), ..o }), Status::Converged);
    let passed = Options { tol_abs: 15.0, ..o };
    for (gap_rel, gap_abs, status_) in [
        (0.0, 42.6875 - e, Status::Converged), (0.0, 42.6875 + e, Status::Optimal), (42.6875 / 38.5 - e, 0.0, Status::Converged), (42.6875 / 38.5 + e, 0.0, Status::Optimal),
        (1.0, 4.1875 - e, Status::Converged), (1.0, 4.1875 + e, Status::Optimal),
    ] {
        assert_eq!(status(&p, Options { gap_rel, gap_abs, ..passed }), status_, "{gap_rel} {gap_abs}");
    }
    // H = 1, g = -1, x = 31/32: the projected gradient is 1/32 and the reference 1; in the units of h = 4 both are halved
    for (h, g) in [(1.0, -1.0), (4.0, -4.0)] {
        let p = Problem { h: Hessian::Dense(&[h]), g: &[g], l: &[-INF], u: &none, x0: Some(&[0.96875]) };
        assert_eq!(status(&p, Options { tol: 0.03125 * (1.0 - e), ..Options::default() }), Status::IterationLimit);
        assert_eq!(status(&p, Options { tol: 0.03125 * (1.0 + e), ..Options::default() }), Status::Converged);
    }
}

/// Rays: d'(Hx + g), d'Hd and the defect, by hand, but that of the third.
#[test]
fn numbers_of_rays() {
    let inf = [INF; 2];
    let o = Options::default();
    // from (2, 1): Hx = (1, -1), so d'Hx = 0 and the slope is that of g
    let p = Problem { h: Hessian::Dense(&[1.0, -1.0, -1.0, 1.0]), g: &[-3.0, 1.0], l: &[0.0; 2], u: &inf, x0: Some(&[2.0, 1.0]) };
    let s = solve(&p, &o).unwrap();
    assert_eq!((s.status, s.x, s.objective), (Status::Unbounded, vec![2.0, 1.0], -4.5));
    assert_eq!(s.ray.unwrap(), Ray { d: vec![1.0, 1.0], curvature: 0.0, slope: -2.0, defect: 0.0 });
    // negative curvature: x_1 = 3, and the slope has the part d'Hx = -6
    let p = Problem { h: Hessian::Dense(&[-2.0, 0.0, 0.0, 1.0]), g: &[1.0, 0.0], l: &[0.0, -1.0], u: &[INF, 1.0], x0: Some(&[3.0, 0.5]) };
    let s = solve(&p, &o).unwrap();
    assert_eq!((s.status, s.x, &s.convexity), (Status::Unbounded, vec![3.0, 0.5], &Convexity::Negative { v: vec![1.0, 0.0], value: -2.0 }));
    assert_eq!(s.ray.unwrap(), Ray { d: vec![1.0, 0.0], curvature: -2.0, slope: -5.0, defect: 0.0 });
    // (0.1, 0.3)(0.1, 0.3)' in f64
    let h = [0.1 * 0.1, 0.1 * 0.3, 0.1 * 0.3, 0.3 * 0.3];
    let p = Problem { h: Hessian::Dense(&h), g: &[-1.0, 0.0], l: &[-INF; 2], u: &inf, x0: None };
    let s = solve(&p, &o).unwrap();
    let r = s.ray.unwrap();
    assert_eq!((s.status, &r.d[..], r.slope), (Status::NearlyUnbounded, &[3.0, -1.0][..], -3.0));
    near("curvature", r.curvature, 2.0816681711721685e-17, 1e-12);
    near("defect", r.defect, 5.782411586589357e-17, 1e-8);
    // the error of a function: -1 + 1.01 e below 0 or not
    let down = |v: &[f64], out: &mut [f64]| out[0] = -v[0];
    let p = Problem { g: &[0.0], l: &[-INF], u: &[INF], ..p };
    for (e, convexity) in [(0.98, Convexity::Negative { v: vec![1.0], value: -1.0 }), (0.995, Convexity::Unknown)] {
        let s = solve(&Problem { h: Hessian::Product(Product { apply: &down, diagonal: Some(&[-1.0]), error: Some(e) }), ..p }, &o).unwrap();
        assert_eq!((s.convexity == convexity, s.status == Status::Unbounded), (true, e < 0.99), "{e}");
    }
}

/// What counts as rounding of the matrix: d'Hd = -h beside terms of 4 + h, for h on both sides of 1e-14 of them (2^-44 = 5.7e-14 is above
/// 4e-14, 2^-45 = 2.8e-14 below); a slope of 1e-8 of its terms; and the 1e-10 assumed for a function.
#[test]
fn limits_of_rounding() {
    let o = Options::default();
    let status = |k: i32, t: f64| {
        let h = [1.0, -1.0, -1.0, 1.0 - 2f64.powi(k)];
        solve(&Problem { h: Hessian::Dense(&h), g: &[1.0, -1.0 - t], l: &[0.0; 2], u: &[INF; 2], x0: None }, &o).unwrap().status
    };
    assert_eq!((status(-44, 1e-3), status(-45, 1e-3)), (Status::Unbounded, Status::NearlyUnbounded));
    assert_eq!(status(-46, 2.1e-8), Status::NearlyUnbounded);
    assert_ne!(status(-46, 1.9e-8), Status::NearlyUnbounded);
    // symmetric up to 1e-10: [1 1; 1 + t 1]
    for (t, fine) in [(1e-11, true), (1e-8, false)] {
        let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (2.0 * v[0] + v[1], (1.0 + t) * v[0] + 2.0 * v[1]);
        let r = solve(&Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &[-1.0; 2], l: &[-9.0; 2], u: &[9.0; 2], x0: None }, &o);
        assert_eq!(r.err(), (!fine).then_some(Error::ProductNotSymmetric));
    }
}

fn grid(m: usize) -> Csc {
    let mut c = Csc { nrows: m * m, ncols: m * m, colptr: vec![0], ..Default::default() };
    for j in 0..m * m {
        for (there, i, v) in [(j >= m, j.wrapping_sub(m), -1.0), (j % m > 0, j.wrapping_sub(1), -1.0), (true, j, 4.0)] {
            if there {
                c.rowind.push(i);
                c.values.push(v);
            }
        }
        c.colptr.push(c.rowind.len());
    }
    c
}

fn torsion(m: usize, c: f64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let s = 1.0 / (m + 1) as f64;
    let at = |k: usize| (k + 1) as f64 * s;
    let u: Vec<f64> = (0..m * m).map(|j| at(j / m).min(at(j % m)).min(1.0 - at(j / m)).min(1.0 - at(j % m))).collect();
    (vec![-c * s * s; m * m], u.iter().map(|v| -v).collect(), u)
}
fn pyramid() -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    (vec![0.0078125; 81], (0..81).map(|j| (j / 9).min(j % 9).min(8 - j / 9).min(8 - j % 9) as f64 - 2.0).collect(), vec![4.0; 81])
}

/// Three grid problems, 9 x 9: the least value, x[0], x[1], the middle, the sum of x, and the number of variables that are free.
#[test]
fn solutions_on_grids() {
    let h = grid(9);
    for (name, (g, l, u), free, f, x) in [
        ("torsion 5", torsion(9, 5.0), 49, -0.408217165898617543, [0.0570132488479262704, 0.0890264976958525393, 0.326152073732718886, 14.3729262672811053]),
        ("torsion 11", torsion(9, 11.0), 21, -1.34176875000000017, [0.0775000000000000064, 0.100000000000000006, 0.423750000000000005, 16.0412499999999992]),
        ("pyramid", pyramid(), 76, 4.21048721620948624, [0.0422494830530157852, 0.0884052161060315703, 2.0, 32.140067829710353]),
    ] {
        let p = Problem { h: Hessian::Sparse(&h), g: &g, l: &l, u: &u, x0: None };
        let s = solve(&p, &Options { tol: 1e-12, ..Options::default() }).unwrap();
        assert_eq!((s.status, &s.convexity, s.gap_promised), (Status::Optimal, &Convexity::Proved, false), "{name}");
        near(name, s.objective, f, 1e-13);
        for (a, b) in [s.x[0], s.x[1], s.x[40], s.x.iter().sum()].into_iter().zip(x) {
            near(name, a, b, 1e-10);
        }
        assert_eq!((0..81).filter(|&j| l[j] < s.x[j] && s.x[j] < u[j]).count(), free, "{name}");
        assert!(s.gap < 1e-13 && s.objective - s.gap <= f + 1e-14, "{name}: {s:?}");
    }
}

/// The way: products, gradient steps, steps of conjugate gradients, rounds; how often `cancel` was asked; and the objective after 9 products. This program's own numbers.
#[test]
fn the_way_to_the_answer() {
    let grid = grid(9);
    let mut rng = 1u64;
    let mut int = |k: u64| {
        rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (rng >> 33) % k
    };
    // B'B + 1 with whole numbers, n = 12, the columns in units from 1 to 8
    let n = 12;
    let b: Vec<f64> = (0..n * n).map(|k| (int(7) as f64 - 3.0) * f64::from(1 << (k % n % 4))).collect();
    let mut h = vec![0.0; n * n];
    for i in 0..n { for j in 0..n { h[i * n + j] = (0..n).map(|k| b[k * n + i] * b[k * n + j]).sum::<f64>() + if i == j { 1.0 } else { 0.0 } } }
    let g: Vec<f64> = (0..n).map(|_| int(41) as f64 - 20.0).collect();
    let apply = |v: &[f64], out: &mut [f64]| times(&h, v, out);
    let product = Hessian::Product(Product { apply: &apply, diagonal: None, error: None });
    let small = (g, vec![-0.25; n], vec![0.5; n]);
    let wide = (small.0.clone(), vec![-INF; n], vec![INF; n]);
    // a curvature that changes sign: the search for negative curvature, and steps to a bound
    let mut saddle = h.clone();
    for j in 0..n { saddle[j * n + j] *= 0.75 }
    // found by a search for problems that show a changed limit: the shortest step of a projected search, and the target of a face
    let (h2, h3) = ([19.0, 12.0, 12.0, 11.0], [10.0, 3.0, -10.0, 3.0, 19.0, -3.0, -10.0, -3.0, 15.0]);
    let two = (vec![-10.0, 9.0], vec![-0.25; 2], vec![1.5, 3.5]);
    let three = (vec![-14.0, -12.0, -3.0], vec![-0.25; 3], vec![4.0, 2.5, 3.0]);
    // a curvature of 2^-14 beside one of 2 is not flat
    let e = 1.0 - 2f64.powi(-14);
    let (narrow, slope) = ([1.0, e, e, 1.0], (vec![-3.0, 1.0], vec![-INF; 2], vec![INF; 2]));
    let mut have = Vec::new();
    for (h, (g, l, u), curvature) in [
        (Hessian::Sparse(&grid), &torsion(9, 5.0), None), (Hessian::Sparse(&grid), &torsion(9, 11.0), None), (Hessian::Sparse(&grid), &pyramid(), None),
        (Hessian::Dense(&h), &small, Some(1.0)), (Hessian::Dense(&h), &small, None), (product, &small, Some(1.0)), (Hessian::Dense(&h), &wide, Some(1.0)), (Hessian::Dense(&saddle), &small, None),
        (Hessian::Dense(&h2), &two, Some(0.0)), (Hessian::Dense(&h3), &three, Some(0.0)), (Hessian::Dense(&narrow), &slope, Some(0.0)),
    ] {
        let p = Problem { h, g, l, u, x0: None };
        let asked = Cell::new(0);
        let count = || { asked.set(asked.get() + 1); false };
        let s = solve(&p, &Options { curvature, cancel: Some(&count), ..Options::default() }).unwrap();
        let few = solve(&p, &Options { curvature, max_products: 9, ..Options::default() }).unwrap();
        have.push(((s.products, s.gradient_steps, s.cg_steps, s.rounds), asked.get(), few.objective));
    }
    for (k, (have, want)) in have.iter().zip(WAY).enumerate() {
        assert!(have.0 == want.0 && have.1 == want.1, "{k}: {have:?}");
        near("after 9 products", have.2, want.2, 1e-12);
    }
}
const WAY: [((usize, usize, usize, usize), usize, f64); 11] = [
    ((43, 7, 23, 3), 41, -0.3062441666666667),
    ((20, 4, 6, 2), 18, -1.287540085871105),
    ((23, 3, 12, 1), 20, 4.9784417201305455),
    ((27, 4, 13, 2), 25, -20.057577128531605),
    ((35, 4, 13, 2), 33, -20.057577128531605),
    ((34, 3, 18, 2), 69, -0.9293057463951565),
    ((18, 1, 13, 1), 17, -16.874921849131972),
    ((35, 5, 12, 2), 33, -32.91630842725497),
    ((11, 2, 1, 1), 9, -6.353618421052632),
    ((16, 3, 4, 2), 14, -39.61422117761973),
    ((7, 1, 2, 1), 6, -65536.50001525925),
];

/// `cancel` before anything is known, and later; every error with its text.
#[test]
fn cancelled_and_refused() {
    let p = Problem { h: Hessian::Dense(&A), g: &[1.0, -2.0, 7.0, 3.5, 1.0], l: &[-1.0; 5], u: &[1.0; 5], x0: Some(&[3.0, 0.0, 0.0, 0.0, -0.5]) };
    let s = solve(&p, &Options { cancel: Some(&|| true), ..Options::default() }).unwrap();
    assert_eq!((s.status, &s.x[..], s.projected_gradient.len(), s.products), (Status::Cancelled, &[1.0, 0.0, 0.0, 0.0, -0.5][..], 0, 0));
    assert!([s.objective, s.start_objective, s.pg_norm, s.start_pg_norm, s.reference, s.scaled_pg_norm, s.scaled_reference, s.gap].iter().all(|v| v.is_nan()));
    let two = Problem { h: Hessian::Dense(&[1.0, 0.0, 0.0, 1.0]), g: &[1.0; 2], l: &[0.0; 2], u: &[1.0; 2], x0: None };
    let csc = |colptr: &[usize], rowind: &[usize], values: &[f64]| Csc { nrows: 2, ncols: 2, colptr: colptr.to_vec(), rowind: rowind.to_vec(), values: values.to_vec() };
    let (broken, twice) = (csc(&[0, 2, 1], &[0], &[1.0]), csc(&[0, 0, 2], &[1, 1], &[1.0, 1.0]));
    let skew = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (v[1], -v[0]);
    let text = |p: Problem, o: Options| solve(&p, &o).unwrap_err().to_string();
    let o = Options::default();
    for (have, want) in [
        (text(Problem { l: &[0.0], ..two }, o), "l has the wrong size"),
        (text(Problem { h: Hessian::Sparse(&broken), ..two }, o), "H is not a valid CSC matrix"),
        (text(Problem { h: Hessian::Sparse(&twice), ..two }, o), "H has two entries at (1, 1)"),
        (text(Problem { g: &[INF, 0.0], ..two }, o), "g has an entry that is not a finite number"),
        (text(Problem { g: &[0.99e-150, 0.0], ..two }, o), "g has a number below 1e-150 or above 1e150 in magnitude: rescale the problem"),
        (text(Problem { g: &[1.01e150, 0.0], ..two }, o), "g has a number below 1e-150 or above 1e150 in magnitude: rescale the problem"),
        (text(Problem { l: &[0.0, 2.0], ..two }, o), "the bounds of variable 1 are crossed or not valid"),
        (text(Problem { h: Hessian::Dense(&[1.0, 2.0, 3.0, 9.0]), ..two }, o), "H is not symmetric at (0, 1)"),
        (text(Problem { h: Hessian::Product(Product { apply: &skew, diagonal: None, error: None }), ..two }, o), "the product is not that of a symmetric matrix"),
        (text(two, Options { tol: 0.11, ..o }), "option tol is out of range"),
    ] {
        assert_eq!(have, want);
    }
    assert_eq!(Error::TooLarge.to_string(), "too many variables");
    assert!(solve(&Problem { g: &[1e-150, 1e150], ..two }, &o).is_ok() && solve(&two, &Options { tol: 0.1, ..o }).is_ok());
}

/// Two remarks of the reviews. A matrix without an entry below the diagonal is the upper triangle: [1 5; 0 1] is [1 5; 5 1], with the least
/// value -4 on [-1, 1]^2. And a function without its diagonal is Stalled where g^2 h is above the largest f64; with it, and as a matrix, solved.
#[test]
fn as_the_specification_warns() {
    let c = Csc { nrows: 2, ncols: 2, colptr: vec![0, 1, 3], rowind: vec![0, 0, 1], values: vec![1.0, 5.0, 1.0] };
    let s = solve(&Problem { h: Hessian::Sparse(&c), g: &[0.0; 2], l: &[-1.0; 2], u: &[1.0; 2], x0: None }, &Options::default()).unwrap();
    assert_eq!((s.status, s.objective), (Status::KktPoint, -4.0));
    let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (1e100 * v[0], 1e100 * v[1]);
    let f = |diagonal| Hessian::Product(Product { apply: &apply, diagonal, error: None });
    for (h, status, x) in [(f(None), Status::Stalled, 0.0), (f(Some(&[1e100; 2])), Status::Converged, 1e10), (Hessian::Dense(&[1e100, 0.0, 0.0, 1e100]), Status::Optimal, 1e10)] {
        let s = solve(&Problem { h, g: &[-1e110; 2], l: &[-INF; 2], u: &[INF; 2], x0: None }, &Options::default()).unwrap();
        assert_eq!(s.status, status);
        near("x", s.x[0], x, 1e-7);
    }
    // a strictly convex function whose small curvature is within its `error`: NearlyUnbounded, with the diagonal too
    let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (5e8 * v[0], 1e-8 * v[1]);
    let h = Hessian::Product(Product { apply: &apply, diagonal: Some(&[5e8, 1e-8]), error: Some(5e-8) });
    assert_eq!(solve(&Problem { h, g: &[-1.0, -1e-8], l: &[-INF; 2], u: &[INF; 2], x0: None }, &Options::default()).unwrap().status, Status::NearlyUnbounded);
    // a true ray that only the matrix shows: H = bb', and x falls along (3, 0, 0, 0, -2)
    let b = [2.0, 2.0, 1.0, -3.0, 3.0];
    let h: Vec<f64> = (0..25).map(|k| b[k / 5] * b[k % 5]).collect();
    let apply = |v: &[f64], out: &mut [f64]| {
        let t: f64 = b.iter().zip(v).map(|(b, v)| b * v).sum();
        out.iter_mut().zip(b).for_each(|(o, b)| *o = b * t);
    };
    let diagonal = b.map(|v| v * v);
    let f = |diagonal, error| Hessian::Product(Product { apply: &apply, diagonal, error });
    for (h, status) in [
        (Hessian::Dense(&h), Status::Unbounded), (f(Some(&diagonal), None), Status::NearlyUnbounded), (f(None, None), Status::IterationLimit), (f(None, Some(1e-14)), Status::IterationLimit),
    ] {
        let p = Problem { h, g: &[-0.7786, -0.1594, -0.1847, -0.4832, 0.1728], l: &[-1.0, -1.0, -1.0, -1.0, -INF], u: &[INF, 1.0, 1.0, 1.0, 1.0], x0: None };
        let s = solve(&p, &Options { max_products: 2000, ..Options::default() }).unwrap();
        assert_eq!(s.status, status);
        assert!(status != Status::Unbounded || s.ray.unwrap().d == [3.0, 0.0, 0.0, 0.0, -2.0]);
    }
}
