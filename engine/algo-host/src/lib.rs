//! What the wasm modules of the engine/algo-* kernels (engine/algos-<area>, one module an area) have in common.  The
//! host's side is src/runtime/algos.ts, the one caller of the exports.
//!
//! An area's crate is a table of kernels (`KERNELS`, in its lib.rs).  A row has the kernel's name, what an error calls it, what a
//! call needs (`need`, asked before the arrays go in) and the call (`run`).  Nothing outside the table names a kernel
//! but the Python file that calls it, `_algos.call(area, name, arrays, numbers)`: it says what the kernel takes and
//! gives back.
//!
//! Every running call has an instance of its own, so its arrays live in numbered slots: the host makes the inputs with
//! `alg_slot`, writes them at the addresses returned, runs the kernel, reads the results and empties the slots.
//!
//! The kernels poll (`stop`), and may ask the host for random numbers and for the caller's Python functions
//! (`callback`).  No slot is borrowed during such a call.
//!
//! The heap is engine/wasmheap's: `alg_begin` bounds its growth for a call, `alg_last_refusal` reads what it refused.
#![cfg(target_arch = "wasm32")]

use std::cell::{Cell, RefCell};

/// The most arrays a call takes.
pub const INPUTS: usize = 24;
const NUMBERS: usize = INPUTS; // the call's numbers, and then what it needs
const SHAPES: usize = INPUTS + 1; // of the results: for each its dimensions' number, and they
const RESULTS: usize = INPUTS + 2;
const SLOTS: usize = RESULTS + INPUTS;

/// The host asked to stop, in a poll or in a callback.
pub const STOPPED: i32 = -1;
/// No memory (the host set the heap's bound for the call).
pub const MEMORY: i32 = -2;
/// The arrays or numbers of a call don't fit together: a mistake of the Python file.
pub const HOST: i32 = -3;

/// The code of a kernel's own error, counted from 0: what `_algos.call` returns, for the Python file to put in words.
pub const fn own(error: u32) -> i32 {
    -10 - error as i32
}

pub enum Array {
    F64(Vec<f64>),
    F32(Vec<f32>),
    U32(Vec<u32>),
    U8(Vec<u8>),
}

macro_rules! each {
    ($array:expr, $v:ident => $e:expr) => {
        match $array {
            Array::F64($v) => $e,
            Array::F32($v) => $e,
            Array::U32($v) => $e,
            Array::U8($v) => $e,
        }
    };
}

/// What a call needs beside its arrays, in bytes, at most: `work` in the module (the results too), of which one array
/// has `largest`, and `results`, which are copied out (or the arrays its functions are given at once, if those are more).
#[derive(Default)]
pub struct Need {
    pub work: f64,
    pub largest: f64,
    pub results: f64,
}

/// A row of an area's table.
pub struct Kernel {
    /// its name in `_algos.call`
    pub name: &'static str,
    /// what a refusal calls it: "k-means"
    pub what: &'static str,
    /// what a call with these numbers, and arrays of these many numbers (0 for None), needs beside the arrays
    pub need: fn(&[f64], &[f64]) -> Need,
    /// 0 or an error's code
    pub run: fn(&mut Call) -> Result<(), i32>,
}

/// A running call: its numbers, its arrays (each taken once) and its results, in order.
pub struct Call {
    pub numbers: Vec<f64>,
    results: usize,
    shapes: Vec<u32>,
}

impl Call {
    /// The call's numbers, exactly N of them.
    pub fn numbers<const N: usize>(&self) -> Result<[f64; N], i32> {
        self.numbers.as_slice().try_into().map_err(|_| HOST)
    }

    /// Array i, or None if the caller gave None.
    pub fn array(&mut self, i: usize) -> Option<Array> {
        if i < INPUTS { take(i) } else { None }
    }

    pub fn f64s_or_none(&mut self, i: usize) -> Result<Option<Vec<f64>>, i32> {
        match self.array(i) {
            None => Ok(None),
            Some(Array::F64(v)) => Ok(Some(v)),
            _ => Err(HOST),
        }
    }

    pub fn u32s_or_none(&mut self, i: usize) -> Result<Option<Vec<u32>>, i32> {
        match self.array(i) {
            None => Ok(None),
            Some(Array::U32(v)) => Ok(Some(v)),
            _ => Err(HOST),
        }
    }

    pub fn u8s_or_none(&mut self, i: usize) -> Result<Option<Vec<u8>>, i32> {
        match self.array(i) {
            None => Ok(None),
            Some(Array::U8(v)) => Ok(Some(v)),
            _ => Err(HOST),
        }
    }

    pub fn f64s(&mut self, i: usize) -> Result<Vec<f64>, i32> {
        self.f64s_or_none(i)?.ok_or(HOST)
    }

    pub fn u32s(&mut self, i: usize) -> Result<Vec<u32>, i32> {
        self.u32s_or_none(i)?.ok_or(HOST)
    }

    pub fn u8s(&mut self, i: usize) -> Result<Vec<u8>, i32> {
        self.u8s_or_none(i)?.ok_or(HOST)
    }

    /// The next result, an array of a shape.
    pub fn give(&mut self, a: Array, shape: &[usize]) -> Result<(), i32> {
        if RESULTS + self.results >= SLOTS || each!(&a, v => v.len()) != shape.iter().product::<usize>() {
            return Err(HOST);
        }
        put(RESULTS + self.results, a);
        self.results += 1;
        self.shapes.push(shape.len() as u32);
        self.shapes.extend(shape.iter().map(|&d| d as u32));
        Ok(())
    }

    /// The next result: numbers in a row.
    pub fn give_f64s(&mut self, v: Vec<f64>) -> Result<(), i32> {
        let n = v.len();
        self.give(Array::F64(v), &[n])
    }

    /// The next result: whole numbers below 2^32 in a row (uint32).
    pub fn give_u32s(&mut self, v: Vec<usize>) -> Result<(), i32> {
        let n = v.len();
        self.give(Array::U32(v.into_iter().map(|x| x as u32).collect()), &[n])
    }
}

thread_local! {
    static TABLE: RefCell<[Option<Array>; SLOTS]> = const { RefCell::new([const { None }; SLOTS]) };
}

fn take(i: usize) -> Option<Array> {
    TABLE.with(|t| t.borrow_mut().get_mut(i).and_then(Option::take))
}

fn put(i: usize, a: Array) {
    TABLE.with(|t| {
        if let Some(place) = t.borrow_mut().get_mut(i) {
            *place = Some(a);
        }
    })
}

/// What the export `alg_entry` of an area's module does with its table.
/// op 0: the kernel whose name is in slot 0 (UTF-8), or -1.  1: by the numbers in slot NUMBERS and the arrays' lengths in
/// slot 0, what a call needs, in place of the numbers, and what a refusal calls it, in slot 0.  2: run it, with the numbers in slot NUMBERS: how many results
/// there are, or an error's code.
pub fn entry(table: &[Kernel], op: u32, kernel: u32) -> i32 {
    if op == 0 {
        let Some(Array::U8(name)) = take(0) else { return HOST };
        return table.iter().position(|k| k.name.as_bytes() == name).map_or(-1, |i| i as i32);
    }
    let (Some(k), Some(Array::F64(numbers))) = (table.get(kernel as usize), take(NUMBERS)) else { return HOST };
    if op == 1 {
        let Some(Array::F64(lengths)) = take(0) else { return HOST };
        let n = (k.need)(&numbers, &lengths);
        put(NUMBERS, Array::F64(vec![n.work, n.largest, n.results]));
        put(0, Array::U8(k.what.as_bytes().to_vec()));
        return 0;
    }
    // (the engine's crates below a kernel ask by sagebrush_interrupt::check)
    sagebrush_interrupt::begin_in_module(|stopping| {
        let said = host(POLL, &[], 0, &mut [], if stopping { 1.0 } else { 2.0 });
        (said >= 0.0).then_some(said as u32)
    });
    let mut call = Call { numbers, results: 0, shapes: Vec::new() };
    let said = (k.run)(&mut call);
    sagebrush_wasmheap::when_full(None);
    match said {
        Ok(()) => {
            put(SHAPES, Array::U32(call.shapes));
            call.results as i32
        }
        Err(code) => code,
    }
}

fn zeros<T: Clone + Default>(n: usize) -> Option<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).ok()?;
    v.resize(n, T::default());
    Some(v)
}

/// Put `len` zeros of a kind (0 f64, 1 f32, 2 u32, 3 u8) into slot `i`: their address, or 0 without memory.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_slot(i: u32, kind: u32, len: u32) -> usize {
    let n = len as usize;
    let made = match kind {
        0 => zeros(n).map(Array::F64),
        1 => zeros(n).map(Array::F32),
        2 => zeros(n).map(Array::U32),
        3 => zeros(n).map(Array::U8),
        _ => None,
    };
    match made {
        Some(a) => {
            put(i as usize, a);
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
        Some(Some(a)) => each!(a, v => v.as_mut_ptr() as usize),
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
        Some(Some(a)) => each!(a, v => v.len()),
        _ => 0,
    })
}

/// The kind of slot `i`'s numbers, as `alg_slot` takes it.
#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_kind(i: u32) -> u32 {
    TABLE.with(|t| match t.borrow().get(i as usize) {
        Some(Some(Array::F32(_))) => 1,
        Some(Some(Array::U32(_))) => 2,
        Some(Some(Array::U8(_))) => 3,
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
    fn algo_host(op: u32, input: *const f64, input_len: u32, rows: u32, output: *mut f64, output_len: u32, extra: f64) -> f64;
}

// what algo_host is asked for (from CALLBACK on: a function of the caller's); POLL with `extra` = 1: the kernel stops now, by a
// trap; with 2, whether to stop (-1) or else the host's clock, in microseconds modulo 2^30
const POLL: u32 = 0;
const UNIFORM: u32 = 1;
const BELOW: u32 = 2;
const EXCHANGE: u32 = 3;
const CALLBACK: u32 = 4;
const ROOM: u32 = u32::MAX;

/// Ask the host; it reads `input` and fills `output`.
// SAFETY: the pointers and lengths are those of two live slices, exclusive for `output`; the host reads `input` and
// writes `output` within them, and keeps neither.  Of this instance's exports it calls only alg_begin meanwhile, which sets
// the heap's bound and touches neither slice.
#[allow(unsafe_code)]
fn host(op: u32, input: &[f64], rows: usize, output: &mut [f64], extra: f64) -> f64 {
    unsafe { algo_host(op, input.as_ptr(), input.len() as u32, rows as u32, output.as_mut_ptr(), output.len() as u32, extra) }
}

/// Whether the host asks the kernel to stop.
pub fn stop() -> bool {
    host(POLL, &[], 0, &mut [], 0.0) != 0.0
}

/// Call the caller's i-th function with the numbers of `input` in `rows` rows; it fills `output`.  None: it raised, or
/// the host asks the kernel to stop.
pub fn callback(i: u32, input: &[f64], rows: usize, output: &mut [f64]) -> Option<()> {
    (host(CALLBACK + i, input, rows, output, 0.0) == 0.0).then_some(())
}

/// A phase of the running call that not every call has needs more than the call's row said: from now on it may take `need`,
/// counted as there (`results` is not looked at).  False: there is no room for it, or the host asks the kernel to stop; the
/// kernel returns `STOPPED`, and the host explains a refusal.
pub fn room(need: &Need) -> bool {
    host(ROOM, &[need.work, need.largest], 1, &mut [], 0.0) == 0.0
}

thread_local! {
    /// What a call may take by what it has asked for, in bytes (`grows`).
    static MAY: Cell<f64> = const { Cell::new(0.0) };
}

/// For a computation whose memory can't be told in advance: until the call ends, the module asks for `room` whenever its heap comes to
/// the bound, for half as much again as it had, and 32 MB.  `work`: what the kernel's row said.  Where there is no room the
/// allocation fails, and the host says why.
pub fn grows(work: f64) {
    MAY.set(work);
    sagebrush_wasmheap::when_full(Some(|bytes| {
        more(bytes as f64);
    }));
}

/// The least a growing call asks for at once.
const STEP: f64 = 33554432.0;

fn more(bytes: f64) -> bool {
    let may = MAY.get();
    let work = may + bytes + may / 2.0 + STEP;
    let had = room(&Need { work, largest: 0.0, results: 0.0 });
    if had {
        MAY.set(work);
    }
    had
}

/// In a call that `grows`: whether there is room for `bytes` in all, asked before they are taken.
pub fn holds(bytes: f64) -> bool {
    bytes <= MAY.get() || more(bytes - MAY.get())
}

/// The caller's NumPy generator: `random()`.
pub fn uniform() -> f64 {
    host(UNIFORM, &[], 0, &mut [], 0.0)
}

/// The caller's NumPy generator: `integers(n)`.
pub fn below(n: usize) -> usize {
    host(BELOW, &[], 0, &mut [], n as f64) as usize
}

/// The caller's NumPy generator: a draw below n as `shuffle` makes it.
pub fn below_in_shuffle(n: usize) -> usize {
    host(EXCHANGE, &[], 0, &mut [], n as f64) as usize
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
