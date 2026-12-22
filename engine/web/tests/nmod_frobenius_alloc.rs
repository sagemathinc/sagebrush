//! nmod_frobenius's memory, measured by a counting allocator: the work
//! space of nmod_mat's invariant factors within its closed form
//! (invariant_factors_words) on every shape and prime family, the op's
//! growth within serde's copy of the matrix text and its reservation
//! (frobenius_reservation); the ledger's boundary at exactly that
//! reservation, a refusal allocating nothing of the matrix's size; and a
//! Stop at checks throughout the run leaving nothing live.  The counters
//! are per thread.

use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_mat::{invariant_factors_words, Mat};
use sagebrush_interrupt::hooks;
use sagebrush_web::nmod_ops::*;
use serde_json::Value;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Counting;

thread_local! {
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
}

fn count(grow: isize, transient: isize) {
    let _ = LIVE.try_with(|live| {
        let now = live.get();
        if grow > 0 || transient > 0 {
            let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now + grow.max(0) + transient)));
        }
        live.set(now + grow);
    });
}

fn live() -> isize {
    LIVE.with(Cell::get)
}

// SAFETY: every method forwards to `System` with the caller's own
// arguments; the counting only updates this thread's cells.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            count(l.size() as isize, 0);
        }
        p
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l);
        count(-(l.size() as isize), 0);
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, new: usize) -> *mut u8 {
        let q = System.realloc(p, l, new);
        if !q.is_null() {
            let (old, new) = (l.size() as isize, new as isize);
            count(new - old, old.min(new));
        }
        q
    }
}

#[global_allocator]
static A: Counting = Counting;

/// The peak growth of live memory while f runs, and its value.
fn peak_of<T>(f: impl FnOnce() -> T) -> (usize, T) {
    let base = live();
    PEAK.with(|p| p.set(base));
    let r = f();
    ((PEAK.with(Cell::get) - base) as usize, r)
}

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

/// Shapes: random, zero, scalar, a nilpotent Jordan block, diag(B, B, 1, ..)
/// (many factors of unequal degrees), a permutation.
fn shape(kind: usize, n: usize, m: Modulus, s: &mut u64) -> Mat {
    let mut a = Mat::zero(n, n, m);
    match kind {
        0 => a.d.iter_mut().for_each(|x| *x = m.reduce(rng(s))),
        1 => {}
        2 => (0..n).for_each(|i| a.set(i, i, 1)),
        3 => (1..n).for_each(|i| a.set(i - 1, i, 1)),
        4 => {
            let h = n / 3;
            for i in 0..h {
                for j in 0..h {
                    let x = m.reduce(rng(s));
                    a.set(i, j, x);
                    a.set(h + i, h + j, x);
                }
            }
            (2 * h..n).for_each(|i| a.set(i, i, 1));
        }
        _ => (0..n).for_each(|i| a.set(i, (i * 7 + 3) % n, 1)),
    }
    a
}

fn text(a: &Mat) -> String {
    (0..a.rows).map(|i| a.row(i).iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")).collect::<Vec<_>>().join(";")
}

static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn work_space_within_its_closed_form() {
    let _g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 0x2545_f491_4f6c_dd1du64;
    let mut tightest = 0.0f64;
    for &p in &[2u64, 3, 65537, 2305843009213693951] {
        let m = Modulus::new(p);
        for &n in &[1usize, 2, 7, 64, 150] {
            for kind in 0..6 {
                let a = shape(kind, n, m, &mut s);
                let (g, f) = peak_of(|| a.invariant_factors());
                let f = f.unwrap();
                let bound = 8 * invariant_factors_words(n).unwrap();
                assert!(g <= bound, "p {p} n {n} kind {kind}: {g} > {bound}");
                // (the basis alone is n^2 words: the bound isn't loose by
                // more than its other terms)
                if n >= 64 {
                    assert!(g >= 8 * n * n, "p {p} n {n} kind {kind}: {g}");
                    tightest = tightest.max(g as f64 / bound as f64);
                }
                drop(f);
            }
        }
    }
    eprintln!("largest measured / bound: {tightest:.3}");
}

#[test]
fn the_op_within_its_reservation_and_the_ledger_boundary() {
    let _g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 77u64;
    let m = Modulus::new(65537);
    for &n in &[3usize, 40, 120] {
        for kind in [0usize, 2, 4] {
            let a = shape(kind, n, m, &mut s);
            let t = text(&a);
            let req = format!(r#"{{"fn":"nmod_frobenius","m":"{}","p":"65537"}}"#, t);
            let (g, r) = peak_of(|| sagebrush_web::call(&req));
            assert!(r.starts_with("{\"ok\":\""), "{r}");
            // serde's tree (the text's copy and its small fields) and the
            // reservation
            let bound = t.len() + 4096 + frobenius_reservation(n).unwrap();
            assert!(g <= bound, "n {n} kind {kind}: {g} > {bound}");
        }
    }
    // the boundary: two requests of the same length and structure (so the
    // same parse reservation), n = 2 and n = 3; for each, the least
    // admitting limit L of one fake row (admission is FRAG_NUM (o + x) <=
    // FRAG_DEN (L / 4), o what is outstanding before the op's reservation x)
    // is found, one unit less refusing with the op's own memory reply; the
    // two L's must come from one o with x = frobenius_reservation(n)
    let r2 = r#"{"fn":"nmod_frobenius","m":"00000000001,2;3,4","p":"7"}"#;
    let r3 = r#"{"fn":"nmod_frobenius","m":"1,0,0;0,1,0;0,0,1","p":"7"}"#;
    assert_eq!(r2.len(), r3.len());
    let held = sagebrush_web::sb_outstanding_bytes();
    // (None: refused before the op, by the parse's reservation)
    let admitted = |req: &str, at: u64| -> Option<bool> {
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(at, 0, None)]));
        let v: Value = serde_json::from_str(&sagebrush_web::call(req)).unwrap();
        if v.get("ok").is_some() {
            return Some(true);
        }
        (v["memory"]["what"] == "nmod_frobenius").then_some(false)
    };
    let least = |req: &str| -> u64 {
        let (mut lo, mut hi) = (4u64, 1u64 << 44);
        assert_eq!(admitted(req, hi), Some(true));
        while hi - lo > 4 {
            let mid = (lo + hi) / 8 * 4;
            if admitted(req, mid) == Some(true) {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        assert_eq!(admitted(req, hi - 4), Some(false), "one unit less: the op's own refusal");
        hi
    };
    let (l2, l3) = (least(r2), least(r3));
    let (num, den) = (sagebrush_ledger::FRAG_NUM, sagebrush_ledger::FRAG_DEN);
    // 4 ceil(num (o + x) / den) = L, i.e. den (L/4 - 1) < num (o + x) <= den L/4
    let outstanding = |l: u64, x: u64| (den * (l / 4 - 1) / num + 1).saturating_sub(x)..=(den * (l / 4) / num).saturating_sub(x);
    let x2 = frobenius_reservation(2).unwrap() as u64;
    let x3 = frobenius_reservation(3).unwrap() as u64;
    let (o2, o3) = (outstanding(l2, x2), outstanding(l3, x3));
    assert!(!o2.is_empty() && o2.start().max(o3.start()) <= o2.end().min(o3.end()), "L = {l2}, {l3}: outstanding {o2:?} and {o3:?} differ");
    // one unit short, at n = 120: the op's memory reply, and nothing of
    // the matrix's size allocated beyond serde's copy of its text (2 n^2
    // bytes for the zero matrix): never the entries' 8 n^2
    let n = 120;
    let rz = format!(r#"{{"fn":"nmod_frobenius","m":"{}","p":"65537"}}"#, text(&shape(1, n, m, &mut s)));
    let lz = least(&rz);
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(lz - 4, 0, None)]));
    let (g, r) = peak_of(|| sagebrush_web::call(&rz));
    assert!(r.contains("\"memory\""), "{r}");
    assert!(g < rz.len() + 8192 && g < 8 * n * n, "{g}");
    sagebrush_ledger::hooks::set_fake_rows(None);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "the reservation is released");
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
}

#[test]
fn a_stop_anywhere_leaves_nothing_live() {
    let _g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 5u64;
    for (p, kind) in [(2u64, 4usize), (65537, 0), (7, 2)] {
        let a = shape(kind, 90, Modulus::new(p), &mut s);
        let req = format!(r#"{{"fn":"nmod_frobenius","m":"{}","p":"{}"}}"#, text(&a), p);
        hooks::reset();
        hooks::trace();
        let full = sagebrush_web::call(&req);
        let run = hooks::traced("frobenius");
        let parse = hooks::traced("parse");
        hooks::reset();
        assert!(run.len() > 10, "{} checks", run.len());
        // (a first Stop, unmeasured: the panic machinery's lazy state)
        hooks::arm_at(1);
        assert!(sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err());
        hooks::reset();
        sagebrush_interrupt::clear();
        for &at in &[parse[parse.len() / 2], run[0], run[run.len() / 3], run[run.len() / 2], *run.last().unwrap()] {
            let base = live();
            hooks::arm_at(at);
            let stopped = sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err();
            hooks::reset();
            sagebrush_interrupt::clear();
            assert!(stopped, "no Stop at check {at}");
            assert_eq!(live(), base, "a Stop at check {at} left memory live");
        }
        assert_eq!(sagebrush_web::call(&req), full);
    }
}
