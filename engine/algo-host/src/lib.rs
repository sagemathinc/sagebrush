//! What a wasm module of the engine/algo-* kernels (engine/algos) has beside them.  The host's side is
//! src/runtime/algos.ts, the one caller of the exports.
//!
//! Every running call has an instance of its own, so the arrays live in numbered slots: the host makes an input
//! with `alg_slot`, writes it at the address returned, calls a kernel, reads its results at `alg_ptr` and
//! `alg_len`, and empties the slots with `alg_clear`.  A kernel returns 0 or more when it succeeded, `STOPPED`
//! when the host asked it to stop, or a negative code of its own error.
//!
//! The kernels poll, and minimization calls back: `sagebrush.algo_host` gives the random numbers and the values of
//! the function.  No slot is borrowed during such a call.
//!
//! The heap is engine/wasmheap's: `alg_begin` bounds its growth for a call, `alg_last_refusal` reads what it refused.
#![cfg(target_arch = "wasm32")]

use std::cell::RefCell;

const SLOTS: usize = 12;
/// The host asked to stop, in a poll or in a callback.
pub const STOPPED: i32 = -1;
/// No memory (the host set the heap's bound for the call).
pub const MEMORY: i32 = -2;
/// The slots or numbers of a call don't fit together: a mistake of the host.
pub const HOST: i32 = -3;
/// The first code of a kernel's own errors: `OWN - e` for its e-th error.
pub const OWN: i32 = -10;

pub enum Slot {
    F64(Vec<f64>),
    F32(Vec<f32>),
    U32(Vec<u32>),
    Usize(Vec<usize>),
}

thread_local! {
    static TABLE: RefCell<[Option<Slot>; SLOTS]> = const { RefCell::new([const { None }; SLOTS]) };
}

pub fn take(i: usize) -> Option<Slot> {
    TABLE.with(|t| t.borrow_mut().get_mut(i).and_then(Option::take))
}

pub fn put(i: usize, s: Slot) {
    TABLE.with(|t| {
        if let Some(place) = t.borrow_mut().get_mut(i) {
            *place = Some(s);
        }
    })
}

pub fn f64s(i: usize) -> Option<Vec<f64>> {
    match take(i) {
        Some(Slot::F64(v)) => Some(v),
        _ => None,
    }
}

pub fn u32s(i: usize) -> Option<Vec<u32>> {
    match take(i) {
        Some(Slot::U32(v)) => Some(v),
        _ => None,
    }
}

pub fn usizes(i: usize) -> Option<Vec<usize>> {
    match take(i) {
        Some(Slot::Usize(v)) => Some(v),
        _ => None,
    }
}

fn zeros<T: Clone + Default>(n: usize) -> Option<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).ok()?;
    v.resize(n, T::default());
    Some(v)
}

/// Put `len` zeros of a kind (0 f64, 1 f32, 2 u32, 3 usize) into slot `i`: their address, or 0 without memory.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_slot(i: u32, kind: u32, len: u32) -> usize {
    let n = len as usize;
    let made = match kind {
        0 => zeros(n).map(Slot::F64),
        1 => zeros(n).map(Slot::F32),
        2 => zeros(n).map(Slot::U32),
        3 => zeros(n).map(Slot::Usize),
        _ => None,
    };
    match made {
        Some(s) => {
            put(i as usize, s);
            alg_ptr(i)
        }
        None => 0,
    }
}

/// The address of slot `i`'s numbers, or 0 if it is empty.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation (the buffer's address only).
#[allow(unsafe_code)]
pub extern "C" fn alg_ptr(i: u32) -> usize {
    TABLE.with(|t| match t.borrow_mut().get_mut(i as usize) {
        Some(Some(Slot::F64(v))) => v.as_mut_ptr() as usize,
        Some(Some(Slot::F32(v))) => v.as_mut_ptr() as usize,
        Some(Some(Slot::U32(v))) => v.as_mut_ptr() as usize,
        Some(Some(Slot::Usize(v))) => v.as_mut_ptr() as usize,
        _ => 0,
    })
}

/// How many numbers slot `i` holds.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_len(i: u32) -> usize {
    TABLE.with(|t| match t.borrow().get(i as usize) {
        Some(Some(Slot::F64(v))) => v.len(),
        Some(Some(Slot::F32(v))) => v.len(),
        Some(Some(Slot::U32(v))) => v.len(),
        Some(Some(Slot::Usize(v))) => v.len(),
        _ => 0,
    })
}

/// Empty all slots.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_clear() {
    TABLE.with(|t| *t.borrow_mut() = [const { None }; SLOTS]);
}

#[link(wasm_import_module = "sagebrush")]
// SAFETY: the declaration of the host's callback (src/runtime/algos.ts); it reads and writes only the
// ranges its one caller, `host`, passes.
#[allow(unsafe_code)]
extern "C" {
    fn algo_host(op: u32, input: *const f64, output: *mut f64, points: u32, extra: f64) -> f64;
}

// what algo_host is asked for
pub const UNIFORM: u32 = 0;
pub const BELOW: u32 = 1;
pub const EXCHANGE: u32 = 2;
pub const VALUES: u32 = 3;
pub const VIOLATIONS: u32 = 4;
pub const GENERATION: u32 = 5;
const POLL: u32 = 6;

/// Ask the host; it reads `input` and fills `output`.
// SAFETY: the pointers are those of two live slices, exclusive for `output`; the host reads `input` and writes
// `output` within their lengths, which it knows from the call's own sizes (variables, constraints and `points`),
// and keeps neither.
#[allow(unsafe_code)]
pub fn host(op: u32, input: &[f64], output: &mut [f64], points: usize, extra: f64) -> f64 {
    unsafe { algo_host(op, input.as_ptr(), output.as_mut_ptr(), points as u32, extra) }
}

pub fn stop() -> bool {
    host(POLL, &[], &mut [], 0, 0.0) != 0.0
}

/// Numbers below 2^32 as a result, uint32.
pub fn put_labels(i: usize, labels: Vec<usize>) {
    put(i, Slot::U32(labels.into_iter().map(|x| x as u32).collect()));
}

/// The heap's bound: from now on the memory may grow by at most `pages`.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_begin(pages: u32) {
    sagebrush_wasmheap::begin(pages)
}

/// The last growth the bound refused (wasmheap::Refusal: three u32s).
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_last_refusal() -> *const sagebrush_wasmheap::Refusal {
    sagebrush_wasmheap::last_refusal()
}
