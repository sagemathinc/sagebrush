//! C = A * B on column-major f64 matrices, BLIS-style (Goto and van de Geijn): B is packed in KC x NC
//! blocks into NR-column panels, A in MC x KC blocks into MR-row panels, and a microkernel ([`crate::micro`])
//! runs on one MR x NR tile at a time. The blocking is written once, generic over the kernel
//! ([`gemm_cols_with`]); [`Kernel`] is the kernel selected for this build and CPU. Threads split C by columns
//! ([`partition`]): each thread packs its own panels into its own scratch and writes its own columns of C,
//! so threads share no mutable state.
//!
//! Summation order (the determinism rule, r4.2 §7): for each element, the KC blocks in order; within a
//! block, p in order; each block's partial sum is added into C. It doesn't depend on the partition.
//!
//! Overflow before cancellation (the rare path): a block's partial sum can overflow where the exact result is
//! finite (h + h - h at h = 2^1023, the -h products in one block). A screen ([`blocks`]: each tile's block sums,
//! in registers, under a fixed threshold, and, updating, |C| as the first block reads it) proves that impossible
//! for ordinary inputs, whose tiles are then written as they always were. Past the screen each tile column is
//! checked before it is written; where an element would go from finite to Inf or NaN while that block's A and B
//! entries are finite, the element's block is redone in power-of-two scaled arithmetic ([`rescaled`]), summed
//! exactly and rounded, then unscaled. So such an element is finite whenever the exact running sum of the
//! (rounded) products at every block boundary is, short of a sum within a rounding of the overflow threshold (the
//! reference BLAS, adding term by term, needs every partial sum finite). Elements that stay finite keep the
//! kernel's bits; the check is per element, so the result still doesn't depend on the partition.

#[allow(unused_imports)]
use crate::micro::{Micro, Scalar, ACC_LEN};

/// k-block (the packed panels' depth)
pub const KC: usize = 256;
/// row block of A packed at once, at most (each kernel's is the largest multiple of its MR not above it)
pub const MC: usize = 96;
/// column block of B packed at once, at most (each kernel's is the largest multiple of its NR not above it)
pub const NC: usize = 512;

/// A kernel's row block: a whole number of its MR-row panels, so a packed block never outgrows the scratch.
const fn mc_of(mr: usize) -> usize {
    MC / mr * mr
}
/// A kernel's column block: a whole number of its NR-column panels (NC = 512 isn't a multiple of 6).
const fn nc_of(nr: usize) -> usize {
    NC / nr * nr
}

/// The scratch one thread needs, in f64s, for any kernel: a packed A block and a packed B block.
pub const fn scratch_len() -> usize {
    MC * KC + KC * NC
}

/// The kernel this build and CPU use, chosen once ([`Kernel::selected`]) and recorded with every result.
#[derive(Clone, Copy)]
pub enum Kernel {
    /// the portable kernel (no FMA), 4 x 4 (not in a SIMD Wasm module, which never selects it)
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    Scalar,
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    Simd128,
    #[cfg(target_arch = "x86_64")]
    Avx2Fma(crate::micro::Avx2Fma),
    #[cfg(target_arch = "aarch64")]
    Neon,
    /// (tests only: the scalar mul_add kernel, the FMA family's reference)
    #[cfg(test)]
    ScalarFma,
}

impl Kernel {
    /// The fastest kernel this build and CPU may use: on Wasm, the module's own (one SIMD level per module);
    /// natively, AVX2+FMA if the CPU has it, else the portable one; on aarch64, NEON (part of every aarch64
    /// target; micro::NEON_ENABLED, CI-executed). Natively the CPU check runs once and is cached.
    pub fn selected() -> Kernel {
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        return Kernel::Simd128;
        #[cfg(target_arch = "x86_64")]
        {
            extern crate std;
            static SELECTED: std::sync::OnceLock<Kernel> = std::sync::OnceLock::new();
            return *SELECTED.get_or_init(|| crate::micro::Avx2Fma::detect().map_or(Kernel::Scalar, Kernel::Avx2Fma));
        }
        #[cfg(target_arch = "aarch64")]
        return if crate::micro::NEON_ENABLED { Kernel::Neon } else { Kernel::Scalar };
        #[cfg(not(any(all(target_arch = "wasm32", target_feature = "simd128"), target_arch = "x86_64", target_arch = "aarch64")))]
        Kernel::Scalar
    }

    /// The kernel's name, recorded with every result (r4.2 §12).
    pub fn name(self) -> &'static str {
        match self {
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            Kernel::Scalar => <Scalar<4, 4> as Micro>::NAME,
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            Kernel::Simd128 => <crate::micro::Simd128 as Micro>::NAME,
            #[cfg(target_arch = "x86_64")]
            Kernel::Avx2Fma(_) => <crate::micro::Avx2Fma as Micro>::NAME,
            #[cfg(target_arch = "aarch64")]
            Kernel::Neon => <crate::micro::Neon as Micro>::NAME,
            #[cfg(test)]
            Kernel::ScalarFma => "scalar-fma",
        }
    }

    /// The kernel's tile width (threads split C in blocks of it: [`partition`]).
    pub fn nr(self) -> usize {
        match self {
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            Kernel::Scalar => 4,
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            Kernel::Simd128 => <crate::micro::Simd128 as Micro>::NR,
            #[cfg(target_arch = "x86_64")]
            Kernel::Avx2Fma(_) => <crate::micro::Avx2Fma as Micro>::NR,
            #[cfg(target_arch = "aarch64")]
            Kernel::Neon => <crate::micro::Neon as Micro>::NR,
            #[cfg(test)]
            Kernel::ScalarFma => 6,
        }
    }

    /// [`gemm_update_with`] on this kernel: C := C - A * B.
    pub fn gemm_update(self, a: &Mat, b: &Mat, c: &mut [f64], ldc: usize, scratch: &mut [f64]) -> bool {
        match self {
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            Kernel::Scalar => gemm_update_with(&Scalar::<4, 4>, a, b, c, ldc, scratch),
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            Kernel::Simd128 => gemm_update_with(&crate::micro::Simd128, a, b, c, ldc, scratch),
            #[cfg(target_arch = "x86_64")]
            Kernel::Avx2Fma(k) => gemm_update_with(&k, a, b, c, ldc, scratch),
            #[cfg(target_arch = "aarch64")]
            Kernel::Neon => gemm_update_with(&crate::micro::Neon, a, b, c, ldc, scratch),
            #[cfg(test)]
            Kernel::ScalarFma => gemm_update_with(&crate::micro::ScalarFma::<8, 6>, a, b, c, ldc, scratch),
        }
    }

    /// [`gemm_cols_with`] on this kernel.
    pub fn gemm_cols(self, a: &Mat, b: &Mat, c_cols: &mut [f64], ldc: usize, j_begin: usize, j_end: usize, scratch: &mut [f64]) -> bool {
        match self {
            #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
            Kernel::Scalar => gemm_cols_with(&Scalar::<4, 4>, a, b, c_cols, ldc, j_begin, j_end, scratch),
            #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
            Kernel::Simd128 => gemm_cols_with(&crate::micro::Simd128, a, b, c_cols, ldc, j_begin, j_end, scratch),
            #[cfg(target_arch = "x86_64")]
            Kernel::Avx2Fma(k) => gemm_cols_with(&k, a, b, c_cols, ldc, j_begin, j_end, scratch),
            #[cfg(target_arch = "aarch64")]
            Kernel::Neon => gemm_cols_with(&crate::micro::Neon, a, b, c_cols, ldc, j_begin, j_end, scratch),
            #[cfg(test)]
            Kernel::ScalarFma => gemm_cols_with(&crate::micro::ScalarFma::<8, 6>, a, b, c_cols, ldc, j_begin, j_end, scratch),
        }
    }
}

/// The number of elements a column-major `rows x cols` matrix with leading dimension `ld` spans:
/// `(cols - 1) * ld + rows`, 0 when empty; `None` when `ld < max(rows, 1)` or the span overflows.
pub fn span(rows: usize, cols: usize, ld: usize) -> Option<usize> {
    if ld < rows.max(1) {
        return None;
    }
    if rows == 0 || cols == 0 {
        return Some(0);
    }
    (cols - 1).checked_mul(ld)?.checked_add(rows)
}

/// A column-major matrix view: element (i, j) is `data[i + j * ld]`. Its fields are private, so the only way
/// to make one is [`Mat::new`], which checks the invariant every kernel relies on: `ld >= max(rows, 1)` and
/// `data` holds every element.
#[derive(Clone, Copy)]
pub struct Mat<'a> {
    data: &'a [f64],
    rows: usize,
    cols: usize,
    ld: usize,
}

impl<'a> Mat<'a> {
    /// a view, checked (with overflow-checked arithmetic): `ld >= max(rows, 1)` and `data` holds every element
    pub fn new(data: &'a [f64], rows: usize, cols: usize, ld: usize) -> Option<Self> {
        if data.len() < span(rows, cols, ld)? {
            return None;
        }
        Some(Mat { data, rows, cols, ld })
    }
    pub fn rows(&self) -> usize {
        self.rows
    }
    pub fn cols(&self) -> usize {
        self.cols
    }
    pub fn ld(&self) -> usize {
        self.ld
    }
    #[cfg(test)]
    fn at(&self, i: usize, j: usize) -> f64 {
        self.data[i + j * self.ld]
    }
}

/// The columns of C thread `id` of `threads` computes, `[j0, j1)`: blocks of `nr` columns (the kernel's tile
/// width) dealt evenly, fixed by (n, threads, nr) only, so the threads' ranges are disjoint and cover 0..n. An
/// `id` at or beyond `threads` gets the empty range (n, n). (Overflow-free: the products saturate, then are
/// clamped to n.) The partition decides only who computes a column, never how: the bits don't depend on it.
pub fn partition(n: usize, threads: usize, id: usize, nr: usize) -> (usize, usize) {
    let t = threads.max(1);
    if id >= t {
        return (n, n);
    }
    let nr = nr.max(1);
    let per = n.div_ceil(nr).div_ceil(t).saturating_mul(nr);
    (id.saturating_mul(per).min(n), id.saturating_add(1).saturating_mul(per).min(n))
}

/// Pack rows i0..i0+mc, columns p0..p0+kc of A into `K::MR`-row panels (zero-padded to a multiple of MR): a
/// whole panel by copying MR contiguous elements per column (a fixed-length copy: MR is the kernel's constant),
/// the last, partial one element by element.
fn pack_a<K: Micro>(a: &Mat, i0: usize, mc: usize, p0: usize, kc: usize, out: &mut [f64]) {
    let mr = K::MR;
    for (q, panel) in out[..mc.div_ceil(mr) * mr * kc].chunks_exact_mut(mr * kc).enumerate() {
        let (i, rows) = (q * mr, mr.min(mc - q * mr));
        for (p, o) in panel.chunks_exact_mut(mr).enumerate() {
            let col = &a.data[i0 + i + (p0 + p) * a.ld..];
            if rows == mr {
                o.copy_from_slice(&col[..mr]);
            } else {
                for (r, v) in o.iter_mut().enumerate() {
                    *v = if r < rows { col[r] } else { 0.0 };
                }
            }
        }
    }
}

/// Pack rows p0..p0+kc, columns j0..j0+nc of B into `K::NR`-column panels (zero-padded to a multiple of NR):
/// each of a panel's columns read once, contiguously, into every NR-th element.
fn pack_b<K: Micro>(b: &Mat, p0: usize, kc: usize, j0: usize, nc: usize, out: &mut [f64]) {
    let nr = K::NR;
    for (q, panel) in out[..nc.div_ceil(nr) * nr * kc].chunks_exact_mut(nr * kc).enumerate() {
        let (j, cols) = (q * nr, nr.min(nc - q * nr));
        for c in 0..nr {
            if c < cols {
                let col = &b.data[p0 + (j0 + j + c) * b.ld..][..kc];
                for (o, &v) in panel.chunks_exact_mut(nr).zip(col) {
                    o[c] = v;
                }
            } else {
                panel.chunks_exact_mut(nr).for_each(|o| o[c] = 0.0);
            }
        }
    }
}

/// [`gemm_cols_with`] on the selected kernel ([`Kernel::selected`]).
pub fn gemm_cols(a: &Mat, b: &Mat, c_cols: &mut [f64], ldc: usize, j_begin: usize, j_end: usize, scratch: &mut [f64]) -> bool {
    Kernel::selected().gemm_cols(a, b, c_cols, ldc, j_begin, j_end, scratch)
}

/// Columns j_begin..j_end of C = A * B with microkernel `kern`, written into `c_cols`, which holds exactly those
/// columns of C (column-major, leading dimension `ldc`: element (i, j) at `c_cols[i + (j - j_begin) * ldc]`).
/// `scratch` has at least [`scratch_len`] elements. A is m x k, B is k x n.
///
/// Errors (dimension mismatch, short buffers, an overflowing layout) return `false` without writing anything:
/// every check comes before the first write.
#[allow(clippy::too_many_arguments)]
pub fn gemm_cols_with<K: Micro>(kern: &K, a: &Mat, b: &Mat, c_cols: &mut [f64], ldc: usize, j_begin: usize, j_end: usize, scratch: &mut [f64]) -> bool {
    blocked(kern, a, b, c_cols, ldc, j_begin, j_end, scratch, false)
}

/// C := C - A * B (the LU and triangular-solve update; LAPACK's dgemm with alpha = -1, beta = 1) with
/// microkernel `kern`: `c` is m x n with leading dimension `ldc`, A m x k, B k x n. Each KC block's sum (the
/// kernel's, in p order) is subtracted from C in block order, so the result has the kernel family's bits.
/// Errors return `false` without writing anything, as [`gemm_cols_with`].
pub fn gemm_update_with<K: Micro>(kern: &K, a: &Mat, b: &Mat, c: &mut [f64], ldc: usize, scratch: &mut [f64]) -> bool {
    blocked(kern, a, b, c, ldc, 0, b.cols, scratch, true)
}

/// The blocking for both: C's columns j_begin..j_end overwritten with A * B, or (`subtract`) decreased by it.
#[allow(clippy::too_many_arguments)]
fn blocked<K: Micro>(kern: &K, a: &Mat, b: &Mat, c_cols: &mut [f64], ldc: usize, j_begin: usize, j_end: usize, scratch: &mut [f64], subtract: bool) -> bool {
    let (mr, nr) = (K::MR, K::NR);
    // (a kernel's tile must be nonempty and fit the accumulator, checked before anything divides by it)
    if mr == 0 || nr == 0 || mr.checked_mul(nr).is_none_or(|t| t > ACC_LEN) {
        return false;
    }
    let (mcb, ncb) = (mc_of(mr), nc_of(nr));
    if mcb == 0 || ncb == 0 {
        return false;
    }
    let (m, k) = (a.rows, a.cols);
    if b.rows != k || j_begin > j_end || j_end > b.cols || scratch.len() < scratch_len() {
        return false;
    }
    let ncols = j_end - j_begin;
    match span(m, ncols, ldc) {
        Some(need) if c_cols.len() >= need => {}
        _ => return false,
    }
    if m == 0 {
        return true;
    }
    // C := 0, then accumulate each KC block (also covers k == 0: C = 0); or, subtracting, C as it is
    if !subtract {
        for j in 0..ncols {
            c_cols[j * ldc..j * ldc + m].fill(0.0);
        }
    }
    if k == 0 || ncols == 0 {
        return true;
    }
    blocks(kern, a, b, c_cols, ldc, j_begin, j_end, scratch, subtract);
    true
}

/// [`blocked`]'s loops, after its checks, with the overflow screen: each tile's block sums x (the accumulator, in
/// registers) are checked against T = 2^(1021 - bits(nb)), nb = ceil(k / KC) blocks; while every |x| so far is at
/// most T (a kernel sum that overflowed is not), |C| stays under nb T <= 2^1021 overwriting, or 2^1020 + 2^1021
/// updating once the first block has checked |C| <= 2^1020 on the values it reads anyway: no write can overflow,
/// and the tile is written as it always was. A tile that fails, and every block after it in its column block, is
/// checked tile column by tile column, an element that would turn Inf or NaN from finite going to [`rescaled`].
#[allow(clippy::too_many_arguments)]
fn blocks<K: Micro>(kern: &K, a: &Mat, b: &Mat, c_cols: &mut [f64], ldc: usize, j_begin: usize, j_end: usize, scratch: &mut [f64], subtract: bool) {
    let (mr, nr) = (K::MR, K::NR);
    let (mcb, ncb) = (mc_of(mr), nc_of(nr));
    let (m, k) = (a.rows, a.cols);
    let nb = k.div_ceil(KC);
    let x_max = crate::scale::ldexp(1.0, 1021 - (usize::BITS - nb.leading_zeros()) as i32);
    let (sa, sb) = scratch.split_at_mut(MC * KC);
    let mut acc = [0.0f64; ACC_LEN];
    let mut jc = j_begin;
    while jc < j_end {
        let nc = ncb.min(j_end - jc);
        // (every block of this column block so far within the thresholds; updating, C is checked by the first)
        let mut clean = true;
        let mut pc = 0;
        while pc < k {
            let kc = KC.min(k - pc);
            pack_b::<K>(b, pc, kc, jc, nc, sb);
            let mut ic = 0;
            let mut all_ok = true;
            while ic < m {
                let mc = mcb.min(m - ic);
                pack_a::<K>(a, ic, mc, pc, kc, sa);
                let blk = Block { a, b, sa, sb, jc, j_begin, nc, ic, mc, pc, kc, ldc, subtract, x_max };
                // (each loop compiled with only its own check)
                all_ok &= if !clean {
                    tiles::<K, FULL>(kern, &blk, c_cols, &mut acc)
                } else if subtract && pc == 0 {
                    tiles::<K, SUMS_AND_C>(kern, &blk, c_cols, &mut acc)
                } else {
                    tiles::<K, SUMS>(kern, &blk, c_cols, &mut acc)
                };
                ic += mcb;
            }
            clean &= all_ok;
            pc += KC;
        }
        jc += ncb;
    }
}

/// One packed block of [`blocks`]: A's rows ic..ic+mc and B's columns jc..jc+nc over p in pc..pc+kc, packed in
/// `sa` and `sb`; C's columns from j_begin (leading dimension ldc).
struct Block<'a, 'b> {
    a: &'b Mat<'a>,
    b: &'b Mat<'a>,
    sa: &'b [f64],
    sb: &'b [f64],
    jc: usize,
    j_begin: usize,
    nc: usize,
    ic: usize,
    mc: usize,
    pc: usize,
    kc: usize,
    ldc: usize,
    subtract: bool,
    x_max: f64,
}

/// [`tiles`]' checks ([`blocks`]' screen): each tile's sums |x| <= x_max; those and, per tile column, C's values
/// before the write |C| <= 2^1020 (an update's first block: C is read anyway, so this costs no pass of its own);
/// or, after a failure, every new value finite.
const SUMS: u8 = 0;
const SUMS_AND_C: u8 = 1;
const FULL: u8 = 2;

/// The block's tiles, each added into (or subtracted from) C, with the check `CHECK` ([`SUMS`], [`SUMS_AND_C`] or
/// [`FULL`]) before it is written; a tile column that fails goes element by element, an element that would turn Inf
/// or NaN from finite going to [`rescaled`]. Returns whether every check passed.
#[inline(always)]
fn tiles<K: Micro, const CHECK: u8>(kern: &K, blk: &Block, c_cols: &mut [f64], acc: &mut [f64; ACC_LEN]) -> bool {
    let c_max = crate::scale::ldexp(1.0, 1020);
    let mut passed = true;
    let (mr, nr) = (K::MR, K::NR);
    let Block { a, b, sa, sb, jc, j_begin, nc, ic, mc, pc, kc, ldc, subtract, x_max } = *blk;
    let mut jr = 0;
    while jr < nc {
        let cols = nr.min(nc - jr);
        let bp = &sb[(jr / nr) * kc * nr..];
        let mut ir = 0;
        while ir < mc {
            let rows = mr.min(mc - ir);
            let ap = &sa[(ir / mr) * kc * mr..];
            kern.tile(kc, ap, bp, acc);
            // (the sums' check: a whole tile is a fixed length, MR x NR, so it unrolls and vectorizes)
            let sums_ok = CHECK == FULL || {
                let xs = if cols == nr { &acc[..mr * nr] } else { &acc[..mr * cols] };
                xs.iter().fold(true, |f, x| f & (x.abs() <= x_max))
            };
            passed &= sums_ok;
            for (cj, t) in acc[..mr * cols].chunks_exact(mr).enumerate() {
                let base = (jc - j_begin + jr + cj) * ldc + ic + ir;
                // (a whole tile column: a fixed length, MR being the kernel's constant)
                let (dst, t) = if rows == mr { (&mut c_cols[base..base + mr], t) } else { (&mut c_cols[base..base + rows], &t[..rows]) };
                let ok = match CHECK {
                    SUMS => sums_ok,
                    SUMS_AND_C => sums_ok && dst.iter().fold(true, |f, d| f & (d.abs() <= c_max)),
                    _ if subtract => dst.iter().zip(t).fold(true, |f, (d, x)| f & (d - x).is_finite()),
                    _ => dst.iter().zip(t).fold(true, |f, (d, x)| f & (d + x).is_finite()),
                };
                passed &= ok;
                if ok {
                    if subtract {
                        dst.iter_mut().zip(t).for_each(|(d, x)| *d -= x);
                    } else {
                        dst.iter_mut().zip(t).for_each(|(d, x)| *d += x);
                    }
                } else {
                    for (r, (d, &x)) in dst.iter_mut().zip(t).enumerate() {
                        let old = *d;
                        let new = if subtract { old - x } else { old + x };
                        // (finite to Inf or NaN: redone scaled when this block's inputs are finite)
                        *d = if new.is_finite() || !old.is_finite() { new } else { rescaled(a, b, ic + ir + r, jc + jr + cj, pc, kc, old, subtract).unwrap_or(new) };
                    }
                }
            }
            ir += mr;
        }
        jr += nr;
    }
    passed
}

/// The rare path of [`blocked`]: element (i, j) of C was the finite `old` and adding (or, `subtract`, subtracting)
/// the kernel's sum of A(i, p) B(p, j) over this block, p in p0..p0 + kc, made it Inf or NaN. If every A(i, p) and
/// B(p, j) of the block is finite, the block is redone for this element: old and the products scaled by one power of
/// two 2^-d, chosen so that no partial sum can overflow (|partial| <= |old| + kc max|a| max|b|), A's and B's share
/// of it split to keep both as far from underflow as possible, then summed exactly and rounded (within an ulp or
/// so) and multiplied by 2^d. The result is within GEMM's error bound (what scaling loses below 2^-1022 is far
/// smaller than u |A||B|), and +-Inf only where the exact sum of the rounded products overflows or is within a
/// rounding of doing so. `None` when the block has an Inf or a NaN: the natural value stands.
#[allow(clippy::too_many_arguments)]
#[cold]
fn rescaled(a: &Mat, b: &Mat, i: usize, j: usize, p0: usize, kc: usize, old: f64, subtract: bool) -> Option<f64> {
    use crate::scale::{ilogb, ldexp};
    let pairs = || (p0..p0 + kc).map(|p| (a.data[i + p * a.ld], b.data[p + j * b.ld]));
    let (mut ma, mut mb) = (0.0f64, 0.0f64);
    for (x, y) in pairs() {
        if !(x.is_finite() && y.is_finite()) {
            return None;
        }
        ma = ma.max(x.abs());
        mb = mb.max(y.abs());
    }
    // |old| < 2^(eo + 1), each |a b| < 2^(ea + eb + 2): every partial sum is below 2^(top + log2(kc + 1) + 1)
    let (ea, eb) = (ilogb(ma), ilogb(mb));
    let terms = match (ea, eb) {
        (Some(ea), Some(eb)) => Some(ea + eb + 2),
        _ => None,
    };
    let top = match (ilogb(old).map(|e| e + 1), terms) {
        (Some(x), Some(y)) => x.max(y),
        (Some(x), None) | (None, Some(x)) => x,
        (None, None) => 0,
    };
    let lg = (usize::BITS - kc.leading_zeros()) as i32;
    let d = (top + lg + 1 - 1022).max(0);
    // A's share: the two scaled exponents as equal as d allows
    let da = match (ea, eb) {
        (Some(ea), Some(eb)) => ((ea - eb + d) / 2).clamp(0, d),
        _ => 0,
    };
    let db = d - da;
    // (summed exactly, as a nonoverlapping expansion (Shewchuk's Grow-Expansion with zero elimination: at most
    // one component per term, every TwoSum below 2^1022 by the choice of d), then its components added smallest
    // first: no term is rounded away before the larger ones cancel)
    let mut e = [0.0f64; KC + 1];
    let mut len = 0;
    let mut grow = |mut q: f64| {
        let mut k = 0;
        for i in 0..len {
            let (x, u) = (e[i], q + e[i]);
            let bv = u - q;
            let err = (q - (u - bv)) + (x - bv);
            q = u;
            if err != 0.0 {
                e[k] = err;
                k += 1;
            }
        }
        if q != 0.0 {
            e[k] = q;
            k += 1;
        }
        len = k;
    };
    grow(ldexp(old, -d));
    for (x, y) in pairs() {
        let p = ldexp(x, -da) * ldexp(y, -db);
        grow(if subtract { -p } else { p });
    }
    Some(ldexp(e[..len].iter().fold(0.0, |s, &v| s + v), d))
}

/// C = A * B on the selected kernel with up to `threads` threads (natively through engine/par when the
/// `parallel` feature is on; otherwise on the calling thread). `c` is m x n column-major with leading
/// dimension m.
#[cfg(any(test, feature = "parallel"))]
pub fn gemm(a: &Mat, b: &Mat, c: &mut [f64], threads: usize) -> bool {
    gemm_on(Kernel::selected(), a, b, c, threads)
}

/// [`gemm`] on a given kernel (tests compare kernels on the same inputs).
#[cfg(any(test, feature = "parallel"))]
pub fn gemm_on(kern: Kernel, a: &Mat, b: &Mat, c: &mut [f64], threads: usize) -> bool {
    extern crate std;
    use std::vec;
    let (m, n) = (a.rows, b.cols);
    let Some(mn) = m.checked_mul(n) else { return false };
    if b.rows != a.cols || c.len() < mn {
        return false;
    }
    let t = threads.max(1);
    // each thread's columns: contiguous chunks of C (leading dimension m)
    let (_, j1) = partition(n, t, 0, kern.nr());
    let chunk_cols = j1.max(1);
    if m == 0 || n == 0 {
        return kern.gemm_cols(a, b, c, m.max(1), 0, n, &mut vec![0.0; scratch_len()]);
    }
    let Some(chunk) = chunk_cols.checked_mul(m) else { return false };
    #[cfg(feature = "parallel")]
    {
        let ok = core::sync::atomic::AtomicBool::new(true);
        sagebrush_par::install(t, || {
            sagebrush_par::for_each_chunk_mut(&mut c[..mn], chunk, |id, cs| {
                let j0 = id * chunk_cols;
                let j1 = (j0 + chunk_cols).min(n);
                let mut s = vec![0.0; scratch_len()];
                if !kern.gemm_cols(a, b, cs, m, j0, j1, &mut s) {
                    ok.store(false, core::sync::atomic::Ordering::Relaxed);
                }
            })
        });
        ok.into_inner()
    }
    #[cfg(not(feature = "parallel"))]
    {
        let mut s = vec![0.0; scratch_len()];
        for (id, cs) in c[..mn].chunks_mut(chunk).enumerate() {
            let j0 = id * chunk_cols;
            let j1 = (j0 + chunk_cols).min(n);
            if !kern.gemm_cols(a, b, cs, m, j0, j1, &mut s) {
                return false;
            }
        }
        true
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn lcg(seed: &mut u64) -> f64 {
        *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((*seed >> 11) as f64) / ((1u64 << 53) as f64) - 0.5
    }

    fn naive(a: &Mat, b: &Mat) -> Vec<f64> {
        let (m, n, k) = (a.rows, b.cols, a.cols);
        let mut c = vec![0.0; m * n];
        for j in 0..n {
            for i in 0..m {
                let mut s = 0.0;
                for p in 0..k {
                    s += a.at(i, p) * b.at(p, j);
                }
                c[i + j * m] = s;
            }
        }
        c
    }

    fn check(m: usize, n: usize, k: usize, threads: &[usize]) {
        check_on(Kernel::selected(), m, n, k, threads)
    }

    fn check_on(kern: Kernel, m: usize, n: usize, k: usize, threads: &[usize]) {
        let mut s = 1 + (m * 1000003 + n * 1009 + k) as u64;
        let av: Vec<f64> = (0..m * k).map(|_| lcg(&mut s)).collect();
        let bv: Vec<f64> = (0..k * n).map(|_| lcg(&mut s)).collect();
        let a = Mat::new(&av, m, k, m.max(1)).unwrap();
        let b = Mat::new(&bv, k, n, k.max(1)).unwrap();
        let r = naive(&a, &b);
        // the oracle bound (r4.2 §7): |C - C_ref| <= c k u |A||B| elementwise; |entries| <= 1/2 so |A||B| <= k/4
        let tol = 10.0 * (k.max(1) as f64) * f64::EPSILON * (k.max(1) as f64) / 4.0;
        let mut first: Option<Vec<f64>> = None;
        for &t in threads {
            let mut c = vec![f64::NAN; m * n];
            assert!(gemm_on(kern, &a, &b, &mut c, t), "gemm refused {m}x{k} * {k}x{n} on {}", kern.name());
            for (x, y) in c.iter().zip(&r) {
                assert!((x - y).abs() <= tol, "{m}x{k}*{k}x{n} t={t}: {x} vs {y}");
            }
            // bit-identical across thread counts
            match &first {
                None => first = Some(c),
                Some(f) => assert!(f.iter().zip(&c).all(|(x, y)| x.to_bits() == y.to_bits()), "t={t} differs bitwise from t={}", threads[0]),
            }
        }
    }

    #[test]
    fn shapes_and_threads() {
        for &(m, n, k) in &[(1, 1, 1), (3, 5, 7), (4, 4, 4), (17, 13, 9), (96, 96, 256), (97, 513, 257), (130, 70, 600), (0, 5, 3), (5, 0, 3), (5, 4, 0)] {
            check(m, n, k, &[1, 2, 3, 8]);
        }
    }

    /// The seeded inputs shared with test/nd-wasm.test.ts: a 32-bit LCG, exact in f64 in Rust and JS.
    pub(crate) fn seeded(count: usize, seed: &mut u32) -> Vec<f64> {
        (0..count)
            .map(|_| {
                *seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
                f64::from(*seed) / 4294967296.0 - 0.5
            })
            .collect()
    }

    /// FNV-1a over the f64 bits, as test/nd-wasm.test.ts computes it.
    pub(crate) fn fnv(c: &[f64]) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        for x in c {
            for byte in x.to_bits().to_le_bytes() {
                h = (h ^ u64::from(byte)).wrapping_mul(0x100000001b3);
            }
        }
        h
    }

    /// The cross-microkernel pin (r4.2 §7; the test review T2): C for this seeded 97 x 257 x 513 product (k crosses a
    /// KC block) hashes to the same value from every microkernel. This native run uses the scalar one; the
    /// Wasm SIMD128 one must give the same bits (test/nd-wasm.test.ts, on the committed module). A fused
    /// multiply-add or any reordering in either kernel changes the bits.
    pub(crate) const CROSS_KERNEL_FNV: u64 = 0x364c3cb66df0cabb;

    #[test]
    fn cross_kernel_bits() {
        let (m, k, n) = (97, 257, 513);
        let mut seed = 2026u32;
        let av = seeded(m * k, &mut seed);
        let bv = seeded(k * n, &mut seed);
        let a = Mat::new(&av, m, k, m).unwrap();
        let b = Mat::new(&bv, k, n, k).unwrap();
        let mut c = vec![0.0; m * n];
        assert!(gemm_on(Kernel::Scalar, &a, &b, &mut c, 1));
        assert_eq!(fnv(&c), CROSS_KERNEL_FNV, "C's bits: {:#018x}", fnv(&c));
    }

    /// C = A * B, one thread, on microkernel `k` (any kernel, selected or not)
    fn product_with<K: crate::micro::Micro>(k: &K, a: &Mat, b: &Mat) -> Vec<f64> {
        let (m, n) = (a.rows, b.cols);
        let mut c = vec![f64::NAN; m * n];
        let mut s = vec![0.0; scratch_len()];
        assert!(gemm_cols_with(k, a, b, &mut c, m.max(1), 0, n, &mut s));
        c
    }

    fn pinned_inputs() -> (Vec<f64>, Vec<f64>) {
        let mut seed = 2026u32;
        let av = seeded(97 * 257, &mut seed);
        let bv = seeded(257 * 513, &mut seed);
        (av, bv)
    }

    /// The FMA family's pin: C for the same seeded 97 x 257 x 513 product from every kernel with a fused
    /// multiply-add (scalar `mul_add`, AVX2+FMA, NEON). Differs from [`CROSS_KERNEL_FNV`] only by fusing.
    pub(crate) const CROSS_KERNEL_FNV_FMA: u64 = 0x46f387dbd0333294;

    #[test]
    fn every_kernel_family_has_one_set_of_bits_whatever_the_tile() {
        use crate::micro::{Scalar, ScalarFma};
        let (av, bv) = pinned_inputs();
        let a = Mat::new(&av, 97, 257, 97).unwrap();
        let b = Mat::new(&bv, 257, 513, 257).unwrap();
        // without FMA: every tile shape, the pinned bits
        for c in [product_with(&Scalar::<4, 4>, &a, &b), product_with(&Scalar::<8, 6>, &a, &b), product_with(&Scalar::<6, 4>, &a, &b), product_with(&Scalar::<2, 8>, &a, &b)] {
            assert_eq!(fnv(&c), CROSS_KERNEL_FNV);
        }
        // with FMA: every tile shape, one other set of bits
        let f = product_with(&ScalarFma::<4, 4>, &a, &b);
        assert_eq!(fnv(&f), CROSS_KERNEL_FNV_FMA, "the FMA family's bits: {:#018x}", fnv(&f));
        assert_eq!(fnv(&product_with(&ScalarFma::<8, 6>, &a, &b)), CROSS_KERNEL_FNV_FMA);
        assert_ne!(CROSS_KERNEL_FNV_FMA, CROSS_KERNEL_FNV);
        // the native SIMD kernels: their family's bits (each where this CPU runs it)
        #[cfg(target_arch = "x86_64")]
        if let Some(k) = crate::micro::Avx2Fma::detect() {
            assert_eq!(fnv(&product_with(&k, &a, &b)), CROSS_KERNEL_FNV_FMA, "AVX2+FMA");
        }
        #[cfg(target_arch = "aarch64")]
        assert_eq!(fnv(&product_with(&crate::micro::Neon, &a, &b)), CROSS_KERNEL_FNV_FMA, "NEON");
    }

    /// Every kernel this build has, on every shape and thread count: the oracle and bit-identity across threads.
    #[test]
    fn every_kernel_shapes_and_threads() {
        let mut kernels = vec![Kernel::Scalar];
        #[cfg(target_arch = "x86_64")]
        kernels.extend(crate::micro::Avx2Fma::detect().map(Kernel::Avx2Fma));
        #[cfg(target_arch = "aarch64")]
        kernels.push(Kernel::Neon);
        for k in kernels {
            for &(m, n, k_) in &[(1, 1, 1), (3, 5, 7), (8, 6, 4), (9, 7, 300), (17, 13, 9), (97, 513, 257), (130, 70, 600), (0, 5, 3), (5, 0, 3), (5, 4, 0)] {
                check_on(k, m, n, k_, &[1, 2, 3, 8]);
            }
        }
    }

    #[test]
    fn a_tile_larger_than_the_accumulator_is_refused_without_writing() {
        // (no kernel in the crate has one; the guard keeps a future one from overrunning ACC_LEN)
        let v = vec![1.0; 64];
        let a = Mat::new(&v, 8, 8, 8).unwrap();
        let mut c = vec![7.0; 64];
        let mut s = vec![0.0; scratch_len()];
        assert!(!gemm_cols_with(&crate::micro::Scalar::<16, 8>, &a, &a, &mut c, 8, 0, 8, &mut s));
        assert!(c.iter().all(|&x| x == 7.0));
        assert!(gemm_cols_with(&crate::micro::Scalar::<8, 8>, &a, &a, &mut c, 8, 0, 8, &mut s));
        // (a zero-sized tile, and one whose MR * NR overflows: refused, not a division by zero or a wrap)
        c.fill(7.0);
        assert!(!gemm_cols_with(&crate::micro::Scalar::<0, 4>, &a, &a, &mut c, 8, 0, 8, &mut s));
        assert!(!gemm_cols_with(&crate::micro::Scalar::<4, 0>, &a, &a, &mut c, 8, 0, 8, &mut s));
        assert!(!gemm_cols_with(&Huge, &a, &a, &mut c, 8, 0, 8, &mut s));
        assert!(c.iter().all(|&x| x == 7.0));
    }

    /// A (safe, invalid) kernel whose MR * NR overflows usize.
    #[derive(Clone, Copy)]
    struct Huge;
    impl crate::micro::Micro for Huge {
        const MR: usize = usize::MAX / 2;
        const NR: usize = 3;
        const NAME: &'static str = "huge";
        fn tile(&self, _: usize, _: &[f64], _: &[f64], _: &mut [f64; crate::micro::ACC_LEN]) {
            unreachable!("never called: refused first")
        }
    }

    /// Each kernel's recorded width is its tile's NR, and the partition deals whole NR blocks (the test review E1).
    #[test]
    fn partition_is_in_whole_tiles_of_the_kernel() {
        assert_eq!(Kernel::Scalar.nr(), <Scalar<4, 4> as crate::micro::Micro>::NR);
        #[cfg(target_arch = "x86_64")]
        if let Some(k) = crate::micro::Avx2Fma::detect() {
            assert_eq!(Kernel::Avx2Fma(k).nr(), 6);
        }
        #[cfg(target_arch = "aarch64")]
        assert_eq!(Kernel::Neon.nr(), 6);
        for nr in [4, 6] {
            for n in [0, 1, 5, 6, 7, 12, 13, 100, 1000] {
                for t in 1..9 {
                    for id in 0..t {
                        let (j0, j1) = partition(n, t, id, nr);
                        assert!(j0 == n || j0 % nr == 0, "n={n} t={t} id={id} nr={nr}: starts at {j0}");
                        assert!(j1 == n || j1 % nr == 0, "n={n} t={t} id={id} nr={nr}: ends at {j1}");
                    }
                }
            }
        }
    }

    /// On CI's x86-64 runners the AVX2+FMA kernel must actually run (the test review E2): a runner without it would
    /// otherwise pass every AVX2 assertion by skipping it. (GitHub Actions sets GITHUB_ACTIONS=true itself;
    /// SAGEBRUSH_REQUIRE_AVX2=1 asks for the same anywhere.)
    #[test]
    #[cfg(target_arch = "x86_64")]
    fn avx2_runs_where_required() {
        extern crate std;
        let required = std::env::var("GITHUB_ACTIONS").as_deref() == Ok("true") || std::env::var("SAGEBRUSH_REQUIRE_AVX2").as_deref() == Ok("1");
        if required {
            assert!(crate::micro::Avx2Fma::detect().is_some(), "this x86-64 host lacks AVX2+FMA, so the AVX2 kernel's tests would be skipped");
            assert_eq!(Kernel::selected().name(), "avx2-fma-8x6");
        }
    }

    #[test]
    fn blocks_are_whole_panels() {
        for r in 1..=16 {
            assert!(mc_of(r) % r == 0 && mc_of(r) <= MC && mc_of(r) > 0);
            assert!(nc_of(r) % r == 0 && nc_of(r) <= NC && nc_of(r) > 0);
        }
        assert_eq!(nc_of(6), 510);
    }

    #[test]
    fn selected_kernel_is_recorded() {
        let k = Kernel::selected();
        #[cfg(target_arch = "x86_64")]
        assert_eq!(k.name(), if crate::micro::Avx2Fma::detect().is_some() { "avx2-fma-8x6" } else { "scalar" });
        #[cfg(target_arch = "aarch64")]
        assert_eq!(k.name(), "neon-fma-8x6", "aarch64 selects NEON (engine-nd-neon executes it in CI)");
        assert!(k.nr() > 0);
    }

    #[test]
    fn partition_covers_once() {
        for n in [0, 1, 3, 4, 5, 63, 64, 1000] {
            for t in 1..10 {
                let mut next = 0;
                for id in 0..t {
                    let (j0, j1) = partition(n, t, id, 4);
                    assert!(j0 <= j1 && j1 <= n);
                    if j0 < j1 {
                        assert_eq!(j0, next);
                        next = j1;
                    }
                }
                assert_eq!(next, n);
            }
        }
    }

    #[test]
    fn overflow_and_bad_layouts_are_refused_without_writing() {
        let v = vec![1.0; 16];
        // spans that overflow, near usize::MAX
        assert!(Mat::new(&v, 2, usize::MAX, usize::MAX / 2).is_none());
        assert!(Mat::new(&v, usize::MAX, 2, usize::MAX).is_none());
        assert!(span(1, usize::MAX, 2).is_none());
        assert!(Mat::new(&v, 4, 4, 0).is_none());
        // gemm_cols: a C layout whose span overflows, a short C, a short scratch: false, C untouched
        let a = Mat::new(&v, 4, 4, 4).unwrap();
        let b = Mat::new(&v, 4, 4, 4).unwrap();
        let mut s = vec![0.0; scratch_len()];
        let mut c = vec![7.0; 16];
        assert!(!gemm_cols(&a, &b, &mut c, usize::MAX, 0, 4, &mut s));
        assert!(!gemm_cols(&a, &b, &mut c[..15], 4, 0, 4, &mut s));
        assert!(!gemm_cols(&a, &b, &mut c, 3, 0, 4, &mut s));
        assert!(!gemm_cols(&a, &b, &mut c, 4, 0, 5, &mut s));
        assert!(!gemm_cols(&a, &b, &mut c, 4, 0, 4, &mut s[..10]));
        assert!(c.iter().all(|&x| x == 7.0), "a refused call wrote C");
        // partition near usize::MAX: no panic, ranges within n, beyond-threads ids empty
        for &(n, t, id) in &[(usize::MAX, 3, 2), (usize::MAX, usize::MAX, usize::MAX - 1), (10, 4, 4), (10, 4, 99)] {
            let (j0, j1) = partition(n, t, id, 4);
            assert!(j0 <= j1 && j1 <= n);
        }
        assert_eq!(partition(10, 4, 4, 4), (10, 10));
        assert_eq!(partition(12, 2, 0, 6), (0, 6));
        assert_eq!(partition(12, 2, 1, 6), (6, 12));
    }

    #[test]
    fn refuses_bad_shapes() {
        let v = vec![0.0; 16];
        let a = Mat::new(&v, 4, 4, 4).unwrap();
        let b = Mat::new(&v, 3, 4, 3).unwrap();
        let mut c = vec![0.0; 16];
        assert!(!gemm(&a, &b, &mut c, 1));
        assert!(Mat::new(&v, 4, 5, 4).is_none());
        assert!(Mat::new(&v, 4, 4, 3).is_none());
    }

    fn all_kernels() -> Vec<Kernel> {
        let mut kernels = vec![Kernel::Scalar, Kernel::ScalarFma];
        #[cfg(target_arch = "x86_64")]
        kernels.extend(crate::micro::Avx2Fma::detect().map(Kernel::Avx2Fma));
        #[cfg(target_arch = "aarch64")]
        kernels.push(Kernel::Neon);
        kernels
    }

    /// Overflow before a finite cancellation (audit B157 #1): with h = 2^1023, a 1 x k row holding h, -h, -h at 0,
    /// k-2, k-1 (zeros elsewhere) times a column of ones is -h exactly (as the reference BLAS and NumPy give it).
    /// At k = 258..512 the two -h fall in the second KC block, whose partial sum -2h overflows; that element is
    /// redone scaled. The controls (k <= 257: one -h per block; 513) were already exact. Every kernel, every
    /// thread count, and a 256-column B (NumPy's a @ b of the audit's front-end probe).
    #[test]
    fn an_overflowing_block_sum_that_cancels_is_exact() {
        let h = 2f64.powi(1023);
        for kern in all_kernels() {
            for k in [3usize, 256, 257, 258, 259, 511, 512, 513] {
                let mut av = vec![0.0; k];
                av[0] = h;
                av[k - 2] = -h;
                av[k - 1] = -h;
                for n in [1usize, 256] {
                    let mut bv = vec![0.0; k * n];
                    bv[..k].fill(1.0);
                    let a = Mat::new(&av, 1, k, 1).unwrap();
                    let b = Mat::new(&bv, k, n, k).unwrap();
                    for t in [1, 2, 3] {
                        let mut c = vec![f64::NAN; n];
                        assert!(gemm_on(kern, &a, &b, &mut c, t));
                        assert_eq!(c[0], -h, "{} k={k} n={n} t={t}", kern.name());
                        assert!(c[1..].iter().all(|&x| x.to_bits() == 0), "{} k={k}: the zero columns", kern.name());
                    }
                }
            }
        }
    }

    /// The update form (C := C - A B, LU's and the triangular solves'): C = h, A = [h h], B = [1; 1] gives -h
    /// (the reference BLAS's h - h - h), where the kernel's block sum 2h overflows. A true overflow stays +-Inf,
    /// an Inf or NaN input keeps its natural result, and C's own Inf is left as it was; products that overflow
    /// alone but cancel are exact.
    #[test]
    fn the_update_redoes_an_overflowing_block_and_keeps_true_overflows() {
        let h = 2f64.powi(1023);
        let ones = [1.0, 1.0];
        let b = Mat::new(&ones, 2, 1, 2).unwrap();
        for kern in all_kernels() {
            let mut s = vec![0.0; scratch_len()];
            let mut run = |a: [f64; 2], c0: f64| {
                let a = Mat::new(&a, 1, 2, 1).unwrap();
                let mut c = [c0];
                assert!(kern.gemm_update(&a, &b, &mut c, 1, &mut s));
                c[0]
            };
            assert_eq!(run([h, h], h), -h, "{}", kern.name());
            assert_eq!(run([-h, -h], -h), h, "{}", kern.name());
            // (a true overflow: -h - 2h is below -MAX)
            assert_eq!(run([h, h], -h), f64::NEG_INFINITY, "{}", kern.name());
            // (non-finite inputs: their natural results)
            assert_eq!(run([f64::INFINITY, 1.0], 0.0), f64::NEG_INFINITY);
            assert!(run([f64::INFINITY, f64::NEG_INFINITY], 0.0).is_nan());
            assert!(run([f64::NAN, 1.0], 0.0).is_nan());
            assert_eq!(run([1.0, 1.0], f64::INFINITY), f64::INFINITY);
            // C = A B: h + h overflows exactly, so +Inf stays
            let hh = [h, h];
            let a = Mat::new(&hh, 1, 2, 1).unwrap();
            let mut c = [0.0];
            assert!(kern.gemm_cols(&a, &b, &mut c, 1, 0, 1, &mut s));
            assert_eq!(c[0], f64::INFINITY);
            // products that overflow alone but cancel: (2^600)(2^600) - (2^600)(2^600) + 1 = 1
            let p = 2f64.powi(600);
            let (av, bv) = ([p, -p, 1.0], [p, p, 1.0]);
            let a = Mat::new(&av, 1, 3, 1).unwrap();
            let bb = Mat::new(&bv, 3, 1, 3).unwrap();
            let mut c = [0.0];
            assert!(kern.gemm_cols(&a, &bb, &mut c, 1, 0, 1, &mut s));
            assert_eq!(c[0], 1.0, "{}", kern.name());
        }
    }

    /// A redone block's small terms are not rounded away one by one (review of B157, r0400 #3): rows [h, h, -q x 8]
    /// (q = 2^969) times a column of ones are 2^1024 - 2^972 = 0x1.ffffffffffffep+1023 exactly, NumPy's value; the
    /// redone block's plain p-order sum rounded each -q away against 2h / 2^d and gave +Inf once unscaled.
    #[test]
    fn a_redone_block_keeps_its_small_terms() {
        let (h, q) = (2f64.powi(1023), 2f64.powi(969));
        let want = f64::from_bits(0x7fef_ffff_ffff_fffe);
        assert_eq!(want, 2f64.powi(1023) * (2.0 - 2f64.powi(-51)));
        let (m, k) = (16usize, 10usize);
        let mut av = vec![-q; m * k];
        av[..2 * m].fill(h);
        let bv = vec![1.0; k];
        let a = Mat::new(&av, m, k, m).unwrap();
        let b = Mat::new(&bv, k, 1, k).unwrap();
        for kern in all_kernels() {
            for t in [1, 2, 3] {
                let mut c = vec![f64::NAN; m];
                assert!(gemm_on(kern, &a, &b, &mut c, t));
                assert!(c.iter().all(|&x| x == want), "{} t={t}: {:?}", kern.name(), &c[..2]);
            }
        }
    }

    /// A redone block cancels exactly (review of B157, r0745 #2): rows [p, q, r, -q, -r, -p] (p = 2^535, q = 2^480,
    /// r = 2^425) times a column of 2^600 are exactly 0 (Sage's value; NumPy's NaN is Inf - Inf), for either sign;
    /// the compensated sum lost r 2^600 in its compensation term and gave -Inf. Without the -r the exact value
    /// r 2^600 = 2^1025 overflows: +Inf.
    #[test]
    fn a_redone_block_cancels_exactly() {
        let (p, q, r, b) = (2f64.powi(535), 2f64.powi(480), 2f64.powi(425), 2f64.powi(600));
        let m = 16usize;
        for (row, want) in [(vec![p, q, r, -q, -r, -p], 0.0), (vec![-p, -q, -r, q, r, p], 0.0), (vec![p, q, r, -q, -p], f64::INFINITY)] {
            let k = row.len();
            let av: Vec<f64> = (0..m * k).map(|t| row[t / m]).collect();
            let bv = vec![b; k];
            let a = Mat::new(&av, m, k, m).unwrap();
            let bm = Mat::new(&bv, k, 1, k).unwrap();
            for kern in all_kernels() {
                for t in [1, 2, 3] {
                    let mut c = vec![f64::NAN; m];
                    assert!(gemm_on(kern, &a, &bm, &mut c, t));
                    assert!(c.iter().all(|&x| x == want), "{} t={t} {row:?}: {:?}", kern.name(), &c[..2]);
                }
            }
        }
    }

    /// The screen's checked paths change no finite bits: an update whose C holds one 2^1021 (its first block's C
    /// check fails, the later blocks run checked) and a product whose A holds one 2^1022 (its tiles fail the sums'
    /// check: checked from there on)
    /// give every other element the unchecked run's bits, on every kernel, k across a KC block.
    #[test]
    fn the_checked_paths_keep_the_kernels_bits() {
        let (m, n, k) = (21usize, 13usize, 300usize);
        let mut seed = 77u32;
        let av = seeded(m * k, &mut seed);
        let bv = seeded(k * n, &mut seed);
        let c0 = seeded(m * n, &mut seed);
        let b = Mat::new(&bv, k, n, k).unwrap();
        for kern in all_kernels() {
            let mut s = vec![0.0; scratch_len()];
            let a = Mat::new(&av, m, k, m).unwrap();
            let mut plain = c0.clone();
            assert!(kern.gemm_update(&a, &b, &mut plain, m, &mut s));
            let mut big = c0.clone();
            big[5] = 2f64.powi(1021);
            assert!(kern.gemm_update(&a, &b, &mut big, m, &mut s));
            assert!((0..m * n).filter(|&i| i != 5).all(|i| big[i].to_bits() == plain[i].to_bits()), "{}", kern.name());
            assert!((big[5] / 2f64.powi(1021) - 1.0).abs() <= 1e-15);
            let mut a2 = av.clone();
            a2[3 + 7 * m] = 2f64.powi(1022);
            let a2m = Mat::new(&a2, m, k, m).unwrap();
            let (mut p1, mut p2) = (vec![0.0; m * n], vec![0.0; m * n]);
            assert!(kern.gemm_cols(&a, &b, &mut p1, m, 0, n, &mut s));
            assert!(kern.gemm_cols(&a2m, &b, &mut p2, m, 0, n, &mut s));
            assert!((0..m * n).filter(|&i| i % m != 3).all(|i| p1[i].to_bits() == p2[i].to_bits()), "{}", kern.name());
        }
    }

    /// The sign of a zero sum (the test review's #629 follow-up, mutant N6: a kernel whose accumulators start at -0
    /// instead of +0). Under round-to-nearest -0 + x = x for every x other than -0, so the start value shows
    /// only when every product in an element's sum is -0: here +0 against negatives and -0 against positives,
    /// whole tiles and edges, k across a KC block. A correct kernel's sum is +0 (+0 + -0 = +0; fma likewise).
    /// - Overwrite (C = A B): C starts at +0, so C is +0 whatever the kernel's sign (unobservable there).
    /// - Update (C := C - A B, LU's): C - (+0) keeps C's sign, so a C of -0 stays -0; a -0 sum turns it to +0.
    /// Every kernel this build has gives ScalarFma's bits (the reference), and those are pinned: +0, and C unchanged.
    #[test]
    fn a_sum_of_negative_zero_products_is_positive_zero_on_every_kernel() {
        let mut kernels = vec![Kernel::Scalar, Kernel::ScalarFma];
        #[cfg(target_arch = "x86_64")]
        kernels.extend(crate::micro::Avx2Fma::detect().map(Kernel::Avx2Fma));
        #[cfg(target_arch = "aarch64")]
        kernels.push(Kernel::Neon);
        for &(m, n, k) in &[(1, 1, 1), (8, 6, 3), (4, 4, 2), (13, 7, 5), (97, 13, KC + 3), (5, 4, 0)] {
            for (za, sb) in [(0.0, -1.0), (-0.0, 1.0)] {
                let av = vec![za; m * k];
                let bv: Vec<f64> = (0..k * n).map(|i| sb * (0.75 + i as f64)).collect();
                let a = Mat::new(&av, m, k, m).unwrap();
                let b = Mat::new(&bv, k, n, k.max(1)).unwrap();
                // C at -0, +0 and both (alternating), as LU's update sees it
                let starts: [Vec<f64>; 3] = [vec![-0.0; m * n], vec![0.0; m * n], (0..m * n).map(|i| if i % 3 == 0 { -0.0 } else { 0.0 }).collect()];
                let run = |kern: Kernel| {
                    let mut s = vec![0.0; scratch_len()];
                    let mut out = Vec::new();
                    let mut c = vec![f64::NAN; m * n];
                    assert!(kern.gemm_cols(&a, &b, &mut c, m, 0, n, &mut s));
                    out.push(c);
                    for c0 in &starts {
                        let mut c = c0.clone();
                        assert!(kern.gemm_update(&a, &b, &mut c, m, &mut s));
                        out.push(c);
                    }
                    out
                };
                let bits = |v: &[f64]| v.iter().map(|x| x.to_bits()).collect::<Vec<u64>>();
                let reference = run(Kernel::ScalarFma);
                // the reference itself: C = A B is +0; C - A B is C, sign included
                assert_eq!(bits(&reference[0]), vec![0u64; m * n], "{m}x{n}x{k}: C = A B");
                for (c0, c) in starts.iter().zip(&reference[1..]) {
                    assert_eq!(bits(c), bits(c0), "{m}x{n}x{k}: C - A B");
                }
                for &kern in &kernels {
                    for (r, c) in reference.iter().zip(run(kern)) {
                        assert_eq!(bits(&c), bits(r), "{} {m}x{n}x{k} A = {za:?}: not the reference's bits", kern.name());
                    }
                }
            }
        }
    }
}
