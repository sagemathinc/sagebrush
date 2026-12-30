//! Random graphs against slow definitions on multiplicity matrices, and
//! memory limits and cancellation for every operation.
use graph_core::*;
use std::cell::Cell;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // splitmix64
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, k: u32) -> u32 {
        (self.next() % u64::from(k)) as u32
    }
}
fn free() -> Ctx<'static> {
    Ctx::new(1 << 30, &|| false)
}
fn random(r: &mut Rng, directed: bool, max_n: u32, max_m: u32) -> Graph {
    let n = r.below(max_n + 1);
    random_on(r, directed, n, max_m)
}
fn random_on(r: &mut Rng, directed: bool, n: u32, max_m: u32) -> Graph {
    let m = if n == 0 { 0 } else { r.below(max_m + 1) };
    let ends: Vec<_> = (0..m).map(|_| (r.below(n), r.below(n))).collect();
    let w: Vec<f64> = (0..m).map(|_| f64::from(r.below(9)) - 4.0).collect();
    let c: Vec<u32> = (0..n).map(|_| r.below(3)).collect();
    let (has_w, has_c) = (r.below(2) == 0, r.below(2) == 0);
    Graph::from_edges(n, directed, &ends, has_w.then_some(&w), has_c.then_some(&c), &free()).unwrap()
}
fn shuffled(r: &mut Rng, n: u32) -> Vec<u32> {
    let mut p: Vec<u32> = (0..n).collect();
    for i in (1..n).rev() {
        p.swap(i as usize, r.below(i + 1) as usize);
    }
    p
}

type Mat = Vec<Vec<u32>>;
/// Multiplicities, a loop once.
fn mat(g: &Graph) -> Mat {
    let mut a = vec![vec![0; g.vertex_count() as usize]; g.vertex_count() as usize];
    for &(u, v) in g.edges() {
        a[u as usize][v as usize] += 1;
        if !g.is_directed() && u != v {
            a[v as usize][u as usize] += 1;
        }
    }
    a
}
fn check_rows(g: &Graph) {
    let (n, a, dir) = (g.vertex_count(), mat(g), g.is_directed());
    let mut sum = 0u64;
    for v in 0..n {
        let mut out: Vec<(u32, u32)> = vec![];
        let mut into = vec![];
        for (e, &(x, y)) in (0..).zip(g.edges()) {
            if x == v { out.push((y, e)) } else if !dir && y == v { out.push((x, e)) }
            if y == v { into.push((x, e)) } else if !dir && x == v { into.push((y, e)) }
        }
        out.sort();
        into.sort();
        assert_eq!(out, g.neighbors(v).iter().copied().zip(g.neighbor_edges(v).iter().copied()).collect::<Vec<_>>());
        assert_eq!(into, g.in_neighbors(v).iter().copied().zip(g.in_neighbor_edges(v).iter().copied()).collect::<Vec<_>>());
        let ends = g.edges().iter().map(|&(x, y)| u32::from(x == v) + u32::from(y == v)).sum::<u32>();
        assert_eq!(g.degree(v), ends);
        assert_eq!(if dir { g.in_degree(v) + g.out_degree(v) } else { g.in_degree(v) }, ends);
        sum += u64::from(ends);
        for x in 0..n {
            assert_eq!(g.edges_between(v, x).len() as u32, a[v as usize][x as usize]);
            assert_eq!(g.has_edge(v, x), a[v as usize][x as usize] > 0);
        }
    }
    assert_eq!(sum, 2 * u64::from(g.edge_count()));
    let sorted = { let mut s = g.edges().to_vec(); s.sort(); s.dedup(); s };
    assert_eq!(g.loop_count() as usize, g.edges().iter().filter(|e| e.0 == e.1).count());
    assert_eq!(g.adjacent_pair_count() as usize, sorted.iter().filter(|e| e.0 != e.1).count());
    assert_eq!(g.parallel_count() as usize, g.edges().len() - sorted.len());
}
fn lexicographic(g: &Graph) {
    assert!(g.edges().windows(2).all(|w| w[0] < w[1]));
}

/// Every operation on g (and h) against the definitions.
fn check_all(r: &mut Rng, g: &Graph, h: &Graph) {
    let directed = g.is_directed();
    let (n, k) = (g.vertex_count(), h.vertex_count());
    let (a, b) = (mat(g), mat(h));
    check_rows(g);
    let same = decode(&encode(g, &free()).unwrap(), &free()).unwrap();
    assert_eq!(&same, g);

    let p = shuffled(r, n);
    let q = permute(g, &p, &free()).unwrap();
    check_rows(&q);
    for (e, &(u, v)) in (0..).zip(g.edges()) {
        assert!(q.edges_between(p[u as usize], p[v as usize]).contains(&e));
        assert_eq!(q.weight(e), g.weight(e));
    }
    assert!((0..n).all(|v| q.color(p[v as usize]) == g.color(v)));
    let mut inverse = vec![0; n as usize];
    p.iter().zip(0..).for_each(|(&x, v)| inverse[x as usize] = v);
    assert_eq!(permute(&q, &inverse, &free()).unwrap(), *g);

    let vs = &p[..r.below(n + 1) as usize];
    let s = induced_subgraph(g, vs, &free()).unwrap();
    check_rows(&s.graph);
    let want: Vec<u32> = (0..).zip(g.edges()).filter(|(_, (u, v))| vs.contains(u) && vs.contains(v)).map(|(e, _)| e).collect();
    assert_eq!(s.edges, want);
    for (x, &u) in (0u32..).zip(vs) {
        assert_eq!(s.graph.color(x), g.color(u));
        for (y, &v) in (0u32..).zip(vs) {
            let old: Vec<u32> = s.graph.edges_between(x, y).iter().map(|&e| s.edges[e as usize]).collect();
            assert_eq!(old, g.edges_between(u, v));
        }
    }
    assert!((0u32..).zip(&s.edges).all(|(e, &old)| s.graph.weight(e) == g.weight(old)));

    let c = complement(g, &free()).unwrap();
    check_rows(&c);
    lexicographic(&c);
    let ca = mat(&c);
    for u in 0..n as usize {
        for v in 0..n as usize {
            assert_eq!(ca[u][v], u32::from(u != v && a[u][v] == 0));
        }
    }

    let l = line_graph(g, &free()).unwrap();
    check_rows(&l);
    lexicographic(&l);
    let la = mat(&l);
    for (x, e) in g.edges().iter().enumerate() {
        for (y, f) in g.edges().iter().enumerate() {
            let meet = if directed { e.1 == f.0 } else { x != y && (e.0 == f.0 || e.0 == f.1 || e.1 == f.0 || e.1 == f.1) };
            assert_eq!(la[x][y], u32::from(meet));
        }
    }

    for joined in [false, true] {
        let j = if joined { join(g, h, &free()) } else { disjoint_union(g, h, &free()) }.unwrap();
        check_rows(&j);
        let ja = mat(&j);
        for x in 0..(n + k) as usize {
            for y in 0..(n + k) as usize {
                let (t, z) = (n as usize, (x < n as usize, y < n as usize));
                let want = match z {
                    (true, true) => a[x][y],
                    (false, false) => b[x - t][y - t],
                    _ => u32::from(joined),
                };
                assert_eq!(ja[x][y], want);
            }
        }
        for (e, &(u, v)) in (0..).zip(h.edges()) {
            assert_eq!(j.edge(e + g.edge_count()), Some((u + n, v + n)));
            assert_eq!(j.weight(e + g.edge_count()), h.weight(e));
        }
    }

    for kind in [Product::Cartesian, Product::Tensor, Product::Strong, Product::Lexicographic] {
        let t = product(g, h, kind, &free()).unwrap();
        check_rows(&t);
        assert_eq!(t.vertex_count(), n * k);
        if g.is_simple() && h.is_simple() {
            assert!(t.is_simple());
        }
        let ta = mat(&t);
        for (x, row) in ta.iter().enumerate() {
            for (y, &got) in row.iter().enumerate() {
                let k = k as usize;
                let (u, p, v, q) = (x / k, x % k, y / k, y % k);
                let (iu, ip) = (u32::from(u == v), u32::from(p == q));
                let want = match kind {
                    Product::Cartesian => a[u][v] * ip + iu * b[p][q],
                    Product::Tensor => a[u][v] * b[p][q],
                    Product::Strong => a[u][v] * ip + iu * b[p][q] + a[u][v] * b[p][q],
                    Product::Lexicographic => a[u][v] + iu * b[p][q],
                };
                assert_eq!(got, want);
            }
        }
    }

    // any order inside the lists gives the same multiplicities
    let lists: Vec<Vec<u32>> = (0..n).map(|v| {
        let row = g.neighbors(v);
        shuffled(r, row.len() as u32).into_iter().map(|i| row[i as usize]).collect()
    }).collect();
    assert_eq!(mat(&Graph::from_adjacency(directed, &lists, &free()).unwrap()), a);
}

#[test]
fn against_definitions() {
    let mut r = Rng(1);
    for i in 0..3000 {
        let directed = i % 2 == 1;
        let (g, h) = (random(&mut r, directed, 7, 14), random(&mut r, directed, 5, 8));
        check_all(&mut r, &g, &h);
    }
}

/// The same at 100 to 159 vertices, with the large graph on either side.
#[test]
fn larger_graphs_against_definitions() {
    larger_graphs(false);
}
#[test]
fn larger_directed_graphs_against_definitions() {
    larger_graphs(true);
}
fn larger_graphs(directed: bool) {
    let mut r = Rng(if directed { 7 } else { 6 });
    for _ in 0..3 {
        let n = 100 + r.below(60);
        let (g, h) = (random_on(&mut r, directed, n, 300), random_on(&mut r, directed, 3, 6));
        check_all(&mut r, &g, &h);
        check_all(&mut r, &h, &g);
    }
}

/// `check_rows` in linear memory and without n x n work.
fn check_rows_large(g: &Graph) {
    let (mut out, mut into) = (vec![], vec![]);
    for (e, &(u, v)) in (0u32..).zip(g.edges()) {
        out.push((u, v, e));
        into.push((v, u, e));
        if !g.is_directed() && u != v {
            out.push((v, u, e));
            into.push((u, v, e));
        }
    }
    out.sort();
    into.sort();
    let (mut got_out, mut got_into) = (vec![], vec![]);
    for v in 0..g.vertex_count() {
        got_out.extend(g.neighbors(v).iter().zip(g.neighbor_edges(v)).map(|(&x, &e)| (v, x, e)));
        got_into.extend(g.in_neighbors(v).iter().zip(g.in_neighbor_edges(v)).map(|(&x, &e)| (v, x, e)));
    }
    assert!(out == got_out && into == got_into);
}

/// Arrays of several blocks of 2^14 entries, all entries different: weights,
/// colours and rows after every operation that can be that large cheaply.
#[test]
fn arrays_longer_than_a_block() {
    long_arrays(false);
}
#[test]
fn directed_arrays_longer_than_a_block() {
    long_arrays(true);
}
fn long_arrays(directed: bool) {
    let mut r = Rng(8);
    let (n, m) = (40_000u32, 50_000u32);
    let up = |u: u32, v: u32| if directed || u <= v { (u, v) } else { (v, u) };
    let ends: Vec<_> = (0..m).map(|_| up(r.below(n), r.below(n))).collect();
    let w: Vec<f64> = (0..m).map(|e| f64::from(e) + 0.5).collect();
    let k: Vec<u32> = (0..n).map(|v| v.wrapping_mul(2654435761)).collect();
    let same = |g: &Graph, ends: &[(u32, u32)], w: Option<&[f64]>, k: Option<&[u32]>| {
        check_rows_large(g);
        assert!(g.edges() == ends && g.weights() == w && g.colors() == k);
    };
    let g = Graph::from_edges(n, directed, &ends, Some(&w), Some(&k), &free()).unwrap();
    same(&g, &ends, Some(&w), Some(&k));
    same(&decode(&encode(&g, &free()).unwrap(), &free()).unwrap(), &ends, Some(&w), Some(&k));

    let p = shuffled(&mut r, n);
    let mut moved = vec![0; n as usize];
    p.iter().zip(&k).for_each(|(&x, &c)| moved[x as usize] = c);
    let to = |x: u32| p[x as usize];
    let want: Vec<_> = ends.iter().map(|&(u, v)| up(to(u), to(v))).collect();
    same(&permute(&g, &p, &free()).unwrap(), &want, Some(&w), Some(&moved));

    let vs = &p[..36_000];
    let mut at = vec![NONE; n as usize];
    (0..).zip(vs).for_each(|(i, &v)| at[v as usize] = i);
    let kept: Vec<u32> = (0..m).filter(|&e| at[ends[e as usize].0 as usize] != NONE && at[ends[e as usize].1 as usize] != NONE).collect();
    assert!(kept.len() > 2 << 14);
    let want: Vec<_> = kept.iter().map(|&e| up(at[ends[e as usize].0 as usize], at[ends[e as usize].1 as usize])).collect();
    let s = induced_subgraph(&g, vs, &free()).unwrap();
    assert!(s.edges == kept);
    same(&s.graph, &want, Some(&kept.iter().map(|&e| w[e as usize]).collect::<Vec<_>>()), Some(&vs.iter().map(|&v| k[v as usize]).collect::<Vec<_>>()));

    // h has neither weights nor colours: 1 and 0 are filled in
    let h = Graph::from_edges(2, directed, &[(0, 1)], None, None, &free()).unwrap();
    let mut want = ends.clone();
    want.push((n, n + 1));
    let (mut ww, mut kk) = (w.clone(), k.clone());
    ww.push(1.0);
    kk.extend([0, 0]);
    same(&disjoint_union(&g, &h, &free()).unwrap(), &want, Some(&ww), Some(&kk));
    let new: Vec<_> = (0..n).flat_map(|u| [(u, n), (u, n + 1)]).collect();
    want.extend(&new);
    if directed {
        want.extend(new.iter().map(|&(u, v)| (v, u)));
    }
    ww.resize(want.len(), 1.0);
    same(&join(&g, &h, &free()).unwrap(), &want, Some(&ww), Some(&kk));

    // the edges of the line graph, vertex by vertex
    let mut want = vec![];
    for v in 0..n {
        for &a in g.in_neighbor_edges(v) {
            want.extend(g.neighbor_edges(v).iter().filter(|&&b| directed || a < b).map(|&b| (a, b)));
        }
    }
    want.sort();
    want.dedup();
    same(&line_graph(&g, &free()).unwrap(), &want, None, None);

    // the products with one edge, written out
    let at = |x: u32, y: u32| 2 * x + y;
    let ai = ends.iter().flat_map(|&(u, v)| [0, 1].map(|y| (at(u, y), at(v, y))));
    let ib = (0..n).map(|x| (at(x, 0), at(x, 1)));
    let ab = ends.iter().flat_map(|&(u, v)| [Some((at(u, 0), at(v, 1))), (!directed && u != v).then(|| up(at(u, 1), at(v, 0)))]).flatten();
    let aj = ends.iter().flat_map(|&(u, v)| [(0, 0), (0, 1), (1, 0), (1, 1)].into_iter().filter(move |&(y, z)| directed || u != v || y <= z).map(move |(y, z)| up(at(u, y), at(v, z))));
    let times = |kind| product(&g, &h, kind, &free()).unwrap();
    same(&times(Product::Cartesian), &ai.clone().chain(ib.clone()).collect::<Vec<_>>(), None, None);
    same(&times(Product::Tensor), &ab.clone().collect::<Vec<_>>(), None, None);
    same(&times(Product::Strong), &ai.chain(ib.clone()).chain(ab).collect::<Vec<_>>(), None, None);
    same(&times(Product::Lexicographic), &aj.chain(ib).collect::<Vec<_>>(), None, None);
}

#[test]
fn asymmetric_lists() {
    let mut r = Rng(2);
    let mut refused = 0;
    for _ in 0..3000 {
        let n = 1 + r.below(4);
        let lists: Vec<Vec<u32>> = (0..n).map(|_| (0..r.below(4)).map(|_| r.below(n)).collect()).collect();
        let count = |u: u32, v: u32| lists[u as usize].iter().filter(|&&x| x == v).count();
        let bad = (0..n).flat_map(|u| (0..n).map(move |v| (u, v))).find(|&(u, v)| count(u, v) != count(v, u));
        match Graph::from_adjacency(false, &lists, &free()) {
            Ok(_) => assert_eq!(bad, None),
            Err(Error::Asymmetric { u, v }) => { refused += 1; assert_eq!(bad, Some((u, v))) }
            Err(e) => panic!("{e}"),
        }
    }
    assert!(refused > 500 && refused < 3000);
}

/// Damaged encodings: refused, or the encoding of the graph they give.
#[test]
fn damaged_bytes() {
    let mut r = Rng(3);
    let ctx = Ctx::new(1 << 20, &|| false);
    let (mut ok, mut refused) = (0, 0);
    for i in 0..100_000 {
        let mut b = encode(&random(&mut r, i % 2 == 1, 5, 6), &ctx).unwrap();
        for _ in 0..1 + r.below(2) {
            let at = r.below(b.len() as u32) as usize;
            match r.below(6) {
                0 => b.truncate(at),
                1 => b.insert(at, r.next() as u8),
                2 => b[at] = r.next() as u8,
                _ => b[at] ^= 1 << r.below(8),
            }
            if b.is_empty() { break }
        }
        match decode(&b, &ctx) {
            Ok(g) => { ok += 1; assert_eq!(encode(&g, &ctx).unwrap(), b) }
            Err(Error::Wire { .. } | Error::Limit { .. }) => refused += 1,
            Err(e) => panic!("{e}"),
        }
    }
    assert!(ok > 1000 && refused > 1000, "{ok} {refused}");
}

type Call = (&'static str, Box<dyn Fn(&Ctx) -> Result<(), Error>>);
fn calls(directed: bool, n: u32, m: u32) -> Vec<Call> {
    let make = move |seed| {
        let mut r = Rng(seed);
        let ends: Vec<_> = (0..m).map(|_| (r.below(n), r.below(n))).collect();
        Graph::from_edges(n, directed, &ends, Some(&vec![2.0; m as usize]), Some(&vec![1; n as usize]), &free()).unwrap()
    };
    let small = move || Graph::from_edges(3, directed, &[(0, 1), (2, 2)], None, None, &free()).unwrap();
    let (g, bytes) = (make(5), encode(&make(5), &free()).unwrap());
    let lists: Vec<Vec<u32>> = (0..n).map(|v| g.neighbors(v).to_vec()).collect();
    let mut all: Vec<Call> = vec![
        ("from_edges", Box::new(move |c| Graph::from_edges(n, directed, g.edges(), g.weights(), g.colors(), c).map(drop))),
        ("from_adjacency", Box::new(move |c| Graph::from_adjacency(directed, &lists, c).map(drop))),
        ("decode", Box::new(move |c| decode(&bytes, c).map(drop))),
    ];
    let g = make(5);
    all.push(("encode", Box::new(move |c| encode(&g, c).map(drop))));
    let g = make(5);
    all.push(("permute", Box::new(move |c| permute(&g, &(0..n).rev().collect::<Vec<_>>(), c).map(drop))));
    let g = make(5);
    all.push(("induced_subgraph", Box::new(move |c| induced_subgraph(&g, &(0..n / 2).collect::<Vec<_>>(), c).map(drop))));
    let g = make(5);
    all.push(("complement", Box::new(move |c| complement(&g, c).map(drop))));
    let g = make(5);
    all.push(("line_graph", Box::new(move |c| line_graph(&g, c).map(drop))));
    let (g, h) = (make(5), small());
    all.push(("disjoint_union", Box::new(move |c| disjoint_union(&g, &h, c).map(drop))));
    let (g, h) = (make(5), small());
    all.push(("join", Box::new(move |c| join(&g, &h, c).map(drop))));
    for (name, kind) in [("cartesian", Product::Cartesian), ("tensor", Product::Tensor), ("strong", Product::Strong), ("lexicographic", Product::Lexicographic)] {
        let (g, h) = (make(5), small());
        all.push((name, Box::new(move |c| product(&g, &h, kind, c).map(drop))));
    }
    all
}

#[test]
fn cancelled_at_every_point() {
    for directed in [false, true] {
        for (name, call) in calls(directed, 300, 6000) {
            let asked = Cell::new(0u32);
            let count = || { asked.set(asked.get() + 1); false };
            call(&Ctx::new(1 << 30, &count)).unwrap();
            let total = asked.get();
            assert!(total >= 2 || name == "encode", "{name}: asked {total} times");
            for k in 1..=total {
                asked.set(0);
                let stop = || { asked.set(asked.get() + 1); asked.get() == k };
                assert_eq!(call(&Ctx::new(1 << 30, &stop)), Err(Error::Cancelled), "{name} {k}/{total}");
                assert_eq!(asked.get(), k, "{name}: asked again after stop");
            }
        }
    }
}

/// Filling and copying arrays counts as steps too: n vertices without edges
/// take 4 fills or copies and 4 other passes of n steps each, and a second
/// set of rows if directed takes as many again.
#[test]
fn fills_ask_the_cancel_check() {
    for (directed, passes) in [(false, 8), (true, 15)] {
        let n = 1 << 21;
        let asked = Cell::new(0u32);
        let count = || { asked.set(asked.get() + 1); false };
        Graph::from_edges(n, directed, &[], None, None, &Ctx::new(1 << 30, &count)).unwrap();
        assert!(asked.get() >= passes * (n >> 14), "{directed}: {}", asked.get());
    }
}

/// Raising the limit to what is asked for succeeds after at most two raises,
/// and one byte less than the last demand is refused.
#[test]
fn memory_limit_is_exact() {
    for directed in [false, true] {
        for (name, call) in calls(directed, 40, 100) {
            let (mut limit, mut raises) = (0, 0);
            while let Err(e) = call(&Ctx::new(limit, &|| false)) {
                let Error::Limit { needed, limit: l } = e else { panic!("{name}: {e}") };
                assert!(l == limit && needed > limit);
                limit = needed;
                raises += 1;
            }
            assert!(raises == if name == "induced_subgraph" { 2 } else { 1 }, "{name}: {raises}");
            assert_eq!(call(&Ctx::new(limit - 1, &|| false)), Err(Error::Limit { needed: limit, limit: limit - 1 }), "{name}");
            if name == "from_edges" || name == "decode" {
                assert_eq!(limit, build_bytes(directed, 40, 100, true, true));
            }
        }
    }
}

/// The first demand of every operation is the formula of SPEC.md section 5
/// with the true size of the result, loops and parallel edges included.
#[test]
fn declared_memory_matches_the_result() {
    let mut r = Rng(4);
    let demand = |f: &dyn Fn(&Ctx) -> Result<Graph, Error>| match f(&Ctx::new(0, &|| false)) {
        Err(Error::Limit { needed, .. }) => needed,
        other => panic!("{other:?}"),
    };
    for i in 0..500 {
        let directed = i % 2 == 1;
        let n = if i < 20 { 100 + r.below(200) } else { r.below(7) };
        let (g, h) = (random_on(&mut r, directed, n, if i < 20 { 600 } else { 14 }), random(&mut r, directed, 4, 8));
        let entries: usize = (0..n).map(|v| g.neighbors(v).len()).sum();
        let p = shuffled(&mut r, n);
        let line_extra = 8 * u64::from(n) + 4 + 4 * entries as u64;
        let check = |extra: u64, f: &dyn Fn(&Ctx) -> Result<Graph, Error>| {
            let x = f(&free()).unwrap();
            let build = build_bytes(directed, x.vertex_count(), x.edge_count(), x.weights().is_some(), x.colors().is_some());
            assert_eq!(demand(f), build + extra);
        };
        check(line_extra, &|c| line_graph(&g, c));
        check(u64::from(n), &|c| permute(&g, &p, c));
        check(0, &|c| complement(&g, c));
        check(0, &|c| disjoint_union(&g, &h, c));
        check(0, &|c| join(&g, &h, c));
        for kind in [Product::Cartesian, Product::Tensor, Product::Strong, Product::Lexicographic] {
            check(0, &|c| product(&g, &h, kind, c));
        }
    }
}
