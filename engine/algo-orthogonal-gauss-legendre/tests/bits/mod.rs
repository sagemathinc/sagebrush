/// FNV-1a over the bits of all four numbers of 39 416 nodes: whole small rules, and ranges and strides of large ones.
pub fn hash() -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64;
    let mut eat = |n: u64, k: u64| {
        if let Ok(p) = quad_gauss_legendre::Rule::new(n).and_then(|r| r.node(k)) {
            for v in [p.x, p.weight, p.angle, p.gap] {
                for b in v.to_bits().to_le_bytes() {
                    h = (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3);
                }
            }
        }
    };
    for n in (1..=130).chain([500, 2001]) {
        (1..=n).for_each(|k| eat(n, k));
    }
    for n in [10_007, 1_000_000, 123_456_789, 1_000_000_000] {
        (1..=100).for_each(|k| eat(n, k));
        (0..7000).for_each(|i| eat(n, 1 + i * (n / 7000)));
    }
    h
}
