//! The binary entry point's ops (`sb_bin_call` here, `call_bin` in Python):
//! SBW1 requests (engine/wire) for GF(p)[x], with coefficients as `U641`
//! words instead of decimal text.
//!
//! - `nmod_poly_mul(p, a, b)` -> [a b];
//! - `nmod_poly_divrem(p, a, b)` -> [q, r], a = q b + r, deg r < deg b;
//! - `nmod_poly_gcd(p, a, b)` -> [the monic gcd];
//! - `nmod_poly_xgcd(p, a, b)` -> [g, s, t], g = s a + t b the monic gcd (a
//!   zero result has no words);
//! - `nmod_poly_subresultants(p, a, b)` -> [row lengths, concatenated coefficients];
//! - `nmod_poly_resultant(p, a, b)` -> [one word, the resultant];
//! - `nmod_echelon(p, M, flags)` -> [pivots, det] or [pivots, det, rows]:
//!   the JSON op's echelon (nmod_ops.rs) on a `MAT1` of words, without its
//!   per-dimension cap (below);
//! - `nmod_mat_mul(p, A, B)` -> [A B]: the product of an r x k and a k x c
//!   `MAT1` of words, row-major (below);
//! - `nmod_mat_mul_wide(n, A, B)` -> [A B]: the same over Z/n for n of
//!   several words, prime or not (bin_ops/mat_mul_wide.rs).
//! - `gf2_mat_pack(A)` -> [packed A], `gf2_mat_mul(c, A, B)` -> [packed A B]
//!   and `gf2_echelon(c, A, flags)` -> the same reply as nmod_echelon.
//!   Packed MAT1 columns count words. The scalar c counts logical columns
//!   in the last matrix. For a product, B's row count gives A's width.
//!
//! p is a typed scalar (a `U641` of one word), prime, below 2^63 (the wide
//! product's n apart).  A
//! polynomial is a `U641` of its coefficients,
//! constant term first, each in [0, p), at least one, the last nonzero
//! (one encoding per polynomial: the caller answers the zero polynomial),
//! at most the op's length cap (the frame for resultants, subresultants and xgcd, otherwise
//! the JSON ops' caps, nmod_ops.rs).
//!
//! Admission follows the wire format's order (S1, S2): the frame and its
//! cap (sagebrush_wire::admit, no allocation), then every argument's
//! schema and domain by views over the request (no allocation), then ONE
//! ledger reservation of the call's closed-form bound at the actual
//! lengths: the decoded inputs, the computation (the closed forms of
//! nmod_ops.rs, evaluated at these lengths instead of at the caps) and the
//! reply (S3), held to the end of the call.  Only then does anything
//! allocate.  Every offset, count and size is computed with checked
//! arithmetic: an overflow is a typed refusal, never a wrap.
//!
//! A failure is an `er` reply (S6) with a code, the request offset and a
//! fixed text: a refused reservation is `Cap`, a failed invariant
//! `Internal`.
//!
//! `nmod_echelon` admits any rows x cols >= 1 whose request fits the frame
//! cap (its request cap is the frame cap): no per-dimension, entry or work
//! ceiling of its own.  `flags` is a U641 scalar, bit 0 `reduced`, bit 1
//! `want_rows`, any other bit refused.  Every entry must be below p (refused,
//! never reduced, as the JSON op does).  The reply is the JSON op's fields
//! as `U641` payloads: the pivot columns, the determinant factor (one word)
//! and, with `want_rows`, every row of the (reduced, if asked) echelon form,
//! row-major.  The scan, the decode and the reply poll for Stop every
//! [`ECH_CHUNK`] words and count their words (Move) after each run.

use sagebrush_arith::cost::{tally, Family};
use sagebrush_arith::nmod::{is_prime, Modulus};
use sagebrush_arith::nmod_mat::{product_peak, with_fast_product, Mat};
use sagebrush_arith::{gf2_mat, nmod_poly, ntt};
use sagebrush_wire::{self as wire, Code, OpSpec, U64s, WireError};

use crate::nmod_ops::{DIV_MAX_LEN, GCD_MAX_LEN, MUL_MAX_LEN};

mod mat_mul_wide;
pub use mat_mul_wide::{mat_mul_wide_reply_len, mat_mul_wide_request_len, mat_mul_wide_reservation, WIDE_MAX_WORDS};
use mat_mul_wide::{mat_mul_wide, MAT_MUL_WIDE};

/// The largest request of an op of `polys` polynomials of at most `len`
/// coefficients: the header, a 32-byte name, the counts and lengths, the
/// scalar p and the polynomials.
/// None on an overflow (then the op admits nothing: see spec).
const fn request_cap(polys: usize, len: usize) -> Option<usize> {
    // the header, name length, name, argument count; a length per
    // argument; the scalar p (tag, count, word)
    let Some(args) = polys.checked_add(1) else { return None };
    let Some(lengths) = args.checked_mul(4) else { return None };
    let Some(frame) = (4 + 4 + wire::OP_NAME_MAX + 4 + 12 + 8).checked_add(lengths) else { return None };
    let Some(words) = len.checked_mul(8) else { return None };
    let Some(poly) = words.checked_add(12) else { return None };
    let Some(all) = poly.checked_mul(polys) else { return None };
    frame.checked_add(all)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Mul,
    Divrem,
    Gcd,
    Xgcd,
    Resultant,
    Subresultants,
}

struct BinOp {
    name: &'static str,
    kind: Kind,
    polys: usize,
    max_len: usize,
}

/// p is below 2^63 for every op.
const MAX_P: u64 = 1 << 63;

// The resultant has a one-word reply and an actual-length reservation.
// Split the available SBW1 bytes equally between its U641 vectors after
// allowing for the framing, scalar and longest op name.
const RESULTANT_MAX_LEN: usize = (wire::FRAME_CAP - request_cap(2, 0).unwrap()) / 16;

// An xgcd's reply has at most la + lb words (bound, below), so it fits
// the frame whenever the request does.
const XGCD_MAX_LEN: usize = RESULTANT_MAX_LEN;

static BIN_OPS: [BinOp; 6] = [
    BinOp { name: "nmod_poly_mul", kind: Kind::Mul, polys: 2, max_len: MUL_MAX_LEN },
    BinOp { name: "nmod_poly_divrem", kind: Kind::Divrem, polys: 2, max_len: DIV_MAX_LEN },
    BinOp { name: "nmod_poly_subresultants", kind: Kind::Subresultants, polys: 2, max_len: RESULTANT_MAX_LEN },
    BinOp { name: "nmod_poly_resultant", kind: Kind::Resultant, polys: 2, max_len: RESULTANT_MAX_LEN },
    BinOp { name: "nmod_poly_xgcd", kind: Kind::Xgcd, polys: 2, max_len: XGCD_MAX_LEN },
    BinOp { name: "nmod_poly_gcd", kind: Kind::Gcd, polys: 2, max_len: GCD_MAX_LEN },
];

// every op's request cap is below the frame cap (S1)
const _: () = {
    let mut i = 0;
    while i < BIN_OPS.len() {
        assert!(matches!(request_cap(BIN_OPS[i].polys, BIN_OPS[i].max_len), Some(c) if c <= wire::FRAME_CAP));
        i += 1;
    }
};

fn find(name: &str) -> Option<&'static BinOp> {
    BIN_OPS.iter().find(|o| o.name == name)
}

fn spec(name: &str) -> Option<OpSpec> {
    if name == GF2_PACK {
        return Some(OpSpec { min_args: 1, max_args: 1, request_cap: wire::FRAME_CAP });
    }
    if matches!(name, ECHELON | MAT_MUL | MAT_MUL_WIDE | GF2_MUL | GF2_ECH) {
        return Some(OpSpec { min_args: 3, max_args: 3, request_cap: wire::FRAME_CAP });
    }
    if name == POWMOD {
        return Some(OpSpec { min_args: 4, max_args: 4, request_cap: request_cap(3, POWMOD_MAX_LEN)? });
    }
    if name == IRRED {
        return Some(OpSpec { min_args: 2, max_args: 2, request_cap: request_cap(1, IRRED_MAX_LEN)? });
    }
    // (an overflow, excluded at compile time above, would leave the op
    // without a spec: refused, never admitted with a wrong cap)
    let o = find(name)?;
    let args = o.polys.checked_add(1)?;
    Some(OpSpec { min_args: args, max_args: args, request_cap: request_cap(o.polys, o.max_len)? })
}

fn fail(code: Code, offset: u64, what: &'static str) -> WireError {
    WireError { code, offset, what }
}

/// base + 8 i, the offset of word i of a payload: checked (an overflow is
/// a failed invariant, as the words are in the request).
fn word_at(base: u64, i: usize) -> Result<u64, WireError> {
    u64::try_from(i)
        .ok()
        .and_then(|i| i.checked_mul(8))
        .and_then(|x| base.checked_add(x))
        .ok_or(fail(Code::Internal, 0, "a word offset past u64"))
}

/// One polynomial argument, validated in place (no allocation): 1 to
/// `max` coefficients, each below p, the last nonzero.
fn poly_view(a: wire::Arg<'_>, max: usize, p: u64) -> Result<U64s<'_>, WireError> {
    let v = wire::u641(a)?;
    if v.count == 0 || v.count > max {
        let at = a.offset.checked_add(4).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Count, at, "a polynomial length out of the op's range"));
    }
    for (i, c) in v.iter().enumerate() {
        if c >= p {
            return Err(fail(Code::Domain, word_at(v.offset, i)?, "a coefficient outside [0, p)"));
        }
    }
    let last = v.count.checked_sub(1).ok_or(fail(Code::Internal, 0, "an empty polynomial past its check"))?;
    if v.get(last) == 0 {
        return Err(fail(Code::Domain, word_at(v.offset, last)?, "a leading coefficient of zero"));
    }
    Ok(v)
}

/// Bytes of the transform tables and buffers for products up to `len`
/// (0: none): 96 N for at most three tables and 32 N for one product's
/// buffers, N the padded length (nmod_ops.rs).
fn tables(len: usize) -> Option<u64> {
    if len == 0 {
        return Some(0);
    }
    u64::try_from(len.checked_next_power_of_two()?).ok()?.checked_mul(128)
}

fn words(n: usize) -> Option<u64> {
    u64::try_from(n).ok()?.checked_mul(8)
}

/// The call's closed-form memory bound at these lengths (S2, S3): the
/// decoded inputs, the computation and the reply.
fn bound(kind: Kind, la: usize, lb: usize) -> Option<u64> {
    let inputs = words(la.checked_add(lb)?)?;
    let (compute, reply) = match kind {
        // the product (at most la + lb - 1 words) and the tables
        Kind::Mul => {
            let lc = la.checked_add(lb)?.checked_sub(1)?;
            (words(lc)?.checked_add(tables(nmod_poly::mul_table_len(la, lb))?)?, wire::ok_u641_len(&[lc])?)
        }
        // the copies and Newton's polynomials, 8 (la + lb + 4 ql), and
        // the tables; q has ql words and r fewer than lb
        Kind::Divrem => {
            // (la >= lb >= 1, admitted)
            let ql = la.checked_add(1)?.checked_sub(lb)?;
            let newton = words(la.checked_add(lb)?.checked_add(ql.checked_mul(4)?)?)?;
            (newton.checked_add(tables(nmod_poly::divrem_table_len(la, lb))?)?, wire::ok_u641_len(&[ql, lb])?)
        }
        // the half-gcd's polynomials (or Euclid's monic result) and the
        // tables, plus 4 KiB (nmod_ops.rs GCD_PEAK); the gcd is at most
        // min(la, lb) words, the resultant just one
        Kind::Subresultants => {
            // One row of at most j+1 words per index. Allow for row
            // headers, working copies and the two flattened vectors.
            let d = la.min(lb).checked_sub(1)?;
            let count = d.checked_mul(d.checked_add(1)?)? / 2;
            let reply = wire::ok_u641_len(&[d, count])?;
            if reply > wire::FRAME_CAP {
                return None;
            }
            let extra = words(count)?.checked_mul(2)?.checked_add(words(d)?.checked_mul(20)?)?;
            (extra.checked_add(4096)?, reply)
        }
        // with d = deg g, g has d + 1 words, s at most lb - d - 1 and t at
        // most la - d - 1 (or 0 and 1, when g is an input): together at
        // most la + lb
        Kind::Xgcd => {
            let frames = nmod_poly::xgcd_frame_bytes(la, lb)?;
            let reply = wire::ok_u641_len(&[la, lb, 0])?;
            if reply > wire::FRAME_CAP {
                return None;
            }
            (frames.checked_add(tables(nmod_poly::xgcd_table_len(la, lb))?)?.checked_add(4096)?, reply)
        }
        Kind::Gcd | Kind::Resultant => {
            let frames = nmod_poly::gcd_frame_bytes(la, lb)?;
            let out = if kind == Kind::Resultant { 1 } else { la.min(lb) };
            (frames.checked_add(tables(nmod_poly::gcd_table_len(la, lb))?)?.checked_add(4096)?, wire::ok_u641_len(&[out])?)
        }
    };
    inputs.checked_add(compute)?.checked_add(u64::try_from(reply).ok()?)
}

/// The reservation of a call of `op` on polynomials of la and lb
/// coefficients, as admitted (the peak tests' bound): None for an unknown
/// op or an overflow.
pub fn reservation(op: &str, la: usize, lb: usize) -> Option<u64> {
    bound(find(op)?.kind, la, lb)
}

/// The decoded words of a validated view, into a vector of exactly that
/// capacity (inside the call's reservation).
fn decode(v: &U64s) -> Vec<u64> {
    let mut out = Vec::with_capacity(v.count);
    out.extend(v.iter());
    out
}

/// One binary call: the reply bytes (ok or er), never a panic on any
/// input (an interrupt unwinds, as for every entry point).
pub fn call_bin(req: &[u8]) -> Vec<u8> {
    match run(req) {
        Ok(r) => r,
        Err(e) => wire::error_reply(&e),
    }
}

fn run(req: &[u8]) -> Result<Vec<u8>, WireError> {
    run_with(req, wire::FRAME_CAP)
}

/// [`run`] with an explicit frame cap (the tests' boundary at a small cap).
fn run_with(req: &[u8], frame_cap: usize) -> Result<Vec<u8>, WireError> {
    // S1: the frame, allocation-free
    let f = wire::admit_with(req, spec, u64::try_from(usize::MAX).unwrap_or(u64::MAX), frame_cap)?;
    if f.op == GF2_PACK {
        return gf2_pack(&f);
    }
    if f.op == ECHELON || f.op == GF2_ECH {
        return echelon(&f);
    }
    if f.op == MAT_MUL || f.op == GF2_MUL {
        return mat_mul(&f);
    }
    if f.op == MAT_MUL_WIDE {
        return mat_mul_wide(&f);
    }
    if f.op == POWMOD {
        return powmod(&f);
    }
    if f.op == IRRED {
        return irreducible(&f);
    }
    let op = find(f.op).ok_or(fail(Code::Internal, 0, "an admitted op without a row"))?;
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    // S2 pass 2: every schema and domain, allocation-free
    let pa = arg(0)?;
    let p = wire::scalar(pa)?;
    if p >= MAX_P || !is_prime(p) {
        // (at p's word: the tag and count come first)
        let at = pa.offset.checked_add(12).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Domain, at, "p must be a prime below 2^63"));
    }
    let a = poly_view(arg(1)?, op.max_len, p)?;
    let b = poly_view(arg(2)?, op.max_len, p)?;
    let (la, lb) = (a.count, b.count);
    if op.kind == Kind::Divrem && la < lb {
        // (the quotient is 0 and the remainder a: the caller's answer)
        return Err(fail(Code::Domain, arg(1)?.offset, "a dividend shorter than the divisor"));
    }
    // S2/S3: one reservation of the whole call's bound, before any
    // allocation
    let need = bound(op.kind, la, lb).ok_or(fail(Code::Cap, 0, "a memory bound too large"))?;
    let _r = sagebrush_ledger::reserve(op.name, need).map_err(|e| match e {
        sagebrush_ledger::EngineError::Memory(_) => fail(Code::Cap, 0, "the call's memory reservation was refused"),
        sagebrush_ledger::EngineError::Internal(_) => fail(Code::Internal, 0, "the ledger failed an invariant"),
    })?;
    let m = Modulus::new(p);
    let a = decode(&a);
    let b = decode(&b);
    let mut third = None;
    let results: (Vec<u64>, Option<Vec<u64>>) = match op.kind {
        Kind::Mul => {
            let len = nmod_poly::mul_table_len(a.len(), b.len());
            let c = if len == 0 {
                nmod_poly::mul(&a, &b, &m)
            } else {
                let lt = ntt::LocalTables::new(&m, len);
                nmod_poly::mul_in(&a, &b, &m, &lt)
            };
            drop((a, b));
            (c, None)
        }
        Kind::Divrem => {
            let len = nmod_poly::divrem_table_len(a.len(), b.len());
            let (q, r) = if len == 0 {
                nmod_poly::divrem(&a, &b, &m)
            } else {
                let lt = ntt::LocalTables::new(&m, len);
                nmod_poly::divrem_in(&a, &b, &m, &lt)
            };
            drop((a, b));
            (nmod_poly::trim(q), Some(nmod_poly::trim(r)))
        }
        Kind::Subresultants => {
            let rows = nmod_poly::subresultants(a, b, &m);
            let mut lengths = Vec::with_capacity(rows.len());
            let mut coeffs = Vec::with_capacity(rows.iter().map(|(_, r)| r.len()).sum());
            for (_, row) in rows {
                sagebrush_interrupt::check();
                lengths.push(row.len() as u64);
                coeffs.extend(row);
            }
            (lengths, Some(coeffs))
        }
        Kind::Xgcd => {
            let len = nmod_poly::xgcd_table_len(a.len(), b.len());
            let lt = (len != 0).then(|| ntt::LocalTables::new(&m, len));
            let (g, s, t) = nmod_poly::xgcd_owned(a, b, &m, lt.as_ref());
            third = Some(t);
            (g, Some(s))
        }
        Kind::Resultant => (vec![crate::nmod_ops::resultant(&m, a, b)], None),
        Kind::Gcd => {
            let len = nmod_poly::gcd_table_len(a.len(), b.len());
            let g = if len == 0 {
                nmod_poly::gcd_classical(a, b, &m)
            } else {
                let lt = ntt::LocalTables::new(&m, len);
                nmod_poly::gcd_in(a, b, &m, &lt)
            };
            (g, None)
        }
    };
    // S3: the reply at its exact length, within the reservation's bound
    let (x, y) = (&results.0[..], results.1.as_deref());
    let refs: [&[u64]; 3] = [x, y.unwrap_or(&[]), third.as_deref().unwrap_or(&[])];
    let n = 1 + usize::from(y.is_some()) + usize::from(third.is_some());
    let counts = refs.map(<[u64]>::len);
    let len = wire::ok_u641_len(&counts[..n]).ok_or(fail(Code::Internal, 0, "a result too large to frame"))?;
    let mut out = Vec::with_capacity(len);
    wire::write_ok_u641(&mut out, &refs[..n])?;
    Ok(out)
}

// ---------------------------------------------------------------- echelon

/// The frame cap, for the hosts' checks before they assemble a request.
pub const FRAME_CAP: usize = wire::FRAME_CAP;

const ECHELON: &str = "nmod_echelon";

/// The words the echelon's scan, decode and reply handle between two Stop
/// polls (and two Move tallies).
pub const ECH_CHUNK: usize = 4096;

/// The fixed slack of the echelon's reservation: the allocator's rounding
/// and the call's small allocations (the progress phases, the Poll).
const ECH_SLACK: u64 = 4096;

/// `nmod_echelon`'s request length for an r x c matrix: the header (4), the
/// name's length and name (4 + 12), the argument count (4), p (4 + 12 + 8),
/// the matrix (4 + `MAT1` 4 + r 4 + c 4 + `U641` 12 + 8 E) and the flags
/// (4 + 12 + 8): 100 + 8 E.  None on an overflow.
pub fn echelon_request_len(rows: usize, cols: usize) -> Option<usize> {
    rows.checked_mul(cols)?.checked_mul(8)?.checked_add(100)
}

/// `nmod_echelon`'s reply length for k pivots of an r x c matrix: the ok
/// header (10), the pivots (16 + 8 k), the det (24) and, with `want_rows`,
/// the rows (16 + 8 E).  None on an overflow or a length past a u32 field.
pub fn echelon_reply_len(rows: usize, cols: usize, k: usize, want_rows: bool) -> Option<usize> {
    let e = rows.checked_mul(cols)?;
    if want_rows {
        wire::ok_u641_len(&[k, 1, e])
    } else {
        wire::ok_u641_len(&[k, 1])
    }
}

/// The echelon's reservation for an r x c matrix, a conservative sum of
/// what the call allocates, by phase:
/// - the decoded matrix, which is the working matrix (eliminated in place):
///   8 E;
/// - the elimination's accumulators (nmod_mat's `Acc`, 16 c + 8 c) and its
///   row update's partial sums on the u128 route (at most 8 c, one row at a
///   time): 32 c;
/// - the pivots, allocated once at exactly min(r, c) (w min(r, c), w the
///   usize's bytes), and their copy as words for the reply (8 min(r, c):
///   in place where usize is 64 bits, a new vector on wasm32);
/// - the last block's copy of its pivots: at most 32 w;
/// - the reply at min(r, c) pivots;
/// - [`ECH_SLACK`].
///
/// None on an overflow.
pub fn echelon_reservation(rows: usize, cols: usize, want_rows: bool) -> Option<u64> {
    let kappa = rows.min(cols);
    let w = u64::try_from(core::mem::size_of::<usize>()).ok()?;
    let matrix = words(rows.checked_mul(cols)?)?;
    let acc = u64::try_from(cols).ok()?.checked_mul(32)?;
    let pivots = u64::try_from(kappa).ok()?.checked_mul(w.checked_add(8)?)?;
    let block = w.checked_mul(32)?;
    let reply = u64::try_from(echelon_reply_len(rows, cols, kappa, want_rows)?).ok()?;
    matrix.checked_add(acc)?.checked_add(pivots)?.checked_add(block)?.checked_add(reply)?.checked_add(ECH_SLACK)
}

/// Every word of a validated view below p (S4, allocation-free), polled
/// and counted (Move) after each run of [`ECH_CHUNK`] words.
fn echelon_scan(v: &U64s, p: u64) -> Result<(), WireError> {
    let _phase = sagebrush_interrupt::enter("scan");
    let mut i = 0;
    while i < v.count {
        let end = v.count.min(i.saturating_add(ECH_CHUNK));
        for j in i..end {
            if v.get(j) >= p {
                return Err(fail(Code::Domain, word_at(v.offset, j)?, "an entry outside [0, p)"));
            }
        }
        tally(Family::Move, (end - i) as u64);
        sagebrush_interrupt::check_coarse();
        i = end;
    }
    Ok(())
}

/// The decoded words, into a vector of exactly that capacity (inside the
/// reservation), polled and counted after each run.
fn echelon_decode(v: &U64s) -> Vec<u64> {
    let _phase = sagebrush_interrupt::enter("decode");
    let mut out = Vec::with_capacity(v.count);
    let mut i = 0;
    while i < v.count {
        let end = v.count.min(i.saturating_add(ECH_CHUNK));
        out.extend((i..end).map(|j| v.get(j)));
        tally(Family::Move, (end - i) as u64);
        sagebrush_interrupt::check_coarse();
        i = end;
    }
    out
}

const GF2_PACK: &str = "gf2_mat_pack";
const GF2_MUL: &str = "gf2_mat_mul";
const GF2_ECH: &str = "gf2_echelon";

fn bit_columns(width: u64) -> Result<usize, WireError> {
    usize::try_from(width).map_err(|_| fail(Code::Domain, 0, "column count out of range"))
}

// Validate before reserving. A set padding bit in the left factor could
// address a nonexistent row of the right factor in the naive product.
fn bit_scan(v: &U64s, stride: usize, cols: usize) -> Result<(), WireError> {
    if stride != cols.div_ceil(64) {
        return Err(fail(Code::Domain, v.offset, "wrong packed row width"));
    }
    if cols % 64 != 0 {
        for (i, j) in (stride - 1..v.count).step_by(stride).enumerate() {
            if i % ECH_CHUNK == 0 {
                sagebrush_interrupt::check_coarse();
            }
            if v.get(j) >> (cols % 64) != 0 {
                return Err(fail(Code::Domain, word_at(v.offset, j)?, "nonzero row padding"));
            }
        }
        tally(Family::Move, (v.count / stride) as u64);
    }
    Ok(())
}

fn gf2_pack(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = f.arg(0).ok_or(fail(Code::Internal, 0, "an admitted argument missing"))?;
    let a = wire::mat1(arg, wire::ElemKind::Words, false)?;
    let wire::Elems::Words(v) = a.elems else {
        return Err(fail(Code::Internal, 0, "a words matrix of another kind"));
    };
    echelon_scan(&v, 2)?;
    let cap = fail(Code::Cap, 0, "a memory bound too large");
    let n = a.rows.checked_mul(a.cols.div_ceil(64)).ok_or(cap)?;
    let len = wire::ok_u641_len(&[n]).ok_or(cap)?;
    let need = words(n).and_then(|w| w.checked_add(len as u64)).and_then(|w| w.checked_add(ECH_SLACK)).ok_or(cap)?;
    let _r = reserve_matrix(GF2_PACK, need)?;
    let data = gf2_mat::Mat::pack(a.rows, a.cols, |i| v.get(i)).into_words();
    product_reply(len, &data)
}

fn echelon(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    // S2: every schema and domain, allocation-free
    let pa = arg(0)?;
    let scalar = wire::scalar(pa)?;
    let packed = f.op == GF2_ECH;
    let p = if packed { 2 } else { scalar };
    if p >= MAX_P || !is_prime(p) {
        let at = pa.offset.checked_add(12).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Domain, at, "p must be a prime below 2^63"));
    }
    let fa = arg(2)?;
    let flags = wire::scalar(fa)?;
    if flags & !3 != 0 {
        let at = fa.offset.checked_add(12).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Domain, at, "an unknown flag bit"));
    }
    let (reduced, want_rows) = (flags & 1 != 0, flags & 2 != 0);
    let mat = wire::mat1(arg(1)?, wire::ElemKind::Words, false)?;
    let wire::Elems::Words(v) = mat.elems else {
        return Err(fail(Code::Internal, 0, "a words matrix of another kind"));
    };
    let rows = mat.rows;
    let cols = if packed { bit_columns(scalar)? } else { mat.cols };
    if packed {
        bit_scan(&v, mat.cols, cols)?;
        if rows.checked_mul(cols).is_none_or(|n| n > isize::MAX as usize / 8) {
            return Err(fail(Code::Cap, 0, "an expanded matrix too large"));
        }
    } else {
        echelon_scan(&v, p)?;
    }
    // S2/S3: one reservation of the whole call's bound, before any
    // allocation, held to the end (released on every exit, unwinding too)
    let need = echelon_reservation(rows, cols, want_rows).ok_or(fail(Code::Cap, 0, "a memory bound too large"))?;
    let _r = reserve_matrix(if packed { GF2_ECH } else { ECHELON }, need)?;
    let d = if packed {
        // Expand directly into the echelon workspace, one row word at a time.
        let mut d = Vec::with_capacity(rows * cols);
        for i in 0..v.count {
            let w = v.get(i);
            let bits = (cols - (i % mat.cols) * 64).min(64);
            d.extend((0..bits).map(|j| (w >> j) & 1));
            if i % (ECH_CHUNK / 64) == 0 {
                sagebrush_interrupt::check_coarse();
            }
        }
        tally(Family::Move, d.len() as u64);
        d
    } else {
        echelon_decode(&v)
    };
    let mut a = Mat { rows, cols, m: Modulus::new(p), d };
    let (piv, det) = a.echelon(reduced, true);
    let piv: Vec<u64> = piv.into_iter().map(|c| c as u64).collect();
    // S3: the reply at its exact length, within the reservation's bound
    let len = echelon_reply_len(rows, cols, piv.len(), want_rows).ok_or(fail(Code::Internal, 0, "a result too large to frame"))?;
    let _phase = sagebrush_interrupt::enter("reply");
    let mut out = Vec::with_capacity(len);
    let det = [det];
    let results: [&[u64]; 3] = [&piv, &det, &a.d];
    let n = if want_rows { 3 } else { 2 };
    wire::write_ok_u641_with(&mut out, &results[..n], ECH_CHUNK, |k| {
        tally(Family::Move, k as u64);
        sagebrush_interrupt::check_coarse();
    })?;
    Ok(out)
}

// ---------------------------------------------------------------- product

const MAT_MUL: &str = "nmod_mat_mul";

/// The allowance, in words, that `nmod_mat_mul` gives the product's fast
/// route for its workspace beyond the classical product's
/// (sagebrush_arith::nmod_mat::with_fast_product): a fixed constant, so that
/// whether a product takes the fast route depends on its shape and its
/// prime alone, never on the memory free when it runs.  2^24 words (128
/// MiB) admits the fast route's extra words up to about 2600 x 2600 x 2600;
/// a larger product whose plan is fast runs classical.
pub const MAT_MUL_FAST_ALLOWANCE: u64 = 1 << 24;

/// `nmod_mat_mul`'s request length for an r x k by k x c product: the header
/// (4), the name's length and name (4 + 12), the argument count (4), p (4 +
/// 12 + 8) and the two matrices (each 4 + `MAT1` 4 + rows 4 + cols 4 + `U641`
/// 12 + 8 per entry): 104 + 8 (r k + k c).  None on an overflow.
pub fn mat_mul_request_len(r: usize, k: usize, c: usize) -> Option<usize> {
    r.checked_mul(k)?.checked_add(k.checked_mul(c)?)?.checked_mul(8)?.checked_add(104)
}

/// `nmod_mat_mul`'s reply length for an r x c product: the ok header (10) and
/// the entries (16 + 8 r c).  None on an overflow or a length past a u32
/// field.
pub fn mat_mul_reply_len(r: usize, c: usize) -> Option<usize> {
    wire::ok_u641_len(&[r.checked_mul(c)?])
}

/// `nmod_mat_mul`'s reservation for an r x k by k x c product over p: the
/// decoded factors (8 (r k + k c)), the product's peak under
/// [`MAT_MUL_FAST_ALLOWANCE`] (its result included:
/// sagebrush_arith::nmod_mat::product_peak, the decision `Mat::mul` makes),
/// the reply and [`ECH_SLACK`]. For p = 2 the inputs and product are
/// bit-packed, with tables and an unpacked result for the wire writer.
/// None on an overflow.
pub fn mat_mul_reservation(r: usize, k: usize, c: usize, p: u64) -> Option<u64> {
    if p == 2 {
        let packed = gf2_mat::product_words(r, k, c, MAT_MUL_FAST_ALLOWANCE)?;
        let work = words(packed.checked_add(r.checked_mul(c)?)?)?;
        return work.checked_add(u64::try_from(mat_mul_reply_len(r, c)?).ok()?)?.checked_add(ECH_SLACK);
    }
    let inputs = words(r.checked_mul(k)?.checked_add(k.checked_mul(c)?)?)?;
    let (peak, _) = product_peak(r, k, c, &Modulus::new(p), MAT_MUL_FAST_ALLOWANCE)?;
    let reply = u64::try_from(mat_mul_reply_len(r, c)?).ok()?;
    inputs.checked_add(peak.checked_mul(8)?)?.checked_add(reply)?.checked_add(ECH_SLACK)
}

fn mat_mul(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    // S2: every schema and domain, allocation-free
    let pa = arg(0)?;
    let scalar = wire::scalar(pa)?;
    let packed = f.op == GF2_MUL;
    let p = if packed { 2 } else { scalar };
    if p >= MAX_P || !is_prime(p) {
        let at = pa.offset.checked_add(12).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Domain, at, "p must be a prime below 2^63"));
    }
    let ma = wire::mat1(arg(1)?, wire::ElemKind::Words, false)?;
    let wire::Elems::Words(va) = ma.elems else {
        return Err(fail(Code::Internal, 0, "a words matrix of another kind"));
    };
    let bb = arg(2)?;
    let mb = wire::mat1(bb, wire::ElemKind::Words, false)?;
    let wire::Elems::Words(vb) = mb.elems else {
        return Err(fail(Code::Internal, 0, "a words matrix of another kind"));
    };
    if packed {
        let (r, k, c) = (ma.rows, mb.rows, bit_columns(scalar)?);
        bit_scan(&va, ma.cols, k)?;
        bit_scan(&vb, mb.cols, c)?;
        let cap = fail(Code::Cap, 0, "a memory bound too large");
        let len = mat_mul_reply_len(r, mb.cols).ok_or(cap)?;
        if len > isize::MAX as usize {
            return Err(cap);
        }
        let work = gf2_mat::product_words(r, k, c, MAT_MUL_FAST_ALLOWANCE).and_then(words).ok_or(cap)?;
        let need = work.checked_add(len as u64).and_then(|w| w.checked_add(ECH_SLACK)).ok_or(cap)?;
        let _r = reserve_matrix(GF2_MUL, need)?;
        let decode_bits = |rows, cols, view| {
            gf2_mat::Mat::from_words(rows, cols, echelon_decode(view))
                .ok_or(fail(Code::Internal, 0, "invalid validated matrix"))
        };
        let a = decode_bits(r, k, &va)?;
        let b = decode_bits(k, c, &vb)?;
        let entries = {
            let _phase = sagebrush_interrupt::enter("product");
            a.mul(&b, MAT_MUL_FAST_ALLOWANCE).into_words()
        };
        return product_reply(len, &entries);
    }
    if ma.cols != mb.rows {
        return Err(fail(Code::Domain, bb.offset, "the factors' inner dimensions differ"));
    }
    let (r, k, c) = (ma.rows, ma.cols, mb.cols);
    echelon_scan(&va, p)?;
    echelon_scan(&vb, p)?;
    // S2/S3: one reservation of the whole call's bound, before any
    // allocation, held to the end (released on every exit, unwinding too)
    let need = mat_mul_reservation(r, k, c, p).ok_or(fail(Code::Cap, 0, "a memory bound too large"))?;
    let _r = reserve_matrix(MAT_MUL, need)?;
    let entries = if p == 2 {
        let (a, b) = {
            let _phase = sagebrush_interrupt::enter("decode");
            (gf2_mat::Mat::pack(r, k, |i| va.get(i)), gf2_mat::Mat::pack(k, c, |i| vb.get(i)))
        };
        let _phase = sagebrush_interrupt::enter("product");
        a.mul(&b, MAT_MUL_FAST_ALLOWANCE).unpack()
    } else {
        let m = Modulus::new(p);
        let a = Mat { rows: r, cols: k, m, d: echelon_decode(&va) };
        let b = Mat { rows: k, cols: c, m, d: echelon_decode(&vb) };
        with_fast_product(MAT_MUL_FAST_ALLOWANCE, || {
            let _phase = sagebrush_interrupt::enter("product");
            a.mul(&b).d
        })
    };
    // S3: the reply at its exact length, within the reservation's bound
    let len = mat_mul_reply_len(r, c).ok_or(fail(Code::Internal, 0, "a result too large to frame"))?;
    product_reply(len, &entries)
}

fn reserve_matrix(op: &'static str, need: u64) -> Result<sagebrush_ledger::Reservation, WireError> {
    sagebrush_ledger::reserve(op, need).map_err(|e| match e {
        sagebrush_ledger::EngineError::Memory(_) => fail(Code::Cap, 0, "the call's memory reservation was refused"),
        sagebrush_ledger::EngineError::Internal(_) => fail(Code::Internal, 0, "the ledger failed an invariant"),
    })
}

fn product_reply(len: usize, entries: &[u64]) -> Result<Vec<u8>, WireError> {
    let _phase = sagebrush_interrupt::enter("reply");
    let mut out = Vec::with_capacity(len);
    let results: [&[u64]; 1] = [entries];
    wire::write_ok_u641_with(&mut out, &results, ECH_CHUNK, |n| {
        tally(Family::Move, n as u64);
        sagebrush_interrupt::check_coarse();
    })?;
    Ok(out)
}

// ---------------------------------------------------------------- powmod, irreducibility

const POWMOD: &str = "nmod_poly_powmod";
const IRRED: &str = "nmod_poly_is_irreducible";

/// `nmod_poly_powmod(p, a, e, f)` -> [a^e mod f]: a and f polynomials of at
/// most this many coefficients, e at most [`POWMOD_MAX_EXP`] words.
pub const POWMOD_MAX_LEN: usize = 1 << 14;
/// The exponent's words (4096 bits), little-endian, at least one.
pub const POWMOD_MAX_EXP: usize = 64;
/// `nmod_poly_is_irreducible(p, f)` -> [1 or 0]: f of at most this many
/// coefficients (degree 4095): Rabin's test is deg f Frobenius steps.
pub const IRRED_MAX_LEN: usize = 1 << 12;

/// The working polynomials of products and reductions modulo f, f of lf
/// coefficients, at any one time, counted by capacity: the modulus (f and
/// its inverse series, 2 lf), the inverse series' Newton steps, the
/// operands and the product (under 2 lf) and the reduction's quotient,
/// product and difference: at most 24 lf words, plus 1024 words for the
/// classical routes' small vectors.
fn modulus_words(lf: usize) -> Option<u64> {
    words(lf.checked_mul(24)?.checked_add(1024)?)
}

/// The tables for every product of the call: one set at 2 lf points serves
/// every shorter transform (ntt::LocalTables), plus one product's buffers.
fn modulus_tables(lf: usize) -> Option<u64> {
    tables(lf.checked_mul(2)?)
}

/// `nmod_poly_powmod`'s reservation for a of la, e of le words and f of lf
/// coefficients: the decoded inputs, the working polynomials, the tables
/// and the reply (at most lf - 1 words).  None on an overflow.
pub fn powmod_reservation(la: usize, le: usize, lf: usize) -> Option<u64> {
    let inputs = words(la.checked_add(le)?.checked_add(lf)?)?;
    let reply = u64::try_from(wire::ok_u641_len(&[lf.saturating_sub(1)])?).ok()?;
    inputs.checked_add(modulus_words(lf)?)?.checked_add(modulus_tables(lf)?)?.checked_add(reply)
}

/// `nmod_poly_is_irreducible`'s reservation for f of lf coefficients: the
/// decoded input, the working polynomials, the gcd's frames (one gcd at a
/// time), the tables and the one-word reply.  None on an overflow.
pub fn irreducible_reservation(lf: usize) -> Option<u64> {
    let inputs = words(lf)?;
    let gcd = nmod_poly::gcd_frame_bytes(lf, lf)?.checked_add(4096)?;
    let reply = u64::try_from(wire::ok_u641_len(&[1])?).ok()?;
    inputs.checked_add(modulus_words(lf)?)?.checked_add(gcd)?.checked_add(modulus_tables(lf)?)?.checked_add(reply)
}

fn reserve(op: &'static str, need: Option<u64>) -> Result<sagebrush_ledger::Reservation, WireError> {
    let need = need.ok_or(fail(Code::Cap, 0, "a memory bound too large"))?;
    sagebrush_ledger::reserve(op, need).map_err(|e| match e {
        sagebrush_ledger::EngineError::Memory(_) => fail(Code::Cap, 0, "the call's memory reservation was refused"),
        sagebrush_ledger::EngineError::Internal(_) => fail(Code::Internal, 0, "the ledger failed an invariant"),
    })
}

fn prime_arg(pa: wire::Arg<'_>) -> Result<u64, WireError> {
    let p = wire::scalar(pa)?;
    if p >= MAX_P || !is_prime(p) {
        let at = pa.offset.checked_add(12).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Domain, at, "p must be a prime below 2^63"));
    }
    Ok(p)
}

fn reply_one(r: &[u64]) -> Result<Vec<u8>, WireError> {
    let len = wire::ok_u641_len(&[r.len()]).ok_or(fail(Code::Internal, 0, "a result too large to frame"))?;
    let mut out = Vec::with_capacity(len);
    wire::write_ok_u641(&mut out, &[r])?;
    Ok(out)
}

fn powmod(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    // S2: every schema and domain, allocation-free
    let p = prime_arg(arg(0)?)?;
    let a = poly_view(arg(1)?, POWMOD_MAX_LEN, p)?;
    let ea = arg(2)?;
    let e = wire::u641(ea)?;
    if e.count == 0 || e.count > POWMOD_MAX_EXP {
        let at = ea.offset.checked_add(4).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Count, at, "an exponent length out of the op's range"));
    }
    let fv = poly_view(arg(3)?, POWMOD_MAX_LEN, p)?;
    // a is shorter than 2 lf, like a product, so its first reduction stays
    // within the reservation (a longer a would build an la-sized quotient)
    if a.count >= fv.count.saturating_mul(2) {
        let at = arg(1)?.offset.checked_add(4).ok_or(fail(Code::Internal, 0, "an offset past u64"))?;
        return Err(fail(Code::Count, at, "a must have fewer than 2 len(f) coefficients"));
    }
    let _r = reserve(POWMOD, powmod_reservation(a.count, e.count, fv.count))?;
    let m = Modulus::new(p);
    let (a, e, fd) = (decode(&a), decode(&e), decode(&fv));
    let lt = modulus_tables_for(&m, fd.len());
    let pm = poly_modulus(&fd, &m, lt.as_ref());
    drop(fd);
    let r = nmod_poly::trim(match &lt {
        Some(lt) => pm.powmod_in(&a, &e, lt),
        None => pm.powmod(&a, &e),
    });
    drop((a, e, pm, lt));
    reply_one(&r)
}

// (below MUL_CUTOFF every product of factors shorter than lf is schoolbook,
// and below DIV_CUTOFF every reduction modulo f is classical)
const _: () = assert!(nmod_poly::MUL_CUTOFF <= nmod_poly::DIV_CUTOFF);

/// The transform tables for arithmetic modulo f of lf coefficients
/// (products shorter than 2 lf), or None when lf < MUL_CUTOFF: then no
/// product or reduction transforms, and building tables could still search
/// for a primitive root of p, which takes about a second for some primes
/// near 2^62.
pub fn modulus_tables_for(m: &Modulus, lf: usize) -> Option<ntt::LocalTables> {
    if lf < nmod_poly::MUL_CUTOFF {
        None
    } else {
        Some(ntt::LocalTables::new(m, lf.saturating_mul(2)))
    }
}

fn poly_modulus(f: &[u64], m: &Modulus, lt: Option<&ntt::LocalTables>) -> nmod_poly::PolyModulus {
    match lt {
        Some(lt) => nmod_poly::PolyModulus::new_in(f, m, lt),
        None => nmod_poly::PolyModulus::new(f, m),
    }
}

/// The distinct primes dividing n >= 1, by trial division (n < 2^12 here).
fn prime_divisors(mut n: usize) -> Vec<usize> {
    let mut out = Vec::new();
    let mut d = 2;
    while d * d <= n {
        if n % d == 0 {
            out.push(d);
            while n % d == 0 {
                n /= d;
            }
        }
        d += 1;
    }
    if n > 1 {
        out.push(n);
    }
    out
}

/// Rabin's test (M. O. Rabin, Probabilistic algorithms in finite fields,
/// SIAM J. Comput. 9 (1980)): f of degree n >= 1 over GF(p) is irreducible
/// iff x^(p^n) = x mod f and gcd(x^(p^(n/r)) - x, f) = 1 for every prime r
/// dividing n.  The powers h_k = x^(p^k) mod f come one Frobenius step at a
/// time, h <- h^p mod f, polled for Stop after each.
fn irreducible(f: &wire::Frame) -> Result<Vec<u8>, WireError> {
    let arg = |i: usize| f.arg(i).ok_or(fail(Code::Internal, 0, "an admitted argument missing"));
    let p = prime_arg(arg(0)?)?;
    let fv = poly_view(arg(1)?, IRRED_MAX_LEN, p)?;
    let _r = reserve(IRRED, irreducible_reservation(fv.count))?;
    let n = fv.count - 1;
    // (a constant is not irreducible; degree 1 is; x divides f when its
    // constant term is 0)
    let answer = if n == 0 {
        0
    } else if n == 1 {
        1
    } else if fv.get(0) == 0 {
        0
    } else {
        let m = Modulus::new(p);
        let fd = nmod_poly::monic(&decode(&fv), &m);
        let lt = modulus_tables_for(&m, fd.len());
        let pm = poly_modulus(&fd, &m, lt.as_ref());
        let gcd_len = nmod_poly::gcd_table_len(fd.len(), fd.len());
        let x: Vec<u64> = vec![0, 1];
        let checks: Vec<usize> = prime_divisors(n).into_iter().map(|r| n / r).collect();
        let _phase = sagebrush_interrupt::enter("frobenius");
        let mut h = x.clone();
        let mut ok = true;
        for k in 1..=n {
            h = match &lt {
                Some(lt) => pm.powmod_in(&h, &[p], lt),
                None => pm.powmod(&h, &[p]),
            };
            sagebrush_interrupt::check_coarse();
            if checks.contains(&k) {
                let d = nmod_poly::trim(nmod_poly::sub(&h, &x, &m));
                let g = match (&lt, gcd_len) {
                    (Some(lt), 1..) => nmod_poly::gcd_in(d, fd.clone(), &m, lt),
                    _ => nmod_poly::gcd_classical(d, fd.clone(), &m),
                };
                if g.len() > 1 {
                    ok = false;
                    break;
                }
            }
        }
        if ok && nmod_poly::trim(h) != x {
            ok = false;
        }
        u64::from(ok)
    };
    reply_one(&[answer])
}

#[cfg(test)]
mod tests;
