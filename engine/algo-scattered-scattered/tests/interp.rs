use scattered::*;

const GO: Stop = &|| false;

/// A generator for tests: a full-period linear congruential one (the multiplier is 1 mod 4), upper bits folded in.
struct Rng(u64);
impl Rng {
    fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(0x9e37_79b9_7f4a_7c15).wrapping_add(1);
        ((self.0 ^ (self.0 >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn points<const D: usize>(&mut self, n: usize) -> Vec<[f64; D]> {
        (0..n).map(|_| std::array::from_fn(|_| self.u())).collect()
    }
}

fn values<const D: usize>(p: &[[f64; D]], f: impl Fn(&[f64; D]) -> f64) -> Vec<f64> {
    p.iter().map(f).collect()
}

fn with(duplicates: Duplicates) -> Options {
    Options { duplicates, ..Options::default() }
}

fn near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        assert!((x - y).abs() <= tol || x.is_nan() && y.is_nan(), "{i}: {x} {y}");
    }
}

/// Convex combinations of the data points: inside the hull, or a hair outside by rounding.
fn mixes<const D: usize>(r: &mut Rng, p: &[[f64; D]], m: usize) -> Vec<[f64; D]> {
    (0..m).map(|_| {
        let w: Vec<f64> = (0..5).map(|_| r.u()).collect();
        let i: Vec<usize> = (0..5).map(|_| (r.u() * p.len() as f64) as usize).collect();
        let t: f64 = w.iter().sum();
        std::array::from_fn(|x| (0..5).map(|k| w[k] / t * p[i[k]][x]).sum())
    }).collect()
}

#[test]
fn linear_functions_are_reproduced() {
    let mut r = Rng(1);
    let p = r.points::<2>(500);
    let q = mixes(&mut r, &p, 3000);
    let g = |p: &[f64; 2]| 3.0 - 2.0 * p[0] + 7.0 * p[1];
    let f = Interp2::new(&p, &values(&p, g), 1, &Options::default(), GO).unwrap();
    let want = values(&q, g);
    near(&f.linear(&q, &OUT_NAN, GO).unwrap(), &want, 1e-14);
    near(&f.natural(&q, &OUT_NAN, GO).unwrap(), &want, 1e-14);
    // the iteration stops at a tolerance: Nielson's Corollary 2.2 holds in the limit
    let c = f.gradients(1e-13, 1000, GO).unwrap();
    assert!(c.converged);
    near(&f.cubic(&c, &q, &OUT_NAN, GO).unwrap(), &want, 1e-12);
    let p = r.points::<3>(500);
    let q = mixes(&mut r, &p, 3000);
    let g = |p: &[f64; 3]| 3.0 - 2.0 * p[0] + 7.0 * p[1] + p[2];
    let f = Interp3::new(&p, &values(&p, g), 1, &Options::default(), GO).unwrap();
    near(&f.linear(&q, &OUT_NAN, GO).unwrap(), &values(&q, g), 2e-14);
}

#[test]
fn quadratics_are_reproduced_from_their_gradients_and_approximated_without() {
    let mut r = Rng(2);
    let p = r.points::<2>(2000);
    let q = mixes(&mut r, &p, 3000);
    let g = |p: &[f64; 2]| 1.0 + p[0] - p[1] + 2.0 * p[0] * p[0] - 3.0 * p[0] * p[1] + 0.5 * p[1] * p[1];
    let d: Vec<f64> = p.iter().flat_map(|p| [1.0 + 4.0 * p[0] - 3.0 * p[1], -1.0 - 3.0 * p[0] + p[1]]).collect();
    let f = Interp2::new(&p, &values(&p, g), 1, &Options::default(), GO).unwrap();
    let c = f.with_gradients(&d).unwrap();
    near(&f.cubic(&c, &q, &OUT_NAN, GO).unwrap(), &values(&q, g), 1e-13);
    near(&f.gradient_values(&c), &d, 0.0);
    let c = f.gradients(1e-6, 400, GO).unwrap();
    near(&f.cubic(&c, &q, &OUT_NAN, GO).unwrap(), &values(&q, g), 5e-3);
}

#[test]
fn the_cubic_is_continuously_differentiable() {
    let mut r = Rng(3);
    let p = r.points::<2>(200);
    let v: Vec<f64> = (0..200).map(|_| r.u()).collect();
    let f = Interp2::new(&p, &v, 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-6, 400, GO).unwrap();
    let (cells, nb) = (f.cells(), f.neighbours());
    let mut seen = 0;
    for (c, n) in cells.iter().zip(&nb) {
        for i in 0..3 {
            if n[i].is_none() {
                continue;
            }
            let (a, b) = (p[c[(i + 1) % 3]], p[c[(i + 2) % 3]]);
            let len = (b[0] - a[0]).hypot(b[1] - a[1]);
            let t = r.u();
            let m = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
            let u = [(b[1] - a[1]) / len, (a[0] - b[0]) / len];
            // one-sided second-order differences across the edge, small against the cells
            let h = 1e-7 * len;
            let q: Vec<[f64; 2]> = [-2.0, -1.0, 0.0, 1.0, 2.0].iter().map(|k| [m[0] + k * h * u[0], m[1] + k * h * u[1]]).collect();
            let w = f.cubic(&g, &q, &OUT_NAN, GO).unwrap();
            let (l, s) = ((3.0 * w[2] - 4.0 * w[1] + w[0]) / (2.0 * h), (-3.0 * w[2] + 4.0 * w[3] - w[4]) / (2.0 * h));
            if l.is_finite() && s.is_finite() && len > 0.03 {
                assert!((l - s).abs() < 1e-4 * (1.0 + l.abs()), "{l} {s}");
                seen += 1;
            }
        }
    }
    assert!(seen > 500, "{seen}");
}

#[test]
fn data_points_edges_and_the_hull() {
    // a square and its centre
    let p = [[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0], [1.0, 1.0]];
    let v = [1.0, 2.0, 4.0, 8.0, 16.0];
    let f = Interp2::new(&p, &v, 1, &Options::default(), GO).unwrap();
    let c = f.gradients(1e-6, 400, GO).unwrap();
    for g in [f.linear(&p, &OUT_NAN, GO), f.natural(&p, &OUT_NAN, GO), f.cubic(&c, &p, &OUT_NAN, GO)] {
        assert_eq!(g.unwrap(), v);
    }
    let up = 2f64.next_up();
    // on the hull; on an inner edge; one ulp outside; far outside; infinite; NaN
    let q = [[0.5, 0.0], [0.5, 0.5], [up, 1.0], [5.0, 5.0], [f64::INFINITY, 0.0], [f64::NAN, 0.0]];
    let nan = f64::NAN;
    near(&f.linear(&q, &OUT_NAN, GO).unwrap(), &[1.25, 8.5, nan, nan, nan, nan], 0.0);
    // natural: linear on the hull; at (1/2, 1/2) by symmetry only the areas of (0,0), (1,1) and the two other corners matter
    let n = f.natural(&q, &OUT_NAN, GO).unwrap();
    assert_eq!(n[0], 1.25);
    let w = f.natural_weights(&q, GO).unwrap();
    assert_eq!((w[1].len(), w[2].len()), (4, 0));
    let sum: f64 = w[1].iter().map(|x| x.1).sum();
    assert!((sum - 1.0).abs() < 1e-15);
    // with SciPy's tolerance one ulp outside counts as inside, and only that
    let o = Outside { rule: Rule::Fill(-1.0), tol: SCIPY_TOL };
    let r = f.linear(&q, &o, GO).unwrap();
    near(&r, &[1.25, 8.5, 3.0, -1.0, -1.0, nan], 1e-14);
    assert!((f.natural(&q, &o, GO).unwrap()[2] - 3.0).abs() < 1e-14);
    assert!((f.cubic(&c, &q, &o, GO).unwrap()[2] - f.cubic(&c, &[[2.0, 1.0]], &o, GO).unwrap()[0]).abs() < 1e-14);
    let o = Outside { rule: Rule::Nearest, tol: 0.0 };
    assert_eq!(f.linear(&[[5.0, 5.0], [-1.0, 0.5], [2.0, 9.0]], &o, GO).unwrap(), [4.0, 1.0, 4.0]);
    for tol in [-1.0, 0.5, f64::NAN] {
        assert!(matches!(f.linear(&q, &Outside { rule: Rule::Nearest, tol }, GO), Err(Error::Option(_))));
    }
}

#[test]
fn the_tolerance_at_a_corner_sees_both_sides() {
    // just beyond the corner (0, 0): either facet may end the walk; the answer is the same from any start
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1e-3, 1e-3], [0.4, 0.3]];
    let f = Interp2::new(&p, &[1.0, 2.0, 3.0, 4.0, 5.0], 1, &Options::default(), GO).unwrap();
    let o = Outside { rule: Rule::Fill(f64::NAN), tol: 1e-10 };
    let q = [-1e-14, -1e-14];
    let a = f.linear(&[q], &o, GO).unwrap()[0];
    assert!((a - 1.0).abs() < 1e-9);
    for from in [[0.9, 0.05], [0.05, 0.9], [1e-4, 1e-4]] {
        assert_eq!(f.linear(&[from, q], &o, GO).unwrap()[1], a);
    }
    assert!(f.linear(&[[-1e-6, -1e-6]], &o, GO).unwrap()[0].is_nan());
}

#[test]
fn an_answer_on_a_face_is_the_same_from_every_start() {
    // the middle of the diagonal, alone and after a query on either side of it (from the outside check of round 3)
    let f = Interp2::new(&[[5.0, 7.0], [2.0, 5.0], [5.0, 2.0], [2.0, 4.0]], &[7.0, 1.0, 0.0, 5.0], 1, &Options::default(), GO).unwrap();
    let q = [3.5, 3.5];
    let (a, w, c) = (f.natural(&[q], &OUT_NAN, GO).unwrap()[0], f.natural_weights(&[q], GO).unwrap().remove(0), f.locate(&[q], GO).unwrap()[0]);
    assert!((a - 2.75).abs() < 1e-15);
    for other in [[3.6, 3.2], [3.2, 4.0], [4.9, 6.0], [2.1, 4.2]] {
        for k in [0, 1] {
            let pair = if k == 0 { [q, other] } else { [other, q] };
            assert_eq!(f.natural(&pair, &OUT_NAN, GO).unwrap()[k], a);
            assert_eq!(f.natural_weights(&pair, GO).unwrap()[k], w);
            assert_eq!(f.locate(&pair, GO).unwrap()[k], c);
        }
    }
    // all methods on whole and half coordinates, alone, in two orders and among many (which refines the grid of starts)
    let mut r = Rng(31);
    let half = |r: &mut Rng| (r.u() * 13.0).floor() / 2.0;
    for _ in 0..30 {
        let p: Vec<[f64; 2]> = (0..12).map(|_| [half(&mut r).floor(), half(&mut r).floor()]).collect();
        let v: Vec<f64> = p.iter().map(|_| (r.u() * 9.0).floor()).collect();
        let Ok(f) = Interp2::new(&p, &v, 1, &Options::default(), GO) else { continue };
        let g = f.gradients(1e-6, 400, GO).unwrap();
        let q: Vec<[f64; 2]> = (0..169).map(|i| [(i % 13) as f64 / 2.0, (i / 13) as f64 / 2.0]).collect();
        let back: Vec<[f64; 2]> = q.iter().rev().copied().collect();
        let bits = |x: Vec<f64>| x.into_iter().map(f64::to_bits).collect::<Vec<_>>();
        let run = |q: &[[f64; 2]]| {
            let (a, b) = (f.linear(q, &OUT_NAN, GO).unwrap(), f.natural(q, &OUT_NAN, GO).unwrap());
            let c = f.cubic(&g, q, &OUT_NAN, GO).unwrap();
            (bits(a), bits(b), bits(c), f.locate(q, GO).unwrap(), f.natural_weights(q, GO).unwrap())
        };
        let alone: Vec<_> = q.iter().map(|q| run(&[*q])).collect();
        let (many, mut turned) = (run(&q), run(&back));
        turned.0.reverse();
        turned.1.reverse();
        turned.2.reverse();
        turned.3.reverse();
        turned.4.reverse();
        assert_eq!(many, turned);
        for (k, a) in alone.into_iter().enumerate() {
            assert_eq!((a.0[0], a.1[0], a.2[0], a.3[0], &a.4[0]), (many.0[k], many.1[k], many.2[k], many.3[k], &many.4[k]), "{:?}", q[k]);
        }
    }
    // in space: data points, edges with many cells around them, facets
    for _ in 0..30 {
        let p: Vec<[f64; 3]> = (0..20).map(|_| std::array::from_fn(|_| (r.u() * 4.0).floor())).collect();
        let v: Vec<f64> = p.iter().map(|_| r.u()).collect();
        let Ok(f) = Interp3::new(&p, &v, 1, &Options::default(), GO) else { continue };
        let q: Vec<[f64; 3]> = (0..343).map(|i| [(i % 7) as f64 / 2.0, (i / 7 % 7) as f64 / 2.0, (i / 49) as f64 / 2.0]).collect();
        let back: Vec<[f64; 3]> = q.iter().rev().copied().collect();
        let (c, mut d) = (f.locate(&q, GO).unwrap(), f.locate(&back, GO).unwrap());
        let (a, mut b) = (f.linear(&q, &OUT_NAN, GO).unwrap(), f.linear(&back, &OUT_NAN, GO).unwrap());
        d.reverse();
        b.reverse();
        assert_eq!(c, d);
        assert!(a.iter().zip(&b).all(|(a, b)| a.to_bits() == b.to_bits()));
        let cells = f.cells();
        for (k, q) in q.iter().enumerate() {
            assert_eq!(f.locate(&[*q], GO).unwrap()[0], c[k]);
            // the first of all cells that have it (whole and half coordinates: these determinants are exact)
            let has = |t: &[usize; 4]| (0..4).all(|i| {
                let mut s = t.map(|j| p[j]);
                s[i] = *q;
                let d = |a: usize, x: usize| s[a][x] - s[0][x];
                (0..3).map(|x| d(1, x) * (d(2, (x + 1) % 3) * d(3, (x + 2) % 3) - d(2, (x + 2) % 3) * d(3, (x + 1) % 3))).sum::<f64>() <= 0.0
            });
            assert_eq!(c[k], cells.iter().position(has));
            // a data point: the first cell that has it
            if let Some(i) = p.iter().position(|p| p == q) {
                assert_eq!(c[k], cells.iter().position(|c| c.contains(&i)));
            }
        }
    }
}

#[test]
fn the_cell_at_the_hull_is_the_nearest_or_the_roomiest_of_equals() {
    // SPEC.md, section 2, from the cells alone: admitted by coordinates >= -tol; the nearest; within 1e-6 tol diam of it, the largest
    // smallest coordinate. Decided here in f64, so cases close to one of the limits are skipped.
    let (mut r, tol) = (Rng(32), 0.01);
    let (mut equal, mut wide, mut seen) = (0, 0, 0);
    for _ in 0..4000 {
        // a corner at (0, 0) with cells on both sides, and queries beyond it: about equally far from both
        let mut p = vec![[0.0, 0.0], [1.0, 0.1 + 0.4 * r.u()], [0.1 + 0.4 * r.u(), 1.0]];
        p.extend((0..2).map(|_| { let a = 0.1 + 0.3 * r.u(); [a, a * (0.8 + 0.4 * r.u())] }));
        let v: Vec<f64> = (0..5).map(|_| r.u()).collect();
        let f = Interp2::new(&p, &v, 1, &Options::default(), GO).unwrap();
        // beside the end of the wedge where (0, 0) is the nearest point: there one distance starts to be the smaller one
        let e = p[1];
        let (l, h, s) = (e[0].hypot(e[1]), 0.004 * r.u(), 10f64.powf(-2.0 - 4.0 * r.u()));
        let q = [(s * e[0] + h * e[1]) / l, (s * e[1] - h * e[0]) / l];
        let (lo, hi) = p.iter().fold(([9.0f64; 2], [-9.0f64; 2]), |(a, b), p| ([a[0].min(p[0]), a[1].min(p[1])], [b[0].max(p[0]), b[1].max(p[1])]));
        let same = 1e-6 * tol * (hi[0] - lo[0]).hypot(hi[1] - lo[1]);
        let mut good: Vec<(f64, f64, f64)> = Vec::new(); // distance, smallest coordinate, value
        let mut close = false;
        for c in f.cells() {
            let t = c.map(|i| p[i]);
            let area = |a: [f64; 2], b: [f64; 2], c: [f64; 2]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            let all = area(t[0], t[1], t[2]);
            let w = [area(q, t[1], t[2]) / all, area(t[0], q, t[2]) / all, area(t[0], t[1], q) / all];
            let low = w[0].min(w[1]).min(w[2]);
            close |= (low + tol).abs() < 1e-9;
            if low >= -tol {
                let side = |a: [f64; 2], b: [f64; 2]| {
                    let d = [b[0] - a[0], b[1] - a[1]];
                    let k = (((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])).clamp(0.0, 1.0);
                    (q[0] - a[0] - k * d[0]).hypot(q[1] - a[1] - k * d[1])
                };
                good.push((side(t[0], t[1]).min(side(t[1], t[2])).min(side(t[2], t[0])), low, (0..3).map(|i| w[i] * v[c[i]]).sum()));
            }
        }
        let best = good.iter().fold(f64::INFINITY, |a, g| a.min(g.0));
        close |= good.iter().any(|g| ((g.0 - best) / same - 1.0).abs() < 0.01);
        let within = |s: f64| good.iter().filter(|g| g.0 <= best + s).fold((0.0, -1.0, 0.0), |a, g| if g.1 > a.1 { *g } else { a });
        let (a, want) = (f.linear(&[q], &Outside { rule: Rule::Fill(-7.0), tol }, GO).unwrap()[0], within(same));
        if good.is_empty() || close {
            continue;
        }
        assert!((a - want.2).abs() < 1e-12, "{p:?} {q:?}: {a}, not {}", want.2);
        // how many of the cases tell this width from a smaller and from a larger one?
        seen += 1;
        equal += (within(1e-3 * same).2 != want.2) as i32;
        wide += (within(1e2 * same).2 != want.2) as i32;
    }
    assert!(seen > 1000 && equal > 10 && wide > 10, "{seen} {equal} {wide}");
}

#[test]
fn ties_depend_on_the_points_only() {
    // four cocircular points: the largest one, (1, 1), is lifted most, so the diagonal is the other one
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]];
    let v = [0.0, 0.0, 0.0, 1.0];
    let mut order = vec![[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1], [1, 3, 0, 2]];
    order.push([0, 3, 1, 2]);
    for o in order {
        let f = Interp2::new(&o.map(|i| p[i]), &o.map(|i| v[i]), 1, &Options::default(), GO).unwrap();
        assert_eq!(f.linear(&[[0.5, 0.5], [0.75, 0.75], [0.25, 0.25]], &OUT_NAN, GO).unwrap(), [0.0, 0.5, 0.0]);
        // Sibson's coordinates don't depend on the triangulation: 1/4 each in the middle
        near(&f.natural(&[[0.5, 0.5]], &OUT_NAN, GO).unwrap(), &[0.25], 1e-16);
    }
    // a cube: no flat cell, volume 1
    let c: Vec<[f64; 3]> = (0..8).map(|i| [(i & 1) as f64, (i >> 1 & 1) as f64, (i >> 2) as f64]).collect();
    let f = Interp3::new(&c, &[0.0; 8], 1, &Options::default(), GO).unwrap();
    assert!((5..=6).contains(&f.cells().len()));
    assert_eq!(f.linear(&[[0.3, 0.9, 1.0]], &OUT_NAN, GO).unwrap(), [0.0]);
}

#[test]
fn coincident_points() {
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 0.0], [-0.0, 0.0], [1.0, 0.0]];
    let v = [1.0, 2.0, 3.0, 5.0, 2.0, 11.0];
    let q = [[1.0, 0.0], [0.0, 0.0], [0.5, 0.0]];
    let f = Interp2::new(&p, &v, 1, &with(Duplicates::First), GO).unwrap();
    assert_eq!(f.linear(&q, &OUT_NAN, GO).unwrap(), [2.0, 1.0, 1.5]);
    assert_eq!(f.representatives(), [0, 1, 2, 1, 0, 1]);
    let f = Interp2::new(&p, &v, 1, &with(Duplicates::Mean), GO).unwrap();
    assert_eq!(f.linear(&q, &OUT_NAN, GO).unwrap(), [6.0, 1.5, 3.75]);
    assert_eq!(Nearest2::new(&p, &v, 1, &with(Duplicates::Mean), GO).unwrap().eval(&q[..2], GO).unwrap(), [6.0, 1.5]);
    assert_eq!(Interp2::new(&p, &v, 1, &with(Duplicates::Refuse), GO).unwrap_err(), Error::Duplicate(0, 4));
    // the mean of equal values is that value, and of large ones is finite
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 0.0], [1.0, 0.0]];
    for x in [0.1, f64::MAX] {
        let f = Interp2::new(&p, &[0.0, x, 0.0, x, x], 1, &with(Duplicates::Mean), GO).unwrap();
        assert_eq!(f.linear(&[[1.0, 0.0]], &OUT_NAN, GO).unwrap(), [x]);
    }
}

#[test]
fn too_few_dimensions() {
    let e = |p: &[[f64; 2]]| Interp2::new(p, &vec![0.0; p.len()], 1, &Options::default(), GO).unwrap_err();
    assert_eq!(e(&[]), Error::Empty);
    assert_eq!(e(&[[1.0, 2.0]]), Error::Degenerate { rank: 0 });
    assert_eq!(e(&[[1.0, 2.0]; 4]), Error::Degenerate { rank: 0 });
    assert_eq!(e(&[[0.0, 0.0], [1.0, 3.0], [2.0, 6.0], [-5.0, -15.0]]), Error::Degenerate { rank: 1 });
    assert_eq!(e(&[[0.0, 0.0], [1.0, f64::NAN]]), Error::NonFinite(1));
    assert_eq!(e(&[[f64::INFINITY, 0.0]]), Error::NonFinite(0));
    // 0.1, 0.2, 0.3 aren't collinear with these doubles for y (0.1 + 0.2 != 0.3): a very thin triangle, not an error
    let thin = [[1.0, 0.1], [2.0, 0.2], [3.0, 0.3]];
    let f = Interp2::new(&thin, &[1.0, 2.0, 3.0], 1, &Options::default(), GO).unwrap();
    assert_eq!(f.linear(&thin, &OUT_NAN, GO).unwrap(), [1.0, 2.0, 3.0]);
    let e = |p: &[[f64; 3]]| Interp3::new(p, &vec![0.0; p.len()], 1, &Options::default(), GO).unwrap_err();
    assert_eq!(e(&[[0.0; 3], [1.0, 1.0, 1.0], [2.0, 2.0, 2.0], [3.0, 3.0, 3.0]]), Error::Degenerate { rank: 1 });
    assert_eq!(e(&[[0.0; 3], [1.0, 0.0, 1.0], [0.0, 1.0, 1.0], [3.0, 2.0, 5.0], [1.0, 1.0, 2.0]]), Error::Degenerate { rank: 2 });
    // nearest works anyway
    let n = Nearest2::new(&[[0.0, 0.0], [1.0, 1.0]], &[5.0, 6.0], 1, &Options::default(), GO).unwrap();
    assert_eq!(n.eval(&[[0.4, 0.4], [0.5, 0.5], [9.0, 1.0]], GO).unwrap(), [5.0, 5.0, 6.0]);
    let r = n.eval(&[[f64::NAN, 0.0], [f64::INFINITY, 0.0]], GO).unwrap();
    assert!(r.iter().all(|x| x.is_nan()));
    assert_eq!(Nearest3::new(&[[1.0; 3]], &[7.0], 1, &Options::default(), GO).unwrap().indices(&[[1e300, -1e300, 0.0]], GO).unwrap(), [Some(0)]);
}

#[test]
fn values_that_are_not_numbers() {
    let mut r = Rng(5);
    let p: Vec<[f64; 2]> = (0..49).map(|i| [(i % 7) as f64 + 0.1 * r.u(), (i / 7) as f64 + 0.1 * r.u()]).collect();
    let mut v = values(&p, |p| p[0]);
    v[0] = f64::NAN;
    v[8] = f64::INFINITY;
    let f = Interp2::new(&p, &v, 1, &Options::default(), GO).unwrap();
    let far = [[5.0, 5.0], [3.5, 5.2]];
    let g = f.gradients(1e-10, 1000, GO).unwrap();
    assert!(g.converged);
    // only the cells that touch them suffer, also in the cubic
    near(&f.linear(&far, &OUT_NAN, GO).unwrap(), &[5.0, 3.5], 1e-13);
    near(&f.cubic(&g, &far, &OUT_NAN, GO).unwrap(), &[5.0, 3.5], 1e-8);
    near(&f.natural(&far, &OUT_NAN, GO).unwrap(), &[5.0, 3.5], 1e-13);
    assert!(f.linear(&[[0.3, 0.3]], &OUT_NAN, GO).unwrap()[0].is_nan());
    // a vertex of weight 0 has no say: at the data points around
    let q = [p[1], p[7], p[9]];
    let want = [v[1], v[7], v[9]];
    assert_eq!(f.linear(&q, &OUT_NAN, GO).unwrap(), want);
    assert_eq!(f.cubic(&g, &q, &OUT_NAN, GO).unwrap(), want);
    assert_eq!(f.natural(&q, &OUT_NAN, GO).unwrap(), want);
    assert_eq!(f.linear(&[p[8]], &OUT_NAN, GO).unwrap(), [f64::INFINITY]);
}

#[test]
fn columns_rescaling_and_limits() {
    let mut r = Rng(6);
    let p: Vec<[f64; 2]> = r.points::<2>(100).into_iter().map(|p| [p[0] * 1e6, p[1] * 1e-3]).collect();
    let q = mixes(&mut r, &p, 200);
    let a = values(&p, |p| p[0]);
    let b = values(&p, |p| p[1] * 1e3 + 1.0);
    let ab: Vec<f64> = a.iter().zip(&b).flat_map(|(x, y)| [*x, *y]).collect();
    let opt = Options { rescale: true, ..Options::default() };
    let f = Interp2::new(&p, &ab, 2, &opt, GO).unwrap();
    let o = Outside { rule: Rule::Fill(f64::NAN), tol: SCIPY_TOL };
    let g = f.gradients(1e-12, 1000, GO).unwrap();
    for w in [f.linear(&q, &o, GO).unwrap(), f.natural(&q, &o, GO).unwrap(), f.cubic(&g, &q, &o, GO).unwrap()] {
        for (w, q) in w.chunks(2).zip(&q) {
            assert!((w[0] - q[0]).abs() < 1e-5 && (w[1] - (q[1] * 1e3 + 1.0)).abs() < 1e-11, "{w:?} {q:?}");
        }
    }
    let d = f.gradient_values(&g);
    assert!((d[0] - 1.0).abs() < 1e-9 && d[1].abs() < 1e-2 && d[2].abs() < 1e-15 && (d[3] - 1e3).abs() < 1e-6, "{:?}", &d[..4]);
    let g2 = f.with_gradients(&d).unwrap();
    near(&f.cubic(&g2, &q[..1], &o, GO).unwrap(), &f.cubic(&g, &q[..1], &o, GO).unwrap(), 1e-8);
    // sizes
    assert_eq!(Interp2::new(&p, &ab[1..], 2, &opt, GO).unwrap_err(), Error::Length);
    assert_eq!(Interp2::new(&p, &[], 0, &opt, GO).unwrap_err(), Error::Length);
    assert_eq!(f.with_gradients(&d[1..]).unwrap_err(), Error::Length);
    assert_eq!(Interp2::new(&p, &a, 1, &Options { max_cells: 50, ..Options::default() }, GO).unwrap_err(), Error::TooLarge);
    assert_eq!(f.linear(&[], &o, GO).unwrap(), []);
    // gradients of another interpolant
    let s = Interp2::new(&p[..50], &a[..50], 1, &opt, GO).unwrap();
    assert_eq!(s.cubic(&g, &q, &o, GO).unwrap_err(), Error::Length);
}

#[test]
fn stop_is_asked() {
    let mut r = Rng(7);
    let p = r.points::<3>(3000);
    let v = vec![0.0; 3000];
    let count = std::cell::Cell::new(0);
    let f = Interp3::new(&p, &v, 1, &Options::default(), &|| { count.set(count.get() + 1); false }).unwrap();
    let n = count.get();
    assert!(n > 10);
    for k in 0..n {
        count.set(0);
        let e = Interp3::new(&p, &v, 1, &Options::default(), &|| { count.set(count.get() + 1); count.get() > k });
        assert_eq!(e.unwrap_err(), Error::Interrupted);
    }
    assert_eq!(f.linear(&p, &OUT_NAN, &|| true).unwrap_err(), Error::Interrupted);
}

/// `stop` is asked often in this call, which ends as soon as the answer is true, at any time.
fn often<T>(run: impl Fn(Stop) -> Result<T, Error>) {
    let count = std::cell::Cell::new(0);
    let after = |k: usize| {
        count.set(0);
        run(&|| { count.set(count.get() + 1); count.get() > k }).err()
    };
    assert_eq!(after(usize::MAX), None);
    let n = count.get();
    assert!(n > 30, "asked {n} times");
    for k in [0, 1, n / 2, n - 1] {
        assert_eq!(after(k), Some(Error::Interrupted));
        assert_eq!(count.get(), k + 1);
    }
}

#[test]
fn stop_is_asked_by_work_and_not_by_queries() {
    // 255 queries of about n / 8 steps each: with one question every 256 queries there was one in a call
    let (mut r, n) = (Rng(8), 100_000);
    let opt = Options::default();
    let mut p: Vec<[f64; 2]> = (0..n).map(|_| [r.u(), 0.0]).collect();
    p.iter_mut().for_each(|p| p[1] = p[0] * p[0]);
    let f = Interp2::new(&p, &vec![0.0; n], 1, &opt, GO).unwrap();
    let g = f.with_gradients(&vec![0.0; 2 * n]).unwrap();
    let q: Vec<[f64; 2]> = (0..255).map(|_| { let a = r.u(); [a, a * a + 0.3 * r.u() * (1.0 - a)] }).collect();
    often(|s| f.linear(&q, &OUT_NAN, s));
    often(|s| f.cubic(&g, &q, &OUT_NAN, s));
    often(|s| f.locate(&q, s));
    // (a query on the parabola asks about 90 times by itself, one in the middle of the circle about 9)
    often(|s| f.natural(&q[..1], &OUT_NAN, s));
    often(|s| f.natural_weights(&q[..1], s));
    // a line and two points in space
    let mut p: Vec<[f64; 3]> = (0..n).map(|i| [i as f64, 0.0, 0.0]).collect();
    p.extend([[0.5, 1.0, 0.0], [0.5, 0.0, 1.0]]);
    let f = Interp3::new(&p, &vec![0.0; n + 2], 1, &opt, GO).unwrap();
    let q: Vec<[f64; 3]> = (0..255).map(|_| [r.u() * n as f64, 0.3 * r.u(), 0.3 * r.u()]).collect();
    often(|s| f.linear(&q, &OUT_NAN, s));
    // the search at the hull: refused after a look at the cells within the tolerance
    let p = r.points::<2>(n);
    let f = Interp2::new(&p, &vec![0.0; n], 1, &opt, GO).unwrap();
    let q: Vec<[f64; 2]> = (0..255).map(|_| [r.u(), -0.001]).collect();
    often(|s| f.linear(&q, &Outside { rule: Rule::Fill(0.0), tol: 0.01 }, s));
    // the k-d tree: nearly all points equally far from the centre
    let p: Vec<[f64; 2]> = (0..n).map(|_| { let a = 6.3 * r.u(); [a.cos(), a.sin()] }).collect();
    let t = Nearest2::new(&p, &vec![0.0; n], 1, &opt, GO).unwrap();
    often(|s| t.indices(&[[0.0, 0.0]; 8], s));
    often(|s| t.eval(&[[0.0, 0.0]; 8], s));
    // many columns
    let f = Interp2::new(&p[..100], &vec![0.0; 100 * 10_000], 10_000, &opt, GO).unwrap();
    often(|s| f.linear(&[[0.1, 0.1]; 255], &OUT_NAN, s));
}

#[test]
fn rescaling_that_overflows_says_so() {
    let opt = Options { rescale: true, ..Options::default() };
    for p in [[[-1e308, 0.0], [1e308, 0.0], [0.0, 1.0]], [[1.7e308, 0.0], [1.6e308, 0.0], [1.5e308, 1.0]]] {
        let e = Interp2::new(&p, &[0.0; 3], 1, &opt, GO).unwrap_err();
        assert!(e.to_string().contains("overflows"), "{e:?}");
        assert!(Interp2::new(&p, &[0.0; 3], 1, &Options::default(), GO).is_ok());
    }
}

#[test]
fn the_gradient_beside_a_missing_value() {
    // all neighbours of (0, 0) but one have no value: the slope along the remaining edge, none across it
    let p = [[0.0, 0.0], [3.0, 4.0], [-4.0, 3.0], [-3.0, -4.0], [4.0, -3.0]];
    let nan = f64::NAN;
    let f = Interp2::new(&p, &[0.0, 5.0, nan, nan, nan], 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-10, 400, GO).unwrap();
    assert!(g.converged);
    near(&f.gradient_values(&g)[..4], &[0.6, 0.8, 0.6, 0.8], 1e-8);
    // no neighbour left: 0
    let f = Interp2::new(&p, &[1.0, nan, nan, nan, nan], 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-10, 400, GO).unwrap();
    assert!(g.converged && f.gradient_values(&g)[..2] == [0.0, 0.0]);
}

#[test]
fn equidistant_and_extreme_neighbours() {
    // 8 points at distance exactly 5 or 25 scaled by powers of two over the whole range
    for e in [-1060i32, -500, 0, 500, 1010] {
        let s = |x: f64| { let mut x = x; for _ in 0..e.abs() { x *= if e > 0 { 2.0 } else { 0.5 }; } x };
        let p: Vec<[f64; 2]> = [[3.0, 4.0], [-4.0, 3.0], [5.0, 0.0], [0.0, -5.0], [-3.0, -4.0]].iter().map(|p| [s(p[0]), s(p[1])]).collect();
        let n = Nearest2::new(&p, &[0.0; 5], 1, &Options::default(), GO).unwrap();
        let tiny = s(1.0) * 2f64.powi(-10);
        assert_eq!(n.indices(&[[0.0, 0.0], [tiny, 0.0], [0.0, -tiny], [-tiny, 0.0]], GO).unwrap(), [Some(0), Some(2), Some(3), Some(1)], "{e}");
        let f = Interp2::new(&p, &[1.0; 5], 1, &Options::default(), GO).unwrap();
        assert_eq!(f.linear(&[[0.0, 0.0]], &OUT_NAN, GO).unwrap(), [1.0]);
        assert_eq!(f.natural(&[[0.0, 0.0]], &OUT_NAN, GO).unwrap(), [1.0]);
    }
}

/// Rounded points of the hull's facets, and the facets' cells.
fn border<const D: usize>(r: &mut Rng, p: &[[f64; D]], cells: &[Vec<usize>], nb: &[Vec<Option<usize>>], m: usize) -> Vec<[f64; D]> {
    let mut sides = Vec::new();
    for (c, n) in cells.iter().zip(nb) {
        for i in 0..=D {
            if n[i].is_none() {
                sides.push((0..=D).filter(|&k| k != i).map(|k| c[k]).collect::<Vec<_>>());
            }
        }
    }
    (0..m).map(|_| {
        let s = &sides[(r.u() * sides.len() as f64) as usize];
        let w: Vec<f64> = s.iter().map(|_| r.u()).collect();
        let t: f64 = w.iter().sum();
        std::array::from_fn(|x| (0..D).map(|k| w[k] / t * p[s[k]][x]).sum())
    }).collect()
}

#[test]
fn rounded_points_of_turned_grids_and_cubes_count_as_inside() {
    // SciPy has a value at each of these (check review of round 1: 0 failures in 1500 for each set)
    let mut r = Rng(11);
    let o = Outside { rule: Rule::Fill(f64::NAN), tol: SCIPY_TOL };
    let (s, c) = 0.3f64.sin_cos();
    let mut outside = 0;
    for step in [1.0, 0.1, 1.0 / 7.0] {
        let p: Vec<[f64; 2]> = (0..121).map(|i| [(i % 11) as f64 * step, (i / 11) as f64 * step]).map(|p| [c * p[0] - s * p[1], s * p[0] + c * p[1]]).collect();
        let g = |p: &[f64; 2]| 1.0 + 2.0 * p[0] - 3.0 * p[1];
        let f = Interp2::new(&p, &values(&p, g), 1, &Options::default(), GO).unwrap();
        let cells: Vec<Vec<usize>> = f.cells().iter().map(|c| c.to_vec()).collect();
        let nb: Vec<Vec<Option<usize>>> = f.neighbours().iter().map(|c| c.to_vec()).collect();
        // whole sides too, not only from one point to the next
        let mut q = border(&mut r, &p, &cells, &nb, 1500);
        q.extend((0..1500).map(|k| { let (a, b) = [(0, 10), (10, 120), (120, 110), (110, 0)][k % 4]; let t = r.u(); [p[a][0] + t * (p[b][0] - p[a][0]), p[a][1] + t * (p[b][1] - p[a][1])] }));
        outside += f.locate(&q, GO).unwrap().iter().filter(|x| x.is_none()).count();
        let d = f.gradients(1e-6, 400, GO).unwrap();
        let want = values(&q, g);
        near(&f.linear(&q, &o, GO).unwrap(), &want, 1e-12);
        near(&f.natural(&q, &o, GO).unwrap(), &want, 1e-12);
        near(&f.cubic(&d, &q, &o, GO).unwrap(), &want, 1e-5);
        for k in [6, 2] {
            let h = step * 5.0 / (k - 1) as f64;
            let p: Vec<[f64; 3]> = (0..k * k * k).map(|i| [(i % k) as f64 * h, (i / k % k) as f64 * h, (i / k / k) as f64 * h])
                .map(|p| [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]).map(|p| [p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]]).collect();
            let g = |p: &[f64; 3]| 1.0 + 2.0 * p[0] - 3.0 * p[1] + p[2];
            let f = Interp3::new(&p, &values(&p, g), 1, &Options::default(), GO).unwrap();
            let cells: Vec<Vec<usize>> = f.cells().iter().map(|c| c.to_vec()).collect();
            let nb: Vec<Vec<Option<usize>>> = f.neighbours().iter().map(|c| c.to_vec()).collect();
            let q = border(&mut r, &p, &cells, &nb, 1500);
            outside += f.locate(&q, GO).unwrap().iter().filter(|x| x.is_none()).count();
            near(&f.linear(&q, &o, GO).unwrap(), &values(&q, g), 1e-12);
        }
    }
    assert!(outside > 2000, "{outside}");
}

#[test]
fn the_tolerance_sees_past_thin_cells() {
    let f = |p: &[[f64; 2]], q: [f64; 2], tol: f64| {
        let v: Vec<f64> = p.iter().map(|p| p[0]).collect();
        let o = Outside { rule: Rule::Fill(f64::NAN), tol };
        let f = Interp2::new(p, &v, 1, &Options::default(), GO).unwrap();
        let g = f.gradients(1e-6, 400, GO).unwrap();
        assert!(f.locate(&[q], GO).unwrap()[0].is_none() && f.linear(&[q], &OUT_NAN, GO).unwrap()[0].is_nan());
        [f.linear(&[q], &o, GO).unwrap()[0], f.natural(&[q], &o, GO).unwrap()[0], f.cubic(&g, &[q], &o, GO).unwrap()[0]]
    };
    // a sliver on the hull, its good neighbour behind it
    let thin = [[0.0, 0.0], [0.3, 0.21000000000000002], [0.8, 0.56], [0.0, 0.4]];
    for tol in [SCIPY_TOL, 1e-9, 0.01] {
        near(&f(&thin, [0.55, 0.385], tol), &[0.55; 3], 1e-6);
    }
    // near a corner the cell that admits the query isn't behind a facet that the query sees
    let p = [[60.0, 1.0], [57.0, 6.0], [18.0, 1.0], [48.0, 2.0]];
    near(&f(&p, [18.0, 0.9844365210122574], 0.01)[..1], &[18.0], 1e-12);
    let p = [[0.07925618777084265, 0.2211617506425232], [0.32742222172113156, 0.9265033946722425], [0.32686165230176434, 0.7958530056916532], [0.45748851994509243, 0.031920506075404975]];
    near(&f(&p, [0.45748851994509243, 0.03192050607541755], SCIPY_TOL), &[0.45748851994509243; 3], 1e-6);
    // outside by the exact sign, coordinates that round to positive ones: natural must not take it for an inner point
    let p = [[0.2, 0.8], [0.8, 0.3], [0.7, 0.8]];
    near(&f(&p, [0.26, 0.75], SCIPY_TOL), &[0.26; 3], 1e-6);
}

/// Linear data x: the largest error of the cubic at the cells' centroids over the size of the data, and the gradients.
fn thin_error(p: &[[f64; 2]]) -> (f64, Gradients) {
    let v: Vec<f64> = p.iter().map(|p| p[0]).collect();
    let f = Interp2::new(p, &v, 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-6, 400, GO).unwrap();
    let q: Vec<[f64; 2]> = f.cells().iter().map(|c| std::array::from_fn(|x| (p[c[0]][x] + p[c[1]][x] + p[c[2]][x]) / 3.0)).collect();
    let z = f.cubic(&g, &q, &Outside { rule: Rule::Fill(f64::NAN), tol: SCIPY_TOL }, GO).unwrap();
    let (lo, hi) = v.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &x| (a.min(x), b.max(x)));
    // the gradients themselves, also across the points of a line
    for g in f.gradient_values(&g).chunks(2) {
        assert!((g[0] - 1.0).abs() < 1e-4 && g[1].abs() < 1e-4, "{g:?} {p:?}");
    }
    // (a centroid may round to a point outside)
    (z.iter().zip(&q).filter(|z| !z.0.is_nan()).map(|(z, q)| (z - q[0]).abs()).fold(0.0, f64::max) / (hi - lo), g)
}

#[test]
fn linear_data_on_thin_and_clustered_points() {
    // the sets of the check review of round 1, with the sweeps of the same iteration in 400 bits
    let e = 2f64.powi(-30);
    let c = vec![[0.0, 0.0], [1.0, 1.0], [1.0 + e, 1.0 + 3.0 * e], [1.0 - e, 1.0 + e / 2.0], [1.0 + 1.5 * e, 1.0]];
    let b = vec![[0.0, 0.0], [0.25, 0.25 + 1e-10], [0.5, 0.5 - 1e-10], [0.75, 0.75 + 2e-10], [1.0, 1.0]];
    let a = vec![[0.37317206774729383, 0.5463602980362338], [0.3731720671256701, 0.5463602994641678], [0.3731720678716547, 0.5463602992468704],
                 [0.19983563719465608, 0.20457393680657066], [0.37317206673976855, 0.546360299798314]];
    for (p, sweeps) in [(a, 25), (b, 27), (c, 26)] {
        let (e, g) = thin_error(&p);
        assert!(e < 1e-7 && g.converged && g.sweeps == sweeps, "{e} {} {}", g.sweeps, g.converged);
    }
    let mut r = Rng(12);
    for k in 1..18 {
        for _ in 0..20 {
            // within 10^-k of a line; a cluster of that size and two points; both at a distance of 10^k
            let h = 10f64.powi(-k);
            let line: Vec<[f64; 2]> = (0..12).map(|_| { let x = r.u(); [x, 0.7 * x + h * r.u()] }).collect();
            let mut spot: Vec<[f64; 2]> = (0..9).map(|_| [0.4 + h * r.u(), 0.6 + h * r.u()]).collect();
            spot.extend(r.points::<2>(2));
            let far: Vec<[f64; 2]> = r.points::<2>(12).iter().map(|p| [p[0] / h, p[1] / h]).collect();
            for p in [line, spot, far] {
                let Ok(_) = Interp2::new(&p, &[0.0; 12][..p.len()], 1, &Options::default(), GO) else { continue };
                let (e, g) = thin_error(&p);
                assert!(e < 1e-5 && g.converged, "{k}: {e} {} {} {p:?}", g.sweeps, g.converged);
            }
        }
    }
    // stopped before the end, it says so
    let p = r.points::<2>(50);
    let f = Interp2::new(&p, &values(&p, |p| p[0]), 1, &Options::default(), GO).unwrap();
    assert!(!f.gradients(1e-6, 3, GO).unwrap().converged && !f.gradients(1e-6, 0, GO).unwrap().converged);
}

#[test]
fn gradients_at_tight_tolerances() {
    let mut r = Rng(33);
    for (n, sets, tol) in [(30, 100, 1e-14), (100, 100, 1e-14), (1000, 10, 1e-14), (1000, 10, 3e-14), (30_000, 1, 1e-13), (100, 20, 0.0)] {
        for _ in 0..sets {
            let p = r.points::<2>(n);
            let v: Vec<f64> = (0..n).map(|_| r.u()).collect();
            let f = Interp2::new(&p, &v, 1, &Options::default(), GO).unwrap();
            let g = f.gradients(tol, 400, GO).unwrap();
            assert!(g.converged && g.sweeps < 100, "{n} {tol} {}", g.sweeps);
        }
    }
    // large coordinates and small steps: Unix time against a price
    let p: Vec<[f64; 2]> = (0..20_000).map(|i| [1.7e9 + 60.0 * i as f64, (1e4 + 1e3 * r.u()).round() / 100.0]).collect();
    let f = Interp2::new(&p, &values(&p, |p| p[1]), 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-13, 400, GO).unwrap();
    assert!(g.converged && g.sweeps < 100, "{}", g.sweeps);
}

#[test]
fn gradients_over_too_many_decades_are_not_called_converged() {
    // gradients wrong by 10 to 60 orders of magnitude along the long edges, which weigh next to nothing in the sums (from the reviews of round 4)
    let sets: [(&[[f64; 2]], &[f64]); 3] = [
        (&[[6.044841113694527e-05, 9.056505814784638e+53], [-7.667081356249221e+39, 7.30642076963511e+175],
            [-5.02904069054243e+83, 7.162727123252584e-172], [-8.61235700119188e-54, -7.833585803345188e+194]],
            &[0.9304916455917172, 0.9491426503443551, 0.4718690284456205, 0.3016636010483915]),
        (&[[-6e41, -8e41], [-2e53, 1e53], [-2e-57, -5e-57], [-6e-27, 5e-27]], &[9.0, -8.0, -6.0, 7.0]),
        // sides of 1e200 and 1e113 (from the author's own runs)
        (&[[-9.759716809380832e200, -4.9556265412312845e-109], [1.9104274642526097e113, -3.087671535133184e-166], [-1.5074793806632237e63, 9.877647261223867e60]],
            &[0.33829154561503016, -0.8890377487484019, -1.1253563052321574]),
    ];
    let mut wrong = Vec::new();
    for (k, (p, v)) in sets.iter().enumerate() {
        let f = Interp2::new(p, v, 1, &Options::default(), GO).unwrap();
        for tol in [1e-6, 1e-12, 1e-14] {
            if f.gradients(tol, 400, GO).unwrap().converged {
                wrong.push((k, tol));
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:?}");
}

#[test]
fn what_max_cells_counts() {
    // in the plane 2 n - 2 cells, those at infinity included, and room for the ones being replaced
    let p = Rng(34).points::<2>(1000);
    let make = |max_cells| Interp2::new(&p, &[0.0; 1000], 1, &Options { max_cells, ..Options::default() }, GO);
    assert_eq!(make(1997).unwrap_err(), Error::TooLarge);
    assert!(make(1998 + 30).unwrap().cells().len() < 1998);
}

#[test]
fn means_of_many_values() {
    let m = 200_000;
    let mut p = vec![[0.5, 0.5]; m];
    p.extend([[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]);
    let run = |f: &dyn Fn(usize) -> f64| {
        let v: Vec<f64> = (0..p.len()).map(f).collect();
        let calls = std::cell::Cell::new(0);
        let r = Nearest2::new(&p, &v, 1, &with(Duplicates::Mean), &|| { calls.set(calls.get() + 1); false }).unwrap();
        assert!(calls.get() > 20);
        r.eval(&[[0.5, 0.5]], GO).unwrap()[0]
    };
    assert!(run(&|i| if i == 7 { f64::NAN } else { 1.0 }).is_nan());
    assert_eq!(run(&|i| if i == 7 { f64::INFINITY } else { f64::MIN }), f64::INFINITY);
    assert_eq!(run(&|i| if i % 2 == 0 { f64::MAX } else { -f64::MAX }), 0.0);
    assert_eq!(run(&|i| if i % 2 == 0 { 1.5e308 } else { 0.5e308 }), 1e308);
    assert_eq!(run(&|i| if i == 0 { 1e30 } else if i == 1 { -1e30 } else if i < 6 { 5e4 } else { 0.0 }), 1.0);
}

#[test]
fn results_are_limited() {
    let mut r = Rng(13);
    let p = r.points::<2>(100);
    let opt = Options { max_results: 1000, ..Options::default() };
    let f = Interp2::new(&p, &[0.0; 100], 1, &opt, GO).unwrap();
    let q = mixes(&mut r, &p, 1001);
    assert!(f.linear(&q[..1000], &OUT_NAN, GO).is_ok());
    assert_eq!(f.linear(&q, &OUT_NAN, GO).unwrap_err(), Error::TooLarge);
    assert!(f.natural_weights(&q[..50], GO).is_ok());
    assert_eq!(f.natural_weights(&q[..400], GO).unwrap_err(), Error::TooLarge);
    assert_eq!(Nearest2::new(&p, &[0.0; 100], 1, &opt, GO).unwrap().eval(&q, GO).unwrap_err(), Error::TooLarge);
}

#[test]
fn extreme_coordinates() {
    // a few units of the smallest double
    let u = 5e-324;
    let f = Interp2::new(&[[3.0 * u, 6.0 * u], [4.0 * u, 2.0 * u], [5.0 * u, 6.0 * u]], &[3.0, 4.0, 5.0], 1, &Options::default(), GO).unwrap();
    let q = [[4.0 * u, 6.0 * u]];
    let g = f.with_gradients(&[0.0; 6]).unwrap();
    assert_eq!([f.linear(&q, &OUT_NAN, GO).unwrap(), f.natural(&q, &OUT_NAN, GO).unwrap(), f.cubic(&g, &q, &OUT_NAN, GO).unwrap()], [[4.0], [4.0], [4.0]]);
    // gradients at large scales
    let sq = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [0.4, 0.3]];
    for s in [1e-300, 1e-100, 1e200, 1e245, 1e300] {
        let f = Interp2::new(&sq.map(|p| p.map(|x| x * s)), &sq.map(|p| p[0]), 1, &Options::default(), GO).unwrap();
        let d: Vec<f64> = sq.iter().flat_map(|_| [1.0 / s, 0.0]).collect();
        let g = f.with_gradients(&d).unwrap();
        near(&f.cubic(&g, &[[0.5 * s, 0.25 * s]], &OUT_NAN, GO).unwrap(), &[0.5], 1e-15);
        assert_eq!(f.gradient_values(&g), d);
        let g = f.gradients(1e-6, 400, GO).unwrap();
        assert!(g.converged);
        near(&f.cubic(&g, &[[0.5 * s, 0.25 * s]], &OUT_NAN, GO).unwrap(), &[0.5], 1e-6);
    }
    // gradients beyond the doubles (SPEC.md, section 6): infinite when rounded, but not inside
    let f = Interp2::new(&sq.map(|p| p.map(|x| (x * 1e4).round() * u)), &sq.map(|p| p[0]), 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-6, 400, GO).unwrap();
    assert!(g.converged && f.gradient_values(&g)[0] == f64::INFINITY);
    near(&f.cubic(&g, &[[5000.0 * u, 2500.0 * u]], &OUT_NAN, GO).unwrap(), &[0.5], 1e-6);
    // values near overflow; 309 decades between the points
    let v = [1e308, -1e308, 1e308, -1e308, 1.0e308];
    let f = Interp2::new(&sq, &v, 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-6, 400, GO).unwrap();
    assert!(g.converged && f.cubic(&g, &[[0.6, 0.5]], &OUT_NAN, GO).unwrap()[0].is_finite());
    let p = [[0.0, 0.0], [1e300, 0.0], [0.0, 1e300], [1e-9, 1e-9], [3e-9, 1e-9]];
    let f = Interp2::new(&p, &[1.0, 2.0, 3.0, 4.0, 5.0], 1, &Options::default(), GO).unwrap();
    let g = f.gradients(1e-6, 400, GO).unwrap();
    assert!(!g.converged && f.gradient_values(&g).iter().all(|x| x.is_finite())); // (more than 26 decades)
    near(&f.cubic(&g, &[[2e-9, 1e-9], [2e-9, 0.9e-9]], &OUT_NAN, GO).unwrap(), &[4.5, 4.25], 1e-6);
    // in a large cell its slopes (1e9) reach beyond the doubles: not a number that could be returned
    let far = [[3e299, 3e299]];
    assert!(!f.cubic(&g, &far, &OUT_NAN, GO).unwrap()[0].is_finite());
    assert!((1.0..=5.0).contains(&f.linear(&far, &OUT_NAN, GO).unwrap()[0]) && (1.0..=5.0).contains(&f.natural(&far, &OUT_NAN, GO).unwrap()[0]));
}

#[test]
fn nearest_from_far_away() {
    // whole numbers, so that i128 is an oracle
    let mut r = Rng(14);
    let p: Vec<[f64; 3]> = (0..5000).map(|_| std::array::from_fn(|_| (r.u() * 40.0).floor())).collect();
    let n = Nearest3::new(&p, &[0.0; 5000], 1, &Options::default(), GO).unwrap();
    for k in 3..18 {
        let s = 10f64.powi(k);
        let q: Vec<[f64; 3]> = (0..40).map(|i| std::array::from_fn(|x| if i % 4 == 3 && x > 0 { 7.0 } else { ((r.u() - 0.5) * s).round() })).collect();
        let want: Vec<Option<usize>> = q.iter().map(|q| {
            let d = |i: usize| (0..3).map(|x| { let e = q[x] as i128 - p[i][x] as i128; e * e }).sum::<i128>();
            (0..p.len()).min_by_key(|&i| (d(i), i))
        }).collect();
        assert_eq!(n.indices(&q, GO).unwrap(), want, "{k}");
    }
    let t = std::time::Instant::now();
    let p = r.points::<2>(100_000);
    let n = Nearest2::new(&p, &vec![0.0; p.len()], 1, &Options::default(), GO).unwrap();
    for s in [1e15, 1e20, 1e36, 1e300] {
        n.indices(&(0..200).map(|_| [r.u() * s, -r.u() * s]).collect::<Vec<_>>(), GO).unwrap();
    }
    // (80 s when every point is looked at)
    assert!(t.elapsed().as_secs() < 20);
}

#[test]
fn nearest_when_the_query_overflows_beside_tiny_points() {
    // a 5 x 5 grid with the step 1e-300: the points are scaled by a power of two with which the queries are no doubles any more
    let p: Vec<[f64; 2]> = (0..25).map(|i| [f64::from(i / 5) * 1e-300, f64::from(i % 5) * 1e-300]).collect();
    let n = Nearest2::new(&p, &[0.0; 25], 1, &Options::default(), GO).unwrap();
    let h = 1e300;
    // the point farthest along the direction; along an axis the whole side of the grid ties, and the point nearest to the axis is nearer
    let cases = [([h, h], 24), ([-h, h], 4), ([h, -h], 20), ([-h, -h], 0), ([h, 0.0], 20), ([0.0, h], 4), ([h, 2e-300], 22), ([-h, 3e-300], 3), ([3e-300, -h], 15), ([h, 1e299], 24), ([-1e299, -h], 0)];
    for (q, i) in cases {
        assert_eq!(n.indices(&[q], GO).unwrap(), [Some(i)], "{q:?}");
    }
    let p: Vec<[f64; 3]> = (0..27).map(|i| [i / 9, i / 3 % 3, i % 3].map(|x| f64::from(x) * 1e-300)).collect();
    let n = Nearest3::new(&p, &[0.0; 27], 1, &Options::default(), GO).unwrap();
    for i in 0..8 {
        let far = [i / 4, i / 2 % 2, i % 2];
        assert_eq!(n.indices(&[far.map(|x| if x == 1 { h } else { -h })], GO).unwrap(), [Some(2 * (9 * far[0] + 3 * far[1] + far[2]) as usize)], "{far:?}");
    }
}

#[test]
fn values_whose_difference_overflows() {
    // weights 1/2, 1/4, 1/4 in a triangle, in both signs: 0.75 - 0.375 - 0.25; 1/4 each in a tetrahedron: 0.4 - 0.4 - 0.3 + 0.2
    for s in [1.0, -1.0] {
        let v = [1.5e308, -1.5e308, -1e308].map(|x| s * x);
        let f = Interp2::new(&[[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]], &v, 1, &Options::default(), GO).unwrap();
        for got in [f.linear(&[[0.25, 0.25]], &OUT_NAN, GO).unwrap(), f.natural(&[[0.25, 0.25]], &OUT_NAN, GO).unwrap()] {
            assert!((got[0] / (s * 1.25e307) - 1.0).abs() < 1e-14, "{got:?}");
        }
        let v = [1.6e308, -1.6e308, -1.2e308, 0.8e308].map(|x| s * x);
        let f = Interp3::new(&[[0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], &v, 1, &Options::default(), GO).unwrap();
        let got = f.linear(&[[0.25; 3]], &OUT_NAN, GO).unwrap()[0];
        assert!((got / (s * -1e307) - 1.0).abs() < 1e-14, "{got:e}");
    }
}

#[test]
fn a_cubic_cell_whose_neighbours_are_beyond_the_doubles() {
    // the cubic in the small cell depends on the far vertices only through the direction to them. With 1e300 their barycentric coordinates
    // overflow, with 1e60 they don't, and the directions agree to 1e-69
    let u = 1e-9;
    let run = |far: f64| {
        let p = [[0.0, 0.0], [far, 0.0], [0.0, far], [u, u], [3.0 * u, u]];
        let f = Interp2::new(&p, &[1.0, 2.0, 3.0, 4.0, 5.0], 1, &Options::default(), GO).unwrap();
        let g = f.with_gradients(&[2.0 / u, -1.0 / u, 0.0, 0.0, 0.0, 0.0, -3.0 / u, 4.0 / u, 1.0 / u, 5.0 / u]).unwrap();
        f.cubic(&g, &[[2.0 * u, 0.9 * u], [1.2 * u, 0.7 * u], [1.0 * u, 0.5 * u]], &OUT_NAN, GO).unwrap()
    };
    let (a, b) = (run(1e300), run(1e60));
    assert!(b.iter().all(|x| x.is_finite()));
    near(&a, &b, 1e-12);
    // the element in exact fractions, as a cubic in each third of the cell
    near(&a, &[3.2195, 2.97175, 2.53125], 1e-14);
}
