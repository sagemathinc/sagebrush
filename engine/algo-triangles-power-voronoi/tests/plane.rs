//! `voronoi`, the diagram of the whole plane: against the clipped diagram, whose cells are certified (SPEC.md, section 6),
//! and on points that only the rounding of their coordinates keeps off one circle or one line.
use sagebrush_power_voronoi::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(5u64.pow(27)).wrapping_add(1);
        let x = self.0;
        (x ^ (x >> 31)).wrapping_mul(3u64.pow(40)) ^ (x >> 17)
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 9007199254740992.0
    }
}

fn plane(p: &[[f64; 2]], join: bool) -> Plane {
    voronoi(p, join, &mut || false).unwrap()
}

/// The regions, ridges and vertices are those of the diagram clipped to a window around all vertices.
fn same_as_clipped(p: &[[f64; 2]]) {
    let d = plane(p, false);
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for v in d.vertices.iter().chain(p) {
        for t in 0..2 {
            lo[t] = lo[t].min(v[t]);
            hi[t] = hi[t].max(v[t]);
        }
    }
    let w = (hi[0] - lo[0]).max(hi[1] - lo[1]);
    let window = Window::Box { min: [lo[0] - w, lo[1] - w], max: [hi[0] + w, hi[1] + w] };
    let c = power_diagram(p, None, &window, &mut || false).unwrap();
    assert_eq!(d.ridges, c.neighbours.iter().map(|&(i, j)| [i as u32, j as u32]).collect::<Vec<_>>());
    let mut ends: Vec<Vec<u32>> = vec![Vec::new(); d.ridges.len()];
    for i in 0..p.len() {
        let mine = &d.corners[d.starts[i] as usize..d.starts[i + 1] as usize];
        if let Status::Duplicate(j) = c.status[i] {
            assert!(mine.is_empty() && d.owner[i] == j as u32);
            continue;
        }
        assert_eq!(d.owner[i], i as u32);
        // the corners between two sites' sides, from the window's sides on
        let (v, s) = (c.cell(i), c.cell_sides(i));
        let m = s.len();
        let site = |k: usize| matches!(s[k % m], Side::Site(_));
        let at = (0..m).find(|&k| !site(k)).unwrap_or(0);
        let inner: Vec<[f64; 2]> = (0..m).map(|k| (at + k) % m).filter(|&k| site(k) && site(k + m - 1)).map(|k| v[k]).collect();
        let open = mine[0] == INFINITY;
        assert_eq!(open, (0..m).any(|k| !site(k)));
        let named: Vec<[f64; 2]> = mine[open as usize..].iter().map(|&c| d.vertices[c as usize]).collect();
        // (two corners may round to the same numbers: every start is tried)
        let turned = |by: usize| (0..inner.len()).map(|k| inner[(k + by) % inner.len()]).collect::<Vec<_>>();
        assert!(if open { named == inner } else { (0..inner.len()).any(|by| named == turned(by)) }, "{named:?} {inner:?}");
        // every pair of corners in a row is the ends of a ridge of i
        let mut pairs: Vec<[u32; 2]> = (0..mine.len()).map(|k| [mine[k], mine[(k + 1) % mine.len()]]).collect();
        pairs.iter_mut().for_each(|e| e.sort_by_key(|c| c.wrapping_add(1)));
        pairs.sort();
        let mut mine: Vec<[u32; 2]> = d.ridges.iter().zip(&d.ends).filter(|(r, _)| r.contains(&(i as u32))).map(|(_, e)| *e).collect();
        mine.sort();
        assert_eq!(pairs, mine);
        for (r, e) in d.ridges.iter().zip(&mut ends) {
            if r.contains(&(i as u32)) {
                e.push(0);
            }
        }
    }
    assert!(ends.iter().all(|e| e.len() == 2));
}

#[test]
fn the_clipped_diagram_agrees() {
    let mut r = Rng(1);
    for round in 0..600 {
        let n = 3 + (r.next() % 40) as usize;
        let p: Vec<[f64; 2]> = (0..n)
            .map(|_| match round % 6 {
                0 => [r.unit(), r.unit()],
                1 => [(r.next() % 6) as f64, (r.next() % 6) as f64],
                2 => [(r.next() % 4) as f64 * 0.1, (r.next() % 9) as f64 * 0.7],
                3 => [1e6 + r.unit(), r.unit() - 1e6],
                4 => [r.unit() * 1e-150, r.unit() * 1e-150],
                _ => [r.unit().powi(20), r.unit().powi(20)],
            })
            .collect();
        match voronoi(&p, false, &mut || false) {
            Err(Error::Flat) => assert!(round % 6 == 1 || round % 6 == 2),
            _ => same_as_clipped(&p),
        }
    }
}

#[test]
fn joining_changes_nothing_in_general_position() {
    let mut r = Rng(2);
    for shift in [0.0, 1e3, 1e6] {
        for _ in 0..20 {
            let p: Vec<[f64; 2]> = (0..1000).map(|_| [r.unit() + shift, r.unit() - shift]).collect();
            let (a, b) = (plane(&p, true), plane(&p, false));
            assert!(a == b, "{shift}: {} {}", a.vertices.len(), b.vertices.len());
        }
    }
}

/// (vertices, ridges, ridges to infinity)
fn counts(p: &[[f64; 2]]) -> (usize, usize, usize) {
    let d = plane(p, true);
    (d.vertices.len(), d.ridges.len(), d.ends.iter().filter(|e| e[0] == INFINITY).count())
}

#[test]
fn points_of_a_circle_have_one_vertex() {
    for n in [4, 5, 6, 7, 12, 100, 1000, 20000] {
        for (r, x, y) in [(1.0, 0.0, 0.0), (1e-3, 0.0, 0.0), (3e7, 0.0, 0.0), (1.0, 100.0, -7.0), (0.3, 1e4, 1e4), (1.0, 0.0, 1e6)] {
            // (neighbours nearer than a few thousand units of rounding are not joined)
            if r * 6.0 / (n as f64) < 1e-11 * f64::max(x, y) {
                continue;
            }
            let mut p: Vec<[f64; 2]> = (0..n).map(|k| (k as f64 * std::f64::consts::TAU / n as f64).sin_cos()).map(|(s, c)| [x + r * c, y + r * s]).collect();
            assert_eq!(counts(&p), (1, n, n), "{n} {r} {x} {y}");
            p.push([x, y]);
            assert_eq!(counts(&p), (n, 2 * n, n), "{n} {r} {x} {y} and the centre");
        }
    }
}

#[test]
fn turned_grids_have_one_vertex_a_square() {
    for m in [3usize, 10, 40] {
        for a in [0.0f64, 0.3, 0.7, 1.1, 2.0, 3.0] {
            for (h, x) in [(1.0, 0.0), (0.1, 0.0), (1.0, 100.0), (1.0, 1e6), (1e-3, 1.0), (1e5, -3e7)] {
                let (s, c) = a.sin_cos();
                let p: Vec<[f64; 2]> = (0..m * m).map(|k| ((k / m) as f64 * h, (k % m) as f64 * h)).map(|(i, j)| [i * c - j * s + x, i * s + j * c - x]).collect();
                assert_eq!(counts(&p), ((m - 1) * (m - 1), 2 * m * (m - 1), 4 * (m - 1)), "{m} {a} {h} {x}");
            }
        }
    }
}

#[test]
fn a_time_beside_a_length_takes_nothing_away() {
    // milliseconds since 1970: their size says nothing about the digits of the column beside them.  In whole numbers the same table needs no joining.
    let t = 1767000000000.0f64;
    let mut r = Rng(5);
    let mut whole = |to: f64| (r.unit() * (to + 1.0)).floor();
    let right = |rows: &[[f64; 2]], start: f64, per: f64, lost: usize| {
        let given: Vec<[f64; 2]> = rows.iter().map(|p| [(start * per + p[0]) / per, p[1] / 1000.0]).collect();
        let exact: Vec<[f64; 2]> = rows.iter().map(|p| [p[0] * 1000.0 / per, p[1]]).collect();
        for turned in [false, true] {
            let turn = |p: &[[f64; 2]]| p.iter().map(|p| if turned { [p[1], p[0]] } else { *p }).collect::<Vec<_>>();
            let (a, b) = (plane(&turn(&given), true), plane(&turn(&exact), false));
            assert_eq!(a.owner, b.owner);
            let gone = b.ridges.iter().filter(|p| a.ridges.binary_search(p).is_err()).count();
            assert!(gone <= lost && a.ridges.len() + gone == b.ridges.len(), "{gone} of {} ({start} {per})", b.ridges.len());
            assert!(lost > 0 || a.vertices.len() == b.vertices.len());
        }
    };
    for width in [1e3, 1e4, 1e5, 1e6] {
        // whole seconds in milliseconds, whole milliseconds, whole seconds; and thousandths of a millisecond, which have lost digits
        right(&(0..1000).map(|_| [1000.0 * whole(20.0), whole(width)]).collect::<Vec<_>>(), t, 1.0, 0);
        right(&(0..1000).map(|_| [whole(20000.0), whole(width)]).collect::<Vec<_>>(), t, 1.0, 0);
        right(&(0..1000).map(|_| [whole(20.0), whole(width)]).collect::<Vec<_>>(), t / 1000.0, 1.0, 0);
        right(&(0..1000).map(|_| [whole(2e7), whole(width)]).collect::<Vec<_>>(), t, 1000.0, 3);
        let times: Vec<f64> = (0..20).map(|_| whole(2e7)).collect();
        right(&(0..1000).map(|_| [times[whole(19.0) as usize], whole(width)]).collect::<Vec<_>>(), t, 1000.0, 0);
    }
}

#[test]
fn a_grid_around_the_origin_has_its_diagram() {
    // turned, moved by some widths, and its mean taken off again: near the origin the coordinates have the rounding of the large ones they came from
    let mut r = Rng(6);
    for m in [4usize, 10, 40] {
        for shift in [0.0, 1.0, 10.0, 100.0] {
            for t in 0..6 {
                let (s, c) = (6.3 * r.unit()).sin_cos();
                let by = [(2.0 * r.unit() - 1.0) * shift * m as f64, (2.0 * r.unit() - 1.0) * shift * m as f64];
                let mut p: Vec<[f64; 2]> = (0..m * m).map(|k| ((k / m) as f64, (k % m) as f64)).map(|(i, j)| [i * c - j * s + by[0], i * s + j * c + by[1]]).collect();
                for k in 0..2 {
                    let mean = p.iter().map(|p| p[k]).sum::<f64>() / (m * m) as f64;
                    p.iter_mut().for_each(|p| p[k] -= mean);
                }
                // (moved by 10 widths and more, more digits are gone than the numbers now show.  Nothing tells that from a table that was given so, a clock's for
                // example, and a side too many does less harm than one too few: so not all vertices are joined then, but no side is missing.)
                if shift < 10.0 {
                    assert_eq!(counts(&p), ((m - 1) * (m - 1), 2 * m * (m - 1), 4 * (m - 1)), "{m} {shift} {t}");
                }
                let d = voronoi(&p, true, &mut || false).unwrap();
                for i in 0..m * m {
                    for j in [(i % m + 1 < m, i + 1), (i + m < m * m, i + m)].iter().filter(|j| j.0).map(|j| j.1) {
                        assert!(d.ridges.binary_search(&[i as u32, j as u32]).is_ok(), "{m} {shift} {t} {i} {j}");
                    }
                }
            }
        }
    }
    // steps that aren't doubles, moved and back: the subtraction is exact, but the digits are gone
    for by in [100.0, 1000.0, 1e5] {
        for steps in [[0.1, 0.1], [0.001, 4.05]] {
            let p: Vec<[f64; 2]> = (0..64).map(|k| [((k / 8) as f64 * steps[0] + by) - by, ((k % 8) as f64 * steps[1] + by) - by]).collect();
            assert_eq!(counts(&p), (49, 112, 28), "{by} {steps:?}");
        }
    }
}

#[test]
fn a_whole_turn_changes_nothing() {
    // sin(2 pi) is no 0 here: the small coordinate gets the rounding of the large one
    let (s, c) = std::f64::consts::TAU.sin_cos();
    for step in [1e2, 1e3, 1e4] {
        let p: Vec<[f64; 2]> = (0..36).map(|k| ((k / 6) as f64 * step, (k % 6) as f64)).map(|(x, y)| [c * x - s * y, s * x + c * y]).collect();
        assert_eq!(counts(&p), (25, 60, 20), "{step}");
    }
}

#[test]
fn small_numbers_with_all_their_digits_stay_apart() {
    let mut r = Rng(8);
    for near in [1e-10, 1e-12, 1e-13] {
        for _ in 0..100 {
            let mut p: Vec<[f64; 2]> = (0..8).map(|_| [2.0 * r.unit() - 1.0, 2.0 * r.unit() - 1.0]).collect();
            p[..3].iter_mut().flatten().for_each(|v| *v *= near);
            assert_eq!(plane(&p, true).ridges, plane(&p, false).ridges, "{near:e}");
        }
    }
    // nanometres as metres beside the milliseconds of a day
    let p: Vec<[f64; 2]> = (0..200).map(|_| [(8.64e7 * r.unit()).floor(), 1e-9 * (400.0 + 300.0 * r.unit()).floor()]).collect();
    assert_eq!(plane(&p, true).ridges, plane(&p, false).ridges);
    // but a line turned by half a turn is one still: sin(pi) is no 0 here
    let (s, c) = std::f64::consts::PI.sin_cos();
    let p: Vec<[f64; 2]> = (0..9).map(|k| [c * k as f64, s * k as f64 + (k % 3) as f64 * 1e-17]).collect();
    assert_eq!(voronoi(&p, true, &mut || false).err(), Some(Error::Flat));
}

#[test]
fn a_move_without_rounding_changes_nothing() {
    // whole multiples of 2^-20, moved by powers of 2: every sum is exact, though the last digits are all 0
    let mut r = Rng(9);
    for far in [14, 20, 25, 28].map(|e| (1u64 << e) as f64) {
        for _ in 0..4 {
            let near: Vec<[f64; 2]> = (0..300).map(|_| [(r.unit() * 1048576.0).floor() / 1048576.0, (r.unit() * 1048576.0).floor() / 1048576.0]).collect();
            let moved: Vec<[f64; 2]> = near.iter().map(|p| [p[0] + far, p[1] + far]).collect();
            assert_eq!(plane(&moved, true).ridges, plane(&near, false).ridges, "{far}");
        }
    }
}

#[test]
fn far_helpers_take_nothing_away() {
    let mut r = Rng(7);
    // one point far away: the rounding of the way to it is larger than what the others are apart
    for far in [1e6, 1e12, 1e15] {
        for _ in 0..200 {
            let mut p: Vec<[f64; 2]> = (0..10).map(|_| [2.0 * r.unit() - 1.0, 2.0 * r.unit() - 1.0]).collect();
            p.push([(2.0 * r.unit() - 1.0) * far, (2.0 * r.unit() - 1.0) * far]);
            assert_eq!(plane(&p, true).ridges, plane(&p, false).ridges, "{far:e}");
        }
    }
    for far in [1e3, 1e8, 1e10, 1e12] {
        for _ in 0..100 {
            let near: Vec<[f64; 2]> = (0..5).map(|_| [(100.0 * r.unit()).floor() - 50.0, (100.0 * r.unit()).floor() - 50.0]).collect();
            let corners = |f: f64| [[-f, -f], [f, -f], [-f, f], [f, f]];
            let given: Vec<[f64; 2]> = near.iter().map(|p| [p[0] / 10.0, p[1] / 10.0]).chain(corners(far)).collect();
            let whole: Vec<[f64; 2]> = near.iter().copied().chain(corners(10.0 * far)).collect();
            assert_eq!(plane(&given, true).ridges, plane(&whole, false).ridges, "{far:e}");
        }
    }
}

#[test]
fn sites_of_a_line_are_flat_and_others_not() {
    let flat = |p: &[[f64; 2]], join: bool| voronoi(p, join, &mut || false).map(|d| d.vertices.len());
    for join in [false, true] {
        assert_eq!(flat(&[], join), Err(Error::Flat));
        assert_eq!(flat(&[[1.0, 2.0], [3.0, 4.0]], join), Err(Error::Flat));
        assert_eq!(flat(&[[1.0, 2.0], [3.0, 4.0], [2.0, 3.0]], join), Err(Error::Flat));
        assert_eq!(flat(&[[0.0, 0.0], [0.0, 1.0], [1.0, 0.0], [0.0, 0.0]], join), Ok(1));
        assert_eq!(flat(&[[0.0, 0.0], [0.0, f64::NAN], [1.0, 0.0]], join), Err(Error::NotFinite));
        assert_eq!(flat(&[[0.0, 0.0], [1.0, 0.0], [2.0, 1e-13], [3.0, 0.0]], join), Ok(2));
    }
    let slant: Vec<[f64; 2]> = (0..50).map(|k| k as f64 / 7.0).map(|x| [x, 0.1 * x + 0.3]).collect();
    assert!(flat(&slant, false).is_ok());
    assert_eq!(flat(&slant, true), Err(Error::Flat));
    // one site beside the line: the line's sites are neighbours in turn, each with the site beside
    let mut p = slant.clone();
    p.push([3.0, 9.0]);
    assert_eq!(counts(&p), (49, 99, 51));
}

#[test]
fn near_sites_keep_regions_of_their_own() {
    let mut r = Rng(3);
    for d in [1e-12, 1e-14, 2.3e-16] {
        let mut p: Vec<[f64; 2]> = (0..20).map(|_| [r.unit(), r.unit()]).collect();
        p.extend([[0.5, 0.5], [0.5 + d, 0.5]]);
        let v = plane(&p, true);
        assert!(v.ridges.contains(&[20, 21]) && v.starts[21] < v.starts[22]);
        assert_eq!(v, plane(&p, false));
        same_as_clipped(&p);
    }
}

#[test]
fn voronoi_can_be_cancelled() {
    let mut r = Rng(4);
    let p: Vec<[f64; 2]> = (0..2000).map(|_| [r.unit(), r.unit()]).collect();
    let mut total = 0;
    voronoi(&p, true, &mut || {
        total += 1;
        false
    })
    .unwrap();
    assert!(total > 20);
    for stop in 1..=total {
        let mut k = 0;
        assert_eq!(
            voronoi(&p, true, &mut || {
                k += 1;
                k == stop
            }),
            Err(Error::Cancelled)
        );
        assert_eq!(k, stop);
    }
}
