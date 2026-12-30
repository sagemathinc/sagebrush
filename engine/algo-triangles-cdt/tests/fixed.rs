//! Every output field against fixed numbers. `fixed.txt` was written by check/fixed.py, an independent calculation
//! by brute force in Python integers; nothing in it comes from the library.

use sb_cdt::*;
use std::collections::HashMap;
use std::fmt::Debug;
use std::str::FromStr;

type Case<'a> = HashMap<&'a str, &'a str>;

fn list<T: FromStr>(s: &str, sep: char) -> Vec<T> {
    let read = |w: &str| w.parse().unwrap_or_else(|_| panic!("cannot read {w}"));
    s.split(sep).filter(|w| !w.is_empty()).map(read).collect()
}
fn rows<T: FromStr>(s: &str) -> Vec<Vec<T>> {
    s.split_whitespace().map(|w| list(w, ',')).collect()
}
fn arrays<T: FromStr + Debug, const N: usize>(s: &str) -> Vec<[T; N]> {
    rows(s).into_iter().map(|r| r.try_into().unwrap()).collect()
}
/// -1 stands for `NONE`.
fn neighbours(s: &str) -> Vec<[u32; 3]> {
    arrays::<i64, 3>(s).into_iter().map(|r| r.map(|x| if x < 0 { NONE } else { x as u32 })).collect()
}

fn check_report(c: &Case, name: &str, r: &Constraints) {
    assert_eq!(r.zero_length, list::<usize>(c["zero_length"], ' '), "{name}");
    let dup: Vec<(usize, usize)> = arrays(c["duplicates"]).into_iter().map(|[a, b]| (a, b)).collect();
    assert_eq!(r.duplicates, dup, "{name}");
    let runs: Vec<Vec<u32>> = rows(c["runs"]);
    assert_eq!(r.runs().collect::<Vec<_>>(), runs, "{name}");
    assert_eq!(r.run_vertices, runs.concat(), "{name}");
    let mut starts = vec![0];
    runs.iter().for_each(|x| starts.push(starts[starts.len() - 1] + x.len()));
    assert_eq!(r.run_starts, starts, "{name}");
    let span: Vec<Option<(usize, usize)>> =
        c["span"].split_whitespace().map(|w| if w == "-" { None } else { Some((list(w, ',')[0], list(w, ',')[1])) }).collect();
    assert_eq!(r.span, span, "{name}");
    assert_eq!(r.piece_count().to_string(), c["pieces"], "{name}");
    for (i, s) in span.iter().enumerate() {
        let on = s.map_or(&[][..], |(a, b)| &r.run_vertices[a..=b]);
        assert_eq!(r.vertices(i), on, "{name}");
        assert_eq!(r.split_vertices(i), if on.is_empty() { on } else { &on[1..on.len() - 1] }, "{name}");
    }
}

fn check_general(c: &Case, name: &str, r: Result<Outcome, Error>) {
    match r {
        Ok(Outcome::Triangulation(t)) => {
            assert_eq!(t.triangles, arrays::<u32, 3>(c["triangles"]), "{name}");
            assert_eq!(t.neighbours, neighbours(c["neighbours"]), "{name}");
            let marks: Vec<[bool; 3]> = arrays::<u8, 3>(c["constrained"]).into_iter().map(|r| r.map(|x| x == 1)).collect();
            assert_eq!(t.constrained, marks, "{name}");
            assert_eq!(t.inside, list::<u8>(c["inside"], ' ').iter().map(|&x| x == 1).collect::<Vec<_>>(), "{name}");
            assert_eq!(format!("{:?}", t.inside_rule), c["rule"], "{name}");
            assert_eq!(t.vertex_of, list::<u32>(c["vertex_of"], ' '), "{name}");
            check_report(c, name, &t.constraints);
            if let Some(n) = c.get("large_cavities") {
                assert_eq!(t.stats.large_cavities.to_string(), *n, "{name}");
            }
            assert_eq!(t.stats.redone, 0, "{name}");
        }
        Ok(Outcome::Collinear(l)) => {
            assert_eq!(l.chain, list::<u32>(c["chain"], ' '), "{name}");
            assert_eq!(l.vertex_of, list::<u32>(c["vertex_of"], ' '), "{name}");
            check_report(c, name, &l.constraints);
        }
        Err(e) => check_crossing(c, name, e),
    }
}

fn check_crossing(c: &Case, name: &str, e: Error) {
    let Error::Crossing { first, second, x, y } = e else { panic!("{name}: {e}") };
    assert_eq!(format!("{first} {second} {x} {y}"), c["crossing"], "{name}");
}

fn check_polygon(c: &Case, name: &str, r: Result<PolygonTriangulation, Error>) {
    match r {
        Ok(t) => {
            assert_eq!(t.triangles, arrays::<u32, 3>(c["triangles"]), "{name}");
            assert_eq!(t.neighbours, neighbours(c["neighbours"]), "{name}");
            assert_eq!(t.vertex_of, list::<u32>(c["vertex_of"], ' '), "{name}");
            assert_eq!(t.vertices.to_string(), c["vertices"], "{name}");
            assert_eq!(t.stats, Stats::default(), "{name}"); // too few vertices for a large cavity
        }
        Err(e) => check_crossing(c, name, e),
    }
}

fn cut<'a, T>(mut p: &'a [T], sizes: &str) -> Vec<&'a [T]> {
    let mut out = Vec::new();
    for n in list::<usize>(sizes, ' ') {
        let (a, b) = p.split_at(n);
        out.push(a);
        p = b;
    }
    out
}

#[test]
fn every_field_of_every_case() {
    let mut kinds = [0; 4];
    for text in include_str!("fixed.txt").split("\n\n").filter(|t| !t.trim().is_empty()) {
        let c: Case = text.lines().map(|l| l.split_once(' ').unwrap_or((l, ""))).collect();
        let name = c["case"];
        let (kind, points) = c["points"].split_once(' ').unwrap();
        match (kind, c.get("rings")) {
            ("i64", None) => {
                kinds[0] += 1;
                check_general(&c, name, triangulate_i64(&arrays(points), &arrays(c["constraints"]), &never));
            }
            (_, None) => {
                kinds[1] += 1;
                check_general(&c, name, triangulate(&arrays(points), &arrays(c["constraints"]), &never));
            }
            ("i64", Some(sizes)) => {
                kinds[2] += 1;
                check_polygon(&c, name, triangulate_polygon_i64(&cut(&arrays(points), sizes), &never));
            }
            (_, Some(sizes)) => {
                kinds[3] += 1;
                check_polygon(&c, name, triangulate_polygon(&cut(&arrays(points), sizes), &never));
            }
        }
    }
    assert_eq!(kinds, [12, 15, 2, 1]);
}
