//! Properties of whole results on more data than tests/fixed.rs has: Euler's relations, volumes, ties, joining, limits, errors.
use delaunay_nd::*;
use predicates::{insphere, orient3d};
use std::cell::Cell;

const NONE: u32 = u32::MAX;
fn go() -> bool {
    false
}
struct Random(u64);
impl Random {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(0xd134_2543_de82_ef95).wrapping_add(1);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn points(&mut self, n: usize, d: usize) -> Vec<f64> {
        (0..n * d).map(|_| self.next()).collect()
    }
}
fn grid(m: usize, d: usize, step: f64) -> Vec<f64> {
    (0..m.pow(d as u32)).flat_map(|i| (0..d).map(move |j| (i / m.pow(j as u32) % m) as f64 * step)).collect()
}
fn tri(x: &[f64], d: usize) -> Delaunay {
    Delaunay::new(x, d, &Limits::default(), &go).unwrap()
}
fn det(mut m: Vec<Vec<f64>>) -> f64 {
    let n = m.len();
    let mut s = 1.0;
    for c in 0..n {
        let r = (c..n).max_by(|&a, &b| m[a][c].abs().total_cmp(&m[b][c].abs())).unwrap();
        if r != c {
            m.swap(r, c);
            s = -s;
        }
        s *= m[c][c];
        if m[c][c] == 0.0 {
            return 0.0;
        }
        for r in c + 1..n {
            let f = m[r][c] / m[c][c];
            for j in c..n {
                m[r][j] -= f * m[c][j];
            }
        }
    }
    s
}
fn volume(x: &[f64], d: usize, cell: &[u32]) -> f64 {
    let p = |i: u32| &x[i as usize * d..][..d];
    let f: f64 = (2..=d).map(|k| k as f64).product();
    det(cell[1..].iter().map(|&v| p(v).iter().zip(p(cell[0])).map(|(a, b)| a - b).collect()).collect()) / f
}

#[test]
fn cells_fill_the_hull() {
    let mut r = Random(3);
    for (n, d) in [(400, 2), (300, 3), (120, 4), (50, 5), (30, 6), (20, 7), (16, 8), (14, 9)] {
        let x = r.points(n, d);
        let t = tri(&x, d);
        let cells = t.simplices().unwrap();
        let sum: f64 = cells.chunks(d + 1).map(|c| volume(&x, d, c)).inspect(|v| assert!(*v > 0.0)).sum();
        let h = hull(&x, d, false, &Limits::default(), &go).unwrap();
        assert!((sum / h.volume - 1.0).abs() < 1e-11, "{d}: {sum} {}", h.volume);
        // the boundary of the triangulation is that of the hull: in general position the same facets
        let across = t.neighbors().unwrap();
        let mut outer: Vec<Vec<u32>> = Vec::new();
        for (c, a) in cells.chunks(d + 1).zip(across.chunks(d + 1)) {
            for i in (0..=d).filter(|&i| a[i] == NONE) {
                let mut f: Vec<u32> = c.iter().copied().filter(|&v| v != c[i]).collect();
                f.sort_unstable();
                outer.push(f);
            }
        }
        outer.sort();
        let mut facets: Vec<Vec<u32>> = h.simplices.chunks(d).map(|f| f.to_vec()).collect();
        facets.iter_mut().for_each(|f| f.sort_unstable());
        facets.sort();
        assert_eq!(outer, facets);
    }
}

#[test]
fn space_is_right_by_the_predicates() {
    // 3-D once more by the public predicates: no point inside a sphere across any facet, orientations
    let mut r = Random(8);
    for x in [r.points(3000, 3), grid(9, 3, 1.0), grid(8, 3, 0.1), r.points(500, 3).iter().map(|v| 1e8 + v).collect()] {
        let t = tri(&x, 3);
        let (cells, across) = (t.simplices().unwrap(), t.neighbors().unwrap());
        let p = |i: u32| [x[i as usize * 3], x[i as usize * 3 + 1], x[i as usize * 3 + 2]];
        for (c, a) in cells.chunks(4).zip(across.chunks(4)) {
            // (their orientation is minus ours)
            assert_eq!(orient3d(&p(c[0]), &p(c[1]), &p(c[2]), &p(c[3])), Ok(-1));
            for &o in a.iter().filter(|&&o| o != NONE) {
                let q = cells[o as usize * 4..][..4].iter().find(|v| !c.contains(v)).unwrap();
                assert!(insphere(&p(c[0]), &p(c[1]), &p(c[2]), &p(c[3]), &p(*q)).unwrap() >= 0);
            }
        }
    }
}

#[test]
fn only_the_set_of_points_counts() {
    // ties and all: another order of the points gives the same cells
    for d in 2..=5 {
        let m = [0, 0, 7, 4, 3, 2][d];
        let x = grid(m, d, 1.0);
        let n = x.len() / d;
        let turned: Vec<f64> = (0..n).rev().flat_map(|i| x[i * d..][..d].to_vec()).collect();
        let set = |x: &[f64], back: &dyn Fn(u32) -> u32| {
            let mut c: Vec<Vec<u32>> = tri(x, d).simplices().unwrap().chunks(d + 1).map(|c| c.iter().map(|&v| back(v)).collect()).collect();
            c.iter_mut().for_each(|c| c.sort_unstable());
            c.sort();
            c
        };
        let a = set(&x, &|v| v);
        assert_eq!(a, set(&turned, &|v| n as u32 - 1 - v));
        // every cell of a unit cube has volume 1/d!, as no cell is flat and the corners are integers
        let f: usize = (1..=d).product();
        assert!(a.len() <= (m - 1).pow(d as u32) * f);
        // the diagonal of a square avoids the corner with the largest coordinates
        if d == 2 {
            assert!(a.iter().all(|c| !(c[0] + 1 + m as u32 == c[2])));
        }
    }
}

#[test]
fn grids_have_their_voronoi_diagram() {
    for (m, d) in [(9, 2), (6, 3), (4, 4), (3, 5)] {
        // as given, with steps that aren't doubles, and turned
        let mut turned = grid(m, d, 1.0);
        for p in turned.chunks_mut(d) {
            for j in 1..d {
                let (s, c) = (0.3 + j as f64).sin_cos();
                (p[0], p[j]) = (c * p[0] - s * p[j], s * p[0] + c * p[j]);
            }
        }
        for (i, (x, join)) in [(grid(m, d, 1.0), false), (grid(m, d, 1.0), true), (grid(m, d, 0.1), true), (turned, true)].into_iter().enumerate() {
            let v = tri(&x, d).voronoi(join, &go).unwrap();
            assert_eq!(v.vertices.len() / d, (m - 1).pow(d as u32), "{m} {d} {i}");
            assert_eq!(v.ridge_points.len(), d * (m - 1) * m.pow(d as u32 - 1));
            let n = x.len() / d;
            let bounded = (0..n).filter(|&i| v.region_vertices[v.region_starts[i] as usize] != INFINITY).count();
            assert_eq!(bounded, (m - 2).pow(d as u32));
        }
    }
}

#[test]
fn turned_grids_have_their_vertices_in_place() {
    // turned by many angles: the vertices are the middles of the cubes, and rounding alone moves them
    let mut r = Random(11);
    for (m, d, times) in [(9usize, 2usize, 40), (6, 3, 40), (10, 3, 6), (4, 4, 6)] {
        for t in 0..times {
            let turns: Vec<(usize, usize, f64)> = (0..d).flat_map(|b| (0..b).map(move |a| (a, b))).map(|(a, b)| (a, b, 6.3 * r.next())).collect();
            let (step, shift) = (0.1 + r.next(), if t % 3 == 0 { 0.0 } else { 100.0 * r.next() });
            let place = |x: &mut [f64]| {
                for p in x.chunks_mut(d) {
                    p.iter_mut().for_each(|v| *v *= step);
                    for &(a, b, w) in &turns {
                        let (s, c) = w.sin_cos();
                        (p[a], p[b]) = (c * p[a] - s * p[b], s * p[a] + c * p[b]);
                    }
                    p.iter_mut().for_each(|v| *v += shift);
                }
            };
            let mut x = grid(m, d, 1.0);
            place(&mut x);
            let mut middles: Vec<f64> = grid(m - 1, d, 1.0).iter().map(|v| v + 0.5).collect();
            place(&mut middles);
            let v = tri(&x, d).voronoi(true, &go).unwrap();
            assert_eq!((v.vertices.len(), v.ridge_points.len()), (middles.len(), d * (m - 1) * m.pow(d as u32 - 1)), "{m} {d} {t}");
            let size = x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
            for p in v.vertices.chunks(d) {
                let far = |q: &[f64]| p.iter().zip(q).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
                let least = middles.chunks(d).map(far).fold(f64::INFINITY, f64::min);
                assert!(least < 4.0 * f64::EPSILON * size, "{m} {d} {t}: {}", least / size / f64::EPSILON);
            }
        }
    }
}

/// The Voronoi diagram with joined vertices: how many of them, how many ridges.
fn joined(x: &[f64], d: usize) -> (usize, usize) {
    let v = tri(x, d).voronoi(true, &go).unwrap();
    (v.vertices.len() / d, v.ridge_points.len())
}

/// Is there a side between the cells of every two neighbours of a grid m^d, or between copies of them, `of(i)` being the point of the grid that point i is?  (Digits
/// that were lost may make superfluous ones, no missing ones.)
fn has_the_grid(x: &[f64], m: usize, d: usize, of: impl Fn(u32) -> u32) -> bool {
    let v = tri(x, d).voronoi(true, &go).unwrap();
    let have: std::collections::HashSet<[u32; 2]> = v.ridge_points.iter().map(|p| p.map(&of)).map(|[a, b]| [a.min(b), a.max(b)]).collect();
    (0..m.pow(d as u32)).all(|i| (0..d).map(|k| m.pow(k as u32)).all(|s| i / s % m + 1 == m || have.contains(&[i as u32, (i + s) as u32])))
}

#[test]
fn slender_cells_are_joined() {
    // turned grids whose steps differ by factors up to 1000
    let mut r = Random(13);
    for (m, steps, times) in [(6usize, vec![100.0, 1.0, 1.0], 15), (6, vec![1000.0, 1.0, 1.0], 15), (3, vec![1.0, 1e-3, 1e-3], 20), (3, vec![100.0, 1.0, 1.0, 1.0], 10), (8, vec![1e3, 1.0], 20)] {
        let d = steps.len();
        for t in 0..times {
            let mut x = grid(m, d, 1.0);
            x.chunks_mut(d).for_each(|p| p.iter_mut().zip(&steps).for_each(|(v, s)| *v *= s));
            for (a, b) in (0..d).flat_map(|b| (0..b).map(move |a| (a, b))) {
                let (s, c) = (6.3 * r.next()).sin_cos();
                x.chunks_mut(d).for_each(|p| (p[a], p[b]) = (c * p[a] - s * p[b], s * p[a] + c * p[b]));
            }
            assert_eq!(joined(&x, d), ((m - 1).pow(d as u32), d * (m - 1) * m.pow(d as u32 - 1)), "{steps:?} {t}");
        }
    }
    // cones over a polygon, the apex first or last: all points are on one sphere, or on one with the apex off it
    for n in [36, 100, 360, 1000] {
        let rim: Vec<f64> = (0..n).map(|i| std::f64::consts::TAU * i as f64 / n as f64).flat_map(|t| [t.cos(), t.sin(), 0.0]).collect();
        for h in [1.0, 0.3, 2.5] {
            assert_eq!(joined(&[&[0.0, 0.0, h], &rim[..]].concat(), 3), (1, 2 * n), "{n} {h}");
            assert_eq!(joined(&[&rim[..], &[0.0, 0.0, h]].concat(), 3), (1, 2 * n), "{n} {h}");
        }
    }
}

#[test]
fn points_equal_but_for_rounding_are_one() {
    // surfaces as a program makes them from two rows of angles that go all the way round: the last row is the first but for some last digits.  Those that differ by 4 units
    // of their own columns at most are one with it, the others keep small regions of their own (rows are merged only if nobody can mean them to be two);
    // no side of the diagram without the repeated points is missing
    let turn = |n: usize| move |i: usize| std::f64::consts::TAU * i as f64 / (n - 1) as f64;
    type Surface = fn(f64, f64, f64) -> [f64; 3];
    let surfaces: [(Surface, bool); 4] = [
        (|t, _, z| [t.cos(), t.sin(), z], false),
        (|t, _, z| [(2.0 - z) * t.cos(), (2.0 - z) * t.sin(), z], false),
        (|t, u, _| [(3.0 + u.cos()) * t.cos(), (3.0 + u.cos()) * t.sin(), u.sin()], true),
        (|t, u, _| [(10.0 + 0.1 * u.cos()) * t.cos(), (10.0 + 0.1 * u.cos()) * t.sin(), 0.1 * u.sin()], true),
    ];
    for (f, both) in surfaces {
        for (n, m) in [(5usize, 5usize), (7, 7), (9, 6), (25, 7), (20, 13)] {
            let point = |k: usize| f(turn(n)(k % n), turn(m)(k / n), (k / n) as f64 / (m - 1) as f64);
            let first = |k: usize| {
                let (i, j) = (k % n % (n - 1), if both { k / n % (m - 1) } else { k / n });
                j * n + i
            };
            let kept: Vec<usize> = (0..n * m).filter(|&k| first(k) == k).collect();
            let v = tri(&(0..n * m).flat_map(point).collect::<Vec<_>>(), 3).voronoi(true, &go).unwrap();
            let w = tri(&kept.iter().flat_map(|&k| point(k)).collect::<Vec<_>>(), 3).voronoi(true, &go).unwrap();
            assert!(v.same.iter().all(|&[i, l]| first(i as usize) == first(l as usize)), "{n} {m} {both}");
            assert!(w.same.is_empty());
            let place = |i: u32| first(i as usize) as u32;
            let have: std::collections::HashSet<[u32; 2]> = v.ridge_points.iter().map(|p| p.map(place)).map(|[a, b]| [a.min(b), a.max(b)]).collect();
            assert!(w.ridge_points.iter().all(|p| have.contains(&p.map(|i| kept[i as usize] as u32))), "{n} {m} {both}");
            // who is in `same` has no region, everybody else has one, with a side
            for k in 0..n * m {
                let alone = v.same.binary_search_by_key(&(k as u32), |p| p[0]).is_err();
                assert_eq!(alone, v.region_starts[k + 1] > v.region_starts[k]);
                assert_eq!(alone, v.ridge_points.as_flattened().contains(&(k as u32)));
            }
            // around the axis each point is beside the next
            for k in (0..n * m).filter(|k| k % n + 1 < n) {
                let (a, b) = (first(k) as u32, first(k + 1) as u32);
                assert!(have.contains(&[a.min(b), a.max(b)]), "{n} {m} {both} {k}");
            }
        }
    }
    // a copy within rounding, itself given twice: all stand for the first
    let x = [0.0, 1.0, 1.0, 1.0, 1.0, 1.0 + f64::EPSILON, 1.0, 1.0 + f64::EPSILON, 1.0, 0.0, 0.0, 0.0];
    assert_eq!(tri(&x, 2).voronoi(true, &go).unwrap().same, [[2, 1], [3, 1]]);
    // three copies of the corner at the origin: most coordinates are 0 or next to it, but few points
    let x = [0.0, 0.0, 0.0, 0.1, 0.1, 0.0, 0.1, 0.1, 0.1, 0.10000000000000002, -1e-17, -1e-17, 0.0, 2e-17];
    let v = tri(&x, 2).voronoi(true, &go).unwrap();
    assert_eq!((v.same, v.ridge_points), (vec![[4, 3], [5, 0], [6, 0]], vec![[0, 1], [0, 2], [1, 3], [2, 3]]));
    // from 4 units on they are two points, and none loses its sides
    for d in [2usize, 3, 4] {
        for far in [2.0, 4.0, 6.0, 100.0, 4000.0, 4200.0, 5000.0, 20000.0, 1e6] {
            let n = 1 << d;
            let mut x = grid(2, d, 1.0);
            x.extend(vec![1.0; d]);
            x[n * d] += far * f64::EPSILON / 2.0;
            let v = tri(&x, d).voronoi(true, &go).unwrap();
            assert_eq!(v.same.is_empty(), far > 4.0);
            for i in 0..n {
                for j in (0..d).map(|j| i | 1 << j).filter(|&j| j > i) {
                    let has = |j: usize| v.ridge_points.contains(&[i as u32, j as u32]);
                    assert!(has(j) || j == n - 1 && has(n), "{d} {far} {i} {j}");
                }
            }
        }
    }
    // near its own size only: these points are different ones, however large others are
    let x = [0.0, 0.0, 1e-20, 0.0, 0.0, 1e-20, 1e-20, 1e-20, -1e-20, -2e-20, 1.0, 0.0, 0.0, 1.0, -1.0, -1.0];
    assert!(tri(&x, 2).voronoi(true, &go).unwrap().same.len() < 2);
    // nor does it count that a few numbers end with a 0 or two by accident: the last two are 9e-13 apart, 8000 units
    let x = [-0.4221421894915711, -0.36037386129981197, 0.18880373831248543, -0.3682371594724312, 0.33060381354316126, -0.9055194546229646, -0.42214218949093496,
        -0.3603738613004688, -0.42214218949108373, -0.3603738613002032];
    assert!(!tri(&x, 2).voronoi(true, &go).unwrap().same.contains(&[4, 3]));
    // decimals that come from sums, products and quotients are those that are written, within 4 units
    let step = [0.1, 0.01, 0.3, 0.7];
    for h in step {
        let mut sum = 0.0;
        for i in 0..21 {
            let (a, b) = (i as f64 * h, sum);
            let v = tri(&[a, 1.0, b, 1.0, 3.0 * h, 2.0, 20.0 * h, 5.0, 11.0 * h, 0.3, 14.0 * h, 0.2], 2).voronoi(true, &go).unwrap();
            assert_eq!(v.same, [[1, 0]], "{h} {i}");
            sum += h;
        }
    }
    let x = [0.1 + 0.2, 0.8, 0.3, 0.1 + 0.7, 0.9, 0.2, 0.5, 0.1];
    assert_eq!(tri(&x, 2).voronoi(true, &go).unwrap().same, [[1, 0]]);
    // with join = false only equal ones are one
    let x = [0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, f64::EPSILON / 2.0, 1.0, 0.0];
    assert_eq!(tri(&x, 2).voronoi(false, &go).unwrap().same, [[4, 1]]);
    assert_eq!(tri(&x, 2).voronoi(true, &go).unwrap().same, [[3, 1], [4, 1]]);
}

/// Turned about every pair of axes.
fn turn(r: &mut Random, x: &mut [f64], d: usize) {
    for (a, b) in (0..d).flat_map(|b| (0..b).map(move |a| (a, b))) {
        let (s, c) = (6.3 * r.next()).sin_cos();
        x.chunks_mut(d).for_each(|p| (p[a], p[b]) = (c * p[a] - s * p[b], s * p[a] + c * p[b]));
    }
}

#[test]
fn a_grid_around_the_origin_has_its_diagram() {
    // turned, moved by some widths, and its mean taken off again: near the origin the coordinates have the rounding of the large ones they came from
    let mut r = Random(21);
    for (m, d) in [(10usize, 2usize), (40, 2), (5, 3), (3, 4)] {
        for shift in [0.0, 1.0, 10.0, 100.0] {
            for t in 0..4 {
                let mut x = grid(m, d, 1.0);
                turn(&mut r, &mut x, d);
                let by: Vec<f64> = (0..d).map(|_| (2.0 * r.next() - 1.0) * shift * m as f64).collect();
                x.chunks_mut(d).for_each(|p| p.iter_mut().zip(&by).for_each(|(v, b)| *v += b));
                let n = (x.len() / d) as f64;
                let mean: Vec<f64> = (0..d).map(|k| x.chunks(d).map(|p| p[k]).sum::<f64>() / n).collect();
                x.chunks_mut(d).for_each(|p| p.iter_mut().zip(&mean).for_each(|(v, b)| *v -= b));
                // (moved by 100 widths two digits more are gone than the numbers now show.  Nothing tells that from a table that was given so, a clock's for
                // example, and a side too many does less harm than one too few: so not all vertices are joined then, but no side is missing.)
                if shift < 100.0 {
                    assert_eq!(joined(&x, d), ((m - 1).pow(d as u32), d * (m - 1) * m.pow(d as u32 - 1)), "{m} {d} {shift} {t}");
                }
                assert!(has_the_grid(&x, m, d, |i| i), "{m} {d} {shift} {t}");
            }
        }
    }
}

/// The ridges and the number of vertices with joining are those of the same table in whole numbers without; and no points are called one.
fn right(x: &[f64], whole: &[f64], d: usize) {
    let (a, b) = (tri(x, d).voronoi(true, &go).unwrap(), tri(whole, d).voronoi(false, &go).unwrap());
    assert_eq!(a.same, b.same);
    assert_eq!(a.ridge_points, b.ridge_points);
    assert_eq!(a.vertices.len(), b.vertices.len());
}

#[test]
fn a_time_beside_lengths_takes_nothing_away() {
    // milliseconds since 1970: their size says nothing about the digits of the columns beside them
    let t = 1767000000000.0f64;
    let table = |rows: &[[f64; 3]]| -> Vec<f64> { rows.iter().flat_map(|p| [t + p[0], p[1], p[2]]).collect() };
    let v = tri(&table(&[[2000.0, 0.78, 0.04], [0.0, 0.0, 0.11], [2000.0, 0.57, 0.8], [1000.0, 0.08, 0.04], [1000.0, 0.08, 1.0]]), 3).voronoi(true, &go).unwrap();
    assert_eq!((v.ridge_points.len(), v.vertices.len() / 3, v.same.len()), (10, 3, 0));
    let six = [[2000.0, 4.9, 3.6], [2000.0, 3.2, 1.4], [3000.0, 4.8, 7.9], [2000.0, 5.0, 2.6], [1000.0, 5.9, 0.6], [2000.0, 7.4, 6.5]];
    let v = tri(&table(&six), 3).voronoi(true, &go).unwrap();
    assert_eq!((v.ridge_points.len(), v.vertices.len() / 3), (14, 6));
    assert!(v.ridge_points.contains(&[0, 3]));
    // tables of 1000 rows in hundredths; the times whole seconds in milliseconds, whole milliseconds, whole seconds
    let mut r = Random(31);
    let mut whole = |to: f64| (r.next() * (to + 1.0)).floor();
    for d in [2usize, 3] {
        for (t, seconds, every) in [(t, 20.0, 1000.0), (t, 20000.0, 1.0), (t / 1000.0, 20.0, 1.0)] {
            for width in [1.0, 100.0, 1000.0] {
                let rows: Vec<f64> = (0..1000).flat_map(|_| (0..d).map(|j| if j == 0 { every * whole(seconds) } else { whole(100.0 * width) }).collect::<Vec<_>>()).collect();
                let given: Vec<f64> = rows.iter().enumerate().map(|(k, v)| if k % d == 0 { t + v } else { v / 100.0 }).collect();
                let exact: Vec<f64> = rows.iter().enumerate().map(|(k, v)| if k % d == 0 { 100.0 * v } else { *v }).collect();
                right(&given, &exact, d);
            }
        }
    }
    // times with thousandths of a millisecond, each in fifty rows: what is lost is the same in all fifty
    let times: Vec<f64> = (0..20).map(|_| whole(2e7)).collect();
    let rows: Vec<f64> = (0..1000).flat_map(|_| [times[whole(19.0) as usize], whole(1000.0), whole(1000.0)]).collect();
    let given: Vec<f64> = rows.iter().enumerate().map(|(k, v)| if k % 3 == 0 { (t * 1000.0 + v) / 1000.0 } else { v / 1000.0 }).collect();
    let (a, b) = (tri(&given, 3).voronoi(true, &go).unwrap(), tri(&rows, 3).voronoi(false, &go).unwrap());
    assert_eq!((a.same, a.ridge_points), (b.same, b.ridge_points));
    // thousandths of a millisecond have lost digits, 1.2e-4 each: a tie to that is one, and hardly anything else
    let rows: Vec<f64> = (0..1000).flat_map(|_| [whole(2e7), whole(1e5), whole(1e5)]).collect();
    let given: Vec<f64> = rows.iter().enumerate().map(|(k, v)| if k % 3 == 0 { (t * 1000.0 + v) / 1000.0 } else { v / 1000.0 }).collect();
    let (a, b) = (tri(&given, 3).voronoi(true, &go).unwrap(), tri(&rows, 3).voronoi(false, &go).unwrap());
    assert!(a.same.is_empty());
    let lost = b.ridge_points.iter().filter(|p| a.ridge_points.binary_search(p).is_err()).count();
    assert!(lost <= 3, "{lost} of {}", b.ridge_points.len());
}

#[test]
fn a_clock_of_256_ticks_loses_nothing() {
    // seconds since 1970 in 256ths from two days 210 days apart, exact as doubles though they have 39 binary digits; the first and the last row are 0.2 s apart
    let x = [1767000000.6523438, 6.8, 3.2, 1767000000.7265625, 4.5, 0.3, 1785144001.3320312, 4.5, 0.2, 1785144001.890625, 4.6, 6.9, 1767000000.453125, 6.8, 3.2];
    let t = |v: f64| (v - 1767000000.0) * 2560.0;
    right(&x, &x.chunks(3).flat_map(|p| [t(p[0]), (p[1] * 2560.0).round(), (p[2] * 2560.0).round()]).collect::<Vec<_>>(), 3);
    // sizes in bytes over 2^30 beside two whole numbers: the first and the third are 4024 bytes apart
    let x = [10.000006385147572, 1.0, 3.0, 5.0000015292316675, 2.0, 1.0, 10.000002637505531, 1.0, 3.0, 10.000005373731256, 3.0, 1.0, 20.00000413507223, 3.0, 3.0];
    right(&x, &x.iter().map(|v| v * 1073741824.0).collect::<Vec<_>>(), 3);
    // places as Garmin's files have them, whole numbers times 180/2^31, metres apart in two towns, with heights in fifths
    let mut r = Random(41);
    for _ in 0..200 {
        let whole: Vec<f64> = (0..9).flat_map(|i| if i % 2 == 0 { [566000000.0, 103000000.0] } else { [627000000.0, 159000000.0] }.map(|v| v + (2000.0 * r.next()).floor())).collect();
        right(&whole.iter().map(|v| v * (180.0 / 2147483648.0)).collect::<Vec<_>>(), &whole, 2);
    }
    // whole tables: ten days of a year with 60 ticks each, beside one or two values with two decimals
    for rate in [64.0, 100.0, 256.0, 512.0, 1000.0, 1024.0] {
        for d in [2usize, 3] {
            let days: Vec<f64> = (0..10).map(|_| (365.0 * r.next()).floor() * 86400.0).collect();
            let rows: Vec<Vec<f64>> = (0..600).map(|i| [vec![days[i / 60] * rate + (i % 60) as f64], (1..d).map(|_| (400.0 * r.next()).floor()).collect()].concat()).collect();
            let x: Vec<f64> = rows.iter().flat_map(|p| std::iter::once(1767000000.0 + p[0] / rate).chain(p[1..].iter().map(|v| v / 100.0)).collect::<Vec<_>>()).collect();
            let whole: Vec<f64> = rows.iter().flat_map(|p| std::iter::once(p[0] * 100.0).chain(p[1..].iter().map(|v| v * rate)).collect::<Vec<_>>()).collect();
            let (a, b) = (tri(&x, d).voronoi(true, &go).unwrap(), tri(&whole, d).voronoi(false, &go).unwrap());
            assert!(a.same.is_empty());
            let missing = b.ridge_points.iter().filter(|p| a.ridge_points.binary_search(p).is_err()).count();
            // (rounded to doubles, times at rates like 100 a second lose a few)
            println!("{rate} {d}: {missing} of {}", b.ridge_points.len());
            assert!(missing <= 8, "{rate} {d}: {missing} of {}", b.ridge_points.len());
        }
    }
}

#[test]
fn rows_that_differ_are_two() {
    let t = 1767000000.0;
    // times in seconds with six decimals, one millionth apart in otherwise equal rows, and a few whole microseconds
    for unit in [1.0, 1e3, 1e6] {
        let x: Vec<f64> = [0.0, 1e-6, 3e-6, 51e-6, 2e-3, 2.1e-3].iter().zip([[1.0, 2.0], [1.0, 2.0], [1.0, 2.0], [1.5, 3.0], [1.5, 1.0], [1.0, 1.0]]).flat_map(|(s, v)| {
            let whole = (s * 1e6f64).round();
            [if unit == 1e6 { t * 1e6 + whole } else { (t * 1e6 + whole) / (1e6 / unit) }, v[0], v[1]]
        }).collect();
        let v = tri(&x, 3).voronoi(true, &go).unwrap();
        assert!(v.same.is_empty(), "{unit}");
        assert!([[0, 1], [1, 2]].iter().all(|p| v.ridge_points.contains(p)), "{unit}");
    }
    // a small column beside a large one: the first two differ in the 8th digit of the second
    let x = [1000000.1, 1.00000012, 5.5, 1000000.1, 1.00000016, 5.5, 1000000.7, 1.3, 5.1, 1000001.3, 0.2, 5.7, 999999.2, 0.7, 6.2, 1000000.4, 2.1, 4.9];
    let v = tri(&x, 3).voronoi(true, &go).unwrap();
    assert!(v.same.is_empty());
    assert!(v.ridge_points.contains(&[0, 1]));
}

#[test]
fn a_turned_grid_at_several_times_has_its_diagram() {
    let mut r = Random(35);
    // (the last but one has lost digits; times less than 0.8 apart would be one there, 4096 units)
    for (start, every) in [(1767000000000.0, 1000.0), (1767000000000.0, 1.0), (1767000000.0, 1.0), (1767000000000.0, 1.7), (0.0, 1e6)] {
        for step in [0.1, 1.0, 70.0] {
            for shift in [0.0, 100.0] {
                let mut flat = grid(5, 2, step);
                turn(&mut r, &mut flat, 2);
                let x: Vec<f64> = (0..5).flat_map(|k| flat.chunks(2).flat_map(move |p| [start + every * k as f64, p[0] + shift, p[1] - shift]).collect::<Vec<_>>()).collect();
                assert_eq!(joined(&x, 3), (64, 3 * 4 * 25), "{start} {every} {step} {shift}");
            }
        }
    }
}

#[test]
fn columns_with_steps_of_their_own_size_have_their_grid() {
    // six points of a grid with steps 1, 1/1000 and 4.05, the last two moved and back
    let (a, b) = (0.0009999999999976694, 0.0020000000000024443);
    let x = [0.0, 0.0, 8.099999999999994, 0.0, 0.0, 0.0, 2.0, a, 4.049999999999997, 1.0, a, 0.0, 0.0, a, 4.049999999999997, 2.0, b, 0.0];
    let v = tri(&x, 3).voronoi(true, &go).unwrap();
    for p in [[1, 3], [3, 4], [3, 5]] {
        assert!(v.ridge_points.contains(&p), "{p:?} {:?}", v.ridge_points);
    }
    // whole grids, moved by many widths and back: the last digits are gone, though the subtraction is exact.  Equal numbers of a column are equal still
    for by in [100.0, 1000.0, 1e5] {
        for steps in [[0.1, 0.1, 0.1], [1.0, 0.001, 4.05]] {
            let mut x = grid(5, 3, 1.0);
            x.chunks_mut(3).for_each(|p| p.iter_mut().zip(&steps).for_each(|(v, s)| *v = (*v * s + by) - by));
            assert_eq!(joined(&x, 3), (64, 3 * 4 * 25), "{by} {steps:?}");
        }
        // the same turned: no number of a column is another now, and that digits are gone can't be told from numbers that were given so.  No side is missing
        let mut r = Random(33);
        for steps in [[0.1, 0.1, 0.1], [0.3, 0.1, 0.7]] {
            let mut x = grid(5, 3, 1.0);
            x.chunks_mut(3).for_each(|p| p.iter_mut().zip(&steps).for_each(|(v, s)| *v *= s));
            turn(&mut r, &mut x, 3);
            x.iter_mut().for_each(|v| *v = (*v + by) - by);
            assert!(has_the_grid(&x, 5, 3, |i| i), "{by} {steps:?} turned");
        }
    }
}

#[test]
fn small_numbers_with_all_their_digits_stay_apart() {
    // three points next to the origin, others about 1 away
    let mut r = Random(34);
    for near in [1e-10, 1e-12, 1e-13] {
        for d in [2usize, 3] {
            for _ in 0..40 {
                let mut x = r.points(8, d);
                x.iter_mut().for_each(|v| *v = 2.0 * *v - 1.0);
                x[..3 * d].iter_mut().for_each(|v| *v *= near);
                let mut t = tri(&x, d);
                let (a, b) = (t.voronoi(true, &go).unwrap(), t.voronoi(false, &go).unwrap());
                assert_eq!((a.same, a.ridge_points), (b.same, b.ridge_points), "{near:e} {d}");
            }
        }
    }
    // nanometres as metres beside the milliseconds of a day, in whole numbers and in hundredths
    for whole in [1.0, 100.0] {
        let rows: Vec<f64> = (0..200).flat_map(|_| [(8.64e7 * r.next()).floor() / whole, 1e-9 * (400.0 + 300.0 * r.next()).floor()]).collect();
        let mut t = tri(&rows, 2);
        assert_eq!(t.voronoi(true, &go).unwrap().ridge_points, t.voronoi(false, &go).unwrap().ridge_points, "{whole}");
    }
    // quarters beside 2^40, where a double has ten bits more: a column without rounding
    let rows: Vec<f64> = (0..1000).flat_map(|_| [1099511627776.0 + (4000.0 * r.next()).floor() / 4.0, (999.0 * r.next()).floor(), (999.0 * r.next()).floor()]).collect();
    let mut t = tri(&rows, 3);
    assert_eq!(t.voronoi(true, &go).unwrap().ridge_points, t.voronoi(false, &go).unwrap().ridge_points);
    // whole numbers too large to have fractions are one only if they are equal: nanoseconds since 1970, 256 apart
    let rows = [0.0, 1.0, 2.0, 256.0, 1.0, 2.0, 1e9, 5.0, 1.0, 2e9, 3.0, 7.0, 3e9, 0.0, 3.0].iter().enumerate().map(|(i, v)| if i % 3 == 0 { 1767e15 + v } else { *v });
    assert!(tri(&rows.collect::<Vec<_>>(), 3).voronoi(true, &go).unwrap().same.is_empty());
    // but a plane turned about a line in it by half a turn is one still: sin(pi) is no 0 here
    let (s, c) = std::f64::consts::PI.sin_cos();
    let x: Vec<f64> = grid(5, 2, 1.0).chunks(2).flat_map(|p| [p[0], c * p[1], s * p[1]]).collect();
    assert!(matches!(tri(&x, 3).voronoi(true, &go), Err(Error::Flat { .. })));
    // nor a plane whose third coordinate is what turning it there and back has left
    let x: Vec<f64> = grid(5, 2, 1.0).chunks(2).flat_map(|p| [p[0], p[1], (8.0 * r.next()).floor() * 1.1e-16]).collect();
    assert!(matches!(tri(&x, 3).voronoi(true, &go), Err(Error::Flat { .. })));
    // points of one line or plane stay flat if one of them is there again some last digits off, too far off to be one with it
    let line = [-2.833110021067706, -2.765520052335011, -2.666415237493899, -3.4453824274737457, -2.9998048046415127, -2.0856576771962763, -2.833110021067707, -2.765520052335011];
    assert!(matches!(tri(&line, 2).voronoi(true, &go), Err(Error::Flat { .. })));
    let mut plane: Vec<f64> = Vec::new();
    plane.extend([-0.05394768133174792, 0.10968352693679687, -0.007692307692307693, 0.12500594530321046, -0.16860239641452485, -0.03076923076923077]);
    plane.extend([0.05133174791914387, 0.15229397237720663, -0.13846153846153844, -0.12239001189060643, -0.09337510289947865, 0.17692307692307693]);
    plane.extend([0.05133174791914388, 0.15229397237720654, -0.13846153846153839]);
    assert!(matches!(tri(&plane, 3).voronoi(true, &go), Err(Error::Flat { .. })));
}

#[test]
fn a_move_without_rounding_changes_nothing() {
    // whole multiples of 2^-20, moved by powers of 2: every sum is exact, though the last digits are all 0
    let mut r = Random(36);
    for d in [2usize, 3] {
        for far in [2f64.powi(14), 2f64.powi(20), 2f64.powi(25), 2f64.powi(28)] {
            for _ in 0..4 {
                let whole: Vec<f64> = (0..300 * d).map(|_| (r.next() * 1048576.0).floor()).collect();
                right(&whole.iter().map(|v| far + v / 1048576.0).collect::<Vec<_>>(), &whole, d);
            }
        }
    }
}

#[test]
fn far_helpers_take_nothing_away() {
    // a few points between helpers at the corners of a large box: whole numbers, so 10 times them say what is right
    let mut r = Random(32);
    let mut lost = 0;
    for far in [1e3, 1e8, 1e10, 1e12] {
        for d in [2usize, 3, 4] {
            for _ in 0..40 {
                let near: Vec<f64> = (0..5 * d).map(|_| (100.0 * r.next()).floor() - 50.0).collect();
                let corners = |size: f64| (0..1usize << d).flat_map(move |i| (0..d).map(move |k| if i >> k & 1 == 1 { size } else { -size }));
                // (tenths have all their digits; halves have few, which are no lost ones)
                let halves: Vec<f64> = near.iter().map(|v| v / 2.0).chain(corners(far)).collect();
                let mut t = tri(&halves, d);
                let (a, b) = (t.voronoi(true, &go).unwrap(), t.voronoi(false, &go).unwrap());
                assert_eq!((a.same, a.ridge_points), (b.same, b.ridge_points), "{far:e} {d} halves");
                let given: Vec<f64> = near.iter().map(|v| v / 10.0).chain(corners(far)).collect();
                let whole: Vec<f64> = near.iter().copied().chain(corners(10.0 * far)).collect();
                let (a, b) = (tri(&given, d).voronoi(true, &go).unwrap(), tri(&whole, d).voronoi(false, &go).unwrap());
                assert_eq!(a.same, b.same, "{far:e} {d}");
                if far < 1e12 {
                    assert_eq!(a.ridge_points, b.ridge_points, "{far:e} {d}");
                } else {
                    // (so far off that now and then a side of a point near a common circle goes)
                    lost += (a.ridge_points != b.ridge_points) as usize;
                }
            }
        }
    }
    assert!(lost <= 4, "{lost}");
}

#[test]
fn the_bound_counts_each_corner_with_its_own_size() {
    let u = 2f64.powi(-53);
    let mut r = Random(22);
    let shape = |x: &[f64]| {
        let v = tri(x, 2).voronoi(true, &go).unwrap();
        (v.vertices.len(), v.ridge_points)
    };
    // a square far from most points: opposite corners out and the others in, by t units of 1024 each, change the test by 8 t; the bound is 32 times 4
    let near: Vec<f64> = (0..14).map(|_| 2.0 * r.next() - 1.0).collect();
    let square = |t: f64| {
        let s = t * u * 1024.0;
        shape(&[&near[..], &[1024.0 - s, 1024.0 - s, 1025.0 - s, 1024.0 + s, 1025.0 + s, 1025.0 + s, 1024.0 + s, 1025.0 - s]].concat())
    };
    assert_eq!(square(14.0), square(0.0));
    assert_ne!(square(20.0), square(0.0));
    // y is of the size 1000 for most points: that counts for the upper and the lower corner, not for the left one, from which all is measured
    let above: Vec<f64> = (0..9).flat_map(|_| [2.0 * r.next() - 1.0, 1000.0 + 24.0 * r.next()]).collect();
    let kite = |t: f64| {
        let s = t * u * 1000.0;
        shape(&[&above[..], &[1.0, 0.0, 2.0, 1.0 + s, 2.0, -1.0 - s, 3.0, 0.0]].concat())
    };
    assert_eq!(kite(10.0), kite(0.0));
    assert_ne!(kite(20.0), kite(0.0));
}

#[test]
fn copies_that_only_show_when_others_are_gone() {
    // nine copies hide the size of y: only without them it is seen that the last two points are one
    let u = 2f64.powi(-53);
    let mut r = Random(23);
    let mut x: Vec<f64> = (0..9).flat_map(|i| [8.0 + (i % 3) as f64 * 16.0 * u, f64::from_bits(2e-3f64.to_bits() + i / 3)]).collect();
    x.extend((0..8).map(|_| 0.5 + 0.5 * r.next()));
    x.extend([1.0, 1e-3, 1.0, 1e-3 + 1.5 * u]);
    let v = tri(&x, 2).voronoi(true, &go).unwrap();
    let want: Vec<[u32; 2]> = (1..9).map(|i| [i, 0]).chain([[14, 13]]).collect();
    assert_eq!(v.same, want);
    let mut kept: Vec<f64> = x[..2].to_vec();
    kept.extend(&x[18..28]);
    let name = |i: u32| if i == 0 { 0 } else { i + 8 };
    let one = tri(&kept, 2).voronoi(true, &go).unwrap();
    let mut sides: Vec<[u32; 2]> = one.ridge_points.iter().map(|p| p.map(name)).collect();
    let mut have = v.ridge_points;
    sides.sort_unstable();
    have.sort_unstable();
    assert_eq!(have, sides);
}

#[test]
fn a_whole_turn_changes_nothing() {
    // sin(2 pi) is no 0 here: the small coordinate gets the rounding of the large one, and the points themselves come twice
    let (s, c) = std::f64::consts::TAU.sin_cos();
    for (m, d, step) in [(6usize, 2usize, 1e3), (6, 2, 1e4), (4, 3, 1e3), (4, 3, 1e4)] {
        let mut x = grid(m, d, 1.0);
        x.chunks_mut(d).for_each(|p| p[0] *= step);
        let y: Vec<f64> = x.chunks(d).flat_map(|p| [&[c * p[0] - s * p[1], s * p[0] + c * p[1]], &p[2..]].concat()).collect();
        let want = ((m - 1).pow(d as u32), d * (m - 1) * m.pow(d as u32 - 1));
        assert_eq!(joined(&y, d), want, "{m} {d} {step}");
        // (the two copies of a point differ by up to thousands of units of the small coordinate: they are two, and take no side away)
        let n = (x.len() / d) as u32;
        assert!(has_the_grid(&[x, y].concat(), m, d, |i| i % n), "{m} {d} {step}");
    }
}

#[test]
fn a_curve_through_the_origin_keeps_its_points() {
    // roses: several leaves meet at the origin, which each reaches but for rounding
    for (n, leaves) in [(25usize, 2.0f64), (25, 3.0), (61, 2.0), (61, 3.0), (37, 3.0)] {
        let x: Vec<f64> = (0..n).map(|i| std::f64::consts::TAU * i as f64 / (n - 1) as f64).flat_map(|t| { let r = (leaves * t).cos(); [r * t.cos(), r * t.sin()] }).collect();
        let place = |i: u32| [x[2 * i as usize], x[2 * i as usize + 1]].map(|v| (v * 1e9).round() as i64);
        // (up to 75 units there: some of these points are one with another, others not.  None is one with a point elsewhere or without a side)
        let v = tri(&x, 2).voronoi(true, &go).unwrap();
        assert!(v.same.iter().all(|p| place(p[0]) == place(p[1])), "{n} {leaves}");
        assert_eq!((0..n as u32).filter(|i| v.ridge_points.as_flattened().contains(i)).count(), n - v.same.len());
    }
}

#[test]
fn a_far_point_or_small_units_take_nothing_away() {
    // points at random have no ties: joining changes nothing, whatever the size of one point or of one coordinate
    let mut r = Random(22);
    for (n, d) in [(300usize, 2usize), (300, 3), (100, 4)] {
        for far in [1e6, 1e10, 1e13, 1e20, 1e99] {
            let mut x = r.points(n, d);
            x[..d].iter_mut().for_each(|v| *v = (*v + 0.1) * far);
            let mut t = tri(&x, d);
            assert_eq!(t.voronoi(true, &go).unwrap().ridge_points, t.voronoi(false, &go).unwrap().ridge_points, "{d} {far:e}");
        }
        let mut x = r.points(n, d);
        x.chunks_mut(d).for_each(|p| (p[0], p[1]) = (p[0] * 1e4, p[1] * 1e-4));
        let mut t = tri(&x, d);
        assert_eq!(t.voronoi(true, &go).unwrap().ridge_points, t.voronoi(false, &go).unwrap().ridge_points, "{d}");
    }
}

#[test]
fn every_point_has_a_side() {
    // three in a row, nearer to each other than the vertices beside them can tell: the one in the middle keeps its cell
    let mut r = Random(23);
    for d in 2..=4 {
        for near in [6e-13, 1e-11, 1e-9] {
            for _ in 0..20 {
                let mut x = r.points(12, d);
                let step: Vec<f64> = (0..d).map(|_| (r.next() - 0.5) * near * 2.0 + near).collect();
                for k in [1.0, 2.0, 3.0] {
                    let p: Vec<f64> = (0..d).map(|j| x[j] + k * step[j]).collect();
                    x.extend(p);
                }
                let v = tri(&x, d).voronoi(true, &go).unwrap();
                for i in 0..15u32 {
                    assert!(v.same.iter().any(|s| s[0] == i) || v.ridge_points.as_flattened().contains(&i), "{d} {near:e} {i}");
                }
            }
        }
    }
}

#[test]
fn a_tiny_coordinate_changes_nothing_else() {
    for d in 2..=4 {
        let mut x = Random(14).points(30, d);
        x[0] = 0.0;
        let want = joined(&x, d);
        for tiny in [1e-300, 5e-324, -1e-290] {
            x[0] = tiny;
            assert_eq!(joined(&x, d), want, "{d} {tiny:e}");
        }
        // a grid, joined, with one such number in it; and all of it subnormal
        let mut x = grid(4, d, 0.1);
        x[0] = 1e-310;
        let want = (3usize.pow(d as u32), d * 3 * 4usize.pow(d as u32 - 1));
        assert_eq!(joined(&x, d), want);
        let x: Vec<f64> = grid(4, d, 0.1).iter().map(|v| v * 1e-309).collect();
        let v = tri(&x, d).voronoi(false, &go).unwrap();
        assert!(v.vertices.iter().all(|v| v.is_finite()) && v.vertices.len() >= want.0 * d);
    }
    let x: Vec<f64> = (0..40).map(|i| 20.0 * i as f64).flat_map(|t| [t, (-t).exp()]).collect();
    let mut t = tri(&x, 2);
    let (a, b) = (t.voronoi(true, &go).unwrap(), t.voronoi(false, &go).unwrap());
    assert_eq!((a.ridge_points.len(), b.ridge_points.len(), b.vertices.len()), (77, 77, 76));
    // the triangulation is as it was
    assert_eq!(t.locate(&x[..2], 0.0, false, &go).unwrap().cells, [0]);
}

#[test]
fn a_joined_vertex_is_that_of_the_largest_cell() {
    // five points of the unit circle, three of them close together: their own circle is known to 1e-6 only
    let x: Vec<f64> = [0.3, 0.30001, 0.30002, 2.0, 4.0f64].iter().flat_map(|a| [a.cos(), a.sin()]).collect();
    let mut t = tri(&x, 2);
    let v = t.voronoi(true, &go).unwrap();
    assert_eq!((v.vertices.len(), v.ridge_points.len(), t.len()), (2, 5, 3));
    assert!(v.vertices.iter().all(|v| v.abs() < 1e-15), "{:?}", v.vertices);
    assert_eq!(t.voronoi(false, &go).unwrap().vertices.len(), 6);
}

#[test]
fn a_sliver_inside_does_not_cut_a_cell_in_two() {
    // an octahedron whose equator is bent by one rounding: a cell of no height between its halves
    let (t, p) = (f64::EPSILON, 1.0 + f64::EPSILON);
    let x = [1.0, 0.0, t, -1.0, 0.0, t, 0.0, 1.0, -t, 0.0, -1.0, -t, 0.0, 0.0, p, 0.0, 0.0, -p];
    let mut t = tri(&x, 3);
    let cells = t.simplices().unwrap();
    assert!(cells.chunks(4).any(|c| c.iter().all(|&v| v < 4)), "{cells:?}");
    let v = t.voronoi(true, &go).unwrap();
    assert_eq!((v.vertices.len(), v.ridge_points.len()), (3, 12));
    assert!(v.vertices.iter().all(|v| v.abs() < 1e-15), "{:?}", v.vertices);
}

#[test]
fn exact_and_joined_vertices_differ_only_for_rounding() {
    let x = Random(4).points(200, 3);
    let mut t = tri(&x, 3);
    let (a, b) = (t.voronoi(false, &go).unwrap(), t.voronoi(true, &go).unwrap());
    assert_eq!((a.vertices.len(), &a.ridge_vertices), (b.vertices.len(), &b.ridge_vertices));
    let x: Vec<f64> = grid(4, 3, 1.0).chunks(3).flat_map(|p| [0.6 * p[0] - 0.8 * p[1], 0.8 * p[0] + 0.6 * p[1], p[2]]).collect();
    let mut t = tri(&x, 3);
    assert!(t.voronoi(false, &go).unwrap().vertices.len() > 81);
    assert_eq!(t.voronoi(true, &go).unwrap().vertices.len(), 81);
}

#[test]
fn regular_polytopes() {
    // the 16-cell, the 24-cell, cubes and cross-polytopes: vertices, volume, area
    let cross = |d: usize| -> Vec<f64> { (0..2 * d).flat_map(|i| (0..d).map(move |j| if i / 2 == j { [1.0, -1.0][i % 2] } else { 0.0 })).collect() };
    let factorial = |d: usize| (1..=d).map(|k| k as f64).product::<f64>();
    for d in 2..=7 {
        let h = hull(&cross(d), d, true, &Limits::default(), &go).unwrap();
        assert_eq!((h.vertices.len(), h.simplices.len()), (2 * d, d << d));
        assert_eq!(h.volume, 2f64.powi(d as i32) / factorial(d));
        assert!((h.area / (2f64.powi(d as i32) * (d as f64).sqrt() / factorial(d - 1)) - 1.0).abs() < 1e-14);
        let h = hull(&grid(3, d.min(5), 1.0), d.min(5), false, &Limits::default(), &go).unwrap();
        let d = d.min(5);
        assert_eq!((h.vertices.len(), h.volume), (1 << d, 2f64.powi(d as i32)));
        assert!((h.area - 2.0 * d as f64 * 2f64.powi(d as i32 - 1)).abs() < 1e-12 * h.area);
    }
    let mut x = Vec::new();
    for i in 0..4 {
        for j in 0..i {
            for (a, b) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let mut p = [0.0; 4];
                (p[i], p[j]) = (a, b);
                x.extend(p);
            }
        }
    }
    // the 24-cell with edge sqrt 2: volume 2 a^4 = 8, 24 octahedra of volume sqrt 2 / 3 a^3
    let h = hull(&x, 4, false, &Limits::default(), &go).unwrap();
    assert_eq!((h.vertices.len(), h.volume), (24, 8.0));
    assert!((h.area / 32.0 - 1.0).abs() < 1e-14, "{}", h.area);
}

#[test]
fn points_on_the_boundary() {
    let x = grid(3, 3, 1.0);
    let h = hull(&x, 3, true, &Limits::default(), &go).unwrap();
    // 27 points: 8 corners, 1 inside
    assert_eq!(h.on.len(), 18);
    assert!(h.on.iter().all(|&[i, f]| i != 13 && (f as usize) < h.simplices.len() / 3));
    assert_eq!(hull(&x, 3, false, &Limits::default(), &go).unwrap().on, Vec::<[u32; 2]>::new());
}

#[test]
fn what_is_refused() {
    let new = |x: &[f64], d| Delaunay::new(x, d, &Limits::default(), &go).err();
    let bowl = |x: &[f64], d| hull(x, d, false, &Limits::default(), &go).err();
    for f in [&new as &dyn Fn(&[f64], usize) -> Option<Error>, &bowl] {
        assert_eq!(f(&[1.0, 2.0], 1), Some(Error::Dimension));
        assert_eq!(f(&[1.0, 2.0, 3.0], 2), Some(Error::Dimension));
        assert_eq!(f(&[], 3), Some(Error::Flat { rank: 0 }));
        assert_eq!(f(&[1.0; 9], 3), Some(Error::Flat { rank: 0 }));
        assert_eq!(f(&[0.0, 0.0, 1.0, 1.0, f64::NAN, 1.0], 2), Some(Error::NonFinite(2)));
        assert_eq!(f(&[0.0, 0.0, f64::INFINITY, 1.0], 2), Some(Error::NonFinite(1)));
        // on a line, but not for doubles that a filter sees
        assert_eq!(f(&[0.0, 0.0, 1.0, 1.0, 1e-300, 1e-300, 1e300, 1e300], 2), Some(Error::Flat { rank: 1 }));
        assert_eq!(f(&[0.0, 0.0, 1.0, 1.0, 1e-300, 1.1e-300], 2), None);
        let flat: Vec<f64> = Random(1).points(20, 3).chunks(3).flat_map(|p| [p[0], p[1], p[2], p[0]]).collect();
        assert_eq!(f(&flat, 4), Some(Error::Flat { rank: 3 }));
    }
    let x = Random(2).points(100, 3);
    let few = Limits { cells: 100 };
    assert_eq!(Delaunay::new(&x, 3, &few, &go).err(), Some(Error::TooManyCells));
    assert_eq!(hull(&x, 3, false, &Limits { cells: 20 }, &go).err(), Some(Error::TooManyCells));
}

#[test]
fn stops_when_asked() {
    let x = Random(5).points(3000, 4);
    for after in [0, 1, 5, 40] {
        let n = Cell::new(0);
        let stop = || {
            n.set(n.get() + 1);
            n.get() > after
        };
        assert_eq!(Delaunay::new(&x, 4, &Limits::default(), &stop).err(), Some(Error::Stopped));
        assert_eq!(n.get(), after + 1);
    }
    let mut t = tri(&x[..4000], 4);
    assert_eq!(t.voronoi(true, &|| true).err(), Some(Error::Stopped));
    assert_eq!(t.locate(&x, 0.0, false, &|| true).err(), Some(Error::Stopped));
    assert_eq!(hull(&x, 4, false, &Limits::default(), &|| true).err(), Some(Error::Stopped));
}

#[test]
fn located_points() {
    let mut r = Random(6);
    for d in 2..=6 {
        let x = r.points([0, 0, 200, 150, 80, 40, 25][d], d);
        let mut t = tri(&x, d);
        let cells = t.simplices().unwrap();
        // the centre of each cell is in it, with equal weights; a data point in the first cell that has it
        let centres: Vec<f64> = cells
            .chunks(d + 1)
            .flat_map(|c| (0..d).map(|j| c.iter().map(|&v| x[v as usize * d + j]).sum::<f64>() / (d + 1) as f64).collect::<Vec<_>>())
            .collect();
        let f = t.locate(&centres, 0.0, true, &go).unwrap();
        for (i, w) in f.weights.chunks(d + 1).enumerate() {
            assert_eq!(f.cells[i], i as u32);
            assert!(w.iter().all(|w| (w - 1.0 / (d + 1) as f64).abs() < 1e-6), "{w:?}");
        }
        let f = t.locate(&x, 0.0, true, &go).unwrap();
        for i in 0..x.len() / d {
            let first = cells.chunks(d + 1).position(|c| c.contains(&(i as u32))).unwrap();
            assert_eq!(f.cells[i] as usize, first);
            for (w, &v) in f.weights[i * (d + 1)..][..d + 1].iter().zip(&cells[first * (d + 1)..]) {
                assert_eq!(*w, if v == i as u32 { 1.0 } else { 0.0 });
            }
        }
        // outside, infinite and NaN
        let mut q = vec![0.5; 3 * d];
        (q[0], q[d], q[2 * d]) = (9.0, f64::INFINITY, f64::NAN);
        let f = t.locate(&q, 0.1, true, &go).unwrap();
        assert_eq!(f.cells, [NONE; 3]);
        assert!(f.weights.iter().all(|w| w.is_nan()));
        assert!(t.locate(&q, 0.1, false, &go).unwrap().weights.is_empty());
        assert_eq!(t.locate(&q[1..], 0.1, false, &go).err(), Some(Error::Dimension));
    }
    // the unit triangle: q is outside of the long side by 0.1 in barycentric terms
    let mut t = tri(&[0.0, 0.0, 1.0, 0.0, 0.0, 1.0], 2);
    let q = [0.55, 0.55];
    assert_eq!(t.locate(&q, 0.0, false, &go).unwrap().cells, [NONE]);
    assert_eq!(t.locate(&q, 0.0999, false, &go).unwrap().cells, [NONE]);
    let f = t.locate(&q, 0.1001, true, &go).unwrap();
    assert_eq!(f.cells, [0]);
    assert!((f.weights[0] + 0.1).abs() < 1e-15 && (f.weights[1] - 0.55).abs() < 1e-15);
}

#[test]
fn points_on_faces_are_in_the_first_cell() {
    // half integers on a grid: on edges, facets and faces between, where many cells meet; all determinants are multiples of 2^-d
    for d in 2..=4 {
        let x = grid(3, d, 1.0);
        let mut t = tri(&x, d);
        let cells = t.simplices().unwrap();
        let q: Vec<f64> = grid(5, d, 0.5);
        let f = t.locate(&q, 0.0, true, &go).unwrap();
        let mut shared = 0;
        for (i, q) in q.chunks(d).enumerate() {
            let parts = |c: &[u32]| -> Vec<f64> {
                let p = |v: u32| &x[v as usize * d..][..d];
                let size = |k: usize| {
                    let at = |j: usize| if j == k { q } else { p(c[j]) };
                    det((1..=d).map(|j| at(j).iter().zip(at(0)).map(|(a, b)| a - b).collect()).collect())
                };
                (0..=d).map(size).collect()
            };
            let has: Vec<usize> = cells.chunks(d + 1).enumerate().filter(|(_, c)| parts(c).iter().all(|&s| s > -1e-6)).map(|(k, _)| k).collect();
            shared += (has.len() > 1) as usize;
            assert_eq!(f.cells[i] as usize, has[0]);
            let c = &cells[has[0] * (d + 1)..][..d + 1];
            let w = &f.weights[i * (d + 1)..][..d + 1];
            for (w, s) in w.iter().zip(parts(c)) {
                assert!(if s.abs() < 1e-6 { *w == 0.0 } else { *w > 0.0 });
            }
            for j in 0..d {
                let v: f64 = w.iter().zip(c).map(|(w, &v)| w * x[v as usize * d + j]).sum();
                assert!((v - q[j]).abs() < 1e-14);
            }
        }
        assert!(shared > 5usize.pow(d as u32) / 2, "{shared}");
    }
}

#[test]
fn weights_are_zero_on_faces() {
    // the middle of an edge, a double: all weights but two are 0, though the computed ones are not
    let mut r = Random(12);
    for d in 2..=5 {
        let x: Vec<f64> = r.points([0, 0, 100, 80, 40, 25][d], d).iter().map(|v| (v * 1048576.0).floor()).collect();
        let mut t = tri(&x, d);
        let cells = t.simplices().unwrap();
        let ends: Vec<[u32; 2]> = cells.chunks(d + 1).flat_map(|c| [[c[0], c[1]], [c[d - 1], c[d]]]).collect();
        let q: Vec<f64> = ends.iter().flat_map(|&[a, b]| (0..d).map(move |j| (a as usize * d + j, b as usize * d + j))).map(|(a, b)| (x[a] + x[b]) / 2.0).collect();
        let f = t.locate(&q, 0.0, true, &go).unwrap();
        for (i, e) in ends.iter().enumerate() {
            let first = cells.chunks(d + 1).position(|c| c.contains(&e[0]) && c.contains(&e[1])).unwrap();
            assert_eq!(f.cells[i] as usize, first);
            for (&v, &w) in cells[first * (d + 1)..].iter().zip(&f.weights[i * (d + 1)..][..d + 1]) {
                assert!(if e.contains(&v) { (w - 0.5).abs() < 1e-13 } else { w == 0.0 }, "{w:e}");
            }
        }
    }
}

#[test]
fn weights_are_zero_on_faces_only() {
    // strictly inside by less than the rounding of the weights
    let q = [0.44999999999999996, 0.6];
    let f = tri(&[0.1, 0.1, 0.7, 0.3, 0.2, 0.9], 2).locate(&q, 0.0, true, &go).unwrap();
    assert!(f.cells == [0] && f.weights[0] > 6.6e-17 && f.weights[0] < 6.7e-17, "{:?}", f.weights);
}

#[test]
fn hulls_in_high_dimensions_have_their_volume() {
    // the simplex 0, 4 e_i: 4^d / d!, which is a double when d! is none
    for d in [30usize, 60, 80] {
        let mut x = vec![0.0; d * (d + 1)];
        (0..d).for_each(|i| x[d * (i + 1) + i] = 4.0);
        let h = hull(&x, d, false, &Limits::default(), &go).unwrap();
        let want = (1..=d).fold(1.0, |v, i| v * 4.0 / i as f64);
        assert!((h.volume / want - 1.0).abs() < 1e-14, "{d} {} {want}", h.volume);
    }
}

#[test]
fn a_ridge_between_two_corners_of_the_hull_can_be_bounded() {
    // a flat double pyramid over a square, and a point that makes a parallelogram with one of its sides: the tips' cells meet in a
    // square around the middle, whichever of the two is first and has more sides of the hull
    for (h, first) in [(0.25, true), (0.25, false), (-0.25, true), (-0.25, false)] {
        let mut x = vec![0.0, 0.0, h, 0.0, 0.0, -h];
        if !first {
            x.rotate_left(3);
        }
        x.extend([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, -1.0, 0.0, 0.0, 0.0, -1.0, 0.0, 1.0, 1.0, -h]);
        let v = tri(&x, 3).voronoi(true, &go).unwrap();
        let i = v.ridge_points.iter().position(|&p| p == [0, 1]).unwrap();
        let ends = &v.ridge_vertices[v.ridge_starts[i] as usize..v.ridge_starts[i + 1] as usize];
        assert_eq!(ends.len(), 4);
        assert!(ends.iter().all(|&e| e != INFINITY && v.vertices[e as usize * 3..][..3].iter().map(|x| x.abs()).eq([0.46875, 0.46875, 0.0])));
    }
}

#[test]
fn made_again_from_its_parts() {
    let mut r = Random(9);
    for (d, mut x) in [(2, r.points(60, 2)), (3, grid(4, 3, 0.1)), (4, r.points(40, 4)), (5, grid(2, 5, 1.0))] {
        let first = x[..d].to_vec();
        x.extend(first); // (one point twice)
        let q: Vec<f64> = r.points(300, d).iter().map(|v| 1.2 * v - 0.1).chain(x.iter().copied()).collect();
        let mut t = tri(&x, d);
        let [corners, across] = t.parts().unwrap();
        let k = d + 1;
        assert_eq!(corners[..t.len() * k], t.simplices().unwrap()[..]);
        assert!(corners[t.len() * k..].chunks(k).all(|c| c.iter().filter(|&&v| v == NONE).count() == 1));
        let mut again = Delaunay::from_parts(&x, d, &corners, &across, &go).unwrap();
        assert_eq!((again.len(), again.simplices(), again.neighbors(), again.repeated()), (t.len(), t.simplices(), t.neighbors(), t.repeated()));
        let (a, b) = (t.locate(&q, 1e-3, true, &go).unwrap(), again.locate(&q, 1e-3, true, &go).unwrap());
        assert!(a.cells == b.cells && a.weights.iter().zip(&b.weights).all(|(a, b)| a.to_bits() == b.to_bits()));
        assert_eq!(t.voronoi(true, &go).unwrap().ridge_vertices, again.voronoi(true, &go).unwrap().ridge_vertices);
        // damaged lists: refused, or at least an end without a panic
        let refused = |c: &[u32], a: &[u32]| assert_eq!(Delaunay::from_parts(&x, d, c, a, &go).err(), Some(Error::Parts));
        refused(&corners[1..], &across[1..]);
        refused(&corners, &across[k..]);
        refused(&[], &[]);
        refused(&corners[..t.len() * k], &across[..t.len() * k]);
        let changed = |list: &[u32], i: usize, v: u32| {
            let mut l = list.to_vec();
            l[i] = v;
            l
        };
        refused(&changed(&corners, 0, NONE), &across);
        refused(&changed(&corners, 1, (x.len() / d) as u32), &across);
        refused(&changed(&corners, 1, (x.len() / d - 1) as u32), &across); // (the second of two equal points)
        refused(&corners, &changed(&across, 0, NONE));
        // a point more than the cells have
        let more = [&x[..], &vec![7.0; d]].concat();
        assert_eq!(Delaunay::from_parts(&more, d, &corners, &across, &go).err(), Some(Error::Parts));
        for i in 0..200 {
            let at = i * 7919 % corners.len();
            let (mut c, mut a) = (corners.clone(), across.clone());
            c.swap(at, (at * 31 + i) % corners.len());
            a.swap(at, (at * 17 + 5 * i) % corners.len());
            for (c, a) in [(&c, &across), (&corners, &a), (&c, &a)] {
                if let Ok(mut t) = Delaunay::from_parts(&x, d, c, a, &go) {
                    let _ = (t.locate(&q, 0.1, true, &go), t.voronoi(false, &go), t.voronoi(true, &go));
                }
            }
        }
    }
}

#[test]
fn far_and_near_and_of_all_sizes() {
    // times powers of two and moved: the same cells
    let x = Random(7).points(60, 4);
    // (few bits, so that moving is exact)
    let x: Vec<f64> = x.iter().map(|v| (v * 1024.0).floor()).collect();
    let cells = tri(&x, 4).simplices().unwrap();
    for (s, m) in [(2f64.powi(-1000), 0.0), (2f64.powi(900), 0.0), (1.0, 2f64.powi(40)), (2f64.powi(-1060), 0.0)] {
        let y: Vec<f64> = x.iter().map(|v| v * s + m).collect();
        assert_eq!(tri(&y, 4).simplices().unwrap(), cells);
        let (a, b) = (hull(&x, 4, false, &Limits::default(), &go).unwrap(), hull(&y, 4, false, &Limits::default(), &go).unwrap());
        assert_eq!(a.simplices, b.simplices);
        for (f, g) in a.equations.chunks(5).zip(b.equations.chunks(5)) {
            assert!(f[..4].iter().zip(&g[..4]).all(|(a, b)| (a - b).abs() < 1e-15));
        }
        if m != 0.0 {
            assert_eq!(a.volume, b.volume);
        }
    }
    // so small that floating point decides nothing, with facets that have zeros in their normals
    for d in 2..=5 {
        let x = grid(2, d, 1.0);
        let t = 2f64.powi(-1060);
        let y: Vec<f64> = x.iter().map(|v| v * t).collect();
        let h = hull(&y, d, false, &Limits::default(), &go).unwrap();
        for (f, e) in h.simplices.chunks(d).zip(h.equations.chunks(d + 1)) {
            // a side of the cube: x_j <= 1 or -x_j <= 0
            let j = (0..d).find(|&j| f.iter().all(|&v| x[v as usize * d + j] == x[f[0] as usize * d + j])).unwrap();
            let one = x[f[0] as usize * d + j] == 1.0;
            for k in 0..d {
                assert_eq!(e[k], if k != j { 0.0 } else if one { 1.0 } else { -1.0 });
            }
            assert_eq!(e[d], if one { -t } else { 0.0 });
        }
    }
    // a cell thinner than any double computation sees
    let e = f64::EPSILON;
    let x = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0 / 3.0, 1.0 / 3.0, e * e, 0.25, 0.25, 1.0];
    assert_eq!(tri(&x, 3).len(), 4);
    assert_eq!(hull(&x, 3, false, &Limits::default(), &go).unwrap().vertices, [0, 1, 2, 4]);
}
