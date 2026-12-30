//! Factor-base bound, search box, and 1-large-prime multiplier by the bit
//! length of `p`.
//!
//! With structured Gaussian elimination (SGE) and sparse Conjugate Gradient
//! (Lanczos) over `Z/ellZ`, linear algebra scales as `O(w * N_core^2)`. Values
//! between anchors are interpolated; [`escalate`] widens them if an attempt
//! falls short.

/// Factor-base bound `b`, `c1`/`c2` search box, and rational 1-LP multiplier
/// (`lp_bound = b * lp_mult`; `0` disables large primes).
#[derive(Clone, Copy, Debug)]
pub struct Params {
    pub b: u64,
    pub c1max: u64,
    pub c2max: u64,
    pub lp_mult: u64,
}

#[derive(Clone, Copy, Debug)]
struct Entry {
    bits: u64,
    b: u64,
    c1max: u64,
    c2max: u64,
    lp_mult: u64,
}

/// Tuned anchors, ascending by `bits`, spanning 24..208 bits.
const TABLE: [Entry; 17] = [
    Entry { bits: 24,  b: 120,     c1max: 160,    c2max: 160,    lp_mult: 0   },
    Entry { bits: 32,  b: 220,     c1max: 260,    c2max: 260,    lp_mult: 0   },
    Entry { bits: 40,  b: 360,     c1max: 400,    c2max: 400,    lp_mult: 0   },
    Entry { bits: 48,  b: 560,     c1max: 650,    c2max: 650,    lp_mult: 0   },
    Entry { bits: 56,  b: 850,     c1max: 950,    c2max: 950,    lp_mult: 0   },
    Entry { bits: 64,  b: 1300,    c1max: 1400,   c2max: 1400,   lp_mult: 0   },
    Entry { bits: 72,  b: 1900,    c1max: 2200,   c2max: 2200,   lp_mult: 0   },
    Entry { bits: 80,  b: 2800,    c1max: 3400,   c2max: 3400,   lp_mult: 0   },
    Entry { bits: 88,  b: 4000,    c1max: 5000,   c2max: 5000,   lp_mult: 0   },
    Entry { bits: 96,  b: 5000,    c1max: 6500,   c2max: 6500,   lp_mult: 24  },
    Entry { bits: 112, b: 8000,    c1max: 11_000, c2max: 11_000, lp_mult: 40  },
    Entry { bits: 128, b: 12_000,  c1max: 20_000, c2max: 20_000, lp_mult: 64  },
    Entry { bits: 144, b: 20_000,  c1max: 40_000, c2max: 40_000, lp_mult: 80  },
    Entry { bits: 160, b: 36_000,  c1max: 85_000, c2max: 85_000, lp_mult: 100 },
    Entry { bits: 176, b: 65_000,  c1max: 170_000, c2max: 170_000, lp_mult: 120 },
    Entry { bits: 192, b: 120_000, c1max: 340_000, c2max: 340_000, lp_mult: 150 },
    Entry { bits: 208, b: 220_000, c1max: 680_000, c2max: 680_000, lp_mult: 180 },
];

/// Linear interpolation of `a..b` by `curr` within `low..high`, rounded.
fn weighted(low: u64, curr: u64, high: u64, a: u64, b: u64) -> u64 {
    if high == low {
        return a;
    }
    let i = (curr - low) as f64;
    let j = (high - curr) as f64;
    let dist = (high - low) as f64;
    ((a as f64 * j + b as f64 * i) / dist + 0.5) as u64
}

/// Starting parameters for a prime of `bits` bits, interpolated from [`TABLE`]
/// and clamped to its ends. The escalation loop widens them on failure.
pub fn initial(bits: u64) -> Params {
    let first = TABLE[0];
    if bits <= first.bits {
        return Params {
            b: first.b,
            c1max: first.c1max,
            c2max: first.c2max,
            lp_mult: first.lp_mult,
        };
    }
    let last = TABLE[TABLE.len() - 1];
    if bits >= last.bits {
        return Params {
            b: last.b,
            c1max: last.c1max,
            c2max: last.c2max,
            lp_mult: last.lp_mult,
        };
    }
    let mut hi = 1;
    while TABLE[hi].bits < bits {
        hi += 1;
    }
    let lo = &TABLE[hi - 1];
    let he = &TABLE[hi];
    Params {
        b: weighted(lo.bits, bits, he.bits, lo.b, he.b),
        c1max: weighted(lo.bits, bits, he.bits, lo.c1max, he.c1max),
        c2max: weighted(lo.bits, bits, he.bits, lo.c2max, he.c2max),
        lp_mult: if bits >= 92 {
            weighted(lo.bits, bits, he.bits, lo.lp_mult, he.lp_mult)
        } else {
            0
        },
    }
}

/// Larger parameters to retry with after a failed attempt. Monotone in every
/// field, so the escalation loop makes progress and terminates.
pub fn escalate(p: &Params) -> Params {
    Params {
        b: p.b * 3 / 2,
        c1max: p.c1max * 2,
        c2max: p.c2max * 2,
        lp_mult: if p.lp_mult > 0 {
            (p.lp_mult * 3 / 2).min(256)
        } else {
            0
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_and_interpolates() {
        let lo = initial(8);
        assert_eq!(lo.b, TABLE[0].b);
        let hi = initial(255);
        assert_eq!(hi.b, TABLE[TABLE.len() - 1].b);
        let at64 = initial(64);
        assert_eq!(at64.b, 1300);
        let mid = initial(60);
        assert!(mid.b > 850 && mid.b < 1300);
        let at192 = initial(192);
        assert!(at192.b >= 100_000 && at192.lp_mult > 0);
    }

    #[test]
    fn escalate_grows() {
        let p = initial(64);
        let e = escalate(&p);
        assert!(e.b > p.b && e.c1max > p.c1max && e.c2max > p.c2max);
    }
}
