//! Small cases worked out by hand from SPEC.md, limits and errors.
use graph_core::*;

const GIB: u64 = 1 << 30;
fn free() -> Ctx<'static> {
    Ctx::new(GIB, &|| false)
}
fn und(n: u32, e: &[(u32, u32)]) -> Graph {
    Graph::from_edges(n, false, e, None, None, &free()).unwrap()
}
fn dir(n: u32, e: &[(u32, u32)]) -> Graph {
    Graph::from_edges(n, true, e, None, None, &free()).unwrap()
}

#[test]
fn undirected_rows_and_degrees() {
    // a loop, a double edge given in both directions, a pendant, an isolated vertex
    let g = und(4, &[(2, 1), (1, 0), (0, 0), (0, 1)]);
    assert_eq!(g.edges(), [(1, 2), (0, 1), (0, 0), (0, 1)]);
    assert_eq!((g.neighbors(0), g.neighbor_edges(0)), (&[0, 1, 1][..], &[2, 1, 3][..]));
    assert_eq!((g.neighbors(1), g.neighbor_edges(1)), (&[0, 0, 2][..], &[1, 3, 0][..]));
    assert_eq!(g.in_neighbors(1), g.neighbors(1));
    assert_eq!([0, 1, 2, 3, 4].map(|v| g.degree(v)), [4, 3, 1, 0, 0]);
    assert_eq!((g.in_degree(0), g.out_degree(0)), (4, 4));
    assert_eq!((g.loop_count(), g.adjacent_pair_count(), g.parallel_count(), g.is_simple()), (1, 2, 1, false));
    assert_eq!(g.edges_between(1, 0), [1, 3]);
    assert!(g.has_edge(2, 1) && g.has_edge(0, 0) && !g.has_edge(1, 1) && !g.has_edge(9, 0) && !g.has_edge(0, 9));
    assert!(g.neighbors(4).is_empty() && g.neighbors(NONE).is_empty() && g.edges_between(NONE, NONE).is_empty());
    assert_eq!((g.edge(4), g.weight(3), g.weight(4), g.color(3), g.color(4)), (None, Some(1.0), None, Some(0), None));
}

/// Every accessor at the first ids outside the range and at the largest u32.
#[test]
fn ids_outside_the_range() {
    for g in [und(3, &[(0, 1), (2, 2)]), dir(3, &[(0, 1), (2, 2)]), und(0, &[]), dir(0, &[])] {
        for v in [g.vertex_count(), g.vertex_count() + 1, MAX_VERTICES, NONE - 1, NONE] {
            for row in [g.neighbors(v), g.neighbor_edges(v), g.in_neighbors(v), g.in_neighbor_edges(v), g.edges_between(v, 0), g.edges_between(0, v), g.edges_between(v, v)] {
                assert!(row.is_empty());
            }
            assert_eq!((g.degree(v), g.in_degree(v), g.out_degree(v)), (0, 0, 0));
            assert!(!g.has_edge(v, 0) && !g.has_edge(0, v) && !g.has_edge(v, v));
            assert_eq!((g.color(v), g.edge(v), g.weight(v)), (None, None, None));
        }
    }
}

#[test]
fn directed_rows_and_degrees() {
    let g = dir(3, &[(1, 0), (0, 0), (0, 1), (1, 0), (1, 2)]);
    assert_eq!(g.edges()[0], (1, 0));
    assert_eq!((g.neighbors(1), g.neighbor_edges(1)), (&[0, 0, 2][..], &[0, 3, 4][..]));
    assert_eq!((g.in_neighbors(0), g.in_neighbor_edges(0)), (&[0, 1, 1][..], &[1, 0, 3][..]));
    assert_eq!((g.degree(0), g.in_degree(0), g.out_degree(0)), (5, 3, 2));
    assert_eq!((g.loop_count(), g.adjacent_pair_count(), g.parallel_count()), (1, 3, 1));
    assert!(dir(2, &[(0, 1), (1, 0)]).is_simple());
}

#[test]
fn empty_and_one_vertex() {
    for directed in [false, true] {
        let e = Graph::from_edges(0, directed, &[], Some(&[]), Some(&[]), &free()).unwrap();
        let k1 = Graph::from_edges(1, directed, &[], None, None, &free()).unwrap();
        assert_eq!((e.vertex_count(), e.edge_count(), e.is_simple()), (0, 0, true));
        for g in [&e, &k1] {
            let n = g.vertex_count();
            assert_eq!(complement(g, &free()).unwrap().edge_count(), 0);
            assert_eq!(line_graph(g, &free()).unwrap().vertex_count(), 0);
            assert_eq!(&permute(g, &[0][..n as usize], &free()).unwrap(), g);
            assert_eq!(induced_subgraph(g, &[], &free()).unwrap().graph.vertex_count(), 0);
            for kind in [Product::Cartesian, Product::Tensor, Product::Strong, Product::Lexicographic] {
                assert_eq!(product(g, &e, kind, &free()).unwrap().vertex_count(), 0);
                assert_eq!(product(g, &k1, kind, &free()).unwrap().vertex_count(), n);
            }
        }
        assert_eq!(join(&k1, &k1, &free()).unwrap().edge_count(), if directed { 2 } else { 1 });
    }
}

#[test]
fn weights_and_colors() {
    let inf = f64::INFINITY;
    let g = Graph::from_edges(3, false, &[(0, 1), (1, 2)], Some(&[-0.0, inf]), Some(&[7, 8, u32::MAX]), &free()).unwrap();
    assert!(g.weights().unwrap()[0].is_sign_positive());
    let p = permute(&g, &[2, 0, 1], &free()).unwrap();
    assert_eq!((p.edges(), p.weights().unwrap(), p.colors().unwrap()), (&[(0, 2), (0, 1)][..], &[0.0, inf][..], &[8, u32::MAX, 7][..]));
    let s = induced_subgraph(&g, &[2, 1], &free()).unwrap();
    assert_eq!((s.graph.edges(), &s.edges[..], s.graph.weights().unwrap(), s.graph.colors().unwrap()), (&[(0, 1)][..], &[1][..], &[inf][..], &[u32::MAX, 8][..]));
    let c = complement(&g, &free()).unwrap();
    assert_eq!((c.edges(), c.weights(), c.colors()), (&[(0, 2)][..], None, g.colors()));
    let j = join(&g, &und(1, &[(0, 0)]), &free()).unwrap();
    assert_eq!(j.edges(), [(0, 1), (1, 2), (3, 3), (0, 3), (1, 3), (2, 3)]);
    assert_eq!((j.weights().unwrap(), j.colors().unwrap()), (&[0.0, inf, 1.0, 1.0, 1.0, 1.0][..], &[7, 8, u32::MAX, 0][..]));
    // unweighted is not "all weights 1"
    assert_ne!(und(2, &[(0, 1)]), Graph::from_edges(2, false, &[(0, 1)], Some(&[1.0]), None, &free()).unwrap());
    assert_ne!(und(3, &[(0, 1), (1, 2)]), und(3, &[(1, 2), (0, 1)]));
}

#[test]
fn line_graphs() {
    // loop 0, parallel 1 and 2, then 3: every pair but {0, 3} meets
    let l = line_graph(&und(3, &[(0, 0), (0, 1), (0, 1), (1, 2)]), &free()).unwrap();
    assert_eq!(l.edges(), [(0, 1), (0, 2), (1, 2), (1, 3), (2, 3)]);
    assert_eq!(line_graph(&und(1, &[(0, 0), (0, 0)]), &free()).unwrap().edges(), [(0, 1)]);
    let l = line_graph(&dir(3, &[(0, 0), (0, 1), (1, 2), (1, 0)]), &free()).unwrap();
    assert_eq!(l.edges(), [(0, 0), (0, 1), (1, 2), (1, 3), (3, 0), (3, 1)]);
}

#[test]
fn products() {
    let (p2, lp) = (und(2, &[(0, 1)]), und(1, &[(0, 0)]));
    let e = |g: &Graph, h: &Graph, k| product(g, h, k, &free()).unwrap().edges().to_vec();
    assert_eq!(e(&p2, &p2, Product::Cartesian), [(0, 2), (1, 3), (0, 1), (2, 3)]);
    assert_eq!(e(&p2, &p2, Product::Tensor), [(0, 3), (1, 2)]);
    assert_eq!(e(&p2, &p2, Product::Strong), [(0, 2), (1, 3), (0, 1), (2, 3), (0, 3), (1, 2)]);
    assert_eq!(e(&p2, &p2, Product::Lexicographic), [(0, 2), (0, 3), (1, 2), (1, 3), (0, 1), (2, 3)]);
    assert_eq!(e(&lp, &lp, Product::Cartesian), [(0, 0), (0, 0)]); // multiplicities add
    assert_eq!(e(&lp, &p2, Product::Tensor), [(0, 1)]); // the looped vertex is the unit
    assert_eq!(e(&lp, &p2, Product::Lexicographic), [(0, 0), (0, 1), (1, 1), (0, 1)]);
}

#[test]
fn adjacency() {
    let g = Graph::from_adjacency(false, &[vec![1, 0, 1], vec![2, 0, 0], vec![1]], &free()).unwrap();
    assert_eq!(g.edges(), [(0, 1), (0, 0), (0, 1), (1, 2)]);
    let g = Graph::from_adjacency(true, &[vec![1, 0, 1], vec![0]], &free()).unwrap();
    assert_eq!(g.edges(), [(0, 1), (0, 0), (0, 1), (1, 0)]);
    let bad = |l: &[Vec<u32>]| Graph::from_adjacency(false, l, &free()).unwrap_err();
    assert_eq!(bad(&[vec![1], vec![]]), Error::Asymmetric { u: 0, v: 1 });
    assert_eq!(bad(&[vec![], vec![0]]), Error::Asymmetric { u: 0, v: 1 });
    assert_eq!(bad(&[vec![1, 1], vec![0]]), Error::Asymmetric { u: 0, v: 1 });
    assert_eq!(bad(&[vec![0], vec![2]]), Error::Vertex { index: 1, vertex: 2, n: 2 });
}

#[test]
fn refused_input() {
    let c = free();
    let make = |n, d, e: &[(u32, u32)], w: Option<&[f64]>, k: Option<&[u32]>| Graph::from_edges(n, d, e, w, k, &c).unwrap_err();
    assert_eq!(make(2, true, &[(0, 1), (1, 2)], None, None), Error::Vertex { index: 1, vertex: 2, n: 2 });
    assert_eq!(make(0, false, &[(0, 0)], None, None), Error::Vertex { index: 0, vertex: 0, n: 0 });
    // n itself, as the first end, as the second and as both; and in a graph without vertices
    for d in [false, true] {
        for bad in [(2, 0), (0, 2), (2, 2)] {
            assert_eq!(make(2, d, &[(0, 1), bad], None, None), Error::Vertex { index: 1, vertex: 2, n: 2 }, "{bad:?}");
        }
        for (bad, vertex) in [((0, 1), 0), ((1, 0), 1)] {
            assert_eq!(make(0, d, &[bad], None, None), Error::Vertex { index: 0, vertex, n: 0 });
        }
        let g = Graph::from_edges(0, d, &[], None, None, &c).unwrap();
        assert!(g.edges().is_empty() && g.neighbors(0).is_empty());
    }
    assert_eq!(make(1, false, &[(0, 0)], Some(&[f64::NAN]), None), Error::NanWeight { edge: 0 });
    assert_eq!(make(1, false, &[(0, 0)], Some(&[]), None), Error::Length { what: "weights", expected: 1, got: 0 });
    assert_eq!(make(1, false, &[], None, Some(&[1, 2])), Error::Length { what: "colors", expected: 1, got: 2 });
    let g = und(2, &[(0, 1)]);
    assert_eq!(permute(&g, &[0], &c).unwrap_err(), Error::Length { what: "permutation", expected: 2, got: 1 });
    assert_eq!(permute(&g, &[1, 1], &c).unwrap_err(), Error::Duplicate { index: 1, vertex: 1 });
    assert_eq!(permute(&g, &[0, NONE], &c).unwrap_err(), Error::Vertex { index: 1, vertex: NONE, n: 2 });
    assert_eq!(induced_subgraph(&g, &[0, 1, 0], &c).unwrap_err(), Error::Duplicate { index: 2, vertex: 0 });
    assert_eq!(induced_subgraph(&g, &[2], &c).unwrap_err(), Error::Vertex { index: 0, vertex: 2, n: 2 });
    assert_eq!(join(&g, &dir(1, &[]), &c).unwrap_err(), Error::MixedDirection);
    assert_eq!(disjoint_union(&dir(1, &[]), &g, &c).unwrap_err(), Error::MixedDirection);
    assert_eq!(product(&g, &dir(0, &[]), Product::Strong, &c).unwrap_err(), Error::MixedDirection);
}

/// Sizes at the maximum and one past it. With a zero memory limit an
/// admissible size shows as `Limit`, without the work.
#[test]
fn size_limits() {
    let none = Ctx::new(0, &|| false);
    let make = |n| Graph::from_edges(n, false, &[], None, None, &none).unwrap_err();
    assert_eq!(make(MAX_VERTICES), Error::Limit { needed: 12 * u64::from(MAX_VERTICES) + 8, limit: 0 });
    assert_eq!(make(MAX_VERTICES + 1), Error::TooManyVertices { n: 1 << 31 });
    let limited = |r: Result<Graph, Error>| assert!(matches!(r, Err(Error::Limit { .. })), "{r:?}");
    // C(65536, 2) = 2147450880 <= 2^31 - 1 < C(65537, 2)
    limited(complement(&und(65536, &[]), &none));
    assert_eq!(complement(&und(65537, &[]), &none).unwrap_err(), Error::TooManyEdges { m: 2147516416 });
    limited(complement(&dir(46341, &[]), &none)); // 46341 * 46340
    assert_eq!(complement(&dir(46342, &[]), &none).unwrap_err(), Error::TooManyEdges { m: 46342 * 46341 });
    let (a, b) = (und(46340, &[]), und(46341, &[]));
    limited(join(&a, &b, &none));
    assert_eq!(join(&b, &b, &none).unwrap_err(), Error::TooManyEdges { m: 46341 * 46341 });
    // exactly 2^31 - 1 edges, and one more
    for directed in [false, true] {
        let (x, y) = if directed { (32_767, 32_769) } else { (46_340, 46_341) };
        let new = x as usize * y as usize * if directed { 2 } else { 1 };
        let missing = MAX_EDGES as usize - new;
        let with = |k: usize| Graph::from_edges(x, directed, &vec![(0, 1); k], None, None, &free()).unwrap();
        let other = Graph::from_edges(y, directed, &[], None, None, &free()).unwrap();
        limited(join(&with(missing), &other, &none));
        assert_eq!(join(&with(missing + 1), &other, &none).unwrap_err(), Error::TooManyEdges { m: 1 << 31 });
    }
    limited(product(&a, &b, Product::Tensor, &none));
    assert_eq!(product(&b, &b, Product::Tensor, &none).unwrap_err(), Error::TooManyVertices { n: 46341 * 46341 });
    // a star with k leaves has a line graph with C(k, 2) edges
    let star = |k: u32| und(k + 1, &(1..=k).map(|i| (0, i)).collect::<Vec<_>>());
    limited(line_graph(&star(65536), &none));
    assert_eq!(line_graph(&star(65537), &none).unwrap_err(), Error::TooManyEdges { m: 2147516416 });
}

#[test]
fn wire_bytes() {
    let g = Graph::from_edges(2, true, &[(1, 0)], Some(&[1.0]), Some(&[3, 256]), &free()).unwrap();
    let mut want = b"SBGR\x01\x00\x07\x00\x02\x00\x00\x00\x01\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00\x00".to_vec();
    want.extend(b"\x00\x00\x00\x00\x00\x00\xf0\x3f\x03\x00\x00\x00\x00\x01\x00\x00");
    let b = encode(&g, &free()).unwrap();
    assert_eq!(b, want);
    assert_eq!(encoded_len(&g), b.len() as u64);
    assert_eq!(decode(&b, &free()).unwrap(), g);

    let refuse = |at: usize, with: &[u8], offset: u64, fault| {
        let mut c = b.clone();
        c[at..at + with.len()].copy_from_slice(with);
        assert_eq!(decode(&c, &free()).unwrap_err(), Error::Wire { offset, fault }, "{at}");
    };
    refuse(3, b"Q", 0, WireFault::Magic);
    refuse(4, &[2], 4, WireFault::Version);
    refuse(4, &[0], 4, WireFault::Version);
    refuse(6, &[15], 6, WireFault::Flags);
    refuse(7, &[128], 6, WireFault::Flags);
    refuse(8, &[0, 0, 0, 128], 8, WireFault::VertexCount);
    refuse(12, &[0, 0, 0, 128], 12, WireFault::EdgeCount);
    refuse(12, &[255, 255, 255, 127], b.len() as u64, WireFault::Length);
    refuse(16, &[2], 16, WireFault::Endpoint);
    refuse(20, &[255; 4], 20, WireFault::Endpoint);
    refuse(6, &[6], 16, WireFault::Order);
    refuse(24, &f64::NAN.to_le_bytes(), 24, WireFault::Weight);
    refuse(24, &(-0.0f64).to_le_bytes(), 24, WireFault::Weight);
    for k in 0..b.len() {
        // the smaller of the actual and the expected length
        assert_eq!(decode(&b[..k], &free()).unwrap_err(), Error::Wire { offset: k as u64, fault: WireFault::Length });
    }
    let mut long = b.clone();
    long.push(0);
    assert_eq!(decode(&long, &free()).unwrap_err(), Error::Wire { offset: b.len() as u64, fault: WireFault::Length });

    // 16 bytes that ask for 2^31 - 1 vertices: only the memory limit helps
    let big = b"SBGR\x01\x00\x00\x00\xff\xff\xff\x7f\x00\x00\x00\x00";
    let needed = 12 * u64::from(MAX_VERTICES) + 8;
    assert_eq!(decode(big, &free()).unwrap_err(), Error::Limit { needed, limit: GIB });
}

#[test]
fn shared_between_threads() {
    fn ok<T: Send + Sync + Eq + std::fmt::Debug>() {}
    ok::<Graph>();
}
