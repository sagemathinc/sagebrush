// Write tables/structures-<n>.txt: for each maximal subgroup (number mi from 0) of each nTk,
// the set S_0 whose orbit under the subgroup is the smallest orbit of sets that nTk does not
// preserve (sagebrush_galois::find_structure_seed), for the factorization certificates.
//   cargo run --release --example write_structures -- 13 17 19 23
fn main() {
    for n in std::env::args().skip(1).map(|s| s.parse::<usize>().unwrap()) {
        let groups = sagebrush_galois::tables::transitive_groups(n);
        let mut out = format!(
            "# Orbit structures for the certificates of Galois groups of degree {} (engine/galois/src/prove.rs),\n\
             # found by examples/write_structures.rs.  Per line, k:mi ; S_0 (points 1..n): the orbit of the\n\
             # set S_0 under the maximal subgroup number mi (from 0, engine/group/tables/maximal-{}.txt) of nTk\n\
             # is the smallest orbit of sets of at most n/2 points that nTk does not preserve.\n",
            n, n
        );
        for (k, g) in groups.iter().enumerate() {
            for mi in 0..g.maximal.len() {
                if let Some(s) = sagebrush_galois::find_structure_seed(n, k + 1, mi) {
                    out += &format!("{}:{} ; {}\n", k + 1, mi, s.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(" "));
                }
            }
        }
        std::fs::write(format!("tables/structures-{}.txt", n), out).unwrap();
    }
}
