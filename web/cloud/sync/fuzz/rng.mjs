// The fuzz harness's randomness (plan-sync-fuzz r1 §2): one seeded generator,
// split into named streams, so a device's choices don't shift when another
// device does more or less.  sfc32, seeded through splitmix32 from the run's
// seed and the stream's name.

function splitmix32(a) {
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

function hashName(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A stream: next() in [0, 1), int(n) in [0, n), pick(xs), chance(p), and fork(name). */
export function rng(seed, name = "root") {
  const sm = splitmix32((seed >>> 0) ^ hashName(name));
  let a = sm(), b = sm(), c = sm(), d = sm();
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  const r = {
    seed,
    name,
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (xs) => xs[Math.floor(next() * xs.length)],
    /** Pick a key of `weights` ({key: weight}) in proportion to its weight. */
    weighted(weights) {
      const ks = Object.keys(weights).filter((k) => weights[k] > 0);
      let x = next() * ks.reduce((n, k) => n + weights[k], 0);
      for (const k of ks) if ((x -= weights[k]) < 0) return k;
      return ks[ks.length - 1];
    },
    fork: (sub) => rng(seed, `${name}/${sub}`),
  };
  return r;
}
