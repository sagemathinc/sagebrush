//! Fixed values for every public function and every field of its result.
//! tests/fixed.txt is written by check/fixed.py, an independent calculation
//! from the definitions in SPEC.md that is compared there with networkx.
//! All values are integers or binary fractions, so all are exact.
use graph_core::*;
use std::collections::BTreeMap;
use std::fmt::Debug;

fn free() -> Ctx<'static> {
    Ctx::new(1 << 30, &|| false)
}

/// What the calls give, by the names of tests/fixed.txt.
struct Got(BTreeMap<String, String>);
impl Got {
    fn put(&mut self, key: &str, value: impl Debug) {
        assert!(self.0.insert(key.to_string(), format!("{value:?}")).is_none(), "{key} twice");
    }
    fn show(&mut self, key: &str, g: &Graph) {
        let vs = 0..g.vertex_count();
        let each = |f: &dyn Fn(u32) -> Vec<u32>| vs.clone().map(f).collect::<Vec<_>>();
        self.put(&format!("{key}.size"), (g.vertex_count(), g.edge_count(), u8::from(g.is_directed())));
        self.put(&format!("{key}.edges"), g.edges());
        self.some(&format!("{key}.weights"), g.weights());
        self.some(&format!("{key}.colors"), g.colors());
        self.put(&format!("{key}.neighbors"), each(&|v| g.neighbors(v).to_vec()));
        self.put(&format!("{key}.neighbor_edges"), each(&|v| g.neighbor_edges(v).to_vec()));
        self.put(&format!("{key}.in_neighbors"), each(&|v| g.in_neighbors(v).to_vec()));
        self.put(&format!("{key}.in_neighbor_edges"), each(&|v| g.in_neighbor_edges(v).to_vec()));
        self.put(&format!("{key}.degrees"), vs.clone().map(|v| (g.degree(v), g.in_degree(v), g.out_degree(v))).collect::<Vec<_>>());
        self.put(&format!("{key}.counts"), (g.loop_count(), g.adjacent_pair_count(), g.parallel_count(), u8::from(g.is_simple())));
    }
    fn some<T: Debug>(&mut self, key: &str, x: Option<&[T]>) {
        match x {
            None => self.put(key, None::<u8>),
            Some(x) => self.put(key, x),
        }
    }
    /// The graph and the memory its call asks for.
    fn call(&mut self, key: &str, f: &dyn Fn(&Ctx) -> Result<Graph, Error>) -> Graph {
        let g = f(&free()).unwrap();
        self.show(key, &g);
        self.put(&format!("{key}.need"), needed(0, f));
        g
    }
}
fn needed<T>(limit: u64, f: &dyn Fn(&Ctx) -> Result<T, Error>) -> u64 {
    match f(&Ctx::new(limit, &|| false)) {
        Err(Error::Limit { needed, limit: l }) if l == limit => needed,
        Err(e) => panic!("{e}"),
        Ok(_) => panic!("no need"),
    }
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn compare(got: Got, group: &[&str]) {
    let want: BTreeMap<&str, &str> = include_str!("fixed.txt")
        .lines()
        .filter_map(|l| l.split_once(": "))
        .filter(|(k, _)| group.iter().any(|g| k.starts_with(g)))
        .collect();
    assert!(want.len() > 7);
    for (k, v) in &got.0 {
        assert_eq!(Some(v.trim_matches('"')), want.get(&k[..]).copied(), "{k}");
    }
    assert_eq!(got.0.len(), want.len());
}

#[test]
fn every_field_of_every_result() {
    let mut t = Got(BTreeMap::new());
    for (directed, name) in [(false, "undirected"), (true, "directed")] {
        let key = |s: &str| format!("{name}.{s}");
        let ends = [(2, 1), (0, 1), (1, 1), (3, 0), (0, 1), (1, 1), (1, 2)];
        let (w, k) = ([2.5, -1.0, -0.0, 4.0, 0.25, 8.0, -3.5], [7, 0, u32::MAX, 9, 7]);
        let g = t.call(&key("g"), &|c| Graph::from_edges(5, directed, &ends, Some(&w), Some(&k), c));
        let h = t.call(&key("h"), &|c| Graph::from_edges(3, directed, &[(1, 0), (2, 2), (1, 2), (0, 1)], None, None, c));
        for (s, x) in [("g", &g), ("h", &h)] {
            let n = x.vertex_count();
            let table = |f: &dyn Fn(u32, u32) -> Vec<u32>| (0..n).map(|u| (0..n).map(|v| f(u, v)).collect::<Vec<_>>()).collect::<Vec<_>>();
            t.put(&key(&format!("{s}.edges_between")), table(&|u, v| x.edges_between(u, v).to_vec()));
            t.put(&key(&format!("{s}.has_edge")), (0..n).map(|u| (0..n).map(|v| u8::from(x.has_edge(u, v))).collect::<Vec<_>>()).collect::<Vec<_>>());
            t.put(&key(&format!("{s}.weight")), (0..x.edge_count()).filter_map(|e| x.weight(e)).collect::<Vec<_>>());
            t.put(&key(&format!("{s}.color")), (0..n).filter_map(|v| x.color(v)).collect::<Vec<_>>());
            assert_eq!((0..x.edge_count()).filter_map(|e| x.edge(e)).collect::<Vec<_>>(), x.edges());
            let b = encode(x, &free()).unwrap();
            assert_eq!((encoded_len(x), needed(0, &|c| encode(x, c))), (b.len() as u64, b.len() as u64));
            assert_eq!(&decode(&b, &free()).unwrap(), x);
            t.put(&key(&format!("{s}.bytes")), hex(&b));
        }
        let lists: Vec<Vec<u32>> = if directed { vec![vec![1, 3, 1], vec![1, 0], vec![], vec![0]] } else { vec![vec![1, 3, 1], vec![2, 1, 0, 0], vec![1], vec![0]] };
        t.call(&key("adjacency"), &|c| Graph::from_adjacency(directed, &lists, c));
        t.call(&key("only_loops"), &|c| Graph::from_adjacency(directed, &[vec![0; 5]], c));
        t.call(&key("permute"), &|c| permute(&g, &[3, 0, 4, 2, 1], c));
        let s = induced_subgraph(&g, &[2, 1, 3], &free()).unwrap();
        t.show(&key("induced_subgraph"), &s.graph);
        t.put(&key("induced_subgraph.old_edges"), &s.edges);
        let first = needed(0, &|c| induced_subgraph(&g, &[2, 1, 3], c));
        t.put(&key("induced_subgraph.need"), (first, needed(first, &|c| induced_subgraph(&g, &[2, 1, 3], c))));
        t.call(&key("complement"), &|c| complement(&g, c));
        t.call(&key("line_graph"), &|c| line_graph(&g, c));
        for (s, a, b) in [("gh", &g, &h), ("hg", &h, &g)] {
            t.call(&key(&format!("disjoint_union.{s}")), &|c| disjoint_union(a, b, c));
            t.call(&key(&format!("join.{s}")), &|c| join(a, b, c));
        }
        let a = Graph::from_edges(2, directed, &[(0, 0), (1, 0), (0, 1), (1, 1), (0, 0)], None, None, &free()).unwrap();
        for (s, kind) in [("cartesian", Product::Cartesian), ("tensor", Product::Tensor), ("strong", Product::Strong), ("lexicographic", Product::Lexicographic)] {
            t.call(&key(s), &|c| product(&a, &h, kind, c));
        }
    }
    compare(t, &["undirected.", "directed."]);
}

/// Well-known identities: the Petersen graph is the complement of the line
/// graph of K5, L(K4) is the octahedron, K2 x K2 x K2 the cube, and so on.
/// networkx finds each isomorphic to its own copy of the graph.
#[test]
fn named_graphs() {
    let mut t = Got(BTreeMap::new());
    let c = free();
    let empty = |n| Graph::from_edges(n, false, &[], None, None, &c).unwrap();
    let complete = |n| complement(&empty(n), &c).unwrap();
    let times = |g: &Graph, h: &Graph, kind| product(g, h, kind, &c).unwrap();
    let c5 = Graph::from_edges(5, false, &[(0, 1), (1, 2), (2, 3), (3, 4), (4, 0)], None, None, &c).unwrap();
    let k2 = complete(2);
    for (name, g) in [
        ("petersen", complement(&line_graph(&complete(5), &c).unwrap(), &c).unwrap()),
        ("octahedron", line_graph(&complete(4), &c).unwrap()),
        ("cube", times(&times(&k2, &k2, Product::Cartesian), &k2, Product::Cartesian)),
        ("wheel", join(&complete(1), &c5, &c).unwrap()),
        ("bipartite", join(&empty(3), &empty(3), &c).unwrap()),
        ("hexagon", times(&k2, &complete(3), Product::Tensor)),
        ("complete_six", times(&k2, &complete(3), Product::Strong)),
        ("cocktail", times(&complete(3), &empty(2), Product::Lexicographic)),
    ] {
        t.put(&format!("named.{name}"), (g.vertex_count(), g.edge_count(), g.edges()));
    }
    compare(t, &["named."]);
}

#[test]
fn need_of_a_build() {
    let mut t = Got(BTreeMap::new());
    for x in 0..8 {
        let [d, w, c] = [x & 4, x & 2, x & 1].map(|b| b != 0);
        let sizes = [(0, 0), (1, 0), (1000, 1), (7, 1000), (MAX_VERTICES, MAX_EDGES)];
        t.put(&format!("build_bytes.{}{}{}", u8::from(d), u8::from(w), u8::from(c)), sizes.map(|(n, m)| build_bytes(d, n, m, w, c)));
    }
    compare(t, &["build_bytes."]);
}

/// The constants and texts a caller can see, as SPEC.md gives them.
#[test]
fn constants_and_texts() {
    assert_eq!((MAX_VERTICES, MAX_EDGES, NONE, WIRE_VERSION), (2_147_483_647, 2_147_483_647, 4_294_967_295, 1));
    let g = |d| Graph::from_edges(3, d, &[(0, 1), (1, 2)], None, None, &free()).unwrap();
    assert_eq!(format!("{:?} {:?}", g(false), g(true)), "Graph(undirected, n = 3, m = 2) Graph(directed, n = 3, m = 2)");
    for (e, text) in [
        (Error::TooManyVertices { n: 1 << 31 }, "too many vertices: 2147483648"),
        (Error::TooManyEdges { m: 1 << 66 }, "too many edges: 73786976294838206464"),
        (Error::Length { what: "weights", expected: 3, got: 2 }, "weights: expected 3 entries, got 2"),
        (Error::Vertex { index: 4, vertex: 9, n: 5 }, "entry 4: vertex 9 is not in 0..5"),
        (Error::Duplicate { index: 6, vertex: 1 }, "entry 6: vertex 1 is repeated"),
        (Error::NanWeight { edge: 8 }, "the weight of edge 8 is NaN"),
        (Error::Asymmetric { u: 2, v: 7 }, "adjacency lists are not symmetric at 2, 7"),
        (Error::MixedDirection, "one graph is directed and the other is not"),
        (Error::Limit { needed: 11, limit: 10 }, "asks for 11 bytes, the limit is 10"),
        (Error::Alloc, "out of memory"),
        (Error::Cancelled, "cancelled"),
        (Error::Wire { offset: 6, fault: WireFault::Flags }, "bad graph encoding at byte 6: Flags"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

/// Errors beyond the first entry: the index or offset is that of the entry.
#[test]
fn errors_name_the_right_entry() {
    let c = free();
    let ends = [(0, 1), (1, 2), (0, 2)];
    let bad = |e: &[(u32, u32)], w: &[f64]| Graph::from_edges(3, false, e, Some(w), None, &c).unwrap_err();
    assert_eq!(bad(&ends, &[1.0, 2.0, f64::NAN]), Error::NanWeight { edge: 2 });
    assert_eq!(bad(&[(0, 1), (0, 1), (7, 8)], &[1.0; 3]), Error::Vertex { index: 2, vertex: 7, n: 3 });
    assert_eq!(bad(&[(0, 1), (0, 1), (2, 8)], &[1.0; 3]), Error::Vertex { index: 2, vertex: 8, n: 3 });
    // edges at 16, 24, 32 and weights at 40, 48, 56
    let g = Graph::from_edges(3, false, &ends, Some(&[1.0, 2.0, 3.0]), None, &c).unwrap();
    for (at, with, offset, fault) in [
        (32, 9u64, 32, WireFault::Endpoint),
        (32, 9 << 32, 36, WireFault::Endpoint),
        (32, 2, 32, WireFault::Order),
        (56, f64::NAN.to_bits(), 56, WireFault::Weight),
        (48, 1 << 63, 48, WireFault::Weight),
    ] {
        let mut b = encode(&g, &c).unwrap();
        b[at..at + 8].copy_from_slice(&with.to_le_bytes());
        assert_eq!(decode(&b, &c).unwrap_err(), Error::Wire { offset, fault });
    }
}
