//! Every public function and every output field against fixed numbers.  They are in numbers/mod.rs, written by
//! check/fixed.py with rational arithmetic or 50 and 60 digits; the few numbers below are explained where they stand.
#[rustfmt::skip]
mod numbers;

use numbers::*;
use tri_interp::*;

fn never() -> bool {
    false
}

fn mesh(cells: &[[u32; 3]]) -> Triangulation {
    Triangulation::new(&P, cells, None, &never).unwrap()
}

/// Both NaN, or |got - want| <= eps * size.
fn near(got: f64, want: f64, eps: f64, size: f64, what: &str) {
    assert!(got.is_nan() && want.is_nan() || (got - want).abs() <= eps * size, "{what}: {got:?}, should be {want:?}");
}

fn table(got: &[f64], want: &[[f64; 2]], eps: f64, what: &str) {
    assert_eq!(got.len(), 2 * want.len());
    for (n, (g, w)) in got.iter().zip(want.as_flattened()).enumerate() {
        near(*g, *w, eps, w.abs().max(1.0), &format!("{what}, row {}, column {}", n / 2, n % 2));
    }
}

/// `inside` where a cell was found, else what `outside` gives.
fn mixed(cell: &[i32], inside: &[[f64; 2]], outside: impl Fn(usize) -> [f64; 2]) -> Vec<[f64; 2]> {
    cell.iter().zip(inside).enumerate().map(|(n, (&c, &v))| if c >= 0 { v } else { outside(n) }).collect()
}

#[test]
fn constants() {
    assert_eq!((MAX_POINTS, MAX_TRIANGLES, MAX_TETRAHEDRA), (4_294_967_294, 1_431_655_765, 1_073_741_823));
    assert_eq!(MAX_COORDINATE, 2f64.powi(1000));
    assert_eq!(DEFAULT_TOL, 1e-14);
}

/// Rational arithmetic by hand: the points are a few units of 2^-52 away from a line or plane.
#[test]
fn signs() {
    let u = f64::EPSILON;
    for (a, b, c, want) in [
        ([0.0, 0.0], [1.0, 0.0], [0.0, 1.0], Some(1)),
        ([0.0, 0.0], [0.0, 1.0], [1.0, 0.0], Some(-1)),
        ([0.1, 0.1], [0.2, 0.2], [0.4, 0.4], Some(0)),
        ([0.5, 0.5], [12.0, 12.0], [24.0, 24.0 + 16.0 * u], Some(1)),
        ([0.5 + u, 0.5], [12.0, 12.0], [24.0, 24.0], Some(-1)),
        ([0.5, 0.5 + u], [12.0, 12.0], [24.0, 24.0], Some(1)),
        // signs from rational arithmetic; the rounded formula gives the opposite sign for the second and third
        ([0.0008867134339966274, 0.0002979491062738485], [0.9189697997576443, 2.668782443711646], [-0.8848918501994757, -2.5742907759456535], Some(1)),
        ([-0.0006381610240979044, 0.0009103597991823326], [-0.6351457566623537, -0.7478529784197528], [0.5340514046392529, 0.6318814417043597], Some(1)),
        ([-0.000708596180918635, -0.0008697205732486475], [-1.115461328904729, -0.7278081232443949], [0.5779343309633489, 0.3764675604463862], Some(-1)),
        ([1e300, 0.0], [0.0, 5e-324], [0.0, 0.0], Some(1)),
        ([f64::NAN, 0.0], [1.0, 0.0], [0.0, 1.0], None),
        ([0.0, 0.0], [1.0, f64::INFINITY], [0.0, 1.0], None),
        ([0.0, 0.0], [1.0, 0.0], [f64::NEG_INFINITY, 1.0], None),
    ] {
        assert_eq!(orient2d_sign(a, b, c), want, "{a:?} {b:?} {c:?}");
    }
    let (x, y, z, o) = ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.0; 3]);
    assert_eq!(orient3d_sign(x, y, z, o), Some(1));
    assert_eq!(orient3d_sign(y, x, z, o), Some(-1));
    // x + y + z = 1 holds for the fourth point, or fails by one bit
    let half = [0.5, 0.25, 0.25];
    assert_eq!(orient3d_sign(x, y, z, half), Some(0));
    assert_eq!(orient3d_sign(x, y, z, [0.5 + u, 0.25, 0.25]), Some(-1));
    assert_eq!(orient3d_sign(x, y, z, [0.5 - u, 0.25, 0.25]), Some(1));
    for d in 0..3 {
        let mut bad = half;
        bad[d] = f64::NAN;
        assert_eq!(orient3d_sign(x, y, z, bad), None);
        assert_eq!(orient3d_sign(bad, y, z, x), None);
    }
}

#[test]
fn triangulation() {
    let t = Triangulation::new(&P, &T, Some(&NEIGHBOURS), &never).unwrap();
    assert!(t.is_convex() && !mesh(&HOLED).is_convex());
    assert_eq!((t.points(), t.triangles()), (&P[..], &T[..]));
    for (c, row) in NEIGHBOURS.iter().enumerate() {
        for (k, &want) in row.iter().enumerate() {
            assert_eq!(t.neighbour(c, k), usize::try_from(want).ok());
        }
    }
    assert_eq!((t.neighbour(5, 0), t.neighbour(0, 3)), (None, None));
    assert_eq!(t.locate(&Q, &never).unwrap(), CELL);
    assert_eq!(mesh(&HOLED).locate(&Q, &never).unwrap(), HOLED_CELL);
    let bad = [[f64::NAN, 1.0], [2.0, f64::INFINITY], [2.0, 1.0]];
    assert_eq!(t.locate(&bad, &never).unwrap(), [-1, -1, 0]);
}

/// Two columns, convex and with a hole, each rule for outside.
#[test]
fn linear_method() {
    for (cells, cell, nearest, want) in [(&T[..], &CELL, &NEAREST, &LINEAR), (&HOLED[..], &HOLED_CELL, &HOLED_NEAREST, &HOLED_LINEAR)] {
        let t = mesh(cells);
        let s = LinearInterp::new(&t, VALUES.as_flattened(), 2).unwrap();
        let v = |out| s.eval(&Q, out, &never).unwrap();
        table(&v(Outside::Fill(-7.0)), &mixed(cell, want, |_| [-7.0; 2]), 1e-14, "fill");
        table(&v(Outside::Fill(f64::NAN)), &mixed(cell, want, |_| [f64::NAN; 2]), 1e-14, "NaN");
        table(&v(Outside::Nearest), &mixed(cell, want, |n| VALUES[nearest[n] as usize]), 1e-14, "nearest");
        table(&v(Outside::Linear), want, 1e-14, "continued");
    }
}

/// SPEC.md, section 3: the result never leaves the range of the corner values, so constant values come back bit for bit.
#[test]
fn constant_values_come_back_exactly() {
    let mut seed = 1u64;
    let mut unit = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (seed >> 11) as f64 / (1u64 << 53) as f64
    };
    let q: Vec<[f64; 2]> = (0..500).map(|_| [6.0 * unit() - 1.0, 4.5 * unit()]).collect();
    let t = mesh(&T);
    let v = LinearInterp::new(&t, &[0.1; 7], 1).unwrap().eval(&q, Outside::Nearest, &never).unwrap();
    assert!(v.iter().all(|&x| x == 0.1));
    let q: Vec<[f64; 3]> = (0..500).map(|_| [2.0 * unit(), 3.0 * unit(), 2.5 * unit()]).collect();
    let m = TetMesh::new(&P3, &T3, &never).unwrap();
    let v = TetLinear::new(&m, &[0.1; 7], 1).unwrap().eval(&q, TetOutside::Nearest, &never).unwrap();
    assert!(v.iter().all(|&x| x == 0.1));
}

/// The same for the cubic, with given and with estimated gradients.
#[test]
fn cubic_method() {
    for (cells, cell, nearest, given, estimated) in [
        (&T[..], &CELL, &NEAREST, &CUBIC, &CUBIC_ESTIMATED),
        (&HOLED[..], &HOLED_CELL, &HOLED_NEAREST, &HOLED_CUBIC, &HOLED_CUBIC_ESTIMATED),
    ] {
        let t = mesh(cells);
        for (g, want) in [(Gradients::Given(GRADS.as_flattened().as_flattened()), given), (Gradients::Estimate { tol: 1e-15 }, estimated)] {
            let s = CubicInterp::new(&t, VALUES.as_flattened(), 2, g, &never).unwrap();
            let v = |out| s.eval(&Q, out, &never).unwrap();
            table(&v(Outside::Fill(-7.0)), &mixed(cell, want, |_| [-7.0; 2]), 3e-14, "fill");
            table(&v(Outside::Nearest), &mixed(cell, want, |n| VALUES[nearest[n] as usize]), 3e-14, "nearest");
            table(&v(Outside::Linear), want, 3e-14, "continued");
        }
    }
}

/// All 19 ordinates of each triangle and column, field by field, and `value` in each third.
#[test]
fn ordinates() {
    for (cells, nets) in [(&T[..], &NETS[..]), (&HOLED[..], &HOLED_NETS[..])] {
        let t = mesh(cells);
        let s = CubicInterp::new(&t, VALUES.as_flattened(), 2, Gradients::Given(GRADS.as_flattened().as_flattened()), &never).unwrap();
        for (c, columns) in nets.iter().enumerate() {
            for (k, w) in columns.iter().enumerate() {
                let o = s.ordinates(c, k).unwrap();
                let size = w.iter().fold(0.0f64, |m, x| m.max(x.abs()));
                let same = |got: &[f64], want: &[f64], what| got.iter().zip(want).for_each(|(g, w)| near(*g, *w, 1e-14, size, what));
                assert_eq!(o.f, w[..3]);
                let e = o.edge;
                same(&[e[0][1], e[0][2], e[1][0], e[1][2], e[2][0], e[2][1]], &w[3..9], "edge");
                assert_eq!([e[0][0], e[1][1], e[2][2]], [0.0; 3]);
                same(&o.near, &w[9..12], "near");
                same(&o.mid, &w[12..15], "mid");
                same(&o.inner, &w[15..18], "inner");
                same(&[o.centre], &w[18..], "centre");
                same(&[o.value(&[1.0 / 3.0; 3])], &w[18..], "value at the centre");
            }
        }
        assert!(s.ordinates(cells.len(), 0).is_none() && s.ordinates(0, 2).is_none());
    }
    // `value` in each third of each triangle: the weights are ratios of small binary fractions
    let t = mesh(&T);
    let s = CubicInterp::new(&t, VALUES.as_flattened(), 2, Gradients::Given(GRADS.as_flattened().as_flattened()), &never).unwrap();
    let area = |a: [f64; 2], b: [f64; 2], c: [f64; 2]| (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0]);
    for n in 0..15 {
        let c = CELL[n] as usize;
        let p = T[c].map(|v| P[v as usize]);
        let whole = area(p[0], p[1], p[2]);
        let b = [area(p[1], p[2], Q[n]) / whole, area(p[2], p[0], Q[n]) / whole, area(p[0], p[1], Q[n]) / whole];
        for k in 0..2 {
            near(s.ordinates(c, k).unwrap().value(&b), CUBIC[n][k], 3e-14, CUBIC[n][k].abs().max(1.0), "value");
        }
    }
}

#[test]
fn gradients() {
    for (cells, want) in [(&T[..], &ESTIMATED), (&HOLED[..], &HOLED_ESTIMATED)] {
        let t = mesh(cells);
        let (g, rep) = estimate_gradients(&t, VALUES.as_flattened(), 2, DEFAULT_TOL, &never).unwrap();
        table(&g, want.as_flattened(), 1e-13, "gradient");
        assert!(rep.len() == 2 && rep.iter().all(|r| r.residual > 0.0 && r.residual < 1.2e-14));
        let s = CubicInterp::new(&t, VALUES.as_flattened(), 2, Gradients::Estimate { tol: DEFAULT_TOL }, &never).unwrap();
        assert_eq!(format!("{:?}", s.gradients()), format!("{g:?}"));
        assert_eq!(s.reports(), rep);
    }
    let t = mesh(&T);
    let given = GRADS.as_flattened().as_flattened();
    let s = CubicInterp::new(&t, VALUES.as_flattened(), 2, Gradients::Given(given), &never).unwrap();
    assert_eq!(s.gradients(), given);
    assert!(s.reports().is_empty());
    // a NaN or infinite value at point 4: triangles 3 and 4 drop out of the sum, the other column stays
    for bad in [f64::NAN, f64::INFINITY] {
        let mut f = VALUES;
        f[4][0] = bad;
        let (g, _) = estimate_gradients(&t, f.as_flattened(), 2, 1e-15, &never).unwrap();
        let want: Vec<[f64; 2]> = (0..7).flat_map(|v| [GRADIENTS_WITHOUT_4[v], ESTIMATED[v][1]]).collect();
        table(&g, &want, 1e-13, "beside a value that is not finite");
        let s = LinearInterp::new(&t, f.as_flattened(), 2).unwrap();
        // inside triangles 3 and 4 NaN; at the nearest vertex the value as it is
        let v = s.eval(&[Q[9], Q[12], Q[23], Q[0]], Outside::Nearest, &never).unwrap();
        assert!(v[0].is_nan() && v[2].is_nan() && v[4].to_bits() == bad.to_bits() && v[1].is_finite());
        near(v[6], LINEAR[0][0], 1e-14, 1.0, "away from it");
    }
}

/// Number of steps and residual at tolerances so loose that rounding plays no part.
#[test]
fn reports() {
    let t = mesh(&T);
    for (tol, want) in STEPS {
        let (_, rep) = estimate_gradients(&t, VALUES.as_flattened(), 2, tol, &never).unwrap();
        for (r, (steps, residual)) in rep.iter().zip(want) {
            assert_eq!(r.steps, steps, "{tol}");
            near(r.residual, residual, 1e-15 / tol.powi(2) + 1e-11, residual, "residual");
        }
    }
}

#[test]
fn tetrahedra() {
    let m = TetMesh::new(&P3, &T3, &never).unwrap();
    assert_eq!(m.flat_count(), 1);
    assert_eq!(m.locate(&Q3, &never).unwrap(), CELL3);
    let s = TetLinear::new(&m, V3.as_flattened(), 2).unwrap();
    let v = |out| s.eval(&Q3, out, &never).unwrap();
    table(&v(TetOutside::Fill(-7.0)), &mixed(&CELL3, &LINEAR3, |_| [-7.0; 2]), 1e-14, "fill");
    table(&v(TetOutside::Nearest), &mixed(&CELL3, &LINEAR3, |n| V3[NEAREST3[n] as usize]), 1e-14, "nearest");
    let bad = [[f64::NAN, 0.5, 0.5], [0.5, 0.5, f64::INFINITY]];
    assert_eq!(m.locate(&bad, &never).unwrap(), [-1, -1]);
    for out in [TetOutside::Fill(-7.0), TetOutside::Nearest] {
        assert!(s.eval(&bad, out, &never).unwrap().iter().all(|x| x.is_nan()));
    }
}

/// Every error with its fields and its text, but those for more points or cells than u32 can number.
#[test]
fn every_error() {
    let is = |got: Option<Error>, want: Error, text: &str| {
        assert_eq!(got.as_ref(), Some(&want));
        assert_eq!(want.to_string(), text);
    };
    let tri = |p: &[[f64; 2]], t: &[[u32; 3]]| Triangulation::new(p, t, None, &never).err();
    is(tri(&P, &[]), Error::Empty, "no triangles");
    is(Triangulation::new(&P, &T, None, &|| true).err(), Error::Cancelled, "cancelled");
    let with = |i: usize, x: f64| {
        let mut p = P;
        p[i][1] = x;
        p
    };
    is(tri(&with(6, f64::NAN), &T), Error::NotFinite { point: 6 }, "point 6 has a coordinate that is not finite");
    is(tri(&with(3, MAX_COORDINATE.next_up()), &T), Error::CoordinateTooLarge { point: 3 }, "point 3 has a coordinate above 2^1000");
    assert_eq!(tri(&with(6, -MAX_COORDINATE), &T), None);
    is(tri(&P, &[T[0], [1, 2, 7]]), Error::Index { cell: 1, corner: 2 }, "corner 2 of cell 1 is not a point");
    is(tri(&P, &[T[0], [1, 2, 1]]), Error::Degenerate { cell: 1 }, "triangle 1 has area zero");
    is(tri(&P, &[T[0], [2, 1, 5]]), Error::Clockwise { cell: 1 }, "triangle 1 is clockwise");
    is(tri(&P, &[T[1], T[0], [0, 1, 3]]), Error::EdgeOverlap { first: 1, second: 2 }, "cells 1 and 2 overlap along a common side");
    // a third triangle on the edge 1-5
    is(tri(&P, &[T[0], T[1], [1, 6, 5]]).map(|e| match e { Error::EdgeOverlap { .. } => Error::Empty, e => e }), Error::Empty, "no triangles");
    let mut nb = NEIGHBOURS;
    nb[3][1] = 0;
    is(Triangulation::new(&P, &T, Some(&nb), &never).err(), Error::NeighbourMismatch { cell: 3, corner: 1 }, "neighbour 1 of triangle 3 is wrong");
    is(
        Triangulation::new(&P, &T, Some(&nb[..4]), &never).err(),
        Error::Shape { what: "neighbours", expected: 5, got: 4 },
        "neighbours: expected 5 entries, got 4",
    );
    let t = mesh(&T);
    is(LinearInterp::new(&t, &[0.0; 13], 2).err(), Error::Shape { what: "values", expected: 14, got: 13 }, "values: expected 14 entries, got 13");
    let cubic = |g: &[f64]| CubicInterp::new(&t, &[0.0; 7], 1, Gradients::Given(g), &never).err();
    is(cubic(&[0.0; 13]), Error::Shape { what: "gradients", expected: 14, got: 13 }, "gradients: expected 14 entries, got 13");
    let many = LinearInterp::new(&t, &[0.0; 7000], 1000).unwrap();
    assert_eq!(many.eval(&[[0.0; 2]; 3], Outside::Nearest, &never).map(|v| v.len()), Ok(3000));
    for tol in [0.99e-15, 0.11] {
        is(estimate_gradients(&t, &[0.0; 7], 1, tol, &never).err(), Error::Tolerance, "the tolerance must be between 1e-15 and 0.1");
    }
    let one = |p: &[[f64; 2]; 3], f: &[f64; 3]| {
        let t = Triangulation::new(p, &[[0, 1, 2]], None, &never).unwrap();
        estimate_gradients(&t, f, 1, 1e-14, &never).err()
    };
    let short = [[1.0, 0.0], [0.0, 2f64.powi(-700)], [0.0, 0.0]];
    is(one(&short, &[1.0; 3]), Error::EdgeTooShort { point: 1 }, "an edge at point 1 is too short for the size of the whole");
    // height 2^-1074: the slope 1 over it is beyond the f64 range, first at point 1
    let flat = [[0.0, 0.0], [1.0, 0.0], [0.5, 5e-324]];
    is(one(&flat, &[0.0, 0.0, 1.0]), Error::GradientTooLarge { point: 0 }, "the gradient at point 0 is too large for a number");
    // slope 1/(5h) along (3, 4)/5, so g = (3, 4)/(25h).  Along (-4, 3) the products are 12/(25h) each, their sum is 0 and
    // the range 1: the loss is 2^-53 * 24/(25h)
    let h = 1e-12;
    match one(&[[0.0, 0.0], [3.0 * h, 4.0 * h], [-4.0, 3.0]], &[0.0, 1.0, 0.0]) {
        Some(Error::NotConverged { residual }) => near(residual, 0.96 / h * 2f64.powi(-53), 1e-3, 1e-4, "loss"),
        e => panic!("{e:?}"),
    }
    assert_eq!(
        Error::NotConverged { residual: 0.25 }.to_string(),
        "the gradients are not accurate enough: relative residual or rounding loss 2.5e-1"
    );
    assert_eq!(Error::Memory.to_string(), "not enough memory");
    let tet = |t: &[[u32; 4]]| TetMesh::new(&P3, t, &never).err();
    assert_eq!(tet(&[]), Some(Error::Empty));
    assert_eq!(tet(&[T3[1], [0, 1, 2, 7]]), Some(Error::Index { cell: 1, corner: 3 }));
    assert_eq!(tet(&[T3[1], [0, 1, 2, 2]]), Some(Error::Degenerate { cell: 1 }));
    assert_eq!(tet(&[T3[1], [0, 1, 2, 4]]), Some(Error::EdgeOverlap { first: 0, second: 1 }));
    let m = TetMesh::new(&P3, &T3, &never).unwrap();
    assert_eq!(TetLinear::new(&m, &[0.0; 6], 1).err(), Some(Error::Shape { what: "values", expected: 7, got: 6 }));
}

/// SPEC.md, section 5: a gradient below the f64 range loses digits without an error.  The slope is v/S in both directions.
#[test]
fn gradients_below_the_range() {
    let slope = |s: f64, v: f64| {
        let t = Triangulation::new(&[[0.0, 0.0], [s, 0.0], [s, s], [0.0, s]], &[[0, 1, 2], [0, 2, 3]], None, &never).unwrap();
        let (g, _) = estimate_gradients(&t, &[0.0, v, 2.0 * v, v], 1, 1e-14, &never).unwrap();
        assert!(g.iter().all(|&x| (x - g[0]).abs() <= 1e-13 * g[0]));
        g[0]
    };
    near(slope(1.0, 1e-300), 1e-300, 1e-14, 1e-300, "in the range");
    assert_eq!(slope(1e10, 1e-310), 1e-320);
    assert_eq!(slope(1e200, 1e-125), 0.0);
}

/// SPEC.md, section 5 (b): an edge 1e-11 times as long as its neighbours; the loss is below 2^-20, so the call is accepted.
/// The slope from point 2 to point 3 is right (60 digits, `check_slopes` in check/verify.py) to a few 1e-6, not better.
#[test]
fn accepted_loss_of_digits() {
    let p = [[0.0, 0.0], [2.882132312267834e-13, 8.932727438918634e-12], [-0.9994798953374487, 0.03224808236534903], [-0.42749460580975374, -0.9867273202217286]];
    let f = [0.26553932297380334, 2.882132312267834e-13, -0.9994798953374487, 0.11212646982003449];
    let t = Triangulation::new(&p, &[[0, 1, 2], [0, 2, 3]], None, &never).unwrap();
    let (g, _) = estimate_gradients(&t, &f, 1, 1e-14, &never).unwrap();
    let slope = g[4] * (p[3][0] - p[2][0]) + g[5] * (p[3][1] - p[2][1]);
    near(slope, 1.0812604850034908, 1e-5, 1.0, "slope");
}

/// The nearest boundary edge between two strips 2^-40 apart; closer to each other than about 1e-16 of the
/// whole, rounding decides (SPEC.md, section 6).
#[test]
fn nearest_edge_in_a_narrow_gap() {
    let h = 2f64.powi(-40);
    let row = |y: f64| [[0.0, y], [0.3, y], [1.0, y]];
    let p = [row(0.0), row(h), row(2.0 * h), row(3.0 * h)].concat();
    let tri: Vec<[u32; 3]> = [0, 1, 6, 7].iter().flat_map(|&a| [[a, a + 1, a + 4], [a, a + 4, a + 3]]).collect();
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    let f: Vec<f64> = (0..12).map(|i| if i < 6 { 1.0 } else { 2.0 }).collect();
    let q = [[0.1, 1.3 * h], [0.7, 1.45 * h], [0.45, 1.55 * h], [0.9, 1.7 * h]];
    let v = LinearInterp::new(&t, &f, 1).unwrap().eval(&q, Outside::Linear, &never).unwrap();
    assert!(v.iter().zip([1.0, 1.0, 2.0, 2.0]).all(|(v, w)| (v - w).abs() < 1e-14), "{v:?}");
}
