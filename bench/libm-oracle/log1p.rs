//! kernels/src/libm.rs alone, with its log1p over an array (log1p.mjs).
#[path = "../../kernels/src/libm.rs"]
#[allow(dead_code)]
mod libm;
/// room for n doubles
#[no_mangle]
pub extern "C" fn room(n: usize) -> *mut f64 {
    let mut v = Vec::with_capacity(n);
    let p = v.as_mut_ptr();
    core::mem::forget(v);
    p
}
/// x[i] = log1p(x[i]), i < n
/// # Safety
/// x has room for n doubles.
#[no_mangle]
pub unsafe extern "C" fn vlog1p(x: *mut f64, n: usize) {
    for i in 0..n {
        *x.add(i) = libm::log1p(*x.add(i));
    }
}
