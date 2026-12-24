//! `nmod_mat_mul_wide(n, A, B)` -> [A B]: the product of an r x k and a
//! k x c matrix over Z/n for n past the word-size ops' moduli, 2^63 <= n,
//! at most [`WIDE_MAX_WORDS`] words.  n needn't be prime (the product
//! divides by nothing).
//!
//! n is a `U641` of its L words, the last nonzero.  An entry is L words,
//! low first, below n; a matrix is a `MAT1` of words with L columns for
//! each of its own (r x k L and k x c L), and the reply is the product's
//! r c L words, row-major.
//!
//! Admission is the module's (bin_ops.rs): frame, schemas and domains by
//! views, then one reservation, then the first allocation.  Every loop
//! polls for Stop as `nmod_mat_mul`'s.

use sagebrush_arith::cost::{tally, Family};
use sagebrush_arith::nmod_mat::{mul_wide, wide_peak_bytes, with_fast_product};
use sagebrush_wire::{self as wire, Code, U64s, WireError};

use super::{echelon_decode, fail, reserve, word_at, words, ECH_CHUNK, ECH_SLACK, MAT_MUL_FAST_ALLOWANCE};

pub(super) const MAT_MUL_WIDE: &str = "nmod_mat_mul_wide";

/// The largest modulus, in words (4096 bits).  The setup takes about L^3
/// steps (about 40 ms in wasm32 at this size), so the hosts send a product
/// only past a crossover that grows with L (lib/_sage_ffmat_bin.py
/// _wide_pays, measured up to here: from about 17 x 17 x 17 at 64 words).
pub const WIDE_MAX_WORDS: usize = 64;

/// The request's length for an r x k by k x c product over n of l words:
/// the header (4), the name's length and name (4 + 17), the argument count
/// (4), n (4 + 12 + 8 l) and the two matrices (each 4 + `MAT1` 4 + rows 4 +
/// cols 4 + `U641` 12 + 8 l per entry): 101 + 8 l (1 + r k + k c).  None on
/// an overflow.
pub fn mat_mul_wide_request_len(r: usize, k: usize, c: usize, l: usize) -> Option<usize> {
    r.checked_mul(k)?.checked_add(k.checked_mul(c)?)?.checked_add(1)?.checked_mul(l)?.checked_mul(8)?.checked_add(101)
}

/// The reply's length for an r x c product of l-word entries: 26 + 8 r c l.
/// None on an overflow or a length past a u32 field.
pub fn mat_mul_wide_reply_len(r: usize, c: usize, l: usize) -> Option<usize> {
    wire::ok_u641_len(&[r.checked_mul(c)?.checked_mul(l)?])
}

/// The call's reservation: the larger of the product's peak with the
/// decoded factors ([`wide_peak_bytes`] under [`MAT_MUL_FAST_ALLOWANCE`])
/// and the result with the reply, and [`ECH_SLACK`].  None on an overflow.
pub fn mat_mul_wide_reservation(r: usize, k: usize, c: usize, n: &[u64]) -> Option<u64> {
    let peak = wide_peak_bytes(r, k, c, n, MAT_MUL_FAST_ALLOWANCE)?;
    let result = words(r.checked_mul(c)?.checked_mul(n.len())?)?;
    let reply = u64::try_from(mat_mul_wide_reply_len(r, c, n.len())?).ok()?;
    peak.max(result.checked_add(reply)?).checked_add(ECH_SLACK)
}

/// Every entry of l words below n (allocation-free), polled and counted
/// (Move) about every [`ECH_CHUNK`] words.
fn scan(v: &U64s, n: &[u64]) -> Result<(), WireError> {
    let _phase = sagebrush_interrupt::enter("scan");
    let l = n.len();
    let run = ECH_CHUNK.div_ceil(l);
    let entries = v.count / l;
    let mut i = 0;
    while i < entries {
        let end = entries.min(i.saturating_add(run));
        for e in i..end {
            // (from the top word: decided by the first that differs)
            let less = n.iter().enumerate().rev().find_map(|(w, &y)| {
                let x = v.get(e * l + w);
                (x != y).then_some(x < y)
            });
            if less != Some(true) {
                return Err(fail(Code::Domain, word_at(v.offset, e * l)?, "an entry outside [0, n)"));
            }
        }
        tally(Family::Move, ((end - i) * l) as u64);
        sagebrush_interrupt::check_coarse();
        i = end;
    }
    Ok(())
}

/// A `MAT1` of words whose columns are l for each entry: (rows, entries a
/// row, the words).
fn matrix<'a>(a: wire::Arg<'a>, l: usize) -> Result<(usize, usize, U64s<'a>), WireError> {
    let m = wire::mat1(a, wire::ElemKind::Words, false)?;
    let wire::Elems::Words(v) = m.elems else {
        return Err(fail(Code::Internal, 0, "a words matrix of another kind"));
    };
    if m.cols % l != 0 {
        return Err(fail(Code::Count, a.offset, "a row that is not whole entries"));
    }
    Ok((m.rows, m.cols / l, v))
}

pub(super) fn mat_mul_wide(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    let na = arg(0)?;
    let nv = wire::u641(na)?;
    let l = nv.count;
    if l == 0 || l > WIDE_MAX_WORDS {
        let at = na.offset.checked_add(4).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Count, at, "a modulus length out of the op's range"));
    }
    let mut n = [0u64; WIDE_MAX_WORDS];
    for (x, y) in n.iter_mut().zip(nv.iter()) {
        *x = y;
    }
    let n = &n[..l];
    if n[l - 1] == 0 || (l == 1 && n[0] < 1 << 63) {
        return Err(fail(Code::Domain, word_at(nv.offset, l - 1)?, "n must be at least 2^63, its last word nonzero"));
    }
    let (r, k, va) = matrix(arg(1)?, l)?;
    let bb = arg(2)?;
    let (kb, c, vb) = matrix(bb, l)?;
    if k != kb {
        return Err(fail(Code::Domain, bb.offset, "the factors' inner dimensions differ"));
    }
    scan(&va, n)?;
    scan(&vb, n)?;
    // one reservation of the whole call's bound, before any allocation,
    // held to the end (released on every exit, unwinding too)
    let _r = reserve(MAT_MUL_WIDE, mat_mul_wide_reservation(r, k, c, n))?;
    let (a, b) = (echelon_decode(&va), echelon_decode(&vb));
    let prod = with_fast_product(MAT_MUL_FAST_ALLOWANCE, || {
        let _phase = sagebrush_interrupt::enter("product");
        mul_wide(n, a, b, r, k, c)
    });
    let prod = prod.ok_or(fail(Code::Internal, 0, "too few primes past the reservation"))?;
    let len = mat_mul_wide_reply_len(r, c, l).ok_or(fail(Code::Internal, 0, "a result too large to frame"))?;
    let _phase = sagebrush_interrupt::enter("reply");
    let mut out = Vec::with_capacity(len);
    wire::write_ok_u641_with(&mut out, &[&prod], ECH_CHUNK, |n| {
        tally(Family::Move, n as u64);
        sagebrush_interrupt::check_coarse();
    })?;
    Ok(out)
}

#[cfg(test)]
mod tests;
