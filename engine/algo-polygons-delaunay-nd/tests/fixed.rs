//! Every output against values computed from the definitions in exact fractions (tests/fixed.txt, written by check/fixed.py).
use delaunay_nd::*;
use std::collections::BTreeMap;

struct Case {
    name: &'static str,
    d: usize,
    x: Vec<f64>,
    /// "vertices", "plane", "sphere", "ridge": numbers before the colon, numbers after it
    lines: BTreeMap<&'static str, Vec<(Vec<u32>, &'static str)>>,
}
fn ints(s: &str) -> Vec<u32> {
    s.split_whitespace().map(|v| v.parse().unwrap()).collect()
}
fn floats(s: &str) -> Vec<f64> {
    s.split_whitespace().map(|v| v.parse().unwrap()).collect()
}
fn cases() -> Vec<Case> {
    let mut all: Vec<Case> = Vec::new();
    for line in include_str!("fixed.txt").lines() {
        let (key, rest) = line.split_once(' ').unwrap_or((line, ""));
        match key {
            "case" => {
                let mut w = rest.split_whitespace();
                all.push(Case { name: w.next().unwrap(), d: w.next().unwrap().parse().unwrap(), x: Vec::new(), lines: BTreeMap::new() });
            }
            "p" => all.last_mut().unwrap().x.extend(floats(rest)),
            "end" => {}
            "volume" | "area" => all.last_mut().unwrap().lines.entry(key).or_default().push((Vec::new(), rest)),
            _ => {
                let (a, b) = rest.split_once(" : ").unwrap_or((rest, ""));
                all.last_mut().unwrap().lines.entry(key).or_default().push((ints(a), b));
            }
        }
    }
    assert_eq!(all.len(), 9);
    all
}
fn near(a: f64, b: f64, size: f64) -> bool {
    (a - b).abs() <= 4e-16 * size.max(b.abs())
}
fn go() -> bool {
    false
}

#[test]
fn hulls() {
    for c in cases() {
        let d = c.d;
        let h = hull(&c.x, d, true, &Limits::default(), &go).unwrap();
        assert_eq!(h.d, d);
        assert_eq!(h.vertices, c.lines["vertices"][0].0, "{}", c.name);
        let number = |k: &str| c.lines[k][0].1.parse::<f64>().unwrap();
        assert!(near(h.volume, number("volume"), 0.0), "{}: {} {}", c.name, h.volume, number("volume"));
        assert!((h.area / number("area") - 1.0).abs() < 1e-14, "{}: {} {}", c.name, h.area, number("area"));
        let mut used = vec![0; c.lines["plane"].len()];
        for (f, e) in h.simplices.chunks(d).zip(h.equations.chunks(d + 1)) {
            let i = c.lines["plane"].iter().position(|p| f.iter().all(|v| p.0.contains(v))).unwrap();
            used[i] += 1;
            let want = floats(c.lines["plane"][i].1);
            assert!(e.iter().zip(&want).all(|(a, b)| (a - b).abs() < 1e-15 * (1.0 + b.abs())), "{}: {e:?} {want:?}", c.name);
        }
        assert!(used.iter().all(|&u| u > 0));
        // neighbours: all corners but one in common
        for (i, (f, a)) in h.simplices.chunks(d).zip(h.neighbors.chunks(d)).enumerate() {
            for (j, &o) in a.iter().enumerate() {
                let g = &h.simplices[o as usize * d..][..d];
                assert!(o as usize != i && f.iter().enumerate().all(|(k, v)| (k == j) != g.contains(v)));
            }
        }
        // points in a face
        let on: Vec<u32> = (0..(c.x.len() / d) as u32).filter(|i| !h.vertices.contains(i) && c.lines["plane"].iter().any(|p| p.0.contains(i))).collect();
        assert_eq!(h.on.iter().map(|o| o[0]).collect::<Vec<_>>(), on);
        for o in &h.on {
            let f = &h.simplices[o[1] as usize * d..][..d];
            assert!(c.lines["plane"].iter().any(|p| p.0.contains(&o[0]) && f.iter().all(|v| p.0.contains(v))));
        }
    }
}

#[test]
fn triangulations_and_diagrams() {
    for c in cases() {
        let d = c.d;
        let mut t = Delaunay::new(&c.x, d, &Limits::default(), &go).unwrap();
        assert!(!t.is_empty() && t.repeated().is_empty());
        let spheres = &c.lines["sphere"];
        // every cell is on one of the spheres, and every sphere has cells
        let cells = t.simplices().unwrap();
        assert_eq!(cells.len(), t.len() * (d + 1));
        let of: Vec<usize> = cells.chunks(d + 1).map(|s| spheres.iter().position(|p| s.iter().all(|v| p.0.contains(v))).unwrap()).collect();
        assert!((0..spheres.len()).all(|i| of.contains(&i)));
        let mut v = t.voronoi(false, &go).unwrap();
        assert_eq!(v.vertices.len(), spheres.len() * d, "{}", c.name);
        // the vertices are numbered by their first cells
        let mut first: Vec<usize> = Vec::new();
        of.iter().for_each(|&i| if !first.contains(&i) { first.push(i) });
        for (p, &i) in v.vertices.chunks(d).zip(&first) {
            let want = floats(spheres[i].1);
            let size = want.iter().chain(&c.x).fold(0.0f64, |m, v| m.max(v.abs()));
            assert!(p.iter().zip(&want).all(|(a, b)| near(*a, *b, size)), "{}: {p:?} {want:?}", c.name);
        }
        let number = |s: &[u32]| first.iter().position(|&i| spheres[i].0 == s).unwrap() as u32;
        let ridges = &c.lines["ridge"];
        assert_eq!(v.ridge_points.len(), ridges.len(), "{}", c.name);
        for (i, r) in ridges.iter().enumerate() {
            assert_eq!(v.ridge_points[i], [r.0[0], r.0[1]]);
            let got = &mut v.ridge_vertices[v.ridge_starts[i] as usize..v.ridge_starts[i + 1] as usize];
            let mut want: Vec<u32> = r.1.split(" ; ").map(|s| number(&ints(s))).collect();
            if r.0[2] == 1 {
                assert_eq!(got[0], INFINITY);
                want.push(INFINITY);
            }
            got.sort_unstable();
            want.sort_unstable();
            assert_eq!(got, want);
        }
        for i in 0..c.x.len() / d {
            let got = &v.region_vertices[v.region_starts[i] as usize..v.region_starts[i + 1] as usize];
            let mut want: Vec<u32> = spheres.iter().filter(|s| s.0.contains(&(i as u32))).map(|s| number(&s.0)).collect();
            want.sort_unstable();
            if c.lines["plane"].iter().any(|p| p.0.contains(&(i as u32))) {
                want.insert(0, INFINITY);
            }
            assert_eq!(got, want, "{} {i}", c.name);
        }
    }
}

#[test]
fn repeated_points() {
    let x = [0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, -0.0, -0.0, 0.0];
    let mut t = Delaunay::new(&x, 2, &Limits::default(), &go).unwrap();
    assert_eq!(t.simplices().unwrap(), [0, 1, 3]);
    assert_eq!(t.neighbors().unwrap(), [u32::MAX; 3]);
    assert_eq!(t.repeated(), [[2, 0], [4, 1], [5, 0]]);
    let v = t.voronoi(true, &go).unwrap();
    assert_eq!((v.vertices, v.region_starts), (vec![0.5, 0.5], vec![0, 2, 4, 4, 6, 6, 6]));
    assert_eq!(v.ridge_points, [[0, 1], [0, 3], [1, 3]]);
    // (the sides are 0 3, 1 0, 3 1)
    assert_eq!(hull(&x, 2, true, &Limits::default(), &go).unwrap().on, [[2, 0], [4, 1], [5, 0]]);
}

#[test]
fn the_order_around_an_edge() {
    // an edge with eight points around it, one behind the other: the vertices of its ridge come in turn
    let n = 8;
    let mut x = vec![0.0, 0.0, 1.0, 0.0, 0.0, -1.0];
    for i in 0..n {
        let a = i as f64 * std::f64::consts::TAU / n as f64;
        x.extend([(3.0 + 0.01 * (i % 3) as f64) * a.cos(), (3.0 + 0.01 * (i % 3) as f64) * a.sin(), 0.02 * i as f64]);
    }
    let v = Delaunay::new(&x, 3, &Limits::default(), &go).unwrap().voronoi(true, &go).unwrap();
    assert_eq!(v.ridge_points[0], [0, 1]);
    let r = &v.ridge_vertices[..v.ridge_starts[1] as usize];
    assert_eq!(r.len(), n);
    let angle: Vec<f64> = r.iter().map(|&i| v.vertices[i as usize * 3 + 1].atan2(v.vertices[i as usize * 3])).collect();
    let turns = (0..n).map(|i| (angle[(i + 1) % n] - angle[i]).rem_euclid(std::f64::consts::TAU)).sum::<f64>() / std::f64::consts::TAU;
    assert!((turns - 1.0).abs() < 1e-9 || (turns - (n - 1) as f64).abs() < 1e-9, "{turns}");
}
