//! Unit tests of the step counter and of the two loops that work in blocks.
//! `Work::steps` reports every step here in test builds.
use crate::ctx::{copied, fill_up, filled, room};
use crate::*;
use std::cell::Cell;

/// SPEC.md section 5.
const MAX_GAP: u64 = (1 << 15) - 1;
const BLOCK: usize = 1 << 14;

thread_local! {
    static SINCE: Cell<u64> = const { Cell::new(0) };
    static LONGEST: Cell<u64> = const { Cell::new(0) };
    static STEPS: Cell<u64> = const { Cell::new(0) };
}

pub(crate) fn count(k: u32) {
    SINCE.set(SINCE.get() + u64::from(k));
    STEPS.set(STEPS.get() + u64::from(k));
    LONGEST.set(LONGEST.get().max(SINCE.get()));
}

/// (steps in all, the most steps without a question) of one call. The steps
/// after the last question count too.
fn gaps(call: impl FnOnce(&Ctx)) -> (u64, u64) {
    SINCE.set(0);
    LONGEST.set(0);
    STEPS.set(0);
    let asked = || {
        SINCE.set(0);
        false
    };
    call(&Ctx::new(1 << 31, &asked));
    (STEPS.get(), LONGEST.get())
}

#[test]
fn the_bound_is_reached_and_not_passed() {
    let (_, longest) = gaps(|c| {
        let mut w = c.work().unwrap();
        filled(BLOCK, 0u8, &mut w).unwrap();
        for _ in 0..3 * BLOCK {
            w.tick().unwrap();
        }
    });
    assert_eq!(longest, MAX_GAP);
    // blocks of every kind of length in every kind of order
    let mut z = 1u64;
    let (_, longest) = gaps(|c| {
        let mut w = c.work().unwrap();
        for _ in 0..20_000 {
            z = z.wrapping_mul(0x5851f42d4c957f2d).wrapping_add(0x14057b7ef767814f);
            let k = (z >> 40) as usize % (BLOCK + 1);
            let k = match z >> 62 { 0 => 1, 1 => k % 100, 2 => BLOCK - k % 3, _ => k };
            filled(k, 0u8, &mut w).unwrap();
        }
    });
    assert!(longest <= MAX_GAP);
}

#[test]
fn every_call_keeps_the_bound() {
    every_call(false);
}
#[test]
fn every_directed_call_keeps_the_bound() {
    every_call(true);
}
fn every_call(directed: bool) {
    let free = Ctx::new(1 << 31, &|| false);
    let mut worst = 0;
    for n in [16_383u32, 16_384, 16_385, 40_000] {
        // a cycle with two chords, a loop and a double edge
        let mut ends: Vec<(u32, u32)> = (0..n).map(|i| (i, (i + 1) % n)).collect();
        ends.extend([(0, 0), (0, 1), (5, 900), (900, 7)]);
        let m = ends.len();
        let (w, k) = (vec![2.5; m], vec![3; n as usize]);
        let g = Graph::from_edges(n, directed, &ends, Some(&w), Some(&k), &free).unwrap();
        let h = Graph::from_edges(2, directed, &[(0, 1)], None, None, &free).unwrap();
        let few = Graph::from_edges(300, directed, &ends[..299], None, Some(&k[..300]), &free).unwrap();
        let lists: Vec<Vec<u32>> = (0..n).map(|v| g.neighbors(v).to_vec()).collect();
        let bytes = encode(&g, &free).unwrap();
        let order: Vec<u32> = (0..n).rev().collect();
        let mut check = |name: &str, least: u64, call: &dyn Fn(&Ctx)| {
            let (steps, longest) = gaps(call);
            assert!(longest <= MAX_GAP, "{name}, n = {n}: {longest}");
            assert!(steps >= least, "{name}, n = {n}: only {steps} steps");
            worst = worst.max(longest);
        };
        let (n64, m64) = (u64::from(n), m as u64);
        check("from_edges, no edges", 8 * n64, &|c| drop(Graph::from_edges(n, directed, &[], None, None, c).unwrap()));
        check("from_edges", 8 * n64 + 5 * m64, &|c| drop(Graph::from_edges(n, directed, &ends, Some(&w), Some(&k), c).unwrap()));
        check("from_adjacency", 8 * n64 + 5 * m64, &|c| drop(Graph::from_adjacency(directed, &lists, c).unwrap()));
        check("decode", 8 * n64 + 5 * m64, &|c| drop(decode(&bytes, c).unwrap()));
        check("encode", n64 + 2 * m64, &|c| drop(encode(&g, c).unwrap()));
        check("permute", 8 * n64 + 5 * m64, &|c| drop(permute(&g, &order, c).unwrap()));
        check("induced_subgraph", 9 * n64 + 5 * m64, &|c| drop(induced_subgraph(&g, &order, c).unwrap()));
        check("line_graph", 8 * m64, &|c| drop(line_graph(&g, c).unwrap()));
        check("disjoint_union", 8 * n64, &|c| drop(disjoint_union(&g, &h, c).unwrap()));
        check("join", 8 * n64, &|c| drop(join(&g, &h, c).unwrap()));
        check("join, other side", 8 * n64, &|c| drop(join(&h, &g, c).unwrap()));
        check("complement", 300 * 300 / 2, &|c| drop(complement(&few, c).unwrap()));
        for kind in [Product::Cartesian, Product::Tensor, Product::Strong, Product::Lexicographic] {
            check("product", 16 * n64, &|c| drop(product(&g, &h, kind, c).unwrap()));
            if kind != Product::Lexicographic { // that one has n * n edges
                check("product, other side", 16 * n64, &|c| drop(product(&h, &g, kind, c).unwrap()));
            }
        }
    }
    // the calls do come near the bound, so a smaller one would be false
    assert!(worst > 32_000, "{worst}");
}

/// Lengths around one and several blocks; every entry is looked at.
#[test]
fn blocks_have_the_right_content() {
    let free = Ctx::new(1 << 31, &|| false);
    let mut w = free.work().unwrap();
    for len in [0, 1, BLOCK - 1, BLOCK, BLOCK + 1, 2 * BLOCK, 3 * BLOCK + 77] {
        let a: Vec<u32> = (0..len as u32).map(|i| i.wrapping_mul(2654435761)).collect();
        assert_eq!(copied(&a, &mut w).unwrap(), a);
        assert_eq!(filled(len, 7.5, &mut w).unwrap(), vec![7.5; len]);
        let mut v = a.clone();
        v.reserve_exact(2 * BLOCK + 5);
        fill_up(&mut v, len + 2 * BLOCK + 5, 9, &mut w).unwrap();
        assert_eq!(v[..len], a);
        assert_eq!(v[len..], vec![9; 2 * BLOCK + 5]);
    }
}

/// A length no allocator can serve comes back as a value.
#[test]
fn a_refused_allocation_is_an_error() {
    assert_eq!(room::<u64>(usize::MAX).unwrap_err(), Error::Alloc);
}
