//! The sieve of Eratosthenes, whole and segmented.
//!
//! * `small_primes(n)`: every prime up to n, from one sieve of the odd numbers up to n;
//! * `primes_in(lo, hi)`: the primes p with lo <= p < hi, from a segmented sieve: the primes up to the square
//!   root of hi, then the window [lo, hi) in segments of `SEGMENT` odd numbers, so the memory is that of the
//!   small primes and one segment, whatever the size of the window;
//! * `primes_text(lo, hi, out)`: the same primes written as text, with no list of them in memory;
//! * `count_in(lo, hi)`: how many primes lie in [lo, hi), the same way, without listing them.
//!
//! The method is Eratosthenes's; the segmented form is the one described by Bays and Hudson, "The segmented
//! sieve of Eratosthenes and primes in arithmetic progressions to 10^12", BIT 17 (1977), 121-127.  Each segment
//! is a bit set of the odd numbers in it (bit i stands for the odd number base + 2i).  Long windows are checked
//! for interruption between segments.

use std::fmt::Write;

/// Odd numbers in one segment of the segmented sieve (2^21 bits: 256 KiB).
pub const SEGMENT: u64 = 1 << 21;

/// The integer square root: the largest r with r * r <= n.
pub fn isqrt(n: u64) -> u64 {
    if n < 2 {
        return n;
    }
    let mut r = (n as f64).sqrt() as u64;
    while r.checked_mul(r).is_none_or(|s| s > n) {
        r -= 1;
    }
    while (r + 1).checked_mul(r + 1).is_some_and(|s| s <= n) {
        r += 1;
    }
    r
}

/// Marks of one prime's pass between two polls of Stop (a pass is up to n / 6 marks, for p = 3).
const MARKS_PER_POLL: usize = 1 << 20;

/// Small primes that one segment is sieved by between two polls of Stop (below 2^64 the window's square
/// root has up to about 2 * 10^8 of them, each a division and a pass).
const PRIMES_PER_POLL: usize = 1 << 16;

/// Every prime p <= n, in increasing order (n below 2^32, so that each prime fits a u32).  The odd numbers
/// are a bit set (n/16 bytes), and Stop is polled every `MARKS_PER_POLL` marks of a prime's pass and while
/// the primes are collected.
pub fn small_primes(n: u64) -> Vec<u32> {
    try_small_primes(n).unwrap_or_else(|b| refused(b))
}

/// The end of a call that can't do without `bytes` the allocator refused: Rust's own, as for any `Vec`.
fn refused(bytes: usize) -> ! {
    std::alloc::handle_alloc_error(std::alloc::Layout::array::<u8>(bytes).unwrap_or(std::alloc::Layout::new::<u8>()))
}

/// n zeros or, where the allocator refuses them, Err with their bytes.
fn zeros(n: usize) -> Result<Vec<u64>, usize> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| 8 * n)?;
    v.resize(n, 0);
    Ok(v)
}

/// [`small_primes`], or the bytes of the block the allocator refused.
fn try_small_primes(n: u64) -> Result<Vec<u32>, usize> {
    assert!(n < 1 << 32, "small_primes: n must be below 2^32");
    if n < 2 {
        return Ok(Vec::new());
    }
    // bit i of composite stands for the odd number 2i + 1
    let half = (n as usize - 1) / 2 + 1;
    let mut composite = zeros(half.div_ceil(64))?;
    let mut i = 1;
    {
        let _marking = sagebrush_interrupt::enter("small primes marking");
        // (the square in u64: on wasm32, 65537^2 wrapped to 131073 in usize,
        // the loop went on past sqrt(n) and its marks cleared primes such as
        // 262147 at n = 65535^2, EN09-p2 F1; p^2 <= n < 2^32 then fits usize)
        loop {
            let p64 = 2 * i as u64 + 1;
            if p64 * p64 > n {
                break;
            }
            if composite[i / 64] >> (i % 64) & 1 == 0 {
                let p = p64 as usize;
                let mut j = (p64 * p64 / 2) as usize;
                // (a pass is at most n / 2p marks, the longest n / 6 for p = 3: polled in chunks)
                while j < half {
                    let stop = half.min(j.saturating_add(p.saturating_mul(MARKS_PER_POLL)));
                    while j < stop {
                        composite[j / 64] |= 1 << (j % 64);
                        j += p;
                    }
                    sagebrush_interrupt::check_coarse();
                }
            }
            i += 1;
        }
    }
    // (at most 64 more than the primes: 2 stands for the bit of 1, and the last word's bits past half count)
    let count = composite.iter().map(|w| w.count_zeros() as usize).sum::<usize>();
    let mut out = Vec::new();
    out.try_reserve_exact(count).map_err(|_| 4 * count)?;
    out.push(2);
    for (w, &word) in composite.iter().enumerate() {
        if w % (1 << 16) == 0 {
            sagebrush_interrupt::check_coarse();
        }
        let mut free = !word;
        while free != 0 {
            let i = 64 * w + free.trailing_zeros() as usize;
            if i >= half {
                break;
            }
            if i > 0 {
                out.push((2 * i + 1) as u32);
            }
            free &= free - 1;
        }
    }
    Ok(out)
}

/// The odd primes in [base, base + 2 * bits.len() * 64), base odd, as the set bits of `bits` (bit i: base + 2i),
/// given the odd primes up to the square root of the window's end.  1 is never set.
fn sieve_segment(base: u64, count: u64, primes: &[u32], bits: &mut Vec<u64>) {
    debug_assert!(base % 2 == 1);
    let words = count.div_ceil(64) as usize;
    bits.clear();
    bits.resize(words, !0u64);
    if !count.is_multiple_of(64) {
        bits[words - 1] = (1u64 << (count % 64)) - 1;
    }
    if base == 1 {
        bits[0] &= !1; // 1 is not prime
    }
    let end = base + 2 * count; // (exclusive)
    let _phase = sagebrush_interrupt::enter("sieve segment primes");
    for (k, &p) in primes.iter().enumerate().skip(1) {
        if k % PRIMES_PER_POLL == 0 {
            sagebrush_interrupt::check_coarse();
        }
        let p = p as u64;
        let pp = p * p;
        if pp >= end {
            break;
        }
        // the first odd multiple of p that is at least max(p^2, base)
        let mut m = if pp >= base { pp } else { base.div_ceil(p) * p };
        if m % 2 == 0 {
            m += p;
        }
        let mut i = (m - base) / 2;
        while i < count {
            bits[(i / 64) as usize] &= !(1u64 << (i % 64));
            i += p;
        }
    }
}

/// Run `f(base, count, bits)` on the segments of the odd numbers in [lo, hi), each sieved.  Err, the
/// bytes of a block the allocator refused: the sieve's own, or f's.
fn for_segments(lo: u64, hi: u64, mut f: impl FnMut(u64, u64, &[u64]) -> Result<(), usize>) -> Result<(), usize> {
    if hi <= lo || hi <= 3 {
        return Ok(());
    }
    let primes = try_small_primes(isqrt(hi - 1))?;
    let mut base = (lo.max(3)) | 1; // the first odd number >= max(lo, 3)
    // (room for the longest segment, so that none grows it)
    let mut bits = zeros(SEGMENT.min((hi - lo).div_ceil(2)).div_ceil(64) as usize)?;
    while base < hi {
        let count = SEGMENT.min((hi - base).div_ceil(2));
        sieve_segment(base, count, &primes, &mut bits);
        f(base, count, &bits)?;
        base += 2 * count;
        sagebrush_interrupt::check_coarse();
    }
    Ok(())
}

/// The primes of one sieved segment, in increasing order.
fn set_bits(base: u64, bits: &[u64], mut f: impl FnMut(u64)) {
    for (w, &word) in bits.iter().enumerate() {
        let mut word = word;
        while word != 0 {
            f(base + 2 * (64 * w as u64 + word.trailing_zeros() as u64));
            word &= word - 1;
        }
    }
}

/// How many primes one segment has.
fn count_bits(bits: &[u64]) -> u64 {
    bits.iter().map(|w| u64::from(w.count_ones())).sum()
}

/// The primes p with lo <= p < hi, in increasing order.
pub fn primes_in(lo: u64, hi: u64) -> Vec<u64> {
    let mut out = Vec::new();
    if lo <= 2 && 2 < hi {
        out.push(2);
    }
    for_segments(lo, hi, |base, _, bits| {
        set_bits(base, bits, |p| out.push(p));
        Ok(())
    })
    .unwrap_or_else(|b| refused(b));
    out
}

/// The primes p with lo <= p < hi appended to `out`, in increasing order and with a comma between two.  The
/// room for a segment's primes, and one byte more, is asked for before they are written, exactly (a window of
/// 2^24 has at most five segments); refused, that or the sieve's own memory, Err with the block's bytes.
pub fn primes_text(lo: u64, hi: u64, out: &mut String) -> Result<(), usize> {
    let start = out.len();
    if lo <= 2 && 2 < hi {
        out.push_str("2,");
    }
    for_segments(lo, hi, |base, count, bits| {
        let digits = (base + 2 * count).ilog10() as usize + 1;
        let room = count_bits(bits) as usize * (digits + 1) + 1;
        out.try_reserve_exact(room).map_err(|_| room)?;
        set_bits(base, bits, |p| {
            // (into the room there is: a String has no error)
            let _ = write!(out, "{p},");
        });
        Ok(())
    })?;
    if out.len() > start {
        out.pop();
    }
    Ok(())
}

/// The number of primes p with lo <= p < hi.
pub fn count_in(lo: u64, hi: u64) -> u64 {
    let mut n = u64::from(lo <= 2 && 2 < hi);
    for_segments(lo, hi, |_, _, bits| {
        n += count_bits(bits);
        Ok(())
    })
    .unwrap_or_else(|b| refused(b));
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_prime_slow(n: u64) -> bool {
        n >= 2 && (2..).take_while(|d| d * d <= n).all(|d| !n.is_multiple_of(d))
    }

    #[test]
    fn small_primes_are_the_primes() {
        for n in 0..2000u64 {
            let want: Vec<u32> = (0..=n).filter(|&k| is_prime_slow(k)).map(|k| k as u32).collect();
            assert_eq!(small_primes(n), want, "n = {n}");
        }
    }

    #[test]
    fn small_primes_counts() {
        // pi(10^6) and pi(10^8) (OEIS A006880); 10^8 only in a release build, where it takes a fraction of a second
        assert_eq!(small_primes(1_000_000).len(), 78_498);
        if !cfg!(debug_assertions) {
            assert_eq!(small_primes(100_000_000).len(), 5_761_455);
        }
    }

    #[test]
    fn windows_agree_with_the_whole_sieve() {
        let all: Vec<u64> = small_primes(100_000).into_iter().map(u64::from).collect();
        for (lo, hi) in [(0, 0), (0, 3), (2, 3), (3, 4), (0, 100_000), (99_000, 100_000), (1, 2), (89, 97), (89, 98)] {
            let want: Vec<u64> = all.iter().copied().filter(|&p| lo <= p && p < hi).collect();
            assert_eq!(primes_in(lo, hi), want, "[{lo}, {hi})");
            assert_eq!(count_in(lo, hi), want.len() as u64, "[{lo}, {hi})");
            assert_eq!(text(lo, hi), list(&want), "[{lo}, {hi})");
        }
    }

    fn text(lo: u64, hi: u64) -> String {
        let mut s = String::from("[");
        primes_text(lo, hi, &mut s).unwrap();
        s.split_off(1)
    }

    fn list(p: &[u64]) -> String {
        p.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
    }

    #[test]
    fn the_text_is_the_list() {
        // (windows of several segments, across a power of ten, and at the largest numbers a call takes)
        for (lo, hi) in [(0, 1 << 24), (9_000_000, 11_000_000), ((1 << 53) - 9_000_000, 1 << 53)] {
            assert!(text(lo, hi) == list(&primes_in(lo, hi)), "[{lo}, {hi})");
        }
    }

    #[test]
    fn isqrt_is_exact() {
        for n in (0..10_000u64).chain([u64::MAX, u64::MAX - 1, (1 << 32) * ((1 << 32) - 1), 999_999_999_999_999_999]) {
            let r = isqrt(n);
            assert!(r * r <= n && (r + 1).checked_mul(r + 1).is_none_or(|s| s > n), "n = {n}");
        }
    }
}
