//! One private instance per open repo. The host writes a command and its
//! binary arguments to Rust-owned buffers, then drives a single future
//! (commands.rs, which every build shares).
//! No exports accept pointers. All host-supplied indices are checked before
//! accessing a buffer. Returned addresses expire on the next mutating call.
use crate::{Handle, Step};
use serde_json::json;
use std::cell::RefCell;

#[derive(Default)]
struct Bridge {
    buffers: Vec<Vec<u8>>,
    handle: Handle,
}
thread_local! {
    static BRIDGE:RefCell<Bridge> = RefCell::default();
}

#[unsafe(no_mangle)]
pub extern "C" fn input(len: usize) -> *mut u8 {
    BRIDGE.with_borrow_mut(|b| {
        let mut v = Vec::new();
        if v.try_reserve_exact(len).is_err() {
            return std::ptr::null_mut();
        }
        v.resize(len, 0);
        let ptr = v.as_mut_ptr();
        b.buffers.push(v);
        ptr
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn output(i: usize) -> *const u8 {
    BRIDGE.with_borrow(|b| b.buffers.get(i).map_or(std::ptr::null(), Vec::as_ptr))
}
#[unsafe(no_mangle)]
pub extern "C" fn length(i: usize) -> usize {
    BRIDGE.with_borrow(|b| b.buffers.get(i).map_or(0, Vec::len))
}
#[unsafe(no_mangle)]
pub extern "C" fn clear() {
    BRIDGE.with_borrow_mut(|b| b.buffers.clear())
}

// 0 = done, 1 = fetch the key in buffer zero, -1 = named error.
// Resume with one buffer for success or none for a rejected fetch.
#[unsafe(no_mangle)]
pub extern "C" fn step() -> i32 {
    BRIDGE.with_borrow_mut(|b| {
        let input = std::mem::take(&mut b.buffers);
        let (status, buffers) = match b.handle.step(input) {
            Step::Done(buffers) => (0, buffers),
            Step::Fetch(key) => (1, vec![key.into_bytes()]),
            Step::Refused(e) => (-1, vec![json!(e).to_string().into_bytes()]),
        };
        b.buffers = buffers;
        status
    })
}
